import { _decorator, Component, Node, Label, Sprite, SpriteFrame, EditBox } from 'cc';
const { ccclass, property } = _decorator;

/** 装备数据 */
export interface EquipmentData {
    id: number | string;
    name: string;
    desc: string;
    /** 拥有数量 */
    count: number;
    icon?: SpriteFrame;
}

/** 使用回调:返回装备数据与本次使用数量 */
export type UseCallback = (data: EquipmentData, useCount: number) => void;

@ccclass('EquipmentUsePop')
export class EquipmentUsePop extends Component {
    @property({ type: Node, tooltip: '装备图标(节点上需要有 Sprite)' })
    public equipmentIcon: Node = null;

    @property({ type: Node, tooltip: '装备数量(拥有: xxx,节点上需要有 Label)' })
    public equipmentNum: Node = null;

    @property({ type: Node, tooltip: '装备名称(节点上需要有 Label)' })
    public equipmentName: Node = null;

    @property({ type: Node, tooltip: '装备描述 Desc(节点上需要有 Label)' })
    public equipmentDesc: Node = null;

    @property({ type: EditBox, tooltip: '使用数量输入框' })
    public countEditBox: EditBox = null;

    // ---------- 内部状态 ----------
    private _data: EquipmentData = null;
    private _useCount: number = 1;
    private _onUse: UseCallback = null;

    private get minCount(): number {
        return 1;
    }
    private get maxCount(): number {
        return Math.max(this._data ? this._data.count : 0, this.minCount);
    }

    // ---------- 生命周期 ----------
    onLoad() {
        if (this.countEditBox) {
            this.countEditBox.inputMode = EditBox.InputMode.NUMERIC; // 数字键盘
        }
    }

    onEnable() {
        // 输入框事件在代码中注册,编辑器里不需要再绑定
        this.countEditBox?.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onEditEnded, this);
    }

    onDisable() {
        this.countEditBox?.node?.off(EditBox.EventType.EDITING_DID_ENDED, this.onEditEnded, this);
    }

    // ---------- 弹窗开关 ----------
    // 关闭弹窗
    closePop() {
        this.node.active = false;
        this._data = null;
        this._onUse = null;
    }

    /**
     * 打开弹窗
     * @param data  装备数据
     * @param onUse 点击“使用”后的回调
     */
    openPop(data?: EquipmentData, onUse?: UseCallback) {
        if (data) {
            this._data = data;
            this._onUse = onUse || null;
            this._useCount = this.minCount;
        }
        this.node.active = true;
        // 节点激活后再刷新内容
        this.updatePopContent();
    }

    // 更新弹窗内容
    updatePopContent() {
        const data = this._data;
        if (!data) return;

        if (this.equipmentIcon && data.icon) {
            const sprite = this.equipmentIcon.getComponent(Sprite);
            if (sprite) sprite.spriteFrame = data.icon;
        }
        this.setLabel(this.equipmentName, data.name);
        this.setLabel(this.equipmentNum, `拥有: ${data.count}`);
        this.setLabel(this.equipmentDesc, data.desc);
        this.refreshCount();
    }

    // ---------- 按钮事件(在编辑器中绑定) ----------
    // 点击使用按钮
    onClickUseBtn() {
        if (!this._data) return;
        if (this._data.count <= 0) {
            console.warn('[EquipmentUsePop] 装备数量不足');
            return;
        }
        // 防止输入框里有未提交的内容
        this.onEditEnded();

        const useCount = this._useCount;
        const data = this._data;
        const cb = this._onUse;

        this.closePop();
        cb && cb(data, useCount);
    }

    // 点击max按钮
    onClickMaxBtn() {
        this.setUseCount(this.maxCount);
    }

    // 点击min按钮
    onClickMinBtn() {
        this.setUseCount(this.minCount);
    }

    // 点击加号按钮
    onClickAddBtn() {
        this.setUseCount(this._useCount + 1);
    }

    // 点击减号按钮
    onClickMinusBtn() {
        this.setUseCount(this._useCount - 1);
    }

    // ---------- 输入框事件(代码注册) ----------
    private onEditEnded() {
        if (!this.countEditBox) return;
        const value = parseInt(this.countEditBox.string, 10);
        this.setUseCount(isNaN(value) ? this.minCount : value);
    }

    // ---------- 工具方法 ----------
    private setUseCount(value: number) {
        this._useCount = Math.min(this.maxCount, Math.max(this.minCount, Math.floor(value)));
        this.refreshCount();
    }

    private refreshCount() {
        if (this.countEditBox) {
            this.countEditBox.string = String(this._useCount);
        }
    }

    private setLabel(node: Node, text: string) {
        if (!node) return;
        const label = node.getComponent(Label);
        if (label) label.string = text;
    }
}
