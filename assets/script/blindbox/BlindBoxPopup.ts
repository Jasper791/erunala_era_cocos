import {
    _decorator, Component, Node, Prefab, instantiate, Label, Sprite, SpriteFrame,
    Button, Color, Vec3, tween, Tween, isValid, UITransform,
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
type EquipItemData = Parameters<PropItem['setData']>[0];
type PropItemData = Parameters<PropItem['setData']>[0];
type SpiritItemData = Parameters<ElveItem['setData']>[0];

export type BlindBoxItemData = EquipItemData | PropItemData | SpiritItemData;

/** 一次抽取的结果 */
export interface BlindBoxResult {
    items: BlindBoxItemData[];
    /** 开盒后剩余的盲盒数量 */
    own: number | string;
    /** 链上开盒结果的展示文本 */
    displayItems?: string[];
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

@ccclass('BlindBoxPopup')
export class BlindBoxPopup extends Component {
    @property({ type: Prefab, tooltip: '装备 item' })
    equipItemPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '道具 item' })
    propItemPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '精灵 item' })
    spiritItemPrefab: Prefab | null = null;

    @property({ type: Node, tooltip: 'wrap' })
    wrap: Node = null!;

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
        if (result.displayItems) this.renderDisplayItems(result.displayItems);
        else this.renderItems(result.items);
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

    private getItemPrefab(type: BlindBoxType): Prefab | null {
        switch (type) {
            case BlindBoxType.EQUIP: return this.equipItemPrefab;
            case BlindBoxType.PROP: return this.propItemPrefab;
            case BlindBoxType.SPIRIT: return this.spiritItemPrefab;
            default: return null;
        }
    }

    private renderItems(items: BlindBoxItemData[]) {
        this.clearItems();

        const type = this._options!.type;
        const prefab = this.getItemPrefab(type);
        if (!prefab) {
            console.error(`[BlindBoxPopup] 类型 ${type} 没有配置 item 预制体`);
            return;
        }

        items.slice(0, this.count).forEach((data, index) => {
            const item = instantiate(prefab);
            this.wrap.addChild(item);

            this.setItemData(type, item, data);

            // 依次弹出
            const scale = item.scale.clone();
            item.setScale(Vec3.ZERO);
            tween(item)
                .delay(index * 0.06)
                .to(0.25, { scale }, { easing: 'backOut' })
                .start();
        });
    }

    private renderDisplayItems(items: string[]) {
        this.clearItems();
        const width = this.wrap.getComponent(UITransform)?.contentSize.width || 560;
        items.forEach((text, index) => {
            const node = new Node(`reward-${index}`);
            node.layer = this.wrap.layer;
            node.addComponent(UITransform).setContentSize(width, 48);
            const label = node.addComponent(Label);
            label.string = text;
            label.fontSize = 24;
            label.lineHeight = 32;
            label.color = Color.WHITE;
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            this.wrap.addChild(node);
        });
    }

    private clearItems() {
        const oldItems = [...this.wrap.children];
        this.wrap.removeAllChildren();
        oldItems.forEach(child => {
            Tween.stopAllByTarget(child);
            child.destroy();
        });
    }

    private setItemData(type: BlindBoxType, item: Node, data: BlindBoxItemData) {
        switch (type) {
            case BlindBoxType.EQUIP:
                item.getComponent(EquipmentItem)?.setData(data as EquipItemData);
                break;
            case BlindBoxType.PROP:
                item.getComponent(PropItem)?.setData(data as PropItemData);
                break;
            case BlindBoxType.SPIRIT:
                item.getComponent(ElveItem)?.setData(data as SpiritItemData);
                break;
        }
    }

    private async onClickAgain() {
        const options = this._options;
        if (this._busy || !options?.onAgain) return;

        if (!this.hasEnough(this._own, this.totalCost)) {
            console.warn('[BlindBoxPopup] 消耗品不足'); // TODO: 换成项目里的提示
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
            util.message.showUpMessage(this.node, `开盒失败：${message}`);
        } finally {
            if (session === this._session && isValid(this.node)) {
                this._busy = false;
                this.refreshCost();
                this.confirmBtn.interactable = true;
            }
        }
    }
}
