import { _decorator, Component, instantiate, Node, NodePool, Prefab, ScrollView, SpriteFrame, Vec2 } from 'cc';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { getConfig } from '../../common/Config';
import { util } from '../../common/util/Util';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
import { SceneNavigator } from '../common/SceneNavigator';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';
import { ElveAttr, ElveData, ElveItem, ElveLevel } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import { ElvesDetailScene } from './ElvesDetailScene';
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

/** 星级 → 卡片等级（决定背景 / 星星 / 稀有度图标） */
function starToElveLevel(star: number): ElveLevel {
    if (star >= 10) return ElveLevel.SS;
    if (star >= 8) return ElveLevel.S_PLUS;
    if (star >= 5) return ElveLevel.S;
    if (star >= 3) return ElveLevel.A;
    return ElveLevel.B;
}

/** 服务端 attr → 卡片属性图标 */
function mapElveAttr(raw: any): ElveAttr {
    if (raw == null || raw === '') return ElveAttr.FIRE;
    const s = String(raw).toLowerCase();
    if (s.includes('water') || s.includes('水') || s === '2') return ElveAttr.WATER;
    if (s.includes('grass') || s.includes('草') || s.includes('plant') || s === '3') return ElveAttr.GRASS;
    if (s.includes('electric') || s.includes('电') || s.includes('thunder') || s === '4') return ElveAttr.ELECTRIC;
    if (s.includes('ice') || s.includes('冰') || s === '5') return ElveAttr.ICE;
    return ElveAttr.FIRE;
}

/** 列表里的一条：卡片显示数据 + 原始精灵数据 + 分类 */
export interface ElvesListEntry {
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

    /** 头像缓存：跨场景复用，避免每次进来都重新加载 */
    private static iconCache = new Map<string, SpriteFrame | null>();

    private currentTab = -1;          // 0 = 全部，其余 = category-filters 的下标
    private allElves: ElvesListEntry[] = [];
    private lastSignature = '';       // 上次渲染的数据签名，数据没变就不重刷
    private pool = new NodePool();
    private defaultIcon: SpriteFrame | null = null;

    protected onLoad() {
        // 场景里预放的详情节点，进场时先隐藏
        // if (this.detail) this.bindDetail(this.detail, false);

        // events 在构造时就创建好了，这里订阅不受组件 start 顺序影响
        this.categoryFilters?.events.on(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
    }

    protected async start() {
        // 初始 tab 取 category-filters 的默认选中项
        this.currentTab = this.categoryFilters?.defaultIndex ?? 0;

        // 1. 先用缓存渲染（config.userData.elves，持久化在 localStorage），进来就不是空的
        const cached = this.buildList();
        if (cached.length > 0) this.setElves(cached);

        // 2. 再请求服务端；成功后 ElvesServiceNet.applyElvesPage 会写回 userData 并 stockConfig() 更新缓存
        const ok = await ElvesServiceNet.queryElvesAll();
        if (!this.isValid) return;
        if (!ok) console.warn('[ElvesScene] 查询精灵失败，继续显示缓存数据');

        // 3. 用最新数据刷新（数据没变则跳过，不闪烁、不跳回顶部）
        this.setElves(this.buildList(), cached.length > 0);
    }

    protected onDestroy() {
        this.categoryFilters?.events?.off(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
        this.pool.clear();
    }

    /** 从 config.userData（缓存 / 最新请求结果）组装列表数据 */
    private buildList(): ElvesListEntry[] {
        const cfg = getConfig();
        // 出战队列里的 uuid 是重新生成的，用 serverId 判断是否出战
        const fightIds = new Set(cfg.userData.elvesQueue.map(e => e.serverId).filter(Boolean));
        return [...cfg.userData.elves].map(e => {
            const mate = ElvesEnum[e.id] || {};
            const camp: string = (mate as any).camp || '';
            const view: ElveData = {
                id: Number(e.id) || 0,
                name: (e.extra as any)?.name || (mate as any).name || `精灵${e.id}`,
                level: starToElveLevel(e.star || 1),
                attr: mapElveAttr((e.extra as any)?.attr),
                num: e.lv || 1,
                isFight: !!e.serverId && fightIds.has(e.serverId),
            };
            return { view, raw: e, category: this.campToCategory(camp) };
        });
    }

    /** 阵营 → category 下标（= 该阵营 key 在 category-filters.keys 里的位置，0 为"全部"，找不到则只在"全部"里出现） */
    private campToCategory(camp: string): number {
        const key = CAMP_TO_KEY[camp];
        const keys = this.categoryFilters?.keys ?? [];
        const index = key ? keys.indexOf(key) : -1;
        return index > 0 ? index : 0;
    }

    /**
     * 设置列表数据
     * @param keepScroll 刷新时保持滚动位置（后台数据回来时用）
     */
    public setElves(list: ElvesListEntry[], keepScroll = false) {
        const signature = JSON.stringify(list.map(e => {
            const { icon, ...v } = e.view;
            return [e.raw.serverId, v, e.category];
        }));
        if (signature === this.lastSignature) return;
        this.lastSignature = signature;
        this.allElves = list;
        if (this.currentTab >= 0) this.refreshList(keepScroll);
        this.syncDetail();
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

    private refreshList(keepScroll = false) {
        if (!this.scrollView || !this.elfPrefab) return;
        const content = this.scrollView.content!;
        const offset = keepScroll ? this.scrollView.getScrollOffset() : null;

        this.recycleAll(content);

        const list = this.currentTab === 0
            ? this.allElves
            : this.allElves.filter(e => e.category === this.currentTab);

        const isEmpty = list.length === 0;
        if (this.emptyTip) this.emptyTip.active = isEmpty;
        this.scrollView.node.active = !isEmpty;
        if (isEmpty) return;

        list.forEach(entry => {
            const node = this.getItemNode();
            node.parent = content;
            const item = node.getComponent(ElveItem);
            if (!item) return;

            const iconKey = String(entry.raw.id);
            const cachedIcon = ElvesScene.iconCache.get(iconKey);
            entry.view.icon = cachedIcon ?? undefined;
            // 复用节点时先还原默认头像，防止显示上一个精灵的头像
            if (!cachedIcon && item.petIcon) item.petIcon.spriteFrame = this.defaultIcon;

            item.init(entry.view, () => this.onElfClick(entry));

            if (cachedIcon === undefined) this.loadIcon(iconKey, item, entry.view);
        });

        if (offset) this.scrollView.scrollToOffset(new Vec2(Math.abs(offset.x), Math.abs(offset.y)), 0);
        else this.scrollView.scrollToTop(0);
    }

    /** 异步加载头像并缓存，加载完时 item 还显示同一个精灵才赋值 */
    private async loadIcon(key: string, item: ElveItem, view: ElveData) {
        let frame: SpriteFrame | null = null;
        try {
            frame = await util.resource.loadResource<SpriteFrame>(`elves-resource/${key}/avatar/spriteFrame`, SpriteFrame);
        } catch (e) { }
        ElvesScene.iconCache.set(key, frame ?? null);
        if (!frame || !this.isValid || !item.isValid || item.data !== view) return;
        view.icon = frame;
        if (item.petIcon) item.petIcon.spriteFrame = frame;
    }

    private getItemNode(): Node {
        if (this.pool.size() > 0) return this.pool.get()!;
        const node = instantiate(this.elfPrefab!);
        if (!this.defaultIcon) this.defaultIcon = node.getComponent(ElveItem)?.petIcon?.spriteFrame ?? null;
        return node;
    }

    private recycleAll(content: Node) {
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

    private onElfClick(entry: ElvesListEntry) {
        console.log('[ElvesScene] 点击精灵:', entry.raw);
        const detail = this.getDetail();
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
        comp.onClose = () => this.onDetailClose();
    }

    /** 详情关闭：滚动位置不动，刷新一下卡片状态 */
    private onDetailClose() {
        // 预留：比如在详情里改了出战/升级后需要刷新列表，可在这里 this.setElves(this.buildList(), true)
    }

    /** 列表数据更新时，如果详情开着，把新数据同步过去（按 serverId/uuid 找回当前精灵） */
    private syncDetail() {
        const detail = this.detail;
        if (!detail || !detail.isValid || !detail.node.active) return;
        const cur = detail.current;
        if (!cur) return;
        const list = this.getCurrentList();
        const key = (e: { raw: ElvesCreateData }) => e.raw.serverId ?? e.raw.uuid ?? e.raw.id;
        const index = list.findIndex(e => key(e) === key(cur));
        if (index < 0) return;
        detail.updateList(list, index);
    }
}
