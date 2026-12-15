import { _decorator, Component, Node, Sprite, SpriteFrame, UIOpacity, Vec3, Layout, EventTarget, instantiate, tween, Tween } from 'cc';
const { ccclass, property } = _decorator;

/**
 * 只需要这一个脚本，挂在 category-filters 节点上。
 * category-item 直接放在 category-filters 下面（不是 prefab），不用挂脚本。
 *
 * 用法一：场景里已经摆好多个 item → 直接使用这些子节点，Icons 可不填
 * 用法二：只摆了一个 category-item → 填 Icons，脚本会以第一个子节点为模板自动复制到 Icons 的数量
 *
 * item 约定：
 *  - 图标：优先取名为 "icon" 的子节点上的 Sprite，找不到就用 item 根节点自己的 Sprite
 *  - 选中高亮：名为 "selected" 的子节点（可选）
 */
@ccclass('CategoryFilters')
export class CategoryFilters extends Component {
    /** 选中变化事件，参数 (index, key) */
    static readonly EVENT_CHANGE = 'category-change';

    @property({ type: [SpriteFrame], tooltip: '每个分类的图标（可选），顺序与 keys 一致' })
    icons: SpriteFrame[] = [];

    @property({ type: [String], tooltip: '每个分类的标识，顺序与子节点一致' })
    keys: string[] = ['all', 'normal', 'grass', 'water', 'fire', 'wind'];

    @property({ tooltip: '默认选中下标' })
    defaultIndex = 0;

    @property({ tooltip: '选中时缩放' })
    selectedScale = 1.15;

    @property({ tooltip: '未选中时透明度 (0-255)' })
    normalOpacity = 200;

    readonly events = new EventTarget();

    private _items: Node[] = [];
    private _current = -1;

    get currentIndex() { return this._current; }
    get currentKey() { return this.keys[this._current] ?? ''; }

    start() {
        this._build();
        this.select(this.defaultIndex, false);
    }

    private _build() {
        // 只有一个模板、但配置了多个图标 → 复制出来
        const template = this.node.children[0];
        if (template) {
            while (this.node.children.length < this.icons.length) {
                instantiate(template).parent = this.node;
            }
        }

        this._items = this.node.children.slice();
        this._items.forEach((item, i) => {
            const frame = this.icons[i];
            if (frame) {
                const sprite = item.getChildByName('icon')?.getComponent(Sprite) ?? item.getComponent(Sprite);
                if (sprite) sprite.spriteFrame = frame;
            }
            item.on(Node.EventType.TOUCH_END, () => this.select(i), this);
            this._applyState(item, false, false);
        });

        this.node.getComponent(Layout)?.updateLayout();
    }

    private _applyState(item: Node, selected: boolean, animate: boolean) {
        const bg = item.getChildByName('selected');
        if (bg) bg.active = selected;

        const s = selected ? this.selectedScale : 1;
        Tween.stopAllByTarget(item);
        if (animate) tween(item).to(0.12, { scale: new Vec3(s, s, 1) }, { easing: 'backOut' }).start();
        else item.setScale(s, s, 1);

        const op = item.getComponent(UIOpacity) ?? item.addComponent(UIOpacity);
        op.opacity = selected ? 255 : this.normalOpacity;
    }

    select(index: number, emit = true) {
        if (index < 0 || index >= this._items.length || index === this._current) return;
        if (this._current >= 0) this._applyState(this._items[this._current], false, true);
        this._current = index;
        this._applyState(this._items[index], true, emit);
        if (emit) this.events.emit(CategoryFilters.EVENT_CHANGE, index, this.keys[index]);
    }

    selectByKey(key: string, emit = true) {
        this.select(this.keys.indexOf(key), emit);
    }

    onDestroy() {
        this._items.forEach(n => {
            if (n.isValid) { Tween.stopAllByTarget(n); n?.off(Node.EventType.TOUCH_END); }
        });
    }
}
