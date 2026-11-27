import { _decorator, Component, Node, Sprite, SpriteFrame, Label, Button } from 'cc';
const { ccclass, property } = _decorator;

// 用法
// node.getComponent(ElveItem)!.init(
//     {
//         id: 1, name: '妙蛙草', level: ElveLevel.A,
//         attr: ElveAttr.FIRE, num: 60, icon: frame, isFight: true,
//     },
//     (data) => console.log('点击', data.name)
// );
// // 之后切换出战状态
// item.setFight(false);

/** 精灵等级（值与图片名 Level_xxx_bg 中的 xxx 一致） */
export enum ElveLevel {
    B = 'B',
    A = 'A',
    S = 'S',
    S_PLUS = 'S+',
    SS = 'SS',
}

/** 精灵属性（按你的游戏自行增减，值用于映射表里填写） */
export enum ElveAttr {
    FIRE = 'fire',
    WATER = 'water',
    GRASS = 'grass',
    ELECTRIC = 'electric',
    ICE = 'ice',
}

/** 精灵数据结构 */
export interface ElveData {
    id: number;
    name: string;
    level: ElveLevel;          // 等级：决定 背景图 / 星星图 / 稀有度图标(xiyou-icon)
    attr: ElveAttr;            // 属性：决定 属性图标(shuxing-icon)
    num: number;               // 数值（卡片右上角的 60）
    icon?: SpriteFrame;        // 精灵头像(pet-icon)
    isFight?: boolean;         // 是否出战（控制 tag 显示）
}

/** 等级 -> 资源映射项 */
@ccclass('ElveLevelStyle')
export class ElveLevelStyle {
    @property({ tooltip: '等级名称：B / A / S / S+ / SS' })
    level: string = '';

    @property({ type: SpriteFrame, tooltip: '背景图 (bg)' })
    bgFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '星星图 (start)' })
    starFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '稀有度图标，即大字母 A/S/SS 等 (xiyou-icon)' })
    rarityFrame: SpriteFrame | null = null;
}

/** 属性 -> 图标映射项 */
@ccclass('ElveAttrStyle')
export class ElveAttrStyle {
    @property({ tooltip: '属性名称：fire / water / grass ...' })
    attr: string = '';

    @property({ type: SpriteFrame, tooltip: '属性图标 (shuxing-icon)' })
    iconFrame: SpriteFrame | null = null;
}

/**
 * 精灵卡片 Prefab 脚本 (ElveItem)
 * 节点结构: ElveItem(Button) -> bg / pet-icon / start / name / xiyou-icon / shuxing-icon / num / tag(text)
 */
@ccclass('ElveItem')
export class ElveItem extends Component {

    @property({ type: Sprite, tooltip: '背景图 bg' })
    bg: Sprite | null = null;

    @property({ type: Sprite, tooltip: '精灵头像 pet-icon' })
    petIcon: Sprite | null = null;

    @property({ type: Sprite, tooltip: '星星 start' })
    start: Sprite | null = null;

    @property({ type: Label, tooltip: '名字 name' })
    nameLabel: Label | null = null;

    @property({ type: Sprite, tooltip: '稀有度图标 xiyou-icon' })
    xiyouIcon: Sprite | null = null;

    @property({ type: Sprite, tooltip: '属性图标 shuxing-icon' })
    shuxingIcon: Sprite | null = null;

    @property({ type: Label, tooltip: '数值 num' })
    numLabel: Label | null = null;

    @property({ type: Node, tooltip: '出战标签 tag' })
    tag: Node | null = null;

    @property({ type: [ElveLevelStyle], tooltip: '等级映射表' })
    levelStyles: ElveLevelStyle[] = [];

    @property({ type: [ElveAttrStyle], tooltip: '属性映射表' })
    attrStyles: ElveAttrStyle[] = [];

    private _data: ElveData | null = null;
    private _clickCallback: ((data: ElveData) => void) | null = null;
    private _levelMap: Map<string, ElveLevelStyle> = new Map();
    private _attrMap: Map<string, ElveAttrStyle> = new Map();

    get data() {
        return this._data;
    }

    onLoad() {
        this._levelMap.clear();
        for (const s of this.levelStyles) this._levelMap.set(s.level, s);

        this._attrMap.clear();
        for (const s of this.attrStyles) this._attrMap.set(s.attr, s);

        this.node.on(Button.EventType.CLICK, this.onClickItem, this);
    }

    onDestroy() {
        this.node.off(Button.EventType.CLICK, this.onClickItem, this);
    }

    /** 外部调用：设置精灵数据并刷新显示 */
    init(data: ElveData, onClick?: (data: ElveData) => void) {
        this._data = data;
        this._clickCallback = onClick ?? null;
        this.refresh();
    }

    /** 刷新界面 */
    refresh() {
        if (!this._data) return;
        const data = this._data;

        // 文本 / 头像
        if (this.nameLabel) this.nameLabel.string = data.name;
        if (this.numLabel) this.numLabel.string = String(data.num);
        if (this.petIcon && data.icon) this.petIcon.spriteFrame = data.icon;

        // 等级：背景 / 星星 / 稀有度图标
        const levelStyle = this._levelMap.get(data.level);
        if (levelStyle) {
            if (this.bg) this.bg.spriteFrame = levelStyle.bgFrame;
            if (this.start) this.start.spriteFrame = levelStyle.starFrame;
            if (this.xiyouIcon) this.xiyouIcon.spriteFrame = levelStyle.rarityFrame;
        } else {
            console.warn(`[ElveItem] 未配置等级 ${data.level} 的样式`);
        }

        // 属性图标
        const attrStyle = this._attrMap.get(data.attr);
        if (attrStyle) {
            if (this.shuxingIcon) this.shuxingIcon.spriteFrame = attrStyle.iconFrame;
        } else {
            console.warn(`[ElveItem] 未配置属性 ${data.attr} 的图标`);
        }

        // 出战标签
        this.setFight(!!data.isFight);
    }

    /** 设置是否出战（显示/隐藏 tag） */
    setFight(isFight: boolean) {
        if (this._data) this._data.isFight = isFight;
        if (this.tag) this.tag.active = isFight;
    }

    private onClickItem() {
        if (this._data && this._clickCallback) {
            this._clickCallback(this._data);
        }
    }
}
