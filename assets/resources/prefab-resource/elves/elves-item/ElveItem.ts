import { _decorator, Node, Sprite, SpriteFrame, Label, Button, UIOpacity, Color, UITransform } from 'cc';
import { BaseListItem, ItemClickHandler } from '../../popup-summary/list-pupop/BaseListItem';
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
export class ElveItem extends BaseListItem<ElveData> {

    @property({ type: Sprite, tooltip: '背景图 bg' })
    bg: Sprite | null = null;

    @property({ type: Sprite, tooltip: '精灵头像 pet-icon' })
    petIcon: Sprite | null = null;

    @property({ type: Sprite, tooltip: '星星 start' })
    stars: Sprite | null = null;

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

    private _clickCallback: ((data: ElveData) => void) | null = null;
    private _disabled = false;

    onLoad() {
        this.node.on(Button.EventType.CLICK, this.onClickItem, this);
    }

    onDestroy() {
        this.node?.off(Button.EventType.CLICK, this.onClickItem, this);
    }

    /** 原有用法：init(data, onClick?) */
    init(data: ElveData, onClick?: (data: ElveData) => void): void;
    /** 列表用法：init(data, index, onClick?) */
    init(data: ElveData, index: number, onClick?: ItemClickHandler<ElveData>): void;
    init(
        data: ElveData,
        indexOrClick?: number | ((data: ElveData) => void),
        onClick?: ItemClickHandler<ElveData>,
    ) {
        if (typeof indexOrClick === 'number') {
            this._clickCallback = null;
            super.init(data, indexOrClick, onClick);
        } else {
            this._clickCallback = indexOrClick ?? null;
            super.init(data, -1);
        }
    }

    /** 替换数据并刷新显示，保留已设置的点击回调 */
    setData(data: ElveData) {
        this.updateContent(data);
    }

    /** 渲染界面（init / refresh / setData 都会走到这里） */
    updateContent(data: ElveData) {
        if (!data) return;

        // 文本 / 头像
        if (this.nameLabel) this.nameLabel.string = data.name;
        if (this.numLabel) this.numLabel.string = String(data.num);
        if (this.petIcon && data.icon) this.petIcon.spriteFrame = data.icon;

        // 等级：背景 / 星星 / 稀有度图标
        // 直接查数组，节点还没执行 onLoad 时调用 init 也能生效
        const levelStyle = this.levelStyles.find(s => s.level === data.level);
        if (levelStyle) {
            if (this.bg) this.bg.spriteFrame = levelStyle.bgFrame;
            if (this.stars) this.stars.spriteFrame = levelStyle.starFrame;
            if (this.xiyouIcon) this.xiyouIcon.spriteFrame = levelStyle.rarityFrame;
        }

        // 属性图标
        const attrStyle = this.attrStyles.find(s => s.attr === data.attr);
        if (attrStyle && this.shuxingIcon) {
            this.shuxingIcon.spriteFrame = attrStyle.iconFrame;
        }

        // 出战标签
        this.setFight(!!data.isFight);
    }

    /** 设置是否出战（显示/隐藏 tag） */
    setFight(isFight: boolean) {
        if (this._data) this._data.isFight = isFight;
        if (this.tag) this.tag.active = isFight;
    }

    /** 灰化/禁用（不可点击 + 透明度降低） */
    setDisabled(disabled: boolean) {
        this._disabled = disabled
        const op = this.getOpacity()
        op.opacity = disabled ? 120 : 255
        const btn = this.node.getComponent(Button)
        if (btn) btn.interactable = !disabled
    }

    /** 选中高亮 */
    setSelected(selected: boolean) {
        const op = this.getOpacity()
        op.opacity = selected ? 255 : (this._disabled ? 120 : 200)
        const sprite = this.bg
        if (sprite) {
            sprite.color = selected
                ? new Color(255, 220, 100, 255)
                : new Color(255, 255, 255, 255)
        }
    }

    /** 显示/隐藏状态标签（如 ⛏️挖矿 🏪商店 ⚔️战斗） */
    setStatusLabel(text: string | null) {
        let labelNode = this.node.getChildByName('StatusLabel')
        if (text) {
            if (!labelNode) {
                labelNode = new Node('StatusLabel')
                labelNode.layer = this.node.layer
                labelNode.addComponent(UIOpacity)
                const bg = labelNode.addComponent(Sprite)
                bg.color = new Color(0, 0, 0, 180)
                bg.sizeMode = Sprite.SizeMode.CUSTOM
                labelNode.getComponent(UITransform).setContentSize(120, 30)
                labelNode.setPosition(0, -80, 0)
                const lbl = new Node('Lbl')
                lbl.layer = labelNode.layer
                lbl.addComponent(Label)
                lbl.getComponent(Label).string = text
                lbl.getComponent(Label).fontSize = 16
                lbl.getComponent(Label).color = new Color(255, 255, 255, 255)
                lbl.setPosition(0, 0, 0)
                labelNode.addChild(lbl)
                this.node.addChild(labelNode)
            } else {
                labelNode.active = true
                const lbl = labelNode.getComponentInChildren(Label)
                if (lbl) lbl.string = text
            }
            this.setDisabled(true)
        } else if (labelNode) {
            labelNode.active = false
            this.setDisabled(false)
        }
    }

    private getOpacity(): UIOpacity {
        return this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity)
    }

    private onClickItem() {
        if (!this._data) return;
        this._clickCallback?.(this._data);   // 旧回调
        this.emitClick();                    // 列表传入的回调
    }
}
