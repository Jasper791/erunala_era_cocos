import { _decorator, Component, Label, EditBox, Button, Sprite, SpriteFrame, Tween, tween, UIOpacity, Widget } from 'cc';
import TokenBalance from '../../../script/common/TokenBalance';
import type { TokenSymbol } from '../../../common/config/contractConfig';
import { formatUnits, parseUnits } from '../../../script/common/utils/number';
import WalletContract from '../../../script/wallet/WalletContract';
import type { SwapConfig } from '../../../script/wallet/WalletService';
import { BalanceSummary } from './BalanceSummary';
import { checkBindings, fmt, fmtDecimal, setFrame, setText } from './WalletUtil';
const { ccclass, property } = _decorator;

/** 点确认兑换时调用；抛错时 ExchangeWarp 会把 message 交给 onToast */
export type ExchangeHandler = (from: TokenSymbol, amount: number) => Promise<void>;

/** 切换动画：时长（秒）、上下两组内容滑入的距离 */
const SWITCH_TIME = 0.3;
const SWITCH_SLIDE = 24;

/** 参与切换动画的一个节点：restTop 是静止时的 Widget.top，from 是起始偏移（正数 = 从下方滑入） */
interface SwitchItem { widget: Widget; opacity: UIOpacity; restTop: number; from: number; }

/**
 * 代币兑换（挂在 ExchangeWarp.prefab 根节点）
 * 负责输入、切换方向、汇率/手续费/预计到账计算和按钮状态；
 * 真正的兑换由外部通过 onExchange 传入。
 * 报价按恒定乘积：扣手续费后 到账 = 输入·R出 / (R入 + 输入)，大额兑换会有价格冲击，所以"预计到账"不是简单的 数量×汇率。
 * 汇率、手续费、到账都按最小单位整数计算，显示时截断保留 4~6 位小数（fmtDecimal）。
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
    private config: SwapConfig = { feeRate: 0, reserves: null, slippageBps: 0n };
    private busy = false;
    private switchItems: SwitchItem[] = [];
    /** 切换按钮的目标角度，每次再转半圈 */
    private switchAngle = 0;

    protected onLoad() {
        checkBindings('ExchangeWarp', {
            eraFrame: this.eraFrame, ergFrame: this.ergFrame,
            payBalance: this.payBalance, payIcon: this.payIcon, paySymbol: this.paySymbol, payInput: this.payInput,
            recvBalance: this.recvBalance, recvNum: this.recvNum, recvIcon: this.recvIcon, recvSymbol: this.recvSymbol,
            rateNum: this.rateNum, feeTitle: this.feeTitle, feeNum: this.feeNum, receiveNum: this.receiveNum,
            switchBtn: this.switchBtn, exchangeBtn: this.exchangeBtn,
        });
        if (this.payInput) {
            this.payInput.string = '';
            this.payInput.inputMode = EditBox.InputMode.DECIMAL;
            this.payInput.node.on(EditBox.EventType.TEXT_CHANGED, this.onInputChanged, this);
            this.payInput.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onInputEnded, this);
        }
        this.switchBtn?.node.on(Button.EventType.CLICK, this.onSwitch, this);
        this.exchangeBtn?.node.on(Button.EventType.CLICK, this.onClickExchange, this);
        this.initSwitchAnim();
        TokenBalance.onChange(this.render, this);
        this.render();
    }

    protected onDisable() {
        this.finishSwitchAnim();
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
        this.playSwitchAnim();
    }

    private async onClickExchange() {
        if (this.busy) return;
        const from = this.fromToken;
        const amount = this.inputAmount();
        if (amount <= 0) return this.onToast('请输入兑换数量');
        if (!TokenBalance.get(from)) return this.onToast('余额加载中，请稍后重试');
        if (amount > BalanceSummary.amount(from)) return this.onToast(`${from} 余额不足`);
        if (!this.hasRate()) return this.onToast('汇率获取失败，请稍后重试');
        if (this.quote(from, amount).out === '0') return this.onToast('兑换数量过小或池子流动性不足');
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

    // ==================== 切换动画 ====================

    private initSwitchAnim() {
        const add = (comp: Component | null, from: number) => {
            const node = comp?.node;
            const widget = node?.getComponent(Widget);
            if (!node || !widget) return;
            const opacity = node.getComponent(UIOpacity) || node.addComponent(UIOpacity);
            this.switchItems.push({ widget, opacity, restTop: widget.top, from });
        };
        // 支付的新内容来自下面的卡片，收到的新内容来自上面的卡片
        [this.payBalance, this.payIcon, this.paySymbol].forEach(c => add(c, SWITCH_SLIDE));
        [this.recvBalance, this.recvIcon, this.recvSymbol, this.recvNum].forEach(c => add(c, -SWITCH_SLIDE));
        this.switchAngle = this.switchBtn?.node.angle ?? 0;
    }

    /**
     * 数据已经切换完才播放，动画只管表现，中途点兑换或连续点切换都不影响结果。
     * 这些节点的 Widget 是 ALWAYS 模式，直接改 position 会被对齐覆盖，所以缓动的是 Widget.top。
     */
    private playSwitchAnim() {
        const btn = this.switchBtn?.node;
        if (btn) {
            Tween.stopAllByTarget(btn);
            this.switchAngle -= 180;
            tween(btn).to(SWITCH_TIME, { angle: this.switchAngle }, { easing: 'cubicOut' }).start();
        }
        for (const { widget, opacity, restTop, from } of this.switchItems) {
            Tween.stopAllByTarget(widget);
            Tween.stopAllByTarget(opacity);
            widget.top = restTop + from;
            opacity.opacity = 0;
            tween(widget).to(SWITCH_TIME, { top: restTop }, { easing: 'cubicOut' }).start();
            tween(opacity).to(SWITCH_TIME, { opacity: 255 }).start();
        }
    }

    /** 隐藏或销毁时停掉动画并直接到终点，避免再次显示时停在半途 */
    private finishSwitchAnim() {
        const btn = this.switchBtn?.node;
        if (btn) {
            Tween.stopAllByTarget(btn);
            if (btn.isValid) btn.angle = this.switchAngle;
        }
        for (const { widget, opacity, restTop } of this.switchItems) {
            Tween.stopAllByTarget(widget);
            Tween.stopAllByTarget(opacity);
            if (widget.isValid) widget.top = restTop;
            if (opacity.isValid) opacity.opacity = 255;
        }
    }

    // ==================== 渲染 ====================

    private render() {
        const from = this.fromToken;
        const to = this.other(from);
        const amount = this.inputAmount();
        const { reserves } = this.config;
        const hasRate = this.hasRate();
        const hasQuote = hasRate && amount > 0;
        const { fee, out, minOut, inDecimals, outDecimals } = this.quote(from, amount);
        const receiveText = fmtDecimal(formatUnits(out, outDecimals));

        setText(this.paySymbol, from);
        setText(this.recvSymbol, to);
        setFrame(this.payIcon, this.frame(from));
        setFrame(this.recvIcon, this.frame(to));
        setText(this.payBalance, `余额 ${BalanceSummary.text(from)} ${from}`);
        setText(this.recvBalance, `余额 ${BalanceSummary.text(to)} ${to}`);
        setText(this.recvNum, hasQuote ? receiveText : '0.0000');
        setText(this.rateNum, hasRate ? `1 ${from} ≈ ${fmtDecimal(WalletContract.spotRate(from, reserves!))} ${to}` : '--');
        setText(this.feeTitle, `手续费 (${fmt(this.config.feeRate * 100)}%)`);
        setText(this.feeNum, hasQuote ? `${fmtDecimal(formatUnits(fee, inDecimals))} ${from}` : '--');
        setText(this.receiveNum, hasQuote ? `${receiveText} ${to}` : '--');
        setText(this.minReceiveNum, hasQuote ? `${fmtDecimal(formatUnits(minOut, outDecimals))} ${to}` : '--');

        if (this.exchangeBtn) {
            // 余额不足、没有汇率时也要能点，由 onClickExchange 提示原因；置灰的话点了没有任何反应
            this.exchangeBtn.interactable = !this.busy && amount > 0;
        }
        if (this.switchBtn) this.switchBtn.interactable = !this.busy;
    }

    // ==================== 工具 ====================

    private other(t: TokenSymbol): TokenSymbol {
        return t === 'ERA' ? 'ERG' : 'ERA';
    }

    private hasRate(): boolean {
        const r = this.config.reserves;
        return !!r && r.eraRaw !== '0' && r.ergRaw !== '0';
    }

    /**
     * 手续费、预计到账、最少到账（最小单位整数字符串）。
     * 和发交易时用同一个公式 WalletContract.quote；发交易时会用最新储备再算一次。
     */
    private quote(from: TokenSymbol, amount: number) {
        const { reserves: r, slippageBps } = this.config;
        if (!r || !this.hasRate() || amount <= 0) return { fee: '0', out: '0', minOut: '0', inDecimals: 0, outDecimals: 0 };
        const [rin, rout, inDecimals, outDecimals] = from === 'ERA'
            ? [r.eraRaw, r.ergRaw, r.eraDecimals, r.ergDecimals] as const
            : [r.ergRaw, r.eraRaw, r.ergDecimals, r.eraDecimals] as const;
        const raw = parseUnits(amount.toFixed(Math.min(inDecimals, 8)), inDecimals);
        const out = WalletContract.quote(raw, rin, rout, r.feeBps);
        return {
            fee: (BigInt(raw) * r.feeBps / 10000n).toString(),
            out,
            minOut: (BigInt(out) * (10000n - slippageBps) / 10000n).toString(),
            inDecimals, outDecimals,
        };
    }

    private frame(t: TokenSymbol): SpriteFrame | null {
        return t === 'ERA' ? this.eraFrame : this.ergFrame;
    }

    private inputAmount(): number {
        const v = parseFloat(this.payInput?.string ?? '');
        return isNaN(v) || v < 0 ? 0 : v;
    }
}
