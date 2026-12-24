import { CmdDataModel, FormationCmd } from "../../serviceNet/mgr/CmdData";
import HandleMgr from "../../serviceNet/mgr/HandleMgr";
import { decodeResponseProto } from "../../serviceNet/protocol/ResponseProto";
import ServiceNetBasic from "../../serviceNet/ServiceNetBasic";
import { getConfig, stockConfig } from "../../common/Config";
import { isUint } from "./utils/number";

const MAX_HERO = 3
const MAX_ELVES = 6
/** 服务端没有回包时不能一直等，否则布阵页会卡在加载中 */
const REQUEST_TIMEOUT = 8000

/** 布阵里的一个单位；unitId 是 NFT tokenId，用字符串避免丢精度。row 1 前 2 中 3 后，clo 1 左 2 中 3 右 */
export interface SavedFormationUnit {
    unitId: string
    row: number
    clo: number
}

/** 14-2 已保存的布阵，没有布阵时两个列表都为空 */
export interface SavedFormation {
    heroes: SavedFormationUnit[]
    elves: SavedFormationUnit[]
    /** yyyy-MM-dd HH:mm:ss，不含时区；没有记录时为 null */
    updateTime: string | null
}

/** 校验 14-2 的一组站位，数据异常时抛错，不能当成空阵容 */
function parseUnits(list: any, count: any, max: number): SavedFormationUnit[] {
    const inGrid = (n: any) => Number.isInteger(n) && n >= 1 && n <= 3
    const valid = Array.isArray(list) && list.length === count && list.length <= max
        && list.every((u: any) => isUint(u?.unitId) && inGrid(u.row) && inGrid(u.clo))
    if (!valid) throw new Error("布阵数据异常，请稍后重试")
    return list.map((u: any) => ({ unitId: u.unitId, row: u.row, clo: u.clo }))
}

function parseSavedFormation(d: Uint8Array): SavedFormation {
    const res = decodeResponseProto(d)
    // 失败时 data 为空字符串，不能解析
    if (!res.success) throw new Error(res.msg || "布阵服务暂不可用")
    const body = JSON.parse(res.data || "null")
    return {
        heroes: parseUnits(body?.heroFormation?.heroes, body?.heroFormation?.count, MAX_HERO),
        elves: parseUnits(body?.elvesFormation?.elves, body?.elvesFormation?.count, MAX_ELVES),
        updateTime: body?.updateTime ?? null,
    }
}

function validateHeroQueue(queue: any[]): string | null {
    if (!queue || queue.length === 0) return null
    if (queue.length > MAX_HERO) return `英雄布阵超过${MAX_HERO}个`
    const slotSet = new Set<string>()
    const idSet = new Set<string>()
    for (const h of queue) {
        const row = h.row, clo = h.clo
        if (!row || !clo || row < 1 || row > 3 || clo < 1 || clo > 3) return `英雄格子越界: row=${row}, clo=${clo}`
        const slotKey = `${row}-${clo}`
        if (slotSet.has(slotKey)) return `英雄格子重复: ${slotKey}`
        slotSet.add(slotKey)
        const id = h.serverId || h.uuid
        if (idSet.has(String(id))) return `英雄ID重复: ${id}`
        idSet.add(String(id))
    }
    return null
}

function validateElvesQueue(queue: any[]): string | null {
    if (!queue || queue.length === 0) return null
    if (queue.length > MAX_ELVES) return `精灵布阵超过${MAX_ELVES}个`
    const slotSet = new Set<string>()
    const idSet = new Set<string>()
    for (const e of queue) {
        const row = e.row, clo = e.clo
        if (!row || !clo || row < 1 || row > 3 || clo < 1 || clo > 3) return `精灵格子越界: row=${row}, clo=${clo}`
        const slotKey = `${row}-${clo}`
        if (slotSet.has(slotKey)) return `精灵格子重复: ${slotKey}`
        slotSet.add(slotKey)
        const id = e.serverId || e.uuid
        if (idSet.has(String(id))) return `精灵ID重复: ${id}`
        idSet.add(String(id))
    }
    return null
}

/** 解码回包。成功与否看 ResponseProto.success；data 是 JSON 字符串，可能再包一层 { success, msg, data } */
function parseResponse(d: Uint8Array): { success: boolean; msg?: string; data?: any } {
    try {
        const res = decodeResponseProto(d)
        if (!res.success) return { success: false, msg: res.msg }
        let body: any = null
        try {
            body = res.data ? JSON.parse(res.data) : null
        } catch (e) {
            body = res.data   // 保存成功时可能只返回普通文本
        }
        if (body && typeof body === "object" && typeof body.success === "boolean") {
            return { success: body.success, msg: body.msg ?? res.msg, data: body.data }
        }
        return { success: true, msg: res.msg, data: body }
    } catch (e) {
        console.warn("[FormationService] 响应解析失败", e)
        return { success: false, msg: "响应解析失败" }
    }
}

export default class FormationService extends ServiceNetBasic {
    private static registered: boolean = false;
    private static pendingSave: Array<(success: boolean, msg?: string) => void> = [];
    private static pendingQuery: Array<(success: boolean) => void> = [];
    private static pendingSaved: Array<{ resolve: (v: SavedFormation) => void; reject: (e: Error) => void }> = [];

    public static registerHandlers(): void {
        if (FormationService.registered) return;
        FormationService.registered = true;
        HandleMgr.addHandler(CmdDataModel.FormationCmd, FormationCmd.SaveFormation, (d: Uint8Array) => {
            const v = parseResponse(d);
            const pending = FormationService.pendingSave.slice();
            FormationService.pendingSave.length = 0;
            pending.forEach(r => r(v.success, v.msg));
        });
        HandleMgr.addHandler(CmdDataModel.FormationCmd, FormationCmd.QueryFormation, (d: Uint8Array) => {
            const v = parseResponse(d);
            if (v.success) {
                FormationService.applyFromServer(v.data);
            }
            const pending = FormationService.pendingQuery.slice();
            FormationService.pendingQuery.length = 0;
            pending.forEach(r => r(v.success));
        });
        HandleMgr.addHandler(CmdDataModel.FormationCmd, FormationCmd.QuerySavedFormation, (d: Uint8Array) => {
            const pending = FormationService.pendingSaved.splice(0);
            try {
                const saved = parseSavedFormation(d);
                pending.forEach(p => p.resolve(saved));
            } catch (e) {
                pending.forEach(p => p.reject(e instanceof Error ? e : new Error(String(e))));
            }
        });
    }

    /**
     * 14-2 查询当前钱包已保存的布阵，用于展示；只读，不会改动本地阵容。
     * 查询当前可出战的阵容用 queryFormation（14-0）。失败时抛错，页面应保留原有数据。
     */
    public static querySavedFormation(): Promise<SavedFormation> {
        FormationService.registerHandlers();
        return new Promise<SavedFormation>((resolve, reject) => {
            const pending = FormationService.pendingSaved
            const timer = setTimeout(() => entry.reject(new Error("布阵查询超时")), REQUEST_TIMEOUT)
            const settle = () => {
                clearTimeout(timer)
                const i = pending.indexOf(entry)
                if (i >= 0) pending.splice(i, 1)
            }
            const entry = {
                resolve: (v: SavedFormation) => { settle(); resolve(v) },
                reject: (e: Error) => { settle(); reject(e) },
            }
            pending.push(entry)
            const sent = this.query(CmdDataModel.FormationCmd, FormationCmd.QuerySavedFormation, "查询已保存布阵", { data: "{}" })
            if (!sent) entry.reject(new Error("布阵查询发送失败，请检查网络连接"))
        });
    }

    public static buildFormationPayload(): any {
        const ud = getConfig()?.userData
        if (!ud) return null

        const heroQueue: any[] = ud.characterQueue || []
        const elvesQueue: any[] = ud.elvesQueue || []

        const heroIds: string[] = []
        const heroRows: number[] = []
        const heroClos: number[] = []
        for (const h of heroQueue) {
            heroIds.push(String(h.serverId ?? h.id ?? h.uuid))
            heroRows.push(Number(h.row))
            heroClos.push(Number(h.clo))
        }

        const elvesIds: string[] = []
        const elvesRows: number[] = []
        const elvesClos: number[] = []
        for (const e of elvesQueue) {
            elvesIds.push(String(e.serverId ?? e.id ?? e.uuid))
            elvesRows.push(Number(e.row))
            elvesClos.push(Number(e.clo))
        }

        return {
            heroIds, heroRows, heroClos,
            elvesIds, elvesRows, elvesClos
        }
    }

    public static validateLocal(): string | null {
        const ud = getConfig()?.userData
        if (!ud) return null
        const heroErr = validateHeroQueue(ud.characterQueue)
        if (heroErr) return heroErr
        const elvesErr = validateElvesQueue(ud.elvesQueue)
        if (elvesErr) return elvesErr
        return null
    }

    public static async saveFormation(data?: any): Promise<boolean> {
        FormationService.registerHandlers();
        const payload = data || FormationService.buildFormationPayload()
        if (!payload) return false

        const localErr = FormationService.validateLocal()
        if (localErr) {
            console.warn("[FormationService] local validate fail:", localErr)
            return false
        }

        return FormationService.request(FormationService.pendingSave, (success, msg) => {
            if (!success) console.warn("[FormationService] saveFormation fail:", msg)
        }, () => this.query(CmdDataModel.FormationCmd, FormationCmd.SaveFormation, "保存布阵", {
            data: JSON.stringify(payload)
        }));
    }

    public static async queryFormation(): Promise<boolean> {
        FormationService.registerHandlers();
        return FormationService.request(FormationService.pendingQuery, null,
            () => this.query(CmdDataModel.FormationCmd, FormationCmd.QueryFormation, "查询布阵"));
    }

    /** 发送并等待回包；发送失败或超时按失败处理 */
    private static request(
        pending: Array<(success: boolean, msg?: string) => void>,
        onDone: ((success: boolean, msg?: string) => void) | null,
        send: () => boolean,
    ): Promise<boolean> {
        return new Promise<boolean>((resolve) => {
            const finish = (success: boolean, msg?: string) => {
                clearTimeout(timer)
                const i = pending.indexOf(finish)
                if (i >= 0) pending.splice(i, 1)
                onDone?.(success, msg)
                resolve(success)
            }
            const timer = setTimeout(() => finish(false, "请求超时"), REQUEST_TIMEOUT)
            pending.push(finish)
            if (!send()) finish(false, "发送失败，请检查网络连接")
        });
    }

    private static applyFromServer(data: any): void {
        if (!data) return;
        try {
            const config = getConfig();
            if (!config?.userData) return;
            const ud = config.userData;

            const heroIds: string[] = (data.heroIds || []).map(String)
            const elvesIds: string[] = (data.elvesIds || []).map(String)
            // 服务端还没有保存过阵容：保留本地阵容，不清空
            if (heroIds.length === 0 && elvesIds.length === 0) return;
            const heroRows: number[] = data.heroRows || []
            const heroClos: number[] = data.heroClos || []

            const serverIdToHero: Record<string, any> = {}
            ;[...ud.characterQueue, ...ud.characters].forEach((c: any) => {
                if (c.serverId) serverIdToHero[String(c.serverId)] = c
            })

            const heroQueue: any[] = []
            for (let i = 0; i < heroIds.length; i++) {
                const sid = heroIds[i]
                const hero = serverIdToHero[sid]
                if (hero) {
                    heroQueue.push({
                        ...hero,
                        uuid: hero.uuid,
                        row: heroRows[i],
                        clo: heroClos[i],
                        direction: "left"
                    })
                }
            }
            // 有阵容但本地一个都对不上，说明英雄数据还没加载，不能覆盖成空阵容
            if (heroQueue.length > 0 || heroIds.length === 0) ud.characterQueue = heroQueue

            const elvesRows: number[] = data.elvesRows || []
            const elvesClos: number[] = data.elvesClos || []

            const serverIdToElves: Record<string, any> = {}
            ;[...ud.elvesQueue, ...ud.elves].forEach((e: any) => {
                if (e.serverId) serverIdToElves[String(e.serverId)] = e
            })

            const elvesQueue: any[] = []
            for (let i = 0; i < elvesIds.length; i++) {
                const sid = elvesIds[i]
                const elves = serverIdToElves[sid]
                if (elves) {
                    elvesQueue.push({
                        ...elves,
                        uuid: elves.uuid,
                        row: elvesRows[i],
                        clo: elvesClos[i],
                        direction: "left"
                    })
                }
            }
            if (elvesQueue.length > 0 || elvesIds.length === 0) ud.elvesQueue = elvesQueue

            stockConfig();
        } catch (e) {
            console.warn("[FormationService] applyFromServer error", e);
        }
    }
}