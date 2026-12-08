import { _decorator, Component, Node, Sprite, SpriteFrame, instantiate, EventTouch, Label } from 'cc';
const { ccclass, property } = _decorator;

export interface EquipmentData {
    id: number | string;
    icon?: SpriteFrame | null;   // 装备图标
    level?: number;              // 装备等级（从 1 开始，决定背景图）
    stars?: number;              // 星级
    checkable?: boolean;         // 是否可勾选（配置）
    checked?: boolean;           // 当前是否已勾选
    stock?: number;              // 库存数量
    showStock?: boolean;         // 是否显示库存数量（配置）
}

@ccclass('EquipmentItem')
export class EquipmentItem extends Component {
    @property({ type: Sprite, tooltip: '背景 (bg)' })
    bg: Sprite = null!;

    @property({ type: Sprite, tooltip: '装备图标 (equiment-icon)' })
    equipmentIcon: Sprite = null!;

    @property({ type: Node, tooltip: '库存数量节点 (stock-num)，节点上需要挂 Label 组件' })
    stockNum: Node = null!;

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

    @property({ tooltip: '是否显示库存数量（默认配置，setData 传入 showStock 可覆盖）' })
    showStock = true;

    private _data: EquipmentData | null = null;
    private _level = 1;
    private _stock = 0;
    private _checked = false;
    private _starNodes: Node[] = [];
    private _stockLabel: Label | null = null;
    private _onClick: ((item: EquipmentItem) => void) | null = null;
    private _onCheckedChange: ((item: EquipmentItem, checked: boolean) => void) | null = null;

    get data() { return this._data; }
    get level() { return this._level; }
    get stock() { return this._stock; }
    get checked() { return this._checked; }

    onLoad() {
        // 星星模板仅用于克隆，默认隐藏
        if (this.startTemplate) {
            this.startTemplate.active = false;
        }
        if (this.stockNum) {
            this._stockLabel = this.stockNum.getComponent(Label);
        }
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.refreshChecked();
        this.refreshStock();
    }

    onDestroy() {
        this.node.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    /** 设置数据并刷新显示 */
    setData(data: EquipmentData) {
        this._data = data;

        if (data.checkable !== undefined) {
            this.checkable = data.checkable;
        }
        if (data.showStock !== undefined) {
            this.showStock = data.showStock;
        }
        if (data.icon !== undefined && this.equipmentIcon) {
            this.equipmentIcon.spriteFrame = data.icon;
        }
        this.setLevel(data.level ?? 1);
        this.setStars(data.stars ?? 0);
        this.setStock(data.stock ?? 0);
        this.setChecked(data.checked ?? false);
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

    /** 设置库存数量并刷新显示 */
    setStock(stock: number) {
        this._stock = stock;
        this.refreshStock();
    }

    /** 单独修改"是否显示库存数量"配置 */
    setShowStock(show: boolean) {
        this.showStock = show;
        this.refreshStock();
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
        this._onClick = cb;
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

    private refreshStock() {
        if (!this.stockNum) return;

        this.stockNum.active = this.showStock;
        if (this.showStock) {
            if (!this._stockLabel) {
                this._stockLabel = this.stockNum.getComponent(Label);
            }
            if (this._stockLabel) {
                this._stockLabel.string = String(this._stock);
            }
        }
    }

    private onTouchEnd(_event: EventTouch) {
        // 可勾选时，点击自动切换勾选状态
        if (this.checkable) {
            this.toggleChecked();
        }
        this._onClick?.(this);
    }
}