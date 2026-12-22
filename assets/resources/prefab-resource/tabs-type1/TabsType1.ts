import { _decorator, Component, Node, Label, Layout, EventHandler, CCObject, instantiate } from 'cc';
import { EDITOR } from 'cc/env';
import { FilterTabConfig } from '../filter-tabs/FilterTabs';
import type { FilterTabData } from '../filter-tabs/FilterTabs';

const { ccclass, property, executeInEditMode } = _decorator;

function makeConfig(title: string, type: number): FilterTabConfig {
    const c = new FilterTabConfig();
    c.title = title;
    c.type = type;
    return c;
}

/** 一个标签由两个节点组成, 切换选中时只显示其中一个 */
interface TabNodes {
    active: Node;
    normal: Node;
}

/**
 * 胶囊标签栏 (我的好友 / 好友申请 ...), 数量不限, 支持编辑器内预览。用法与 FilterTabs 一致。
 *
 * 节点结构:
 *   tabs-type1            <- 挂本脚本
 *     ├ tab-item-active   <- 选中态模板 (含 Label)
 *     ├ tab-item-normal   <- 未选中态模板 (含 Label)
 *     └ wrap              <- 生成的标签放在这里 (Layout 横向排列); 没有 wrap 则放在根节点下
 *
 * 背景色、圆角、文字颜色都取自两个模板, 改样式直接改模板。
 * 模板会被脚本隐藏, 编辑器里的预览节点不会被保存。
 *
 * 用法:
 *   tabs.setTabs([
 *       { title: '我的好友', type: 0, onClick: (tab) => this.refresh(tab.type) },
 *       { title: '好友申请', type: 1 },
 *   ], 0);
 */
@ccclass('TabsType1')
@executeInEditMode(true)
export class TabsType1 extends Component {
    @property({ type: Node, tooltip: '选中态模板, 不填则查找子节点 tab-item-active' })
    activeTemplate: Node | null = null;

    @property({ type: Node, tooltip: '未选中态模板, 不填则查找子节点 tab-item-normal' })
    normalTemplate: Node | null = null;

    @property({ type: Node, tooltip: '生成的标签放在哪个节点下 (需要有横向 Layout), 不填则查找子节点 wrap, 没有则用当前节点' })
    content: Node | null = null;

    @property({ type: [FilterTabConfig], tooltip: '标签列表: 文字 / 类型 / 点击事件, 编辑器里实时预览' })
    tabs: FilterTabConfig[] = [makeConfig('我的好友', 0), makeConfig('好友申请', 1)];

    @property({ tooltip: '默认选中的标签下标' })
    defaultIndex = 0;

    @property({ tooltip: '启动时是否自动用 tabs 生成标签 (编辑器预览同样依赖它)' })
    autoBuild = true;

    /** 统一回调: 任意标签被选中时触发 */
    onChange: ((tab: FilterTabData, index: number) => void) | null = null;

    private _items: TabNodes[] = [];
    private _tabs: FilterTabData[] = [];
    private _index = -1;
    private _signature = '';

    get selectedIndex() { return this._index; }
    get selectedTab(): FilterTabData | undefined { return this._tabs[this._index]; }
    get selectedType() { return this._tabs[this._index]?.type; }

    protected start() {
        if (EDITOR) {
            this.rebuildPreview();
            return;
        }
        // 外部已经调用过 setTabs 时不覆盖
        if (this.autoBuild && this._items.length === 0) {
            this.setTabs(this.configTabs(), this.defaultIndex);
        }
    }

    /** 仅编辑器: 属性变化时刷新预览 */
    protected update() {
        if (EDITOR && this.calcSignature() !== this._signature) this.rebuildPreview();
    }

    /**
     * 设置标签列表, 数量不限
     * @param tabs        标签数据, 也可直接传字符串数组 (type 为下标)
     * @param selectIndex 默认选中的下标
     * @param emit        默认选中时是否触发回调 (默认不触发)
     */
    setTabs(tabs: (FilterTabData | string)[], selectIndex = 0, emit = false) {
        this.activeTemplate ??= this.findTemplate('tab-item-active');
        this.normalTemplate ??= this.findTemplate('tab-item-normal');
        if (!this.activeTemplate || !this.normalTemplate) {
            console.warn('[TabsType1] 找不到模板: 节点下需要有 tab-item-active 和 tab-item-normal');
            return;
        }
        if (!this.container.getComponent(Layout)) {
            console.warn(`[TabsType1] ${this.container.name} 上没有 Layout, 标签会重叠在一起`);
        }
        // 模板本身不显示, Layout 也会忽略它
        this.activeTemplate.active = false;
        this.normalTemplate.active = false;

        this.clear();
        this._tabs = tabs.map((t, i) => (typeof t === 'string' ? { title: t, type: i } : t));
        for (let i = 0; i < this._tabs.length; i++) {
            const title = this._tabs[i].title;
            const item: TabNodes = {
                active: this.createNode(this.activeTemplate, title),
                normal: this.createNode(this.normalTemplate, title),
            };
            // 已选中的标签再点没有效果, 只需监听未选中态
            item.normal.on(Node.EventType.TOUCH_END, () => this.select(i), this);
            this._items.push(item);
        }

        if (this._tabs.length > 0) {
            this.select(Math.min(Math.max(selectIndex, 0), this._tabs.length - 1), emit);
        }
    }

    /** 选中某个标签 */
    select(index: number, emit = true) {
        if (index < 0 || index >= this._items.length || index === this._index) return;
        this._index = index;
        this._items.forEach((item, i) => {
            item.active.active = i === index;
            item.normal.active = i !== index;
        });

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
        const nodes: Node[] = [];
        this._items.forEach(item => nodes.push(item.active, item.normal));
        // 编辑器: 一并清掉脚本重载后残留的预览节点
        if (EDITOR) nodes.push(...this.container.children.filter(c => this.isPreview(c) && !nodes.includes(c)));

        nodes.forEach(n => {
            if (!n.isValid) return;
            n.active = false;   // destroy 在帧末才生效, 先隐藏避免占位
            n.destroy();
        });
        this._items = [];
        this._tabs = [];
        this._index = -1;
    }

    // ================= 内部 =================

    /** 生成的标签的父节点 */
    private get container(): Node {
        return this.content ?? this.node.getChildByName('wrap') ?? this.node;
    }

    private createNode(template: Node, title: string): Node {
        const node = instantiate(template);
        // 编辑器预览节点不保存到场景/预制体
        if (EDITOR) node.hideFlags |= CCObject.Flags.DontSave;
        node.parent = this.container;
        const label = node.getComponentInChildren(Label);
        if (label) label.string = title;
        return node;
    }

    private findTemplate(name: string): Node | null {
        return [...this.node.children, ...this.container.children]
            .find(c => c.name === name && !this.isPreview(c)) ?? null;
    }

    private isPreview(node: Node): boolean {
        return (node.hideFlags & CCObject.Flags.DontSave) !== 0;
    }

    /** 把编辑器配置转成运行时数据, 点击时触发该标签的 clickEvents */
    private configTabs(): FilterTabData[] {
        return this.tabs.map(cfg => ({
            title: cfg.title,
            type: cfg.type,
            onClick: (tab, index) => EventHandler.emitEvents(cfg.clickEvents, tab.type, index),
        }));
    }

    private rebuildPreview() {
        this._signature = this.calcSignature();
        if (this.autoBuild) this.setTabs(this.configTabs(), this.defaultIndex);
        else this.clear();
    }

    private calcSignature(): string {
        return [
            this.tabs.map(t => `${t.title}:${t.type}`).join('|'),
            this.defaultIndex, this.autoBuild, this.activeTemplate?.uuid, this.normalTemplate?.uuid,
            this.container.uuid,
        ].join('#');
    }
}
