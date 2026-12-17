import { Canvas, Director, director, instantiate, isValid, Prefab, resources } from 'cc';
import { Loading } from './Loading';

/**
 * Loading 管理器，不用挂到节点上，直接调用。
 *
 *   LoadingManager.preload();                              // 进游戏时调用一次
 *   LoadingManager.show('正在加载');                        // 文字可省略
 *   LoadingManager.hide();                                 // 与 show 成对调用
 *   const data = await LoadingManager.run(() => request(), '正在登录'); // 自动 show / hide
 *   LoadingManager.forceHide();                            // 无视计数，立即关闭
 */
export class LoadingManager {
    /** 预制体在 assets/resources 下的路径，不带后缀 */
    static prefabPath = 'prefab-resource/loading/Loading';

    private static inst: Loading | null = null;
    private static prefab: Prefab | null = null;
    private static loading: Promise<void> | null = null;
    private static count = 0;
    private static text = '';
    private static listening = false;

    static get isShowing(): boolean {
        return this.count > 0;
    }

    /** 提前加载预制体，可以 await，也可以不等 */
    static preload(): Promise<void> {
        if (this.prefab) return Promise.resolve();
        if (this.loading) return this.loading;
        this.loading = new Promise<void>(resolve => {
            resources.load(this.prefabPath, Prefab, (err, prefab) => {
                this.loading = null;
                if (err) {
                    console.error(`[LoadingManager] 加载 resources/${this.prefabPath} 失败`, err);
                } else {
                    prefab.addRef();
                    this.prefab = prefab;
                    if (this.count > 0) this.display(); // 加载期间已经有人调用了 show
                }
                resolve();
            });
        });
        return this.loading;
    }

    static show(text = ''): void {
        this.count++;
        this.text = text;
        if (!this.listening) {
            this.listening = true;
            // 切场景会销毁旧节点；如果还有未结束的 show，在新场景里接着显示
            director.on(Director.EVENT_AFTER_SCENE_LAUNCH, () => {
                if (this.count > 0 && this.prefab) this.display();
            });
        }
        if (this.prefab) this.display();
        else this.preload();
    }

    static hide(): void {
        if (this.count === 0) return;
        this.count--;
        if (this.count === 0 && this.alive()) this.inst!.close();
    }

    static forceHide(): void {
        this.count = 0;
        if (this.alive()) this.inst!.closeNow();
    }

    /** 执行异步任务，期间显示 Loading；任务失败也会关闭，错误照常抛出 */
    static async run<T>(task: () => Promise<T>, text = ''): Promise<T> {
        this.show(text);
        try {
            return await task();
        } finally {
            this.hide();
        }
    }

    private static alive(): boolean {
        return !!this.inst && isValid(this.inst.node);
    }

    private static display(): void {
        if (!this.alive()) {
            const canvas = director.getScene()?.getComponentInChildren(Canvas);
            if (!canvas) {
                console.warn('[LoadingManager] 当前场景没有 Canvas，无法显示');
                return;
            }
            const node = instantiate(this.prefab!);
            this.inst = node.getComponent(Loading);
            if (!this.inst) {
                console.error('[LoadingManager] 预制体根节点没有挂 Loading 脚本');
                node.destroy();
                return;
            }
            node.active = false;
            node.parent = canvas.node;
        }
        this.inst!.open(this.text);
    }
}
