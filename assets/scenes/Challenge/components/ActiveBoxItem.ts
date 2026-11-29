import { _decorator, Component, Label, Node, Sprite, SpriteFrame, Tween, tween } from 'cc';
const { ccclass, property } = _decorator;

export enum BoxState {
    Locked,     // 未达成:关闭的宝箱
    Claimable,  // 可领取:带星光 + 红点 + 摇晃
    Claimed,    // 已领取:打开的宝箱
}

/**
 * 单个活跃宝箱(Cocos Creator 3.8.4)
 *
 * 一般由 ActiveBoxBar 实例化并驱动,不需要手动创建。
 *
 * ════════════════ 一、Prefab 结构 ════════════════
 * ActiveBoxItem (根节点: 挂本脚本, 必须有 UITransform 并设置 ContentSize, 否则点不到)
 * ├── Icon      (Sprite, 宝箱图;锚点建议 (0.5, 0),摇晃以底部为轴)
 * ├── RedDot    (红点;放在根节点下,不要放进 Icon,否则会跟着摇晃)
 * └── Label     (Label, 显示所需活跃值,如 25 / 50)
 *
 * ════════════════ 二、编辑器设置 ════════════════
 * - icon          → Icon 节点上的 Sprite
 * - label         → Label 组件
 * - redDot        → RedDot 节点
 * - closedFrame   → 关闭状态图(未达成)
 * - claimableFrame→ 带星光的状态图(可领取)
 * - openedFrame   → 打开状态图(已领取)
 *
 * ════════════════ 三、代码用法(单独使用时) ════════════════
 * const item = node.getComponent(ActiveBoxItem)!;
 * item.init(1, 25, (id, state) => {
 *     if (state === BoxState.Claimable) { ... }   // 点击回调
 * });
 * item.setState(BoxState.Claimable);   // 切换状态,同一状态重复调用不会打断摇晃
 * item.setState(BoxState.Claimable, true); // 第二个参数 true = 强制刷新
 *
 * ════════════════ 四、状态说明 ════════════════
 * - Locked    : 显示 closedFrame,无红点,不摇晃
 * - Claimable : 显示 claimableFrame,显示红点,Icon 循环摇晃
 * - Claimed   : 显示 openedFrame,无红点,不摇晃
 */
@ccclass('ActiveBoxItem')
export class ActiveBoxItem extends Component {
    @property(Sprite)
    icon: Sprite = null!;

    @property(Label)
    label: Label = null!;

    @property({ type: Node, tooltip: '红点节点,可领取时显示。注意不要放在 icon 节点下,否则会跟着摇晃' })
    redDot: Node = null!;

    @property({ type: SpriteFrame, tooltip: '关闭状态' })
    closedFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '可领取状态(带星光)' })
    claimableFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '已领取(打开)状态' })
    openedFrame: SpriteFrame = null!;

    private _boxId = 0;
    private _state: BoxState = BoxState.Locked;
    private _onClick: ((id: number, state: BoxState) => void) | null = null;

    /** 初始化:id、所需活跃值、点击回调 */
    init(id: number, need: number, onClick: (id: number, state: BoxState) => void) {
        this._boxId = id;
        this._onClick = onClick;
        this.label.string = `${need}`;

        this.node.off(Node.EventType.TOUCH_END, this._handleTouch, this);
        this.node.on(Node.EventType.TOUCH_END, this._handleTouch, this);

        // 初始化必须强制应用一次状态
        this.setState(BoxState.Locked, true);
    }

    get id() {
        return this._boxId;
    }

    get state() {
        return this._state;
    }

    /**
     * 设置状态
     * @param state 目标状态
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

    private _handleTouch() {
        this._onClick?.(this._boxId, this._state);
    }

    /**
     * 可领取时轻微摇晃,提示玩家
     * 建议在编辑器中把 icon 节点的锚点设为 (0.5, 0) 底部,摇晃更自然
     */
    private _playShake(enable: boolean) {
        const target = this.icon.node;
        Tween.stopAllByTarget(target);
        target.angle = 0;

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
