import { _decorator, Component, Node, Label, ScrollView, Prefab, instantiate, UITransform, Layout } from 'cc';
import { BaseListItem } from './BaseListItem';
import { EmptyTip } from '../../empty-tip/EmptyTip';
const { ccclass, property } = _decorator;

export interface ListPopupOptions<T = any> {
    /** 标题 */
    title: string;
    /** 首屏数据(类型由对应的 item 脚本决定) */
    items: T[];
    /** 空列表时的提示文案,不传用 EmptyTip 上配置的默认值 */
    emptyText?: string;
    /** 点击 item 回调(item 内部调用 emitClick 触发) */
    onItemClick?: (data: T, node: Node, popup: ListPopup, index: number) => void;
    /** 滚动到底部加载更多;返回空数组表示没有更多了 */
    onLoadMore?: () => Promise<T[]> | T[];
    /** 底部内容(可选): 传入后会放进 footerRoot, 替换其原有子节点; 不传则保持原样 */
    footer?: Node;
    /** 关闭回调 */
    onClose?: () => void;
    /** 仅 ListPopupManager 使用:指定弹窗预制体路径,不传用 Manager 的默认值 */
    prefabPath?: string;
    /** 仅 ListPopupManager 使用:指定弹窗预制体所在 bundle */
    bundleName?: string;
    /** 仅 ListPopupManager 使用:item 预制体路径,不传用弹窗预制体上配置的 itemPrefab */
    itemPrefabPath?: string;
    /** 仅 ListPopupManager 使用:item 预制体所在 bundle,不传同 bundleName */
    itemBundleName?: string;
}

@ccclass('ListPopup')
export class ListPopup extends Component {
    @property(Label) titleLabel: Label = null!;
    @property(ScrollView) scrollView: ScrollView = null!;
    @property({ type: Prefab, tooltip: 'item 预制体,根节点需挂继承 BaseListItem 的脚本' }) itemPrefab: Prefab = null!;
    @property({ type: Node, tooltip: '遮罩,点击关闭(可选)' }) mask: Node = null!;
    @property({ type: Node, tooltip: '关闭按钮(可选)' }) btnClose: Node = null!;
    @property({ type: Node, tooltip: '底部容器(可选): show 传入 footer 时挂在这里, 一般拖 Footer 节点' }) footerRoot: Node = null!;
    @property({ type: EmptyTip, tooltip: '空列表提示(可选),不要放在 content 里面' }) emptyTip: EmptyTip = null!;
    @property({ tooltip: '关闭时销毁节点(预制体动态创建用 true); 场景里常驻的弹窗设为 false, 关闭只隐藏、可重复 show' })
    destroyOnClose = true;

    private _opts: ListPopupOptions = null!;
    private _items: BaseListItem[] = [];
    private _loading = false;
    private _hasMore = false;
    private _count = 0;

    onLoad() {
        // 清掉编辑器里摆的示例 item
        this.scrollView.content!.removeAllChildren();

        this.scrollView.node.on(ScrollView.EventType.SCROLL_TO_BOTTOM, this.onScrollToBottom, this);
        this.mask?.on(Node.EventType.TOUCH_END, this.close, this);
        this.btnClose?.on(Node.EventType.TOUCH_END, this.close, this);
    }

    onDestroy() {
        if (this.scrollView?.node?.isValid) this.scrollView.node.off(ScrollView.EventType.SCROLL_TO_BOTTOM, this.onScrollToBottom, this);
        // 节点销毁时子节点(mask / btnClose)可能已先被销毁, 先判断 isValid 再 off
        if (this.mask?.isValid) this.mask.off(Node.EventType.TOUCH_END, this.close, this);
        if (this.btnClose?.isValid) this.btnClose.off(Node.EventType.TOUCH_END, this.close, this);
    }

    /** 外部入口 */
    show<T = any>(opts: ListPopupOptions<T>) {
        this._opts = opts;
        this._hasMore = !!opts.onLoadMore;
        this._loading = false;
        if (this.titleLabel) this.titleLabel.string = opts.title;
        if (this.emptyTip && opts.emptyText) this.emptyTip.setMessage(opts.emptyText);
        if (opts.footer) {
            if (this.footerRoot) {
                // 销毁旧 footer, 避免重复 show 时越叠越多
                for (const c of [...this.footerRoot.children]) c.destroy();
                opts.footer.parent = this.footerRoot;
            } else {
                console.error('[ListPopup] 传了 footer 但没有设置 footerRoot');
            }
        }
        this.clear();
        this.appendItems(opts.items);
        this.node.active = true;
        this.updateEmpty();
        this.scheduleOnce(this.checkFill, 0);
    }

    close() {
        this._opts?.onClose?.();
        if (this.destroyOnClose) {
            this.node.destroy();
        } else {
            this.node.active = false;   // 常驻节点: 只隐藏, 下次 show 会重新填充
        }
    }

    clear() {
        this._items.forEach(i => i.isValid && i.onRecycle());
        this.scrollView.content!.removeAllChildren();
        this._items.length = 0;
        this._count = 0;
        this.scrollView.scrollToTop(0);
    }

    appendItems(list: any[]) {
        const content = this.scrollView.content!;
        for (const data of list) {
            const node = instantiate(this.itemPrefab);
            node.parent = content;

            // const item = node.components.find(c => c instanceof BaseListItem) as BaseListItem | undefined;
            const item = node.components.find(
                c => typeof (c as any).init === 'function' && typeof (c as any).updateContent === 'function'
            ) as BaseListItem | undefined;
            if (!item) {
                console.error('[ListPopup] item 预制体根节点没有挂继承 BaseListItem 的脚本');
                node.destroy();
                continue;
            }
            item.init(data, this._count++, (d, n, idx) => this._opts?.onItemClick?.(d, n, this, idx));
            this._items.push(item);
        }
        content.getComponent(Layout)?.updateLayout();
    }

    /** 所有 item */
    getItems(): BaseListItem[] {
        return this._items;
    }

    /** 按 data.id 获取 item,例如 getItem(id)?.refresh() */
    getItem<I extends BaseListItem = BaseListItem>(id: number | string): I | undefined {
        return this._items.find(i => (i.data as any)?.id === id) as I | undefined;
    }

    /** 按条件获取 item */
    findItem<I extends BaseListItem = BaseListItem>(predicate: (item: I) => boolean): I | undefined {
        return this._items.find(i => predicate(i as I)) as I | undefined;
    }

    private onScrollToBottom() {
        this.loadMore();
    }

    private async loadMore() {
        if (this._loading || !this._hasMore || !this._opts?.onLoadMore) return;
        this._loading = true;
        try {
            const list = await this._opts.onLoadMore();
            if (!this.isValid) return; // 加载期间弹窗已被关闭
            if (!list || list.length === 0) {
                this._hasMore = false;
            } else {
                this.appendItems(list);
                this.scheduleOnce(this.checkFill, 0);
            }
        } catch (e) {
            console.error('[ListPopup] loadMore failed', e);
        } finally {
            this._loading = false;
            this.updateEmpty();
        }
    }

    /** 没有 item、也没有更多数据、也不在加载中 → 显示空提示 */
    private updateEmpty() {
        if (!this.isValid || !this.emptyTip) return;
        this.emptyTip.node.active = this._items.length === 0 && !this._hasMore && !this._loading;
    }

    /** 内容不足一屏时无法滚动、也就触发不了加载更多,这里补一次 */
    private checkFill = () => {
        if (!this._hasMore || this._loading) return;
        const contentH = this.scrollView.content!.getComponent(UITransform)!.height;
        const viewH = this.scrollView.view!.height;
        if (contentH <= viewH) this.loadMore();
    };
}