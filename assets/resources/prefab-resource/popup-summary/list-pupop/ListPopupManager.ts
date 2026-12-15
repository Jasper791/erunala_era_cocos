import { Prefab, Node, director, instantiate, resources, assetManager, AssetManager, Canvas, UITransform, Widget } from 'cc';
import { ListPopup, ListPopupOptions } from './ListPopup';

/**
 * 列表弹窗管理器(静态类,自动挂载,无需 init)
 *
 * 用法:
 *      await ListPopupManager.show<ChallengeRecordData>({
 *          itemPrefabPath: 'prefab-resource/chanllenge/spriteChallegeComponents/RecordItem',
 *          title: '对战记录',
 *          items: records,
 *          layout: 'grid',      // 可选,默认纵向(不传则沿用预制体配置)
 *          gridColumns: 3,      // grid 列数,默认 2
 *          gridGap: 20,         // grid 横纵间距,默认 20
 *          onLoadMore: async () => [...],   // 返回 [] 表示没有更多
 *      });
 *      ListPopupManager.close();
 *
 * 要求:
 *  - 每个场景里要有一个 Canvas
 *  - 通用弹窗预制体放在 resources 下,根节点挂 ListPopup(路径见 prefabPath)
 *  - item 预制体根节点挂继承 BaseListItem 的脚本,通过 itemPrefabPath 传入;
 *    不传则使用弹窗预制体上配置的 itemPrefab
 *  - grid 模式下:列数 × item 宽 + 间距 必须 <= content 宽度
 *
 * 行为:
 *  - 同一时间只保留一个弹窗,再次 show 会先关掉旧的
 *  - 加载中重复调用 show 会被忽略(返回 null)
 *  - 每个预制体路径只加载一次并缓存
 */
export class ListPopupManager {
    /** 通用弹窗预制体路径(相对 bundle 根目录,不带扩展名) */
    static prefabPath = 'prefab-resource/popup-summary/list-pupop/ListPopup';
    /** 弹窗预制体所在 bundle */
    static bundleName = 'resources';

    private static _root: Node | null = null;
    private static _cache = new Map<string, Prefab>();
    private static _loading = new Map<string, Promise<Prefab>>();
    private static _current: ListPopup | null = null;
    private static _showing = false;

    // ───────────────── 自动挂载 ─────────────────

    private static ensureRoot(): Node | null {
        if (this._root && this._root.isValid && this._root.scene === director.getScene()) {
            return this._root;
        }
        this._root = null;

        const canvas = director.getScene()?.getComponentInChildren(Canvas);
        if (!canvas) {
            console.warn('[ListPopupManager] 当前场景没有 Canvas,无法显示弹窗');
            return null;
        }

        const node = new Node('ListPopupRoot');
        node.layer = canvas.node.layer;            // 与 Canvas 同层,否则 UI 相机看不到
        canvas.node.addChild(node);

        node.addComponent(UITransform);
        const widget = node.addComponent(Widget);  // 铺满 Canvas
        widget.isAlignTop = widget.isAlignBottom = widget.isAlignLeft = widget.isAlignRight = true;
        widget.top = widget.bottom = widget.left = widget.right = 0;
        widget.updateAlignment();

        this._root = node;
        return node;
    }

    /** 把根节点提到最上层,但保持在 DialogRoot(确认框)之下 */
    private static bringToFront(root: Node) {
        const canvasNode = root.parent;
        if (!canvasNode) return;
        root.setSiblingIndex(canvasNode.children.length - 1);
        canvasNode.getChildByName('DialogRoot')?.setSiblingIndex(canvasNode.children.length - 1);
    }

    // ───────────────── 对外接口 ─────────────────

    static get current() { return this._current && this._current.isValid ? this._current : null; }

    static preload(prefabPath?: string, bundleName?: string): Promise<Prefab> {
        return this.loadPrefab(prefabPath, bundleName);
    }

    static async show<T = any>(opts: ListPopupOptions<T>): Promise<ListPopup | null> {
        if (this._showing) return null;
        this._showing = true;
        try {
            const prefab = await this.loadPrefab(opts.prefabPath, opts.bundleName);
            const itemPrefab = opts.itemPrefabPath
                ? await this.loadPrefab(opts.itemPrefabPath, opts.itemBundleName ?? opts.bundleName)
                : null;

            this.close(); // 旧弹窗先关掉

            const root = this.ensureRoot();
            if (!root) return null;

            const node = instantiate(prefab);
            root.addChild(node);
            this.bringToFront(root);

            const popup = node.getComponent(ListPopup);
            if (!popup) {
                console.error('[ListPopupManager] 预制体根节点没有挂 ListPopup 组件,请检查 prefabPath 是否指向弹窗预制体');
                node.destroy();
                return null;
            }

            // 覆盖弹窗里默认的 itemPrefab,必须在 popup.show 之前
            if (itemPrefab) popup.itemPrefab = itemPrefab;

            const userOnClose = opts.onClose;
            popup.show<T>({
                ...opts,
                onClose: () => {
                    if (this._current === popup) this._current = null;
                    userOnClose?.();
                },
            });

            this._current = popup;
            return popup;
        } catch (e) {
            console.error('[ListPopupManager] show failed', e);
            return null;
        } finally {
            this._showing = false;
        }
    }

    static close() {
        const popup = this.current;
        this._current = null;
        if (popup) popup.close();
    }

    // ───────────────── 内部逻辑 ─────────────────

    private static loadPrefab(prefabPath?: string, bundleName?: string): Promise<Prefab> {
        const path = prefabPath ?? this.prefabPath;
        const bundle = bundleName ?? this.bundleName;
        if (!path) {
            return Promise.reject(new Error('[ListPopupManager] 未指定 prefabPath'));
        }

        const key = `${bundle}:${path}`;
        const cached = this._cache.get(key);
        if (cached && cached.isValid) return Promise.resolve(cached);
        const pending = this._loading.get(key);
        if (pending) return pending;

        const loadFrom = (b: AssetManager.Bundle) =>
            new Promise<Prefab>((resolve, reject) => {
                b.load(path, Prefab, (err, prefab) => {
                    if (err) return reject(err);
                    prefab.addRef(); // 防止切场景时被自动释放
                    this._cache.set(key, prefab);
                    resolve(prefab);
                });
            });

        const p = bundle === 'resources'
            ? loadFrom(resources)
            : new Promise<Prefab>((resolve, reject) => {
                assetManager.loadBundle(bundle, (err, b) => {
                    if (err) return reject(err);
                    loadFrom(b).then(resolve, reject);
                });
            });

        this._loading.set(key, p);
        p.then(() => this._loading.delete(key), () => this._loading.delete(key));
        return p;
    }
}
