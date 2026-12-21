import { TOKEN_ADDRESS } from '../../common/config/contractConfig';
import type { TokenSymbol } from '../../common/config/contractConfig';
import MarketServiceNet from '../../serviceNet/MarketServiceNet';
import type { MarketShopItem } from '../../serviceNet/MarketServiceNet';
import SystemServiceNet from '../../serviceNet/SystemServiceNet';
import { abiMethod } from '../common/ContractHelper';
import type { MarketEntry, MarketPage, MarketSource, PayOption } from './MarketTypes';

const PURCHASE_ITEM = abiMethod('purchaseItem', ['uint256', 'bool']);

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

    private toEntry(item: MarketShopItem): MarketEntry {
        const itemId = String(item.itemId);
        return {
            id: itemId,
            name: item.name || `商品 #${itemId}`,
            desc: `商品编号：${itemId}`,
            // 价格为 0 表示不支持该币种
            options: [this.pay(itemId, 'ERG', item.priceErg), this.pay(itemId, 'ERA', item.priceEra)]
                .filter(option => option.price !== '0'),
            maxCount: 1,
        };
    }

    private pay(itemId: string, symbol: TokenSymbol, price: string): PayOption {
        const useERA = symbol === 'ERA';
        // 优先用 13-0 下发的地址
        const token = SystemServiceNet.getContractAddress(symbol) || TOKEN_ADDRESS[symbol];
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
