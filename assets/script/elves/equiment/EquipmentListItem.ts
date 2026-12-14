import { _decorator, Node, Label, RichText, Sprite, SpriteFrame } from 'cc';
import { BaseListItem } from '../../../resources/prefab-resource/popup-summary/list-pupop/BaseListItem';   // 路径按你项目调整
const { ccclass, property } = _decorator;

export interface EquipmentData {
    id: number;
    type: number;            // tab 下标: 0爪饰 1护甲 2头饰 3足环 4护符
    name: string;
    durability: number;
    maxDurability: number;
    star: number;            // 1~5
    icon?: SpriteFrame;
    ownerIcon?: SpriteFrame; // 被其他精灵穿戴时的头像
    equipped?: boolean;      // true => 显示"更换"
}

/** 挂在 item 预制体根节点上 */
@ccclass('EquipmentListItem')
export class EquipmentListItem extends BaseListItem {
    @property(Sprite) iconSprite: Sprite = null!;
    @property({ type: Node, tooltip: '下面放 5 个星星子节点' }) starRoot: Node = null!;
    @property(Label) nameLabel: Label = null!;
    @property({ type: RichText }) durabilityRich: RichText = null!;
    @property(Node) ownerNode: Node = null!;
    @property({ type: Node, tooltip: '蓝色 穿戴' }) wearBtn: Node = null!;
    @property({ type: Node, tooltip: '橙色 更换' }) swapBtn: Node = null!;

    onLoad() {
        this.wearBtn.on(Node.EventType.TOUCH_END, this.onBtnClick, this);
        this.swapBtn.on(Node.EventType.TOUCH_END, this.onBtnClick, this);
    }

    private onBtnClick() {
        // 触发 ListPopup 的 onItemClick
        (this as any).emitClick();
    }
    updateContent(data: EquipmentData, index: number) {
        (this as any).data = data;
        this.refresh();
    }

    /** 根据 this.data 刷新界面; 外部可调用 popup.getItem(id)?.refresh() */
    refresh() {
        const d = (this as any).data as EquipmentData;
        if (!d) return;

        this.nameLabel.string = d.name;

        const cur = d.durability < 80
            ? `<color=#FF4D5E>${d.durability}</color>` : `${d.durability}`;
        this.durabilityRich.string = `耐久度:${cur}/${d.maxDurability}`;

        if (d.icon) this.iconSprite.spriteFrame = d.icon;
        this.starRoot.children.forEach((s, i) => (s.active = i < d.star));

        const equipped = !!d.equipped;
        this.ownerNode.active = equipped;
        if (equipped && d.ownerIcon) {
            const sp = this.ownerNode.getComponent(Sprite);
            if (sp) sp.spriteFrame = d.ownerIcon;
        }
        this.wearBtn.active = !equipped;
        this.swapBtn.active = equipped;
    }
}
