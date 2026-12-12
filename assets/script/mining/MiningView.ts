import { _decorator, Component, Node, Prefab, instantiate, ScrollView, Button, Layout } from 'cc';
import { MiningItem, MiningPet } from './components/MiningItem';

import { FilterTabs } from '../../resources/prefab-resource/filter-tabs/FilterTabs';
// TODO: 按你项目里 Tabs.ts 实际存放的位置修改路径
import { Tabs } from './components/Tabs';
import { EquipmentItem } from '../../resources/prefab-resource/equipment/EquipmentItem';
import { MiningMock } from './components/MiningMock';
// TODO: 按实际存放位置修改以下路径
import { ListItemData } from './components/MineConfrimItem';
import { ListPopup } from '../../resources/prefab-resource/popup-summary/list-pupop/ListPopup';
import { ConfirmFooter } from './components/ConfirmFooter';
// TODO: 按实际存放位置修改以下路径
import { HarvestContentTip, MiningReward } from './components/HarvestContentTip';
import { StopMiningTip } from './components/StopMiningTip';
import { ConfirmOptions } from '../../resources/prefab-resource/popup-summary/confirm-dialog/ConfirmDialog';
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';


const { ccclass, property } = _decorator;

type Tab = 'mining' | 'select';
type Filter = 'all' | 'pet' | 'equip';

/** Tabs 里配置的 type(0/1) 对应的页签, 顺序要和 setTabs 一致 */
const TAB_BY_TYPE: Tab[] = ['mining', 'select'];
/** FilterTabs 里配置的 type(0/1/2) 对应的筛选值 */
const FILTER_BY_TYPE: Filter[] = ['all', 'pet', 'equip'];

/** 宠物名字: 兼容 name / title 字段 */
function petName(pet: MiningPet): string {
    const p = pet as any;
    return p.name ?? p.title ?? '精灵';
}

@ccclass('MiningView')
export class MiningView extends Component {
    // ===== 顶部标签 (Tabs 预制体: 挖矿中 / 选择挖矿) =====
    @property(Tabs) tabs: Tabs = null!;

    // ===== 列表 (两个页签共用一个 ScrollView, 切换时改 content 的 Layout) =====
    @property({ type: ScrollView, tooltip: '共用的列表 ScrollView (PageBody 上的 ScrollView)' })
    scrollView: ScrollView = null!;
    @property(Prefab) miningItemPrefab: Prefab = null!;
    @property(Prefab) selectItemPrefab: Prefab = null!;
    @property(Node) emptyNode: Node = null!;       // “暂无挖矿”皮卡丘

    // ===== 过滤 =====
    @property(Node) filterRoot: Node = null!;      // 全部/精灵/装备 所在节点（仅选择模式显示）

    // ===== 底部按钮 =====
    @property(Button) oneKeyBtn: Button = null!;   // 一键收获（挖矿中）
    @property(Button) startBtn: Button = null!;    // 挖矿（选择挖矿）

    // ===== 弹窗内容预制体 (通过 DialogManager 显示) =====
    @property({ type: Prefab, tooltip: '收获确认内容预制体: harvest-content-tip' })
    harvestTipPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: '停止挖矿确认内容预制体: stop-mining-tip' })
    stopTipPrefab: Prefab = null!;

    // ===== 确认挖矿弹窗 (ListPopup 预制体 + MineConfrimItem + ConfirmFooter) =====
    @property({ type: Node, tooltip: '场景里的 ListPopup 节点 (挂 ListPopup 组件, 需设置 footerRoot, 默认可隐藏)' })
    minePopupNode: Node = null!;

    @property({ type: Prefab, tooltip: '列表 item 预制体 (根节点挂 MineConfrimItem)' })
    mineItemPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: '底部预制体 (根节点挂 ConfirmFooter: 提示文字 + 取消 / 确认按钮)' })
    mineFooterPrefab: Prefab = null!;

    @property({ type: Node, tooltip: '弹窗挂载节点, 建议拖 Canvas (显示在最上层); 不填则挂在本节点下' })
    popupRoot: Node = null!;

    /** 是否使用 Mock 数据（接入真实后端后设为 false 并替换请求） */
    @property useMock = true;

    private _tab: Tab = 'mining';
    private _filter: Filter = 'all';
    private _allPets: MiningPet[] = [];
    private _selectedIds = new Set<number | string>();
    private _items: { node: Node; refreshTime?(): void }[] = [];
    private _timer = 0;
    private _busy = false;          // 防止重复点击请求
    private _popupOpen = false;     // 弹窗打开中
    private _filterTabs: FilterTabs = null!;

    onLoad() {
        this.oneKeyBtn.node.on(Button.EventType.CLICK, this.onHarvestAll, this);
        this.startBtn.node.on(Button.EventType.CLICK, this.onStartMining, this);
    }

    async start() {
        this.initTabs();
        this.initFilterTabs();
        await this.loadData();
        this.switchTab('mining');
    }

    update(dt: number) {
        this._timer += dt;
        if (this._timer >= 1) {
            this._timer = 0;
            this._items.forEach(i => i.node.activeInHierarchy && i.refreshTime?.());
        }
    }

    /** 顶部标签: 挖矿中 / 选择挖矿 */
    private initTabs() {
        if (!this.tabs) {
            console.error('[MiningView] 未设置 tabs (Tabs 组件)');
            return;
        }
        const onClick = (tab: { type?: any }) => this.switchTab(TAB_BY_TYPE[tab.type as number]);
        this.tabs.setTabs([
            { title: '挖矿中', type: 0, onClick },
            { title: '选择挖矿', type: 1, onClick },
        ], 0);
    }

    /** 筛选标签: 全部 / 精灵 / 装备 */
    private initFilterTabs() {
        const node = this.node.getChildByName('filter-tabs') ?? this.filterRoot.getChildByName('filter-tabs');
        const tabs = node?.getComponent(FilterTabs);
        if (!tabs) {
            console.error('[MiningView] 找不到 filter-tabs 节点或 FilterTabs 组件');
            return;
        }
        this._filterTabs = tabs;
        tabs.setTabs([
            { title: '全部', type: 0, onClick: (tab) => this.setFilter(FILTER_BY_TYPE[tab.type as number]) },
            { title: '精灵', type: 1, onClick: (tab) => this.setFilter(FILTER_BY_TYPE[tab.type as number]) },
            { title: '装备', type: 2, onClick: (tab) => this.setFilter(FILTER_BY_TYPE[tab.type as number]) },
        ], 0);
    }

    // ================= 数据 =================
    private async loadData() {
        if (this.useMock) {
            this._allPets = await MiningMock.fetchPets();
        } else {
            // TODO: 替换为真实的网络请求
            this._allPets = [];
        }
    }

    // ================= 标签 / 过滤 =================
    private switchTab(tab: Tab) {
        this._tab = tab;
        this._selectedIds.clear();
        this._filter = 'all';
        this._filterTabs?.select(0, false);              // 回到「全部」, 不触发回调
        this.filterRoot.active = tab === 'select';
        this.oneKeyBtn.node.active = tab === 'mining';
        this.startBtn.node.active = tab === 'select';
        this.startBtn.interactable = false;
        this.refreshList();
    }

    private setFilter(f: Filter) {
        this._filter = f;
        this.refreshList();
    }

    // ================= 列表 =================
    private getShowList(): MiningPet[] {
        if (this._tab === 'mining') {
            return this._allPets.filter(p => p.isMining);
        }
        return this._allPets.filter(p => this._filter === 'all' || p.type === this._filter);
    }

    private refreshList() {
        const content = this.scrollView.content!;

        // 先销毁旧 item, 再清空
        for (const child of [...content.children]) child.destroy();
        content.removeAllChildren();
        this._items.length = 0;

        // 根据当前页签切换布局 (纵向列表 / 网格)
        this.applyLayout(content);

        const list = this.getShowList();

        this.emptyNode.active = this._tab === 'mining' && list.length === 0;

        const prefab = this._tab === 'mining' ? this.miningItemPrefab : this.selectItemPrefab;

        for (const pet of list) {
            const node = instantiate(prefab);
            content.addChild(node);

            if (this._tab === 'mining') {
                const item = node.getComponent(MiningItem)!;
                item.setData(pet, {
                    onStop: this.onStopOne.bind(this),
                    onHarvest: this.onHarvestOne.bind(this),
                });
                this._items.push(item);
            } else {
                const item = node.getComponent(EquipmentItem)!;
                item.setData({ ...pet, checkable: true });
                item.setCheckedChangeCallback((item, checked) => {
                    if (checked) {
                        this._selectedIds.add(item.data.id);
                    } else {
                        this._selectedIds.delete(item.data.id);
                    }
                    this.startBtn.interactable = this._selectedIds.size > 0;
                });
                this._items.push(item);
            }
        }

        content.getComponent(Layout)?.updateLayout();
        this.scrollView.scrollToTop(0);
    }

    /** 根据当前页签切换 content 的布局方式 */
    private applyLayout(content: Node) {
        const layout = content.getComponent(Layout);
        if (!layout) {
            console.error('[MiningView] scrollView.content 上缺少 Layout 组件');
            return;
        }
        if (this._tab === 'mining') {
            // 挖矿中: 纵向列表
            layout.type = Layout.Type.VERTICAL;
            layout.resizeMode = Layout.ResizeMode.CONTAINER;
            layout.spacingY = 10;            // TODO: 按设计稿调整
        } else {
            // 选择挖矿: 网格
            layout.type = Layout.Type.GRID;
            layout.resizeMode = Layout.ResizeMode.CONTAINER;
            layout.startAxis = Layout.AxisDirection.HORIZONTAL;
            layout.spacingX = 20;            // TODO: 按设计稿调整
            layout.spacingY = 20;
            layout.paddingLeft = 35
            layout.paddingBottom = 20;
            // layout.paddingRight = 20;
        }
    }

    // ================= 操作 =================

    /** 开始挖矿（选择挖矿页底部按钮） */
    private async onStartMining() {
        if (this._busy || this._popupOpen) return;
        if (this._selectedIds.size === 0) {
            this.toast('请先选择要挖矿的精灵/装备');
            return;
        }

        // 先弹出「确认挖矿」弹窗, 点确认后才执行挖矿逻辑
        const pets = this._allPets.filter(p => this._selectedIds.has(p.id));
        console.log('[MiningView] 选中 id:', [...this._selectedIds], '匹配到的精灵数:', pets.length);
        if (pets.length === 0) {
            this.toast('选中的精灵/装备数据异常');
            return;
        }
        const ok = await this.showMineConfirmPopup(pets);
        if (!ok) return;

        this._busy = true;
        try {
            const res = this.useMock
                ? await MiningMock.startMining([...this._selectedIds] as number[])
                : { ok: false, msg: '未接入后端' }; // TODO: 真实请求
            this.toast(res.msg);
            if (!res.ok) return;

            await this.loadData();
            this._selectedIds.clear();
            this.tabs.select(0);   // 跳回「挖矿中」, 会触发 switchTab('mining')
        } finally {
            this._busy = false;
        }
    }

    /** 停止挖矿(单个): 先弹窗确认 */
    private async onStopOne(pet: MiningPet) {
        if (this._busy || this._popupOpen) return;

        const ok = await this.showStopPopup(pet);
        if (!ok) return;

        this._busy = true;
        try {
            const res = this.useMock
                ? await MiningMock.stopMining(pet.id)
                : { ok: false, msg: '未接入后端' }; // TODO: 真实请求
            this.toast(res.msg);
            await this.loadData();
            this.refreshList();
        } finally {
            this._busy = false;
        }
    }

    /** 收获(单个): 先弹窗确认 */
    private async onHarvestOne(pet: MiningPet) {
        if (this._busy || this._popupOpen) return;

        const ok = await this.showHarvestPopup(petName(pet), this.getRewards([pet]), false);
        if (!ok) return;

        this._busy = true;
        try {
            const res = this.useMock
                ? await MiningMock.harvest(pet.id)
                : { ok: false, msg: '未接入后端', reward: '' }; // TODO: 真实请求
            this.toast(res.ok ? `已收获: ${res.reward}` : res.msg);
            await this.loadData();
            this.refreshList();
        } finally {
            this._busy = false;
        }
    }

    /** 一键收获: 先弹窗确认 */
    private async onHarvestAll() {
        if (this._busy || this._popupOpen) return;

        const pets = this._allPets.filter(p => p.isMining);
        if (pets.length === 0) {
            this.toast('暂无可收获的挖矿');
            return;
        }

        const ok = await this.showHarvestPopup('全部精灵', this.getRewards(pets), true);
        if (!ok) return;

        this._busy = true;
        try {
            const res = this.useMock
                ? await MiningMock.harvestAll()
                : { ok: false, msg: '未接入后端', count: 0 }; // TODO: 真实请求
            this.toast(res.msg);
            await this.loadData();
            this.refreshList();
        } finally {
            this._busy = false;
        }
    }

    // ================= 弹窗 (DialogManager) =================

    /** 收获确认弹窗: 内容由 HarvestContentTip 管理 */
    private showHarvestPopup(name: string, rewards: MiningReward[], isAll: boolean): Promise<boolean> {
        if (!this.harvestTipPrefab) { console.error('[MiningView] 未设置 harvestTipPrefab'); return Promise.resolve(true); }

        const content = instantiate(this.harvestTipPrefab);
        const tip = content.getComponent(HarvestContentTip);
        // if (!tip) {
        //     console.error('[MiningView] harvestTipPrefab 根节点缺少 HarvestContentTip 组件');
        //     content.destroy();
        //     return Promise.resolve(true);
        // }
        tip?.setData({ name, rewards, isAll });

        return this.openConfirm({
            title: '收获确认',
            contentNode: content,
            confirmText: '确认',
            cancelText: '取消',
        });
    }

    /** 停止挖矿确认弹窗: 内容由 StopMiningTip 管理 */
    private showStopPopup(pet: MiningPet): Promise<boolean> {
        if (!this.stopTipPrefab) { console.error('[MiningView] 未设置 stopTipPrefab'); return Promise.resolve(true); }

        const content = instantiate(this.stopTipPrefab);
        const tip = content.getComponent(StopMiningTip);
        tip?.setData({ name: petName(pet) });

        return this.openConfirm({
            title: '停止挖矿',
            contentNode: content,
            confirmText: '确认停止',
            cancelText: '继续挖矿',
        });
    }

    /** 确认挖矿弹窗: 确认=true, 取消 / 点遮罩 / 点关闭=false (使用场景里已有的 ListPopup 节点) */
    private showMineConfirmPopup(pets: MiningPet[]): Promise<boolean> {
        if (!this.minePopupNode) { console.error('[MiningView] 未设置 minePopupNode'); return Promise.resolve(false); }

        const node = this.minePopupNode;
        if (!node.isValid) {
            console.error('[MiningView] minePopupNode 已被销毁');
            return Promise.resolve(false);
        }
        const popup = node.getComponent(ListPopup);
        if (!popup) {
            console.error('[MiningView] minePopupNode 上缺少 ListPopup 组件');
            return Promise.resolve(false);
        }

        return new Promise<boolean>(resolve => {
            let done = false;
            const finish = (v: boolean) => {
                if (done) return;
                done = true;
                this._popupOpen = false;
                resolve(v);
            };
            this._popupOpen = true;

            // 场景常驻节点: 关闭时只隐藏, 不销毁, 这样可以重复打开
            popup.destroyOnClose = false;

            // 用挖矿的 item 预制体覆盖 ListPopup 里配置的
            if (this.mineItemPrefab) popup.itemPrefab = this.mineItemPrefab;

            // 底部: 取消 / 确认
            let footer: Node | undefined;
            if (this.mineFooterPrefab) {
                footer = instantiate(this.mineFooterPrefab);
                const comp = footer.getComponent(ConfirmFooter);
                if (comp) {
                    comp.setData({
                        hint: '提示: 挖矿期间不可再次选取',
                        confirmText: '确认挖矿',
                        cancelText: '取消',
                        // 先标记确认, 再关闭 (close 会触发 onClose => finish(false), 此时已被忽略)
                        onConfirm: () => { finish(true); popup.close(); },
                        onCancel: () => popup.close(),
                    });
                } else {
                    console.error('[MiningView] mineFooterPrefab 根节点缺少 ConfirmFooter 组件');
                }
            }

            try {
                popup.show<ListItemData>({
                    title: '确认挖矿',
                    items: this.buildConfirmItems(pets),
                    emptyText: '未选择任何精灵/装备',
                    footer,
                    onClose: () => finish(false),   // 点遮罩 / 关闭按钮 / 取消
                });
            } catch (e) {
                console.error('[MiningView] 打开确认弹窗失败 (检查 itemPrefab 是否已设置):', e);
                node.active = false;
                footer?.destroy();
                finish(false);
            }
        });
    }

    /** 把选中的精灵/装备转成弹窗列表数据 (缺失字段用 Mock 兜底) */
    private buildConfirmItems(pets: MiningPet[]): ListItemData[] {
        return pets.map(pet => {
            const p = pet as any;
            return {
                id: pet.id,
                title: petName(pet),
                speed: p.speed ?? this.mockSpeed(pet),   // TODO: 接入后端后使用真实速度
                icon: p.icon ?? null,
                level: p.level ?? 1,
                stars: p.stars ?? 0,
                isUse: false,
                checkable: false,
            };
        });
    }

    /** Mock 速度: 取 MiningMock 里 reward 的 ERA 数值 (如 '100ERA、100ERG' => 100), 取不到就按 id 生成 */
    private mockSpeed(pet: MiningPet): number {
        const m = /(\d+)\s*ERA/.exec(String((pet as any).reward ?? ''));
        if (m) return Number(m[1]);
        const n = Number(pet.id);
        return 30 + ((Number.isNaN(n) ? 0 : n) * 7) % 71;
    }

    /** 通过 DialogManager 打开确认框: 确认=true, 取消/点遮罩=false; 同时维护 _popupOpen */
    private async openConfirm(opts: ConfirmOptions): Promise<boolean> {
        this._popupOpen = true;
        try {
            return await DialogManager.show({ closeOnMask: true, ...opts });
        } finally {
            this._popupOpen = false;
        }
    }

    /**
     * 汇总一批宠物的待收获收益
     * 优先读 pet.rewards ([{key, amount}]); 没有则用占位数据, 接入后端后替换这里
     */
    private getRewards(pets: MiningPet[]): MiningReward[] {
        const sum = new Map<string, number>();
        for (const pet of pets) {
            const list: MiningReward[] = (pet as any).rewards ?? [
                { key: 'A', amount: 100 },   // TODO: 换成真实收益
                { key: 'G', amount: 100 },
            ];
            for (const r of list) sum.set(r.key, (sum.get(r.key) ?? 0) + r.amount);
        }
        return [...sum.entries()].map(([key, amount]) => ({ key, amount }));
    }

    private toast(msg: string) {
        // TODO: 接入你项目自己的 Toast
        console.log('[Toast]', msg);
    }
}
