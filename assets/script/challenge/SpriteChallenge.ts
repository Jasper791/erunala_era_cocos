import {
    _decorator, Component, Node, Label, Button, Toggle,
    Prefab, instantiate,
} from 'cc';
import { MyInfo, MyInfoData } from '../../resources/prefab-resource/chanllenge/spriteChallegeComponents/MyInfo';
import { PlayerItem, PlayerData } from '../../resources/prefab-resource/chanllenge/spriteChallegeComponents/PlayerItem';
import { BoxState } from '../../resources/prefab-resource/chanllenge/spriteChallegeComponents/ActiveBoxItem';
import { RankTopItem } from '../../resources/prefab-resource/chanllenge/spriteChallegeComponents/RankTopItem';
import { ChallengeRecordData, ChallengeRecordItem } from '../../resources/prefab-resource/chanllenge/chanllenge-record-item/ChallengeRecordItem';
import { ListPopupManager } from '../../resources/prefab-resource/popup-summary/list-pupop/ListPopupManager';
import { SceneNavigatorManager } from '../../script/common/sceneNavigator/SceneNavigatorManager';
const { ccclass, property } = _decorator;

@ccclass('SpriteChallenge')
export class SpriteChallenge extends Component {
    // ---------- Header ----------
    @property({ type: Label, tooltip: 'Header/count-down/time' })
    timeLabel: Label = null!;

    @property({ type: [RankTopItem], tooltip: 'rank-top3 下 3 个 rank-top-item 节点上的 RankTopItem 组件（按第1、2、3名顺序）' })
    topItems: RankTopItem[] = [];

    @property({ type: Button, tooltip: 'right-btns/fangshou-btn 防守' })
    defendBtn: Button = null!;

    @property({ type: Button, tooltip: 'right-btns/duizhan-record-btn 对战记录' })
    recordBtn: Button = null!;

    // ---------- 我的信息（my-info 预制体实例） ----------
    @property({ type: MyInfo, tooltip: 'my-info-wrap 下 my-info 预制体根节点上的 MyInfo 组件' })
    myInfo: MyInfo = null!;

    // ---------- 列表（player-item 预制体） ----------
    @property({ type: Node, tooltip: 'ScrollView/view/content，需带 Layout' })
    listContent: Node = null!;

    @property({ type: Prefab, tooltip: 'player-item 预制体' })
    playerItemPrefab: Prefab = null!;

    // ---------- Footer ----------
    @property({ type: Toggle, tooltip: 'content-footer/pass-toggle 跳过战斗' })
    skipToggle: Toggle = null!;

    @property({ type: Button, tooltip: 'content-footer/genhuan-duishou-btn 更换对手' })
    changeBtn: Button = null!;

    @property({ type: Label, tooltip: '今日免费 Label' })
    freeLabel: Label = null!;

    // ---------- 状态 ----------
    private _freeCount = 3;
    private _maxFree = 3;
    private _endTime = 0;
    private _timerAcc = 0;
    private _skipBattle = false;
    private _opponents: PlayerData[] = [];
    private _items: PlayerItem[] = [];   // 复用的列表项

    // =====================================================
    onLoad() {
        this.defendBtn?.node.on(Button.EventType.CLICK, this.onClickDefend, this);
        this.recordBtn?.node.on(Button.EventType.CLICK, this.onClickRecord, this);
        this.changeBtn?.node.on(Button.EventType.CLICK, this.onClickChange, this);
        this.skipToggle?.node.on(Toggle.EventType.TOGGLE, this.onToggleSkip, this);

        // 宝箱点击（MyInfo 转发自 ActiveBoxBar）
        this.myInfo.onBoxClick = this.onClickBox.bind(this);
    }

    start() {
        this.loadData();
    }

    onDestroy() {
        this.defendBtn?.node?.off(Button.EventType.CLICK, this.onClickDefend, this);
        this.recordBtn?.node?.off(Button.EventType.CLICK, this.onClickRecord, this);
        this.changeBtn?.node?.off(Button.EventType.CLICK, this.onClickChange, this);
        this.skipToggle?.node?.off(Toggle.EventType.TOGGLE, this.onToggleSkip, this);
    }

    update(dt: number) {
        if (this._endTime <= 0) return;
        this._timerAcc += dt;
        if (this._timerAcc >= 1) {
            this._timerAcc = 0;
            this.refreshCountdown();
        }
    }

    // =====================================================
    // 数据：模拟数据，接入后端时替换 loadData 内部即可
    // =====================================================
    private loadData() {
        const my = { level: 99, point: 7777, rank: 11, power: 123456, active: 100, claimed: [0] };
        const top3 = [
            { id: '1', nickname: 'AAA', power: 111, point: 1 },
            { id: '2', nickname: 'BBB', power: 222, point: 1 },
            { id: '3', nickname: 'CCC', power: 333, point: 1 },
        ];
        const opponents = [
            { id: '11', nickname: '对手1', power: 5551, point: 9001 },
            { id: '12', nickname: '对手2', power: 5552, point: 9002 },
            { id: '13', nickname: '对手3', power: 5553, point: 9003 },
        ];

        this._endTime = Date.now() + (5 * 24 + 16) * 3600 * 1000;
        this._freeCount = 3;

        this.refreshCountdown();
        this.myInfo.setData(my, false);      // 首次进入不播放动画
        this.renderTop3(top3);
        this.renderOpponents(opponents);
        this.refreshFree();
        console.log('[SC] topItems', this.topItems.length,
            'listContent', !!this.listContent,
            'prefab', !!this.playerItemPrefab,
            'myInfo', !!this.myInfo);
    }

    // =====================================================
    // 渲染
    // =====================================================
    private refreshCountdown() {
        const left = Math.max(0, this._endTime - Date.now());
        const s = Math.floor(left / 1000);
        const d = Math.floor(s / 86400);
        const h = Math.floor((s % 86400) / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        if (this.timeLabel) {
            this.timeLabel.string = d > 0
                ? `${d}天${h}小时`
                : `${this.pad(h)}:${this.pad(m)}:${this.pad(sec)}`;
        }
        if (left <= 0) this._endTime = 0;
    }

    private renderTop3(list: PlayerData[]) {
        this.topItems.forEach((item, i) => {
            if (!item) return;
            const data = list[i];
            item.node.active = !!data;
            if (!data) return;
            item.setData({
                rank: i + 1,
                nickName: data.nickname,
                power: data.power,
                // 如果 PlayerData 里有头像字段，这里会自动带上
                avatar: (data as PlayerData & { avatar?: string }).avatar,
            });
        });
    }

    private renderOpponents(list: PlayerData[]) {
        this._opponents = list;

        // 不够就创建，够了就复用
        while (this._items.length < list.length) {
            const node = instantiate(this.playerItemPrefab);
            const comp = node.getComponent(PlayerItem);
            if (!comp) {
                console.error('[SpriteChallenge] player-item 预制体根节点缺少 PlayerItem 组件');
                node.destroy();
                return;
            }
            node.parent = this.listContent;
            this._items.push(comp);
        }

        this._items.forEach((comp, i) => {
            const data = list[i];
            comp.node.active = !!data;
            if (data) comp.setData(data, this.onClickChallenge.bind(this));
        });
    }

    private refreshFree() {
        if (this.freeLabel) {
            this.freeLabel.string = `${this._freeCount}/${this._maxFree}`;
        }
    }

    // =====================================================
    // 交互
    // =====================================================
    private onClickBox(index: number, threshold: number, state: BoxState) {
        console.log(`[SpriteChallenge] 点击宝箱 #${index} 阈值=${threshold} 状态=${state}`);
        // TODO: 如果是"可领取"状态，请求后端，成功后：
        // this.myInfo.claimBox(index, () => { /* 展示奖励 */ });
    }

    private onClickChallenge(target: PlayerData) {
        console.log(`[SpriteChallenge] 挑战 ${target.nickname}(${target.id}) 跳过战斗=${this._skipBattle}`);

        if (this._freeCount <= 0) {
            // TODO: 免费次数用完，扣道具/弹窗提示
            console.warn('今日免费次数已用完');
            return;
        }
        this._freeCount--;
        this.refreshFree();

        // TODO: 发起战斗请求；战斗结束后刷新我的信息：
        // this.myInfo.setStats(newPoint, newRank, newPower);
    }

    private onClickChange() {
        // TODO: 请求后端换一批对手，这里用随机数据模拟
        const list: PlayerData[] = this._opponents.map((p, i) => ({
            ...p,
            id: `${Date.now()}_${i}`,
            power: Math.floor(10000 + Math.random() * 90000),
            point: 1000 + Math.floor(Math.random() * 500),
        }));
        this.renderOpponents(list);
    }

    private onClickDefend() {
        console.log('[SpriteChallenge] 打开防守阵容');
    }

    private async onClickRecord() {
        // 回放按钮回调（item 由弹窗实例化，通过静态属性传入）
        // ChallengeRecordItem.videoHandler = (data) => {
        //     console.log('[SpriteChallenge] 播放回放', data);
        //     // TODO: 打开回放
        // };

        // TODO: 接入后端后替换为请求结果
        let page = 1;
        const records = this.mockRecords(10);

        await ListPopupManager.show<ChallengeRecordData>({
            // 弹窗预制体路径已写在 ListPopupManager.prefabPath，这里只传 item 预制体
            itemPrefabPath: 'prefab-resource/chanllenge/chanllenge-record-item/challenge-record-item',
            title: '对战记录',
            items: records,
            onLoadMore: async () => {
                page++;
                if (page > 3) return [];          // 返回 [] 表示没有更多
                return this.mockRecords(10);      // TODO: await api.fetchRecords(page)
            },
            onClose: () => {
                // ChallengeRecordItem.videoHandler = null;
            },
        });
    }

    private onToggleSkip(toggle: Toggle) {
        this._skipBattle = toggle.isChecked;
    }

    private goToRank() {
        SceneNavigatorManager.push('SpriteChallengeRanking');   // TODO: 替换为实际的场景名
        console.log('[SpriteChallenge] 打开排行榜');
    }
       

    private goToRewards() {
        SceneNavigatorManager.push('SpriteChallengeReward'); // TODO: 替换为实际的场景名
        console.log('[SpriteChallenge] 奖励');
    }

    // =====================================================
    // 工具
    // =====================================================
    /** 模拟对战记录，对应截图样式 */
    private mockRecords(n: number): ChallengeRecordData[] {
        return Array.from({ length: n }, (_, i) => {
            const win = i % 2 === 0;
            return {
                isWin: win,
                time: '2026-11-08 18:31:35',
                nickName: '玩家昵称A',
                zhandou: 246800,
                point: 936,
                damage: win ? 34 : -34,
                hasVideo: true,
            };
        });
    }

    private pad(n: number) {
        return n < 10 ? `0${n}` : `${n}`;
    }
}