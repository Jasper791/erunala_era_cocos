import { _decorator, Component, find, instantiate, Label, Layout, Node, NodePool, Prefab, ScrollView, SpriteFrame, UITransform } from 'cc';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { util } from '../../common/util/Util';
import BagServiceNet, { BagAssetType } from '../../serviceNet/BagServiceNet';
import type { BagAsset, BagPage } from '../../serviceNet/BagServiceNet';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';
import { ElveData, ElveItem } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { ElvesDetailScene } from './ElvesDetailScene';
import { cachedElvesIcon, loadElvesIcon, toElvesRaw, toElvesView } from './ElvesView';
const { ccclass, property } = _decorator;

/**
 * 阵营文案 → CategoryFilters.keys 里的 key。
 * 只要 category-filters 的 Keys 里有对应 key，就会按 Keys 的顺序分配 category 下标，
 * 所以图标顺序、Keys 顺序改了，这里不用动。
 */
const CAMP_TO_KEY: Record<string, string> = {
    '普通 ORDINARY': 'ordinary',
    '神圣 SACRED': 'sacred',
    '深渊 ABYSS': 'abyss',
    '机械 MACHINE': 'machine',
    '自然 NATURE': 'nature',
    '暗夜 DARK': 'dark',
};

const PAGE_SIZE = 40;
/** 详情里连续左右切换时，停下来才查 15-2 */
const DETAIL_DELAY = 150;

/** 列表里的一条：接口数据 + 卡片显示数据 + 项目内通用精灵数据 + 分类 */
export interface ElvesListEntry {
    asset: BagAsset;
    view: ElveData;
    raw: ElvesCreateData;
    category: number;
}

@ccclass('ElvesScene')
export class ElvesScene extends Component {
    @property({ type: CategoryFilters, tooltip: 'category-filters 节点（挂 CategoryFilters 脚本）' })
    categoryFilters: CategoryFilters | null = null;

    @property({ type: ScrollView, tooltip: '精灵列表 ScrollView (page/List)' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: 'EmptyTip 空状态节点' })
    emptyTip: Node | null = null;

    @property({ type: Prefab, tooltip: '精灵卡片预制体 ElveItem.prefab（挂 ElveItem）' })
    elfPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '精灵详情预制体 ElvesDetail.prefab（根节点挂 ElvesDetailScene）。不填则沿用跳转 ElvesDetail 场景' })
    detailPrefab: Prefab | null = null;

    @property({ type: ElvesDetailScene, tooltip: '（二选一）已经摆在场景里的 ElvesDetail 节点，填了就不再实例化 detailPrefab' })
    detail: ElvesDetailScene | null = null;

    @property({ type: Node, tooltip: '详情挂载的父节点，不填默认为本节点的父节点（Canvas）' })
    detailParent: Node | null = null;

    @property({ type: Label, tooltip: '可选：持有精灵总数' })
    countLabel: Label | null = null;

    private currentTab = 0;           // 0 = 全部，其余 = category-filters 的下标
    private allElves: ElvesListEntry[] = [];
    private items = new Map<string, ElveItem>();   // assetId → 正在显示的卡片
    private page = 0;                 // 已加载到第几页
    private hasMore = false;
    private loadingMore = false;
    private loadToken = 0;            // 重新加载或离开页面后，旧请求的结果作废
    private detailAssetId = '';       // 详情里当前查询的精灵
    private pool = new NodePool();
    private defaultIcon: SpriteFrame | null = null;

    protected onLoad() {
        // 场景里预放的详情节点，进场时先隐藏
        // if (this.detail) this.bindDetail(this.detail, false);

        // events 在构造时就创建好了，这里订阅不受组件 start 顺序影响
        this.categoryFilters?.events.on(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
        this.scrollView?.node.on(ScrollView.EventType.SCROLL_TO_BOTTOM, this.loadMore, this);
    }

    protected start() {
        this.currentTab = this.categoryFilters?.defaultIndex ?? 0;
        void this.reload();
    }

    protected onDestroy() {
        this.loadToken++;
        this.categoryFilters?.events?.off(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
        this.pool.clear();
    }

    // ================= 数据（15-1 分页） =================

    /** 重新拉第一页（挖矿、开盒后可调用） */
    public async reload() {
        const token = ++this.loadToken;
        this.page = 0;
        this.hasMore = false;
        this.loadingMore = false;
        try {
            const page = await LoadingManager.run(() => BagServiceNet.queryPage(BagAssetType.Elves, 1, PAGE_SIZE), '加载中');
            if (token !== this.loadToken) return;
            this.allElves = [];
            this.appendPage(page);
            this.refreshList();
            if (page.miningSynced === false) this.toast('矿池数据暂未同步，可能缺少挖矿中的精灵');
            this.fillViewport();
        } catch (e) {
            console.error('[ElvesScene] 查询精灵失败', e);
            if (token !== this.loadToken) return;
            this.refreshList();
            this.toast(`精灵加载失败：${this.messageOf(e)}`);
        }
    }

    /** 滚动到底部、详情切到末尾时加载下一页 */
    private async loadMore() {
        if (!this.hasMore || this.loadingMore) return;
        const token = this.loadToken;
        this.loadingMore = true;
        try {
            const page = await BagServiceNet.queryPage(BagAssetType.Elves, this.page + 1, PAGE_SIZE);
            if (token !== this.loadToken) return;
            this.renderEntries(this.appendPage(page));
            this.syncDetail();
        } catch (e) {
            console.error('[ElvesScene] 加载下一页失败', e);
            if (token === this.loadToken) this.toast(`加载更多失败：${this.messageOf(e)}`);
            return;
        } finally {
            if (token === this.loadToken) this.loadingMore = false;
        }
        this.fillViewport();
    }

    /** 一页不够撑满列表时无法滚动，自动继续加载 */
    private fillViewport() {
        const content = this.scrollView?.content;
        const contentUI = content?.getComponent(UITransform);
        const viewUI = content?.parent?.getComponent(UITransform);
        if (this.hasMore && contentUI && viewUI && contentUI.height <= viewUI.height) void this.loadMore();
    }

    /** 追加一页，返回新增的条目；翻页期间数据变动可能重复，按 assetId 去重 */
    private appendPage(page: BagPage): ElvesListEntry[] {
        this.page = page.current;
        this.hasMore = page.list.length > 0 && page.current * page.size < page.total;
        if (this.countLabel) this.countLabel.string = `共 ${page.total} 只`;
        const known = new Set(this.allElves.map(e => e.asset.assetId));
        const added = page.list.filter(vo => !known.has(vo.assetId)).map(vo => this.toEntry(vo));
        this.allElves = this.allElves.concat(added);
        return added;
    }

    private toEntry(asset: BagAsset): ElvesListEntry {
        const raw = toElvesRaw(asset);
        const camp: string = ElvesEnum[raw.id]?.camp || '';
        return { asset, raw, view: toElvesView(asset), category: this.campToCategory(camp) };
    }

    // ================= 分类 =================

    /** 阵营 → category 下标（= 该阵营 key 在 category-filters.keys 里的位置，0 为"全部"，找不到则只在"全部"里出现） */
    private campToCategory(camp: string): number {
        const key = CAMP_TO_KEY[camp];
        const keys = this.categoryFilters?.keys ?? [];
        const index = key ? keys.indexOf(key) : -1;
        return index > 0 ? index : 0;
    }

    /** category-filters 选中变化 */
    private onCategoryChange(index: number, _key: string) {
        this.switchTab(index);
    }

    public switchTab(index: number) {
        if (index === this.currentTab) return;
        this.currentTab = index;
        this.refreshList();
    }

    // ================= 渲染 =================

    private refreshList() {
        if (!this.scrollView || !this.elfPrefab) return;
        this.recycleAll(this.scrollView.content!);
        this.renderEntries(this.allElves);
        this.scrollView.scrollToTop(0);
    }

    /** 把条目追加到列表末尾（只显示当前分类的） */
    private renderEntries(entries: ElvesListEntry[]) {
        if (!this.scrollView || !this.elfPrefab) return;
        const content = this.scrollView.content!;
        entries.filter(e => this.currentTab === 0 || e.category === this.currentTab).forEach(entry => {
            const node = this.getItemNode();
            node.parent = content;
            const item = node.getComponent(ElveItem);
            if (!item) return;
            this.items.set(entry.asset.assetId, item);
            this.renderItem(item, entry);
        });

        const isEmpty = this.items.size === 0;
        if (this.emptyTip) this.emptyTip.active = isEmpty;
        this.scrollView.node.active = !isEmpty;
        content.getComponent(Layout)?.updateLayout();
    }

    private renderItem(item: ElveItem, entry: ElvesListEntry) {
        const view = entry.view;
        view.icon = cachedElvesIcon(entry.asset);
        // 复用节点时先还原默认头像，防止显示上一个精灵的头像
        if (!view.icon && item.petIcon) item.petIcon.spriteFrame = this.defaultIcon;
        item.init(view, () => this.onElfClick(entry));
        if (view.icon) return;

        loadElvesIcon(entry.asset).then(frame => {
            if (!frame) return;
            view.icon = frame;
            // 加载完时卡片还显示同一个精灵才赋值
            if (this.isValid && item.isValid && item.data === view && item.petIcon) item.petIcon.spriteFrame = frame;
        });
    }

    private getItemNode(): Node {
        if (this.pool.size() > 0) return this.pool.get()!;
        const node = instantiate(this.elfPrefab!);
        if (!this.defaultIcon) this.defaultIcon = node.getComponent(ElveItem)?.petIcon?.spriteFrame ?? null;
        return node;
    }

    private recycleAll(content: Node) {
        this.items.clear();
        for (let i = content.children.length - 1; i >= 0; i--) {
            const child = content.children[i];
            child.getComponent(ElveItem)?.onRecycle();
            this.pool.put(child);
        }
    }

    /** 当前页签下显示的列表（详情左右切换用） */
    private getCurrentList(): ElvesListEntry[] {
        return this.currentTab === 0
            ? this.allElves
            : this.allElves.filter(e => e.category === this.currentTab);
    }

    // ================= 详情（15-2） =================

    private onElfClick(entry: ElvesListEntry) {
        const detail = this.getDetail();
        if (!detail) return;
        this.detailAssetId = '';   // 每次打开都重新查详情
        const list = this.getCurrentList();
        const index = Math.max(0, list.indexOf(entry));
        detail.node.setSiblingIndex(detail.node.parent!.children.length - 1);
        detail.show(list, index);
    }

    /** 取详情组件，首次点击时才实例化预制体 */
    private getDetail(): ElvesDetailScene | null {
        if (this.detail && this.detail.isValid) return this.detail;

        // 没绑 detail 时，先在场景里找已经摆好的 ElvesDetail（取最外层那个，忽略多挂在子节点上的）
        const placed = this.findPlacedDetail();
        if (placed) {
            this.bindDetail(placed, false);
            return placed;
        }

        if (!this.detailPrefab) return null;

        const node = instantiate(this.detailPrefab);
        const comp = node.getComponent(ElvesDetailScene);
        if (!comp) {
            console.error('[ElvesScene] detailPrefab 根节点上没有 ElvesDetailScene 组件');
            node.destroy();
            return null;
        }
        node.parent = this.detailParent ?? this.node.parent ?? this.node;
        this.bindDetail(comp, true);
        return comp;
    }

    private findPlacedDetail(): ElvesDetailScene | null {
        const root = this.node.parent ?? this.node;
        const all = root.getComponentsInChildren(ElvesDetailScene);
        return all.find(c => {
            for (let p = c.node.parent; p; p = p.parent) if (p.getComponent(ElvesDetailScene)) return false;
            return true;
        }) ?? null;
    }

    private bindDetail(comp: ElvesDetailScene, visible: boolean) {
        this.detail = comp;
        comp.node.active = visible;
        comp.onElfChanged = (entry, index) => {
            void this.loadDetail(entry.raw.serverId!);
            if (index >= this.getCurrentList().length - 3) void this.loadMore();
        };
    }

    /** 先用列表数据显示，15-2 返回后刷新详情和对应卡片 */
    private async loadDetail(assetId: string) {
        if (this.detailAssetId === assetId) return;
        this.detailAssetId = assetId;
        await new Promise(resolve => setTimeout(resolve, DETAIL_DELAY));
        if (!this.isValid || this.detailAssetId !== assetId) return;
        try {
            const asset = await BagServiceNet.queryDetail(BagAssetType.Elves, assetId);
            if (!this.isValid) return;
            const entry = this.allElves.find(e => e.asset.assetId === assetId);
            if (!entry) return;
            Object.assign(entry, this.toEntry(asset));
            const item = this.items.get(assetId);
            if (item?.isValid) this.renderItem(item, entry);
            if (this.detail?.isValid && this.detail.current === entry) this.detail.refreshCurrent();
        } catch (e: any) {
            console.error('[ElvesScene] 查询精灵详情失败', e);
            if (!this.isValid || this.detailAssetId !== assetId) return;
            this.detailAssetId = '';
            if (!this.detail?.isValid || !this.detail.node.active) return;
            if (e?.code === 404) {
                this.toast('该精灵已不在背包中');
                this.detail.close();
                void this.reload();
            } else if (e?.code === 503) {
                this.toast('数据暂不可用，请稍后重试');
            } else {
                this.toast(`详情加载失败：${this.messageOf(e)}`);
            }
        }
    }

    /** 翻页后，如果详情开着，把更长的列表同步过去 */
    private syncDetail() {
        const detail = this.detail;
        if (!detail || !detail.isValid || !detail.node.active) return;
        const cur = detail.current;
        if (!cur) return;
        const list = this.getCurrentList();
        const index = list.findIndex(e => e.asset.assetId === cur.raw.serverId);
        if (index < 0) return;
        detail.updateList(list, index);
    }

    private messageOf(e: unknown): string {
        return e instanceof Error ? e.message : String(e);
    }

    private toast(msg: string) {
        if (this.isValid) util.message.showUpMessage(find('Canvas') ?? this.node, msg);
    }
}