import { Canvas, director, instantiate, Layout, Node, UITransform, Widget } from 'cc';
import { ListPopupManager } from '../list-pupop/ListPopupManager';
import { PopupDialog } from './PopupDialog';

export interface PopupDialogOptions {
    /** 标题，不传则沿用预制体上的文字 */
    title?: string;
    /** 内容预制体路径(resources 下，不带扩展名)，与 contentNode 二选一 */
    contentPrefabPath?: string;
    /** 已经创建好的内容节点 */
    contentNode?: Node;
    /** 打开前填充内容，这样弹窗能按填充后的高度显示；内容过高时可用 popup.maxContentHeight 自行收缩 */
    fill?: (content: Node, popup: PopupDialog) => void;
    /** 内容和标题栏的间距，不传则沿用预制体 */
    paddingTop?: number;
    /** 点击遮罩是否关闭，不传则沿用预制体 */
    closeOnMask?: boolean;
    /** 弹窗关闭后回调 */
    onClose?: () => void;
}

/**
 * 通用内容弹窗管理器(静态类，自动挂载，无需 init)
 *
 * 用法:
 *      await PopupDialogManager.show({
 *          title: '矿池详情',
 *          contentPrefabPath: 'prefab-resource/mining/pool-detail-content/pool-detail-content',
 *          fill: node => node.getComponent(PoolDetailContent)!.setData(data),
 *      });
 *      PopupDialogManager.close();
 *
 * 列表用 ListPopupManager，确认框用 DialogManager，其他自定义内容用这个。
 * - 高度随内容变化，最小高度和最大比例在 PopupDialog 预制体上配置，超出后内容可滚动
 * - 同一时间只保留一个，再次 show 会先关掉旧的；加载中重复调用会被忽略(返回 null)
 */
export class PopupDialogManager {
    static prefabPath = 'prefab-resource/popup-summary/PopupDialog/PopupDialog';

    private static _root: Node | null = null;
    private static _current: PopupDialog | null = null;
    private static _showing = false;

    static get current(): PopupDialog | null {
        return this._current?.isValid ? this._current : null;
    }

    /** 打开弹窗，失败返回 null */
    static async show(opts: PopupDialogOptions): Promise<PopupDialog | null> {
        if (this._showing) return null;
        this._showing = true;
        let node: Node | null = null;
        try {
            // 复用 ListPopupManager 的预制体加载和缓存
            const [prefab, contentPrefab] = await Promise.all([
                ListPopupManager.preload(this.prefabPath),
                opts.contentPrefabPath ? ListPopupManager.preload(opts.contentPrefabPath) : null,
            ]);
            const content = opts.contentNode ?? (contentPrefab ? instantiate(contentPrefab) : null);
            if (!content) throw new Error('没有传 contentPrefabPath 或 contentNode');

            this.close();
            const root = this.ensureRoot();
            if (!root) {
                content.destroy();
                return null;
            }
            node = instantiate(prefab);
            const popup = node.getComponent(PopupDialog);
            if (!popup?.content) {
                content.destroy();
                throw new Error('预制体根节点没有挂 PopupDialog，或没有设置 content');
            }
            root.addChild(node);
            this.bringToFront(root);

            if (opts.title !== undefined) popup.setTitle(opts.title);
            if (opts.closeOnMask !== undefined) popup.closeOnMask = opts.closeOnMask;
            const layout = popup.content.getComponent(Layout);
            if (layout && opts.paddingTop !== undefined) layout.paddingTop = opts.paddingTop;

            popup.content.addChild(content);
            opts.fill?.(content, popup);
            popup.onClosed = () => {
                if (this._current === popup) this._current = null;
                opts.onClose?.();
            };
            popup.open();
            this._current = popup;
            return popup;
        } catch (e) {
            console.error('[PopupDialogManager] 打开弹窗失败', e);
            if (node?.isValid) node.destroy();
            return null;
        } finally {
            this._showing = false;
        }
    }

    static close() {
        const popup = this.current;
        this._current = null;
        popup?.close();
    }

    private static ensureRoot(): Node | null {
        if (this._root?.isValid && this._root.scene === director.getScene()) return this._root;
        this._root = null;

        const canvas = director.getScene()?.getComponentInChildren(Canvas);
        if (!canvas) {
            console.warn('[PopupDialogManager] 当前场景没有 Canvas，无法显示弹窗');
            return null;
        }
        const node = new Node('PopupDialogRoot');
        node.layer = canvas.node.layer;            // 与 Canvas 同层，否则 UI 相机看不到
        canvas.node.addChild(node);
        node.addComponent(UITransform);
        const widget = node.addComponent(Widget);  // 铺满 Canvas
        widget.isAlignTop = widget.isAlignBottom = widget.isAlignLeft = widget.isAlignRight = true;
        widget.top = widget.bottom = widget.left = widget.right = 0;
        widget.updateAlignment();
        this._root = node;
        return node;
    }

    /** 提到最上层，但保持在 DialogRoot(确认框)之下 */
    private static bringToFront(root: Node) {
        const canvas = root.parent!;
        root.setSiblingIndex(canvas.children.length - 1);
        canvas.getChildByName('DialogRoot')?.setSiblingIndex(canvas.children.length - 1);
    }
}
