import { _decorator, Component, director, find, Node, Prefab, Button, Label, Sprite, Color, UITransform } from "cc";
import { util } from "../../common/util/Util";
import { getConfig } from "../../common/Config";
import { ChallengeItem } from "../../resources/prefab-resource/ChallengeItem";
const { ccclass, property } = _decorator;

const MODE_HERO = 'hero'
const MODE_ELVES = 'elves'
const MODE_TEAM = 'team'

const ACTION_AVAILABLE = 0
const ACTION_STATIONED = 5

function isAvailableCharacter(c: any): boolean {
    if (!c) return false
    const a = c.action
    if (a == null || a === ACTION_AVAILABLE) return true
    return false
}

function isAvailableElves(e: any): boolean {
    if (!e) return false
    const a = e.extra?.action
    if (a == null || a === ACTION_AVAILABLE) return true
    return false
}

@ccclass("ChallengeComponent")
export class ChallengeComponent extends Component {

    @property({ type: Node, tooltip: "scrollView" })
    public scrollView: Node = null;

    @property({ type: Prefab, tooltip: "挑战Item" })
    public ChallengeItem: Prefab = null;

    @property({ type: Node, tooltip: "列表容器" })
    public content: Node = null;

    @property({ type: Node, tooltip: "详情" })
    public detail: Node = null;

    public currentMode: string = MODE_ELVES
    private tabBar: Node = null
    private heroTabLabel: Label = null
    private elvesTabLabel: Label = null
    private teamTabLabel: Label = null

    //uuid对应的所有组件
    public allElvesComponent: Map<number, any> = new Map();
    public allHeroComponent: Map<number, any> = new Map();

    onLoad() {
        this.buildTabBar()
        this.renderChallengeList()
    }

    private buildTabBar() {
        const canvas = this.node
        this.tabBar = new Node('ChallengeTabBar')
        this.tabBar.layer = canvas.layer
        this.tabBar.addComponent(UITransform).setContentSize(450, 50)
        this.tabBar.setPosition(0, 320, 0)
        canvas.addChild(this.tabBar)

        const heroTab = this.createTabBtn('英雄榜', -150)
        heroTab.on(Button.EventType.CLICK, () => this.switchMode(MODE_HERO), this)
        this.heroTabLabel = heroTab.getComponentInChildren(Label)
        this.tabBar.addChild(heroTab)

        const elvesTab = this.createTabBtn('精灵榜', 0)
        elvesTab.on(Button.EventType.CLICK, () => this.switchMode(MODE_ELVES), this)
        this.elvesTabLabel = elvesTab.getComponentInChildren(Label)
        this.tabBar.addChild(elvesTab)

        const teamTab = this.createTabBtn('组队榜', 150)
        teamTab.on(Button.EventType.CLICK, () => this.switchMode(MODE_TEAM), this)
        this.teamTabLabel = teamTab.getComponentInChildren(Label)
        this.tabBar.addChild(teamTab)

        this.refreshTabLabels()
    }

    private createTabBtn(text: string, x: number): Node {
        const btn = new Node('Tab')
        btn.layer = this.node.layer
        btn.addComponent(UITransform).setContentSize(140, 40)
        btn.setPosition(x, 0, 0)

        const sprite = btn.addComponent(Sprite)
        sprite.color = new Color(80, 80, 100, 230)
        sprite.sizeMode = Sprite.SizeMode.CUSTOM

        const labelNode = new Node('Label')
        labelNode.layer = btn.layer
        labelNode.addComponent(UITransform).setContentSize(140, 40)
        labelNode.setPosition(0, 0, 0)
        btn.addChild(labelNode)

        const label = labelNode.addComponent(Label)
        label.string = text
        label.fontSize = 20
        label.color = new Color(255, 255, 255, 255)

        btn.addComponent(Button)
        return btn
    }

    private refreshTabLabels() {
        if (this.heroTabLabel) this.heroTabLabel.string = this.currentMode === MODE_HERO ? '▶ 英雄榜' : '  英雄榜'
        if (this.elvesTabLabel) this.elvesTabLabel.string = this.currentMode === MODE_ELVES ? '▶ 精灵榜' : '  精灵榜'
        if (this.teamTabLabel) this.teamTabLabel.string = this.currentMode === MODE_TEAM ? '▶ 组队榜' : '  组队榜'
    }

    public switchMode(mode: string) {
        if (this.currentMode === mode) return
        this.currentMode = mode
        this.refreshTabLabels()
        this.renderChallengeList()
    }

    //加载挑战榜数据
    public async renderChallengeList() {
        if (!this.content || !this.content.isValid) return
        this.content.children.forEach((c) => c.destroy())
        this.content.removeAllChildren()

        const prefab = this.ChallengeItem
            ?? await util.resource.loadResource("prefab-resource/ChallengeItem", Prefab)

        const config = getConfig()
        const queueData: any[] = []

        if (this.currentMode === MODE_HERO) {
            queueData.push(...config.userData.characters.filter(isAvailableCharacter))
        } else if (this.currentMode === MODE_ELVES) {
            queueData.push(...config.userData.elves.filter(isAvailableElves))
        } else if (this.currentMode === MODE_TEAM) {
            const hero = config.userData.characters.find(isAvailableCharacter)
            if (hero) queueData.push(hero)
            queueData.push(...config.userData.elves.filter(isAvailableElves))
        }

        if (queueData.length === 0) {
            console.warn('[Challenge] 当前模式(' + this.currentMode + ')没有可用的角色')
            return
        }

        for (const data of queueData) {
            const node = await util.resource.createNodeByPrefab(prefab)
            node.name = "ChallengeItem_" + (data.uuid ?? data.id)
            const challengeItem = node.getComponent(ChallengeItem)

            if (this.currentMode === MODE_HERO) {
                await challengeItem.initHero(data)
            } else {
                await challengeItem.initCharacter(data)
            }

            this.content.addChild(node)
            node.on("click", () => {
                if (this.detail) this.detail.active = true
            })
        }
    }

    // 关闭详情
    public closeDetail() {
        if (this.detail) this.detail.active = false
    }
}