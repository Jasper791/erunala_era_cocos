import { _decorator, Component, Label, Sprite, Button } from 'cc';
import { ImageLoader } from '../../../common/util/resource/ImageLoader';
import { getConfig } from '../../../common/Config';
const { ccclass, property } = _decorator;

export interface MiningPet {
    id: string;                 // 链上 tokenId, 禁止转 Number
    name: string;
    level?: number;             // 稀有度等级 rarityTier, 缺失时不显示
    type: 'pet' | 'equip';      // 精灵 / 装备
    imageUrl?: string;          // 接口返回的图片
    resourceId?: string;        // 本地精灵资源编号, 服务器图片失败时使用
    isMining: boolean;          // 是否正在挖矿
    startTime: number;          // 开始挖矿时间戳(ms), 0 表示未知
    power?: string;             // 算力 (仅挖矿中)
    pendingText?: string;       // 待领取收益, 如 "10.25ERA"; 传了就显示收益, 不传显示算力
    canStake?: boolean;         // 是否可质押 (仅背包)
    reason?: string;            // 不可质押的原因 (仅背包)
    isUse?: boolean;            // 挖矿中 / 已佩戴 (仅背包)
}

/** 头像来源, 给 ImageLoader 依次尝试: 接口图片 -> 本地头像 */
export function petImageSources(pet: MiningPet): string[] {
    const sources: string[] = [];
    if (pet.imageUrl) sources.push(pet.imageUrl);
    if (pet.resourceId) sources.push(`elves-resource/${pet.resourceId}/avatar/spriteFrame`);
    return sources;
}

/** tokenId -> 本地精灵资源编号: 优先用已加载的精灵数据, 否则用项目现有的临时映射规则 */
export function elvesResourceId(tokenId: string): string | undefined {
    const own = getConfig()?.userData?.elves?.find((e: any) => String(e.serverId) === tokenId);
    if (own) return String(own.id);
    const n = Number(tokenId);
    return Number.isSafeInteger(n) && n > 200000 ? String((n - 200001) % 3 + 1) : undefined;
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

        // 加载不到时保留预制体默认图
        ImageLoader.setSprite(this.iconSprite, petImageSources(data));
        if (this.levelLabel) this.levelLabel.string = data.level === undefined ? '' : String(data.level);
        if (this.nameLabel) this.nameLabel.string = data.name;
        if (this.rewardLabel) {
            this.rewardLabel.string = data.pendingText !== undefined
                ? `收益: ${data.pendingText}`
                : `算力: ${data.power ?? '--'}`;
        }
        this.refreshTime();
    }

    /** 每秒调用刷新时长 */
    refreshTime() {
        if (!this.data || !this.timeLabel) return;
        this.timeLabel.string = this.data.startTime > 0
            ? `时长: ${formatDuration(Date.now() - this.data.startTime)}`
            : '时长: --';
    }
}
