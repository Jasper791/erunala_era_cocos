import {
    _decorator, Component, Node, Label, Button, EventHandler, CCObject,
    UITransform, instantiate, Size,
} from 'cc';
import { EDITOR } from 'cc/env';
const { ccclass, property, executeInEditMode } = _decorator;

/** 单个标签的运行时数据 */
export interface TabData<T = any> {
    /** 标签显示的文字 */
    title: string;
    /** 业务类型, 类型随意 */
    type?: T;
    /** 可选: 该标签对应的页面节点, 选中时显示, 其他隐藏 */
    page?: Node | null;
    /** 选中该标签时触发 */
    onClick?: (tab: TabData<T>, index: number) => void;
}

/** 编辑器里配置的单个标签 */
@ccclass('TabConfig')
export class TabConfig {
    @property({ tooltip: '标签显示的文字' })
    title = '';

    @property({ tooltip: '业务类型, 点击回调时会传出' })
    type = 0;

    @property({ type: Node, tooltip: '可选。该标签对应的页面, 选中时显示, 其他标签的页面会被隐藏' })
    page: Node = null!;

    @property({ type: [EventHandler], tooltip: '选中该标签时触发, 回调参数: (type, index)' })
    clickEvents: EventHandler[] = [];
}

function makeConfig(title: string, type: number): TabConfig {
    const c = new TabConfig();
    c.title = title;
    c.type = type;
    return c;
}

/**
 * 标签页 (Tabs), 数量不限, 支持编辑器内预览, 可绑定页面自动切换
 *
 * 节点结构:
 *   tabs-wrap        <- 挂本脚本 (建议加 Layout 横向排列)
 *     ├ tab-item     <- 未选中态模板 (灰色皮肤 + Label)
 *     └ tab-select   <- 选中态模板   (橙色皮肤 + Label)
 *
 * 两个模板在运行时会被隐藏, 脚本为每个标签生成一个容器 (带 Button),
 * 容器里放 tab-item / tab-select 的复制品, 选中时切换显示哪一个。
 *
 * 用法:
 *   tabs.setTabs([
 *       { title: '挖矿中', type: 0, page: this.pageA, onClick: (tab) => ... },
 *       { title: '已完成', type: 1, page: this.pageB },
 *   ], 0);
 *   tabs.onChange = (tab, index) => { ... };
 */
@ccclass('Tabs')
@executeInEditMode(true)
export class Tabs extends Component {
    @property({ type: Node, tooltip: '未选中态模板, 留空则找名为 tab-item 的子节点' })
    normalTemplate: Node = null!;

    @property({ type: Node, tooltip: '选中态模板, 留空则找名为 tab-select 的子节点' })
    selectTemplate: Node = null!;

    @property({ type: Node, tooltip: '标签的父节点, 不填则使用当前节点' })
    content: Node = null!;

    @property({ type: [TabConfig], tooltip: '标签列表: 文字 / 类型 / 页面 / 点击事件, 编辑器里实时预览' })
    tabs: TabConfig[] = [makeConfig('标签1', 0), makeConfig('标签2', 1)];

    @property({ tooltip: '默认选中的标签下标' })
    defaultIndex = 0;

    @property({ tooltip: '启动时是否自动用 tabs 生成标签 (编辑器预览同样依赖它)' })
    autoBuild = true;

    /** 统一回调: 任意标签被选中时触发 */
    onChange: ((tab: TabData, index: number) => void) | null = null;

    private _normalTpl: Node | null = null;
    private _selectTpl: Node | null = null;
    private _items: { root: Node; normal: Node; select: Node }[] = [];
    private _tabs: TabData[] = [];
    private _index = -1;
    private _signature = '';
    private _warned = false;

    get selectedIndex() { return this._index; }
    get selectedTab(): TabData | undefined { return this._tabs[this._index]; }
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
    setTabs(tabs: (TabData | string)[], selectIndex = 0, emit = false) {
        if (!this.content) this.content = this.node;
        if (!this._findTemplates()) {
            if (!this._warned) {
                this._warned = true;
                console.warn('[Tabs] 找不到模板: 请在节点下放 tab-item 和 tab-select, 或手动指定 normalTemplate / selectTemplate');
            }
            return;
        }
        const normalTpl = this._normalTpl!;
        const selectTpl = this._selectTpl!;

        this.clear();
        this._tabs = tabs.map((t, i) => (typeof t === 'string' ? { title: t, type: i } : t));

        const size = this._calcItemSize(normalTpl, selectTpl);

        this._tabs.forEach((tab, i) => {
            // 容器: 负责点击和布局占位
            const root = new Node('tab_' + i);
            root.layer = this.content.layer;
            if (EDITOR) root.hideFlags |= CCObject.Flags.DontSave;
            const ui = root.addComponent(UITransform);
            ui.setContentSize(size);
            root.parent = this.content;

            const normal = this._makeSkin(normalTpl, root, tab.title);
            const select = this._makeSkin(selectTpl, root, tab.title);

            const btn = root.addComponent(Button);
            btn.transition = Button.Transition.NONE;
            root.on(Button.EventType.CLICK, () => {
                if (!EDITOR) console.log(`[Tabs] click #${i} ${tab.title}`);
                this.select(i);
            }, this);

            this._items.push({ root, normal, select });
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

        this._items.forEach((it, i) => {
            const active = i === index;
            it.normal.active = !active;
            it.select.active = active;
        });

        // 页面切换 (编辑器预览不改场景里页面的显隐, 避免污染保存)
        if (!EDITOR) {
            this._tabs.forEach((tab, i) => {
                if (tab.page && tab.page.isValid) tab.page.active = i === index;
            });
        }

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

    /** 修改某个标签的文字 */
    setTitle(index: number, title: string) {
        const it = this._items[index];
        if (!it) return;
        this._tabs[index].title = title;
        [it.normal, it.select].forEach(n => {
            const label = n.getComponentInChildren(Label);
            if (label) label.string = title;
        });
    }

    clear() {
        this._items.forEach(it => {
            if (it.root.isValid) { it.root.off(Button.EventType.CLICK); it.root.destroy(); }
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

    /**
     * 计算标签容器尺寸 (= 点击区域): 取两个模板根节点尺寸的较大者,
     * 根节点尺寸为 0 时, 退回到子节点中最大的尺寸, 都没有就用默认值
     */
    private _calcItemSize(a: Node, b: Node): Size {
        let w = 0, h = 0;
        const eat = (n: Node) => {
            const s = n.getComponent(UITransform)?.contentSize;
            if (s) { w = Math.max(w, s.width); h = Math.max(h, s.height); }
        };
        [a, b].forEach(eat);
        if (w < 2 || h < 2) {
            [a, b].forEach(n => n.children.forEach(eat));
        }
        if (w < 2 || h < 2) {
            console.warn('[Tabs] 模板尺寸为 0, 已使用默认 160x60, 请检查 tab-item 的 UITransform');
            w = 160; h = 60;
        }
        return new Size(w, h);
    }

    /** 复制一个皮肤模板到容器下, 居中并设置文字 */
    private _makeSkin(tpl: Node, parent: Node, title: string): Node {
        const skin = instantiate(tpl);
        skin.active = true;
        skin.parent = parent;
        skin.setPosition(0, 0, 0);
        // 皮肤里自带的 Button 会先吃掉点击事件, 外层容器就收不到了, 这里统一关掉
        skin.getComponentsInChildren(Button).forEach(b => { b.enabled = false; });
        const label = skin.getComponentInChildren(Label);
        if (label) label.string = title;
        return skin;
    }

    /** 找两个模板: 优先手动指定, 否则按名字, 最后按顺序取前两个非预览子节点 */
    private _findTemplates(): boolean {
        const valid = (n: Node | null) => !!n && n.isValid;
        if (this.normalTemplate) this._normalTpl = this.normalTemplate;
        if (this.selectTemplate) this._selectTpl = this.selectTemplate;

        if (!valid(this._normalTpl) || !valid(this._selectTpl)) {
            const real = this.content.children.filter(
                c => c.isValid && !(c.hideFlags & CCObject.Flags.DontSave)
            );
            if (!valid(this._normalTpl)) {
                this._normalTpl = real.find(c => c.name === 'tab-item') ?? null;
            }
            if (!valid(this._selectTpl)) {
                this._selectTpl = real.find(c => c.name === 'tab-select') ?? null;
            }
            // 名字对不上时, 按顺序兜底: 第一个=未选中, 第二个=选中
            const rest = real.filter(c => c !== this._normalTpl && c !== this._selectTpl);
            if (!valid(this._normalTpl)) this._normalTpl = rest.shift() ?? null;
            if (!valid(this._selectTpl)) this._selectTpl = rest.shift() ?? null;
        }

        // 模板本身不显示 (Layout 也会忽略它们)
        [this._normalTpl, this._selectTpl].forEach(n => {
            if (n && n.active) n.active = false;
        });
        return valid(this._normalTpl) && valid(this._selectTpl);
    }

    /** 把编辑器配置转成运行时数据, 点击时触发该标签的 clickEvents */
    private _configTabs(): TabData[] {
        return this.tabs.map(cfg => ({
            title: cfg.title,
            type: cfg.type,
            page: cfg.page,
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
            this.tabs.map(t => t.title + ':' + t.type + ':' + (t.page?.uuid ?? '')).join('|'),
            this.defaultIndex, this.autoBuild,
            this.normalTemplate?.uuid, this.selectTemplate?.uuid,
        ].join('#');
    }

    protected onDestroy() {
        this.clear();
    }
}
