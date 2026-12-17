import { LinkKit } from "../../common/3rd/LinkKit";
import { BlindBoxType } from "./BlindBoxPopup";
import BlindBoxServiceNet, {
  BlindBoxOpenReward,
} from "../../serviceNet/BlindBoxServiceNet";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";

const OPEN_BOX_ABI = [{
  type: "function",
  name: "openBox",
  stateMutability: "nonpayable",
  inputs: [
    { name: "_boxId", type: "uint256" },
    { name: "_prizeType", type: "uint8" },
    { name: "_count", type: "uint256" },
  ],
  outputs: [],
}];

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

function isUint(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value);
}

function compareUint(left: string, right: string): number {
  const a = left.replace(/^0+(?=\d)/, "");
  const b = right.replace(/^0+(?=\d)/, "");
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

function subtractUint(value: string, amount: number): string {
  const digits = value.split("").map(Number);
  let borrow = amount;
  for (let i = digits.length - 1; i >= 0 && borrow > 0; i--) {
    digits[i] -= borrow % 10;
    borrow = Math.floor(borrow / 10);
    if (digits[i] < 0) {
      digits[i] += 10;
      borrow++;
    }
  }
  return digits.join("").replace(/^0+(?=\d)/, "");
}

function selectedPrizeType(type: BlindBoxType): number {
  switch (type) {
    case BlindBoxType.SPIRIT: return 1;
    case BlindBoxType.EQUIP: return 2;
    case BlindBoxType.PROP: return 3;
    default: throw new Error("当前页签没有对应的合约奖品类型");
  }
}

function sendOpenTransaction(
  contract: any,
  args: string[],
  from: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let txHash = "";
    try {
      const tx = contract.methods.openBox(...args).send({ from, value: "0" });
      tx.on("transactionHash", (hash: string) => { txHash = hash; });
      tx.once("receipt", (receipt: any) => {
        const status = receipt?.status;
        if (status === false || status === 0 || status === "0" || status === "0x0" || status === "0x00") {
          reject(new Error(`openBox 交易执行失败${txHash ? `，哈希：${txHash}` : ""}`));
          return;
        }
        resolve(receipt?.transactionHash || txHash);
      });
      tx.on("error", (err: any) => {
        if (txHash) {
          resolve(txHash);
          return;
        }
        reject(new Error(err?.message || "openBox 钱包交易失败"));
      });
    } catch (err) {
      reject(err);
    }
  });
}

async function waitForOpenResult(txHash: string): Promise<BlindBoxOpenOutcome> {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      const result = await BlindBoxServiceNet.queryOpenResult(txHash);
      console.log("[BlindBoxOpen] 开盒结果查询", txHash, result);
      if (result.transactionStatus === "FAILED") {
        return {
          status: "failed",
          transactionHash: txHash,
          reason: result.reason || "开盒交易在链上执行失败",
          rewards: [],
          prizeTypeName: "",
        };
      }
      if (result.syncStatus === "SUCCESS") {
        return {
          status: "success",
          transactionHash: txHash,
          rewards: Array.isArray(result.rewards) ? result.rewards : [],
          prizeTypeName: "",
        };
      }
      if (result.syncStatus === "ERROR") {
        return {
          status: "error",
          transactionHash: txHash,
          reason: result.reason || "服务端同步开盒结果失败",
          rewards: [],
          prizeTypeName: "",
        };
      }
    } catch (err) {
      console.warn("[BlindBoxOpen] open result query failed:", err);
    }
    await new Promise<void>(resolve => setTimeout(resolve, 2000));
  }

  return {
    status: "pending",
    transactionHash: txHash,
    rewards: [],
    prizeTypeName: "",
  };
}

export default class BlindBoxOpen {
  private static pendingByBox = new Map<string, PendingOpen>();

  static getPendingTransaction(boxIdText: string): string | undefined {
    return this.pendingByBox.get(boxIdText)?.transactionHash;
  }

  static getPendingTransactions(): Array<{ boxIdText: string; transactionHash: string }> {
    return Array.from(this.pendingByBox.entries()).map(([boxIdText, pending]) => ({
      boxIdText,
      transactionHash: pending.transactionHash,
    }));
  }

  static async recheckPending(boxIdText: string): Promise<BlindBoxOpenOutcome | null> {
    const pending = this.pendingByBox.get(boxIdText);
    if (!pending) return null;

    try {
      const result = await BlindBoxServiceNet.queryOpenResult(pending.transactionHash);
      if (result.transactionStatus === "FAILED") {
        this.pendingByBox.delete(boxIdText);
        return {
          status: "failed",
          transactionHash: pending.transactionHash,
          reason: result.reason || "开盒交易在链上执行失败",
          rewards: [],
          prizeTypeName: "",
        };
      }
      if (result.syncStatus === "SUCCESS") {
        this.pendingByBox.delete(boxIdText);
        return {
          status: "success",
          transactionHash: pending.transactionHash,
          ownedAfter: pending.ownedAfter,
          rewards: result.rewards || [],
          prizeTypeName: "",
        };
      }
      return {
        status: result.syncStatus === "ERROR" ? "error" : "pending",
        transactionHash: pending.transactionHash,
        reason: result.reason,
        ownedAfter: pending.ownedAfter,
        rewards: [],
        prizeTypeName: "",
      };
    } catch (err) {
      return {
        status: "pending",
        transactionHash: pending.transactionHash,
        reason: err instanceof Error ? err.message : String(err),
        ownedAfter: pending.ownedAfter,
        rewards: [],
        prizeTypeName: "",
      };
    }
  }

  static async open(
    boxIdText: string,
    type: BlindBoxType,
    count: number,
    ownedCount: string,
  ): Promise<BlindBoxOpenOutcome> {
    if (!UserTokenManager.hasToken) throw new Error("请先登录钱包");
    if (!/^(0|[1-9]\d*)$/.test(boxIdText)) throw new Error("盲盒链上编号无效");
    const pending = this.pendingByBox.get(boxIdText);
    if (pending) {
      throw new Error(`该盲盒已有交易待确认，请勿重复开盒。交易哈希：${pending.transactionHash}`);
    }
    if (!Number.isSafeInteger(count) || count < 1) throw new Error("开盒数量无效");
    if (!isUint(ownedCount) || compareUint(ownedCount, String(count)) < 0) {
      throw new Error("盲盒持有数量不足");
    }

    const detail = await BlindBoxServiceNet.queryBoxDetail(boxIdText);
    if (!detail.canOpen) throw new Error(detail.reason || "当前盲盒暂不可开盒");

    const info = detail.openInfo!;
    const parameters = info.parameters.map(value => value.replace(/^_/, "").toLowerCase());
    if (parameters[0] !== "boxid" || parameters[1] !== "prizetype" || parameters[2] !== "count") {
      throw new Error("9-9 返回的 openBox 参数顺序与合约 ABI 不匹配");
    }
    if (info.minCount !== undefined
      && (!Number.isSafeInteger(info.minCount) || info.minCount < 1 || count < info.minCount)) {
      throw new Error(`开盒数量不能少于 ${info.minCount}`);
    }
    if (info.maxCount !== undefined) {
      if (!isUint(info.maxCount)) throw new Error("9-9 返回的开盒数量上限无效");
      if (compareUint(String(count), info.maxCount) > 0) {
        throw new Error(`单次最多开盒 ${info.maxCount} 个`);
      }
    }

    const prizeType = selectedPrizeType(type);
    const prizeTypeConfig = detail.prizeTypes!.find(item => Number(item.prizeType) === prizeType);
    if (!prizeTypeConfig) {
      throw new Error(`该盲盒不支持当前页签的奖品类型（prizeType ${prizeType}）`);
    }

    const linkKit = LinkKit.instance;
    if (!linkKit.web3 || !linkKit.hasWalletProvider) {
      throw new Error("未检测到可用钱包，请连接钱包后重试");
    }
    const walletAddress = await linkKit.connectWallet();
    if (!walletAddress) throw new Error("钱包连接失败");
    if (walletAddress.toLowerCase() !== UserTokenManager.address.toLowerCase()) {
      throw new Error("当前钱包与登录钱包不一致，请重新登录");
    }

    const chainId = Number(await linkKit.web3.eth.getChainId());
    if (chainId !== detail.contractInfo.chainId) {
      throw new Error(`请切换到盲盒要求的网络（Chain ID: ${detail.contractInfo.chainId}）`);
    }
    const currentAddress = await linkKit.connectWallet();
    if (!currentAddress
      || currentAddress.toLowerCase() !== walletAddress.toLowerCase()
      || currentAddress.toLowerCase() !== UserTokenManager.address.toLowerCase()) {
      throw new Error("钱包账户已变化，请重新登录后开盒");
    }

    const service = new linkKit.web3.eth.Contract(
      OPEN_BOX_ABI,
      detail.contractInfo.serviceAddress,
    );
    const txHash = await sendOpenTransaction(
      service,
      [boxIdText, String(prizeType), String(count)],
      walletAddress,
    );
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      throw new Error("钱包未返回有效交易哈希，无法确认开盒结果");
    }

    const outcome = await waitForOpenResult(txHash);
    console.log("open[BlindBoxOpen] 开盒结果", txHash, outcome);
    outcome.prizeTypeName = prizeTypeConfig.prizeTypeName || `类型 ${prizeType}`;
    if (outcome.status === "pending" || outcome.status === "error") {
      outcome.ownedAfter = subtractUint(ownedCount, count);
      this.pendingByBox.set(boxIdText, {
        transactionHash: txHash,
        ownedAfter: outcome.ownedAfter,
      });
    }
    return outcome;
  }
}
