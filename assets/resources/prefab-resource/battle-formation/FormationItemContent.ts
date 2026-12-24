import { _decorator, Button, Enum, Label, Node, Sprite, SpriteFrame } from 'cc';
import { BaseListItem } from '../popup-summary/list-pupop/BaseListItem';
import { ElveAttr, elveAttrImage, ElveAttrStyle, showSpriteImage } from '../elves/elves-item/ElveItem';
const { ccclass, property } = _decorator;

// 用法
// const item = node.getComponent(FormationItemContent)!;
// item.init({ icon: frame, attr: ElveAttr.FIRE, power: 1200 }, 0);
// // 单独更新
// item.attr = ElveAttr.WATER;
// item.setPower(1500);
// item.setIcon(frame);

/** 布阵格子内容数据 */
export interface FormationItemData {
    icon?: SpriteFrame | null;   // 头像(icon)，图片异步加载时可先不传，加载完再调 setIcon
    attr: ElveAttr | null;       // 属性：决定 属性图标(shuxing-icon)，null 则隐藏图标
    power: number;               // 战力(power-num)
}

function makeAttrStyle(attr: ElveAttr): ElveAttrStyle {
    const style = new ElveAttrStyle();
    style.attr = attr;
    return style;
}

/**
 * 布阵格子内容 Prefab 脚本 (formation-item-content)
 * 节点结构: formation-item-content -> icon / power(shuxing-icon / power-num)
 */
@ccclass('FormationItemContent')
export class FormationItemContent extends BaseListItem<FormationItemData> {

    @property({ type: Sprite, tooltip: '头像 icon，不挂则按节点名查找' })
    icon: Sprite | null = null;

    @property({ type: Sprite, tooltip: '属性图标 power/shuxing-icon，不挂则按节点名查找' })
    shuxingIcon: Sprite | null = null;

    @property({ type: Label, tooltip: '战力 power/power-num，不挂则按节点名查找' })
    powerLabel: Label | null = null;

    @property({ type: [ElveAttrStyle], tooltip: '属性 -> 图标，图标直接拖进来；没挂的按属性自动加载 property-types 下的图片' })
    attrStyles: ElveAttrStyle[] = [
        makeAttrStyle(ElveAttr.GOLD),
        makeAttrStyle(ElveAttr.WOOD),
        makeAttrStyle(ElveAttr.WATER),
        makeAttrStyle(ElveAttr.FIRE),
        makeAttrStyle(ElveAttr.EARTH),
    ];

    @property({ type: Enum(ElveAttr), visible: false })
    private _attr: ElveAttr | null = ElveAttr.FIRE;

    /** 当前属性，修改后立即切换图标；null 隐藏图标 */
    @property({ type: Enum(ElveAttr), tooltip: '当前属性：GOLD 金 / WOOD 木 / WATER 水 / FIRE 火 / EARTH 土' })
    get attr(): ElveAttr | null { return this._attr; }
    set attr(value: ElveAttr | null) {
        this._attr = value;
        if (this._data) this._data.attr = value;
        this.updateAttrIcon();
    }

    onLoad() {
        // 根节点挂了 Button 才会触发点击
        this.node.on(Button.EventType.CLICK, this.emitClick, this);
    }

    onDestroy() {
        this.node?.off(Button.EventType.CLICK, this.emitClick, this);
    }

    updateContent(data: FormationItemData) {
        if (!data) return;
        this.setIcon(data.icon ?? null);
        this.attr = data.attr;
        this.setPower(data.power);
    }

    /** 设置头像，null 清空 */
    setIcon(frame: SpriteFrame | null) {
        if (this._data) this._data.icon = frame;
        this.bindNodes();
        if (this.icon) this.icon.spriteFrame = frame;
    }

    /** 设置战力 */
    setPower(power: number) {
        if (this._data) this._data.power = power;
        this.bindNodes();
        if (this.powerLabel) this.powerLabel.string = String(power);
    }

    private updateAttrIcon() {
        this.bindNodes();
        const sprite = this.shuxingIcon;
        if (!sprite) return;
        const frame = this.attrStyles.find(s => s?.attr === this._attr)?.iconFrame;
        // 有挂载图标时传空路径，作废还没加载完的旧图标
        showSpriteImage(sprite, frame ? '' : elveAttrImage(this._attr));
        if (frame) {
            sprite.spriteFrame = frame;
            sprite.node.active = true;
        }
    }

    /** 没挂载的节点按名字补上；节点还没执行 onLoad 时调用 init 也能生效 */
    private bindNodes() {
        const find = (path: string): Node | null => this.node.getChildByPath(path);
        if (!this.icon) this.icon = find('icon')?.getComponent(Sprite) ?? null;
        if (!this.shuxingIcon) this.shuxingIcon = find('power/shuxing-icon')?.getComponent(Sprite) ?? null;
        if (!this.powerLabel) this.powerLabel = find('power/power-num')?.getComponent(Label) ?? null;
    }
}
