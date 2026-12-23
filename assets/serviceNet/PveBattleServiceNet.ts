/*
 * 【改动 2026-12-23】PVE 关卡
 * - 按接口文档 17 整个重写：原来的请求没有传 stageId、roomId，结果字段也与文档不符
 * - 接口：12-0 ~ 12-5、12-15，推送 12-200 ~ 12-202
 * - 原来的方法（createPveBattle 等）已去掉，改动前项目里没有地方使用
 * - 状态：未测试；属于战斗逻辑
 */
import LogUtils from "../common/util/LogUtils";
import { CmdDataModel, PveBattleCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import UserTokenManager from "./mgr/UserTokenManager";
import { PveBattleEventBus, PveBattleEventName } from "./pve/PveBattleEvent";
import type { PveBattleEnd, PveInt64, PveRoom, PveRoundResult } from "./pve/PveBattleEvent";
import PveServiceNetBasic, { isPveServerError, parsePveResponse, PVE_REQUEST_TIMEOUT } from "./pve/PveServiceNetBasic";

/** 12-201 本身失败：战斗已打完但结算没成功，需要用 12-3 重试 */
const SETTLE_FAILED = "PveSettleFailed";

/** 12-2 的结果：通常是回合；房间已处于终局时直接是战斗结果 */
export type PveRoundPush = { round: PveRoundResult; end?: undefined } | { end: PveBattleEnd; round?: undefined };

/** 正在等待的推送，同时只有一场战斗，所以只有一个 */
interface PushWaiter {
  subCmd: PveBattleCmd | null;
  roomId: string;
  /** 只等这一回合的 12-200；不传则只等 12-201 */
  round?: number;
  resolve: (push: PveRoundPush) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function roomData(roomId: PveInt64): string {
  // roomId 是 int64，可能以字符串保存，按数字写入
  return `{"roomId":${roomId}}`;
}

/**
 * PVE 战斗接口（12-0 ~ 12-5、12-15 和推送 12-200 ~ 12-202）；关卡查询见 PveStageServiceNet
 *
 * 12-2 / 12-3 / 12-5 成功时没有同子指令的回包，结果在推送里，这里统一包装成 Promise
 */
export default class PveBattleServiceNet extends PveServiceNetBasic {
  private static registered: boolean = false;
  private static waiter: PushWaiter | null = null;
  /** 最近一次 12-201；它紧跟最后一回合到达，此时动画还没播完 */
  private static lastEnd: PveBattleEnd | null = null;
  /** 播放动画期间收到了失败的 12-201 */
  private static endFailed: boolean = false;

  public static registerHandlers(): void {
    if (PveBattleServiceNet.registered) return;
    PveBattleServiceNet.registered = true;

    const on = (subCmd: PveBattleCmd, handler: (d: Uint8Array) => void) =>
      HandleMgr.addHandler(CmdDataModel.PveBattleCmd, subCmd, handler);
    [PveBattleCmd.NextRound, PveBattleCmd.SettlePveBattle, PveBattleCmd.QuickFinishPveBattle]
      .forEach((subCmd) => on(subCmd, (d) => PveBattleServiceNet.onCommandReply(subCmd, d)));
    on(PveBattleCmd.RoundResultPush, (d) => PveBattleServiceNet.onRoundPush(d));
    on(PveBattleCmd.BattleEndPush, (d) => PveBattleServiceNet.onEndPush(d));
    on(PveBattleCmd.RewardConfirmPush, (d) => {
      try {
        PveBattleEventBus.emit(PveBattleEventName.RewardConfirmed, parsePveResponse(d, "奖励到账"));
      } catch (e) {
        LogUtils.warn("[PVE] 12-202 处理失败，等待 12-15 查询:", e);
      }
    });
  }

  // ================= 房间 =================

  /** 12-0 创建房间，nftId 为 12-14 校验通过的凭证。房间有效期 60 秒 */
  public static createRoom(stageId: number, nftId: string): Promise<PveRoom> {
    PveBattleServiceNet.registerHandlers();
    PveBattleServiceNet.lastEnd = null;
    PveBattleServiceNet.endFailed = false;
    return PveBattleServiceNet.request(
      PveBattleCmd.CreatePveBattle, "创建战斗", JSON.stringify({ stageId, nftId }),
      (body) => body.roomId != null && body.stageId === stageId);
  }

  /** 12-1 使用已保存的阵容上阵 */
  public static joinRoom(roomId: PveInt64): Promise<PveRoom> {
    return PveBattleServiceNet.request(
      PveBattleCmd.JoinPveBattle, "加入战斗", roomData(roomId),
      (body) => String(body.roomId) === String(roomId));
  }

  /** 12-4 查询房间，不推进战斗 */
  public static queryRoom(roomId: PveInt64): Promise<PveRoom> {
    return PveBattleServiceNet.request(
      PveBattleCmd.QueryPveBattleRoom, "查询战斗", roomData(roomId),
      (body) => String(body.roomId) === String(roomId));
  }

  // ================= 战斗 =================

  /** 12-2 推进一回合；round 为要推进到的回合号。超时后先用 queryRoom 核对，避免多推进一次 */
  public static nextRound(roomId: PveInt64, round: number): Promise<PveRoundPush> {
    return PveBattleServiceNet.settleIfFailed(roomId,
      PveBattleServiceNet.command(PveBattleCmd.NextRound, "推进回合", roomId, round));
  }

  /** 12-5 跳过战斗，直接返回结果 */
  public static quickFinish(roomId: PveInt64): Promise<PveBattleEnd> {
    return PveBattleServiceNet.settleIfFailed(roomId,
      PveBattleServiceNet.command(PveBattleCmd.QuickFinishPveBattle, "跳过战斗", roomId)).then((push) => push.end!);
  }

  /** 12-3 重试结算；已结算的关卡会重新返回结果 */
  public static settle(roomId: PveInt64): Promise<PveBattleEnd> {
    return PveBattleServiceNet.command(PveBattleCmd.SettlePveBattle, "战斗结算", roomId).then((push) => push.end!);
  }

  /** 最后一回合之后等待 12-201 */
  public static waitEnd(roomId: PveInt64): Promise<PveBattleEnd> {
    const last = PveBattleServiceNet.lastEnd;
    if (last && String(last.roomId) === String(roomId)) return Promise.resolve(last);
    if (PveBattleServiceNet.endFailed) return PveBattleServiceNet.settle(roomId);
    // 推送可能已丢失或失败，用 12-3 取回
    return PveBattleServiceNet.wait(null, "战斗结算", roomId)
      .then((push) => push.end!)
      .catch(() => PveBattleServiceNet.settle(roomId));
  }

  /** 12-15 查询战斗结果和奖励状态 */
  public static queryBattle(battleId: string): Promise<PveBattleEnd> {
    return PveBattleServiceNet.request(
      PveBattleCmd.QueryBattleResult, "战斗结果", JSON.stringify({ battleId }),
      (body) => String(body.battleId) === battleId);
  }

  // ================= 内部 =================

  private static settleIfFailed(roomId: PveInt64, task: Promise<PveRoundPush>): Promise<PveRoundPush> {
    return task.catch((e) => {
      if (e?.name !== SETTLE_FAILED) throw e;
      return PveBattleServiceNet.settle(roomId).then((end) => ({ end }));
    });
  }

  private static command(
    subCmd: PveBattleCmd, tag: string, roomId: PveInt64, round?: number,
  ): Promise<PveRoundPush> {
    PveBattleServiceNet.registerHandlers();
    if (!UserTokenManager.hasToken) return Promise.reject(new Error("请先登录钱包"));
    const task = PveBattleServiceNet.wait(subCmd, tag, roomId, round);
    if (!this.query(CmdDataModel.PveBattleCmd, subCmd, tag, { data: roomData(roomId) })) {
      PveBattleServiceNet.finishWait()?.reject(new Error(`${tag}请求发送失败，请检查网络连接`));
    }
    return task;
  }

  private static wait(
    subCmd: PveBattleCmd | null, tag: string, roomId: PveInt64, round?: number,
  ): Promise<PveRoundPush> {
    PveBattleServiceNet.finishWait()?.reject(new Error("战斗请求已被替换"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        PveBattleServiceNet.finishWait()?.reject(new Error(`${tag}请求超时`));
      }, PVE_REQUEST_TIMEOUT);
      PveBattleServiceNet.waiter = { subCmd, roomId: String(roomId), round, resolve, reject, timer };
    });
  }

  /** 取出并清空当前等待 */
  private static finishWait(): PushWaiter | null {
    const waiter = PveBattleServiceNet.waiter;
    PveBattleServiceNet.waiter = null;
    if (waiter) clearTimeout(waiter.timer);
    return waiter;
  }

  /** 12-2 / 12-3 / 12-5 只在失败时需要处理，成功看推送 */
  private static onCommandReply(subCmd: PveBattleCmd, data: Uint8Array): void {
    try {
      parsePveResponse(data, "战斗请求");
    } catch (e: any) {
      if (isPveServerError(e) && PveBattleServiceNet.waiter?.subCmd === subCmd) {
        PveBattleServiceNet.finishWait()!.reject(e);
      }
    }
  }

  private static onRoundPush(data: Uint8Array): void {
    const waiter = PveBattleServiceNet.waiter;
    try {
      const round: PveRoundResult = parsePveResponse(data, "回合结果");
      if (!waiter || String(round.roomId) !== waiter.roomId || round.round !== waiter.round) {
        LogUtils.warn("[PVE] 忽略不在等待的回合", round.roomId, round.round);
        return;
      }
      PveBattleServiceNet.finishWait()!.resolve({ round });
    } catch (e: any) {
      if (waiter?.round !== undefined) PveBattleServiceNet.finishWait()!.reject(e);
    }
  }

  private static onEndPush(data: Uint8Array): void {
    const waiter = PveBattleServiceNet.waiter;
    try {
      const end: PveBattleEnd = parsePveResponse(data, "战斗结算");
      PveBattleServiceNet.lastEnd = end;
      if (waiter && String(end.roomId) === waiter.roomId) PveBattleServiceNet.finishWait()!.resolve({ end });
    } catch (e: any) {
      if (!waiter) {
        PveBattleServiceNet.endFailed = true;
        return;
      }
      // 失败的推送里没有房间号，只能认为是当前这场
      const error = new Error(e?.message ?? "战斗结算失败");
      if (waiter.subCmd !== PveBattleCmd.SettlePveBattle) error.name = SETTLE_FAILED;
      PveBattleServiceNet.finishWait()!.reject(error);
    }
  }
}
