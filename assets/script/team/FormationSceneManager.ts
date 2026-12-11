import { _decorator, Component, Node, Button, Label, Prefab, instantiate, find, UITransform, Vec3, Sprite, Color, resources } from 'cc';
import { BaseTeamCharacterComponent } from '../common/BaseTeamCharacterComponent';
import { BaseTeamElvesComponent } from '../common/BaseTeamElvesComponent';

const { ccclass } = _decorator;

const HERO = 'hero'
const ELVES = 'elves'

const SLOT_POSITIONS: Record<string, Vec3> = {
    '11': new Vec3(-120,  150, 0), '12': new Vec3(   0,  150, 0), '13': new Vec3( 120,  150, 0),
    '21': new Vec3(-120,    0, 0), '22': new Vec3(   0,    0, 0), '23': new Vec3( 120,    0, 0),
    '31': new Vec3(-120, -150, 0), '32': new Vec3(   0, -150, 0), '33': new Vec3( 120, -150, 0),
}

@ccclass('FormationSceneManager')
export class FormationSceneManager extends Component {

    private currentTab: string = HERO
    private heroPanel: Node = null
    private heroComponent: BaseTeamCharacterComponent = null
    private elvesPanel: Node = null
    private elvesComponent: BaseTeamElvesComponent = null
    private elvesPanelBuilt: boolean = false
    private tabBar: Node = null
    private heroTabLabel: Label = null
    private elvesTabLabel: Label = null

    onLoad() {
        this.buildTabBar()
        this.locateHeroPanel()
        this.setupHeroPanel()
        this.buildElvesPanel()
        this.switchTab(HERO)
    }

    private buildTabBar() {
        const canvas = this.node
        this.tabBar = new Node('TabBar')
        this.tabBar.layer = canvas.layer
        this.tabBar.addComponent(UITransform).setContentSize(400, 60)
        this.tabBar.setPosition(0, 350, 0)
        canvas.addChild(this.tabBar)

        const heroTab = this.createTabBtn('英雄布阵 (最多3)', -100)
        heroTab.on(Button.EventType.CLICK, () => this.switchTab(HERO), this)
        this.heroTabLabel = heroTab.getComponentInChildren(Label)
        this.tabBar.addChild(heroTab)

        const elvesTab = this.createTabBtn('精灵布阵 (最多6)', 100)
        elvesTab.on(Button.EventType.CLICK, () => this.switchTab(ELVES), this)
        this.elvesTabLabel = elvesTab.getComponentInChildren(Label)
        this.tabBar.addChild(elvesTab)
    }

    private createTabBtn(text: string, x: number): Node {
        const btn = new Node('Tab')
        btn.layer = this.node.layer
        btn.addComponent(UITransform).setContentSize(180, 50)
        btn.setPosition(x, 0, 0)

        const sprite = btn.addComponent(Sprite)
        sprite.color = new Color(80, 80, 100, 230)
        sprite.sizeMode = Sprite.SizeMode.CUSTOM

        const labelNode = new Node('Label')
        labelNode.layer = btn.layer
        labelNode.addComponent(UITransform).setContentSize(180, 50)
        labelNode.setPosition(0, 0, 0)
        btn.addChild(labelNode)

        const label = labelNode.addComponent(Label)
        label.string = text
        label.fontSize = 22
        label.color = new Color(255, 255, 255, 255)

        btn.addComponent(Button)
        return btn
    }

    private locateHeroPanel() {
        const canvas = this.node
        this.heroPanel = canvas.getChildByName('HeroPanel')
        if (!this.heroPanel) {
            for (const child of canvas.children) {
                if (child.getChildByName('CharacterFights') || child.getChildByName('CharacterBackpack')) {
                    this.heroPanel = child
                    break
                }
            }
        }
        if (!this.heroPanel) {
            this.heroPanel = canvas
        }
        this.heroPanel.active = true
    }

    private setupHeroPanel() {
        if (!this.heroPanel || this.heroComponent) return

        let fightsNode = this.heroPanel.getChildByName('CharacterFights')
        let backpackNode = this.heroPanel.getChildByName('CharacterBackpack')
        let contentNode: Node = null

        if (backpackNode) {
            contentNode = backpackNode.getChildByName('View')?.getChildByName('Content')
                ?? backpackNode.getChildByName('Content')
        }

        if (!fightsNode) {
            fightsNode = new Node('CharacterFights')
            fightsNode.layer = this.heroPanel.layer
            fightsNode.setPosition(0, 150, 0)
            this.heroPanel.addChild(fightsNode)
            for (let r = 1; r <= 3; r++) {
                for (let c = 1; c <= 3; c++) {
                    const itemNode = new Node(`CharacterItem${r}${c}`)
                    itemNode.layer = fightsNode.layer
                    itemNode.setPosition(SLOT_POSITIONS[`${r}${c}`])

                    const avatarSlot = new Node('CharacterAvatar')
                    avatarSlot.layer = itemNode.layer
                    avatarSlot.addComponent(UITransform).setContentSize(100, 100)
                    itemNode.addChild(avatarSlot)

                    const lightNode = new Node('Light')
                    lightNode.layer = itemNode.layer
                    lightNode.active = false
                    lightNode.addComponent(UITransform).setContentSize(110, 110)
                    const lightSprite = lightNode.addComponent(Sprite)
                    lightSprite.color = new Color(255, 220, 100, 180)
                    lightSprite.sizeMode = Sprite.SizeMode.CUSTOM
                    itemNode.addChild(lightNode)

                    fightsNode.addChild(itemNode)
                }
            }
        }

        if (!backpackNode) {
            backpackNode = new Node('CharacterBackpack')
            backpackNode.layer = this.heroPanel.layer
            this.heroPanel.addChild(backpackNode)
            const viewNode = new Node('View')
            viewNode.layer = backpackNode.layer
            viewNode.addComponent(UITransform).setContentSize(600, 200)
            viewNode.setPosition(0, -300, 0)
            backpackNode.addChild(viewNode)
            contentNode = new Node('Content')
            contentNode.layer = viewNode.layer
            contentNode.addComponent(UITransform).setContentSize(600, 200)
            viewNode.addChild(contentNode)
        }

        if (!contentNode) {
            contentNode = backpackNode.getChildByName('View')?.getChildByName('Content')
                ?? backpackNode.getChildByName('Content')
        }

        this.heroComponent = this.heroPanel.addComponent(BaseTeamCharacterComponent)
        this.heroComponent['CharacterFightsNode'] = fightsNode
        this.heroComponent['CharacterBackpackNode'] = backpackNode
        this.heroComponent['CharacterBackpackContentNode'] = contentNode
    }

    private buildElvesPanel() {
        if (this.elvesPanelBuilt) return
        this.elvesPanelBuilt = true

        this.elvesPanel = new Node('ElvesPanel')
        this.elvesPanel.layer = this.node.layer
        this.node.addChild(this.elvesPanel)
        this.elvesPanel.active = false

        const elvesFightsNode = new Node('ElvesFights')
        elvesFightsNode.layer = this.elvesPanel.layer
        this.elvesPanel.addChild(elvesFightsNode)

        for (let r = 1; r <= 3; r++) {
            for (let c = 1; c <= 3; c++) {
                const itemNode = new Node(`ElvesItem${r}${c}`)
                itemNode.layer = elvesFightsNode.layer
                itemNode.setPosition(SLOT_POSITIONS[`${r}${c}`])

                const slotBg = new Node('Slot')
                slotBg.layer = itemNode.layer
                slotBg.addComponent(UITransform).setContentSize(100, 100)
                const slotSprite = slotBg.addComponent(Sprite)
                slotSprite.color = new Color(60, 80, 100, 180)
                slotSprite.sizeMode = Sprite.SizeMode.CUSTOM
                itemNode.addChild(slotBg)

                const lightNode = new Node('Light')
                lightNode.layer = itemNode.layer
                lightNode.active = false
                lightNode.addComponent(UITransform).setContentSize(110, 110)
                const lightSprite = lightNode.addComponent(Sprite)
                lightSprite.color = new Color(255, 220, 100, 180)
                lightSprite.sizeMode = Sprite.SizeMode.CUSTOM
                itemNode.addChild(lightNode)

                elvesFightsNode.addChild(itemNode)
            }
        }

        const elvesBackpackNode = new Node('ElvesBackpack')
        elvesBackpackNode.layer = this.elvesPanel.layer
        this.elvesPanel.addChild(elvesBackpackNode)

        const viewNode = new Node('View')
        viewNode.layer = elvesBackpackNode.layer
        viewNode.addComponent(UITransform).setContentSize(600, 200)
        viewNode.setPosition(0, -300, 0)
        elvesBackpackNode.addChild(viewNode)

        const contentNode = new Node('Content')
        contentNode.layer = viewNode.layer
        contentNode.addComponent(UITransform).setContentSize(600, 200)
        viewNode.addChild(contentNode)

        this.elvesComponent = this.elvesPanel.addComponent(BaseTeamElvesComponent)
        this.elvesComponent['ElvesFightsNode'] = elvesFightsNode
        this.elvesComponent['ElvesBackpackNode'] = elvesBackpackNode
        this.elvesComponent['ElvesBackpackContentNode'] = contentNode
    }

    public switchTab(tab: string) {
        this.currentTab = tab
        if (this.heroPanel) this.heroPanel.active = (tab === HERO)
        if (this.elvesPanel) this.elvesPanel.active = (tab === ELVES)
        this.refreshTabLabels()

        if (tab === ELVES && this.elvesComponent) {
            this.scheduleOnce(() => {
                this.elvesComponent.rerender?.()
            }, 0)
        } else if (tab === HERO && this.heroComponent) {
            this.scheduleOnce(() => {
                this.heroComponent.rerender?.()
            }, 0)
        }
    }

    private refreshTabLabels() {
        if (this.heroTabLabel) {
            this.heroTabLabel.string = this.currentTab === HERO ? '▶ 英雄布阵 (最多3)' : '  英雄布阵 (最多3)'
        }
        if (this.elvesTabLabel) {
            this.elvesTabLabel.string = this.currentTab === ELVES ? '▶ 精灵布阵 (最多6)' : '  精灵布阵 (最多6)'
        }
    }
}