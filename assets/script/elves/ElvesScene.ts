import { _decorator, Component, find, instantiate, Layout, Node, NodePool, Prefab, ScrollView, UITransform } from 'cc';
import { ElfData, ElfItem } from './ElfItem';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import { getConfig } from '../../common/Config';
import { util } from '../../common/util/Util';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
import { SceneNavigator } from '../common/SceneNavigator';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';  
import {EquipmentItem} from '../../resources/prefab-resource/equipment/EquipmentItem';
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

@ccclass('ElvesScene')
export class ElvesScene extends Component {
    @property({ type: CategoryFilters, tooltip: 'category-filters 节点（挂 CategoryFilters 脚本）' })
    categoryFilters: CategoryFilters | null = null;

    @property({ type: ScrollView, tooltip: '精灵列表 ScrollView (page/List)' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: 'EmptyTip 空状态节点' })
    emptyTip: Node | null = null;

    @property({ type: Prefab, tooltip: '精灵预制体(需挂 ElfItem)' })
    elfPrefab: Prefab | null = null;

    @property({ tooltip: '使用 mock 数据（不请求服务端），上线前取消勾选' })
    useMock = true;

    @property({ tooltip: 'mock 精灵数量' })
    mockCount = 40;

    private currentTab = -1;          // 0 = 全部，其余 = category-filters 的下标
    private allElves: ElfData[] = [];
    private pool = new NodePool();

    protected onLoad() {
        // events 在构造时就创建好了，这里订阅不受组件 start 顺序影响
        this.categoryFilters?.events.on(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
    }

    protected async start() {
        // 动态补全场景里没绑的引用
        // await this.ensureScrollView();
        // await this.ensureElfPrefab();

        let list: ElfData[];
        if (this.useMock) {
            list = this.createMockData();
        } else {
            // 走真实服务端数据
            await ElvesServiceNet.queryElvesAll();
            if (!this.isValid) return;

            const cfg = getConfig();
            list = [...cfg.userData.elves].map(e => {
                const mate = ElvesEnum[e.id] || {};
                const camp: string = (mate as any).camp || '';
                return {
                    id: Number(e.id) || 0,
                    name: (mate as any).name || (e as any).extra?.name || `精灵${e.id}`,
                    level: e.lv || 1,
                    star: e.star || 1,
                    category: this.campToCategory(camp),
                };
            });
        }

        // 初始 tab 取 category-filters 的默认选中项
        this.currentTab = this.categoryFilters?.defaultIndex ?? 0;
        this.setElves(list);
    }

    protected onDestroy() {
        this.categoryFilters?.events?.off(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
        this.pool.clear();
    }

    /** mock 数据：均匀分配到各个分类，固定种子保证每次一致 */
    private createMockData(): ElfData[] {
        const names = ['皮卡丘', '小火龙', '杰尼龟', '妙蛙种子', '伊布', '胖丁', '耿鬼', '卡比兽',
            '喷火龙', '水箭龟', '妙蛙花', '超梦', '快龙', '暴鲤龙', '拉普拉斯', '百变怪'];
        const categoryCount = Math.max((this.categoryFilters?.keys.length ?? 7) - 1, 1);   // 去掉"全部"
        let seed = 20240601;
        const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;

        const list: ElfData[] = [];
        for (let i = 0; i < this.mockCount; i++) {
            list.push({
                id: 1000 + i,
                name: names[i % names.length],
                level: 1 + Math.floor(rand() * 100),   // 1~100
                star: 1 + Math.floor(rand() * 5),      // 1~5
                category: 1 + (i % categoryCount),     // 1 ~ N，对应各阵营
            });
        }
        return list;
    }

    /** 阵营 → category 下标（= 该阵营 key 在 category-filters.keys 里的位置，0 为"全部"，找不到则只在"全部"里出现） */
    private campToCategory(camp: string): number {
        const key = CAMP_TO_KEY[camp];
        const keys = this.categoryFilters?.keys ?? [];
        const index = key ? keys.indexOf(key) : -1;
        return index > 0 ? index : 0;
    }

    private async ensureScrollView() {
        if (this.scrollView) return;
        const found = find('Canvas/page/List') || find('Canvas/MainPage/ScrollView') || find('Canvas/ScrollView');
        const sv = found?.getComponent(ScrollView);
        if (sv) { this.scrollView = sv; return; }

        // 动态创建一个最小可用 ScrollView
        const root = this.categoryFilters?.node.parent || this.node;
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
        const newSv = svNode.addComponent(ScrollView);
        newSv.content = contentNode;
        this.scrollView = newSv;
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

    public setElves(list: ElfData[]) {
        this.allElves = list;
        if (this.currentTab >= 0) this.refreshList();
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
            const item = node.getComponent(EquipmentItem)!;
            item.setData(data);
            item.setClickCallback(() => this.onElfClick(data));
        });

        this.scrollView.scrollToTop(0);
    }

    private getItemNode(): Node {
        return this.pool.size() > 0 ? this.pool.get()! : instantiate(this.elfPrefab!);
    }

    private recycleAll(content: Node) {
        for (let i = content.children.length - 1; i >= 0; i--) {
            const child = content.children[i];
            const item = child.getComponent(EquipmentItem);
            if (item) item.setClickCallback(null);
            this.pool.put(child);
        }
    }

    private onElfClick(data: ElfData) {
        console.log('[ElvesScene] 点击精灵:', data);
        SceneNavigator.push('ElvesDetail', { elfData: data });
    }
}
