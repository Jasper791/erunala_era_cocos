import {Sprite , SpriteFrame , _decorator, Component, find, Node, Prefab , Label, AudioSource, dragonBones} from 'cc';
import {ElvesCreateData} from "../../common/game/elves/ElvesCreateData";
import {util} from "../../common/util/Util";
import {ElvesComponent} from "../../resources/prefab-resource/ElvesComponent";
import {ElvesEnum} from "../../common/game/elves/ElvesEnum";
import {getConfig, stockConfig, syncResourceToServer} from "../../common/Config";
import {UserResourceUiComponent} from "../../resources/prefab-resource/token-balance/UserResourceUiComponent";
import { ElvesAllCharacterComponent } from './ElvesAllCharacterComponent';

const { ccclass, property } = _decorator;

@ccclass('ElvesDetailCharacterComponent')
export class ElvesDetailCharacterComponent extends Component {

    @property(Node)
    allCharacterNode: Node

    private currentCharacterData: ElvesCreateData
    private currentCharacterComponent: ElvesComponent

    private async initCharacter(character: ElvesCreateData) {
        this.currentCharacterData = character
        const elvesPrefab = await util.resource.loadResource("prefab-resource/Elves" , Prefab)
        const elvesNode = await util.resource.createNodeByPrefab(elvesPrefab)
        elvesNode.getChildByName("State").active = false
        elvesNode.getChildByName("EnergeMaxEffect").active = false
        const parentNode = this.node.getChildByName("ElvesNode")
        parentNode.addChild(elvesNode)
        elvesNode.setPosition(0,0,0)
        elvesNode.setSiblingIndex(parentNode.children.length - 1)
        const initResult = await elvesNode.getComponent(ElvesComponent)
            .initCharacter({
                ...character ,
                direction: "left" ,
                characterScale: 1.3
            } , null)
        if (!initResult) {
            console.error("[ElvesDetailCharacterComponent] initCharacter failed, aborting")
            elvesNode.destroy()
            return
        }
        this.currentCharacterComponent = elvesNode.getComponent(ElvesComponent)
        elvesNode.on(Node.EventType.TOUCH_END, () => {
            this.currentCharacterComponent?.playRandomAttackAnimation().then()
        }, this)
    }

    private async initProperty() {
        const characterState = this.currentCharacterComponent.state
        const elvesNode = this.node.getChildByName("ElvesNode")
        const propertyNode = this.node.getChildByName("Property")

        // === ElvesNode 头部基础信息（激活预设的静态 UI 节点） ===
        const nodeName = elvesNode.getChildByName("Name")
        nodeName.active = true
        nodeName.getComponent(Label).string = characterState.name.toString()

        const lvImg = elvesNode.getChildByName("LvImg")
        lvImg.active = true
        lvImg.getChildByName("Lv").getComponent(Label).string = characterState.lv.toString()

        const sexNode = elvesNode.getChildByName("Sex")
        if (sexNode) {
            sexNode.active = true
            // 精灵 Sex 节点可能只挂 SpriteFrame，不强制填 Label
        }

        // === BattleNum 战力 ===
        const battleNumNode = this.node.getChildByName("BattleNum")
        const battlePower = characterState.power > 0
            ? characterState.power
            : Math.floor(
                characterState.maxHp * 0.1 +
                characterState.attack + characterState.ap +
                characterState.defence + characterState.apdef +
                characterState.speed * 0.5 +
                characterState.pierce + characterState.block +
                characterState.critical + characterState.dodeg
              )
        battleNumNode.getChildByName("Label").getComponent(Label).string = "战力: " + battlePower

        // === info-sub: 等级 / 性别 / 经验 ===
        const infoSub = propertyNode.getChildByName("info-sub")
        infoSub.getChildByName("level-num").getComponent(Label).string = characterState.lv.toString()
        const sexLabel = infoSub.getChildByName("sex").getComponent(Label)
        sexLabel.string = characterState.sex === 1 ? "性别:雄" : (characterState.sex === 2 ? "性别:雌" : "性别:—")
        infoSub.getChildByName("jinyan").getComponent(Label).string = "经验:" + characterState.exp.toString()

        // === Info (ScrollView) 属性列表 ===
        const infoContent = propertyNode.getChildByName("Info")
            .getChildByName("ScrollView")
            .getChildByName("view")
            .getChildByName("content")
        const setPropValue = (rowIndex: number, colIndex: number, value: number) => {
            const rows = infoContent.children
            if (rowIndex >= rows.length) return
            const props = rows[rowIndex].children
            if (colIndex >= props.length) return
            const valueLabel = props[colIndex].getChildByName("Value")
            if (valueLabel) valueLabel.getComponent(Label).string = Math.ceil(value) + ""
        }
        setPropValue(0, 0, characterState.exp)
        setPropValue(0, 1, characterState.defence)
        setPropValue(1, 0, characterState.attack)
        setPropValue(1, 1, characterState.apdef)
        setPropValue(2, 0, characterState.ap)
        setPropValue(2, 1, characterState.dodeg)
        setPropValue(3, 0, characterState.maxHp)
        setPropValue(3, 1, characterState.pierce)
        setPropValue(4, 0, characterState.block)
        setPropValue(4, 1, characterState.critical)

        // === 星级设置 ===
        const allStars = propertyNode.getChildByName("Stars").children
        allStars.forEach(s => s.getChildByName("teamupgrade_icon").active = false)
        const starCount = Math.min(characterState.star || 0, allStars.length)
        for (let i = 0; i < starCount; i++)
            allStars[i].getChildByName("teamupgrade_icon").active = true

        return
    }

    public async showPropertyPanel(event:Event,custom:string){
        let c = 5
        const propertyNode = this.node.getChildByName("Property")
        for(let i=1;i<=c;i++){
            propertyNode.getChildByName("PropertyPanel"+i).active = false
        }
        propertyNode.getChildByName("PropertyPanel"+custom).active = true
    }

    public async showUpgradePanel(){
        this.node.getChildByName("UpgradePanel").active = true
    }

    public closeUpgradePanel() {
        this.node.getChildByName("UpgradePanel").active = false
    }

    public async showBackpackPanle(){
        this.node.getChildByName("BackpackPanel").active = true
    }

    public closeBackpackPanle() {
        this.node.getChildByName("BackpackPanel").active = false
    }

    public closeIntroduce() {
        this.node.getChildByName("BackpackPanel").getChildByName("Introduce").active = false
    }

    public burnElevs(){}

    // 设置并显示界面
    public async setCharacter(character: ElvesCreateData) {
        const closeFunction = await util.message.loadData()
        try {
            if (this.currentCharacterComponent) {
                this.currentCharacterComponent.node.destroy()
                this.currentCharacterComponent = null
            }
            await this.initCharacter({
                ...character ,
                isBoss: true ,
            })
            if (!this.currentCharacterComponent) {
                console.error("[ElvesDetailCharacterComponent] currentCharacterComponent is null after initCharacter, aborting")
                return
            }
            await this.initProperty()
            this.node.active = true
            await new Promise(res => setTimeout(res, 10))
            await this.currentCharacterComponent.playCharacterAnimation("standby_loop").then()
        } catch (e) {
            console.error("[ElvesDetailCharacterComponent.setCharacter] EXCEPTION:", e)
        } finally {
            closeFunction()
        }
    }

    protected onDisable() {
        if (this.currentCharacterComponent) {
            this.currentCharacterComponent.node.destroy()
        }
        this.currentCharacterComponent = null
        if (this.node && this.node.isValid && this.allCharacterNode && this.allCharacterNode.isValid) {
            const allComp = this.allCharacterNode.getComponent(ElvesAllCharacterComponent)
            if (allComp && allComp.node && allComp.node.isValid) {
                allComp.rerender().catch(() => {})
            }
        }
    }

    public goBack() { this.node.active = false }

    public async goMining() {
        await util.scene.go("Mining")
    }

    public async goChallenge() {
        await util.scene.go("Challenge")
    }

    public playAnimation() {
        if (this.currentCharacterComponent)
            this.currentCharacterComponent.playCharacterAnimation("attack" , 1)
                .then()
    }

    public async theLast() {
        const allCharacterData =
            this.allCharacterNode.getComponent(ElvesAllCharacterComponent).allElvesData
        for (let i = 0; i < allCharacterData.length; i++) {
            if (allCharacterData[i].uuid !== this.currentCharacterData.uuid) continue
            if (i <= 0)
                i = allCharacterData.length - 1
            else i = i - 1
            await this.setCharacter(allCharacterData[i])
            break
        }
    }

    public async theNext() {
        const allCharacterData =
            this.allCharacterNode.getComponent(ElvesAllCharacterComponent).allElvesData
        for (let i = 0; i < allCharacterData.length; i++) {
            if (allCharacterData[i].uuid !== this.currentCharacterData.uuid) continue
            if (i >= allCharacterData.length - 1)
                i = 0
            else i = i + 1
            await this.setCharacter(allCharacterData[i])
            break
        }
    }

    public getLevelUpGold(): number {
        const result =
            this.currentCharacterData.lv
            *
            Math.max(this.currentCharacterData.lv / 50 , 1)
            *
            (this.currentCharacterData.lv / (this.currentCharacterData.lv + 5) + 1)
            *
            ElvesEnum[this.currentCharacterData.id].rare
            *
            100
        return Math.ceil(result)
    }

    public getLevelUpSoul(): number {
        const result =
            this.currentCharacterData.lv
            *
            Math.max(this.currentCharacterData.lv / 50 , 1)
            *
            (this.currentCharacterData.lv / (this.currentCharacterData.lv + 15) + 1)
            *
            ElvesEnum[this.currentCharacterData.id].rare
            *
            50
        return Math.ceil(result)
    }

    public getStarUpGold(): number {
        const result = (this.currentCharacterData.star || 1)
        * (this.currentCharacterData.star || 1)
        * 1000 * ElvesEnum[this.currentCharacterData.id].rare
        return Math.ceil(result)
    }

    public getStarUpDiamond(): number {
        const result = (this.currentCharacterData.star || 1)
            * 150
            * ElvesEnum[this.currentCharacterData.id].rare
        return Math.ceil(result)
    }

    public async goToLevelUp() {
        const gold = this.getLevelUpGold()
        const soul = this.getLevelUpSoul()
        const config = getConfig()
        if (config.userData.gold < gold || config.userData.soul < soul) {
            return await util.message.confirmData(find("Canvas") , {
                message: "金币或灵魂不足" ,
            })
        }
        config.userData.gold -= gold
        config.userData.soul -= soul
        this.node
            .getChildByName("UserResourceUi")
            .getComponent(UserResourceUiComponent)
            .updateUI();
        let character: ElvesCreateData
        [...config.userData.elves].forEach(c => {
            if (c.uuid !== this.currentCharacterData.uuid) return
            c.lv++
            character = c
        })
        const audioSource =
            this.node.getChildByName("UpAudio")
            .getComponent(AudioSource)
        audioSource.volume = config.volumeDetail.home * config.volume
        audioSource.play()
        await this.setCharacter(character)
        stockConfig()
    }

    public async goToStarUp() {
        const gold = this.getStarUpGold()
        const diamond = this.getStarUpDiamond()
        const config = getConfig()
        if (config.userData.gold < gold || config.userData.diamond < diamond) {
            return await util.message.confirmData(find("Canvas") , {
                message: "金币或钻石不足"
            })
        }
        config.userData.gold -= gold
        config.userData.diamond -= diamond
        this.node
            .getChildByName("UserResourceUi")
            .getComponent(UserResourceUiComponent)
            .updateUI();
        let character: ElvesCreateData
        [...config.userData.elves].forEach(c => {
            if (c.uuid !== this.currentCharacterData.uuid) return
            c.star = (c.star || 1) + 1
            character = c
        })
        const audioSource = this.node.getChildByName("UpAudio").getComponent(AudioSource)
        audioSource.volume = config.volumeDetail.home * config.volume
        audioSource.play()
        await this.setCharacter(character)
        stockConfig()
    }

    public openDetailPropertyScreen() {
        const detailProperty =
            this.node.getChildByName("Property")
            .getChildByName("DetailProperty")
        detailProperty.getChildByName("Attack")
            .getComponent(Label).string = "攻击力: " +
            Math.ceil(this.currentCharacterComponent.state.attack)
        detailProperty.getChildByName("Defence")
            .getComponent(Label).string = "防御值: " +
            Math.ceil(this.currentCharacterComponent.state.defence)
        detailProperty.getChildByName("Hp")
            .getComponent(Label).string = "生命值: " +
            Math.ceil(this.currentCharacterComponent.state.maxHp)
        detailProperty.getChildByName("Pierce")
            .getComponent(Label).string = "穿透值: " +
            Math.ceil(this.currentCharacterComponent.state.pierce)
        detailProperty.getChildByName("Speed")
            .getComponent(Label).string = "精灵速度: " +
            Math.ceil(this.currentCharacterComponent.state.speed)
        detailProperty.getChildByName("Block")
            .getComponent(Label).string = "精灵格挡: " +
            Math.ceil(this.currentCharacterComponent.state.block)
        detailProperty.getChildByName("CurePercent")
            .getComponent(Label).string = "治疗效率: " +
            Math.floor(this.currentCharacterComponent.state.curePercent * 100) + "%"
        detailProperty.getChildByName("Energy")
            .getComponent(Label).string = "最大能量: " +
            Math.ceil(this.currentCharacterComponent.state.maxEnergy)
        detailProperty.active = true
    }

    public closeDetailPropertyScreen() {
        const propertyNode = this.node.getChildByName("Property")
        propertyNode.getChildByName("DetailProperty").active = false
    }
}