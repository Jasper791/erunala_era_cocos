import { _decorator, Button, Component, Node, Label, Layout, SpriteFrame, EventTouch, RichText } from 'cc';
import { PropItem, PropItemData } from './PropItem';
import { NumberInput } from '../number-input/NumberInput';
import { PopupAnim } from '../popup-summary/PopupAnim';
import { ToastManager } from '../toast/ToastManager';
const { ccclass, property } = _decorator;

/** 道具数据 */
export interface PropData {
    id: number | string;
    name: string;
    desc: string;
    /** 拥有数量 */
    count: number;
    icon?: SpriteFrame | null;
    /** 品质（从 1 开始，决定 PropItem 背景） */
    quality?: number;
}

/** 使用回调：返回道具数据与本次使用数量 */
export type UseCallback = (data: PropData, useCount: number) => void;

@ccclass('PropUsePop')
export class PropUsePop extends Component {
    @property({ type: PropItem, tooltip: '道具格子组件 (content/EquipmentName/PropItem)' })
    propItem: PropItem = null!;

    @property({ type: Label, tooltip: '道具名称 (content/EquipmentName/Name)' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '拥有数量 (content/EquipmentName/Num)，显示为"拥有: xxx"' })
    numLabel: Label = null!;

    @property({ type: RichText, tooltip: '道具描述 (content/Desc)，建议 Overflow=Clamp 并限制两行高度' })
    descLabel: RichText = null!;

    @property({ type: NumberInput, tooltip: '使用数量输入组件 (NumberInput 预制体根节点上的 NumberInput 组件)' })
    numberInput: NumberInput = null!;

    @property({ type: Node, tooltip: '遮罩 (mask)，点击关闭。必须是 content 的下层兄弟节点，不要作为 content 的父节点' })
    mask: Node | null = null;

    @property({ type: Node, tooltip: '面板 (content)，开关动画移动它' })
    content: Node = null!;

    @property({ type: Button, tooltip: '最小按钮 (content/input/minButton)' })
    minButton: Button = null!;

    @property({ type: Button, tooltip: '最大按钮 (content/input/maxButton)' })
    maxButton: Button = null!;

    @property({ type: Button, tooltip: '使用按钮 (content/use-button)' })
    useButton: Button = null!;

    // ---------- 内部状态 ----------
    private _data: PropData | null = null;
    private _onUse: UseCallback | null = null;
    private _anim: PopupAnim | null = null;
    private _closing = false;

    private readonly MIN_COUNT = 1;

    // ---------- 生命周期 ----------
    onLoad() {
        if (!this.mask) {
            console.warn('[PropUsePop] mask 未绑定，无法点击空白处关闭，请绑定 mask 或使用关闭按钮 onClickCloseBtn');
        }
        this.mask?.on(Node.EventType.TOUCH_END, this.onMaskTouchEnd, this);
        // 加减按钮绑定在 NumberInput 组件上，由它自己处理点击
        this.useButton?.node.on(Button.EventType.CLICK, this.onClickUseBtn, this);
        this.minButton?.node.on(Button.EventType.CLICK, this.onClickMinBtn, this);
        this.maxButton?.node.on(Button.EventType.CLICK, this.onClickMaxBtn, this);
        this.numberInput?.node.on('reach-limit', this.showLimitTip, this);
    }

    onDisable() {
        this._anim?.stop();
        this._closing = false;
    }

    onDestroy() {
        // this.mask?.off(Node.EventType.TOUCH_END, this.onMaskTouchEnd, this);
    }

    // ---------- 弹窗开关 ----------
    /** 关闭弹窗 */
    closePop() {
        if (!this.node.active || this._closing) return;
        this._data = null;
        this._onUse = null;
        if (!this._anim || !this.node.activeInHierarchy) {
            this.node.active = false;
            return;
        }
        this._closing = true;
        this._anim.close(() => { this.node.active = false; });
    }

    /**
     * 打开弹窗
     * @param data  道具数据
     * @param onUse 点击“使用”后的回调
     */
    openPop(data?: PropData, onUse?: UseCallback) {
        if (data) {
            this._data = data;
            this._onUse = onUse || null;
        }
        this.node.active = true;
        this.updatePopContent();
        // 新数据打开时，数量重置为最小值
        if (data) this.numberInput?.setValue(this.MIN_COUNT, false);

        // 内容填完、高度确定后再播动画；关闭动画没播完时重新打开也从这里接上
        this.content?.getComponent(Layout)?.updateLayout();
        this._closing = false;
        this._anim = this._anim ?? new PopupAnim(this.node, this.content);
        this._anim.open();
    }

    /** 刷新弹窗内容 */
    updatePopContent() {
        const data = this._data;
        if (!data) return;

        // 图标 / 品质背景交给 PropItem；数量用 Num 文本显示，所以格子上的数量传 0 使其隐藏
        const itemData: PropItemData = {
            id: data.id,
            icon: data.icon,
            quality: data.quality ?? 1,
            count: 0,
        };
        this.propItem?.setData(itemData);

        if (this.nameLabel) this.nameLabel.string = data.name ?? '';
        if (this.numLabel) this.numLabel.string = `拥有: ${data.count}`;
        if (this.descLabel) this.descLabel.string = data.desc ?? '';

        // 使用数量范围：1 ~ 拥有数量（至少为 1，避免 min > max）
        this.numberInput?.setRange(this.MIN_COUNT, Math.max(data.count, this.MIN_COUNT));
    }

    // ---------- 遮罩事件 ----------
    /** 只有真正点在遮罩本身才关闭，子节点冒泡上来的触摸（如点输入框）忽略 */
    private onMaskTouchEnd(event: EventTouch) {
        if (event.target !== this.mask) return;
        this.closePop();
    }

    // ---------- 按钮事件（使用、MAX、MIN 在 onLoad 里绑定） ----------
    /** 点击关闭按钮 */
    onClickCloseBtn() {
        this.closePop();
    }

    /** 点击使用按钮 */
    onClickUseBtn() {
        if (!this._data) return;
        if (this._data.count <= 0) {
            console.warn('[PropUsePop] 道具数量不足');
            return;
        }

        // 先提交输入框里尚未确认的内容，再读取数量
        const useCount = this.numberInput ? this.numberInput.commitInput() : this.MIN_COUNT;
        const data = this._data;
        const cb = this._onUse;

        this.closePop();
        cb?.(data, useCount);
    }

    /** 点击 MAX 按钮 */
    onClickMaxBtn() {
        if (!this.numberInput) return;
        if (this.numberInput.value >= this.numberInput.maxValue) this.showLimitTip('max');
        else this.numberInput.setMax();
    }

    /** 点击 MIN 按钮 */
    onClickMinBtn() {
        if (!this.numberInput) return;
        if (this.numberInput.value <= this.numberInput.minValue) this.showLimitTip('min');
        else this.numberInput.setMin();
    }

    /** 数量已到上限或下限，点了不会变，提示原因 */
    private showLimitTip(limit: 'min' | 'max') {
        if (!this._data || !this.numberInput) return;
        ToastManager.instance.clear();   // 连续点击时不排队
        ToastManager.show(limit === 'max'
            ? `最多可使用 ${this.numberInput.maxValue} 个`
            : `最少使用 ${this.numberInput.minValue} 个`);
    }
}
