import { _decorator, Color, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { loadFirstIcon } from '../../../../script/blindbox/BlindBoxReward';
import { RoundRectBg } from '../../../../script/common/RoundRectBg';
import {esliceText} from '../../../../script/common/utils/text'
const { ccclass, property } = _decorator;

/** 卡片需要的字段，商城列表（9-4）和我的盲盒（9-7）的数据都可以直接传 */
export interface BlindboxItemData {
    boxIdText: string;
    boxName?: string;
    boxImage?: string;
}

/** 点击卡片的回调；选中状态由外部调用 setSelected 控制 */
export type SelectBlindboxHandler = (data: BlindboxItemData, item: BlindboxItem) => void;

/** 盲盒选择卡片。节点引用不拖也可以，会按预制体里的节点名自动查找 */
@ccclass('BlindboxItem')
export class BlindboxItem extends Component {
    @property({ type: Sprite, tooltip: 'icon' })
    icon: Sprite | null = null;

    @property({ type: Label, tooltip: 'Label' })
    nameLabel: Label | null = null;

    @property({ type: Node, tooltip: 'checked-tag，选中时显示' })
    checkedTag: Node | null = null;

    @property({ type: RoundRectBg, tooltip: '根节点上的 RoundRectBg' })
    bg: RoundRectBg | null = null;

    @property({ tooltip: '选中-背景色' })
    selectedBgColor: Color = new Color(220, 238, 254, 255);

    @property({ tooltip: '选中-描边和文字颜色' })
    selectedColor: Color = new Color(21, 143, 245, 255);

    private _data: BlindboxItemData | null = null;
    private _onSelect: SelectBlindboxHandler | null = null;
    private _selected = false;
    private _loaded = false;
    /** 未选中的颜色取自预制体 */
    private _bgColor = new Color();
    private _borderColor = new Color();
    private _textColor = new Color();
    private _defaultIcon: SpriteFrame | null = null;
    /** 当前图标地址，用于丢弃过期的加载结果，以及避免重复加载 */
    private _iconUrl = '';

    get data(): BlindboxItemData | null {
        return this._data;
    }

    get selected(): boolean {
        return this._selected;
    }

    onLoad() {
        this.icon = this.icon || (this.node.getChildByName('icon')?.getComponent(Sprite) ?? null);
        this.nameLabel = this.nameLabel || (this.node.getChildByName('Label')?.getComponent(Label) ?? null);
        this.checkedTag = this.checkedTag || this.node.getChildByName('checked-tag');
        this.bg = this.bg || this.getComponent(RoundRectBg);

        if (this.bg) {
            this._bgColor.set(this.bg.color);
            this._borderColor.set(this.bg.borderColor);
        }
        if (this.nameLabel) this._textColor.set(this.nameLabel.color);
        if (this.icon) {
            this.icon.sizeMode = Sprite.SizeMode.CUSTOM;
            this._defaultIcon = this.icon.spriteFrame;
        }

        this._loaded = true;
        // 节点销毁时监听会自动移除
        this.node.on(Node.EventType.TOUCH_END, this._onClick, this);
        this._render();
        this._renderSelected();
    }

    setData(data: BlindboxItemData, onSelect?: SelectBlindboxHandler) {
        this._data = data;
        this._onSelect = onSelect ?? null;
        this._render();
    }

    setSelected(selected: boolean) {
        this._selected = selected;
        this._renderSelected();
    }

    private _render() {
        const data = this._data;
        if (!data || !this._loaded) return;
        if (this.nameLabel) this.nameLabel.string = esliceText(data.boxName || `盲盒${data.boxIdText}`, 6);
        if (this.icon) void this._loadIcon(data.boxImage || '');
    }

    private _renderSelected() {
        // 原色在 onLoad 里才记录，之前的调用等 onLoad 统一刷新
        if (!this._loaded) return;
        const selected = this._selected;
        if (this.checkedTag) this.checkedTag.active = selected;
        if (this.bg) {
            this.bg.color = selected ? this.selectedBgColor : this._bgColor;
            this.bg.borderColor = selected ? this.selectedColor : this._borderColor;
        }
        if (this.nameLabel) this.nameLabel.color = selected ? this.selectedColor : this._textColor;
    }

    /** 没有图片或加载失败时显示预制体里的默认图 */
    private async _loadIcon(url: string) {
        if (url === this._iconUrl) return;
        this._iconUrl = url;
        this.icon!.spriteFrame = this._defaultIcon;
        if (!url) return;

        const frame = await loadFirstIcon([url]);
        if (frame && this.isValid && url === this._iconUrl) this.icon!.spriteFrame = frame;
    }

    private _onClick() {
        if (this._data) this._onSelect?.(this._data, this);
    }
}
