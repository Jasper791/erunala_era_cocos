import { _decorator, Component, Label, Button } from 'cc';
import type { StakePool } from '../../../script/wallet/WalletService';
import { checkBindings, fmt, numOrDash, setText } from './WalletUtil';
const { ccclass, property } = _decorator;

/**
 * 单张质押卡片（挂在 Pledge-Wrap 下的 Pledge-ERA、Pledge-ERG 节点上）
 *
 * 编辑器绑定：
 *   nameLabel ← Label        symbolLabel ← symbol（没绑 balanceLabel 时在这里显示 "12,389.00 ERA"）
 *   balanceLabel ← 可选，单独显示可质押数量的节点（预制体里暂无）
 *   yesterdayValue ← yesterday/Value   totalValue ← summary/Value   apyValue ← ary/Value
 *   stakeBtn ← pledge-btn
 */
@ccclass('PledgeCard')
export class PledgeCard extends Component {
    @property({ type: Label, tooltip: 'Label 卡片标题' }) nameLabel: Label = null!;
    @property({ type: Label, tooltip: 'symbol' }) symbolLabel: Label = null!;
    @property({ type: Label, tooltip: '可质押数量（可选，不绑则显示在 symbol 上）' }) balanceLabel: Label | null = null;
    @property({ type: Label, tooltip: 'yesterday/Value 昨日收益' }) yesterdayValue: Label = null!;
    @property({ type: Label, tooltip: 'summary/Value 累计收益' }) totalValue: Label = null!;
    @property({ type: Label, tooltip: 'ary/Value APY' }) apyValue: Label = null!;
    @property({ type: Button, tooltip: 'pledge-btn' }) stakeBtn: Button = null!;

    /** 点"质押"时回调，由 PledgeWrap 设置 */
    onStake: (() => void) | null = null;

    protected onLoad() {
        checkBindings(`PledgeCard(${this.node.name})`, {
            nameLabel: this.nameLabel, symbolLabel: this.symbolLabel, yesterdayValue: this.yesterdayValue,
            totalValue: this.totalValue, apyValue: this.apyValue, stakeBtn: this.stakeBtn,
        });
        this.stakeBtn?.node.on(Button.EventType.CLICK, this.onClickStake, this);
    }

    protected onDestroy() {
        if (this.stakeBtn?.isValid) this.stakeBtn?.node?.targetOff(this);
    }

    /**
     * pool 为空时收益显示 "--"；质押按钮只看余额，有余额就能点
     * @param balance 可质押数量（钱包余额）显示文字，还没查到时传 "--"
     * @param canStake 余额是否大于 0
     */
    setData(pool: StakePool | undefined, defaultName: string, symbol: string, balance: string, canStake: boolean) {
        setText(this.nameLabel, pool?.name ?? defaultName);
        if (this.balanceLabel) {
            setText(this.symbolLabel, symbol);
            setText(this.balanceLabel, `${balance} ${symbol}`);
        } else {
            setText(this.symbolLabel, `${balance} ${symbol}`);
        }
        // 昨日收益合约暂无数据（见 WalletService 的 TODO【缺字段】），为 null 时显示 "--"
        setText(this.yesterdayValue, numOrDash(pool?.yesterday));
        setText(this.totalValue, numOrDash(pool?.total));
        setText(this.apyValue, pool?.apy != null ? `${fmt(pool.apy, 1)}%` : '--');
        if (this.stakeBtn) this.stakeBtn.interactable = canStake;
    }

    private onClickStake() {
        this.onStake?.();
    }
}
