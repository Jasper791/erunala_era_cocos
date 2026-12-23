import {
    _decorator,
    Button,
    Component,
    Enum,
    Label,
    Node,
    Sprite,
    SpriteFrame,
} from 'cc';

const { ccclass, property } = _decorator;

/**
 * 关卡类型
 */
export enum LevelSeatType {
    /** 普通 */
    NORMAL = 0,
    /** 精灵 */
    ELVES = 1,
    /** BOSS */
    BOSS = 2,
}

/**
 * 通关状态
 */
export enum LevelSeatStatus {
    /** 未通关 */
    NOT_PASSED = 0,
    /** 已通关 */
    PASSED = 1,
}

/**
 * 关卡底图
 * 值是预制体上「关卡底图资源」数组的下标, 两边顺序必须一致
 * 图片目录: ui-resource/level/levles-icon
 */
export enum LevelSeatSprite {
    /** putong-weitongguan */
    NORMAL_NOT_PASSED = 0,
    /** putong-yitongguan */
    NORMAL_PASSED = 1,
    /** jingling-weitongguan */
    ELVES_NOT_PASSED = 2,
    /** jingling-yitongguan */
    ELVES_PASSED = 3,
    /** boss-weitongguan */
    BOSS_NOT_PASSED = 4,
    /** boss-yitongguan */
    BOSS_PASSED = 5,
}

/** 每种关卡类型对应的底图 */
const SEAT_SPRITES: Record<LevelSeatType, { notPassed: LevelSeatSprite; passed: LevelSeatSprite }> = {
    [LevelSeatType.NORMAL]: {
        notPassed: LevelSeatSprite.NORMAL_NOT_PASSED,
        passed: LevelSeatSprite.NORMAL_PASSED,
    },
    [LevelSeatType.ELVES]: {
        notPassed: LevelSeatSprite.ELVES_NOT_PASSED,
        passed: LevelSeatSprite.ELVES_PASSED,
    },
    [LevelSeatType.BOSS]: {
        notPassed: LevelSeatSprite.BOSS_NOT_PASSED,
        passed: LevelSeatSprite.BOSS_PASSED,
    },
};

export interface LevelSeatData {
    /** 关卡数 */
    level: number;
    type: LevelSeatType;
    status: LevelSeatStatus;
    /** 是否当前关, 不传为 false */
    isCurrent?: boolean;
}

/** 点击关卡的回调, 未通关的也会触发, 能否进入由外部判断 */
export type SelectLevelHandler = (data: LevelSeatData, item: LevelSeatItem) => void;

/**
 * 关卡地图上的关卡座
 *
 * 用法:
 *   item.setData({ level: 10, type: LevelSeatType.BOSS, status: LevelSeatStatus.NOT_PASSED, isCurrent: true }, data => {});
 */
@ccclass('LevelSeatItem')
export class LevelSeatItem extends Component {

    @property({
        type: Sprite,
        displayName: '关卡底图节点',
    })
    bg: Sprite = null!;

    @property({
        type: Node,
        displayName: '当前关节点',
        tooltip: 'is-curent-level, 是当前关时显示',
    })
    currentTag: Node = null!;

    @property({
        type: Label,
        displayName: '关卡数',
    })
    levelNum: Label = null!;

    @property({
        type: [SpriteFrame],
        displayName: '关卡底图资源',
        tooltip: '顺序: 普通未通关, 普通已通关, 精灵未通关, 精灵已通关, BOSS未通关, BOSS已通关',
    })
    seatSprites: SpriteFrame[] = [];

    private _data: LevelSeatData | null = null;
    private _onSelect: SelectLevelHandler | null = null;

    get data(): LevelSeatData | null {
        return this._data;
    }

    protected onLoad() {
        this.node.on(Button.EventType.CLICK, this.handleClick, this);
    }

    /** 设置关卡数据 */
    setData(data: LevelSeatData, onSelect?: SelectLevelHandler) {
        this._data = { ...data };
        this._onSelect = onSelect ?? null;
        this.render();
    }

    /** 只更新通关状态 */
    setStatus(status: LevelSeatStatus) {
        if (!this._data) return;
        this._data.status = status;
        this.render();
    }

    /** 设置是否当前关, 只控制 is-curent-level 节点的显隐 */
    setCurrent(isCurrent: boolean) {
        if (this._data) this._data.isCurrent = isCurrent;
        if (this.currentTag) this.currentTag.active = isCurrent;
    }

    private render() {
        const data = this._data;
        if (!data) return;

        if (this.levelNum) this.levelNum.string = String(data.level);
        this.setCurrent(!!data.isCurrent);

        const frame = this.seatSprites[this.getSpriteType(data)];
        if (this.bg && frame) this.bg.spriteFrame = frame;
    }

    /** 类型 + 通关状态 对应的底图 */
    private getSpriteType(data: LevelSeatData): LevelSeatSprite {
        const sprites = SEAT_SPRITES[data.type] ?? SEAT_SPRITES[LevelSeatType.NORMAL];
        return data.status === LevelSeatStatus.PASSED ? sprites.passed : sprites.notPassed;
    }

    private handleClick() {
        if (this._data) this._onSelect?.(this._data, this);
    }
}
