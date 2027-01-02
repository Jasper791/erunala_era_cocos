import { WALLET_REJECTED_TEXT } from "../../common/util/WalletError";
import { chainInfo } from "../../resources/config-rerouce/chain-config";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import { DialogManager } from "../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager";
import PvpBattleServiceNet from "../../serviceNet/PvpBattleServiceNet";
import type { PvpCheck, PvpDefenseOperation } from "../../serviceNet/PvpBattleServiceNet";
import FormationContract from "../battleFormation/FormationContract";
import type { FormationUnit } from "../battleFormation/FormationContract";
import ContractHelper, { abiMethod, sameAddress } from "../common/ContractHelper";
import { compareUint, parseUnits, subtractUint } from "../common/utils/number";

/** 完整 ABI 在 common/config/abis/DefenseService.json */
const DEFENSE_ABI = [
  abiMethod("createTable", ["uint256", "uint256"], [], "payable"),
  abiMethod("challenge", ["uint256", "uint256[]", "uint256"], [], "payable"),
  abiMethod("updateEntryFee", ["uint256", "uint256"], [], "payable"),
  abiMethod("closeTable", ["uint256"]),
];

/**
 * 挑战时合约会跑战斗引擎，消耗随随机种子变化，钱包估算的值可能偏小导致失败，
 * 《防守布阵与组队战V2流程说明》要求固定 3,500,000。其他方法按钱包估算。
 */
const CHALLENGE_GAS = 3500000;

/** 布阵、授权上链后，服务端可能晚几秒才读到 */
const RECHECK_INTERVAL = 2000;
const RECHECK_TIMES = 10;

interface Operation {
  action: string;
  method: "createTable" | "challenge" | "updateEntryFee" | "closeTable";
  check: () => Promise<PvpCheck>;
  /** 出战或防守的阵容，来自链上布阵 */
  units?: FormationUnit[];
  /** 应付金额（最小单位），和服务端返回的 needPay 不一致时不发交易 */
  pay: (check: PvpCheck, toUnits: (amount: string) => string) => string;
  args: (check: PvpCheck, toUnits: (amount: string) => string) => any[];
  /** 付款前给玩家确认的文字；不传表示界面上已经确认过 */
  confirm?: (check: PvpCheck) => { title: string; message: string };
}

/** 一次操作的结果 */
export interface DefenseReceipt {
  /** 业务交易哈希，不是授权或布阵的 */
  hash: string;
  check: PvpCheck;
}

/**
 * 防守合约 DefenseService：发布、挑战、调整报名费、下架。每个操作的步骤都一样：
 * 预检查 → 授权（需要时）→ 重新检查 → 模拟执行 → 钱包签名 → 等待上链。
 * 阵容只用链上已有的布阵，这里不会改布阵；要换阵容去布阵页保存。
 * 合约地址、币种、金额都来自预检查；中途有变化就停止，不会按新价格付款。
 */
export default class DefenseContract {
  /** 有交易在进行时不再发起新的，避免重复付款 */
  private static busy = false;

  /** 挑战一桌；玩家在确认框点取消时返回 null */
  static challenge(target: { tableId: string; fee: string }, units: FormationUnit[]): Promise<DefenseReceipt | null> {
    const { tableId, fee } = target;
    return this.run({
      action: "挑战", method: "challenge", units,
      check: () => PvpBattleServiceNet.checkChallenge(tableId, fee, units),
      pay: (_, toUnits) => toUnits(fee),
      args: check => [tableId, units.map(u => u.unitId), String(check.tradeTypeId)],
      confirm: check => ({
        title: "报名并开战",
        message: `报名费：${fee} ${check.symbol}\n获胜净赚：${check.winProfit} ${check.symbol}`,
      }),
    });
  }

  /** 发布防守布阵，报名费同时作为押金 */
  static create(units: FormationUnit[], tradeTypeId: string, fee: string): Promise<DefenseReceipt | null> {
    return this.run({
      action: "发布", method: "createTable", units,
      check: () => this.checkDefense("CREATE", { tradeTypeId, entryFee: fee }, units),
      pay: (_, toUnits) => toUnits(fee),
      args: (_, toUnits) => [tradeTypeId, toUnits(fee)],
    });
  }

  /** 调整报名费：调高补差额，调低退差额。oldFee 为界面上显示的当前报名费 */
  static updateFee(tableId: string, oldFee: string, fee: string): Promise<DefenseReceipt | null> {
    return this.run({
      action: "调整报名费", method: "updateEntryFee",
      check: () => this.checkDefense("UPDATE_FEE", { tableId, entryFee: fee }),
      pay: (check, toUnits) => {
        const from = toUnits(check.oldEntryFee), to = toUnits(fee);
        if (from !== toUnits(oldFee)) throw new Error("当前报名费已变化，请刷新后重试");
        return compareUint(to, from) > 0 ? subtractUint(to, from) : "0";
      },
      args: (_, toUnits) => [tableId, toUnits(fee)],
    });
  }

  /** 下架布阵，退还押金 */
  static close(tableId: string): Promise<DefenseReceipt | null> {
    return this.run({
      action: "删除", method: "closeTable",
      check: () => this.checkDefense("CLOSE", { tableId }),
      pay: () => "0",
      args: () => [tableId],
    });
  }

  // ================= 内部 =================

  private static checkDefense(
    operation: PvpDefenseOperation, data: { tableId?: string; tradeTypeId?: string; entryFee?: string }, units?: FormationUnit[],
  ): Promise<PvpCheck> {
    return PvpBattleServiceNet.checkDefense(operation, data, units);
  }

  private static async run(op: Operation): Promise<DefenseReceipt | null> {
    if (this.busy) throw new Error("上一笔操作还在处理中，请稍候");
    this.busy = true;
    try {
      const first = await LoadingManager.run(async () => {
        await ContractHelper.connect();
        const check = await op.check();
        this.assertUsable(check);
        return check;
      }, "检查中");

      if (op.confirm) {
        const { title, message } = op.confirm(first);
        if (!await DialogManager.confirm(message, title)) return null;
      }
      return await LoadingManager.run(() => this.execute(op, first), "处理中");
    } catch (err: any) {
      console.error(`[DefenseContract] ${op.action}失败`, err);
      throw new Error(this.friendly(err, op.action));
    } finally {
      this.busy = false;
    }
  }

  private static async execute(op: Operation, first: PvpCheck): Promise<DefenseReceipt> {
    const wallet = await ContractHelper.connect();
    await ContractHelper.verify(wallet, chainInfo.id);
    const token = first.tokenAddress || undefined;
    const decimals = await ContractHelper.decimalsOf(token);
    if (decimals !== Number(first.decimals)) throw new Error("币种精度和链上不一致，请联系客服");
    const toUnits = (amount: string) => parseUnits(String(amount ?? "0"), decimals);

    const amount = op.pay(first, toUnits);
    const assertSame = (check: PvpCheck) => {
      const same = check.tradeTypeId === first.tradeTypeId && sameAddress(check.spender, first.spender)
        && (check.tokenAddress || "").toLowerCase() === (first.tokenAddress || "").toLowerCase()
        && op.pay(check, toUnits) === amount && toUnits(check.needPay) === amount;
      if (!same) throw new Error("报名费已变化，请返回重新确认");
    };
    assertSame(first);

    let check = first;
    if (check.needSyncFormation) {
      // 阵容就是从链上读的，还提示要同步说明服务端没跟上，等它读到即可
      check = await this.recheck(op, c => !c.needSyncFormation, "服务器还没同步到最新的布阵，请稍后再试");
      assertSame(check);
    }
    if (token && amount !== "0" && check.needApprove) {
      await ContractHelper.prepareErc20({ token, wallet, amount, spender: check.spender });
      check = await this.recheck(op, c => !c.needApprove, "授权已上链，服务器还在同步，请稍后再试");
      assertSame(check);
    }
    if (!this.isReady(check)) throw new Error(check.reason || `当前无法${op.action}`);

    if (op.method === "createTable") await this.assertFormation(op.units);

    const contract = ContractHelper.contract(DEFENSE_ABI, check.spender, "防守合约");
    const args = op.args(check, toUnits);
    const value = token ? "0" : amount;
    await ContractHelper.verify(wallet, chainInfo.id);
    // 先模拟执行，合约会拒绝时直接提示，不让玩家白付网络费用
    await contract.methods[op.method](...args).call({ from: wallet, value });
    const hash = await ContractHelper.send({
      contract, method: op.method, args, from: wallet, value,
      gas: op.method === "challenge" ? CHALLENGE_GAS : undefined,
      loadingText: `请在钱包中确认${op.action}`, waitReceipt: true,
    });
    return { hash, check };
  }

  /** createTable 不传精灵编号，合约直接锁定整套链上布阵，所以发布前要确认和玩家看到的一致 */
  private static async assertFormation(units: FormationUnit[] = []): Promise<void> {
    const keyOf = (list: FormationUnit[]) => list.map(u => `${u.unitId}-${u.row}-${u.clo}`).sort().join(",");
    const chain = await FormationContract.getElvesFormation();
    if (keyOf(chain.units) !== keyOf(units)) throw new Error("链上布阵已变化，请返回重新打开发布页");
  }

  /** 重新预检查，直到服务端读到刚才上链的结果；接口报错直接抛出 */
  private static async recheck(op: Operation, done: (check: PvpCheck) => boolean, timeoutText: string): Promise<PvpCheck> {
    for (let i = 0; i < RECHECK_TIMES; i++) {
      if (i > 0) await new Promise(resolve => setTimeout(resolve, RECHECK_INTERVAL));
      const check = await op.check();
      if (done(check)) return check;
    }
    throw new Error(timeoutText);
  }

  private static isReady(check: PvpCheck): boolean {
    return (check.canChallenge ?? check.canSubmit) === true;
  }

  /** 只差服务端同步布阵或授权时可以继续，其他问题直接提示 */
  private static assertUsable(check: PvpCheck): void {
    if (!check.balanceEnough) throw new Error(`余额不足，需要 ${check.needPay} ${check.symbol}`);
    if (!this.isReady(check) && !check.needSyncFormation && !check.needApprove) {
      throw new Error(check.reason || "当前无法操作，请稍后再试");
    }
  }

  private static friendly(err: any, action: string): string {
    const msg = String(err?.message ?? err ?? "");
    if (ContractHelper.isRejected(err)) return WALLET_REJECTED_TEXT;
    // 已经确定失败的要先判断，不能提示成“未确认”
    if (ContractHelper.isReverted(err)) return `${action}失败：链上执行未通过，资金没有变动，只消耗了网络费用，请刷新后重试`;
    if (/交易哈希/.test(msg)) return `${action}结果未确认，请在钱包中核对交易，勿重复操作`;
    if (/insufficient funds|insufficient native/i.test(msg)) return "钱包主币不足以支付费用和网络费用";
    if (/revert/i.test(msg)) {
      const reason = msg.match(/reverted:?\s*([^,\n{]+)/i)?.[1]?.trim();
      return `合约拒绝${action}${reason ? `：${reason}` : "，状态可能已变化，请刷新后重试"}`;
    }
    return msg.length > 80 ? `${action}失败：${msg.slice(0, 80)}…` : msg || `${action}失败，请重试`;
  }
}
