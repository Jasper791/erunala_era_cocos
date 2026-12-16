import { Label, _decorator, Button, Component, Node, Prefab, SpriteFrame, resources, Sprite, Size, Layout } from 'cc';
import { util } from "../../common/util/Util";
import { getConfig } from "../../common/Config";
import { CampEnum } from "../../common/game/UnitCampEnum";
import { ElvesEnum } from "../../common/game/elves/ElvesEnum";
import { ElvesCreateData } from "../../common/game/elves/ElvesCreateData";
import { getLevelFromRare } from "../../common/game/character/CharacterMateState";
import { ElvesDetailCharacterComponent } from './ElvesDetailCharacterComponent';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
import { ElveItem, ElveData, ElveLevel, ElveAttr } from '../../resources/prefab-resource/elves/elves-item/ElveItem';

const { ccclass, property } = _decorator;

function starToElveLevel(star: number): ElveLevel {
    if (star >= 10) return ElveLevel.SS;
    if (star >= 8) return ElveLevel.S_PLUS;
    if (star >= 5) return ElveLevel.S;
    if (star >= 3) return ElveLevel.A;
    return ElveLevel.B;
}

function mapElveAttr(raw: any): ElveAttr {
    if (!raw) return ElveAttr.FIRE;
    const s = String(raw).toLowerCase();
    if (s.includes('fire') || s.includes('火') || s.includes('1')) return ElveAttr.FIRE;
    if (s.includes('water') || s.includes('水') || s.includes('2')) return ElveAttr.WATER;
    if (s.includes('grass') || s.includes('草') || s.includes('plant') || s.includes('3')) return ElveAttr.GRASS;
    if (s.includes('electric') || s.includes('电') || s.includes('thunder') || s.includes('4')) return ElveAttr.ELECTRIC;
    if (s.includes('ice') || s.includes('冰') || s.includes('5')) return ElveAttr.ICE;
    return ElveAttr.FIRE;
}

@ccclass('ElvesAllCharacterComponent')
export class ElvesAllCharacterComponent extends Component {

    @property(Node)
    public detailNode: Node

    @property(Node)
    public contentNode: Node

    private $currentSort = 0
    public allSortModel = [
        { title: "默认排序", sort: () => 0 },
        { title: "等级降序", sort: (a: ElvesCreateData, b: ElvesCreateData) => b.lv - a.lv },
        { title: "等级升序", sort: (a: ElvesCreateData, b: ElvesCreateData) => a.lv - b.lv },
        { title: "星级降序", sort: (a: ElvesCreateData, b: ElvesCreateData) => (b.star || 0) - (a.star || 0) },
        { title: "星级升序", sort: (a: ElvesCreateData, b: ElvesCreateData) => (a.star || 0) - (b.star || 0) },
        { title: "品质降序", sort: (a: ElvesCreateData, b: ElvesCreateData) => getLevelFromRare(ElvesEnum[b.id]?.rare || '') - getLevelFromRare(ElvesEnum[a.id]?.rare || '') },
        { title: "品质升序", sort: (a: ElvesCreateData, b: ElvesCreateData) => getLevelFromRare(ElvesEnum[a.id]?.rare || '') - getLevelFromRare(ElvesEnum[b.id]?.rare || '') },
    ]

    public async changeSortModel() {
        this.$currentSort++
        if (this.$currentSort >= this.allSortModel.length)
            this.$currentSort = 0

        const viewNode = this.node.getChildByName("View")
        viewNode.getChildByName("SortButton")
            .getChildByName("Label")
            .getComponent(Label)
            .string = this.allSortModel[this.$currentSort].title
        const close = await util.message.loadData()
        await this.rerender()
        close()
    }

    private ensureBindings() {
        if (!this.contentNode) {
            const view = this.node.getChildByName("View")
            this.contentNode = view ? view.getChildByName("Content") : null
            if (!this.contentNode) console.error("[ElvesAllCharacterComponent] contentNode 未绑定且自动查找失败!")
        }
        if (!this.detailNode) {
            const parent = this.node.parent
            this.detailNode = parent ? parent.getChildByName("DetailElves") : null
            if (!this.detailNode) console.error("[ElvesAllCharacterComponent] detailNode 未绑定且自动查找失败!")
        }
    }

    protected async start() {
        this.ensureBindings()
        if (this.detailNode) this.detailNode.active = false
        await this.queryElvesAll()
        await this.rerender()
    }

    public async queryElvesAll() {
        await ElvesServiceNet.queryElvesAll();
    }

    public allElvesData: ElvesCreateData[] = []

    private $filterCamp: CampEnum | "ALL" = "ALL"
    public set filterCamp(c: CampEnum | "ALL") {
        this.$filterCamp = c
        util.message.loadData().then(close => this.rerender().then(close))
    }

    private $rerenderLock = false
    private _destroyed = false

    onDestroy() {
        this._destroyed = true
    }

    public async rerender() {
        if (this._destroyed || !this.node || !this.node.isValid) return
        this.ensureBindings()
        if (!this.contentNode || !this.contentNode.isValid) return
        if (this.$rerenderLock) return
        this.$rerenderLock = true
        try {
            const config = getConfig()
            if (!this.detailNode || !this.detailNode.isValid) return
            const detailCharacterComponent = this.detailNode.getComponent(ElvesDetailCharacterComponent)
            if (!detailCharacterComponent) return
            const elveItemPrefab = await util.resource.loadResource("prefab-resource/elves-item/ElveItem", Prefab)
            if (this._destroyed || !this.node?.isValid || !this.contentNode?.isValid) return

            this.allElvesData = [
                ...config.userData.elves
            ].sort(this.allSortModel[this.$currentSort].sort)

            if (this.$filterCamp !== "ALL") {
                this.allElvesData = this.allElvesData.filter(c => ElvesEnum[c.id]?.camp === this.$filterCamp)
            }

            const fightUuids = new Set(config.userData.elvesQueue.map(e => e.uuid))

            this.contentNode.removeAllChildren()

            const layout = this.contentNode.getComponent(Layout)
            if (layout) {
                layout.cellSize = new Size(210, 255)
            }

            for (const elves of this.allElvesData) {
                if (this._destroyed || !this.node?.isValid || !this.contentNode?.isValid) break
                const elveItemNode = await util.resource.createNodeByPrefab(elveItemPrefab)
                if (this._destroyed || !this.node?.isValid || !this.contentNode?.isValid) break
                this.contentNode.addChild(elveItemNode)

                const elveItem = elveItemNode.getComponent(ElveItem)
                if (!elveItem) continue

                const mateData = ElvesEnum[elves.id]
                const elveData: ElveData = {
                    id: Number(elves.id),
                    name: elves.extra?.name || mateData?.name || "精灵",
                    level: starToElveLevel(elves.star || 1),
                    attr: mapElveAttr(elves.extra?.attr),
                    num: elves.lv,
                    isFight: !!fightUuids.has(elves.uuid),
                }

                try {
                    const icon = await util.resource.loadResource<SpriteFrame>(
                        "elves-resource/" + elves.id + "/avatar/spriteFrame",
                        SpriteFrame,
                    )
                    if (this._destroyed || !this.node?.isValid || !this.contentNode?.isValid) break
                    if (icon) elveData.icon = icon
                } catch (e) { }

                elveItem.init(elveData, () => {
                    if (!this._destroyed && detailCharacterComponent?.node?.isValid) {
                        detailCharacterComponent.setCharacter(elves).then()
                    }
                })
            }
        } finally {
            this.$rerenderLock = false
        }
    }

    public async goHome() {
        await util.scene.go("Home")
    }

    private clearLightAndJudgeIsSame(e: any, type: any) {
        e.target.parent.children.forEach(n => {
            n.getChildByName("Bk").active = false
        })
        if (this.$filterCamp === type) {
            this.filterCamp = "ALL"
            return false
        }
        e.target.getChildByName("Bk").active = true
        return true
    }

    public SwitchOrdinary(e: any) {
        if (this.clearLightAndJudgeIsSame(e, CampEnum.ORDINARY))
            this.filterCamp = CampEnum.ORDINARY
    }

    public SwitchSacred(e: any) {
        if (this.clearLightAndJudgeIsSame(e, CampEnum.SACRED))
            this.filterCamp = CampEnum.SACRED
    }

    public SwitchDark(e: any) {
        if (this.clearLightAndJudgeIsSame(e, CampEnum.DARK))
            this.filterCamp = CampEnum.DARK
    }

    public SwitchMachine(e: any) {
        if (this.clearLightAndJudgeIsSame(e, CampEnum.MACHINE))
            this.filterCamp = CampEnum.MACHINE
    }

    public SwitchNature(e: any) {
        if (this.clearLightAndJudgeIsSame(e, CampEnum.NATURE))
            this.filterCamp = CampEnum.NATURE
    }

    public SwitchAbyss(e: any) {
        if (this.clearLightAndJudgeIsSame(e, CampEnum.ABYSS))
            this.filterCamp = CampEnum.ABYSS
    }
}