import { _decorator, Vec3, tween, Component, Node, Prefab, instantiate, Button, Label, Sprite, SpriteFrame, Widget, Tween, UITransform } from 'cc';
import { DetailTabs } from '../../resources/prefab-resource/elves/elves-detail/ElvesDetailTabs';
import { ElvesProperty } from '../../resources/prefab-resource/elves/elves-detail/ElvesProperty';
import { ElvesEquipment } from '../../resources/prefab-resource/elves/elves-detail/ElvesEquipment';
import { ElvesMerge } from '../../resources/prefab-resource/elves/elves-detail/ElvesMerge';
import { elveAttrImage, ElveAttrStyle, ElveData, ElveRarity, elveRarityImage, elveRarityOf, ElveRarityStyle, ElveStarColor, elveStarImage, showSpriteImage } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import BagServiceNet, { BagAssetType } from '../../serviceNet/BagServiceNet';
import type { BagAsset } from '../../serviceNet/BagServiceNet';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { util } from '../../common/util/Util';
import { SceneNavigator } from '../common/SceneNavigator';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
import { elvesLevelOf, loadElvesIcon, toElvesRaw, toElvesView } from './ElvesView';
import type { MergeResult } from './ElvesContract';
import { ElvesComponent } from '../../resources/prefab-resource/ElvesComponent';
const { ccclass, property } = _decorator;

/** 连续左右切换时，停下来才查详情 */
const DETAIL_DELAY = 150;

function makeRarityStyle(rarity: ElveRarity, starColor: ElveStarColor): ElveRarityStyle {
    const style = new ElveRarityStyle();
    style.rarity = rarity;
    style.starColor = starColor;
    return style;
}

export enum DetailTab {
    Property = 0,
    Equipment = 1,
    Merge = 2,
}

export interface ElvesDetailEntry {
    view: ElveData;
    raw: ElvesCreateData;
    /** 15-2 详情，由详情页查询后填入，有值时优先显示 */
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

    @property({ type: Sprite, tooltip: '稀有度图标 quality/Sprite' })
    qualitySprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '星星 start' })
    starSprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '属性图标 shuxing-icon' })
    attrSprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '精灵头像/立绘 Sprite' })
    avatarSprite: Sprite | null = null;

    @property({ type: Node, tooltip: 'Spine 动画的容器，手动建一个空节点拖进来，精灵脚底对齐它的原点' })
    elvesNode: Node | null = null;

    @property({ type: [ElveRarityStyle], tooltip: '稀有度 -> 图标和星星颜色；没拖图标的按稀有度自动加载 ui-resource/common/rarity 下的图' })
    rarityStyles: ElveRarityStyle[] = [
        makeRarityStyle(ElveRarity.B, ElveStarColor.GOLD),
        makeRarityStyle(ElveRarity.A, ElveStarColor.GOLD),
        makeRarityStyle(ElveRarity.S, ElveStarColor.GOLD),
        makeRarityStyle(ElveRarity.S_PLUS, ElveStarColor.COLORFUL),
        makeRarityStyle(ElveRarity.SS, ElveStarColor.COLORFUL),
    ];

    @property({ type: [ElveAttrStyle], tooltip: '属性 -> 图标；没配置的按属性自动加载 ui-resource/common/property-types 下的图' })
    attrStyles: ElveAttrStyle[] = [];

    @property({ tooltip: '进入动画时长' })
    enterDuration = 0.35;

    @property({ tooltip: '进入动画右侧偏移量' })
    enterOffset = 20;

    onClose: (() => void) | null = null;
    /** 打开期间升级或融合过，列表需要重新加载 */
    dataChanged = false;
    onElfChanged: ((entry: ElvesDetailEntry, index: number) => void) | null = null;

    private _nodes: (Node | null)[] = [null, null, null];
    private _list: ElvesDetailEntry[] = [];
    private _index = -1;
    private _overlay = true;
    private _originPosition: Vec3 | null = null;
    private currentElvesComponent: ElvesComponent | null = null;
    /** 正在显示的动画属于哪只精灵，避免数据刷新时重复创建 */
    private _animKey = '';
    /** 本次打开后已经查过 15-2 的精灵 */
    private _loaded = new Set<string>();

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
        this.autoBind();
        if (!this.elvesNode) console.error('[ElvesDetailScene] 请在属性检查器中绑定 elvesNode，否则不显示 Spine 动画');
        this.bindTabs();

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

    /** 嵌套在其他预制体里时 detailTabs 引用会丢失，要靠查找补上，再监听切换 */
    private bindTabs() {
        if (!this.detailTabs?.isValid) this.detailTabs = this.getComponentInChildren(DetailTabs);
        if (this.detailTabs) this.detailTabs.onTabChanged = (index) => this.showPanel(index);
        else console.error('[ElvesDetail] 没有找到页签组件 DetailTabs，节点：', this.node.name);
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
        this._loaded.clear();   // 每次打开都重新查详情
        this.node.active = true;
        this.playEnterAnimation();
        this.bindTabs();
        if (this.detailTabs) {
            // 直接显示默认面板，不依赖页签组件的 start
            this.detailTabs.select(this.detailTabs.defaultIndex, true);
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
        void this.loadDetail(entry);
    }

    // ================= 升级 / 融合后更新 =================

    /** 服务端扫链有延迟，先用链上结果更新等级 */
    private onUpgraded(elvesId: string, level: number) {
        this.dataChanged = true;
        const entry = this._list.find(e => String(e.raw.serverId) === elvesId);
        if (!entry) return;
        entry.raw.lv = level;
        entry.view.num = level;
        if (entry.asset) entry.asset.lv = level;
        if (this.current === entry) this.refreshCurrent();
    }

    /** 去掉被销毁的精灵，切到保留的那只并重新查详情 */
    private onMerged({ keepId, burnId }: MergeResult) {
        this.dataChanged = true;
        const list = this._list.filter(e => String(e.raw.serverId) !== burnId);
        const kept = list.findIndex(e => String(e.raw.serverId) === keepId);
        this._loaded.delete(keepId);
        if (kept >= 0) list[kept].asset = undefined;
        this.updateList(list, kept >= 0 ? kept : this._index);
    }

    // ================= 15-2 详情 =================

    /** 查询单只精灵的最新数据；先显示列表带来的数据，查到后再刷新 */
    private async loadDetail(entry: ElvesDetailEntry) {
        const assetId = String(entry.raw.serverId ?? '');
        if (!assetId || this._loaded.has(assetId)) return;
        await new Promise(resolve => setTimeout(resolve, DETAIL_DELAY));
        if (!this.isShowing(entry) || this._loaded.has(assetId)) return;

        this._loaded.add(assetId);
        try {
            entry.asset = await BagServiceNet.queryDetail(BagAssetType.Elves, assetId);
            if (this.isShowing(entry)) this.refreshCurrent();
        } catch (e: any) {
            console.warn(`[ElvesDetail] 查询精灵 ${assetId} 详情失败`, e);
            this._loaded.delete(assetId);   // 再切回来时重试
            if (!this.isShowing(entry)) return;
            if (e?.code === 404) ToastManager.show('没有查到该精灵，可能已转出或还在同步');
            else if (e?.code === 503) ToastManager.show('精灵数据暂不可用，请稍后重试');
            else ToastManager.show(`精灵详情加载失败：${e?.message ?? e}`);
        }
    }

    private isShowing(entry: ElvesDetailEntry): boolean {
        return this.isValid && this.node.activeInHierarchy && this.current === entry;
    }

    /** 用来显示的数据：有 15-2 详情时以详情为准，不改动列表传进来的数据 */
    private displayOf(entry: ElvesDetailEntry): { view: ElveData; raw: ElvesCreateData } {
        const { asset, view, raw } = entry;
        if (!asset) return { view, raw };
        const latest = toElvesRaw(asset);
        return {
            view: { ...toElvesView(asset), icon: view.icon },
            // 模型沿用列表里的编号，保证和卡片是同一只；列表没有时才用详情的
            raw: { ...raw, ...latest, id: raw.id || latest.id, extra: { ...raw.extra, ...latest.extra } },
        };
    }

    private refreshHeader(entry: ElvesDetailEntry) {
        const { view, raw } = this.displayOf(entry);
        if (this.nameLabel) this.nameLabel.string = view.name;
        if (this.battleLabel) this.battleLabel.string = `战力：${this.calcPower(raw)}`;

        // 列表里的 level 是按星级算的，稀有度以接口的 rarityTier 为准
        const level = elvesLevelOf((raw.extra as any)?.rarityTier) ?? view.level;
        const rarity = elveRarityOf(level);
        const rarityStyle = this.rarityStyles.find(s => s.rarity === rarity);
        this.showIcon(this.qualitySprite, rarityStyle?.iconFrame, elveRarityImage(level));
        this.showIcon(this.attrSprite, this.attrStyles.find(s => s.attr === view.attr)?.iconFrame, elveAttrImage(view.attr));
        showSpriteImage(this.starSprite, elveStarImage(view.star ?? raw.star ?? 1, rarityStyle?.starColor ?? ElveStarColor.GOLD), true);

        if (this.avatarSprite) {
            if (view.icon) this.avatarSprite.spriteFrame = view.icon;
            else this.loadAvatar(entry);
        }

        void this.initElvesAnimation(raw);
    }

    /** 优先用编辑器里拖的图，没有时加载 path；path 为空则隐藏 */
    private showIcon(sprite: Sprite | null, frame: SpriteFrame | null | undefined, path: string) {
        showSpriteImage(sprite, frame ? '' : path);   // 传空串可以取消上一只精灵还没加载完的图
        if (!sprite || !frame) return;
        sprite.node.active = true;
        sprite.spriteFrame = frame;
    }

    private async initElvesAnimation(raw: ElvesCreateData) {
        if (!this.elvesNode) return;
        const key = `${raw.serverId ?? raw.uuid ?? ''}:${raw.id}`;
        if (key === this._animKey) return;
        this._animKey = key;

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

            // 加载期间可能已切换精灵
            if (!this.isValid || key !== this._animKey) {
                elvesNode.destroy();
                return;
            }

            // 添加到 ElvesNode 下
            this.elvesNode.addChild(elvesNode);
            elvesNode.setSiblingIndex(this.elvesNode.children.length - 1);

            const initResult = await elvesNode.getComponent(ElvesComponent).initCharacter({
                id: String(raw.id),
                serverId: raw.serverId,
                lv: raw.lv,
                uuid: raw.uuid,
                star: raw.star,
                direction: "left",
                characterScale: 1.3,
                extra: raw.extra,
            }, null);

            if (!this.isValid || key !== this._animKey) {
                if (elvesNode.isValid) elvesNode.destroy();
                return;
            }

            if (!initResult) {
                console.error("[ElvesDetailScene] initCharacter failed");
                elvesNode.destroy();
                this._animKey = '';
                return;
            }

            // 不能去掉：initCharacter 没传站位时会按战斗第 1 行第 1 列摆放，归零后才跟着编辑器里的 elvesNode 走
            elvesNode.setPosition(0, 0, 0);
            elvesNode.getChildByName("DrangoNode")?.setPosition(0, 0, 0);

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
            if (key === this._animKey) this._animKey = '';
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
        const { view, raw } = this.displayOf(entry);
        for (const comp of node.getComponents(Component) as (Component & ElfReceiver)[]) {
            if (typeof comp.setElf === 'function') {
                try {
                    comp.setElf({
                        id: view.id,
                        name: view.name,
                        level: raw.lv,
                        star: raw.star ?? 1,
                        view,
                        raw,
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
            if (!prefab) {
                console.error(`[ElvesDetail] 页签 ${index} 没有配置面板预制体`);
                return;
            }
            const node = instantiate(prefab);
            node.parent = this.contentRoot;
            this._nodes[index] = node;
            if (this.property) this.property.onUpgraded = (id, level) => this.onUpgraded(id, level);
            if (this.merge) this.merge.onMerged = result => this.onMerged(result);
            this.notifyPanel(node);   // 面板创建晚于切换精灵，补一次数据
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
            ToastManager.show('挖矿状态未知，请稍后重试');
            return;
        }
        SceneNavigatorManager.push('mine', this.current ? { elves: this.current.raw } : undefined);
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
    }
}