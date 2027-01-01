/*
 * 【改动 2026-12-23】PVE 关卡
 * - 只在 PveBattleCmd 里新增指令：6、7、8、14、15、202，其余不变
 */
export default class CmdData {}

export enum CmdDataModel {
  NoNO = 0,
  LoginCmd = 1,
  HeroCmd = 2,
  ElvesCmd = 3,
  ArmsCmd = 4,
  PropCmd = 5,
  MarketCmd = 6,
  TradeTypeCmd = 7,
  ChainBizCmd = 8,
  BlindBoxCmd = 9,
  MiningCmd = 10,
  BattleCmd = 11,
  PveBattleCmd = 12,
  SystemCmd = 13,
  FormationCmd = 14,
  BagCmd = 15,
}

export enum LoginCmd {
  LoginVerifyProto = 0,
  LoginVerify = 1,
  RegisterVerify = 2,
  Logout = 3,
  Response = 4,
  SyncResource = 5,
}

export enum HeroCmd {
  QueryHeroAllPage = 0,
  QueryHeroAll = 1,
  QueryHeroEqualDataPage = 2,
  QueryHeroAction = 3,
  QueryHeroOne = 4,
  QueryHeroEqualData = 5,
  SetHeroAction = 6,
  SetHeroUpGrade = 7,
  SetHeroMerge = 8,
  SetHeroHatch = 9,
  SetHeroNickName = 10,
  SetHeroExp = 11,
  SetHeroHp = 12,
  // MintHero/BurnHero(13/14) 已移除：服务端不再代发合约，铸造/销毁走客户端钱包直签 + 扫链确认
}

export enum ElvesCmd {
  QueryElvesAllPage = 0,
  QueryElvesAll = 1,
  QueryElvesEqualDataPage = 2,
  QueryElvesOne = 3,
  QueryElvesEqualData = 4,
  // 按玩法场景查可选精灵（文档 12）
  QueryElvesByScene = 5,
}

export enum ArmsCmd {
  QueryArmsAllPage = 0,
  QueryArmsAll = 1,
  QueryArmsEqualDataPage = 2,
  QueryArmsOne = 3,
  QueryArmsEqualData = 4,
}

export enum PropCmd {
  QueryPropAllPage = 0,
  QueryPropAll = 1,
  QueryPropEqualDataPage = 2,
  QueryPropOne = 3,
  QueryPropEqualData = 4,
}

export enum MarketCmd {
  // 玩家市场 ERC721（文档 15）
  QueryGoodsAll = 0,
  QueryGoodsOne = 1,
  PrepareBuyGoods = 7,
  PrepareCancelGoods = 8,
  // 官方商店（文档 15）
  QueryShopGoodsAll = 2,
  QueryShopGoodsOne = 3,
  PrepareShopPurchase = 9,
  QueryShopPurchaseLogs = 26,
  // 官方商店和 ERC721 共用
  QueryMarketResult = 11,
  // 三个市场共用
  QueryMarketTypes = 13,
  // 道具市场 ERC1155（文档 16）
  QueryPropMarketOrders = 15,
  QueryPropMarketOrderDetail = 16,
  PreviewPropOrderCost = 20,
  PrepareBuyPropOrder = 21,
  PrepareCancelPropOrder = 22,
  QueryPropMarketResult = 24,
}

export enum TradeTypeCmd {
  QueryHeroTradeType = 0,
  QueryElvesTradeType = 1,
  QueryArmsTradeType = 2,
  QueryPropTradeType = 3,
}

export enum ChainBizCmd {
  QueryChainBiz = 0,
  DeleteChainBiz = 1,
  PushChainBiz = 2,
}

export enum BlindBoxCmd {
  HeroBlindBox = 0,
  ElvesBlindBox = 1,
  ArmsBlindBox = 2,
  PropBlindBox = 3,
  QueryBoxList = 4,
  QueryPurchaseLogPage = 5,
  QueryOpenLogPage = 6,
  QueryMyBlindBoxPage = 7,
  QueryOpenResult = 8,
  QueryBoxDetail = 9,
  QueryPurchaseResult = 10,
  QueryPurchasePreview = 11,
}

export enum MiningCmd {
  // 旧矿池接口，不参与精灵挖矿流程
  QueryMiningAll = 0,
  QueryMiningStaking = 1,
  QueryMiningProvide = 2,
  QueryMiningRewardConfig = 3,
  // 精灵挖矿
  QueryAvailableElves = 4,
  QueryMyElvesMining = 5,
  QueryMiningPendingReward = 6,
  QueryMiningSummary = 7,
  QueryMiningTxResult = 8,
  QueryMiningHistory = 9,
  QueryMiningContractInfo = 10,
  QueryMiningPoolList = 11,
  QueryMiningPoolDetail = 12,
  QueryCoolingElves = 13,
}

export enum BattleCmd {
  QueryBattleGroup = 0,
  QueryBattleHeroAll = 1,
  QueryBattleElvesAll = 2,
  QueryBattleTeamAll = 3,
  QueryBattleHeroLog = 4,
  QueryBattleElvesLog = 5,
  QueryBattleTeamLog = 6,
  QueryBattleTradeType = 7,
  // PVP 防守挑战（文档 25）
  QueryPvpSettlement = 9,
  /** 战斗回放（文档 26） */
  QueryPvpReplay = 10,
  QueryPvpPool = 12,
  QueryMyDefense = 13,
  QueryPvpConfig = 14,
  CheckPvpChallenge = 15,
  QueryPvpRecords = 16,
  CheckPvpDefense = 17,
}

export enum PveBattleCmd {
  CreatePveBattle = 0,
  JoinPveBattle = 1,
  NextRound = 2,
  SettlePveBattle = 3,
  QueryPveBattleRoom = 4,
  QuickFinishPveBattle = 5,
  // 关卡地图（文档 17）
  QueryChapterList = 6,
  QueryChapterMap = 7,
  QueryStageDetail = 8,
  CheckChallenge = 14,
  QueryBattleResult = 15,
  RoundResultPush = 200,
  BattleEndPush = 201,
  RewardConfirmPush = 202,
}

export enum SystemCmd {
  QueryContractConfigs = 0,
}

export enum FormationCmd {
  QueryFormation = 0,
  SaveFormation = 1,
  /** 已保存的布阵（只读），保留暂时无法出战的精灵 */
  QuerySavedFormation = 2,
}

/** 统一背包（只读） */
export enum BagCmd {
  QueryStats = 0,
  QueryPage = 1,
  QueryDetail = 2,
}