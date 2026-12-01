import {
    _decorator, Component, Node, UITransform, ScrollView,
    Layout, Widget, RichText, Label, math, Vec3,
} from 'cc';
const { ccclass, property } = _decorator;

export interface EmailData {
    title?: string;      // 邮件标题(可选,不传则不改)
    content: string;     // 邮件正文(支持 RichText 标签)
    gifts: any[];        // 礼物列表,空数组 / 不传 = 没有礼物
    claimed?: boolean;   // 是否已领取
}

@ccclass('EmailDetail')
export class EmailDetail extends Component {
    @property({ type: Node, tooltip: 'contantner 节点(弹窗背景)' })
    container: Node = null!;

    @property({ type: ScrollView, tooltip: '正文 ScrollView' })
    scrollView: ScrollView = null!;

    @property({ type: Node, tooltip: 'ScrollView/view/content' })
    contentNode: Node = null!;

    @property({ type: RichText, tooltip: '正文 RichText' })
    richText: RichText = null!;

    @property({ type: Label, tooltip: '邮件标题 Label(可选)' })
    titleLabel: Label | null = null;

    @property({ type: Node, tooltip: 'gifts-wrap 节点' })
    giftsWrap: Node = null!;

    @property({ type: Node, tooltip: 'gifts-wrap/claim-btn' })
    claimBtn: Node = null!;

    @property({ type: Node, tooltip: 'gifts-wrap/claimed-tag' })
    claimedTag: Node = null!;

    @property({ tooltip: '无礼物时 ScrollView 最小高度' })
    minScrollHeight = 120;

    @property({ tooltip: '无礼物时 ScrollView 最大高度' })
    maxScrollHeight = 520;

    @property({ tooltip: '无礼物时,正文底部到弹窗底边的留白' })
    noGiftBottomPadding = 40;

    // ---------- 有礼物时的原始布局(onLoad 记录) ----------
    private _baseContainerH = 0;
    private _baseScrollH = 0;
    private _baseScrollPos = new Vec3();
    private _topGap = 0;       // 弹窗顶边 到 ScrollView 顶边
    private _bottomGap = 0;    // ScrollView 底边 到 弹窗底边(礼物区占用)

    private _hasGifts = true;
    private _relayouting = false;

    onLoad() {
        const cUI = this.container.getComponent(UITransform)!;
        const sUI = this.scrollView.node.getComponent(UITransform)!;
        const sPos = this.scrollView.node.position;

        this._baseContainerH = cUI.height;
        this._baseScrollH = sUI.height;
        this._baseScrollPos.set(sPos);

        const containerTop = cUI.height * (1 - cUI.anchorY);
        const containerBottom = -cUI.height * cUI.anchorY;
        const scrollTop = sPos.y + sUI.height * (1 - sUI.anchorY);
        const scrollBottom = sPos.y - sUI.height * sUI.anchorY;

        this._topGap = containerTop - scrollTop;
        this._bottomGap = scrollBottom - containerBottom;

        // RichText 异步排版(字体加载完等)导致尺寸变化时,自动重新适配
        this.richText.node.on(Node.EventType.SIZE_CHANGED, this.onContentSizeChanged, this);
    }

    onDestroy() {
        this.richText?.node?.off(Node.EventType.SIZE_CHANGED, this.onContentSizeChanged, this);
    }

    /** 外部调用:传入邮件数据 */
    show(data: EmailData) {
        if (this.titleLabel && data.title !== undefined) {
            this.titleLabel.string = data.title;
        }
        this.richText.string = data.content;

        this._hasGifts = !!data.gifts && data.gifts.length > 0;
        this.giftsWrap.active = this._hasGifts;

        if (this._hasGifts) {
            const claimed = !!data.claimed;
            this.claimBtn.active = !claimed;
            this.claimedTag.active = claimed;
            // TODO: 在这里刷新 list 里的礼物 item(data.gifts)
        }

        this.relayout();
        // 再补一次,保证 RichText 排版完成后高度准确
        this.scheduleOnce(() => this.relayout(), 0);
    }

    private onContentSizeChanged() {
        if (this._relayouting) return;
        this.relayout();
    }

    private relayout() {
        if (this._relayouting) return;
        this._relayouting = true;

        const cUI = this.container.getComponent(UITransform)!;
        const sNode = this.scrollView.node;
        const sUI = sNode.getComponent(UITransform)!;

        // 先刷新 content 的 Layout,拿到真实内容高度
        this.contentNode.getComponent(Layout)?.updateLayout(true);
        const contentH = this.contentNode.getComponent(UITransform)!.height;

        let scrollH: number;
        let containerH: number;

        if (this._hasGifts) {
            // 有礼物:还原原始布局
            scrollH = this._baseScrollH;
            containerH = this._baseContainerH;
        } else {
            // 没礼物:按内容自适应,弹窗同步收缩
            scrollH = math.clamp(contentH, this.minScrollHeight, this.maxScrollHeight);
            containerH = this._topGap + scrollH + this.noGiftBottomPadding;
        }

        cUI.height = containerH;
        sUI.height = scrollH;

        // 重新计算 ScrollView 位置:保持"顶边距弹窗顶边"的间距不变
        if (this._hasGifts) {
            sNode.setPosition(this._baseScrollPos);
        } else {
            const containerTop = containerH * (1 - cUI.anchorY);
            const scrollTop = containerTop - this._topGap;
            const y = scrollTop - sUI.height * (1 - sUI.anchorY);
            sNode.setPosition(this._baseScrollPos.x, y, this._baseScrollPos.z);
        }

        // 内容没超出时关闭滚动,避免空滚动
        this.scrollView.vertical = contentH > scrollH + 0.5;
        this.scrollView.scrollToTop(0);

        // 刷新 ScrollView 内部 view / mask 等 Widget
        this.refreshWidgets(sNode);

        this._relayouting = false;
    }

    private refreshWidgets(node: Node) {
        node.getComponent(Widget)?.updateAlignment();
        node.children.forEach(c => this.refreshWidgets(c));
    }
}
