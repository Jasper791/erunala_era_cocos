import BlindBoxServiceNet from "../../serviceNet/BlindBoxServiceNet";
import type { BlindBoxOpenResult, BlindBoxOpenReward } from "../../serviceNet/BlindBoxServiceNet";
import ContractHelper, { abiMethod } from "../common/ContractHelper";
import { compareUint, isUint, subtractUint } from "../common/utils/number";
import { BlindBoxType } from "./BlindBoxPopup";

const OPEN_BOX_ABI = [abiMethod("openBox", ["uint256", "uint8", "uint256"])];

export interface BlindBoxOpenOutcome {
  status: "success" | "failed" | "pending" | "error";
  transactionHash: string;
  reason?: string;
  ownedAfter?: string;
  rewards: BlindBoxOpenReward[];
  prizeTypeName: string;
}

interface PendingOpen {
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

  static getPendingTransaction(boxIdText: string): string | undefined {
    return this.pendingByBox.get(boxIdText)?.transactionHash;
  }

  static getPendingTransactions(): Array<{ boxIdText: string; transactionHash: string }> {
    return Array.from(this.pendingByBox.entries())
      .map(([boxIdText, pending]) => ({ boxIdText, transactionHash: pending.transactionHash }));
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

  static async open(
    boxIdText: string,
    type: BlindBoxType,
    count: number,
    ownedCount: string,
  ): Promise<BlindBoxOpenOutcome> {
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

    // 广播后先记录，中途出错也不会重复开盒
    const ownedAfter = subtractUint(ownedCount, String(count));
    this.pendingByBox.set(boxIdText, { transactionHash: txHash, ownedAfter });
    const outcome = await ContractHelper.poll(async () => {
      const current = toOutcome(txHash, await BlindBoxServiceNet.queryOpenResult(txHash));
      return current.status === "pending" ? null : current;
    }) ?? toOutcome(txHash, null);

    if (outcome.status === "success" || outcome.status === "failed") this.pendingByBox.delete(boxIdText);
    return { ...outcome, ownedAfter, prizeTypeName };
  }

  /** 查 9-9，确认当前盲盒、奖品类型和数量可以开盒 */
  private static async checkDetail(boxIdText: string, type: BlindBoxType, count: number) {
    const detail = await BlindBoxServiceNet.queryBoxDetail(boxIdText);
    if (!detail.canOpen) throw new Error(detail.reason || "当前盲盒暂不可开盒");

    const info = detail.openInfo!;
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
