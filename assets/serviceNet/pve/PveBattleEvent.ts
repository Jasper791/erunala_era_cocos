/*
 * 【改动 2026-12-23】PVE 关卡
 * - 按接口文档 17 重写战斗数据结构
 * - 去掉了 PveBattleState 和原来的三个事件，改动前只有 PveBattleServiceNet 使用
 * - 状态：未测试；属于战斗逻辑
 */
import { EventTarget } from "cc";
import type { PveFighter } from "../PveStageServiceNet";

/**
 * PVE 战斗的数据结构和事件（字段见接口文档 17）
 *
 * int64 字段超出 JS 安全整数范围时为字符串，计算前先 Number()
 */
export type PveInt64 = number | string;

/** 0 未结束，1 玩家胜，2 敌方胜 */
export enum PveWinner {
  None = 0,
  Player = 1,
  Enemy = 2,
}

/** 12-0 / 12-1 / 12-4 房间 */
export interface PveRoom {
  roomId: PveInt64;
  battleId: string;
  stageId: number;
  /** 已推进到的回合，初始为 0 */
  roundNumber: number;
  maxRound: number;
  winner: PveWinner;
  /** 敌方；boss 是首个元素的副本，不要重复渲染 */
  bosses?: PveFighter[];
  /** 己方，加入阵容前为空 */
  players?: PveFighter[];
  playerName: string;
  playerAvatar: string;
  enemyAvatar: string;
  playerPower: PveInt64;
  enemyPower: PveInt64;
  totalDamage: PveInt64;
}

export enum PveEventType {
  Attack = 1,
  /** 恢复：只读 heal、defenderUid 和 defenderNewHp */
  Heal = 2,
}

/** 12-200 的单个动作，按数组顺序播放 */
export interface PveAttackEvent {
  eventType: PveEventType;
  attackerUid: string;
  defenderUid: string;
  damage: PveInt64;
  heal?: PveInt64;
  dodged: boolean;
  crit: boolean;
  blocked: boolean;
  /** 五行克制描述，如「金克木」 */
  cohere: string;
  /** -1 被克制，0 普通，1 克制 */
  cohereType: number;
  attackerNewHp: PveInt64;
  defenderNewHp: PveInt64;
  /** 防守方是否阵亡 */
  isDead: boolean;
  /** 动作表现编号 0、1、2 */
  actionType: number;
}

/** 12-200 回合推送 */
export interface PveRoundResult {
  roomId: PveInt64;
  round: number;
  /** 非 0 时不再请求下一回合，等待 12-201 */
  winner: PveWinner;
  events: PveAttackEvent[];
  roundDamage: PveInt64;
  totalDamage: PveInt64;
}

/** 奖励上链状态 */
export enum PveChainStatus {
  /** 战败，无交易 */
  None = -1,
  Queued = 0,
  Signed = 1,
  WaitScan = 2,
  /** 已确认，只有这时奖励和下一关才有效 */
  Confirmed = 3,
  Reverted = 4,
  /** 预执行异常，需人工核查 */
  Abnormal = 5,
}

/** 12-201 战斗结束、12-202 到账、12-15 查询共用 */
export interface PveBattleEnd {
  battleId: string;
  roomId: PveInt64;
  stageId: number;
  chapterId: number;
  winner: PveWinner;
  round: number;
  /** 本次星级 */
  star: number;
  totalDamage: PveInt64;
  chainStatus: PveChainStatus;
  txHash?: string;
  /** 以下在 Confirmed 后才有效 */
  bonusExp?: string;
  rewardList?: Array<{ propId: string; amount: string }>;
  hasNextStage?: boolean;
  nextStageId?: number;
  nextStageName?: string;
  /** 有下一关时为 5，否则为 0 */
  autoNextSeconds?: number;
}

export enum PveBattleEventName {
  /** 12-202 奖励到账，参数 PveBattleEnd */
  RewardConfirmed = "pve-reward-confirmed",
}

/** 组件销毁时记得 targetOff */
export const PveBattleEventBus = new EventTarget();
