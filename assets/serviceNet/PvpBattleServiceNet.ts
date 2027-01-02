import { parseLosslessJson } from "../common/util/LosslessJson";
import LogUtils from "../common/util/LogUtils";
import { BattleCmd, CmdDataModel } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import UserTokenManager from "./mgr/UserTokenManager";
import { decodeResponseProto } from "./protocol/ResponseProto";
import type { PveInt64 } from "./pve/PveBattleEvent";
import ServiceNetBasic from "./ServiceNetBasic";

/*
 * PVP 防守挑战接口（文档 25-PVP-V2，模块 11）和战斗回放（文档 26，11-10）。分组匹配（TEAM_V2、11-18）没有界面，还没接。
 * 金额都是展示用的十进制字符串，不是最小单位；编号用字符串，不要转成数字。
 */

/** 预检查要读链上数据，比普通接口慢 */
const REQUEST_TIMEOUT = 15000;

/** 玩法：DEFENSE 防守桌，TEAM_V2 分组匹配 */
export type PvpPoolType = "DEFENSE" | "TEAM_V2";

export interface PvpPage<T> {
  pageNum: number;
  pageSize: number;
  /** 总记录数 */
  total: number;
  list: T[];
}

/** 币种 */
export interface PvpCoin {
  tradeTypeId: string;
  symbol: string;
  /** 为空表示原生币 */
  tokenAddress?: string | null;
  decimals: number;
}

/** 报价 */
export interface PvpQuote extends PvpCoin {
  /** 单方报名费 */
  entryFee: string;
  /** 手续费百分数，5 表示 5% */
  feeRate: number;
  platformFee: string;
  /** 双方报名费之和减手续费 */
  winnerAmount: string;
  winProfit: string;
  loseProfit: string;
}

/** 精灵卡，除编号和顺序外都可能为空 */
export interface PvpElves {
  elvesId: string;
  position: number;
  row?: number | null;
  clo?: number | null;
  /** 精灵类型，对应 elves-resource/<elvesType> */
  elvesType?: number | null;
  name?: string | null;
  image?: string | null;
  /** 稀有层级，不能直接当 S+ 等品质，品质看 quality */
  rarityTier?: number | null;
  mintQuality?: number | null;
  quality?: string | null;
  career?: string | null;
  /** 五行，和 3-5 选宠接口一致：0 金 ~ 4 土 */
  attr?: number | null;
  star?: number | null;
  lv?: number | null;
  power?: string | null;
}

/** 11-12 挑战池里的一个对手 */
export interface PvpPoolEntry extends PvpQuote {
  poolType: PvpPoolType;
  /** 仅 DEFENSE */
  tableId?: string | null;
  /** 仅 TEAM_V2 */
  battleId?: string | null;
  groupId?: string | null;
  heroId?: string | null;
  address: string;
  avatar: string;
  totalPower: string;
  elves: PvpElves[];
  nextChallengeBlock: string;
  /** 距可再次挑战的区块数，0 表示没有冷却 */
  cooldownBlocks: number;
  canChallenge: boolean;
}

export interface PvpPoolPageData extends PvpPage<PvpPoolEntry> {
  unlimited: boolean;
  /** 排除冷却中的桌后，可挑战的数量 */
  challengeableTotal: number;
}

/** 11-16 一条战绩，都是登录钱包的视角 */
export interface PvpBattleRecord extends PvpCoin {
  recordId: string;
  poolType: PvpPoolType;
  /** ATTACK 挑战别人、DEFENSE 被挑战、TEAM 分组对战 */
  role: "ATTACK" | "DEFENSE" | "TEAM";
  tableId?: string | null;
  firstBattleId?: string | null;
  secondBattleId?: string | null;
  groupId?: string | null;
  winnerAddress: string;
  opponentAddress: string;
  sameWallet: boolean;
  /** 1 胜、2 负、0 双方是同一钱包，无法判定 */
  result: number;
  entryFee: string;
  platformFee: string;
  prize: string;
  /** 净收益，输为负数 */
  netProfit: string;
  seed: string;
  transactionHash: string;
  /** 毫秒 */
  createTime: number;
  /** 为 true 才能查 11-10 回放 */
  replayReady: boolean;
}

/** 11-9 结算结果；还没有结果时只有 status */
export interface PvpSettlement extends Partial<PvpBattleRecord> {
  status: "SETTLED" | "PENDING" | "INVALID_HASH" | "UNAVAILABLE" | string;
}

/** 11-10 回放里的一个单位；名称、等级等来自当时的卡片，可能为空 */
export interface PvpReplayUnit {
  /** 场内唯一键，我方 P_1、对方 E_1，动作只用它定位 */
  uid: string;
  row: number;
  col: number;
  /** 1 英雄，2 精灵，0 无法区分 */
  unitType: number;
  /** NFT 编号 */
  unitId: string;
  hp: PveInt64;
  maxHp: PveInt64;
  /** 终局血量，0 表示阵亡 */
  finalHp: PveInt64;
  templateId?: string | null;
  name?: string | null;
  lv?: number | null;
  star?: number | null;
}

export enum PvpReplayEventType {
  /** 伤害，含闪避、格挡 */
  Damage = 1,
  Heal = 2,
  /** 控制、减益或技能提示 */
  Effect = 3,
}

/** 11-10 的一个动作，按数组顺序播放，不能重排 */
export interface PvpReplayEvent {
  step: number;
  eventType: PvpReplayEventType;
  damage: PveInt64;
  heal: PveInt64;
  /** 我方截至这一步的累计伤害 */
  totalDamage: PveInt64;
  attackerUid: string;
  /** 无法确认时不返回 */
  attackerNewHp?: PveInt64 | null;
  /** 敌方单体、自身、发起者全队、发起者对方全队 */
  targetType: "SINGLE" | "SELF" | "ALL_ALLIES" | "ALL_ENEMIES";
  targetUids: string[];
  /** 群体动作没有单体目标，也没有目标血量 */
  defenderUid?: string | null;
  defenderNewHp?: PveInt64 | null;
  dodged: boolean;
  crit: boolean;
  blocked: boolean;
  skillTriggered: boolean;
  stunned: boolean;
  activeDamage: boolean;
  debuff: boolean;
}

/** 11-10 完整战报，已经按登录钱包的视角转换，不要再交换双方 */
export interface PvpReplay {
  status: string;
  transactionHash: string;
  battleType: PvpPoolType;
  /** 1 为 players 胜，2 为 enemies 胜 */
  winner: number;
  sameWallet: boolean;
  totalRounds: number;
  totalDamage: PveInt64;
  /** 缺少任一单位的战力时不返回 */
  playerPower?: string | null;
  enemyPower?: string | null;
  players: PvpReplayUnit[];
  enemies: PvpReplayUnit[];
  rounds: Array<{ round: number; events: PvpReplayEvent[] }>;
}

/** 11-10 不能播放时的提示 */
const REPLAY_ERRORS: Record<string, string> = {
  INVALID_HASH: "交易哈希无效",
  PENDING: "战报还在同步，请稍后再试",
  UNAVAILABLE: "回放服务暂不可用，请稍后再试",
  REPLAY_UNAVAILABLE: "这场战斗没有回放",
  DECODE_FAILED: "战报解析失败，无法回放",
};

/** 11-13 我的防守布阵 */
export interface PvpMyDefense extends Partial<PvpQuote> {
  /** 是否有在架桌，历史桌为 false */
  hasDefense: boolean;
  active: boolean;
  status: "NONE" | "ACTIVE" | "LOST" | "CLOSED";
  canRecreate: boolean;
  elves: PvpElves[];
  /** 以下字段从未发布过时不返回 */
  tableId?: string;
  totalPower?: string;
  deposit?: string;
  canUpdateFee?: boolean;
  canClose?: boolean;
  challengeCount?: number;
  winCount?: number;
  loseCount?: number;
  totalProfit?: string;
}

/** 11-14 的支付币种，每个币种有自己的报名费规则；不能建桌时规则字段可能为空 */
export interface PvpTradeType extends PvpCoin {
  /** 是否允许建桌和调价 */
  canCreate: boolean;
  /** 快捷报名费 */
  feeOptions?: string[] | null;
  /** 是否可以输入快捷金额以外的报名费 */
  allowCustomFee?: boolean | null;
  /** 报名费上下限，包含边界；为空表示不限 */
  minEntryFee?: string | null;
  maxEntryFee?: string | null;
}

/** 11-14 玩法配置，只列出用到的字段。全局的 feeOptions、allowCustomFee 是旧版字段，不要再用 */
export interface PvpConfig {
  /** 新建桌的手续费百分数 */
  defenseFeeRate: number;
  /** 开放的支付币种，已按后台配置的顺序排好 */
  tradeTypes: PvpTradeType[];
  /** 当前网络的合约地址 */
  contracts?: { FormationStorage?: string; DefenseService?: string } | null;
}

/** 11-15 / 11-17 预检查结果 */
export interface PvpCheck extends PvpQuote {
  tableId?: string | null;
  oldEntryFee: string;
  needPay: string;
  willRefund: string;
  myPower?: string | null;
  opponentPower?: string | null;
  /** 需要先把阵容同步到链上 */
  needSyncFormation: boolean;
  balanceEnough: boolean;
  needApprove: boolean;
  /** 授权目标，也是业务交易的合约地址 */
  spender: string;
  /** 仅 11-15 */
  canChallenge?: boolean;
  /** 仅 11-17 */
  canSubmit?: boolean;
  reason: string;
  contractMethod: string;
}

export type PvpDefenseOperation = "CREATE" | "UPDATE_FEE" | "CLOSE";

/** 出战精灵和站位，行列都是 1~3 */
export interface PvpUnit {
  unitId: string;
  row: number;
  clo: number;
}

const CONTRACT_METHOD: Record<PvpDefenseOperation, string> = {
  CREATE: "createTable", UPDATE_FEE: "updateEntryFee", CLOSE: "closeTable",
};

/** 三个数组按下标对应 */
function unitsData(units: PvpUnit[]) {
  return { elvesIds: units.map(u => u.unitId), elvesRows: units.map(u => u.row), elvesClos: units.map(u => u.clo) };
}

/** 回包是否属于这次预检查：接口没返回的字段不比较 */
function isCheckOf(body: any, method: string, tableId?: string): boolean {
  return (!body.contractMethod || body.contractMethod === method)
    && (!tableId || !body.tableId || String(body.tableId) === tableId);
}

/** 11-9、11-10 的回包是数组，核对是不是这笔交易的 */
function isListOf(list: any[], transactionHash: string): boolean {
  return list.every(item => !item?.transactionHash
    || String(item.transactionHash).toLowerCase() === transactionHash.toLowerCase());
}

interface RequestOptions {
  data?: object;
  pageNum?: number;
  pageSize?: number;
  /** 数据格式是否正确 */
  valid: (body: any) => boolean;
  /** 回包是否属于这次请求 */
  match?: (body: any) => boolean;
}

interface PendingRequest extends RequestOptions {
  tag: string;
  token: string;
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export default class PvpBattleServiceNet extends ServiceNetBasic {
  private static handled: Set<number> = new Set();
  private static pendingRequests: Map<number, PendingRequest> = new Map();
  /** 回包不带请求标识，同一接口必须排队，一次只发一个 */
  private static queues: Map<number, Promise<any>> = new Map();

  /** 11-12 挑战池，pageNum 从 1 开始 */
  public static queryPool(pageNum = 1, pageSize = 20, poolType: PvpPoolType | "ALL" = "DEFENSE"): Promise<PvpPoolPageData> {
    return PvpBattleServiceNet.requestPage(BattleCmd.QueryPvpPool, "挑战池", pageNum, pageSize, { poolType });
  }

  /** 11-16 战绩，包含主动挑战和被挑战，pageNum 从 1 开始 */
  public static queryRecords(pageNum = 1, pageSize = 20): Promise<PvpPage<PvpBattleRecord>> {
    return PvpBattleServiceNet.requestPage(BattleCmd.QueryPvpRecords, "挑战记录", pageNum, pageSize, {});
  }

  /** 11-9 按业务交易哈希查结算结果，还没扫到链上交易时 status 为 PENDING */
  public static querySettlement(transactionHash: string): Promise<PvpSettlement[]> {
    return PvpBattleServiceNet.request(BattleCmd.QueryPvpSettlement, "挑战结果", {
      data: { transactionHash },
      valid: body => Array.isArray(body),
      match: list => isListOf(list, transactionHash),
    });
  }

  /** 11-10 按结算交易哈希查完整战报；不能播放时抛错，错误信息可以直接显示 */
  public static async queryReplay(transactionHash: string): Promise<PvpReplay> {
    const list: PvpReplay[] = await PvpBattleServiceNet.request(BattleCmd.QueryPvpReplay, "战斗回放", {
      data: { transactionHash },
      valid: body => Array.isArray(body),
      match: body => isListOf(body, transactionHash),
    });
    const replay = list[0];
    if (!replay) throw new Error("没有找到战报");
    if (replay.status !== "READY") throw new Error(REPLAY_ERRORS[replay.status] ?? "暂时无法回放");
    // 旧版战斗也会返回 READY，但格式不同
    if (!replay.battleType || !Array.isArray(replay.players) || !Array.isArray(replay.enemies) || !Array.isArray(replay.rounds)) {
      throw new Error("不支持回放旧版战斗");
    }
    return replay;
  }

  /** 11-13 我的防守布阵 */
  public static queryMyDefense(): Promise<PvpMyDefense> {
    return PvpBattleServiceNet.request(BattleCmd.QueryMyDefense, "防守布阵", {
      valid: body => typeof body?.hasDefense === "boolean",
    });
  }

  /** 11-14 玩法配置 */
  public static queryConfig(): Promise<PvpConfig> {
    return PvpBattleServiceNet.request(BattleCmd.QueryPvpConfig, "PVP 配置", {
      valid: body => Array.isArray(body?.tradeTypes),
    });
  }

  /** 11-15 挑战防守桌前的检查，expectedEntryFee 为玩家看到的报名费，和最新报价不一致时接口会拒绝 */
  public static checkChallenge(tableId: string, expectedEntryFee: string, units: PvpUnit[]): Promise<PvpCheck> {
    return PvpBattleServiceNet.request(BattleCmd.CheckPvpChallenge, "挑战检查", {
      data: { poolType: "DEFENSE", tableId, expectedEntryFee, ...unitsData(units) },
      valid: body => typeof body?.canChallenge === "boolean",
      match: body => isCheckOf(body, "challenge", tableId),
    });
  }

  /** 11-17 发布、调价、下架前的检查；发布时传阵容 */
  public static checkDefense(
    operation: PvpDefenseOperation,
    data: { tableId?: string; tradeTypeId?: string; entryFee?: string },
    units?: PvpUnit[],
  ): Promise<PvpCheck> {
    return PvpBattleServiceNet.request(BattleCmd.CheckPvpDefense, "防守检查", {
      data: { operation, ...data, ...(units ? unitsData(units) : {}) },
      valid: body => typeof body?.canSubmit === "boolean",
      match: body => isCheckOf(body, CONTRACT_METHOD[operation], data.tableId),
    });
  }

  // ================= 内部 =================

  private static requestPage(
    subCmd: BattleCmd, tag: string, pageNum: number, pageSize: number, data: object,
  ): Promise<any> {
    return PvpBattleServiceNet.request(subCmd, tag, {
      data, pageNum, pageSize,
      valid: page => Array.isArray(page?.list) && Number.isSafeInteger(page.total),
      match: page => page.pageNum === pageNum,
    });
  }

  private static request(subCmd: BattleCmd, tag: string, options: RequestOptions): Promise<any> {
    const net = PvpBattleServiceNet;
    if (!net.handled.has(subCmd)) {
      net.handled.add(subCmd);
      HandleMgr.addHandler(CmdDataModel.BattleCmd, subCmd, (d: Uint8Array) => net.resolveRequest(subCmd, d));
    }
    const previous = net.queues.get(subCmd) || Promise.resolve();
    const current = previous.catch((): void => undefined)
      .then(() => net.sendRequest(subCmd, tag, options));
    net.queues.set(subCmd, current);
    return current;
  }

  private static sendRequest(subCmd: BattleCmd, tag: string, options: RequestOptions): Promise<any> {
    if (!UserTokenManager.hasToken) return Promise.reject(new Error("请先登录钱包"));
    const { pendingRequests } = PvpBattleServiceNet;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRequests.delete(subCmd);
        reject(new Error(`${tag}请求超时`));
      }, REQUEST_TIMEOUT);
      pendingRequests.set(subCmd, { ...options, tag, token: UserTokenManager.token, resolve, reject, timer });
      const { data = {}, pageNum, pageSize } = options;
      if (!this.query(CmdDataModel.BattleCmd, subCmd, tag, { data: JSON.stringify(data), pageNum, pageSize })) {
        clearTimeout(timer);
        pendingRequests.delete(subCmd);
        reject(new Error(`${tag}请求发送失败，请检查网络连接`));
      }
    });
  }

  private static resolveRequest(subCmd: BattleCmd, data: Uint8Array): void {
    const { pendingRequests } = PvpBattleServiceNet;
    const pending = pendingRequests.get(subCmd);
    if (!pending) {
      LogUtils.warn(`[PVP] 收到无对应请求的响应: 11-${subCmd}`);
      return;
    }
    const { tag } = pending;

    let body: any = null;
    let error: Error | null = null;
    try {
      if (pending.token !== UserTokenManager.token) throw new Error("登录账户已变化，请重新打开页面");
      const response = decodeResponseProto(data);
      // 失败时 data 可能为空串，不能解析
      if (!response.success) throw new Error(response.msg || `${tag}加载失败`);
      body = parseLosslessJson(response.data || "null");
      console.log(`[PVP] 11-${subCmd} ${tag}返回:`, body);
      if (!pending.valid(body)) throw new Error(`${tag}数据格式错误`);
    } catch (e) {
      error = e instanceof Error ? e : new Error(String(e));
    }

    // 上一次超时的请求可能现在才回包，忽略它，继续等本次的
    if (!error && pending.match && !pending.match(body)) {
      LogUtils.warn(`[PVP] 11-${subCmd} 回包与请求不符，已忽略`);
      return;
    }
    clearTimeout(pending.timer);
    pendingRequests.delete(subCmd);
    if (error) pending.reject(error);
    else pending.resolve(body);
  }
}
