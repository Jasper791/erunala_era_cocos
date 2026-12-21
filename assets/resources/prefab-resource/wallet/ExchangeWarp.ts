import { _decorator, Component, Label, EditBox, Button, Sprite, SpriteFrame } from 'cc';
import TokenBalance from '../../../script/common/TokenBalance';
import type { TokenSymbol } from '../../../common/config/contractConfig';
import type { SwapConfig } from '../../../script/wallet/WalletService';
import { BalanceSummary } from './BalanceSummary';
import { checkBindings, fmt, setFrame, setText } from './WalletUtil';
const { ccclass, property } = _decorator;

/** 点确认兑换时调用；抛错时 ExchangeWarp 会把 message 交给 onToast */
export type ExchangeHandler = (from: TokenSymbol, amount: number) => Promise<void>;

/**
 * 代币兑换（挂在 ExchangeWarp.prefab 根节点）
 * 负责输入、切换方向、汇率/手续费/预计到账计算和按钮状态；
 * 真正的兑换由外部通过 onExchange 传入。
 * 报价按恒定乘积：扣手续费后 到账 = 输入·R出 / (R入 + 输入)，大额兑换会有价格冲击，所以"预计到账"不是简单的 数量×汇率。
 * TODO【缺节点】滑点（默认 1%）和"最少到账"界面上没有显示位置，需要的话在 Row-002 下面加一行再绑定 minReceiveNum。
 *
 * 编辑器绑定：
 *   eraFrame / ergFrame          ERA、ERG 代币图标（资源里的 SpriteFrame）
 *   payBalance  ← Pay/Balance    payIcon  ← Pay/Icon     paySymbol  ← Pay/Symbol    payInput ← Pay/EditBox
 *   recvBalance ← Recive/Balance recvNum  ← Recive/ReciveNum
 *   recvIcon    ← Recive/Icon    recvSymbol ← Recive/Symbol
 *   rateNum ← Row/Num   feeTitle ← Row-001/Label   feeNum ← Row-001/Num   receiveNum ← Row-002/Num
 *   switchBtn ← Switch-Btn       exchangeBtn ← Exchage-Btn
 */
@ccclass('ExchangeWarp')
export class ExchangeWarp extends Component {
    @property({ type: SpriteFrame, tooltip: 'ERA 代币图标' }) eraFrame: SpriteFrame = null!;
    @property({ type: SpriteFrame, tooltip: 'ERG 代币图标' }) ergFrame: SpriteFrame = null!;

    @property({ type: Label, tooltip: 'Pay/Balance' }) payBalance: Label = null!;
    @property({ type: Sprite, tooltip: 'Pay/Icon' }) payIcon: Sprite = null!;
    @property({ type: Label, tooltip: 'Pay/Symbol' }) paySymbol: Label = null!;
    @property({ type: EditBox, tooltip: 'Pay/EditBox' }) payInput: EditBox = null!;

    @property({ type: Label, tooltip: 'Recive/Balance' }) recvBalance: Label = null!;
    @property({ type: Label, tooltip: 'Recive/ReciveNum' }) recvNum: Label = null!;
    @property({ type: Sprite, tooltip: 'Recive/Icon' }) recvIcon: Sprite = null!;
    @property({ type: Label, tooltip: 'Recive/Symbol' }) recvSymbol: Label = null!;

    @property({ type: Label, tooltip: 'Row/Num 汇率' }) rateNum: Label = null!;
    @property({ type: Label, tooltip: 'Row-001/Label 手续费标题' }) feeTitle: Label = null!;
    @property({ type: Label, tooltip: 'Row-001/Num 手续费' }) feeNum: Label = null!;
    @property({ type: Label, tooltip: 'Row-002/Num 预计到账' }) receiveNum: Label = null!;
    @property({ type: Label, tooltip: '最少到账（可选，预制体里暂无）' }) minReceiveNum: Label | null = null;

    @property({ type: Button, tooltip: 'Switch-Btn' }) switchBtn: Button = null!;
    @property({ type: Button, tooltip: 'Exchage-Btn' }) exchangeBtn: Button = null!;

    onExchange: ExchangeHandler | null = null;
    onToast: (msg: string) => void = msg => console.log('[ExchangeWarp]', msg);

    private fromToken: TokenSymbol = 'ERA';
    private config: SwapConfig = { feeRate: 0, reserveEra: 0, reserveErg: 0, slippage: 0 };
    private busy = false;

    protected onLoad() {
        checkBindings('ExchangeWarp', {
            eraFrame: this.eraFrame, ergFrame: this.ergFrame,
            payBalance: this.payBalance, payIcon: this.payIcon, paySymbol: this.paySymbol, payInput: this.payInput,
            recvBalance: this.recvBalance, recvNum: this.recvNum, recvIcon: this.recvIcon, recvSymbol: this.recvSymbol,
            rateNum: this.rateNum, feeTitle: this.feeTitle, feeNum: this.feeNum, receiveNum: this.receiveNum,
            switchBtn: this.switchBtn, exchangeBtn: this.exchangeBtn,
        });
        if (this.payInput) {
            this.payInput.string = '0.00';
            this.payInput.inputMode = EditBox.InputMode.DECIMAL;
            this.payInput.node.on(EditBox.EventType.TEXT_CHANGED, this.onInputChanged, this);
            this.payInput.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onInputEnded, this);
        }
        this.switchBtn?.node.on(Button.EventType.CLICK, this.onSwitch, this);
        this.exchangeBtn?.node.on(Button.EventType.CLICK, this.onClickExchange, this);
        TokenBalance.onChange(this.render, this);
        this.render();
    }

    protected onDestroy() {
        TokenBalance.offChange(this.render, this);
       if(this.payInput?.isValid) this.payInput?.node?.targetOff(this);
       if(this.switchBtn?.isValid) this.switchBtn?.node?.targetOff(this);
       if(this.exchangeBtn?.isValid) this.exchangeBtn?.node?.targetOff(this);
    }

    // ==================== 对外接口 ====================

    setConfig(cfg: SwapConfig) {
        this.config = cfg;
        this.render();
    }

    clearInput() {
        if (this.payInput) this.payInput.string = '';
        this.render();
    }

    // ==================== 事件 ====================

    /** 只允许数字和一个小数点，最多 2 位小数 */
    private onInputChanged(box: EditBox) {
        let s = box.string.replace(/[^\d.]/g, '');
        const dot = s.indexOf('.');
        if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '').slice(0, 2);
        if (s !== box.string) box.string = s;
        this.render();
    }

    private onInputEnded(box: EditBox) {
        const v = parseFloat(box.string);
        box.string = isNaN(v) || v <= 0 ? '' : String(v);
        this.render();
    }

    private onSwitch() {
        if (this.busy) return;
        this.fromToken = this.other(this.fromToken);
        this.clearInput();
    }

    private async onClickExchange() {
        if (this.busy) return;
        const from = this.fromToken;
        const amount = this.inputAmount();
        if (amount <= 0) return this.onToast('请输入兑换数量');
        if (amount > BalanceSummary.amount(from)) return this.onToast('余额不足');
        if (this.rate(from) <= 0) return this.onToast('汇率获取失败，请稍后重试');
        if (this.quote(from, amount) <= 0) return this.onToast('兑换数量过小或池子流动性不足');
        if (!this.onExchange) return console.error('[ExchangeWarp] 没有设置 onExchange');

        this.busy = true;
        this.render();
        try {
            await this.onExchange(from, amount);
            this.clearInput();
        } catch (e: any) {
            console.error('[ExchangeWarp] exchange failed', e);
            this.onToast(e?.message || '兑换失败，请稍后重试');
        } finally {
            this.busy = false;
            if (this.isValid) this.render();
        }
    }

    // ==================== 渲染 ====================

    private render() {
        const from = this.fromToken;
        const to = this.other(from);
        const amount = this.inputAmount();
        const rate = this.rate(from);
        const fee = amount * this.config.feeRate;
        const receive = this.quote(from, amount);
        const hasRate = rate > 0;

        setText(this.paySymbol, from);
        setText(this.recvSymbol, to);
        setFrame(this.payIcon, this.frame(from));
        setFrame(this.recvIcon, this.frame(to));
        setText(this.payBalance, `余额 ${BalanceSummary.text(from)} ${from}`);
        setText(this.recvBalance, `余额 ${BalanceSummary.text(to)} ${to}`);
        setText(this.recvNum, hasRate ? fmt(receive) : '0.00');
        setText(this.rateNum, hasRate ? `1 ${from} ≈ ${fmt(rate, from === 'ERA' ? 2 : 4)} ${to}` : '--');
        setText(this.feeTitle, `手续费 (${fmt(this.config.feeRate * 100)}%)`);
        setText(this.feeNum, amount > 0 ? `${fmt(fee, 4)} ${from}` : '--');
        setText(this.receiveNum, amount > 0 && hasRate ? `${fmt(receive)} ${to}` : '--');
        setText(this.minReceiveNum, amount > 0 && hasRate
            ? `${fmt(receive * (1 - this.config.slippage))} ${to}` : '--');

        if (this.exchangeBtn) {
            this.exchangeBtn.interactable =
                !this.busy && hasRate && amount > 0 && receive > 0 && amount <= BalanceSummary.amount(from);
        }
        if (this.switchBtn) this.switchBtn.interactable = !this.busy;
    }

    // ==================== 工具 ====================

    private other(t: TokenSymbol): TokenSymbol {
        return t === 'ERA' ? 'ERG' : 'ERA';
    }

    /** 池子当前价格：1 from ≈ ? to（不含手续费和价格冲击） */
    private rate(from: TokenSymbol): number {
        const { reserveEra, reserveErg } = this.config;
        if (reserveEra <= 0 || reserveErg <= 0) return 0;
        return from === 'ERA' ? reserveErg / reserveEra : reserveEra / reserveErg;
    }

    /** 恒定乘积预计到账（展示用，交易时 WalletContract 会用最新储备按最小单位重算） */
    private quote(from: TokenSymbol, amount: number): number {
        const { reserveEra, reserveErg, feeRate } = this.config;
        const [rin, rout] = from === 'ERA' ? [reserveEra, reserveErg] : [reserveErg, reserveEra];
        const inAfterFee = amount * (1 - feeRate);
        if (amount <= 0 || rin <= 0 || rout <= 0) return 0;
        return inAfterFee * rout / (rin + inAfterFee);
    }

    private frame(t: TokenSymbol): SpriteFrame | null {
        return t === 'ERA' ? this.eraFrame : this.ergFrame;
    }

    private inputAmount(): number {
        const v = parseFloat(this.payInput?.string ?? '');
        return isNaN(v) || v < 0 ? 0 : v;
    }
}
