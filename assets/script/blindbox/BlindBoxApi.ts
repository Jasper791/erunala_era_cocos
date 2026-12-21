import BlindBoxServiceNet from '../../serviceNet/BlindBoxServiceNet';
import type { BlindBoxOwnRecord } from '../../serviceNet/BlindBoxServiceNet';

/** 玩家按链上 boxIdText 持有的盲盒数量 */
export type BlindBoxOwnMap = Record<string, string>;

/** boxIdText → 该盲盒能开出的奖品类型；盲盒配置很少变化，整局游戏共用 */
const prizeTypes = new Map<string, number[]>();

/** 从 9-7 查询玩家持有的盲盒列表，并准备好它们的奖品类型 */
export async function fetchBlindBoxRecords(): Promise<BlindBoxOwnRecord[]> {
    const records = await BlindBoxServiceNet.queryMyBlindBoxAll();
    await loadPrizeTypes(records.map(record => record.boxIdText));
    return records;
}

/** 盲盒能否开出指定类型；类型没查到时返回 true，开盒前还会由 9-9 再校验一次 */
export function canOpenPrize(boxIdText: string, prizeType: number): boolean {
    return prizeTypes.get(boxIdText)?.includes(prizeType) ?? true;
}

/** 盲盒能开出的奖品类型（去重）；还没查到时为空数组 */
export function getPrizeTypes(boxIdText: string): number[] {
    return prizeTypes.get(boxIdText) ?? [];
}

/** 9-7 不返回奖品类型：先用 9-4 商城列表一次查全，停售的盲盒再逐个查 9-9 */
export async function loadPrizeTypes(boxIds: string[]): Promise<void> {
    const missing = () => boxIds.filter(id => !prizeTypes.has(id));
    const save = (id: string, list: any[] | undefined) => {
        const types = (list ?? []).map(item => Number(item.prizeType)).filter(type => type > 0);
        if (types.length > 0) prizeTypes.set(id, Array.from(new Set(types)));
    };

    if (missing().length === 0) return;
    try {
        (await BlindBoxServiceNet.queryBoxList()).forEach(box => save(box.boxIdText, box.prizeList));
    } catch (err) {
        console.warn('[BlindBoxApi] 查询盲盒列表失败', err);
    }
    for (const id of missing()) {
        try {
            save(id, (await BlindBoxServiceNet.queryBoxDetail(id)).prizeTypes);
        } catch (err) {
            console.warn(`[BlindBoxApi] 查询盲盒 ${id} 的奖品类型失败`, err);
        }
    }
}
