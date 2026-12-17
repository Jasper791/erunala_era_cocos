import BlindBoxServiceNet from '../../serviceNet/BlindBoxServiceNet';
import type { BlindBoxOwnRecord } from '../../serviceNet/BlindBoxServiceNet';

/** 玩家按链上 boxIdText 持有的盲盒数量 */
export type BlindBoxOwnMap = Record<string, string>;

/** 从 9-7 查询玩家持有的盲盒列表 */
export async function fetchBlindBoxRecords(): Promise<BlindBoxOwnRecord[]> {
    return BlindBoxServiceNet.queryMyBlindBoxAll();
}
