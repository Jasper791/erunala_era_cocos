import { director } from 'cc';
import HttpApi, { Announcement } from '../../../serviceNet/http/HttpApi';
import { ListPopup, ListPopupOptions } from '../popup-summary/list-pupop/ListPopup';
import { ListPopupManager } from '../popup-summary/list-pupop/ListPopupManager';
import { PopupDialogManager } from '../popup-summary/PopupDialog/PopupDialogManager';
import { ToastManager } from '../toast/ToastManager';
import { NoticeDetailContent } from './NoticeDetailContent';
import { htmlToRichText } from './NoticeHtml';
import { NoticeData } from './notice-item/NoticeItem';

const LIST_POPUP_PATH = 'prefab-resource/notice/notice-list-popup';
const ITEM_PATH = 'prefab-resource/notice/notice-item/notice-item';
const DETAIL_PATH = 'prefab-resource/notice/notice-detail-content';
const PAGE_SIZE = 10;

/**
 * 公告: 列表弹窗 + 详情弹窗, 数据来自 /announcement/list 和 /announcement/detail
 *
 *   NoticeManager.open();
 */
export class NoticeManager {
    private static _opening = false;
    private static _loadingDetail = false;

    /** 打开公告列表 */
    static async open() {
        if (this._opening) return;
        this._opening = true;
        try {
            const scene = director.getScene();
            const opts = await this.loadList();
            if (director.getScene() !== scene) return;   // 请求期间切了场景
            if (!opts) {
                ToastManager.show('公告加载失败，请稍后重试');
                return;
            }
            await ListPopupManager.show<NoticeData>(opts);
        } finally {
            this._opening = false;
        }
    }

    /** 请求第一页并生成弹窗参数, 失败返回 null */
    private static async loadList(): Promise<ListPopupOptions<NoticeData> | null> {
        const shown = new Set<string>();
        let page = 0;
        let hasMore = true;

        /** 取下一页, 失败返回 null, 没有更多返回 [] */
        const next = async (): Promise<NoticeData[] | null> => {
            while (hasMore) {
                const res = await HttpApi.getAnnouncementList({ pageNum: page + 1, pageSize: PAGE_SIZE });
                if (!res) return null;
                page++;
                const list = res.list ?? [];
                hasMore = list.length > 0 && page * PAGE_SIZE < res.total;
                // 翻页期间有新公告发布时, 前一页的数据会重复出现
                const added = list.filter(n => !shown.has(n.id));
                added.forEach(n => shown.add(n.id));
                if (added.length > 0) return added.map(n => this.toItem(n));
            }
            return [];
        };

        const items = await next();
        if (!items) return null;
        return {
            title: '公告',
            items,
            emptyText: '暂无公告',
            prefabPath: LIST_POPUP_PATH,
            itemPrefabPath: ITEM_PATH,
            onItemClick: (data, _node, popup) => this.openDetail(data, popup),
            onLoadMore: hasMore ? async () => {
                const more = await next();
                if (!more) {
                    ToastManager.show('公告加载失败，请稍后重试');
                    throw new Error('公告列表加载失败');   // 抛出后 ListPopup 保留"还有更多", 再次滚到底可重试
                }
                return more;
            } : undefined,
        };
    }

    private static async openDetail(data: NoticeData, popup: ListPopup) {
        if (this._loadingDetail) return;
        this._loadingDetail = true;
        try {
            const res = await HttpApi.getAnnouncementDetail(data.id);
            if (ListPopupManager.current !== popup) return;   // 请求期间列表已关闭

            if (res.data) {
                const detail = res.data;
                await PopupDialogManager.show({
                    title: detail.title,
                    contentPrefabPath: DETAIL_PATH,
                    fill: node => node.getComponent(NoticeDetailContent)!.setContent(htmlToRichText(detail.content ?? '')),
                });
                return;
            }

            if (res.code !== 404) {
                ToastManager.show('公告加载失败，请稍后重试');
                return;
            }
            // 公告已下线或过期: 提示并刷新列表
            ToastManager.show(res.message || '公告不存在或已失效');
            const opts = await this.loadList();
            if (opts && ListPopupManager.current === popup) popup.show<NoticeData>(opts);
        } finally {
            this._loadingDetail = false;
        }
    }

    private static toItem(n: Announcement): NoticeData {
        // 接口返回的已是北京时间字符串, 只替换分隔符, 不经过 Date 以免受设备时区影响
        const time = n.startTime || n.createTime || '';
        return {
            id: n.id,
            title: n.title,
            timeText: time.replace(/-/g, '.').replace(' ', '  '),
        };
    }
}
