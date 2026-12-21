import { parseLosslessJson } from "../common/util/LosslessJson";
import LogUtils from "../common/util/LogUtils";
import { CmdDataModel, MarketCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import UserTokenManager from "./mgr/UserTokenManager";
import { decodeResponseProto } from "./protocol/ResponseProto";
import ServiceNetBasic, { QueryOptions } from "./ServiceNetBasic";

/** 6-0 / 6-1 玩家挂单。金额、编号都是链上原值，金额为最小单位 */
export interface MarketGoods {
  /** 挂单表主键，只用于 6-1 */
  id: number | string;
  /** 链上挂单编号，用于购买 */
  goodsId: number | string;
  tokenId: string;
  tokenSymbol: string;
  tokenTypeId: string;
  tradeTypeId: string;
  amount: string;
  /** 0 在售，1 关闭 */
  isOpen: number;
  tradeSymbol?: string | null;
  tokenTypeName?: string | null;
  tokenErc721?: string | null;
  /** 支付代币合约，原生币可能为零地址 */
  tradeErc20?: string | null;
  sellerAddress: string;
}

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

/** 6-7 / 6-9 预检返回的一步钱包交易 */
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

/** 6-11 交易结果 */
export interface MarketTxResult {
  status: "SUCCESS" | "PENDING" | "UNKNOWN" | "FAILED" | "NO_MATCH";
  event?: string;
  goodsId?: string | number;
  itemId?: string | number;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  token: string;
}

/** 预检要读链上数据，比普通查询慢 */
const REQUEST_TIMEOUT = 15000;

function isUint(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value);
}

/** 官方商城和玩家交易市场 cmd=6，见文档 15。盲盒不在这里，走 BlindBoxServiceNet */
export default class MarketServiceNet extends ServiceNetBasic {
  private static registered: boolean = false;
  private static pendingRequests: Map<number, PendingRequest> = new Map();
  /** 回包不带请求标识，同一子命令排队，一次只发一个 */
  private static queues: Map<number, Promise<any>> = new Map();

  /** 最近一次 6-0 的结果 */
  public static goodsList: MarketGoods[] = [];
  /** 最近一次 6-2 的结果 */
  public static shopList: MarketShopItem[] = [];

  public static registerHandlers(): void {
    if (MarketServiceNet.registered) return;
    MarketServiceNet.registered = true;
    [
      MarketCmd.QueryGoodsAll,
      MarketCmd.QueryGoodsOne,
      MarketCmd.QueryShopGoodsAll,
      MarketCmd.QueryShopGoodsOne,
      MarketCmd.PrepareBuyGoods,
      MarketCmd.PrepareShopPurchase,
      MarketCmd.QueryMarketResult,
    ].forEach((subCmd) => {
      HandleMgr.addHandler(CmdDataModel.MarketCmd, subCmd, (data: Uint8Array) => {
        MarketServiceNet.resolveRequest(subCmd, data);
      });
    });
  }

  /** 6-0 玩家市场在售列表，包含自己的挂单 */
  public static async queryGoodsAll(): Promise<MarketGoods[]> {
    const list = await MarketServiceNet.request(MarketCmd.QueryGoodsAll, "玩家市场列表");
    if (!Array.isArray(list) || !list.every(MarketServiceNet.isGoods)) throw new Error("玩家市场列表格式错误");
    return MarketServiceNet.goodsList = list;
  }

  /** 6-1 挂单详情，传列表的 id；已失效时返回 null */
  public static async queryGoodsOne(id: number | string): Promise<MarketGoods | null> {
    const goods = await MarketServiceNet.request(MarketCmd.QueryGoodsOne, "挂单详情", { id });
    if (goods === null) return null;
    if (!MarketServiceNet.isGoods(goods) || String(goods.id) !== String(id)) throw new Error("挂单详情格式错误");
    return goods;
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

  /** 6-7 购买玩家挂单预检，amount 为用户确认的价格 */
  public static prepareBuyGoods(goodsId: string, tradeTypeId: string, amount: string): Promise<MarketStep> {
    return MarketServiceNet.request(MarketCmd.PrepareBuyGoods, "购买挂单预检", {
      data: JSON.stringify({ goodsId, tradeTypeId, amount }),
    });
  }

  /** 6-9 购买官方商品预检，amount 为所选币种的价格原值 */
  public static prepareShopPurchase(itemId: string, useERA: boolean, amount: string): Promise<MarketStep> {
    return MarketServiceNet.request(MarketCmd.PrepareShopPurchase, "购买商品预检", {
      data: JSON.stringify({ itemId, useERA, amount }),
    });
  }

  /** 6-11 查询业务交易结果，授权交易的哈希不适用 */
  public static async queryMarketResult(txHash: string): Promise<MarketTxResult> {
    const result = await MarketServiceNet.request(MarketCmd.QueryMarketResult, "市场交易结果", {
      data: JSON.stringify({ txHash }),
    });
    if (typeof result?.status !== "string") throw new Error("市场交易结果格式错误");
    return result;
  }

  // ================= 内部 =================

  private static isGoods(this: void, goods: any): goods is MarketGoods {
    return !!goods && isUint(String(goods.id)) && isUint(String(goods.goodsId)) && isUint(goods.amount);
  }

  private static isShopItem(this: void, item: any): item is MarketShopItem {
    return !!item && isUint(String(item.itemId)) && isUint(item.priceErg) && isUint(item.priceEra);
  }

  private static request(subCmd: number, tag: string, options?: QueryOptions): Promise<any> {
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
