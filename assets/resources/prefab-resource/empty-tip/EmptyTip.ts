import { _decorator, Component, Label, Node } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('EmptyTip')
export class EmptyTip extends Component {
    @property({ type: Node, tooltip: '提示文本' })
    public tipText: Node = null!;

    @property({ type: String, tooltip: '提示文案' })
    public tipMessage: string = '暂无数据'; // 默认提示文案

    onLoad() {
        this.refresh();
    }

    /** 动态修改文案(不同列表可以显示不同提示) */
    setMessage(msg: string) {
        this.tipMessage = msg;
        this.refresh();
    }

    private refresh() {
        if (!this.tipText) return;
        this.tipText.active = true;
        const label = this.tipText.getComponent(Label);
        if (label) label.string = this.tipMessage;
    }
}
