import { _decorator, Component, Node, Label, Sprite, SpriteFrame } from 'cc';
const { ccclass, property } = _decorator;

export interface EquipData {
    icon?: SpriteFrame;   // 图标
    level?: number;       // 等级(图中的 60)
    star?: number;        // 星级(图中的黄星数量)
}

/** 挂在 equipment-wrap 下的每一个格子上 */
@ccclass('EquipSlotItem')
export class EquipSlotItem extends Component {
    @property({ type: Node, tooltip: '有装备时显示的根节点' })
    filledRoot: Node | null = null;

    @property({ type: Node, tooltip: '空位(问号)根节点' })
    emptyRoot: Node | null = null;

    @property(Sprite)
    iconSprite: Sprite | null = null;

    @property(Label)
    levelLabel: Label | null = null;

    @property({ type: [Node], tooltip: '星星节点, 按顺序排列' })
    stars: Node[] = [];

    /** data 为空 => 显示空位 */
    setData(data?: EquipData | null) {
        const has = !!data;
        if (this.filledRoot) this.filledRoot.active = has;
        if (this.emptyRoot) this.emptyRoot.active = !has;
        if (!data) return;

        if (this.iconSprite && data.icon) this.iconSprite.spriteFrame = data.icon;
        if (this.levelLabel) this.levelLabel.string = String(data.level ?? '');
        const star = data.star ?? 0;
        this.stars.forEach((n, i) => (n.active = i < star));
    }
}
