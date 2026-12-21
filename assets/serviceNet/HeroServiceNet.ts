import LogUtils from "../common/util/LogUtils";
import { getConfig, stockConfig } from "../common/Config";
import type { CharacterCreateData } from "../common/game/character/CharacterCreateData";
import { CmdDataModel, HeroCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import ResponseHelper from "./mgr/ResponseHelper";
import { decodeResponseProto } from "./protocol/ResponseProto";
import ServiceNetBasic from "./ServiceNetBasic";

export default class HeroServiceNet extends ServiceNetBasic {

  private static registered: boolean = false

  /** 最近一次 queryHeroAllPage 分页结果 */
  public static heroAllPage: any = null
  /** 最近一次 queryHeroAction 结果 */
  public static heroAction: any = null
  /** 最近一次 queryHeroOne 结果 */
  public static heroOne: any = null
  /** 最近一次 queryHeroEqualData 结果 */
  public static heroEqualData: any = null
  /** 最近一次 queryHeroEqualDataPage 分页结果 */
  public static heroEqualDataPage: any = null
  /** 最近一次写操作（升级/融合/孵化/改名/经验/血量/激活/铸造/销毁）的响应 */
  public static lastWriteResult: any = null

  private static pendingQueryHeroAll: Array<(success: boolean) => void> = []

  public static registerHandlers(): void {
    if (HeroServiceNet.registered) return
    HeroServiceNet.registered = true
    HandleMgr.addHandler(
      CmdDataModel.HeroCmd,
      HeroCmd.QueryHeroAll,
      (data: Uint8Array) => {
        try {
          const res = decodeResponseProto(data)
          if (res.success) {
            const page = typeof res.data === "string" ? JSON.parse(res.data) : res.data
            HeroServiceNet.applyHeroPage(page)
          }
          const pending = HeroServiceNet.pendingQueryHeroAll.slice()
          HeroServiceNet.pendingQueryHeroAll.length = 0
          pending.forEach(r => r(!!res.success))
        } catch (e) {
          LogUtils.error("HeroServiceNet.QueryHeroAll error:", e)
          const pending = HeroServiceNet.pendingQueryHeroAll.slice()
          HeroServiceNet.pendingQueryHeroAll.length = 0
          pending.forEach(r => r(false))
        }
      }
    )
    HandleMgr.addHandler(CmdDataModel.HeroCmd, HeroCmd.QueryHeroAllPage, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Hero.queryHeroAllPage")
      if (v) HeroServiceNet.heroAllPage = v
    })
    HandleMgr.addHandler(CmdDataModel.HeroCmd, HeroCmd.QueryHeroEqualDataPage, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Hero.queryHeroEqualDataPage")
      if (v) HeroServiceNet.heroEqualDataPage = v
    })
    HandleMgr.addHandler(CmdDataModel.HeroCmd, HeroCmd.QueryHeroAction, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Hero.queryHeroAction")
      if (v) HeroServiceNet.heroAction = v
    })
    HandleMgr.addHandler(CmdDataModel.HeroCmd, HeroCmd.QueryHeroOne, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Hero.queryHeroOne")
      if (v) HeroServiceNet.heroOne = v
    })
    HandleMgr.addHandler(CmdDataModel.HeroCmd, HeroCmd.QueryHeroEqualData, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Hero.queryHeroEqualData")
      if (v) HeroServiceNet.heroEqualData = v
    })
    // 写操作响应统一缓存到 lastWriteResult，UI 可按需读取 success/msg
    const writeSubCmds: Array<[number, string]> = [
      [HeroCmd.SetHeroAction, "setHeroAction"],
      [HeroCmd.SetHeroUpGrade, "setHeroUpGrade"],
      [HeroCmd.SetHeroMerge, "setHeroMerge"],
      [HeroCmd.SetHeroHatch, "setHeroHatch"],
      [HeroCmd.SetHeroNickName, "setHeroNickName"],
      [HeroCmd.SetHeroExp, "setHeroExp"],
      [HeroCmd.SetHeroHp, "setHeroHp"],
      // MintHero/BurnHero 已移除：铸造/销毁走钱包直签，不再请求服务端代发
    ]
    writeSubCmds.forEach(([subCmd, tag]) => {
      HandleMgr.addHandler(CmdDataModel.HeroCmd, subCmd, (d: Uint8Array) => {
        const v = ResponseHelper.parse(d, `Hero.${tag}`)
        HeroServiceNet.lastWriteResult = { subCmd, ...(v || {}) }
      })
    })
  }

  private static readonly VOCA_TEMPLATE: number[] = [6, 1, 2, 3, 4]

  private static applyHeroPage(page: any): void {
    const config = getConfig()
    const list = Array.isArray(page) ? page : (page?.heroProtoList || page?.list)
    if (!Array.isArray(list)) {
      LogUtils.warn("HeroServiceNet.applyHeroPage 响应不是英雄数组，忽略本次同步")
      return
    }
    const oldQueue = config.userData.characterQueue.map(q => ({ ...q }))
    config.userData.characters.length = 0
    config.userData.characterQueue.length = 0
    const serverIdToNewHero: Record<string, CharacterCreateData> = {}
    list.forEach((h) => {
      const serverId = String(h.heroId ?? h.id)
      const vocation = h.vocation
      let resourceId: number | null = null
      if (vocation != null && vocation >= 0 && vocation < HeroServiceNet.VOCA_TEMPLATE.length) {
        resourceId = HeroServiceNet.VOCA_TEMPLATE[vocation]
      }
      const id = resourceId != null
        ? String(resourceId)
        : String((Number(serverId) - 100001) % 6 + 1)
      const cc: CharacterCreateData = {
        id,
        serverId,
        lv: h.lv ?? 1,
        star: h.star ?? 1,
        extra: {
          action: h.action ?? 0,
          name: h.nickName ?? undefined,
          vocation: h.vocation ?? undefined,
          sex: h.sex ?? undefined,
          exp: h.exp ?? undefined,
          maxHp: h.hp ?? undefined,
          hp: h.hp ?? undefined,
          tmpHp: h.tmpHp ?? undefined,
          attack: h.ad ?? undefined,
          ap: h.ap ?? undefined,
          defence: h.addef ?? undefined,
          apdef: h.apdef ?? undefined,
          speed: h.speed ?? undefined,
          block: h.block ?? undefined,
          pierce: h.pierce ?? undefined,
          critical: h.critical ?? undefined,
          dodeg: h.dodeg ?? undefined,
          curePercent: h.curePercent != null ? h.curePercent / 100 : undefined,
          rarityTier: h.rarityTier ?? undefined,
          isShiny: h.isShiny ?? undefined,
          mintQuality: h.mintQuality ?? undefined,
          psaScore: h.psaScore ?? undefined,
        } as any,
      }
      config.userData.addNewCharacter(cc)
      serverIdToNewHero[serverId] = cc
    })
    const rebuiltQueue: CharacterCreateData[] = []
    const restoredIds = new Set<string>()
    if (oldQueue.length > 0) {
      for (const oldItem of oldQueue) {
        if (!oldItem.serverId) continue
        const newHero = serverIdToNewHero[oldItem.serverId]
        if (!newHero) continue
        rebuiltQueue.push({
          ...newHero,
          uuid: config.userData.nextUuid(),
          direction: oldItem.direction ?? "left",
          row: oldItem.row ?? 1,
          clo: oldItem.clo ?? 1,
        })
        restoredIds.add(oldItem.serverId)
      }
    }
    let slot = rebuiltQueue.length
    for (const c of config.userData.characters) {
      if (slot >= 3) break
      if (restoredIds.has(c.serverId)) continue
      rebuiltQueue.push({
        ...c, uuid: config.userData.nextUuid(),
        direction: "left", row: 1, clo: slot + 1,
      })
      slot++
    }
    config.userData.characterQueue.push(...rebuiltQueue)
    console.log(`[HeroServiceNet] applyHeroesPage: total=${config.userData.characters.length} heroes, queue=${config.userData.characterQueue.length} (restored=${restoredIds.size}, added=${rebuiltQueue.length - restoredIds.size})`)
    stockConfig()
  }

  public static async queryHeroAll(): Promise<boolean> {
    HeroServiceNet.registerHandlers()
    return new Promise<boolean>((resolve) => {
      HeroServiceNet.pendingQueryHeroAll.push(resolve)
      if (HeroServiceNet.pendingQueryHeroAll.length === 1) {
        const sent = this.query(CmdDataModel.HeroCmd, HeroCmd.QueryHeroAll, "查询所有英雄")
        if (!sent) {
          HeroServiceNet.pendingQueryHeroAll.pop()
          resolve(false)
        }
      }
    })
  }

  public static queryHeroAllPage(pageNum: number, pageSize: number): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.QueryHeroAllPage, "分页查询所有英雄", { pageNum, pageSize })
  }

  public static queryHeroEqualDataPage(dataJson: string, pageNum: number, pageSize: number): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.QueryHeroEqualDataPage, "分页条件查询英雄", { data: dataJson, pageNum, pageSize })
  }

  public static queryHeroAction(heroId: string): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.QueryHeroAction, "查询英雄行为", { id: heroId })
  }

  public static queryHeroOne(heroId: string): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.QueryHeroOne, "查询单个英雄", { id: heroId })
  }

  public static queryHeroEqualData(dataJson: string): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.QueryHeroEqualData, "条件查询英雄", { data: dataJson })
  }

  /** 修改英雄激活状态 action */
  public static setHeroAction(heroId: string | number, action: number): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.SetHeroAction, "修改英雄激活状态",
      { data: JSON.stringify({ heroId, action }) })
  }

  /** 英雄升级（lv+1，hp/ad/addef 按 lv*100 增量） */
  public static setHeroUpGrade(heroId: string | number): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.SetHeroUpGrade, "英雄升级",
      { data: JSON.stringify({ heroId }) })
  }

  /** 英雄融合（副卡 exp+power 并入主卡，副卡软删） */
  public static setHeroMerge(mainHeroId: string | number, subHeroId: string | number): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.SetHeroMerge, "英雄融合",
      { data: JSON.stringify({ mainHeroId, subHeroId }) })
  }

  /** 英雄孵化（占位实现，实际繁殖走链上合约） */
  public static setHeroHatch(heroId1: string | number, heroId2: string | number): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.SetHeroHatch, "英雄孵化",
      { data: JSON.stringify({ heroId1, heroId2 }) })
  }

  /** 修改英雄昵称 */
  public static setHeroNickName(heroId: string | number, nickName: string): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.SetHeroNickName, "修改英雄昵称",
      { data: JSON.stringify({ heroId, nickName }) })
  }

  /** 修改英雄经验 */
  public static setHeroExp(heroId: string | number, exp: number): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.SetHeroExp, "修改英雄经验",
      { data: JSON.stringify({ heroId, exp }) })
  }

  /** 修改英雄血量（同步 tmpHp） */
  public static setHeroHp(heroId: string | number, hp: number): void {
    HeroServiceNet.registerHandlers()
    this.query(CmdDataModel.HeroCmd, HeroCmd.SetHeroHp, "修改英雄血量",
      { data: JSON.stringify({ heroId, hp }) })
  }

  // mintHero/burnHero 已移除：英雄铸造/销毁属上链业务，统一走 ChainBizManager.send 钱包直签
}