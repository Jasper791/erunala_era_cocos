import { SpriteFrame } from 'cc';
import { util } from '../../common/util/Util';
import type { ElveData } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import type { EquipmentData } from '../../resources/prefab-resource/equipment/EquipmentItem';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { ListPopupManager } from '../../resources/prefab-resource/popup-summary/list-pupop/ListPopupManager';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import ArmsServiceNet from '../../serviceNet/ArmsServiceNet';
import BagServiceNet, { BagAssetType } from '../../serviceNet/BagServiceNet';
import type { BagAsset, BagPage } from '../../serviceNet/BagServiceNet';
import ElvesServiceNet, { ElvesUseScene } from '../../serviceNet/ElvesServiceNet';
import { isElvesBurned } from '../elves/ElvesContract';
import { cachedElvesIcon, loadElvesIcon, loadRemoteFrame, toElvesView } from '../elves/ElvesView';
import { isArmsBurned, isArmsWorn } from './ArmsContract';

/** 穿戴、卸下、融合时选择装备或精灵的弹窗，背包和精灵详情共用 */

const ELVES_ITEM_PATH = 'prefab-resource/elves/elves-item/ElveItem';
const ARMS_ITEM_PATH = 'prefab-resource/equipment/EquipmentItem';
const PAGE_SIZE = 40;
const ARMS_DATA_TIMEOUT = 8000;

// ================= 服务端的装备数据（4-1） =================

/** 有类型和五项属性（hp、ad、addef、ap、apdef），背包接口没有这些字段 */
export function armsDataOf(armsId: string): any {
    return ArmsServiceNet.armsList.find(a => String(a.armsId ?? a.id) === armsId);
}

/** 未同步时返回 0 */
export function armsTypeOf(armsId: string): number {
    return Number(armsDataOf(armsId)?.armsType) || 0;
}

/** 缺少其中某件的数据时重新查一次；断线时查询不会返回，所以限时 */
export async function loadArmsData(armsIds: string[]): Promise<void> {
    if (armsIds.every(armsDataOf)) return;
    let timer: ReturnType<typeof setTimeout>;
    await Promise.race([
        ArmsServiceNet.queryArmsAll(),
        new Promise<void>(resolve => { timer = setTimeout(resolve, ARMS_DATA_TIMEOUT); }),
    ]);
    clearTimeout(timer!);
}

// ================= 弹窗 =================

/** 选一只空闲精灵，返回编号；关闭弹窗返回 null */
export function pickIdleElves(): Promise<string | null> {
    // 服务端没有「穿戴」场景，合成场景同样只返回空闲精灵
    const query = (page: number) => ElvesServiceNet.queryElvesByScene(ElvesUseScene.Merge, page, PAGE_SIZE);
    return pick<ElveData>('选择精灵', '暂无空闲的精灵', ELVES_ITEM_PATH, pager(query, vo => !isElvesBurned(vo.assetId), async vo => {
        await loadElvesIcon(vo);
        return { ...toElvesView(vo), icon: cachedElvesIcon(vo) };
    }));
}

/** 选一件没有穿戴的装备，返回编号；关闭弹窗返回 null */
export function pickArms(title: string, emptyText: string, filter: (vo: BagAsset) => boolean = () => true): Promise<string | null> {
    const query = (page: number) => BagServiceNet.queryPage(BagAssetType.Equipment, page, PAGE_SIZE);
    const usable = (vo: BagAsset) => !isArmsBurned(vo.assetId) && !isArmsWorn(vo.assetId, vo.wear) && filter(vo);
    return pick<EquipmentData>(title, emptyText, ARMS_ITEM_PATH, pager(query, usable, toArmsItem));
}

/** 从已穿戴的装备里选一件 */
export function pickWornArms(title: string, armsIds: string[]): Promise<string | null> {
    let loaded = false;
    return pick<EquipmentData>(title, '', ARMS_ITEM_PATH, async () => {
        if (loaded) return [];
        const items = await Promise.all(armsIds.map(async id => {
            // 查不到详情时也要能选中，只是没有图标
            const vo = await BagServiceNet.queryDetail(BagAssetType.Equipment, id)
                .catch((): BagAsset => ({ assetType: BagAssetType.Equipment, assetId: id, quantity: '1' }));
            return toArmsItem(vo);
        }));
        loaded = true;
        return items;
    });
}

async function toArmsItem(vo: BagAsset): Promise<EquipmentData> {
    return {
        id: vo.assetId,
        icon: await loadArmsIcon(vo) ?? undefined,   // 没有图标时保留预制体默认图
        level: Math.min(5, Math.max(1, vo.rarityTier ?? 1)),   // 只决定背景图
        checkable: false,
    };
}

const iconCache = new Map<string, SpriteFrame | null>();

async function loadArmsIcon(vo: BagAsset): Promise<SpriteFrame | null> {
    const image = vo.image ?? '';
    // 只有文件名（如 1002.png）时不知道目录，跳过
    if (!image.includes('/')) return null;
    if (iconCache.has(image)) return iconCache.get(image)!;
    const path = image.replace(/^\/+/, '').replace(/\.(png|jpe?g|webp)$/i, '').replace(/\/spriteFrame$/, '');
    const frame = /^https?:\/\//i.test(image)
        ? await loadRemoteFrame(image)
        : await util.resource.loadResource<SpriteFrame>(`${path}/spriteFrame`, SpriteFrame);
    iconCache.set(image, frame);
    return frame;
}

/** 按页查询；一页过滤后为空时接着查下一页，避免弹窗误以为没有更多。返回 [] 表示查完 */
function pager<T>(query: (page: number) => Promise<BagPage>, filter: (vo: BagAsset) => boolean, toItem: (vo: BagAsset) => Promise<T>) {
    const seen = new Set<string>();   // 翻页期间数据变动可能重复
    let page = 0;
    let hasMore = true;
    return async (): Promise<T[]> => {
        while (hasMore) {
            const result = await query(page + 1);
            page = result.current;
            hasMore = result.list.length > 0 && result.current * result.size < result.total;
            const list = result.list.filter(vo => !seen.has(vo.assetId) && filter(vo));
            list.forEach(vo => seen.add(vo.assetId));
            if (list.length) return Promise.all(list.map(toItem));
        }
        return [];
    };
}

async function pick<T extends { id: number | string }>(
    title: string, emptyText: string, itemPrefabPath: string, next: () => Promise<T[]>,
): Promise<string | null> {
    const items = await LoadingManager.run(next, '加载中');
    return new Promise(resolve => {
        void ListPopupManager.show<T>({
            title,
            emptyText,
            itemPrefabPath,
            items,
            layout: 'grid',
            gridColumns: 4,
            gridGap: 20,
            onLoadMore: async () => {
                try {
                    return await next();
                } catch (e) {
                    ToastManager.show(`加载失败：${e instanceof Error ? e.message : e}`);
                    return [];
                }
            },
            onItemClick: data => {
                resolve(String(data.id));
                ListPopupManager.close();
            },
            onClose: () => resolve(null),
        }).then(popup => { if (!popup) resolve(null); });
    });
}
