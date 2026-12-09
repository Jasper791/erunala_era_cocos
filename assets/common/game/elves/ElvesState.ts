import type { ElvesComponent } from "../../../resources/prefab-resource/ElvesComponent";
import { createUnitState, OtherState, UnitState } from "../UnitState";
import { ElvesMateState } from "./ElvesMateState";
import type { EquipmentCreateData } from "../equipment/EquipmentCreateData";

export { OtherState }

export class ElvesState extends UnitState<ElvesComponent> {

    static createState(
        lv: number,
        mateData: ElvesMateState,
        equipments: EquipmentCreateData[],
        extra: Partial<ElvesState>,
        star: number = 1,
        createOrdinary: boolean = true): ElvesState {
        return createUnitState(ElvesState, lv, mateData, equipments, extra, star, createOrdinary)
    }

}