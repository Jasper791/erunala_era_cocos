import { _decorator, Label, Node, Toggle, EventTouch, UIOpacity } from 'cc';
import { EquipmentItem } from '../../../resources/prefab-resource/equipment/EquipmentItem';
import { BaseListItem } from '../../../resources/prefab-resource/popup-summary/list-pupop/BaseListItem';
import { ImageLoader } from '../../../common/util/resource/ImageLoader';
import { petImageSources } from './MiningItem';
import type { MiningPet } from './MiningItem';
const { ccclass, property } = _decorator;

/** 空闲中 / 挖矿中 / 冷却中 列表一行的数据 */
export interface SelectMinePet extends MiningPet {
    /** 预期收益 (已格式化的数值字符串, 如 "50.1234"), 缺失时显示 "--" */
    profit?: string;
    /** 冷却结束的本机时间戳(ms), 只有冷却中的精灵才有 */
    coolEndAt?: number;
}

/** 倒计时格式: 22:28:10, 小时可超过 23 */
function formatCountdown(ms: number): string {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total % 3600 / 60))}:${pad(total % 60)}`;
}

export interface SelectMineCallbacks {
    /** 勾选状态变化 (仅可质押的精灵会触发) */
    onCheckedChange?: (item: SelectMineItem, checked: boolean) => void;
    /** 点击了不可质押的精灵, 一般用来 toast 不可质押原因 */
    onDisabledClick?: (item: SelectMineItem) => void;
}

/**
 * 空闲中 / 挖矿中 / 冷却中 列表的一行, 挂在 select-mine-item 预制体根节点。
 * 只有空闲中的精灵显示勾选框; 冷却中的整行置灰, 收益位置显示剩余时间。
 *
 * 结构: [Toggle] [wrap: EquipmentItem 头像] [text-wrap: name / profit-text]
 *
 * 编辑器绑定:
 *   toggle        ← Toggle 节点
 *   equipmentItem ← wrap 下的 EquipmentItem 预制体实例 (替换掉占位的 Sprite)
 *   nameLabel     ← text-wrap/name
 *   profitLabel   ← text-wrap/profit-text
 *
 * 选中状态以 Toggle 为准, EquipmentItem 只负责显示头像 / 等级背景 / 使用中(冷却)标记,
 * 它自身的勾选功能会被关掉。点整行任意位置都可以切换勾选。
 */
@ccclass('SelectMineItem')
export class SelectMineItem extends BaseListItem<SelectMinePet> {
    @property({ type: Toggle, tooltip: '勾选框 (Toggle)' })
    toggle: Toggle = null!;

    @property({ type: EquipmentItem, tooltip: 'wrap 下的 EquipmentItem 预制体实例' })
    equipmentItem: EquipmentItem = null!;

    @property({ type: Label, tooltip: '名称 (text-wrap/name)' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '预期收益 (text-wrap/profit-text)' })
    profitLabel: Label = null!;

    @property({ tooltip: '预期收益文案模板, {0} 替换为收益数值' })
    profitTemplate = '预期收益：{0} ERA/时';

    private _cbs: SelectMineCallbacks = {};

    get checked(): boolean { return !!this.toggle?.isChecked; }
    get selectable(): boolean { return !!this._data?.canStake; }

    onLoad() {
        this.toggle?.node.on(Toggle.EventType.TOGGLE, this.onToggle, this);
        this.node.on(Node.EventType.TOUCH_END, this.onRowTouch, this);
    }

    onDestroy() {
        if (this.toggle?.isValid) this.toggle.node.off(Toggle.EventType.TOGGLE, this.onToggle, this);
        this.node.off(Node.EventType.TOUCH_END, this.onRowTouch, this);
    }

    /** 由 ListPopup 调用 */
    updateContent(data: SelectMinePet) {
        this.setData(data, false, this._cbs);
    }

    /** 设置数据并刷新显示; checked 为初始勾选状态 (不触发回调) */
    setData(data: SelectMinePet, checked = false, cbs: SelectMineCallbacks = {}) {
        this._data = data;
        this._cbs = cbs;
        const selectable = !!data.canStake;
        const cooling = data.coolEndAt !== undefined;

        if (this.nameLabel) this.nameLabel.string = data.name ?? '';
        if (this.profitLabel) this.profitLabel.string = this.profitTemplate.replace('{0}', data.profit ?? '--');

        if (this.equipmentItem) {
            this.equipmentItem.setData({
                id: data.id,
                level: data.level ?? 1,       // 只决定背景图
                isUse: data.isUse ?? false,   // 挖矿中 / 已佩戴 → 冷却标记
                checkable: false,             // 勾选交给 Toggle
                checked: false,
            });
            // 加载不到时保留预制体默认图
            ImageLoader.setSprite(this.equipmentItem.equipmentIcon, petImageSources(data));
            if (this.equipmentItem.equipmentIcon) this.equipmentItem.equipmentIcon.grayscale = cooling;
        }

        // 隐藏后, 头像和文字由根节点的 Layout 自动左移
        if (this.toggle) {
            this.toggle.node.active = !data.isMining && !cooling;
            // interactable=false 会让 Toggle 走禁用态; 整行的点击由 onRowTouch 统一处理
            this.toggle.interactable = selectable;
            this.toggle.setIsCheckedWithoutNotify(selectable && checked);
        }

        const opacity = this.getComponent(UIOpacity) ?? this.addComponent(UIOpacity)!;
        opacity.opacity = cooling ? 160 : 255;
        this.refreshTime();
    }

    /** 每秒调用, 刷新冷却倒计时 */
    refreshTime() {
        const end = this._data?.coolEndAt;
        if (end === undefined || !this.profitLabel) return;
        this.profitLabel.string = `冷却剩余：${formatCountdown(end - Date.now())}`;
    }

    /** 外部设置勾选 (如单选时取消上一个); 默认不触发回调 */
    setChecked(checked: boolean, notify = false) {
        if (!this.toggle || !this.selectable) return;
        if (this.toggle.isChecked === checked) return;
        if (notify) this.toggle.isChecked = checked;          // 会走 onToggle
        else this.toggle.setIsCheckedWithoutNotify(checked);
    }

    /** 点击 Toggle 本身 */
    private onToggle(toggle: Toggle) {
        if (!this._data) return;
        this._cbs.onCheckedChange?.(this, toggle.isChecked);
    }

    /** 点击整行 (头像 / 文字区域) */
    private onRowTouch(event: EventTouch) {
        if (!this._data) return;
        // Toggle 自己已经处理过的点击会冒泡上来, 这里跳过避免切换两次
        if (this.toggle && this.isInside(event.target as Node, this.toggle.node)) return;

        if (!this.selectable) {
            this._cbs.onDisabledClick?.(this);
            return;
        }
        this.setChecked(!this.checked, true);
    }

    private isInside(target: Node | null, root: Node): boolean {
        for (let n = target; n; n = n.parent) if (n === root) return true;
        return false;
    }
}
