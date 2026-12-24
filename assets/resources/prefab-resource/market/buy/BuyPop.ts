import {
    _decorator, Component, Node, Label, Sprite, SpriteFrame, Button, BlockInputEvents, Layout,
    resources, assetManager, ImageAsset, Texture2D, RichText,
} from 'cc';
import { NumberInput } from '../../number-input/NumberInput';
import { PopupAnim } from '../../popup-summary/PopupAnim';
const { ccclass, property } = _decorator;

/** 一种支付方式 */
export interface BuyOption {
    /** 币种符号 */
    symbol: string;
    /** count 件的总价，已换算精度并带币种，例如 "60 ERA" */
    priceOf(count: number): string;
}

export interface BuyGoods {
    name: string;
    desc?: string;
    icon?: SpriteFrame | string | null; // SpriteFrame、远程图片 URL 或 resources 下的图片路径
    /** 最多可买件数，大于 1 时显示数量选择 */
    maxCount: number;
    /** 可选的支付方式，最多两种，每种显示一个购买按钮 */
    options: BuyOption[];
}

/** 购买回调，参数为所选支付方式的下标和件数；返回 true 表示购买成功或交易已提交，弹窗关闭 */
export type BuyConfirm = (optionIndex: number, count: number) => Promise<boolean>;

/** 商店购买弹窗：官方商店和 NFT 每次一件，道具可以选数量 */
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

    @property({ type: Label, tooltip: 'marketName/Num，显示价格' })
    ownedLabel: Label = null!;

    @property({ type: RichText, tooltip: 'Desc（RichText 组件）' })
    descLabel: RichText = null!;

    @property({ type: Label, tooltip: 'cast，显示合计和可用余额' })
    totalLabel: Label | null = null;

    @property({ type: Node, tooltip: '数量行 input，只能买一件时隐藏' })
    countRow: Node = null!;

    @property({ type: NumberInput, tooltip: 'input/InputWrap' })
    numberInput: NumberInput = null!;

    @property({ type: Node, tooltip: 'input/minButton' })
    minButton: Node = null!;

    @property({ type: Node, tooltip: 'input/maxButton' })
    maxButton: Node = null!;

    @property({ type: Node, tooltip: 'buy-button，第一种支付方式' })
    buyButton: Node = null!;

    @property({ type: Node, tooltip: '第二种支付方式的购买按钮，只有一种时自动隐藏' })
    secondBuyButton: Node = null!;

    @property({ tooltip: '描述最多显示字数，超出显示省略号' })
    descMaxLength = 60;

    private _goods: BuyGoods | null = null;
    private _onConfirm: BuyConfirm | null = null;
    private _balance = '—';
    private _buying = false;
    private _iconToken = 0; // 防止异步加载的旧图标覆盖新图标
    private _defaultIcon: SpriteFrame | null = null;
    private _anim: PopupAnim | null = null;
    private _closing = false;

    get isShowing(): boolean {
        return this.node.active && !!this._onConfirm;
    }

    onLoad() {
        this._defaultIcon = this.avatar?.spriteFrame ?? null;
        this.mask?.on(Node.EventType.TOUCH_END, this.close, this);
        // 避免点击卡片空白处时穿透到 mask 导致弹窗关闭
        if (this.content && !this.content.getComponent(BlockInputEvents)) {
            this.content.addComponent(BlockInputEvents);
        }
        this.numberInput?.node.on('value-changed', this.refreshTotal, this);
        this.minButton?.on(Node.EventType.TOUCH_END, this.onMin, this);
        this.maxButton?.on(Node.EventType.TOUCH_END, this.onMax, this);
        this.buyButton?.on(Node.EventType.TOUCH_END, () => this.onBuy(0), this);
        this.secondBuyButton?.on(Node.EventType.TOUCH_END, () => this.onBuy(1), this);
    }

    onDisable() {
        this._anim?.stop();
        this._closing = false;
    }

    /** 打开弹窗 */
    show(goods: BuyGoods, onConfirm: BuyConfirm) {
        this.node.active = true;
        this._goods = goods;
        this._onConfirm = onConfirm;

        if (this.nameLabel) this.nameLabel.string = goods.name;
        if (this.ownedLabel) {
            this.ownedLabel.string = `${goods.maxCount > 1 ? '单价' : '价格'}：${goods.options.map(o => o.priceOf(1)).join(' 或 ')}`;
        }
        if (this.descLabel) this.descLabel.string = this.truncateRichText(goods.desc ?? '', this.descMaxLength);
        if (this.countRow) this.countRow.active = goods.maxCount > 1;
        this.numberInput?.setRange(1, goods.maxCount);
        this.numberInput?.setValue(1);
        this.setBalance('—');
        this.setIcon(goods.icon);

        this.setButton(this.buyButton, goods.options, 0);
        this.setButton(this.secondBuyButton, goods.options, 1);
        this.setBuying(false);
        this.content?.getComponent(Layout)?.updateLayout();

        // 内容填完、高度确定后再播动画；关闭动画没播完时重新打开也从这里接上
        this._closing = false;
        this._anim = this._anim ?? new PopupAnim(this.node, this.content);
        this._anim.open();
    }

    /** 可用余额，查到后再填 */
    setBalance(text: string) {
        this._balance = text;
        this.refreshTotal();
    }

    private refreshTotal() {
        if (!this.totalLabel || !this._goods) return;
        const { maxCount, options } = this._goods;
        const total = maxCount > 1 ? `合计：${options.map(o => o.priceOf(this.count)).join(' 或 ')}　` : '';
        this.totalLabel.string = `${total}余额：${this._balance}`;
    }

    private get count(): number {
        return this._goods && this._goods.maxCount > 1 ? this.numberInput?.value ?? 1 : 1;
    }

    /** 关闭弹窗（购买请求进行中不允许关闭） */
    close() {
        if (this._buying || this._closing) return;
        this._onConfirm = null;
        if (!this._anim || !this.node.activeInHierarchy) {
            this.node.active = false;
            return;
        }
        this._closing = true;
        this._anim.close(() => { this.node.active = false; });
    }

    /** 有对应的支付方式才显示按钮；两种时按钮上标明币种 */
    private setButton(button: Node | null, options: BuyOption[], index: number) {
        const option = options[index];
        if (!button) {
            if (option) console.warn(`[BuyPop] 没有绑定第 ${index + 1} 个购买按钮，无法用 ${option.symbol} 购买`);
            return;
        }
        button.active = !!option;
        const label = button.getComponentInChildren(Label);
        if (label && option) label.string = options.length > 1 ? `${option.symbol} 购买` : '购买';
    }

    private onMin() {
        if (!this._buying) this.numberInput?.setMin();
    }

    private onMax() {
        if (!this._buying) this.numberInput?.setMax();
    }

    private async onBuy(index: number) {
        if (this._buying || !this._onConfirm) return;
        if (this.countRow?.active) this.numberInput?.commitInput();   // 提交还没确认的手动输入
        this.setBuying(true);
        let ok = false;
        try {
            ok = await this._onConfirm(index, this.count);
        } catch (err) {
            console.error('[BuyPop] 购买失败', err);
        }
        if (!this.isValid) return;
        this.setBuying(false);
        if (ok) this.close(); // 失败时保留弹窗，方便重试
    }

    private setBuying(buying: boolean) {
        this._buying = buying;
        [this.buyButton, this.secondBuyButton].forEach(node => {
            const button = node?.getComponent(Button);
            if (button) button.interactable = !buying;
        });
    }

    private setIcon(icon?: SpriteFrame | string | null) {
        const token = ++this._iconToken;
        if (!this.avatar) return;
        this.avatar.spriteFrame = icon instanceof SpriteFrame ? icon : this._defaultIcon;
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
}
