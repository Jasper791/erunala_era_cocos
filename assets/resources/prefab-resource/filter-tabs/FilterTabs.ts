import {
    _decorator, Component, Node, Prefab, instantiate, Label, Sprite,
    SpriteFrame, Color, Button, EventHandler, CCObject,
} from 'cc';
import { EDITOR } from 'cc/env';
const { ccclass, property, executeInEditMode } = _decorator;

/** 单个标签的数据 */
export interface FilterTabData<T = any> {
    /** 标签显示的文字 */
    title: string;
    /** 业务类型, 比如 0=全部 1=精灵 2=装备, 类型随意 */
    type?: T;
    /** 点击该标签时触发 (选中状态变化时) */
    onClick?: (tab: FilterTabData<T>, index: number) => void;
}

/** 编辑器里配置的单个标签 */
@ccclass('FilterTabConfig')
export class FilterTabConfig {
    @property({ tooltip: '标签显示的文字' })
    title = '';

    @property({ tooltip: '业务类型, 点击回调时会传出' })
    type = 0;

    @property({ type: [EventHandler], tooltip: '点击该标签时触发, 回调参数: (type, index)' })
    clickEvents: EventHandler[] = [];
}

function makeConfig(title: string, type: number): FilterTabConfig {
    const c = new FilterTabConfig();
    c.title = title;
    c.type = type;
    return c;
}

/**
 * 筛选标签栏 (全部 / 精灵 / 装备 ...), 数量不限, 支持编辑器内预览
 *
 * 节点结构:
 *   filter-tabs            <- 挂本脚本 (Layout 横向排列)
 *     └ filter-tab-item    <- 模板 (Sprite + Button + Label), 脚本会把它隐藏并复制出多个标签
 *
 * 选中: 显示 Sprite 背景 + 选中文字色; 未选中: 隐藏 Sprite + 普通文字色。
 * 编辑器预览: 修改 tabs / defaultIndex / 颜色时实时刷新, 预览节点不会被保存。
 *
 * 用法:
 *   tabs.setTabs([
 *       { title: '全部', type: 0, onClick: (tab) => this.refresh(tab.type) },
 *       { title: '精灵', type: 1 },
 *   ], 0);
 */
@ccclass('FilterTabs')
@executeInEditMode(true)
export class FilterTabs extends Component {
    @property({ type: Prefab, tooltip: '可选。留空则用节点下的 filter-tab-item 子节点作为模板' })
    itemPrefab: Prefab = null!;

    @property({ type: Node, tooltip: '标签的父节点, 不填则使用当前节点' })
    content: Node = null!;

    @property({ type: [FilterTabConfig], tooltip: '标签列表: 文字 / 类型 / 点击事件, 编辑器里实时预览' })
    tabs: FilterTabConfig[] = [makeConfig('全部', 0), makeConfig('精灵', 1), makeConfig('装备', 2)];

    @property({ tooltip: '默认选中的标签下标' })
    defaultIndex = 0;

    @property({ tooltip: '启动时是否自动用 tabs 生成标签 (编辑器预览同样依赖它)' })
    autoBuild = true;

    @property({ type: SpriteFrame, tooltip: '可选。选中态背景, 留空则沿用模板 Sprite 自带的图片' })
    activeFrame: SpriteFrame = null!;

    @property({ type: Color, tooltip: '选中态文字颜色' })
    activeTextColor: Color = new Color(60, 40, 10, 255);

    @property({ type: Color, tooltip: '未选中态文字颜色' })
    normalTextColor: Color = new Color(255, 255, 255, 255);

    /** 统一回调: 任意标签被选中时触发 */
    onChange: ((tab: FilterTabData, index: number) => void) | null = null;

    private _template: Node | null = null;
    private _items: Node[] = [];
    private _tabs: FilterTabData[] = [];
    private _index = -1;
    private _signature = '';
    private _warned = false;

    get selectedIndex() { return this._index; }
    get selectedTab(): FilterTabData | undefined { return this._tabs[this._index]; }
    get selectedType() { return this._tabs[this._index]?.type; }

    protected onLoad() {
        if (!this.content) this.content = this.node;
    }

    protected start() {
        if (EDITOR) {
            this._rebuildPreview();
            return;
        }
        if (this.autoBuild && this._items.length === 0) {
            this.setTabs(this._configTabs(), this.defaultIndex);
        }
    }

    /** 仅编辑器: 属性变化时刷新预览 */
    protected update() {
        if (!EDITOR) return;
        const sig = this._calcSignature();
        if (sig !== this._signature) this._rebuildPreview();
    }

    /**
     * 设置标签列表, 数量不限
     * @param tabs        标签数据, 也可直接传字符串数组
     * @param selectIndex 默认选中的下标
     * @param emit        默认选中时是否触发回调 (默认不触发)
     */
    setTabs(tabs: (FilterTabData | string)[], selectIndex = 0, emit = false) {
        if (!this.content) this.content = this.node;
        const source = this._getSource();
        if (!source) {
            if (!this._warned) {
                this._warned = true;
                console.warn('[FilterTabs] 找不到模板: 请在节点下放一个 filter-tab-item, 或设置 itemPrefab');
            }
            return;
        }

        this.clear();
        this._tabs = tabs.map((t, i) => (typeof t === 'string' ? { title: t, type: i } : t));

        this._tabs.forEach((tab, i) => {
            const item = instantiate(source as Node);
            item.active = true;
            // 编辑器预览节点不保存到场景/预制体
            if (EDITOR) item.hideFlags |= CCObject.Flags.DontSave;
            item.parent = this.content;

            const label = item.getComponentInChildren(Label);
            if (label) label.string = tab.title;

            // 状态切换由本脚本接管, 关掉 Button 自带的 SPRITE 过渡, 避免冲突
            const btn = item.getComponent(Button);
            if (btn) btn.transition = Button.Transition.NONE;

            item.on(Button.EventType.CLICK, () => this.select(i), this);
            this._items.push(item);
        });

        this._index = -1;
        if (this._tabs.length > 0) {
            this.select(Math.min(Math.max(selectIndex, 0), this._tabs.length - 1), emit);
        }
    }

    /** 选中某个标签 */
    select(index: number, emit = true) {
        if (index < 0 || index >= this._items.length || index === this._index) return;
        this._index = index;
        this._items.forEach((item, i) => this._refresh(item, i === index));

        if (emit && !EDITOR) {
            const tab = this._tabs[index];
            tab.onClick?.(tab, index);
            this.onChange?.(tab, index);
        }
    }

    /** 按 type 选中 */
    selectByType(type: any, emit = true) {
        this.select(this._tabs.findIndex(t => t.type === type), emit);
    }

    clear() {
        this._items.forEach(n => {
            if (n.isValid) { n.off(Button.EventType.CLICK); n.destroy(); }
        });
        this._items.length = 0;
        this._tabs.length = 0;
        this._index = -1;

        // 编辑器: 清掉脚本重载后残留的预览节点
        if (EDITOR && this.content) {
            this.content.children
                .filter(c => c.hideFlags & CCObject.Flags.DontSave)
                .forEach(c => c.destroy());
        }
    }

    /** 取模板: 优先 itemPrefab, 否则用 content 下第一个非预览子节点 (filter-tab-item) */
    private _getSource(): Node | Prefab | null {
        if (this.itemPrefab) return this.itemPrefab;
        if (!this._template || !this._template.isValid) {
            this._template = this.content.children.find(
                c => c.isValid && !(c.hideFlags & CCObject.Flags.DontSave)
            ) ?? null;
        }
        // 模板本身不显示 (Layout 也会忽略它)
        if (this._template && this._template.active) this._template.active = false;
        return this._template;
    }

    /** 把编辑器配置转成运行时数据, 点击时触发该标签的 clickEvents */
    private _configTabs(): FilterTabData[] {
        return this.tabs.map(cfg => ({
            title: cfg.title,
            type: cfg.type,
            onClick: (tab, index) => EventHandler.emitEvents(cfg.clickEvents, tab.type, index),
        }));
    }

    private _rebuildPreview() {
        this._signature = this._calcSignature();
        if (!this.autoBuild) { this.clear(); return; }
        this.setTabs(this._configTabs(), this.defaultIndex);
    }

    private _calcSignature() {
        return [
            this.tabs.map(t => t.title + ':' + t.type).join('|'), this.defaultIndex, this.autoBuild,
            this.itemPrefab?.uuid, this.activeFrame?.uuid,
            this.activeTextColor.toHEX(), this.normalTextColor.toHEX(),
        ].join('#');
    }

    private _refresh(item: Node, active: boolean) {
        // 选中显示 Sprite 背景, 未选中隐藏
        const sprite = item.getComponent(Sprite);
        if (sprite) {
            sprite.enabled = active;
            if (active && this.activeFrame) sprite.spriteFrame = this.activeFrame;
        }
        const label = item.getComponentInChildren(Label);
        if (label) label.color = active ? this.activeTextColor : this.normalTextColor;
    }

    protected onDestroy() {
        this.clear();
    }
}
