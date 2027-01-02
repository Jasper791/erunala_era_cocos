import { _decorator, Color, Component, Label, Node } from 'cc';
import { checkBindings, setText } from '../../wallet/WalletUtil';

const { ccclass, property } = _decorator;

const SELECTED_COLOR = new Color(255, 255, 255);

/** 一个选项（报名费档位或币种），挂在 select-item 上，由 EditFeeContent 复制出每个选项 */
@ccclass('PvpFeeOption')
export class PvpFeeOption extends Component {

    @property({ type: Node, tooltip: '选中背景，拖 is-select' })
    selectedNode: Node | null = null;

    @property({ type: Label, tooltip: '数量，拖 Label' })
    valueLabel: Label | null = null;

    @property({ type: Label, tooltip: '币种，拖 Label-001' })
    symbolLabel: Label | null = null;

    /** 未选中时的文字颜色，取预制体里的 */
    private _valueColor: Color | null = null;
    private _symbolColor: Color | null = null;

    protected onLoad() {
        checkBindings('PvpFeeOption', {
            selectedNode: this.selectedNode, valueLabel: this.valueLabel, symbolLabel: this.symbolLabel,
        });
    }

    /** symbol 传空串时不显示第二行 */
    init(value: string, symbol: string) {
        setText(this.valueLabel, value);
        setText(this.symbolLabel, symbol);
        this.setSelected(false);
    }

    setSelected(selected: boolean) {
        this._valueColor ??= this.valueLabel?.color.clone() ?? null;
        this._symbolColor ??= this.symbolLabel?.color.clone() ?? null;
        if (this.selectedNode) this.selectedNode.active = selected;
        if (this.valueLabel && this._valueColor) this.valueLabel.color = selected ? SELECTED_COLOR : this._valueColor;
        if (this.symbolLabel && this._symbolColor) this.symbolLabel.color = selected ? SELECTED_COLOR : this._symbolColor;
    }
}
