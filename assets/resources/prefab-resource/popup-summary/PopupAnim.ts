import { Node, tween, Tween, UIOpacity, Vec3, Widget } from 'cc';

/**
 * 弹窗开关动画，与质押 / 赎回弹窗（StakePopup、RedeemPopup）一致：
 * 打开时整体淡入、面板从下方上移；关闭时整体淡出、面板下移。
 * 不要缩放面板：面板上有 Widget，缩放不为 1 时宽度会算错。
 *
 *   private _anim = new PopupAnim(弹窗根节点, 面板节点);
 *   this._anim.open();
 *   this._anim.close(() => this.node.destroy());
 */
export class PopupAnim {
    private readonly _opacity: UIOpacity;
    /** 面板静止时的位置，动画以它为基准 */
    private readonly _base = new Vec3();

    constructor(private readonly _root: Node, private readonly _panel: Node | null) {
        this._opacity = _root.getComponent(UIOpacity) || _root.addComponent(UIOpacity);
        if (_panel) this._base.set(_panel.position);
    }

    open() {
        this.stop();
        this._opacity.opacity = 0;
        tween(this._opacity).to(0.18, { opacity: 255 }).start();

        const panel = this._panel;
        if (!panel) return;
        // 还原后先对齐一次，屏幕高度和设计稿不同时才能拿到正确的位置
        panel.setPosition(this._base);
        this._root.getComponent(Widget)?.updateAlignment();
        panel.getComponent(Widget)?.updateAlignment();
        const { x, y, z } = this._base.set(panel.position);
        panel.setPosition(x, y - 40, z);
        tween(panel).to(0.22, { position: new Vec3(x, y, z) }, { easing: 'backOut' }).start();
    }

    close(done: () => void) {
        this.stop();
        const { x, y, z } = this._base;
        if (this._panel) tween(this._panel).to(0.15, { position: new Vec3(x, y - 30, z) }).start();
        tween(this._opacity)
            .to(0.15, { opacity: 0 })
            .call(() => {
                this._panel?.setPosition(this._base);
                done();
            })
            .start();
    }

    /** 弹窗销毁时调用 */
    stop() {
        if (this._panel) Tween.stopAllByTarget(this._panel);
        Tween.stopAllByTarget(this._opacity);
    }
}
