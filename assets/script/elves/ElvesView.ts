import { assetManager, ImageAsset, SpriteFrame } from 'cc';
import { getConfig } from '../../common/Config';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { util } from '../../common/util/Util';
import { ElveAttr, ElveData, ElveLevel } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import { ElvesStatus } from '../../serviceNet/BagServiceNet';
import type { BagAsset } from '../../serviceNet/BagServiceNet';

/**
 * 精灵展示规则（见文档 12-统一背包前端对接，15-1 / 15-2 的精灵字段）。
 * 精灵列表、精灵详情、背包、开盒结果共用，避免各页面各写一套。
 */

/** 下标与 ElveAttr 一致 */
export const ELVES_ATTR_NAME = ['金', '木', '水', '火', '土'];
export const ELVES_SEX_NAME = ['未知', '雄', '雌'];

const ELVES_STATUS_NAME: Record<number, string> = {
    [ElvesStatus.Unknown]: '未知',
    [ElvesStatus.Idle]: '空闲',
    [ElvesStatus.Battle]: '出战',
    [ElvesStatus.Mining]: '挖矿中',
    [ElvesStatus.PveBattle]: 'PVE 战斗中',
    [ElvesStatus.PvpBattle]: 'PVP 战斗中',
    [ElvesStatus.Hatching]: '孵化中',
    [ElvesStatus.Breeding]: '繁殖中',
    [ElvesStatus.Selling]: '出售中',
    [ElvesStatus.Garrison]: '驻守中',
    [ElvesStatus.Merging]: '合成中',
    [ElvesStatus.Trading]: '交易处理中',
};

const LEVELS = [ElveLevel.B, ElveLevel.A, ElveLevel.S, ElveLevel.S_PLUS, ElveLevel.SS];

/** 星级 1~6，缺失时显示 1 */
export function elvesStarOf(star: number | null | undefined): number {
    return Math.min(6, Math.max(1, star ?? 1));
}

/**
 * 五行编号 → 枚举，全项目统一：1 金、2 木、3 水、4 火、5 土；缺失或超出范围返回 null。
 * 用于 3-1 精灵数据（extra.attr）和 9-8 开盒结果。背包接口的编号从 0 开始，用 bagAttrOf。
 */
export function elvesAttrOf(attr: number | null | undefined): ElveAttr | null {
    return Number.isInteger(attr) && attr! >= 1 && attr! <= 5 ? attr! - 1 : null;
}

/** 五行编号（1~5）→ 文字 */
export function elvesAttrText(attr: number | null | undefined): string {
    return ELVES_ATTR_NAME[elvesAttrOf(attr) ?? -1] ?? '';
}

/** 背包接口的五行 → 枚举：优先按 attrName 认，没有时用编号（文档 12 约定 0 金 ~ 4 土） */
function bagAttrOf(vo: BagAsset): ElveAttr | null {
    const byName = ELVES_ATTR_NAME.findIndex(name => vo.attrName?.includes(name));
    if (byName >= 0) return byName;
    return Number.isInteger(vo.attr) && ElveAttr[vo.attr!] !== undefined ? vo.attr! : null;
}

export function elvesAttrNameOf(vo: BagAsset): string {
    return ELVES_ATTR_NAME[bagAttrOf(vo) ?? -1] ?? '未知';
}

/** 稀有度 1~5 → 卡片等级，未同步返回 null */
export function elvesLevelOf(rarityTier: number | null | undefined): ElveLevel | null {
    if (rarityTier === null || rarityTier === undefined) return null;
    return LEVELS[Math.min(5, Math.max(1, rarityTier)) - 1];
}

/**
 * 精灵状态：优先用 status；老数据没有 status 时按 miningStatus 兜底。wear 不参与判断。
 * 返回 null 表示空闲
 */
export function elvesStatusOf(vo: BagAsset): { code: ElvesStatus; name: string } | null {
    let code: number | null | undefined = vo.status;
    if (code === null || code === undefined) {
        if (vo.miningStatus === 2) code = ElvesStatus.Mining;
        else if (vo.miningStatus === -1) code = ElvesStatus.Unknown;
        else code = ElvesStatus.Idle;
    }
    if (code === ElvesStatus.Idle) return null;
    const name = vo.statusName || ELVES_STATUS_NAME[code] || ELVES_STATUS_NAME[ElvesStatus.Unknown];
    return { code: code as ElvesStatus, name };
}

/** 状态码 → 状态文字（3-1 接口 extra.status 直接用） */
export function elvesStatusNameOf(code: number | null | undefined): string {
    if (code === null || code === undefined || code === ElvesStatus.Idle) return '';
    return ELVES_STATUS_NAME[code] || '';
}

/** 登录时拉取的旧精灵数据里的同一只，用来补接口 15 没有的攻防属性 */
function ownedElves(assetId: string): ElvesCreateData | undefined {
    return getConfig()?.userData?.elves?.find(e => String(e.serverId) === assetId);
}

/** 没有对应资源的 resourceId 时，沿用项目现有的临时映射（见 Config.ts） */
function legacyResourceId(assetId: string): string {
    const n = Number(assetId);
    return Number.isSafeInteger(n) && n > 200000 ? String((n - 200001) % 3 + 1) : '';
}

/** 15-1 / 15-2 的精灵 → 卡片数据 */
export function toElvesView(vo: BagAsset): ElveData {
    const status = elvesStatusOf(vo);
    return {
        id: vo.assetId,
        name: vo.name || `精灵 #${vo.assetId}`,
        level: elvesLevelOf(vo.rarityTier),
        attr: bagAttrOf(vo),
        num: vo.lv ?? 1,
        star: elvesStarOf(vo.star),
        statusText: status && status.code > 0 ? status.name : '',   // 空闲和未知都不显示标签
        sex: vo.sex ?? 0,
        isShiny: vo.isShiny === 1,
        isFirstEdition: vo.isFirstEdition === 1,
        generation: vo.generation ?? null,
    };
}

/** 15-1 / 15-2 的精灵 → 项目内通用的精灵数据（跳转挑战、挖矿时传递） */
export function toElvesRaw(vo: BagAsset): ElvesCreateData {
    const own = ownedElves(vo.assetId);
    const resourceId = String(vo.resourceId ?? '');
    const extra: any = { ...(own?.extra as any) };
    const attr = bagAttrOf(vo);
    // 未同步的字段保留旧数据，不用 null 覆盖。extra.attr 统一存 1~5，和 3-1 一致
    const synced: Record<string, any> = {
        name: vo.name, attr: attr === null ? null : attr + 1, sex: vo.sex, exp: vo.exp, hp: vo.hp, maxHp: vo.hp, power: vo.power,
        rarityTier: vo.rarityTier, isShiny: vo.isShiny, generation: vo.generation,
    };
    Object.keys(synced).forEach(key => {
        if (synced[key] !== null && synced[key] !== undefined) extra[key] = synced[key];
    });
    return {
        id: ElvesEnum[resourceId] ? resourceId : own?.id || legacyResourceId(vo.assetId) || resourceId,
        serverId: vo.assetId,
        lv: vo.lv ?? 1,
        star: elvesStarOf(vo.star),
        extra,
    };
}

const iconCache = new Map<string, SpriteFrame>();

function iconKey(vo: BagAsset): string {
    return `${vo.assetId}:${vo.resourceId ?? ''}:${vo.image ?? ''}`;
}

export function cachedElvesIcon(vo: BagAsset): SpriteFrame | undefined {
    return iconCache.get(iconKey(vo));
}

/** 头像：接口图片 → resourceId 对应的本地头像 → 旧映射。都没有时返回 null，由调用方显示占位图 */
export async function loadElvesIcon(vo: BagAsset): Promise<SpriteFrame | null> {
    const cached = cachedElvesIcon(vo);
    if (cached) return cached;

    const sources: string[] = [];
    const image = vo.image ?? '';
    // 只有文件名（如 1002.png）时不知道目录，跳过；带目录的当作 resources 下的路径
    if (/^https?:\/\//i.test(image)) sources.push(image);
    else if (image.includes('/')) {
        sources.push(image.replace(/^\/+/, '').replace(/\.(png|jpe?g|webp)$/i, '').replace(/\/spriteFrame$/, ''));
    }
    [vo.resourceId, ownedElves(vo.assetId)?.id, legacyResourceId(vo.assetId)].forEach(id => {
        const path = `elves-resource/${id}/avatar`;
        if (id && sources.indexOf(path) < 0) sources.push(path);
    });

    for (const source of sources) {
        const frame = /^https?:\/\//i.test(source)
            ? await loadRemoteFrame(source)
            : await util.resource.loadResource<SpriteFrame>(`${source}/spriteFrame`, SpriteFrame);
        if (frame) {
            iconCache.set(iconKey(vo), frame);
            return frame;
        }
    }
    return null;
}

export function loadRemoteFrame(url: string): Promise<SpriteFrame | null> {
    return new Promise(resolve => {
        assetManager.loadRemote<ImageAsset>(url, (err, image) => {
            if (err) console.warn(`[ElvesView] 头像加载失败: ${url}`, err);
            resolve(err || !image ? null : SpriteFrame.createWithImage(image));
        });
    });
}