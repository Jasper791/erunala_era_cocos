import { _decorator, find, Vec3, tween, Component, Node, Prefab, instantiate, Button, Label, Sprite, SpriteFrame, Widget, Tween, UITransform } from 'cc';
import { DetailTabs } from '../../resources/prefab-resource/elves/elves-detail/ElvesDetailTabs';
import { ElvesProperty } from '../../resources/prefab-resource/elves/elves-detail/ElvesProperty';
import { ElvesEquipment } from '../../resources/prefab-resource/elves/elves-detail/ElvesEquipment';
import { ElvesMerge } from '../../resources/prefab-resource/elves/elves-detail/ElvesMerge';
import { elveAttrImage, ElveAttrStyle, ElveData, ElveLevelStyle, elveRarityImage, elveStarImage, showSpriteImage } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import type { BagAsset } from '../../serviceNet/BagServiceNet';
import { util } from '../../common/util/Util';
import { SceneNavigator } from '../common/SceneNavigator';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
import { loadElvesIcon } from './ElvesView';
import { ElvesComponent } from '../../resources/prefab-resource/ElvesComponent';
const { ccclass, property } = _decorator;

export enum DetailTab {
    Property = 0,
    Equipment = 1,
    Merge = 2,
}

export interface ElvesDetailEntry {
    view: ElveData;
    raw: ElvesCreateData;
    asset?: BagAsset;
}

interface ElfReceiver {
    setElf?(data: any): void;
}

@ccclass('ElvesDetailScene')
export class ElvesDetailScene extends Component {
    @property({ type: DetailTabs, tooltip: '页签组件 DetailTabs' })
    detailTabs: DetailTabs | null = null;

    @property({ type: Node, tooltip: '面板容器：page/content' })
    contentRoot: Node | null = null;

    @property({ type: Prefab, tooltip: 'ElvesProperty.prefab' })
    elfPropertyPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: 'ElvesEquipment.prefab' })
    elfEquipmentPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: 'ElvesMerge.prefab' })
    elfMergePrefab: Prefab = null!;

    @property({ type: Button, tooltip: '挑战按钮' })
    challengeButton: Button | null = null;

    @property({ type: Button, tooltip: '挖矿按钮' })
    mineButton: Button | null = null;

    @property({ type: Button, tooltip: '上一个精灵 TheLast' })
    prevButton: Button | null = null;

    @property({ type: Button, tooltip: '下一个精灵 TheNext' })
    nextButton: Button | null = null;

    @property({ type: Button, tooltip: '关闭/返回按钮' })
    closeButton: Button | null = null;

    @property({ type: Label, tooltip: '名字 shuxing-name' })
    nameLabel: Label | null = null;

    @property({ type: Label, tooltip: '战力 BattleNum/Label' })
    battleLabel: Label | null = null;

    @property({ type: Sprite, tooltip: '品质图标 quality/Sprite' })
    qualitySprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '星星 start' })
    starSprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '属性图标 shuxing-icon' })
    attrSprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '精灵头像/立绘 Sprite' })
    avatarSprite: Sprite | null = null;

    @property({ type: Node, tooltip: 'Spine 动画显示节点 ElvesNode' })
    elvesNode: Node | null = null;

    @property({ type: ElveLevelStyle, tooltip: '等级映射表' })
    levelStyles: ElveLevelStyle[] = [];

    @property({ type: [ElveAttrStyle], tooltip: '属性映射表' })
    attrStyles: ElveAttrStyle[] = [];

    @property({ tooltip: '进入动画时长' })
    enterDuration = 0.35;

    @property({ tooltip: '进入动画右侧偏移量' })
    enterOffset = 20;

    onClose: (() => void) | null = null;
    onElfChanged: ((entry: ElvesDetailEntry, index: number) => void) | null = null;

    private _nodes: (Node | null)[] = [null, null, null];
    private _list: ElvesDetailEntry[] = [];
    private _index = -1;
    private _overlay = true;
    private _originPosition: Vec3 | null = null;
    private currentElvesComponent: ElvesComponent | null = null;

    get current(): ElvesDetailEntry | null {
        return this._index >= 0 && this._index < this._list.length ? this._list[this._index] : null;
    }

    get property(): ElvesProperty | null {
        return this._nodes[DetailTab.Property]?.getComponent(ElvesProperty) ?? null;
    }
    get equipment(): ElvesEquipment | null {
        return this._nodes[DetailTab.Equipment]?.getComponent(ElvesEquipment) ?? null;
    }
    get merge(): ElvesMerge | null {
        return this._nodes[DetailTab.Merge]?.getComponent(ElvesMerge) ?? null;
    }

    protected onLoad() {
        if (this.detailTabs) {
            this.detailTabs.onTabChanged = (index) => this.showPanel(index);
        }

        this.autoBind();

        if (this.challengeButton) {
            this.challengeButton.node.on(Button.EventType.CLICK, () => this.onChallenge(), this);
        }
        if (this.mineButton) {
            this.mineButton.node.on(Button.EventType.CLICK, () => this.onMine(), this);
        }
        if (this.prevButton) {
            this.prevButton.node.on(Button.EventType.CLICK, () => this.showPrev(), this);
        }
        if (this.nextButton) {
            this.nextButton.node.on(Button.EventType.CLICK, () => this.showNext(), this);
        }
        if (this.closeButton) {
            this.closeButton.node.on(Button.EventType.CLICK, () => this.close(), this);
        }
    }

    protected onDestroy() {
        if (this.detailTabs) this.detailTabs.onTabChanged = null;
        this._nodes = [null, null, null];
        if (this.currentElvesComponent && this.currentElvesComponent.node && this.currentElvesComponent.node.isValid) {
            this.currentElvesComponent.node.destroy();
        }
        this.currentElvesComponent = null;
    }

    private playEnterAnimation() {
        if (!this._originPosition) {
            this._originPosition = this.node.position.clone();
        }
        const targetPos = this._originPosition.clone();
        const parentUI = this.node.parent?.getComponent(UITransform);
        const nodeUI = this.node.getComponent(UITransform);
        const parentWidth = parentUI?.contentSize.width ?? 800;
        const nodeWidth = nodeUI?.contentSize.width ?? 0;
        const offset = parentWidth / 2 + nodeWidth / 2 + this.enterOffset;
        const startPos = new Vec3(targetPos.x + offset, targetPos.y, targetPos.z);
        Tween.stopAllByTarget(this.node);
        this.node.setPosition(startPos);
        tween(this.node)
            .to(this.enterDuration, { position: targetPos }, { easing: 'quadOut' })
            .start();
    }

    private playExitAnimation(onComplete?: () => void) {
        if (!this._originPosition) {
            this._originPosition = this.node.position.clone();
        }
        const targetPos = this._originPosition.clone();
        const parentUI = this.node.parent?.getComponent(UITransform);
        const nodeUI = this.node.getComponent(UITransform);
        const parentWidth = parentUI?.contentSize.width ?? 800;
        const nodeWidth = nodeUI?.contentSize.width ?? 0;
        const offset = parentWidth / 2 + nodeWidth / 2 + this.enterOffset;
        const endPos = new Vec3(targetPos.x + offset, targetPos.y, targetPos.z);
        Tween.stopAllByTarget(this.node);
        tween(this.node)
            .to(this.enterDuration, { position: endPos }, { easing: 'quadIn' })
            .call(() => { onComplete?.(); })
            .start();
    }

    show(list: ElvesDetailEntry[], index = 0, overlay = true) {
        this._overlay = overlay;
        this._list = list ?? [];
        this.node.active = true;
        this.playEnterAnimation();
        if (this.detailTabs && this.detailTabs.currentIndex >= 0) {
            this.detailTabs.select(this.detailTabs.defaultIndex);
        }
        this.setIndex(index);
    }

    updateList(list: ElvesDetailEntry[], index: number) {
        this._list = list ?? [];
        this.setIndex(index);
    }

    refreshCurrent() {
        if (!this.current) return;
        this.refreshHeader(this.current);
        this.notifyPanels();
    }

    setElf(entry: ElvesDetailEntry) {
        const i = this._list.indexOf(entry);
        if (i >= 0) { this.setIndex(i); }
        else { this._list = [entry]; this.setIndex(0); }
    }

    showPrev() {
        if (this._index > 0) this.setIndex(this._index - 1);
    }

    showNext() {
        if (this._index < this._list.length - 1) this.setIndex(this._index + 1);
    }

    switchTab(tab: DetailTab) {
        this.detailTabs?.select(tab);
    }

    close() {
        if (this._overlay) {
            this.playExitAnimation(() => {
                if (!this.isValid) return;
                this.node.active = false;
                if (this._originPosition) {
                    this.node.setPosition(this._originPosition);
                }
                const cb = this.onClose;
                cb?.();
            });
        } else {
            SceneNavigator.back();
        }
    }

    private setIndex(index: number) {
        if (this._list.length === 0) {
            this._index = -1;
            this.refreshNavButtons();
            return;
        }
        this._index = Math.max(0, Math.min(index, this._list.length - 1));
        const entry = this._list[this._index];
        this.refreshHeader(entry);
        this.refreshNavButtons();
        this.notifyPanels();
        this.onElfChanged?.(entry, this._index);
    }

    private refreshHeader(entry: ElvesDetailEntry) {
        const { view, raw } = entry;
        if (this.nameLabel) this.nameLabel.string = view.name;
        if (this.battleLabel) this.battleLabel.string = `战力：${this.calcPower(raw)}`;

        const levelStyle = this.levelStyles.find(s => s.level === view.level);
        if (this.qualitySprite && levelStyle?.rarityFrame) this.qualitySprite.spriteFrame = levelStyle.rarityFrame;
        else showSpriteImage(this.qualitySprite, elveRarityImage(view.level));
        if (view.star !== undefined) showSpriteImage(this.starSprite, elveStarImage(view.star), true);
        else if (this.starSprite && levelStyle?.starFrame) this.starSprite.spriteFrame = levelStyle.starFrame;

        const attrStyle = this.attrStyles.find(s => s.attr === view.attr);
        if (this.attrSprite && attrStyle?.iconFrame) {
            this.attrSprite.node.active = true;
            this.attrSprite.spriteFrame = attrStyle.iconFrame;
        } else {
            showSpriteImage(this.attrSprite, elveAttrImage(view.attr));
        }

        if (this.avatarSprite) {
            if (view.icon) this.avatarSprite.spriteFrame = view.icon;
            else this.loadAvatar(entry);
        }

        this.initElvesAnimation(entry);
    }

    private async initElvesAnimation(entry: ElvesDetailEntry) {
        if (!this.elvesNode) return;

        if (this.currentElvesComponent && this.currentElvesComponent.node && this.currentElvesComponent.node.isValid) {
            this.currentElvesComponent.node.destroy();
        }
        this.currentElvesComponent = null;

        try {
            const elvesPrefab = await util.resource.loadResource("prefab-resource/Elves", Prefab);
            const elvesNode = await util.resource.createNodeByPrefab(elvesPrefab);

            // 隐藏战斗 UI（血条、等级、Buff 等），参考 HeroDetailCharacterComponent 的处理
            const stateNode = elvesNode.getChildByName("State");
            if (stateNode) stateNode.active = false;
            const energeMaxEffect = elvesNode.getChildByName("EnergeMaxEffect");
            if (energeMaxEffect) energeMaxEffect.active = false;

            // 添加到 ElvesNode 下
            this.elvesNode.addChild(elvesNode);
            elvesNode.setSiblingIndex(this.elvesNode.children.length - 1);

            const initResult = await elvesNode.getComponent(ElvesComponent).initCharacter({
                id: String(entry.raw.id),
                serverId: entry.raw.serverId,
                lv: entry.raw.lv,
                uuid: entry.raw.uuid,
                star: entry.raw.star,
                direction: "left",
                characterScale: 1.3,
                extra: entry.raw.extra,
            }, null);

            if (!initResult) {
                console.error("[ElvesDetailScene] initCharacter failed");
                elvesNode.destroy();
                return;
            }

            // 关键：覆盖基类自动设置的战斗坐标，将精灵居中到 ElvesNode 原点
            elvesNode.setPosition(0, 0, 0);

            this.currentElvesComponent = elvesNode.getComponent(ElvesComponent);

            // 等待 Spine wasm skeleton 初始化完成
            const drangoNode = elvesNode.getChildByName("DrangoNode");
            const spineComp = drangoNode?.getComponent("sp.Skeleton") as any;

            let spineReady = false;
            for (let retry = 0; retry < 15; retry++) {
                if (!this.isValid) break;
                if (spineComp && spineComp.skeletonData && spineComp._skeleton && spineComp._skeleton.data) {
                    spineReady = true;
                    break;
                }
                await new Promise<void>(resolve => this.scheduleOnce(() => resolve(), 0.05));
            }

            if (spineReady) {
                const availableAnims = (this.currentElvesComponent as any).$availableAnimations || [];
                if (availableAnims.includes("standby_loop")) {
                    spineComp.setAnimation(0, "standby_loop", true);
                }
            }
        } catch (e) {
            console.error("[ElvesDetailScene] initElvesAnimation error:", e);
        }
    }

    private async loadAvatar(entry: ElvesDetailEntry) {
        let frame: SpriteFrame | null = null;
        try {
            frame = entry.asset
                ? await loadElvesIcon(entry.asset)
                : await util.resource.loadResource<SpriteFrame>(
                    `elves-resource/${entry.raw.id}/avatar/spriteFrame`, SpriteFrame);
        } catch (e) { }
        if (!frame || !this.isValid || this.current !== entry || !this.avatarSprite) return;
        entry.view.icon = frame;
        this.avatarSprite.spriteFrame = frame;
    }

    private calcPower(raw: ElvesCreateData): string {
        const s: any = raw.extra || {};
        if (typeof s.power === 'string' && s.power) return s.power;
        if (s.power > 0) return String(Math.floor(s.power));
        const n = (v: any) => Number(v) || 0;
        const power = Math.floor(
            n(s.maxHp) * 0.1 + n(s.attack) + n(s.ap) + n(s.defence) + n(s.apdef) +
            n(s.speed) * 0.5 + n(s.pierce) + n(s.block) + n(s.critical) + n(s.dodeg)
        );
        return power > 0 ? String(power) : '--';
    }

    private refreshNavButtons() {
        const multi = this._list.length > 1;
        if (this.prevButton) {
            this.prevButton.node.active = multi;
            this.prevButton.interactable = this._index > 0;
        }
        if (this.nextButton) {
            this.nextButton.node.active = multi;
            this.nextButton.interactable = this._index < this._list.length - 1;
        }
    }

    private notifyPanels() {
        this._nodes.forEach(n => n && n.isValid && this.notifyPanel(n));
    }

    private notifyPanel(node: Node) {
        const entry = this.current;
        if (!entry) return;
        for (const comp of node.getComponents(Component) as (Component & ElfReceiver)[]) {
            if (typeof comp.setElf === 'function') {
                try {
                    comp.setElf({
                        id: entry.view.id,
                        name: entry.view.name,
                        level: entry.raw.lv,
                        star: entry.raw.star ?? 1,
                        view: entry.view,
                        raw: entry.raw,
                        asset: entry.asset,
                    });
                } catch (e) {
                    console.warn('[ElvesDetail] 面板 setElf 出错', comp.constructor?.name, e);
                }
            }
        }
    }

    private getPrefab(index: number): Prefab | null {
        switch (index) {
            case DetailTab.Property:  return this.elfPropertyPrefab;
            case DetailTab.Equipment: return this.elfEquipmentPrefab;
            case DetailTab.Merge:     return this.elfMergePrefab;
        }
        return null;
    }

    private showPanel(index: number) {
        if (!this.contentRoot) {
            console.warn('[ElvesDetail] contentRoot 未绑定（page/content）');
            return;
        }
        if (!this._nodes[index]) {
            const prefab = this.getPrefab(index);
            if (!prefab) return;
            const node = instantiate(prefab);
            node.parent = this.contentRoot;
            this._nodes[index] = node;
        }
        this._nodes.forEach((n, i) => {
            if (n && n.isValid) n.active = i === index;
        });
    }

    private onChallenge() {
        SceneNavigatorManager.push('Challenge', this.current ? { elves: this.current.raw } : undefined);
    }

    private onMine() {
        if (this.current?.asset?.miningStatus === -1) {
            util.message.showUpMessage(find('Canvas') ?? this.node, '挖矿状态未知，请稍后重试');
            return;
        }
        SceneNavigatorManager.push('Mining', this.current ? { elves: this.current.raw } : undefined);
    }

    private autoBind() {
        const byName = (name: string, root: Node = this.node): Node | null => {
            for (const child of root.children) {
                if (child.name === name) return child;
                const found = byName(name, child);
                if (found) return found;
            }
            return null;
        };
        const comp = <T extends Component>(name: string, type: new (...args: any[]) => T, parent?: string): T | null => {
            const root = parent ? byName(parent) : this.node;
            const n = root ? byName(name, root) : null;
            return n ? n.getComponent(type) : null;
        };

        if (!this.detailTabs) this.detailTabs = this.getComponentInChildren(DetailTabs);
        if (!this.contentRoot) this.contentRoot = byName('content');
        if (!this.challengeButton) this.challengeButton = comp('BattleBtn', Button);
        if (!this.mineButton) this.mineButton = comp('MineBtn', Button);
        if (!this.prevButton) this.prevButton = comp('TheLast', Button);
        if (!this.nextButton) this.nextButton = comp('TheNext', Button);
        if (!this.closeButton) this.closeButton = comp('close-btn', Button);
        if (!this.nameLabel) this.nameLabel = comp('shuxing-name', Label);
        if (!this.battleLabel) this.battleLabel = comp('Label', Label, 'BattleNum');
        if (!this.qualitySprite) this.qualitySprite = comp('Sprite', Sprite, 'quality');
        if (!this.starSprite) this.starSprite = comp('start', Sprite);
        if (!this.attrSprite) this.attrSprite = comp('shuxing-icon', Sprite);
        if (!this.elvesNode) this.elvesNode = byName('ElvesNode');
    }
}