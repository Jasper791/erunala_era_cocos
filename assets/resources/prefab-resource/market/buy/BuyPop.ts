import { _decorator, Component, Node, Label, Sprite, SpriteFrame, Button, BlockInputEvents, resources, assetManager, ImageAsset, Texture2D, RichText } from 'cc';
import type { MarketData } from '../market-item/MarketData';
import { NumberInput } from '../../number-input/NumberInput'; // 按 NumberInput.ts 的实际位置修改
import BlindBoxPurchase from '../../../../script/blindbox/BlindBoxPurchase';
import type { BlindBoxPurchaseItem } from '../../../../script/blindbox/BlindBoxPurchase';
import { formatBlindBoxAmount, loadBlindBoxPrice } from '../../../../script/blindbox/BlindBoxPrice';
import type { BlindBoxPrice } from '../../../../script/blindbox/BlindBoxPrice';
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

    @property({ type: Label, tooltip: 'marketName/Num，普通商品显示「拥有」，盲盒显示「单价」' })
    ownedLabel: Label = null!;

    @property({ type: RichText, tooltip: 'Desc（RichText 组件）' })
    descLabel: RichText = null!;

    @property({ type: Label, tooltip: '【需新增节点】总价，放在 buy-button 上方，仅盲盒显示' })
    totalLabel: Label | null = null;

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
    private _blindBox: BlindBoxPurchaseItem | null = null; // 当前展示的盲盒，普通商品为 null
    private _price: BlindBoxPrice | null = null;           // 当前盲盒单价，加载完成前不能购买

    onLoad() {
        this.mask?.on(Node.EventType.TOUCH_END, this.close, this);
        this.minButton?.on(Node.EventType.TOUCH_END, this.onMin, this);
        this.maxButton?.on(Node.EventType.TOUCH_END, this.onMax, this);
        this.buyButton?.on(Node.EventType.TOUCH_END, this.onBuy, this);
        this.numberInput?.node.on('value-changed', this.refreshTotal, this);

        // 避免点击卡片空白处时穿透到 mask 导致弹窗关闭
        if (this.content && !this.content.getComponent(BlockInputEvents)) {
            this.content.addComponent(BlockInputEvents);
        }
    }

    /** 打开弹窗 */
    show(goods: MarketData, onConfirm: BuyConfirm) {
        const data = goods as BuyGoods;
        this._onConfirm = onConfirm;
        this._blindBox = null;
        this._price = null;
        this.node.active = true;
        this.setBuying(false);

        if (this.nameLabel) this.nameLabel.string = data.name ?? '';
        if (this.ownedLabel) this.ownedLabel.string = `拥有：${data.owned ?? 0}`;
        if (this.descLabel) {
            const desc = String(data.desc ?? '');
            this.descLabel.string =  this.truncateRichText(String(desc ?? ''), this.descMaxLength);
        }
        this.setIcon(data.icon);

        const max = data.limit !== undefined
            ? Math.max(1, data.limit - (data.bought ?? 0))
            : this.unlimitedMax;
        this.numberInput?.setRange(1, max);
        this.numberInput?.setValue(1);
        this.refreshTotal();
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
            const purchased = await BlindBoxPurchase.purchase(
                goods, count, this.node.parent || this.node, this._price ?? undefined);
            if (purchased) onPurchased?.();   // 弹窗由 onBuy 关闭
            return purchased;
        });
        this._blindBox = goods;
        if (this.ownedLabel) this.ownedLabel.string = '单价：加载中';
        this.refreshTotal();
        this.refreshBuyButton();
        void this.loadPrice(goods, mapped.limit ?? this.unlimitedMax);
    }

    /**
 * 按「可见字符数」截断富文本：不计标签，超出时加省略号，并自动补全未闭合的标签。
 * 例：<color=#f00>abcdef</color> 截到 3 个字 → <color=#f00>abc…</color>
 */
    private truncateRichText(text: string, maxLen: number): string {
        if (maxLen <= 0) return text;

        const stack: string[] = [];   // 未闭合的标签名
        let visible = 0;
        let i = 0;
        let out = '';

        while (i < text.length) {
            const ch = text[i];

            // 标签：<color=#fff> </color> <br/> <img src='x'/>
            if (ch === '<') {
                const end = text.indexOf('>', i);
                if (end === -1) break; // 标签不完整，丢弃剩余部分
                const tag = text.slice(i, end + 1);
                out += tag;
                i = end + 1;

                if (tag.startsWith('</')) {
                    stack.pop();
                } else if (!tag.endsWith('/>')) {
                    const m = /^<\s*([a-zA-Z]+)/.exec(tag);
                    if (m) stack.push(m[1]);
                }
                continue;
            }

            // 转义实体（&lt; &gt; &amp; 等）算一个可见字符
            let unit = ch;
            if (ch === '&') {
                const semi = text.indexOf(';', i);
                if (semi !== -1 && semi - i <= 6) unit = text.slice(i, semi + 1);
            }

            if (visible >= maxLen) {
                out += '…';
                break;
            }
            out += unit;
            i += unit.length;
            visible++;
        }

        // 补全未闭合的标签
        while (stack.length) out += `</${stack.pop()}>`;
        return out;
    }

    /** 加载单价；加载完成前购买按钮不可点 */
    private async loadPrice(goods: BlindBoxPurchaseItem, max: number) {
        let price: BlindBoxPrice | null = null;
        let error = '';
        try {
            price = await loadBlindBoxPrice(goods);
        } catch (err) {
            console.warn('[BuyPop] 盲盒价格加载失败', err);
            error = err instanceof Error ? err.message : String(err);
        }
        // 等待期间弹窗可能已关闭或换成别的商品
        if (!this.isValid || this._blindBox !== goods) return;
        if (!price) {
            if (this.ownedLabel) this.ownedLabel.string = '单价：—';
            this.showMessage(`价格加载失败：${error}`);
            return;
        }
        this._price = price;
        if (this.ownedLabel) this.ownedLabel.string = `单价：${formatBlindBoxAmount(price, 1)}`;
        if (price.maxCount !== undefined && price.maxCount < max) {
            this.numberInput?.setRange(1, price.maxCount);
            if (this.numberInput && this.numberInput.value > price.maxCount) {
                this.numberInput.setValue(price.maxCount);
            }
        }
        this.refreshTotal();
        this.refreshBuyButton();
    }

    /** 总价 = 单价 × 数量，随数量实时变化 */
    private refreshTotal() {
        if (!this.totalLabel) return;
        this.totalLabel.node.active = !!this._blindBox;
        if (!this._blindBox) return;
        const count = this.numberInput ? this.numberInput.value : 1;
        this.totalLabel.string = this._price && Number.isSafeInteger(count) && count > 0
            ? `总价：${formatBlindBoxAmount(this._price, count)}`
            : '总价：—';
    }

    /** 关闭弹窗（购买请求进行中不允许关闭） */
    close() {
        if (this._buying) return;
        this._onConfirm = null;
        this._blindBox = null;
        this._price = null;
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
        if (this._blindBox && !this._price) return; // 价格还没显示出来，不能购买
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
        this.refreshBuyButton();
    }

    private refreshBuyButton() {
        const btn = this.buyButton?.getComponent(Button);
        if (btn) btn.interactable = !this._buying && (!this._blindBox || !!this._price);
    }

    private showMessage(message: string) {
        if (this.node.parent) {
            util.message.showUpMessage(this.node.parent, message);
        }
    }
}
