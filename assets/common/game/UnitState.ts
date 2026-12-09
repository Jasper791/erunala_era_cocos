import { EquipmentEnum } from "./equipment/EquipmentEnum";
import { EquipmentState } from "./equipment/EquipmentState";
import { CampEnum } from "./UnitCampEnum";
import type { UnitBehavior } from "./fight-types";
import { UnitStateBasic } from "./UnitStateBasic";
import type { UnitMateState } from "./UnitMateState";
import type { BaseUnitComponent } from "../../resources/prefab-resource/BaseUnitComponent";
import type { EquipmentCreateData } from "./equipment/EquipmentCreateData";

export class OtherState {
    private $isPoison: number = 0
    get isPoison() { return this.$isPoison }
    set isPoison(v: number) { if (v < 0) v = 0;this.$isPoison = v }
    private $isBurn: number = 0
    get isBurn() { return this.$isBurn }
    set isBurn(v: number) { if (v < 0) v = 0;this.$isBurn = v }
    private $isFrighten: number = 0
    get isFrighten() { return this.$isFrighten }
    set isFrighten(v: number) { if (v < 0) v = 0;this.$isFrighten = v }
    private $isSleep: number = 0
    get isSleep() { return this.$isSleep }
    set isSleep(v: number) { if (v < 0) v = 0;this.$isSleep = v }
    private $isDizziness: number = 0
    get isDizziness() { return this.$isDizziness }
    set isDizziness(v: number) { if (v < 0) v = 0;this.$isDizziness = v }
    private $isCharm: number = 0
    get isCharm() { return this.$isCharm }
    set isCharm(v: number) { if (v < 0) v = 0;this.$isCharm = v }
    private $isSilent: number = 0
    get isSilent() { return this.$isSilent }
    set isSilent(v: number) { if (v < 0) v = 0;this.$isSilent = v }
}

export class UnitState<T extends BaseUnitComponent = BaseUnitComponent> extends UnitStateBasic<T> {
    id: string = "000"
    name: string = "Undefined"
    star: number = 1
    lv: number = 1
    energy: number = 20
    maxEnergy: number = 20
    block: number = 5
    hp: number = 50
    maxHp: number = 50
    defence: number = 10
    attack: number = 20
    pierce: number = 10
    speed: number = 15
    curePercent: number = 1
    ap: number = 0
    apdef: number = 0
    critical: number = 0
    dodeg: number = 0
    attr: number = 0
    rarityTier: number = 0
    isShiny: number = 0
    mintQuality: number = 0
    psaScore: number = 0
    otherState: OtherState = new OtherState
    equipments = {
        "helmet": null ,
        "weapon": null ,
        "decorate": null ,
        "shoe": null
    }
    camp: CampEnum = CampEnum.ORDINARY
    ordinaryCharacterState?: UnitState<T>
    mateData: UnitMateState<T>

    skillBehavior: UnitBehavior<T>
    skillSettleAccount: UnitBehavior<T>
    attackBehavior: UnitBehavior<T>
    attackSettleAccount: UnitBehavior<T>

    sex: number = 0
    exp: number = 0
    power: number = 0
    tmpHp: number = 0
    vocation: number = 0
}

export function createUnitState<S extends UnitState<any>>(
    ctor: new () => S ,
    lv: number ,
    mateData: UnitMateState<any> ,
    equipments: EquipmentCreateData[] ,
    extra: Partial<S> ,
    star: number = 1 ,
    createOrdinary: boolean = true
): S {

    let newState = new ctor()
    newState.mateData = mateData
    newState.lv = lv
    newState.id = mateData.id
    newState.name = extra.name ?? mateData.name
    newState.star = star

    newState.maxHp = Number(extra.maxHp) || 0
    newState.block = Number(extra.block) || 0
    newState.attack = Number(extra.attack) || 0
    newState.defence = Number(extra.defence) || 0
    newState.speed = Number(extra.speed) || 0
    newState.pierce = Number(extra.pierce) || 0
    newState.ap = Number(extra.ap) || 0
    newState.apdef = Number(extra.apdef) || 0
    newState.critical = Number(extra.critical) || 0
    newState.dodeg = Number(extra.dodeg) || 0
    newState.attr = Number(extra.attr) || 0
    newState.energy = Number(extra.energy) || 0
    newState.maxEnergy = Number(extra.maxEnergy) || 0
    newState.curePercent = Number(extra.curePercent) || 0
    newState.camp = (extra.camp ?? CampEnum.ORDINARY) as CampEnum
    newState.rarityTier = Number(extra.rarityTier) || 0
    newState.isShiny = Number(extra.isShiny) || 0
    newState.mintQuality = Number(extra.mintQuality) || 0
    newState.psaScore = Number(extra.psaScore) || 0

    newState.sex = Number(extra.sex) || 0
    newState.exp = Number(extra.exp) || 0
    newState.power = Number(extra.power) || 0
    newState.tmpHp = Number(extra.tmpHp) || 0
    newState.vocation = Number(extra.vocation) || 0

    equipments.forEach((e) => {
        const equipment = EquipmentState.createState(e.lv, EquipmentEnum[e.id], e.extra)
        if (newState.equipments[equipment.type] !== null) return
        equipment.addProperty(newState)
        newState.equipments[equipment.type] = equipment
    })

    newState = mateData.onCreatedState(newState)

    if (createOrdinary) {
        newState.attackBehavior = mateData.getAttackBehavior()
        newState.attackSettleAccount = mateData.getAttackSettleAccount()
        newState.skillBehavior = mateData.getSkillBehavior()
        newState.skillSettleAccount = mateData.getSkillSettleAccount()

        newState.initByMateState(mateData)

        newState.ordinaryCharacterState = createUnitState(ctor, lv, mateData, equipments, extra, star, false)
    }

    if (newState.maxHp <= 0) newState.maxHp = 10
    if (newState.maxEnergy <= 0) newState.maxEnergy = 10
    newState.hp = newState.maxHp

    return newState
}