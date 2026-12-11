import LogUtils from "../common/util/LogUtils";
import { getConfig, stockConfig } from "../common/Config";
import type { ElvesCreateData } from "../common/game/elves/ElvesCreateData";
import { CmdDataModel, ElvesCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import ResponseHelper from "./mgr/ResponseHelper";
import { decodeResponseProto } from "./protocol/ResponseProto";
import ServiceNetBasic from "./ServiceNetBasic";

export default class ElvesServiceNet extends ServiceNetBasic {

  private static registered: boolean = false

  /** 最近一次 queryElvesAllPage 分页结果 */
  public static elvesAllPage: any = null
  /** 最近一次 queryElvesOne 结果 */
  public static elvesOne: any = null
  /** 最近一次 queryElvesEqualData 结果 */
  public static elvesEqualData: any = null
  /** 最近一次 queryElvesEqualDataPage 分页结果 */
  public static elvesEqualDataPage: any = null

  private static pendingQueryElvesAll: Array<(success: boolean) => void> = []

  public static registerHandlers(): void {
    if (ElvesServiceNet.registered) return
    ElvesServiceNet.registered = true
    HandleMgr.addHandler(
      CmdDataModel.ElvesCmd,
      ElvesCmd.QueryElvesAll,
      (data: Uint8Array) => {
        try {
          const res = decodeResponseProto(data)
          if (res.success) {
            const page = typeof res.data === "string" ? JSON.parse(res.data) : res.data
            ElvesServiceNet.applyElvesPage(page)
          }
          const pending = ElvesServiceNet.pendingQueryElvesAll.slice()
          ElvesServiceNet.pendingQueryElvesAll.length = 0
          pending.forEach(r => r(!!res.success))
        } catch (e) {
          LogUtils.error("ElvesServiceNet.QueryElvesAll error:", e)
          const pending = ElvesServiceNet.pendingQueryElvesAll.slice()
          ElvesServiceNet.pendingQueryElvesAll.length = 0
          pending.forEach(r => r(false))
        }
      }
    )
    HandleMgr.addHandler(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesAllPage, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Elves.queryElvesAllPage")
      if (v) ElvesServiceNet.elvesAllPage = v
    })
    HandleMgr.addHandler(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesEqualDataPage, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Elves.queryElvesEqualDataPage")
      if (v) ElvesServiceNet.elvesEqualDataPage = v
    })
    HandleMgr.addHandler(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesOne, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Elves.queryElvesOne")
      if (v) ElvesServiceNet.elvesOne = v
    })
    HandleMgr.addHandler(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesEqualData, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Elves.queryElvesEqualData")
      if (v) ElvesServiceNet.elvesEqualData = v
    })
  }

  private static applyElvesPage(page: any): void {
    const config = getConfig()
    const list: any[] = Array.isArray(page) ? page : (page?.elvesProtoList || page?.list || [])
    const oldQueue = config.userData.elvesQueue.map(q => ({ ...q }))
    config.userData.elves.length = 0
    config.userData.elvesQueue.length = 0
    const serverIdToNewElves: Record<string, ElvesCreateData> = {}
    list.forEach((e) => {
      const serverId = String(e.elvesId ?? e.id)
      const elvesType = e.elvesType
      const id = elvesType != null && elvesType > 0
        ? String(elvesType)
        : String((Number(serverId) - 200001) % 3 + 1)
      const ec: ElvesCreateData = {
        id,
        serverId,
        lv: e.lv ?? 1,
        star: e.star ?? 1,
        extra: {
          action: e.action ?? 0,
          name: e.name ?? undefined,
          attr: e.attr ?? undefined,
          sex: e.sex ?? undefined,
          exp: e.exp ?? undefined,
          maxHp: e.hp ?? undefined,
          hp: e.hp ?? undefined,
          tmpHp: e.tmpHp ?? undefined,
          attack: e.ad ?? undefined,
          ap: e.ap ?? undefined,
          defence: e.addef ?? undefined,
          apdef: e.apdef ?? undefined,
          speed: e.speed ?? undefined,
          block: e.block ?? undefined,
          pierce: e.pierce ?? undefined,
          critical: e.critical ?? undefined,
          dodeg: e.dodeg ?? undefined,
          curePercent: e.curePercent != null ? e.curePercent / 100 : undefined,
          rarityTier: e.rarityTier ?? undefined,
          isShiny: e.isShiny ?? undefined,
          mintQuality: e.mintQuality ?? undefined,
          psaScore: e.psaScore ?? undefined,
          generation: e.generation ?? undefined,
          lastBreedTime: e.lastBreedTime ?? undefined,
          gene: e.gene ?? undefined,
        } as any,
      }
      config.userData.addNewElves(ec)
      serverIdToNewElves[serverId] = ec
    })
    const rebuiltQueue: ElvesCreateData[] = []
    if (oldQueue.length > 0) {
      for (const oldItem of oldQueue) {
        if (!oldItem.serverId) continue
        const newElves = serverIdToNewElves[oldItem.serverId]
        if (!newElves) continue
        const action = (newElves.extra as any)?.action ?? 0
        if (action !== 0) continue
        rebuiltQueue.push({
          ...newElves,
          uuid: config.userData.nextUuid(),
          direction: oldItem.direction ?? "left",
          row: oldItem.row ?? 2,
          clo: oldItem.clo ?? 1,
        })
      }
    }
    if (rebuiltQueue.length > 0) {
      config.userData.elvesQueue.push(...rebuiltQueue)
    } else {
      let slot = 0
      for (const e of config.userData.elves) {
        if (slot >= 6) break
        const action = (e.extra as any)?.action ?? 0
        if (action !== 0) continue
        config.userData.elvesQueue.push({
          ...e, uuid: config.userData.nextUuid(),
          direction: "left",
          row: Math.floor(slot / 3) + 2,
          clo: (slot % 3) + 1,
        })
        slot++
      }
    }
    stockConfig()
  }

  public static async queryElvesAll(): Promise<boolean> {
    ElvesServiceNet.registerHandlers()
    return new Promise<boolean>((resolve) => {
      ElvesServiceNet.pendingQueryElvesAll.push(resolve)
      if (ElvesServiceNet.pendingQueryElvesAll.length === 1) {
        const sent = this.query(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesAll, "查询所有精灵")
        if (!sent) {
          ElvesServiceNet.pendingQueryElvesAll.pop()
          resolve(false)
        }
      }
    })
  }

  public static queryElvesAllPage(pageNum: number, pageSize: number): void {
    ElvesServiceNet.registerHandlers()
    this.query(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesAllPage, "分页查询所有精灵", { pageNum, pageSize })
  }

  public static queryElvesEqualDataPage(dataJson: string, pageNum: number, pageSize: number): void {
    ElvesServiceNet.registerHandlers()
    this.query(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesEqualDataPage, "分页条件查询精灵", { data: dataJson, pageNum, pageSize })
  }

  public static queryElvesOne(elvesId: string): void {
    ElvesServiceNet.registerHandlers()
    this.query(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesOne, "查询单个精灵", { id: elvesId })
  }

  public static queryElvesEqualData(dataJson: string): void {
    ElvesServiceNet.registerHandlers()
    this.query(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesEqualData, "条件查询精灵", { data: dataJson })
  }
}