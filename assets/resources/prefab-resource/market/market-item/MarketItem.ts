import { _decorator, Node, Label, RichText, Sprite, SpriteFrame, ImageAsset, EventTouch, assetManager, resources } from 'cc';
import { BaseListItem } from '../../popup-summary/list-pupop/BaseListItem';
import type { MarketData } from './MarketData';
const { ccclass, property } = _decorator;

@ccclass('MarketItem')
export class MarketItem extends BaseListItem<MarketData> {
    @property({ type: Label, tooltip: '商品名称 (name)' })
    nameLabel: Label = null!;

    @property({ type: RichText, tooltip: '商品描述 (desc)' })
    descLabel: RichText = null!;

    @property({ type: Label, tooltip: '价格文本 (price 下的 Label)' })
    priceLabel: Label = null!;

    @property({ type: Sprite, tooltip: '货币图标 (price 下的 Sprite)，可不绑' })
    currencyIcon: Sprite = null!;

    @property({ type: Sprite, tooltip: '商品图标 (Sprite)' })
    goodsIcon: Sprite = null!;

    @property({ type: Label, tooltip: '商品数量 (num)' })
    numLabel: Label = null!;

    @property({ type: Node, tooltip: '折扣标签 (discount)' })
    discountTag: Node = null!;

    @property({ type: Label, tooltip: '折扣文本 (discount 下的 Label)' })
    discountLabel: Label = null!;

    @property({ type: Node, tooltip: '已售罄遮罩 (sold-out)' })
    soldOutTag: Node = null!;

    private _soldOut = false;
    private _iconVersion = 0;    // 用于丢弃过期的异步加载结果
    private _iconPath = '';      // 当前显示或正在加载的图片，相同时不重复加载
    private _defaultIcon: SpriteFrame | null | undefined;   // 预制体上的默认图，undefined 表示还没记录
    // 基类已有 private _onClick，这里换名避免冲突
    private _clickCb: ((item: MarketItem) => void) | null = null;

    get soldOut() { return this._soldOut; }
    get data() { return this._data; }

    onLoad() {
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.refreshSoldOut();
    }

    onDestroy() {
        this.node.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    /** BaseListItem 要求实现：ListPopup 调用 init() 时会走到这里 */
    updateContent(data: MarketData, _index: number) {
        if (!data) return;
        this.setData(data);
    }

    /** 设置数据并刷新显示（未传的字段回落到默认值，方便列表复用 item） */
    setData(data: MarketData) {
        this._data = data;

        if (this.nameLabel) {
            this.nameLabel.string = data.name ?? '';
        }
        if (this.descLabel) {
            this.descLabel.string = data.desc ?? '';
        }
        if (data.icon !== undefined) {
            this.setIcon(data.icon);
        }
        if (data.currencyIcon !== undefined && this.currencyIcon) {
            this.currencyIcon.spriteFrame = data.currencyIcon;
        }
        this.setNum(data.num);
        this.setPrice(data.price ?? 0);
        this.setDiscount(data.discount);
        this.setSoldOut(data.soldOut ?? false);
    }

    /** 设置商品图标：支持远程 URL、resources 下路径、SpriteFrame；为空、加载中或加载失败时显示预制体默认图 */
    setIcon(icon: string | SpriteFrame | null) {
        const sprite = this.goodsIcon;
        if (!sprite) return;
        if (this._defaultIcon === undefined) this._defaultIcon = sprite.spriteFrame;

        // 列表会用同样的数据反复刷新，图片没变就不重新加载，避免闪烁
        const path = typeof icon === 'string' ? icon : '';
        if (path && path === this._iconPath) return;
        this._iconPath = path;
        const version = ++this._iconVersion;

        // 固定使用节点尺寸，避免图片原始大小撑开布局
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;

        // 先换成默认图，避免显示上一个商品的图
        sprite.spriteFrame = icon instanceof SpriteFrame ? icon : this._defaultIcon;
        if (typeof icon !== 'string' || !icon) return;

        const apply = (frame: SpriteFrame) => {
            // item 已销毁，或期间又设置了别的图标，则丢弃
            if (version !== this._iconVersion || !sprite.isValid) return;
            sprite.spriteFrame = frame;
        };

        if (/^https?:\/\//i.test(icon)) {
            // URL 不带图片后缀时，需要指定 ext
            const hasExt = /\.(png|jpe?g|webp)(\?.*)?$/i.test(icon);
            const options = hasExt ? {} : { ext: '.png' };
            assetManager.loadRemote<ImageAsset>(icon, options, (err, image) => {
                if (err) {
                    console.warn(`[MarketItem] 图标加载失败: ${icon}`, err);
                    if (version === this._iconVersion) this._iconPath = '';   // 下次刷新时重试
                    return;
                }
                apply(SpriteFrame.createWithImage(image));
            });
        } else {
            resources.load(`${icon}/spriteFrame`, SpriteFrame, (err, frame) => {
                if (err) {
                    console.warn(`[MarketItem] 图标加载失败: ${icon}`, err);
                    if (version === this._iconVersion) this._iconPath = '';   // 下次刷新时重试
                    return;
                }
                apply(frame);
            });
        }
    }

    /** 设置数量：不传则隐藏 */
    setNum(num?: number | string) {
        if (!this.numLabel) return;
        this.numLabel.node.active = num !== undefined;
        this.numLabel.string = num !== undefined ? `x${num}` : '';
    }

    /** 设置价格 */
    setPrice(price: number | string) {
        if (this.priceLabel) {
            this.priceLabel.string = `${price}`;
        }
    }

    /** 设置折扣：有效值为 0 ~ 10 之间（不含），否则隐藏标签 */
    setDiscount(discount?: number) {
        const show = discount !== undefined && discount > 0 && discount < 10;
        if (this.discountTag) {
            this.discountTag.active = show;
        }
        if (show && this.discountLabel) {
            this.discountLabel.string = `${discount}折`;
        }
    }

    /** 设置售罄状态 */
    setSoldOut(soldOut: boolean) {
        this._soldOut = soldOut;
        this.refreshSoldOut();
    }

    /** 点击回调（售罄时不触发） */
    setClickCallback(cb: (item: MarketItem) => void) {
        this._clickCb = cb;
    }

    private refreshSoldOut() {
        if (this.soldOutTag) {
            this.soldOutTag.active = this._soldOut;
        }
    }

    private onTouchEnd(_event: EventTouch) {
        if (this._soldOut) return;
        this._clickCb?.(this);
        // 同时触发基类点击回调（仅在通过 init() 传入 onClick 时生效）
        this.emitClick();
    }
}
