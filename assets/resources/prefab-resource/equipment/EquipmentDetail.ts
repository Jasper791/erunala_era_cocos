import { _decorator, Component, Node, Label, RichText, instantiate, SpriteFrame, isValid } from 'cc';
import { PopupAnim } from '../popup-summary/PopupAnim';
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
    desc: string;               // 装备描述，支持富文本标签；为空时隐藏描述
    icon?: SpriteFrame | null;  // 图标
    level?: number;             // 等级（决定 EquipmentItem 背景）
    stars?: number;             // 星级
    attrs?: EquipmentAttr[];    // 基础属性
    equipped?: boolean;         // 是否已穿戴（决定角标和按钮文案）
    repairable?: boolean;       // 是否显示修复按钮（有磨损且没有穿戴）
    durability?: number;        // 当前耐久
    maxDurability?: number;     // 最大耐久
}

/** 耐久有损耗时的高亮颜色 */
const DAMAGED_COLOR = '#FF5261';
/** 描述文字的颜色，和基础属性一致 */
const DESC_COLOR = '#59677D';
/** 描述的换行宽度，和基础属性同宽；编辑器里设置了 maxWidth 时以编辑器为准 */
const DESC_WIDTH = 580;

/** 装备详情弹窗。节点全部在编辑器里拖，代码不按名字查找 */
@ccclass('EquipmentDetail')
export class EquipmentDetail extends Component {
    // ===== 顶部：图标 + 名称 + 类型 =====
    @property({ type: EquipmentItem, tooltip: '装备图标组件 (content/EquipmentName/EquipmentItem)' })
    equipmentItem: EquipmentItem = null!;

    @property({ type: Label, tooltip: '装备名称 (content/EquipmentName/Name)' })
    nameLabel: Label = null!;

    @property({ type: RichText, tooltip: '耐久度富文本 (content/EquipmentName/durabilityText)' })
    durabilityText: RichText | null = null;

    // ===== 描述 =====
    @property({ type: RichText, displayName: '装备描述', tooltip: 'content/Desc-RichText' })
    descText: RichText | null = null;

    // ===== 基础属性 =====
    @property({ type: Node, tooltip: '基础属性容器 (content/BasicAttributes)，属性行会添加到这里' })
    attrsWrap: Node = null!;

    @property({ type: Node, tooltip: '属性行模板（如"攻击：+43"那一行，作为克隆模板，默认隐藏）' })
    attrTemplate: Node = null!;

    // ===== 按钮 / 遮罩 =====
    @property({ type: Node, tooltip: '穿戴按钮 (content/operation-section/chuandai-btn)，没有设置穿戴回调时隐藏' })
    equipBtn: Node = null!;

    @property({ type: Label, tooltip: '穿戴按钮上的文字 (content/operation-section/chuandai-btn/Label)' })
    equipBtnLabel: Label | null = null;

    @property({ type: Node, tooltip: '修复按钮 (content/operation-section/xiufu-btn)，可修复时显示' })
    repairBtn: Node | null = null;

    @property({ type: Node, tooltip: '遮罩 (mask)，点击关闭' })
    mask: Node = null!;

    @property({ type: Node, displayName: '弹窗面板', tooltip: 'content，打开和关闭时上下移动；不拖则只有淡入淡出' })
    content: Node | null = null;

    private _data: EquipmentDetailData | null = null;
    private _attrNodes: Node[] = [];
    private _onEquip: ((data: EquipmentDetailData) => void) | null = null;
    private _onRepair: ((data: EquipmentDetailData) => void) | null = null;
    private _onClose: (() => void) | null = null;
    private _anim: PopupAnim | null = null;
    /** 正在播放关闭动画 */
    private _closing = false;

    get data() { return this._data; }

    onLoad() {
        this.checkNodes();
        // 模板仅用于克隆，默认隐藏
        if (this.attrTemplate) {
            this.attrTemplate.active = false;
        }
        // 详情页里的装备图标仅展示，不可勾选
        if (this.equipmentItem) {
            this.equipmentItem.setCheckable(false);
        }
        this.equipBtn?.on(Node.EventType.TOUCH_END, this.onEquipClick, this);
        this.repairBtn?.on(Node.EventType.TOUCH_END, this.onRepairClick, this);
        this.mask?.on(Node.EventType.TOUCH_END, this.onMaskClick, this);
    }

    onDisable() {
        this._anim?.stop();
        this._closing = false;
    }

    onDestroy() {
        // 节点销毁时子节点可能已先于组件释放，isValid 保护防止对已销毁节点调 off
        if (isValid(this.equipBtn)) this.equipBtn.off(Node.EventType.TOUCH_END, this.onEquipClick, this);
        if (isValid(this.repairBtn)) this.repairBtn.off(Node.EventType.TOUCH_END, this.onRepairClick, this);
        if (isValid(this.mask)) this.mask.off(Node.EventType.TOUCH_END, this.onMaskClick, this);
    }

    /** 设置数据并刷新整个详情页 */
    setData(data: EquipmentDetailData) {
        this._data = data;
        console.log('equipmentDetail data',data)

        // 图标 / 等级背景 / 星级，全部交给 EquipmentItem
        const itemData: EquipmentData = {
            id: data.id,
            icon: data.icon,
            level: data.level ?? 1,
            stars: data.stars ?? 0,
            checkable: false,
            checked: false,
            isUse: data.equipped ?? false,
        };
        this.equipmentItem?.setData(itemData);

        if (this.nameLabel) this.nameLabel.string = data.name ?? '';
        this.setDesc(data.desc);

        this.setAttrs(data.attrs ?? []);
        this.setDurability(data.durability, data.maxDurability);
        this.setEquipped(data.equipped ?? false);
    }

    /** 设置描述：自动换行，弹窗高度跟着变；没有描述时隐藏，不留空白 */
    setDesc(desc?: string) {
        const text = this.descText;
        if (!text) return;
        text.node.active = !!desc;
        if (!desc) return;
        if (!text.maxWidth) text.maxWidth = DESC_WIDTH;
        text.string = `<color=${DESC_COLOR}>${desc}</color>`;
    }

    /** 刷新基础属性列表：克隆 / 复用 / 隐藏多余行 */
    setAttrs(attrs: EquipmentAttr[]) {
        if (!this.attrsWrap || !this.attrTemplate) return;
        // 预制体里预放的示例行都要隐藏，不只是模板那一行，否则会显示成假属性
        this.attrsWrap.children.forEach(row => {
            if (row.name === this.attrTemplate.name && !this._attrNodes.includes(row)) row.active = false;
        });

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

    /**
     * 设置耐久度：有损耗（当前 < 最大）时，当前值用红色凸显；满耐久保持默认颜色。
     * 修复后调用 setDurability(max, max) 即可恢复。
     */
    setDurability(durability?: number, maxDurability?: number) {
        if (this._data) {
            this._data.durability = durability;
            this._data.maxDurability = maxDurability;
        }
        if (this.durabilityText) {
            if (durability == null || maxDurability == null) {
                this.durabilityText.node.active = false;
            } else {
                this.durabilityText.node.active = true;
                const cur = durability < maxDurability
                    ? `<color=${DAMAGED_COLOR}>${durability}</color>`
                    : `${durability}`;
                this.durabilityText.string = `耐久度：${cur}/${maxDurability}`;
            }
        }
    }

    /** 设置穿戴状态（改变按钮文案），同时刷新两个按钮是否显示 */
    setEquipped(equipped: boolean) {
        if (this._data) this._data.equipped = equipped;
        if (this.equipBtnLabel) {
            this.equipBtnLabel.string = equipped ? '卸下' : '穿戴';
        }
        const canEquip = !!this._onEquip;
        const canRepair = !!this._data?.repairable;
        if (this.equipBtn) this.equipBtn.active = canEquip;
        if (this.repairBtn) this.repairBtn.active = canRepair;
        // 两个按钮都不显示时，整行一起隐藏，不留空白
        const row = this.repairBtn?.parent;
        if (row && row === this.equipBtn?.parent) row.active = canEquip || canRepair;
    }

    /** 漏拖或拖错时在控制台指出 */
    private checkNodes() {
        const nodes: Record<string, unknown> = {
            装备图标: this.equipmentItem, 装备名称: this.nameLabel, 装备描述: this.descText, 耐久度: this.durabilityText,
            属性容器: this.attrsWrap, 属性行模板: this.attrTemplate, 穿戴按钮: this.equipBtn, 穿戴按钮文字: this.equipBtnLabel,
            修复按钮: this.repairBtn, 遮罩: this.mask, 弹窗面板: this.content,
        };
        const missing = Object.keys(nodes).filter(name => !nodes[name]);
        if (missing.length) console.error(`[EquipmentDetail] 没有拖: ${missing.join('、')}`);
        if (this.equipBtn && this.equipBtn === this.repairBtn) console.error('[EquipmentDetail] 穿戴按钮和修复按钮拖成了同一个节点');
    }

    /** 穿戴 / 卸下按钮回调，要在 show 之前设置；不设置时不显示按钮，只能查看 */
    setEquipCallback(cb: (data: EquipmentDetailData) => void) {
        this._onEquip = cb;
    }

    /** 修复按钮回调 */
    setRepairCallback(cb: (data: EquipmentDetailData) => void) {
        this._onRepair = cb;
    }

    /** 关闭回调 */
    setCloseCallback(cb: () => void) {
        this._onClose = cb;
    }

    /** 显示详情页（可同时传入数据） */
    show(data?: EquipmentDetailData) {
        if (data) this.setData(data);
        this.node.active = true;
        // 内容填完再播动画；关闭动画没播完时重新打开也从这里接上
        this._closing = false;
        this._anim = this._anim ?? new PopupAnim(this.node, this.content);
        this._anim.open();
    }

    /** 隐藏详情页，动画播完才真正隐藏 */
    hide() {
        if (this._closing) return;
        const done = () => {
            this.node.active = false;
            this._onClose?.();
        };
        if (!this._anim || !this.node.activeInHierarchy) return done();
        this._closing = true;
        this._anim.close(done);
    }

    private onEquipClick() {
        if (!this._data || this._closing) return;
        this._onEquip?.(this._data);
    }

    private onRepairClick() {
        if (!this._data?.repairable || this._closing) return;
        this._onRepair?.(this._data);
    }

    private onMaskClick() {
        this.hide();
    }
}