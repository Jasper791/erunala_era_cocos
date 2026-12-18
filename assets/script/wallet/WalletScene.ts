import { _decorator } from 'cc';
import { BaseSceneUiComponent } from '../common/BaseSceneUiComponent';
import TokenBalance from '../common/TokenBalance';
import type { TokenSymbol } from '../../common/config/contractConfig';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { BalanceSummary } from '../../resources/prefab-resource/wallet/BalanceSummary';
import { ExchangeWarp } from '../../resources/prefab-resource/wallet/ExchangeWarp';
import { PledgeWrap } from '../../resources/prefab-resource/wallet/PledgeWrap';
import { MyPledge } from '../../resources/prefab-resource/wallet/MyPledge';
import { StakePopup } from './StakePopup';
import { RedeemPopup } from './RedeemPopup';
import WalletService, { MyPledge as MyPledgeData } from './WalletService';
import { checkBindings } from '../../resources/prefab-resource/wallet/WalletUtil';
const { ccclass, property } = _decorator;

/**
 * 资产页场景脚本（挂在 Wallet 场景 Canvas/page 上）
 * 只负责加载数据、分发给四个预制体、打开质押/赎回弹窗；
 * 各区域的显示和交互在各自预制体脚本里：
 *   BalanceSummary  顶部余额
 *   ExchangeWarp    代币兑换
 *   PledgeWrap      可质押资产
 *   MyPledge        我的质押
 *
 * 编辑器绑定（全部拖到 Canvas/page 上的本组件）：
 *   balanceSummary ← BalanceSummary 预制体实例   exchange ← ExchangeWarp 预制体实例
 *   pledgeWrap     ← Pledge-Wrap 预制体实例      myPledge ← my-pledge-era 预制体实例
 *   stakePopup     ← Canvas/Pledge               redeemPopup ← Canvas/redemption
 */
@ccclass('WalletScene')
export class WalletScene extends BaseSceneUiComponent {
    @property({ type: BalanceSummary, tooltip: 'BalanceSummary 预制体实例' }) balanceSummary: BalanceSummary = null!;
    @property({ type: ExchangeWarp, tooltip: 'ExchangeWarp 预制体实例' }) exchange: ExchangeWarp = null!;
    @property({ type: PledgeWrap, tooltip: 'Pledge-Wrap 预制体实例' }) pledgeWrap: PledgeWrap = null!;
    @property({ type: MyPledge, tooltip: 'my-pledge-era 预制体实例' }) myPledge: MyPledge = null!;
    @property({ type: StakePopup, tooltip: 'Canvas/Pledge' }) stakePopup: StakePopup = null!;
    @property({ type: RedeemPopup, tooltip: 'Canvas/redemption' }) redeemPopup: RedeemPopup = null!;

    // 基类 start() 负责加载进度条，这里不覆盖 start
    protected onLoad() {
        checkBindings('WalletScene', {
            balanceSummary: this.balanceSummary, exchange: this.exchange, pledgeWrap: this.pledgeWrap,
            myPledge: this.myPledge, stakePopup: this.stakePopup, redeemPopup: this.redeemPopup,
        });

        if (this.stakePopup) this.stakePopup.node.active = false;
        if (this.redeemPopup) this.redeemPopup.node.active = false;

        if (this.exchange) {
            this.exchange.onToast = msg => this.toast(msg);
            this.exchange.onExchange = async (from, amount) => {
                await WalletService.swap(from, amount);
                this.toast('兑换成功');
                await TokenBalance.refresh();
            };
        }
        if (this.pledgeWrap) this.pledgeWrap.onStake = symbol => this.openStake(symbol);
        if (this.myPledge) this.myPledge.onRedeem = data => this.openRedeem(data);
    }

    /** 基类 start() 调用，完成后进度条才走到 100% */
    protected async rerender() {
        await this.loadData();
    }

    // ==================== 数据 ====================

    private async loadData() {
        const [balanceOk, cfg, pools, mine] = await Promise.all([
            TokenBalance.refresh().catch(() => false),
            WalletService.getSwapConfig().catch(this.logErr('getSwapConfig')),
            WalletService.getPools().catch(this.logErr('getPools')),
            WalletService.getMyPledge().catch(this.logErr('getMyPledge')),
        ]);
        if (!this.isValid) return;
        if (cfg) this.exchange?.setConfig(cfg);
        if (pools) this.pledgeWrap?.setPools(pools);
        if (mine !== undefined) this.myPledge?.setData(mine, mine ? this.icon(mine.symbol) : null);
        if (!balanceOk || !cfg || !pools || mine === undefined) this.toast('部分数据加载失败，请稍后重试');
    }

    private logErr(name: string) {
        return (e: unknown): undefined => {
            console.error(`[WalletScene] ${name} failed`, e);
            return undefined;
        };
    }

    // ==================== 弹窗 ====================

    private openStake(symbol: TokenSymbol) {
        const pool = this.pledgeWrap?.getPool(symbol);
        if (!pool) return this.toast('质押池信息加载中');
        if (!this.stakePopup) return;
        this.stakePopup.show({
            balance: BalanceSummary.amount(symbol),
            symbol,
            icon: this.icon(symbol) ?? undefined,
            minAmount: pool.minAmount,
            dailyRate: pool.apy / 100 / 365,
            onConfirm: async amount => {
                await WalletService.stake(symbol, amount);
                this.toast('质押成功');
                this.loadData();
            },
        });
    }

    private openRedeem(data: MyPledgeData) {
        if (!this.redeemPopup) return;
        this.redeemPopup.show({
            holdAmount: data.amount,
            symbol: data.symbol,
            icon: this.icon(data.symbol) ?? undefined,
            totalReward: data.total,
            onConfirm: async amount => {
                await WalletService.redeem(data.symbol, amount);
                this.toast('赎回成功');
                this.loadData();
            },
        });
    }

    // ==================== 工具 ====================

    private icon(symbol: TokenSymbol) {
        return this.balanceSummary?.getIcon(symbol) ?? null;
    }

    private toast(msg: string) {
        ToastManager.show(msg);
    }
}
