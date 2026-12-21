import { _decorator, Component, Node, Prefab, ScrollView, Layout, instantiate, Button, SpriteFrame } from 'cc';
import { BuyPop } from '../../resources/prefab-resource/market/buy/BuyPop';
import { FilterTabs } from '../../resources/prefab-resource/filter-tabs/FilterTabs';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { MarketItem } from '../../resources/prefab-resource/market/market-item/MarketItem';
import type { MarketData } from '../../resources/prefab-resource/market/market-item/MarketData';
import { TOKEN_ADDRESS } from '../../common/config/contractConfig';
import type { TokenSymbol } from '../../common/config/contractConfig';
import { util } from '../../common/util/Util';
import MarketServiceNet from '../../serviceNet/MarketServiceNet';
import type { MarketGoods, MarketShopItem } from '../../serviceNet/MarketServiceNet';
import SystemServiceNet from '../../serviceNet/SystemServiceNet';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import ContractHelper, { sameAddress } from '../common/ContractHelper';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
import TokenBalance, { shortAmount } from '../common/TokenBalance';
import { formatUnits } from '../common/utils/number';
import MarketPurchase from './MarketPurchase';
import type { MarketOrder } from './MarketPurchase';
const { ccclass, property } = _decorator;

/** 官方商店 / 玩家市场 */
type TabKey = 'shop' | 'nft';

/** 一种支付方式，和要提交的订单一一对应 */
interface PayOption {
    symbol: string;
    order: MarketOrder;
}

/** 列表里的一个商品 */
interface Entry {
    /** 查详情用的编号：官方商品是 itemId，玩家挂单是列表的 id */
    queryId: string;
    name: string;
    desc: string;
    options: PayOption[];
    /** 自己的挂单不能购买 */
    mine: boolean;
}

/** 精度未知时的占位 */
const PRICE_PLACEHOLDER = '—';
const NATIVE_SYMBOL = 'AIA';
const NFT_TYPE_NAME: Record<string, string> = { HERO: '英雄', ELVES: '精灵', ARMS: '装备' };

function errorText(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

/** 商店页面：官方商店 6-2，玩家市场 6-0。盲盒在盲盒页面购买 */
@ccclass('Market')
export class Market extends Component {
    @property({ type: Button, tooltip: '返回按钮' })
    backBtn: Button = null!;

    @property({ type: ScrollView, tooltip: 'PageBody 上的 ScrollView' })
    scrollView: ScrollView = null!;

    @property({ type: Prefab, tooltip: '商品 item 预制体（根节点挂 MarketItem）' })
    itemPrefab: Prefab = null!;

    @property({ type: BuyPop, tooltip: '购买弹窗（BuyPop 节点）' })
    buyPop: BuyPop = null!;

    @property({ type: Node, tooltip: '空状态提示' })
    emptyTip: Node = null!;

    @property({ type: FilterTabs, tooltip: '可选：官方商店 / 玩家市场页签（filter-tabs 预制体）。没有时只显示官方商店' })
    tabs: FilterTabs | null = null;

    private _tab: TabKey = 'shop';
    private _entries: Entry[] = [];
    private _items: MarketItem[] = [];
    /** 切换页签或重新加载时加一，用于丢弃过期的请求结果 */
    private _version = 0;
    private _opening = false;
    /** 代币精度，key 为代币地址，原生币为空字符串 */
    private _decimals = new Map<string, number>();
    private _coinIcons = new Map<string, SpriteFrame>();

    onLoad() {
        if (this.buyPop) this.buyPop.node.active = false;
        this.backBtn?.node.on(Button.EventType.CLICK, () => { SceneNavigatorManager.back(); });
    }

    start() {
        this.tabs = this.tabs || this.getComponentInChildren(FilterTabs);
        this.tabs?.setTabs([
            { title: '官方商店', onClick: () => this.switchTab('shop') },
            { title: '玩家市场', onClick: () => this.switchTab('nft') },
        ], 0);
        void this.loadData();
    }

    switchTab(tab: TabKey) {
        if (this._tab === tab) return;
        this._tab = tab;
        this._entries = [];
        this.refreshList();
        void this.loadData();
    }

    private toast(message: string) {
        util.message.showUpMessage(this.node.parent ?? this.node, message);
    }

    // ================= 数据 =================

    private async loadData() {
        const version = ++this._version;
        try {
            const entries = await LoadingManager.run(() => this.queryEntries(this._tab), '加载中');
            if (!this.isValid || version !== this._version) return;
            this._entries = entries;
            this.refreshList();
            this.scrollView?.stopAutoScroll();
            this.scrollView?.scrollToTop(0);
            if (this.emptyTip) this.emptyTip.active = entries.length === 0;
            else if (entries.length === 0) this.toast('暂无在售商品');
            void this.loadPrices(version);
        } catch (err) {
            console.error('[Market] 加载商品失败', err);
            if (this.isValid && version === this._version) this.toast(`商品加载失败：${errorText(err)}`);
        }
    }

    private async queryEntries(tab: TabKey): Promise<Entry[]> {
        if (tab === 'shop') return (await MarketServiceNet.queryShopGoodsAll()).map(item => this.fromShop(item));
        return (await MarketServiceNet.queryGoodsAll()).map(goods => this.fromGoods(goods));
    }

    private fromShop(item: MarketShopItem): Entry {
        const itemId = String(item.itemId);
        const pay = (symbol: TokenSymbol, amount: string): PayOption => ({
            symbol,
            order: { kind: 'shop', itemId, useERA: symbol === 'ERA', amount, token: this.tokenAddress(symbol) },
        });
        return {
            queryId: itemId,
            name: item.name || `商品 #${itemId}`,
            desc: `商品编号：${itemId}`,
            // 价格为 0 表示不支持该币种
            options: [pay('ERG', item.priceErg), pay('ERA', item.priceEra)].filter(o => o.order.amount !== '0'),
            mine: false,
        };
    }

    private fromGoods(goods: MarketGoods): Entry {
        const type = goods.tokenTypeName || goods.tokenSymbol || 'NFT';
        const seller = goods.sellerAddress ?? '';
        const token = goods.tradeErc20 || '';
        const native = token ? /^0x0{40}$/i.test(token) : goods.tradeSymbol === NATIVE_SYMBOL;
        return {
            queryId: String(goods.id),
            name: `${NFT_TYPE_NAME[type.toUpperCase()] ?? type} #${goods.tokenId}`,
            desc: `挂单编号：${goods.goodsId}\n卖家：${seller.slice(0, 6)}…${seller.slice(-4)}`,
            // 识别不出支付币种时不允许购买
            options: !native && !token ? [] : [{
                symbol: goods.tradeSymbol || (native ? NATIVE_SYMBOL : '未知代币'),
                order: {
                    kind: 'goods',
                    goodsId: String(goods.goodsId),
                    tradeTypeId: String(goods.tradeTypeId),
                    amount: goods.amount,
                    token: native ? undefined : token,
                },
            }],
            mine: sameAddress(seller, UserTokenManager.address),
        };
    }

    /** 优先用 13-0 下发的地址 */
    private tokenAddress(symbol: TokenSymbol): string {
        return SystemServiceNet.getContractAddress(symbol) || TOKEN_ADDRESS[symbol];
    }

    // ================= 价格 =================

    /** 接口不返回精度，从代币合约读取；读到之前价格显示占位 */
    private async loadPrices(version: number) {
        const options = this._entries.reduce<PayOption[]>((all, entry) => all.concat(entry.options), []);
        const symbols = Array.from(new Set(options.map(o => o.symbol)));
        const prices = this.loadDecimals(options).catch(err => {
            console.warn('[Market] 代币精度加载失败', err);
            if (this.isValid && version === this._version) this.toast(`价格加载失败：${errorText(err)}`);
        });
        await Promise.all([prices, ...symbols.map(symbol => this.loadCoinIcon(symbol))]);
        if (this.isValid && version === this._version) this.refreshList();
    }

    private async loadDecimals(options: PayOption[]) {
        const tokens = Array.from(new Set(options.map(o => o.order.token ?? '')));
        const errors: unknown[] = [];
        await Promise.all(tokens.map(async token => {
            try {
                this._decimals.set(token, await ContractHelper.decimalsOf(token || undefined));
            } catch (err) {
                errors.push(err);   // 不影响其他币种
            }
        }));
        if (errors.length > 0) throw errors[0];
    }

    private async loadCoinIcon(symbol: string) {
        if ((symbol !== 'ERA' && symbol !== 'ERG') || this._coinIcons.has(symbol)) return;
        const frame = await util.resource.loadResource<SpriteFrame>(
            `ui-resource/common/icon-${symbol}/spriteFrame`, SpriteFrame);
        if (frame) this._coinIcons.set(symbol, frame);
    }

    private priceOf(option: PayOption): string {
        const decimals = this._decimals.get(option.order.token ?? '');
        return decimals === undefined ? PRICE_PLACEHOLDER : formatUnits(option.order.amount, decimals);
    }

    // ================= 列表 =================

    /** 复用已有的卡片，多余的隐藏 */
    private refreshList() {
        const content = this.scrollView?.content;
        if (!content || !this.itemPrefab) {
            console.warn('[Market] 请在属性检查器中绑定 scrollView（含 content）和 itemPrefab');
            return;
        }
        this._entries.forEach((entry, i) => {
            const item = this._items[i] ?? this.createItem(content, i);
            if (!item) return;
            item.node.active = true;
            item.setData(this.toItemData(entry));
        });
        this._items.slice(this._entries.length).forEach(item => { item.node.active = false; });
        content.getComponent(Layout)?.updateLayout();
    }

    private createItem(content: Node, index: number): MarketItem | null {
        const node = instantiate(this.itemPrefab);
        const item = node.getComponent(MarketItem);
        if (!item) {
            console.error('[Market] itemPrefab 根节点缺少 MarketItem 组件');
            node.destroy();
            return null;
        }
        content.addChild(node);
        item.setClickCallback(() => { void this.onItemClick(this._entries[index]); });
        this._items[index] = item;
        return item;
    }

    private toItemData(entry: Entry): MarketData {
        const [first, second] = entry.options;
        const icon = first && this._coinIcons.get(first.symbol);
        const text = (option: PayOption) => `${this.priceOf(option)} ${option.symbol}`;
        return {
            id: entry.queryId,
            name: entry.name,
            desc: entry.mine ? '我的挂单' : second ? `或 ${text(second)}` : '',
            price: !first ? '暂不支持购买' : icon ? this.priceOf(first) : text(first),
            currencyIcon: icon ?? null,
        };
    }

    // ================= 购买 =================

    /** 点击商品：重新查详情核价，再打开购买弹窗 */
    private async onItemClick(entry: Entry | undefined) {
        if (!entry || this._opening || this.buyPop?.isShowing) return;
        if (!this.buyPop) {
            console.warn('[Market] 请在属性检查器中绑定 buyPop');
            return;
        }
        this._opening = true;
        try {
            const latest = await LoadingManager.run(async () => {
                const detail = await this.queryDetail(this._tab, entry.queryId);
                if (detail) await this.loadDecimals(detail.options);
                return detail;
            }, '加载中');
            if (!this.isValid) return;
            if (!latest) {
                this.toast('商品已下架或已售出');
                void this.loadData();
            } else if (latest.mine) {
                this.toast('不能购买自己的挂单');
            } else if (latest.options.length === 0) {
                this.toast('该商品暂不支持购买');
            } else {
                this.openBuyPop(latest);
            }
        } catch (err) {
            console.error('[Market] 查询商品详情失败', err);
            if (this.isValid) this.toast(`查询商品失败：${errorText(err)}`);
        } finally {
            this._opening = false;
        }
    }

    /** 返回 null 表示已下架或失效 */
    private async queryDetail(tab: TabKey, id: string): Promise<Entry | null> {
        if (tab === 'shop') {
            const item = await MarketServiceNet.queryShopGoodsOne(id);
            return item?.active ? this.fromShop(item) : null;
        }
        const goods = await MarketServiceNet.queryGoodsOne(id);
        return goods && goods.isOpen === 0 ? this.fromGoods(goods) : null;
    }

    private openBuyPop(entry: Entry) {
        const { options } = entry;
        this.buyPop.show({
            name: entry.name,
            desc: entry.desc,
            options: options.map(option => ({ symbol: option.symbol, price: this.priceOf(option) })),
        }, index => this.purchase(options[index]));
        void this.showBalance(options);
    }

    private _balanceVersion = 0;

    /** 余额只用于展示，查询失败不影响购买 */
    private async showBalance(options: PayOption[]) {
        const version = ++this._balanceVersion;
        const texts = await Promise.all(options.map(async ({ symbol, order }) => {
            try {
                const raw = await ContractHelper.balanceOf(UserTokenManager.address, order.token);
                return `${shortAmount(formatUnits(raw, this._decimals.get(order.token ?? '')!))} ${symbol}`;
            } catch (err) {
                console.warn(`[Market] ${symbol} 余额查询失败`, err);
                return `${PRICE_PLACEHOLDER} ${symbol}`;
            }
        }));
        if (this.isValid && version === this._balanceVersion) this.buyPop.setBalance(texts.join('　'));
    }

    /** 返回 true 时关闭弹窗 */
    private async purchase(option: PayOption): Promise<boolean> {
        const outcome = await LoadingManager.run(
            () => MarketPurchase.purchase(option.order, this.node.parent ?? this.node), '处理中');
        if (!this.isValid) return false;
        this.toast(outcome.message);
        if (outcome.status !== 'success' && outcome.status !== 'pending') return false;
        void TokenBalance.refresh();
        void this.loadData();
        return true;
    }
}
