import { _decorator, Component, Node, Sprite, SpriteFrame } from 'cc';
const { ccclass, property } = _decorator;

/** 装备品质(对应背景:蓝 / 紫 / 橙) */
export enum Quality { Blue = 0, Purple = 1, Orange = 2 }

/** 装备类型(对应底部 5 个页签) */
export enum EquipType { Claw = 0, Armor = 1, Head = 2, Earring = 3, Amulet = 4 }

export interface EquipData {
    id: number;
    name: string;
    type: EquipType;
    quality: Quality;
    star: number;       // 当前星级
    progress: number;   // 当前星级的升星进度(如 1/3 里的 1)
    icon?: SpriteFrame;
}

/**
 * 单个装备格子视图:列表项、左侧当前装备、右侧预览装备都用它
 *
 * 预制体节点结构建议:
 *   Item (本脚本 + 点击区域)
 *     ├ Bg          Sprite  品质底图
 *     ├ Icon        Sprite  装备图标
 *     ├ Stars       下面放 N 个星星节点(从左到右)
 *     ├ SelectedMark 选中遮罩 + 绿色对勾
 *     └ RedDot      红点
 */
@ccclass('EquipItemView')
export class EquipItemView extends Component {
    @property({ type: Sprite, tooltip: '品质底图' }) bg: Sprite | null = null;
    @property({ type: Sprite, tooltip: '装备图标' }) icon: Sprite | null = null;
    @property({ type: [Node], tooltip: '星星节点,按顺序拖入(显示前 N 个)' }) starNodes: Node[] = [];
    @property({ type: Node, tooltip: '选中遮罩 + 对勾,可不填' }) selectedMark: Node | null = null;
    @property({ type: Node, tooltip: '红点,可不填' }) redDot: Node | null = null;
    @property({ type: [SpriteFrame], tooltip: '品质底图:下标 0 蓝 / 1 紫 / 2 橙' }) qualityFrames: SpriteFrame[] = [];

    data: EquipData | null = null;
    /** 点击回调(由列表设置) */
    clickHandler: ((view: EquipItemView) => void) | null = null;

    onLoad() {
        this.node.on(Node.EventType.TOUCH_END, () => this.clickHandler?.(this), this);
    }

    onDestroy() {
        this.node.off(Node.EventType.TOUCH_END);
    }

    setData(d: EquipData | null) {
        this.data = d;
        this.node.active = !!d;
        if (!d) return;
        if (this.bg && this.qualityFrames[d.quality]) this.bg.spriteFrame = this.qualityFrames[d.quality];
        if (this.icon && d.icon) this.icon.spriteFrame = d.icon;
        this.starNodes.forEach((n, i) => (n.active = i < d.star));
    }

    setSelected(v: boolean) {
        if (this.selectedMark) this.selectedMark.active = v;
    }

    setRedDot(v: boolean) {
        if (this.redDot) this.redDot.active = v;
    }
}
