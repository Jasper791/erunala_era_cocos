import { _decorator, Component, Label, Button } from 'cc';
import type { StakePool } from '../../../script/wallet/WalletService';
import { checkBindings, fmt, setText } from './WalletUtil';
const { ccclass, property } = _decorator;

/**
 * 单张质押卡片（挂在 Pledge-Wrap 下的 Pledge-ERA、Pledge-ERG 节点上）
 *
 * 编辑器绑定：
 *   nameLabel ← Label        symbolLabel ← symbol
 *   yesterdayValue ← yesterday/Value   totalValue ← summary/Value   apyValue ← ary/Value
 *   stakeBtn ← pledge-btn
 */
@ccclass('PledgeCard')
export class PledgeCard extends Component {
    @property({ type: Label, tooltip: 'Label 卡片标题' }) nameLabel: Label = null!;
    @property({ type: Label, tooltip: 'symbol' }) symbolLabel: Label = null!;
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
        this.stakeBtn?.node?.targetOff(this);
    }

    /** pool 为空时显示 "--" 并禁用按钮 */
    setData(pool: StakePool | undefined, defaultName: string, symbol: string) {
        setText(this.nameLabel, pool?.name ?? defaultName);
        setText(this.symbolLabel, symbol);
        setText(this.yesterdayValue, pool ? fmt(pool.yesterday) : '--');
        setText(this.totalValue, pool ? fmt(pool.total) : '--');
        setText(this.apyValue, pool ? `${fmt(pool.apy, 1)}%` : '--');
        if (this.stakeBtn) this.stakeBtn.interactable = !!pool;
    }

    private onClickStake() {
        this.onStake?.();
    }
}
