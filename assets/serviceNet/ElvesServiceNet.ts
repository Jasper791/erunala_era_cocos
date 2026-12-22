import LogUtils from "../common/util/LogUtils";
import { getConfig, stockConfig } from "../common/Config";
import type { ElvesCreateData } from "../common/game/elves/ElvesCreateData";
import { ElvesEnum } from "../common/game/elves/ElvesEnum";
import { BagAssetType, BagError } from "./BagServiceNet";
import type { BagAsset, BagPage } from "./BagServiceNet";
import { CmdDataModel, ElvesCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import ResponseHelper from "./mgr/ResponseHelper";
import UserTokenManager from "./mgr/UserTokenManager";
import { decodeResponseProto } from "./protocol/ResponseProto";
import ServiceNetBasic from "./ServiceNetBasic";

/** 3-5 的玩法场景；服务端按场景排除占用中的精灵 */
export enum ElvesUseScene {
  /** 我的精灵，与背包相同 */
  Mine = 0,
  Pve = 1,
  Pvp = 2,
  /** 收益预估仍查 10-4 */
  Mining = 3,
  Hatch = 4,
  Breed = 5,
  Sell = 6,
  Merge = 7,
  Garrison = 8,
  Formation = 9,
}

export interface ElvesScenePage extends BagPage {
  scene: ElvesUseScene;
}

interface PendingSceneQuery {
  token: string;
  resolve: (page: ElvesScenePage) => void;
  reject: (reason: Error) => void;
}

const SCENE_QUERY_TIMEOUT = 10000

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

  private static pendingScene: PendingSceneQuery | null = null
  /** 回包不带请求标识，3-5 排队，一次只发一个 */
  private static sceneQueue: Promise<unknown> = Promise.resolve()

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
    HandleMgr.addHandler(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesByScene, (d: Uint8Array) => {
      ElvesServiceNet.resolveScene(d)
    })
  }

  private static applyElvesPage(page: any): void {
    const config = getConfig()
    const list: any[] = Array.isArray(page) ? page : (page?.elvesProtoList || page?.list || [])
    const oldQueue = config.userData.elvesQueue.map(q => ({ ...q }))
    config.userData.elves.length = 0
    config.userData.elvesQueue.length = 0
    const serverIdToNewElves: Record<string, ElvesCreateData> = {}
    // 精灵状态，见 ElvesStatus：0 空闲、1 出战，大于 1 为挖矿、出售等占用中；旧数据没有该字段
    const statusById: Record<string, number | null | undefined> = {}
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
      statusById[serverId] = e.status
    })
    const rebuiltQueue: ElvesCreateData[] = []
    const restoredIds = new Set<string>()
    if (oldQueue.length > 0) {
      for (const oldItem of oldQueue) {
        if (!oldItem.serverId) continue
        const newElves = serverIdToNewElves[oldItem.serverId]
        if (!newElves || (statusById[oldItem.serverId] ?? 0) > 1) continue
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
      // 只自动补空闲或已出战的，占用中和状态未知的不能布阵
      const status = statusById[e.serverId] ?? 0
      if (status !== 0 && status !== 1) continue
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

  /**
   * 3-5 按玩法场景查可选精灵，打开选择页时调用，不要拿背包缓存当候选。
   * 失败抛 BagError：400 场景无效，409 状态已变化，503 暂时无法确认状态；失败时清空候选再重试。
   */
  public static queryElvesByScene(scene: ElvesUseScene, pageNum = 1, pageSize = 20): Promise<ElvesScenePage> {
    ElvesServiceNet.registerHandlers()
    const current = ElvesServiceNet.sceneQueue.catch((): void => undefined)
      .then(() => ElvesServiceNet.sendSceneQuery(scene, pageNum, pageSize))
    ElvesServiceNet.sceneQueue = current
    return current
  }

  private static async sendSceneQuery(scene: ElvesUseScene, pageNum: number, pageSize: number): Promise<ElvesScenePage> {
    if (!UserTokenManager.hasToken) throw new Error("请先登录钱包")
    let timer: ReturnType<typeof setTimeout>
    try {
      const page = await new Promise<ElvesScenePage>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error("可选精灵请求超时")), SCENE_QUERY_TIMEOUT)
        ElvesServiceNet.pendingScene = { token: UserTokenManager.token, resolve, reject }
        const sent = this.query(CmdDataModel.ElvesCmd, ElvesCmd.QueryElvesByScene, "按场景查询精灵", {
          data: JSON.stringify({ scene }), pageNum, pageSize,
        })
        if (!sent) reject(new Error("可选精灵请求发送失败，请检查网络连接"))
      })
      const valid = page?.scene === scene && Array.isArray(page.list)
        && [page.current, page.size, page.total].every(n => Number.isSafeInteger(n))
        && page.list.every((e: BagAsset) => e?.assetType === BagAssetType.Elves && typeof e.assetId === "string")
      if (!valid) throw new Error("可选精灵数据格式错误")
      return page
    } finally {
      clearTimeout(timer!)
      ElvesServiceNet.pendingScene = null
    }
  }

  private static resolveScene(data: Uint8Array): void {
    const pending = ElvesServiceNet.pendingScene
    if (!pending) {
      LogUtils.warn("[ElvesServiceNet] 收到无对应请求的响应: 3-5")
      return
    }
    try {
      if (pending.token !== UserTokenManager.token) throw new Error("登录账户已变化，请重新打开页面")
      const res = decodeResponseProto(data)
      // 失败时 data 可能为空串，不能解析
      if (!res.success) throw new BagError(res.msg || "可选精灵加载失败", res.code ?? 0)
      pending.resolve(JSON.parse(res.data || "null"))
    } catch (e) {
      pending.reject(e instanceof Error ? e : new Error(String(e)))
    }
  }
}