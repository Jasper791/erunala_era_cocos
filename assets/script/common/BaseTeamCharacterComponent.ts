import { _decorator, Component, Node, Prefab , EventMouse , NodeEventType} from 'cc';
import {CharacterAvatarComponent} from "../../resources/prefab-resource/CharacterAvatarComponent";
import { PreLoadingManager } from "../../resources/prefab-resource/pre-loading/PreLoadingManager";
import {util} from "../../common/util/Util";
import {getConfig, stockConfig} from "../../common/Config";
import FormationService from "./FormationService";
import HeroServiceNet from "../../serviceNet/HeroServiceNet";
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
const { property } = _decorator;

const ACTION_AVAILABLE = 0
const ACTION_MINING = 1
const ACTION_MARKET = 2
const ACTION_BATTLE = 3
const ACTION_CHALLENGE = 4
const ACTION_STATIONED = 5
const MAX_HERO_QUEUE = 3

function isAvailableHero(character: any): boolean {
    if (!character) return false
    const a = character.action
    if (a == null || a === ACTION_AVAILABLE) return true
    return false
}

export class BaseTeamCharacterComponent extends Component {
    @property(Node)
    CharacterBackpackNode: Node
    @property(Node)
    CharacterBackpackContentNode: Node
    @property(Node)
    CharacterFightsNode: Node

    // 每个uuid对应一个 CharacterAvatarComponent
    private allCharacterAvatar: Map<number , CharacterAvatarComponent> = new Map()

    // 当前选择节点
    private $selectCharacterAvatar: { isFight: boolean , avatar: CharacterAvatarComponent } = null
    public set selectCharacterAvatar(a: { isFight: boolean , avatar: CharacterAvatarComponent }) {
        if (this.$selectCharacterAvatar)
            this.$selectCharacterAvatar.avatar.node.getChildByName("Light").active = false
        if (a) {
            this.CharacterFightsNode.children.forEach(characterItemNode => {
                characterItemNode.getChildByName("Light").active = true
            })
            a.avatar.node.getChildByName("Light").active = true
        } else {
            this.CharacterFightsNode.children.forEach(characterItemNode => {
                characterItemNode.getChildByName("Light").active = false
            })
        }
        this.$selectCharacterAvatar = a
    }

    // 开始渲染
    protected async start() {
        if (!this.CharacterBackpackNode || !this.CharacterFightsNode) {
            console.log('[BaseTeam] CharacterBackpackNode/CharacterFightsNode 未绑定，跳过（非对战场景）');
            return;
        }
        const loading = PreLoadingManager.instance;
        await loading.show('加载中...');
        loading.setProgress(0.2);
        await HeroServiceNet.queryHeroAll();
        loading.setProgress(0.5);
        await FormationService.queryFormation();
        loading.setProgress(0.7);
        await this.rerender()
        loading.setProgress(1);
        await new Promise(res => setTimeout(res, 400));
        await loading.hide();
    }

    // 渲染
    public async rerender() {
        const config = getConfig()
        const closeFunction = await util.message.loadData()
        // 角色头像预制体
        const characterAvatarPrefab =
            await util.resource.loadResource("prefab-resource/CharacterAvatar" , Prefab);
        const availableHeroes = config.userData.characters.filter(isAvailableHero)
        for (const character of availableHeroes) {
            let characterAvatarComponent = this.allCharacterAvatar.get(character.uuid)
            if (!characterAvatarComponent) {
                const avatarNode =
                    await util.resource.createNodeByPrefab(characterAvatarPrefab)
                characterAvatarComponent = avatarNode.getComponent(CharacterAvatarComponent)
                await characterAvatarComponent.setCharacter(character)
                this.allCharacterAvatar.set(character.uuid , characterAvatarComponent)
            }
        }
        // 清空所有节点
        this.CharacterBackpackNode
            .getChildByName("View")
            .getChildByName("Content")
            .removeAllChildren()
        this.CharacterBackpackContentNode.children.forEach(node => {
            if (node.children[3]) node.removeChild(node.children[3])
        })
        // 重新渲染（只显示可用英雄）
        availableHeroes.forEach(character => {
            const characterAvatarNode = this.allCharacterAvatar.get(character.uuid).node
            characterAvatarNode.setPosition(0,0,0)
            //解绑
            characterAvatarNode.off(NodeEventType.TOUCH_END)
            this.CharacterBackpackContentNode.addChild(characterAvatarNode)
            // 绑定事件
            characterAvatarNode.on(NodeEventType.TOUCH_END , () => {
                if (this.$selectCharacterAvatar && this.$selectCharacterAvatar.avatar === this.allCharacterAvatar.get(character.uuid))
                    return this.selectCharacterAvatar = null
                this.selectCharacterAvatar = {
                    isFight: false ,
                    avatar: this.allCharacterAvatar.get(character.uuid)
                }
            })
        })
        config.userData.characterQueue.forEach(character => {
            const avatarComponent = this.allCharacterAvatar.get(character.uuid)
            if (!avatarComponent) return
            avatarComponent.node.off(NodeEventType.TOUCH_END)
            avatarComponent.node.setPosition(0,0,0)
            this.CharacterFightsNode
                .getChildByName("CharacterItem" + character.row + character.clo)
                ?.addChild(avatarComponent.node)
        })
        // 关闭进度条
        closeFunction()
    }

    // 点击事件
    public async clickFightAvatar(e: EventMouse , arg: string) {
        const config = getConfig()
        const
            row = parseInt(arg.split("-")[0]) ,
            clo = parseInt(arg.split("-")[1])
        const currentTeamAvatarNode =
            this.CharacterFightsNode.getChildByName("CharacterItem" + row + clo).getChildByName("CharacterAvatar")
        // 原来的数组做一个深度缓存
        const cacheBackpack = [...config.userData.characters]
        const cacheTeamQueue = [...config.userData.characterQueue]
        // 如果当前当前选择节点 并且 九宫格没有英雄
        if (this.$selectCharacterAvatar && !currentTeamAvatarNode) {
            // 只是换个位置
            if (this.$selectCharacterAvatar.isFight) {
                for (let i = 0; i < config.userData.characterQueue.length; i++) {
                    if (config.userData.characterQueue[i].uuid !== this.$selectCharacterAvatar.avatar.character.uuid)
                        continue;
                    config.userData.characterQueue[i].row = row
                    config.userData.characterQueue[i].clo = clo
                    break
                }
            }
            // 上场
            else {
                // 从背包中去掉
                for (let i = 0; i < config.userData.characters.length; i++) {
                    if
                    (
                        this.$selectCharacterAvatar.avatar.character.uuid
                        ===
                        config.userData.characters[i].uuid
                    ) {
                        config.userData.characters.splice(i, 1);
                        break
                    }
                }
                // 加入队列
                config.userData.characterQueue.push({
                    ...this.$selectCharacterAvatar.avatar.character ,
                    row , clo , direction: "left"
                })
            }
            // 设置为空
            this.selectCharacterAvatar = null
        }
        // 如果当前当前选择节点 并且对应九宫格有英雄
        else if (this.$selectCharacterAvatar && currentTeamAvatarNode) {
            if (!this.$selectCharacterAvatar.isFight) {
                // 一个下场
                const avatarComponent =
                    currentTeamAvatarNode.getComponent(CharacterAvatarComponent)
                for (let i = 0; i < config.userData.characterQueue.length; i++) {
                    const character = {...config.userData.characterQueue[i]}
                    if (character.uuid !== avatarComponent.character.uuid) continue
                    delete character.row
                    delete character.clo
                    delete character.direction
                    config.userData.characters.push(character)
                    config.userData.characterQueue.splice(i , 1)
                    break
                }
                // 一个上场
                config.userData.characterQueue.push({
                    ...this.$selectCharacterAvatar.avatar.character ,
                    clo , row , direction: "left"
                })
                // 背包中删除
                for (let i = 0; i < config.userData.characters.length; i++) {
                    if (config.userData.characters[i].uuid === this.$selectCharacterAvatar.avatar.character.uuid) {
                        config.userData.characters.splice(i , 1)
                        break
                    }
                }
            }
            else {
                const characterAvatar =
                    currentTeamAvatarNode.getComponent(CharacterAvatarComponent)
                // 如果是自己则下场
                if (characterAvatar.character.uuid === this.$selectCharacterAvatar.avatar.character.uuid) {
                    const character = {...characterAvatar.character}
                    for (let i = 0; i < config.userData.characterQueue.length; i++) {
                        if (config.userData.characterQueue[i].uuid !== character.uuid) continue
                        config.userData.characterQueue.splice(i , 1)
                        delete character.row
                        delete character.clo
                        delete character.direction
                        config.userData.characters.push(character)
                        break
                    }
                }
                // 否则直接交换
                else {
                    let aIndex: number , bIndex: number
                    for (let i = 0; i < config.userData.characterQueue.length; i++) {
                        if (config.userData.characterQueue[i].uuid === this.$selectCharacterAvatar.avatar.character.uuid) {
                            aIndex = i
                        } else if (config.userData.characterQueue[i].uuid === characterAvatar.character.uuid) {
                            bIndex = i
                        }
                        if (aIndex >= 0 && bIndex >= 0) break
                    }
                    let TempRow = config.userData.characterQueue[aIndex].row  ,
                        TempClo = config.userData.characterQueue[aIndex].clo
                    config.userData.characterQueue[aIndex].row =
                        config.userData.characterQueue[bIndex].row
                    config.userData.characterQueue[aIndex].clo =
                        config.userData.characterQueue[bIndex].clo
                    config.userData.characterQueue[bIndex].row = TempRow
                    config.userData.characterQueue[bIndex].clo = TempClo
                }
            }
            this.selectCharacterAvatar = null
        }
        // 如果没有选择节点 并且对应九宫格有英雄 则选择该英雄
        else if (!this.$selectCharacterAvatar && currentTeamAvatarNode) {
            this.selectCharacterAvatar = {
                isFight: true ,
                avatar: currentTeamAvatarNode.getComponent(CharacterAvatarComponent)
            }
        }
        // 最多3个英雄上场（与合约 MAX_HERO=3 对齐）
        if (config.userData.characterQueue.length > MAX_HERO_QUEUE) {
            config.userData.characterQueue = cacheTeamQueue
            config.userData.characters = cacheBackpack
            ToastManager.show(`最多${MAX_HERO_QUEUE}个英雄上场`)
        }
        // 重新渲染
        await this.rerender()
        // 保存到本地 + 上链
        stockConfig()
        FormationService.saveFormation().catch(() => {})
    }
}