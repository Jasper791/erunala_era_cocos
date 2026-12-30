/*
 * 【新增 2026-12-23】PVE 关卡
 * - PVE 关卡查询接口：12-6 章节、12-7 地图、12-8 详情、12-14 挑战校验
 * - 状态：接口用模拟数据测过；请求代码后来移到 PveServiceNetBasic.ts，移动后未再测试
 */
import { PveBattleCmd } from "./mgr/CmdData";
import PveServiceNetBasic from "./pve/PveServiceNetBasic";

/** 关卡类型 */
export enum PveStageType {
  Normal = 1,
  /** 精英 */
  Elite = 2,
  Boss = 3,
}

/** 关卡状态 */
export enum PveStageStatus {
  /** 前置关卡未通过 */
  Locked = 0,
  Unlocked = 1,
  Passed = 2,
  /** 已关闭或未同步 */
  Closed = 3,
}

/** 12-6 / 12-7 共用的进度字段 */
export interface PveProgress {
  /** 推荐关卡所属章节，没有时为 0 */
  currentChapterId: number;
  /** 推荐关卡（最靠前的已解锁未通关关卡），没有时为 0 */
  currentStageId: number;
  currentStageName: string;
  passedStageCount: number;
  totalStar: number;
  allCompleted: boolean;
}

/** 12-6 章节 */
export interface PveChapter {
  chapterId: number;
  chapterName: string;
  description: string;
  icon: string;
  background: string;
  /** 本章启用的关卡数，含锁定关卡 */
  totalStage: number;
  passedStage: number;
  totalStar: number;
  obtainedStar: number;
  unlocked: boolean;
  completed: boolean;
  preStageId: number;
  /** 未解锁时的提示，已解锁为空串 */
  unlockDesc: string;
}

export interface PveChapterList extends PveProgress {
  chapterList: PveChapter[];
}

/** 12-7 列表元素和 12-8 共用的关卡字段 */
export interface PveStage {
  /** 全局关卡编号，请求接口用它 */
  stageId: number;
  chapterId: number;
  /** 章内显示序号，如 1-3 中的 3，不能代替 stageId */
  stageNo: number;
  stageName: string;
  stageType: PveStageType;
  status: PveStageStatus;
  /** 仅 12-7 返回 */
  isCurrent?: boolean;
  isOpen: boolean;
  /** true 需要英雄 NFT，false 需要精灵 NFT */
  isHero: boolean;
  minLv: number;
  /** 每个 NFT 每日上限，0 为不限 */
  dailyLimit: number;
  /** 历史最高星级 0~3 */
  star: number;
  icon: string;
  posX: number;
  posY: number;
  /** 超出安全整数范围时为字符串 */
  recommendPower: number | string;
}

export interface PveChapterMap extends PveProgress {
  chapterId: number;
  chapterName: string;
  background: string;
  stageList: PveStage[];
}

/** 战斗单位（只声明了展示用的字段，其余见接口文档 17） */
export interface PveFighter {
  /** 站位唯一键，我方 P_1、敌方 E_1 */
  uid: string;
  /** 英雄或精灵的业务编号，超出安全整数范围时为字符串 */
  fighterId: number | string;
  /** 客户端模板编号，保留前导零 */
  templateId: string;
  name: string;
  lv: number;
  star: number;
  hp: number | string;
  maxHp: number | string;
  /** 攻击（ad 字段） */
  ad?: number | string;
  /** 防御成长 */
  defenceGrowth?: number | string;
  /** 五行：0 金、1 木、2 水、3 火、4 土，-1 无克制。和精灵接口的 1~5 不同 */
  attr?: number;
  /**  vocation? 职业 */
  voca?: number;
  dodge?: number | string;
  pierce?: number | string;
  critical?: number | string;
  speed?: number | string;
  block?: number | string;
  curePercent?: number | string;
  /** 服务端计算后的最终属性（以这个为准） */
  serverAttr?: {
    hp: number | string;
    maxHp: number | string;
    attack: number | string;
    defence: number | string;
    pierce?: number | string;
    dodge?: number | string;
    critical?: number | string;
    speed?: number | string;
    block?: number | string;
    curePercent?: number | string;
  };
}

/** 12-8 关卡详情（只声明了常用字段，其余见接口文档 17） */
export interface PveStageDetail extends PveStage {
  stageTypeName: string;
  description: string;
  sceneBackground: string;
  battleBackground: string;
  enemyAvatar: string;
  playerName: string;
  playerAvatar: string;
  /** 已保存的可用阵容 */
  playerFormation: PveFighter[];
  enemyFormation: PveFighter[];
  formationReady: boolean;
  playerPower: number | string;
  enemyPower: number | string;
  firstPassed: boolean;
  /** 仅预览，dropRate 为万分比 */
  dropRewards: Array<{ propId: string; minAmount: string; maxAmount: string; dropRate: number }>;
  /** 传了 nftId 才有参考意义 */
  canChallenge: boolean;
  cannotChallengeReason: string;
}

/** PVE 关卡查询接口（12-6 ~ 12-8、12-14）；战斗接口见 PveBattleServiceNet */
export default class PveStageServiceNet extends PveServiceNetBasic {
  /** 12-6 章节列表，含锁定章节，已按顺序排列 */
  public static queryChapterList(): Promise<PveChapterList> {
    return PveStageServiceNet.request(
      PveBattleCmd.QueryChapterList, "关卡章节", undefined, (body) => Array.isArray(body.chapterList));
  }

  /** 12-7 章节地图，chapterId 来自 12-6 */
  public static queryChapterMap(chapterId: number): Promise<PveChapterMap> {
    return PveStageServiceNet.request(
      PveBattleCmd.QueryChapterMap, "关卡地图", JSON.stringify({ chapterId }),
      (body) => body.chapterId === chapterId && Array.isArray(body.stageList));
  }

  /** 12-8 关卡详情；传 nftId 时一并返回该凭证能否挑战 */
  public static queryStageDetail(stageId: number, nftId?: string): Promise<PveStageDetail> {
    return PveStageServiceNet.request(
      PveBattleCmd.QueryStageDetail, "关卡详情", JSON.stringify({ stageId, nftId }),
      (body) => body.stageId === stageId);
  }

  /** 12-14 校验某个 NFT 能否挑战，看返回的 canChallenge；不扣次数 */
  public static checkChallenge(stageId: number, nftId: string): Promise<PveStageDetail> {
    return PveStageServiceNet.request(
      PveBattleCmd.CheckChallenge, "挑战校验", JSON.stringify({ stageId, nftId }),
      (body) => body.stageId === stageId);
  }
}