import { _decorator, Component, Node, Label, Sprite, SpriteFrame } from 'cc';
import { PopupDialog } from '../../popup-summary/PopupDialog/PopupDialog';
import { EquipSlotItem, EquipData } from './EquipSlotItem';
import { CircleAvatar } from '../../circle-avatar/CircleAvatar';
const { ccclass, property } = _decorator;

export enum UserInfoMode {
    SELF = 0,   // 我的信息: 显示编辑/复制图标, 隐藏底部按钮
    FRIEND = 1, // 好友信息: 显示 拉黑/私聊/删除好友
}

export interface UserInfoData {
    nickname: string;
    uid: string | number;
    wallet: string;
    power: number;
    avatar?: SpriteFrame;
    /** 装备列表, 不足格子数的部分自动显示为空位(问号) */
    equips: EquipData[];
}

export interface UserInfoCallbacks {
    onEditName?: () => void;     // 仅 SELF
    onBlack?: () => void;        // 仅 FRIEND
    onChat?: () => void;         // 仅 FRIEND
    onDeleteFriend?: () => void; // 仅 FRIEND
    onClosed?: () => void;
}
// 调用示例:
// const node = instantiate(prefab);
// parent.addChild(node);
// const comp = node.getComponent(UserInfoDetail)!;

// // 朋友
// comp.show(UserInfoMode.FRIEND, data, {
//     onBlack: () => {}, onChat: () => {}, onDeleteFriend: () => {},
// });

// // 我自己
// comp.show(UserInfoMode.SELF, data, {
//     onEditName: () => { /* 弹改名框, 成功后 comp.updateData({ nickname }) */ },
// });


@ccclass('UserInfoDetail')
export class UserInfoDetail extends Component {
    // ---- 以下按节点名自动查找, 找不到时也可手动拖 ----
    @property(Sprite)  avatarSprite: Sprite | null = null;   // CircleAvatar 里显示头像的 Sprite
    @property(Label)   nameLabel: Label | null = null;       // nick-name
    @property(Label)   idLabel: Label | null = null;         // id
    @property(Label)   addressLabel: Label | null = null;    // address
    @property(Label)   powerLabel: Label | null = null;      // 战力文字(橙色标签里的 Label)
    @property(Node)    btnsRoot: Node | null = null;         // btns
    @property([EquipSlotItem]) equipSlots: EquipSlotItem[] = [];
    @property(CircleAvatar) circleAvatar: CircleAvatar | null = null; // CircleAvatar 组件(优先使用)

    // ---- 需要你在预制体里新增的节点(没有就不显示这个功能) ----
    @property({ type: Node, tooltip: '昵称旁的编辑图标, 仅自己可见' })
    editNameBtn: Node | null = null;
    @property({ type: Node, tooltip: 'ID 旁的复制图标, 仅自己可见' })
    copyIdBtn: Node | null = null;

    // ---- btns 下的三个按钮(节点名不确定, 请手动拖) ----
    @property(Node) blackBtn: Node | null = null;
    @property(Node) chatBtn: Node | null = null;
    @property(Node) deleteBtn: Node | null = null;

    private _popup: PopupDialog | null = null;
    private _data: UserInfoData | null = null;
    private _mode = UserInfoMode.FRIEND;
    private _cb: UserInfoCallbacks = {};

    protected onLoad() {
        this._popup = this.getComponent(PopupDialog);
        this.autoBind();

        this.editNameBtn?.on(Node.EventType.TOUCH_END, () => this._cb.onEditName?.(), this);
        this.copyIdBtn?.on(Node.EventType.TOUCH_END, this.copyId, this);
        this.blackBtn?.on(Node.EventType.TOUCH_END, () => this._cb.onBlack?.(), this);
        this.chatBtn?.on(Node.EventType.TOUCH_END, () => this._cb.onChat?.(), this);
        this.deleteBtn?.on(Node.EventType.TOUCH_END, () => this._cb.onDeleteFriend?.(), this);
    }

    /** 外部入口: 填数据 + 打开弹窗 */
    show(mode: UserInfoMode, data: UserInfoData, cb: UserInfoCallbacks = {}) {
        this._mode = mode;
        this._data = data;
        this._cb = cb;
        this.render();
        if (this._popup) {
            this._popup.onClosed = cb.onClosed ?? null;
            this._popup.open(); // 内部会重新计算高度并播放动画
        }
    }

    /** 局部更新(例如改名成功后) */
    updateData(data: Partial<UserInfoData>) {
        if (!this._data) return;
        this._data = { ...this._data, ...data };
        this.render();
        this._popup?.refresh();
    }

    close() { this._popup?.close(); }

    // ------------------------------------------------------------
    private render() {
        const d = this._data;
        if (!d) return;
        const isSelf = this._mode === UserInfoMode.SELF;

        if (d.avatar) {
            if (this.circleAvatar) this.circleAvatar.spriteFrame = d.avatar;
            else if (this.avatarSprite) this.avatarSprite.spriteFrame = d.avatar;
        }
        if (this.nameLabel)    this.nameLabel.string = `玩家昵称: ${d.nickname}`;
        if (this.idLabel)      this.idLabel.string = `玩家ID: ${d.uid}`;
        if (this.addressLabel) this.addressLabel.string = `钱包地址: ${this.shortAddr(d.wallet)}`;
        if (this.powerLabel)   this.powerLabel.string = `战力 ${d.power}`;

        // 两种模式的差异
        if (this.editNameBtn) this.editNameBtn.active = isSelf;
        if (this.copyIdBtn)   this.copyIdBtn.active = isSelf;
        if (this.btnsRoot)    this.btnsRoot.active = !isSelf;

        // 装备: 有数据显示装备, 没有显示问号
        this.equipSlots.forEach((slot, i) => slot.setData(d.equips[i] ?? null));
    }

    /** 按节点名递归查找并自动绑定(预制体里没手动拖的才会补上) */
    private autoBind() {
        const find = (name: string, root: Node = this.node): Node | null => {
            if (root.name === name) return root;
            for (const c of root.children) {
                const r = find(name, c);
                if (r) return r;
            }
            return null;
        };
        const label = (n: string) => find(n)?.getComponent(Label) ?? null;

        this.nameLabel    ||= label('nick-name');
        this.idLabel      ||= label('id');
        this.addressLabel ||= label('address');
        this.powerLabel   ||= label('zhandouli-text');
        this.btnsRoot     ||= find('btns');
        this.blackBtn     ||= find('lahei-btn');
        this.chatBtn      ||= find('siliao-btn');
        this.deleteBtn    ||= find('delete-btn');
        this.circleAvatar ||= this.node.getComponentInChildren(CircleAvatar);

        const wrap = find('equipment-wrap');
        if (wrap && this.equipSlots.length === 0) {
            this.equipSlots = wrap.getComponentsInChildren(EquipSlotItem);
        }
    }

    /** 0x1234567890abcdef7x7x => 0x12...7x7x */
    private shortAddr(addr: string, head = 4, tail = 4) {
        if (!addr || addr.length <= head + tail + 3) return addr || '';
        return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
    }

    private copyId() {
        if (!this._data) return;
        const text = String(this._data.uid);
        const s: any = (globalThis as any).cc?.sys;
        if (s?.copyText) s.copyText(text);
        else if (typeof navigator !== 'undefined' && navigator.clipboard) navigator.clipboard.writeText(text);
    }
}
