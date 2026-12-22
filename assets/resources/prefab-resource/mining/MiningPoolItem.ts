
import {
    _decorator,
    Component,
    Sprite,
    SpriteFrame,
    Label,
    Enum,
    Node,
} from 'cc';
import { ImageLoader } from '../../../common/util/resource/ImageLoader';
import type { MiningPool } from '../../../serviceNet/MiningServiceNet';

const { ccclass, property } = _decorator;

 /**
  * 矿池类型
  */
export enum MiningPoolType {
    ERA = 0,
    ERG = 1,
    ERA_ERG = 2,
}

/**
 * 矿池 Sprite 类型
 * 与矿池类型一一对应
 */
export enum MiningPoolSprite {
    ERA = 0,
    ERG = 1,
    ERA_ERG = 2,
}

/** 10-11 poolIcon -> ui-resource/mining 下的图片名; 后端新增图标时在这里补 */
const POOL_ICON_FILES: Record<string, string> = {
    mine_red: 'huo_chiyankuanchi_da1',
};

@ccclass('MiningPoolItem')
export class MiningPoolItem extends Component {

    @property({
        type: Enum(MiningPoolType),
        displayName: '矿池类型',
    })
    poolType: MiningPoolType = MiningPoolType.ERA;

    @property({
        type: Sprite,
        displayName: '矿池图标节点',
    })
    icon: Sprite = null!;

    @property({
        type: [SpriteFrame],
        displayName: '矿池图标资源',
    })
    poolSprites: SpriteFrame[] = [];

    @property({
        type: Label,
        displayName: '挖矿数量',
    })
    numText: Label = null!;

    @property({
        type: Label,
        displayName: '矿池名称',
    })
    nameText: Label = null!;

    @property({
        type: Label,
        displayName: '矿池描述',
    })
    descText: Label = null!;

    /** 点击矿山或名牌 */
    onClick: (() => void) | null = null;

    protected onLoad() {
        // 名牌在矿山图片范围之外, 两处都要能点
        this.icon?.node.on(Node.EventType.TOUCH_END, this.handleClick, this);
        this.nameText?.node.parent?.on(Node.EventType.TOUCH_END, this.handleClick, this);
    }

    private handleClick() {
        this.onClick?.();
    }

    /**
     * 用接口数据 (10-11) 渲染
     * @param index 矿池序号, 没有对应图标时按序号轮流使用 poolSprites
     */
    setPool(pool: MiningPool, index: number) {
        if (this.nameText) this.nameText.string = pool.poolName;
        if (this.descText) this.descText.string = `产出: ${pool.rewardTokens.map(t => t.symbol).join('、')}`;

        this.updateNum(pool.miningCount);
        const tag = this.numText?.node.parent;
        if (tag) tag.active = pool.mining;      // 没在挖矿时不显示「挖矿中」

        if (!this.icon) return;
        const fallback = this.poolSprites[index % this.poolSprites.length];
        if (fallback) this.icon.spriteFrame = fallback;
        const file = POOL_ICON_FILES[pool.poolIcon ?? ''];
        if (file) ImageLoader.setSprite(this.icon, `ui-resource/mining/${file}/spriteFrame`);
    }

    /**
     * 矿池类型对应 Sprite 枚举
     */
    private getSpriteType(type: MiningPoolType): MiningPoolSprite {
        switch (type) {
            case MiningPoolType.ERA:
                return MiningPoolSprite.ERA;

            case MiningPoolType.ERG:
                return MiningPoolSprite.ERG;

            case MiningPoolType.ERA_ERG:
                return MiningPoolSprite.ERA_ERG;

            default:
                return MiningPoolSprite.ERA;
        }
    }

    /**
     * 更新矿池图标
     */
    private updateIcon() {
        if (!this.icon) return;

        const spriteType = this.getSpriteType(this.poolType);
        this.icon.spriteFrame = this.poolSprites[spriteType] ?? null;
    }

    /**
     * 初始化矿池
     */
    init(
        type: MiningPoolType,
        name: string,
        desc: string,
        num: number = 0
    ) {
        this.poolType = type;

        if (this.nameText) {
            this.nameText.string = name;
        }

        if (this.descText) {
            this.descText.string = desc;
        }

        this.updateNum(num);
        this.updateIcon();
    }

    /**
     * 更新数量
     */
    updateNum(num: number) {
        if (this.numText) {
            this.numText.string = `挖矿中 · ${num}只精灵`;
        }
    }

    /**
     * 修改矿池类型
     */
    setPoolType(type: MiningPoolType) {
        this.poolType = type;
        this.updateIcon();
    }
}
