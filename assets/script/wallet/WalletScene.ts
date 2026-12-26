import { _decorator, instantiate, Layout, Node, Prefab, resources } from 'cc';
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
 *   pledgeWrap     ← Pledge-Wrap 预制体实例
 *   myPledgeWrap   ← content/my-pledge-wrap（「我的质押」外层容器，带 Layout）；不绑时按节点名自动查找
 *   myPledgePrefab ← my-pledge 预制体；不绑时从 resources/prefab-resource/wallet/my-pledge 加载
 *                    运行时在容器里按 ERA、ERG 各生成一张，没质押的隐藏
 *   emptyTip       ← EmptyTip 预制体实例，两种代币都没质押时显示
 *   stakePopup     ← Canvas/Pledge               redeemPopup ← Canvas/redemption
 */
@ccclass('WalletScene')
export class WalletScene extends BaseSceneUiComponent {
    @property({ type: BalanceSummary, tooltip: 'BalanceSummary 预制体实例' }) 
    balanceSummary: BalanceSummary = null!;
    
    @property({ type: ExchangeWarp, tooltip: 'ExchangeWarp 预制体实例' }) 
    exchange: ExchangeWarp = null!;

    @property({ type: PledgeWrap, tooltip: 'Pledge-Wrap 预制体实例' }) 
    pledgeWrap: PledgeWrap = null!;

    @property({ type: Node, tooltip: '「我的质押」外层容器 content/my-pledge-wrap（不绑按名字查找）' })
    myPledgeWrap: Node | null = null;

    @property({ type: Prefab, tooltip: 'my-pledge 预制体（不绑从 resources 加载）' })
    myPledgePrefab: Prefab | null = null;

    @property({ type: Node, tooltip: 'EmptyTip 实例，ERA、ERG 都没质押时显示' })
    emptyTip: Node | null = null;

    @property({ type: StakePopup, tooltip: 'Canvas/Pledge' }) 
    stakePopup: StakePopup = null!;

    @property({ type: RedeemPopup, tooltip: 'Canvas/redemption' }) 
    redeemPopup: RedeemPopup = null!;

    /** 「我的质押」卡片，ERA、ERG 各一张，运行时生成 */
    private pledgeCards = new Map<TokenSymbol, MyPledge>();

    private loadingVersion = 0;
    private claiming = false;

    // 基类 start() 负责加载进度条，这里不覆盖 start
    protected onLoad() {
        checkBindings('WalletScene', {
            balanceSummary: this.balanceSummary, exchange: this.exchange, pledgeWrap: this.pledgeWrap,
            stakePopup: this.stakePopup, redeemPopup: this.redeemPopup,
        });

        if (this.stakePopup) this.stakePopup.node.active = false;
        if (this.redeemPopup) this.redeemPopup.node.active = false;
        if (this.emptyTip) this.emptyTip.active = false; // 数据回来前不显示

        if (this.exchange) {
            this.exchange.onToast = msg => this.toast(msg);
            this.exchange.onExchange = async (from, amount) => {
                await WalletService.swap(from, amount);
                this.toast('兑换成功');
                this.loadData();
            };
        }
        if (this.pledgeWrap) this.pledgeWrap.onStake = symbol => this.openStake(symbol);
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
            this.ensurePledgeCards(),
        ]);
        console.log('pledgeWrap',pools,'MyPledges',mine)
        // 页面已销毁，或期间又刷新过一次，以最新一次为准
        if (!this.isValid || version !== this.loadingVersion) return;
        if (cfg) this.exchange?.setConfig(cfg);
        if (pools) this.pledgeWrap?.setPools(pools);
        // 加载失败时保持原样，不能当成"没有质押"
        if (mine) this.renderMyPledges(mine);
        if (!balanceOk || !cfg || !pools || !mine) this.toast('部分数据加载失败，请稍后重试');
    }

    /** 只显示有质押的代币；都没有时显示 emptyTip */
    private renderMyPledges(list: MyPledgeData[]) {
        for (const symbol of PLEDGE_SYMBOLS) {
            const data = list.find(p => p.symbol === symbol) ?? null;
            this.pledgeCards.get(symbol)?.setData(data, this.icon(symbol));
        }
        const isEmpty = list.length === 0;
        if (this.emptyTip) this.emptyTip.active = isEmpty;
        // 没有可见子节点时 Layout 会算出负高度，把容器一起隐藏；emptyTip 放在容器里时除外
        const wrap = this.myPledgeWrap;
        if (wrap) wrap.active = !isEmpty || !!this.emptyTip?.isChildOf(wrap);
    }

    private cardsLoading: Promise<void> | null = null;

    /** 在 my-pledge-wrap 容器里按 ERA、ERG 顺序各生成一张 my-pledge 卡片（只生成一次） */
    private ensurePledgeCards(): Promise<void> {
        return this.cardsLoading ??= (async () => {
            const wrap = this.myPledgeWrap ?? findByName(this.node.scene ?? this.node, 'my-pledge-wrap');
            if (!wrap) return console.warn('[WalletScene] 找不到「我的质押」容器 my-pledge-wrap');
            this.myPledgeWrap = wrap;
            // 容器里在编辑器放好的 my-pledge 先复用（按顺序给 ERA、ERG），不够再用预制体生成，多余的删掉
            const placed = wrap.children.map(n => n.getComponent(MyPledge)).filter((c): c is MyPledge => !!c);
            placed.slice(PLEDGE_SYMBOLS.length).forEach(c => c.node.destroy());
            const need = PLEDGE_SYMBOLS.length - placed.length;
            const prefab = need > 0 ? this.myPledgePrefab ?? await loadPrefab('prefab-resource/wallet/my-pledge') : null;
            if (!this.isValid || !wrap.isValid) return;
            for (const [i, symbol] of PLEDGE_SYMBOLS.entries()) {
                let card: MyPledge | null = placed[i] ?? null;
                if (!card && prefab) {
                    const node = instantiate(prefab);
                    card = node.getComponent(MyPledge);
                    if (!card) {
                        console.warn('[WalletScene] my-pledge 预制体根节点上没有 MyPledge 组件');
                        node.destroy();
                        break;
                    }
                    node.active = false;
                    wrap.addChild(node);
                }
                if (!card) break;
                card.node.active = false; // 有质押数据时由 setData 显示
                card.node.name = `my-pledge-${symbol.toLowerCase()}`;
                card.onRedeem = data => this.openRedeem(data);
                card.onClaim = data => this.claim(data);
                this.pledgeCards.set(symbol, card);
            }
            // 容器高度要跟着卡片走，ScrollView 的 content 才能算对高度（场景里 my-pledge-wrap 的 Layout 是 NONE、高度 0）
            const layout = wrap.getComponent(Layout);
            if (layout) {
                if (layout.resizeMode === Layout.ResizeMode.NONE) layout.resizeMode = Layout.ResizeMode.CONTAINER;
                layout.updateLayout();
            }
        })();
    }

    private logErr(name: string) {
        return (e: unknown): undefined => {
            console.error(`[WalletScene] ${name} failed`, e);
            return undefined;
        };
    }

    // ==================== 交互 ====================

    private openStake(symbol: TokenSymbol) {
        // 有余额就能打开；弹窗不校验，点确认时在下面的 onConfirm 检查，WalletContract.stake 发交易前再按实时值查一次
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
                // 数量不对 / 余额不足 / 低于最低质押额直接 toast，弹窗不关，不用等连接钱包；minAmount 是页面加载时的值，发交易前合约里还会再按实时值查一次
                const err = !(amount > 0) ? '请输入正确的数量'
                    : amount > BalanceSummary.amount(symbol) ? `${symbol} 余额不足`
                    : pool && amount < pool.minAmount ? `最低质押 ${fmt(pool.minAmount)} ${symbol}` : '';
                if (err) {
                    this.toast(err);
                    throw new Error(err);
                }
                try {
                    await WalletService.stake(symbol, amount);
                } catch (e: any) {
                    this.toast(e?.message || '质押失败，请重试');
                    throw e;
                }
                const lockDays = pool ? Math.ceil(pool.lockDuration / 86400) : 0;
                this.toast(lockDays > 0 ? `质押成功，锁定 ${lockDays} 天` : '质押成功');
                this.loadData();
            },
        });
    }

    private openRedeem(data: MyPledgeData) {
        if (data.amount <= 0) return this.toast('当前没有质押');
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

const PLEDGE_SYMBOLS: TokenSymbol[] = ['ERA', 'ERG'];

function findByName(root: Node, name: string): Node | null {
    if (root.name === name) return root;
    for (const child of root.children) {
        const found = findByName(child, name);
        if (found) return found;
    }
    return null;
}

function loadPrefab(path: string): Promise<Prefab | null> {
    return new Promise(resolve => resources.load(path, Prefab, (err: Error | null, prefab: Prefab) => {
        if (err) console.warn(`[WalletScene] 加载 ${path} 失败`, err);
        resolve(err ? null : prefab);
    }));
}
