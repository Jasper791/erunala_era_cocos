import {
    _decorator, Component, Node, Label, EditBox, Button,
    UIOpacity, Vec3, tween, Tween, Sprite, SpriteFrame, BlockInputEvents, Color,
    CCInteger, instantiate, Layout, UITransform,
} from 'cc';
const { ccclass, property } = _decorator;

/** 快捷比例按钮的间距，quick-row 的 Layout 里填了 Spacing X 时以编辑器为准 */
const QUICK_GAP = 12;
/** 输入框最少允许的长度，太短时填入大额余额会被截断 */
const INPUT_MAX_LENGTH = 20;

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
 * 质押弹窗，挂在 StatePup 预制体根节点，节点都在编辑器里拖
 *
 * StatePup
 * ├─ Mask                       点击关闭 → maskNode
 * └─ Panel                      → panelNode
 *    ├─ Header/Label            → titleLabel
 *    └─ Content
 *       ├─ input/balance-row    balance-label → balanceLabel，all-btn → allBtn
 *       ├─ input/input-row      EditBox → amountInput，icon → tokenIcon，symbol → tokenLabel
 *       ├─ quick-row/quick-item → quickItem，只放一个，其余比例由脚本复制
 *       ├─ tip/IncomeValu       → incomeValueLabel
 *       └─ footer-wrap          cancel-btn → cancelBtn，confirm-btn → confirmBtn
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

    @property({ type: Node, tooltip: '快捷比例按钮，拖 quick-row/quick-item' })
    quickItem: Node | null = null;

    @property({ type: [CCInteger], tooltip: '快捷比例（百分数），从左到右' })
    quickPercents: number[] = [10, 20, 50, 80, 100];

    private _quickBtns: Button[] = [];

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
        this.createQuickItems();
        if (this.amountInput) {
            this.fixInputTextColor();
            const max = this.amountInput.maxLength;
            if (max >= 0 && max < INPUT_MAX_LENGTH) this.amountInput.maxLength = INPUT_MAX_LENGTH;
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
        if (this.amountInput) this.amountInput.string = '';   // 占位文字用预制体里的 0.00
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
        this.fillPercent(100);
    }

    /** 按可用余额的百分比填入数量 */
    private fillPercent(percent: number) {
        if (this._busy || !this.amountInput) return;
        const { balance, decimals } = this._opts;
        // toFixed(8) 去掉浮点误差，避免 2.47 算成 2.4699999 后被截成 2.46
        const amount = percent >= 100 ? balance : Number((balance * percent / 100).toFixed(8));
        this.amountInput.string = this.fmtPlain(this.floor(amount, decimals));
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

    /** 用 quick-item 复制出每个比例的按钮，等宽铺满一行 */
    private createQuickItems() {
        const template = this.quickItem;
        const row = template?.parent;
        if (!template || !row) {
            console.error('[StakePopup] 请在属性检查器中绑定 quickItem');
            return;
        }
        const count = this.quickPercents.length;
        template.active = count > 0;
        if (!count) return;

        const layout = row.getComponent(Layout);
        const gap = layout?.spacingX || QUICK_GAP;
        if (layout) layout.spacingX = gap;
        const width = (row.getComponent(UITransform)!.width - gap * (count - 1)) / count;

        // 按钮自带的 Layout 会按文字宽度改尺寸，关掉才能等宽
        const itemLayout = template.getComponent(Layout);
        if (itemLayout) itemLayout.enabled = false;
        template.getComponent(UITransform)!.width = width;

        // 先复制再绑定事件，避免把第一个按钮的点击事件带过去
        const nodes = this.quickPercents.map((_, i) => i === 0 ? template : instantiate(template));
        nodes.forEach((node, i) => {
            const percent = this.quickPercents[i];
            if (i > 0) node.parent = row;
            const label = node.getComponentInChildren(Label);
            if (label) {
                label.string = `${percent}%`;
                label.node.setPosition(0, label.node.position.y);
            }
            node.on(Button.EventType.CLICK, () => this.fillPercent(percent), this);
            const btn = node.getComponent(Button);
            if (btn) this._quickBtns.push(btn);
        });
        layout?.updateLayout();
    }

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
        this._quickBtns.forEach(btn => { btn.interactable = on; });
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
