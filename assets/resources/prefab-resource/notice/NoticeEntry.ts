import { _decorator, Component, Node } from 'cc';
import { NoticeManager } from './NoticeManager';

const { ccclass } = _decorator;

/** 公告入口: 挂在任意按钮节点上, 点击打开公告列表 */
@ccclass('NoticeEntry')
export class NoticeEntry extends Component {
    onLoad() {
        this.node.on(Node.EventType.TOUCH_END, this.onClick, this);
    }

    private onClick() {
        NoticeManager.open();
    }
}
