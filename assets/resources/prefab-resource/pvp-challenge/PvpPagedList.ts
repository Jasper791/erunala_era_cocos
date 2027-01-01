import { _decorator, Component, instantiate, js, Layout, Node, Prefab, ScrollView, UITransform } from 'cc';
import { EmptyTip } from '../empty-tip/EmptyTip';
import { LoadingManager } from '../loading/LoadingManager';
import type { BaseListItem } from '../popup-summary/list-pupop/BaseListItem';
import { ToastManager } from '../toast/ToastManager';
import { checkBindings } from '../wallet/WalletUtil';

const { ccclass, property } = _decorator;

/** 列表项间距，content 的 Layout 里填了 Spacing Y 时以编辑器为准 */
const ITEM_GAP = 20;

/** 一页数据 */
export interface PagedData<T> {
    /** 总条数，用来判断还有没有下一页 */
    total: number;
    list: T[];
    /** 可挑战的数量，只有挑战池有 */
    challengeable?: number;
}

/**
 * PVP 分页列表的公共部分：加载、翻页、去重、空提示。挑战池、挑战记录都继承它，使用时：
 *
 *   list.loader = pageNum => 查接口(pageNum);   // pageNum 从 1 开始，返回 { total, list }
 *   await list.reload();                        // 刷新也调它
 */
@ccclass('PvpPagedList')
export abstract class PvpPagedList<T extends { id: number | string }, I extends BaseListItem<T>> extends Component {

    @property({ type: ScrollView, tooltip: '列表，拖 PageBody' })
    scrollView: ScrollView | null = null;

    @property({ type: Prefab, tooltip: '列表项预制体' })
    itemPrefab: Prefab | null = null;

    @property({ type: EmptyTip, tooltip: '可选：没有数据时的提示，拖 EmptyTip 预制体实例' })
    emptyTip: EmptyTip | null = null;

    /** 数据来源，由打开页面的地方设置 */
    loader: ((pageNum: number) => Promise<PagedData<T>>) | null = null;

    /** 列表项脚本 */
    protected abstract readonly itemType: new () => I;
    protected abstract readonly emptyText: string;

    private _items: I[] = [];
    /** 已显示的编号，翻页期间数据变动时去重 */
    private _shown = new Set<string>();
    private _page = 0;
    private _hasMore = false;
    private _loadingMore = false;
    /** 重新加载后，之前还没返回的请求作废 */
    private _token = 0;

    protected onLoad() {
        checkBindings(js.getClassName(this), this.requiredBindings());
        this.scrollView?.node.on(ScrollView.EventType.SCROLL_TO_BOTTOM, this.loadMore, this);
        if (!this._page) this.clear();
    }

    /** 必须绑定的属性，漏绑时在控制台提示 */
    protected requiredBindings(): Record<string, unknown> {
        return { scrollView: this.scrollView, itemPrefab: this.itemPrefab };
    }

    /** 列表项创建后调用一次，用来设置回调 */
    protected onItemCreated(_item: I) { }

    /** 每加载一页后调用，用来显示总数等 */
    protected onPageLoaded(_data: PagedData<T>) { }

    /** 从第一页重新加载；失败时保留原来的列表 */
    async reload(): Promise<void> {
        if (!this.loader) {
            console.error(`[${js.getClassName(this)}] 请先设置 loader`);
            return;
        }
        const token = ++this._token;
        this._loadingMore = false;
        try {
            const data = await LoadingManager.run(() => this.loader!(1), '加载中');
            if (!this.isValid || token !== this._token) return;
            this.clear();
            this.append(data, 1);
            this.scrollView?.scrollToTop(0);
        } catch (e) {
            this.showError(e, token);
            return;
        }
        this.fillViewport();
    }

    // ================= 分页 =================

    private async loadMore() {
        if (!this.loader || !this._hasMore || this._loadingMore) return;
        const token = this._token;
        this._loadingMore = true;
        try {
            const pageNum = this._page + 1;
            const data = await this.loader(pageNum);
            if (!this.isValid || token !== this._token) return;
            this.append(data, pageNum);
        } catch (e) {
            this.showError(e, token);
            return;
        } finally {
            if (token === this._token) this._loadingMore = false;
        }
        this.fillViewport();
    }

    /** 一页不够撑满屏幕时没法滑动，自动接着加载 */
    private fillViewport() {
        const content = this.scrollView?.content?.getComponent(UITransform);
        const view = this.scrollView?.content?.parent?.getComponent(UITransform);
        if (this._hasMore && content && view && content.height <= view.height) void this.loadMore();
    }

    private showError(e: unknown, token: number) {
        console.error('[PvpPagedList] 加载失败', e);
        if (!this.isValid || token !== this._token) return;
        ToastManager.show(`加载失败：${e instanceof Error ? e.message : e}`);
    }

    // ================= 显示 =================

    private clear() {
        this._shown.clear();
        this._page = 0;
        this._hasMore = false;
        this.scrollView?.content?.children.forEach(child => { child.active = false; });
        if (this.emptyTip) this.emptyTip.node.active = false;
    }

    private append(data: PagedData<T>, pageNum: number) {
        this._page = pageNum;
        this.onPageLoaded(data);

        const content = this.scrollView?.content;
        if (!content || !this.itemPrefab) return;
        for (const item of data.list) {
            const key = String(item.id);
            if (this._shown.has(key)) continue;
            const card = this._items[this._shown.size] ?? this.createItem(content);
            if (!card) return;
            this._shown.add(key);
            card.node.active = true;
            card.refresh(item);
        }
        this._hasMore = data.list.length > 0 && this._shown.size < data.total;

        const layout = content.getComponent(Layout);
        if (layout) {
            layout.spacingY = layout.spacingY || ITEM_GAP;
            layout.updateLayout();
        }
        if (this.emptyTip) {
            this.emptyTip.setMessage(this.emptyText);
            this.emptyTip.node.active = this._shown.size === 0;
        }
    }

    private createItem(content: Node): I | null {
        const node = instantiate(this.itemPrefab!);
        const item = node.getComponent(this.itemType) as I | null;
        if (!item) {
            console.error(`[PvpPagedList] itemPrefab 根节点缺少 ${js.getClassName(this.itemType)} 组件`);
            node.destroy();
            return null;
        }
        this.onItemCreated(item);
        content.addChild(node);
        this._items.push(item);
        return item;
    }
}
