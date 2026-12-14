import { _decorator, Label, Node, Sprite, SpriteFrame } from 'cc';
import { BaseListItem } from '../../popup-summary/list-pupop//BaseListItem';   // 按你项目实际路径修改
const { ccclass, property } = _decorator;

/** 邮件数据结构(按你的后端字段自行调整) */
export interface EmailData {
    id: number | string;
    title: string;
    /** 右侧显示的时间文本,例如 "2天内" / "2天前" */
    timeText: string;
    /** 是否已读 */
    isRead: boolean;
    /** 是否带礼物 */
    hasGift: boolean;
    /** 礼物是否已领取 */
    isClaimed: boolean;
    /** 邮件正文(支持 RichText 标签),详情弹窗用 */
    content?: string;
    /** 礼物列表,详情弹窗用 */
    gifts?: any[];
}

@ccclass('EmailItem')
export class EmailItem extends BaseListItem<EmailData> {
    // ---------- 节点引用 ----------
    @property({ type: Sprite, tooltip: '背景图(email-item-bg / email-cliam-bg 切换)' })
    bgSprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '左侧邮件图标' })
    iconSprite: Sprite | null = null;

    @property({ type: Label, tooltip: '邮件标题' })
    titleLabel: Label | null = null;

    @property({ type: Label, tooltip: '右侧时间文本' })
    timeLabel: Label | null = null;

    // ---------- 背景图 ----------
    @property({ type: SpriteFrame, tooltip: '普通背景:email-item-bg' })
    bgNormal: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '灰色背景(已读/已领取):email-cliam-bg' })
    bgDone: SpriteFrame | null = null;

    // ---------- 图标 ----------
    @property({ type: SpriteFrame, tooltip: '未读 - 无礼物:email-no-gift' })
    iconUnreadNoGift: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '未读 - 带礼物:email-un-read-gift' })
    iconUnreadGift: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '已读 - 礼物未领取:email-read-gift' })
    iconReadGift: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '已读 / 已领取(灰色图标),不填则使用 email-read-gift' })
    iconDone: SpriteFrame | null = null;

    // ---------- 其他 ----------
    @property({ tooltip: '标题最多显示的字符数,超出显示省略号' })
    maxTitleLength: number = 12;

    onEnable() {
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    onDisable() {
        this.node.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    /** BaseListItem 要求实现:ListPopup 会调用 init() -> updateContent() */
    updateContent(data: EmailData, _index: number) {
        if (this.titleLabel) {
            this.titleLabel.string = this.truncate(data.title, this.maxTitleLength);
        }
        if (this.timeLabel) {
            this.timeLabel.string = data.timeText;
        }
        this.refreshState();
    }

    /** 只刷新状态(阅读 / 领取后调用) */
    refreshState() {
        const d = this._data;
        if (!d) return;

        // 已完成:已读且(无礼物 或 礼物已领取)
        const isDone = d.isRead && (!d.hasGift || d.isClaimed);

        // 背景
        if (this.bgSprite) {
            this.bgSprite.spriteFrame = isDone ? this.bgDone : this.bgNormal;
        }

        // 图标
        let icon: SpriteFrame | null;
        if (isDone) {
            icon = this.iconDone ?? this.iconReadGift;
        } else if (!d.isRead) {
            icon = d.hasGift ? this.iconUnreadGift : this.iconUnreadNoGift;
        } else {
            // 已读 + 有礼物 + 未领取
            icon = this.iconReadGift;
        }
        if (this.iconSprite) {
            this.iconSprite.spriteFrame = icon;
        }
    }

    /** 标记已读 */
    markRead() {
        if (!this._data) return;
        this._data.isRead = true;
        this.refreshState();
    }

    /** 标记礼物已领取 */
    markClaimed() {
        if (!this._data) return;
        this._data.isRead = true;
        this._data.isClaimed = true;
        this.refreshState();
    }

    private onTouchEnd() {
        // 走基类:最终触发 ListPopup 的 onItemClick(data, node, popup, index)
        this.emitClick();
    }

    private truncate(str: string, max: number): string {
        if (!str) return '';
        const chars = Array.from(str); // 兼容 emoji 等多字节字符
        return chars.length > max ? chars.slice(0, max).join('') + '…' : str;
    }
}
