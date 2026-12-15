import { _decorator, Component, Label, Node, Sprite, SpriteFrame, EventTouch } from 'cc';
const { ccclass, property } = _decorator;

export interface PropItemData {
    id: number | string;
    icon?: SpriteFrame | null;   // 道具图标
    quality?: number;            // 品质（从 1 开始，决定背景图）
    count?: number;              // 数量
}

/** 背包中的道具格子（风格与 EquipmentItem 保持一致） */
@ccclass('PropItem')
export class PropItem extends Component {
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

    private _data: PropItemData | null = null;
    private _onClick: ((item: PropItem) => void) | null = null;

    get data() { return this._data; }

    onLoad() {
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    onDestroy() {
        this.node?.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    setData(data: PropItemData) {
        this._data = data;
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

    setClickCallback(cb: (item: PropItem) => void) {
        this._onClick = cb;
    }

    private onTouchEnd(_event: EventTouch) {
        this._onClick?.(this);
    }
}
