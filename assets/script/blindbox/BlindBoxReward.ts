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

/** 等待新精灵资产同步：最多重查次数与间隔 */
const ASSET_RETRY = 10;
/** 名称已有、只差五行时最多重查几次，避免弹窗等太久 */
const ATTR_RETRY = 3;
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

function tokenIdOf(reward: BlindBoxOpenReward): string {
    return String(reward.tokenIdText ?? reward.tokenId ?? '');
}

/** 玩家精灵列表里的这只精灵（含资源编号、星级、属性） */
function findOwnElves(reward: BlindBoxOpenReward): any {
    const tokenId = tokenIdOf(reward);
    if (!tokenId) return undefined;
    return getConfig()?.userData?.elves?.find((e: any) => String(e.serverId) === tokenId);
}

/** 本地精灵资源编号：实际类型 → 玩家精灵列表 → resId（elves_006）→ 固定奖品的 refId；都没有时为空 */
function elvesResourceIdOf(reward: BlindBoxOpenReward, own: any): string {
    const refId = String(reward.refIdText ?? reward.refId ?? '0');
    const byResId = /^elves_0*([1-9]\d*)$/.exec(reward.resId ?? '')?.[1];
    return String(reward.assetInfo?.elvesType || own?.id || byResId || (refId !== '0' ? refId : ''));
}

/** 接口图片 → 可加载的来源：网址原样用，带目录的当作 resources 路径，只有文件名时不知道目录，跳过 */
function imageSourceOf(image: string | null | undefined): string {
    if (!image || /^https?:\/\//i.test(image)) return image ?? '';
    if (!image.includes('/')) return '';
    return image.replace(/^\/+/, '').replace(/\.(png|jpe?g|webp)$/i, '').replace(/\/spriteFrame$/, '');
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
async function waitForElvesAssets(rewards: BlindBoxOpenReward[], txHash: string): Promise<BlindBoxOpenReward[]> {
    let latest = rewards;
    for (let attempt = 0; ; attempt++) {
        const spirits = latest.filter(r => Number(r.prizeType) === BlindBoxType.SPIRIT);
        if (spirits.length === 0) return latest;

        await withTimeout(ElvesServiceNet.queryElvesAll());
        const hasName = spirits.every(r => findOwnElves(r) || r.assetInfo?.name);
        const hasAttr = spirits.every(r => elvesAttrOf(r.assetInfo?.attr ?? findOwnElves(r)?.extra?.attr) !== null);
        if (hasName && (hasAttr || attempt >= ATTR_RETRY)) return latest;
        if (attempt >= ASSET_RETRY) {
            console.warn('[BlindBoxReward] 精灵资产仍未同步，先按奖品配置展示', txHash);
            return latest;
        }

        await sleep(ASSET_INTERVAL);
        const result = await withTimeout(BlindBoxServiceNet.queryOpenResult(txHash), 11000);
        if (result?.syncStatus === 'SUCCESS' && result.rewards?.length) latest = result.rewards;
    }
}

async function toSpiritView(reward: BlindBoxOpenReward): Promise<BlindBoxRewardView> {
    const own = findOwnElves(reward);
    const asset = reward.assetInfo;
    const tokenId = tokenIdOf(reward);
    const resourceId = elvesResourceIdOf(reward, own);
    const enumName = resourceId ? (ElvesEnum as any)[resourceId]?.name : undefined;

    // 随机精灵没查到实际资产时，prizeName、prizeImage 只是「随机精灵」的配置，放到最后
    const isRandom = reward.isRandom || String(reward.refIdText ?? reward.refId ?? '0') === '0';
    const known = !isRandom || !!asset?.elvesType || !!asset?.name;
    const names = [own?.extra?.name, enumName];
    const images = [imageSourceOf(reward.prizeImage), imageSourceOf(asset?.image)];
    const local = resourceId && `elves-resource/${resourceId}/avatar`;
    const name = (known ? [reward.prizeName, asset?.name, ...names] : [...names, reward.prizeName]).find(Boolean) || '精灵';
    const icon = await loadFirstIcon(known ? [...images, local] : [local, ...images]);
    // 五行按这只 NFT 自己的取，同种精灵可能不同
    const attr = asset?.attr ?? own?.extra?.attr;
    const data: ElveData = {
        id: tokenId,
        name: String(name),
        level: elvesLevelOf(own?.extra?.rarityTier ?? asset?.rarityTier),
        attr: elvesAttrOf(attr),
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
        extra: { name: data.name, attr: attr ?? undefined, rarityTier: asset?.rarityTier ?? undefined } as any,
    };
    return { type: BlindBoxType.SPIRIT, name: data.name, data, elves };
}

async function toRewardView(reward: BlindBoxOpenReward, fallbackType: BlindBoxType): Promise<BlindBoxRewardView> {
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
    const latest = await waitForElvesAssets(rewards, txHash);
    return Promise.all(latest.map(reward => toRewardView(reward, fallbackType)));
}