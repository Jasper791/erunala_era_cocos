import { director } from 'cc';
import { PreLoadingManager } from '../../../resources/prefab-resource/pre-loading/PreLoadingManager';
import { BackBtnBinder } from '../BackBtnBinder';
import { MergeUiComponent } from '../../merge/MergeUiComponent';

export type ProgressCallback = (progress: number) => void;

interface PendingTask {
    promise: Promise<boolean>;
    listeners: ProgressCallback[];
}

/**
 * 场景加载管理器(单例)
 * - 缓存已预加载的场景,重复跳转直接 loadScene,不再走预加载
 * - 相同场景的并发预加载只发起一次(去重),进度回调会同时通知所有调用方
 * - 切换期间自动防重入
 * - 支持空闲时按队列后台预加载
 */
export class SceneLoader {
    private static _instance: SceneLoader = null;
    static get instance(): SceneLoader {
        if (!this._instance) this._instance = new SceneLoader();
        return this._instance;
    }

    /** 已预加载完成的场景 */
    private _preloaded = new Set<string>();
    /** 正在预加载的场景 */
    private _pending = new Map<string, PendingTask>();
    /** 已知预加载失败的场景(避免重复调用不存在的场景) */
    private _failed = new Set<string>();
    private _switching = false;

    /** 是否正在切换场景 */
    get isSwitching(): boolean { return this._switching; }

    /** 场景是否已缓存 */
    isPreloaded(name: string): boolean { return this._preloaded.has(name); }

    /** 预加载场景,已缓存则直接返回 */
    preload(name: string, onProgress?: ProgressCallback): Promise<boolean> {
        if (this._preloaded.has(name)) {
            onProgress?.(1);
            return Promise.resolve(true);
        }

        // 已知失败的场景直接跳过,避免重复调用不存在的场景
        if (this._failed.has(name)) {
            onProgress?.(0);
            return Promise.resolve(false);
        }

        // 已有同名任务:复用,只追加进度监听
        const pending = this._pending.get(name);
        if (pending) {
            if (onProgress) pending.listeners.push(onProgress);
            return pending.promise;
        }

        const listeners: ProgressCallback[] = onProgress ? [onProgress] : [];
        let maxProgress = 0; // 保证进度单调递增,避免进度条回退

        const promise = new Promise<boolean>((resolve) => {
            director.preloadScene(
                name,
                (completed: number, total: number) => {
                    const p = total > 0 ? completed / total : 0;
                    maxProgress = Math.max(maxProgress, p);
                    listeners.forEach(cb => cb(maxProgress));
                },
                (err: Error | null) => {
                    this._pending.delete(name);
                    if (err) {
                        console.warn(`[SceneLoader] 预加载跳过: ${name} (可能不在构建设置中)`);
                        this._failed.add(name);
                        resolve(false);
                        return;
                    }
                    this._preloaded.add(name);
                    listeners.forEach(cb => cb(1));
                    resolve(true);
                }
            );
        });

        this._pending.set(name, { promise, listeners });
        return promise;
    }

    /**
     * 预加载并切换场景
     * @param onProgress   预加载进度回调(0~1)
     * @param beforeSwitch 预加载完成、真正切换场景之前的钩子(例如等进度条走满)
     * @returns 是否切换成功(切换中重复调用会返回 false)
     */
    async load(
        name: string,
        onProgress?: ProgressCallback,
        beforeSwitch?: () => Promise<void>,
    ): Promise<boolean> {
        if (this._switching) return false;
        this._switching = true;

        const loading = PreLoadingManager.instance;
        try {
            await loading.show('加载中...');
        } catch (e) {
            console.warn('[SceneLoader] 无法显示 Loading 遮罩,继续无遮罩切换', e);
        }

        const ok = await this.preload(name, (p) => {
            loading.setProgress(p);
            onProgress?.(p);
        });

        if (!ok) {
            this._switching = false;
            loading.hide().catch(() => { });
            return false;
        }

        loading.setProgress(1);
        await new Promise(res => setTimeout(res, 250));

        if (beforeSwitch) {
            try { await beforeSwitch(); }
            catch (e) { console.warn('[SceneLoader] beforeSwitch 出错', e); }
        }

        return new Promise<boolean>((resolve) => {
            const started = director.loadScene(name, (err: Error | null) => {
                this._switching = false;
                loading.hide().catch(() => { });
                if (err) console.error(`[SceneLoader] 场景启动失败: ${name}`, err);
                //  else {
                //      BackBtnBinder.ensureBound();
                //      BackBtnBinder._bindNow();
                //      if (name === 'Merge') {
                //          MergeUiComponent.ensureAutoBound();
                //      }
                //  }
                resolve(!err);
            });
            if (!started) {
                this._switching = false;
                loading.hide().catch(() => { });
                resolve(false);
            }
        });
    }

    /** 后台按顺序预加载(串行,避免同时下载造成卡顿) */
    async preloadQueue(names: string[]): Promise<void> {
        for (const name of names) {
            if (this._preloaded.has(name)) continue;
            await this.preload(name);
        }
    }

    /** 清除缓存标记(场景资源被释放后调用,让下次重新预加载) */
    invalidate(name?: string) {
        if (name) {
            this._preloaded.delete(name);
            this._failed.delete(name);
        } else {
            this._preloaded.clear();
            this._failed.clear();
        }
    }
}