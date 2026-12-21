import {
    _decorator, Component, Node, Label, Sprite, SpriteFrame, Button, BlockInputEvents, Layout, instantiate,
    resources, assetManager, ImageAsset, Texture2D, RichText, Widget,
} from 'cc';
const { ccclass, property } = _decorator;

/** 一种支付方式 */
export interface BuyOption {
    /** 币种符号 */
    symbol: string;
    /** 已按精度换算的价格 */
    price: string;
}

export interface BuyGoods {
    name: string;
    desc?: string;
    icon?: SpriteFrame | string | null; // SpriteFrame、远程图片 URL 或 resources 下的图片路径
    /** 可选的支付方式，每种显示一个购买按钮 */
    options: BuyOption[];
}

/** 购买回调，参数为所选支付方式的下标；返回 true 表示购买成功或交易已提交，弹窗关闭 */
export type BuyConfirm = (optionIndex: number) => Promise<boolean>;

/** 商店购买弹窗：接口每次只能买一件，没有数量选择 */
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

    @property({ type: Label, tooltip: 'cast，显示可用余额' })
    totalLabel: Label | null = null;

    @property({ type: Node, tooltip: 'buy-button；有两种支付方式时会自动复制一个' })
    buyButton: Node = null!;

    @property({ tooltip: '描述最多显示字数，超出显示省略号' })
    descMaxLength = 60;

    private _onConfirm: BuyConfirm | null = null;
    private _buying = false;
    private _iconToken = 0; // 防止异步加载的旧图标覆盖新图标
    private _defaultIcon: SpriteFrame | null = null;
    private _buttons: Node[] = [];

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
        // 商店没有数量参数，隐藏预制体里的数量行
        const input = this.content?.getChildByName('input');
        if (input) input.active = false;
        if (this.buyButton) this.addButton(this.buyButton);
    }

    /** 打开弹窗 */
    show(goods: BuyGoods, onConfirm: BuyConfirm) {
        this.node.active = true;
        this._onConfirm = onConfirm;

        if (this.nameLabel) this.nameLabel.string = goods.name;
        if (this.ownedLabel) {
            this.ownedLabel.string = `价格：${goods.options.map(o => `${o.price} ${o.symbol}`).join(' 或 ')}`;
        }
        if (this.descLabel) this.descLabel.string = this.truncateRichText(goods.desc ?? '', this.descMaxLength);
        this.setBalance('—');
        this.setIcon(goods.icon);

        goods.options.forEach((option, i) => {
            const button = this._buttons[i] ?? this.cloneButton();
            button.active = true;
            const label = button.getComponentInChildren(Label);
            if (!label) return;
            label.overflow = Label.Overflow.NONE;
            label.string = goods.options.length > 1 ? `${option.symbol} 购买` : '购买';
        });
        this._buttons.slice(goods.options.length).forEach(button => { button.active = false; });
        this.setBuying(false);
        this.content?.getComponent(Layout)?.updateLayout();
    }

    /** 可用余额，查到后再填 */
    setBalance(text: string) {
        if (this.totalLabel) this.totalLabel.string = `可用余额：${text}`;
    }

    /** 关闭弹窗（购买请求进行中不允许关闭） */
    close() {
        if (this._buying) return;
        this._onConfirm = null;
        this.node.active = false;
    }

    private addButton(button: Node) {
        const index = this._buttons.push(button) - 1;
        // 位置由 content 的 Layout 排，关掉 Widget 避免两个按钮叠在一起
        const widget = button.getComponent(Widget);
        if (widget) widget.enabled = false;
        button.on(Node.EventType.TOUCH_END, () => this.onBuy(index), this);
    }

    private cloneButton(): Node {
        const button = instantiate(this.buyButton);
        this.addButton(button);
        this.buyButton.parent!.addChild(button);
        return button;
    }

    private async onBuy(index: number) {
        if (this._buying || !this._onConfirm) return;
        this.setBuying(true);
        let ok = false;
        try {
            ok = await this._onConfirm(index);
        } catch (err) {
            console.error('[BuyPop] 购买失败', err);
        }
        if (!this.isValid) return;
        this.setBuying(false);
        if (ok) this.close(); // 失败时保留弹窗，方便重试
    }

    private setBuying(buying: boolean) {
        this._buying = buying;
        this._buttons.forEach(node => {
            const button = node.getComponent(Button);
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
