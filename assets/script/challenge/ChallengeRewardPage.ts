import { _decorator, Component, Node, Label, Prefab, ScrollView, SpriteFrame, instantiate } from 'cc';
import { ChallengeRewardItem, ChallengeRewardData } from '../../resources/prefab-resource/chanllenge/challenge-reward-item/ChallengeRewardItem';
import { EquipmentItem, EquipmentData } from '../../resources/prefab-resource/equipment/EquipmentItem';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
const { ccclass, property } = _decorator;

@ccclass('ChallengeRewardPage')
export class ChallengeRewardPage extends Component {
    @property({ type: ScrollView, tooltip: '奖励列表 (body/ScrollView)' })
    scrollView: ScrollView = null!;

    @property({ type: Prefab, tooltip: '奖励行预制体 (challenge-reward-item)' })
    itemPrefab: Prefab = null!;


    @property({ tooltip: '【调试】没有真实数据时，进入页面自动填充测试数据' })
    useMockData = true;

    @property({
        type: [SpriteFrame],
        tooltip: '【调试】测试数据用的装备图标，不配则只显示背景',
    })
    mockIcons: SpriteFrame[] = [];

    private _rows: ChallengeRewardItem[] = [];
    private _data: ChallengeRewardData[] = [];
    // private _itemClickCallback: ((item: EquipmentItem, data: EquipmentData) => void) | null = null;

    start() {
        if (this.useMockData && this._data.length === 0) {
            this.setData(this.buildMockData());
        }
    }

    /** 设置奖励列表数据并刷新 */
    setData(list: ChallengeRewardData[]) {
        this._data = list;
        this.refreshList();
    }

    /** 点击某个奖励装备的回调（如弹出装备详情） */
    // setItemClickCallback(cb: (item: EquipmentItem, data: EquipmentData) => void) {
    //     this._itemClickCallback = cb;
    //     this._rows.forEach(row => row.setItemClickCallback(cb));
    // }

    /** 回到列表顶部 */
    scrollToTop(duration = 0) {
        this.scrollView?.scrollToTop(duration);
    }

    private refreshList() {
        const content = this.scrollView?.content;
        if (!content || !this.itemPrefab) return;

        // 不够就创建，已有的复用
        while (this._rows.length < this._data.length) {
            const node = instantiate(this.itemPrefab);
            node.parent = content;
            const row = node.getComponent(ChallengeRewardItem)!;
            // if (this._itemClickCallback) {
            //     row.setItemClickCallback(this._itemClickCallback);
            // }
            this._rows.push(row);
        }

        this._rows.forEach((row, i) => {
            const data = this._data[i];
            if (!data) {
                row.node.active = false;
                return;
            }
            row.node.active = true;
            row.setData(data);
        });

        this.scrollToTop();
    }

    // 排行榜
    private goToRank() {
        SceneNavigatorManager.push('SpriteChallengeRanking');   // TODO: 替换为实际的场景名
        console.log('[ChallengeRewardPage] 打开排行榜');
    }
    
    // 挑战
    private goToChallenge() {
        SceneNavigatorManager.push('SpriteChallenge');   // TODO: 替换为实际的场景名
        console.log('[ChallengeRewardPage] 打开挑战');
    }

    // ---------------- 测试数据 ----------------
    private buildMockData(): ChallengeRewardData[] {
        const rewards = (count: number, level: number): EquipmentData[] =>
            Array.from({ length: count }, (_, i) => ({
                id: i + 1,
                icon: this.mockIcons.length > 0 ? this.mockIcons[i % this.mockIcons.length] : undefined,
                level,
                stars: 0,
            }));

        return [
            { rankStart: 1, rewards: rewards(2, 3) },
            { rankStart: 2, rewards: rewards(2, 3) },
            { rankStart: 3, rewards: rewards(2, 2) },
            { rankStart: 4, rankEnd: 5, rewards: rewards(2, 2) },
            { rankStart: 6, rankEnd: 10, rewards: rewards(2, 1) },
            { rankStart: 11, rankEnd: 50, rewards: rewards(2, 1) },
            { rankStart: 51, rankEnd: 100, rewards: rewards(2, 1) },
        ];
    }
    
}
