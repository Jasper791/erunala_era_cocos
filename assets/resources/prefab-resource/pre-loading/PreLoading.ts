import { _decorator, Component, Label, Node, ProgressBar, director, resources } from 'cc';
const { ccclass, property } = _decorator;

/**
 * 预加载界面组件(Cocos Creator 3.8.4)
 *
 * 用法一:挂在 pre-loading 预制体根节点,通过 PreLoadingManager 调用
 * 用法二:直接把预制体拖进 Canvas 下,勾选 autoRun,配置 preloadDirs / nextScene 即可自动运行
 */
@ccclass('PreLoading')
export class PreLoading extends Component {
    @property({ type: ProgressBar, tooltip: '进度条(Progress 节点上的 ProgressBar)' })
    progressBar: ProgressBar | null = null;

    @property({ type: Label, tooltip: '提示文字(Message 节点上的 Label)' })
    messageLabel: Label | null = null;

    @property({ tooltip: '直接使用预制体时,启动后自动加载' })
    autoRun = false;

    @property({ type: [String], tooltip: 'resources 下需要预加载的目录,例如 prefabs、textures' })
    preloadDirs: string[] = [];

    @property({ tooltip: '加载完成后切换到的场景名,留空则不切换' })
    nextScene = '';

    @property({ tooltip: '进度条平滑速度' })
    smooth = 8;

    @property({ tooltip: '加载中的默认提示文字' })
    defaultMessage = 'Loading...';

    private _target = 0;
    private _current = 0;
    private _finished = false;
    private _onComplete: (() => void) | null = null;

    onLoad() {
        // 没手动拖引用时,按节点名自动查找
        if (!this.progressBar) {
            this.progressBar = this.node.getChildByName('Progress')?.getComponent(ProgressBar) ?? null;
        }
        if (!this.messageLabel) {
            const msg = this.node.getChildByName('Message');
            this.messageLabel = msg?.getComponent(Label) ?? msg?.getComponentInChildren(Label) ?? null;
        }
        this.reset();
    }

    start() {
        if (this.autoRun) {
            this.run();
        }
    }

    update(dt: number) {
        if (!this.progressBar) return;
        if (this._current < this._target) {
            this._current += (this._target - this._current) * Math.min(1, dt * this.smooth);
            if (this._target - this._current < 0.001) this._current = this._target;
            this.progressBar.progress = this._current;
        }
        // 进度条走满后再回调,视觉上更自然
        if (this._finished && this._current >= 1) {
            this._finished = false;
            const cb = this._onComplete;
            this._onComplete = null;
            cb?.();
        }
    }

    /** 重置进度 */
    reset() {
        this._target = 0;
        this._current = 0;
        this._finished = false;
        if (this.progressBar) this.progressBar.progress = 0;
        this.setMessage(this.defaultMessage);
    }

    /** 设置进度 0~1(只增不减) */
    setProgress(p: number) {
        this._target = Math.max(this._target, Math.min(1, Math.max(0, p)));
    }

    /** 设置提示文字 */
    setMessage(msg: string) {
        if (this.messageLabel) this.messageLabel.string = msg;
    }

    /** 标记完成,进度条走满后触发 onComplete */
    complete(onComplete?: () => void) {
        this._onComplete = onComplete ?? null;
        this._target = 1;
        this._finished = true;
    }

    /**
     * 按配置加载:resources 目录 + 场景
     * 每个任务平分进度
     */
    async run(): Promise<void> {
        const tasks: Array<(report: (ratio: number) => void) => Promise<void>> = [];

        for (const dir of this.preloadDirs) {
            if (!dir) continue;
            tasks.push((report) => new Promise<void>((resolve) => {
                resources.loadDir(
                    dir,
                    (finished, total) => report(total > 0 ? finished / total : 1),
                    (err) => {
                        if (err) console.warn(`[PreLoading] loadDir 失败: ${dir}`, err);
                        resolve();
                    },
                );
            }));
        }

        if (this.nextScene) {
            tasks.push((report) => new Promise<void>((resolve) => {
                director.preloadScene(
                    this.nextScene,
                    (completed, total) => report(total > 0 ? completed / total : 1),
                    (err) => {
                        if (err) console.warn(`[PreLoading] preloadScene 失败: ${this.nextScene}`, err);
                        resolve();
                    },
                );
            }));
        }

        const count = Math.max(tasks.length, 1);
        for (let i = 0; i < tasks.length; i++) {
            await tasks[i]((ratio) => this.setProgress((i + ratio) / count));
            this.setProgress((i + 1) / count);
        }

        await new Promise<void>((resolve) => this.complete(resolve));

        if (this.nextScene) {
            director.loadScene(this.nextScene);
        }
    }
}
