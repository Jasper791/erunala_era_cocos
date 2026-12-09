import type { BaseUnitComponent } from "../../../resources/prefab-resource/BaseUnitComponent";
import { EquipmentMateState } from "./EquipmentMateState"
import { UnitStateBasic } from "../UnitStateBasic"

export class EquipmentState extends UnitStateBasic<BaseUnitComponent> {
    id: string = "000"
    name: string = "Undefind"
    lv: number = 1
    block: number = 5
    hp: number = 50
    defence: number = 10
    attack: number = 20
    pierce: number = 10
    speed: number = 15
    type: "helmet"|"weapon"|"decorate"|"shoe"
    mateData: EquipmentMateState

    static createState(lv: number, mateData: EquipmentMateState, extra?: Partial<EquipmentState>): EquipmentState {
        let newState = new EquipmentState()
        newState.name = extra?.name ?? mateData.name
        newState.lv = lv

        const hasExtra = (v: any): v is number => v != null && !isNaN(Number(v))

        newState.block = hasExtra(extra?.block) ? Number(extra.block) : mateData.block
        newState.attack = hasExtra(extra?.attack) ? Number(extra.attack) : mateData.attack_growth * lv * (lv / (lv + 10) + 0.8)
        newState.defence = hasExtra(extra?.defence) ? Number(extra.defence) : mateData.defence_growth * lv * (lv / (lv + 10) + 0.8)
        newState.speed = hasExtra(extra?.speed) ? Number(extra.speed) : mateData.speed_growth * lv * (lv / (lv + 10) + 0.8)
        newState.pierce = hasExtra(extra?.pierce) ? Number(extra.pierce) : mateData.pierce_growth * lv * (lv / (lv + 10) + 0.8)
        newState.type = mateData.type
        newState.mateData = mateData

        newState.initByMateState(mateData)
        newState = mateData.onCreatedState(newState)

        return newState
    }

    public addProperty(state: { attack: number , block: number , defence: number , speed: number , pierce: number }) {
        state.attack += this.attack
        state.block += this.block
        state.defence += this.defence
        state.speed += this.speed
        state.pierce += this.pierce
    }
}