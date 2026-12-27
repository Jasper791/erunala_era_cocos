import LogUtils from "../common/util/LogUtils";
import { BagCmd, CmdDataModel } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import UserTokenManager from "./mgr/UserTokenManager";
import { decodeResponseProto } from "./protocol/ResponseProto";
import ServiceNetBasic from "./ServiceNetBasic";

/** 背包分类，1~4 与开盒返回的 prizeType 一致。注意 0 是有效分类 */
export enum BagAssetType {
  BlindBox = 0,
  Elves = 1,
  Equipment = 2,
  Prop = 3,
  Hero = 4,
}

export const BagAssetTypeName: Record<BagAssetType, string> = {
  [BagAssetType.BlindBox]: "盲盒",
  [BagAssetType.Elves]: "精灵",
  [BagAssetType.Equipment]: "装备",
  [BagAssetType.Prop]: "道具",
  [BagAssetType.Hero]: "英雄",
};

/** 分页元素与详情共用；编号和数量是十进制字符串，编号不要转 Number */
export interface BagAsset {
  assetType: BagAssetType;
  assetId: string;
  quantity: string;
  name?: string | null;
  image?: string | null;
  description?: string | null;
  /** 英雄、精灵、装备 */
  rarityTier?: number | null;
  lv?: number | null;
  hp?: string | null;
  /** 游戏属性或道具效果值，不是挖矿算力（算力用 10-5） */
  power?: string | null;
  /** 精灵当前经验为整数，道具经验效果值为字符串 */
  exp?: number | string | null;
  /** 仅英雄：0 活动中，1 非活动 */
  action?: number | null;
  /** 精灵、装备：0 已佩戴（精灵表示驻守），1 未佩戴；不要用来推断出战 */
  wear?: number | null;
  /** 仅精灵：2 挖矿中，0 未挖矿，-1 状态未知 */
  miningStatus?: number | null;

  // ---------- 以下仅精灵（assetType = 1），未同步时可能为 null 或缺失 ----------
  /** 原始精灵资源编号 */
  resourceId?: number | null;
  /** 五行：0 金、1 木、2 水、3 火、4 土 */
  attr?: number | null;
  attrName?: string | null;
  /** 1 至 6 星，缺失时显示 1 */
  star?: number | null;
  /** 见 ElvesStatus；大于 0 时显示标签 */
  status?: number | null;
  statusName?: string | null;
  /** 0 未知、1 男、2 女 */
  sex?: number | null;
  /** 1 是、0 否 */
  isShiny?: number | null;
  isFirstEdition?: number | null;
  /** 繁殖代数 */
  generation?: number | null;
  /** 独立被动特征，按编号排序；当前仅展示，战斗暂不结算 */
  traits?: ElvesTrait[] | null;
}

export interface ElvesTrait {
  id: number;
  name: string;
  description: string;
  /** 客户端资源键，缺图用占位图 */
  icon: string;
}

/** 精灵状态（status 字段） */
export enum ElvesStatus {
  Unknown = -1,
  Idle = 0,
  Battle = 1,
  Mining = 2,
  PveBattle = 3,
  PvpBattle = 4,
  Hatching = 5,
  Breeding = 6,
  Selling = 7,
  Garrison = 8,
  Merging = 9,
  Trading = 10,
}

export interface BagPage {
  assetType: BagAssetType;
  current: number;
  size: number;
  total: number;
  /** 仅精灵分类返回，false 时可能缺少挖矿中的精灵 */
  miningSynced?: boolean;
  list: BagAsset[];
}

export interface BagStats {
  miningSynced: boolean;
  list: Array<{
    assetType: BagAssetType;
    typeName: string;
    /** 列表总行数，堆叠物品按种类计 */
    total: number;
    /** 持有总件数 */
    quantity: string;
  }>;
}

/** 带服务端 code 的错误：400 参数无效，404 未持有或不存在，503 数据暂不可用（稍后重试） */
export class BagError extends Error {
  public code: number;
  constructor(message: string, code: number) {
    super(message);
    this.code = code;
  }
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  token: string;
}

const REQUEST_TIMEOUT = 10000;

function isUint(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value);
}

function isAsset(item: any, assetType: BagAssetType): boolean {
  return !!item && item.assetType === assetType && isUint(item.assetId) && isUint(item.quantity);
}

/** 统一背包 cmd=15，三个接口均为只读 */
export default class BagServiceNet extends ServiceNetBasic {
  private static registered: boolean = false;
  private static pendingRequests: Map<number, PendingRequest> = new Map();
  /** 回包不带请求标识，同一子命令排队，一次只发一个 */
  private static queues: Map<number, Promise<any>> = new Map();

  public static registerHandlers(): void {
    if (BagServiceNet.registered) return;
    BagServiceNet.registered = true;
    [BagCmd.QueryStats, BagCmd.QueryPage, BagCmd.QueryDetail].forEach((subCmd) => {
      HandleMgr.addHandler(CmdDataModel.BagCmd, subCmd, (data: Uint8Array) => {
        BagServiceNet.resolveRequest(subCmd, data);
      });
    });
  }

  /** 15-0 分类统计 */
  public static queryStats(): Promise<BagStats> {
    return BagServiceNet.request(BagCmd.QueryStats, "背包分类统计").then((stats) => {
      if (!Array.isArray(stats.list)) throw new Error("背包分类统计格式错误");
      return stats as BagStats;
    });
  }

  /** 15-1 分类分页，pageSize 最大 100 */
  public static queryPage(assetType: BagAssetType, pageNum = 1, pageSize = 20): Promise<BagPage> {
    return BagServiceNet.request(BagCmd.QueryPage, "背包分类列表", {
      data: JSON.stringify({ assetType }),
      pageNum,
      pageSize,
    }).then((page) => {
      if (page.assetType !== assetType || !Array.isArray(page.list)
        || !Number.isSafeInteger(page.total) || !Number.isSafeInteger(page.current)
        || !Number.isSafeInteger(page.size)
        || !page.list.every((item: any) => isAsset(item, assetType))) {
        throw new Error("背包分类列表格式错误");
      }
      return page as BagPage;
    });
  }

  /** 15-2 单件详情 */
  public static queryDetail(assetType: BagAssetType, assetId: string): Promise<BagAsset> {
    // assetId 原样使用卡片返回的十进制字符串，不允许负数、前导零
    if (!isUint(assetId) || assetId.length > 78) return Promise.reject(new BagError("资产编号无效", 400));
    return BagServiceNet.request(BagCmd.QueryDetail, "背包物品详情", {
      data: JSON.stringify({ assetType, assetId }),
    }).then((detail) => {
      console.log(`[BagServiceNet] 背包物品详情 assetType=${assetType} assetId=${assetId} 返回数据:`, JSON.stringify(detail));
      if (!isAsset(detail, assetType) || detail.assetId !== assetId) throw new Error("背包物品详情格式错误");
      return detail as BagAsset;
    });
  }

  private static request(
    subCmd: number,
    tag: string,
    options?: { data?: string; pageNum?: number; pageSize?: number },
  ): Promise<any> {
    BagServiceNet.registerHandlers();
    const previous = BagServiceNet.queues.get(subCmd) || Promise.resolve();
    const current = previous.catch((): void => undefined)
      .then(() => BagServiceNet.sendRequest(subCmd, tag, options));
    BagServiceNet.queues.set(subCmd, current);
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
        BagServiceNet.pendingRequests.delete(subCmd);
        reject(new Error(`${tag} 请求超时`));
      }, REQUEST_TIMEOUT);
      BagServiceNet.pendingRequests.set(subCmd, { resolve, reject, timer, token: UserTokenManager.token });
      const sent = this.query(CmdDataModel.BagCmd, subCmd, tag, options);
      if (!sent) {
        clearTimeout(timer);
        BagServiceNet.pendingRequests.delete(subCmd);
        reject(new Error(`${tag} 请求发送失败，请检查网络连接`));
      }
    });
  }

  private static resolveRequest(subCmd: number, data: Uint8Array): void {
    const pending = BagServiceNet.pendingRequests.get(subCmd);
    if (!pending) {
      LogUtils.warn(`[Bag] 收到无对应请求的响应: 15-${subCmd}`);
      return;
    }
    clearTimeout(pending.timer);
    BagServiceNet.pendingRequests.delete(subCmd);

    try {
      if (pending.token !== UserTokenManager.token) throw new Error("登录账户已变化，请重新打开背包");
      const response = decodeResponseProto(data);
      // 失败时 data 为空串，不能解析
      if (!response.success) throw new BagError(response.msg || "背包数据加载失败", response.code ?? 0);
      const body = JSON.parse(response.data || "");
      if (!body || typeof body !== "object") throw new Error("背包响应数据格式错误");
      pending.resolve(body);
    } catch (err) {
      pending.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }
}