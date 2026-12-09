import {
    _decorator, Component, Node, UITransform, ScrollView, Widget, Layout,
    view, tween, Vec3, UIOpacity, Tween, Size,
} from 'cc';

const { ccclass, property } = _decorator;

/**
 * 通用弹窗(Cocos Creator 3.8.4)
 * - 高度随内容自适应,最大不超过屏幕可视高度的 maxHeightRatio(默认 70%)
 * - 超出时内容区自动变为可滚动
 * - 点击遮罩关闭、带打开/关闭动画
 *
 * 节点结构:
 * Popup(挂本脚本, 铺满全屏)
 * ├─ Mask        半透明黑色背景(点击关闭)
 * └─ Panel       弹窗背景, 锚点(0.5,0.5)
 *    ├─ Header   Widget: 上对齐, 高度 = headerHeight
 *    ├─ ScrollView  Widget: 上=headerHeight 下=footerHeight 左右=padding
 *    │   └─ view → content (锚点0.5,1, Layout 垂直, ResizeMode=CONTAINER)
 *    └─ Footer   (可选)
 */
@ccclass('PopupDialog')
export class PopupDialog extends Component {

    @property({ type: Node, tooltip: '遮罩节点,点击可关闭' })
    maskNode: Node | null = null;

    @property({ type: Node, tooltip: '弹窗面板(背景)节点' })
    panel: Node | null = null;

    @property({ type: ScrollView, tooltip: '内容滚动视图' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: 'ScrollView 的 content 节点' })
    content: Node | null = null;

    @property({ range: [0.1, 1, 0.01], slide: true, tooltip: '最大高度占屏幕高度比例' })
    maxHeightRatio = 0.7;

    @property({ tooltip: '顶部标题栏高度(滚动区上边距)' })
    headerHeight = 80;

    @property({ tooltip: '底部留白/提示区高度(滚动区下边距)' })
    footerHeight = 40;

    @property({ tooltip: '弹窗最小高度' })
    minHeight = 200;

    @property({ tooltip: '点击遮罩是否关闭' })
    closeOnMask = true;

    @property({ tooltip: '是否播放打开/关闭动画' })
    useAnimation = true;

    /** 关闭后的回调 */
    onClosed: (() => void) | null = null;

    private _closing = false;

    protected onLoad() {
        this.maskNode?.on(Node.EventType.TOUCH_END, this.onMaskClick, this);
        this.content?.on(Node.EventType.SIZE_CHANGED, this.refresh, this);
        this.content?.on(Node.EventType.CHILD_ADDED, this.scheduleRefresh, this);
        this.content?.on(Node.EventType.CHILD_REMOVED, this.scheduleRefresh, this);
        view.on('canvas-resize', this.refresh, this);
    }

    protected onDestroy() {
        try { this.maskNode?.off(Node.EventType.TOUCH_END, this.onMaskClick, this); } catch (_) {}
        try { this.content?.off(Node.EventType.SIZE_CHANGED, this.refresh, this); } catch (_) {}
        try { this.content?.off(Node.EventType.CHILD_ADDED, this.scheduleRefresh, this); } catch (_) {}
        try { this.content?.off(Node.EventType.CHILD_REMOVED, this.scheduleRefresh, this); } catch (_) {}
        try { view.off('canvas-resize', this.refresh, this); } catch (_) {}
    }

    /** 内容填充完后调用 */
    open() {
        this._closing = false;
        this.node.active = true;
        this.refresh();
        this.scheduleOnce(this.refresh, 0); // 下一帧再刷一次,保证 Layout/Label 尺寸已生效
        this.playOpen();
    }

    /** 关闭并销毁弹窗 */
    close() {
        if (this._closing) return;
        this._closing = true;
        const done = () => {
            this.onClosed?.();
            this.onClosed = null;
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

    /** 弹窗高度 = min(内容高 + 头尾, 屏幕可视高度 * maxHeightRatio) */
    refresh = () => {
        if (!this.panel || !this.scrollView || !this.content) return;

        this.content.getComponent(Layout)?.updateLayout();

        const contentH = this.content.getComponent(UITransform)!.height;
        const maxH = view.getVisibleSize().height * this.maxHeightRatio;
        const wantH = contentH + this.headerHeight + this.footerHeight;
        const panelH = Math.max(this.minHeight, Math.min(wantH, maxH));

        const tf = this.panel.getComponent(UITransform)!;
        tf.setContentSize(new Size(tf.width, panelH));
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

    private onMaskClick() {
        if (this.closeOnMask) this.close();
    }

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