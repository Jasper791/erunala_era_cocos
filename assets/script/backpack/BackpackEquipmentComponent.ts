import {find , Prefab , _decorator, Component, Node , Label} from 'cc';
import {getConfig, stockConfig, syncResourceToServer} from "../../common/Config";
import {util} from "../../common/util/Util";
import {EquipmentAvatarComponent} from "../../resources/prefab-resource/EquipmentAvatarComponent";
import {EquipmentState} from "../../common/game/equipment/EquipmentState";
import {EquipmentEnum} from "../../common/game/equipment/EquipmentEnum";
import {EquipmentMateState, getWorthResource} from "../../common/game/equipment/EquipmentMateState";
import LogUtils from "../../common/util/LogUtils";
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';
const { ccclass, property } = _decorator;

@ccclass('BackpackEquipmentComponent')
export class BackpackEquipmentComponent extends Component {
    @property(Node)
    ContentNode: Node

    private $currentEquipment: EquipmentAvatarComponent

    // 渲染装备
    public async rerender() {
        const close = await util.message.loadData()
        const config = getConfig()
        const prefab = await util.resource.loadResource(
            "prefab-resource/EquipmentAvatar" ,
            Prefab
        )
        this.ContentNode.children.forEach(c => {c.destroy()})
        this.ContentNode.removeAllChildren()
        const introduceNode = this.node.getChildByName("Introduce")
        const equipments = config.userData.equipments
        LogUtils.log("[Equipment] rerender count=", equipments.length, equipments)
        for (let i = 0; i < equipments.length; i++) {
            const equipment = equipments[i]
            try {
                LogUtils.log(`[Equipment] rendering equipment[${i}]`, equipment, "EquipmentEnum[", equipment.id, "]=", !!EquipmentEnum[equipment.id])
                const node = await util.resource.createNodeByPrefab(prefab)
                await node.getComponent(EquipmentAvatarComponent).setEquipment(equipment)
                this.ContentNode.addChild(node)
                const mateState: EquipmentMateState = EquipmentEnum[equipment.id]
                if (!mateState) {
                    LogUtils.warn(`[Equipment] equipment.id=${equipment.id} 无对应 EquipmentEnum 元数据, 点击事件跳过`)
                    continue
                }
                const state = EquipmentState.createState(equipment.lv , mateState)
                node.on("click" , () => {
                    this.$currentEquipment = node.getComponent(EquipmentAvatarComponent)
                    introduceNode.active = true

                    introduceNode.getChildByName("Name")
                        .getComponent(Label).string = state.name
                    
                    const LvSprite = introduceNode.getChildByName("LvSprite")
                    LvSprite.getChildByName("Lv")
                        .getComponent(Label).string = ""+ Math.ceil(state.lv)

                    introduceNode.getChildByName("Attack")
                        .getComponent(Label).string = "攻击力: " + Math.ceil(state.attack)
                    introduceNode.getChildByName("Defence")
                        .getComponent(Label).string = "防御力: " + Math.ceil(state.defence)
                    introduceNode.getChildByName("Pierce")
                        .getComponent(Label).string = "穿透值: " + Math.ceil(state.pierce)
                    introduceNode.getChildByName("Speed")
                        .getComponent(Label).string = "速度值: " + Math.ceil(state.speed)
                    introduceNode.getChildByName("Block")
                        .getComponent(Label).string = "格挡值: " + Math.ceil(state.block)
                    introduceNode.getChildByName("Introduce")
                        .getComponent(Label).string = mateState.description
                })
            } catch (err) {
                LogUtils.error(`[Equipment] 渲染 equipment[${i}] 失败:`, equipment, err)
            }
        }
        LogUtils.log("[Equipment] rerender done, children=", this.ContentNode.children.length)
        return close()
    }

    // 关闭简介
    public closeIntroduce() {
        this.node.getChildByName("Introduce").active = false
    }

    // 卖出函数
    public async saleEquipment() {
        const config = getConfig()
        const resource = getWorthResource(this.$currentEquipment.equipment)
        const result = await DialogManager.confirm(
            "确定要卖掉 " + EquipmentEnum[this.$currentEquipment.equipment.id].name + " 吗？"
        )
        if (!result) return
        config.userData.gold += resource.gold
        config.userData.diamond += resource.diamond
        for (let i = 0; i < config.userData.equipments.length; i++) {
            if (this.$currentEquipment.equipment.uuid === config.userData.equipments[i].uuid) {
                config.userData.equipments.splice(i, 1)
                break
            }
        }
        stockConfig()
        this.node.getChildByName("Introduce").active = false
        await this.rerender()
    }
}