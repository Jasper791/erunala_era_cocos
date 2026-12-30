import { _decorator, Component, Enum, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

/** 收获奖励的代币类型，数值与 CoinType 一致 */
export enum HarvestRewardType {
    ERA = 0,
    ERG = 1,
}

/** 收获奖励格子的数据 */
export interface HarvestRewardData {
    type: HarvestRewardType;
    /** 展示用的数量，小数较多时传字符串 */
    amount: string | number;
}

/**
 * 收获奖励格子：代币图标 + 数量，挂在 harvest-item 预制体根节点
 *
 *   node.getComponent(HarvestRewardItem)!.setData({ type: HarvestRewardType.ERA, amount: '12.5' });
 */
@ccclass('HarvestRewardItem')
export class HarvestRewardItem extends Component {

    @property({ type: Sprite, tooltip: '代币图标，拖 token-icon' })
    tokenIcon: Sprite | null = null;

    @property({ type: Label, tooltip: '数量，拖 token-num' })
    tokenNum: Label | null = null;

    @property({ type: SpriteFrame, tooltip: 'ERA 图标' })
    eraIcon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: 'ERG 图标' })
    ergIcon: SpriteFrame | null = null;

    @property({ type: Enum(HarvestRewardType), visible: false })
    private _type: HarvestRewardType = HarvestRewardType.ERA;

    @property({ type: Enum(HarvestRewardType), tooltip: '代币类型，切换后图标跟着变' })
    get type(): HarvestRewardType { return this._type; }
    set type(value: HarvestRewardType) {
        this._type = value;
        this.refreshIcon();
    }

    setData(data: HarvestRewardData) {
        this.type = data.type;
        if (this.tokenNum) this.tokenNum.string = String(data.amount);
    }

    private refreshIcon() {
        const frame = this.iconOf(this._type);
        // 图标没配置时保留预制体里的图
        if (this.tokenIcon && frame) this.tokenIcon.spriteFrame = frame;
    }

    private iconOf(type: HarvestRewardType): SpriteFrame | null {
        switch (type) {
            case HarvestRewardType.ERA: return this.eraIcon;
            case HarvestRewardType.ERG: return this.ergIcon;
            default: return null;
        }
    }
}
