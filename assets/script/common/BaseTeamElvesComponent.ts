import { _decorator, Component, Node, Prefab, EventMouse, NodeEventType, find } from 'cc';
import { ElvesAvatarComponent } from "../../resources/prefab-resource/ElvesAvatarComponent";
import { PreLoadingManager } from "../../resources/prefab-resource/pre-loading/PreLoadingManager";
import { util } from "../../common/util/Util";
import { getConfig, stockConfig } from "../../common/Config";
import FormationService from "./FormationService";
import ElvesServiceNet from "../../serviceNet/ElvesServiceNet";
const { property } = _decorator;

const ACTION_AVAILABLE = 0
const ACTION_MINING = 1
const ACTION_MARKET = 2
const ACTION_BATTLE = 3
const ACTION_CHALLENGE = 4
const ACTION_STATIONED = 5

function isAvailable(extra: any): boolean {
    if (!extra) return true
    const a = extra.action
    if (a == null || a === ACTION_AVAILABLE) return true
    return false
}

function actionLabel(extra: any): string {
    if (!extra) return ""
    switch (extra.action) {
        case ACTION_MINING: return "⛏️挖矿"
        case ACTION_MARKET: return "🏪商店"
        case ACTION_BATTLE: return "⚔️战斗中"
        case ACTION_CHALLENGE: return "🏆挑战榜"
        case ACTION_STATIONED: return "🛡️驻守"
        default: return ""
    }
}

export class BaseTeamElvesComponent extends Component {
    @property(Node)
    ElvesBackpackNode: Node
    @property(Node)
    ElvesBackpackContentNode: Node
    @property(Node)
    ElvesFightsNode: Node

    private allElvesAvatar: Map<number, ElvesAvatarComponent> = new Map()

    private $selectElvesAvatar: { isFight: boolean; avatar: ElvesAvatarComponent } = null
    public set selectElvesAvatar(a: { isFight: boolean; avatar: ElvesAvatarComponent }) {
        if (this.$selectElvesAvatar)
            this.$selectElvesAvatar.avatar.node.getChildByName("Light").active = false
        if (a) {
            this.ElvesFightsNode.children.forEach(n => {
                n.getChildByName("Light")?.active && (n.getChildByName("Light").active = true)
            })
            a.avatar.node.getChildByName("Light") && (a.avatar.node.getChildByName("Light").active = true)
        } else {
            this.ElvesFightsNode.children.forEach(n => {
                n.getChildByName("Light")?.active && (n.getChildByName("Light").active = false)
            })
        }
        this.$selectElvesAvatar = a
    }

    protected async start() {
        const loading = PreLoadingManager.instance
        await loading.show('加载中...')
        loading.setProgress(0.2)
        await ElvesServiceNet.queryElvesAll()
        loading.setProgress(0.5)
        await FormationService.queryFormation()
        loading.setProgress(0.7)
        await this.rerender()
        loading.setProgress(1)
        await new Promise(res => setTimeout(res, 400))
        await loading.hide()
    }

    public async rerender() {
        const config = getConfig()
        const closeFunction = await util.message.loadData()
        const prefab = await util.resource.loadResource("prefab-resource/ElvesAvatar", Prefab)

        const availableElves = config.userData.elves.filter(e => isAvailable(e.extra))
        for (const elves of availableElves) {
            let c = this.allElvesAvatar.get(elves.uuid)
            if (!c) {
                const avatarNode = await util.resource.createNodeByPrefab(prefab)
                c = avatarNode.getComponent(ElvesAvatarComponent)
                await c.setElves(elves)
                this.allElvesAvatar.set(elves.uuid, c)
            }
        }

        this.ElvesBackpackNode.getChildByName("View").getChildByName("Content").removeAllChildren()
        this.ElvesBackpackContentNode.children.forEach(n => {
            if (n.children[3]) n.removeChild(n.children[3])
        })

        availableElves.forEach(elves => {
            const avatarNode = this.allElvesAvatar.get(elves.uuid).node
            avatarNode.setPosition(0, 0, 0)
            avatarNode.on(NodeEventType.TOUCH_END, () => {
                if (this.$selectElvesAvatar && this.$selectElvesAvatar.avatar === this.allElvesAvatar.get(elves.uuid))
                    return this.selectElvesAvatar = null
                this.selectElvesAvatar = {
                    isFight: false,
                    avatar: this.allElvesAvatar.get(elves.uuid)
                }
            })
            this.ElvesBackpackNode.getChildByName("View").getChildByName("Content").addChild(avatarNode)
        })

        config.userData.elvesQueue.forEach(elves => {
            if (!this.allElvesAvatar.has(elves.uuid)) return
            const avatarNode = this.allElvesAvatar.get(elves.uuid).node
            avatarNode.off(NodeEventType.TOUCH_END)
            avatarNode.setPosition(0, 0, 0)
            const slot = this.ElvesFightsNode.getChildByName("ElvesItem" + elves.row + elves.clo)
            if (slot) slot.addChild(avatarNode)
        })

        closeFunction()
    }

    public async clickFightAvatar(e: EventMouse, arg: string) {
        const config = getConfig()
        const row = parseInt(arg.split("-")[0])
        const clo = parseInt(arg.split("-")[1])
        const currentSlot = this.ElvesFightsNode.getChildByName("ElvesItem" + row + clo)
        const currentAvatarNode = currentSlot?.getChildByName("ElvesAvatar")
        const cacheBackpack = [...config.userData.elves.filter(e => isAvailable(e.extra))]
        const cacheTeamQueue = [...config.userData.elvesQueue]
        const MAX_QUEUE = 6

        if (this.$selectElvesAvatar && !currentAvatarNode) {
            if (this.$selectElvesAvatar.isFight) {
                for (let i = 0; i < config.userData.elvesQueue.length; i++) {
                    if (config.userData.elvesQueue[i].uuid !== this.$selectElvesAvatar.avatar.elves.uuid) continue
                    config.userData.elvesQueue[i].row = row
                    config.userData.elvesQueue[i].clo = clo
                    break
                }
            } else {
                if (config.userData.elvesQueue.length >= MAX_QUEUE) {
                    util.message.confirmData(find("Canvas"), { message: `最多${MAX_QUEUE}个精灵上场` }).then()
                    return
                }
                for (let i = 0; i < config.userData.elves.length; i++) {
                    if (config.userData.elves[i].uuid !== this.$selectElvesAvatar.avatar.elves.uuid) continue
                    config.userData.elves.splice(i, 1)
                    break
                }
                config.userData.elvesQueue.push({
                    ...this.$selectElvesAvatar.avatar.elves, row, clo, direction: "left"
                })
            }
            this.selectElvesAvatar = null
        } else if (this.$selectElvesAvatar && currentAvatarNode) {
            const avatarComponent = currentAvatarNode.getComponent(ElvesAvatarComponent)
            if (!this.$selectElvesAvatar.isFight) {
                for (let i = 0; i < config.userData.elvesQueue.length; i++) {
                    const ev = { ...config.userData.elvesQueue[i] }
                    if (ev.uuid !== avatarComponent.elves.uuid) continue
                    delete ev.row
                    delete ev.clo
                    delete ev.direction
                    config.userData.elves.push(ev)
                    config.userData.elvesQueue.splice(i, 1)
                    break
                }
                config.userData.elvesQueue.push({
                    ...this.$selectElvesAvatar.avatar.elves, clo, row, direction: "left"
                })
                for (let i = 0; i < config.userData.elves.length; i++) {
                    if (config.userData.elves[i].uuid !== this.$selectElvesAvatar.avatar.elves.uuid) {
                        config.userData.elves.splice(i, 1)
                        break
                    }
                }
            } else {
                if (avatarComponent.elves.uuid === this.$selectElvesAvatar.avatar.elves.uuid) {
                    for (let i = 0; i < config.userData.elvesQueue.length; i++) {
                        if (config.userData.elvesQueue[i].uuid !== avatarComponent.elves.uuid) continue
                        const ev = { ...config.userData.elvesQueue[i] }
                        config.userData.elvesQueue.splice(i, 1)
                        delete ev.row
                        delete ev.clo
                        delete ev.direction
                        config.userData.elves.push(ev)
                        break
                    }
                } else {
                    let aIdx = -1, bIdx = -1
                    for (let i = 0; i < config.userData.elvesQueue.length; i++) {
                        if (config.userData.elvesQueue[i].uuid === this.$selectElvesAvatar.avatar.elves.uuid) aIdx = i
                        else if (config.userData.elvesQueue[i].uuid === avatarComponent.elves.uuid) bIdx = i
                        if (aIdx >= 0 && bIdx >= 0) break
                    }
                    if (aIdx >= 0 && bIdx >= 0) {
                        const tR = config.userData.elvesQueue[aIdx].row
                        const tC = config.userData.elvesQueue[aIdx].clo
                        config.userData.elvesQueue[aIdx].row = config.userData.elvesQueue[bIdx].row
                        config.userData.elvesQueue[aIdx].clo = config.userData.elvesQueue[bIdx].clo
                        config.userData.elvesQueue[bIdx].row = tR
                        config.userData.elvesQueue[bIdx].clo = tC
                    }
                }
            }
            this.selectElvesAvatar = null
        } else if (!this.$selectElvesAvatar && currentAvatarNode) {
            this.selectElvesAvatar = {
                isFight: true,
                avatar: currentAvatarNode.getComponent(ElvesAvatarComponent)
            }
        }

        if (config.userData.elvesQueue.length > MAX_QUEUE) {
            config.userData.elvesQueue = cacheTeamQueue
            config.userData.elves = [...config.userData.elves.filter(e => isAvailable(e.extra)), ...cacheBackpack]
            util.message.confirmData(find("Canvas"), { message: `最多${MAX_QUEUE}个精灵上场` }).then()
        }

        await this.rerender()
        stockConfig()
        FormationService.saveFormation().catch(() => {})
    }
}