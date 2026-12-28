import {
    _decorator, Component, Node, Label, EditBox, Button,
    UIOpacity, Vec3, tween, Tween, Sprite, SpriteFrame, BlockInputEvents, Color,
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
    /** 已不在弹窗里校验（最低质押额改为发交易前检查），保留字段只为兼容旧调用 */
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
    /** Panel 在编辑器里的原始位置，动画以它为基准 */
    private _panelPos = new Vec3();

    onLoad() {
        this._opacity = this.getComponent(UIOpacity) || this.addComponent(UIOpacity);
        if (this.panelNode) {
            this._panelPos.set(this.panelNode.position);
            // 吞掉 Panel 上的点击，否则会穿透到底下的 Mask 触发关闭
            if (!this.panelNode.getComponent(BlockInputEvents)) this.panelNode.addComponent(BlockInputEvents);
        }

        this.cancelBtn?.node.on(Button.EventType.CLICK, this.onCancel, this);
        this.confirmBtn?.node.on(Button.EventType.CLICK, this.onConfirm, this);
        this.allBtn?.node.on(Button.EventType.CLICK, this.onAll, this);
        this.maskNode?.on(Node.EventType.TOUCH_END, this.onCancel, this);

        // 预制体里 amountInput 曾漏绑，读到的永远是空串 → NaN →「请输入正确的数量」。没绑时兜底找 Panel 下的 EditBox
        if (!this.amountInput) {
            this.amountInput = this.panelNode?.getComponentInChildren(EditBox) ?? this.getComponentInChildren(EditBox)!;
            console.warn('[StakePopup] amountInput 没有在编辑器里绑定，已自动查找:', !!this.amountInput);
        }
        if (this.amountInput) {
            this.fixInputTextColor();
            this.amountInput.node.on(EditBox.EventType.TEXT_CHANGED, this.onInputChanged, this);
            this.amountInput.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onInputEnded, this);
        }
    }

    onDestroy() {
        if (this.cancelBtn?.node?.isValid) this.cancelBtn.node.off(Button.EventType.CLICK, this.onCancel, this);
        if (this.confirmBtn?.node?.isValid) this.confirmBtn.node.off(Button.EventType.CLICK, this.onConfirm, this);
        if (this.allBtn?.node?.isValid) this.allBtn.node.off(Button.EventType.CLICK, this.onAll, this);
        if (this.maskNode?.isValid) this.maskNode.off(Node.EventType.TOUCH_END, this.onCancel, this);
        if (this.amountInput?.node?.isValid) {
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
        if (this.balanceLabel) this.balanceLabel.string = `可用余额 ${this.fmtThousand(this.floor(o.balance, 2))} ${o.symbol}`;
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
        this.amountInput.string = this.fmtPlain(this.floor(this._opts.balance, this._opts.decimals));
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
        // 弹窗不做校验，数量、最低质押额、余额都在发交易前由 onConfirm 检查，抛出的错误显示在 TipLabel
        const amount = parseFloat(this.amountInput?.string || '');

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
            income == null || isNaN(income) ? '--' : `${this.fmtThousand(income, 4)} ${o.symbol}`;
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

    /** 截断到 digits 位小数。余额不能四舍五入，否则显示的、点「全部」填入的会比实际余额多，被判成余额不足 */
    private floor(n: number, digits: number): number {
        const rounded = Number(n.toFixed(digits));
        return rounded > n ? Number((rounded - Math.pow(10, -digits)).toFixed(digits)) : rounded;
    }

    /** 12389 -> "12,389.00"(默认两位小数,千分位) */
    private fmtThousand(n: number, digits = 2): string {
        const [i, d] = n.toFixed(digits).split('.');
        return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + d;
    }

    /** 输入框用:去掉多余 0,不带千分位 */
    private fmtPlain(n: number): string {
        return Number(n.toFixed(this._opts.decimals)).toString();
    }

    /**
     * 场景里 EditBox/TEXT_LABEL 的颜色配错了（质押弹窗是全透明，赎回弹窗是白字配浅色底），输入内容看不见。
     * 网页上编辑时的原生输入框也沿用这个颜色，这里统一改成和占位文字同色、不透明。
     * 编辑器里把 TEXT_LABEL 颜色改成 #242631 后，这段可以删掉。
     */
    private fixInputTextColor() {
        const text = this.amountInput.textLabel;
        if (!text) return;
        const ref = this.amountInput.placeholderLabel?.color;
        text.color = ref ? new Color(ref.r, ref.g, ref.b, 255) : new Color(36, 38, 49, 255);
    }

    // ===================== 动画 =====================
    // 注意：不要缩放 Panel。Panel 和子节点上有 Widget，激活那一帧如果 scale != 1，
    // Widget 会把宽度算成 宽/scale（0.8 时 660 → 825），且之后不会再自动改回，弹窗会被横向撑宽。
    // 所以这里只做淡入 + 纵向位移（Panel 的 Widget 只管左右，不影响 y）。

    private playOpen() {
        if (!this._opacity || !this.panelNode) return;
        Tween.stopAllByTarget(this.panelNode);
        Tween.stopAllByTarget(this._opacity);
        const base = this._panelPos;
        this.panelNode.setScale(Vec3.ONE);
        this.panelNode.setPosition(base.x, base.y - 40, base.z);
        this._opacity.opacity = 0;
        tween(this._opacity).to(0.18, { opacity: 255 }).start();
        tween(this.panelNode).to(0.22, { position: new Vec3(this.panelNode.position.x, base.y, base.z) }, { easing: 'backOut' }).start();
    }

    private playClose(done: () => void) {
        if (!this._opacity || !this.panelNode) return done();
        Tween.stopAllByTarget(this.panelNode);
        Tween.stopAllByTarget(this._opacity);
        const base = this._panelPos;
        tween(this.panelNode).to(0.15, { position: new Vec3(this.panelNode.position.x, base.y - 30, base.z) }).start();
        tween(this._opacity).to(0.15, { opacity: 0 }).call(() => {
            this.panelNode.setPosition(this.panelNode.position.x, base.y, base.z);
            done();
        }).start();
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
