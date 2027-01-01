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

/** 贝塞尔曲线逼近 1/4 圆弧的系数 */
const KAPPA = 0.5522847498;
/** 直边短于这个长度就不画 */
const MIN_EDGE = 0.01;

/**
 * 圆角纯色背景(支持四个角独立配置)
 * 适用版本:Cocos Creator 3.8.x
 *
 * 用法:
 *  1. 节点上添加本组件(自动添加 UITransform / Graphics)
 *  2. 默认统一圆角;勾选「独立圆角」后可分别设置 左上/右上/右下/左下
 *  3. 任何属性或节点尺寸变化只标记 dirty,统一在 update 中重绘一次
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
    private _individual = false;

    @property({ visible: false })
    private _radiusTL = 20;

    @property({ visible: false })
    private _radiusTR = 20;

    @property({ visible: false })
    private _radiusBR = 20;

    @property({ visible: false })
    private _radiusBL = 20;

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

    @property({ tooltip: '勾选后可分别设置四个角的圆角半径' })
    get individual(): boolean {
        return this._individual;
    }
    set individual(v: boolean) {
        this._individual = v;
        if (v) {
            // 切换到独立模式时,用统一半径初始化,避免突变
            this._radiusTL = this._radiusTR = this._radiusBR = this._radiusBL = this._radius;
        }
        this.markDirty();
    }

    @property({
        type: CCFloat,
        min: 0,
        tooltip: '统一圆角半径(过大时自动限制)',
        visible(this: RoundRectBg) {
            return !this._individual;
        },
    })
    get radius(): number {
        return this._radius;
    }
    set radius(v: number) {
        this._radius = v;
        this.markDirty();
    }

    @property({
        type: CCFloat,
        min: 0,
        tooltip: '左上角半径',
        visible(this: RoundRectBg) {
            return this._individual;
        },
    })
    get radiusTL(): number {
        return this._radiusTL;
    }
    set radiusTL(v: number) {
        this._radiusTL = v;
        this.markDirty();
    }

    @property({
        type: CCFloat,
        min: 0,
        tooltip: '右上角半径',
        visible(this: RoundRectBg) {
            return this._individual;
        },
    })
    get radiusTR(): number {
        return this._radiusTR;
    }
    set radiusTR(v: number) {
        this._radiusTR = v;
        this.markDirty();
    }

    @property({
        type: CCFloat,
        min: 0,
        tooltip: '右下角半径',
        visible(this: RoundRectBg) {
            return this._individual;
        },
    })
    get radiusBR(): number {
        return this._radiusBR;
    }
    set radiusBR(v: number) {
        this._radiusBR = v;
        this.markDirty();
    }

    @property({
        type: CCFloat,
        min: 0,
        tooltip: '左下角半径',
        visible(this: RoundRectBg) {
            return this._individual;
        },
    })
    get radiusBL(): number {
        return this._radiusBL;
    }
    set radiusBL(v: number) {
        this._radiusBL = v;
        this.markDirty();
    }

    @property({ type: CCFloat, min: 0, tooltip: '描边宽度,0 为不描边(描边绘制在节点范围内侧)' })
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
        return false;
    }
    set refresh(v: boolean) {
        if (v) {
            this._g = null;
            this.markDirty();
        }
    }

    private _g: Graphics | null = null;
    private _ui: UITransform | null = null;
    private _dirty = true;

    private get g(): Graphics {
        if (!this._g) {
            this._g = this.getComponent(Graphics) || this.addComponent(Graphics);
        }
        return this._g;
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

    /**
     * 代码中一次性设置四个角半径(顺序:左上、右上、右下、左下),并自动开启独立模式
     */
    setRadii(tl: number, tr: number, br: number, bl: number) {
        this._individual = true;
        this._radiusTL = tl;
        this._radiusTR = tr;
        this._radiusBR = br;
        this._radiusBL = bl;
        this.markDirty();
    }

    /** 立即重绘(一般不需要手动调用,用 markDirty 即可) */
    redraw() {
        if (!this._ui) {
            this._ui = this.node.getComponent(UITransform);
        }
        const ui = this._ui;
        if (!ui) return;

        const g = this.g;
        g.clear();

        const bw = Math.max(0, this._borderWidth);
        // 描边居中绘制,整体内缩半个线宽,使描边不超出节点范围
        const inset = bw / 2;
        const w = ui.width - inset * 2;
        const h = ui.height - inset * 2;
        if (w <= 0 || h <= 0) return;

        const x = -ui.width * ui.anchorX + inset;
        const y = -ui.height * ui.anchorY + inset;

        const [tl, tr, br, bl] = this.getClampedRadii(w, h, inset);

        g.fillColor = this._color;
        this.buildPath(g, x, y, w, h, tl, tr, br, bl);
        g.fill();

        if (bw > 0) {
            g.lineWidth = bw;
            g.strokeColor = this._borderColor;
            this.buildPath(g, x, y, w, h, tl, tr, br, bl);
            g.stroke();
        }
    }

    /** 取得限制后的四角半径:相邻两角半径之和不超过对应边长(同 CSS 规则,等比缩放) */
    private getClampedRadii(w: number, h: number, inset: number): [number, number, number, number] {
        const src = this._individual
            ? [this._radiusTL, this._radiusTR, this._radiusBR, this._radiusBL]
            : [this._radius, this._radius, this._radius, this._radius];
        // 描边内缩后,半径同步减小以保持外轮廓一致
        const [tl, tr, br, bl] = src.map((r) => Math.max(0, r - inset));

        let f = 1;
        const check = (side: number, sum: number) => {
            if (sum > side && sum > 0) f = Math.min(f, side / sum);
        };
        check(w, tl + tr); // 上边
        check(w, bl + br); // 下边
        check(h, tl + bl); // 左边
        check(h, tr + br); // 右边

        return [tl * f, tr * f, br * f, bl * f];
    }

    /**
     * 构建圆角矩形路径(Cocos 坐标系 y 向上),从左下角起点逆时针绘制。
     * 两个圆角正好相接时直边长度为 0，必须跳过：重合的点会让引擎把该处描边画成两倍粗，看起来像突出的点
     */
    private buildPath(
        g: Graphics,
        x: number, y: number, w: number, h: number,
        tl: number, tr: number, br: number, bl: number,
    ) {
        const k = 1 - KAPPA;
        const right = x + w;
        const top = y + h;

        g.moveTo(x + bl, y);

        // 下边 → 右下角
        if (w - bl - br > MIN_EDGE) g.lineTo(right - br, y);
        if (br > 0) g.bezierCurveTo(right - br * k, y, right, y + br * k, right, y + br);

        // 右边 → 右上角
        if (h - br - tr > MIN_EDGE) g.lineTo(right, top - tr);
        if (tr > 0) g.bezierCurveTo(right, top - tr * k, right - tr * k, top, right - tr, top);

        // 上边 → 左上角
        if (w - tr - tl > MIN_EDGE) g.lineTo(x + tl, top);
        if (tl > 0) g.bezierCurveTo(x + tl * k, top, x, top - tl * k, x, top - tl);

        // 左边 → 左下角
        if (h - tl - bl > MIN_EDGE) g.lineTo(x, y + bl);
        if (bl > 0) g.bezierCurveTo(x, y + bl * k, x + bl * k, y, x + bl, y);

        g.close();
    }
}
