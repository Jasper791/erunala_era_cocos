import { Canvas, director, instantiate, isValid, Node, Prefab, resources } from 'cc';
import { EDITOR } from 'cc/env';
import type { Toast, ToastOptions } from './Toast';
export { ToastPosition } from './Toast';
export type { ToastOptions } from './Toast';

interface ToastItem {
    text: string;
    opts: ToastOptions;
}

/**
 * Toast 管理器(单例,队列显示)。
 * 场景里摆了 Toast 节点就用它;没有的话第一次 show 时自动加载 resources/prefab-resource/toast/Toast
 * 预制体挂到当前场景的 Canvas 下,不需要手动拖。切场景后旧节点被销毁,下次 show 会自动重新创建。
 *
 * 用法:
 *   ToastManager.show('成功质押');
 *   ToastManager.show('网络异常', { duration: 3, position: ToastPosition.CENTER });
 */
export class ToastManager {
    private static _instance: ToastManager | null = null;
    static get instance(): ToastManager {
        if (!this._instance) this._instance = new ToastManager();
        return this._instance;
    }

    /** 预制体在 assets/resources 下的路径,不带后缀 */
    static prefabPath = 'prefab-resource/toast/Toast';

    private _toast: Toast | null = null;
    /** 自动创建出来的节点(区别于场景里手动摆的) */
    private _autoNode: Node | null = null;
    private _prefab: Prefab | null = null;
    private _loading = false;
    private _queue: ToastItem[] = [];
    private _showing = false;

    private constructor() {}

    /** 静态快捷方法 */
    static show(text: string, opts: ToastOptions = {}) {
        this.instance.show(text, opts);
    }

    /** 由 Toast 组件 onLoad 时自动调用 */
    register(toast: Toast) {
        // 场景里手动摆的 Toast 优先,之前自动创建的就不要了
        if (this._autoNode && this._autoNode !== toast.node) {
            if (isValid(this._autoNode)) this._autoNode.destroy();
            this._autoNode = null;
        }
        this._toast = toast;
        if (!this._showing) this._next(); // 注册前已排队的消息继续显示
    }

    /** 由 Toast 组件 onDestroy 时自动调用 */
    unregister(toast: Toast) {
        if (this._toast === toast) {
            this._toast = null;
            this._showing = false;
        }
    }

    /** 显示 Toast;正在显示时自动排队 */
    show(text: string, opts: ToastOptions = {}) {
        if (!text) return;
        this._queue.push({ text, opts });
        if (!this._showing) this._next();
    }

    /** 清空队列并立即隐藏当前 Toast */
    clear() {
        this._queue.length = 0;
        this._showing = false;
        this._toast?.hide();
    }

    private _next() {
        const toast = this._toast && isValid(this._toast.node) ? this._toast : null;
        if (!toast) {
            this._toast = null;
            if (this._queue.length) this._create();
            return;
        }

        const item = this._queue.shift();
        if (!item) {
            this._showing = false;
            return;
        }

        this._showing = true;
        toast.play(item.text, item.opts, () => this._next());
    }

    /** 当前场景没有 Toast 时自动创建;创建后 Toast.onLoad 会调 register,接着显示队列 */
    private _create() {
        if (EDITOR) return;
        if (!this._prefab) return this._preload();
        if (this._autoNode && isValid(this._autoNode)) return; // 正在等它 onLoad
        const canvas = director.getScene()?.getComponentInChildren(Canvas);
        if (!canvas) {
            console.warn('[ToastManager] 当前场景没有 Canvas,无法显示 Toast');
            return;
        }
        const node = instantiate(this._prefab);
        this._autoNode = node;
        node.parent = canvas.node; // 触发 Toast.onLoad -> register -> _next
    }

    private _preload() {
        if (this._prefab || this._loading) return;
        this._loading = true;
        resources.load(ToastManager.prefabPath, Prefab, (err: Error | null, prefab: Prefab) => {
            this._loading = false;
            if (err) {
                console.error(`[ToastManager] 加载 resources/${ToastManager.prefabPath} 失败`, err);
                return;
            }
            prefab.addRef();
            this._prefab = prefab;
            if (this._queue.length && !this._toast) this._create(); // 加载期间已经有人调用了 show
        });
    }
}
