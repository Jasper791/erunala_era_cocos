import { _decorator, CCInteger, Component, Label } from 'cc';
import { ActiveBoxBar } from './ActiveBoxBar';
import { BoxState } from './ActiveBoxItem';
const { ccclass, property } = _decorator;

/** 界面数据 */
export interface MyInfoData {
    level: number;       // 赛季等级,如 60
    point: number;       // 积分,如 1000
    rank: number;        // 排名,如 66;<=0 表示未上榜
    power: number;       // 战力,如 246800
    active: number;      // 当前活跃度,如 60
    claimed?: number[];  // 已领取的宝箱下标(即 boxNeeds 中的序号),如 [0, 1]
}

/**
 * 我的信息面板,挂在 my-info 预制体根节点上
 *
 * 节点结构:
 *   my-info
 *   ├─ top
 *   │   ├─ active-tag        (等级徽章,内含等级数字 Label)
 *   │   └─ ActiveBoxBar      (进度条 + 宝箱)
 *   └─ bottom
 *       ├─ point             (积分 Label)
 *       ├─ rank-num          (排名 Label)
 *       └─ zhanhouli         (战力,内含数字 Label)
 *
 * 用法:
 *   info.setData({ level: 60, point: 1000, rank: 66, power: 246800, active: 60, claimed: [0] }, false);
 *   info.onBoxClick = (index, threshold, state) => {
 *       if (state === BoxState.Claimable) {
 *           // 请求服务器成功后:
 *           info.claimBox(index, () => { ... });
 *       }
 *   };
 */
@ccclass('MyInfo')
export class MyInfo extends Component {
    @property({ type: Label, tooltip: 'active-tag 里的等级数字' })
    levelLabel: Label = null!;

    @property({ type: ActiveBoxBar, tooltip: 'top/ActiveBoxBar' })
    activeBoxBar: ActiveBoxBar = null!;

    @property({ type: Label, tooltip: 'bottom/point' })
    pointLabel: Label = null!;

    @property({ type: Label, tooltip: 'bottom/rank-num' })
    rankLabel: Label = null!;

    @property({ type: Label, tooltip: 'bottom/zhanhouli 里的战力数字' })
    powerLabel: Label = null!;

    @property({ type: [CCInteger], tooltip: '各宝箱所需活跃值,按顺序,下标即宝箱 id' })
    boxNeeds: number[] = [25, 50, 75, 100];

    /** 宝箱点击回调(任意状态):下标、所需活跃值、当前状态 */
    onBoxClick: ((index: number, threshold: number, state: BoxState) => void) | null = null;

    private _data: MyInfoData | null = null;

    onLoad() {
        this._ensureSetup();
    }

    /** 保证 ActiveBoxBar 已 setup(setData 可能早于 onLoad 被调用) */
    private _ensureSetup() {
        if (this.activeBoxBar.isReady) return;
        this.activeBoxBar.onBoxClick = (id, need, state) => this.onBoxClick?.(id, need, state);
        this.activeBoxBar.setup(this.boxNeeds.map((need, i) => ({ id: i, need })));
    }

    /**
     * 刷新整个面板
     * @param animate 进度条是否播放增长动画,首次进入建议 false
     */
    setData(data: MyInfoData, animate = true) {
        this._ensureSetup();
        this._data = data;

        this.levelLabel.string = `${data.level}`;
        this._renderStats(data.point, data.rank, data.power);

        this.activeBoxBar.refresh(data.active, data.claimed ?? [], animate);
    }

    /** 只更新积分 / 排名 / 战力 */
    setStats(point: number, rank: number, power: number) {
        if (!this._data) return;
        this._data.point = point;
        this._data.rank = rank;
        this._data.power = power;
        this._renderStats(point, rank, power);
    }

    /** 领取成功后调用:播放开箱动画,并记录已领取 */
    claimBox(index: number, onDone?: () => void) {
        if (this._data) {
            this._data.claimed = this._data.claimed ?? [];
            if (this._data.claimed.indexOf(index) < 0) this._data.claimed.push(index);
        }
        this.activeBoxBar.claimBox(index, onDone);
    }

    private _renderStats(point: number, rank: number, power: number) {
        this.pointLabel.string = `积分:${point}`;
        this.rankLabel.string = rank > 0 ? `排名:${rank}` : '排名:未上榜';
        this.powerLabel.string = `${power}`;
    }
}
