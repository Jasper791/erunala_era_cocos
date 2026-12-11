import { director, find, Node, Button, UITransform, Widget, Label, Color, Vec3, Sprite, SpriteFrame, ImageAsset, Texture2D, UIOpacity } from 'cc';
import { SceneNavigatorManager } from './sceneNavigator/SceneNavigatorManager';
import { releaseCache } from '../../common/util/resource/LoadResource';
import { releaseDirCache } from '../../common/util/resource/LoadDirResource';

const BACK_BTN_NAMES = ['back-btn', 'BackBtn', 'btn-back', 'btnBack', 'BackButton', 'backBtn'];

const EXCLUDED_SCENES = new Set([
    'Home', 'Loginserver', 'Login', 'Preload', 'Openserver',
    'Chat', 'Email', 'Friend', 'Setting',
]);

export class BackBtnBinder {
    private static _bound = false;
    private static _cached = new Set<string>();
    private static _dynBtn: Node | null = null;
    private static _sharedBgFrame: SpriteFrame | null = null;

    static ensureBound() {
        if (this._bound) return;
        this._bound = true;
        const ev = (director as any).EVENT_AFTER_SCENE_LAUNCH || 'director.EVENT_AFTER_SCENE_LAUNCH';
        director.on(ev, this._bindNow, this);
        this._bindNow();
    }

    static _bindNow() {
        try {
            const canvas = find('Canvas');
            if (!canvas) return;

            const cur = director.getScene()?.name;
            this._cached.clear();
            this._removeDynBtn();

            let boundCount = 0;
            this._recursiveFindAndBind(canvas, (node) => { boundCount++; });

            if (boundCount === 0 && cur && !EXCLUDED_SCENES.has(cur)) {
                this._createDynamicBackBtn(canvas);
            }
        } catch (e) {
            console.warn('[BackBtnBinder] 绑定失败', e);
        }
    }

    private static _recursiveFindAndBind(node: Node, onBound: (n: Node) => void) {
        if (!node || !node.isValid) return;
        const name = node.name;
        const lower = name.toLowerCase();
        const isBackBtn = BACK_BTN_NAMES.some(n => n.toLowerCase() === lower)
            || lower.includes('back-btn')
            || lower.includes('backbtn')
            || lower.includes('btn-back');
        if (isBackBtn && !this._cached.has(node.uuid)) {
            this._cached.add(node.uuid);
            this._attachHandler(node);
            onBound(node);
        }
        for (let i = 0; i < node.children.length; i++) {
            this._recursiveFindAndBind(node.children[i], onBound);
        }
    }

    private static _attachHandler(node: Node) {
        try {
            const btn = node.getComponent(Button);
            const target = btn ? btn.node : node;
            target.off(Node.EventType.TOUCH_END);
            target.on(Node.EventType.TOUCH_END, async () => {
                await this._doBack();
            });
        } catch (e) {
            console.warn('[BackBtnBinder] attach failed for', node?.name, e);
        }
    }

    private static async _doBack() {
        if (SceneNavigatorManager.canBack) {
            await SceneNavigatorManager.back();
        } else {
            const cur = director.getScene()?.name;
            if (cur && !EXCLUDED_SCENES.has(cur)) {
                await SceneNavigatorManager.goRoot('Home');
                releaseCache();
                releaseDirCache();
            }
        }
    }

    private static _tryCreateBgFrame(): SpriteFrame | null {
        if (this._sharedBgFrame && this._sharedBgFrame.isValid) return this._sharedBgFrame;
        try {
            const w = 4, h = 4;
            const c = document.createElement('canvas') as HTMLCanvasElement;
            c.width = w; c.height = h;
            const ctx = c.getContext('2d')!;
            ctx.fillStyle = '#2a2c3c';
            ctx.fillRect(0, 0, w, h);
            const img = new ImageAsset(c as any);
            const tex = new Texture2D();
            tex.image = img;
            const frame = new SpriteFrame();
            frame.texture = tex;
            this._sharedBgFrame = frame;
            return frame;
        } catch {
            return null;
        }
    }

    private static _createDynamicBackBtn(canvas: Node) {
        try {
            const btnNode = new Node('back-btn');
            btnNode.layer = canvas.layer;
            canvas.addChild(btnNode);

            const ui = btnNode.addComponent(UITransform);
            ui.setContentSize(72, 72);

            const widget = btnNode.addComponent(Widget);
            widget.isAlignTop = true;
            widget.isAlignLeft = true;
            widget.top = 24;
            widget.left = 24;
            widget.isAlignBottom = false;
            widget.isAlignRight = false;
            widget.alignMode = Widget.AlignMode.ONCE;

            const btn = btnNode.addComponent(Button);
            btn.transition = Button.Transition.SCALE;
            btn.zoomScale = 0.88;
            btn.target = btnNode;

            const bgNode = new Node('bg');
            bgNode.layer = canvas.layer;
            btnNode.addChild(bgNode);
            bgNode.addComponent(UITransform).setContentSize(72, 72);
            const bgSprite = bgNode.addComponent(Sprite);
            bgSprite.type = Sprite.Type.SIMPLE;
            bgSprite.sizeMode = Sprite.SizeMode.CUSTOM;
            bgSprite.color = new Color(42, 44, 60, 210);
            const bgFrame = this._tryCreateBgFrame();
            if (bgFrame) bgSprite.spriteFrame = bgFrame;

            const labelNode = new Node('Label');
            labelNode.layer = canvas.layer;
            btnNode.addChild(labelNode);
            labelNode.addComponent(UITransform).setContentSize(72, 72);
            const label = labelNode.addComponent(Label);
            label.string = '<';
            label.fontSize = 44;
            label.lineHeight = 44;
            label.color = new Color(255, 255, 255, 255);
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            labelNode.setPosition(new Vec3(0, 0, 0));

            this._attachHandler(btnNode);
            this._dynBtn = btnNode;
        } catch (e) {
            console.warn('[BackBtnBinder] 动态创建 back-btn 失败', e);
        }
    }

    private static _removeDynBtn() {
        if (this._dynBtn && this._dynBtn.isValid) {
            this._dynBtn.destroy();
        }
        this._dynBtn = null;
    }
}