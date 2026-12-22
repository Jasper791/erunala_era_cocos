import { Prefab, Node, Canvas, Layers, Widget, BlockInputEvents, director, instantiate, resources } from 'cc';
import { PreLoading } from './PreLoading';

/**
 * PreLoading 管理器(单例,无需挂载到节点)
 *
 * 用法:
 *   // 1. (可选)指定预制体;不指定则从 resources 加载 PreLoadingManager.PREFAB_PATH
 *   PreLoadingManager.instance.setPrefab(prefab);
 *
 *   // 2. 显示
 *   await PreLoadingManager.instance.show('加载中...');
 *   PreLoadingManager.instance.setProgress(0.3);
 *   PreLoadingManager.instance.setMessage('加载资源');
 *   await PreLoadingManager.instance.hide();
 *
 *   // 3. 一键按配置加载
 *   await PreLoadingManager.instance.run({ dirs: ['prefabs'], scene: 'main' });
 */
export interface PreLoadingRunOptions {
    /** resources 下要预加载的目录 */
    dirs?: string[];
    /** 完成后要跳转的场景 */
    scene?: string;
    /** 提示文字 */
    message?: string;
}

export class PreLoadingManager {
    /** 预制体在 resources 下的路径(不带扩展名),请按实际位置修改 */
    static PREFAB_PATH = 'prefab-resource/pre-loading/pre-loading';

    private static _instance: PreLoadingManager | null = null;
    static get instance(): PreLoadingManager {
        if (!this._instance) this._instance = new PreLoadingManager();
        return this._instance;
    }

    private _prefab: Prefab | null = null;
    private _node: Node | null = null;
    private _comp: PreLoading | null = null;
    private _showing: Promise<PreLoading> | null = null;
    private _locked = false;

    /** 锁定后 hide() 将被忽略,直到 unlock() — 用于跨场景切换时防止外部提前关闭加载界面 */
    lock() { this._locked = true; }
    unlock() { this._locked = false; }

    /** 手动指定预制体(优先于 resources 加载) */
    setPrefab(prefab: Prefab) {
        this._prefab = prefab;
    }

    get isShowing(): boolean {
        return !!this._node && this._node.isValid;
    }

    /** 显示预加载界面,渲染在 Canvas(Camera)之下 */
    async show(message?: string, parent?: Node): Promise<PreLoading> {
        if (this.isShowing && this._comp) {
            if (message) this._comp.setMessage(message);
            return this._comp;
        }
        if (this._showing) return this._showing;

        this._showing = this._create(message, parent);
        try {
            return await this._showing;
        } finally {
            this._showing = null;
        }
    }

    /** 隐藏并销毁（active=false 立即从画面消失 → 等进度条走完 → destroy 释放内存） */
    async hide(): Promise<void> {
        if (this._locked) return;
        if (this._showing) await this._showing.catch(() => { });
        const node = this._node;
        this._node = null;
        this._comp = null;
        if (node && node.isValid) {
            node.active = false;
            await new Promise(res => setTimeout(res, 100));
            if (node.isValid) node.destroy();
        }
    }

    setProgress(p: number) {
        this._comp?.setProgress(p);
    }

    setMessage(msg: string) {
        this._comp?.setMessage(msg);
    }

    /** 显示 -> 加载 -> 完成 -> 隐藏(如果有 scene 则切场景) */
    async run(opts: PreLoadingRunOptions = {}): Promise<void> {
        const comp = await this.show(opts.message);
        comp.preloadDirs = opts.dirs ?? [];
        comp.nextScene = opts.scene ?? '';
        await comp.run();
        await this.hide();
    }

    // ---------------------------------------------------------------- 内部

    private async _create(message?: string, parent?: Node): Promise<PreLoading> {
        const prefab = await this._getPrefab();
        const root = parent ?? this._findCanvasNode();
        if (!root) throw new Error('[PreLoadingManager] 当前场景没有 Canvas,无法渲染 UI');

        const node = instantiate(prefab);
        this._setLayerRecursive(node, root.layer);
        node.setParent(root);
        node.setSiblingIndex(root.children.length); // 置顶

        // 铺满屏幕
        const widget = node.getComponent(Widget) ?? node.addComponent(Widget);
        widget.isAlignTop = widget.isAlignBottom = widget.isAlignLeft = widget.isAlignRight = true;
        widget.top = widget.bottom = widget.left = widget.right = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;

        // 拦截下层点击
        if (!node.getComponent(BlockInputEvents)) node.addComponent(BlockInputEvents);

        const comp = node.getComponent(PreLoading) ?? node.addComponent(PreLoading);
        if (message) comp.setMessage(message);

        this._node = node;
        this._comp = comp;
        return comp;
    }

    private _getPrefab(): Promise<Prefab> {
        if (this._prefab) return Promise.resolve(this._prefab);
        return new Promise((resolve, reject) => {
            resources.load(PreLoadingManager.PREFAB_PATH, Prefab, (err, prefab) => {
                if (err || !prefab) {
                    reject(err ?? new Error(`[PreLoadingManager] 加载预制体失败: ${PreLoadingManager.PREFAB_PATH}`));
                    return;
                }
                this._prefab = prefab;
                resolve(prefab);
            });
        });
    }

    private _findCanvasNode(): Node | null {
        const scene = director.getScene();
        const canvas = scene?.getComponentInChildren(Canvas);
        return canvas?.node ?? null;
    }

    /** 保证节点 layer 与 Canvas 一致,否则 Camera 的 visibility 不会渲染它 */
    private _setLayerRecursive(node: Node, layer: number = Layers.Enum.UI_2D) {
        node.layer = layer;
        node.children.forEach((c) => this._setLayerRecursive(c, layer));
    }
}