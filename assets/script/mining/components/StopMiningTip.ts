import { _decorator, Component, Node, Label, RichText } from 'cc';

const { ccclass, property } = _decorator;

/** 停止挖矿确认弹窗的数据 */
export interface StopTipData {
    /** 要停止挖矿的名字 */
    name: string;
}

/**
 * 停止挖矿确认弹窗内容 (挂在 stop-mining-tip 预制体根节点)
 *
 * 节点结构建议:
 * stop-mining-tip
 * ├─ RichText   →「确认让 名字 停止挖矿吗？…」  拖到 richText
 * ├─ wrap       (可选, 本弹窗不需要, 会被隐藏)  拖到 wrap
 * └─ tips       红色冻结提示 (Label / RichText)  拖到 tipsNode
 *
 * 配合 DialogManager 使用:
 *   const node = instantiate(prefab);
 *   node.getComponent(StopMiningTip)!.setData({ name });
 *   DialogManager.show({ title: '停止挖矿', contentNode: node });
 */
@ccclass('StopMiningTip')
export class StopMiningTip extends Component {

    @property({ type: RichText, tooltip: '顶部富文本: 确认让 名字 停止挖矿吗？' })
    richText: RichText | null = null;

    @property({ type: Node, tooltip: '底部提示节点 (Label 或 RichText)' })
    tipsNode: Node | null = null;

    @property({ type: Node, tooltip: '收益容器(可选, 本弹窗不需要, 会被隐藏)' })
    wrap: Node | null = null;

    @property({ tooltip: '名字高亮色' })
    nameColor = '#e8742a';

    @property({ tooltip: '主文案, {name} 会被替换为带高亮色的名字', multiline: true })
    message = '确认让 {name} 停止挖矿吗？此操作在冻结期内不可撤销';

    @property({ tooltip: '底部冻结提示文案', multiline: true })
    tips = '停止挖矿后，该NFT将进入24小时冻结期。冻结期间无法再次参与挖矿。停止时未收获的收益将一并清空。';

    /** 填充弹窗内容(可在节点加入场景前调用) */
    setData(data: StopTipData) {
        if (this.richText) {
            const colored = `<color=${this.nameColor}>${data.name}</color>`;
            this.richText.string = this.message.replace('{name}', colored);
        }
        this.setText(this.tipsNode, this.tips);
        if (this.wrap) this.wrap.active = false;
    }

    /** 给 Label / RichText 节点设置文字 */
    private setText(node: Node | null, text: string) {
        if (!node) return;
        const label = node.getComponent(Label) ?? node.getComponentInChildren(Label);
        if (label) { label.string = text; return; }
        const rich = node.getComponent(RichText) ?? node.getComponentInChildren(RichText);
        if (rich) rich.string = text;
    }
}
