import { _decorator, Component, Node, Prefab, instantiate, Button } from 'cc';
import { DetailTabs } from '../../resources/prefab-resource/elves/elves-detail/ElvesDetailTabs';
import { ElvesProperty } from '../../resources/prefab-resource/elves/elves-detail/ElvesProperty';
import { ElvesEquipment } from '../../resources/prefab-resource/elves/elves-detail/ElvesEquipment';
import { ElvesMerge } from '../../resources/prefab-resource/elves/elves-detail/ElvesMerge';
import { SceneNavigator } from '../common/SceneNavigator';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager'; 
const { ccclass, property } = _decorator;

/** 页签下标，与 DetailTabs.tabs 的顺序一致 */
export enum DetailTab {
    Property = 0,
    Equipment = 1,
    Merge = 2,
}

@ccclass('ElvesDetailScene')
export class ElvesDetailScene extends Component {
    @property({ type: DetailTabs, tooltip: '页签组件 DetailTabs' })
    detailTabs: DetailTabs | null = null;

    @property({ type: Node, tooltip: '面板容器：page/content' })
    contentRoot: Node | null = null;

    @property({ type: Prefab, tooltip: 'ElvesProperty.prefab' })
    elfPropertyPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: 'ElvesEquipment.prefab' })
    elfEquipmentPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: 'ElvesMerge.prefab' })
    elfMergePrefab: Prefab = null!;

    @property({ type:Button, tooltip: '挑战按钮' })
    challengeButton: Button | null = null;

    @property({ type:Button, tooltip: '挖矿按钮' })
    mineButton: Button | null = null;

    /** 面板节点（下标对应 DetailTab），首次切到才创建 */
    private _nodes: (Node | null)[] = [null, null, null];

    /** 外部按需取面板脚本，面板还没创建时返回 null */
    get property(): ElvesProperty | null {
        return this._nodes[DetailTab.Property]?.getComponent(ElvesProperty) ?? null;
    }
    get equipment(): ElvesEquipment | null {
        return this._nodes[DetailTab.Equipment]?.getComponent(ElvesEquipment) ?? null;
    }
    get merge(): ElvesMerge | null {
        return this._nodes[DetailTab.Merge]?.getComponent(ElvesMerge) ?? null;
    }

    protected onLoad() {
        // 必须在 DetailTabs.start() 之前挂回调，否则会错过首次选中
        if (this.detailTabs) {
            this.detailTabs.onTabChanged = (index) => this.showPanel(index);
        }

        if(this.challengeButton){
            this.challengeButton.node.on(Button.EventType.CLICK, () =>{
               SceneNavigatorManager.push('Challenge');
            }, this);
        }

        if(this.mineButton){
            this.mineButton.node.on(Button.EventType.CLICK, () =>{
               SceneNavigatorManager.push('Mining');
            }, this);
        }
    }

    protected onDestroy() {
        if (this.detailTabs) this.detailTabs.onTabChanged = null;
        this._nodes = [null, null, null];
    }

    // ---------------- 对外接口 ----------------

    /** 代码切页签：this.switchTab(DetailTab.Merge) */
    switchTab(tab: DetailTab) {
        this.detailTabs?.select(tab);
    }

    // ---------------- 内部 ----------------

    private getPrefab(index: number): Prefab | null {
        switch (index) {
            case DetailTab.Property:  return this.elfPropertyPrefab;
            case DetailTab.Equipment: return this.elfEquipmentPrefab;
            case DetailTab.Merge:     return this.elfMergePrefab;
        }
        return null;
    }

    /** 显示指定面板（首次才实例化），隐藏其余面板 */
    private showPanel(index: number) {
        if (!this.contentRoot) {
            console.warn('[ElvesDetail] contentRoot 未绑定（page/content）');
            return;
        }

        if (!this._nodes[index]) {
            const prefab = this.getPrefab(index);
            if (!prefab) return;
            const node = instantiate(prefab);
            node.parent = this.contentRoot;
            this._nodes[index] = node;
        }

        this._nodes.forEach((n, i) => {
            if (n && n.isValid) n.active = i === index;
        });
    }
}