import { _decorator, Component, Label, RichText } from 'cc';
import { checkBindings, setText } from '../../wallet/WalletUtil';

const { ccclass, property } = _decorator;

/** 一段规则说明，挂在 section-item 上，由 PvpDescContent 复制出每一段 */
@ccclass('PvpDescItem')
export class PvpDescItem extends Component {

    @property({ type: Label, tooltip: '小标题，拖 Label' })
    titleLabel: Label | null = null;

    @property({ type: RichText, tooltip: '正文，拖 RichText' })
    descText: RichText | null = null;

    protected onLoad() {
        checkBindings('PvpDescItem', { titleLabel: this.titleLabel, descText: this.descText });
    }

    /** desc 支持 RichText 标签，如 <color=#FF5A5A>文字</color> */
    setData(title: string, desc: string) {
        setText(this.titleLabel, title);
        if (this.descText) this.descText.string = desc;
    }
}
