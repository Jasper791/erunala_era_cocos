import type { EquipmentState } from "./EquipmentState"

export interface EquipmentCreateData {
    id: string
    lv: number
    uuid?: number
    name?: string
    extra?: Partial<EquipmentState>
}