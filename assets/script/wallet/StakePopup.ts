import {
    _decorator, Component, Node, Label, EditBox, Button,
    UIOpacity, Vec3, tween, Tween, Sprite, SpriteFrame,
} from 'cc';
const { ccclass, property } = _decorator;

/** 质押弹窗打开参数 */
export interface StakePopupOptions {
    /** 可用余额 */
    balance: number;
    /** 代币符号,默认 ERA */
    symbol?: string;
    /** 代币图标 */
    icon?: SpriteFrame;
    /** 最小质押数量 */
    minAmount?: number;
    /** 输入小数位数,默认 2 */
    decimals?: number;
    /** 每日收益率(如 0.01 = 1%),用于计算"预计每日收益";也可用 calcDailyIncome 自定义 */
    dailyRate?: number;
    /** 自定义预计每日收益计算 */
    calcDailyIncome?: (amount: number) => number;
    /** 确认回调,async 抛异常会在弹窗中提示 */
    onConfirm?: (amount: number) => void | Promise<void>;
    /** 关闭/取消回调 */
    onCancel?: () => void;
}

/**
 * 质押弹窗(对应 UI:标题"质押" / 可用余额 / 全部 / 请输入质押数量 / ERA /
 * 预计每日收益 / 取消 / 确认质押 / 点击当前区域可关闭页面)
 *
 * 节点结构:
 * StakePopup (挂本脚本, 全屏)
 * ├─ Mask                 半透明背景,点击关闭(对应 maskNode)
 * │   └─ CloseTipLabel    "点击当前区域可关闭页面"(可选,放底部)
 * └─ Panel                弹窗主体(需带 BlockInputEvents,避免点击穿透到 Mask)
 *    ├─ Header/TitleLabel      "质押"
 *    ├─ InfoBox(浅蓝底)
 *    │   ├─ BalanceLabel       "可用余额 12,389.00 ERA"
 *    │   ├─ AllBtn             "全部"(蓝色小字按钮)
 *    │   ├─ AmountInput        EditBox, placeholder "请输入质押数量"
 *    │   ├─ TokenIcon          Sprite
 *    │   └─ TokenLabel         "ERA"
 *    ├─ IncomeTitleLabel       "预计每日收益"(静态文字,可不绑定)
 *    ├─ IncomeValueLabel       "--"
 *    ├─ TipLabel               错误提示(可选,红色)
 *    ├─ CancelBtn              蓝色"取消"
 *    └─ ConfirmBtn             橙色"确认质押"
 * this.stakePopup.show({
    balance: 12345.6789,
    symbol: 'ERA',
    minAmount: 1,
    onConfirm: async (amount) => { await Api.stake(amount); },
});
 */
@ccclass('StakePopup')
export class StakePopup extends Component {
    @property(Node) maskNode: Node = null!;
    @property(Node) panelNode: Node = null!;

    @property(Label) titleLabel: Label = null!;
    @property(Label) balanceLabel: Label = null!;
    @property(EditBox) amountInput: EditBox = null!;
    @property(Sprite) tokenIcon: Sprite = null!;
    @property(Label) tokenLabel: Label = null!;
    @property(Label) incomeValueLabel: Label = null!;
    @property(Label) tipLabel: Label = null!;

    @property(Button) allBtn: Button = null!;
    @property(Button) cancelBtn: Button = null!;
    @property(Button) confirmBtn: Button = null!;

    private _opts!: Required<Pick<StakePopupOptions, 'balance' | 'symbol' | 'minAmount' | 'decimals'>> & StakePopupOptions;
    private _busy = false;
    private _opacity: UIOpacity | null = null;

    onLoad() {
        this._opacity = this.getComponent(UIOpacity) || this.addComponent(UIOpacity);

        this.cancelBtn?.node.on(Button.EventType.CLICK, this.onCancel, this);
        this.confirmBtn?.node.on(Button.EventType.CLICK, this.onConfirm, this);
        this.allBtn?.node.on(Button.EventType.CLICK, this.onAll, this);
        this.maskNode?.on(Node.EventType.TOUCH_END, this.onCancel, this);

        if (this.amountInput) {
            this.amountInput.node.on(EditBox.EventType.TEXT_CHANGED, this.onInputChanged, this);
            this.amountInput.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onInputEnded, this);
        }
    }

    onDestroy() {
        this.cancelBtn?.node.off(Button.EventType.CLICK, this.onCancel, this);
        this.confirmBtn?.node.off(Button.EventType.CLICK, this.onConfirm, this);
        this.allBtn?.node.off(Button.EventType.CLICK, this.onAll, this);
        this.maskNode?.off(Node.EventType.TOUCH_END, this.onCancel, this);
        if (this.amountInput) {
            this.amountInput.node.off(EditBox.EventType.TEXT_CHANGED, this.onInputChanged, this);
            this.amountInput.node.off(EditBox.EventType.EDITING_DID_ENDED, this.onInputEnded, this);
        }
        Tween.stopAllByTarget(this.panelNode);
        if (this._opacity) Tween.stopAllByTarget(this._opacity);
    }

    // ===================== 对外接口 =====================

    show(opts: StakePopupOptions) {
        this._opts = { symbol: 'ERA', minAmount: 0, decimals: 2, ...opts };
        this._busy = false;
        this.node.active = true;

        const o = this._opts;
        if (this.titleLabel) this.titleLabel.string = '质押';
        if (this.balanceLabel) this.balanceLabel.string = `可用余额 ${this.fmtThousand(o.balance)} ${o.symbol}`;
        if (this.tokenLabel) this.tokenLabel.string = o.symbol;
        if (this.tokenIcon && o.icon) this.tokenIcon.spriteFrame = o.icon;
        if (this.amountInput) {
            this.amountInput.string = '';
            this.amountInput.placeholder = '请输入质押数量';
        }
        this.updateIncome();
        this.setTip('');
        this.setBtnEnabled(true);
        this.playOpen();
    }

    hide() {
        this.playClose(() => { this.node.active = false; });
    }

    // ===================== 事件 =====================

    /** "全部":填入全部可用余额 */
    private onAll() {
        if (!this.amountInput) return;
        this.amountInput.string = this.fmtPlain(this._opts.balance);
        this.updateIncome();
        this.setTip('');
    }

    private onInputChanged(box: EditBox) {
        const dec = this._opts.decimals;
        let s = box.string.replace(/[^\d.]/g, '');
        const dot = s.indexOf('.');
        if (dot !== -1) {
            s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
            const [i, d] = s.split('.');
            s = dec > 0 ? i + '.' + d.slice(0, dec) : i;
        }
        if (s !== box.string) box.string = s;
        this.updateIncome();
        this.setTip('');
    }

    private onInputEnded(box: EditBox) {
        const v = parseFloat(box.string);
        if (!isNaN(v)) box.string = this.fmtPlain(v);
        this.updateIncome();
    }

    private onCancel() {
        if (this._busy) return;
        const cb = this._opts?.onCancel;
        this.hide();
        cb && cb();
    }

    private async onConfirm() {
        if (this._busy) return;
        const amount = parseFloat(this.amountInput?.string || '');
        const { balance, minAmount, symbol } = this._opts;

        if (isNaN(amount) || amount <= 0) return this.setTip('请输入质押数量');
        if (amount < minAmount) return this.setTip(`最小质押数量为 ${minAmount} ${symbol}`);
        if (amount > balance) return this.setTip('余额不足');

        this._busy = true;
        this.setBtnEnabled(false);
        try {
            await this._opts.onConfirm?.(amount);
            this.hide();
        } catch (e: any) {
            this.setTip(e?.message || '质押失败,请重试');
            this.setBtnEnabled(true);
        } finally {
            this._busy = false;
        }
    }

    // ===================== 显示 =====================

    /** 预计每日收益:未输入显示 "--" */
    private updateIncome() {
        if (!this.incomeValueLabel) return;
        const amount = parseFloat(this.amountInput?.string || '');
        if (isNaN(amount) || amount <= 0) {
            this.incomeValueLabel.string = '--';
            return;
        }
        const o = this._opts;
        let income: number | null = null;
        if (o.calcDailyIncome) income = o.calcDailyIncome(amount);
        else if (o.dailyRate != null) income = amount * o.dailyRate;

        this.incomeValueLabel.string =
            income == null || isNaN(income) ? '--' : `${this.fmtThousand(income)} ${o.symbol}`;
    }

    private setTip(msg: string) {
        if (!this.tipLabel) return;
        this.tipLabel.string = msg;
        this.tipLabel.node.active = !!msg;
    }

    private setBtnEnabled(on: boolean) {
        if (this.confirmBtn) this.confirmBtn.interactable = on;
        if (this.cancelBtn) this.cancelBtn.interactable = on;
        if (this.allBtn) this.allBtn.interactable = on;
    }

    /** 12389 -> "12,389.00"(固定两位小数,千分位) */
    private fmtThousand(n: number): string {
        const [i, d] = n.toFixed(2).split('.');
        return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + d;
    }

    /** 输入框用:去掉多余 0,不带千分位 */
    private fmtPlain(n: number): string {
        return Number(n.toFixed(this._opts.decimals)).toString();
    }

    // ===================== 动画 =====================

    private playOpen() {
        if (!this._opacity || !this.panelNode) return;
        Tween.stopAllByTarget(this.panelNode);
        Tween.stopAllByTarget(this._opacity);
        this._opacity.opacity = 0;
        this.panelNode.setScale(new Vec3(0.8, 0.8, 1));
        tween(this._opacity).to(0.18, { opacity: 255 }).start();
        tween(this.panelNode).to(0.22, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
    }

    private playClose(done: () => void) {
        if (!this._opacity || !this.panelNode) return done();
        Tween.stopAllByTarget(this.panelNode);
        Tween.stopAllByTarget(this._opacity);
        tween(this.panelNode).to(0.15, { scale: new Vec3(0.85, 0.85, 1) }).start();
        tween(this._opacity).to(0.15, { opacity: 0 }).call(done).start();
    }
}

/*
 ============== 使用示例 ==============
 @property(StakePopup) stakePopup: StakePopup = null!;

 this.stakePopup.show({
     balance: 12389,
     symbol: 'ERA',
     minAmount: 1,
     dailyRate: 0.0105,                 // 或 calcDailyIncome: (a) => a * xxx
     icon: this.eraIconFrame,
     onConfirm: async (amount) => {
         await Api.stake(amount);       // 失败 throw new Error('xxx') 会显示在 TipLabel
     },
 });
*/
