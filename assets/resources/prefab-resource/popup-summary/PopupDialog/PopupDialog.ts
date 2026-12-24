import {
    _decorator, Component, Node, UITransform, ScrollView, Widget, Layout,
    view, Size, Label,
} from 'cc';
import { PopupAnim } from '../PopupAnim';

const { ccclass, property } = _decorator;

/**
 * 通用弹窗(Cocos Creator 3.8.4)
 * - 高度随内容自适应,最小 minHeight(默认 400),最大不超过屏幕可视高度的 maxHeightRatio(默认 70%)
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

    @property({ type: Label, tooltip: '标题文字, 不填则查找 Panel/Header/Label' })
    titleLabel: Label | null = null;

    @property({ range: [0.1, 1, 0.01], slide: true, tooltip: '最大高度占屏幕高度比例' })
    maxHeightRatio = 0.7;

    @property({ tooltip: '顶部标题栏高度(滚动区上边距)' })
    headerHeight = 80;

    @property({ tooltip: '底部留白/提示区高度(滚动区下边距)' })
    footerHeight = 40;

    @property({ tooltip: '弹窗最小高度' })
    minHeight = 400;

    @property({ tooltip: '点击遮罩是否关闭' })
    closeOnMask = true;

    @property({ tooltip: '是否播放打开/关闭动画' })
    useAnimation = true;

    /** 关闭后的回调 */
    onClosed: (() => void) | null = null;

    private _closing = false;
    private _anim: PopupAnim | null = null;
    private _panelY = 0;        // 面板静止时的位置, 打开动画期间 position 是偏移的
    private _tip: Node | null = null;
    private _tipY = 0;

    protected onLoad() {
        this._panelY = this.panel?.position.y ?? 0;
        this._tip = this.maskNode?.getChildByName('Tip') ?? null;
        this._tipY = this._tip?.position.y ?? 0;
        this.maskNode?.on(Node.EventType.TOUCH_END, this.onMaskClick, this);
        this.content?.on(Node.EventType.SIZE_CHANGED, this.refresh, this);
        this.content?.on(Node.EventType.CHILD_ADDED, this.scheduleRefresh, this);
        this.content?.on(Node.EventType.CHILD_REMOVED, this.scheduleRefresh, this);
        view.on('canvas-resize', this.refresh, this);
    }

    protected onDestroy() {
        this._anim?.stop();
        try { this.maskNode?.off(Node.EventType.TOUCH_END, this.onMaskClick, this); } catch (_) {}
        try { this.content?.off(Node.EventType.SIZE_CHANGED, this.refresh, this); } catch (_) {}
        try { this.content?.off(Node.EventType.CHILD_ADDED, this.scheduleRefresh, this); } catch (_) {}
        try { this.content?.off(Node.EventType.CHILD_REMOVED, this.scheduleRefresh, this); } catch (_) {}
        try { view.off('canvas-resize', this.refresh, this); } catch (_) {}
    }

    setTitle(title: string) {
        const label = this.titleLabel ?? this.panel?.getChildByPath('Header/Label')?.getComponent(Label);
        if (label) label.string = title;
        else console.warn('[PopupDialog] 没有找到标题 Label');
    }

    /** 不出现滚动时, 内容最多能有多高 */
    get maxContentHeight(): number {
        const layout = this.content?.getComponent(Layout);
        return view.getVisibleSize().height * this.maxHeightRatio - this.headerHeight - this.footerHeight
            - (layout?.paddingTop ?? 0) - (layout?.paddingBottom ?? 0);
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
        if (this.useAnimation && this._anim) this._anim.close(done);
        else done();
    }

    /** 弹窗高度 = min(内容高 + 头尾, 屏幕可视高度 * maxHeightRatio) */
    refresh = () => {
        if (!this.panel || !this.scrollView || !this.content) return;

        this.content.getComponent(Layout)?.updateLayout();

        const contentH = this.content.getComponent(UITransform)!.height;
        const maxH = view.getVisibleSize().height * this.maxHeightRatio;
        const wantH = contentH + this.headerHeight + this.footerHeight;
        const panelH = Math.max(this.minHeight, Math.min(wantH, maxH));

        // content 有 Widget 顶对齐, 下面重新对齐会回到顶部, 先记下滚动了多少
        const viewTf = this.content.parent!.getComponent(UITransform)!;
        const scrolled = this.content.position.y - viewTf.height / 2;

        const tf = this.panel.getComponent(UITransform)!;
        tf.setContentSize(new Size(tf.width, panelH));
        this.panel.getComponentsInChildren(Widget).forEach(w => w.updateAlignment());

        const viewH = panelH - this.headerHeight - this.footerHeight;
        const overflow = contentH > viewH + 0.5;
        this.scrollView.vertical = overflow;
        this.scrollView.horizontal = false;
        this.scrollView.elastic = overflow;
        if (overflow) {
            const y = Math.max(0, Math.min(scrolled, contentH - viewTf.height));
            this.content.setPosition(this.content.position.x, viewTf.height / 2 + y);
        } else {
            this.scrollView.scrollToTop(0);
        }
        // 不需要滚动时关掉, 避免和内容里自带的列表抢手势
        this.scrollView.enabled = overflow;

        // 面板较高时会盖住下面的关闭提示, 往下让一让
        const tipY = Math.min(this._tipY, this._panelY - panelH / 2 - 35);
        this._tip?.setPosition(this._tip.position.x, tipY);
    };

    private scheduleRefresh() {
        this.unschedule(this.refresh);
        this.scheduleOnce(this.refresh, 0);
    }

    private onMaskClick() {
        if (this.closeOnMask) this.close();
    }

    private playOpen() {
        if (!this.useAnimation) return;
        this._anim = this._anim ?? new PopupAnim(this.node, this.panel);
        this._anim.open();
    }
}
