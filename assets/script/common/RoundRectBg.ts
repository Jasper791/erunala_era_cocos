import {
    _decorator,
    Color,
    Component,
    Graphics,
    Node,
    UITransform,
    CCFloat,
} from 'cc';

const { ccclass, property, executeInEditMode, requireComponent, menu } = _decorator;

/**
 * 圆角纯色背景
 * 用法:节点上添加本组件(会自动添加 UITransform / Graphics),
 * 调整节点 Size 或组件属性,编辑器里实时预览。
 * 适用版本:Cocos Creator 3.8.x
 *
 * 刷新机制:任何变化只标记 dirty,统一在 update 中重绘一次,
 * 同一帧内多次修改也只会绘制一次。
 */
@ccclass('RoundRectBg')
@menu('自定义/RoundRectBg 圆角背景')
@executeInEditMode(true)
@requireComponent(UITransform)
@requireComponent(Graphics)
export class RoundRectBg extends Component {
    @property({ visible: false })
    private _color: Color = new Color(255, 225, 228, 255);

    @property({ visible: false })
    private _radius = 20;

    @property({ visible: false })
    private _borderWidth = 0;

    @property({ visible: false })
    private _borderColor: Color = new Color(255, 80, 100, 255);

    @property({ tooltip: '背景颜色' })
    get color(): Color {
        return this._color;
    }
    set color(v: Color) {
        this._color = v;
        this.markDirty();
    }

    @property({ type: CCFloat, min: 0, tooltip: '圆角半径(超过短边一半时自动限制)' })
    get radius(): number {
        return this._radius;
    }
    set radius(v: number) {
        this._radius = v;
        this.markDirty();
    }

    @property({ type: CCFloat, min: 0, tooltip: '描边宽度,0 为不描边' })
    get borderWidth(): number {
        return this._borderWidth;
    }
    set borderWidth(v: number) {
        this._borderWidth = v;
        this.markDirty();
    }

    @property({ tooltip: '描边颜色' })
    get borderColor(): Color {
        return this._borderColor;
    }
    set borderColor(v: Color) {
        this._borderColor = v;
        this.markDirty();
    }

    @property({ tooltip: '勾选后刷新(会自动取消勾选)' })
    get refresh(): boolean {
        return false; // 始终返回 false,勾选后检查器会自动弹回
    }
    set refresh(v: boolean) {
        if (v) {
            this._g = null; // 重新获取 Graphics,避免缓存失效
            this.markDirty();
        }
    }

    private _g: Graphics | null = null;
    private _dirty = true;

    private get g(): Graphics {
        if (!this._g) {
            this._g = this.getComponent(Graphics) || this.addComponent(Graphics);
        }
        return this._g!;
    }

    onEnable() {
        this.node.on(Node.EventType.SIZE_CHANGED, this.markDirty, this);
        this.node.on(Node.EventType.ANCHOR_CHANGED, this.markDirty, this);
        this.markDirty();
    }

    onDisable() {
        this.node.off(Node.EventType.SIZE_CHANGED, this.markDirty, this);
        this.node.off(Node.EventType.ANCHOR_CHANGED, this.markDirty, this);
    }

    update() {
        if (!this._dirty) return;
        this._dirty = false;
        this.redraw();
    }

    /** 标记需要重绘,下一次 update 时执行 */
    markDirty() {
        this._dirty = true;
    }

    /** 立即重绘(一般不需要手动调用,用 markDirty 即可) */
    redraw() {
        const ui = this.node.getComponent(UITransform);
        if (!ui) return;

        const w = ui.width;
        const h = ui.height;
        const g = this.g;
        g.clear();
        if (w <= 0 || h <= 0) return;

        const x = -w * ui.anchorX;
        const y = -h * ui.anchorY;
        const r = Math.max(0, Math.min(this._radius, Math.min(w, h) / 2));

        g.fillColor = this._color;
        g.roundRect(x, y, w, h, r);
        g.fill();

        if (this._borderWidth > 0) {
            g.lineWidth = this._borderWidth;
            g.strokeColor = this._borderColor;
            g.roundRect(x, y, w, h, r);
            g.stroke();
        }
    }
}
