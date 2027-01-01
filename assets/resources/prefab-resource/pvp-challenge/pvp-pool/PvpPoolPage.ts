import { _decorator, Label } from 'cc';
import { setText } from '../../wallet/WalletUtil';
import { PvpPagedList } from '../PvpPagedList';
import type { PagedData } from '../PvpPagedList';
import { PvpChallengePoolItem } from './PvpChallengePoolItem';
import type { PvpPoolItemData } from './PvpChallengePoolItem';

const { ccclass, property } = _decorator;

/**
 * PVP 挑战池页，挂在 pvp-pool 预制体根节点，节点都在编辑器里拖
 *
 *   const page = node.getComponent(PvpPoolPage)!;
 *   page.loader = pageNum => 查接口(pageNum);        // pageNum 从 1 开始，返回 { total, list }
 *   page.onChallenge = data => this.challenge(data);
 *   await page.reload();                             // 挑战结束后也调它刷新
 */
@ccclass('PvpPoolPage')
export class PvpPoolPage extends PvpPagedList<PvpPoolItemData, PvpChallengePoolItem> {

    @property({ type: Label, tooltip: '可挑战的布阵数量，拖 tip/Node/total' })
    totalLabel: Label | null = null;

    /** 点击某一项的「挑战」 */
    onChallenge: ((data: PvpPoolItemData) => void) | null = null;

    protected readonly itemType = PvpChallengePoolItem;
    protected readonly emptyText = '暂无可挑战的布阵';

    protected requiredBindings(): Record<string, unknown> {
        return { totalLabel: this.totalLabel, ...super.requiredBindings() };
    }

    protected onItemCreated(item: PvpChallengePoolItem) {
        item.onChallenge = data => this.onChallenge?.(data);
    }

    protected onPageLoaded(data: PagedData<PvpPoolItemData>) {
        setText(this.totalLabel, String(data.challengeable ?? data.total));
    }
}
