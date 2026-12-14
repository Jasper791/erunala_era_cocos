import { _decorator, Component, Node, Prefab, Sprite, SpriteFrame, UIOpacity, Vec3, Layout, EventTarget, instantiate, tween, Tween } from 'cc';
const { ccclass, property } = _decorator;

/**
 * 只需要这一个脚本，挂在 category-filters 节点上。
 * category-item 预制体不需要挂任何脚本，约定：
 *  - 图标：优先取名为 "icon" 的子节点上的 Sprite，找不到就用 item 根节点自己的 Sprite
 *  - 选中高亮：名为 "selected" 的子节点（可选，没有就只做缩放+透明度效果）
 */
@ccclass('CategoryFilters')
export class CategoryFilters extends Component {
    /** 选中变化事件，参数 (index, key) */
    static readonly EVENT_CHANGE = 'category-change';

    @property({ type: Prefab, tooltip: 'category-item 预制体' })
    itemPrefab: Prefab | null = null;

    @property({ type: [SpriteFrame], tooltip: '每个分类的图标，顺序与 keys 一致' })
    icons: SpriteFrame[] = [];

    @property({ type: [String], tooltip: '每个分类的标识' })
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
        if (!this.itemPrefab) {
            console.warn('[CategoryFilters] 未设置 itemPrefab');
            return;
        }
        this.node.removeAllChildren(); // 清掉编辑器预览用的占位项
        this._items.length = 0;

        this.icons.forEach((frame, i) => {
            const item = instantiate(this.itemPrefab!);
            item.parent = this.node;

            const sprite = item.getChildByName('icon')?.getComponent(Sprite) ?? item.getComponent(Sprite);
            if (sprite) sprite.spriteFrame = frame;

            item.on(Node.EventType.TOUCH_END, () => this.select(i), this);
            this._items.push(item);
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
        this._items.forEach(n => Tween.stopAllByTarget(n));
    }
}
