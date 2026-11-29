import {
    _decorator, Component, Node, Label, Sprite, SpriteFrame, ProgressBar,
    Button, Toggle, instantiate, assetManager, ImageAsset, Texture2D,
} from 'cc';
const { ccclass, property } = _decorator;

/** 玩家数据 */
export interface ChallengePlayer {
    uid: string;
    nickname: string;
    avatarUrl: string;   // 头像地址（可为空，使用占位图）
    power: number;       // 战斗力
    point: number;       // 积分
    rank?: number;
}

/** 自己的数据 */
export interface MyInfo {
    level: number;
    power: number;
    point: number;
    rank: number;
}

@ccclass('SpriteChallenge')
export class SpriteChallenge extends Component {
    // ---------- Header ----------
    @property({ type: Label, tooltip: 'Header/count-down/time' })
    timeLabel: Label = null!;

    @property({ type: [Node], tooltip: 'rank-top3 下的 3 个 rank-top-item' })
    topItems: Node[] = [];

    @property({ type: Button, tooltip: 'right-btns/fangshou-btn 防守' })
    defendBtn: Button = null!;

    @property({ type: Button, tooltip: 'right-btns/duizhan-record-btn 对战记录' })
    recordBtn: Button = null!;

    // ---------- Top（活跃宝箱进度） ----------
    @property({ type: ProgressBar, tooltip: 'top/ActiveBoxBar/ProgressBar' })
    activeBar: ProgressBar = null!;

    // ---------- Bottom（我的信息） ----------
    @property({ type: Label, tooltip: 'bottom/point 积分' })
    myPointLabel: Label = null!;

    @property({ type: Label, tooltip: 'bottom/rank-num 排名' })
    myRankLabel: Label = null!;

    @property({ type: Label, tooltip: 'bottom/zhanhouli/zhanouli-num 战斗力' })
    myPowerLabel: Label = null!;

    @property({ type: Label, tooltip: '头像旁的等级 Label（图中 60），可选' })
    myLevelLabel: Label = null!;

    // ---------- 列表 ----------
    @property({ type: Node, tooltip: 'player-list 节点（需带 Layout，父节点）' })
    playerList: Node = null!;

    @property({ type: Node, tooltip: 'player-list/player-item 作为模板' })
    playerItemTpl: Node = null!;

    // ---------- Footer ----------
    @property({ type: Toggle, tooltip: 'content-footer/pass-toggle 跳过战斗' })
    skipToggle: Toggle = null!;

    @property({ type: Button, tooltip: 'content-footer/genhuan-duishou-btn 更换对手' })
    changeBtn: Button = null!;

    @property({ type: Label, tooltip: '今日免费 Label（显示 3/3）' })
    freeLabel: Label = null!;

    @property({ type: SpriteFrame, tooltip: '头像占位图（可选）' })
    defaultAvatar: SpriteFrame = null!;

    // ---------- 状态 ----------
    private _freeCount = 3;
    private _maxFree = 3;
    private _endTime = 0;                  // 活动结束时间戳(ms)
    private _timerAcc = 0;
    private _opponents: ChallengePlayer[] = [];
    private _itemPool: Node[] = [];
    private _skipBattle = false;

    // =====================================================
    onLoad() {
        if (this.playerItemTpl) this.playerItemTpl.active = false;

        this.defendBtn?.node.on(Button.EventType.CLICK, this.onClickDefend, this);
        this.recordBtn?.node.on(Button.EventType.CLICK, this.onClickRecord, this);
        this.changeBtn?.node.on(Button.EventType.CLICK, this.onClickChange, this);
        this.skipToggle?.node.on(Toggle.EventType.TOGGLE, this.onToggleSkip, this);
    }

    start() {
        this.loadData();
    }

    onDestroy() {
        this.defendBtn?.node.off(Button.EventType.CLICK, this.onClickDefend, this);
        this.recordBtn?.node.off(Button.EventType.CLICK, this.onClickRecord, this);
        this.changeBtn?.node.off(Button.EventType.CLICK, this.onClickChange, this);
        this.skipToggle?.node.off(Toggle.EventType.TOGGLE, this.onToggleSkip, this);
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
    // 数据：这里用的是模拟数据，接入后端时替换 loadData 内部即可
    // =====================================================
    private loadData() {
        const my: MyInfo = { level: 60, power: 246800, point: 1000, rank: 66 };
        const top3: ChallengePlayer[] = [
            { uid: '1', nickname: '玩家昵称', avatarUrl: '', power: 888888, point: 3000, rank: 1 },
            { uid: '2', nickname: '玩家昵称', avatarUrl: '', power: 888888, point: 2800, rank: 2 },
            { uid: '3', nickname: '玩家昵称', avatarUrl: '', power: 888888, point: 2600, rank: 3 },
        ];
        const opponents: ChallengePlayer[] = [
            { uid: '11', nickname: '玩家昵称', avatarUrl: '', power: 12345, point: 1000 },
            { uid: '12', nickname: '玩家昵称', avatarUrl: '', power: 23456, point: 1100 },
            { uid: '13', nickname: '玩家昵称', avatarUrl: '', power: 34567, point: 1200 },
        ];

        this._endTime = Date.now() + (5 * 24 + 16) * 3600 * 1000; // 5天16小时
        this._freeCount = 3;

        this.refreshCountdown();
        this.renderMyInfo(my);
        this.renderTop3(top3);
        this.renderOpponents(opponents);
        this.setActiveProgress(0.4);
        this.refreshFree();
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

    private renderMyInfo(my: MyInfo) {
        if (this.myLevelLabel) this.myLevelLabel.string = `${my.level}`;
        if (this.myPowerLabel) this.myPowerLabel.string = `${my.power}`;
        if (this.myPointLabel) this.myPointLabel.string = `积分：${my.point}`;
        if (this.myRankLabel) this.myRankLabel.string = `排名：${my.rank}`;
    }

    private renderTop3(list: ChallengePlayer[]) {
        this.topItems.forEach((item, i) => {
            const data = list[i];
            item.active = !!data;
            if (!data) return;

            this.setLabel(item, 'Label', data.nickname);
            this.setLabel(item, 'zhandouli-wrap/Label', `${data.power}`);
            this.setAvatar(item.getChildByName('avart'), data.avatarUrl);
            // top-flag：如需按名次切换皇冠图，在此根据 i 设置 SpriteFrame
        });
    }

    private renderOpponents(list: ChallengePlayer[]) {
        this._opponents = list;

        // 回收旧节点
        this._itemPool.forEach(n => (n.active = false));

        list.forEach((data, i) => {
            let item = this._itemPool[i];
            if (!item) {
                item = instantiate(this.playerItemTpl);
                item.parent = this.playerList;
                this._itemPool.push(item);
            }
            item.active = true;
            this.fillPlayerItem(item, data);
        });
    }

    private fillPlayerItem(item: Node, data: ChallengePlayer) {
        this.setLabel(item, 'nickname-wrap/nick-name', data.nickname);
        this.setLabel(item, 'zhandouli/zhandou-num', `${data.power}`);
        this.setLabel(item, 'point-num', `积分：${data.point}`);
        this.setAvatar(item.getChildByName('avart'), data.avatarUrl);

        // 挑战按钮：先解绑再绑定，避免对象池复用导致重复监听
        const btnNode = item.getChildByName('btn-tiaozhan');
        if (btnNode) {
            btnNode.off(Button.EventType.CLICK);
            btnNode.on(Button.EventType.CLICK, () => this.onClickChallenge(data), this);
        }
    }

    private setActiveProgress(p: number) {
        if (this.activeBar) this.activeBar.progress = Math.min(1, Math.max(0, p));
    }

    private refreshFree() {
        if (this.freeLabel) {
            this.freeLabel.string = `今日免费：${this._freeCount}/${this._maxFree}`;
        }
    }

    // =====================================================
    // 交互
    // =====================================================
    private onClickChallenge(target: ChallengePlayer) {
        console.log(`[SpriteChallenge] 挑战 ${target.nickname}(${target.uid}) 跳过战斗=${this._skipBattle}`);

        if (this._freeCount > 0) {
            this._freeCount--;
            this.refreshFree();
        } else {
            // TODO: 免费次数用完，扣道具/弹窗提示
            console.warn('今日免费次数已用完');
            return;
        }

        // TODO: 发起战斗请求；this._skipBattle 为 true 时直接展示结算
    }

    private onClickChange() {
        // TODO: 请求后端换一批对手，这里用随机数据模拟
        const list: ChallengePlayer[] = this._opponents.map((p, i) => ({
            ...p,
            uid: `${Date.now()}_${i}`,
            power: Math.floor(10000 + Math.random() * 90000),
            point: 1000 + Math.floor(Math.random() * 500),
        }));
        this.renderOpponents(list);
    }

    private onClickDefend() {
        console.log('[SpriteChallenge] 打开防守阵容');
        // TODO: 打开防守界面
    }

    private onClickRecord() {
        console.log('[SpriteChallenge] 打开对战记录');
        // TODO: 打开对战记录界面
    }

    private onToggleSkip(toggle: Toggle) {
        this._skipBattle = toggle.isChecked;
    }

    // =====================================================
    // 工具
    // =====================================================
    private pad(n: number) {
        return n < 10 ? `0${n}` : `${n}`;
    }

    /** 按相对路径设置 Label 文字，如 'nickname-wrap/nick-name' */
    private setLabel(root: Node, path: string, text: string) {
        let node: Node | null = root;
        for (const name of path.split('/')) {
            node = node?.getChildByName(name) ?? null;
        }
        const label = node?.getComponent(Label);
        if (label) label.string = text;
    }

    /** 设置头像：有 url 则远程加载，否则保持占位图 */
    private setAvatar(node: Node | null, url: string) {
        if (!node) return;
        const sprite = node.getComponent(Sprite);
        if (!sprite) return;

        if (!url) {
            if (this.defaultAvatar) sprite.spriteFrame = this.defaultAvatar;
            return;
        }
        assetManager.loadRemote<ImageAsset>(url, (err, img) => {
            if (err || !img || !sprite.isValid) return;
            const tex = new Texture2D();
            tex.image = img;
            const sf = new SpriteFrame();
            sf.texture = tex;
            sprite.spriteFrame = sf;
        });
    }
}
