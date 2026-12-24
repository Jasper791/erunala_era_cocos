import {
    _decorator, BlockInputEvents, Button, Color, Component, Enum, instantiate, Label, Layout, Node, Prefab, RichText,
    Sprite, SpriteFrame, tween, Tween, UIOpacity, UITransform, Vec3, Widget,
} from 'cc';
import { util } from '../../../../common/util/Util';
import { BlindBoxType, costText } from '../../../../script/blindbox/BlindBoxTypes';
import type {
    BlindBoxResult, BlindBoxRewardView, DrawCount, EquipItemData, PropItemData, SpiritItemData,
} from '../../../../script/blindbox/BlindBoxTypes';
import { compareUint } from '../../../../script/common/utils/number';
import { ElvesDetailScene } from '../../../../script/elves/ElvesDetailScene';
import { ElveItem } from '../../elves/elves-item/ElveItem';
import { EquipmentItem } from '../../equipment/EquipmentItem';
import { PropItem } from '../../prop/PropItem';
import { BlindBoxResultDetail } from '../box-result-detail/BlindBoxResultDetail';
const { ccclass, property } = _decorator;

export interface BlindBoxResultOptions {
    result: BlindBoxResult;
    /** 本次拆了几个，“再拆N次”沿用这个次数 */
    count: DrawCount;
    /** 盲盒类型，决定消耗图标；与盲盒首页的页签类型一致 */
    type: BlindBoxType;
    /** 面板上没配该类型的图标时使用（首页页签的消耗品图标） */
    costIcon?: SpriteFrame | null;
    /** 点击“再拆N次”，页面已先关闭 */
    onAgain: (count: DrawCount) => void;
}

/** 盲盒类型 -> 消耗图标 */
@ccclass('BlindBoxCostStyle')
export class BlindBoxCostStyle {
    @property({ type: Enum(BlindBoxType), tooltip: '盲盒类型：SPIRIT 精灵 / EQUIP 装备 / PROP 道具 / HERO 英雄' })
    type: BlindBoxType = BlindBoxType.SPIRIT;

    @property({ type: SpriteFrame, tooltip: '消耗图标 (consume/icon)' })
    icon: SpriteFrame | null = null;
}

function makeCostStyle(type: BlindBoxType): BlindBoxCostStyle {
    const style = new BlindBoxCostStyle();
    style.type = type;
    return style;
}

/** 每行最多卡片数 */
const MAX_COLUMNS = 4;

/** 每行放几张：10 张按设计稿 3-4-3，其余每行最多 4 张 */
function rewardRows(total: number): number[] {
    if (total === 10) return [3, 4, 3];
    const rows: number[] = [];
    for (let left = total; left > 0; left -= MAX_COLUMNS) rows.push(Math.min(left, MAX_COLUMNS));
    return rows;
}

/**
 * 开盒结果页（恭喜获得），挂在 blinde-box-result.prefab 根节点。
 * 属性都可以不拖：节点按路径查找，三种卡片预制体自动加载。
 */
@ccclass('BlindBoxResultPage')
export class BlindBoxResultPage extends Component {
    @property({ type: Prefab, tooltip: '装备卡片 EquipmentItem，不填自动加载' })
    equipItemPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '道具卡片 PropItem，不填自动加载' })
    propItemPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '精灵卡片 ElveItem，不填自动加载' })
    spiritItemPrefab: Prefab | null = null;

    @property({ type: Node, tooltip: 'wrap，奖励卡片容器' })
    wrap: Node | null = null;

    @property({ type: Button, tooltip: 'btns/chai-again-btn，再拆N次' })
    againBtn: Button | null = null;

    @property({ type: Label, tooltip: 'btns/chai-again-btn/Label，按钮文字' })
    againLabel: Label | null = null;

    @property({ type: Sprite, tooltip: 'btns/chai-again-btn/consume/icon，消耗图标' })
    costIcon: Sprite | null = null;

    @property({ type: [BlindBoxCostStyle], tooltip: '盲盒类型 -> 消耗图标；没配的用盲盒首页对应页签的消耗品图标' })
    costStyles: BlindBoxCostStyle[] = [
        makeCostStyle(BlindBoxType.SPIRIT),
        makeCostStyle(BlindBoxType.EQUIP),
        makeCostStyle(BlindBoxType.PROP),
    ];

    @property({ type: RichText, tooltip: 'btns/chai-again-btn/consume/num，消耗数量' })
    costNum: RichText | null = null;

    @property({ type: Button, tooltip: 'btns/close-btn，确定' })
    confirmBtn: Button | null = null;

    @property({ type: Prefab, tooltip: '精灵详情预制体 ElvesDetail，点击精灵卡片时打开' })
    elvesDetailPrefab: Prefab | null = null;

    @property({ type: ElvesDetailScene, tooltip: '（二选一）已经摆好的 ElvesDetail 节点，填了就不再实例化预制体' })
    elvesDetail: ElvesDetailScene | null = null;

    @property({ type: Prefab, tooltip: '装备 / 道具详情预制体 blinde-box-result-detail，点击装备、道具卡片时打开' })
    detailPrefab: Prefab | null = null;

    @property({ type: BlindBoxResultDetail, tooltip: '（二选一）已经摆好的 blinde-box-result-detail 节点，填了就不再实例化预制体' })
    detail: BlindBoxResultDetail | null = null;

    @property({ tooltip: '卡片左右间距' })
    itemGap = 24;

    @property({ tooltip: '卡片上下间距（给名称留空）' })
    rowGap = 50;

    private _options: BlindBoxResultOptions | null = null;
    private _defaultCostIcon: SpriteFrame | null = null;
    private _opacity: UIOpacity | null = null;
    /** 正在淡入，此时不响应按钮 */
    private _fading = false;

    get isShowing(): boolean {
        return this.node.active && !!this._options;
    }

    onLoad() {
        this._bindNodes();
        this._opacity = this.getComponent(UIOpacity) || this.addComponent(UIOpacity);
        this._defaultCostIcon = this.costIcon?.spriteFrame ?? null;
        // 避免点到下面的盲盒列表
        if (!this.getComponent(BlockInputEvents)) this.addComponent(BlockInputEvents);

        this.againBtn?.node.on(Button.EventType.CLICK, this._onClickAgain, this);
        this.confirmBtn?.node.on(Button.EventType.CLICK, this._onClickConfirm, this);
        if (!this._options) this.node.active = false;
    }

    /** 没拖引用的节点按路径查找 */
    private _bindNodes() {
        const get = <T extends Component>(path: string, type: new (...args: any[]) => T): T | null =>
            this.node.getChildByPath(path)?.getComponent(type) ?? null;
        const again = 'btns/chai-again-btn';

        this.wrap = this.wrap || this.node.getChildByName('wrap');
        this.againBtn = this.againBtn || get(again, Button);
        this.againLabel = this.againLabel || get(`${again}/Label`, Label);
        this.costIcon = this.costIcon || get(`${again}/consume/icon`, Sprite);
        this.costNum = this.costNum || get(`${again}/consume/num`, RichText);
        this.confirmBtn = this.confirmBtn || get('btns/close-btn', Button);

        // 详情直接摆在结果页下面时，也不用拖引用；先隐藏，点卡片再显示
        this.elvesDetail = this.elvesDetail || this.getComponentInChildren(ElvesDetailScene);
        this.detail = this.detail || this.getComponentInChildren(BlindBoxResultDetail);
        this._hideDetails();
    }

    /** 加载卡片预制体，open 之前先调用 */
    async prepare(): Promise<void> {
        const load = (path: string) => util.resource.loadResource<Prefab>(`prefab-resource/${path}`, Prefab);
        const [equip, prop, spirit] = await Promise.all([
            this.equipItemPrefab ?? load('equipment/EquipmentItem'),
            this.propItemPrefab ?? load('prop/PropItem'),
            this.spiritItemPrefab ?? load('elves/elves-item/ElveItem'),
        ]);
        this.equipItemPrefab = equip;
        this.propItemPrefab = prop;
        this.spiritItemPrefab = spirit;
    }

    /** 显示结果，淡入完成后返回。调用前请先把节点添加到场景中 */
    async open(options: BlindBoxResultOptions): Promise<void> {
        this._options = options;
        this.node.active = true;
        this._refreshAgainBtn(options);
        this._renderItems(options.result.items);
        await this._fadeIn();
    }

    /** 关闭页面（只隐藏不销毁，下次可复用） */
    close() {
        this._options = null;
        this._hideDetails();
        this._clearItems();
        this.node.active = false;
    }

    /** 整个页面淡入 */
    private _fadeIn(): Promise<void> {
        const op = this._opacity;
        if (!op) return Promise.resolve();
        this._fading = true;
        Tween.stopAllByTarget(op);
        op.opacity = 0;
        return new Promise(resolve => {
            tween(op)
                .to(0.2, { opacity: 255 })
                .call(() => {
                    this._fading = false;
                    resolve();
                })
                .start();
        });
    }

    // ================= 按钮 =================

    /** 刷新文字和消耗；剩余数量不够再拆同样次数时，按钮不可点，数量显示红色 */
    private _refreshAgainBtn({ result, count, type, costIcon }: BlindBoxResultOptions) {
        if (this.againBtn) this.againBtn.interactable = compareUint(result.own, String(count)) >= 0;
        if (this.againLabel) this.againLabel.string = `再拆${count}次`;
        if (this.costNum) this.costNum.string = costText(result.own, count);
        if (this.costIcon) {
            this.costIcon.sizeMode = Sprite.SizeMode.CUSTOM;
            const icon = this.costStyles.find(s => s?.type === type)?.icon;
            this.costIcon.spriteFrame = icon ?? costIcon ?? this._defaultCostIcon;
        }
    }

    private _onClickConfirm() {
        if (!this._fading) this.close();
    }

    private _onClickAgain() {
        const options = this._options;
        if (!options || this._fading) return;
        this.close();
        options.onAgain(options.count);
    }

    // ================= 详情 =================

    /** 点击卡片：精灵打开精灵详情，装备和道具打开开盒详情 */
    private _onClickItem(item: BlindBoxRewardView) {
        if (this._fading || !this._options) return;
        if (item.type === BlindBoxType.SPIRIT) {
            this.elvesDetail = this._getDetail(this.elvesDetail, this.elvesDetailPrefab, ElvesDetailScene);
            // 一次开出多只时，详情里可以左右切换
            const spirits = this._options.result.items.filter(i => i.type === BlindBoxType.SPIRIT && i.elves && i.data);
            const list = spirits.map(i => ({ view: i.data as SpiritItemData, raw: i.elves! }));
            this.elvesDetail?.show(list, Math.max(0, spirits.indexOf(item)));
        } else {
            this.detail = this._getDetail(this.detail, this.detailPrefab, BlindBoxResultDetail);
            this.detail?.show(item);
        }
    }

    /** 首次点击时才用预制体创建，之后复用；每次都放到最上层 */
    private _getDetail<T extends Component>(
        placed: T | null, prefab: Prefab | null, type: new (...args: any[]) => T,
    ): T | null {
        let page = placed;
        if (!page) {
            const node = prefab ? instantiate(prefab) : null;
            page = node ? node.getComponent(type) ?? null : null;
            if (!page) {
                node?.destroy();
                console.error(`[BlindBoxResultPage] 请配置详情预制体，根节点需要挂 ${type.name}`);
                return null;
            }
            this.node.addChild(node!);
        }
        page.node.setSiblingIndex(page.node.parent!.children.length - 1);
        return page;
    }

    private _hideDetails() {
        if (this.elvesDetail) this.elvesDetail.node.active = false;
        if (this.detail) this.detail.node.active = false;
    }

    // ================= 奖励卡片 =================

    private _renderItems(items: BlindBoxRewardView[]) {
        this._clearItems();
        const wrap = this.wrap;
        if (!wrap) {
            console.error('[BlindBoxResultPage] 没有找到 wrap 节点');
            return;
        }
        // 位置由脚本居中排列，不使用 wrap 上的 Layout
        const layout = wrap.getComponent(Layout);
        if (layout) layout.enabled = false;
        // 首次打开时 Widget 可能还没适配屏幕，先对齐再取容器尺寸
        this.getComponent(Widget)?.updateAlignment();
        wrap.getComponent(Widget)?.updateAlignment();

        const nodes = items.map(item => this._createItem(item, wrap));
        this._layoutItems(nodes, wrap.getComponent(UITransform)!);
        // 依次弹出
        nodes.forEach((node, index) => {
            const scale = node.scale.clone();
            node.setScale(Vec3.ZERO);
            tween(node)
                .delay(index * 0.06)
                .to(0.25, { scale }, { easing: 'backOut' })
                .start();
        });
    }

    private _prefabOf(type: BlindBoxType | null): Prefab | null {
        switch (type) {
            case BlindBoxType.EQUIP: return this.equipItemPrefab;
            case BlindBoxType.PROP: return this.propItemPrefab;
            case BlindBoxType.SPIRIT: return this.spiritItemPrefab;
            default: return null;
        }
    }

    private _createItem(item: BlindBoxRewardView, wrap: Node): Node {
        const prefab = this._prefabOf(item.type);
        if (!prefab || !item.data) {
            if (item.data) console.error(`[BlindBoxResultPage] 类型 ${item.type} 没有卡片预制体，只能显示名称`);
            // 没有卡片可用时，保证玩家至少看到奖励名称
            const text = this._createLabel(item.name, 160);
            wrap.addChild(text);
            return text;
        }

        const node = instantiate(prefab);
        wrap.addChild(node);
        node.on(Node.EventType.TOUCH_END, () => this._onClickItem(item), this);
        switch (item.type) {
            case BlindBoxType.EQUIP:
                node.getComponent(EquipmentItem)?.setData(item.data as EquipItemData);
                this._addName(node, item.name);
                break;
            case BlindBoxType.PROP:
                node.getComponent(PropItem)?.setData(item.data as PropItemData);
                this._addName(node, item.name);
                break;
            case BlindBoxType.SPIRIT:
                // 精灵卡片自带名称
                node.getComponent(ElveItem)?.setData(item.data as SpiritItemData);
                break;
        }
        return node;
    }

    /** 装备 / 道具卡片没有名称，在卡片下方补一行 */
    private _addName(card: Node, name: string) {
        const height = card.getComponent(UITransform)?.height ?? 0;
        const node = this._createLabel(name, 170);
        card.addChild(node);
        node.setPosition(0, -height / 2 - 20, 0);
    }

    private _createLabel(text: string, width: number): Node {
        const node = new Node('reward-name');
        node.layer = this.node.layer;
        const label = node.addComponent(Label);
        label.fontSize = 24;
        label.lineHeight = 30;
        label.color = Color.WHITE;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.SHRINK;
        label.string = text;
        node.getComponent(UITransform)!.setContentSize(width, 30);
        return node;
    }

    /** 在 wrap 里居中排列；一行放不下 4 张或总高度超出时统一缩小 */
    private _layoutItems(nodes: Node[], wrap: UITransform) {
        if (nodes.length === 0) return;
        const sizes = nodes.map(node => node.getComponent(UITransform)!.contentSize);
        const width = Math.max(...sizes.map(size => size.width));
        const height = Math.max(...sizes.map(size => size.height));
        const rows = rewardRows(nodes.length);
        const columns = Math.max(...rows);
        const stepX = width + this.itemGap;
        const stepY = height + this.rowGap;
        const scale = Math.min(1,
            wrap.width / (stepX * columns - this.itemGap),
            wrap.height / (stepY * rows.length - this.rowGap));

        const centerX = (0.5 - wrap.anchorX) * wrap.width;
        const centerY = (0.5 - wrap.anchorY) * wrap.height;
        let index = 0;
        rows.forEach((count, row) => {
            const y = centerY + ((rows.length - 1) / 2 - row) * stepY * scale;
            for (let column = 0; column < count; column++) {
                const node = nodes[index++];
                node.setScale(scale, scale, 1);
                node.setPosition(centerX + (column - (count - 1) / 2) * stepX * scale, y, 0);
            }
        });
    }

    private _clearItems() {
        for (const child of [...(this.wrap?.children ?? [])]) {
            Tween.stopAllByTarget(child);
            child.removeFromParent();
            child.destroy();
        }
    }
}
