import { _decorator, Component, find, instantiate, Label, Layout, Node, NodePool, Prefab, resources, ScrollView, SpriteFrame, UITransform } from 'cc';
import { getConfig } from '../../common/Config';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { util } from '../../common/util/Util';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';
import { ElveAttr, elveAttrImage, ElveData, ElveItem, ElveLevel } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { ElvesDetailScene } from './ElvesDetailScene';
import { isElvesBurned } from './ElvesContract';
import { elvesAttrOf, elvesStatusNameOf, elvesStatusOf } from './ElvesView';
import BagServiceNet, { BagAssetType } from '../../serviceNet/BagServiceNet';
const { ccclass, property } = _decorator;

/** 底部筛选：第一个是“全部”，后面依次为金木水火土 */
const FILTER_ATTRS = [ElveAttr.GOLD, ElveAttr.WOOD, ElveAttr.WATER, ElveAttr.FIRE, ElveAttr.EARTH];
const FILTER_KEYS = ['all', 'gold', 'wood', 'water', 'fire', 'earth'];
const FILTER_ALL_IMAGE = 'ui-resource/elves/icon-all';

const PAGE_SIZE = 40;
/** 详情里连续左右切换时，停下来才刷新 */
const DETAIL_DELAY = 150;

/** 星级 → 卡片等级（与 ElvesAllCharacterComponent 保持一致） */
function starToElveLevel(star: number): ElveLevel {
    if (star >= 10) return ElveLevel.SS;
    if (star >= 8) return ElveLevel.S_PLUS;
    if (star >= 5) return ElveLevel.S;
    if (star >= 3) return ElveLevel.A;
    return ElveLevel.B;
}

const iconCache = new Map<string, SpriteFrame>();

/** 列表里的一条：项目内通用精灵数据 + 卡片显示数据 + 分类 */
export interface ElvesListEntry {
    raw: ElvesCreateData;
    view: ElveData;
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

    private currentTab = 0;           // 0 = 全部，1~5 = 金木水火土
    private allElves: ElvesListEntry[] = [];
    private items = new Map<string, ElveItem>();   // entryKey → 正在显示的卡片
    private hasMore = false;
    private loadingMore = false;
    private loadToken = 0;            // 重新加载或离开页面后，旧请求的结果作废
    private detailAssetId = '';       // 详情里当前查询的精灵
    private pool = new NodePool();
    private defaultIcon: SpriteFrame | null = null;
    /** serverId → 状态文字（挖矿中/出战等），来自背包 15-1 接口 */
    private _statusMap = new Map<string, string>();

    protected onLoad() {
        // 场景里预放的详情节点，进场时先隐藏
        // if (this.detail) this.bindDetail(this.detail, false);

        void this.initFilters();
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
        this.hasMore = false;
        this.loadingMore = false;
        try {
            await LoadingManager.run(() => Promise.all([
                ElvesServiceNet.queryElvesAll(),
                this.loadElvesStatusMap(),
            ]), '加载中');
            if (token !== this.loadToken) return;
            const config = getConfig();
            this.allElves = config.userData.elves.filter(ec => !isElvesBurned(ec.serverId)).map(ec => this.toEntry(ec));
            if (this.countLabel) this.countLabel.string = `共 ${this.allElves.length} 只`;
            this.refreshList();
        } catch (e) {
            console.error('[ElvesScene] 查询精灵失败', e);
            if (token !== this.loadToken) return;
            this.refreshList();
            this.toast(`精灵加载失败：${this.messageOf(e)}`);
        }
    }

    /** 从背包 15-1 接口获取精灵状态（挖矿中/出战等），建立 serverId → statusText 映射 */
    private async loadElvesStatusMap() {
        this._statusMap.clear();
        try {
            const page = await BagServiceNet.queryPage(BagAssetType.Elves, 1, 100);
            for (const vo of page.list) {
                const status = elvesStatusOf(vo);
                if (status && status.code > 0) {
                    this._statusMap.set(String(vo.assetId), status.name);
                }
            }
        } catch (e) {
            console.warn('[ElvesScene] 加载精灵状态失败（不影响列表显示）:', e);
        }
    }

    /** 滚动到底部：queryElvesAll 一次性加载全部，无需翻页 */
    private async loadMore() {
        return;
    }

    /** 一页不够撑满列表时无法滚动，自动继续加载（一次性加载，无需处理） */
    private fillViewport() {
        return;
    }

    private toEntry(raw: ElvesCreateData): ElvesListEntry {
        const view = this.toElveData(raw);
        return { raw, view, category: this.attrToCategory(view.attr) };
    }

    /** ElvesCreateData → 卡片显示数据（与 ElvesAllCharacterComponent 一致） */
    private toElveData(raw: ElvesCreateData): ElveData {
        const mateData = ElvesEnum[raw.id];
        const fightUuids = new Set(getConfig().userData.elvesQueue.map(e => e.uuid));
        const extra = raw.extra as any;
        const serverId = String(raw.serverId ?? raw.id);
        // 优先用 3-1 接口的 extra.status，兜底用 15-1 接口的状态映射
        const statusText = elvesStatusNameOf(extra?.status) || this._statusMap.get(serverId) || '';
        return {
            id: Number(raw.id),
            name: extra?.name || mateData?.name || '精灵',
            level: starToElveLevel(raw.star || 1),
            attr: elvesAttrOf(extra?.attr),
            num: raw.lv,
            star: raw.star,
            isFight: !!raw.uuid && fightUuids.has(raw.uuid),
            statusText,
            sex: extra?.sex ?? 0,
            isShiny: extra?.isShiny === 1,
            isFirstEdition: extra?.isFirstEdition === 1,
            generation: extra?.generation ?? null,
        };
    }

    // ================= 分类 =================

    /** 用五行图标配置筛选条；它的列表项在 start 里生成，所以图标加载完再激活 */
    private async initFilters() {
        // 绑定的筛选条被隐藏时，改用页面上显示的那个
        if (!this.categoryFilters?.node.active) {
            this.categoryFilters = this.getComponentsInChildren(CategoryFilters).find(c => c.node.active) ?? this.categoryFilters;
        }
        const filters = this.categoryFilters;
        if (!filters) return;
        filters.node.active = false;
        const images = [FILTER_ALL_IMAGE, ...FILTER_ATTRS.map(elveAttrImage)];
        const icons = await Promise.all(images.map(path => this.loadFrame(path)));
        if (!this.isValid || !filters.isValid) return;
        filters.keys = FILTER_KEYS.slice();
        filters.icons = icons as SpriteFrame[];
        this.centerFilters(filters.node, icons.length);
        filters.node.active = true;
    }

    /** 筛选条的 Layout 从左边开始排，用左边距让图标整体居中 */
    private centerFilters(node: Node, count: number) {
        const layout = node.getComponent(Layout);
        const itemWidth = node.children[0]?.getComponent(UITransform)?.width ?? 0;
        if (!layout || !itemWidth) return;
        const used = itemWidth * count + layout.spacingX * (count - 1);
        layout.paddingLeft = Math.max(0, (node.getComponent(UITransform)!.width - used) / 2);
    }

    /** 加载失败返回 null，该项保留模板图标，不影响筛选 */
    private loadFrame(path: string): Promise<SpriteFrame | null> {
        return new Promise(resolve => {
            resources.load(`${path}/spriteFrame`, SpriteFrame, (err, frame) => {
                if (err) console.warn(`[ElvesScene] 筛选图标加载失败: ${path}`, err);
                resolve(err ? null : frame);
            });
        });
    }

    /** 五行 → 筛选下标；0 为“全部”，五行未同步的精灵只在“全部”里出现 */
    private attrToCategory(attr: ElveAttr | null): number {
        return attr === null ? 0 : FILTER_ATTRS.indexOf(attr) + 1;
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
            this.items.set(this.entryKey(entry), item);
            this.renderItem(item, entry);
        });

        const isEmpty = this.items.size === 0;
        if (this.emptyTip) this.emptyTip.active = isEmpty;
        this.scrollView.node.active = !isEmpty;
        content.getComponent(Layout)?.updateLayout();
    }

    private renderItem(item: ElveItem, entry: ElvesListEntry) {
        const view = entry.view;
        const key = entry.raw.id;
        view.icon = iconCache.get(key);
        // 复用节点时先还原默认头像，防止显示上一个精灵的头像
        if (!view.icon && item.petIcon) item.petIcon.spriteFrame = this.defaultIcon;
        item.init(view, () => this.onElfClick(entry));
        if (view.icon) return;

        resources.load(`elves-resource/${key}/avatar/spriteFrame`, SpriteFrame, (err, frame) => {
            if (err || !frame) return;
            iconCache.set(key, frame);
            // 加载完时卡片还显示同一个精灵才赋值
            if (this.isValid && item.isValid && item.data === view && item.petIcon) item.petIcon.spriteFrame = frame;
        });
    }

    /** 列表条目的唯一 key：优先 serverId，兜底 id */
    private entryKey(entry: ElvesListEntry): string {
        return entry.raw.serverId ?? entry.raw.id;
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
        comp.onClose = () => {
            if (!comp.dataChanged) return;
            comp.dataChanged = false;
            void this.reload();
        };
        comp.onElfChanged = (entry, index) => {
            void this.loadDetail(entry.raw.serverId!);
            if (index >= this.getCurrentList().length - 3) void this.loadMore();
        };
    }

    /** 详情左右切换时，从本地已有数据刷新对应卡片（queryElvesAll 已加载全部） */
    private async loadDetail(assetId: string) {
        if (this.detailAssetId === assetId) return;
        this.detailAssetId = assetId;
        await new Promise(resolve => setTimeout(resolve, DETAIL_DELAY));
        if (!this.isValid || this.detailAssetId !== assetId) return;
        const entry = this.allElves.find(e => (e.raw.serverId ?? e.raw.id) === assetId);
        if (!entry) return;
        // 从 config 最新数据重建显示
        Object.assign(entry, this.toEntry(entry.raw));
        const item = this.items.get(assetId);
        if (item?.isValid) this.renderItem(item, entry);
        if (this.detail?.isValid && this.detail.current === entry) this.detail.refreshCurrent();
    }

    /** 详情开着时同步列表（一次性加载，基本不会触发） */
    private syncDetail() {
        const detail = this.detail;
        if (!detail || !detail.isValid || !detail.node.active) return;
        const cur = detail.current;
        if (!cur) return;
        const list = this.getCurrentList();
        const index = list.findIndex(e => (e.raw.serverId ?? e.raw.id) === (cur.raw.serverId ?? cur.raw.id));
        if (index < 0) return;
        detail.updateList(list, index);
    }

    private messageOf(e: unknown): string {
        return e instanceof Error ? e.message : String(e);
    }

    private toast(msg: string) {
        ToastManager.show(msg);
    }
}