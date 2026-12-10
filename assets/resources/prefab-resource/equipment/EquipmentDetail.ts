import { _decorator, Component, Node, Label, instantiate, SpriteFrame } from 'cc';
import { EquipmentItem, EquipmentData } from './EquipmentItem';
const { ccclass, property } = _decorator;

/** 装备属性（基础属性列表的一行） */
export interface EquipmentAttr {
    name: string;           // 如 "攻击"
    value: string | number; // 如 "+43" 或 "+3%"
}

/** 详情页数据 */
export interface EquipmentDetailData {
    id: number | string;
    name: string;               // 装备名称
    type: string;               // 装备类型（手套等）
    desc: string;               // 装备描述
    icon?: SpriteFrame | null;  // 图标
    level?: number;             // 等级（决定 EquipmentItem 背景）
    stars?: number;             // 星级
    attrs?: EquipmentAttr[];    // 基础属性
    equipped?: boolean;         // 是否已穿戴（决定按钮文案）
}

@ccclass('EquipmentDetail')
export class EquipmentDetail extends Component {
    // ===== 顶部：图标 + 名称 + 类型 =====
    @property({ type: EquipmentItem, tooltip: '装备图标组件 (content/EquipmentName/EquipmentItem)' })
    equipmentItem: EquipmentItem = null!;

    @property({ type: Label, tooltip: '装备名称 (content/EquipmentName/Name)' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '装备类型 (content/EquipmentName/Label)' })
    typeLabel: Label = null!;

    // ===== 描述 =====
    @property({ type: Label, tooltip: '装备描述 (content/Desc)，建议 Overflow=Clamp 并限制两行高度' })
    descLabel: Label = null!;

    // ===== 基础属性 =====
    @property({ type: Node, tooltip: '基础属性容器 (content/BasicAttributes)，属性行会添加到这里' })
    attrsWrap: Node = null!;

    @property({ type: Node, tooltip: '属性行模板（如"攻击：+43"那一行，作为克隆模板，默认隐藏）' })
    attrTemplate: Node = null!;

    // ===== 按钮 / 遮罩 =====
    @property({ type: Node, tooltip: '穿戴按钮 (content/chuandai-btn)' })
    equipBtn: Node = null!;

    @property({ type: Label, tooltip: '穿戴按钮上的文字（可选）' })
    equipBtnLabel: Label | null = null;

    @property({ type: Node, tooltip: '遮罩 (mask)，点击关闭' })
    mask: Node = null!;

    private _data: EquipmentDetailData | null = null;
    private _attrNodes: Node[] = [];
    private _onEquip: ((data: EquipmentDetailData) => void) | null = null;
    private _onClose: (() => void) | null = null;

    get data() { return this._data; }

    onLoad() {
        // 模板仅用于克隆，默认隐藏
        if (this.attrTemplate) {
            this.attrTemplate.active = false;
        }
        // 详情页里的装备图标仅展示，不可勾选
        if (this.equipmentItem) {
            this.equipmentItem.setCheckable(false);
        }
        this.equipBtn?.on(Node.EventType.TOUCH_END, this.onEquipClick, this);
        this.mask?.on(Node.EventType.TOUCH_END, this.onMaskClick, this);
    }

    onDestroy() {
        this.equipBtn?.off(Node.EventType.TOUCH_END, this.onEquipClick, this);
        this.mask?.off(Node.EventType.TOUCH_END, this.onMaskClick, this);
    }

    /** 设置数据并刷新整个详情页 */
    setData(data: EquipmentDetailData) {
        this._data = data;

        // 图标 / 等级背景 / 星级，全部交给 EquipmentItem
        const itemData: EquipmentData = {
            id: data.id,
            icon: data.icon,
            level: data.level ?? 1,
            stars: data.stars ?? 0,
            checkable: false,
            checked: false,
        };
        this.equipmentItem?.setData(itemData);

        if (this.nameLabel) this.nameLabel.string = data.name ?? '';
        if (this.typeLabel) this.typeLabel.string = `类型：${data.type ?? ''}`;
        if (this.descLabel) this.descLabel.string = data.desc ?? '';

        this.setAttrs(data.attrs ?? []);
        this.setEquipped(data.equipped ?? false);
    }

    /** 刷新基础属性列表：克隆 / 复用 / 隐藏多余行 */
    setAttrs(attrs: EquipmentAttr[]) {
        if (!this.attrsWrap || !this.attrTemplate) return;

        while (this._attrNodes.length < attrs.length) {
            const row = instantiate(this.attrTemplate);
            row.parent = this.attrsWrap;
            this._attrNodes.push(row);
        }
        this._attrNodes.forEach((row, i) => {
            const attr = attrs[i];
            row.active = !!attr;
            if (!attr) return;
            const label = row.getComponentInChildren(Label) ?? row.getComponent(Label);
            if (label) {
                label.string = `${attr.name}：${attr.value}`;
            }
        });
    }

    /** 设置穿戴状态（改变按钮文案） */
    setEquipped(equipped: boolean) {
        if (this._data) this._data.equipped = equipped;
        if (this.equipBtnLabel) {
            this.equipBtnLabel.string = equipped ? '卸下' : '穿戴';
        }
    }

    /** 穿戴 / 卸下按钮回调 */
    setEquipCallback(cb: (data: EquipmentDetailData) => void) {
        this._onEquip = cb;
    }

    /** 关闭回调 */
    setCloseCallback(cb: () => void) {
        this._onClose = cb;
    }

    /** 显示详情页（可同时传入数据） */
    show(data?: EquipmentDetailData) {
        if (data) this.setData(data);
        this.node.active = true;
    }

    /** 隐藏详情页 */
    hide() {
        this.node.active = false;
        this._onClose?.();
    }

    private onEquipClick() {
        if (!this._data) return;
        this._onEquip?.(this._data);
    }

    private onMaskClick() {
        this.hide();
    }
}
