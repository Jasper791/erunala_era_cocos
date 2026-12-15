import { _decorator, Node, Sprite, SpriteFrame, instantiate, EventTouch } from 'cc';
import { BaseListItem } from '../popup-summary/list-pupop/BaseListItem';
const { ccclass, property } = _decorator;

export interface EquipmentData {
    id: number | string;
    icon?: SpriteFrame | null;   // 装备图标
    level?: number;              // 装备等级（从 1 开始，决定背景图）
    stars?: number;              // 星级
    checkable?: boolean;         // 是否可勾选（配置）
    checked?: boolean;           // 当前是否已勾选
    isUse?: boolean;             // 是否使用中（默认 false）
}

@ccclass('EquipmentItem')
export class EquipmentItem extends BaseListItem<EquipmentData> {
    @property({ type: Sprite, tooltip: '背景 (bg)' })
    bg: Sprite = null!;

    @property({ type: Sprite, tooltip: '装备图标 (equiment-icon)' })
    equipmentIcon: Sprite = null!;

    @property({ type: Node, tooltip: '使用中标记 (is-use-tag)' })
    isUseTag: Node = null!;

    @property({ type: Node, tooltip: '星星容器 (starts-wrap)' })
    startsWrap: Node = null!;

    @property({ type: Node, tooltip: '星星模板节点 (start)' })
    startTemplate: Node = null!;

    @property({ type: Node, tooltip: '选中标记 (checked-tag)' })
    checkedTag: Node = null!;

    @property({
        type: [SpriteFrame],
        tooltip: '不同等级的背景图：第 0 项对应等级 1，第 1 项对应等级 2，以此类推',
    })
    levelBgFrames: SpriteFrame[] = [];

    @property({ tooltip: '是否可勾选（默认配置，setData 传入 checkable 可覆盖）' })
    checkable = true;

    private _level = 1;
    private _checked = false;
    private _isUse = false;          // 是否使用中，默认 false
    private _starNodes: Node[] = [];
    // 注意：基类已有 private _onClick，这里必须换名，否则 TS 报重名冲突
    private _clickCb: ((item: EquipmentItem) => void) | null = null;
    private _onCheckedChange: ((item: EquipmentItem, checked: boolean) => void) | null = null;

    get level() { return this._level; }
    get checked() { return this._checked; }
    get isUse() { return this._isUse; }

    onLoad() {
        // 星星模板仅用于克隆，默认隐藏
        if (this.startTemplate) {
            this.startTemplate.active = false;
        }
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.refreshChecked();
        this.refreshIsUse();
    }

    onDestroy() {
        this.node.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    /** BaseListItem 要求实现：ListPopup 调用 init() 时会走到这里 */
    updateContent(data: EquipmentData, _index: number) {
        if (!data) return;
        this.setData(data);
    }

    /** 设置数据并刷新显示（未传的字段会回落到默认值，方便列表复用 item） */
    setData(data: EquipmentData) {
        this._data = data;

        if (data.checkable !== undefined) {
            this.checkable = data.checkable;
        }
        if (data.icon !== undefined && this.equipmentIcon) {
            this.equipmentIcon.spriteFrame = data.icon;
        }
        this.setLevel(data.level ?? 1);
        this.setStars(data.stars ?? 0);
        this.setChecked(data.checked ?? false);
        this.setIsUse(data.isUse ?? false);
    }

    /** 设置等级并切换对应背景图（等级从 1 开始） */
    setLevel(level: number) {
        this._level = level;
        if (!this.bg || this.levelBgFrames.length === 0) return;

        // 超出配置范围时，取最低 / 最高档，避免越界
        const index = Math.min(Math.max(level - 1, 0), this.levelBgFrames.length - 1);
        const frame = this.levelBgFrames[index];
        if (frame) {
            this.bg.spriteFrame = frame;
        }
    }

    /** 设置是否使用中：控制 is-use-tag 的显隐 */
    setIsUse(isUse: boolean) {
        if (this._isUse === isUse) {
            this.refreshIsUse();   // 状态未变也同步一次，防止节点初始 active 与状态不一致
            return;
        }
        this._isUse = isUse;
        this.refreshIsUse();
    }

    /** 单独修改"是否可勾选"配置 */
    setCheckable(checkable: boolean) {
        this.checkable = checkable;
        if (!checkable) {
            this._checked = false;   // 不可勾选时清除已勾选状态
        }
        this.refreshChecked();
    }

    /** 设置星级：根据数量克隆 / 隐藏星星节点 */
    setStars(count: number) {
        if (!this.startsWrap || !this.startTemplate) return;

        while (this._starNodes.length < count) {
            const star = instantiate(this.startTemplate);
            star.parent = this.startsWrap;
            this._starNodes.push(star);
        }
        this._starNodes.forEach((star, i) => {
            star.active = i < count;
        });
        this.startsWrap.active = count > 0;
    }

    /** 设置选中状态（不可勾选时无效） */
    setChecked(checked: boolean) {
        if (!this.checkable) {
            checked = false;
        }
        const changed = this._checked !== checked;
        this._checked = checked;
        this.refreshChecked();
        if (changed) {
            this._onCheckedChange?.(this, checked);
        }
    }

    /** 切换选中（不可勾选时无效） */
    toggleChecked() {
        if (!this.checkable) return;
        this.setChecked(!this._checked);
    }

    /** 点击回调（无论是否可勾选都会触发） */
    setClickCallback(cb: (item: EquipmentItem) => void) {
        this._clickCb = cb;
    }

    /** 勾选状态变化回调 */
    setCheckedChangeCallback(cb: (item: EquipmentItem, checked: boolean) => void) {
        this._onCheckedChange = cb;
    }

    private refreshChecked() {
        if (this.checkedTag) {
            this.checkedTag.active = this.checkable && this._checked;
        }
    }

    private refreshIsUse() {
        if (this.isUseTag) {
            this.isUseTag.active = this._isUse;
        }
    }

    private onTouchEnd(_event: EventTouch) {
        // 可勾选时，点击自动切换勾选状态
        if (this.checkable) {
            this.toggleChecked();
        }
        this._clickCb?.(this);
        // 同时触发基类点击回调（仅在通过 init() 传入 onClick 时生效，不影响原有用法）
        this.emitClick();
    }
}
