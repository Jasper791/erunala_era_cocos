import {
    _decorator, Node, Label, Sprite, SpriteFrame, Color,
    isValid, Vec3,
} from 'cc';
import { CircleAvatar } from '../../circle-avatar/CircleAvatar'; // 如果路径不同，请按实际位置修改
import { BaseListItem } from '../../popup-summary/list-pupop/BaseListItem';
const { ccclass, property } = _decorator;

/** 单条挑战记录数据 */
export interface ChallengeRecordData {
    id?: number | string;      // 记录 id（可选，ListPopup.getItem(id) 会用到）
    isWin: boolean;            // 胜 / 败
    time: string;              // 2026-11-08 18:31:35
    nickName: string;          // 玩家昵称
    avatarUrl?: string;        // 远程头像地址（可选）
    avatarFrame?: SpriteFrame; // 本地头像（可选，优先于 avatarUrl）
    zhandou: number;           // 战斗力
    point: number;             // 积分
    damage: number;            // 积分变化 +34 / -34
    hasVideo?: boolean;        // 是否有回放，默认 true
}

/**
 * 挂在 prefab 根节点 challenge-record-item 上，配合 ListPopup 使用
 * 节点结构：
 *  challenge-record-item
 *   ├ flag          (Sprite)  胜/败标签
 *   ├ time          (Label)
 *   ├ CircleAvatar  (头像预制体，挂有 CircleAvatar 组件)
 *   ├ nick-name     (Label)
 *   ├ zhandou       (含 Label 子节点 zhandou-num：战斗力数字)
 *   ├ point         (Label)   "积分:936"
 *   └ damage
 *       ├ damage-tag (Sprite)  上/下箭头（图片）
 *       ├ damage-num (Label)   只放数字
 *       └ video-icon (Node)    回放按钮
 *
 * 点击回放按钮：
 *  - 若设置了 onVideoClick，则只触发 onVideoClick
 *  - 否则走 emitClick()，最终触发 ListPopup 的 onItemClick(data, node, popup, index)
 */
@ccclass('ChallengeRecordItem')
export class ChallengeRecordItem extends BaseListItem<ChallengeRecordData> {
    // ---------- 节点引用 ----------
    @property(Sprite) flag: Sprite = null!;
    @property(Label) timeLabel: Label = null!;
    @property({ type: Node, tooltip: '头像预制体实例（根节点需挂 CircleAvatar 组件）' })
    circleAvatar: Node = null!;
    @property(Label) nickName: Label = null!;
    @property(Label) zhandouLabel: Label = null!;
    @property(Label) pointLabel: Label = null!;
    @property(Sprite) damageTag: Sprite = null!;
    @property(Label) damageNum: Label = null!;
    @property(Node) videoIcon: Node = null!;

    // ---------- 资源 ----------
    @property(SpriteFrame) winFrame: SpriteFrame | null = null;
    @property(SpriteFrame) loseFrame: SpriteFrame | null = null;
    @property({ type: SpriteFrame, tooltip: '上升箭头图' })
    arrowUpFrame: SpriteFrame | null = null;
    @property({ type: SpriteFrame, tooltip: '下降箭头图；留空则复用上升箭头并垂直翻转' })
    arrowDownFrame: SpriteFrame | null = null;

    // ---------- 颜色 ----------
    @property({ type: Color, tooltip: '涨：数字颜色' })
    upColor: Color = new Color(0, 166, 62, 255);
    @property({ type: Color, tooltip: '跌：数字颜色' })
    downColor: Color = new Color(255, 82, 82, 255);

    @property({ type: Color, tooltip: '涨：箭头着色，白色=保持原图颜色' })
    arrowUpColor: Color = new Color(255, 255, 255, 255);
    @property({ type: Color, tooltip: '跌：箭头着色，白色=保持原图颜色' })
    arrowDownColor: Color = new Color(255, 255, 255, 255);

    /** 可选：单独监听回放按钮；不设置则走 emitClick -> ListPopup.onItemClick */
    public onVideoClick: ((data: ChallengeRecordData) => void) | null = null;

    private _inited = false;
    private _avatar: CircleAvatar | null = null;
    private _defaultAvatarFrame: SpriteFrame | null = null; // 预制体里自带的默认头像
    private _arrowBaseScale = new Vec3(1, 1, 1);            // 箭头原始缩放（翻转用）

    onLoad() {
        this._ensureInit();
    }

    onDestroy() {
        if (isValid(this.videoIcon)) {
            this.videoIcon.off(Node.EventType.TOUCH_END, this._onVideoTouch, this);
        }
    }

    /** 兼容 ListPopup 在节点未激活时就调用 init 的情况：onLoad 可能还没执行，这里懒初始化 */
    private _ensureInit() {
        if (this._inited) return;
        this._inited = true;

        if (this.damageTag) {
            const s = this.damageTag.node.scale;
            this._arrowBaseScale.set(Math.abs(s.x), Math.abs(s.y), s.z);
        }

        this._avatar = this.circleAvatar?.getComponent(CircleAvatar) ?? null;
        if (this._avatar) {
            this._defaultAvatarFrame = this._avatar.spriteFrame;
        } else {
            console.warn('[ChallengeRecordItem] circleAvatar 节点上没有 CircleAvatar 组件');
        }

        this.videoIcon?.on(Node.EventType.TOUCH_END, this._onVideoTouch, this);
    }

    // ---------- BaseListItem 抽象方法实现 ----------
    updateContent(data: ChallengeRecordData, index: number) {
        this._ensureInit();

        // 胜 / 败
        const frame = data.isWin ? this.winFrame : this.loseFrame;
        if (frame && this.flag) this.flag.spriteFrame = frame;

        this.timeLabel.string = data.time;
        this.nickName.string = data.nickName;
        this.zhandouLabel.string = String(data.zhandou);
        this.pointLabel.string = `积分:${data.point}`;

        this._setDamage(data.damage);

        // 回放按钮
        if (this.videoIcon) this.videoIcon.active = data.hasVideo !== false;

        // 头像
        this._setAvatar(data);
    }

    /** 兼容旧用法：直接 setData 等同于 refresh(data) */
    public setData(data: ChallengeRecordData) {
        this._ensureInit();
        this.refresh(data);
    }

    // ---------- 积分变化 + 箭头图片 ----------
    private _setDamage(damage: number) {
        const up = damage >= 0;

        // 数字（不含箭头字符，箭头由图片显示）
        this.damageNum.string = up ? `+${damage}` : `${damage}`;
        this.damageNum.color = up ? this.upColor : this.downColor;

        if (!this.damageTag) return;
        const tagNode = this.damageTag.node;

        // 0 不显示箭头
        tagNode.active = damage !== 0;
        if (damage === 0) return;

        // 选图：有单独的下降图就用它，否则复用上升图并翻转
        const hasDownFrame = !!this.arrowDownFrame;
        const frame = up ? this.arrowUpFrame : (this.arrowDownFrame ?? this.arrowUpFrame);
        if (frame) this.damageTag.spriteFrame = frame;

        this.damageTag.color = up ? this.arrowUpColor : this.arrowDownColor;

        // 垂直翻转（仅单图模式的下降）
        const flip = !up && !hasDownFrame;
        const b = this._arrowBaseScale;
        tagNode.setScale(b.x, flip ? -b.y : b.y, b.z);
    }

    // ---------- 头像（交给 CircleAvatar 渲染） ----------
    private _setAvatar(data: ChallengeRecordData) {
        const avatar = this._avatar;
        if (!avatar) return;

        // 1) 本地 SpriteFrame
        if (data.avatarFrame) {
            avatar.spriteFrame = data.avatarFrame;
            return;
        }

        // 2) 远程图片：调用 CircleAvatar.updateAvartar
        if (data.avatarUrl) {
            // 先恢复默认头像，避免显示上一个人的头像
            avatar.spriteFrame = this._defaultAvatarFrame;

            // 取 url 后缀；没有后缀（常见于微信/CDN）时默认 .png
            const m = data.avatarUrl.match(/\.(png|jpe?g|webp)(\?|$)/i);
            const ext = m ? '.' + m[1].toLowerCase() : '.png';
            avatar.updateAvartar(data.avatarUrl, ext);
            return;
        }

        // 3) 都没有 → 恢复预制体默认头像
        avatar.spriteFrame = this._defaultAvatarFrame;
    }

    private _onVideoTouch() {
        if (!this._data) return;
        if (this.onVideoClick) {
            this.onVideoClick(this._data);
        } else {
            this.emitClick();
        }
    }
}

/* ================= 使用示例 =================
ListPopupManager.show<ChallengeRecordData>({
    title: '挑战记录',
    items: list,
    onItemClick: (data, node, popup, index) => {
        console.log('播放回放', data);
    },
});
*/
