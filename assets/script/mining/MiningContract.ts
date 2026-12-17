import { Node } from "cc";
import { util } from "../../common/util/Util";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import MiningServiceNet, { ELVES_NFT_TYPE } from "../../serviceNet/MiningServiceNet";
import type { MiningAction, MiningTxResult } from "../../serviceNet/MiningServiceNet";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import ContractHelper, { abiMethod, sameAddress } from "../common/ContractHelper";
import { addUint, formatUnits, isUint } from "../common/utils/number";

/** MiningPool：只声明用到的方法，签名来自《挖矿合约.md》 */
const MINING_POOL_ABI = [
  abiMethod("stake", ["uint256", "uint8"]),
  abiMethod("unstake", ["uint256"]),
  abiMethod("claimReward", ["uint256"]),
  abiMethod("claimAll", []),
  abiMethod("getUserStakes", ["address"], ["uint256[]"]),
  abiMethod("getUserPendingRewards", ["address"], ["uint256"]),
  abiMethod("pendingReward", ["uint256"], ["uint256"]),
];

const PENDING_KEY = "erunala_mining_pending_tx";
const POLL_INTERVAL = 3000;

const ACTION_TEXT: Record<MiningAction, string> = { STAKE: "质押", CLAIM: "领取", UNSTAKE: "取消质押" };

/** 已广播但还没有最终结果的交易，落盘后断线 / 重启仍可恢复 */
interface PendingMiningTx {
  chainId: number;
  owner: string;
  poolAddress: string;
  action: MiningAction;
  /** 空字符串表示一键领取（claimAll） */
  tokenId: string;
  txHash: string;
}

export interface MiningTxOutcome {
  /** pending 表示已广播但未确认，不等于失败，禁止自动重发 */
  status: "success" | "failed" | "pending" | "cancelled";
  message: string;
  txHash?: string;
  /** 本次领取金额（代币最小单位），仅交易内有 CLAIM 事件时存在 */
  claimedRaw?: string;
}

/** 最小单位 → 显示金额；精度未知时返回「—」，不默认按 18 位换算 */
export function formatTokenAmount(raw: string | null | undefined, decimals: number | null | undefined): string {
  return isUint(raw) && typeof decimals === "number" && decimals >= 0 ? formatUnits(raw, decimals) : "—";
}

/**
 * 精灵挖矿合约：质押 / 取消质押 / 领取。
 * 钱包、授权、发交易、轮询等公共步骤在 ContractHelper，这里只处理挖矿业务。
 */
export default class MiningContract {
  /** 质押单只精灵。合约不支持批量，每次只接收一个 tokenId */
  static stake(tokenId: string, parent: Node): Promise<MiningTxOutcome> {
    return this.run("STAKE", tokenId, parent);
  }

  /** 取消质押，合约会自动结算该精灵未领取的奖励 */
  static unstake(tokenId: string, parent: Node): Promise<MiningTxOutcome> {
    return this.run("UNSTAKE", tokenId, parent);
  }

  /** 领取单只精灵的奖励 */
  static claim(tokenId: string, parent: Node): Promise<MiningTxOutcome> {
    return this.run("CLAIM", tokenId, parent);
  }

  /** 一键领取该钱包在矿池内全部 NFT 的奖励 */
  static claimAll(parent: Node): Promise<MiningTxOutcome> {
    return this.run("CLAIM", "", parent);
  }

  /**
   * 查询当前钱包在矿池内全部质押 NFT 的待领取奖励总额（预估，只读）。
   * 返回代币最小单位的字符串（ERA），换算显示用 formatTokenAmount。
   */
  static async getUserPendingRewards(): Promise<string> {
    const { pool, wallet } = await this.readPool();
    return this.toUint(await pool.methods.getUserPendingRewards(wallet).call());
  }

  /**
   * 查询单个已质押 NFT 的待领取奖励（预估，只读）；未质押或暂无产出时为 "0"。
   * 返回代币最小单位的字符串（ERA）。
   */
  static async pendingReward(tokenId: string): Promise<string> {
    if (!isUint(tokenId)) throw new Error("精灵编号无效");
    const { pool } = await this.readPool();
    return this.toUint(await pool.methods.pendingReward(tokenId).call());
  }

  /** 只读查询用的矿池合约：核对钱包和网络，避免读到别的链上的数据 */
  private static async readPool(): Promise<{ pool: any; wallet: string }> {
    const wallet = await ContractHelper.connect();
    const { chainId, poolAddress } = await MiningServiceNet.queryMiningContractInfo();
    await ContractHelper.verify(wallet, chainId);
    return { pool: ContractHelper.contract(MINING_POOL_ABI, poolAddress, "矿池合约"), wallet };
  }

  private static toUint(value: unknown): string {
    const text = String(value);
    if (!isUint(text)) throw new Error("无法读取待领取奖励");
    return text;
  }

  /** 进入页面时恢复上次未确认的交易：只查结果，不重发 */
  static async resumePending(): Promise<MiningTxOutcome[]> {
    const outcomes: MiningTxOutcome[] = [];
    const mine = this.loadPending().filter(p => sameAddress(p.owner, UserTokenManager.address));
    for (const item of mine) {
      try {
        const outcome = await this.checkOnce(item);
        if (outcome.status !== "pending") outcomes.push(outcome);
      } catch (err) {
        console.warn("[MiningContract] 恢复交易查询失败:", item.txHash, err);
      }
    }
    return outcomes;
  }

  // ================= 主流程 =================

  private static async run(action: MiningAction, tokenId: string, parent: Node): Promise<MiningTxOutcome> {
    try {
      return await this.runInternal(action, tokenId, parent);
    } catch (err: any) {
      console.error(`[MiningContract] ${action} failed:`, err);
      if (ContractHelper.isRejected(err)) return { status: "cancelled", message: "已取消签名" };
      return { status: "failed", message: `${ACTION_TEXT[action]}失败：${err?.message ?? err}` };
    }
  }

  private static async runInternal(action: MiningAction, tokenId: string, parent: Node): Promise<MiningTxOutcome> {
    const isClaimAll = action === "CLAIM" && tokenId === "";
    if (!isClaimAll && !isUint(tokenId)) throw new Error("精灵编号无效");

    const wallet = await ContractHelper.connect();
    // 合约地址每次从服务端动态读取，不写死
    const { chainId, poolAddress, nftAddress, canStake } = await MiningServiceNet.queryMiningContractInfo();
    await ContractHelper.verify(wallet, chainId);

    const previous = this.loadPending().find(p => p.tokenId === tokenId && p.chainId === chainId
      && sameAddress(p.owner, wallet) && sameAddress(p.poolAddress, poolAddress));
    if (previous) {
      const outcome = await this.checkOnce(previous);
      if (outcome.status === "success" && previous.action === action) return outcome;
      if (outcome.status === "pending") {
        // 先收起 Loading，避免挡住确认框
        LoadingManager.hide();
        let abandon = false;
        try {
          abandon = await util.message.confirmData(parent, {
            title: "上一笔交易未确认",
            message: `上一笔${ACTION_TEXT[previous.action]}交易仍未确认，重复操作可能多付网络费用。`
              + `请先在钱包核对：\n${previous.txHash}\n确定不再等待并重新操作吗？`,
          });
        } finally {
          LoadingManager.show("处理中");
        }
        if (!abandon) return outcome;
        this.removePending(previous.txHash);
      }
    }

    const pool = ContractHelper.contract(MINING_POOL_ABI, poolAddress, "矿池合约");
    if (action === "STAKE") {
      if (!canStake) throw new Error("矿池暂不可用");
      const owner = await ContractHelper.nftOwner(nftAddress, tokenId);
      if (sameAddress(owner, poolAddress)) throw new Error("该精灵已在挖矿中，请刷新列表");
      if (!sameAddress(owner, wallet)) throw new Error("当前钱包不是该精灵的持有人");
      await ContractHelper.approveNft(nftAddress, tokenId, wallet, poolAddress);
    } else if (!isClaimAll) {
      const stakes: unknown[] = await pool.methods.getUserStakes(wallet).call();
      if (!stakes.some(id => String(id) === tokenId)) throw new Error("该精灵当前不在挖矿中，请刷新列表");
    }

    // 授权或确认框可能等待较久，发交易前再核对一次
    await ContractHelper.verify(wallet, chainId);
    const [method, args]: [string, string[]] = action === "STAKE" ? ["stake", [tokenId, String(ELVES_NFT_TYPE)]]
      : action === "UNSTAKE" ? ["unstake", [tokenId]]
        : isClaimAll ? ["claimAll", []] : ["claimReward", [tokenId]];
    const txHash = await ContractHelper.send({
      contract: pool, method, args, from: wallet, loadingText: `请在钱包中确认${ACTION_TEXT[action]}`,
    });

    const pending: PendingMiningTx = { chainId, owner: wallet, poolAddress, action, tokenId, txHash };
    this.savePending(pending);
    const outcome = await ContractHelper.poll(async () => {
      const current = await this.checkOnce(pending);
      return current.status === "pending" ? null : current;
    }, POLL_INTERVAL);
    return outcome ?? this.pendingOutcome(pending);
  }

  // ================= 结果核验 =================

  /** 查一次 10-8；有最终结果时清除本地待确认记录 */
  private static async checkOnce(pending: PendingMiningTx): Promise<MiningTxOutcome> {
    const result = await MiningServiceNet.queryMiningTxResult(pending.txHash);
    const outcome = this.toOutcome(pending, result);
    if (outcome.status !== "pending") this.removePending(pending.txHash);
    return outcome;
  }

  private static toOutcome(pending: PendingMiningTx, result: MiningTxResult): MiningTxOutcome {
    const text = ACTION_TEXT[pending.action];
    const txHash = pending.txHash;
    if (result.status === "FAILED") {
      return { status: "failed", txHash, message: `${text}交易执行失败，请查看钱包详情\n交易哈希：${txHash}` };
    }
    if (result.status === "MISMATCH") {
      return { status: "failed", txHash, message: `交易与当前账户不匹配，请核对网络、账户和交易\n交易哈希：${txHash}` };
    }
    if (result.status !== "SUCCESS") return this.pendingOutcome(pending);

    // 一笔交易可能有多条事件（退出会同时领取），不能只看第一条
    const events = result.events || [];
    const matched = events.some(e => e.action === pending.action
      && (pending.action === "CLAIM" || e.tokenId === pending.tokenId));
    if (!matched) {
      return { status: "failed", txHash, message: `交易中没有找到对应的${text}记录，请核对交易\n交易哈希：${txHash}` };
    }
    const claims = events.filter(e => e.action === "CLAIM" && /^\d+$/.test(e.rawAmount || ""));
    return {
      status: "success",
      txHash,
      message: `${text}成功`,
      claimedRaw: claims.length ? claims.reduce((sum, e) => addUint(sum, e.rawAmount!), "0") : undefined,
    };
  }

  private static pendingOutcome(pending: PendingMiningTx): MiningTxOutcome {
    return {
      status: "pending",
      txHash: pending.txHash,
      message: `交易已提交，确认可能需要一些时间，请勿重复操作\n交易哈希：${pending.txHash}`,
    };
  }

  // ================= 本地待确认记录 =================

  private static loadPending(): PendingMiningTx[] {
    try {
      const list = JSON.parse(localStorage.getItem(PENDING_KEY) || "[]");
      return Array.isArray(list) ? list.filter(p => p && typeof p.txHash === "string") : [];
    } catch (err) {
      return [];
    }
  }

  private static writePending(list: PendingMiningTx[]): void {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify(list));
    } catch (err) {
      console.warn("[MiningContract] 保存待确认交易失败:", err);
    }
  }

  private static savePending(item: PendingMiningTx): void {
    this.writePending([...this.loadPending().filter(p => p.txHash !== item.txHash), item]);
  }

  private static removePending(txHash: string): void {
    this.writePending(this.loadPending().filter(p => p.txHash !== txHash));
  }
}
