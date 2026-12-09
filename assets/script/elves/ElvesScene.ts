import { _decorator, Button, Component, find, instantiate, Layout, Node, NodePool, Prefab, ScrollView, UITransform } from 'cc';
import { ElfData, ElfItem } from './ElfItem';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import { getConfig } from '../../common/Config';
import { util } from '../../common/util/Util';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
const { ccclass, property } = _decorator;

@ccclass('ElvesScene')
export class ElvesScene extends Component {
    @property({ type: Node, tooltip: 'category-tabs 节点' })
    tabsRoot: Node | null = null;

    @property({ type: ScrollView, tooltip: '精灵列表 ScrollView' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: 'EmptyTip 空状态节点' })
    emptyTip: Node | null = null;

    @property({ type: Prefab, tooltip: '精灵预制体(需挂 ElfItem)' })
    elfPrefab: Prefab | null = null;

    private tabs: Node[] = [];
    private currentTab = -1;
    private allElves: ElfData[] = [];
    private pool = new NodePool();

    protected async start() {
        // 动态补全场景里没绑的引用（Elves.scene 是半成品，缺 ScrollView 和 Prefab 绑定）
        await this.ensureScrollView();
        await this.ensureElfPrefab();

        this.initTabs();

        // 走真实服务端数据
        await ElvesServiceNet.queryElvesAll();
        const cfg = getConfig();
        const list: ElfData[] = [...cfg.userData.elves].map(e => {
            const mate = ElvesEnum[e.id] || {};
            const camp: string = (mate as any).camp || '';
            // category 从 ElvesEnum[id].camp 推导，tab=0 是"全部"，其余 1~N
            const campIndex = this.campToCategory(camp);
            return {
                id: Number(e.id) || 0,
                name: (mate as any).name || (e as any).extra?.name || `精灵${e.id}`,
                level: e.lv || 1,
                star: e.star || 1,
                category: campIndex,
            };
        });
        this.setElves(list);
        this.switchTab(0);
    }

    private campToCategory(camp: string): number {
        // 6 大阵营 → category 1~5（超出 5 的先并到 5）
        const map: Record<string, number> = {
            '普通 ORDINARY': 1,
            '神圣 SACRED': 2,
            '深渊 ABYSS': 3,
            '机械 MACHINE': 4,
            '自然 NATURE': 5,
            '暗夜 DARK': 5,
        };
        return map[camp] || 1;
    }

    private async ensureScrollView() {
        if (this.scrollView) return;
        // 先尝试 find
        const found = find('Canvas/MainPage/ScrollView') || find('Canvas/ScrollView');
        if (found) {
            const sv = found.getComponent(ScrollView);
            if (sv) { this.scrollView = sv; return; }
        }
        // 动态创建一个最小可用 ScrollView
        const root = this.tabsRoot?.parent || this.node;
        const svNode = new Node('ScrollView');
        svNode.parent = root;
        svNode.setPosition(0, 0, 0);
        svNode.addComponent(UITransform).setContentSize(800, 1000);
        const viewNode = new Node('view');
        viewNode.parent = svNode;
        viewNode.addComponent(UITransform).setContentSize(800, 1000);
        const contentNode = new Node('content');
        contentNode.parent = viewNode;
        contentNode.addComponent(UITransform).setContentSize(800, 1000);
        contentNode.addComponent(Layout);
        const sv = svNode.addComponent(ScrollView);
        sv.content = contentNode;
        this.scrollView = sv;
        console.warn('[ElvesScene] scrollView 未绑定，已动态创建');
    }

    private async ensureElfPrefab() {
        if (this.elfPrefab) return;
        try {
            const prefab = await util.resource.loadResource('prefab-resource/elves-item/ElveItem', Prefab);
            this.elfPrefab = prefab;
            console.warn('[ElvesScene] elfPrefab 未绑定，已动态加载');
        } catch (e) {
            console.error('[ElvesScene] 动态加载 elfPrefab 失败:', e);
        }
    }

    onDestroy() {
        this.pool.clear();
    }

    public setElves(list: ElfData[]) {
        this.allElves = list;
        if (this.currentTab >= 0) this.refreshList();
    }

    public switchTab(index: number) {
        if (index === this.currentTab) return;
        this.currentTab = index;
        this.tabs.forEach((tab, i) => this.setTabSelected(tab, i === index));
        this.refreshList();
    }

    private initTabs() {
        if (!this.tabsRoot) return;
        this.tabs = [...this.tabsRoot.children];
        this.tabs.forEach((tab, index) => {
            tab.on(Button.EventType.CLICK, () => this.switchTab(index), this);
        });
    }

    private setTabSelected(tab: Node, selected: boolean) {
        const bg = tab.getChildByName('bg');
        if (bg) bg.active = selected;
    }

    private refreshList() {
        if (!this.scrollView || !this.elfPrefab) return;
        const content = this.scrollView.content!;

        this.recycleAll(content);

        const list = this.currentTab === 0
            ? this.allElves
            : this.allElves.filter(e => e.category === this.currentTab);

        const isEmpty = list.length === 0;
        if (this.emptyTip) this.emptyTip.active = isEmpty;
        this.scrollView.node.active = !isEmpty;
        if (isEmpty) return;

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
        for (let i = content.children.length - 1; i >= 0; i--) {
            const child = content.children[i];
            const item = child.getComponent(ElfItem);
            if (item) item.onClick = null;
            this.pool.put(child);
        }
    }

    private onElfClick(data: ElfData) {
    }
}