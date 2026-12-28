import { Node } from "cc";
import { util } from "../../common/util/Util";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import MiningServiceNet, { ELVES_NFT_TYPE } from "../../serviceNet/MiningServiceNet";
import type { MiningAction, MiningTxResult } from "../../serviceNet/MiningServiceNet";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import ContractHelper, { abiMethod, sameAddress } from "../common/ContractHelper";
import { addUint, formatUnits, isUint } from "../common/utils/number";
import { WALLET_REJECTED_TEXT } from "../../common/util/WalletError";

/** MiningService：只声明用到的方法 */
const MINING_POOL_ABI = [
  abiMethod("stakeNft", ["uint256", "uint256[]", "uint8"]),
  abiMethod("unstakeNftBatch", ["uint256[]"]),
  abiMethod("claimReward", ["uint256"]),
  abiMethod("claimAllRewards", []),
  abiMethod("pendingAllRewards", ["address"], ["uint256"]),
  abiMethod("pendingReward", ["uint256"], ["uint256"]),
];

/** 合约单次批量解押上限 */
const MAX_BATCH = 20;
const PENDING_KEY = "erunala_mining_pending_tx";
const POLL_INTERVAL = 3000;

const ACTION_TEXT: Record<MiningAction, string> = { STAKE: "质押", CLAIM: "领取", UNSTAKE: "取消质押" };

/** 已广播但还没有最终结果的交易，落盘后断线 / 重启仍可恢复 */
interface PendingMiningTx {
  chainId: number;
  miningId: string;
  owner: string;
  poolAddress: string;
  action: MiningAction;
  /** 本次涉及的精灵；空数组表示一键领取（claimAllRewards） */
  tokenIds: string[];
  /** 停挖结果按它核对 */
  stakingIds: string[];
  txHash: string;
}

/** 一条质押记录：合约用 stakingId，结果核验用 tokenId */
export interface MiningStakeRef {
  stakingId: string;
  tokenId: string;
}

/** 一次交易的参数 */
interface MiningRequest {
  tokenIds: string[];
  stakingIds: string[];
  miningId: string;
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
  /** 批量质押精灵到指定挖矿套餐 */
  static stakeBatch(miningId: string, tokenIds: string[], parent: Node): Promise<MiningTxOutcome> {
    return this.run("STAKE", { miningId, tokenIds, stakingIds: [] }, parent);
  }

  /** 批量取消质押（单只也走这里），合约会自动结算未领取的奖励 */
  static unstakeBatch(miningId: string, stakes: MiningStakeRef[], parent: Node): Promise<MiningTxOutcome> {
    return this.run("UNSTAKE", {
      miningId,
      tokenIds: stakes.map(s => s.tokenId),
      stakingIds: stakes.map(s => s.stakingId),
    }, parent);
  }

  /** 领取单条质押记录的奖励 */
  static claim(miningId: string, stake: MiningStakeRef, parent: Node): Promise<MiningTxOutcome> {
    return this.run("CLAIM", { miningId, tokenIds: [stake.tokenId], stakingIds: [stake.stakingId] }, parent);
  }

  /** 一键领取本人全部在押记录的奖励（合约单次最多 100 条） */
  static claimAll(miningId: string, parent: Node): Promise<MiningTxOutcome> {
    return this.run("CLAIM", { miningId, tokenIds: [], stakingIds: [] }, parent);
  }

  /**
   * 查询当前钱包在矿池内全部质押 NFT 的待领取奖励总额（预估，只读）。
   * 返回代币最小单位的字符串（ERA），换算显示用 formatTokenAmount。
   */
  static async getUserPendingRewards(miningId: string): Promise<string> {
    const { pool, wallet } = await this.readPool(miningId);
    return this.toUint(await pool.methods.pendingAllRewards(wallet).call());
  }

  /**
   * 查询单条质押记录的待领取奖励（预估，只读）；记录不存在时为 "0"。
   * 返回代币最小单位的字符串（ERA）。
   */
  static async pendingReward(miningId: string, stakingId: string): Promise<string> {
    if (!isUint(stakingId)) throw new Error("质押记录编号无效");
    const { pool } = await this.readPool(miningId);
    return this.toUint(await pool.methods.pendingReward(stakingId).call());
  }

  /** 只读查询用的矿池合约：核对钱包和网络，避免读到别的链上的数据 */
  private static async readPool(miningId: string): Promise<{ pool: any; wallet: string }> {
    const wallet = await ContractHelper.connect();
    const { chainId, poolAddress } = await MiningServiceNet.queryMiningContractInfo(miningId);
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

  private static async run(action: MiningAction, request: MiningRequest, parent: Node): Promise<MiningTxOutcome> {
    try {
      return await this.runInternal(action, request, parent);
    } catch (err: any) {
      console.error(`[MiningContract] ${action} failed:`, err);
      if (ContractHelper.isRejected(err)) return { status: "cancelled", message: WALLET_REJECTED_TEXT };
      return { status: "failed", message: `${ACTION_TEXT[action]}失败：${err?.message ?? err}` };
    }
  }

  private static async runInternal(action: MiningAction, request: MiningRequest, parent: Node): Promise<MiningTxOutcome> {
    const { tokenIds, stakingIds, miningId } = request;
    const isClaimAll = action === "CLAIM" && tokenIds.length === 0;
    if (!isClaimAll && tokenIds.length === 0) throw new Error("请选择精灵");
    if (!tokenIds.every(id => isUint(id))) throw new Error("精灵编号无效");
    if (!stakingIds.every(id => isUint(id))) throw new Error("质押记录编号无效");
    if (!isUint(miningId)) throw new Error("套餐编号无效");
    if (action === "UNSTAKE" && stakingIds.length > MAX_BATCH) throw new Error(`单次最多停挖 ${MAX_BATCH} 只`);

    const wallet = await ContractHelper.connect();
    // 合约地址每次从服务端动态读取，不写死
    const { chainId, poolAddress, nftAddress, canStake } = await MiningServiceNet.queryMiningContractInfo(miningId);
    await ContractHelper.verify(wallet, chainId);

    // 任意一只精灵还有未确认的交易，都要先核对
    const previous = this.loadPending().find(p => p.chainId === chainId
      && (isClaimAll ? p.miningId === miningId && p.tokenIds.length === 0 : p.tokenIds.some(id => tokenIds.indexOf(id) >= 0))
      && sameAddress(p.owner, wallet) && sameAddress(p.poolAddress, poolAddress));
    if (previous) {
      const outcome = await this.checkOnce(previous);
      const sameTokens = previous.tokenIds.length === tokenIds.length
        && tokenIds.every(id => previous.tokenIds.indexOf(id) >= 0);
      if (outcome.status === "success" && previous.action === action && sameTokens) return outcome;
      if (outcome.status === "pending") {
        const abandon = await this.confirm(parent, "上一笔交易未确认",
          `上一笔${ACTION_TEXT[previous.action]}交易仍未确认，重复操作可能多付网络费用。`
          + `请先在钱包核对：\n${previous.txHash}\n确定不再等待并重新操作吗？`);
        if (!abandon) return outcome;
        this.removePending(previous.txHash);
      }
    }

    const pool = ContractHelper.contract(MINING_POOL_ABI, poolAddress, "矿池合约");
    if (action === "STAKE") {
      if (!canStake) throw new Error("矿池暂不可用");
      // 先全部核对持有人，避免授权到一半才发现有精灵不可用（合约整批回滚）
      for (const tokenId of tokenIds) {
        const owner = await ContractHelper.nftOwner(nftAddress, tokenId);
        if (sameAddress(owner, poolAddress)) throw new Error(`精灵 #${tokenId} 已在挖矿中，请刷新列表`);
        if (!sameAddress(owner, wallet)) throw new Error(`当前钱包不是精灵 #${tokenId} 的持有人`);
      }
      if (tokenIds.length === 1) {
        await ContractHelper.approveNft(nftAddress, tokenIds[0], wallet, poolAddress);
      } else if (!await ContractHelper.isNftApproved(nftAddress, tokenIds, wallet, poolAddress)) {
        // 多只时一次授权全部精灵，不用每只签一次
        const agreed = await this.confirm(parent, "授权全部精灵",
          "质押多只精灵需要先授权矿池合约管理您钱包中的全部精灵（包括以后获得的），"
          + "授权后再次质押无需重复授权。\n如只想授权单只，请取消后每次选择 1 只。");
        if (!agreed) return { status: "cancelled", message: "已取消授权" };
        await ContractHelper.verify(wallet, chainId);
        await ContractHelper.approveAllNft(nftAddress, wallet, poolAddress);
      }
    }

    // 授权或确认框可能等待较久，发交易前再核对一次
    await ContractHelper.verify(wallet, chainId);
    const [method, args]: [string, any[]] = action === "STAKE"
      ? ["stakeNft", [miningId, tokenIds, String(ELVES_NFT_TYPE)]]
      : action === "UNSTAKE" ? ["unstakeNftBatch", [stakingIds]]
        : isClaimAll ? ["claimAllRewards", []] : ["claimReward", [stakingIds[0]]];
    const txHash = await ContractHelper.send({
      contract: pool, method, args, from: wallet, loadingText: `请在钱包中确认${ACTION_TEXT[action]}`,
    });

    const pending: PendingMiningTx = { chainId, miningId, owner: wallet, poolAddress, action, tokenIds, stakingIds, txHash };
    this.savePending(pending);
    const outcome = await ContractHelper.poll(async () => {
      const current = await this.checkOnce(pending);
      return current.status === "pending" ? null : current;
    }, POLL_INTERVAL);
    return outcome ?? this.pendingOutcome(pending);
  }

  /** 弹确认框；期间收起 Loading，避免挡住 */
  private static async confirm(parent: Node, title: string, message: string): Promise<boolean> {
    LoadingManager.hide();
    try {
      return await util.message.confirmData(parent, { title, message });
    } finally {
      LoadingManager.show("处理中");
    }
  }

  // ================= 结果核验 =================

  /** 查一次 10-8；有最终结果时清除本地待确认记录 */
  private static async checkOnce(pending: PendingMiningTx): Promise<MiningTxOutcome> {
    const result = await MiningServiceNet.queryMiningTxResult(pending.miningId, pending.txHash);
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
    // 批量质押 / 停挖要求每只精灵都有对应记录
    // 套餐模式的停挖事件只带 stakingId
    const matched = pending.action === "CLAIM"
      ? events.some(e => e.action === "CLAIM")
      : pending.action === "UNSTAKE"
        ? pending.stakingIds.every(id => events.some(e => e.action === "UNSTAKE" && String(e.stakingId) === id))
        : pending.tokenIds.every(id => events.some(e => e.action === "STAKE" && String(e.tokenId) === id));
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
      if (!Array.isArray(list)) return [];
      // 旧版本记录没有 miningId，无法调用 10-8 核验，忽略
      return list.filter(p => p && typeof p.txHash === "string" && typeof p.miningId === "string"
        && Array.isArray(p.tokenIds) && Array.isArray(p.stakingIds));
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
