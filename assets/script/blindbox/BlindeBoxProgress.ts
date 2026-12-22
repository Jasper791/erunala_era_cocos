import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame, tween, Tween, UIOpacity, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

export interface BlindBoxProgressOptions {
    /** 弹窗背景图，不传则保留场景里的图 */
    background?: SpriteFrame | null;
    /** 盒子图，不传则保留场景里的图 */
    box?: SpriteFrame | null;
    /** 发光图，不传则保留场景里的图 */
    glow?: SpriteFrame | null;
    /** 提示文字，不传则保留场景里的文字 */
    tip?: string;
    /** 开盒交易哈希，“查看链上任务”时使用 */
    transactionHash?: string;
    /** 玩家点关闭时调用（脚本调用 hide 不会触发） */
    onClose?: () => void;
    /** 点击“查看链上任务” */
    onCheckTask?: (transactionHash: string) => void;
}

/** 开盲盒进度弹窗：等待链上结果期间显示，盒子循环抖动 */
@ccclass('BlindeBoxProgress')
export class BlindeBoxProgress extends Component {
    @property({ type: Node, tooltip: 'box，抖动的盒子' })
    chest: Node = null!;

    @property({ type: Node, tooltip: '可选：发光层（需要 UIOpacity）' })
    glow: Node | null = null;

    @property({ type: Sprite, tooltip: 'bg，按盲盒类型换图' })
    bg: Sprite | null = null;

    @property({ type: Button, tooltip: 'close，关闭后停止轮询' })
    closeBtn: Button | null = null;

    @property({ type: Label, tooltip: 'Label，提示文字' })
    tipLabel: Label | null = null;

    @property({ type: Button, tooltip: 'check-task-btn，可选' })
    checkTaskBtn: Button | null = null;

    @property({ tooltip: '抖动结束后是否循环播放' })
    loop = true;

    private _origin = new Vec3();
    private _options: BlindBoxProgressOptions | null = null;
    private _defaultTip = '';

    get isShowing(): boolean {
        return this.node.active && !!this._options;
    }

    onLoad() {
        if (this.chest) this._origin.set(this.chest.position);
        if (this.tipLabel) this._defaultTip = this.tipLabel.string;
        this.closeBtn?.node.on(Button.EventType.CLICK, this.close, this);
        this.checkTaskBtn?.node.on(Button.EventType.CLICK, this._onClickCheckTask, this);
        // 场景里节点默认是显示的，没有调用 show 时先隐藏
        if (!this._options) this.node.active = false;
    }

    onEnable() {
        if (this.chest && this._options) this.playShake();
    }

    onDisable() {
        this._stopShake();
    }

    /** 显示弹窗。重复调用会替换上一次的配置 */
    show(options: BlindBoxProgressOptions = {}) {
        this._options = options;
        this._setFrame(this.bg, options.background);
        this._setFrame(this.chest?.getComponent(Sprite), options.box);
        this._setFrame(this.glow?.getComponent(Sprite), options.glow);
        if (this.tipLabel) this.tipLabel.string = options.tip ?? this._defaultTip;
        if (this.checkTaskBtn) this.checkTaskBtn.node.active = !!(options.transactionHash && options.onCheckTask);
        this.node.active = true;
    }

    /** 拿到结果后由脚本关闭，不触发 onClose */
    hide() {
        this._options = null;
        this.node.active = false;
    }

    /** 玩家点关闭：隐藏并通知调用方停止轮询 */
    close() {
        const onClose = this._options?.onClose;
        this.hide();
        onClose?.();
    }

    private _onClickCheckTask() {
        const { transactionHash, onCheckTask } = this._options ?? {};
        if (transactionHash && onCheckTask) onCheckTask(transactionHash);
    }

    /** 蓄力抖动：幅度逐渐增大 */
    playShake(): Promise<void> {
        return new Promise((resolve) => {
            this._stopShake();
            const o = this._origin;

            const t = tween(this.chest);
            [2, 4, 6, 9, 12, 14].forEach((amp, i) => {
                const dir = i % 2 ? 1 : -1;
                t.to(
                    0.07,
                    {
                        position: new Vec3(o.x + amp * dir, o.y, o.z),
                        angle: (-dir * amp) / 3,
                    },
                    { easing: 'sineInOut' }
                );
            });
            t.to(0.1, { position: o.clone(), angle: 0 })
                .call(() => {
                    resolve();
                    if (this.loop) {
                        // 短暂停顿后再抖一轮
                        this.scheduleOnce(() => this.playShake(), 0.4);
                    }
                })
                .start();

            // 发光层逐渐变亮
            const op = this.glow?.getComponent(UIOpacity);
            if (op) {
                op.opacity = 0;
                tween(op).to(0.5, { opacity: 255 }).start();
            }
        });
    }

    private _stopShake() {
        this.unscheduleAllCallbacks();
        if (!this.chest || !this.chest.isValid) return;
        Tween.stopAllByTarget(this.chest);
        if (this.chest?.isValid) {
            this.chest.setPosition(this._origin);
            this.chest.angle = 0;
        }
        
        if (this.glow && this.glow.isValid) {
            const op = this.glow?.getComponent(UIOpacity);
            if (op) Tween.stopAllByTarget(op);
        }

    }

    private _setFrame(sprite: Sprite | null | undefined, frame: SpriteFrame | null | undefined) {
        if (!sprite || !frame) return;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame;
    }

    onDestroy() {
        this._stopShake();
    }
}