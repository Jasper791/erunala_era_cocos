import { _decorator, Component, Enum, Label, Node, Sprite, SpriteFrame } from 'cc';
import { showSpriteImage } from '../../elves/elves-item/ElveItem';
import type { EquipmentAttr } from '../../equipment/EquipmentDetail';
const { ccclass, property } = _decorator;

// 用法
// node.getComponent(EquipmentBlindboxContent)!.setData({
//     name: '传说爪饰', rarity: EquipmentRarity.S, icon: frame, refineLevel: 1,
//     attr: { name: '生命', value: '+3%' },
//     quality: 1, refineLimit: 12, durabilityLimit: 300, ratio: 42.6,
// });

/** 装备级别，数值与接口 rarityTier（1~5）一致 */
export enum EquipmentRarity {
    B = 1,
    A = 2,
    S = 3,
    S_PLUS = 4,
    SS = 5,
}

const RARITY_IMAGE: Record<EquipmentRarity, string> = {
    [EquipmentRarity.B]: 'rarity_b_frame',
    [EquipmentRarity.A]: 'rarity_a_frame',
    [EquipmentRarity.S]: 'rarity_s_frame',
    [EquipmentRarity.S_PLUS]: 'rarity_s_plus_frame',
    [EquipmentRarity.SS]: 'rarity_ss_frame',
};

/** 级别 -> 图标 */
@ccclass('EquipmentRarityStyle')
export class EquipmentRarityStyle {
    @property({ type: Enum(EquipmentRarity), tooltip: '级别：B / A / S / S_PLUS（S+）/ SS' })
    rarity: EquipmentRarity = EquipmentRarity.B;

    @property({ type: SpriteFrame, tooltip: '级别图标 (dengji-icon)' })
    icon: SpriteFrame | null = null;
}

function makeRarityStyle(rarity: EquipmentRarity): EquipmentRarityStyle {
    const style = new EquipmentRarityStyle();
    style.rarity = rarity;
    return style;
}

/** 盲盒开出的装备详情；没有值的属性不传，对应的格子会隐藏 */
export interface EquipmentBlindboxData {
    name: string;
    rarity?: number | null;   // 级别，决定 dengji-icon；不传则隐藏
    icon?: SpriteFrame | null;
    refineLevel?: number;       // 精炼星级，显示为 +N；不传或为 0 时隐藏
    attr?: EquipmentAttr;       // 主属性，如 { name: '生命', value: '+3%' }
    quality?: number;           // 品质系数，显示两位小数
    refineLimit?: number;       // 精炼上限，显示为 +N
    durabilityLimit?: number;   // 耐久上限
    ratio?: number;             // 满精炼面板比例，百分数，42.6 显示为 42.6%
}

/**
 * 盲盒-装备详情，挂在 equipment-blindbox-content.prefab 根节点
 * 节点结构: header(dengji-icon / name) / jinlian-xinji(xinji-num) / icon /
 *          BasicAttributes(row-1: shengming pinzhi / row-2: jinlian-limit naijiu-limit / row-3: bili)
 * 没拖引用的节点按路径自动查找
 */
@ccclass('EquipmentBlindboxContent')
export class EquipmentBlindboxContent extends Component {
    @property({ type: Sprite, tooltip: 'header/dengji-icon，级别图标' })
    rarityIcon: Sprite | null = null;

    @property({ type: [EquipmentRarityStyle], tooltip: '级别 -> 图标；没挂的自动加载 common/rarity 下的 rarity_xx_frame' })
    rarityStyles: EquipmentRarityStyle[] = [
        makeRarityStyle(EquipmentRarity.B),
        makeRarityStyle(EquipmentRarity.A),
        makeRarityStyle(EquipmentRarity.S),
        makeRarityStyle(EquipmentRarity.S_PLUS),
        makeRarityStyle(EquipmentRarity.SS),
    ];

    @property({ type: Label, tooltip: 'header/name/Label，装备名称' })
    nameLabel: Label | null = null;

    @property({ type: Label, tooltip: 'jinlian-xinji/xinji-num，精炼星级' })
    refineLabel: Label | null = null;

    @property({ type: Sprite, tooltip: 'icon，装备图标' })
    icon: Sprite | null = null;

    @property({ type: Node, tooltip: 'BasicAttributes，基础属性' })
    attrsWrap: Node | null = null;

    @property({ tooltip: 'row-3/bili 的属性名' })
    ratioTitle = '满精炼面板比例';

    /** 刷新显示；节点还没执行 onLoad 时调用也能生效 */
    setData(data: EquipmentBlindboxData) {
        this._bindNodes();
        if (this.nameLabel) this.nameLabel.string = data.name;
        this.setIcon(data.icon ?? null);
        this._setRarity(data.rarity ?? null);
        this._setRefineLevel(data.refineLevel ?? 0);

        const { attr, quality, refineLimit, durabilityLimit, ratio } = data;
        this._setCell('row-1/shengming', attr?.name ?? '', attr?.value);
        this._setCell('row-1/pinzhi', '品质系数', quality?.toFixed(2));
        this._setCell('row-2/jinlian-limit', '精炼上限', refineLimit === undefined ? undefined : `+${refineLimit}`);
        this._setCell('row-2/naijiu-limit', '耐久上限', durabilityLimit);
        this._setCell('row-3/bili', this.ratioTitle, ratio === undefined ? undefined : `${ratio}%`);
        this._refreshRows();
    }

    /** 图标异步加载完后单独设置 */
    setIcon(frame: SpriteFrame | null) {
        this._bindNodes();
        if (this.icon) this.icon.spriteFrame = frame;
    }

    private _setRarity(rarity: number | null) {
        const sprite = this.rarityIcon;
        if (!sprite) return;
        const frame = this.rarityStyles.find(s => s?.rarity === rarity)?.icon;
        const image = rarity === null ? '' : RARITY_IMAGE[rarity as EquipmentRarity];
        // 有挂载图标时传空路径，作废还没加载完的旧图标；没有对应级别时隐藏
        showSpriteImage(sprite, frame || !image ? '' : `ui-resource/common/rarity/${image}`);
        if (frame) {
            sprite.spriteFrame = frame;
            sprite.node.active = true;
        }
    }

    private _setRefineLevel(level: number) {
        if (!this.refineLabel) return;
        this.refineLabel.string = `+${level}`;
        // 连同星星底图一起隐藏
        this.refineLabel.node.parent!.active = level > 0;
    }

    /** 设置一格属性，没有值则隐藏 */
    private _setCell(path: string, name: string, value: string | number | undefined) {
        const cell = this.attrsWrap?.getChildByPath(path);
        if (!cell) return;
        cell.active = value !== undefined;
        const label = cell.getComponentInChildren(Label);
        // 面板上配的名称可能自带冒号
        if (label && value !== undefined) label.string = `${name.replace(/[:：]\s*$/, '')}：${value}`;
    }

    /** 整行都没有值时隐藏该行；一行都没有时隐藏整个基础属性 */
    private _refreshRows() {
        if (!this.attrsWrap) return;
        const rows = this.attrsWrap.children.filter(child => child.name.startsWith('row-'));
        rows.forEach(row => { row.active = row.children.some(cell => cell.active); });
        this.attrsWrap.active = rows.some(row => row.active);
    }

    private _bindNodes() {
        const get = <T extends Component>(path: string, type: new (...args: any[]) => T): T | null =>
            this.node.getChildByPath(path)?.getComponent(type) ?? null;

        this.rarityIcon = this.rarityIcon || get('header/dengji-icon', Sprite);
        this.nameLabel = this.nameLabel || get('header/name/Label', Label);
        this.refineLabel = this.refineLabel || get('jinlian-xinji/xinji-num', Label);
        this.icon = this.icon || get('icon', Sprite);
        this.attrsWrap = this.attrsWrap || this.node.getChildByName('BasicAttributes');
    }
}
