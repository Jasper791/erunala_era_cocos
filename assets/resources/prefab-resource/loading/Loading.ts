import { _decorator, Component, Label, Node, UIOpacity, Vec3 } from 'cc';

const { ccclass, property } = _decorator;

/** Loading 界面动画，挂在预制体 Loading 的根节点上。显示和隐藏请调用 LoadingManager。 */
@ccclass('Loading')
export class Loading extends Component {
    @property({ type: UIOpacity, tooltip: 'View 节点，控制整体淡入淡出' })
    content: UIOpacity | null = null;
    @property({ type: Node, tooltip: '角色节点，锚点设为 (0.5, 0)' })
    role: Node | null = null;
    @property({ type: Node, tooltip: '影子，可不填' })
    shadow: Node | null = null;
    @property({ type: [Node], tooltip: '圆点，从左到右拖入' })
    dots: Node[] = [];
    @property({ type: Label, tooltip: '文字，可不填' })
    label: Label | null = null;

    @property({ tooltip: '跳跃高度' })
    jumpHeight = 26;
    @property({ tooltip: '跳一次的时间（秒）' })
    jumpTime = 0.9;
    @property({ tooltip: '落地压扁程度，0 为不压扁' })
    squash = 0.14;
    @property({ tooltip: '圆点弹起高度' })
    dotHeight = 9;
    @property({ tooltip: '延迟多久才显示画面（秒）' })
    delay = 0.2;
    @property({ tooltip: '画面至少停留多久（秒）' })
    minShow = 0.5;

    private closing = false;
    private waited = 0;
    private shown = 0;

    // 编辑器里摆好的初始状态，动画在它的基础上叠加
    private rolePos = new Vec3();
    private roleScale = new Vec3(1, 1, 1);
    private shadowScale = new Vec3(1, 1, 1);
    private dotItems: { node: Node; pos: Vec3; opacity: UIOpacity }[] = [];

    onLoad(): void {
        if (this.role) {
            this.rolePos = this.role.position.clone();
            this.roleScale = this.role.scale.clone();
        }
        if (this.shadow) this.shadowScale = this.shadow.scale.clone();
        this.dotItems = this.dots.filter(n => !!n).map(node => ({
            node,
            pos: node.position.clone(),
            opacity: node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity),
        }));
    }

    open(text: string): void {
        const visible = this.node.active && this.waited >= this.delay;
        this.closing = false;
        if (this.label) this.label.string = text;
        this.node.active = true;
        this.node.setSiblingIndex(this.node.parent!.children.length - 1);
        if (!visible) {
            this.waited = 0;
            this.shown = 0;
            if (this.content) this.content.opacity = 0;
        }
    }

    /** 淡出关闭，会等满最短停留时间 */
    close(): void {
        this.closing = true;
    }

    closeNow(): void {
        this.node.active = false;
    }

    update(dt: number): void {
        if (this.waited < this.delay) {
            this.waited += dt;
            if (this.closing) this.node.active = false; // 画面还没出来就结束了
            return;
        }
        this.shown += dt;

        const fadeOut = this.closing && this.shown >= this.minShow;
        const step = dt / 0.15 * 255;
        const old = this.content ? this.content.opacity : 0;
        const opacity = Math.min(255, Math.max(0, old + (fadeOut ? -step : step)));
        if (this.content) this.content.opacity = opacity;
        if (fadeOut && (opacity <= 0 || !this.content)) {
            this.node.active = false;
            return;
        }
        this.animate(this.shown);
    }

    private animate(t: number): void {
        // 前 62% 在空中，其余时间落地压扁再回弹
        const p = (t % this.jumpTime) / this.jumpTime;
        const air = p < 0.62 ? Math.sin(p / 0.62 * Math.PI) : 0;
        const press = p >= 0.62 ? Math.sin((p - 0.62) / 0.38 * Math.PI) * this.squash : 0;

        if (this.role) {
            const { x, y, z } = this.rolePos;
            const s = this.roleScale;
            this.role.setPosition(x, y + air * this.jumpHeight, z);
            this.role.setScale(s.x * (1 + press * 0.8), s.y * (1 - press), s.z);
        }
        if (this.shadow) {
            const s = this.shadowScale;
            const k = 1 - air * 0.35;
            this.shadow.setScale(s.x * k, s.y * k, s.z);
        }
        this.dotItems.forEach((d, i) => {
            const k = Math.max(0, Math.sin((t / this.jumpTime - i * 0.16) * Math.PI * 2));
            d.node.setPosition(d.pos.x, d.pos.y + k * this.dotHeight, d.pos.z);
            d.opacity.opacity = 120 + k * 135;
        });
    }
}
