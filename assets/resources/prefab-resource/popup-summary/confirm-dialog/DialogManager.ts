import { _decorator, Component, Node, Prefab, instantiate, resources, director, Canvas, UITransform, Widget } from 'cc';
import { ConfirmDialog, ConfirmOptions } from './ConfirmDialog';

const { ccclass } = _decorator;

interface QueueItem {
    opts: ConfirmOptions;
    resolve: (confirmed: boolean) => void;
}

/**
 * 弹窗管理器(Cocos Creator 3.8.4)—— 代码自动挂载版
 *
 * 无需在场景中手动放置,任意脚本、任意场景直接调用:
 *      const ok = await DialogManager.confirm('确定要删除吗?', '提示');
 *      await DialogManager.alert('保存成功');
 *      await DialogManager.show({ title: 'xx', message: 'yy', showCancel: true });
 *
 * 要求:
 *  - 每个场景里要有一个 Canvas
 *  - 预制体放在 assets/resources/prefabs/ConfirmDialog.prefab,根节点挂 ConfirmDialog 组件
 *    (路径可通过 DialogManager.prefabPath 修改)
 *
 * 多个弹窗会自动排队,依次显示。
 */
@ccclass('DialogManager')
export class DialogManager extends Component {

    /** 弹窗预制体在 resources 下的路径 */
    static prefabPath = 'prefab-resource/popup-summary/confirm-dialog/ConfirmDialog';

    private static _instance: DialogManager | null = null;
    private static _prefab: Prefab | null = null;
    private static _prefabLoading: Promise<Prefab | null> | null = null;

    private _queue: QueueItem[] = [];
    private _current: ConfirmDialog | null = null;
    private _currentItem: QueueItem | null = null;
    private _busy = false;

    // ───────────────── 自动挂载 ─────────────────

    /** 获取实例;当前场景没有就自动创建 */
    private static ensure(): DialogManager | null {
        if (this._instance && this._instance.isValid) return this._instance;
        this._instance = null;

        const scene = director.getScene();
        const canvas = scene?.getComponentInChildren(Canvas);
        if (!canvas) {
            console.warn('[DialogManager] 当前场景没有 Canvas,无法显示弹窗');
            return null;
        }

        const node = new Node('DialogRoot');
        node.layer = canvas.node.layer;           // 与 Canvas 同层,否则 UI 相机看不到
        canvas.node.addChild(node);

        node.addComponent(UITransform);
        const widget = node.addComponent(Widget); // 铺满 Canvas
        widget.isAlignTop = widget.isAlignBottom = widget.isAlignLeft = widget.isAlignRight = true;
        widget.top = widget.bottom = widget.left = widget.right = 0;
        widget.updateAlignment();                 // 立即生效,避免第一帧尺寸不对

        // addComponent 时 onLoad 会同步执行并设置 _instance
        return node.addComponent(DialogManager);
    }

    // ───────────────── 生命周期 ─────────────────

    protected onLoad() {
        if (DialogManager._instance && DialogManager._instance !== this && DialogManager._instance.isValid) {
            this.node.destroy();
            return;
        }
        DialogManager._instance = this;
    }

    protected onDestroy() {
        if (DialogManager._instance === this) DialogManager._instance = null;
        // 场景切换时,避免 await 的 Promise 一直悬挂
        this._queue.splice(0).forEach(q => q.resolve(false));
        this._currentItem?.resolve(false);
        this._currentItem = null;
        this._current = null;
    }

    // ───────────────── 静态便捷接口 ─────────────────

    /** 通用显示,返回 Promise<是否点了确认> */
    static show(opts: ConfirmOptions): Promise<boolean> {
        const mgr = this.ensure();
        if (!mgr) return Promise.resolve(false);
        return mgr.enqueue(opts);
    }

    /** 确认框(确认 / 取消) */
    static confirm(message: string, title = '提示', confirmText?: string, cancelText?: string): Promise<boolean> {
        return this.show({ title, message, confirmText, cancelText, showCancel: true });
    }

    /** 提示框(仅一个确认按钮) */
    static alert(message: string, title = '提示', confirmText?: string): Promise<boolean> {
        return this.show({ title, message, confirmText, showCancel: false });
    }

    /** 关闭当前弹窗并清空队列 */
    static closeAll() {
        const mgr = this._instance;
        if (!mgr || !mgr.isValid) return;
        mgr._queue.splice(0).forEach(q => q.resolve(false));
        mgr._current?.close(false);
    }

    // ───────────────── 内部逻辑 ─────────────────

    private enqueue(opts: ConfirmOptions): Promise<boolean> {
        return new Promise<boolean>(resolve => {
            this._queue.push({ opts, resolve });
            this.next();
        });
    }

    private async next() {
        if (this._current || this._busy || this._queue.length === 0) return;

        this._busy = true;
        const prefab = await DialogManager.loadPrefab();
        this._busy = false;

        if (!this.isValid) return; // 场景已切换,队列已在 onDestroy 中处理

        if (!prefab) {
            // 加载失败,全部按取消处理,避免 Promise 悬挂
            this._queue.splice(0).forEach(q => q.resolve(false));
            return;
        }

        const item = this._queue.shift();
        if (!item) return;

        const node = instantiate(prefab);
        const dialog = node.getComponent(ConfirmDialog);
        if (!dialog) {
            console.error('[DialogManager] 预制体根节点上没有 ConfirmDialog 组件');
            node.destroy();
            item.resolve(false);
            this.next();
            return;
        }

        // 每次打开都移到 Canvas 最上层，避免被之后创建的弹窗挡住
        this.node.setSiblingIndex(this.node.parent!.children.length - 1);
        this.node.addChild(node);
        node.setSiblingIndex(this.node.children.length - 1);
        this._current = dialog;
        this._currentItem = item;

        const userOnClosed = item.opts.onClosed;
        dialog.show({
            ...item.opts,
            onClosed: (confirmed) => {
                userOnClosed?.(confirmed);
                if (this._currentItem === item) {
                    this._currentItem = null;
                    item.resolve(confirmed);
                }
                if (!this.isValid) return;
                this._current = null;
                this.next(); // 显示队列中的下一个
            },
        });
    }

    /** 预制体全局只加载一次,跨场景复用 */
    private static loadPrefab(): Promise<Prefab | null> {
        if (this._prefab && this._prefab.isValid) return Promise.resolve(this._prefab);
        if (this._prefabLoading) return this._prefabLoading;

        this._prefabLoading = new Promise<Prefab | null>(resolve => {
            resources.load(this.prefabPath, Prefab, (err, prefab) => {
                this._prefabLoading = null;
                if (err) {
                    console.error('[DialogManager] 加载弹窗预制体失败:', err);
                    resolve(null);
                    return;
                }
                prefab.addRef(); // 防止切场景时被自动释放
                this._prefab = prefab;
                resolve(prefab);
            });
        });
        return this._prefabLoading;
    }
}