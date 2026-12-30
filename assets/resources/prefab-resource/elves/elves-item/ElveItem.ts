import { _decorator, Enum, Node, Sprite, SpriteFrame, Label, Button, UIOpacity, Color, UITransform, LabelOutline, resources } from 'cc';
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
// // 可勾选：点击卡片自动切换勾选，在点击回调里用 item.checked 取结果
// item.init({ ...data, checkable: true }, () => console.log('勾选', item.checked));

/** 精灵等级（值与图片名 Level_xxx_bg 中的 xxx 一致） */
export enum ElveLevel {
    B = 'B',
    A = 'A',
    S = 'S',
    S_PLUS = 'S+',
    SS = 'SS',
}

/** 精灵五行属性（前端内部用，预制体里已按这个数值配置）。接口编号是 1~5，用 ElvesView.elvesAttrOf 转换，不要直接赋值。GOLD 为 0，判断有没有值时要和 null 比较 */
export enum ElveAttr {
    /** 金 */
    GOLD = 0,
    /** 木 */
    WOOD = 1,
    /** 水 */
    WATER = 2,
    /** 火 */
    FIRE = 3,
    /** 土 */
    EARTH = 4,
}

/** 精灵稀有度，数值与接口 rarityTier（1~5）一致 */
export enum ElveRarity {
    B = 1,
    A = 2,
    S = 3,
    S_PLUS = 4,
    SS = 5,
}

/** 星星颜色，对应 ui-resource/common/starts 下的两套图 */
export enum ElveStarColor {
    /** 金色 star_gold_1~5 */
    GOLD = 0,
    /** 彩色 star_colorful_1~5 */
    COLORFUL = 1,
}

/** 精灵数据结构 */
export interface ElveData {
    id: number | string;       // NFT 编号用字符串，避免丢精度
    name: string;
    level: ElveLevel | null;   // 等级：决定 背景图 / 稀有度图标(xiyou-icon)，null 表示未同步
    attr: ElveAttr | null;     // 属性：决定 属性图标(shuxing-icon)，null 表示未同步
    num: number;               // 数值（卡片右上角的 60）
    icon?: SpriteFrame;        // 精灵头像(pet-icon)
    isFight?: boolean;         // 是否出战（控制 tag 显示）
    checkable?: boolean;       // 是否可勾选，不传则用组件上的配置
    checked?: boolean;         // 是否已勾选，默认 false

    // ---------- 以下为统一背包接口的精灵字段，不传则保持原有显示 ----------
    star?: number;             // 星级 1~6，传了就按星级显示星星，不再跟随等级
    statusText?: string;       // 状态标签文字（出战 / 挖矿中 / 未知），空串隐藏；传了就不看 isFight
    sex?: number;              // 0 未知、1 男、2 女
    isShiny?: boolean;         // 闪光
    isFirstEdition?: boolean;  // 初版
    generation?: number | null; // 繁殖代数
}

const COMMON_UI = 'ui-resource/common';
const ATTR_IMAGE: Record<ElveAttr, string> = {
    [ElveAttr.GOLD]: 'Property_jing',
    [ElveAttr.WOOD]: 'Property-mu',
    [ElveAttr.WATER]: 'Property_shui',
    [ElveAttr.FIRE]: 'Property_huo',
    [ElveAttr.EARTH]: 'Property_tu',
};
const RARITY_IMAGE: Record<ElveLevel, string> = {
    [ElveLevel.B]: 'rarity_b',
    [ElveLevel.A]: 'rarity_a',
    [ElveLevel.S]: 'rarity_s',
    [ElveLevel.S_PLUS]: 'rarity_s_plus',
    [ElveLevel.SS]: 'rarity_ss',
};

export function elveAttrImage(attr: ElveAttr | null): string {
    const name = attr === null ? '' : ATTR_IMAGE[attr];
    return name ? `${COMMON_UI}/property-types/${name}` : '';
}

/** 卡片等级 → 稀有度枚举 */
export function elveRarityOf(level: ElveLevel | null): ElveRarity | null {
    switch (level) {
        case ElveLevel.B: return ElveRarity.B;
        case ElveLevel.A: return ElveRarity.A;
        case ElveLevel.S: return ElveRarity.S;
        case ElveLevel.S_PLUS: return ElveRarity.S_PLUS;
        case ElveLevel.SS: return ElveRarity.SS;
        default: return null;
    }
}

export function elveRarityImage(level: ElveLevel | null): string {
    return level ? `${COMMON_UI}/rarity/${RARITY_IMAGE[level]}` : '';
}

/**
 * 星星图。传了 color 就用对应颜色，每种颜色只有 1~5 星的图，6 星按 5 颗显示；
 * 不传时 1~5 星用金星，6 星用一颗彩星
 */
export function elveStarImage(star: number, color?: ElveStarColor): string {
    if (color !== undefined) {
        const name = color === ElveStarColor.COLORFUL ? 'star_colorful' : 'star_gold';
        return `${COMMON_UI}/starts/${name}_${Math.min(5, Math.max(1, star))}`;
    }
    return `${COMMON_UI}/starts/${star >= 6 ? 'star_colorful_1' : `star_gold_${Math.max(1, star)}`}`;
}

/** 每个 Sprite 最后一次要显示的图片，节点复用时丢弃过期的加载结果 */
const wantedImage = new WeakMap<Sprite, string>();

/** 显示 resources 下的图片，路径为空则隐藏节点。keepHeight 时高度不变、宽度按图片比例（星星图越多越宽） */
export function showSpriteImage(sprite: Sprite | null, path: string, keepHeight = false) {
    if (!sprite) return;
    wantedImage.set(sprite, path);
    sprite.node.active = !!path;
    if (!path) return;
    resources.load(`${path}/spriteFrame`, SpriteFrame, (err, frame) => {
        if (err || !sprite.isValid || wantedImage.get(sprite) !== path) return;
        sprite.spriteFrame = frame;
        const ui = keepHeight ? sprite.getComponent(UITransform) : null;
        const size = frame.originalSize;
        if (ui && size.height > 0) ui.width = ui.height * size.width / size.height;
    });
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

/** 稀有度 -> 图标和星星颜色 */
@ccclass('ElveRarityStyle')
export class ElveRarityStyle {
    @property({ type: Enum(ElveRarity), tooltip: '稀有度：B / A / S / S_PLUS（S+）/ SS' })
    rarity: ElveRarity = ElveRarity.B;

    @property({ type: SpriteFrame, tooltip: '稀有度图标，即大字母 A/S/SS 等' })
    iconFrame: SpriteFrame | null = null;

    @property({ type: Enum(ElveStarColor), tooltip: '这个稀有度的星星颜色：GOLD 金色 / COLORFUL 彩色，颗数按精灵星级' })
    starColor: ElveStarColor = ElveStarColor.GOLD;
}

/** 属性 -> 图标映射项 */
@ccclass('ElveAttrStyle')
export class ElveAttrStyle {
    @property({ type: Enum(ElveAttr), tooltip: '属性：GOLD 金 / WOOD 木 / WATER 水 / FIRE 火 / EARTH 土' })
    attr: ElveAttr = ElveAttr.GOLD;

    @property({ type: SpriteFrame, tooltip: '属性图标 (shuxing-icon)' })
    iconFrame: SpriteFrame | null = null;
}

/**
 * 精灵卡片 Prefab 脚本 (ElveItem)
 * 节点结构: ElveItem(Button) -> bg / pet-icon / start / name / xiyou-icon / shuxing-icon / num / tag(text) / checked-tag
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

    @property({ type: Node, tooltip: '勾选标记 bg/checked-tag，不挂则按节点名查找' })
    checkedTag: Node | null = null;

    @property({ tooltip: '是否可勾选，勾上后点击卡片会切换勾选标记（数据里传 checkable 可覆盖）' })
    checkable = false;

    @property({ type: [ElveLevelStyle], tooltip: '等级映射表' })
    levelStyles: ElveLevelStyle[] = [];

    @property({ type: [ElveAttrStyle], tooltip: '属性映射表' })
    attrStyles: ElveAttrStyle[] = [];

    private _clickCallback: ((data: ElveData) => void) | null = null;
    private _disabled = false;
    private _checked = false;
    private _marks: Label | null = null;

    get checked(): boolean { return this._checked; }

    onLoad() {
        this.refreshChecked();   // 预制体里标记是显示的，没调 init 时也要隐藏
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
        const levelStyle = this.levelStyles.find(s => s.level === (data.level ?? ElveLevel.B));
        if (levelStyle) {
            if (this.bg) this.bg.spriteFrame = levelStyle.bgFrame;
            if (this.stars) this.stars.spriteFrame = levelStyle.starFrame;
        }
        const rarityFrame = data.level ? levelStyle?.rarityFrame : null;
        if (rarityFrame && this.xiyouIcon) {
            this.xiyouIcon.node.active = true;
            this.xiyouIcon.spriteFrame = rarityFrame;
        } else {
            showSpriteImage(this.xiyouIcon, elveRarityImage(data.level));
        }

        // 星级独立于等级
        if (data.star !== undefined) {
            if (!this.stars) this.stars = this.node.getChildByPath('bg/start')?.getComponent(Sprite) ?? null;
            showSpriteImage(this.stars, elveStarImage(data.star), true);
        }

        // 属性图标
        const attrStyle = this.attrStyles.find(s => s.attr === data.attr);
        if (attrStyle && this.shuxingIcon) {
            this.shuxingIcon.node.active = true;
            this.shuxingIcon.spriteFrame = attrStyle.iconFrame;
        } else {
            showSpriteImage(this.shuxingIcon, elveAttrImage(data.attr));
        }

        this.updateMarks(data);

        // 勾选
        if (data.checkable !== undefined) this.checkable = data.checkable;
        this.setChecked(data.checked ?? false);

        // 状态标签
        if (data.statusText !== undefined) this.setTag(data.statusText);
        else this.setFight(!!data.isFight);
    }

    /** 性别、代数、闪光、初版，显示在头像左下角 */
    private updateMarks(data: ElveData) {
        const lines = [
            data.attr === null ? '属性未知' : '',
            [data.sex === 1 ? '♂' : data.sex === 2 ? '♀' : '',
                data.generation === null || data.generation === undefined ? '' : `${data.generation}代`].filter(Boolean).join(' '),
            [data.isShiny ? '闪光' : '', data.isFirstEdition ? '初版' : ''].filter(Boolean).join(' '),
        ].filter(Boolean);
        if (!this._marks) {
            const parent = this.tag?.parent;
            if (!lines.length || !parent) return;
            const node = new Node('Marks');
            node.layer = parent.layer;
            const ui = node.addComponent(UITransform);
            ui.setAnchorPoint(0, 0);
            node.setPosition(-64, -52, 0);
            this._marks = node.addComponent(Label);
            this._marks.fontSize = 14;
            this._marks.lineHeight = 16;
            const outline = node.addComponent(LabelOutline);
            outline.outlineColor = new Color(65, 76, 96, 255);
            outline.outlineWidth = 2;
            node.parent = parent;
        }
        this._marks.string = lines.join('\n');
    }

    /** 状态标签文字，空串隐藏 */
    private setTag(text: string) {
        if (!this.tag) return;
        this.tag.active = !!text;
        const label = this.tag.getComponentInChildren(Label);
        if (!text || !label) return;
        label.string = text;
        label.fontSize = text.length > 2 ? 16 : 20;   // 标签底图只够放两个大字
    }

    /** 设置是否出战（显示/隐藏 tag） */
    setFight(isFight: boolean) {
        if (this._data) this._data.isFight = isFight;
        this.setTag(isFight ? '出战' : '');
    }

    /** 设置勾选状态（不触发点击回调），不可勾选时始终为 false */
    setChecked(checked: boolean) {
        this._checked = this.checkable && checked;
        this.refreshChecked();
    }

    /** 设置是否可勾选，关闭时清除已有勾选 */
    setCheckable(checkable: boolean) {
        this.checkable = checkable;
        this.setChecked(this._checked);
    }

    private refreshChecked() {
        if (!this.checkedTag) this.checkedTag = this.node.getChildByPath('bg/checked-tag');
        if (this.checkedTag) this.checkedTag.active = this._checked;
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
        if (this.checkable) this.setChecked(!this._checked);
        this._clickCallback?.(this._data);   // 旧回调
        this.emitClick();                    // 列表传入的回调
    }
}