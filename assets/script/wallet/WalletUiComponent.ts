import { _decorator, Node, Label, EditBox, Button } from 'cc';
import { BaseSceneUiComponent } from '../common/BaseSceneUiComponent';
const { ccclass, property } = _decorator;

/** 质押池数据 */
interface StakePool {
    chain: 'ERA' | 'PRO';
    staked: number;      // 已质押
    earned: number;      // 累计收益
    apy: number;         // 年化 (%)
}

/** 待提取数据 */
interface WithdrawInfo {
    pending: number;     // 待提取
    claimable: number;   // 可提取
    locked: number;      // 锁定中
    total: number;       // 累计
}

/** 资产数据 */
interface WalletData {
    eraBalance: number;
    proBalance: number;
    pools: { ERA: StakePool; PRO: StakePool };
    withdraw: WithdrawInfo;
}

type TokenName = 'ERA' | 'PRO';

@ccclass('WalletUiComponent')
export class WalletUiComponent extends BaseSceneUiComponent {
    // ========== 顶部余额 ==========
    @property(Label) lblEraBalance: Label = null!;
    @property(Label) lblProBalance: Label = null!;

    // ========== 兑换区 ==========
    @property(EditBox) editFrom: EditBox = null!;      // 支付数量输入框
    @property(Label) lblToAmount: Label = null!;       // 获得数量
    @property(Label) lblFromToken: Label = null!;      // 支付币种名称
    @property(Label) lblToToken: Label = null!;        // 获得币种名称
    @property(Label) lblFromBalance: Label = null!;    // 支付币种余额
    @property(Label) lblToBalance: Label = null!;      // 获得币种余额
    @property(Label) lblRate: Label = null!;           // 汇率
    @property(Label) lblFee: Label = null!;            // 手续费
    @property(Label) lblReceive: Label = null!;        // 预计到账
    @property(Node) btnSwitch: Node = null!;           // 切换兑换方向
    @property(Node) btnMax: Node = null!;              // 最大
    @property(Button) btnConfirmSwap: Button = null!;  // 确认兑换

    // ========== ERA Chain 质押卡 ==========
    @property(Label) lblEraStaked: Label = null!;
    @property(Label) lblEraEarned: Label = null!;
    @property(Label) lblEraApy: Label = null!;
    @property(Node) btnEraStake: Node = null!;

    // ========== PRO Chain 质押卡 ==========
    @property(Label) lblProStaked: Label = null!;
    @property(Label) lblProEarned: Label = null!;
    @property(Label) lblProApy: Label = null!;
    @property(Node) btnProStake: Node = null!;

    // ========== 底部 提取区 ==========
    @property(Label) lblWithdrawPending: Label = null!;
    @property(Label) lblWithdrawClaimable: Label = null!;
    @property(Label) lblWithdrawLocked: Label = null!;
    @property(Label) lblWithdrawTotal: Label = null!;
    @property(Button) btnWithdraw: Button = null!;

    // ========== 常量 ==========
    /** 兑换手续费率 0.20% */
    private readonly FEE_RATE = 0.002;
    /** 1 ERA = ? PRO */
    private rateEraToPro = 1;

    // ========== 状态 ==========
    private data: WalletData = {
        eraBalance: 0,
        proBalance: 0,
        pools: {
            ERA: { chain: 'ERA', staked: 0, earned: 0, apy: 0 },
            PRO: { chain: 'PRO', staked: 0, earned: 0, apy: 0 },
        },
        withdraw: { pending: 0, claimable: 0, locked: 0, total: 0 },
    };
    private fromToken: TokenName = 'ERA';
    private swapping = false;

    // ==================== 生命周期 ====================

    // 基类 start() 负责进度条，这里不能覆盖 start，只在 onLoad 绑定事件
    protected onLoad() {
        this.bindEvents();
    }

    protected onDestroy() {
        this.unbindEvents();
    }

    /** 基类 start() 会调用：等数据加载完成后进度条才会走到 100% */
    protected async rerender() {
        this.refreshAll();
        await this.loadData();
    }

    // ==================== 事件绑定 ====================

    private bindEvents() {
        this.editFrom?.node.on(EditBox.EventType.TEXT_CHANGED, this.onFromChanged, this);
        this.editFrom?.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onFromChanged, this);
        this.btnSwitch?.on(Node.EventType.TOUCH_END, this.onSwitchToken, this);
        this.btnMax?.on(Node.EventType.TOUCH_END, this.onClickMax, this);
        this.btnConfirmSwap?.node.on(Button.EventType.CLICK, this.onConfirmSwap, this);
        this.btnEraStake?.on(Node.EventType.TOUCH_END, () => this.onStake('ERA'), this);
        this.btnProStake?.on(Node.EventType.TOUCH_END, () => this.onStake('PRO'), this);
        this.btnWithdraw?.node.on(Button.EventType.CLICK, this.onWithdraw, this);
    }

    private unbindEvents() {
        this.editFrom?.node.targetOff(this);
        this.btnSwitch?.targetOff(this);
        this.btnMax?.targetOff(this);
        this.btnConfirmSwap?.node.targetOff(this);
        this.btnEraStake?.targetOff(this);
        this.btnProStake?.targetOff(this);
        this.btnWithdraw?.node.targetOff(this);
    }

    // ==================== 数据加载 ====================

    /** 从服务端拉取资产数据，这里先用占位数据，对接接口时替换 */
    private async loadData() {
        try {
            // TODO: 替换为真实接口，例如 const res = await WalletApi.getWallet();
            this.data = {
                eraBalance: 2356.0,
                proBalance: 12309.0,
                pools: {
                    ERA: { chain: 'ERA', staked: 0, earned: 0, apy: 7.64 },
                    PRO: { chain: 'PRO', staked: 0, earned: 0, apy: 7.64 },
                },
                withdraw: { pending: 777, claimable: 777, locked: 777, total: 777 },
            };
            this.rateEraToPro = 1;
            this.refreshAll();
        } catch (e) {
            console.error('[WalletUi] loadData failed', e);
            this.toast('加载资产失败，请稍后重试');
        }
    }

    // ==================== 界面刷新 ====================

    private refreshAll() {
        this.refreshBalance();
        this.refreshSwap();
        this.refreshPools();
        this.refreshWithdraw();
    }

    private refreshBalance() {
        this.setText(this.lblEraBalance, this.fmt(this.data.eraBalance));
        this.setText(this.lblProBalance, this.fmt(this.data.proBalance));
    }

    private refreshSwap() {
        const from = this.fromToken;
        const to: TokenName = from === 'ERA' ? 'PRO' : 'ERA';
        const amount = this.getInputAmount();
        const rate = this.getRate(from);
        const fee = amount * this.FEE_RATE;
        const receive = (amount - fee) * rate;

        this.setText(this.lblFromToken, from);
        this.setText(this.lblToToken, to);
        this.setText(this.lblFromBalance, this.fmt(this.getBalance(from)));
        this.setText(this.lblToBalance, this.fmt(this.getBalance(to)));
        this.setText(this.lblToAmount, this.fmt(receive));
        this.setText(this.lblRate, `1 ${from} = ${this.fmt(rate, 4)} ${to}`);
        this.setText(this.lblFee, `${this.fmt(fee, 4)} ${from}`);
        this.setText(this.lblReceive, `${this.fmt(receive)} ${to}`);

        if (this.btnConfirmSwap) {
            this.btnConfirmSwap.interactable =
                !this.swapping && amount > 0 && amount <= this.getBalance(from);
        }
    }

    private refreshPools() {
        const { ERA, PRO } = this.data.pools;
        this.setText(this.lblEraStaked, this.fmt(ERA.staked));
        this.setText(this.lblEraEarned, this.fmt(ERA.earned));
        this.setText(this.lblEraApy, `${ERA.apy.toFixed(2)}%`);
        this.setText(this.lblProStaked, this.fmt(PRO.staked));
        this.setText(this.lblProEarned, this.fmt(PRO.earned));
        this.setText(this.lblProApy, `${PRO.apy.toFixed(2)}%`);
    }

    private refreshWithdraw() {
        const w = this.data.withdraw;
        this.setText(this.lblWithdrawPending, this.fmt(w.pending));
        this.setText(this.lblWithdrawClaimable, this.fmt(w.claimable));
        this.setText(this.lblWithdrawLocked, this.fmt(w.locked));
        this.setText(this.lblWithdrawTotal, this.fmt(w.total));
        if (this.btnWithdraw) this.btnWithdraw.interactable = w.claimable > 0;
    }

    // ==================== 交互回调 ====================

    private onFromChanged() {
        this.refreshSwap();
    }

    private onSwitchToken() {
        this.fromToken = this.fromToken === 'ERA' ? 'PRO' : 'ERA';
        if (this.editFrom) this.editFrom.string = '';
        this.refreshSwap();
    }

    private onClickMax() {
        if (!this.editFrom) return;
        this.editFrom.string = this.getBalance(this.fromToken).toFixed(2);
        this.refreshSwap();
    }

    private async onConfirmSwap() {
        if (this.swapping) return;
        const amount = this.getInputAmount();
        if (amount <= 0) return this.toast('请输入兑换数量');
        if (amount > this.getBalance(this.fromToken)) return this.toast('余额不足');

        this.swapping = true;
        this.refreshSwap();
        try {
            // TODO: 替换为真实接口 await WalletApi.swap(this.fromToken, amount);
            const to: TokenName = this.fromToken === 'ERA' ? 'PRO' : 'ERA';
            const receive = (amount - amount * this.FEE_RATE) * this.getRate(this.fromToken);
            this.addBalance(this.fromToken, -amount);
            this.addBalance(to, receive);
            if (this.editFrom) this.editFrom.string = '';
            this.refreshBalance();
            this.toast('兑换成功');
        } catch (e) {
            console.error('[WalletUi] swap failed', e);
            this.toast('兑换失败，请稍后重试');
        } finally {
            this.swapping = false;
            this.refreshSwap();
        }
    }

    private async onStake(chain: TokenName) {
        // TODO: 弹出质押面板或调用接口，成功后刷新
        // 这里仅示意：打开质押弹窗，参数为链名称
        console.log(`[WalletUi] stake ${chain}`);
        this.toast(`${chain} Chain 质押`);
    }

    private async onWithdraw() {
        const w = this.data.withdraw;
        if (w.claimable <= 0) return this.toast('暂无可提取资产');
        if (this.btnWithdraw) this.btnWithdraw.interactable = false;
        try {
            // TODO: 替换为真实接口 await WalletApi.withdraw();
            this.data.eraBalance += w.claimable;
            w.total = Math.max(0, w.total - w.claimable);
            w.claimable = 0;
            this.refreshBalance();
            this.toast('提取成功');
        } catch (e) {
            console.error('[WalletUi] withdraw failed', e);
            this.toast('提取失败，请稍后重试');
        } finally {
            this.refreshWithdraw();
        }
    }

    // ==================== 工具方法 ====================

    private getBalance(t: TokenName): number {
        return t === 'ERA' ? this.data.eraBalance : this.data.proBalance;
    }

    private addBalance(t: TokenName, delta: number) {
        if (t === 'ERA') this.data.eraBalance += delta;
        else this.data.proBalance += delta;
    }

    /** from -> to 的兑换比例 */
    private getRate(from: TokenName): number {
        return from === 'ERA' ? this.rateEraToPro : 1 / (this.rateEraToPro || 1);
    }

    private getInputAmount(): number {
        const v = parseFloat(this.editFrom?.string ?? '');
        return isNaN(v) || v < 0 ? 0 : v;
    }

    private setText(label: Label | null, text: string) {
        if (label) label.string = text;
    }

    /** 千分位格式化，如 12,309.00 */
    private fmt(n: number, digits = 2): string {
        return n.toLocaleString('en-US', {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
        });
    }

    /** 提示，按项目已有的 Toast / Tips 组件替换 */
    private toast(msg: string) {
        console.log('[WalletUi]', msg);
    }
}
