import { _decorator, Component, Node, Prefab, SpriteFrame, instantiate, EventTouch, resources, find, ScrollView, Layout, Size } from 'cc';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';
import { ElveItem, ElveData, ElveLevel } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { getConfig } from '../../common/Config';
import { util } from '../../common/util/Util';
import ElvesServiceNet, { ElvesUseScene } from '../../serviceNet/ElvesServiceNet';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { MergeSuccess } from '../../resources/prefab-resource/merge-success/MergeSuccess';
import { elvesStatusOf } from '../elves/ElvesView';
import ElvesContract, { isElvesBurned } from '../elves/ElvesContract';
import BagServiceNet, { BagAssetType } from '../../serviceNet/BagServiceNet';
const { ccclass, property } = _decorator;

const STATUS_PAGE_SIZE = 100;

/** 阵营文案 → CategoryFilters.keys 里的 key（与 ElvesScene 保持一致） */
const CAMP_TO_KEY: Record<string, string> = {
    '普通 ORDINARY': 'ordinary',
    '神圣 SACRED': 'sacred',
    '深渊 ABYSS': 'abyss',
    '机械 MACHINE': 'machine',
    '自然 NATURE': 'nature',
    '暗夜 DARK': 'dark',
};

/** 列表数据 = 原始精灵数据 + 卡片显示数据 + 分类 key */
interface MergeElfEntry {
    raw: ElvesCreateData;
    view: ElveData;
    category: string;
    elfType: number;
}

/** 星级 → 卡片等级（与 ElvesScene 保持一致） */
function starToElveLevel(star: number): ElveLevel {
    if (star >= 10) return ElveLevel.SS;
    if (star >= 8) return ElveLevel.S_PLUS;
    if (star >= 5) return ElveLevel.S;
    if (star >= 3) return ElveLevel.A;
    return ElveLevel.B;
}

const iconCache = new Map<string, SpriteFrame>();

@ccclass('MergeScene')
export class MergeScene extends Component {
    // ---------- 底部：分类 + 列表 ----------
    @property({ type: CategoryFilters, tooltip: '底部分类筛选 (category-filters)' })
    categoryFilters: CategoryFilters = null!;

    @property({ type: Prefab, tooltip: 'ElveItem 精灵卡片预制体（挂 ElveItem 组件）' })
    elfItemPrefab: Prefab = null!;

    @property({ type: Node, tooltip: '列表容器 (PageBody/view/content，建议加 Grid Layout)' })
    listContent: Node = null!;

    // ---------- 顶部：seat-section ----------
    @property({ type: [Node], tooltip: '座位节点：seat-item-1、seat-item-2 ...（数量即最大可选数）' })
    seatNodes: Node[] = [];

    @property({ type: Node, tooltip: 'seat-section/tips 提示节点（没有选中任何精灵时显示）' })
    tipsNode: Node | null = null;

    @property({ type: Node, tooltip: 'seat-section/cancel-btn 取消按钮（清空所有座位）' })
    cancelButton: Node | null = null;

    @property({ tooltip: '座位里"空位加号"子节点的名字' })
    addNodeName = 'add';

    @property({ tooltip: '座位里"红色叉(移除)"子节点的名字' })
    removeNodeName = 'remove-btn';

    @property({ tooltip: '座位里精灵卡片的缩放' })
    seatItemScale = 1;

    @property({ tooltip: '没有选中时隐藏取消按钮' })
    hideCancelWhenEmpty = true;

    // ---------- 其它 ----------
    @property({ type: Node, tooltip: '融合按钮 (Footer 里，可选)' })
    mergeButton: Node | null = null;

    @property({ tooltip: '至少选中多少个才能融合' })
    minMergeCount = 2;

    private _allData: MergeElfEntry[] = [];
    private _filterKey = 'all';
    private _selectedIds: (number | string)[] = [];   // 按选择顺序，下标即座位号
    private _itemPool: ElveItem[] = [];
    private _seatItems: (ElveItem | null)[] = [];
    private _rendering = false;                        // 刷新列表时屏蔽勾选回调
    private _loadToken = 0;
    private _defaultIcon: SpriteFrame | null = null;
    /** serverId → 状态文字（挖矿中/出战等），来自背包 15-1 接口 */
    private _statusMap = new Map<string, string>();
    /** 可融合（闲置）的精灵编号，来自 3-5 融合场景；null 表示没查到，此时都不能选 */
    private _idleIds: Set<string> | null = null;

    get maxSelect() { return this.seatNodes.length; }

    protected async start() {
        this._seatItems = this.seatNodes.map(() => null);

        this.categoryFilters?.events.on(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
        this.mergeButton?.on(Node.EventType.TOUCH_END, this.onMergeClick, this);
        this.cancelButton?.on(Node.EventType.TOUCH_END, this.onCancelClick, this);
        this.seatNodes.forEach((seat, i) => {
            seat.getChildByName(this.removeNodeName)?.on(Node.EventType.TOUCH_END, () => this.removeSeat(i), this);
        });

        this._filterKey = this.categoryFilters?.currentKey || 'all';

        // 自动兜底：编辑器没拖绑时，自动定位列表容器 + 动态加载 ElveItem 预制体
        await this.autoBindDependencies();

        await this.reloadElves();
        this.refreshList();
        this.refreshSeats();
    }

    /** 编辑器未手动绑定 listContent / elfItemPrefab 时，自动查找并动态加载 */
    private async autoBindDependencies() {
        // 1) 列表容器：优先编辑器绑定，否则在场景里找 ScrollView.content
        if (!this.listContent) {
            this.listContent = this.findListContent();
            if (this.listContent) {
                console.log('[Merge] 自动绑定 listContent OK:', this.listContent.name,
                    'parent=', this.listContent.parent?.name);
            } else {
                console.error('[Merge] 未找到列表容器（ScrollView/content），列表无法渲染');
                this.toast('列表容器未找到，无法渲染精灵');
            }
        }

        // 2) ElveItem 预制体：优先编辑器绑定，否则动态加载
        if (!this.elfItemPrefab) {
            try {
                this.elfItemPrefab = await util.resource.loadResource(
                    'prefab-resource/elves/elves-item/ElveItem', Prefab);
                if (this.elfItemPrefab) {
                    console.log('[Merge] 动态加载 ElveItem 预制体 OK');
                } else {
                    console.error('[Merge] 动态加载 ElveItem 预制体失败（返回 null）');
                    this.toast('精灵卡片预制体加载失败');
                }
            } catch (e) {
                console.error('[Merge] 动态加载 ElveItem 预制体异常:', e);
                this.toast('精灵卡片预制体加载异常');
            }
        }
    }

    /** 在场景中递归查找列表容器：优先找 ScrollView 组件的 content，其次名为 content 的节点 */
    private findListContent(): Node | null {
        // 常见路径优先尝试
        const candidates = [
            find('Canvas/ScrollView/content'),
            find('Canvas/list/ScrollView/content'),
            find('Canvas/merge-list/ScrollView/content'),
        ];
        for (const c of candidates) if (c) return c;

        // 递归找任意 ScrollView 组件，取其 content
        const root = find('Canvas') ?? this.node;
        const sv = this._findScrollView(root);
        if (sv?.content) return sv.content;

        // 再兜底：找名为 content 的后代节点
        return this._findByName(root, 'content');
    }

    private _findScrollView(root: Node): ScrollView | null {
        if (!root?.isValid) return null;
        const sv = root.getComponent(ScrollView);
        if (sv) return sv;
        for (const child of root.children) {
            const r = this._findScrollView(child);
            if (r) return r;
        }
        return null;
    }

    private _findByName(root: Node, name: string): Node | null {
        if (!root?.isValid) return null;
        if (root.name === name) return root;
        for (const child of root.children) {
            const r = this._findByName(child, name);
            if (r) return r;
        }
        return null;
    }

    protected onDestroy() {
        this._loadToken++;
        this.categoryFilters?.events?.off(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
        if (this.mergeButton?.isValid) {
            this.mergeButton.off(Node.EventType.TOUCH_END, this.onMergeClick, this);
        }
        if (this.cancelButton?.isValid) {
            this.cancelButton.off(Node.EventType.TOUCH_END, this.onCancelClick, this);
        }
    }

    // ---------------- 数据加载 ----------------

    private async reloadElves() {
        const token = ++this._loadToken;
        try {
            await LoadingManager.run(() => Promise.all([
                ElvesServiceNet.queryElvesAll(),
                this.loadElvesStatusMap(),
                this.loadIdleIds(),
            ]), '加载中');
            if (token !== this._loadToken) return;
            const config = getConfig();
            this._allData = (config.userData.elves || []).filter(raw => !isElvesBurned(raw.serverId)).map(raw => this.toEntry(raw));
            console.log(`[Merge] 精灵加载完成：共 ${this._allData.length} 只`);
        } catch (e) {
            console.error('[Merge] 加载精灵失败', e);
            this._allData = [];
            this.toast('精灵加载失败');
        }
    }

    /** 从背包 15-1 接口获取精灵状态（挖矿中/出战等），建立 serverId → statusText 映射 */
    private async loadElvesStatusMap() {
        this._statusMap.clear();
        try {
            for (let page = 1, more = true; more; page++) {
                const result = await BagServiceNet.queryPage(BagAssetType.Elves, page, STATUS_PAGE_SIZE);
                for (const vo of result.list) {
                    const status = elvesStatusOf(vo);
                    if (status && status.code > 0) {
                        this._statusMap.set(String(vo.assetId), status.name);
                    }
                }
                more = result.list.length > 0 && page * result.size < result.total;
            }
        } catch (e) {
            console.warn('[Merge] 加载精灵状态失败（不影响列表显示）:', e);
        }
    }

    /** 查询可融合的精灵：服务端已排除挖矿、挂单、繁殖、出战等占用中的 */
    private async loadIdleIds() {
        this._idleIds = null;
        try {
            const ids = new Set<string>();
            for (let page = 1, more = true; more; page++) {
                const result = await ElvesServiceNet.queryElvesByScene(ElvesUseScene.Merge, page, STATUS_PAGE_SIZE);
                result.list.forEach(vo => ids.add(vo.assetId));
                more = result.list.length > 0 && page * result.size < result.total;
            }
            this._idleIds = ids;
        } catch (e) {
            console.warn('[Merge] 查询可融合精灵失败:', e);
        }
    }

    /** 不能选的原因，可以选时返回空串 */
    private blockReason(id: number | string): string {
        if (!this._idleIds) return '精灵状态暂时无法确认，请重新进入页面再试';
        if (this._idleIds.has(String(id))) return '';
        const status = this._statusMap.get(String(id));
        return status ? `该精灵${status}，只有闲置的精灵才能融合` : '该精灵不是闲置状态，不能融合';
    }

    /** ElvesCreateData → 列表条目（含卡片显示数据 + 分类） */
    private toEntry(raw: ElvesCreateData): MergeElfEntry {
        const mateData = ElvesEnum[raw.id];
        const fightUuids = new Set(getConfig().userData.elvesQueue.map(e => e.uuid));
        const extra = raw.extra as any;

        const serverId = String(raw.serverId ?? raw.uuid ?? Number(raw.id));
        const statusText = this._statusMap.get(serverId) ?? '';
        const view: ElveData = {
            id: raw.serverId ?? raw.uuid ?? Number(raw.id),
            name: extra?.name || mateData?.name || '精灵',
            level: starToElveLevel(raw.star || 1),
            attr: extra?.attr != null ? extra.attr : null,
            num: raw.lv || 1,
            star: raw.star || 1,
            isFight: !!raw.uuid && fightUuids.has(raw.uuid),
            statusText,
            sex: extra?.sex ?? 0,
            isShiny: extra?.isShiny === 1,
            isFirstEdition: extra?.isFirstEdition === 1,
            generation: extra?.generation ?? null,
        };

        const camp: string = mateData?.camp || '';
        const category = CAMP_TO_KEY[camp] || 'all';
        const elfType = Number((raw as any).elvesType ?? raw.id) || 1;
        return { raw, view, category, elfType };
    }

    // ---------------- 列表过滤 ----------------

    private onCategoryChange(_index: number, key: string) {
        this._filterKey = key;
        this.refreshList();
    }

    private getFilteredData(): MergeElfEntry[] {
        if (this._filterKey === 'all') return this._allData;
        return this._allData.filter(d => d.category === this._filterKey);
    }

    /** 复用 item 刷新列表 */
    private refreshList() {
        if (!this.listContent || !this.elfItemPrefab) return;
        this.ensureGridLayout();
        const data = this.getFilteredData();

        this._rendering = true;
        data.forEach((entry, i) => {
            const item = this.getListItem(i);
            item.node.active = true;
            this.renderItem(item, entry);
            // 已选中的高亮
            item.setSelected(this._selectedIds.includes(entry.view.id));
        });
        for (let i = data.length; i < this._itemPool.length; i++) {
            this._itemPool[i].node.active = false;
        }
        this._rendering = false;
        this.listContent.getComponent(Layout)?.updateLayout();
    }

    /** 列表容器若无 Layout 组件，补一个 Grid 布局（避免卡片堆叠）；已有则不覆盖 */
    private ensureGridLayout() {
        if (!this.listContent || this.listContent.getComponent(Layout)) return;
        const layout = this.listContent.addComponent(Layout);
        layout.type = Layout.Type.GRID;
        layout.resizeMode = Layout.ResizeMode.CONTAINER;
        layout.cellSize = new Size(150, 150);
        layout.spacingX = 20;
        layout.spacingY = 20;
        layout.paddingTop = 15;
        layout.paddingBottom = 15;
        layout.paddingLeft = 15;
        layout.paddingRight = 15;
        layout.startAxis = Layout.AxisDirection.HORIZONTAL;
    }

    private getListItem(index: number): ElveItem {
        while (this._itemPool.length <= index) {
            const node = instantiate(this.elfItemPrefab);
            node.parent = this.listContent;
            const item = node.getComponent(ElveItem)!;
            if (!this._defaultIcon) {
                this._defaultIcon = item.petIcon?.spriteFrame ?? null;
            }
            item.node.on(Node.EventType.TOUCH_END, () => this.onItemClick(item), this);
            this._itemPool.push(item);
        }
        return this._itemPool[index];
    }

    /** 渲染精灵卡片：头像 + 数据 */
    private renderItem(item: ElveItem, entry: MergeElfEntry) {
        const view = entry.view;
        const key = entry.elfType;
        view.icon = iconCache.get(key);
        if (!view.icon && item.petIcon) item.petIcon.spriteFrame = this._defaultIcon;
        item.init(view);
        if (view.icon) return;

        resources.load(`elves-resource/${key}/avatar/spriteFrame`, SpriteFrame, (err, frame) => {
            if (err || !frame) return;
            iconCache.set(key, frame);
            view.icon = frame;
            if (this.isValid && item.isValid && item.data === view && item.petIcon) {
                item.petIcon.spriteFrame = frame;
            }
        });
    }

    // ---------------- 选中 / 座位 ----------------

    /** 列表中点击精灵：切换选中状态 */
    private onItemClick(item: ElveItem) {
        if (this._rendering || !item.data) return;
        const id = item.data.id;
        const idx = this._selectedIds.indexOf(id);

        if (idx >= 0) {
            // 已选中 → 取消
            this._selectedIds.splice(idx, 1);
            item.setSelected(false);
        } else {
            // 未选中 → 选中
            const reason = this.blockReason(id);
            if (reason) {
                this.toast(reason);
                return;
            }
            if (this._selectedIds.length >= this.maxSelect) {
                this.toast(`座位已满（最多 ${this.maxSelect} 个）`);
                return;
            }
            // 融合限制：两个座位必须是同一种精灵类型
            const current = this._allData.find(d => d.view.id === id);
            if (this._selectedIds.length > 0) {
                const first = this._allData.find(d => this._selectedIds.includes(d.view.id));
                if (current && first && current.elfType !== first.elfType) {
                    this.toast('只能选择相同类型的精灵进行融合');
                    return;
                }
            }
            this._selectedIds.push(id);
            item.setSelected(true);
        }
        this.refreshSeats();
    }

    /** 点击座位上的红叉：移除该座位的精灵（后面的座位自动前移） */
    private removeSeat(seatIndex: number) {
        if (seatIndex >= this._selectedIds.length) return;
        this._selectedIds.splice(seatIndex, 1);
        this.refreshSeats();
        this.refreshList();   // 同步取消列表里的高亮
    }

    /** cancel-btn：清空全部座位 */
    private onCancelClick(_e: EventTouch) {
        if (this._selectedIds.length === 0) return;
        this._selectedIds = [];
        this.refreshSeats();
        this.refreshList();
    }

    /** 刷新顶部 seat-section */
    private refreshSeats() {
        this.seatNodes.forEach((seat, i) => {
            const data = this._allData.find(d => d.view.id === this._selectedIds[i]);
            const addNode = seat.getChildByName(this.addNodeName);
            const removeNode = seat.getChildByName(this.removeNodeName);

            if (addNode) addNode.active = !data;
            if (removeNode) removeNode.active = !!data;

            let seatItem = this._seatItems[i];
            if (data) {
                if (!seatItem) {
                    const node = instantiate(this.elfItemPrefab);
                    node.parent = seat;
                    node.setSiblingIndex(0);   // 放最底层，红叉等子节点显示在它上面
                    node.setScale(this.seatItemScale, this.seatItemScale, 1);
                    seatItem = node.getComponent(ElveItem)!;
                    this._seatItems[i] = seatItem;
                }
                seatItem.node.active = true;
                // 座位里的卡片不响应点击（红叉才是移除入口）
                const key = data.elfType;
                if (!data.view.icon) {
                    data.view.icon = iconCache.get(key);
                }
                seatItem.setData({ ...data.view, isFight: false, statusText: '' });
                // 头像缓存未命中时异步加载，回来后同时更新 view 和座位卡片
                if (!data.view.icon) {
                    resources.load(`elves-resource/${key}/avatar/spriteFrame`, SpriteFrame, (err, frame) => {
                        if (err || !frame) return;
                        iconCache.set(key, frame);
                        data.view.icon = frame;
                        if (seatItem?.isValid && seatItem.petIcon) {
                            seatItem.petIcon.spriteFrame = frame;
                        }
                    });
                }
            } else if (seatItem) {
                seatItem.node.active = false;
            }
        });

        const hasSelect = this._selectedIds.length > 0;
        if (this.tipsNode) this.tipsNode.active = !hasSelect;
        if (this.cancelButton && this.hideCancelWhenEmpty) this.cancelButton.active = hasSelect;
    }

    private toast(msg: string) {
        ToastManager.show(msg);
    }

    // ---------------- 融合 ----------------

    private async onMergeClick(_e: EventTouch) {
        if (this._selectedIds.length < this.minMergeCount) {
            this.toast(`请至少选择 ${this.minMergeCount} 个精灵`);
            return;
        }
        // 按座位顺序传：等级相同时合约保留第一只
        const [a, b] = this._selectedIds.map(id => this._allData.find(d => d.view.id === id));
        if (!a?.raw.serverId || !b?.raw.serverId) {
            this.toast('精灵数据还未同步，请稍后重试');
            return;
        }
        try {
            const ids = [String(a.raw.serverId), String(b.raw.serverId)];
            const before = MergeSuccess.snapshot(ids);   // 要在融合前开始查
            const result = await ElvesContract.merge(this.node, ids[0], ids[1]);
            if (!result) return;
            void MergeSuccess.show(result, before);
            if (!this.isValid) return;
            this._selectedIds = [];
            await this.reloadElves();
            if (!this.isValid) return;
            this.refreshList();
            this.refreshSeats();
        } catch (e) {
            this.toast(e instanceof Error ? e.message : String(e));
        }
    }
}