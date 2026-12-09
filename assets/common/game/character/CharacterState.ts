import type { CharacterComponent } from "../../../resources/prefab-resource/CharacterComponent";
import { createUnitState, OtherState, UnitState } from "../UnitState";
import { CharacterMateState } from "./CharacterMateState";
import type { EquipmentCreateData } from "../equipment/EquipmentCreateData";

export { OtherState }

export class CharacterState extends UnitState<CharacterComponent> {

    static createState(
        lv: number,
        mateData: CharacterMateState,
        equipments: EquipmentCreateData[],
        extra: Partial<CharacterState>,
        star: number = 1,
        createOrdinary: boolean = true): CharacterState {
        return createUnitState(CharacterState, lv, mateData, equipments, extra, star, createOrdinary)
    }

}