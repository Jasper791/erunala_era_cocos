import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import { checkBindings, setFrame, setText } from '../wallet/WalletUtil';

const { ccclass, property } = _decorator;

/** PVP 底部页签，挂在 btn-item 上，由 PvpChallengePage 复制出每个页签 */
@ccclass('PvpTabItem')
export class PvpTabItem extends Component {

    @property({ type: Sprite, tooltip: '背景，拖 bg' })
    bg: Sprite | null = null;

    @property({ type: Sprite, tooltip: '图标，拖 icon' })
    icon: Sprite | null = null;

    @property({ type: Label, tooltip: '文字，拖 Label' })
    label: Label | null = null;

    @property({ type: SpriteFrame, tooltip: '未选中背景，拖 ui-resource/common/ItemTab-normal' })
    normalBg: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '选中背景，拖 ui-resource/common/ItemTab-acive' })
    activeBg: SpriteFrame | null = null;

    private _icon: SpriteFrame | null = null;
    private _activeIcon: SpriteFrame | null = null;

    protected onLoad() {
        checkBindings('PvpTabItem', {
            bg: this.bg, icon: this.icon, label: this.label, normalBg: this.normalBg, activeBg: this.activeBg,
        });
    }

    init(title: string, icon: SpriteFrame | null, activeIcon: SpriteFrame | null) {
        this._icon = icon;
        this._activeIcon = activeIcon;
        setText(this.label, title);
        this.setSelected(false);
    }

    setSelected(selected: boolean) {
        setFrame(this.bg, selected ? this.activeBg : this.normalBg);
        setFrame(this.icon, selected ? this._activeIcon : this._icon);
    }
}
