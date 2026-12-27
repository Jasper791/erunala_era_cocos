import BlindBoxServiceNet from "../../serviceNet/BlindBoxServiceNet";
import type { BlindBoxOpenResult, BlindBoxOpenReward } from "../../serviceNet/BlindBoxServiceNet";
import ContractHelper, { abiMethod } from "../common/ContractHelper";
import { compareUint, isUint, subtractUint } from "../common/utils/number";
import type { BlindBoxType, DrawCount } from "./BlindBoxTypes";

const OPEN_BOX_ABI = [abiMethod("openBox", ["uint256", "uint8", "uint256"])];

export interface BlindBoxOpenOutcome {
  /** cancelled：玩家关闭了进度弹窗，停止轮询（交易仍记录在待确认列表里） */
  status: "success" | "failed" | "pending" | "error" | "cancelled";
  transactionHash: string;
  reason?: string;
  ownedAfter?: string;
  rewards: BlindBoxOpenReward[];
  prizeTypeName: string;
}

/** 已广播的开盒交易 */
export interface BlindBoxSent {
  boxIdText: string;
  transactionHash: string;
  ownedAfter: string;
  prizeTypeName: string;
}

export interface BlindBoxWaitOptions {
  /** 返回 true 时停止轮询 */
  isCancelled?: () => boolean;
  /** 轮询间隔，毫秒 */
  interval?: number;
  /** 最长等待时间，毫秒；0 表示一直等到取消 */
  timeout?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

interface PendingOpen {
  type: BlindBoxType;
  count: DrawCount;
  transactionHash: string;
  ownedAfter: string;
}

/** 9-8 查询结果 → 开盒结果 */
function toOutcome(transactionHash: string, result: BlindBoxOpenResult | null): BlindBoxOpenOutcome {
  const base = { transactionHash, reason: result?.reason, rewards: [], prizeTypeName: "" };
  if (result?.transactionStatus === "FAILED") {
    return { ...base, status: "failed", reason: result.reason || "开盒交易在链上执行失败" };
  }
  if (result?.syncStatus === "SUCCESS") return { ...base, status: "success", rewards: result.rewards || [] };
  if (result?.syncStatus === "ERROR") {
    return { ...base, status: "error", reason: result.reason || "服务端同步开盒结果失败" };
  }
  return { ...base, status: "pending" };
}

export default class BlindBoxOpen {
  /** 已广播但没拿到最终结果的开盒交易，key 为 boxIdText */
  private static pendingByBox = new Map<string, PendingOpen>();

  /** 合约当前的单次开盒上限，每次查 9-9 时更新；key 为 boxIdText */
  private static maxCounts = new Map<string, number>();

  /** 最近一次查到的单次开盒上限；还没查到时为 undefined */
  static getMaxCount(boxIdText: string): number | undefined {
    return this.maxCounts.get(boxIdText);
  }

  /** 查询单次开盒上限（9-9 的 openInfo.maxCount，取自链上 openBatchMax） */
  static async loadMaxCount(boxIdText: string): Promise<number | undefined> {
    this.saveMaxCount(boxIdText, (await BlindBoxServiceNet.queryBoxDetail(boxIdText)).openInfo?.maxCount);
    return this.getMaxCount(boxIdText);
  }

  private static saveMaxCount(boxIdText: string, maxCount: string | undefined): void {
    const value = Number(maxCount);
    if (isUint(maxCount) && Number.isSafeInteger(value) && value > 0) this.maxCounts.set(boxIdText, value);
    else this.maxCounts.delete(boxIdText);
  }

  static getPendingTransaction(boxIdText: string): string | undefined {
    return this.pendingByBox.get(boxIdText)?.transactionHash;
  }

  static getPendingTransactions(): Array<{
    boxIdText: string; type: BlindBoxType; count: DrawCount; transactionHash: string;
  }> {
    return Array.from(this.pendingByBox.entries())
      .map(([boxIdText, pending]) => ({ boxIdText, type: pending.type, count: pending.count, transactionHash: pending.transactionHash }));
  }

  /** 重新查询未完成的开盒交易，只查结果，不重发 */
  static async recheckPending(boxIdText: string): Promise<BlindBoxOpenOutcome | null> {
    const pending = this.pendingByBox.get(boxIdText);
    if (!pending) return null;
    const { transactionHash, ownedAfter } = pending;
    try {
      const outcome = toOutcome(transactionHash, await BlindBoxServiceNet.queryOpenResult(transactionHash));
      if (outcome.status === "success" || outcome.status === "failed") this.pendingByBox.delete(boxIdText);
      return { ...outcome, ownedAfter };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return { ...toOutcome(transactionHash, null), reason, ownedAfter };
    }
  }

  /** 发送开盒交易，拿到哈希就返回；结果用 waitResult 查询 */
  static async send(
    boxIdText: string,
    type: BlindBoxType,
    count: DrawCount,
    ownedCount: string,
  ): Promise<BlindBoxSent> {
    if (!isUint(boxIdText)) throw new Error("盲盒链上编号无效");
    const pendingHash = this.getPendingTransaction(boxIdText);
    if (pendingHash) throw new Error(`该盲盒已有交易待确认，请勿重复开盒。交易哈希：${pendingHash}`);
    if (!Number.isSafeInteger(count) || count < 1) throw new Error("开盒数量无效");
    if (!isUint(ownedCount) || compareUint(ownedCount, String(count)) < 0) throw new Error("盲盒持有数量不足");

    const wallet = await ContractHelper.connect();
    const { contractInfo, prizeTypeName } = await this.checkDetail(boxIdText, type, count);
    await ContractHelper.verify(wallet, contractInfo.chainId);

    const txHash = await ContractHelper.send({
      contract: ContractHelper.contract(OPEN_BOX_ABI, contractInfo.serviceAddress, "盲盒合约"),
      method: "openBox",
      args: [boxIdText, String(type), String(count)],
      from: wallet,
      loadingText: "请在钱包中确认开盒",
    });

    // 广播后先记录，中途出错或玩家关闭进度弹窗也不会重复开盒
    const ownedAfter = subtractUint(ownedCount, String(count));
    this.pendingByBox.set(boxIdText, { type, count, transactionHash: txHash, ownedAfter });
    return { boxIdText, transactionHash: txHash, ownedAfter, prizeTypeName };
  }

  /** 轮询开盒结果，直到拿到最终结果、超时或被取消 */
  static async waitResult(sent: BlindBoxSent, options: BlindBoxWaitOptions = {}): Promise<BlindBoxOpenOutcome> {
    const { boxIdText, transactionHash, ownedAfter, prizeTypeName } = sent;
    const { isCancelled = () => false, interval = 2000, timeout = 60000 } = options;
    const deadline = timeout > 0 ? Date.now() + timeout : Infinity;
    const cancelled = (): BlindBoxOpenOutcome => ({ ...toOutcome(transactionHash, null), status: "cancelled" });

    let outcome: BlindBoxOpenOutcome | null = null;
    while (!outcome && Date.now() < deadline) {
      // 分段等待，关闭弹窗后能尽快停下
      for (let waited = 0; waited < interval && !isCancelled(); waited += 200) await sleep(200);
      if (isCancelled()) return { ...cancelled(), ownedAfter, prizeTypeName };
      try {
        const current = toOutcome(transactionHash, await BlindBoxServiceNet.queryOpenResult(transactionHash));
        if (current.status !== "pending") outcome = current;
      } catch (err) {
        console.warn("[BlindBoxOpen] 查询开盒结果失败，稍后重试:", err);
      }
    }
    // 查询返回时玩家可能刚好关了弹窗，以已关闭为准，结果留给下次 recheckPending
    if (isCancelled()) return { ...cancelled(), ownedAfter, prizeTypeName };

    outcome = outcome ?? toOutcome(transactionHash, null);
    if (outcome.status === "success" || outcome.status === "failed") this.pendingByBox.delete(boxIdText);
    return { ...outcome, ownedAfter, prizeTypeName };
  }

  /** 发送并等待结果（不显示进度弹窗时使用） */
  static async open(
    boxIdText: string,
    type: BlindBoxType,
    count: DrawCount,
    ownedCount: string,
  ): Promise<BlindBoxOpenOutcome> {
    return this.waitResult(await this.send(boxIdText, type, count, ownedCount));
  }

  /** 查 9-9，确认当前盲盒、奖品类型和数量可以开盒 */
  private static async checkDetail(boxIdText: string, type: BlindBoxType, count: number) {
    const detail = await BlindBoxServiceNet.queryBoxDetail(boxIdText);
    if (!detail.canOpen) throw new Error(detail.reason || "当前盲盒暂不可开盒");

    const info = detail.openInfo!;
    this.saveMaxCount(boxIdText, info.maxCount);
    const parameters = info.parameters.map(value => value.replace(/^_/, "").toLowerCase()).join(",");
    if (parameters !== "boxid,prizetype,count") throw new Error("9-9 返回的 openBox 参数顺序与合约 ABI 不匹配");
    if (info.minCount !== undefined && !(count >= info.minCount)) throw new Error(`开盒数量不能少于 ${info.minCount}`);
    if (info.maxCount !== undefined) {
      if (!isUint(info.maxCount)) throw new Error("9-9 返回的开盒数量上限无效");
      if (compareUint(String(count), info.maxCount) > 0) throw new Error(`单次最多开盒 ${info.maxCount} 个`);
    }

    // BlindBoxType 的值就是合约的 prizeType
    const prize = detail.prizeTypes!.find(item => Number(item.prizeType) === type);
    if (!prize) throw new Error(`该盲盒不支持当前页签的奖品类型（prizeType ${type}）`);
    return { contractInfo: detail.contractInfo, prizeTypeName: prize.prizeTypeName || `类型 ${type}` };
  }
}
