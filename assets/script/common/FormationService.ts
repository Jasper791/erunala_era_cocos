import { CmdDataModel, FormationCmd } from "../../serviceNet/mgr/CmdData";
import HandleMgr from "../../serviceNet/mgr/HandleMgr";
import ResponseHelper from "../../serviceNet/mgr/ResponseHelper";
import { getConfig, stockConfig } from "../../common/Config";

const MAX_HERO = 3
const MAX_ELVES = 6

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

export default class FormationService {
    private static registered: boolean = false;
    private static pendingSave: Array<(success: boolean, msg?: string) => void> = [];
    private static pendingQuery: Array<(success: boolean) => void> = [];

    public static registerHandlers(): void {
        if (FormationService.registered) return;
        FormationService.registered = true;
        HandleMgr.addHandler(CmdDataModel.FormationCmd, FormationCmd.SaveFormation, (d: Uint8Array) => {
            const v = ResponseHelper.parse(d, "Formation.saveFormation");
            const pending = FormationService.pendingSave.slice();
            FormationService.pendingSave.length = 0;
            pending.forEach(r => r(!!v?.success, v?.msg));
        });
        HandleMgr.addHandler(CmdDataModel.FormationCmd, FormationCmd.QueryFormation, (d: Uint8Array) => {
            const v = ResponseHelper.parse(d, "Formation.queryFormation");
            if (v?.success) {
                FormationService.applyFromServer(v.data);
            }
            const pending = FormationService.pendingQuery.slice();
            FormationService.pendingQuery.length = 0;
            pending.forEach(r => r(!!v?.success));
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

        return new Promise<boolean>((resolve) => {
            FormationService.pendingSave.push((success, msg) => {
                if (!success) console.warn("[FormationService] saveFormation fail:", msg)
                resolve(success)
            });
            const sent = window["sendWsCmd"]?.(CmdDataModel.FormationCmd, FormationCmd.SaveFormation, "saveFormation", {
                data: JSON.stringify(payload)
            });
            if (!sent) {
                FormationService.pendingSave.pop();
                resolve(false);
            }
        });
    }

    public static async queryFormation(): Promise<boolean> {
        FormationService.registerHandlers();
        return new Promise<boolean>((resolve) => {
            FormationService.pendingQuery.push((success) => resolve(success));
            const sent = window["sendWsCmd"]?.(CmdDataModel.FormationCmd, FormationCmd.QueryFormation, "queryFormation");
            if (!sent) {
                FormationService.pendingQuery.pop();
                resolve(false);
            }
        });
    }

    private static applyFromServer(data: any): void {
        if (!data) return;
        try {
            const config = getConfig();
            if (!config?.userData) return;
            const ud = config.userData;

            const heroIds: string[] = (data.heroIds || []).map(String)
            const heroRows: number[] = data.heroRows || []
            const heroClos: number[] = data.heroClos || []

            const serverIdToHero: Record<string, any> = {}
            ud.characters.forEach((c: any) => {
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
            ud.characterQueue = heroQueue

            const elvesIds: string[] = (data.elvesIds || []).map(String)
            const elvesRows: number[] = data.elvesRows || []
            const elvesClos: number[] = data.elvesClos || []

            const serverIdToElves: Record<string, any> = {}
            ud.elves.forEach((e: any) => {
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
            ud.elvesQueue = elvesQueue

            stockConfig();
        } catch (e) {
            console.warn("[FormationService] applyFromServer error", e);
        }
    }
}