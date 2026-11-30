import {
    _decorator, Component, Node, Sprite, SpriteFrame, UITransform,
    ImageAsset, Texture2D, assetManager,
} from 'cc';

const { ccclass, property, executeInEditMode, requireComponent } = _decorator;

@ccclass('CircleAvatar')
@executeInEditMode(true)
@requireComponent(UITransform)
export class CircleAvatar extends Component {
    @property private _diameter = 120;
    @property private _spriteFrame: SpriteFrame | null = null;

    @property({ tooltip: '头像直径' })
    get diameter() { return this._diameter; }
    set diameter(v: number) { this._diameter = Math.max(1, v); this.refresh(); }

    @property({ type: SpriteFrame, tooltip: '头像图片' })
    get spriteFrame() { return this._spriteFrame; }
    set spriteFrame(v: SpriteFrame | null) { this._spriteFrame = v; this.refresh(); }

    private _loadId = 0;

    @property({ type: Node, tooltip: '头像子节点(自动创建,无需手动拖入)' })
     iconNode: Node | null = null;

    onLoad() {
        this.refresh();
    }

    updateAvartar(url: string, ext: string = '.png') {
        this.setRemote(url, ext);
        this.refresh();
    }

    /** 加载网络头像 */
    setRemote(url: string, ext: string = '.png') {
        const id = ++this._loadId;
        assetManager.loadRemote<ImageAsset>(url, { ext }, (err, img) => {
            if (err || !img || id !== this._loadId || !this.isValid) return;
            const tex = new Texture2D();
            tex.image = img;
            const sf = new SpriteFrame();
            sf.texture = tex;
            this.spriteFrame = sf;
        });
    }

    /** 刷新外观 */
    refresh() {
        if (!this.node || !this.isValid) return;

        const d = this._diameter;
        this.node.getComponent(UITransform)!.setContentSize(d, d);

        // 头像 (cover 铺满, 不拉伸)
        const sprite = this.iconNode!.getComponent(Sprite)!;
        const iconTrans = this.iconNode!.getComponent(UITransform)!;
        sprite.spriteFrame = this._spriteFrame;
        if (this._spriteFrame) {
            const size = this._spriteFrame.originalSize;
            const scale = Math.max(d / size.width, d / size.height);
            iconTrans.setContentSize(size.width * scale, size.height * scale);
        } else {
            iconTrans.setContentSize(d, d);
        }
    }
}
