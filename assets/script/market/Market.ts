import { _decorator, Component, Node, Prefab, ScrollView, Layout, instantiate, Button } from 'cc';
import { MarketItem } from '../../resources/prefab-resource/market/market-item/MarketItem';
import type { MarketData } from '../../resources/prefab-resource/market/market-item/MarketData';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
import { BuyPop } from '../../resources/prefab-resource/market/buy/BuyPop';
import { PreLoadingManager } from '../../resources/prefab-resource/pre-loading/PreLoadingManager';
import MarketServiceNet from '../../serviceNet/MarketServiceNet';
import BlindBoxServiceNet from '../../serviceNet/BlindBoxServiceNet';
import type { BlindBoxListItem } from '../../serviceNet/BlindBoxServiceNet';
import { formatUnits, loadBlindBoxPrice } from '../blindbox/BlindBoxPrice';
import LogUtils from '../../common/util/LogUtils';
const { ccclass, property } = _decorator;

type TabKey = 'nft' | 'shop' | 'blindbox';
type MarketListItem = MarketData & {
    source?: 'goods' | 'shop' | 'blindbox';
    blindBox?: BlindBoxListItem;
};

/** 价格未加载完成 / 加载失败时的占位 */
const PRICE_PLACEHOLDER = '—';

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

    private _currentTab: TabKey = 'blindbox';
    private _loaded = false;   // 首次请求是否已结束
    private _goods: MarketListItem[] = [];
    private _blindBoxes: BlindBoxListItem[] = [];
    private _blindBoxPrices = new Map<string, string>();   // boxIdText -> 展示单价
    private _items: MarketItem[] = [];

    /**
     * 购买处理，由外部赋值（扣货币、请求服务器等）。
     * 返回 true 表示购买成功。
     */
    buyHandler: ((goods: MarketData, count: number) => boolean | Promise<boolean>) | null = null;

    private _buying = false;   // 防止连点重复购买

    onLoad() {
        if (this.buyPop) this.buyPop.node.active = false;
        this.backBtn?.node.on(Button.EventType.CLICK, () => {
           SceneNavigatorManager.back();
        });
    }

    protected async start() {
        await this.loadData();
    }

    /** 请求商品数据，完成后刷新列表 */
    private async loadData() {
        const loading = PreLoadingManager.instance;
        try {
            MarketServiceNet.registerHandlers();
            await loading.show('加载中...');
            loading.setProgress(0.3);
            MarketServiceNet.queryGoodsAll();
            loading.setProgress(0.5);
            MarketServiceNet.queryShopGoodsAll();
            loading.setProgress(0.7);
            const blindBoxRequest = BlindBoxServiceNet.queryBoxList()
                .then((list) => { this._blindBoxes = list; })
                .catch((err) => {
                    this._blindBoxes = [];
                    LogUtils.error('[Market] 查询盲盒商城列表失败', err);
                });
            loading.setProgress(0.9);
            await Promise.all([blindBoxRequest, this.waitDataReady(1500)]);
            loading.setProgress(1);
            await new Promise(res => setTimeout(res, 300));
        } finally {
            // 中途离开场景或出错，也要关掉 loading
            await loading.hide();
        }
        if (!this.isValid) return;
        this._loaded = true;
        this.renderCurrentTab();
        void this.loadBlindBoxPrices();
    }

    private waitDataReady(maxMs = 1500): Promise<void> {
        return new Promise(res => {
            const begin = Date.now();
            const check = () => {
                if (MarketServiceNet.goodsList.length > 0 || MarketServiceNet.shopList.length > 0) {
                    res();
                } else if (Date.now() - begin > maxMs) {
                    LogUtils.warn('[Market] 服务端返回超时，用空数据继续');
                    res();
                } else {
                    setTimeout(check, 150);
                }
            };
            check();
        });
    }

    /** 逐个加载盲盒单价，加载到一个就刷新对应的 item */
    private async loadBlindBoxPrices() {
        const boxes = this._blindBoxes;
        for (const box of boxes) {
            let text = PRICE_PLACEHOLDER;
            try {
                const price = await loadBlindBoxPrice(box);
                text = formatUnits(price.unitPrice, price.decimals);
            } catch (err) {
                LogUtils.warn(`[Market] 盲盒 ${box.boxIdText} 价格加载失败`, err);
            }
            // 场景已离开，或列表已重新拉取
            if (!this.isValid || boxes !== this._blindBoxes) return;
            this._blindBoxPrices.set(box.boxIdText, text);

            const index = this._goods.findIndex((g) => g.blindBox === box);
            if (index < 0 || !this._items[index]) continue;
            (this._goods[index] as { price?: unknown }).price = text;
            this.renderItem(this._items[index], this._goods[index]);
        }
    }

    public switchTab(tab: TabKey) {
        if (this._currentTab === tab) return;
        this._currentTab = tab;
        if (this._loaded) this.renderCurrentTab();
    }

    private renderCurrentTab() {
        const list = this.buildList();
        if (!list.length) {
            LogUtils.warn('[Market] 当前分类无数据，goods=', MarketServiceNet.goodsList.length, ' shop=', MarketServiceNet.shopList.length);
        }
        if (this.emptyTip) this.emptyTip.active = list.length === 0;
        this.setGoods(list);
    }

    /** 服务端数据 -> MarketData */
    private buildList(): MarketListItem[] {
        if (this._currentTab === 'nft') {
            return MarketServiceNet.goodsList.map((g: any) => ({
                source: 'goods',
                id: g.goods_id ?? g.goodsId ?? g.id,
                name: g.tokenTypeName,
                price: g.amount,
                tokenSymbol: g.token_symbol ?? g.tokenSymbol,
                tokenId: g.token_id ?? g.tokenId,
                tokenType: g.token_type_id ?? g.tokenTypeId,
                tradeSymbol: g.tradeSymbol,
                tradeTypeId: g.trade_type_id ?? g.tradeTypeId,
            }) as MarketListItem);
        }
        if (this._currentTab === 'shop') {
            return MarketServiceNet.shopList.map((s: any) => ({
                source: 'shop',
                id: s.item_id ?? s.itemId ?? s.id,
                name: s.name,
                price: s.price_erg ?? s.priceErg,
                priceEra: s.price_era ?? s.priceEra,
                itemType: s.item_type ?? s.itemType,
            }) as MarketListItem);
        }
        // 卡片只展示名称、图片、价格；描述在购买弹窗里看
        return this._blindBoxes
            .filter((box) => box.isOpen !== false)
            .map((box) => ({
                source: 'blindbox',
                blindBox: box,
                id: box.id,
                name: box.boxName || `盲盒${box.boxIdText}`,
                desc: '',
                price: this._blindBoxPrices.get(box.boxIdText) ?? PRICE_PLACEHOLDER,
                icon: box.boxImage || null,
                soldOut: box.soldOut === true || String(box.remainingStock) === '0',
            }) as MarketListItem);
    }

    /** 设置商品列表并刷新，滚动回顶部 */
    setGoods(list: MarketData[]) {
        this._goods = list as MarketListItem[];
        this.refreshList();
        this.scrollView?.stopAutoScroll();
        this.scrollView?.scrollToTop(0);
    }

    private refreshList() {
        const content = this.scrollView?.content;
        if (!content || !this.itemPrefab) {
            console.warn('[Market] 请在属性检查器中绑定 scrollView（含 content）和 itemPrefab');
            return;
        }
        this._goods.forEach((goods, index) => {
            let item = this._items[index];
            if (!item) {
                const node = instantiate(this.itemPrefab);
                item = node.getComponent(MarketItem)!;
                if (!item) {
                    console.error('[Market] itemPrefab 根节点缺少 MarketItem 组件');
                    node.destroy();
                    return;
                }
                content.addChild(node);
                item.setClickCallback((target) => this.onItemClick(target));
                this._items[index] = item;
            }
            item.node.active = true;
            this.renderItem(item, goods);
        });

        // 多余的 item 隐藏，下次复用
        for (let i = this._goods.length; i < this._items.length; i++) {
            if (this._items[i]) this._items[i].node.active = false;
        }

        content.getComponent(Layout)?.updateLayout();
    }

    private renderItem(item: MarketItem, goods: MarketListItem) {
        const limited = goods.limit !== undefined;
        const left = limited ? Math.max(0, goods.limit! - (goods.bought ?? 0)) : 0;

        item.setData({
            ...goods,
            desc: limited ? `永久限购<color=#3cb371>${left}</color>/${goods.limit}` : goods.desc,
            soldOut: goods.soldOut || (limited && left === 0),
        });
    }

    private onItemClick(item: MarketItem) {
        if (this._buying) return;
        const goods = this._goods.find((g) => g.id === item.data?.id);
        if (!goods || this.isSoldOut(goods)) return;

        if (!this.buyPop) {
            console.warn('[Market] 请在属性检查器中绑定 buyPop');
            return;
        }
        if (goods.source === 'blindbox' && goods.blindBox) {
            this.buyPop.showBlindBox(goods.blindBox, () => { void this.refreshBlindBoxList(); });
            return;
        }
        this.buyPop.show(goods, (count) => this.purchase(goods, count));
    }

    private async refreshBlindBoxList() {
        try {
            const list = await BlindBoxServiceNet.queryBoxList();
            if (!this.isValid) return;
            this._blindBoxes = list;
            if (this._currentTab === 'blindbox') this.renderCurrentTab();
            void this.loadBlindBoxPrices();   // 单价有缓存，价格没变不会重复请求
        } catch (err) {
            LogUtils.warn('[Market] 刷新盲盒商城列表失败', err);
        }
    }

    private isSoldOut(goods: MarketData): boolean {
        return !!goods.soldOut || (goods.limit !== undefined && (goods.bought ?? 0) >= goods.limit);
    }

    private async purchase(goods: MarketData, count: number): Promise<boolean> {
        if (this._buying || this.isSoldOut(goods)) return false;
        if (goods.limit !== undefined && count > goods.limit - (goods.bought ?? 0)) return false;

        this._buying = true;
        try {
            // 未设置 buyHandler 时默认购买成功，方便调试
            const ok = this.buyHandler ? await this.buyHandler(goods, count) : true;
            if (!ok || !this.isValid) return false;

            goods.bought = (goods.bought ?? 0) + count;
            // 等待期间列表可能已更换，重新找对应的 item
            const index = this._goods.indexOf(goods);
            if (index >= 0 && this._items[index]) {
                this.renderItem(this._items[index], goods);
            }
            return true;
        } catch (err) {
            console.warn(`[Market] 购买失败: ${goods.id}`, err);
            return false;
        } finally {
            this._buying = false;
        }
    }
}
