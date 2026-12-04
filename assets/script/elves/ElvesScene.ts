import { _decorator, Button, Component, instantiate, Node, NodePool, Prefab, ScrollView } from 'cc';
import { ElfData, ElfItem } from './ElfItem';
const { ccclass, property } = _decorator;

/**
 * 精灵页面
 *
 * 节点结构(对应你的层级):
 * Canvas
 * └─ MainPage
 *    ├─ PageBody
 *    │   └─ view            (ScrollView 的 view,content 在其下)
 *    ├─ EmptyTip            (空状态:"暂无精灵")
 *    └─ category-tabs       (子节点: category-all, category-tab-1 ... N)
 *        └─ category-xxx
 *            ├─ icon
 *            └─ bg          (选中高亮底,选中时显示,未选中隐藏)
 */
@ccclass('ElvesScene')
export class ElvesScene extends Component {
    @property({ type: Node, tooltip: 'category-tabs 节点,子节点顺序 = 分类顺序(第0个是"全部")' })
    tabsRoot: Node | null = null;

    @property({ type: ScrollView, tooltip: '精灵列表 ScrollView(content 上挂 Grid Layout)' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: 'EmptyTip 空状态节点' })
    emptyTip: Node | null = null;

    @property({ type: Prefab, tooltip: '单个精灵预制体(需挂 ElfItem)' })
    elfPrefab: Prefab | null = null;

    // ---------- 内部状态 ----------
    private tabs: Node[] = [];
    private currentTab = -1;
    private allElves: ElfData[] = [];
    private pool = new NodePool();

    start() {
        this.initTabs();
        // TODO: 换成你自己的数据来源(服务器 / 本地配置)
        this.setElves(this.mockData());
        this.switchTab(0);
    }

    onDestroy() {
        this.pool.clear();
    }

    // ================== 对外接口 ==================

    /** 设置全部精灵数据,并刷新当前分类 */
    public setElves(list: ElfData[]) {
        this.allElves = list;
        if (this.currentTab >= 0) this.refreshList();
    }

    /** 切换分类 tab (0 = 全部) */
    public switchTab(index: number) {
        if (index === this.currentTab) return;
        this.currentTab = index;
        this.tabs.forEach((tab, i) => this.setTabSelected(tab, i === index));
        this.refreshList();
    }

    // ================== Tab ==================

    private initTabs() {
        if (!this.tabsRoot) return;
        this.tabs = [...this.tabsRoot.children];
        this.tabs.forEach((tab, index) => {
            // 节点上已有 cc.Button,优先用 Button 点击事件
            tab.on(Button.EventType.CLICK, () => this.switchTab(index), this);
        });
    }

    /** 选中态:bg 显示 / 隐藏(与你层级里 bg 灰色=未选中 一致) */
    private setTabSelected(tab: Node, selected: boolean) {
        const bg = tab.getChildByName('bg');
        if (bg) bg.active = selected;
    }

    // ================== 列表 ==================

    private refreshList() {
        if (!this.scrollView) return;
        const content = this.scrollView.content!;

        // 1. 回收旧节点
        this.recycleAll(content);

        // 2. 过滤:0 = 全部,其余按 category 匹配
        const list = this.currentTab === 0
            ? this.allElves
            : this.allElves.filter(e => e.category === this.currentTab);

        // 3. 空状态
        const isEmpty = list.length === 0;
        if (this.emptyTip) this.emptyTip.active = isEmpty;
        this.scrollView.node.active = !isEmpty;
        if (isEmpty) return;

        // 4. 生成精灵预制
        list.forEach(data => {
            const node = this.getItemNode();
            node.parent = content;
            const item = node.getComponent(ElfItem)!;
            item.setData(data);
            item.onClick = this.onElfClick.bind(this);
        });

        this.scrollView.scrollToTop(0);
    }

    private getItemNode(): Node {
        return this.pool.size() > 0 ? this.pool.get()! : instantiate(this.elfPrefab!);
    }

    private recycleAll(content: Node) {
        // 倒序回收,避免遍历时数组变化
        for (let i = content.children.length - 1; i >= 0; i--) {
            const child = content.children[i];
            const item = child.getComponent(ElfItem);
            if (item) item.onClick = null;
            this.pool.put(child);
        }
    }

    // ================== 交互 ==================

    private onElfClick(data: ElfData) {
        console.log('点击精灵', data.id, data.name);
        // TODO: 打开精灵详情弹窗
    }

    // ================== 测试数据 ==================

    private mockData(): ElfData[] {
        const names = ['喷火龙', '妙蛙花', '皮卡丘', '杰尼龟', '精灵女神'];
        const list: ElfData[] = [];
        for (let i = 1; i <= 20; i++) {
            list.push({
                id: i,
                name: names[i % names.length],
                level: 10 + (i % 5) * 10,
                star: 1 + (i % 5),
                category: 1 + (i % 5), // 对应 category-tab-1 ~ 5
            });
        }
        return list;
    }
}
