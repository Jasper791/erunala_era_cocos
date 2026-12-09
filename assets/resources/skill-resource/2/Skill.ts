import {SkillMateState} from "../../../common/game/skill/SkillMateState";
import {RegisterSkill} from "../../../common/game/skill/SkillEnum";
import {getConfig, stockConfig, syncResourceToServer} from "../../../common/Config";
import {CharacterEnum} from "../../../common/game/character/CharacterEnum";
import {EquipmentEnum} from "../../../common/game/equipment/EquipmentEnum";

@RegisterSkill({id: "2"})
export class Skill extends SkillMateState{

    name = "紫电"

    canUse = true

    description = `对身边一定范围内的敌人造成眩晕效果，眩晕时间为3/4/5秒`

    getOnUse(): () => any {
        return async () => {
            const config = getConfig()
            Object.keys(CharacterEnum).forEach((id) => config.userData.addNewCharacter({id , lv: 1}))
            Object.keys(EquipmentEnum).forEach((id) => config.userData.addNewEquipment(id , 1))
            config.userData.gold += 10000000
            config.userData.diamond += 1000000
            config.userData.soul += 10000000
            stockConfig()
            syncResourceToServer();
        }
    }

}
