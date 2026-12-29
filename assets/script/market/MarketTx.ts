import { Node } from "cc";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import Erc1155MarketServiceNet from "../../serviceNet/Erc1155MarketServiceNet";
import MarketServiceNet from "../../serviceNet/MarketServiceNet";
import type { MarketStep } from "../../serviceNet/MarketServiceNet";
import SystemServiceNet from "../../serviceNet/SystemServiceNet";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import ContractHelper, { abiMethod, sameAddress } from "../common/ContractHelper";
import { WALLET_REJECTED_TEXT } from "../../common/util/WalletError";
import { DialogManager } from "../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager";

const APPROVE = abiMethod("approve", ["address", "uint256"]);
const PENDING_KEY = "erunala_market_pending_tx";
/** 最多可能依次出现清零授权、定额授权、业务交易，再留几次等节点读到新额度 */
const MAX_PREPARE = 8;

/** 一笔要执行的市场交易，由各市场脚本生成 */
export interface MarketTask {
  /** 同一商品同一操作的标识，用来防止重复提交 */
  key: string;
  /** 提示文字里的操作名 */
  action: "购买" | "撤单";
  /** 目标合约在 13-0 里的名称 */
  service: "GameShop" | "MarketService" | "PropMarketService";
  /** 合约方法声明（abiMethod 的返回值） */
  method: ReturnType<typeof abiMethod>;
  args: Array<string | boolean>;
  /** 要支付的金额（最小单位）；token 不传表示原生币。撤单不传 pay */
  pay?: { amount: string; token?: string };
  /** 服务端预检，授权成功后会用同样的参数再次调用 */
  prepare(): Promise<MarketStep>;
  /** 成功结果里必须匹配的事件名和编号 */
  expect: Record<string, string>;
}

export interface MarketOutcome {
  /** pending 表示已广播但未确认，不等于失败，禁止自动重发 */
  status: "success" | "failed" | "pending" | "cancelled";
  message: string;
}

/** 已广播但还没有最终结果的交易，落盘后重启仍可恢复 */
interface PendingTx {
  owner: string;
  key: string;
  action: string;
  service: MarketTask["service"];
  expect: Record<string, string>;
  txHash: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 三种市场共用的钱包流程（文档 15 第 6 节、文档 16 第 4 节）：
 * 预检 → 需要时授权并重新预检 → 钱包签名 → 查询结果。
 */
export default class MarketTx {
  static async run(task: MarketTask, parent: Node): Promise<MarketOutcome> {
    try {
      return await this.runInternal(task, parent);
    } catch (err: any) {
      console.error(`[MarketTx] ${task.key} 失败:`, err);
      if (ContractHelper.isRejected(err)) return { status: "cancelled", message: WALLET_REJECTED_TEXT };
      return { status: "failed", message: `${task.action}失败：${err?.message ?? err}` };
    }
  }

  private static async runInternal(task: MarketTask, parent: Node): Promise<MarketOutcome> {
    if (task.pay?.amount === "0") throw new Error("商品价格无效");
    const wallet = await ContractHelper.connect();

    const previous = await this.checkPrevious(task, wallet, parent);
    if (previous) return previous;

    let approvedData = "";
    for (let i = 0; i < MAX_PREPARE; i++) {
      const step = await task.prepare();
      // 刚授权完节点可能还没读到新额度，等一等再预检，不让用户重复授权
      if (step.approval && step.data === approvedData) {
        await sleep(2000);
        continue;
      }

      const call = await this.checkStep(task, step, wallet);
      await ContractHelper.verify(wallet, step.chainId);
      const txHash = await ContractHelper.send({
        ...call,
        from: wallet,
        waitReceipt: step.approval,
        loadingText: step.approval ? "请在钱包中授权" : `请在钱包中确认${task.action}`,
      });
      if (step.approval) {
        approvedData = step.data;
        continue;
      }

      const { key, action, service, expect } = task;
      const pending: PendingTx = { owner: wallet, key, action, service, expect, txHash };
      this.savePending(pending);
      const outcome = await ContractHelper.poll(async () => {
        const current = await this.checkResult(pending);
        return current.status === "pending" ? null : current;
      });
      return outcome ?? this.pendingOutcome(pending);
    }
    throw new Error("授权额度尚未生效，请稍后重试");
  }

  // ================= 预检核对 =================

  /**
   * 核对预检返回的交易，确认它就是用户要做的操作：
   * 用任务参数重新编码一遍，必须与服务端给的 calldata 完全一致。
   */
  private static async checkStep(task: MarketTask, step: MarketStep, wallet: string) {
    if (!sameAddress(step.from, wallet)) throw new Error("预检钱包与当前钱包不一致，请重新登录");
    if (!Number.isSafeInteger(step.chainId) || step.chainId < 1) throw new Error("预检返回的网络无效");
    if (typeof step.data !== "string" || !/^0x[0-9a-fA-F]+$/.test(step.data)) throw new Error("预检返回的交易数据无效");
    const value = BigInt(step.value || "0x0").toString();

    if (step.approval) {
      if (!task.pay?.token || !sameAddress(step.to, task.pay.token)) throw new Error("授权代币与商品支付币种不一致");
      // calldata = 4 字节方法 + 32 字节 spender + 32 字节额度
      const spender = `0x${step.data.slice(34, 74)}`;
      await this.checkAddress(task.service, spender);
      const contract = ContractHelper.contract([APPROVE], step.to, "支付代币");
      // 只允许清零或等于价格的定额授权
      for (const amount of [task.pay.amount, "0"]) {
        const args = [spender, amount];
        if (value === "0" && this.sameCall(contract, APPROVE.name, args, step)) {
          return { contract, method: APPROVE.name, args, value };
        }
      }
      throw new Error("授权内容与商品价格不一致，已停止操作");
    }

    await this.checkAddress(task.service, step.to);
    const { name } = task.method;
    const contract = ContractHelper.contract([task.method], step.to, "市场合约");
    const expected = task.pay && !task.pay.token ? task.pay.amount : "0";
    if (!this.sameCall(contract, name, task.args, step) || value !== expected) {
      throw new Error("待签名交易与所选商品不一致，已停止操作");
    }
    return { contract, method: name, args: task.args, value };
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
      throw new Error(`${key} 合约地址与服务端配置不一致，已停止操作`);
    }
  }

  // ================= 结果核验 =================

  /** 同一商品上次的交易还没有结果时先补查，避免重复付款；返回 null 表示可以继续 */
  private static async checkPrevious(task: MarketTask, wallet: string, parent: Node): Promise<MarketOutcome | null> {
    const previous = this.loadPending().find(item => item.key === task.key && sameAddress(item.owner, wallet));
    if (!previous) return null;

    const outcome = await this.checkResult(previous);
    if (outcome.status === "success") return { ...outcome, message: `上一次${task.action}已成功，本次没有重复提交` };
    if (outcome.status === "failed") return null;

    // 先收起 Loading，避免挡住确认框
    LoadingManager.hide();
    let abandon = false;
    try {
      abandon = await DialogManager.show({
        title: `上一笔${task.action}未确认`,
        message: `该商品的上一笔${task.action}仍未确认，重复操作可能会多付一次钱。请先在钱包核对：\n${previous.txHash}\n确定不再等待并重新${task.action}吗？`,
      });
    } finally {
      LoadingManager.show("处理中");
    }
    if (!abandon) return outcome;
    this.removePending(previous.txHash);
    return null;
  }

  /** 查一次结果；有最终结果时清除本地记录 */
  private static async checkResult(pending: PendingTx): Promise<MarketOutcome> {
    const { txHash, action, expect } = pending;
    const result = pending.service === "PropMarketService"
      ? await Erc1155MarketServiceNet.queryOrderResult(txHash)
      : await MarketServiceNet.queryMarketResult(txHash);
    if (result.status === "PENDING" || result.status === "UNKNOWN") return this.pendingOutcome(pending);

    this.removePending(txHash);
    if (result.status === "FAILED") return { status: "failed", message: `链上${action}失败\n交易哈希：${txHash}` };
    const matched = result.status === "SUCCESS"
      && Object.keys(expect).every(field => String(result[field]) === expect[field]);
    return matched
      ? { status: "success", message: `${action}成功` }
      : { status: "failed", message: `交易与本次${action}不匹配，请在钱包核对\n交易哈希：${txHash}` };
  }

  private static pendingOutcome({ action, txHash }: PendingTx): MarketOutcome {
    return { status: "pending", message: `交易已提交，确认可能需要一些时间，请勿重复${action}\n交易哈希：${txHash}` };
  }

  // ================= 本地待确认记录 =================

  private static loadPending(): PendingTx[] {
    try {
      const list = JSON.parse(localStorage.getItem(PENDING_KEY) || "[]");
      return Array.isArray(list) ? list.filter(item => item?.key && item.expect && item.txHash) : [];
    } catch (err) {
      return [];
    }
  }

  private static writePending(list: PendingTx[]): void {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify(list));
    } catch (err) {
      console.warn("[MarketTx] 保存待确认交易失败:", err);
    }
  }

  private static savePending(item: PendingTx): void {
    this.writePending([...this.loadPending(), item]);
  }

  private static removePending(txHash: string): void {
    this.writePending(this.loadPending().filter(item => item.txHash !== txHash));
  }
}
