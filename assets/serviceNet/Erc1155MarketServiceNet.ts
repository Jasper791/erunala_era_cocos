import MarketServiceNet, { isUint } from "./MarketServiceNet";
import type { MarketStep, MarketTxResult } from "./MarketServiceNet";
import { MarketCmd } from "./mgr/CmdData";

/** 6-15 列表行和 6-16 详情共有的字段。编号、数量、金额都是十进制字符串 */
export interface PropOrder {
  orderId: string;
  propId: string;
  sellerAddress: string;
  /** 每件单价，最小单位 */
  unitPrice: string;
  /** 最初托管的件数 */
  totalAmount: string;
  /** 剩余可买件数 */
  remaining: string;
  tradeTypeId: string;
}

/** 6-16 链上详情 */
export interface PropOrderDetail extends PropOrder {
  /** 挂单时固定的手续费百分数，已包含在价格里 */
  feeSnap: number;
  isOpen: boolean;
}

/** 6-20 购买试算 */
export interface PropOrderQuote {
  orderId: string;
  quantity: string;
  unitPrice: string;
  tradeTypeId: string;
  /** 买家支付总额，原样传给 6-21，不要再加手续费 */
  cost: string;
  canBuy: boolean;
}

function isOrder(order: any): order is PropOrder {
  return !!order && [order.orderId, order.propId, order.unitPrice, order.remaining, order.tradeTypeId].every(isUint);
}

/** 道具市场（ERC1155），一笔挂单可以分次购买，见文档 16 */
export default class Erc1155MarketServiceNet extends MarketServiceNet {
  /** 6-15 在售列表，包含自己的挂单；没有 total，返回条数不足 pageSize 即为末页 */
  public static async queryOrders(pageNum: number, pageSize: number): Promise<PropOrder[]> {
    const list = await this.request(MarketCmd.QueryPropMarketOrders, "道具市场列表", { data: "{}", pageNum, pageSize });
    if (!Array.isArray(list) || !list.every(isOrder)) throw new Error("道具市场列表格式错误");
    return list;
  }

  /** 6-16 链上订单详情 */
  public static async queryOrderDetail(orderId: string): Promise<PropOrderDetail> {
    const order = await this.request(MarketCmd.QueryPropMarketOrderDetail, "道具订单详情", {
      data: JSON.stringify({ orderId }),
    });
    if (!isOrder(order) || order.orderId !== orderId) throw new Error("道具订单详情格式错误");
    return order as PropOrderDetail;
  }

  /** 6-20 购买试算，改变件数需要重新试算 */
  public static async previewCost(orderId: string, quantity: string): Promise<PropOrderQuote> {
    const quote = await this.request(MarketCmd.PreviewPropOrderCost, "道具购买试算", {
      data: JSON.stringify({ orderId, quantity }),
    });
    if (quote?.orderId !== orderId || quote.quantity !== quantity || !isUint(quote.cost)) {
      throw new Error("道具购买试算格式错误");
    }
    return quote;
  }

  /** 6-21 购买预检，amount 为试算返回的 cost */
  public static prepareBuyOrder(
    orderId: string, quantity: string, tradeTypeId: string, amount: string,
  ): Promise<MarketStep> {
    return this.request(MarketCmd.PrepareBuyPropOrder, "购买道具预检", {
      data: JSON.stringify({ orderId, quantity, tradeTypeId, amount }),
    });
  }

  /** 6-22 撤单预检，整单撤回剩余道具 */
  public static prepareCancelOrder(orderId: string): Promise<MarketStep> {
    return this.request(MarketCmd.PrepareCancelPropOrder, "道具撤单预检", { data: JSON.stringify({ orderId }) });
  }

  /** 6-24 道具市场的交易结果 */
  public static queryOrderResult(txHash: string): Promise<MarketTxResult> {
    return this.requestResult(MarketCmd.QueryPropMarketResult, txHash);
  }
}
