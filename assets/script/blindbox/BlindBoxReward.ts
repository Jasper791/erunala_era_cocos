import { assetManager, ImageAsset, SpriteFrame } from 'cc';
import { getConfig } from '../../common/Config';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import { util } from '../../common/util/Util';
import { ElveData } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import BlindBoxServiceNet from '../../serviceNet/BlindBoxServiceNet';
import type { BlindBoxOpenReward } from '../../serviceNet/BlindBoxServiceNet';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
import { elvesAttrOf, elvesLevelOf, elvesStarOf } from '../elves/ElvesView';
import { BlindBoxType } from './BlindBoxTypes';
import type { BlindBoxRewardView } from './BlindBoxTypes';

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
        attr?: number | null;
        attrName?: string | null;
    } | null;
};

/** 等待新精灵资产同步：最多重查次数与间隔 */
const ASSET_RETRY = 10;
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
export async function loadFirstIcon(sources: Array<string | null | undefined>): Promise<SpriteFrame | undefined> {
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
    // resourceId 优先级：链上已同步 own.id > 奖品配置 refId > 临时映射
    const resourceId = own
        ? String(own.id)
        : (refId !== '0' ? refId : mapElvesResourceId(tokenId));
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
        id: tokenId,
        name: String(name),
        level: elvesLevelOf(own?.extra?.rarityTier ?? asset?.rarityTier),
        attr: elvesAttrOf(own?.extra?.attr ?? asset?.attr),
        star: elvesStarOf(own?.star),
        num: Number(own?.lv ?? asset?.level ?? 1),
        icon,
        isFight: false,
    };
    // 还没同步到玩家精灵列表时，用开盒结果里已有的字段
    const elves: ElvesCreateData = own ?? {
        id: resourceId,
        serverId: tokenId,
        lv: data.num,
        star: data.star,
        extra: { name: data.name, attr: asset?.attr ?? undefined, rarityTier: asset?.rarityTier ?? undefined } as any,
    };
    return { type: BlindBoxType.SPIRIT, name: data.name, data, elves };
}

async function toRewardView(reward: RewardDetail, fallbackType: BlindBoxType): Promise<BlindBoxRewardView> {
    const type = Number(reward.prizeType ?? fallbackType);
    if (type === BlindBoxType.SPIRIT) return toSpiritView(reward);

    const asset = reward.assetInfo;
    const amount = reward.amount && /^\d+$/.test(reward.amount) ? Number(reward.amount) : 1;
    const name = String(asset?.name || reward.prizeName || reward.prizeTypeName
        || `奖励 ${reward.refIdText ?? reward.refId ?? ''}`);
    const id = Number(reward.tokenIdText ?? reward.refIdText ?? reward.refId) || 0;
    const assetId = tokenIdOf(reward) || String(reward.refIdText ?? reward.refId ?? '');

    if (type === BlindBoxType.EQUIP) {
        const icon = await loadFirstIcon([asset?.image, reward.prizeImage, reward.resId]);
        return {
            type,
            name,
            icon,
            data: { id, icon, level: asset?.level ?? 1, stars: 0, checkable: false },
            assetId,
            rarity: asset?.rarityTier,
        };
    }
    if (type === BlindBoxType.PROP) {
        const icon = await loadFirstIcon([asset?.image, reward.prizeImage, reward.resId]);
        return {
            type,
            name,
            icon,
            data: { id, quality: asset?.mintQuality || 1, count: amount },
            assetId,
            count: amount,
        };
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