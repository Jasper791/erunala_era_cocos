import { _decorator, Component, Node, Label, RichText } from 'cc';

const { ccclass, property } = _decorator;

/** 停止挖矿确认弹窗的数据 */
export interface StopTipData {
    /** 要停止挖矿的名字 */
    name: string;
}

/**
 * 停止挖矿确认弹窗内容 (挂在 stop-mining-tip 预制体根节点)
 * 配合 DialogManager 使用:
 *   const node = instantiate(prefab);
 *   node.getComponent(StopMiningTip)!.setData({ name });
 *   DialogManager.show({ title: '停止挖矿', contentNode: node });
 */
@ccclass('StopMiningTip')
export class StopMiningTip extends Component {

    @property({ type: RichText, tooltip: '顶部富文本: 确认让 名字 停止挖矿吗？' })
    richText: RichText | null = null;

    @property({ tooltip: '名字高亮色' })
    nameColor = '#e8742a';

    @property({ tooltip: '主文案, {name} 会被替换为带高亮色的名字', multiline: true })
    message = '确认让 {name} 停止挖矿吗？此操作在冻结期内不可撤销';

    /** 填充弹窗内容(可在节点加入场景前调用) */
    setData(data: StopTipData) {
        if (this.richText) {
            const colored = `<color=${this.nameColor}>${data.name}</color>`;
            this.richText.string = this.message.replace('{name}', colored);
        }
    }
}
