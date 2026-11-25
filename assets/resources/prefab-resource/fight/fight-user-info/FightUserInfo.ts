import {
    _decorator, Component, Node, Label, Sprite, SpriteFrame,
    Texture2D, ImageAsset, assetManager, tween, Tween, Vec3, isValid, warn,
} from 'cc';

const { ccclass, property } = _decorator;

/** 单个玩家信息区域(对应 me-info / player-info) */
@ccclass('FightUserItem')
export class FightUserItem {
    @property(Node)
    root: Node | null = null;            // me-info / player-info 根节点

    @property(Label)
    nickLabel: Label | null = null;      // nick-name-wrap/Label

    @property(Sprite)
    avatarSprite: Sprite | null = null;  // avart

    // @property(Node)
    // iconPower: Node | null = null;       // icon-zhandouli

    @property(Label)
    powerLabel: Label | null = null;     // zhanhouli-num
}

export interface FightUserData {
    nickName: string;             // 昵称
    power: number;                // 战斗力
    avatar?: string;              // 头像远程 url,可选
    avatarFrame?: SpriteFrame;    // 或直接传 SpriteFrame,可选
}

@ccclass('FightUserInfo')
export class FightUserInfo extends Component {

    @property(FightUserItem)
    meInfo: FightUserItem = new FightUserItem();

    @property(FightUserItem)
    playerInfo: FightUserItem = new FightUserItem();

    @property(Node)
    iconVs: Node | null = null;          // icon-vs

    /** 一次性设置双方数据 */
    setData(me: FightUserData, player: FightUserData) {
        this.updateItem(this.meInfo, me);
        this.updateItem(this.playerInfo, player);
    }

    setMe(data: FightUserData) {
        this.updateItem(this.meInfo, data);
    }

    setPlayer(data: FightUserData) {
        this.updateItem(this.playerInfo, data);
    }

    /** 播放 VS 图标弹出动画(可选) */
    playVsAnim() {
        const vs = this.iconVs;
        if (!vs) return;
        Tween.stopAllByTarget(vs);
        vs.setScale(0, 0, 1);
        tween(vs)
            .to(0.25, { scale: new Vec3(1.2, 1.2, 1) }, { easing: 'backOut' })
            .to(0.1, { scale: new Vec3(1, 1, 1) })
            .start();
    }

    // ---------------- 内部方法 ----------------

    private updateItem(item: FightUserItem, data: FightUserData) {
        if (!item || !data) return;

        if (item.nickLabel) {
            item.nickLabel.string = data.nickName || '';
        }
        if (item.powerLabel) {
            item.powerLabel.string = String(data.power ?? 0);
        }
        if (item.avatarSprite) {
            if (data.avatarFrame) {
                item.avatarSprite.spriteFrame = data.avatarFrame;
            } else if (data.avatar) {
                this.loadAvatar(item.avatarSprite, data.avatar);
            }
        }
    }

    private loadAvatar(sprite: Sprite, url: string) {
        // 如果 url 没有后缀(如 .png/.jpg),需要改成 { ext: '.png' } 形式传入
        assetManager.loadRemote<ImageAsset>(url, (err, imageAsset) => {
            if (err || !imageAsset || !isValid(sprite)) {
                warn('[FightUserInfo] 头像加载失败:', url, err);
                return;
            }
            const texture = new Texture2D();
            texture.image = imageAsset;
            const frame = new SpriteFrame();
            frame.texture = texture;
            sprite.spriteFrame = frame;
        });
    }
}
