import { Prefab, Node, director, instantiate, resources, assetManager, AssetManager } from 'cc';
import { ListPopup, ListPopupOptions } from './ListPopup';

export interface ListPopupManagerConfig {
    /** 默认弹窗预制体路径(相对 bundle 根目录,不带扩展名),例如 'prefabs/ListPopup' */
    prefabPath?: string;
    /** 默认 bundle,默认 resources */
    bundleName?: string;
    /** 弹窗挂载的父节点,默认当前场景的 Canvas */
    parent?: Node;
}

/**
 * 列表弹窗管理器(单例)
 *
 * ============================== 使用说明 ==============================
 *
 * 0. 前置准备
 *    - item 脚本继承 BaseListItem 并实现 updateContent(data, index),做成预制体
 *    - 弹窗预制体根节点挂 ListPopup,把 item 预制体拖到 itemPrefab
 *      (不同业务可以做不同的弹窗预制体 + 不同的 item 预制体,互不影响)
 *    - 弹窗预制体放到 resources 下(如 resources/prefabs/ListPopup);
 *      不在 resources 的用 bundleName 指定
 *    - content 节点需加 Layout(Vertical,Resize Mode = Container),否则无法滚动
 *    - 文件放同一目录:BaseListItem / ListItem / ListPopup / ListPopupManager
 *
 * 1. 初始化(游戏启动时调用一次)
 *      ListPopupManager.init({
 *          prefabPath: 'prefabs/ListPopup',   // 可选,默认弹窗预制体
 *          bundleName: 'resources',           // 可选,默认 resources
 *          parent: uiLayerNode,               // 可选,默认当前场景的 Canvas
 *      });
 *      ListPopupManager.preload();            // 可选,提前加载默认预制体
 *
 * 2. 打开弹窗(使用默认预制体)
 *      let page = 1;
 *      const popup = await ListPopupManager.show<ListItemData>({
 *          title: '挑战奖励',
 *          items: firstPageData,
 *          onItemClick: (data, node, popup, index) => {
 *              popup.getItem<ListItem>(data.id)?.setState(2);
 *          },
 *          onLoadMore: async () => {
 *              page++;
 *              return await api.fetchRewards(page); // 返回 [] 表示没有更多
 *          },
 *          onClose: () => console.log('closed'),
 *      });
 *
 * 3. 打开另一种弹窗(指定其他预制体,item 脚本不同也没问题)
 *      ListPopupManager.show<RankData>({
 *          prefabPath: 'prefabs/RankPopup',
 *          title: '排行榜',
 *          items: rankList,
 *      });
 *
 * 4. 关闭 / 获取
 *      ListPopupManager.close();              // 也可点遮罩 / 关闭按钮
 *      ListPopupManager.current;              // 当前弹窗,没有则 null
 *
 * ============================== 行为说明 ==============================
 * - 同一时间只保留一个弹窗,再次 show 会先关掉旧的
 * - 加载中重复调用 show 会被忽略(返回 null),防止连点
 * - 每个预制体路径只加载一次并缓存
 * - 弹窗关闭后自动清理引用,并触发你传入的 onClose
 * - 找不到父节点或根节点没挂 ListPopup 时,show 返回 null 并打印错误
 */
export class ListPopupManager {
    private static _config: ListPopupManagerConfig = {};
    private static _cache = new Map<string, Prefab>();
    private static _loading = new Map<string, Promise<Prefab>>();
    private static _current: ListPopup | null = null;
    private static _showing = false;

    static init(config: ListPopupManagerConfig) {
        this._config = config;
    }

    /** 当前打开的弹窗 */
    static get current() { return this._current && this._current.isValid ? this._current : null; }

    /** 提前加载预制体(可选),不传参数则加载默认预制体 */
    static preload(prefabPath?: string, bundleName?: string): Promise<Prefab> {
        return this.loadPrefab(prefabPath, bundleName);
    }

    /**
     * 打开弹窗。已有弹窗时先关闭旧的。
     * 返回 ListPopup 组件,可用来 getItem(id) 刷新某一条。
     */
    static async show<T = any>(opts: ListPopupOptions<T>): Promise<ListPopup | null> {
        if (this._showing) return null;
        this._showing = true;
        try {
            const prefab = await this.loadPrefab(opts.prefabPath, opts.bundleName);

            this.close(); // 旧弹窗先关掉

            const parent = this._config.parent ?? director.getScene()?.getChildByName('Canvas');
            if (!parent) {
                console.error('[ListPopupManager] 找不到父节点,请在 init 时传入 parent');
                return null;
            }

            const node = instantiate(prefab);
            parent.addChild(node);

            const popup = node.getComponent(ListPopup);
            if (!popup) {
                console.error('[ListPopupManager] 预制体根节点没有挂 ListPopup 组件');
                node.destroy();
                return null;
            }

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

    /** 关闭当前弹窗 */
    static close() {
        const popup = this.current;
        this._current = null;
        if (popup) popup.close();
    }

    private static loadPrefab(prefabPath?: string, bundleName?: string): Promise<Prefab> {
        const path = prefabPath ?? this._config.prefabPath;
        const bundle = bundleName ?? this._config.bundleName ?? 'resources';
        if (!path) {
            return Promise.reject(new Error('[ListPopupManager] 未指定 prefabPath,请在 init 或 show 中传入'));
        }

        const key = `${bundle}:${path}`;
        const cached = this._cache.get(key);
        if (cached) return Promise.resolve(cached);
        const pending = this._loading.get(key);
        if (pending) return pending;

        const loadFrom = (b: AssetManager.Bundle) =>
            new Promise<Prefab>((resolve, reject) => {
                b.load(path, Prefab, (err, prefab) => {
                    if (err) return reject(err);
                    prefab.addRef();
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
