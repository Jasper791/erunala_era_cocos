import { _decorator, Component, Node, Label, Layout, RichText, instantiate, SpriteFrame, isValid } from 'cc';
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
    equipped?: boolean;         // 是否已穿戴（决定按钮文案 / 是否可修复）
    durability?: number;        // 当前耐久
    maxDurability?: number;     // 最大耐久
}

/** 耐久有损耗时的高亮颜色 */
const DAMAGED_COLOR = '#FF3B30';
/** 一排放 3 个按钮时的缩放 */
const THREE_BTN_SCALE = 0.75;

@ccclass('EquipmentDetail')
export class EquipmentDetail extends Component {
    // ===== 顶部：图标 + 名称 + 类型 =====
    @property({ type: EquipmentItem, tooltip: '装备图标组件 (content/EquipmentName/EquipmentItem)' })
    equipmentItem: EquipmentItem = null!;

    @property({ type: Label, tooltip: '装备名称 (content/EquipmentName/Name)' })
    nameLabel: Label = null!;

    @property({ type: RichText, tooltip: '耐久度富文本 (content/EquipmentName/RichText)' })
    durabilityText: RichText | null = null;

    // ===== 描述 =====
    @property({ type: Label, tooltip: '装备描述 (content/Desc)，建议 Overflow=Clamp 并限制两行高度' })
    descLabel: Label = null!;

    // ===== 基础属性 =====
    @property({ type: Node, tooltip: '基础属性容器 (content/BasicAttributes)，属性行会添加到这里' })
    attrsWrap: Node = null!;

    @property({ type: Node, tooltip: '属性行模板（如"攻击：+43"那一行，作为克隆模板，默认隐藏）' })
    attrTemplate: Node = null!;

    // ===== 按钮 / 遮罩 =====
    @property({ type: Node, tooltip: '穿戴按钮 (content/operation-section/chuandai-btn)' })
    equipBtn: Node = null!;

    @property({ type: Label, tooltip: '穿戴按钮上的文字（可选）' })
    equipBtnLabel: Label | null = null;

    @property({ type: Node, tooltip: '修复按钮 (content/operation-section/xiufu-btn)，仅已装备时显示' })
    repairBtn: Node | null = null;

    @property({ type: Node, tooltip: '遮罩 (mask)，点击关闭' })
    mask: Node = null!;

    private _data: EquipmentDetailData | null = null;
    private _attrNodes: Node[] = [];
    private _onEquip: ((data: EquipmentDetailData) => void) | null = null;
    private _onRepair: ((data: EquipmentDetailData) => void) | null = null;
    private _onClose: (() => void) | null = null;
    /** 升级、融合按钮：预制体里没有，用穿戴按钮克隆 */
    private _extraBtns: Node[] = [];
    private _onUpgrade: ((data: EquipmentDetailData) => void) | null = null;
    private _onMerge: ((data: EquipmentDetailData) => void) | null = null;

    get data() { return this._data; }

    /** 是否有耐久损耗 */
    get isDamaged(): boolean {
        const d = this._data;
        if (!d || d.durability == null || d.maxDurability == null) return false;
        return d.durability < d.maxDurability;
    }

    onLoad() {
        this.bindButtons();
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

    onDestroy() {
        // 节点销毁时子节点可能已先于组件释放，isValid 保护防止对已销毁节点调 off
        if (isValid(this.equipBtn)) this.equipBtn.off(Node.EventType.TOUCH_END, this.onEquipClick, this);
        if (isValid(this.repairBtn)) this.repairBtn.off(Node.EventType.TOUCH_END, this.onRepairClick, this);
        if (isValid(this.mask)) this.mask.off(Node.EventType.TOUCH_END, this.onMaskClick, this);
    }

    /** 设置数据并刷新整个详情页 */
    setData(data: EquipmentDetailData) {
        this._data = data;
        this.bindButtons();   // 弹窗第一次打开时 onLoad 晚于 setData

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
        if (this.descLabel) this.descLabel.string = data.desc ?? '';

        this.setAttrs(data.attrs ?? []);
        this.setDurability(data.durability, data.maxDurability);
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
        this.refreshRepairBtn();
    }

    /** 设置穿戴状态（改变按钮文案，并决定是否显示修复按钮） */
    setEquipped(equipped: boolean) {
        if (this._data) this._data.equipped = equipped;
        if (this.equipBtnLabel) {
            this.equipBtnLabel.string = equipped ? '卸下' : '穿戴';
        }
        this.refreshRepairBtn();
        this.refreshExtraBtns();
    }

    /** 预制体里没有绑定的按钮，按节点名查找 */
    private bindButtons() {
        if (!this.equipBtnLabel) this.equipBtnLabel = this.equipBtn?.getChildByName('Label')?.getComponent(Label) ?? null;
        if (!this.repairBtn) this.repairBtn = this.equipBtn?.parent?.getChildByName('xiufu-btn') ?? null;
    }

    /** 设置升级、融合按钮的回调；穿戴中的装备不能升级和融合，按钮会隐藏 */
    setGrowCallbacks(onUpgrade: (data: EquipmentDetailData) => void, onMerge: (data: EquipmentDetailData) => void) {
        if (!this.equipBtn?.parent) return;
        this._onUpgrade = onUpgrade;
        this._onMerge = onMerge;
        if (!this._extraBtns.length) {
            this._extraBtns = [
                this.createBtn('升级', () => this._data && this._onUpgrade?.(this._data)),
                this.createBtn('融合', () => this._data && this._onMerge?.(this._data)),
            ];
        }
        this.refreshExtraBtns();
    }

    private createBtn(text: string, onClick: () => void): Node {
        const btn = instantiate(this.equipBtn);
        btn.parent = this.equipBtn.parent;
        const label = btn.getChildByName('Label')?.getComponent(Label);
        if (label) label.string = text;
        btn.on(Node.EventType.TOUCH_END, onClick, this);
        return btn;
    }

    private refreshExtraBtns() {
        if (!this._extraBtns.length) return;
        const show = !this._data?.equipped;
        const layout = this.equipBtn.parent!.getComponent(Layout);
        if (layout) layout.affectedByScale = true;
        this._extraBtns.forEach(btn => { btn.active = show; });
        [this.equipBtn, ...this._extraBtns].forEach(btn => btn.setScale(show ? THREE_BTN_SCALE : 1, show ? THREE_BTN_SCALE : 1, 1));
    }

    /** 仅已装备且有耐久数据时显示修复按钮 */
    private refreshRepairBtn() {
        if (!this.repairBtn) return;
        this.repairBtn.active = !!this._data?.equipped && this._data.durability != null;
    }

    /** 穿戴 / 卸下按钮回调 */
    setEquipCallback(cb: (data: EquipmentDetailData) => void) {
        this._onEquip = cb;
    }

    /** 修复按钮回调（外部扣费/请求成功后，请调用 setDurability(max, max)） */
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

    private onRepairClick() {
        if (!this._data || !this._data.equipped) return;
        // 耐久已满，无需修复
        if (!this.isDamaged) return;
        this._onRepair?.(this._data);
    }

    private onMaskClick() {
        this.hide();
    }
}