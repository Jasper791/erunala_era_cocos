import {
    _decorator, Component, Node, Label, Sprite, SpriteFrame, Color,
    Button, assetManager, ImageAsset, isValid,
} from 'cc';
const { ccclass, property } = _decorator;

/** 单条挑战记录数据 */
export interface ChallengeRecordData {
    isWin: boolean;        // 胜 / 败
    time: string;          // 2026-11-08 18:31:35
    nickName: string;      // 玩家昵称A
    avatarUrl?: string;    // 远程头像地址（可选）
    avatarFrame?: SpriteFrame; // 本地头像（可选，优先于 avatarUrl）
    zhandou: number;       // 战斗力 246800
    point: number;         // 积分 936
    damage: number;        // 积分变化 +34 / -34
    hasVideo?: boolean;    // 是否有回放
}

/**
 * 挂在 prefab 根节点 challenge-record-item 上
 * 节点结构：
 *  challenge-record-item
 *   ├ flag          (Sprite)  胜/败标签
 *   ├ time          (Label)
 *   ├ CircleAvatar  (头像预制实例)
 *   ├ nick-name     (Label)
 *   ├ zhandou       (含 Label 子节点：战斗力数字)
 *   ├ point         (Label)   "积分:936"
 *   └ damage
 *       ├ damage-tag (Sprite)  上/下箭头
 *       ├ damage-num (Label)
 *       └ video-icon (Button)  回放
 */
@ccclass('ChallengeRecordItem')
export class ChallengeRecordItem extends Component {
    // ---------- 节点引用（在编辑器里拖拽） ----------
    @property(Sprite)  flag: Sprite = null!;
    @property(Label)   timeLabel: Label = null!;
    @property(Node)    circleAvatar: Node = null!;
    @property(Label)   nickName: Label = null!;
    @property(Label)   zhandouLabel: Label = null!;   // zhandou 下面显示数字的 Label
    @property(Label)   pointLabel: Label = null!;
    @property(Sprite)  damageTag: Sprite = null!;
    @property(Label)   damageNum: Label = null!;
    @property(Node)    videoIcon: Node = null!;

    /** 头像真正显示图片的 Sprite（CircleAvatar 里面那个头像图）。不拖则自动查找 */
    @property({ type: Sprite, tooltip: '头像图片所在的Sprite，不填则自动在CircleAvatar下查找' })
    avatarSprite: Sprite | null = null;

    // ---------- 资源 ----------
    @property(SpriteFrame) winFrame: SpriteFrame | null = null;
    @property(SpriteFrame) loseFrame: SpriteFrame | null = null;
    @property(SpriteFrame) arrowUpFrame: SpriteFrame | null = null;
    @property(SpriteFrame) arrowDownFrame: SpriteFrame | null = null;

    // 数字文字颜色（涨 / 跌）
    @property({ type: Color, tooltip: '涨：数字颜色' })
    upColor: Color = new Color(0, 166, 62, 255);
    @property({ type: Color, tooltip: '跌：数字颜色' })
    downColor: Color = new Color(255, 82, 82, 255);

    // 箭头着色（涨 / 跌）。箭头图本身已有颜色就保持白色(255,255,255)，不会改变原图
    @property({ type: Color, tooltip: '涨：箭头着色，白色=保持原图颜色' })
    arrowUpColor: Color = new Color(255, 255, 255, 255);
    @property({ type: Color, tooltip: '跌：箭头着色，白色=保持原图颜色' })
    arrowDownColor: Color = new Color(255, 255, 255, 255);

    /** 点击回放按钮的回调 */
    public onVideoClick: ((data: ChallengeRecordData) => void) | null = null;

    private _data: ChallengeRecordData | null = null;
    private _avatarToken = 0;           // 防止列表复用时头像错位
    private _curAvatarFrame: SpriteFrame | null = null;

    onLoad() {
        this.videoIcon?.on(Node.EventType.TOUCH_END, this._onVideoTouch, this);
    }

    onDestroy() {
        this.videoIcon?.off(Node.EventType.TOUCH_END, this._onVideoTouch, this);
        this._releaseAvatar();
    }

    // ---------- 对外接口 ----------
    public setData(data: ChallengeRecordData) {
        this._data = data;

        // 胜 / 败
        const frame = data.isWin ? this.winFrame : this.loseFrame;
        if (frame) this.flag.spriteFrame = frame;

        this.timeLabel.string = data.time;
        this.nickName.string = data.nickName;
        this.zhandouLabel.string = String(data.zhandou);
        this.pointLabel.string = `积分:${data.point}`;

        // 积分变化
        const up = data.damage >= 0;
        this.damageNum.string = up ? `+${data.damage}` : `${data.damage}`;
        this.damageNum.color = up ? this.upColor : this.downColor;
        const arrow = up ? this.arrowUpFrame : this.arrowDownFrame;
        if (arrow) this.damageTag.spriteFrame = arrow;
        this.damageTag.color = up ? this.arrowUpColor : this.arrowDownColor;

        // 回放按钮
        if (this.videoIcon) this.videoIcon.active = data.hasVideo !== false;

        // 头像
        this._setAvatar(data);
    }

    // ---------- 头像渲染 ----------
    private _getAvatarSprite(): Sprite | null {
        if (this.avatarSprite && isValid(this.avatarSprite)) return this.avatarSprite;
        if (!this.circleAvatar) return null;

        // 在 CircleAvatar 下找名字像头像的 Sprite，找不到就取最后一个 Sprite（通常头像在最上层）
        const sprites = this.circleAvatar.getComponentsInChildren(Sprite);
        const byName = sprites.find(s => /avatar|head|icon|photo/i.test(s.node.name));
        this.avatarSprite = byName ?? sprites[sprites.length - 1] ?? null;
        return this.avatarSprite;
    }

    private _setAvatar(data: ChallengeRecordData) {
        const sprite = this._getAvatarSprite();
        if (!sprite) {
            console.warn('[ChallengeRecordItem] 找不到头像 Sprite，请在面板里指定 avatarSprite');
            return;
        }

        const token = ++this._avatarToken;

        // 1) 本地 SpriteFrame 直接用
        if (data.avatarFrame) {
            this._releaseAvatar();
            sprite.spriteFrame = data.avatarFrame;
            return;
        }

        // 2) 远程图片
        if (data.avatarUrl) {
            // 如果 url 没有后缀（常见于微信/CDN），需要指定 ext
            const opt: Record<string, any> = /\.(png|jpe?g|webp)(\?|$)/i.test(data.avatarUrl)
                ? {} : { ext: '.png' };

            assetManager.loadRemote<ImageAsset>(data.avatarUrl, opt, (err, img) => {
                // 节点已销毁 或 这条item已被复用为别的数据 → 丢弃
                if (err || !img || !isValid(this.node) || token !== this._avatarToken) {
                    if (err) console.warn('[ChallengeRecordItem] 头像加载失败', err);
                    return;
                }
                const sf = SpriteFrame.createWithImage(img);
                this._releaseAvatar();
                this._curAvatarFrame = sf;
                sf.addRef();
                sprite.spriteFrame = sf;
            });
        }
        // 3) 都没有 → 保持预制体默认头像
    }

    private _releaseAvatar() {
        if (this._curAvatarFrame) {
            this._curAvatarFrame.decRef();
            this._curAvatarFrame = null;
        }
    }

    private _onVideoTouch() {
        if (this._data && this.onVideoClick) this.onVideoClick(this._data);
    }
}

/* ================= 使用示例 =================
@property(Prefab) itemPrefab: Prefab = null!;
@property(Node)   content: Node = null!;

showList(list: ChallengeRecordData[]) {
    this.content.removeAllChildren();
    list.forEach(d => {
        const node = instantiate(this.itemPrefab);
        node.parent = this.content;
        const item = node.getComponent(ChallengeRecordItem)!;
        item.onVideoClick = data => console.log('播放回放', data);
        item.setData(d);
    });
}
*/