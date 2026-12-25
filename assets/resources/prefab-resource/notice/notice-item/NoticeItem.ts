import { _decorator, Label, Node, UITransform } from 'cc';
import { BaseListItem } from '../../popup-summary/list-pupop/BaseListItem';

const { ccclass, property } = _decorator;

/** 标题最多显示行数, 超出显示省略号 */
const TITLE_MAX_LINES = 2;

export interface NoticeData {
    /** 公告 ID, 数值可能超出 Number 精度, 保持字符串 */
    id: string;
    title: string;
    /** 已格式化的时间, 如 2023.12.12  12:12:12 */
    timeText: string;
}

/**
 * 公告列表 item (挂在 notice-item 预制体根节点), 点击整张卡片触发 onItemClick
 * 列表由 NoticeManager.open() 打开
 */
@ccclass('NoticeItem')
export class NoticeItem extends BaseListItem<NoticeData> {
    @property({ type: Label, tooltip: '时间: time' })
    timeLabel: Label = null!;

    @property({ type: Label, tooltip: '标题: title, Overflow 需为 RESIZE_HEIGHT' })
    titleLabel: Label = null!;

    onLoad() {
        this.node.on(Node.EventType.TOUCH_END, this.emitClick, this);
    }

    updateContent(data: NoticeData) {
        this.timeLabel.string = data.timeText ?? '';
        this.setEllipsis(this.titleLabel, data.title ?? '', TITLE_MAX_LINES);
    }

    /** 超过 maxLines 行时截断并加省略号 (Label 没有自带省略号, 用二分查找能放下的最大字数) */
    private setEllipsis(label: Label, text: string, maxLines: number) {
        const ui = label.getComponent(UITransform)!;
        const fits = (s: string) => {
            label.string = s;
            label.updateRenderData(true);   // 立即刷新高度
            return ui.height < (maxLines + 0.5) * label.lineHeight;
        };
        if (fits(text)) return;

        const chars = Array.from(text);
        let lo = 0;
        let hi = chars.length;
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (fits(chars.slice(0, mid).join('') + '…')) lo = mid;
            else hi = mid - 1;
        }
        label.string = chars.slice(0, lo).join('') + '…';
    }
}
