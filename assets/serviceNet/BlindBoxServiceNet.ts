import LogUtils from "../common/util/LogUtils";
import { CmdDataModel, BlindBoxCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import { decodeResponseProto } from "./protocol/ResponseProto";
import ServiceNetBasic from "./ServiceNetBasic";

export interface BlindBoxListItem {
  id: string | number;
  boxId: string | number;
  boxIdText: string;
  /** 接口文档只约定 9-9 返回，9-4 可能没有 */
  contractInfo?: BlindBoxContractInfo;
  boxName?: string;
  boxImage?: string;
  description?: string;
  uri?: string;
  sort?: number;
  isOpen?: boolean;
  isMainCoin?: boolean;
  tokenErc20?: string;
  price?: string;
  stockLimit?: string;
  soldCount?: string;
  remainingStock?: string;
  soldOut?: boolean;
  canBuy?: boolean;
  myCount?: string | number;
  prizeList?: any[];
}

export interface BlindBoxContractInfo {
  network: string;
  chainId: number;
  serviceAddress: string;
  storageAddress?: string;
}

export interface BlindBoxOwnRecord {
  boxId: string | number;
  boxIdText: string;
  boxName?: string;
  boxImage?: string;
  description?: string;
  count: string | number;
  countText: string;
  uri?: string;
  updateTime?: number | string;
}

export interface BlindBoxOwnPage {
  total: number | string;
  current: number | string;
  size: number | string;
  records: BlindBoxOwnRecord[];
}

export interface BlindBoxOpenInfo {
  methodName: string;
  parameters: string[];
  minCount?: number;
  maxCount?: string;
}

export interface BlindBoxPrizeType {
  prizeType: number | string;
  prizeTypeName?: string;
}

export interface BlindBoxDetail extends BlindBoxListItem {
  contractInfo: BlindBoxContractInfo;
  networkVerified: boolean;
  paused: boolean;
  canOpen: boolean;
  reason?: string;
  myCount?: string | number;
  openInfo?: BlindBoxOpenInfo;
  prizeTypes?: BlindBoxPrizeType[];
}

export interface BlindBoxOpenReward {
  prizeType?: number | string;
  prizeTypeName?: string;
  refId?: number | string;
  refIdText?: string;
  tokenIdText?: string;
  amount?: string;
  prizeName?: string;
  assetInfo?: { name?: string };
}

export interface BlindBoxOpenResult {
  transactionHash: string;
  transactionStatus: string;
  syncStatus: string;
  reason?: string;
  rewards?: BlindBoxOpenReward[];
}

export interface BlindBoxPurchasePreview {
  boxIdText: string;
  countText: string;
  totalAmount?: string;
  displayUnitPrice?: string;
  displayTotalAmount?: string;
  isMainCoin: boolean;
  tokenSymbol?: string;
  tokenDecimals?: number;
  requiresApproval: boolean;
  tokenAddress?: string;
  spenderAddress?: string;
  serviceAddress: string;
  chainId: number;
  canBuy: boolean;
  reason?: string;
  args: string[];
  value: string;
}

/**
 * 盲盒购买的预览和交易结果由服务端查询；购买交易本身由玩家钱包直接签名。
 * 开盒同样由钱包调用链上合约，开盒结果通过服务端记录查询。
 */
export default class BlindBoxServiceNet extends ServiceNetBasic {
  private static registered: boolean = false;
  private static pendingRequests: Map<number, {
    resolve: (value: any) => void;
    reject: (reason: Error) => void;
    timer: ReturnType<typeof setTimeout>;
    expected?: { boxIdText?: string; countText?: string; transactionHash?: string };
  }> = new Map();

  /** 盲盒箱子列表（最近一次 queryBoxList 结果） */
  public static boxList: BlindBoxListItem[] = [];
  /** 我的盲盒记录（最近一次 queryMyBlindBoxAll 结果） */
  public static myBlindBoxes: BlindBoxOwnRecord[] = [];
  /** 购买记录分页（最近一次 queryPurchaseLogPage 结果） */
  public static purchaseLogPage: any = null;
  /** 开盒记录分页（最近一次 queryOpenLogPage 结果） */
  public static openLogPage: any = null;

  /** 注册查询响应处理器（幂等） */
  public static registerHandlers(): void {
    if (BlindBoxServiceNet.registered) return;
    BlindBoxServiceNet.registered = true;

    HandleMgr.addHandler(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryBoxList, (data: Uint8Array) => {
      BlindBoxServiceNet.resolveRequest(BlindBoxCmd.QueryBoxList, data, "queryBoxList");
    });

    HandleMgr.addHandler(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryMyBlindBoxPage, (data: Uint8Array) => {
      BlindBoxServiceNet.resolveRequest(BlindBoxCmd.QueryMyBlindBoxPage, data, "queryMyBlindBoxPage");
    });

    HandleMgr.addHandler(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryBoxDetail, (data: Uint8Array) => {
      BlindBoxServiceNet.resolveRequest(BlindBoxCmd.QueryBoxDetail, data, "queryBoxDetail");
    });

    HandleMgr.addHandler(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryOpenResult, (data: Uint8Array) => {
      BlindBoxServiceNet.resolveRequest(BlindBoxCmd.QueryOpenResult, data, "queryOpenResult");
    });

    HandleMgr.addHandler(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryPurchaseLogPage, (data: Uint8Array) => {
      const page = BlindBoxServiceNet.parseJsonObj(data, "queryPurchaseLogPage");
      if (page) BlindBoxServiceNet.purchaseLogPage = page;
    });

    HandleMgr.addHandler(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryOpenLogPage, (data: Uint8Array) => {
      const page = BlindBoxServiceNet.parseJsonObj(data, "queryOpenLogPage");
      if (page) BlindBoxServiceNet.openLogPage = page;
    });

    HandleMgr.addHandler(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryPurchasePreview, (data: Uint8Array) => {
      BlindBoxServiceNet.resolveRequest(BlindBoxCmd.QueryPurchasePreview, data, "queryPurchasePreview");
    });

    HandleMgr.addHandler(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryPurchaseResult, (data: Uint8Array) => {
      BlindBoxServiceNet.resolveRequest(BlindBoxCmd.QueryPurchaseResult, data, "queryPurchaseResult");
    });
  }

  private static resolveRequest(subCmd: number, data: Uint8Array, tag: string): void {
    const pending = BlindBoxServiceNet.pendingRequests.get(subCmd);
    if (!pending) {
      LogUtils.warn(`[BlindBox] 收到无对应请求的响应: ${tag}`);
      return;
    }

    try {
      const response = decodeResponseProto(data);
      if (!response.success) {
        clearTimeout(pending.timer);
        BlindBoxServiceNet.pendingRequests.delete(subCmd);
        pending.reject(new Error(response.msg || `${tag} 失败`));
        return;
      }
      const body = typeof response.data === "string"
        ? BlindBoxServiceNet.parseJsonPreservingLongs(response.data)
        : response.data;
      if (!body || typeof body !== "object") throw new Error(`${tag} 响应数据格式错误`);
      if (subCmd === BlindBoxCmd.QueryBoxList && !Array.isArray(body)) {
        throw new Error(`${tag} 响应必须是数组`);
      }
      const expected = pending.expected;
      if (expected?.transactionHash
        && String(body.transactionHash || "").toLowerCase() !== expected.transactionHash) {
        LogUtils.warn(`[BlindBox] 忽略交易哈希不匹配的响应: ${tag}`);
        return;
      }
      if ((expected?.boxIdText && body.boxIdText !== expected.boxIdText)
        || (expected?.countText && body.countText !== expected.countText)) {
        LogUtils.warn(`[BlindBox] 忽略购买参数不匹配的响应: ${tag}`);
        return;
      }
      clearTimeout(pending.timer);
      BlindBoxServiceNet.pendingRequests.delete(subCmd);
      pending.resolve(body);
    } catch (err) {
      clearTimeout(pending.timer);
      BlindBoxServiceNet.pendingRequests.delete(subCmd);
      pending.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }

  private static request(
    subCmd: number,
    tag: string,
    options?: { id?: string | number; data?: string; pageNum?: number; pageSize?: number },
    expected?: { boxIdText?: string; countText?: string; transactionHash?: string },
  ): Promise<any> {
    BlindBoxServiceNet.registerHandlers();
    if (BlindBoxServiceNet.pendingRequests.has(subCmd)) {
      return Promise.reject(new Error(`${tag} 请求正在处理中，请稍后重试`));
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        BlindBoxServiceNet.pendingRequests.delete(subCmd);
        reject(new Error(`${tag} 请求超时`));
      }, 10000);
      BlindBoxServiceNet.pendingRequests.set(subCmd, { resolve, reject, timer, expected });
      const sent = this.query(CmdDataModel.BlindBoxCmd, subCmd, tag, options);
      if (!sent) {
        clearTimeout(timer);
        BlindBoxServiceNet.pendingRequests.delete(subCmd);
        reject(new Error(`${tag} 请求发送失败，请检查网络连接`));
      }
    });
  }

  private static parseJsonObj(data: Uint8Array, tag: string): any | null {
    try {
      const res = decodeResponseProto(data);
      if (!res.success) {
        LogUtils.warn(`[BlindBox] ${tag} 失败:`, res.msg);
        return null;
      }
      return typeof res.data === "string"
        ? BlindBoxServiceNet.parseJsonPreservingLongs(res.data)
        : res.data;
    } catch (e) {
      LogUtils.error(`[BlindBox] ${tag} 解析失败:`, e);
      return null;
    }
  }

  /** 查询盲盒箱子列表（含奖品池） */
  public static queryBoxList(): Promise<BlindBoxListItem[]> {
    BlindBoxServiceNet.registerHandlers();
    return BlindBoxServiceNet.request(
      BlindBoxCmd.QueryBoxList,
      "查询盲盒箱子列表",
    ).then((list) => {
      if (!Array.isArray(list)) throw new Error("queryBoxList 响应必须是数组");
      for (const item of list) {
        const validId = typeof item?.id === "number"
          ? Number.isSafeInteger(item.id) && item.id >= 0
          : typeof item?.id === "string" && /^\d+$/.test(item.id);
        const validBoxId = typeof item?.boxId === "number"
          ? Number.isSafeInteger(item.boxId) && item.boxId >= 0
          : typeof item?.boxId === "string" && /^\d+$/.test(item.boxId);
        const contractInfo = item?.contractInfo;
        const validContractInfo = !contractInfo || typeof contractInfo.network === "string"
          && Number.isSafeInteger(contractInfo.chainId)
          && contractInfo.chainId > 0
          && /^0x[0-9a-fA-F]{40}$/.test(contractInfo.serviceAddress || "")
          && (!contractInfo.storageAddress || /^0x[0-9a-fA-F]{40}$/.test(contractInfo.storageAddress));
        if (!item || !validId || !validBoxId || !/^(0|[1-9]\d*)$/.test(item.boxIdText || "")) {
          throw new Error("queryBoxList 中包含无效的盲盒编号");
        }
        if (!validContractInfo) {
          throw new Error(`queryBoxList 盲盒 ${item.boxIdText} 的 contractInfo 无效`);
        }
      }
      BlindBoxServiceNet.boxList = list as BlindBoxListItem[];
      return list as BlindBoxListItem[];
    });
  }

  /** 查询我的盲盒分页，服务端 pageSize 最大为 100 */
  public static queryMyBlindBoxPage(pageNum = 1, pageSize = 100): Promise<BlindBoxOwnPage> {
    if (!Number.isSafeInteger(pageNum) || pageNum < 1
      || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return Promise.reject(new Error("我的盲盒分页参数无效"));
    }
    return BlindBoxServiceNet.request(
      BlindBoxCmd.QueryMyBlindBoxPage,
      "查询我的盲盒",
      { pageNum, pageSize },
    ).then((page) => {
      if (!page || !Array.isArray(page.records)) throw new Error("queryMyBlindBoxPage 响应格式错误");
      for (const record of page.records) {
        if (!record || !/^(0|[1-9]\d*)$/.test(record.boxIdText || "")
          || !/^(0|[1-9]\d*)$/.test(record.countText || "")) {
          throw new Error("queryMyBlindBoxPage 中包含无效的盲盒记录");
        }
      }
      return page as BlindBoxOwnPage;
    });
  }

  /** 获取全部持有记录，自动遍历服务端分页 */
  public static async queryMyBlindBoxAll(pageSize = 100): Promise<BlindBoxOwnRecord[]> {
    const records: BlindBoxOwnRecord[] = [];
    let pageNum = 1;
    while (true) {
      const page = await BlindBoxServiceNet.queryMyBlindBoxPage(pageNum, pageSize);
      records.push(...page.records);

      const current = Number(page.current);
      const size = Number(page.size);
      const total = String(page.total);
      if (!Number.isSafeInteger(current) || current < 1
        || !Number.isSafeInteger(size) || size < 1
        || !/^(0|[1-9]\d*)$/.test(total)) {
        throw new Error("queryMyBlindBoxPage 分页信息无效");
      }
      if (this.compareUnsignedDecimal(String(current * size), total) >= 0) break;
      if (page.records.length === 0 || current >= 2147483647) {
        throw new Error("queryMyBlindBoxPage 分页未能继续");
      }
      pageNum = current + 1;
    }
    BlindBoxServiceNet.myBlindBoxes = records;
    return records;
  }

  /** 按链上 boxId 查询盲盒详情、开盒合约配置和可用奖品类型 */
  public static queryBoxDetail(boxIdText: string): Promise<BlindBoxDetail> {
    if (!/^(0|[1-9]\d*)$/.test(boxIdText)
      || boxIdText.length > 19
      || (boxIdText.length === 19 && boxIdText > "9223372036854775807")) {
      return Promise.reject(new Error("盲盒链上编号无效"));
    }

    return BlindBoxServiceNet.request(
      BlindBoxCmd.QueryBoxDetail,
      "查询盲盒详情",
      { id: boxIdText },
      { boxIdText },
    ).then((detail) => {
      const contractInfo = detail.contractInfo;
      const openInfo = detail.openInfo;
      // 接口文档只约定了 prizeList，没有 prizeTypes 时从奖池里取
      if (!Array.isArray(detail.prizeTypes) && Array.isArray(detail.prizeList)) {
        detail.prizeTypes = detail.prizeList;
      }
      if (detail.boxIdText !== boxIdText
        || detail.networkVerified !== true
        || detail.paused !== false
        || typeof detail.canOpen !== "boolean"
        || !contractInfo
        || typeof contractInfo.network !== "string"
        || !Number.isSafeInteger(contractInfo.chainId)
        || contractInfo.chainId < 1
        || !/^0x[0-9a-fA-F]{40}$/.test(contractInfo.serviceAddress || "")
        || !openInfo
        || openInfo.methodName !== "openBox"
        || !Array.isArray(openInfo.parameters)
        || openInfo.parameters.length !== 3
        || !openInfo.parameters.every((parameter) => typeof parameter === "string")
        || !Array.isArray(detail.prizeTypes)) {
        throw new Error("queryBoxDetail 缺少有效的开盒合约配置");
      }
      for (const prizeType of detail.prizeTypes) {
        const rawValue = prizeType?.prizeType;
        const value = typeof rawValue === "number"
          ? rawValue
          : typeof rawValue === "string" && /^\d+$/.test(rawValue)
            ? Number(rawValue)
            : NaN;
        if (!Number.isInteger(value) || value < 0 || value > 255) {
          throw new Error("queryBoxDetail 包含无效的 prizeType");
        }
      }
      return detail as BlindBoxDetail;
    });
  }

  /** 按开盒交易哈希查询链上同步结果 */
  public static queryOpenResult(txHash: string): Promise<BlindBoxOpenResult> {
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      return Promise.reject(new Error("开盒交易哈希格式错误"));
    }
    return BlindBoxServiceNet.request(
      BlindBoxCmd.QueryOpenResult,
      "查询盲盒开盒结果",
      { data: txHash },
      { transactionHash: txHash.toLowerCase() },
    ).then((result) => {
      if (!result || typeof result.transactionStatus !== "string"
        || typeof result.syncStatus !== "string"
        || (result.syncStatus === "SUCCESS" && !Array.isArray(result.rewards))) {
        throw new Error("queryOpenResult 响应格式错误");
      }
      return result as BlindBoxOpenResult;
    });
  }

  /** 查询当前玩家的购买记录（分页参数走服务端默认/或后续扩展 Data） */
  public static queryPurchaseLogPage(): void {
    BlindBoxServiceNet.registerHandlers();
    this.query(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryPurchaseLogPage, "查询购买记录");
  }

  /** 查询当前玩家的开盒记录（扫链落库后的结果） */
  public static queryOpenLogPage(): void {
    BlindBoxServiceNet.registerHandlers();
    this.query(CmdDataModel.BlindBoxCmd, BlindBoxCmd.QueryOpenLogPage, "查询开盒记录");
  }

  /** 查询购买预览；id 是盲盒配置数据库主键，Data 使用服务端要求的大写字段 */
  public static queryPurchasePreview(
    id: string | number,
    count: number,
    boxIdText?: string,
  ): Promise<BlindBoxPurchasePreview> {
    if (!Number.isSafeInteger(count) || count < 1) {
      return Promise.reject(new Error("购买数量必须是正整数"));
    }
    const idText = String(id);
    if (!/^(0|[1-9]\d*)$/.test(idText)
      || idText.length > 19
      || (idText.length === 19 && idText > "9223372036854775807")
      || (typeof id === "number" && !Number.isSafeInteger(id))) {
      return Promise.reject(new Error("盲盒数据库编号无效"));
    }
    return BlindBoxServiceNet.request(
      BlindBoxCmd.QueryPurchasePreview,
      "查询盲盒购买预览",
      { id, data: JSON.stringify({ count: String(count) }) },
      { boxIdText, countText: String(count) },
    );
  }

  /** 按购买交易哈希查询链上同步结果 */
  public static queryPurchaseResult(txHash: string): Promise<any> {
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      return Promise.reject(new Error("购买交易哈希格式错误"));
    }
    return BlindBoxServiceNet.request(
      BlindBoxCmd.QueryPurchaseResult,
      "查询盲盒购买结果",
      { data: txHash },
      { transactionHash: txHash.toLowerCase() },
    );
  }

  private static parseJsonPreservingLongs(json: string): any {
    let output = "";
    let inString = false;
    let escaped = false;

    for (let i = 0; i < json.length;) {
      const char = json.charAt(i);
      if (inString) {
        output += char;
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === "\"") inString = false;
        i++;
        continue;
      }
      if (char === "\"") {
        inString = true;
        output += char;
        i++;
        continue;
      }
      if (char === "-" || (char >= "0" && char <= "9")) {
        const start = i;
        while (i < json.length && /[0-9eE+.-]/.test(json.charAt(i))) i++;
        const token = json.slice(start, i);
        output += /^-?(0|[1-9]\d*)$/.test(token) && !Number.isSafeInteger(Number(token))
          ? JSON.stringify(token)
          : token;
        continue;
      }
      output += char;
      i++;
    }

    return JSON.parse(output);
  }

  private static compareUnsignedDecimal(left: string, right: string): number {
    const a = left.replace(/^0+(?=\d)/, "");
    const b = right.replace(/^0+(?=\d)/, "");
    if (a.length !== b.length) return a.length < b.length ? -1 : 1;
    return a === b ? 0 : a < b ? -1 : 1;
  }
}
