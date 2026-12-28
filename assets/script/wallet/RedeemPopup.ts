import {
    _decorator, Component, Node, Label, EditBox, Button,
    UIOpacity, Vec3, tween, Tween, Sprite, SpriteFrame, BlockInputEvents, Color,
} from 'cc';
const { ccclass, property } = _decorator;

/** 赎回弹窗打开参数 */
export interface RedeemPopupOptions {
    /** 持仓数量(最多可赎回数量) */
    holdAmount: number;
    /** 代币符号,默认 ERA */
    symbol?: string;
    /** 代币图标 */
    icon?: SpriteFrame;
    /** 最小赎回数量,默认 0 */
    minAmount?: number;
    /** 输入小数位数,默认 2 */
    decimals?: number;
    /** 当前累计可领取收益总额(全部赎回时可领取的数量),按赎回比例分摊显示 */
    totalReward?: number;
    /** 自定义:可领取累计收益 = f(赎回数量),优先级高于 totalReward */
    calcReward?: (amount: number) => number;
    /** 自定义:预计退回本金 = f(赎回数量),默认等于赎回数量 */
    calcPrincipal?: (amount: number) => number;
    /** 确认回调,async 抛异常会在弹窗中提示 */
    onConfirm?: (amount: number) => void | Promise<void>;
    /** 取消/关闭回调 */
    onCancel?: () => void;
}

/**
 * 赎回质押弹窗
 * (UI:标题"赎回质押" / 赎回数量 / 持仓数量 / 全部赎回 / 输入框 / ERA /
 *  可领取累计收益 / 预计退回本金 / 取消 / 确认赎回 / 点击当前区域可关闭页面)
 *
 * 节点结构:
 * RedeemPopup (挂本脚本, 全屏)
 * ├─ Mask                    半透明背景,点击关闭(对应 maskNode)
 * │   └─ CloseTipLabel       "点击当前区域可关闭页面"(可选)
 * └─ Panel                   弹窗主体(必须加 BlockInputEvents)
 *    ├─ TitleLabel           "赎回质押"
 *    ├─ SubTitleLabel        "赎回数量"(静态,可不绑定)
 *    ├─ InfoBox(浅蓝底)
 *    │   ├─ HoldLabel        "持仓数量 700.00 ERA"
 *    │   ├─ AllBtn           "全部赎回"
 *    │   ├─ AmountInput      EditBox
 *    │   ├─ TokenIcon        Sprite
 *    │   └─ TokenLabel       "ERA"
 *    ├─ RewardValueLabel     可领取累计收益 数值 "--"
 *    ├─ PrincipalValueLabel  预计退回本金 数值 "--"
 *    ├─ TipLabel             错误提示(可选)
 *    ├─ CancelBtn            蓝色"取消"
 *    └─ ConfirmBtn           橙色"确认赎回"
 */
@ccclass('RedeemPopup')
export class RedeemPopup extends Component {
    @property(Node) maskNode: Node = null!;
    @property(Node) panelNode: Node = null!;

    @property(Label) titleLabel: Label = null!;
    @property(Label) holdLabel: Label = null!;
    @property(EditBox) amountInput: EditBox = null!;
    @property(Sprite) tokenIcon: Sprite = null!;
    @property(Label) tokenLabel: Label = null!;
    @property(Label) rewardValueLabel: Label = null!;
    @property(Label) principalValueLabel: Label = null!;
    @property(Label) tipLabel: Label = null!;

    @property(Button) allBtn: Button = null!;
    @property(Button) cancelBtn: Button = null!;
    @property(Button) confirmBtn: Button = null!;

    private _opts!: Required<Pick<RedeemPopupOptions, 'holdAmount' | 'symbol' | 'minAmount' | 'decimals'>> & RedeemPopupOptions;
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

        if (this.amountInput) {
            this.fixInputTextColor();
            this.amountInput.node.on(EditBox.EventType.TEXT_CHANGED, this.onInputChanged, this);
            this.amountInput.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onInputEnded, this);
        }
    }

    onDestroy() {
        if (this.cancelBtn?.node?.isValid) this.cancelBtn?.node?.off?.(Button.EventType.CLICK, this.onCancel, this);
        if (this.confirmBtn?.node?.isValid) this.confirmBtn?.node?.off?.(Button.EventType.CLICK, this.onConfirm, this);
        if (this.allBtn?.node?.isValid)  this.allBtn?.node?.off?.(Button.EventType.CLICK, this.onAll, this);
        if (this.maskNode?.isValid) this.maskNode?.off?.(Node.EventType.TOUCH_END, this.onCancel, this);
        if (this.amountInput) {
            this.amountInput?.node?.off?.(EditBox.EventType.TEXT_CHANGED, this.onInputChanged, this);
            this.amountInput?.node?.off?.(EditBox.EventType.EDITING_DID_ENDED, this.onInputEnded, this);
        }
        Tween.stopAllByTarget(this.panelNode);
        if (this._opacity) Tween.stopAllByTarget(this._opacity);
    }

    // ===================== 对外接口 =====================

    show(opts: RedeemPopupOptions) {
        this._opts = { symbol: 'ERA', minAmount: 0, decimals: 2, ...opts };
        this._busy = false;
        this.node.active = true;

        const o = this._opts;
        if (this.titleLabel) this.titleLabel.string = '赎回质押';
        if (this.holdLabel) this.holdLabel.string = `持仓数量 ${this.fmtThousand(o.holdAmount)} ${o.symbol}`;
        if (this.tokenLabel) this.tokenLabel.string = o.symbol;
        if (this.tokenIcon && o.icon) this.tokenIcon.spriteFrame = o.icon;
        if (this.amountInput) {
            this.amountInput.string = '';
            this.amountInput.placeholder = '请输入赎回数量';
        }
        this.updatePreview();
        this.setTip('');
        this.setBtnEnabled(true);
        this.playOpen();
    }

    hide() {
        this.playClose(() => { this.node.active = false; });
    }

    // ===================== 事件 =====================

    /** "全部赎回":填入全部持仓 */
    private onAll() {
        if (!this.amountInput) return;
        // 截断不四舍五入，否则可能比持仓多，被判成超出数量
        const p = Math.pow(10, this._opts.decimals);
        this.amountInput.string = this.fmtPlain(Math.floor(this._opts.holdAmount * p + 1e-6) / p);
        this.updatePreview();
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
        this.updatePreview();
        this.setTip('');
    }

    private onInputEnded(box: EditBox) {
        const v = parseFloat(box.string);
        if (!isNaN(v)) box.string = this.fmtPlain(v);
        this.updatePreview();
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
        const { holdAmount, minAmount, symbol } = this._opts;

        if (isNaN(amount) || amount <= 0) return this.setTip('请输入赎回数量');
        if (amount < minAmount) return this.setTip(`最小赎回数量为 ${minAmount} ${symbol}`);
        if (amount > holdAmount) return this.setTip('赎回数量不能超过持仓数量');

        this._busy = true;
        this.setBtnEnabled(false);
        try {
            await this._opts.onConfirm?.(amount);
            this.hide();
        } catch (e: any) {
            this.setTip(e?.message || '赎回失败,请重试');
            this.setBtnEnabled(true);
        } finally {
            this._busy = false;
        }
    }

    // ===================== 显示 =====================

    /** 刷新"可领取累计收益"和"预计退回本金",未输入显示 "--" */
    private updatePreview() {
        const amount = parseFloat(this.amountInput?.string || '');
        const valid = !isNaN(amount) && amount > 0;
        const o = this._opts;

        if (this.rewardValueLabel) {
            let reward: number | null = null;
            if (valid) {
                if (o.calcReward) reward = o.calcReward(amount);
                else if (o.totalReward != null && o.holdAmount > 0) {
                    reward = o.totalReward * Math.min(amount, o.holdAmount) / o.holdAmount;
                }
            }
            this.rewardValueLabel.string =
                reward == null || isNaN(reward) ? '--' : `${this.fmtThousand(reward)} ${o.symbol}`;
        }

        if (this.principalValueLabel) {
            let principal: number | null = null;
            if (valid) principal = o.calcPrincipal ? o.calcPrincipal(amount) : amount;
            this.principalValueLabel.string =
                principal == null || isNaN(principal) ? '--' : `${this.fmtThousand(principal)} ${o.symbol}`;
        }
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

    /** 700 -> "700.00"(两位小数 + 千分位) */
    private fmtThousand(n: number): string {
        const [i, d] = n.toFixed(2).split('.');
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
 @property(RedeemPopup) redeemPopup: RedeemPopup = null!;

 this.redeemPopup.show({
     holdAmount: 700,
     symbol: 'ERA',
     totalReward: 35.5,                 // 全部赎回可领取的累计收益,按比例显示
     // calcPrincipal: (a) => a * 0.99, // 如有赎回手续费,自定义本金
     icon: this.eraIconFrame,
     onConfirm: async (amount) => {
         await Api.unstake(amount);     // 失败 throw new Error('xxx') 会显示在 TipLabel
     },
 });
*/
