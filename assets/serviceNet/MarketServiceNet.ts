import { parseLosslessJson } from "../common/util/LosslessJson";
import LogUtils from "../common/util/LogUtils";
import { CmdDataModel, MarketCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import UserTokenManager from "./mgr/UserTokenManager";
import { decodeResponseProto } from "./protocol/ResponseProto";
import ServiceNetBasic, { QueryOptions } from "./ServiceNetBasic";

/** 6-2 / 6-3 官方商品。价格为 "0" 表示不支持该币种 */
export interface MarketShopItem {
  /** 本地记录主键，业务接口一律用 itemId */
  id: number | string;
  itemId: number | string;
  name: string;
  priceErg: string;
  priceEra: string;
  itemType: number;
  active: boolean;
  propId: string;
  nftId: string;
}

/** 6-26 官方商城购买记录。编号、金额为十进制字符串，带 ? 的字段可能为 null */
export interface MarketPurchaseLog {
  /** 流水唯一编号，同一商品重复购买会有不同记录 */
  recordId: string;
  itemId: string;
  itemName?: string | null;
  itemType?: number | null;
  /** true 为 ERA，false 为 ERG，null 表示未记录 */
  useERA?: boolean | null;
  currency?: string | null;
  /** 关联商品的价格（最小单位），不是成交价快照；缺失时显示未知，不能当作 0 */
  amount?: string | null;
  txHash?: string | null;
  block?: string | null;
  /** 流水入库时间，毫秒 */
  createTime?: number | null;
}

/** 各预检接口返回的一步钱包交易 */
export interface MarketStep {
  chainId: number;
  from: string;
  to: string;
  method: string;
  data: string;
  value: string;
  /** true 仅授权，授权成功后用原参数重新预检 */
  approval: boolean;
  amount: string;
  currency: string;
}

/** 6-11 / 6-24 交易结果，SUCCESS 时附带事件名和对应编号 */
export interface MarketTxResult {
  status: "SUCCESS" | "PENDING" | "UNKNOWN" | "FAILED" | "NO_MATCH";
  event?: string;
  [field: string]: unknown;
}

/** 6-13 支付币种 */
export interface MarketPayment {
  tradeTypeId: number | string;
  /** 1 为原生币 */
  isMainCoin: number;
  symbol: string;
  tokenErc20?: string | null;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  token: string;
}

/** 预检要读链上数据，比普通查询慢 */
const REQUEST_TIMEOUT = 15000;

export function isUint(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value);
}

/**
 * 市场接口 cmd=6 的公共请求，以及官方商店接口（文档 15）。
 * 玩家市场见 Erc721MarketServiceNet，道具市场见 Erc1155MarketServiceNet。
 */
export default class MarketServiceNet extends ServiceNetBasic {
  private static registered: boolean = false;
  private static pendingRequests: Map<number, PendingRequest> = new Map();
  /** 回包不带请求标识，同一子命令排队，一次只发一个 */
  private static queues: Map<number, Promise<any>> = new Map();

  /** 最近一次 6-2 的结果 */
  public static shopList: MarketShopItem[] = [];

  public static registerHandlers(): void {
    if (MarketServiceNet.registered) return;
    MarketServiceNet.registered = true;
    [
      MarketCmd.QueryGoodsAll,
      MarketCmd.QueryGoodsOne,
      MarketCmd.PrepareBuyGoods,
      MarketCmd.PrepareCancelGoods,
      MarketCmd.QueryShopGoodsAll,
      MarketCmd.QueryShopGoodsOne,
      MarketCmd.PrepareShopPurchase,
      MarketCmd.QueryShopPurchaseLogs,
      MarketCmd.QueryMarketResult,
      MarketCmd.QueryMarketTypes,
      MarketCmd.QueryPropMarketOrders,
      MarketCmd.QueryPropMarketOrderDetail,
      MarketCmd.PreviewPropOrderCost,
      MarketCmd.PrepareBuyPropOrder,
      MarketCmd.PrepareCancelPropOrder,
      MarketCmd.QueryPropMarketResult,
    ].forEach((subCmd) => {
      HandleMgr.addHandler(CmdDataModel.MarketCmd, subCmd, (data: Uint8Array) => {
        MarketServiceNet.resolveRequest(subCmd, data);
      });
    });
  }

  /** 6-2 官方在售列表 */
  public static async queryShopGoodsAll(): Promise<MarketShopItem[]> {
    const list = await MarketServiceNet.request(MarketCmd.QueryShopGoodsAll, "官方商城列表");
    if (!Array.isArray(list) || !list.every(MarketServiceNet.isShopItem)) throw new Error("官方商城列表格式错误");
    return MarketServiceNet.shopList = list;
  }

  /** 6-3 官方商品详情，传 itemId；能查到已下架商品，购买前要看 active */
  public static async queryShopGoodsOne(itemId: number | string): Promise<MarketShopItem | null> {
    const item = await MarketServiceNet.request(MarketCmd.QueryShopGoodsOne, "官方商品详情", { id: itemId });
    if (item === null) return null;
    if (!MarketServiceNet.isShopItem(item) || String(item.itemId) !== String(itemId)) {
      throw new Error("官方商品详情格式错误");
    }
    return item;
  }

  /** 6-9 购买官方商品预检，amount 为所选币种的价格原值 */
  public static prepareShopPurchase(itemId: string, useERA: boolean, amount: string): Promise<MarketStep> {
    return MarketServiceNet.request(MarketCmd.PrepareShopPurchase, "购买商品预检", {
      data: JSON.stringify({ itemId, useERA, amount }),
    });
  }

  /** 6-26 我的官方商城购买记录；没有 total，返回条数不足 pageSize 即为末页 */
  public static async queryShopPurchaseLogs(pageNum: number, pageSize: number): Promise<MarketPurchaseLog[]> {
    const list = await MarketServiceNet.request(MarketCmd.QueryShopPurchaseLogs, "官方商城购买记录", {
      data: "{}", pageNum, pageSize,
    });
    if (!Array.isArray(list) || !list.every(log => isUint(log?.recordId) && isUint(log.itemId))) {
      throw new Error("官方商城购买记录格式错误");
    }
    return list;
  }

  /** 6-11 官方商店和 ERC721 的交易结果，授权交易的哈希不适用 */
  public static queryMarketResult(txHash: string): Promise<MarketTxResult> {
    return MarketServiceNet.requestResult(MarketCmd.QueryMarketResult, txHash);
  }

  /** 6-13 开放的支付币种 */
  public static async queryPayments(): Promise<MarketPayment[]> {
    const types = await MarketServiceNet.request(MarketCmd.QueryMarketTypes, "市场支付币种");
    if (!Array.isArray(types?.payments)) throw new Error("市场支付币种格式错误");
    return types.payments;
  }

  // ================= 公共请求 =================

  protected static async requestResult(subCmd: number, txHash: string): Promise<MarketTxResult> {
    const result = await MarketServiceNet.request(subCmd, "市场交易结果", { data: JSON.stringify({ txHash }) });
    if (typeof result?.status !== "string") throw new Error("市场交易结果格式错误");
    return result;
  }

  private static isShopItem(this: void, item: any): item is MarketShopItem {
    return !!item && isUint(String(item.itemId)) && isUint(item.priceErg) && isUint(item.priceEra);
  }

  protected static request(subCmd: number, tag: string, options?: QueryOptions): Promise<any> {
    MarketServiceNet.registerHandlers();
    const previous = MarketServiceNet.queues.get(subCmd) || Promise.resolve();
    const current = previous.catch((): void => undefined)
      .then(() => MarketServiceNet.sendRequest(subCmd, tag, options));
    MarketServiceNet.queues.set(subCmd, current);
    return current;
  }

  private static sendRequest(subCmd: number, tag: string, options?: QueryOptions): Promise<any> {
    if (!UserTokenManager.hasToken) return Promise.reject(new Error("请先登录钱包"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        MarketServiceNet.pendingRequests.delete(subCmd);
        reject(new Error(`${tag} 请求超时`));
      }, REQUEST_TIMEOUT);
      MarketServiceNet.pendingRequests.set(subCmd, { resolve, reject, timer, token: UserTokenManager.token });
      if (!this.query(CmdDataModel.MarketCmd, subCmd, tag, options)) {
        clearTimeout(timer);
        MarketServiceNet.pendingRequests.delete(subCmd);
        reject(new Error(`${tag} 请求发送失败，请检查网络连接`));
      }
    });
  }

  private static resolveRequest(subCmd: number, data: Uint8Array): void {
    const pending = MarketServiceNet.pendingRequests.get(subCmd);
    if (!pending) {
      LogUtils.warn(`[Market] 收到无对应请求的响应: 6-${subCmd}`);
      return;
    }
    clearTimeout(pending.timer);
    MarketServiceNet.pendingRequests.delete(subCmd);

    try {
      if (pending.token !== UserTokenManager.token) throw new Error("登录账户已变化，请重新打开商店");
      const response = decodeResponseProto(data);
      // 失败时 data 为空串；查不到详情时为字符串 "null"
      if (!response.success) throw new Error(response.msg || `市场请求失败 ${response.code ?? ""}`);
      pending.resolve(parseLosslessJson(response.data || "null"));
    } catch (err) {
      pending.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }
}
