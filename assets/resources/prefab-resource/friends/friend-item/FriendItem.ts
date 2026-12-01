import { _decorator, Component, Node, Label, Sprite, SpriteFrame, Button } from 'cc';
const { ccclass, property } = _decorator;

/** 列表项显示模式 */
export enum FriendItemMode {
    Friend = 0,         // 我的好友(普通)
    FriendDelete = 1,   // 我的好友(删除状态,显示删除按钮)
    Apply = 2,          // 好友申请
    Search = 3,         // 添加好友(搜索/推荐)
    Blacklist = 4,      // 黑名单
}

/** 列表项数据 */
export interface FriendItemData {
    id: string | number;
    nickname: string;
    power: number;          // 战斗力
    online: boolean;        // 是否在线
    offlineText?: string;   // 离线文案,如 "1天前"
    avatar?: SpriteFrame;   // 头像(可选)
    applied?: boolean;      // 添加好友页:是否已发送申请
}

/** 按钮事件回调 */
export interface FriendItemCallbacks {
    onDelete?: (data: FriendItemData) => void;       // FriendDelete:点击删除
    onAgree?: (data: FriendItemData) => void;        // Apply:同意
    onRefuse?: (data: FriendItemData) => void;       // Apply:拒绝
    onRemoveBlack?: (data: FriendItemData) => void;  // Blacklist:解除拉黑
    onAddFriend?: (data: FriendItemData) => void;    // Search:点击加号
}

// 调用示例:
// const fi = item.getComponent(FriendItem)!;

// fi.setup(FriendItemMode.Friend, data);                                // 我的好友(普通)
// fi.setup(FriendItemMode.FriendDelete, data, { onDelete: d => {} });   // 我的好友(删除状态)
// fi.setup(FriendItemMode.Apply, data, { onAgree: d => {}, onRefuse: d => {} }); // 好友申请
// fi.setup(FriendItemMode.Search, data, { onAddFriend: d => fi.setApplied(true) }); // 添加好友
// fi.setup(FriendItemMode.Blacklist, data, { onRemoveBlack: d => {} }); // 黑名单

/**
 * 好友列表项(一个预制体支持所有状态),挂载到 friend-item 根节点
 *
 *  - Friend        : 无按钮
 *  - FriendDelete  : delete-btn
 *  - Apply         : agree-btn-001 + refuse-btn-002
 *  - Search        : plus-btn-004;已申请时隐藏加号并显示 has-apply-icon
 *  - Blacklist     : removebtn-003,右上角仅显示离线时间
 */
@ccclass('FriendItem')
export class FriendItem extends Component {
    // ---------- 基础信息 ----------
    @property(Sprite) avatarSprite: Sprite | null = null;
    @property(Label) nameLabel: Label | null = null;
    @property(Label) powerLabel: Label | null = null;

    // ---------- tags ----------
    @property(Node) onlineTag: Node | null = null;
    @property(Node) offlineTag: Node | null = null;
    @property({ type: Label, tooltip: '显示 "1天前" 的 Label(可不填,自动在 unline 上查找)' })
    offlineLabel: Label | null = null;
    @property(Node) hasApplyIcon: Node | null = null;

    // ---------- btns ----------
    @property(Node) deleteBtn: Node | null = null;
    @property(Node) agreeBtn: Node | null = null;
    @property(Node) refuseBtn: Node | null = null;
    @property(Node) removeBlackBtn: Node | null = null;
    @property(Node) plusBtn: Node | null = null;

    // ---------- 运行时数据 ----------
    private _data: FriendItemData | null = null;
    private _mode: FriendItemMode = FriendItemMode.Friend;
    private _cb: FriendItemCallbacks = {};

    get data(): FriendItemData | null { return this._data; }
    get mode(): FriendItemMode { return this._mode; }

    onLoad() {
        this.deleteBtn?.on(Button.EventType.CLICK, this.onClickDelete, this);
        this.agreeBtn?.on(Button.EventType.CLICK, this.onClickAgree, this);
        this.refuseBtn?.on(Button.EventType.CLICK, this.onClickRefuse, this);
        this.removeBlackBtn?.on(Button.EventType.CLICK, this.onClickRemoveBlack, this);
        this.plusBtn?.on(Button.EventType.CLICK, this.onClickPlus, this);

        if (!this.offlineLabel && this.offlineTag) {
            this.offlineLabel = this.offlineTag.getComponentInChildren(Label);
        }
    }

    onDestroy() {
        if (this.deleteBtn?.isValid) this.deleteBtn.off(Button.EventType.CLICK, this.onClickDelete, this);
        if (this.agreeBtn?.isValid) this.agreeBtn.off(Button.EventType.CLICK, this.onClickAgree, this);
        if (this.refuseBtn?.isValid) this.refuseBtn.off(Button.EventType.CLICK, this.onClickRefuse, this);
        if (this.removeBlackBtn?.isValid) this.removeBlackBtn.off(Button.EventType.CLICK, this.onClickRemoveBlack, this);
        if (this.plusBtn?.isValid) this.plusBtn.off(Button.EventType.CLICK, this.onClickPlus, this);
    }

    // ================= 对外接口 =================
    /** 统一入口:设置模式、数据、回调并刷新 */
    setup(mode: FriendItemMode, data: FriendItemData, callbacks: FriendItemCallbacks = {}) {
        this._mode = mode;
        this._data = data;
        this._cb = callbacks;
        this.refresh();
    }

    /** 添加好友页:申请成功后调用,显示"已申请"并隐藏加号 */
    setApplied(applied: boolean) {
        if (!this._data) return;
        this._data.applied = applied;
        this.refreshTags();
        this.refreshButtons();
    }

    // ================= 刷新 =================
    private refresh() {
        const d = this._data;
        if (!d) return;

        if (this.nameLabel) this.nameLabel.string = d.nickname;
        if (this.powerLabel) this.powerLabel.string = String(d.power);
        if (d.avatar && this.avatarSprite) this.avatarSprite.spriteFrame = d.avatar;

        this.refreshTags();
        this.refreshButtons();
    }

    private refreshTags() {
        const d = this._data;
        if (!d) return;

        const isSearchApplied = this._mode === FriendItemMode.Search && !!d.applied;
        const showOnline = d.online && this._mode !== FriendItemMode.Blacklist;

        this.setActive(this.hasApplyIcon, isSearchApplied);
        this.setActive(this.onlineTag, !isSearchApplied && showOnline);
        this.setActive(this.offlineTag, !isSearchApplied && !showOnline);

        if (this.offlineLabel) this.offlineLabel.string = d.offlineText ?? '';
    }

    private refreshButtons() {
        const d = this._data;
        if (!d) return;
        const m = this._mode;

        this.setActive(this.deleteBtn, m === FriendItemMode.FriendDelete);
        this.setActive(this.agreeBtn, m === FriendItemMode.Apply);
        this.setActive(this.refuseBtn, m === FriendItemMode.Apply);
        this.setActive(this.removeBlackBtn, m === FriendItemMode.Blacklist);
        this.setActive(this.plusBtn, m === FriendItemMode.Search && !d.applied);
    }

    // ================= 点击事件 =================
    private onClickDelete() { if (this._data) this._cb.onDelete?.(this._data); }
    private onClickAgree() { if (this._data) this._cb.onAgree?.(this._data); }
    private onClickRefuse() { if (this._data) this._cb.onRefuse?.(this._data); }
    private onClickRemoveBlack() { if (this._data) this._cb.onRemoveBlack?.(this._data); }
    private onClickPlus() { if (this._data) this._cb.onAddFriend?.(this._data); }

    private setActive(node: Node | null, active: boolean) {
        if (node && node.active !== active) node.active = active;
    }
}
