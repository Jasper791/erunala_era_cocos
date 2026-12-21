import Erc721MarketServiceNet from '../../serviceNet/Erc721MarketServiceNet';
import type { MarketGoods } from '../../serviceNet/Erc721MarketServiceNet';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import { abiMethod, sameAddress } from '../common/ContractHelper';
import { abbreviateString } from '../common/utils/text';
import type { MarketEntry, MarketPage, MarketSource, PayOption } from './MarketTypes';

const BUY_GOODS = abiMethod('buyGoods', ['uint256'], [], 'payable');
const CANCEL_GOODS = abiMethod('cancelGoods', ['uint256']);
const NATIVE_SYMBOL = 'AIA';
const TYPE_NAME: Record<string, string> = { HERO: '英雄', ELVES: '精灵', ARMS: '装备' };

/** 玩家市场（ERC721）：每单一件 NFT（文档 15） */
export class Erc721Market implements MarketSource {
    readonly title = 'NFT 市场';

    async load(): Promise<MarketPage> {
        const goods = await Erc721MarketServiceNet.queryGoodsAll();
        return { entries: goods.map(item => this.toEntry(item)), hasMore: false };
    }

    async detail(id: string): Promise<MarketEntry | null> {
        const goods = await Erc721MarketServiceNet.queryGoodsOne(id);
        return goods && goods.isOpen === 0 ? this.toEntry(goods) : null;
    }

    private toEntry(goods: MarketGoods): MarketEntry {
        const goodsId = String(goods.goodsId);
        const type = goods.tokenTypeName || goods.tokenSymbol || 'NFT';
        const option = this.pay(goodsId, goods);
        return {
            id: String(goods.id),
            name: `${TYPE_NAME[type.toUpperCase()] ?? type} #${goods.tokenId}`,
            desc: `挂单编号：${goodsId}\n卖家：${abbreviateString(goods.sellerAddress, 6, 4)}`,
            options: option ? [option] : [],
            maxCount: 1,
            cancelTask: !sameAddress(goods.sellerAddress, UserTokenManager.address) ? undefined : {
                key: `erc721:cancel:${goodsId}`,
                action: '撤单',
                service: 'MarketService',
                method: CANCEL_GOODS,
                args: [goodsId],
                prepare: () => Erc721MarketServiceNet.prepareCancelGoods(goodsId),
                expect: { event: 'GoodsCancelled', goodsId },
            },
        };
    }

    /** 识别不出支付币种时返回 null，不允许购买 */
    private pay(goodsId: string, goods: MarketGoods): PayOption | null {
        const address = goods.tradeErc20 || '';
        const native = address ? /^0x0{40}$/i.test(address) : goods.tradeSymbol === NATIVE_SYMBOL;
        if (!native && !address) return null;
        const token = native ? undefined : address;
        const tradeTypeId = String(goods.tradeTypeId);
        return {
            symbol: goods.tradeSymbol || (native ? NATIVE_SYMBOL : '未知代币'),
            price: goods.amount,
            token,
            createTask: async () => ({
                key: `erc721:buy:${goodsId}`,
                action: '购买',
                service: 'MarketService',
                method: BUY_GOODS,
                args: [goodsId],
                pay: { amount: goods.amount, token },
                prepare: () => Erc721MarketServiceNet.prepareBuyGoods(goodsId, tradeTypeId, goods.amount),
                expect: { event: 'GoodsSold', goodsId },
            }),
        };
    }
}
