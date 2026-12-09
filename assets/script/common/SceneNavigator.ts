import { director } from 'cc';
import { SceneLoader } from './SceneLoader';

interface StackItem {
    name: string;                       // 场景名
    state?: Record<string, any>;        // 返回该场景时要还原的状态
}

/**
 * 场景导航：支持传参、返回、返回时还原状态
 */
export class SceneNavigator {
    private static _stack: StackItem[] = [];
    private static _params: Record<string, any> | null = null;

    /**
     * 跳转到新场景
     * @param name         目标场景名
     * @param params       传给目标场景的参数
     * @param currentState 当前场景要保存的状态（返回时交还）
     */
    static async push(name: string, params?: Record<string, any>, currentState?: Record<string, any>) {
        const cur = director.getScene()?.name;
        if (cur) this._stack.push({ name: cur, state: currentState });
        this._params = params ?? null;
        await SceneLoader.instance.load(name);
    }

    static async back() {
        const prev = this._stack.pop();
        if (!prev) {
            console.warn('[SceneNavigator] 已经没有上一页了');
            return;
        }
        this._params = prev.state ?? null;
        await SceneLoader.instance.load(prev.name);
    }

    /** 读取一次性参数 / 返回时还原的状态（读完即清空） */
    static takeParams<T = any>(): T | null {
        const p = this._params;
        this._params = null;
        return p as T | null;
    }

    /** 清空导航栈（例如“回主页”时调用） */
    static clear() {
        this._stack.length = 0;
        this._params = null;
    }

    static get canBack(): boolean {
        return this._stack.length > 0;
    }
}