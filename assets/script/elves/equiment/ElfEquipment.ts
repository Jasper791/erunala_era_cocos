import { _decorator, Component, Node, Label, instantiate } from 'cc';
import { ListPopup } from '../../../resources/prefab-resource/popup-summary/list-pupop/ListPopup';                 // 路径按你项目调整
import { EquipmentData } from './EquipmentListItem';
const { ccclass, property } = _decorator;

const TAB_NAMES = ['爪饰', '护甲', '头饰', '足环', '护符'];

/**
 * 挂在 Canvas/main(或 Equipment 根节点)上。
 * - 使用场景里的 ListPopup 预制体实例(常驻, destroyOnClose = false)
 * - tabs 生成在 ListPopup/contantiner/Body/Footer/tabs 下
 */
@ccclass('ElfEquipment')
export class ElfEquipment extends Component {
    @property({ type: ListPopup, tooltip: '场景里的 ListPopup 节点上的组件' })
    listPopup: ListPopup = null!;

    @property({ type: Node, tooltip: 'Footer/tabs' })
    tabsRoot: Node = null!;

    @property({ type: Node, tooltip: 'tab-item-active 模板' })
    tabActiveTpl: Node = null!;

    @property({ type: Node, tooltip: 'tab-item-normal 模板' })
    tabNormalTpl: Node = null!;

    @property({ type: Node, tooltip: '打开穿戴列表的按钮, 如 equipment-select(可选)' })
    openBtn: Node = null!;

    private _curTab = 0;
    private _data: EquipmentData[] = [];

    start() {
        // 必须在 start 里隐藏: 等 ListPopup.onLoad 先执行完(它会清空 content),
        // 否则节点一开始就是 inactive 时, show() 里加的 item 会在 onLoad 被清掉
        this.listPopup.destroyOnClose = false;
        this.listPopup.node.active = false;
        this.tabActiveTpl.active = false;
        this.tabNormalTpl.active = false;

        this.openBtn?.on(Node.EventType.TOUCH_END, () => this.open(0), this);
    }

    onDestroy() {
        if (this.openBtn?.isValid) this.openBtn.off(Node.EventType.TOUCH_END);
    }

    // ============ 对外 ============

    /** 打开穿戴列表; data 不传则用测试数据 */
    open(tabIndex = 0, data?: EquipmentData[]) {
        this._data = data ?? this.mockData();
        this._curTab = tabIndex;
        this.showList();
        this.buildTabs();   // popup 已激活后再建 tab
    }

    // ============ 列表 ============

    private showList() {
        const items = this._data.filter(d => d.type === this._curTab);
        this.listPopup.show<EquipmentData>({
            title: '穿戴',
            items,
            emptyText: `暂无${TAB_NAMES[this._curTab]}`,
            onItemClick: (d) => this.onWear(d),
        });
    }

    private onWear(d: EquipmentData) {
        console.log('穿戴/更换:', d);
        // TODO: 请求服务端, 成功后:
        d.equipped = true;
        this.listPopup.getItem(d.id)?.refresh();
    }

    // ============ Tabs ============

    private buildTabs() {
        for (const c of [...this.tabsRoot.children]) {
            if (c !== this.tabActiveTpl && c !== this.tabNormalTpl) c.destroy();
        }

        TAB_NAMES.forEach((name, index) => {
            const tpl = index === this._curTab ? this.tabActiveTpl : this.tabNormalTpl;
            const tab = instantiate(tpl);
            tab.name = `tab_${index}`;
            tab.active = true;
            tab.parent = this.tabsRoot;

            const label = tab.getComponentInChildren(Label);
            if (label) label.string = name;

            tab.on(Node.EventType.TOUCH_END, () => this.selectTab(index), this);
        });
    }

    private selectTab(index: number) {
        if (index === this._curTab) return;
        this._curTab = index;
        this.showList();    // show 会 clear 并重新填充
        this.buildTabs();
    }

    // ============ 测试数据 ============

    private mockData(): EquipmentData[] {
        const cfg = [
            { star: 5, dur: 60, equipped: false },
            { star: 4, dur: 70, equipped: true },
            { star: 3, dur: 70, equipped: true },
            { star: 3, dur: 100, equipped: false },
            { star: 3, dur: 100, equipped: false },
        ];
        const arr: EquipmentData[] = [];
        let id = 1;
        for (let t = 0; t < 4; t++) {          // 护符(4)留空, 测试空提示
            cfg.forEach(c => arr.push({
                id: id++, type: t, name: '武器名称',
                durability: c.dur, maxDurability: 100,
                star: c.star, equipped: c.equipped,
            }));
        }
        return arr;
    }
}
