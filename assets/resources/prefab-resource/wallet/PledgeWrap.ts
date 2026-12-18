import { _decorator, Component } from 'cc';
import type { TokenSymbol } from '../../../common/config/contractConfig';
import type { StakePool } from '../../../script/wallet/WalletService';
import TokenBalance from '../../../script/common/TokenBalance';
import { BalanceSummary } from './BalanceSummary';
import { PledgeCard } from './PledgeCard';
import { checkBindings } from './WalletUtil';
const { ccclass, property } = _decorator;

/**
 * 可质押资产（挂在 Pledge-Wrap.prefab 根节点）
 * 两张卡片各挂一个 PledgeCard，显示可质押数量（钱包余额，随 TokenBalance 自动刷新），点"质押"回调 onStake(symbol)。
 *
 * 编辑器绑定：
 *   eraCard ← Pledge-ERA 上的 PledgeCard
 *   ergCard ← Pledge-ERG 上的 PledgeCard
 *
 *   pledge.setPools(pools);
 *   pledge.onStake = symbol => this.openStake(symbol);
 */
@ccclass('PledgeWrap')
export class PledgeWrap extends Component {
    @property({ type: PledgeCard, tooltip: 'Pledge-ERA' }) eraCard: PledgeCard = null!;
    @property({ type: PledgeCard, tooltip: 'Pledge-ERG' }) ergCard: PledgeCard = null!;

    onStake: ((symbol: TokenSymbol) => void) | null = null;

    private pools: StakePool[] = [];

    protected onLoad() {
        checkBindings('PledgeWrap', { eraCard: this.eraCard, ergCard: this.ergCard });
        if (this.eraCard) this.eraCard.onStake = () => this.onStake?.('ERA');
        if (this.ergCard) this.ergCard.onStake = () => this.onStake?.('ERG');
        this.render();
        TokenBalance.onChange(this.render, this);
    }

    protected onDestroy() {
        TokenBalance.offChange(this.render, this);
    }

    setPools(pools: StakePool[]) {
        this.pools = pools;
        this.render();
    }

    getPool(symbol: TokenSymbol): StakePool | undefined {
        return this.pools.find(p => p.symbol === symbol);
    }

    private render() {
        this.eraCard?.setData(this.getPool('ERA'), 'ERA Chain', 'ERA', BalanceSummary.text('ERA'), BalanceSummary.amount('ERA') > 0);
        this.ergCard?.setData(this.getPool('ERG'), 'ERG Network', 'ERG', BalanceSummary.text('ERG'), BalanceSummary.amount('ERG') > 0);
    }
}
