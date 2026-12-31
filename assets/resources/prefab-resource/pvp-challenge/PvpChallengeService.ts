import type { PvpRecordItemData } from './challenge-record/PvpChallengeRecordItem';
import type { MyFormationItemData } from './formation/MyFormationItem';
import type { PagedData } from './PvpPagedList';
import type { PvpPoolItemData } from './pvp-pool/PvpChallengePoolItem';

/**
 * PVP 挑战的数据接口。
 * TODO【缺接口】后端接口还没给，查询先返回空数据，操作先抛错提示；拿到文档后只改这个文件，页面不用动。
 */
export default class PvpChallengeService {
    /** 挑战池，pageNum 从 1 开始 */
    static async queryPool(_pageNum: number): Promise<PagedData<PvpPoolItemData>> {
        return { total: 0, list: [] };
    }

    /** 我的挑战记录，pageNum 从 1 开始 */
    static async queryRecords(_pageNum: number): Promise<PagedData<PvpRecordItemData>> {
        return { total: 0, list: [] };
    }

    /** 我的防守布阵，没有时返回 null */
    static async queryMyFormation(): Promise<MyFormationItemData | null> {
        return null;
    }

    /** 调整防守布阵的报名费 */
    static async updateFee(_id: number | string, _fee: number): Promise<void> {
        throw new Error('接口还未接入');
    }

    static async deleteFormation(_id: number | string): Promise<void> {
        throw new Error('接口还未接入');
    }
}
