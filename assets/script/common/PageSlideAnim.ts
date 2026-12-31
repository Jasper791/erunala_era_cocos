import { Node, tween, Tween, UITransform, Vec3, Widget } from 'cc';

/**
 * 整页滑动动画：打开时从右边滑入，关闭时滑出到右边。精灵详情、PVP 挑战页共用。
 *
 *   private _anim = new PageSlideAnim(this.node);
 *   this.node.active = true;
 *   this._anim.open();
 *   this._anim.close(() => { this.node.active = false; });
 */
export class PageSlideAnim {
    /** 页面静止时的位置 */
    private readonly _base = new Vec3();

    /**
     * @param _node     页面根节点
     * @param duration  动画时长（秒）
     * @param margin    滑到屏幕外之后再多移动的距离
     */
    constructor(private readonly _node: Node, public duration = 0.35, public margin = 20) {
        this._base.set(_node.position);
    }

    /** 要在节点激活后调用 */
    open() {
        Tween.stopAllByTarget(this._node);
        // 先对齐一次拿到正确的位置和尺寸；动画期间关掉 Widget，否则它会把页面拉回终点，闪一下
        this._node.setPosition(this._base);
        this.widget?.updateAlignment();
        this._base.set(this._node.position);
        this.setWidget(false);
        const { x, y, z } = this._base;
        this._node.setPosition(x + this.distance, y, z);
        tween(this._node)
            .to(this.duration, { position: new Vec3(x, y, z) }, { easing: 'quadOut' })
            .call(() => this.setWidget(true))
            .start();
    }

    close(done: () => void) {
        Tween.stopAllByTarget(this._node);
        this.setWidget(false);
        const { x, y, z } = this._base;
        tween(this._node)
            .to(this.duration, { position: new Vec3(x + this.distance, y, z) }, { easing: 'quadIn' })
            .call(() => {
                // 先复位再回调：回调里会隐藏页面，也可能马上重新打开
                this._node.setPosition(this._base);
                this.setWidget(true);
                done();
            })
            .start();
    }

    private get widget(): Widget | null {
        return this._node.getComponent(Widget);
    }

    private setWidget(enabled: boolean) {
        const widget = this.widget;
        if (widget) widget.enabled = enabled;
    }

    /** 刚好移出屏幕右边的距离 */
    private get distance(): number {
        const parentWidth = this._node.parent?.getComponent(UITransform)?.width ?? 800;
        const width = this._node.getComponent(UITransform)?.width ?? 0;
        return parentWidth / 2 + width / 2 + this.margin;
    }
}
