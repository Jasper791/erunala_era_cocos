import { _decorator } from 'cc';
import { PvpPagedList } from '../PvpPagedList';
import { PvpChallengeRecordItem } from './PvpChallengeRecordItem';
import type { PvpRecordItemData } from './PvpChallengeRecordItem';

const { ccclass } = _decorator;

/**
 * PVP 挑战记录列表，挂在 pvp-record-content 预制体根节点，节点都在编辑器里拖
 *
 *   const record = node.getComponent(PvpRecordContent)!;
 *   record.loader = pageNum => 查接口(pageNum);   // pageNum 从 1 开始，返回 { total, list }
 *   await record.reload();
 */
@ccclass('PvpRecordContent')
export class PvpRecordContent extends PvpPagedList<PvpRecordItemData, PvpChallengeRecordItem> {
    protected readonly itemType = PvpChallengeRecordItem;
    protected readonly emptyText = '暂无挑战记录';
}
