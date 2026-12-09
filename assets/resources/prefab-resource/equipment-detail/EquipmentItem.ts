import { _decorator, Component, Node, Label, Sprite, SpriteFrame } from 'cc';
const { ccclass, property } = _decorator;

/** 装备数据结构 */
export interface EquipmentData {
  id: string;
  name: string;
  icon?: SpriteFrame;
  durability: number;     // 当前耐久
  maxDurability: number;  // 最大耐久
  equipped: boolean;      // 是否已穿戴
}

/** 按钮类型 */
export type EquipmentBtnType = 'chuandai' | 'genghuan' | 'xiexia' | 'xiufu';

/** 外部传入的回调 */
export type EquipmentCallback = (type: EquipmentBtnType, data: EquipmentData) => void;

@ccclass('EquipmentItem')
export class EquipmentItem extends Component {
  @property({ type: Node, tooltip: '装备名称 (Name)' })
  public equipmentName: Node = null;

  @property({ type: Node, tooltip: '耐久度描述 (Desc)' })
  public equipmentDesc: Node = null;

  @property({ type: Sprite, tooltip: '装备图标 (AvartWrap/Sprite)' })
  public iconSprite: Sprite = null;

  private _data: EquipmentData = null;
  private _callback: EquipmentCallback = null;

  /**
   * 设置装备数据并刷新界面
   * @param data     装备数据
   * @param callback 按钮点击后的回调（由外部传入）
   */
  public setData(data: EquipmentData, callback?: EquipmentCallback) {
    this._data = data;
    this._callback = callback ?? null;
    this.refresh();
  }

  /** 刷新显示 */
  public refresh() {
    const data = this._data;
    if (!data) return;

    const nameLabel = this.equipmentName?.getComponent(Label);
    if (nameLabel) nameLabel.string = data.name;

    const descLabel = this.equipmentDesc?.getComponent(Label);
    if (descLabel) descLabel.string = `耐久度:${data.durability}/${data.maxDurability}`;

    if (this.iconSprite && data.icon) this.iconSprite.spriteFrame = data.icon;
  }

  // ====== 以下方法在编辑器中绑定到各按钮的 Click Events ======

  /** 穿戴：先执行自身逻辑，再回调 */
  public onChuandai() {
    if (!this._data) return;
    this._data.equipped = true;
    this.refresh();
    this._callback?.('chuandai', this._data);
  }

  /** 更换：先执行自身逻辑，再回调 */
  public onGenghuan() {
    if (!this._data) return;
    // 在此编写更换自身逻辑
    this._callback?.('genghuan', this._data);
  }

  /** 卸下：先执行自身逻辑，再回调 */
  public onXiexia() {
    if (!this._data) return;
    this._data.equipped = false;
    this.refresh();
    this._callback?.('xiexia', this._data);
  }

  /** 修复：先执行自身逻辑，再回调 */
  public onXiufu() {
    if (!this._data) return;
    this._data.durability = this._data.maxDurability;
    this.refresh();
    this._callback?.('xiufu', this._data);
  }
}
