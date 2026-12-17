import { assetManager, ImageAsset, SpriteFrame } from 'cc';
import { getConfig } from '../../common/Config';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import { util } from '../../common/util/Util';
import { ElveAttr, ElveData, ElveLevel } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import BlindBoxServiceNet from '../../serviceNet/BlindBoxServiceNet';
import type { BlindBoxOpenReward } from '../../serviceNet/BlindBoxServiceNet';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
import { BlindBoxType } from './BlindBoxPopup';
import type { BlindBoxRewardView } from './BlindBoxPopup';

/** 9-8 返回但 BlindBoxOpenReward 里还没声明的字段 */
type RewardDetail = BlindBoxOpenReward & {
    tokenId?: number | string;
    prizeImage?: string | null;
    resId?: string | null;
    isRandom?: boolean;
    assetInfo?: {
        name?: string | null;
        image?: string | null;
        level?: number | null;
        mintQuality?: number | null;
        rarityTier?: number | null;
    } | null;
};

/** 等待新精灵资产同步：最多重查次数与间隔 */
const ASSET_RETRY = 5;
const ASSET_INTERVAL = 2000;
const LOAD_TIMEOUT = 5000;

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** 超时返回 null，避免一张图片或一个接口卡住整个结果页 */
function withTimeout<T>(task: Promise<T>, ms = LOAD_TIMEOUT): Promise<T | null> {
    return Promise.race([
        task.catch((err): null => {
            console.warn('[BlindBoxReward] 加载失败', err);
            return null;
        }),
        sleep(ms).then((): null => null),
    ]);
}

function tokenIdOf(reward: RewardDetail): string {
    return String(reward.tokenIdText ?? reward.tokenId ?? '');
}

/** 玩家精灵列表里的这只精灵（含资源编号、星级、属性） */
function findOwnElves(reward: RewardDetail): any {
    const tokenId = tokenIdOf(reward);
    if (!tokenId) return undefined;
    return getConfig()?.userData?.elves?.find((e: any) => String(e.serverId) === tokenId);
}

// 星级、属性的换算与精灵列表页保持一致
function starToElveLevel(star: number): ElveLevel {
    if (star >= 10) return ElveLevel.SS;
    if (star >= 8) return ElveLevel.S_PLUS;
    if (star >= 5) return ElveLevel.S;
    if (star >= 3) return ElveLevel.A;
    return ElveLevel.B;
}

function mapElveAttr(raw: any): ElveAttr {
    const s = String(raw ?? '').toLowerCase();
    if (s.includes('fire') || s.includes('火') || s.includes('1')) return ElveAttr.FIRE;
    if (s.includes('water') || s.includes('水') || s.includes('2')) return ElveAttr.WATER;
    if (s.includes('grass') || s.includes('草') || s.includes('plant') || s.includes('3')) return ElveAttr.GRASS;
    if (s.includes('electric') || s.includes('电') || s.includes('thunder') || s.includes('4')) return ElveAttr.ELECTRIC;
    if (s.includes('ice') || s.includes('冰') || s.includes('5')) return ElveAttr.ICE;
    return ElveAttr.FIRE;
}

/** tokenId → 本地精灵资源编号（项目现有的临时映射规则） */
function mapElvesResourceId(tokenId: string): string {
    const n = Number(tokenId);
    return Number.isSafeInteger(n) && n > 200000 ? String((n - 200001) % 3 + 1) : '';
}

function loadRemoteFrame(url: string): Promise<SpriteFrame | null> {
    return new Promise(resolve => {
        assetManager.loadRemote<ImageAsset>(url, (err, image) => {
            if (err) console.warn(`[BlindBoxReward] 图片加载失败: ${url}`, err);
            resolve(err || !image ? null : SpriteFrame.createWithImage(image));
        });
    });
}

/** 依次尝试图片来源：网址走远程加载，其余当作 resources 下的图片目录 */
async function loadFirstIcon(sources: Array<string | null | undefined>): Promise<SpriteFrame | undefined> {
    for (const source of sources) {
        if (!source) continue;
        const frame = await withTimeout(/^https?:\/\//i.test(source)
            ? loadRemoteFrame(source)
            : util.resource.loadResource<SpriteFrame>(`${source}/spriteFrame`, SpriteFrame));
        if (frame) return frame;
    }
    return undefined;
}

/**
 * 开盒成功后，新精灵的资产信息可能比开盒流水晚几秒同步。
 * 拿不到时短暂重查，避免只显示「随机精灵」。
 */
async function waitForElvesAssets(rewards: RewardDetail[], txHash: string): Promise<RewardDetail[]> {
    let latest = rewards;
    for (let attempt = 0; ; attempt++) {
        const spirits = latest.filter(r => Number(r.prizeType) === BlindBoxType.SPIRIT);
        if (spirits.length === 0) return latest;

        await withTimeout(ElvesServiceNet.queryElvesAll());
        if (spirits.every(r => findOwnElves(r) || r.assetInfo?.name)) return latest;
        if (attempt >= ASSET_RETRY) {
            console.warn('[BlindBoxReward] 精灵资产仍未同步，先按奖品配置展示', txHash);
            return latest;
        }

        await sleep(ASSET_INTERVAL);
        const result = await withTimeout(BlindBoxServiceNet.queryOpenResult(txHash), 11000);
        if (result?.syncStatus === 'SUCCESS' && result.rewards?.length) latest = result.rewards as RewardDetail[];
    }
}

async function toSpiritView(reward: RewardDetail): Promise<BlindBoxRewardView> {
    const own = findOwnElves(reward);
    const asset = reward.assetInfo;
    const tokenId = tokenIdOf(reward);
    const refId = String(reward.refIdText ?? reward.refId ?? '0');
    const resourceId = own ? String(own.id) : mapElvesResourceId(tokenId);
    const enumName = resourceId ? (ElvesEnum as any)[resourceId]?.name : undefined;

    const name = asset?.name
        || own?.extra?.name
        || (reward.isRandom || refId === '0' ? '' : reward.prizeName)
        || enumName
        || reward.prizeName
        || '精灵';
    const icon = await loadFirstIcon([
        /^https?:\/\//i.test(asset?.image ?? '') ? asset!.image : '',
        resourceId && `elves-resource/${resourceId}/avatar`,
        reward.resId && `elves-resource/${reward.resId}/avatar`,
        reward.prizeImage,
    ]);
    const data: ElveData = {
        id: Number(tokenId) || 0,
        name: String(name),
        level: starToElveLevel(Number(own?.star ?? 1)),
        attr: mapElveAttr(own?.extra?.attr),
        num: Number(own?.lv ?? asset?.level ?? 1),
        icon,
        isFight: false,
    };
    return { type: BlindBoxType.SPIRIT, name: data.name, data };
}

async function toRewardView(reward: RewardDetail, fallbackType: BlindBoxType): Promise<BlindBoxRewardView> {
    const type = Number(reward.prizeType ?? fallbackType);
    if (type === BlindBoxType.SPIRIT) return toSpiritView(reward);

    const asset = reward.assetInfo;
    const amount = reward.amount && /^\d+$/.test(reward.amount) ? Number(reward.amount) : 1;
    const name = String(asset?.name || reward.prizeName || reward.prizeTypeName
        || `奖励 ${reward.refIdText ?? reward.refId ?? ''}`);
    const id = Number(reward.tokenIdText ?? reward.refIdText ?? reward.refId) || 0;

    if (type === BlindBoxType.EQUIP) {
        const icon = await loadFirstIcon([asset?.image, reward.prizeImage, reward.resId]);
        return {
            type,
            name,
            icon,
            data: { id, icon, level: asset?.level ?? 1, stars: 0, checkable: false },
        };
    }
    if (type === BlindBoxType.PROP) {
        const icon = await loadFirstIcon([asset?.image, reward.prizeImage, reward.resId]);
        return { type, name, icon, data: { id, quality: asset?.mintQuality || 1, count: amount } };
    }
    // 英雄等没有卡片预制体的类型，弹窗显示名称
    return { type: null, name: amount > 1 ? `${name} ×${amount}` : name, data: null };
}

/** 开盒流水 → 弹窗卡片数据；图片加载完再返回，打开弹窗时不会闪默认图 */
export async function buildRewardViews(
    rewards: BlindBoxOpenReward[],
    txHash: string,
    fallbackType: BlindBoxType,
): Promise<BlindBoxRewardView[]> {
    const latest = await waitForElvesAssets(rewards as RewardDetail[], txHash);
    return Promise.all(latest.map(reward => toRewardView(reward, fallbackType)));
}
