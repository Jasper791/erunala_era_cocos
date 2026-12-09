import { CmdDataModel, MarketCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import ResponseHelper from "./mgr/ResponseHelper";
import ServiceNetBasic, { QueryOptions } from "./ServiceNetBasic";

export default class MarketServiceNet extends ServiceNetBasic {
  private static registered: boolean = false;

  /** NFT 市场在售商品列表（goods + 关联 trade_type/token_type join） */
  public static goodsList: any[] = [];
  /** 单个 NFT 商品详情 */
  public static goodsOne: any = null;
  /** GameShop 游戏内商品列表（shop_item 表） */
  public static shopList: any[] = [];
  /** 单个 GameShop 商品详情 */
  public static shopOne: any = null;

  public static registerHandlers(): void {
    if (MarketServiceNet.registered) return;
    MarketServiceNet.registered = true;

    HandleMgr.addHandler(CmdDataModel.MarketCmd, MarketCmd.QueryGoodsAll, (data: Uint8Array) => {
      const list = ResponseHelper.parseList(data, "Market.queryGoodsAll");
      if (list) MarketServiceNet.goodsList = list;
    });
    HandleMgr.addHandler(CmdDataModel.MarketCmd, MarketCmd.QueryGoodsOne, (data: Uint8Array) => {
      const obj = ResponseHelper.parse(data, "Market.queryGoodsOne");
      if (obj) MarketServiceNet.goodsOne = obj;
    });
    HandleMgr.addHandler(CmdDataModel.MarketCmd, MarketCmd.QueryShopGoodsAll, (data: Uint8Array) => {
      const list = ResponseHelper.parseList(data, "Market.queryShopGoodsAll");
      if (list) MarketServiceNet.shopList = list;
    });
    HandleMgr.addHandler(CmdDataModel.MarketCmd, MarketCmd.QueryShopGoodsOne, (data: Uint8Array) => {
      const obj = ResponseHelper.parse(data, "Market.queryShopGoodsOne");
      if (obj) MarketServiceNet.shopOne = obj;
    });
  }

  public static queryGoodsAll(opts?: QueryOptions): void {
    MarketServiceNet.registerHandlers();
    this.query(CmdDataModel.MarketCmd, MarketCmd.QueryGoodsAll, "查询 NFT 市场在售商品", opts);
  }

  public static queryGoodsOne(id: number | string): void {
    MarketServiceNet.registerHandlers();
    this.query(CmdDataModel.MarketCmd, MarketCmd.QueryGoodsOne, "查询单个 NFT 商品", { id });
  }

  public static queryShopGoodsAll(opts?: QueryOptions): void {
    MarketServiceNet.registerHandlers();
    this.query(CmdDataModel.MarketCmd, MarketCmd.QueryShopGoodsAll, "查询 GameShop 游戏内商品", opts);
  }

  public static queryShopGoodsOne(id: number | string): void {
    MarketServiceNet.registerHandlers();
    this.query(CmdDataModel.MarketCmd, MarketCmd.QueryShopGoodsOne, "查询单个 GameShop 商品", { id });
  }
}