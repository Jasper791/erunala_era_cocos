import {EditBox , _decorator, Component, Label, Node, Prefab} from 'cc';
import {util} from "../../common/util/Util";
import {getConfig, stockConfig} from "../../common/Config";
import {EquipmentAvatarComponent} from "../../resources/prefab-resource/EquipmentAvatarComponent";
import {EquipmentMateState, getWorthResource} from "../../common/game/equipment/EquipmentMateState";
import {EquipmentEnum} from "../../common/game/equipment/EquipmentEnum";
import {EquipmentState} from "../../common/game/equipment/EquipmentState";
import {ItemAvatarComponent} from "../../resources/prefab-resource/ItemAvatarComponent";
import {ItemMateState} from "../../common/game/item/ItemMateState";
import {ItemEnum} from "../../common/game/item/ItemEnum";
import {ItemState} from "../../common/game/item/ItemState";
import {ItemCreateData} from "../../common/game/item/ItemCreateData";
import LogUtils from "../../common/util/LogUtils";
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
const { ccclass, property } = _decorator;

@ccclass('BackpackBackpackComponent')
export class BackpackBackpackComponent extends Component {
    @property(Node)
    ContentNode: Node
    @property(Node)
    NumberEditNode: Node

    protected onLoad() {
    }

    // 当前选择
    private $currentItem: ItemAvatarComponent

    // 当前数量
    private $currentNumber: number = 0
    public set currentNumber(n: number) {
        if (n <= 0) n = 1
        this.$currentNumber = n
        this.NumberEditNode.getComponent(EditBox)
            .string = n + ""
    }
    public get currentNumber() {
        return parseInt(this.NumberEditNode.getComponent(EditBox).string) || 0
    }

    // 渲染背包
    public async rerender() {
        const close = await util.message.loadData()
        const config = getConfig()
        const prefab = await util.resource.loadResource(
            "prefab-resource/ItemAvatar" ,
            Prefab
        )
        this.ContentNode.children.forEach(c => {c.destroy()})
        this.ContentNode.removeAllChildren()
        const introduceNode = this.node.getChildByName("Introduce")
        const items = config.userData.backpack
        LogUtils.log("[Backpack] rerender backpack count=", items.length, items)
        for (let i = 0; i < items.length; i++) {
            const item = items[i]
            try {
                LogUtils.log(`[Backpack] rendering item[${i}]`, item, "ItemEnum[", item.id, "]=", !!ItemEnum[item.id])
                const node = await util.resource.createNodeByPrefab(prefab)
                await node.getComponent(ItemAvatarComponent).setItem(item)
                this.ContentNode.addChild(node)
                const mateState: ItemMateState = ItemEnum[item.id]
                if (!mateState) {
                    LogUtils.warn(`[Backpack] item.id=${item.id} 无对应 ItemEnum 元数据, 点击事件可能异常`)
                    continue
                }
                const state = ItemState.createState(mateState , item.number)
                node.on("click" , () => {
                    this.$currentItem = node.getComponent(ItemAvatarComponent)
                    introduceNode.active = true
                    introduceNode.getChildByName("Name").getComponent(Label).string
                        = state.mateData.name
                    introduceNode.getChildByName("Detail").getComponent(Label).string
                        = state.mateData.description
                    if (!state.mateData.canUse) {
                        introduceNode.getChildByName("Use").active = false
                        introduceNode.getChildByName("Number").active = false
                    } else {
                        introduceNode.getChildByName("Use").active = true
                        introduceNode.getChildByName("Number").active = true
                    }
                })
            } catch (err) {
                LogUtils.error(`[Backpack] 渲染 item[${i}] 失败:`, item, err)
            }
        }
        LogUtils.log("[Backpack] rerender done, children=", this.ContentNode.children.length)
        return close()
    }

    // 关闭简介
    public closeIntroduce() {
        this.currentNumber = 1
        this.node.getChildByName("Introduce").active = false
    }

    // 增加减少函数
    public addNumber() { this.currentNumber++ }
    public reduceNumber() { this.currentNumber-- }

    // 使用函数
    public async useItem() {
        const config = getConfig()
        this.node.getChildByName("Introduce").active = false
        const number = this.currentNumber
        for (let i = 0; i < config.userData.backpack.length; i++) {
            if (config.userData.backpack[i].id !== this.$currentItem.item.id)
                continue
            if (number > this.$currentItem.item.number) {
                ToastManager.show("剩余数量不足")
                break
            }
            if (!(await DialogManager.confirm(
                "确定要使用 "
                    + number + " 个 "
                    + ItemEnum[config.userData.backpack[i].id].name
                    + " 吗？"
            ))) return
            config.userData.backpack[i].number -= number
            const state =
                ItemState.createState(ItemEnum[config.userData.backpack[i].id] , number)
            for (let j = 0; j < number; j++) await state.onUse()
            break
        }
        config.userData.backpack = config.userData.backpack.filter(it => it.number)
        stockConfig()
        await this.rerender()
    }

}