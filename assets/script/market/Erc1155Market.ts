import Erc1155MarketServiceNet from '../../serviceNet/Erc1155MarketServiceNet';
import type { PropOrder } from '../../serviceNet/Erc1155MarketServiceNet';
import type { MarketPayment } from '../../serviceNet/MarketServiceNet';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import { abiMethod, sameAddress } from '../common/ContractHelper';
import { multiplyUint } from '../common/utils/number';
import { abbreviateString } from '../common/utils/text';
import type { MarketTask } from './MarketTx';
import type { MarketEntry, MarketPage, MarketSource, PayOption } from './MarketTypes';

const BUY_ORDER = abiMethod('buyOrder', ['uint256', 'uint256'], [], 'payable');
const CANCEL_ORDER = abiMethod('cancelOrder', ['uint256']);
const PAGE_SIZE = 30;

/** 道具市场（ERC1155）：一笔挂单可以按件数分次购买（文档 16） */
export class Erc1155Market implements MarketSource {
    readonly title = '道具市场';

    /** 6-13 支付币种，key 为 tradeTypeId */
    private _payments: Map<string, MarketPayment> | null = null;

    async load(pageNum: number): Promise<MarketPage> {
        const [orders] = await Promise.all([
            Erc1155MarketServiceNet.queryOrders(pageNum, PAGE_SIZE),
            this.loadPayments(),
        ]);
        return { entries: orders.map(order => this.toEntry(order)), hasMore: orders.length >= PAGE_SIZE };
    }

    async detail(id: string): Promise<MarketEntry | null> {
        const [order] = await Promise.all([Erc1155MarketServiceNet.queryOrderDetail(id), this.loadPayments()]);
        return order.isOpen && order.remaining !== '0' ? this.toEntry(order) : null;
    }

    private async loadPayments() {
        if (this._payments) return;
        const payments = await Erc1155MarketServiceNet.queryPayments();
        this._payments = new Map(payments.map(p => [String(p.tradeTypeId), p] as [string, MarketPayment]));
    }

    private toEntry(order: PropOrder): MarketEntry {
        const { orderId, propId, remaining } = order;
        const option = this.pay(order);
        return {
            id: orderId,
            // 订单接口不返回道具名称
            name: `道具 #${propId}`,
            desc: `挂单编号：${orderId}\n卖家：${abbreviateString(order.sellerAddress, 6, 4)}`,
            options: option ? [option] : [],
            maxCount: Math.min(Number(remaining), Number.MAX_SAFE_INTEGER),
            stock: remaining,
            cancelTask: !sameAddress(order.sellerAddress, UserTokenManager.address) ? undefined : {
                key: `erc1155:cancel:${orderId}`,
                action: '撤单',
                service: 'PropMarketService',
                method: CANCEL_ORDER,
                args: [orderId],
                prepare: () => Erc1155MarketServiceNet.prepareCancelOrder(orderId),
                expect: { event: 'OrderCancelled', orderId },
            },
        };
    }

    /** 币种未开放或识别不出时返回 null，不允许购买 */
    private pay(order: PropOrder): PayOption | null {
        const payment = this._payments?.get(order.tradeTypeId);
        if (!payment) return null;
        const address = payment.tokenErc20 || '';
        const native = address ? /^0x0{40}$/i.test(address) : payment.isMainCoin === 1;
        if (!native && !address) return null;
        const token = native ? undefined : address;
        return {
            symbol: payment.symbol,
            price: order.unitPrice,
            token,
            createTask: count => this.createBuyTask(order, token, String(count)),
        };
    }

    /** 先用 6-20 试算，总价与玩家看到的一致才购买 */
    private async createBuyTask(order: PropOrder, token: string | undefined, quantity: string): Promise<MarketTask> {
        const { orderId, tradeTypeId, unitPrice } = order;
        const quote = await Erc1155MarketServiceNet.previewCost(orderId, quantity);
        const { cost } = quote;
        if (!quote.canBuy || quote.tradeTypeId !== tradeTypeId || cost !== multiplyUint(unitPrice, quantity)) {
            throw new Error('订单价格已变化，请重新打开购买窗口');
        }
        return {
            key: `erc1155:buy:${orderId}`,
            action: '购买',
            service: 'PropMarketService',
            method: BUY_ORDER,
            args: [orderId, quantity],
            pay: { amount: cost, token },
            prepare: () => Erc1155MarketServiceNet.prepareBuyOrder(orderId, quantity, tradeTypeId, cost),
            expect: { event: 'OrderSold', orderId, quantity, cost },
        };
    }
}
