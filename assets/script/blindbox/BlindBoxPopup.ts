import {
    _decorator, Component, Node, Prefab, instantiate, Label, Sprite, SpriteFrame,
    Button, Color, Vec3, tween, Tween, isValid, UITransform, Layout,
    RichText,
} from 'cc';
import { EquipmentItem } from '../../resources/prefab-resource/equipment/EquipmentItem';
import { PropItem } from '../../resources/prefab-resource/prop/PropItem';
import { ElveItem } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import { util } from '../../common/util/Util';

const { ccclass, property } = _decorator;

/** 盲盒类型 */
export enum BlindBoxType {
    EQUIP = 2,  // 装备
    PROP = 3,   // 道具
    SPIRIT = 1, // 精灵
    HERO = 4,   // 英雄
}

/** 抽取次数 */
export type DrawCount = 1 | 10;

/** 直接取各 item 脚本 setData 的参数类型 */
type EquipItemData = Parameters<EquipmentItem['setData']>[0];
type PropItemData = Parameters<PropItem['setData']>[0];
type SpiritItemData = Parameters<ElveItem['setData']>[0];

/** 一个奖励卡片 */
export interface BlindBoxRewardView {
    /** null 表示没有对应的卡片预制体，只显示名称 */
    type: BlindBoxType | null;
    name: string;
    /** 装备 / 道具图标；精灵图标在 data 里 */
    icon?: SpriteFrame;
    data: EquipItemData | PropItemData | SpiritItemData | null;
}

/** 一次抽取的结果 */
export interface BlindBoxResult {
    items: BlindBoxRewardView[];
    /** 开盒后剩余的盲盒数量 */
    own: number | string;
}

export interface BlindBoxOptions {
    /** 当前持有的盲盒数量 */
    own: number | string;
    /** 拆盒前的背景图，不传则用场景里的图；出结果后换回场景里的图 */
    background?: SpriteFrame | null;
    /** 消耗图标，不传则保留场景里的图 */
    costIcon?: SpriteFrame | null;
    /** 传了就直接显示结果，用于补看上次的开盒结果 */
    result?: BlindBoxResult;
    /** 点击“拆1次 / 拆10次”时调用，返回 null 表示没有拿到结果 */
    onOpen: (count: DrawCount) => Promise<BlindBoxResult | null>;
}

/** 每行最多卡片数 */
const MAX_COLUMNS = 4;

/** 每行放几张：10 张按设计稿 3-4-3，其余每行最多 4 张 */
export function rewardRows(total: number): number[] {
    if (total === 10) return [3, 4, 3];
    const rows: number[] = [];
    for (let left = total; left > 0; left -= MAX_COLUMNS) rows.push(Math.min(left, MAX_COLUMNS));
    return rows;
}

/** 拆盒弹窗：先选择拆1次或拆10次，拿到结果后在同一个弹窗里展示奖励，可以继续拆 */
@ccclass('BlindBoxPopup')
export class BlindBoxPopup extends Component {
    @property({ type: Prefab, tooltip: '装备 item（根节点挂 EquipmentItem）' })
    equipItemPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '道具 item（根节点挂 PropItem）' })
    propItemPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '精灵 item（根节点挂 ElveItem）' })
    spiritItemPrefab: Prefab | null = null;

    @property({ type: Node, tooltip: 'wrap' })
    wrap: Node = null!;

    @property({ tooltip: '卡片左右间距' })
    itemGap = 24;

    @property({ tooltip: '卡片上下间距（给名称留空）' })
    rowGap = 50;

    @property({ type: Button, displayName: '关闭按钮', tooltip: 'close-btn' })
    closeBtn: Button | null = null;

    @property({ type: Button, displayName: '拆1次按钮', tooltip: 'footer/btns/chai-1-btn' })
    openOneBtn: Button | null = null;

    @property({ type: Button, displayName: '拆10次按钮', tooltip: 'footer/btns/chai-10-btn' })
    openTenBtn: Button | null = null;

    @property({ type: RichText, displayName: '拆1次-消耗数量', tooltip: 'chai-1-btn/consume/num' })
    costOneNum: RichText | null = null;

    @property({ type: RichText, displayName: '拆10次-消耗数量', tooltip: 'chai-10-btn/consume/num' })
    costTenNum: RichText | null = null;

    @property({ type: Sprite, displayName: '拆1次-消耗图标', tooltip: 'chai-1-btn/consume/icon' })
    costOneIcon: Sprite | null = null;

    @property({ type: Sprite, displayName: '拆10次-消耗图标', tooltip: 'chai-10-btn/consume/icon' })
    costTenIcon: Sprite | null = null;

    @property({ type: Sprite, displayName: '背景', tooltip: '不配置则用根节点上的 Sprite' })
    bgSprite: Sprite | null = null;

    private _options: BlindBoxOptions | null = null;
    private _own = '0';
    private _busy = false;
    /** 用于丢弃弹窗重新打开前发出的旧请求 */
    private _session = 0;
    /** 场景里配置的背景图，展示结果时使用 */
    private _defaultBg: SpriteFrame | null = null;
    private _defaultCostIcon: SpriteFrame | null = null;
    /** 卡片区域中心（wrap 本地坐标），首次渲染时计算 */
    private _center: Vec3 | null = null;

    onLoad() {
        this._bindNodes();
        this._defaultBg = this.bgSprite?.spriteFrame ?? null;
        this._defaultCostIcon = (this.costTenIcon ?? this.costOneIcon)?.spriteFrame ?? null;
        this.closeBtn?.node.on(Button.EventType.CLICK, this.onClickClose, this);
        this.openOneBtn?.node.on(Button.EventType.CLICK, () => this.onClickOpen(1), this);
        this.openTenBtn?.node.on(Button.EventType.CLICK, () => this.onClickOpen(10), this);
    }

    /** 没拖引用的节点按路径查找 */
    private _bindNodes() {
        const btns = 'footer/btns';
        const get = <T extends Component>(path: string, type: new (...args: any[]) => T): T | null =>
            this.node.getChildByPath(path)?.getComponent(type) ?? null;

        this.closeBtn = this.closeBtn || get('close-btn', Button);
        this.openOneBtn = this.openOneBtn || get(`${btns}/chai-1-btn`, Button);
        this.openTenBtn = this.openTenBtn || get(`${btns}/chai-10-btn`, Button);
        this.costOneNum = this.costOneNum || get(`${btns}/chai-1-btn/consume/num`, RichText);
        this.costTenNum = this.costTenNum || get(`${btns}/chai-10-btn/consume/num`, RichText);
        this.costOneIcon = this.costOneIcon || get(`${btns}/chai-1-btn/consume/icon`, Sprite);
        this.costTenIcon = this.costTenIcon || get(`${btns}/chai-10-btn/consume/icon`, Sprite);
        this.bgSprite = this.bgSprite || this.getComponent(Sprite);
    }

    /** 打开弹窗。调用前请先把节点添加到场景中 */
    open(options: BlindBoxOptions) {
        this.node.active = true;
        this._session++;
        this._options = options;
        this._busy = false;
        const costIcon = options.costIcon ?? this._defaultCostIcon;
        this._setFrame(this.costOneIcon, costIcon);
        this._setFrame(this.costTenIcon, costIcon);

        if (options.result) {
            this.render(options.result);
            return;
        }
        this.clearItems();
        this._setFrame(this.bgSprite, options.background ?? this._defaultBg);
        this._own = String(options.own);
        this.refreshButtons();
    }

    close() {
        this._session++;
        this._options = null;
        // 弹窗挂在场景里，只隐藏不销毁，下次复用
        this.node.active = false;
    }

    /** 开盒过程中不允许玩家关闭 */
    private onClickClose() {
        if (!this._busy) this.close();
    }

    private render(result: BlindBoxResult) {
        this._own = String(result.own);
        this._setFrame(this.bgSprite, this._defaultBg);
        this.refreshButtons();
        this.renderItems(result.items);
    }

    /** 刷新消耗数量；数量不足或正在开盒时按钮不可点 */
    private refreshButtons() {
        this.refreshButton(this.openOneBtn, this.costOneNum, 1);
        this.refreshButton(this.openTenBtn, this.costTenNum, 10);
        if (this.closeBtn) this.closeBtn.interactable = !this._busy;
    }

    private refreshButton(btn: Button | null, costNum: RichText | null, count: DrawCount) {
        const enough = this.hasEnough(this._own, count);
        if (btn) btn.interactable = enough && !this._busy;
        if (costNum) costNum.string = `<color=${enough ? '#00ff00' : '#ff5050'}>${this._own}</color>/${count}`;
    }

    private _setFrame(sprite: Sprite | null, frame: SpriteFrame | null | undefined) {
        if (!sprite || !frame) return;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame;
    }

    private hasEnough(owned: string, count: number): boolean {
        const normalized = owned.replace(/^0+(?=\d)/, '');
        const required = String(count);
        return normalized.length > required.length
            || (normalized.length === required.length && normalized >= required);
    }

    private getItemPrefab(type: BlindBoxType | null): Prefab | null {
        switch (type) {
            case BlindBoxType.EQUIP: return this.equipItemPrefab;
            case BlindBoxType.PROP: return this.propItemPrefab;
            case BlindBoxType.SPIRIT: return this.spiritItemPrefab;
            default: return null;
        }
    }

    // ================= 奖励卡片 =================

    private renderItems(items: BlindBoxRewardView[]) {
        this.clearItems();
        // 位置由脚本按设计稿居中排列，不使用 wrap 上的 Layout
        const layout = this.wrap.getComponent(Layout);
        if (layout) layout.enabled = false;

        const nodes = items.map(item => this.createItem(item));
        const positions = this.layoutItems(nodes);

        nodes.forEach((node, index) => {
            node.setPosition(positions[index]);
            // 依次弹出
            const scale = node.scale.clone();
            node.setScale(Vec3.ZERO);
            tween(node)
                .delay(index * 0.06)
                .to(0.25, { scale }, { easing: 'backOut' })
                .start();
        });
    }

    private createItem(item: BlindBoxRewardView): Node {
        const prefab = this.getItemPrefab(item.type);
        if (!prefab || !item.data) {
            if (item.data) console.error(`[BlindBoxPopup] 类型 ${item.type} 没有配置 item 预制体，只能显示名称`);
            return this.createTextItem(item.name);
        }

        const node = instantiate(prefab);
        this.wrap.addChild(node);
        switch (item.type) {
            case BlindBoxType.EQUIP: {
                const comp = node.getComponent(EquipmentItem);
                comp?.setData(item.data as EquipItemData);
                this.addNameLabel(node, item.name);
                break;
            }
            case BlindBoxType.PROP: {
                const comp = node.getComponent(PropItem);
                comp?.setData(item.data as PropItemData);
                if (comp?.icon && item.icon) comp.icon.spriteFrame = item.icon;
                this.addNameLabel(node, item.name);
                break;
            }
            case BlindBoxType.SPIRIT:
                // 精灵卡片自带名称
                node.getComponent(ElveItem)?.setData(item.data as SpiritItemData);
                break;
        }
        return node;
    }

    /** 没有卡片可用时的兜底，保证玩家至少看到奖励名称 */
    private createTextItem(text: string): Node {
        const node = this.createLabelNode('reward-text', text, 160);
        this.wrap.addChild(node);
        return node;
    }

    /** 装备 / 道具卡片没有名称，在卡片下方补一行 */
    private addNameLabel(card: Node, name: string) {
        const height = card.getComponent(UITransform)?.contentSize.height ?? 0;
        const node = this.createLabelNode('reward-name', name, 200);
        card.addChild(node);
        node.setPosition(0, -height / 2 - 20, 0);
    }

    private createLabelNode(name: string, text: string, width: number): Node {
        const node = new Node(name);
        node.layer = this.wrap.layer;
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

    /** 计算每张卡片的位置；卡片过大时统一缩小，保证一行放得下 4 张 */
    private layoutItems(nodes: Node[]): Vec3[] {
        if (nodes.length === 0) return [];
        const center = this.getCenter();
        const available = (this.node.getComponent(UITransform)?.contentSize.width || 750) * 0.92;
        const maxWidth = (available - this.itemGap * (MAX_COLUMNS - 1)) / MAX_COLUMNS;

        let width = 0;
        let height = 0;
        for (const node of nodes) {
            const size = node.getComponent(UITransform)?.contentSize;
            const w = (size?.width || 150) * node.scale.x;
            const h = (size?.height || 180) * node.scale.y;
            const ratio = Math.min(1, maxWidth / w);
            node.setScale(node.scale.x * ratio, node.scale.y * ratio, node.scale.z);
            width = Math.max(width, w * ratio);
            height = Math.max(height, h * ratio);
        }

        const rows = rewardRows(nodes.length);
        const stepX = width + this.itemGap;
        const stepY = height + this.rowGap;
        const positions: Vec3[] = [];
        rows.forEach((columns, row) => {
            const y = center.y + ((rows.length - 1) / 2 - row) * stepY;
            for (let column = 0; column < columns; column++) {
                positions.push(new Vec3(center.x + (column - (columns - 1) / 2) * stepX, y, 0));
            }
        });
        return positions;
    }

    /** 水平方向以整个弹窗为准，垂直方向以 wrap 为准 */
    private getCenter(): Vec3 {
        if (this._center) return this._center;
        const wrapUi = this.wrap.getComponent(UITransform);
        const popupUi = this.node.getComponent(UITransform);
        const y = wrapUi ? (0.5 - wrapUi.anchorPoint.y) * wrapUi.contentSize.height : 0;
        let x = wrapUi ? (0.5 - wrapUi.anchorPoint.x) * wrapUi.contentSize.width : 0;
        if (wrapUi && popupUi) {
            const world = popupUi.convertToWorldSpaceAR(
                new Vec3((0.5 - popupUi.anchorPoint.x) * popupUi.contentSize.width, 0, 0));
            x = wrapUi.convertToNodeSpaceAR(world).x;
        }
        return this._center = new Vec3(x, y, 0);
    }

    private clearItems() {
        const oldItems = [...this.wrap.children];
        this.wrap.removeAllChildren();
        oldItems.forEach(child => {
            Tween.stopAllByTarget(child);
            child.destroy();
        });
    }

    private async onClickOpen(count: DrawCount) {
        const options = this._options;
        if (this._busy || !options || !this.hasEnough(this._own, count)) return;

        const session = this._session;
        this._busy = true;
        this.refreshButtons();

        try {
            const result = await options.onOpen(count);
            if (result && session === this._session && isValid(this.node)) {
                this.render(result);
            }
        } catch (err) {
            console.error('[BlindBoxPopup] 开盒失败', err);
            const message = err instanceof Error ? err.message : String(err);
            if (isValid(this.node)) util.message.showUpMessage(this.node, `开盒失败：${message}`);
        } finally {
            if (session === this._session && isValid(this.node)) {
                this._busy = false;
                this.refreshButtons();
            }
        }
    }
}
