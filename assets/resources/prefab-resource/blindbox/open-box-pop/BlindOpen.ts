import {
    _decorator, BlockInputEvents, Button, Component, Label, Node, RichText, Sprite, SpriteFrame, tween, Tween, UIOpacity, Vec3,
} from 'cc';
import { costText } from '../../../../script/blindbox/BlindBoxTypes';
import type { DrawCount } from '../../../../script/blindbox/BlindBoxTypes';
import { compareUint } from '../../../../script/common/utils/number';
const { ccclass, property } = _decorator;

export interface BlindOpenOptions {
    /** 当前持有的盲盒数量 */
    own: string;
    /** 合约的单次开盒上限，即“拆N次”的 N；不传或为 1 时只显示“拆1次” */
    maxCount?: number;
    /** 背景图、盒子图、发光图、消耗图标，不传则用预制体里的图 */
    background?: SpriteFrame | null;
    box?: SpriteFrame | null;
    glow?: SpriteFrame | null;
    costIcon?: SpriteFrame | null;
    /** 是否淡入显示，默认是 */
    fade?: boolean;
    /** 点击“拆1次 / 拆N次” */
    onDraw: (count: DrawCount) => void;
    /** 点击“查看链上任务” */
    onCheckTask?: (transactionHash: string) => void;
}

/**
 * 拆盲盒页面，挂在 blind-open.prefab 根节点。
 * 打开时盒子和光静止；startDraw 开始播放动画，stopDraw 恢复静止。
 * 没拖引用的节点按预制体里的路径自动查找。
 */
@ccclass('BlindOpen')
export class BlindOpen extends Component {
    @property({ type: Node, tooltip: 'box，抖动的盒子' })
    chest: Node | null = null;

    @property({ type: Node, tooltip: 'grow，发光层' })
    glow: Node | null = null;

    @property({ type: Sprite, tooltip: 'bg，按盲盒类型换图' })
    bg: Sprite | null = null;

    @property({ type: Button, tooltip: 'close' })
    closeBtn: Button | null = null;

    @property({ type: Node, tooltip: 'footer/btns，拆盒按钮容器，拆盒过程中隐藏' })
    btns: Node | null = null;

    @property({ type: Button, tooltip: 'footer/btns/chai-1-btn' })
    openOneBtn: Button | null = null;

    /** 节点名沿用 chai-10-btn，实际次数是合约的单次上限 */
    @property({ type: Button, tooltip: 'footer/btns/chai-10-btn，拆N次，N 为合约的单次上限' })
    openTenBtn: Button | null = null;

    @property({ type: Label, tooltip: 'footer/progress-tip/progress-tip-text，提示文字' })
    tipLabel: Label | null = null;

    @property({ type: Button, tooltip: 'footer/progress-tip/check-task-btn' })
    checkTaskBtn: Button | null = null;

    @property({ tooltip: '抖动结束后是否循环播放' })
    loop = true;

    private _options: BlindOpenOptions | null = null;
    private _origin = new Vec3();
    private _defaultTip = '';
    private _defaults = new Map<Sprite, SpriteFrame | null>();
    private _drawing = false;
    private _onCancel: (() => void) | null = null;
    private _transactionHash = '';

    private get _maxCount(): number {
        return this._options?.maxCount ?? 1;
    }

    get isShowing(): boolean {
        return this.node.active && !!this._options;
    }

    onLoad() {
        this._bindNodes();
        if (this.chest) this._origin.set(this.chest.position);
        if (this.tipLabel) this._defaultTip = this.tipLabel.string;
        // 避免点到下面的盲盒列表
        if (!this.getComponent(BlockInputEvents)) this.addComponent(BlockInputEvents);

        this.closeBtn?.node.on(Button.EventType.CLICK, this.close, this);
        this.openOneBtn?.node.on(Button.EventType.CLICK, () => this._onClickDraw(1), this);
        this.openTenBtn?.node.on(Button.EventType.CLICK, () => this._onClickDraw(this._maxCount), this);
        this.checkTaskBtn?.node.on(Button.EventType.CLICK, this._onClickCheckTask, this);
        // 没有调用 open 时先隐藏
        if (!this._options) this.node.active = false;
    }

    onDisable() {
        this._stopAnim();
        const op = this.getComponent(UIOpacity);
        if (op) Tween.stopAllByTarget(op);
    }

    // ================= 对外接口 =================

    /** 打开页面，盒子和光静止，等玩家点拆盒。调用前请先把节点添加到场景中 */
    open(options: BlindOpenOptions) {
        this._options = options;
        this.node.active = true;
        this._setFrame(this.bg, options.background);
        this._setFrame(this.chest?.getComponent(Sprite), options.box);
        this._setFrame(this.glow?.getComponent(Sprite), options.glow);
        for (const btn of [this.openOneBtn, this.openTenBtn]) {
            this._setFrame(btn?.node.getChildByPath('consume/icon')?.getComponent(Sprite), options.costIcon);
        }
        this.stopDraw();
        this._fadeIn(options.fade ?? true);
    }

    /** 合约上限变化后更新“拆N次” */
    setMaxCount(maxCount: number | undefined) {
        if (!this._options) return;
        this._options.maxCount = maxCount;
        this._refresh();
    }

    /** 开始拆盒：播放动画，隐藏拆盒按钮。玩家中途点关闭时调用 onCancel */
    startDraw(tip: string, onCancel: () => void) {
        this._drawing = true;
        this._onCancel = onCancel;
        this._transactionHash = '';
        this.setTip(tip);
        this._refresh();
        this._playAnim();
    }

    /** 交易已广播：换成等待上链的提示，并显示“查看链上任务” */
    setTransaction(transactionHash: string) {
        this._transactionHash = transactionHash;
        this.setTip(this._defaultTip);
        this._refresh();
    }

    setTip(tip: string) {
        if (this.tipLabel) this.tipLabel.string = tip;
    }

    /** 结果已经拿到、正在加载奖励时不允许关闭 */
    lockClose() {
        if (this.closeBtn) this.closeBtn.interactable = false;
    }

    /** 拆盒结束（成功、取消、异常都要调用）：停止动画，可以再次拆盒 */
    stopDraw() {
        this._drawing = false;
        this._onCancel = null;
        this._transactionHash = '';
        this._stopAnim();
        this._refresh();
    }

    /** 由脚本关闭，不触发 onCancel */
    hide() {
        this._options = null;
        this.stopDraw();
        this.node.active = false;
    }

    /** 玩家点关闭；正在拆盒时通知调用方停止等待 */
    close() {
        const onCancel = this._onCancel;
        this.hide();
        onCancel?.();
    }

    // ================= 内部 =================

    private _onClickDraw(count: DrawCount) {
        if (!this._drawing) this._options?.onDraw(count);
    }

    private _onClickCheckTask() {
        if (this._transactionHash) this._options?.onCheckTask?.(this._transactionHash);
    }

    private _refresh() {
        const own = this._options?.own ?? '0';
        const refreshBtn = (btn: Button | null, count: DrawCount) => {
            if (!btn) return;
            btn.interactable = !this._drawing && compareUint(own, String(count)) >= 0;
            const num = btn.node.getChildByPath('consume/num')?.getComponent(RichText);
            if (num) num.string = costText(own, count);
        };
        refreshBtn(this.openOneBtn, 1);
        const max = this._maxCount;
        refreshBtn(this.openTenBtn, max);
        if (this.openTenBtn) {
            const label = this.openTenBtn.node.getChildByName('Label')?.getComponent(Label);
            if (label) label.string = `拆${max}次`;
            this.openTenBtn.node.active = max > 1;
        }
        if (this.closeBtn) this.closeBtn.interactable = true;

        const canCheck = this._drawing && !!this._transactionHash && !!this._options?.onCheckTask;
        // 拆盒过程中隐藏整个按钮容器，防止重复点击
        if (this.btns) this.btns.active = !this._drawing;
        // footer 是 Layout，提示隐藏后按钮会移位，所以提示只改透明度
        this._setVisible(this.tipLabel?.node, this._drawing);
        this._setVisible(this.checkTaskBtn?.node, canCheck);
        if (this.checkTaskBtn) this.checkTaskBtn.interactable = canCheck;
    }

    private _setVisible(node: Node | null | undefined, visible: boolean) {
        if (node) this._opacityOf(node).opacity = visible ? 255 : 0;
    }

    private _opacityOf(node: Node): UIOpacity {
        return node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
    }

    /** 不传图片时还原成预制体里的图，避免留着上一种盲盒的图 */
    private _setFrame(sprite: Sprite | null | undefined, frame: SpriteFrame | null | undefined) {
        if (!sprite) return;
        if (!this._defaults.has(sprite)) this._defaults.set(sprite, sprite.spriteFrame);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame ?? this._defaults.get(sprite)!;
    }

    /** 没拖引用的节点按路径查找 */
    private _bindNodes() {
        const get = <T extends Component>(path: string, type: new (...args: any[]) => T): T | null =>
            this.node.getChildByPath(path)?.getComponent(type) ?? null;

        this.chest = this.chest || this.node.getChildByName('box');
        this.glow = this.glow || this.node.getChildByName('grow');
        this.bg = this.bg || get('bg', Sprite);
        this.closeBtn = this.closeBtn || get('close', Button);
        this.btns = this.btns || this.node.getChildByPath('footer/btns');
        this.openOneBtn = this.openOneBtn || get('footer/btns/chai-1-btn', Button);
        this.openTenBtn = this.openTenBtn || get('footer/btns/chai-10-btn', Button);
        this.tipLabel = this.tipLabel || get('footer/progress-tip/progress-tip-text', Label);
        this.checkTaskBtn = this.checkTaskBtn || get('footer/progress-tip/check-task-btn', Button);
    }

    // ================= 动画 =================

    /** 整个页面淡入 */
    private _fadeIn(fade: boolean) {
        const op = this._opacityOf(this.node);
        Tween.stopAllByTarget(op);
        op.opacity = fade ? 0 : 255;
        if (fade) tween(op).to(0.2, { opacity: 255 }).start();
    }

    private _playAnim() {
        this._stopAnim();
        this._playShake();
        // 光忽明忽暗
        if (this.glow) {
            tween(this._opacityOf(this.glow))
                .to(0.45, { opacity: 90 }, { easing: 'sineInOut' })
                .to(0.45, { opacity: 255 }, { easing: 'sineInOut' })
                .union()
                .repeatForever()
                .start();
        }
    }

    /** 蓄力抖动：幅度逐渐增大，停顿一下再抖一轮 */
    private _playShake() {
        if (!this.chest) return;
        const o = this._origin;
        const t = tween(this.chest);
        [2, 4, 6, 9, 12, 14].forEach((amp, i) => {
            const dir = i % 2 ? 1 : -1;
            t.to(0.07, {
                position: new Vec3(o.x + amp * dir, o.y, o.z),
                angle: (-dir * amp) / 3,
            }, { easing: 'sineInOut' });
        });
        t.to(0.1, { position: o.clone(), angle: 0 })
            .delay(0.4)
            .call(() => { if (this.loop) this._playShake(); })
            .start();
    }

    /** 停止动画，盒子和光恢复原样 */
    private _stopAnim() {
        if (this.chest?.isValid) {
            Tween.stopAllByTarget(this.chest);
            this.chest.setPosition(this._origin);
            this.chest.angle = 0;
        }
        const op = this.glow?.isValid ? this.glow.getComponent(UIOpacity) : null;
        if (op) {
            Tween.stopAllByTarget(op);
            op.opacity = 255;
        }
    }
}
