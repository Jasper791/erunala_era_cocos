import { _decorator, Component, Label, Node, Sprite, SpriteFrame, Tween, tween, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

export enum BoxState {
    Locked,     // 未达成:关闭的宝箱
    Claimable,  // 可领取:带星光 + 红点 + 摇晃
    Claimed,    // 已领取:打开的宝箱
}

/**
 * 单个活跃宝箱(Cocos Creator 3.8.4)
 *
 * Prefab 结构:
 * ActiveBoxItem (根节点: 挂本脚本, 必须有 UITransform 并设置 ContentSize, 否则点不到)
 * ├── Icon      (Sprite, 锚点建议 (0.5, 0),摇晃以底部为轴)
 * ├── RedDot    (红点;放在根节点下,不要放进 Icon)
 * └── Label     (显示所需活跃值)
 *
 * 编辑器需绑定:icon / label / redDot / closedFrame / claimableFrame / openedFrame
 */
@ccclass('ActiveBoxItem')
export class ActiveBoxItem extends Component {
    @property(Sprite)
    icon: Sprite = null!;

    @property(Label)
    label: Label = null!;

    @property({ type: Node, tooltip: '红点节点,可领取时显示。不要放在 icon 节点下' })
    redDot: Node = null!;

    @property({ type: SpriteFrame, tooltip: '关闭状态' })
    closedFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '可领取状态(带星光)' })
    claimableFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '已领取(打开)状态' })
    openedFrame: SpriteFrame = null!;

    private _boxId = 0;
    private _need = 0;
    private _state: BoxState = BoxState.Locked;
    private _onClick: ((id: number, state: BoxState) => void) | null = null;

    /** 初始化:id、所需活跃值、点击回调(任何状态点击都会回调) */
    init(id: number, need: number, onClick: (id: number, state: BoxState) => void) {
        this._boxId = id;
        this._need = need;
        this._onClick = onClick;
        this.label.string = `${need}`;

        this.node.off(Node.EventType.TOUCH_END, this._handleTouch, this);
        this.node.on(Node.EventType.TOUCH_END, this._handleTouch, this);

        this.setState(BoxState.Locked, true);
    }

    get id() { return this._boxId; }
    get need() { return this._need; }
    get state() { return this._state; }

    /**
     * 设置状态
     * @param force 状态相同时是否仍强制刷新(默认不刷新,避免打断摇晃动画)
     */
    setState(state: BoxState, force = false) {
        if (!force && this._state === state) return;
        this._state = state;

        this.redDot.active = state === BoxState.Claimable;

        switch (state) {
            case BoxState.Claimed:
                this.icon.spriteFrame = this.openedFrame;
                break;
            case BoxState.Claimable:
                this.icon.spriteFrame = this.claimableFrame;
                break;
            default:
                this.icon.spriteFrame = this.closedFrame;
                break;
        }

        this._playShake(state === BoxState.Claimable);
    }

    /**
     * 开箱动画:先放大回弹,中途切换为打开图,最后置为 Claimed
     * 已是 Claimed 时直接回调
     */
    playOpen(onDone?: () => void) {
        if (this._state === BoxState.Claimed) {
            onDone?.();
            return;
        }

        // 先停止摇晃并隐藏红点
        this._state = BoxState.Claimed;
        this.redDot.active = false;
        const target = this.icon.node;
        Tween.stopAllByTarget(target);
        target.angle = 0;
        target.setScale(Vec3.ONE);

        tween(target)
            .to(0.1, { scale: new Vec3(0.9, 0.9, 1) })
            .call(() => { this.icon.spriteFrame = this.openedFrame; })
            .to(0.12, { scale: new Vec3(1.25, 1.25, 1) })
            .to(0.12, { scale: Vec3.ONE })
            .call(() => onDone?.())
            .start();
    }

    private _handleTouch() {
        this._onClick?.(this._boxId, this._state);
    }

    /** 可领取时轻微摇晃 */
    private _playShake(enable: boolean) {
        const target = this.icon.node;
        Tween.stopAllByTarget(target);
        target.angle = 0;
        target.setScale(Vec3.ONE);

        if (!enable) return;

        tween(target)
            .repeatForever(
                tween()
                    .to(0.08, { angle: 6 })
                    .to(0.16, { angle: -6 })
                    .to(0.08, { angle: 0 })
                    .delay(1.2)
            )
            .start();
    }

    protected onDestroy() {
        Tween.stopAllByTarget(this.icon.node);
        this.node.off(Node.EventType.TOUCH_END, this._handleTouch, this);
    }
}
