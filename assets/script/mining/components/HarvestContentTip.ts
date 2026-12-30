import { _decorator, Component, instantiate, Label, Layout, Node, Prefab, RichText } from 'cc';
import { HarvestRewardItem } from '../../../resources/prefab-resource/mining/HarvestRewardItem';
import type { HarvestRewardData } from '../../../resources/prefab-resource/mining/HarvestRewardItem';

const { ccclass, property } = _decorator;

/** 收获确认弹窗的数据 */
export interface HarvestTipData {
    /** 名字（单个精灵名 / "全部精灵"） */
    name: string;
    /** 本次收获的奖励，为空时不显示奖励区 */
    rewards: HarvestRewardData[];
    /** 是否一键收获（影响底部提示文案） */
    isAll?: boolean;
}

/**
 * 收获确认弹窗内容，挂在 harvest-content-tip 预制体根节点，节点都在属性检查器里手动绑定
 *
 *   const node = instantiate(prefab);
 *   node.getComponent(HarvestContentTip)!.setData({ name, rewards: [{ type: HarvestRewardType.ERA, amount: '12.5' }] });
 *   DialogManager.show({ title: '收获确认', contentNode: node });
 */
@ccclass('HarvestContentTip')
export class HarvestContentTip extends Component {

    @property({ type: RichText, tooltip: '顶部文字「名字 本次收获」，拖 RichText' })
    richText: RichText | null = null;

    @property({ type: Node, tooltip: '奖励容器，拖 wrap' })
    wrap: Node | null = null;

    @property({ type: Label, tooltip: '底部提示，拖 tips' })
    tipsLabel: Label | null = null;

    @property({ type: Prefab, tooltip: '单个奖励的预制体，根节点要挂 HarvestRewardItem，拖 harvest-reward-tem' })
    rewardPrefab: Prefab | null = null;

    @property({ tooltip: '名字高亮色' })
    nameColor = '#2e9e4f';

    @property({ tooltip: '一键收获的提示文案' })
    tipsAll = '收获后收益将转入钱包，所有NFT将继续保持挖矿状态';

    @property({ tooltip: '单个收获的提示文案' })
    tipsOne = '收获后收益将转入钱包，该NFT将继续保持挖矿状态';

    /** 填充弹窗内容，可在节点加入场景前调用 */
    setData(data: HarvestTipData) {
        this.checkBindings();
        if (this.richText) this.richText.string = `<color=${this.nameColor}>${data.name}</color> 本次收获`;
        if (this.tipsLabel) this.tipsLabel.string = data.isAll ? this.tipsAll : this.tipsOne;
        this.renderRewards(data.rewards);
    }

    private renderRewards(rewards: HarvestRewardData[]) {
        const { wrap, rewardPrefab } = this;
        if (!wrap) return;
        wrap.destroyAllChildren();
        wrap.removeAllChildren();
        wrap.active = rewards.length > 0;
        if (!rewardPrefab) return;

        for (const reward of rewards) {
            const node = instantiate(rewardPrefab);
            node.parent = wrap;
            const item = node.getComponent(HarvestRewardItem);
            if (item) item.setData(reward);
            else console.error('[HarvestContentTip] rewardPrefab 根节点缺少 HarvestRewardItem 组件');
        }
        wrap.getComponent(Layout)?.updateLayout();
    }

    private checkBindings() {
        const missing = (['richText', 'wrap', 'tipsLabel', 'rewardPrefab'] as const).filter(key => !this[key]);
        if (missing.length) console.error(`[HarvestContentTip] 请在属性检查器中绑定: ${missing.join('、')}`);
    }
}
