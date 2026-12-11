import { _decorator, Node, Label, Sprite, SpriteFrame } from 'cc';
import { BaseListItem } from '../BaseListItem';
const { ccclass, property } = _decorator;

export interface RewardData {
    icon?: SpriteFrame;
    count: number;
}

/** 0=可领取 1=未达成 2=已领取 */
export type ItemState = 0 | 1 | 2;

export interface ListItemData {
    id: number | string;
    title: string;
    rewards?: RewardData[];
    state?: ItemState;
}

@ccclass('RewardView')
export class RewardView {
    @property({ type: Node, tooltip: '奖励整体节点(无奖励时隐藏)' }) root: Node = null!;
    @property(Sprite) icon: Sprite = null!;
    @property(Label) count: Label = null!;
}

/** 「挑战奖励」item,继承 BaseListItem 的示例实现 */
@ccclass('ListItem')
export class ListItem extends BaseListItem<ListItemData> {
    @property(Label) titleLabel: Label = null!;
    @property({ type: [RewardView] }) rewardViews: RewardView[] = [];
    @property({ type: Node, tooltip: '领取按钮(可领取状态显示)' }) btnClaim: Node = null!;
    @property({ type: Node, tooltip: '未达成按钮(置灰)' }) btnLocked: Node = null!;
    @property({ type: Node, tooltip: '已领取印章' }) stampClaimed: Node = null!;

    updateContent(data: ListItemData) {
        this.titleLabel.string = data.title;

        const rewards = data.rewards ?? [];
        this.rewardViews.forEach((v, i) => {
            const r = rewards[i];
            const root = v.root ?? v.icon.node.parent!;
            root.active = !!r;
            if (r) {
                if (r.icon) v.icon.spriteFrame = r.icon;
                v.count.string = String(r.count);
            }
        });

        const state = data.state ?? 0;
        if (this.btnClaim) this.btnClaim.active = state === 0;
        if (this.btnLocked) this.btnLocked.active = state === 1;
        if (this.stampClaimed) this.stampClaimed.active = state === 2;
    }

    /** 外部修改状态,例如领取成功后 setState(2) */
    setState(state: ItemState) {
        this._data.state = state;
        this.refresh();
    }

    /** 在编辑器里把领取按钮的 ClickEvents 指向这个方法 */
    onClickClaim() {
        this.emitClick();
    }
}
