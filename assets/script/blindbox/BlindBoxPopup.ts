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

export interface BlindBoxOptions extends BlindBoxResult {
    type: BlindBoxType;
    /** 默认 1 次 */
    count?: DrawCount;
    /** 单次消耗数量,默认 1 */
    costPerDraw?: number;
    costIcon?: SpriteFrame;
    /** 点击“再拆”时调用,返回 null 表示抽取失败 */
    onAgain?: (type: BlindBoxType, count: DrawCount) => Promise<BlindBoxResult | null>;
    onClose?: () => void;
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

    @property({ type: Button, tooltip: 'footer/btns/again-btn' })
    againBtn: Button = null!;

    @property({ type: Button, tooltip: 'footer/btns/confirm-btn' })
    confirmBtn: Button = null!;

    @property({ type: Label, tooltip: 'again-btn/Label' })
    againLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'again-btn/consume/icon' })
    costIcon: Sprite = null!;

    @property({ type: RichText, tooltip: 'again-btn/consume/num' })
    costNum: RichText = null!;

    private _options: BlindBoxOptions | null = null;
    private _own = '0';
    private _busy = false;
    /** 用于丢弃弹窗重新打开前发出的旧请求 */
    private _session = 0;
    /** 卡片区域中心（wrap 本地坐标），首次渲染时计算 */
    private _center: Vec3 | null = null;

    private get count(): DrawCount {
        return this._options?.count ?? 1;
    }

    private get totalCost(): number {
        return (this._options?.costPerDraw ?? 1) * this.count;
    }

    onLoad() {
        this.againBtn?.node.on(Button.EventType.CLICK, this.onClickAgain, this);
        this.confirmBtn?.node.on(Button.EventType.CLICK, this.close, this);
    }

    /** 打开弹窗。调用前请先把节点添加到场景中 */
    open(options: BlindBoxOptions) {
        this.node.active = true;
        this._session++;
        this._options = options;
        this._busy = false;
        this.againBtn.interactable = true;
        this.confirmBtn.interactable = true;

        if (options.costIcon) {
            this.costIcon.sizeMode = Sprite.SizeMode.CUSTOM;
            this.costIcon.spriteFrame = options.costIcon;
        }
        this.againLabel.string = `再拆${this.count}次`;

        this.render(options);
    }

    close() {
        const onClose = this._options?.onClose;
        this._session++;
        this._options = null;
        // 弹窗挂在场景里，只隐藏不销毁，下次复用
        this.node.active = false;
        onClose?.();
    }

    private render(result: BlindBoxResult) {
        this._own = String(result.own);
        this.refreshCost();
        this.renderItems(result.items);
    }

    private refreshCost() {
        const enough = this.hasEnough(this._own, this.totalCost);
        this.againBtn.interactable = enough && !this._busy;
        this.costNum.string = `${this._own}/${this.totalCost}`;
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

    private async onClickAgain() {
        const options = this._options;
        if (this._busy || !options?.onAgain) return;

        if (!this.hasEnough(this._own, this.totalCost)) {
            util.message.showUpMessage(this.node, '盲盒数量不足');
            return;
        }

        const session = this._session;
        this._busy = true;
        this.againBtn.interactable = false;
        this.confirmBtn.interactable = false;

        try {
            const result = await options.onAgain(options.type, this.count);
            if (result && session === this._session && isValid(this.node)) {
                this.render(result);
            }
        } catch (err) {
            console.error('[BlindBoxPopup] 抽取失败', err);
            const message = err instanceof Error ? err.message : String(err);
            if (isValid(this.node)) util.message.showUpMessage(this.node, `开盒失败：${message}`);
        } finally {
            if (session === this._session && isValid(this.node)) {
                this._busy = false;
                this.refreshCost();
                this.confirmBtn.interactable = true;
            }
        }
    }
}
