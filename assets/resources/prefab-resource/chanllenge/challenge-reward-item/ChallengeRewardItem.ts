import { _decorator, Component, Node, Label, Sprite, SpriteFrame, Prefab, instantiate } from 'cc';
import { EquipmentItem, EquipmentData } from '../../equipment/EquipmentItem';
const { ccclass, property } = _decorator;

export interface ChallengeRewardData {
    rankStart: number;            // 起始名次（1、2、3、4、6、11、51 ...）
    rankEnd?: number;             // 结束名次（不传或等于 rankStart 表示单名次，如 4-5 传 5）
    rewards: EquipmentData[];     // 奖励装备列表
}

@ccclass('ChallengeRewardItem')
export class ChallengeRewardItem extends Component {
    @property({ type: Sprite, tooltip: '行背景 (bg)' })
    bg: Sprite = null!;

    @property({ type: Label, tooltip: '名次文字 (left-column/rank-num)' })
    rankNum: Label = null!;

    @property({ type: Sprite, tooltip: '【可选】前三名奖牌图标，不用奖牌可不配' })
    rankIcon: Sprite | null = null;

    @property({ type: Node, tooltip: '奖励列表容器 (list-wrap)，建议挂 Layout 组件' })
    listWrap: Node = null!;

    @property({ type: Prefab, tooltip: '装备预制体 (EquipmentItem)' })
    equipmentPrefab: Prefab = null!;

    @property({
        type: [SpriteFrame],
        tooltip: '背景图：第 0/1/2 项对应第 1/2/3 名，第 3 项为其余名次',
    })
    rankBgFrames: SpriteFrame[] = [];

    @property({
        type: [SpriteFrame],
        tooltip: '【可选】奖牌图：第 0/1/2 项对应第 1/2/3 名',
    })
    rankIconFrames: SpriteFrame[] = [];

    private _data: ChallengeRewardData | null = null;
    private _items: EquipmentItem[] = [];   // 已创建的装备 item，刷新时复用
    private _itemClickCallback: ((item: EquipmentItem, data: EquipmentData) => void) | null = null;

    get data() { return this._data; }

    /** 设置数据并刷新整行 */
    setData(data: ChallengeRewardData) {
        this._data = data;
        this.refreshRank(data);
        this.refreshRewards(data.rewards ?? []);
    }

    /** 点击某个奖励装备的回调（如需弹出详情） */
    setItemClickCallback(cb: (item: EquipmentItem, data: EquipmentData) => void) {
        this._itemClickCallback = cb;
    }

    private refreshRank(data: ChallengeRewardData) {
        const start = data.rankStart;
        const end = data.rankEnd ?? start;
        const isTop3 = start >= 1 && start <= 3 && end === start;

        // 背景：前三名各一张，其余共用最后一张
        if (this.bg && this.rankBgFrames.length > 0) {
            const idx = isTop3 ? start - 1 : 3;
            const frame = this.rankBgFrames[Math.min(idx, this.rankBgFrames.length - 1)];
            if (frame) this.bg.spriteFrame = frame;
        }

        // 前三名：显示奖牌图标（如果配置了），其余显示文字
        const useIcon = isTop3 && !!this.rankIcon && !!this.rankIconFrames[start - 1];
        if (this.rankIcon) {
            this.rankIcon.node.active = useIcon;
            if (useIcon) this.rankIcon.spriteFrame = this.rankIconFrames[start - 1];
        }
        if (this.rankNum) {
            this.rankNum.node.active = !useIcon;
            this.rankNum.string = end !== start ? `${start}-${end}` : `${start}`;
        }
    }

    private refreshRewards(rewards: EquipmentData[]) {
        if (!this.listWrap || !this.equipmentPrefab) return;

        // 不够就创建
        while (this._items.length < rewards.length) {
            const node = instantiate(this.equipmentPrefab);
            node.parent = this.listWrap;
            const item = node.getComponent(EquipmentItem)!;
            this._items.push(item);
        }

        // 刷新数据 / 隐藏多余的
        this._items.forEach((item, i) => {
            const reward = rewards[i];
            if (!reward) {
                item.node.active = false;
                return;
            }
            item.node.active = true;
            // 奖励展示用：不可勾选
            item.setData({ ...reward, checkable: false, checked: false });
            item.setClickCallback(() => this._itemClickCallback?.(item, reward));
        });
    }
}
