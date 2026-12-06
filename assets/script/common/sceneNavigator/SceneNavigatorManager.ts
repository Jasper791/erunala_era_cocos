import { director } from 'cc';
import { SceneLoader, ProgressCallback } from './SceneLoader';

interface StackItem {
    name: string;                       // 场景名
    state?: Record<string, any>;        // 返回该场景时要还原的状态
}

export interface NavigateOptions {
    /** 预加载进度回调(0~1) */
    onProgress?: ProgressCallback;
    /** 预加载完成、真正切换前的钩子(例如等进度条走满) */
    beforeSwitch?: () => Promise<void>;
}

/**
 * 场景导航管理器
 * - 导航栈 / 传参 / 返回还原状态(同 SceneNavigator)
 * - 场景加载与缓存统一交给 SceneLoader(预加载去重、已缓存直接切换、防重入)
 * - 只有切换成功后才修改导航栈,失败会自动回滚,栈不会错乱
 */
export class SceneNavigatorManager {
    private static _stack: StackItem[] = [];
    private static _params: Record<string, any> | null = null;

    /** 是否可以返回 */
    static get canBack(): boolean { return this._stack.length > 0; }

    /** 是否正在切换场景 */
    static get isSwitching(): boolean { return SceneLoader.instance.isSwitching; }

    /**
     * 跳转到新场景(当前场景入栈)
     * @param name         目标场景名
     * @param params       传给目标场景的参数
     * @param currentState 当前场景要保存的状态(返回时交还)
     * @returns 是否成功
     */
    static async push(
        name: string,
        params?: Record<string, any>,
        currentState?: Record<string, any>,
        opts?: NavigateOptions,
    ): Promise<boolean> {
        if (this.isSwitching) return false;

        const cur = director.getScene()?.name;
        const oldParams = this._params;
        this._params = params ?? null; // 必须在切换前设置,新场景 onLoad 里才能读到

        const ok = await SceneLoader.instance.load(name, opts?.onProgress, opts?.beforeSwitch);
        if (!ok) {
            this._params = oldParams;  // 失败回滚
            return false;
        }
        if (cur) this._stack.push({ name: cur, state: currentState });
        return true;
    }

    /** 替换当前场景(不入栈,返回时跳过当前场景) */
    static async replace(
        name: string,
        params?: Record<string, any>,
        opts?: NavigateOptions,
    ): Promise<boolean> {
        if (this.isSwitching) return false;

        const oldParams = this._params;
        this._params = params ?? null;

        const ok = await SceneLoader.instance.load(name, opts?.onProgress, opts?.beforeSwitch);
        if (!ok) this._params = oldParams;
        return ok;
    }

    /** 返回上一个场景,并把之前保存的状态交还给它 */
    static async back(opts?: NavigateOptions): Promise<boolean> {
        if (this.isSwitching) return false;

        const prev = this._stack[this._stack.length - 1];
        if (!prev) {
            console.warn('[SceneNavigatorManager] 已经没有上一页了');
            return false;
        }

        const oldParams = this._params;
        this._params = prev.state ?? null;

        const ok = await SceneLoader.instance.load(prev.name, opts?.onProgress, opts?.beforeSwitch);
        if (!ok) {
            this._params = oldParams;  // 失败:栈保持不变
            return false;
        }
        this._stack.pop();             // 成功后才出栈
        return true;
    }

    /** 返回到栈中指定场景(中间的场景全部丢弃) */
    static async backTo(name: string, opts?: NavigateOptions): Promise<boolean> {
        if (this.isSwitching) return false;

        const idx = this._stack.map(s => s.name).lastIndexOf(name);
        if (idx < 0) {
            console.warn(`[SceneNavigatorManager] 栈中没有场景: ${name}`);
            return false;
        }

        const target = this._stack[idx];
        const oldParams = this._params;
        this._params = target.state ?? null;

        const ok = await SceneLoader.instance.load(name, opts?.onProgress, opts?.beforeSwitch);
        if (!ok) {
            this._params = oldParams;
            return false;
        }
        this._stack.length = idx;      // 目标场景及其之上全部出栈
        return true;
    }

    /** 回到根场景:清空栈并切换(例如"回主页") */
    static async goRoot(name: string, params?: Record<string, any>, opts?: NavigateOptions): Promise<boolean> {
        if (this.isSwitching) return false;

        const oldParams = this._params;
        this._params = params ?? null;

        const ok = await SceneLoader.instance.load(name, opts?.onProgress, opts?.beforeSwitch);
        if (!ok) {
            this._params = oldParams;
            return false;
        }
        this._stack.length = 0;
        return true;
    }

    /** 读取一次性参数 / 返回时还原的状态(读完即清空) */
    static takeParams<T = any>(): T | null {
        const p = this._params;
        this._params = null;
        return p as T | null;
    }

    /** 后台预加载一批场景(空闲时调用,例如进入主页后) */
    static preload(names: string[]): Promise<void> {
        return SceneLoader.instance.preloadQueue(names);
    }

    /** 场景是否已缓存 */
    static isPreloaded(name: string): boolean {
        return SceneLoader.instance.isPreloaded(name);
    }

    /** 清空导航栈与参数(不影响场景缓存) */
    static clear() {
        this._stack.length = 0;
        this._params = null;
    }
}
