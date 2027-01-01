import { _decorator, Button, Label, Sprite, SpriteFrame } from 'cc';
import { formatTime } from '../../../../script/wallet/WalletContract';
import { BaseListItem } from '../../popup-summary/list-pupop/BaseListItem';
import { checkBindings, setFrame, setText, shortAddress } from '../../wallet/WalletUtil';
import { fmtAmount, setIncome } from '../PvpUtil';

const { ccclass, property } = _decorator;

/** 一条挑战记录 */
export interface PvpRecordItemData {
    id: number | string;
    /** null 表示双方是同一钱包，不显示胜负图标 */
    isWin: boolean | null;
    /** 对手钱包地址，传完整地址，显示时自动缩写 */
    address: string;
    /** 挑战时间，毫秒时间戳 */
    time: number;
    /** 报名费，展示用的数量（不是最小单位） */
    fee: number | string;
    /** 净收益，赢为正数、输为负数，例如 18、-18 */
    income: number | string;
    /** 币种，默认 ERA */
    symbol?: string;
    /** 结算交易哈希，查回放用 */
    hash?: string;
    /** 有战报，可以点击回放 */
    canReplay?: boolean;
}

/**
 * 挑战记录列表项，挂在 pvp-chanllenge-record-item 预制体根节点，节点都在编辑器里拖
 *
 *   node.getComponent(PvpChallengeRecordItem)!.setData({
 *       id: 1, isWin: true, address: '0x...', time: Date.now(), fee: 20, income: 18,
 *   });
 */
@ccclass('PvpChallengeRecordItem')
export class PvpChallengeRecordItem extends BaseListItem<PvpRecordItemData> {

    @property({ type: Sprite, tooltip: '胜负图标，拖 result-tag' })
    resultIcon: Sprite | null = null;

    @property({ type: SpriteFrame, tooltip: '胜，拖 ui-resource/pvp-challenge/pvp-win' })
    winFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '败，拖 ui-resource/pvp-challenge/pvp-lose' })
    loseFrame: SpriteFrame | null = null;

    @property({ type: Label, tooltip: '对手地址，拖 addr' })
    addrLabel: Label | null = null;

    @property({ type: Label, tooltip: '时间和报名费，拖 desc' })
    descLabel: Label | null = null;

    @property({ type: Label, tooltip: '净收益数量，拖 num' })
    incomeLabel: Label | null = null;

    @property({ type: Label, tooltip: '净收益说明，拖 token-tip' })
    tipLabel: Label | null = null;

    /** 点击可回放的记录 */
    onReplay: ((data: PvpRecordItemData) => void) | null = null;

    protected onLoad() {
        checkBindings('PvpChallengeRecordItem', {
            resultIcon: this.resultIcon, winFrame: this.winFrame, loseFrame: this.loseFrame, addrLabel: this.addrLabel,
            descLabel: this.descLabel, incomeLabel: this.incomeLabel, tipLabel: this.tipLabel,
        });
        // 点整行看回放，预制体上没有 Button 时自动补上
        if (!this.getComponent(Button)) this.addComponent(Button);
        this.node.on(Button.EventType.CLICK, () => { if (this._data?.canReplay) this.onReplay?.(this._data); }, this);
    }

    /** 不在 ListPopup 里使用时，直接用它填数据 */
    setData(data: PvpRecordItemData) {
        this.refresh(data);
    }

    updateContent(data: PvpRecordItemData) {
        if (!data) return;
        const symbol = data.symbol ?? 'ERA';
        if (this.resultIcon) this.resultIcon.node.active = data.isWin !== null;
        setFrame(this.resultIcon, data.isWin ? this.winFrame : this.loseFrame);
        setText(this.addrLabel, `vs ${shortAddress(data.address)}`);
        setText(this.descLabel, `${formatTime(data.time)}·报名费${fmtAmount(data.fee)} ${symbol}${data.canReplay ? '·可回放' : ''}`);
        setText(this.tipLabel, `净收益 ${symbol}`);
        setIncome(this.incomeLabel, data.income);
    }
}
