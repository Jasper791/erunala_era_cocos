import MarketServiceNet, { isUint } from "./MarketServiceNet";
import type { MarketStep } from "./MarketServiceNet";
import { MarketCmd } from "./mgr/CmdData";

/** 6-0 / 6-1 玩家挂单。金额、编号都是链上原值，金额为最小单位 */
export interface MarketGoods {
  /** 挂单表主键，只用于 6-1 */
  id: number | string;
  /** 链上挂单编号，用于购买和撤单 */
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

function isGoods(goods: any): goods is MarketGoods {
  return !!goods && isUint(String(goods.id)) && isUint(String(goods.goodsId)) && isUint(goods.amount);
}

/** 玩家市场（ERC721：英雄、精灵、装备），见文档 15 */
export default class Erc721MarketServiceNet extends MarketServiceNet {
  /** 最近一次 6-0 的结果 */
  public static goodsList: MarketGoods[] = [];

  /** 6-0 在售列表，包含自己的挂单，不分页 */
  public static async queryGoodsAll(): Promise<MarketGoods[]> {
    const list = await this.request(MarketCmd.QueryGoodsAll, "玩家市场列表");
    if (!Array.isArray(list) || !list.every(isGoods)) throw new Error("玩家市场列表格式错误");
    return this.goodsList = list;
  }

  /** 6-1 挂单详情，传列表的 id；已失效时返回 null */
  public static async queryGoodsOne(id: number | string): Promise<MarketGoods | null> {
    const goods = await this.request(MarketCmd.QueryGoodsOne, "挂单详情", { id });
    if (goods === null) return null;
    if (!isGoods(goods) || String(goods.id) !== String(id)) throw new Error("挂单详情格式错误");
    return goods;
  }

  /** 6-7 购买预检，amount 为用户确认的价格 */
  public static prepareBuyGoods(goodsId: string, tradeTypeId: string, amount: string): Promise<MarketStep> {
    return this.request(MarketCmd.PrepareBuyGoods, "购买挂单预检", {
      data: JSON.stringify({ goodsId, tradeTypeId, amount }),
    });
  }

  /** 6-8 撤单预检，仅卖家可撤 */
  public static prepareCancelGoods(goodsId: string): Promise<MarketStep> {
    return this.request(MarketCmd.PrepareCancelGoods, "撤单预检", { data: JSON.stringify({ goodsId }) });
  }
}
