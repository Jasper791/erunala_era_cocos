import {
    _decorator, Button, Color, Component, Enum, instantiate, isValid,
    Label, Node, Sprite, SpriteFrame,
} from 'cc';
import { BlindBoxPopup, BlindBoxResult, BlindBoxType, DrawCount } from './BlindBoxPopup';
import { BlindBoxOwnMap, drawBlindBox, fetchBlindBoxOwn } from './BlindBoxApi';

const { ccclass, property } = _decorator;

/** 单个页签的配置 */
@ccclass('BlindBoxTab')
export class BlindBoxTab {
    @property({ displayName: '名称' })
    title: string = '';

    @property({ type: Enum(BlindBoxType), displayName: '盲盒类型' })
    type: BlindBoxType = BlindBoxType.EQUIP;

    @property({ type: SpriteFrame, displayName: '图标-未选中' })
    icon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '图标-选中' })
    iconSelected: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '消耗品图标' })
    costIcon: SpriteFrame | null = null;
}

@ccclass('BlindBox')
export class BlindBox extends Component {
    /** 切换事件名，回调参数为页签下标 */
    static readonly TAB_CHANGED = 'blindbox-tab-changed';

    @property({ type: Node, displayName: 'tabs 容器' })
    tabs: Node | null = null;

    @property({ type: Node, displayName: 'tabs-item 模板' })
    itemTemplate: Node | null = null;

    @property({ type: SpriteFrame, displayName: '页签底图-未选中' })
    tabBg: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '页签底图-选中' })
    tabBgSelected: SpriteFrame | null = null;

    @property({ displayName: '文字描边-未选中' })
    outlineColor: Color = new Color(60, 70, 100, 255);

    @property({ displayName: '文字描边-选中' })
    outlineColorSelected: Color = new Color(140, 80, 0, 255);

    @property({ type: [BlindBoxTab], displayName: '页签列表' })
    tabList: BlindBoxTab[] = [];

    @property({ displayName: '默认选中下标' })
    defaultIndex: number = 0;

    @property({ type: Button, displayName: '拆1次按钮' })
    openOneBtn: Button | null = null;

    @property({ type: Button, displayName: '拆10次按钮' })
    openTenBtn: Button | null = null;

    @property({ type: Label, displayName: '拆1次-消耗数量' })
    costOneNum: Label | null = null;

    @property({ type: Label, displayName: '拆10次-消耗数量' })
    costTenNum: Label | null = null;

    @property({ type: Sprite, displayName: '拆1次-消耗图标' })
    costOneIcon: Sprite | null = null;

    @property({ type: Sprite, displayName: '拆10次-消耗图标' })
    costTenIcon: Sprite | null = null;

    @property({ type: BlindBoxPopup, displayName: '结果弹窗' })
    popup: BlindBoxPopup | null = null;

    private _items: Node[] = [];
    private _index: number = -1;
    /** null 表示次数还没拿到 */
    private _own: BlindBoxOwnMap | null = null;
    private _loading = false;
    private _drawing = false;

    get currentIndex(): number {
        return this._index;
    }

    onLoad() {
        // 进入页面时弹窗保持隐藏
        if (this.popup) this.popup.node.active = false;

        this.openOneBtn?.node.on(Button.EventType.CLICK, () => this._onClickOpen(1), this);
        this.openTenBtn?.node.on(Button.EventType.CLICK, () => this._onClickOpen(10), this);
    }

    /** 每次进入页面都重新获取次数 */
    onEnable() {
        this._loadOwn();
    }

    start() {
        this._buildTabs();
        this.selectTab(this.defaultIndex);
    }

    private async _loadOwn() {
        if (this._loading) return;
        this._loading = true;
        this._own = null;
        this._refreshCost();

        try {
            const own = await fetchBlindBoxOwn();
            if (!isValid(this, true)) return;
            this._own = own;
            this._refreshCost();
        } catch (err) {
            console.error('[BlindBox] 获取次数失败', err);
        } finally {
            this._loading = false;
        }
    }

    private _refreshCost() {
        const tab = this.tabList[this._index];
        if (!tab) return;

        const own = this._own ? this._own[tab.type] ?? 0 : null;
        this._setCost(this.costOneNum, this.costOneIcon, tab, own, 1);
        this._setCost(this.costTenNum, this.costTenIcon, tab, own, 10);
    }

    private _setCost(label: Label | null, icon: Sprite | null, tab: BlindBoxTab, own: number | null, count: DrawCount) {
        this._setFrame(icon, tab.costIcon);
        if (!label) return;
        label.string = `${own ?? '--'}/${count}`;
        label.color = own !== null && own >= count ? new Color(80, 230, 100) : new Color(255, 80, 80);
    }

    private async _onClickOpen(count: DrawCount) {
        const tab = this.tabList[this._index];
        if (!tab || this._drawing || this.popup?.node.active) return;

        // 次数没拿到时重新请求
        if (!this._own) {
            this._loadOwn();
            return;
        }

        if ((this._own[tab.type] ?? 0) < count) {
            console.warn('[BlindBox] 次数不足'); // TODO: 换成项目里的提示
            return;
        }

        if (!this.popup) {
            console.warn('[BlindBox] 请配置结果弹窗');
            return;
        }

        // 请求期间可能切换页签，这里固定住类型
        const { type, costIcon } = tab;
        this._drawing = true;
        try {
            const result = await this._draw(type, count);
            if (result && isValid(this, true)) {
                this._openPopup(type, count, result, costIcon);
            }
        } catch (err) {
            console.error('[BlindBox] 抽取失败', err);
        } finally {
            this._drawing = false;
        }
    }

    /** 首次抽取和弹窗“再拆”共用，保证页面次数同步 */
    private async _draw(type: BlindBoxType, count: DrawCount): Promise<BlindBoxResult | null> {
        const result = await drawBlindBox(type, count);
        if (result && this._own && isValid(this, true)) {
            this._own[type] = result.own;
            this._refreshCost();
        }
        return result;
    }

    private _openPopup(type: BlindBoxType, count: DrawCount, result: BlindBoxResult, costIcon: SpriteFrame | null) {
        this.popup?.open({
            ...result,
            type,
            count,
            costIcon: costIcon ?? undefined,
            onAgain: (t, c) => this._draw(t, c),
        });
    }

    private _buildTabs() {
        const { tabs, itemTemplate } = this;
        if (!tabs || !itemTemplate) {
            console.warn('[BlindBox] 请配置 tabs 容器和 tabs-item 模板');
            return;
        }

        // 模板只用来克隆，不参与布局
        itemTemplate.removeFromParent();

        this.tabList.forEach((data, i) => {
            const item = instantiate(itemTemplate);
            item.name = `tabs-item-${i}`;
            item.active = true;

            const label = item.getChildByName('Label')?.getComponent(Label);
            if (label) label.string = data.title;

            // 节点销毁时监听会自动移除
            item.on(Node.EventType.TOUCH_END, () => this.selectTab(i), this);

            tabs.addChild(item);
            this._items.push(item);
        });
    }

    /** 切换页签，也可以在其他脚本里调用 */
    selectTab(index: number) {
        if (index < 0 || index >= this._items.length || index === this._index) return;
        this._index = index;

        this._items.forEach((item, i) => this._refreshItem(item, this.tabList[i], i === index));
        this._refreshCost();

        this.node.emit(BlindBox.TAB_CHANGED, index);
    }

    private _refreshItem(item: Node, data: BlindBoxTab, selected: boolean) {
        const bg = item.getChildByName('bg')?.getComponent(Sprite);
        this._setFrame(bg, selected ? this.tabBgSelected : this.tabBg);

        const icon = item.getChildByName('icon')?.getComponent(Sprite);
        this._setFrame(icon, selected ? data.iconSelected ?? data.icon : data.icon);

        const label = item.getChildByName('Label')?.getComponent(Label);
        if (label) {
            label.enableOutline = true;
            label.outlineColor = selected ? this.outlineColorSelected : this.outlineColor;
        }
    }

    /** 没配置图片时保留原来的图 */
    private _setFrame(sprite: Sprite | null | undefined, frame: SpriteFrame | null) {
        if (sprite && frame) sprite.spriteFrame = frame;
    }

    onDestroy() {
        // 模板已从场景树移除，需要手动销毁
        if (this._items.length > 0) this.itemTemplate?.destroy();
    }
}
