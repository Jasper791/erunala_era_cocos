import HttpApi from "../../../serviceNet/http/HttpApi";
import LogUtils from "../../util/LogUtils";

export interface SkillRuntime {
    skillId: number
    skillType: number
    skillName?: string
    baseValue: number
    lv: number
    effectiveValue: number
    doJob?: number
    upgradeRule?: any
    canUpgrade?: boolean
    lockReason?: string
    nftLv?: number
}

class SkillRuntimeData {

    private static heroCache = new Map<string, SkillRuntime[]>()
    private static elvesCache = new Map<string, SkillRuntime[]>()
    private static heroNftLvCache = new Map<string, number>()
    private static elvesNftLvCache = new Map<string, number>()
    private static configCache: any[] | null = null
    private static configPromise: Promise<any[]> | null = null

    /** 服务端技能接口是否可用。一旦检测到 404/空响应即标记为 false，后续跳过所有 HTTP 调用。 */
    private static apiAvailable: boolean | null = null

    private static markApiUnavailable(): void {
        if (SkillRuntimeData.apiAvailable !== false) {
            console.warn('[SkillRuntimeData] 服务端技能接口不可用，后续请求将跳过 HTTP 调用')
            SkillRuntimeData.apiAvailable = false
        }
    }

    static async preloadConfigs(): Promise<any[]> {
        if (this.configCache) return this.configCache
        if (this.configPromise) return this.configPromise
        this.configPromise = HttpApi.getSkillConfigs()
        const list = await this.configPromise
        this.configCache = Array.isArray(list) ? list : []
        this.configPromise = null
        return this.configCache!
    }

    static setHeroSkills(heroId: string, list: SkillRuntime[]): void {
        this.heroCache.set(heroId, list)
    }

    static setElvesSkills(elvesId: string, list: SkillRuntime[]): void {
        this.elvesCache.set(elvesId, list)
    }

    static getHeroNftLv(heroId: string): number | undefined {
        return this.heroNftLvCache.get(heroId)
    }

    static getElvesNftLv(elvesId: string): number | undefined {
        return this.elvesNftLvCache.get(elvesId)
    }

    static getHeroSkills(heroId: string): SkillRuntime[] | null {
        return this.heroCache.get(heroId) ?? null
    }

    static getElvesSkills(elvesId: string): SkillRuntime[] | null {
        return this.elvesCache.get(elvesId) ?? null
    }

    static async fetchHeroSkills(heroId: string | number): Promise<SkillRuntime[]> {
        const hid = String(heroId)
        const cached = this.heroCache.get(hid)
        if (cached) return cached
        if (this.apiAvailable === false) {
            this.heroCache.set(hid, [])
            return []
        }
        let raw: any = null
        try {
            raw = await HttpApi.getHeroSkills(hid)
        } catch (e) {
            this.markApiUnavailable()
            this.heroCache.set(hid, [])
            return []
        }
        if (raw == null) {
            this.markApiUnavailable()
            this.heroCache.set(hid, [])
            return []
        }
        const list = Array.isArray(raw) ? raw : (raw?.skills ?? [])
        const nftLv = raw?.nftLv != null ? Number(raw.nftLv) : undefined
        if (nftLv != null) this.heroNftLvCache.set(hid, nftLv)
        const result: SkillRuntime[] = Array.isArray(list) ? list.map((s: any) => ({
            skillId: Number(s.skillId),
            skillType: Number(s.skillType),
            skillName: s.skillName,
            baseValue: Number(s.baseValue ?? 0),
            lv: Number(s.lv ?? 1),
            effectiveValue: Number(s.effectiveValue ?? s.baseValue ?? 0),
            upgradeRule: s.upgradeRule,
            canUpgrade: s.canUpgrade,
            lockReason: s.lockReason,
            nftLv,
        })) : []
        this.heroCache.set(hid, result)
        LogUtils.log(`[SkillRuntime] hero ${hid} skills loaded:`, result.length, result)
        return result
    }

    static async fetchElvesSkills(elvesId: string | number): Promise<SkillRuntime[]> {
        const eid = String(elvesId)
        const cached = this.elvesCache.get(eid)
        if (cached) return cached
        if (this.apiAvailable === false) {
            this.elvesCache.set(eid, [])
            return []
        }
        let raw: any = null
        try {
            raw = await HttpApi.getElvesSkills(eid)
        } catch (e) {
            this.markApiUnavailable()
            this.elvesCache.set(eid, [])
            return []
        }
        if (raw == null) {
            this.markApiUnavailable()
            this.elvesCache.set(eid, [])
            return []
        }
        const list = Array.isArray(raw) ? raw : (raw?.skills ?? [])
        const nftLv = raw?.nftLv != null ? Number(raw.nftLv) : undefined
        if (nftLv != null) this.elvesNftLvCache.set(eid, nftLv)
        const result: SkillRuntime[] = Array.isArray(list) ? list.map((s: any) => ({
            skillId: Number(s.skillId),
            skillType: Number(s.skillType),
            skillName: s.skillName,
            baseValue: Number(s.baseValue ?? 0),
            lv: Number(s.lv ?? 1),
            effectiveValue: Number(s.effectiveValue ?? s.baseValue ?? 0),
            doJob: s.doJob != null ? Number(s.doJob) : undefined,
            upgradeRule: s.upgradeRule,
            canUpgrade: s.canUpgrade,
            lockReason: s.lockReason,
            nftLv,
        })) : []
        this.elvesCache.set(eid, result)
        LogUtils.log(`[SkillRuntime] elves ${eid} skills loaded:`, result.length, result)
        return result
    }

    static async resolveFirstSkillEffectiveValue(
        serverId: string | undefined,
        kind: "hero" | "elves",
        fallbackPercent: number = 130
    ): Promise<number> {
        if (!serverId) return fallbackPercent / 100
        try {
            const skills = kind === "hero"
                ? await this.fetchHeroSkills(serverId)
                : await this.fetchElvesSkills(serverId)
            if (skills && skills.length > 0) {
                const ev = skills[0].effectiveValue
                if (ev > 0) return ev / 100
            }
        } catch (e) {
            LogUtils.warn(`[SkillRuntime] resolveEffectiveValue failed for ${kind}:${serverId}`, e)
        }
        return fallbackPercent / 100
    }

    static clearAll(): void {
        this.heroCache.clear()
        this.elvesCache.clear()
        this.heroNftLvCache.clear()
        this.elvesNftLvCache.clear()
        this.configCache = null
        this.apiAvailable = null
    }
}

export default SkillRuntimeData