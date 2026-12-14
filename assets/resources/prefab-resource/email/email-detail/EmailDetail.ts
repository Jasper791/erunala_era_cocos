import {
    _decorator, Component, Node, UITransform, ScrollView,
    Layout, Widget, RichText, Label, math, Vec3,
} from 'cc';
const { ccclass, property } = _decorator;

export interface EmailData {
    title?: string;      // 邮件标题(可选,不传则不改)
    content: string;     // 邮件正文(支持 RichText 标签)
    gifts?: any[];       // 礼物列表,空数组 / 不传 = 没有礼物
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

    @property({ type: Node, tooltip: 'gifts-wrap 节点(虚线、领取按钮、已领取标记都应在它下面)' })
    giftsWrap: Node = null!;

    @property({ type: Node, tooltip: 'gifts-wrap/claim-btn' })
    claimBtn: Node = null!;

    @property({ type: Node, tooltip: 'gifts-wrap/claimed-tag' })
    claimedTag: Node = null!;

    @property({ type: [Node], tooltip: '无礼物时需要一起隐藏的节点(不在 gifts-wrap 下的虚线、分隔线等,可选)' })
    extraGiftNodes: Node[] = [];

    @property({ type: Node, tooltip: '点击即关闭的区域(通常是全屏 mask 节点,需在 container 下方、尺寸铺满)' })
    maskNode: Node | null = null;

    @property({ type: [Node], tooltip: '其他点击即关闭的节点(如"点击当前区域可关闭页面"的提示区域、关闭按钮,可选)' })
    closeNodes: Node[] = [];

    /** 关闭时的回调:外部可赋值,用于通知邮件列表等(不设置则直接隐藏自身节点) */
    onClose: (() => void) | null = null;

    @property({ tooltip: '无礼物时 ScrollView 最小高度' })
    minScrollHeight = 120;

    @property({ tooltip: '无礼物时 ScrollView 最大高度' })
    maxScrollHeight = 520;

    @property({ tooltip: '无礼物时,正文底部到弹窗底边的留白' })
    noGiftBottomPadding = 40;

    @property({ tooltip: 'RichText 左右额外留白(总和),用于避免文字贴边被裁' })
    richTextExtraPadding = 0;

    // ---------- 有礼物时的原始布局(onLoad 记录) ----------
    private _baseContainerH = 0;
    private _baseScrollH = 0;
    private _baseScrollPos = new Vec3();
    private _topGap = 0;       // 弹窗顶边 到 ScrollView 顶边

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
        const scrollTop = sPos.y + sUI.height * (1 - sUI.anchorY);
        this._topGap = containerTop - scrollTop;

        // RichText / content 异步排版导致尺寸变化时,自动重新适配(不重置滚动位置)
        this.richText.node.on(Node.EventType.SIZE_CHANGED, this.onContentSizeChanged, this);
        this.contentNode.on(Node.EventType.SIZE_CHANGED, this.onContentSizeChanged, this);

        // 点击关闭
        this.maskNode?.on(Node.EventType.TOUCH_END, this.close, this);
        this.closeNodes.forEach(n => n?.on(Node.EventType.TOUCH_END, this.close, this));
    }

    onDestroy() {
        this.richText?.node?.off(Node.EventType.SIZE_CHANGED, this.onContentSizeChanged, this);
        this.contentNode?.off(Node.EventType.SIZE_CHANGED, this.onContentSizeChanged, this);

        this.maskNode?.off(Node.EventType.TOUCH_END, this.close, this);
        this.closeNodes.forEach(n => n?.off(Node.EventType.TOUCH_END, this.close, this));
    }

    /** 关闭弹窗 */
    close() {
        if (this.onClose) {
            this.onClose();
        } else {
            this.node.active = false;
        }
    }

    /** 外部调用:传入邮件数据 */
    show(data: EmailData) {
        if (this.titleLabel && data.title !== undefined) {
            this.titleLabel.string = data.title;
        }
        this.richText.string = data.content;

        // 过滤掉 null / undefined 等空元素,避免 [null] 被当成有礼物
        const gifts = Array.isArray(data.gifts) ? data.gifts.filter(g => !!g) : [];
        this._hasGifts = gifts.length > 0;

        this.applyGiftState(this._hasGifts, !!data.claimed);

        if (this._hasGifts) {
            // TODO: 在这里刷新 list 里的礼物 item(gifts)
        }

        this.relayout(true);
        // 再补两次,保证 RichText 子 Label 渲染完成后高度准确
        this.scheduleOnce(() => this.relayout(true), 0);
        this.scheduleOnce(() => this.relayout(true), 0.05);
    }

    /** 统一控制礼物区:无礼物全部隐藏;有礼物时 领取按钮 与 已领取标记 互斥 */
    private applyGiftState(hasGifts: boolean, claimed: boolean) {
        this.giftsWrap.active = hasGifts;
        this.extraGiftNodes.forEach(n => { if (n) n.active = hasGifts; });

        this.claimBtn.active = hasGifts && !claimed;
        this.claimedTag.active = hasGifts && claimed;
    }

    private onContentSizeChanged() {
        if (this._relayouting) return;
        this.relayout(false);
    }

    private relayout(resetScroll: boolean) {
        if (this._relayouting) return;
        this._relayouting = true;

        const cUI = this.container.getComponent(UITransform)!;
        const sNode = this.scrollView.node;
        const sUI = sNode.getComponent(UITransform)!;
        const contentUI = this.contentNode.getComponent(UITransform)!;
        const layout = this.contentNode.getComponent(Layout);

        // 1. 让 RichText 的换行宽度等于 content 可用宽度,避免右侧文字被裁
        const padH = (layout ? layout.paddingLeft + layout.paddingRight : 0) + this.richTextExtraPadding;
        const targetW = Math.max(1, contentUI.width - padH);
        if (this.richText.maxWidth !== targetW) {
            this.richText.maxWidth = targetW;
        }

        // 2. 刷新 Layout,取真实内容高度
        layout?.updateLayout(true);
        const rtH = this.richText.node.getComponent(UITransform)!.height;
        const padV = layout ? layout.paddingTop + layout.paddingBottom : 0;
        const contentH = Math.max(contentUI.height, rtH + padV);

        // 3. 计算 ScrollView / 弹窗高度
        let scrollH: number;
        let containerH: number;
        if (this._hasGifts) {
            scrollH = this._baseScrollH;
            containerH = this._baseContainerH;
        } else {
            scrollH = math.clamp(contentH, this.minScrollHeight, this.maxScrollHeight);
            containerH = this._topGap + scrollH + this.noGiftBottomPadding;
        }

        cUI.height = containerH;
        sUI.height = scrollH;

        // 4. 重新计算 ScrollView 位置:保持"顶边距弹窗顶边"的间距不变
        if (this._hasGifts) {
            sNode.setPosition(this._baseScrollPos);
        } else {
            const containerTop = containerH * (1 - cUI.anchorY);
            const scrollTop = containerTop - this._topGap;
            const y = scrollTop - sUI.height * (1 - sUI.anchorY);
            sNode.setPosition(this._baseScrollPos.x, y, this._baseScrollPos.z);
        }

        // 5. 先刷新 view / mask 等 Widget
        this.refreshWidgets(sNode);

        // 6. 再设置滚动状态
        this.scrollView.vertical = contentH > scrollH + 0.5;
        if (resetScroll) {
            this.scrollView.stopAutoScroll();
            this.scrollView.scrollToTop(0);
        }

        this._relayouting = false;
    }

    private refreshWidgets(node: Node) {
        node.getComponent(Widget)?.updateAlignment();
        node.children.forEach(c => this.refreshWidgets(c));
    }
}
