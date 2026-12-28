import { TOKEN_ADDRESS } from '../../common/config/contractConfig';
import type { TokenSymbol } from '../../common/config/contractConfig';
import MarketServiceNet from '../../serviceNet/MarketServiceNet';
import type { MarketPurchaseLog, MarketShopItem } from '../../serviceNet/MarketServiceNet';
import SystemServiceNet from '../../serviceNet/SystemServiceNet';
import type { BuyRecordData } from '../../resources/prefab-resource/market/buy-record-item/BuyRecordItem';
import { abiMethod } from '../common/ContractHelper';
import MarketPrice from './MarketPrice';
import type { PriceInfo } from './MarketPrice';
import type { MarketEntry, MarketPage, MarketSource, PayOption } from './MarketTypes';

const PURCHASE_ITEM = abiMethod('purchaseItem', ['uint256', 'bool']);
const RECORD_PAGE_SIZE = 30;

/** 优先用 13-0 下发的地址 */
function tokenOf(symbol: TokenSymbol): string {
    return SystemServiceNet.getContractAddress(symbol) || TOKEN_ADDRESS[symbol];
}

/** 官方商店：每次买一件，ERA / ERG 二选一支付（文档 15） */
export class ShopMarket implements MarketSource {
    readonly title = '官方商店';

    async load(): Promise<MarketPage> {
        const items = await MarketServiceNet.queryShopGoodsAll();
        return { entries: items.map(item => this.toEntry(item)), hasMore: false };
    }

    async detail(id: string): Promise<MarketEntry | null> {
        const item = await MarketServiceNet.queryShopGoodsOne(id);
        return item?.active ? this.toEntry(item) : null;
    }

    /** 我的购买记录（6-26） */
    async loadRecords(pageNum: number): Promise<{ records: BuyRecordData[]; hasMore: boolean }> {
        const logs = await MarketServiceNet.queryShopPurchaseLogs(pageNum, RECORD_PAGE_SIZE);
        const prices = logs.map(log => this.priceOf(log));
        try {
            await MarketPrice.load(prices.filter((price): price is PriceInfo => !!price));
        } catch (err) {
            console.warn('[ShopMarket] 代币精度加载失败', err);   // 金额显示占位，不影响其他内容
        }
        return {
            records: logs.map((log, i) => ({
                id: log.recordId,
                time: log.createTime,
                name: log.itemName || `商品 #${log.itemId}`,
                num: 1,   // 官方商店每次买一件
                price: `商品价格：${prices[i] ? MarketPrice.text(prices[i]) : '未知'}`,
            })),
            hasMore: logs.length >= RECORD_PAGE_SIZE,
        };
    }

    /** 币种或金额缺失时返回 null，不能按 0 显示 */
    private priceOf(log: MarketPurchaseLog): PriceInfo | null {
        const symbol = log.currency || (log.useERA === true ? 'ERA' : log.useERA === false ? 'ERG' : '');
        if (!log.amount || (symbol !== 'ERA' && symbol !== 'ERG')) return null;
        return { symbol, price: log.amount, token: tokenOf(symbol) };
    }

    private toEntry(item: MarketShopItem): MarketEntry {
        const itemId = String(item.itemId);
        return {
            id: itemId,
            name: item.name || `商品 #${itemId}`,
            desc: `商品编号：${itemId}`,
            image: item.image || undefined,
            // 价格为 0 表示不支持该币种
            options: [this.pay(itemId, 'ERG', item.priceErg), this.pay(itemId, 'ERA', item.priceEra)]
                .filter(option => option.price !== '0'),
            maxCount: 1,
        };
    }

    private pay(itemId: string, symbol: TokenSymbol, price: string): PayOption {
        const useERA = symbol === 'ERA';
        const token = tokenOf(symbol);
        return {
            symbol,
            price,
            token,
            createTask: async () => ({
                key: `shop:buy:${itemId}`,
                action: '购买',
                service: 'GameShop',
                method: PURCHASE_ITEM,
                args: [itemId, useERA],
                pay: { amount: price, token },
                prepare: () => MarketServiceNet.prepareShopPurchase(itemId, useERA, price),
                expect: { event: 'ItemPurchased', itemId },
            }),
        };
    }
}
