import { _decorator, Component, Label, Sprite, Button, SpriteFrame } from 'cc';
const { ccclass, property } = _decorator;

export interface MiningPet {
    id: number;
    name: string;
    level: number;
    type: 'pet' | 'equip';      // 精灵 / 装备
    icon?: SpriteFrame;         // 图标 (加载完成后才有)
    imageUrl?: string;          // 服务器图片地址
    resourceId?: string;        // 本地精灵资源编号, 服务器图片失败时使用
    isMining: boolean;          // 是否正在挖矿
    startTime: number;          // 开始挖矿时间戳(ms), 0 表示未知
    reward: string;             // 例如 "100ERA、100ERG"
    power?: number;             // 算力 (真实接口数据才有)
}

/** 时长格式化: 0天20时20分 */
export function formatDuration(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    return `${d}天${h}时${m}分`;
}

/** 「挖矿中」列表的一行, 挂在 miningItemPrefab 根节点 */
@ccclass('MiningItem')
export class MiningItem extends Component {
    @property(Sprite) iconSprite: Sprite = null!;
    @property(Label) levelLabel: Label = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Label) timeLabel: Label = null!;
    @property(Label) rewardLabel: Label = null!;
    @property(Button) stopBtn: Button = null!;     // 停挖
    @property(Button) harvestBtn: Button = null!;  // 收获

    public data: MiningPet = null!;
    private _onStop: ((d: MiningPet) => void) | null = null;
    private _onHarvest: ((d: MiningPet) => void) | null = null;

    onLoad() {
        this.stopBtn.node.on(Button.EventType.CLICK, () => this._onStop?.(this.data), this);
        this.harvestBtn.node.on(Button.EventType.CLICK, () => this._onHarvest?.(this.data), this);
    }

    setData(data: MiningPet, cbs: { onStop?: (d: MiningPet) => void; onHarvest?: (d: MiningPet) => void }) {
        this.data = data;
        this._onStop = cbs.onStop ?? null;
        this._onHarvest = cbs.onHarvest ?? null;

        if (data.icon) this.setIcon(data.icon);
        if (this.levelLabel) this.levelLabel.string = String(data.level);
        if (this.nameLabel) this.nameLabel.string = data.name;
        if (this.rewardLabel) {
            this.rewardLabel.string = data.power !== undefined ? `算力: ${data.power}` : `收益: ${data.reward}`;
        }
        this.refreshTime();
    }

    /** 更新头像 (图片异步加载完成后调用) */
    setIcon(frame: SpriteFrame) {
        if (!this.iconSprite) return;
        // 固定为预制体里设置的大小, 避免服务器图片按原图尺寸撑大
        this.iconSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this.iconSprite.spriteFrame = frame;
    }

    /** 每秒调用刷新时长 */
    refreshTime() {
        if (!this.data || !this.timeLabel) return;
        this.timeLabel.string = this.data.startTime > 0
            ? `时长: ${formatDuration(Date.now() - this.data.startTime)}`
            : '时长: --';
    }
}
