import { _decorator, Component, Node, ScrollView, UITransform, view, Widget } from 'cc';
const { ccclass, property, menu, disallowMultiple } = _decorator;

/**
 * 弹窗适配：限制面板宽度并保持水平居中，不随屏幕拉宽。
 *
 * 手机键盘弹起时网页可视区域变矮，SceneAdapter 会切换成适配高度，画布变得很宽；
 * 面板如果用 Widget 左右拉伸，会跟着变宽，靠边的内容就跑到屏幕外。
 *
 * 用法：挂在弹窗根节点上，面板节点名为 panel 时不用拖引用。
 * 要求：弹窗根节点和面板的锚点都是 0.5；面板的高度和上下位置不受影响，mask 仍然铺满屏幕。
 */
@ccclass('PopupAdapter')
@disallowMultiple
@menu('自定义/PopupAdapter')
export class PopupAdapter extends Component {
    @property({ type: Node, tooltip: '弹窗面板，不填则查找名为 panel 的子节点' })
    panel: Node | null = null;

    @property({ tooltip: '面板最大宽度' })
    maxWidth: number = 660;

    @property({ tooltip: '屏幕较窄时，面板左右至少留出的边距' })
    margin: number = 30;

    onLoad() {
        this.panel = this.panel || this.node.getChildByName('panel');
        if (!this.panel) {
            console.warn('[PopupAdapter] 没有找到弹窗面板 panel', this.node.name);
            return;
        }
        // 宽度改由本脚本控制；取消拉伸时引擎会重置宽度，后面 adapt 会重新设置
        const widget = this.panel.getComponent(Widget);
        if (widget) {
            widget.isAlignLeft = false;
            widget.isAlignRight = false;
        }
        const pos = this.panel.position;
        this.panel.setPosition(0, pos.y, pos.z);
    }

    onEnable() {
        this.adapt();
        view.on('canvas-resize', this.adapt, this);
        view.on('design-resolution-changed', this.adapt, this);
        // 等 Widget 完成首次对齐后再处理
        this.scheduleOnce(this._releaseScrollContent, 0);
    }

    onDisable() {
        view.off('canvas-resize', this.adapt, this);
        view.off('design-resolution-changed', this.adapt, this);
    }

    /** 重新计算面板宽度，屏幕尺寸变化时自动调用 */
    adapt() {
        const ui = this.panel?.getComponent(UITransform);
        if (!ui) return;
        const width = Math.min(this.maxWidth, view.getVisibleSize().width - this.margin * 2);
        if (width <= 0 || Math.abs(ui.width - width) < 0.5) return;
        ui.width = width;
        // 面板宽度变了，里面靠边对齐的节点要重新对齐
        for (const widget of this.panel!.getComponentsInChildren(Widget)) {
            if (widget.enabled && widget.node !== this.panel) widget.updateAlignment();
        }
    }

    /** 横向列表的 content 带 Widget 时，每次屏幕尺寸变化都会被重置滚动位置，首次对齐后关掉 */
    private _releaseScrollContent() {
        for (const list of this.panel?.getComponentsInChildren(ScrollView) ?? []) {
            const widget = list.horizontal ? list.content?.getComponent(Widget) : null;
            if (widget) widget.enabled = false;
        }
    }
}
