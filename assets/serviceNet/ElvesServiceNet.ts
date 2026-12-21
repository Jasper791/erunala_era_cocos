import LogUtils from "../common/util/LogUtils";
import { getConfig, stockConfig } from "../common/Config";
import type { ElvesCreateData } from "../common/game/elves/ElvesCreateData";
import { ElvesEnum } from "../common/game/elves/ElvesEnum";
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
          console.log('[ElvesServiceNet] raw ResponseProto:', JSON.stringify(res).substring(0, 500))
          if (res.success) {
            const page = typeof res.data === "string" ? JSON.parse(res.data) : res.data
            const arr: any[] = Array.isArray(page) ? page : (page?.elvesProtoList || page?.list || [])
            console.log(`[ElvesServiceNet] parsed page type=${typeof page} isArray=${Array.isArray(page)} listLen=${arr.length}`)
            if (arr.length > 0) {
              console.log('[ElvesServiceNet] FIRST ELF RAW KEYS:', Object.keys(arr[0]).join(','))
              console.log('[ElvesServiceNet] FIRST ELF RAW:', JSON.stringify(arr[0]).substring(0, 600))
            }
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
    console.log('======== 所有精灵关键字段 ========')
    list.forEach((e, idx) => {
      const rawKeys = Object.keys(e)
      const serverIdRaw = e.elvesId ?? e.elves_id
      const serverId = serverIdRaw != null ? String(serverIdRaw) : `NULL_${idx}`
      const elvesType = e.elvesType ?? e.elves_type
      const name = e.name
      const image = e.image
      console.log(`  #${idx} serverId=${serverId} elvesType=${elvesType} name="${name}" image="${image}"`)
    })
    console.log('==================================')
    list.forEach((e, idx) => {
      const rawKeys = Object.keys(e)
      const serverIdRaw = e.elvesId ?? e.elves_id
      if (serverIdRaw == null) {
        // 单只数据异常只跳过这一只，不能中断整个列表
        LogUtils.warn(`[ElvesServiceNet] 跳过第${idx}只精灵：缺少 elvesId，keys=[${rawKeys.join(',')}]`)
        return
      }
      const serverId = String(serverIdRaw)
      const elvesTypeRaw = e.elvesType ?? e.elves_type
      if (elvesTypeRaw == null || Number(elvesTypeRaw) <= 0) {
        LogUtils.warn(`[ElvesServiceNet] 跳过精灵 ${serverId}：elvesType 未同步，raw=${JSON.stringify(e).substring(0, 300)}`)
        return
      }
      const id = String(elvesTypeRaw)
      const meta = ElvesEnum[id]
      if (!meta) {
        LogUtils.warn(`[ElvesServiceNet] 跳过精灵 ${serverId}：elvesType=${id} 没有本地资源，有效 keys=[${Object.keys(ElvesEnum).join(',')}]`)
        return
      }
      const correctName = meta.name || e.name
      const ec: ElvesCreateData = {
        id,
        serverId,
        lv: e.lv ?? 1,
        star: e.star ?? 1,
        extra: {
          action: e.action ?? 0,
          name: correctName,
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
    const restoredIds = new Set<string>()
    if (oldQueue.length > 0) {
      for (const oldItem of oldQueue) {
        if (!oldItem.serverId) continue
        const newElves = serverIdToNewElves[oldItem.serverId]
        if (!newElves) continue
        rebuiltQueue.push({
          ...newElves,
          uuid: config.userData.nextUuid(),
          direction: oldItem.direction ?? "left",
          row: oldItem.row ?? 2,
          clo: oldItem.clo ?? 1,
        })
        restoredIds.add(oldItem.serverId)
      }
    }
    let slot = rebuiltQueue.length
    for (const e of config.userData.elves) {
      if (slot >= 6) break
      if (restoredIds.has(e.serverId)) continue
      rebuiltQueue.push({
        ...e, uuid: config.userData.nextUuid(),
        direction: "left",
        row: Math.floor(slot / 3) + 2,
        clo: (slot % 3) + 1,
      })
      slot++
    }
    config.userData.elvesQueue.push(...rebuiltQueue)
    console.log(`[ElvesServiceNet] applyElvesPage: total=${config.userData.elves.length} elves, queue=${config.userData.elvesQueue.length} (restored=${restoredIds.size}, added=${rebuiltQueue.length - restoredIds.size})`)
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