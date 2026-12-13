import { _decorator, Component, Node, Sprite, SpriteFrame, Label, ImageAsset, Texture2D, assetManager } from 'cc';
const { ccclass, property } = _decorator;

/** 排行榜数据结构 */
export interface RankTopData {
    rank: number;          // 名次，从 1 开始
    nickName: string;      // 玩家昵称
    avatar?: string;       // 头像远程地址（可选）
    power: number;         // 战斗力
}

/**
 * 排行榜前三名 Item
 * 预制体：rank-top-item-001
 *  ├─ avart            头像 (Sprite)
 *  ├─ top-flag         名次皇冠 (Sprite)
 *  ├─ nick-name        昵称 (Label)
 *  └─ zhandouli-wrap   战斗力容器（内含火焰图标 + Label）
 */
@ccclass('RankTopItem')
export class RankTopItem extends Component {

    @property({ type: Sprite, tooltip: '头像 avart' })
    avatarSprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '名次皇冠 top-flag' })
    flagSprite: Sprite | null = null;

    @property({ type: Label, tooltip: '昵称 nick-name' })
    nickLabel: Label | null = null;

    @property({ type: Label, tooltip: '战斗力数字（zhandouli-wrap 下的 Label）' })
    powerLabel: Label | null = null;

    @property({ type: [SpriteFrame], tooltip: '名次图标：下标0=第1名，1=第2名，2=第3名' })
    flagFrames: SpriteFrame[] = [];

    @property({ type: SpriteFrame, tooltip: '默认头像' })
    defaultAvatar: SpriteFrame | null = null;

    private _avatarUrl = '';

    onLoad() {
        this.autoBind();
    }

    /** 未手动拖拽时，按节点名称自动查找 */
    private autoBind() {
        if (!this.avatarSprite) {
            this.avatarSprite = this.node.getChildByName('avart')?.getComponent(Sprite) ?? null;
        }
        if (!this.flagSprite) {
            this.flagSprite = this.node.getChildByName('top-flag')?.getComponent(Sprite) ?? null;
        }
        if (!this.nickLabel) {
            this.nickLabel = this.node.getChildByName('nick-name')?.getComponent(Label) ?? null;
        }
        if (!this.powerLabel) {
            const wrap = this.node.getChildByName('zhandouli-wrap');
            this.powerLabel = wrap?.getComponentInChildren(Label) ?? null;
        }
    }

    /** 外部调用：刷新显示 */
    setData(data: RankTopData) {
        this.autoBind();
        this.setRank(data.rank);
        this.setNickName(data.nickName);
        this.setPower(data.power);
        this.setAvatar(data.avatar);
    }

    private setRank(rank: number) {
        if (!this.flagSprite) return;
        const frame = this.flagFrames[rank - 1];
        this.flagSprite.node.active = !!frame;
        if (frame) this.flagSprite.spriteFrame = frame;
    }

    private setNickName(name: string) {
        if (this.nickLabel) this.nickLabel.string = name || '玩家昵称';
    }

    private setPower(power: number) {
        if (this.powerLabel) this.powerLabel.string = this.formatPower(power);
    }

    /** 大数字缩写：12345678 -> 1234.5万 */
    private formatPower(n: number): string {
        if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿';
        if (n >= 1000000) return (n / 10000).toFixed(1) + '万';
        return String(n);
    }

    private setAvatar(url?: string) {
        if (!this.avatarSprite) return;
        this._avatarUrl = url || '';

        if (!url) {
            if (this.defaultAvatar) this.avatarSprite.spriteFrame = this.defaultAvatar;
            return;
        }

        const requestUrl = url;
        assetManager.loadRemote<ImageAsset>(url, { ext: '.png' }, (err, imageAsset) => {
            // 节点已销毁，或 Item 被复用导致地址已变化，则丢弃结果
            if (err || !this.isValid || requestUrl !== this._avatarUrl) return;

            const texture = new Texture2D();
            texture.image = imageAsset;
            const frame = new SpriteFrame();
            frame.texture = texture;
            this.avatarSprite!.spriteFrame = frame;
        });
    }
}
