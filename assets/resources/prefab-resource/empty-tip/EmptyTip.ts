import { _decorator, Component, Label, Node } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('EmptyTip')
export class EmptyTip extends Component {
    @property({ type: Node, tooltip: '提示文本' })
    public tipText: Node = null;

    @property({ type: String, tooltip: '提示文案' })
    public tipMessage: string = '暂无数据'; // 默认提示文案

     onLoad() {
        // 在这里可以进行一些初始化操作，例如设置默认的提示文本
        if (this.tipText) {
            this.tipText.active = true; // 确保提示文本节点是激活的
            this.tipText.getComponent(Label).string = this.tipMessage; // 设置提示文本内容
        }
    }
}

