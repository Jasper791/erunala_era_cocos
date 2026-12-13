import { _decorator, Component, Label, Sprite, SpriteFrame, Button, assetManager, ImageAsset, Texture2D } from 'cc';
const { ccclass, property } = _decorator;

/** 玩家数据结构，按你的后端字段自行调整 */
export interface PlayerData {
    id: string | number;
    nickname: string;
    avatar?: string;      // 头像：远程 URL（可为空）
    power: number;        // 战斗力 (zhandouli)
    point: number;        // 积分 (point-num)
}

/**
 * 挂载在 player-item 根节点上
 * 在编辑器里把对应节点拖到下面的属性槽：
 *  - nicknameLabel : nickname-wrap 下的 Label
 *  - avatarSprite  : avart 节点上的 Sprite
 *  - powerLabel    : zhandouli 下的 Label（显示 "label" 的那个）
 *  - pointLabel    : point-num 节点上的 Label
 *  - challengeBtn  : btn-tiaozhan 节点上的 Button
 */
@ccclass('PlayerItem')
export class PlayerItem extends Component {
    @property(Label)
    nicknameLabel: Label | null = null;

    @property(Sprite)
    avatarSprite: Sprite | null = null;

    @property(Label)
    powerLabel: Label | null = null;

    @property(Label)
    pointLabel: Label | null = null;

    @property(Button)
    challengeBtn: Button | null = null;

    /** 默认头像（加载失败/没有头像时使用） */
    @property(SpriteFrame)
    defaultAvatar: SpriteFrame | null = null;

    private _data: PlayerData | null = null;
    private _onChallenge: ((data: PlayerData) => void) | null = null;

    onLoad() {
        this.challengeBtn?.node.on(Button.EventType.CLICK, this.onClickChallenge, this);
    }

    onDestroy() {
        this.challengeBtn?.node?.off(Button.EventType.CLICK, this.onClickChallenge, this);
    }

    /**
     * 初始化/刷新 item
     * @param data 玩家数据
     * @param onChallenge 点击“挑战”按钮的回调
     */
    setData(data: PlayerData, onChallenge?: (data: PlayerData) => void) {
        this._data = data;
        this._onChallenge = onChallenge ?? null;

        if (this.nicknameLabel) this.nicknameLabel.string = data.nickname;
        if (this.powerLabel) this.powerLabel.string = String(data.power);
        if (this.pointLabel) this.pointLabel.string = String(data.point);

        this.loadAvatar(data.avatar);
    }

    private loadAvatar(url?: string) {
        if (!this.avatarSprite) return;

        if (!url) {
            if (this.defaultAvatar) this.avatarSprite.spriteFrame = this.defaultAvatar;
            return;
        }

        const requestId = this._data?.id;
        // 微信头像等没有后缀的 URL 需要指定 ext
        assetManager.loadRemote<ImageAsset>(url, { ext: '.png' }, (err, imageAsset) => {
            // 列表复用时，防止异步回来时数据已经换了
            if (!this.isValid || this._data?.id !== requestId) return;

            if (err || !imageAsset) {
                if (this.defaultAvatar) this.avatarSprite!.spriteFrame = this.defaultAvatar;
                return;
            }
            const texture = new Texture2D();
            texture.image = imageAsset;
            const frame = new SpriteFrame();
            frame.texture = texture;
            this.avatarSprite!.spriteFrame = frame;
        });
    }

    private onClickChallenge() {
        if (this._data && this._onChallenge) {
            this._onChallenge(this._data);
        }
    }
}
