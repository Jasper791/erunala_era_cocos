import { _decorator, Label, Node, Sprite, SpriteFrame } from 'cc';
import { BaseListItem } from '../popup-summary/list-pupop/BaseListItem';
const { ccclass, property } = _decorator;

export interface PropItemData {
    id: number | string;
    icon?: SpriteFrame | null;   // 道具图标
    quality?: number;            // 品质（从 1 开始，决定背景图）
    count?: number;              // 数量
}

/** 背包中的道具格子（风格与 EquipmentItem 保持一致） */
@ccclass('PropItem')
export class PropItem extends BaseListItem<PropItemData> {
    @property({ type: Sprite, tooltip: '背景 (bg)' })
    bg: Sprite = null!;

    @property({ type: Sprite, tooltip: '道具图标 (icon)' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: '数量文本 (count)' })
    countLabel: Label = null!;

    @property({
        type: [SpriteFrame],
        tooltip: '不同品质的背景图：第 0 项对应品质 1，以此类推',
    })
    qualityBgFrames: SpriteFrame[] = [];

    // 不能叫 _onClick：会和基类的私有字段重名
    private _itemClick: ((item: PropItem) => void) | null = null;

    onLoad() {
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    onDestroy() {
        this.node?.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    /** 原有用法，保持不变 */
    setData(data: PropItemData) {
        this.updateContent(data);
    }

    /** 渲染界面（init / refresh / setData 都会走到这里） */
    updateContent(data: PropItemData) {
        if (!data) return;
        if (data.icon !== undefined && this.icon) {
            this.icon.spriteFrame = data.icon;
        }
        this.setQuality(data.quality ?? 1);
        this.setCount(data.count ?? 0);
    }

    setQuality(quality: number) {
        if (!this.bg || this.qualityBgFrames.length === 0) return;
        const index = Math.min(Math.max(quality - 1, 0), this.qualityBgFrames.length - 1);
        const frame = this.qualityBgFrames[index];
        if (frame) this.bg.spriteFrame = frame;
    }

    /** 数量 <= 1 时不显示数字 */
    setCount(count: number) {
        if (!this.countLabel) return;
        this.countLabel.node.active = count > 1;
        this.countLabel.string = count > 999 ? '999+' : `${count}`;
    }

    /** 原有用法，保持不变 */
    setClickCallback(cb: (item: PropItem) => void) {
        this._itemClick = cb;
    }

    private onTouchEnd() {
        this._itemClick?.(this);   // 旧回调
        this.emitClick();          // init() 传入的回调
    }
}
