import { Node } from "cc";
import { util } from "../../common/util/Util";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import MarketServiceNet from "../../serviceNet/MarketServiceNet";
import type { MarketStep } from "../../serviceNet/MarketServiceNet";
import SystemServiceNet from "../../serviceNet/SystemServiceNet";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import ContractHelper, { abiMethod, sameAddress } from "../common/ContractHelper";
import { isUint } from "../common/utils/number";

/** 只声明用到的方法，签名来自《商店合约.md》 */
const MARKET_SERVICE_ABI = [abiMethod("buyGoods", ["uint256"], [], "payable")];
const GAME_SHOP_ABI = [abiMethod("purchaseItem", ["uint256", "bool"])];
const APPROVE_ABI = [abiMethod("approve", ["address", "uint256"])];

const PENDING_KEY = "erunala_market_pending_tx";
/** 最多可能依次出现清零授权、定额授权、业务交易，再留几次等节点读到新额度 */
const MAX_PREPARE = 8;

/** 一次购买，金额都是最小单位 */
export type MarketOrder = {
  /** 用户确认的价格 */
  amount: string;
  /** ERC20 支付代币地址；原生币支付时不传 */
  token?: string;
} & (
  | { kind: "shop"; itemId: string; useERA: boolean }
  | { kind: "goods"; goodsId: string; tradeTypeId: string }
);

export interface MarketOutcome {
  /** pending 表示已广播但未确认，不等于失败，禁止自动重发 */
  status: "success" | "failed" | "pending" | "cancelled";
  message: string;
}

/** 已广播但还没有最终结果的购买，落盘后重启仍可恢复 */
interface PendingPurchase {
  owner: string;
  kind: MarketOrder["kind"];
  /** 商品编号或挂单编号 */
  id: string;
  txHash: string;
}

/** 钱包要执行的合约调用，参数由前端按用户确认的订单生成 */
interface WalletCall {
  contract: any;
  method: string;
  args: Array<string | boolean>;
  value: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function idOf(order: MarketOrder): string {
  return order.kind === "shop" ? order.itemId : order.goodsId;
}

/**
 * 购买官方商品和玩家挂单（文档 15 第 6 节）：
 * 预检 → 需要时授权并重新预检 → 钱包签名 → 6-11 核验。
 */
export default class MarketPurchase {
  static async purchase(order: MarketOrder, parent: Node): Promise<MarketOutcome> {
    try {
      return await this.run(order, parent);
    } catch (err: any) {
      console.error("[MarketPurchase] 购买失败:", err);
      if (ContractHelper.isRejected(err)) return { status: "cancelled", message: "已取消购买" };
      return { status: "failed", message: `购买失败：${err?.message ?? err}` };
    }
  }

  private static async run(order: MarketOrder, parent: Node): Promise<MarketOutcome> {
    if (!isUint(idOf(order)) || !isUint(order.amount) || order.amount === "0") throw new Error("商品编号或价格无效");
    const wallet = await ContractHelper.connect();

    const previous = await this.checkPrevious(order, wallet, parent);
    if (previous) return previous;

    let approvedData = "";
    for (let i = 0; i < MAX_PREPARE; i++) {
      const step = order.kind === "shop"
        ? await MarketServiceNet.prepareShopPurchase(order.itemId, order.useERA, order.amount)
        : await MarketServiceNet.prepareBuyGoods(order.goodsId, order.tradeTypeId, order.amount);
      // 刚授权完节点可能还没读到新额度，等一等再预检，不让用户重复授权
      if (step.approval && step.data === approvedData) {
        await sleep(2000);
        continue;
      }

      const call = await this.checkStep(order, step, wallet);
      await ContractHelper.verify(wallet, step.chainId);
      const txHash = await ContractHelper.send({
        ...call,
        from: wallet,
        waitReceipt: step.approval,
        loadingText: step.approval ? "请在钱包中授权" : "请在钱包中确认购买",
      });
      if (step.approval) {
        approvedData = step.data;
        continue;
      }

      const pending: PendingPurchase = { owner: wallet, kind: order.kind, id: idOf(order), txHash };
      this.savePending(pending);
      const outcome = await ContractHelper.poll(async () => {
        const current = await this.checkResult(pending);
        return current.status === "pending" ? null : current;
      });
      return outcome ?? this.pendingOutcome(txHash);
    }
    throw new Error("授权额度尚未生效，请稍后重试");
  }

  // ================= 预检核对 =================

  /**
   * 核对预检返回的交易，确认它就是用户要买的东西：
   * 用订单参数重新编码一遍，必须与服务端给的 calldata 完全一致。
   */
  private static async checkStep(order: MarketOrder, step: MarketStep, wallet: string): Promise<WalletCall> {
    if (!sameAddress(step.from, wallet)) throw new Error("预检钱包与当前钱包不一致，请重新登录");
    if (!Number.isSafeInteger(step.chainId) || step.chainId < 1) throw new Error("预检返回的网络无效");
    if (typeof step.data !== "string" || !/^0x[0-9a-fA-F]+$/.test(step.data)) throw new Error("预检返回的交易数据无效");

    const value = BigInt(step.value || "0x0").toString();
    const service = order.kind === "shop" ? "GameShop" : "MarketService";

    if (step.approval) {
      if (!order.token || !sameAddress(step.to, order.token)) throw new Error("授权代币与商品支付币种不一致");
      // calldata = 4 字节方法 + 32 字节 spender + 32 字节额度
      const spender = `0x${step.data.slice(34, 74)}`;
      await this.checkAddress(service, spender);
      const contract = ContractHelper.contract(APPROVE_ABI, step.to, "支付代币");
      // 只允许清零或等于价格的定额授权
      for (const amount of [order.amount, "0"]) {
        const args = [spender, amount];
        if (value === "0" && this.sameCall(contract, "approve", args, step)) return { contract, method: "approve", args, value };
      }
      throw new Error("授权内容与商品价格不一致，已停止购买");
    }

    await this.checkAddress(service, step.to);
    const [abi, method, args]: [any[], string, Array<string | boolean>] = order.kind === "shop"
      ? [GAME_SHOP_ABI, "purchaseItem", [order.itemId, order.useERA]]
      : [MARKET_SERVICE_ABI, "buyGoods", [order.goodsId]];
    const contract = ContractHelper.contract(abi, step.to, "商店合约");
    if (!this.sameCall(contract, method, args, step) || value !== (order.token ? "0" : order.amount)) {
      throw new Error("待签名交易与所选商品不一致，已停止购买");
    }
    return { contract, method, args, value };
  }

  private static sameCall(contract: any, method: string, args: Array<string | boolean>, step: MarketStep): boolean {
    return step.method === method
      && String(contract.methods[method](...args).encodeABI()).toLowerCase() === step.data.toLowerCase();
  }

  /** 目标合约必须是 13-0 下发的地址；本地缓存最长 24 小时，不一致时重新拉取一次再比对 */
  private static async checkAddress(key: string, address: string): Promise<void> {
    if (sameAddress(SystemServiceNet.getContractAddress(key), address)) return;
    const cached = SystemServiceNet.contractConfigs;
    SystemServiceNet.queryContractConfigs();
    for (let i = 0; i < 25 && SystemServiceNet.contractConfigs === cached; i++) await sleep(200);
    if (!sameAddress(SystemServiceNet.getContractAddress(key), address)) {
      throw new Error(`${key} 合约地址与服务端配置不一致，已停止购买`);
    }
  }

  // ================= 结果核验 =================

  /** 同一商品上次的购买还没有结果时先补查，避免重复付款；返回 null 表示可以继续购买 */
  private static async checkPrevious(order: MarketOrder, wallet: string, parent: Node): Promise<MarketOutcome | null> {
    const previous = this.loadPending().find(item =>
      item.kind === order.kind && item.id === idOf(order) && sameAddress(item.owner, wallet));
    if (!previous) return null;

    const outcome = await this.checkResult(previous);
    if (outcome.status === "success") return { ...outcome, message: "上一次购买已成功，本次没有重复付款" };
    if (outcome.status === "failed") return null;

    // 先收起 Loading，避免挡住确认框
    LoadingManager.hide();
    let abandon = false;
    try {
      abandon = await util.message.confirmData(parent, {
        title: "上一笔购买未确认",
        message: `该商品的上一笔购买仍未确认，重复购买可能会多付一次钱。请先在钱包核对：\n${previous.txHash}\n确定不再等待并重新购买吗？`,
      });
    } finally {
      LoadingManager.show("处理中");
    }
    if (!abandon) return outcome;
    this.removePending(previous.txHash);
    return null;
  }

  /** 查一次 6-11；有最终结果时清除本地记录 */
  private static async checkResult(pending: PendingPurchase): Promise<MarketOutcome> {
    const { kind, id, txHash } = pending;
    const result = await MarketServiceNet.queryMarketResult(txHash);
    if (result.status === "PENDING" || result.status === "UNKNOWN") return this.pendingOutcome(txHash);

    this.removePending(txHash);
    if (result.status === "FAILED") return { status: "failed", message: `链上购买失败\n交易哈希：${txHash}` };
    const matched = result.status === "SUCCESS" && (kind === "shop"
      ? result.event === "ItemPurchased" && String(result.itemId) === id
      : result.event === "GoodsSold" && String(result.goodsId) === id);
    return matched
      ? { status: "success", message: "购买成功" }
      : { status: "failed", message: `交易与本次购买不匹配，请在钱包核对\n交易哈希：${txHash}` };
  }

  private static pendingOutcome(txHash: string): MarketOutcome {
    return { status: "pending", message: `交易已提交，确认可能需要一些时间，请勿重复购买\n交易哈希：${txHash}` };
  }

  // ================= 本地待确认记录 =================

  private static loadPending(): PendingPurchase[] {
    try {
      const list = JSON.parse(localStorage.getItem(PENDING_KEY) || "[]");
      return Array.isArray(list) ? list.filter(item => item && typeof item.txHash === "string") : [];
    } catch (err) {
      return [];
    }
  }

  private static writePending(list: PendingPurchase[]): void {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify(list));
    } catch (err) {
      console.warn("[MarketPurchase] 保存待确认交易失败:", err);
    }
  }

  private static savePending(item: PendingPurchase): void {
    this.writePending([...this.loadPending(), item]);
  }

  private static removePending(txHash: string): void {
    this.writePending(this.loadPending().filter(item => item.txHash !== txHash));
  }
}
