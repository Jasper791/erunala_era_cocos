import { CharacterCreateData } from "./game/character/CharacterCreateData"
import { ElvesCreateData } from "./game/elves/ElvesCreateData"
import { EquipmentEnum } from "./game/equipment/EquipmentEnum"
import { EquipmentMateState } from "./game/equipment/EquipmentMateState"
import {EquipmentCreateData} from "./game/equipment/EquipmentCreateData";
import type { FightMapComponent } from "../script/fight/FightComponent";

export class FightReward {
    getExp: (fightMap: FightMapComponent) => number = () => 0
    getSoul: (fightMap: FightMapComponent) => number = () => 0
    getGold: (fightMap: FightMapComponent) => number = () => 0
    getDiamond: (fightMap: FightMapComponent) => number = () => 0
    getEquipments: ((fightMap: FightMapComponent) => (EquipmentCreateData[])) = () => {return <any>[]}
}

export class ReplayParams {
    /** 战斗类型: 1=英雄战 2=精灵战 3=组队战 */
    battleType: number = 0
    /** 链上随机种子, 用来查 battle_log */
    seed: string = ""
    /** 是否回放模式 (优先读 window.__AUTO_REPLAY, 不怕被重置) */
    get isReplay(): boolean {
        const w = (typeof window !== "undefined") ? (window as any) : null
        if (w && w.__AUTO_REPLAY && w.__AUTO_REPLAY.battleType) return true
        return this.battleType > 0 && this.seed !== ""
    }
    /** 从 DB 拉取的原始 units JSON (已按 row↑ clo↑ 排序, 顺序对应 CombatStep 索引) */
    atkUnitsData: any[] = []
    defUnitsData: any[] = []
}

export class Common {

    public fightReward = new FightReward

    public rightCharacterQueue: CharacterCreateData[] = []

    public leftCharacterQueue: CharacterCreateData[] = []

    public rightElvesQueue: ElvesCreateData[] = []

    public leftElvesQueue: ElvesCreateData[] = []

    public replay = new ReplayParams

}

export const common = new Common