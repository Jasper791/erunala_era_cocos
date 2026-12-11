import {
    _decorator, Component, Node, UITransform, ScrollView, Widget, Layout, Label,
    view, tween, Vec3, UIOpacity, Tween, Size, Prefab, instantiate,
} from 'cc';

const { ccclass, property } = _decorator;

/** 弹窗参数 */
export interface ConfirmOptions {
    /** 标题 */
    title?: string;
    /** 文本内容(与 contentNode 二选一) */
    message?: string;
    /** 自定义内容:传入 Node 或 Prefab,会被加到 ScrollView 的 content 下 */
    contentNode?: Node | Prefab;
    /** 确认按钮文字,默认"确认" */
    confirmText?: string;
    /** 取消按钮文字,默认"取消" */
    cancelText?: string;
    /** 是否显示取消按钮,默认 true(false 时变成单按钮提示框) */
    showCancel?: boolean;
    /** 点击遮罩是否关闭(视为取消),默认 false */
    closeOnMask?: boolean;
    onConfirm?: () => void;
    onCancel?: () => void;
    /** 关闭后回调,confirmed=true 表示点了确认 */
    onClosed?: (confirmed: boolean) => void;
}

/**
 * 确认弹窗(Cocos Creator 3.8.4)
 *
 * 节点结构(与你的预制体一致):
 * ConfirmDialog (挂本脚本, 铺满全屏)
 * ├─ Mask
 * └─ Panel
 *    ├─ Header          (内含标题 Label,拖到 titleLabel)
 *    ├─ ScrollView
 *    │   └─ view → content (Layout 垂直, ResizeMode=CONTAINER)
 *    │              └─ MessageLabel (Label, Overflow=RESIZE_HEIGHT, 拖到 messageLabel)
 *    └─ bts
 *       ├─ cancle-btn  (拖到 cancelBtn)  内含 Label
 *       └─ confirm-btn (拖到 confirmBtn) 内含 Label
 *
 * 注意:bts 建议加 Widget(下对齐),这样弹窗高度变化时按钮始终贴底。
 */
@ccclass('ConfirmDialog')
export class ConfirmDialog extends Component {

    @property({ type: Node, tooltip: '遮罩节点' })
    maskNode: Node | null = null;

    @property({ type: Node, tooltip: '弹窗面板(背景)节点' })
    panel: Node | null = null;

    @property({ type: Label, tooltip: '标题 Label' })
    titleLabel: Label | null = null;

    @property({ type: ScrollView, tooltip: '内容滚动视图' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: 'ScrollView 的 content 节点' })
    content: Node | null = null;

    @property({ type: Label, tooltip: 'content 下用于显示文本的 Label' })
    messageLabel: Label | null = null;

    @property({ type: Node, tooltip: '确认按钮节点' })
    confirmBtn: Node | null = null;

    @property({ type: Node, tooltip: '取消按钮节点' })
    cancelBtn: Node | null = null;

    @property({ range: [0.1, 1, 0.01], slide: true, tooltip: '最大高度占屏幕高度比例' })
    maxHeightRatio = 0.7;

    @property({ tooltip: '顶部标题栏高度(滚动区上边距)' })
    headerHeight = 80;

    @property({ tooltip: '底部按钮区高度(滚动区下边距)' })
    footerHeight = 90;

    @property({ tooltip: '弹窗最小高度' })
    minHeight = 260;

    @property({ tooltip: '文本左右留白(用于计算 Label 宽度)' })
    messagePadding = 40;

    @property({ tooltip: '是否播放打开/关闭动画' })
    useAnimation = true;

    private _opts: ConfirmOptions = {};
    private _closing = false;
    private _customNode: Node | null = null;

    // ───────────────── 生命周期 ─────────────────

    protected onLoad() {
        this.maskNode?.on(Node.EventType.TOUCH_END, this.onMaskClick, this);
        // 面板上注册空监听,防止点击面板空白处穿透到遮罩而误关闭
        this.panel?.on(Node.EventType.TOUCH_START, this.stopPropagation, this);
        this.panel?.on(Node.EventType.TOUCH_END, this.stopPropagation, this);

        this.confirmBtn?.on(Node.EventType.TOUCH_END, this.onConfirmClick, this);
        this.cancelBtn?.on(Node.EventType.TOUCH_END, this.onCancelClick, this);

        this.content?.on(Node.EventType.SIZE_CHANGED, this.refresh, this);
        this.content?.on(Node.EventType.CHILD_ADDED, this.scheduleRefresh, this);
        this.content?.on(Node.EventType.CHILD_REMOVED, this.scheduleRefresh, this);
        view.on('canvas-resize', this.refresh, this);
    }

    protected onDestroy() {
        try { this.maskNode?.off(Node.EventType.TOUCH_END, this.onMaskClick, this); } catch (_) {}
        try { this.panel?.off(Node.EventType.TOUCH_START, this.stopPropagation, this); } catch (_) {}
        try { this.panel?.off(Node.EventType.TOUCH_END, this.stopPropagation, this); } catch (_) {}
        try { this.confirmBtn?.off(Node.EventType.TOUCH_END, this.onConfirmClick, this); } catch (_) {}
        try { this.cancelBtn?.off(Node.EventType.TOUCH_END, this.onCancelClick, this); } catch (_) {}
        try { this.content?.off(Node.EventType.SIZE_CHANGED, this.refresh, this); } catch (_) {}
        try { this.content?.off(Node.EventType.CHILD_ADDED, this.scheduleRefresh, this); } catch (_) {}
        try { this.content?.off(Node.EventType.CHILD_REMOVED, this.scheduleRefresh, this); } catch (_) {}
        try { view.off('canvas-resize', this.refresh, this); } catch (_) {}
    }

    // ───────────────── 对外接口 ─────────────────

    /** 显示弹窗并填充内容 */
    show(opts: ConfirmOptions) {
        this._opts = opts;
        this._closing = false;
        this.node.active = true;

        // 标题
        if (this.titleLabel) this.titleLabel.string = opts.title ?? '提示';

        // 按钮文字
        this.setBtnText(this.confirmBtn, opts.confirmText ?? '确认');
        this.setBtnText(this.cancelBtn, opts.cancelText ?? '取消');

        // 单/双按钮
        const showCancel = opts.showCancel !== false;
        if (this.cancelBtn) this.cancelBtn.active = showCancel;
        if (!showCancel && this.confirmBtn) {
            const p = this.confirmBtn.position;
            this.confirmBtn.setPosition(0, p.y, p.z); // 单按钮居中
        }

        // 动态内容
        this.fillContent(opts);

        this.refresh();
        this.scheduleOnce(this.refresh, 0); // 下一帧再刷一次,保证 Layout/Label 尺寸已生效
        this.playOpen();
    }

    /** 主动关闭(confirmed 表示是否视为确认) */
    close(confirmed = false) {
        if (this._closing) return;
        this._closing = true;

        const done = () => {
            const o = this._opts;
            if (confirmed) o.onConfirm?.(); else o.onCancel?.();
            o.onClosed?.(confirmed);
            this._opts = {};
            this.node.destroy();
        };

        if (this.useAnimation && this.panel) {
            const op = this.getOpacity(this.panel);
            Tween.stopAllByTarget(this.panel);
            Tween.stopAllByTarget(op);
            tween(this.panel).to(0.15, { scale: new Vec3(0.85, 0.85, 1) }).call(done).start();
            tween(op).to(0.15, { opacity: 0 }).start();
        } else {
            done();
        }
    }

    /** 运行时更新文本内容(弹窗已显示时也可调用) */
    setMessage(text: string) {
        if (!this.messageLabel) return;
        this.messageLabel.node.active = true;
        this.messageLabel.string = text;
        this.fitMessageLabel();
        this.scheduleRefresh();
    }

    // ───────────────── 内容填充 ─────────────────

    private fillContent(opts: ConfirmOptions) {
        // 清理上一次的自定义内容
        if (this._customNode && this._customNode.isValid) this._customNode.destroy();
        this._customNode = null;

        if (opts.contentNode) {
            // 自定义内容:隐藏默认文本,挂入自定义节点
            if (this.messageLabel) this.messageLabel.node.active = false;
            const n = opts.contentNode instanceof Prefab
                ? instantiate(opts.contentNode)
                : opts.contentNode;
            this._customNode = n;
            this.content?.addChild(n);
        } else if (this.messageLabel) {
            this.messageLabel.node.active = true;
            this.messageLabel.string = opts.message ?? '';
            this.fitMessageLabel();
        }
    }

    /** 让文本自动换行并撑开高度 */
    private fitMessageLabel() {
        const label = this.messageLabel;
        if (!label || !this.content) return;
        label.overflow = Label.Overflow.RESIZE_HEIGHT;
        label.enableWrapText = true;
        const w = this.content.getComponent(UITransform)!.width - this.messagePadding * 2;
        const tf = label.getComponent(UITransform)!;
        tf.setContentSize(new Size(Math.max(w, 50), tf.height));
        label.updateRenderData(true); // 立即计算文本高度
    }

    private setBtnText(btn: Node | null, text: string) {
        const label = btn?.getComponentInChildren(Label);
        if (label) label.string = text;
    }

    // ───────────────── 自适应高度 ─────────────────

    /** 弹窗高度 = min(内容高 + 头尾, 屏幕可视高度 * maxHeightRatio) */
    refresh = () => {
        if (!this.panel || !this.scrollView || !this.content) return;
        if (!this.isValid) return;

        this.content.getComponent(Layout)?.updateLayout();

        const contentH = this.content.getComponent(UITransform)!.height;
        const maxH = view.getVisibleSize().height * this.maxHeightRatio;
        const wantH = contentH + this.headerHeight + this.footerHeight;
        const panelH = Math.max(this.minHeight, Math.min(wantH, maxH));

        // const tf = this.panel.getComponent(UITransform)!;
        // tf.setContentSize(new Size(tf.width, panelH));
        this.panel.getComponentsInChildren(Widget).forEach(w => w.updateAlignment());

        const viewH = panelH - this.headerHeight - this.footerHeight;
        const overflow = contentH > viewH + 0.5;
        this.scrollView.vertical = overflow;
        this.scrollView.horizontal = false;
        this.scrollView.elastic = overflow;
        if (!overflow) this.scrollView.scrollToTop(0);
    };

    private scheduleRefresh() {
        this.unschedule(this.refresh);
        this.scheduleOnce(this.refresh, 0);
    }

    // ───────────────── 事件 ─────────────────

    private onConfirmClick() { this.close(true); }

    private onCancelClick() { this.close(false); }

    private onMaskClick() {
        if (this._opts.closeOnMask) this.close(false);
    }

    private stopPropagation(e: any) { e?.propagationStopped !== undefined && (e.propagationStopped = true); }

    // ───────────────── 动画 ─────────────────

    private getOpacity(node: Node): UIOpacity {
        return node.getComponent(UIOpacity) || node.addComponent(UIOpacity);
    }

    private playOpen() {
        if (!this.useAnimation || !this.panel) return;
        const op = this.getOpacity(this.panel);
        Tween.stopAllByTarget(this.panel);
        Tween.stopAllByTarget(op);
        this.panel.setScale(0.85, 0.85, 1);
        op.opacity = 0;
        tween(this.panel).to(0.2, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
        tween(op).to(0.2, { opacity: 255 }).start();
    }
}
