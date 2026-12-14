import { _decorator, Component, Node } from 'cc';
import { ListPopup } from '../../resources/prefab-resource/popup-summary/list-pupop/ListPopup';                    // 按你项目实际路径修改
import { EmailDetail } from '../../resources/prefab-resource/email/email-detail/EmailDetail';                // 按你项目实际路径修改
import { EmailItem, EmailData } from '../../resources/prefab-resource/email/email-item/EmailItem';         // 按你项目实际路径修改
const { ccclass, property } = _decorator;

@ccclass('Home')
export class Home extends Component {
    @property({ type: Node, tooltip: '邮箱按钮(UiLeftButtons / UiTopButtons 里的邮箱图标)' })
    btnEmail: Node = null!;

    @property({ type: ListPopup, tooltip: 'page/email-list 节点上的 ListPopup' })
    emailList: ListPopup = null!;

    @property({ type: EmailDetail, tooltip: 'page/email-detail 节点上的 EmailDetail' })
    emailDetail: EmailDetail = null!;

    /** 邮件数据缓存(已读 / 领取状态改在这里,重新打开列表仍然保留) */
    private _emails: EmailData[] = [];

    onLoad() {
        this.btnEmail?.on(Node.EventType.TOUCH_END, this.onClickEmail, this);
    }

    start() {
        // 两个弹窗是场景里常驻的,默认隐藏
        this.emailList.node.active = false;
        this.emailDetail.node.active = false;
    }

    onDestroy() {
        if (this.btnEmail?.isValid) this.btnEmail.off(Node.EventType.TOUCH_END, this.onClickEmail, this);
    }

    /** 点击邮箱按钮:打开邮件列表 */
    private onClickEmail() {
        if (this._emails.length === 0) this._emails = this.getEmails();

        // 必须先激活节点再 show,否则 ListPopup.onLoad 会在 show 之后执行,把刚加的 item 清掉
        this.emailList.node.active = true;
        this.emailList.show<EmailData>({
            title: '邮箱',
            items: this._emails,
            emptyText: '暂无邮件',
            onItemClick: (data, node) => this.openDetail(data, node),
            // onLoadMore: async () => await this.fetchMoreEmails(),   // 需要分页时打开
        });
    }

    /** 点击某封邮件:标记已读 + 打开详情 */
    private openDetail(data: EmailData, itemNode: Node) {
        const item = itemNode.getComponent(EmailItem);
        item?.markRead();   // 同时修改 data.isRead 并刷新外观

        // 同样先激活再 show(EmailDetail.onLoad 里要读取初始布局)
        this.emailDetail.node.active = true;
        this.emailDetail.show({
            title: data.title,
            content: data.content ?? '',
            gifts: data.gifts ?? [],
            claimed: data.isClaimed,
        });
    }

    /** 领取礼物后调用(在领取按钮的回调里):刷新列表 item */
    claimGift(id: number | string) {
        const item = this.emailList.getItem<EmailItem>(id);
        item?.markClaimed();
    }

    /** TODO: 换成你的真实数据(服务器 / 本地存储) */
    private getEmails(): EmailData[] {
        return [
            {
                id: 1,
                title: '系统公告',
                timeText: '2天内',
                isRead: false,
                hasGift: false,
                isClaimed: false,
                content: '<color=#ff0000>欢迎来到游戏!</color>\n这是一封没有礼物的邮件。',
                gifts: [],
            },
            {
                id: 2,
                title: '新手礼包',
                timeText: '2天前',
                isRead: false,
                hasGift: true,
                isClaimed: false,
                content: '恭喜你完成新手引导,请领取奖励。',
                gifts: [{ id: 1001, count: 100 }],
            },
        ];
    }
}
