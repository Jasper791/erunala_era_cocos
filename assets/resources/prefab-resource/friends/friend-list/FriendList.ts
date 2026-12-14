import { _decorator, Component, Node, Label, Prefab, NodePool, instantiate } from 'cc';
import { FriendItem, FriendItemCallbacks, FriendItemData, FriendItemMode } from '../friend-item/FriendItem';
const { ccclass, property } = _decorator;

/** 底部页签 */
export enum FriendTab {
    Friend = 0,     // 我的好友
    Apply = 1,      // 好友申请
    Search = 2,     // 添加好友
    Blacklist = 3,  // 黑名单
}

/** 页签配置(数据驱动,增删页签只改这里) */
export interface FriendTabConfig {
    tab: FriendTab;
    title: string;
}

const DEFAULT_TABS: FriendTabConfig[] = [
    { tab: FriendTab.Friend, title: '我的好友' },
    { tab: FriendTab.Apply, title: '好友申请' },
    { tab: FriendTab.Search, title: '添加好友' },
    { tab: FriendTab.Blacklist, title: '黑名单' },
];

/** 外部业务回调 */
export interface FriendListHandlers extends FriendItemCallbacks {
    /** 页签切换时触发(包括首次打开),在这里请求对应数据,拿到后调用 setTabData() */
    onTabChange?: (tab: FriendTab) => void;
}

interface TabView {
    cfg: FriendTabConfig;
    active: Node;
    normal: Node;
}

@ccclass('FriendList')
export class FriendList extends Component {
    // ---------- 页签 ----------
    @property({ type: Node, tooltip: 'Footer-tabs 节点(页签生成的父节点)' })
    tabContainer: Node | null = null;

    @property({ type: Node, tooltip: '选中态模板 tab-item-active' })
    tabActiveTemplate: Node | null = null;

    @property({ type: Node, tooltip: '未选中态模板 tab-item-normal' })
    tabNormalTemplate: Node | null = null;

    // ---------- 列表 ----------
    @property({ type: Node, tooltip: 'List/ScrollView/view/content' })
    content: Node | null = null;

    @property({ type: Prefab, tooltip: 'friend-item 预制体(挂有 FriendItem 脚本)' })
    itemPrefab: Prefab | null = null;

    // ---------- 好友数量(可选) ----------
    @property({ type: Label, tooltip: '显示 "好友数量:5/100" 的 Label,可不填' })
    countLabel: Label | null = null;

    // ---------- 运行时 ----------
    private _tabConfigs: FriendTabConfig[] = DEFAULT_TABS;
    private _tabViews: TabView[] = [];
    private _tab: FriendTab = FriendTab.Friend;
    private _deleteMode = false;
    private _handlers: FriendListHandlers = {};
    private _dataMap = new Map<FriendTab, FriendItemData[]>();
    private _pool = new NodePool();

    private _itemCb: FriendItemCallbacks = {
        onDelete: d => this._handlers.onDelete?.(d),
        onAgree: d => this._handlers.onAgree?.(d),
        onRefuse: d => this._handlers.onRefuse?.(d),
        onRemoveBlack: d => this._handlers.onRemoveBlack?.(d),
        onAddFriend: d => this._handlers.onAddFriend?.(d),
    };

    get currentTab(): FriendTab { return this._tab; }
    get isDeleteMode(): boolean { return this._deleteMode; }

    onLoad() {
        this.buildTabs();
        this.refreshTabs();
    }

    onDestroy() {
        this._pool.clear();
    }

    // ================= 对外接口 =================
    /** (可选)自定义页签配置,需在 open() 之前调用 */
    setTabConfigs(configs: FriendTabConfig[]) {
        this._tabConfigs = configs;
        this.buildTabs();
        this.refreshTabs();
    }

    /** 打开面板:设置回调并切到指定页签 */
    open(handlers: FriendListHandlers, tab: FriendTab = FriendTab.Friend) {
        this._handlers = handlers;
        this._dataMap.clear();
        this._deleteMode = false;
        this._tab = tab;
        this.refreshTabs();
        this.render();
        this._handlers.onTabChange?.(tab);
    }

    /** 切换页签(点击页签自动调用,也可代码调用) */
    switchTab(tab: FriendTab) {
        if (tab === this._tab) return;
        this._tab = tab;
        this._deleteMode = false;   // 切页签自动退出删除状态
        this.refreshTabs();
        this.render();              // 先显示缓存(没有则为空)
        this._handlers.onTabChange?.(tab);
    }

    /** 设置某个页签的数据;若正是当前页签则立即刷新 */
    setTabData(tab: FriendTab, list: FriendItemData[]) {
        this._dataMap.set(tab, list);
        if (tab === this._tab) this.render();
    }

    /** 获取某个页签当前数据(一键同意 / 一键拒绝 / 一键申请时遍历用) */
    getTabData(tab: FriendTab = this._tab): FriendItemData[] {
        return this._dataMap.get(tab) ?? [];
    }

    /** 进入/退出删除状态(仅"我的好友"页有效) */
    setDeleteMode(enable: boolean) {
        if (this._tab !== FriendTab.Friend) return;
        this._deleteMode = enable;
        this.render();
    }

    /** 从某个页签中移除一条数据(删除/同意/拒绝/解除拉黑成功后调用) */
    removeItem(id: string | number, tab: FriendTab = this._tab) {
        const list = this._dataMap.get(tab);
        if (!list) return;
        this._dataMap.set(tab, list.filter(d => d.id !== id));
        if (tab === this._tab) this.render();
    }

    /** 添加好友页:申请成功后标记为"已申请" */
    markApplied(id: string | number) {
        const item = this.findItem(id);
        if (item) item.setApplied(true);
        else {
            const d = this.getTabData(FriendTab.Search).find(v => v.id === id);
            if (d) d.applied = true;
        }
    }

    /** 刷新 "好友数量:cur/max" */
    setFriendCount(cur: number, max: number) {
        if (this.countLabel) this.countLabel.string = `好友数量:${cur}/${max}`;
    }

    // ================= 页签生成 =================
    private buildTabs() {
        const container = this.tabContainer;
        const activeTpl = this.tabActiveTemplate;
        const normalTpl = this.tabNormalTemplate;
        if (!container || !activeTpl || !normalTpl) {
            console.warn('[FriendList] 请在编辑器中绑定 tabContainer / tabActiveTemplate / tabNormalTemplate');
            return;
        }

        // 清理之前生成的页签
        for (const v of this._tabViews) {
            v.active.destroy();
            v.normal.destroy();
        }
        this._tabViews = [];

        // 模板本身不显示
        activeTpl.active = false;
        normalTpl.active = false;

        for (const cfg of this._tabConfigs) {
            const active = instantiate(activeTpl);
            const normal = instantiate(normalTpl);
            active.name = `tab-active-${cfg.tab}`;
            normal.name = `tab-normal-${cfg.tab}`;
            this.setTitle(active, cfg.title);
            this.setTitle(normal, cfg.title);
            active.parent = container;
            normal.parent = container;

            const onClick = () => this.switchTab(cfg.tab);
            active.on(Node.EventType.TOUCH_END, onClick, this);
            normal.on(Node.EventType.TOUCH_END, onClick, this);

            this._tabViews.push({ cfg, active, normal });
        }
    }

    private setTitle(node: Node, title: string) {
        const label = node.getComponentInChildren(Label);
        if (label) label.string = title;
    }

    private refreshTabs() {
        for (const v of this._tabViews) {
            const selected = v.cfg.tab === this._tab;
            v.active.active = selected;
            v.normal.active = !selected;
        }
    }

    // ================= 列表渲染 =================
    private getItemMode(): FriendItemMode {
        switch (this._tab) {
            case FriendTab.Friend: return this._deleteMode ? FriendItemMode.FriendDelete : FriendItemMode.Friend;
            case FriendTab.Apply: return FriendItemMode.Apply;
            case FriendTab.Search: return FriendItemMode.Search;
            case FriendTab.Blacklist: return FriendItemMode.Blacklist;
        }
    }

    private render() {
        if (!this.content || !this.itemPrefab) return;

        // 回收旧 item
        const children = this.content.children.slice();
        for (const c of children) this._pool.put(c);

        // 生成新 item
        const mode = this.getItemMode();
        for (const d of this.getTabData()) {
            const node = this._pool.get() ?? instantiate(this.itemPrefab);
            node.parent = this.content;
            node.getComponent(FriendItem)?.setup(mode, d, this._itemCb);
        }
    }

    private findItem(id: string | number): FriendItem | null {
        if (!this.content) return null;
        for (const c of this.content.children) {
            const fi = c.getComponent(FriendItem);
            if (fi?.data?.id === id) return fi;
        }
        return null;
    }
}
