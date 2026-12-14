import { _decorator, Component, Node, Prefab, SpriteFrame, instantiate, EventTouch } from 'cc';
import { EquipmentItem, EquipmentData } from '../../resources/prefab-resource/equipment/EquipmentItem';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';
const { ccclass, property } = _decorator;

/** 列表数据 = 装备数据 + 分类 key（与 CategoryFilters.keys 对应） */
interface MergeEquipment extends EquipmentData {
    category: string;
}

@ccclass('MergeScene')
export class MergeScene extends Component {
    // ---------- 底部：分类 + 列表 ----------
    @property({ type: CategoryFilters, tooltip: '底部分类筛选 (category-filters)' })
    categoryFilters: CategoryFilters = null!;

    @property({ type: Prefab, tooltip: 'EquipmentItem 预制体' })
    equipmentItemPrefab: Prefab = null!;

    @property({ type: Node, tooltip: '列表容器 (PageBody/view/content，建议加 Grid Layout)' })
    listContent: Node = null!;

    // ---------- 顶部：seat-section ----------
    @property({ type: [Node], tooltip: '座位节点：seat-item-1、seat-item-2 ...（数量即最大可选数）' })
    seatNodes: Node[] = [];

    @property({ type: Node, tooltip: 'seat-section/tips 提示节点（没有选中任何装备时显示）' })
    tipsNode: Node | null = null;

    @property({ type: Node, tooltip: 'seat-section/cancel-btn 取消按钮（清空所有座位）' })
    cancelButton: Node | null = null;

    @property({ tooltip: '座位里"空位加号"子节点的名字' })
    addNodeName = 'add';

    @property({ tooltip: '座位里"红色叉(移除)"子节点的名字' })
    removeNodeName = 'remove-btn';

    @property({ tooltip: '座位里装备的缩放' })
    seatItemScale = 1;

    @property({ tooltip: '没有选中时隐藏取消按钮' })
    hideCancelWhenEmpty = true;

    // ---------- 其它 ----------
    @property({ type: Node, tooltip: '强化融合按钮 (Footer 里，可选)' })
    mergeButton: Node | null = null;

    @property({ tooltip: '至少选中多少个才能融合' })
    minMergeCount = 2;

    @property({ tooltip: 'mock 数据数量' })
    mockCount = 36;

    @property({ type: [SpriteFrame], tooltip: 'mock 用的装备图标，随便拖几张，会循环使用（可不填）' })
    mockIcons: SpriteFrame[] = [];

    private _allData: MergeEquipment[] = [];
    private _filterKey = 'all';
    private _selectedIds: (number | string)[] = [];   // 按选择顺序，下标即座位号
    private _itemPool: EquipmentItem[] = [];
    private _seatItems: (EquipmentItem | null)[] = [];
    private _rendering = false;                        // 刷新列表时屏蔽勾选回调
    private _nextId = 1;

    get maxSelect() { return this.seatNodes.length; }

    start() {
        this._allData = this.createMockData();
        this._seatItems = this.seatNodes.map(() => null);

        this.categoryFilters?.events.on(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
        this.mergeButton?.on(Node.EventType.TOUCH_END, this.onMergeClick, this);
        this.cancelButton?.on(Node.EventType.TOUCH_END, this.onCancelClick, this);
        this.seatNodes.forEach((seat, i) => {
            seat.getChildByName(this.removeNodeName)?.on(Node.EventType.TOUCH_END, () => this.removeSeat(i), this);
        });

        this._filterKey = this.categoryFilters?.currentKey || 'all';
        this.refreshList();
        this.refreshSeats();
    }

    onDestroy() {
        this.categoryFilters?.events.off(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
        this.mergeButton?.off(Node.EventType.TOUCH_END, this.onMergeClick, this);
        this.cancelButton?.off(Node.EventType.TOUCH_END, this.onCancelClick, this);
    }

    // ---------------- mock 数据 ----------------

    private createMockData(): MergeEquipment[] {
        const keys = (this.categoryFilters?.keys ?? ['all', 'normal', 'grass', 'water', 'fire', 'wind'])
            .filter(k => k !== 'all');
        let seed = 20240601;   // 固定种子，每次运行数据一致
        const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;

        const list: MergeEquipment[] = [];
        for (let i = 0; i < this.mockCount; i++) {
            const isUse = i < 2;   // 前两个模拟"使用中"
            list.push({
                id: this._nextId++,
                category: keys[i % keys.length],
                icon: this.mockIcons.length ? this.mockIcons[i % this.mockIcons.length] : undefined,
                level: 1 + Math.floor(rand() * 5),   // 1~5
                stars: Math.floor(rand() * 6),       // 0~5
                isUse,
                checkable: !isUse,                   // 使用中的不可勾选
                checked: false,
            });
        }
        return list;
    }

    // ---------------- 列表 ----------------

    private onCategoryChange(_index: number, key: string) {
        this._filterKey = key;
        this.refreshList();
    }

    private getFilteredData(): MergeEquipment[] {
        if (this._filterKey === 'all') return this._allData;
        return this._allData.filter(d => d.category === this._filterKey);
    }

    /** 复用 item 刷新列表 */
    private refreshList() {
        if (!this.listContent || !this.equipmentItemPrefab) return;
        const data = this.getFilteredData();

        this._rendering = true;
        data.forEach((d, i) => {
            const item = this.getListItem(i);
            item.node.active = true;
            item.setData({ ...d, checked: this._selectedIds.includes(d.id) });
        });
        for (let i = data.length; i < this._itemPool.length; i++) {
            this._itemPool[i].node.active = false;
        }
        this._rendering = false;
    }

    private getListItem(index: number): EquipmentItem {
        while (this._itemPool.length <= index) {
            const node = instantiate(this.equipmentItemPrefab);
            node.parent = this.listContent;
            const item = node.getComponent(EquipmentItem)!;
            item.setCheckedChangeCallback(this.onItemCheckedChange.bind(this));
            this._itemPool.push(item);
        }
        return this._itemPool[index];
    }

    // ---------------- 选中 / 座位 ----------------

    /** 列表中勾选变化 */
    private onItemCheckedChange(item: EquipmentItem, checked: boolean) {
        if (this._rendering || !item.data) return;
        const id = item.data.id;

        if (checked) {
            if (this._selectedIds.length >= this.maxSelect) {
                item.setChecked(false);   // 座位已满，撤销勾选
                console.log(`[Merge] 座位已满（最多 ${this.maxSelect} 个）`);
                return;
            }
            if (!this._selectedIds.includes(id)) this._selectedIds.push(id);
        } else {
            const idx = this._selectedIds.indexOf(id);
            if (idx >= 0) this._selectedIds.splice(idx, 1);
        }
        this.refreshSeats();
    }

    /** 点击座位上的红叉：移除该座位的装备（后面的座位自动前移） */
    private removeSeat(seatIndex: number) {
        if (seatIndex >= this._selectedIds.length) return;
        this._selectedIds.splice(seatIndex, 1);
        this.refreshSeats();
        this.refreshList();   // 同步取消列表里的勾选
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
            const data = this._allData.find(d => d.id === this._selectedIds[i]);
            const addNode = seat.getChildByName(this.addNodeName);
            const removeNode = seat.getChildByName(this.removeNodeName);

            if (addNode) addNode.active = !data;
            if (removeNode) removeNode.active = !!data;

            let seatItem = this._seatItems[i];
            if (data) {
                if (!seatItem) {
                    const node = instantiate(this.equipmentItemPrefab);
                    node.parent = seat;
                    node.setSiblingIndex(0);   // 放最底层，红叉等子节点显示在它上面
                    node.setScale(this.seatItemScale, this.seatItemScale, 1);
                    seatItem = node.getComponent(EquipmentItem)!;
                    this._seatItems[i] = seatItem;
                }
                seatItem.node.active = true;
                seatItem.setData({ ...data, checkable: false, checked: false, isUse: false });
            } else if (seatItem) {
                seatItem.node.active = false;
            }
        });

        const hasSelect = this._selectedIds.length > 0;
        if (this.tipsNode) this.tipsNode.active = !hasSelect;
        if (this.cancelButton && this.hideCancelWhenEmpty) this.cancelButton.active = hasSelect;
    }

    // ---------------- 融合 ----------------

    private onMergeClick(_e: EventTouch) {
        if (this._selectedIds.length < this.minMergeCount) {
            console.log(`[Merge] 请至少选择 ${this.minMergeCount} 个`);
            return;
        }
        const used = this._allData.filter(d => this._selectedIds.includes(d.id));
        const maxLevel = Math.max(...used.map(d => d.level ?? 1));
        const maxStars = Math.max(...used.map(d => d.stars ?? 0));

        // mock：消耗选中的，生成一个等级 +1 的新装备放到最前
        this._allData = this._allData.filter(d => !this._selectedIds.includes(d.id));
        this._allData.unshift({
            id: this._nextId++,
            category: used[0].category,
            icon: used[0].icon,
            level: Math.min(maxLevel + 1, 5),
            stars: maxStars,
            checkable: true,
            checked: false,
        });
        console.log('[Merge] 融合成功，消耗：', used.map(d => d.id));

        this._selectedIds = [];
        this.refreshList();
        this.refreshSeats();
    }
}
