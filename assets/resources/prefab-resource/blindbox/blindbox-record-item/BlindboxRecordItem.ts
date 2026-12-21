import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';
import { BlindBoxType } from '../../../../script/blindbox/BlindBoxPopup';
import { loadFirstIcon } from '../../../../script/blindbox/BlindBoxReward';
import type { BlindBoxOwnRecord } from '../../../../serviceNet/BlindBoxServiceNet';
const { ccclass, property } = _decorator;

/** 点击“拆盲盒”的回调，参数为这一行的盲盒 */
export type OpenRecordHandler = (record: BlindBoxOwnRecord) => void;

/** 我的盲盒列表的一行。节点引用不拖也可以，会按预制体里的节点名自动查找 */
@ccclass('BlindboxRecordItem')
export class BlindboxRecordItem extends Component {
    @property({ type: Sprite, tooltip: 'bg' })
    bg: Sprite | null = null;

    @property({ type: Sprite, tooltip: 'icon' })
    icon: Sprite | null = null;

    @property({ type: Label, tooltip: 'name' })
    nameLabel: Label | null = null;

    @property({ type: Label, tooltip: 'num-desc' })
    numLabel: Label | null = null;

    @property({ type: Button, tooltip: 'open-box-btn' })
    openBtn: Button | null = null;

    @property({ type: SpriteFrame, displayName: '精灵-底图', tooltip: '不配置则用预制体原图' })
    spiritBg: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '精灵-图标', tooltip: '不配置则用服务端的盲盒图片' })
    spiritIcon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '装备-底图', tooltip: '不配置则用预制体原图' })
    equipBg: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '装备-图标', tooltip: '不配置则用服务端的盲盒图片' })
    equipIcon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '道具-底图', tooltip: '不配置则用预制体原图' })
    propBg: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '道具-图标', tooltip: '不配置则用服务端的盲盒图片' })
    propIcon: SpriteFrame | null = null;

    private _record: BlindBoxOwnRecord | null = null;
    private _type: BlindBoxType | null = null;
    private _onOpen: OpenRecordHandler | null = null;
    private _defaultBg: SpriteFrame | null = null;
    private _defaultIcon: SpriteFrame | null = null;
    /** 当前图标地址，用于丢弃过期的加载结果，以及避免重复加载 */
    private _iconUrl = '';

    onLoad() {
        this.bg = this.bg || this._find('bg', Sprite);
        this.icon = this.icon || this._find('icon', Sprite);
        this.nameLabel = this.nameLabel || this._find('name', Label);
        this.numLabel = this.numLabel || this._find('num-desc', Label);
        this.openBtn = this.openBtn || this._find('open-box-btn', Button);

        if (this.bg) this._defaultBg = this.bg.spriteFrame;
        if (this.icon) {
            this.icon.sizeMode = Sprite.SizeMode.CUSTOM;
            this._defaultIcon = this.icon.spriteFrame;
        }
        this.openBtn?.node.on(Button.EventType.CLICK, this._onClickOpen, this);
        this._render();
    }

    /** type 决定底图和图标，未知时传 null */
    setData(record: BlindBoxOwnRecord, type: BlindBoxType | null, onOpen: OpenRecordHandler) {
        this._record = record;
        this._type = type;
        this._onOpen = onOpen;
        this._render();
    }

    private _render() {
        const record = this._record;
        if (!record) return;
        if (this.nameLabel) this.nameLabel.string = record.boxName || `盲盒${record.boxIdText}`;
        if (this.numLabel) this.numLabel.string = `拥有:${record.countText}`;
        const style = this._styleOf(this._type);
        if (this.bg) this.bg.spriteFrame = style.bg ?? this._defaultBg;
        if (this.icon) void this._refreshIcon(style.icon, record.boxImage || '');
    }

    private _styleOf(type: BlindBoxType | null): { bg: SpriteFrame | null; icon: SpriteFrame | null } {
        switch (type) {
            case BlindBoxType.SPIRIT: return { bg: this.spiritBg, icon: this.spiritIcon };
            case BlindBoxType.EQUIP: return { bg: this.equipBg, icon: this.equipIcon };
            case BlindBoxType.PROP: return { bg: this.propBg, icon: this.propIcon };
            default: return { bg: null, icon: null };
        }
    }

    /** 图标优先级：类型图标 > 服务端图片 > 预制体原图 */
    private async _refreshIcon(typeIcon: SpriteFrame | null, boxImage: string) {
        const url = typeIcon ? '' : boxImage;
        if (url && url === this._iconUrl) return;
        this._iconUrl = url;
        this.icon!.spriteFrame = typeIcon ?? this._defaultIcon;
        if (!url) return;

        const frame = await loadFirstIcon([url]);
        if (frame && this.isValid && url === this._iconUrl) this.icon!.spriteFrame = frame;
    }

    private _onClickOpen() {
        if (this._record) this._onOpen?.(this._record);
    }

    private _find<T extends Component>(name: string, type: new (...args: any[]) => T): T | null {
        return this.node.getChildByName(name)?.getComponent(type) ?? null;
    }
}
