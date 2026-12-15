import { _decorator, Component, Node, Label, Color, EventHandler } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('TabItem')
export class TabItem extends Component {
    @property({ type: Node, tooltip: '未选中状态的节点' })
    normalNode: Node | null = null;

    @property({ type: Node, tooltip: '选中状态的节点' })
    selectedNode: Node | null = null;

    @property(Label)
    label: Label | null = null;

    @property(Color)
    normalColor: Color = new Color(255, 255, 255, 255);

    @property(Color)
    selectedColor: Color = new Color(90, 50, 0, 255);

    @property({ type: [EventHandler], tooltip: '点击时回调，可在编辑器里绑定' })
    clickEvents: EventHandler[] = [];

    /** 代码回调，由 TabBar 设置 */
    onClick: ((item: TabItem) => void) | null = null;

    onEnable() {
        this.node.on(Node.EventType.TOUCH_END, this._onTouchEnd, this);
    }

    onDisable() {
        this.node?.off(Node.EventType.TOUCH_END, this._onTouchEnd, this);
    }

    private _onTouchEnd() {
        this.onClick?.(this);
        EventHandler.emitEvents(this.clickEvents, this);
    }

    setSelected(selected: boolean) {
        if (this.normalNode) this.normalNode.active = !selected;
        if (this.selectedNode) this.selectedNode.active = selected;
        if (this.label) {
            this.label.color = selected ? this.selectedColor : this.normalColor;
        }
    }
}