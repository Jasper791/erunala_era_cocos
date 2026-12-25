import LogUtils from "../common/util/LogUtils";
import { CmdDataModel, MiningCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import ResponseHelper from "./mgr/ResponseHelper";
import UserTokenManager from "./mgr/UserTokenManager";
import { decodeResponseProto } from "./protocol/ResponseProto";
import ServiceNetBasic from "./ServiceNetBasic";

/** 精灵集合类型，stake 的第二个参数（不是稀有度） */
export const ELVES_NFT_TYPE = 2;
/** 10-4 / 10-5 / 10-9 / 10-13 服务端单页上限 */
const MAX_PAGE_SIZE = 50;
const REQUEST_TIMEOUT = 10000;

/** 所有挖矿接口的公共返回字段 */
export interface MiningCommon {
  chainId: number;
  poolAddress: string;
  nftType: number;
  /** 服务端 Unix 秒，用于计算时长 */
  serverTime?: number;
}

/** 10-10 合约配置 */
export interface MiningContractInfo extends MiningCommon {
  nftAddress: string;
  owner: string;
  /** 仅控制新增质押；false 时仍可查看、领取、退出 */
  canStake: boolean;
}

/** 10-4 可质押的精灵：服务端已排除挖矿、布阵、战斗、上架等占用，矿池暂停时为空 */
export interface MiningBagElves {
  tokenId: string;
  name?: string | null;
  image?: string | null;
  rarityTier?: number | null;
  /** 0 已佩戴，1 未佩戴 */
  wear?: number | null;
  /** 固定为 0，挖矿中的查 10-5 */
  miningStatus: number;
  /** 固定为 true，签名前仍要核对链上状态 */
  canStake: boolean;
  /** 兼容字段，固定为空字符串 */
  reason: string;
  /** 预期每小时收益 (ERA/时), 选择挖矿列表显示用 */
  expectedHourlyReward?: string | number | null;
}

/** 10-5 挖矿中的精灵 */
export interface MiningPosition {
  tokenId: string;
  /** 仓位编号，领取和停挖用它 */
  stakingId: string;
  status: number;
  /** Unix 秒字符串 */
  startTime: string;
  /** Unix 秒字符串，"0" 表示暂无 */
  lastClaimTime: string;
  power: string;
  /** 精灵名称 (10-12 接口返回) */
  name?: string | null;
  /** 精灵类型编号 (10-12 接口返回), 对应 elves-resource/<elvesType>/avatar */
  elvesType?: number | null;
  image?: string | null;
  rarityTier?: number | null;
  level?: number | null;
  star?: number | null;
  attr?: number | null;
  /** 预计每小时收益（ERA/时） */
  expectedHourlyReward?: string | null;
  /** 单只精灵当前待领取 ERA，未知时为空 */
  pendingAmount?: string | null;
  pendingRawAmount?: string | null;
}

/** 10-13 停挖后冷却中的精灵，到期后回到 10-4 */
export interface MiningCoolingElves {
  tokenId: string;
  name?: string | null;
  image?: string | null;
  rarityTier?: number | null;
  /** 冷却结束时间，Unix 秒 */
  cooldownEndTime: number;
  /** 服务端返回时的剩余秒数，倒计时以它为准 */
  remainingSeconds: number;
}

/** 10-11 / 10-12 矿池产出币种 */
export interface MiningRewardToken {
  symbol: string;
  icon?: string | null;
  /** 每小时产出区间，两端都有值才显示 */
  minHourlyReward?: string | null;
  maxHourlyReward?: string | null;
  /** 以下仅 10-12 返回；未知或未接入的币种为 null */
  expectedHourlyReward?: string | null;
  pendingAmount?: string | null;
  pendingRawAmount?: string | null;
}

/** 10-11 首页矿池 */
export interface MiningPool {
  /** 展示配置编号，不传给钱包 */
  poolId: number;
  poolName: string;
  poolIcon?: string | null;
  mining: boolean;
  miningCount: number;
  maxElves: number;
  rewardTokens: MiningRewardToken[];
  /** 套餐编号：请求和钱包操作都用它 */
  miningId: string;
  /** false 为已关闭套餐，只能查询、领取、停挖 */
  open: boolean;
}

/** 10-12 矿池详情 */
export interface MiningPoolDetail extends MiningCommon, MiningPool {
  poolBanner?: string | null;
  /** 停挖后的冷却时长（秒） */
  cooldownSeconds: number;
  description?: string | null;
  elvesList: MiningPosition[];
  maxBatch?: number | null;
  /** 本次最多可质押只数，关闭的套餐为 0 */
  maxStakeCount?: number | null;
}

export interface MiningPage<T> extends MiningCommon {
  total: number;
  list: T[];
}

/** 10-6 钱包矿池待领取（该钱包在矿池内全部 NFT 的收益，不是单只精灵的） */
export interface MiningPendingReward extends MiningCommon {
  scope: string;
  status: "OK" | "UNAVAILABLE";
  symbol: string;
  tokenAddress?: string | null;
  /** 未知时禁止默认按 18 换算 */
  decimals?: number | null;
  rawAmount?: string | null;
  pendingAmount?: string | null;
}

/** 10-7 挖矿汇总 */
export interface MiningSummary extends MiningPendingReward {
  stakingCount: number;
  power: string;
  claimedRaw: string;
  claimedAmount?: string | null;
}

export type MiningAction = "STAKE" | "CLAIM" | "UNSTAKE";

export interface MiningTxEvent {
  action: MiningAction;
  /** STAKE 返回；套餐模式的 UNSTAKE 不返回 */
  tokenId?: string;
  /** 套餐模式的 STAKE、UNSTAKE */
  stakingId?: string;
  /** 仅 STAKE */
  power?: string;
  /** 仅 CLAIM */
  rawAmount?: string;
}

/** 10-8 交易核验 */
export interface MiningTxResult extends MiningCommon {
  status: "SUCCESS" | "PENDING" | "UNKNOWN" | "FAILED" | "MISMATCH";
  /** 仅 SUCCESS 返回 */
  events?: MiningTxEvent[];
}

/** 10-9 历史流水（两个数组各自分页，没有 total） */
export interface MiningHistoryPage extends MiningCommon {
  list: Array<{
    txHash: string;
    tokenId: string;
    action: "stake" | "unstake";
    power?: string | null;
    recordedAt: number;
  }>;
  claims: Array<{ txHash: string; rawAmount: string; recordedAt: number }>;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  token: string;
}

function isUint(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value);
}

/** 套餐接口的 Data，缺少有效 miningId 时服务端返回 400 */
function planData(miningId: string, extra: Record<string, string> = {}): string {
  if (!isUint(miningId) || miningId === "0") throw new Error("套餐编号无效");
  return JSON.stringify({ miningId, ...extra });
}

function isAddress(value: unknown): value is string {
  return typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value);
}

export default class MiningServiceNet extends ServiceNetBasic {
  private static registered: boolean = false;
  private static pendingRequests: Map<number, PendingRequest> = new Map();
  /** 回包不带请求标识，同一子命令必须排队，一次只发一个 */
  private static queues: Map<number, Promise<any>> = new Map();

  /** 矿池配置列表 */
  public static miningAll: any = null;
  /** 我的质押记录 */
  public static staking: any = null;
  /** 我的挖矿产出 */
  public static provide: any = null;
  /** 奖励配置 */
  public static rewardConfig: any = null;

  public static registerHandlers(): void {
    if (MiningServiceNet.registered) return;
    MiningServiceNet.registered = true;

    // ===== 旧矿池接口 10-0 ~ 10-3（不参与精灵挖矿流程）=====
    HandleMgr.addHandler(CmdDataModel.MiningCmd, MiningCmd.QueryMiningAll, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Mining.all");
      if (v) MiningServiceNet.miningAll = v;
    });
    HandleMgr.addHandler(CmdDataModel.MiningCmd, MiningCmd.QueryMiningStaking, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Mining.staking");
      if (v) MiningServiceNet.staking = v;
    });
    HandleMgr.addHandler(CmdDataModel.MiningCmd, MiningCmd.QueryMiningProvide, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Mining.provide");
      if (v) MiningServiceNet.provide = v;
    });
    HandleMgr.addHandler(CmdDataModel.MiningCmd, MiningCmd.QueryMiningRewardConfig, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Mining.rewardConfig");
      if (v) MiningServiceNet.rewardConfig = v;
    });

    // ===== 精灵挖矿 10-4 ~ 10-13 =====
    [
      MiningCmd.QueryAvailableElves,
      MiningCmd.QueryMyElvesMining,
      MiningCmd.QueryMiningPendingReward,
      MiningCmd.QueryMiningSummary,
      MiningCmd.QueryMiningTxResult,
      MiningCmd.QueryMiningHistory,
      MiningCmd.QueryMiningContractInfo,
      MiningCmd.QueryMiningPoolList,
      MiningCmd.QueryMiningPoolDetail,
      MiningCmd.QueryCoolingElves,
    ].forEach((subCmd) => {
      HandleMgr.addHandler(CmdDataModel.MiningCmd, subCmd, (d: Uint8Array) => {
        MiningServiceNet.resolveRequest(subCmd, d);
      });
    });
  }

  // ================= 旧矿池接口 =================

  public static queryMiningAll(): void {
    MiningServiceNet.registerHandlers();
    this.query(CmdDataModel.MiningCmd, MiningCmd.QueryMiningAll, "矿池配置列表");
  }

  public static queryMiningStaking(): void {
    MiningServiceNet.registerHandlers();
    this.query(CmdDataModel.MiningCmd, MiningCmd.QueryMiningStaking, "我的质押记录");
  }

  public static queryMiningProvide(): void {
    MiningServiceNet.registerHandlers();
    this.query(CmdDataModel.MiningCmd, MiningCmd.QueryMiningProvide, "我的挖矿产出");
  }

  public static queryMiningRewardConfig(): void {
    MiningServiceNet.registerHandlers();
    this.query(CmdDataModel.MiningCmd, MiningCmd.QueryMiningRewardConfig, "挖矿奖励配置");
  }

  // ================= 精灵挖矿接口 =================

  /** 10-10 合约配置：合约地址必须从这里动态读取 */
  public static async queryMiningContractInfo(miningId: string): Promise<MiningContractInfo> {
    return MiningServiceNet.request(
      MiningCmd.QueryMiningContractInfo, "挖矿合约配置", { data: planData(miningId) },
    ).then((info) => {
      if (!isAddress(info.nftAddress) || !isAddress(info.owner) || typeof info.canStake !== "boolean") {
        throw new Error("挖矿合约配置格式错误");
      }
      return info as MiningContractInfo;
    });
  }

  /** 10-4 精灵背包（分页） */
  public static async queryAvailableElves(miningId: string, pageNum = 1, pageSize = 20): Promise<MiningPage<MiningBagElves>> {
    return MiningServiceNet.requestPage(
      MiningCmd.QueryAvailableElves, "精灵背包", pageNum, pageSize, planData(miningId));
  }

  /** 10-4 精灵背包（全部页） */
  public static queryAllAvailableElves(miningId: string): Promise<MiningBagElves[]> {
    return MiningServiceNet.collectPages((n) => MiningServiceNet.queryAvailableElves(miningId, n, MAX_PAGE_SIZE));
  }

  /** 10-5 挖矿中（分页） */
  public static async queryMyElvesMining(miningId: string, pageNum = 1, pageSize = 20): Promise<MiningPage<MiningPosition>> {
    return MiningServiceNet.requestPage(
      MiningCmd.QueryMyElvesMining, "我的精灵挖矿", pageNum, pageSize, planData(miningId));
  }

  /** 10-5 挖矿中（全部页） */
  public static queryAllMyElvesMining(miningId: string): Promise<MiningPosition[]> {
    return MiningServiceNet.collectPages((n) => MiningServiceNet.queryMyElvesMining(miningId, n, MAX_PAGE_SIZE));
  }

  /** 10-6 钱包矿池待领取 */
  public static async queryMiningPendingReward(miningId: string): Promise<MiningPendingReward> {
    return MiningServiceNet.request(
      MiningCmd.QueryMiningPendingReward, "钱包矿池待领取", { data: planData(miningId) });
  }

  /** 10-7 挖矿汇总 */
  public static async queryMiningSummary(miningId: string): Promise<MiningSummary> {
    return MiningServiceNet.request(MiningCmd.QueryMiningSummary, "挖矿汇总", { data: planData(miningId) });
  }

  /** 10-8 核验矿池交易（只传矿池交易哈希，不传授权交易哈希） */
  public static async queryMiningTxResult(miningId: string, txHash: string): Promise<MiningTxResult> {
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      return Promise.reject(new Error("挖矿交易哈希格式错误"));
    }
    return MiningServiceNet.request(
      MiningCmd.QueryMiningTxResult,
      "核验挖矿交易",
      { data: planData(miningId, { txHash }) },
    ).then((result) => {
      if (typeof result.status !== "string" || (result.status === "SUCCESS" && !Array.isArray(result.events))) {
        throw new Error("核验挖矿交易响应格式错误");
      }
      return result as MiningTxResult;
    });
  }

  /** 10-9 历史流水 */
  public static async queryMiningHistory(miningId: string, pageNum = 1, pageSize = 20): Promise<MiningHistoryPage> {
    return MiningServiceNet.request(
      MiningCmd.QueryMiningHistory, "挖矿历史流水", { data: planData(miningId), pageNum, pageSize });
  }

  /** 10-11 矿池首页 */
  public static queryMiningPoolList(): Promise<MiningPool[]> {
    return MiningServiceNet.request(MiningCmd.QueryMiningPoolList, "矿池首页").then((body) => {
      // 打印服务端返回的矿池列表原始数据
      console.log(`[MiningServiceNet] 10-11 矿池首页返回:`, JSON.parse(JSON.stringify(body)));
      if (!Array.isArray(body.list)) throw new Error("矿池首页数据格式错误");
      // exitOnlyList 是已关闭但仍有持仓的套餐，排在开放套餐后面
      const pools: MiningPool[] = [
        ...body.list.map((p: any) => ({ ...p, open: true })),
        ...(body.exitOnlyList || []).map((p: any) => ({ ...p, open: false })),
      ];
      if (!pools.every((p) => isUint(p.miningId))) throw new Error("矿池首页缺少套餐编号");
      return pools;
    });
  }

  /** 10-12 矿池详情，miningId 来自 10-11 */
  public static async queryMiningPoolDetail(miningId: string): Promise<MiningPoolDetail> {
    return MiningServiceNet.request(
      MiningCmd.QueryMiningPoolDetail,
      "矿池详情",
      { data: planData(miningId) },
    ).then((detail) => {
      // 打印服务端返回的矿池详情原始数据
      console.log(`[MiningServiceNet] 10-12 矿池详情返回 miningId=${miningId}:`, JSON.parse(JSON.stringify(detail)));
      // 回包须与请求对应，避免显示成别的矿池
      if (detail.miningId !== miningId || !Array.isArray(detail.elvesList) || !Array.isArray(detail.rewardTokens)
        || !detail.elvesList.every((item: any) => isUint(item?.tokenId) && isUint(item?.stakingId))) {
        throw new Error("矿池详情数据格式错误");
      }
      return detail as MiningPoolDetail;
    });
  }

  /** 10-13 冷却中（全部页） */
  public static queryAllCoolingElves(): Promise<MiningCoolingElves[]> {
    return MiningServiceNet.collectPages<MiningCoolingElves>((n) =>
      MiningServiceNet.requestPage(MiningCmd.QueryCoolingElves, "冷却中的精灵", n, MAX_PAGE_SIZE));
  }

  // ================= 内部 =================

  private static requestPage(
    subCmd: number, tag: string, pageNum: number, pageSize: number, data?: string,
  ): Promise<any> {
    return MiningServiceNet.request(subCmd, tag, data ? { data, pageNum, pageSize } : { pageNum, pageSize }).then((page) => {
      if (!Array.isArray(page.list) || !Number.isSafeInteger(page.total)) {
        throw new Error(`${tag} 分页数据格式错误`);
      }
      if (!page.list.every((item: any) => isUint(item?.tokenId))) {
        throw new Error(`${tag} 包含无效的精灵编号`);
      }
      return page;
    });
  }

  /** 逐页读取；翻页期间数据可能变动，按 tokenId 去重 */
  private static async collectPages<T extends { tokenId: string }>(
    load: (pageNum: number) => Promise<MiningPage<T>>,
  ): Promise<T[]> {
    const result = new Map<string, T>();
    for (let pageNum = 1; ; pageNum++) {
      const page = await load(pageNum);
      page.list.forEach((item) => result.set(item.tokenId, item));
      if (page.list.length === 0 || pageNum * MAX_PAGE_SIZE >= page.total) break;
    }
    return Array.from(result.values());
  }

  private static request(
    subCmd: number,
    tag: string,
    options?: { data?: string; pageNum?: number; pageSize?: number },
  ): Promise<any> {
    MiningServiceNet.registerHandlers();
    const previous = MiningServiceNet.queues.get(subCmd) || Promise.resolve();
    const current = previous.catch((): void => undefined)
      .then(() => MiningServiceNet.sendRequest(subCmd, tag, options));
    MiningServiceNet.queues.set(subCmd, current);
    return current;
  }

  private static sendRequest(
    subCmd: number,
    tag: string,
    options?: { data?: string; pageNum?: number; pageSize?: number },
  ): Promise<any> {
    if (!UserTokenManager.hasToken) return Promise.reject(new Error("请先登录钱包"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        MiningServiceNet.pendingRequests.delete(subCmd);
        reject(new Error(`${tag} 请求超时`));
      }, REQUEST_TIMEOUT);
      MiningServiceNet.pendingRequests.set(subCmd, { resolve, reject, timer, token: UserTokenManager.token });
      const sent = this.query(CmdDataModel.MiningCmd, subCmd, tag, options);
      if (!sent) {
        clearTimeout(timer);
        MiningServiceNet.pendingRequests.delete(subCmd);
        reject(new Error(`${tag} 请求发送失败，请检查网络连接`));
      }
    });
  }

  private static resolveRequest(subCmd: number, data: Uint8Array): void {
    const pending = MiningServiceNet.pendingRequests.get(subCmd);
    if (!pending) {
      LogUtils.warn(`[Mining] 收到无对应请求的响应: 10-${subCmd}`);
      return;
    }
    clearTimeout(pending.timer);
    MiningServiceNet.pendingRequests.delete(subCmd);

    try {
      if (pending.token !== UserTokenManager.token) throw new Error("登录账户已变化，请刷新页面");
      const response = decodeResponseProto(data);
      // 失败时 data 为空串，不能解析
      if (!response.success) throw new Error(response.msg || `挖矿接口请求失败 ${response.code ?? ""}`);
      const body = JSON.parse(response.data || "");
      if (!body || !Number.isSafeInteger(body.chainId) || body.chainId < 1
        || !isAddress(body.poolAddress) || body.nftType !== ELVES_NFT_TYPE) {
        throw new Error(`挖矿接口 10-${subCmd} 返回的合约信息无效`);
      }
      pending.resolve(body);
    } catch (err) {
      pending.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }
}