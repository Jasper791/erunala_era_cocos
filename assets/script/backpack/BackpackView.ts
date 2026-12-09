import { _decorator, Component, Node, Prefab } from 'cc';

import { FilterTabs } from '../../resources/prefab-resource/filter-tabs/FilterTabs';

const { ccclass, property } = _decorator;

@ccclass('BackpackView')
export class BackpackView extends Component {
    @property({ type: Prefab, tooltip: '背包视图的预制体' })
    backpackPrefab: Prefab = null!;
    
    @property({type:Node, tooltip: '空数据时的提示节点'})
    emptyTipNode: Node | null = null;

    start() {
        this.initFilterTabs();
    }

    /** 筛选标签: 全部 / 精灵 / 装备 */
    private initFilterTabs() {
        const node = this.node.getChildByName('filter-tabs')
        const tabs = node?.getComponent(FilterTabs);
        if (!tabs) {
            console.error('[MiningView] 找不到 filter-tabs 节点或 FilterTabs 组件');
            return;
        }
        tabs.setTabs([
            { title: '全部', type: 0, onClick: (tab) => this.setFilter(FILTER_BY_TYPE[tab.type as number]) },
            { title: '精灵', type: 1, onClick: (tab) => this.setFilter(FILTER_BY_TYPE[tab.type as number]) },
            { title: '装备', type: 2, onClick: (tab) => this.setFilter(FILTER_BY_TYPE[tab.type as number]) },
        ], 0);
    }
}

