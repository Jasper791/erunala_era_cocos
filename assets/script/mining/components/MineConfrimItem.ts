import { _decorator, Label, SpriteFrame } from 'cc';
import { BaseListItem } from '../../../resources/prefab-resource/popup-summary/list-pupop/BaseListItem';
import { EquipmentItem, EquipmentData } from '../../../resources/prefab-resource/equipment/EquipmentItem'; // 按实际路径调整
const { ccclass, property } = _decorator;

export interface ListItemData {
    id: number | string;
    title: string;               // 名称，如 "喷火龙"
    speed?: number;              // 速度，如 50（显示为 "速度: 50ERA/时"）

    // —— 以下为左侧装备图标（EquipmentItem 预制体）所需数据 ——
    icon?: SpriteFrame | null;   // 装备图标
    level?: number;              // 装备等级（决定背景图）
    stars?: number;              // 星级
    isUse?: boolean;             // 是否使用中
    checkable?: boolean;         // 图标是否可勾选，默认 false
    checked?: boolean;           // 是否已勾选
}

@ccclass('MineConfrimItem')
export class MineConfrimItem extends BaseListItem<ListItemData> {
    @property({ type: EquipmentItem, tooltip: '装备图标（拖入 EquipmentItem 预制体实例节点）' })
    public equipmentItem: EquipmentItem = null!;

    @property({ type: Label, tooltip: '名称文本（如：喷火龙）' })
    public nameLabel: Label = null!;

    @property({ type: Label, tooltip: '速度文本（如：速度: 50ERA/时）' })
    public descLabel: Label = null!;

    @property({ tooltip: '速度文案模板，{0} 会被替换为速度数值' })
    public speedTemplate = '速度: {0}ERA/时';

    private _itemData: ListItemData | null = null;

    start() {

    }

    updateContent(data: ListItemData) {
        this._itemData = data;

        // 名称
        if (this.nameLabel) {
            this.nameLabel.string = data.title ?? '';
        }

        // 速度
        if (this.descLabel) {
            this.descLabel.string = data.speed !== undefined
                ? this.speedTemplate.replace('{0}', String(data.speed))
                : '';
        }

        // 装备图标（复用 EquipmentItem 预制体）
        if (this.equipmentItem) {
            const equipData: EquipmentData = {
                id: data.id,
                icon: data.icon,
                level: data.level,
                stars: data.stars,
                isUse: data.isUse ?? false,
                checkable: data.checkable ?? false,
                checked: data.checked ?? false,
            };
            this.equipmentItem.setData(equipData);
        }
    }

    /** 外部可监听图标的点击 / 勾选变化 */
    onEnable() {
        this.equipmentItem?.setCheckedChangeCallback((_item, checked) => {
            if (this._itemData) {
                this._itemData.checked = checked;
            }
        });
    }
}
