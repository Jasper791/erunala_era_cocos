import { _decorator, Component, Layout, RichText, ScrollView } from 'cc';

const { ccclass, property } = _decorator;

/**
 * 公告详情内容 (挂在 notice-detail-content 预制体根节点)
 * 只显示正文, 标题由 PopupDialog 的标题栏显示。
 *
 * 节点不拖时按预制体里的节点名自动查找。
 *
 * 作为 PopupDialog 的内容显示:
 *   PopupDialogManager.show({
 *       title: notice.title,
 *       contentPrefabPath: 'prefab-resource/notice/notice-detail-content',
 *       fill: node => node.getComponent(NoticeDetailContent)!.setContent(notice.content),
 *   });
 */
@ccclass('NoticeDetailContent')
export class NoticeDetailContent extends Component {
    @property({ type: RichText, tooltip: '公告正文: ScrollView/view/content/RichText' })
    contentText: RichText | null = null;

    @property({ type: ScrollView, tooltip: '正文滚动视图: ScrollView' })
    scrollView: ScrollView | null = null;

    /** 填充正文, 可重复调用, 每次都会回到顶部; 支持 RichText 标签, 换行用 \n 或 <br/> */
    setContent(content: string) {
        this.bindNodes();

        if (this.contentText) this.contentText.string = content ?? '';

        this.resetScroll();
        // 下一帧 RichText / Layout 的高度才完全生效, 再归位一次
        this.unschedule(this.resetScroll);
        this.scheduleOnce(this.resetScroll, 0);
    }

    private resetScroll() {
        const scroll = this.scrollView;
        if (!scroll?.content) return;
        scroll.content.getComponent(Layout)?.updateLayout(true);
        scroll.stopAutoScroll();
        scroll.scrollToTop(0);
    }

    /** 编辑器里没拖引用时, 按预制体里的节点名查找 */
    private bindNodes() {
        this.scrollView ??= this.node.getChildByName('ScrollView')?.getComponent(ScrollView) ?? null;
        this.contentText ??= this.node.getChildByPath('ScrollView/view/content/RichText')?.getComponent(RichText) ?? null;
        if (!this.scrollView || !this.contentText) {
            console.error('[NoticeDetailContent] 缺少节点, 请检查 ScrollView / RichText');
        }
    }
}
