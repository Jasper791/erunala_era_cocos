import { _decorator, Component, Node, Label, Sprite, SpriteFrame, Button, BlockInputEvents, resources, assetManager, ImageAsset, Texture2D } from 'cc';
import type { MarketData } from '../market-item/MarketData';
import { NumberInput } from '../../number-input/NumberInput'; // 按 NumberInput.ts 的实际位置修改
import BlindBoxPurchase from '../../../../script/blindbox/BlindBoxPurchase';
import type { BlindBoxPurchaseItem } from '../../../../script/blindbox/BlindBoxPurchase';
import { util } from '../../../../common/util/Util';
const { ccclass, property } = _decorator;

/** 弹窗用到的展示字段。字段名如与 MarketData 不一致，请改这里和 show() */
type BuyGoods = MarketData & {
    name?: string;
    owned?: number | string;
    icon?: SpriteFrame | string | null; // SpriteFrame、远程图片 URL 或 resources 下的图片路径
};

/** 购买回调，返回 true 表示购买成功 */
export type BuyConfirm = (count: number) => Promise<boolean>;

@ccclass('BuyPop')
export class BuyPop extends Component {
    @property({ type: Node, tooltip: 'mask 节点，点击关闭' })
    mask: Node = null!;

    @property({ type: Node, tooltip: 'content 节点' })
    content: Node = null!;

    @property({ type: Sprite, tooltip: 'AvartContent/Avart' })
    avatar: Sprite = null!;

    @property({ type: Label, tooltip: 'marketName/Name' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'marketName/Num' })
    ownedLabel: Label = null!;

    @property({ type: Label, tooltip: 'Desc' })
    descLabel: Label = null!;

    @property({ type: NumberInput, tooltip: 'InputWrap' })
    numberInput: NumberInput = null!;

    @property({ type: Node, tooltip: 'minButton' })
    minButton: Node = null!;

    @property({ type: Node, tooltip: 'maxButton' })
    maxButton: Node = null!;

    @property({ type: Node, tooltip: 'buy-button' })
    buyButton: Node = null!;

    @property({ tooltip: '不限购商品单次最多购买数量' })
    unlimitedMax = 99;

    @property({ tooltip: '描述最多显示字数，超出显示省略号' })
    descMaxLength = 60;

    private _onConfirm: BuyConfirm | null = null;
    private _buying = false;
    private _iconToken = 0; // 防止异步加载的旧图标覆盖新图标

    onLoad() {
        this.mask?.on(Node.EventType.TOUCH_END, this.close, this);
        this.minButton?.on(Node.EventType.TOUCH_END, this.onMin, this);
        this.maxButton?.on(Node.EventType.TOUCH_END, this.onMax, this);
        this.buyButton?.on(Node.EventType.TOUCH_END, this.onBuy, this);

        // 避免点击卡片空白处时穿透到 mask 导致弹窗关闭
        if (this.content && !this.content.getComponent(BlockInputEvents)) {
            this.content.addComponent(BlockInputEvents);
        }
    }

    /** 打开弹窗 */
    show(goods: MarketData, onConfirm: BuyConfirm) {
        const data = goods as BuyGoods;
        this._onConfirm = onConfirm;
        this.node.active = true;
        this.setBuying(false);

        if (this.nameLabel) this.nameLabel.string = data.name ?? '';
        if (this.ownedLabel) this.ownedLabel.string = `拥有：${data.owned ?? 0}`;
        if (this.descLabel) {
            const desc = String(data.desc ?? '');
            this.descLabel.string = desc.length > this.descMaxLength
                ? desc.slice(0, this.descMaxLength) + '…'
                : desc;
        }
        this.setIcon(data.icon);

        const max = data.limit !== undefined
            ? Math.max(1, data.limit - (data.bought ?? 0))
            : this.unlimitedMax;
        this.numberInput?.setRange(1, max);
        this.numberInput?.setValue(1);
    }

    /** 绑定盲盒商城行并使用服务端预览、钱包合约购买流程 */
    showBlindBox(goods: BlindBoxPurchaseItem, onPurchased?: () => void) {
        if (this._buying) return;
        const remaining = goods.remainingStock === undefined ? undefined : Number(goods.remainingStock);
        if (remaining === 0) {
            if (this.node.parent) this.showMessage('该盲盒已售罄');
            return;
        }

        const mapped: BuyGoods = {
            id: goods.id,
            name: goods.boxName || `盲盒${goods.boxIdText}`,
            desc: goods.description || '',
            icon: goods.boxImage || null,
            owned: goods.myCount ?? 0,
            limit: remaining !== undefined && Number.isSafeInteger(remaining) && remaining > 0
                ? Math.min(remaining, this.unlimitedMax)
                : undefined,
            bought: 0,
        };
        this.show(mapped, async (count) => {
            const purchased = await BlindBoxPurchase.purchase(goods, count, this.node.parent || this.node);
            if (purchased) {
                this.close();
                onPurchased?.();
            }
            return purchased;
        });
    }

    /** 关闭弹窗（购买请求进行中不允许关闭） */
    close() {
        if (this._buying) return;
        this._onConfirm = null;
        this.node.active = false;
    }

    private setIcon(icon?: SpriteFrame | string | null) {
        const token = ++this._iconToken;
        if (!this.avatar) return;
        this.avatar.spriteFrame = icon instanceof SpriteFrame ? icon : null;
        if (typeof icon !== 'string' || !icon) return;

        if (/^https?:\/\//i.test(icon)) {
            assetManager.loadRemote<ImageAsset>(icon, (err, image) => {
                if (err) {
                    console.warn(`[BuyPop] 图标加载失败: ${icon}`, err);
                    return;
                }
                if (token !== this._iconToken || !this.avatar?.isValid) return;
                const texture = new Texture2D();
                texture.image = image;
                const frame = new SpriteFrame();
                frame.texture = texture;
                this.avatar.spriteFrame = frame;
            });
            return;
        }

        resources.load(`${icon}/spriteFrame`, SpriteFrame, (err, frame) => {
            if (err) {
                console.warn(`[BuyPop] 图标加载失败: ${icon}`, err);
                return;
            }
            if (token === this._iconToken && this.avatar?.isValid) {
                this.avatar.spriteFrame = frame;
            }
        });
    }

    private onMin() {
        if (!this._buying) this.numberInput?.setMin();
    }

    private onMax() {
        if (!this._buying) this.numberInput?.setMax();
    }

    private async onBuy() {
        if (this._buying || !this._onConfirm) return;
        const count = this.numberInput ? this.numberInput.commitInput() : 1;

        this.setBuying(true);
        let ok = false;
        try {
            ok = await this._onConfirm(count);
        } catch (err) {
            console.warn('[BuyPop] 购买失败', err);
            if (this.node.parent) {
                const message = err instanceof Error ? err.message : String(err);
                this.showMessage(`购买失败：${message}`);
            }
        }
        if (!this.isValid) return;

        this.setBuying(false);
        if (ok) this.close(); // 失败时保留弹窗，方便重试
    }

    private setBuying(buying: boolean) {
        this._buying = buying;
        const btn = this.buyButton?.getComponent(Button);
        if (btn) btn.interactable = !buying;
    }

    private showMessage(message: string) {
        if (this.node.parent) {
            util.message.showUpMessage(this.node.parent, message);
        }
    }
}
