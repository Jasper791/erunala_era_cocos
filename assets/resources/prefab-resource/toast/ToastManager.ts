import type { Toast, ToastOptions } from './Toast';
export { ToastPosition } from './Toast';
export type { ToastOptions } from './Toast';

interface ToastItem {
    text: string;
    opts: ToastOptions;
}

/**
 * Toast 管理器(单例,队列显示)。
 * 不创建任何节点,只控制场景里已经摆好的 Toast 节点。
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

    private _toast: Toast | null = null;
    private _queue: ToastItem[] = [];
    private _showing = false;

    private constructor() {}

    /** 静态快捷方法 */
    static show(text: string, opts: ToastOptions = {}) {
        this.instance.show(text, opts);
    }

    /** 由 Toast 组件 onLoad 时自动调用 */
    register(toast: Toast) {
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
        const toast = this._toast;
        if (!toast) {
            if (this._queue.length) {
                console.warn('[ToastManager] 场景中没有 Toast 节点,请把 Toast 预制体拖进 Canvas 并挂上 Toast 脚本');
            }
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
}
