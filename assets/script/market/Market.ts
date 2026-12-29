import { _decorator, Component, Node, Prefab, ScrollView, Layout, instantiate, Button } from 'cc';
import { EmptyTip } from '../../resources/prefab-resource/empty-tip/EmptyTip';
import { FilterTabs } from '../../resources/prefab-resource/filter-tabs/FilterTabs';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { BuyPop } from '../../resources/prefab-resource/market/buy/BuyPop';
import { MarketItem } from '../../resources/prefab-resource/market/market-item/MarketItem';
import type { MarketData } from '../../resources/prefab-resource/market/market-item/MarketData';
import { ListPopupManager } from '../../resources/prefab-resource/popup-summary/list-pupop/ListPopupManager';
import type { BuyRecordData } from '../../resources/prefab-resource/market/buy-record-item/BuyRecordItem';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
import TokenBalance from '../common/TokenBalance';
import { Erc1155Market } from './Erc1155Market';
import { Erc721Market } from './Erc721Market';
import MarketPrice from './MarketPrice';
import MarketTx from './MarketTx';
import type { MarketTask } from './MarketTx';
import type { MarketEntry, MarketSource } from './MarketTypes';
import { ShopMarket } from './ShopMarket';
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';
const { ccclass, property } = _decorator;

/** 购买记录 item 预制体路径（相对 resources，不带扩展名） */
const BUY_RECORD_ITEM_PATH = 'prefab-resource/market/buy-record-item/buy-record-item';

function errorText(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

/**
 * 商店页面，只负责页签、列表和弹窗。
 * 各市场的数据和交易在 ShopMarket / Erc721Market / Erc1155Market，钱包流程在 MarketTx。
 */
@ccclass('Market')
export class Market extends Component {
    @property({ type: Button, tooltip: '返回按钮' })
    backBtn: Button = null!;

    @property({ type: Button, tooltip: '购买记录按钮' })
    recordBtn: Button = null!;

    @property({ type: ScrollView, tooltip: 'PageBody 上的 ScrollView' })
    scrollView: ScrollView = null!;

    @property({ type: Prefab, tooltip: '商品 item 预制体（根节点挂 MarketItem）' })
    itemPrefab: Prefab = null!;

    @property({ type: BuyPop, tooltip: '购买弹窗（BuyPop 节点）' })
    buyPop: BuyPop = null!;

    @property({ type: Node, tooltip: '空状态提示，可留空自动查找' })
    emptyTip: Node | null = null;

    @property({ type: FilterTabs, tooltip: '市场页签（filter-tabs 预制体），可留空自动查找' })
    tabs: FilterTabs | null = null;

    /** 顺序即页签顺序，默认选中第一个 */
    private _shop = new ShopMarket();
    private _sources: MarketSource[] = [this._shop, new Erc721Market(), new Erc1155Market()];
    private _source: MarketSource = this._sources[0];
    private _entries: MarketEntry[] = [];
    private _items: MarketItem[] = [];
    private _page = 0;
    private _hasMore = false;
    private _loadingMore = false;
    /** 切换页签或重新加载时加一，用于丢弃过期的请求结果 */
    private _version = 0;
    /** 打开的弹窗序号，用于丢弃过期的余额 */
    private _popVersion = 0;
    private _busy = false;

    onLoad() {
        if (this.buyPop) this.buyPop.node.active = false;
        this.backBtn?.node.on(Button.EventType.CLICK, () => { SceneNavigatorManager.back(); });
        this.recordBtn?.node.on(Button.EventType.CLICK, () => { void this.showBuyRecords(); });
        this.scrollView?.node.on(ScrollView.EventType.SCROLL_TO_BOTTOM, this.loadMore, this);
    }

    start() {
        const page = this.node.parent ?? this.node;
        this.emptyTip = this.emptyTip || (page.getComponentInChildren(EmptyTip)?.node ?? null);
        if (this.emptyTip) this.emptyTip.active = false;
        this.tabs = this.tabs || page.getComponentInChildren(FilterTabs);
        this.tabs?.setTabs(this._sources.map(source => ({
            title: source.title,
            onClick: () => this.switchSource(source),
        })), 0);
        void this.reload();
    }

    private switchSource(source: MarketSource) {
        if (this._source === source) return;
        this._source = source;
        this._entries = [];
        this.refreshList();
        void this.reload();
    }

    private get root(): Node {
        return this.node.parent ?? this.node;
    }

    private toast(message: string) {
        ToastManager.show(message);
    }

    // ================= 数据 =================

    /** 重新加载当前页签的第一页 */
    private async reload() {
        const version = ++this._version;
        this._hasMore = false;
        this._loadingMore = false;
        try {
            const page = await LoadingManager.run(() => this._source.load(1), '加载中');
            console.log('market data', page)
            if (!this.isValid || version !== this._version) return;
            this._page = 1;
            this._hasMore = page.hasMore;
            this._entries = page.entries;
            this.refreshList();
            this.scrollView?.stopAutoScroll();
            this.scrollView?.scrollToTop(0);
            if (this.emptyTip) this.emptyTip.active = page.entries.length === 0;
            void this.loadPrices(page.entries, version);
        } catch (err) {
            console.error('[Market] 加载商品失败', err);
            if (this.isValid && version === this._version) this.toast(`商品加载失败：${errorText(err)}`);
        }
    }

    /** 滚动到底部时加载下一页 */
    private async loadMore() {
        if (!this._hasMore || this._loadingMore) return;
        const version = this._version;
        this._loadingMore = true;
        try {
            const page = await this._source.load(this._page + 1);
            if (!this.isValid || version !== this._version) return;
            this._page++;
            this._hasMore = page.hasMore;
            // 翻页期间有新挂单时，前一页的数据会重复出现
            const shown = new Set(this._entries.map(entry => entry.id));
            const added = page.entries.filter(entry => !shown.has(entry.id));
            this._entries = this._entries.concat(added);
            this.refreshList();
            void this.loadPrices(added, version);
        } catch (err) {
            console.error('[Market] 加载下一页失败', err);
            if (this.isValid && version === this._version) this.toast(`加载更多失败：${errorText(err)}`);
        } finally {
            if (version === this._version) this._loadingMore = false;
        }
    }

    /** 价格要读代币精度，列表先显示，读到后再刷新 */
    private async loadPrices(entries: MarketEntry[], version: number) {
        const options = entries.map(entry => entry.options).reduce((all, list) => all.concat(list), []);
        try {
            await MarketPrice.load(options);
        } catch (err) {
            console.warn('[Market] 代币精度加载失败', err);
            if (this.isValid && version === this._version) this.toast(`价格加载失败：${errorText(err)}`);
        }
        if (this.isValid && version === this._version) this.refreshList();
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

    private toItemData(entry: MarketEntry): MarketData {
        const [first, second] = entry.options;
        const icon = first ? MarketPrice.iconOf(first) : null;
        return {
            id: entry.id,
            name: entry.name,
            desc: entry.cancelTask ? '我的挂单' : second ? `或 ${MarketPrice.text(second)}` : '',
            price: !first ? '暂不支持购买' : icon ? MarketPrice.amount(first) : MarketPrice.text(first),
            currencyIcon: icon,
            icon: entry.image ?? null,
            num: entry.stock,
        };
    }

    // ================= 购买记录 =================

    /** 打开购买记录弹窗，6-26 只包含官方商店的购买 */
    async showBuyRecords() {
        if (this._busy || this.buyPop?.isShowing) return;
        this._busy = true;
        try {
            const first = await LoadingManager.run(() => this._shop.loadRecords(1), '加载中');
            if (!this.isValid) return;

            let page = 1;
            let hasMore = first.hasMore;
            const shown = new Set(first.records.map(record => record.id));
            await ListPopupManager.show<BuyRecordData>({
                title: '官方商店购买记录',
                emptyText: '暂无购买记录',
                itemPrefabPath: BUY_RECORD_ITEM_PATH,
                items: first.records,
                onLoadMore: async () => {
                    if (!hasMore) return [];
                    try {
                        const next = await this._shop.loadRecords(page + 1);
                        page++;
                        hasMore = next.hasMore;
                        // 翻页期间有新记录入库时，前一页的数据会重复出现
                        const added = next.records.filter(record => !shown.has(record.id));
                        added.forEach(record => shown.add(record.id));
                        return added;
                    } catch (err) {
                        console.error('[Market] 加载更多购买记录失败', err);
                        if (this.isValid) this.toast(`加载更多失败：${errorText(err)}`);
                        return [];
                    }
                },
            });
        } catch (err) {
            console.error('[Market] 加载购买记录失败', err);
            if (this.isValid) this.toast(`购买记录加载失败：${errorText(err)}`);
        } finally {
            this._busy = false;
        }
    }

    // ================= 购买与撤单 =================

    /** 点击商品：重新查详情核价，自己的挂单走撤单，其余打开购买弹窗 */
    private async onItemClick(entry: MarketEntry | undefined) {
        if (!entry || this._busy || this.buyPop?.isShowing) return;
        this._busy = true;
        try {
            const latest = await LoadingManager.run(async () => {
                const detail = await this._source.detail(entry.id);
                if (detail && !detail.cancelTask) await MarketPrice.load(detail.options);
                return detail;
            }, '加载中');
            console.log('latest',latest)
            if (!this.isValid) return;
            if (!latest) {
                this.toast('商品已下架或已售出');
                void this.reload();
            } else if (latest.cancelTask) {
                await this.confirmCancel(latest);
            } else if (latest.options.length === 0) {
                this.toast('该商品暂不支持购买');
            } else {
                this.openBuyPop(latest);
            }
        } catch (err) {
            console.error('[Market] 查询商品详情失败', err);
            if (this.isValid) this.toast(`查询商品失败：${errorText(err)}`);
        } finally {
            this._busy = false;
        }
    }

    private async confirmCancel(entry: MarketEntry) {
        const stock = entry.stock ? `剩余的 ${entry.stock} 件会退回钱包。` : '资产会退回钱包。';
        const ok = await DialogManager.show({
            title: '撤销挂单',
            message: `${entry.name}\n这是你自己的挂单，不能购买。\n要撤单吗？${stock}`,
        });
        if (ok && this.isValid) await this.runTask(async () => entry.cancelTask!);
    }

    private openBuyPop(entry: MarketEntry) {
        if (!this.buyPop) {
            console.warn('[Market] 请在属性检查器中绑定 buyPop');
            return;
        }
        const { options } = entry;
        this.buyPop.show({
            name: entry.name,
            desc: entry.desc,
            icon: entry.image,
            maxCount: entry.maxCount,
            options: options.map(option => ({
                symbol: option.symbol,
                priceOf: count => MarketPrice.text(option, count),
            })),
        }, (index, count) => this.runTask(() => options[index].createTask(count)));

        const version = ++this._popVersion;
        void Promise.all(options.map(option => MarketPrice.balanceText(option))).then(texts => {
            if (this.isValid && version === this._popVersion) this.buyPop.setBalance(texts.join('　'));
        });
    }

    /** 执行一笔交易并提示结果；返回 true 表示成功或已提交 */
    private async runTask(createTask: () => Promise<MarketTask>): Promise<boolean> {
        try {
            const outcome = await LoadingManager.run(async () => MarketTx.run(await createTask(), this.root), '处理中');
            if (!this.isValid) return false;
            this.toast(outcome.message);
            if (outcome.status !== 'success' && outcome.status !== 'pending') return false;
            void TokenBalance.refresh();
            void this.reload();
            return true;
        } catch (err) {
            // 道具市场的试算失败会走到这里
            console.error('[Market] 发起交易失败', err);
            if (this.isValid) this.toast(errorText(err));
            return false;
        }
    }
}