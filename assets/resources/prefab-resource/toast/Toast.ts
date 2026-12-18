import {
    _decorator, Component, Label, Sprite, UITransform, UIOpacity,
    Color, Vec3, tween, Tween,
} from 'cc';
import { ToastManager } from './ToastManager';

const { ccclass, property } = _decorator;

export enum ToastPosition {
    TOP = 'top',
    CENTER = 'center',
    BOTTOM = 'bottom',
}

export interface ToastOptions {
    /** 停留时间(秒),默认 2 */
    duration?: number;
    /** 显示位置,默认 BOTTOM */
    position?: ToastPosition;
    /** 在 position 基础上的 Y 偏移,默认 0 */
    offsetY?: number;
    /** 文字最大宽度,不传则使用组件上的 maxTextWidth */
    maxTextWidth?: number;
    /** 文字颜色,不传则使用场景里设置的颜色 */
    textColor?: Color;
}

/**
 * Toast 节点脚本。场景里可以不摆,ToastManager 会自动用 Toast.prefab 创建;
 * 如果手动摆(直接放在 Canvas 下,保持激活状态)则优先用手动摆的。
 *   Toast  (UITransform + Sprite[圆角底图] + 本组件)
 *    └─ Text (UITransform + Label)
 * 运行时自动注册到 ToastManager,并先隐藏。
 */
@ccclass('Toast')
export class Toast extends Component {
    @property({ type: Label, tooltip: '文字 Label;不填则自动查找子节点' })
    label: Label = null!;

    @property({ tooltip: '背景左右内边距' })
    paddingX = 60;

    @property({ tooltip: '背景上下内边距' })
    paddingY = 24;

    @property({ tooltip: '文字最大宽度,超过后自动换行' })
    maxTextWidth = 560;

    private _tf: UITransform = null!;
    private _opacity: UIOpacity = null!;
    private _minWidth = 0;
    private _minHeight = 0;

    onLoad() {
        this._tf = this.node.getComponent(UITransform)!;
        this._opacity = this.node.getComponent(UIOpacity) || this.node.addComponent(UIOpacity);

        if (!this.label) {
            this.label =
                this.node.getChildByName('Text')?.getComponent(Label) ||
                this.node.getComponentInChildren(Label)!;
        }

        // 以场景中原始尺寸作为最小尺寸
        this._minWidth = this._tf.width;
        this._minHeight = this._tf.height;

        // 背景需要自定义尺寸才能随文字拉伸(底图建议设置为 SLICED 九宫格)
        const sp = this.node.getComponent(Sprite);
        if (sp) sp.sizeMode = Sprite.SizeMode.CUSTOM;

        // 先隐藏再注册:注册时如果队列里有消息会立刻 play,顺序反了第一条会被隐藏掉
        this.node.active = false;
        ToastManager.instance.register(this);
    }

    onDestroy() {
        this._stop();
        ToastManager.instance.unregister(this);
    }

    /** 播放 Toast,结束后隐藏并回调 onFinish */
    play(text: string, opts: ToastOptions, onFinish: () => void) {
        this._stop();

        const duration = opts.duration ?? 2;
        const position = opts.position ?? ToastPosition.BOTTOM;
        const offsetY = opts.offsetY ?? 0;
        const maxW = opts.maxTextWidth ?? this.maxTextWidth;

        const parent = this.node.parent!;
        const parentHeight = parent.getComponent(UITransform)?.height ?? 1280;

        this.node.active = true;
        this.node.setSiblingIndex(parent.children.length); // 保证在最上层

        // ---- 文字 ----
        const label = this.label;
        const labelTf = label.node.getComponent(UITransform)!;
        label.string = text;
        if (opts.textColor) label.color = opts.textColor;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;

        label.overflow = Label.Overflow.NONE;       // 先按单行测量
        label.updateRenderData(true);
        if (labelTf.width > maxW) {                 // 过长则固定宽度,高度自适应换行
            label.overflow = Label.Overflow.RESIZE_HEIGHT;
            labelTf.width = maxW;
            label.updateRenderData(true);
        }
        label.node.setPosition(0, 0, 0);

        // ---- 背景尺寸 ----
        const w = Math.max(this._minWidth, labelTf.width + this.paddingX * 2);
        const h = Math.max(this._minHeight, labelTf.height + this.paddingY * 2);
        this._tf.setContentSize(w, h);

        // ---- 位置 ----
        let y = 0;
        if (position === ToastPosition.TOP) y = parentHeight / 2 - 150;
        else if (position === ToastPosition.BOTTOM) y = -parentHeight / 2 + 200;
        this.node.setPosition(0, y + offsetY, 0);

        // ---- 动画:淡入 + 弹出 -> 停留 -> 淡出 ----
        this._opacity.opacity = 0;
        this.node.setScale(0.8, 0.8, 1);

        tween(this.node)
            .to(0.2, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
            .start();

        tween(this._opacity)
            .to(0.2, { opacity: 255 })
            .delay(duration)
            .to(0.25, { opacity: 0 })
            .call(() => {
                this.node.active = false;
                onFinish();
            })
            .start();
    }

    /** 立即停止并隐藏 */
    hide() {
        this._stop();
        this.node.active = false;
    }

    private _stop() {
        Tween.stopAllByTarget(this.node);
        if (this._opacity) Tween.stopAllByTarget(this._opacity);
    }
}
