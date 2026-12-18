import { _decorator, instantiate, Node, Prefab, resources } from 'cc';
import { BaseSceneUiComponent } from '../common/BaseSceneUiComponent';
import TokenBalance from '../common/TokenBalance';
import type { TokenSymbol } from '../../common/config/contractConfig';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { BalanceSummary } from '../../resources/prefab-resource/wallet/BalanceSummary';
import { ExchangeWarp } from '../../resources/prefab-resource/wallet/ExchangeWarp';
import { PledgeWrap } from '../../resources/prefab-resource/wallet/PledgeWrap';
import { MyPledge } from '../../resources/prefab-resource/wallet/MyPledge';
import { EmptyTip } from '../../resources/prefab-resource/empty-tip/EmptyTip';
import { StakePopup } from './StakePopup';
import { RedeemPopup } from './RedeemPopup';
import { formatTime } from './WalletContract';
import WalletService, { MyPledge as MyPledgeData } from './WalletService';
import { checkBindings, fmt } from '../../resources/prefab-resource/wallet/WalletUtil';
const { ccclass, property } = _decorator;

/**
 * 资产页场景脚本（挂在 Wallet 场景 Canvas/page 上）
 * 只负责加载数据、分发给预制体、打开质押/赎回弹窗、执行领取；
 * 各区域的显示和交互在各自预制体脚本里：
 *   BalanceSummary  顶部余额
 *   ExchangeWarp    代币兑换（SwapPool）
 *   PledgeWrap      可质押资产（StakingPool / StakingPoolERG）
 *   MyPledge        我的质押（赎回 unstake / 领取 claimReward）
 *
 * 编辑器绑定（全部拖到 Canvas/page 上的本组件）：
 *   balanceSummary ← BalanceSummary 预制体实例   exchange ← ExchangeWarp 预制体实例
 *   pledgeWrap     ← Pledge-Wrap 预制体实例      myPledge ← my-pledge-era 预制体实例
 *   myPledgeErg    ← TODO【缺节点】再放一个 my-pledge-era 实例给 ERG 用（可选；不绑时只显示一条质押，ERA 优先）
 *   stakePopup     ← Canvas/Pledge               redeemPopup ← Canvas/redemption
 *   pledgeEmpty    ← 可选：「我的质押」为空时显示的节点；不绑则自动加载 EmptyTip 预制体插到卡片位置
 */
@ccclass('WalletScene')
export class WalletScene extends BaseSceneUiComponent {
    @property({ type: BalanceSummary, tooltip: 'BalanceSummary 预制体实例' }) 
    balanceSummary: BalanceSummary = null!;
    
    @property({ type: ExchangeWarp, tooltip: 'ExchangeWarp 预制体实例' }) 
    exchange: ExchangeWarp = null!;

    @property({ type: PledgeWrap, tooltip: 'Pledge-Wrap 预制体实例' }) 
    pledgeWrap: PledgeWrap = null!;

    @property({ type: MyPledge, tooltip: 'my-pledge-era 预制体实例（第一张）' }) 
    myPledge: MyPledge = null!;

    @property({ type: MyPledge, tooltip: '第二张我的质押（ERA、ERG 都有质押时用，可选）' }) 
    myPledgeErg: MyPledge | null = null;

    @property({ type: StakePopup, tooltip: 'Canvas/Pledge' }) 
    stakePopup: StakePopup = null!;

    @property({ type: RedeemPopup, tooltip: 'Canvas/redemption' }) 
    redeemPopup: RedeemPopup = null!;

    @property({ type: Node, tooltip: '我的质押为空时显示（可选，不绑自动用 EmptyTip 预制体）' })
    pledgeEmpty: Node | null = null;

    private loadingVersion = 0;
    private claiming = false;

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
                this.loadData();
            };
        }
        if (this.pledgeWrap) this.pledgeWrap.onStake = symbol => this.openStake(symbol);
        for (const card of this.pledgeCards()) {
            // 数据回来前先隐藏，避免露出预制体里的占位数字
            card.node.active = false;
            card.onRedeem = data => this.openRedeem(data);
            card.onClaim = data => this.claim(data);
        }
    }

    /** 基类 start() 调用，完成后进度条才走到 100% */
    protected async rerender() {
        await this.loadData();
    }

    // ==================== 数据 ====================

    private async loadData() {
        const version = ++this.loadingVersion;
        const [balanceOk, cfg, pools, mine] = await Promise.all([
            TokenBalance.refresh().catch(() => false),
            WalletService.getSwapConfig().catch(this.logErr('getSwapConfig')),
            WalletService.getPools().catch(this.logErr('getPools')),
            WalletService.getMyPledges().catch(this.logErr('getMyPledges')),
        ]);
        // 页面已销毁，或期间又刷新过一次，以最新一次为准
        if (!this.isValid || version !== this.loadingVersion) return;
        if (cfg) this.exchange?.setConfig(cfg);
        if (pools) this.pledgeWrap?.setPools(pools);
        if (mine) this.renderMyPledges(mine);
        else this.showPledgeEmpty('质押数据加载失败');
        if (!balanceOk || !cfg || !pools || !mine) this.toast('部分数据加载失败，请稍后重试');
    }

    /** 质押按 ERA、ERG 顺序依次填进卡片，多出来的卡片隐藏 */
    private renderMyPledges(list: MyPledgeData[]) {
        const cards = this.pledgeCards();
        cards.forEach((card, i) => {
            const data = list[i] ?? null;
            card.setData(data, data ? this.icon(data.symbol) : null);
        });
        this.showPledgeEmpty(list.length ? null : '暂无质押');
        if (list.length > cards.length) {
            console.warn('[WalletScene] 质押记录比卡片多，未显示：', list.slice(cards.length).map(p => p.symbol));
        }
    }

    /** 「我的质押」空状态：msg 为 null 时隐藏，否则隐藏卡片并显示这段文字 */
    private async showPledgeEmpty(msg: string | null) {
        if (msg !== null) this.pledgeCards().forEach(c => (c.node.active = false));
        const node = msg === null ? this.pledgeEmpty : await this.ensurePledgeEmpty();
        if (!node || !node.isValid) return;
        node.active = msg !== null;
        if (msg !== null) node.getComponent(EmptyTip)?.setMessage(msg);
    }

    private emptyLoading: Promise<Node | null> | null = null;

    /** 没绑定 pledgeEmpty 时，加载 EmptyTip 预制体，插到「我的质押」卡片后面 */
    private ensurePledgeEmpty(): Promise<Node | null> {
        if (this.pledgeEmpty) return Promise.resolve(this.pledgeEmpty);
        const anchor = this.myPledge?.node;
        if (!anchor?.parent) return Promise.resolve(null);
        return this.emptyLoading ??= new Promise(resolve => {
            resources.load('prefab-resource/empty-tip/EmptyTip', Prefab, (err: Error | null, prefab: Prefab) => {
                if (err || !this.isValid || !anchor.isValid) {
                    if (err) console.warn('[WalletScene] 加载 EmptyTip 失败', err);
                    return resolve(null);
                }
                const node = instantiate(prefab);
                anchor.parent!.insertChild(node, anchor.getSiblingIndex() + 1);
                this.pledgeEmpty = node;
                resolve(node);
            });
        });
    }

    private pledgeCards(): MyPledge[] {
        return [this.myPledge, this.myPledgeErg].filter((c): c is MyPledge => !!c);
    }

    private logErr(name: string) {
        return (e: unknown): undefined => {
            console.error(`[WalletScene] ${name} failed`, e);
            return undefined;
        };
    }

    // ==================== 交互 ====================

    private openStake(symbol: TokenSymbol) {
        // 有余额就能打开；弹窗不校验，最低质押额等在 WalletContract.stake 发交易前检查
        const balance = BalanceSummary.amount(symbol);
        if (balance <= 0) return this.toast(`${symbol} 余额不足`);
        if (!this.stakePopup) return;
        const pool = this.pledgeWrap?.getPool(symbol);
        const dailyRate = pool?.dailyRate;
        this.stakePopup.show({
            balance,
            symbol,
            icon: this.icon(symbol) ?? undefined,
            // 名义日收益，未计平方根衰减（见 WalletService.dailyRate 的 TODO）；池信息没有时显示 "--"
            calcDailyIncome: dailyRate == null ? undefined : amount => amount * dailyRate,
            onConfirm: async amount => {
                await WalletService.stake(symbol, amount);
                const lockDays = pool ? Math.ceil(pool.lockDuration / 86400) : 0;
                this.toast(lockDays > 0 ? `质押成功，锁定 ${lockDays} 天` : '质押成功');
                this.loadData();
            },
        });
    }

    private openRedeem(data: MyPledgeData) {
        if (Date.now() < data.unlockAt) {
            return this.toast(`锁定期未满，${formatTime(data.unlockAt)} 后可赎回`);
        }
        if (!this.redeemPopup) return;
        this.redeemPopup.show({
            holdAmount: data.amount,
            symbol: data.symbol,
            icon: this.icon(data.symbol) ?? undefined,
            // 合约赎回时会一次发放全部未领利息，不按赎回比例分摊
            calcReward: () => data.pending,
            onConfirm: async amount => {
                await WalletService.redeem(data.symbol, amount);
                this.toast(data.pending > 0 ? `赎回成功，收益 ${fmt(data.pending)} ${data.symbol} 已一并到账` : '赎回成功');
                this.loadData();
            },
        });
    }

    private async claim(data: MyPledgeData) {
        if (this.claiming) return;
        if (data.pending <= 0) return this.toast('暂无可领取收益');
        this.claiming = true;
        try {
            await WalletService.claim(data.symbol);
            this.toast(`领取成功 ${fmt(data.pending)} ${data.symbol}`);
            this.loadData();
        } catch (e: any) {
            this.toast(e?.message || '领取失败，请重试');
        } finally {
            this.claiming = false;
        }
    }

    // ==================== 工具 ====================

    private icon(symbol: TokenSymbol) {
        return this.balanceSummary?.getIcon(symbol) ?? null;
    }

    private toast(msg: string) {
        ToastManager.show(msg);
    }
}
