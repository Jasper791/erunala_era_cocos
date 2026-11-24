import { _decorator, Component, Label, Node, EventHandler } from 'cc';
const { ccclass, property } = _decorator;

/**
 * 倒计时组件(Cocos Creator 3.x)
 * 挂在预制体根节点 count-down 上,
 * 然后把 Hour / minute / Second 三个节点拖到对应属性上。
const cd = this.node.getComponent(CountDown)!;
cd.onFinish = () => console.log('倒计时结束');
cd.onTick = (remain) => console.log('剩余', remain);
cd.startCountDown(3600); // 1 小时,显示 01:00:00
cd.pause();
cd.resume();
cd.stop();
 */
@ccclass('CountDown')
export class CountDown extends Component {

    @property({ type: Node, tooltip: '小时节点(需带 Label 组件)' })
    hourNode: Node = null!;

    @property({ type: Node, tooltip: '分钟节点(需带 Label 组件)' })
    minuteNode: Node = null!;

    @property({ type: Node, tooltip: '秒节点(需带 Label 组件)' })
    secondNode: Node = null!;

    @property({ tooltip: '初始倒计时秒数' })
    totalSeconds: number = 60;

    @property({ tooltip: '加载后自动开始' })
    autoStart: boolean = false;

    @property({ type: [EventHandler], tooltip: '倒计时结束回调(可选)' })
    finishEvents: EventHandler[] = [];

    /** 结束回调(代码方式) */
    public onFinish: (() => void) | null = null;
    /** 每秒回调,参数为剩余秒数 */
    public onTick: ((remain: number) => void) | null = null;

    private _hourLabel: Label | null = null;
    private _minuteLabel: Label | null = null;
    private _secondLabel: Label | null = null;

    private _remain: number = 0;     // 剩余秒数(整数)
    private _acc: number = 0;        // 累计时间
    private _running: boolean = false;

    onLoad() {
        this._hourLabel = this.hourNode?.getComponent(Label) ?? null;
        this._minuteLabel = this.minuteNode?.getComponent(Label) ?? null;
        this._secondLabel = this.secondNode?.getComponent(Label) ?? null;
        this._remain = this.totalSeconds;
        this.refresh();
    }

    start() {
        if (this.autoStart) {
            this.startCountDown(this.totalSeconds);
        }
    }

    /** 开始倒计时 */
    public startCountDown(seconds: number) {
        this._remain = Math.max(0, Math.floor(seconds));
        this._acc = 0;
        this._running = true;
        this.refresh();
        if (this._remain <= 0) {
            this.finish();
        }
    }

    /** 暂停 */
    public pause() {
        this._running = false;
    }

    /** 继续 */
    public resume() {
        if (this._remain > 0) {
            this._running = true;
        }
    }

    /** 停止并清零 */
    public stop() {
        this._running = false;
        this._remain = 0;
        this._acc = 0;
        this.refresh();
    }

    /** 获取剩余秒数 */
    public getRemain(): number {
        return this._remain;
    }

    update(dt: number) {
        if (!this._running) return;

        this._acc += dt;
        while (this._acc >= 1 && this._remain > 0) {
            this._acc -= 1;
            this._remain--;
            this.refresh();
            this.onTick?.(this._remain);
        }

        if (this._remain <= 0) {
            this.finish();
        }
    }

    private finish() {
        this._running = false;
        this._acc = 0;
        this.onFinish?.();
        EventHandler.emitEvents(this.finishEvents, this);
    }

    private refresh() {
        const h = Math.floor(this._remain / 3600);
        const m = Math.floor((this._remain % 3600) / 60);
        const s = this._remain % 60;

        if (this._hourLabel) this._hourLabel.string = this.pad(h);
        if (this._minuteLabel) this._minuteLabel.string = this.pad(m);
        if (this._secondLabel) this._secondLabel.string = this.pad(s);
    }

    private pad(n: number): string {
        return n < 10 ? '0' + n : '' + n;
    }
}
