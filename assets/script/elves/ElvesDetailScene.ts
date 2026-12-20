import { _decorator, Vec3, tween, Component, Node, Prefab, instantiate, Button, Label, Sprite, SpriteFrame, Widget, Tween, UITransform } from 'cc';
import { DetailTabs } from '../../resources/prefab-resource/elves/elves-detail/ElvesDetailTabs';
import { ElvesProperty } from '../../resources/prefab-resource/elves/elves-detail/ElvesProperty';
import { ElvesEquipment } from '../../resources/prefab-resource/elves/elves-detail/ElvesEquipment';
import { ElvesMerge } from '../../resources/prefab-resource/elves/elves-detail/ElvesMerge';
import { ElveAttrStyle, ElveData, ElveLevelStyle } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { util } from '../../common/util/Util';
import { SceneNavigator } from '../common/SceneNavigator';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
const { ccclass, property } = _decorator;

/** 页签下标，与 DetailTabs.tabs 的顺序一致 */
export enum DetailTab {
    Property = 0,
    Equipment = 1,
    Merge = 2,
}

/** 详情需要的一条精灵数据（ElvesScene 的 ElvesListEntry 结构兼容） */
export interface ElvesDetailEntry {
    view: ElveData;
    raw: ElvesCreateData;
}

/** 面板脚本可选实现：切换精灵时会被调用 */
interface ElfReceiver {
    setElf?(data: any): void;
}

/**
 * 精灵详情（ElvesDetail.prefab 根节点挂载）
 *
 * 两种用法：
 * 1. 预制体弹层（推荐）：ElvesScene 实例化 ElvesDetail.prefab 后调用 show(list, index)，close() 时隐藏节点。
 * 2. 独立场景：仍可放在 ElvesDetail.scene 中，start 时从 SceneNavigator.takeParams() 读 { elfData, elves }。
 *
 * 显示节点的 @property 都是可选的：没在编辑器里绑定时，按预制体里的默认路径自动查找。
 */
@ccclass('ElvesDetailScene')
export class ElvesDetailScene extends Component {
    // ---------------- 页签 / 面板 ----------------

    @property({ type: DetailTabs, tooltip: '页签组件 DetailTabs（不绑会在子节点里自动查找）' })
    detailTabs: DetailTabs | null = null;

    @property({ type: Node, tooltip: '面板容器：content' })
    contentRoot: Node | null = null;

    @property({ type: Prefab, tooltip: 'ElvesProperty.prefab' })
    elfPropertyPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: 'ElvesEquipment.prefab' })
    elfEquipmentPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: 'ElvesMerge.prefab' })
    elfMergePrefab: Prefab = null!;
    // ---------------- 按钮 ----------------

    @property({ type: Button, tooltip: '挑战按钮 BattleBtn' })
    challengeButton: Button | null = null;

    @property({ type: Button, tooltip: '挖矿按钮 MineBtn' })
    mineButton: Button | null = null;

    @property({ type: Button, tooltip: '上一个精灵 TheLast（不绑按 top/DisplayArea/TheLast 查找）' })
    prevButton: Button | null = null;

    @property({ type: Button, tooltip: '下一个精灵 TheNext（不绑按 top/DisplayArea/TheNext 查找）' })
    nextButton: Button | null = null;

    @property({ type: Button, tooltip: '关闭/返回按钮（弹层模式下关闭详情；节点名不要用 back-btn，避免被 BackBtnBinder 抢走）' })
    closeButton: Button | null = null;

    // ---------------- 显示 ----------------

    @property({ type: Label, tooltip: '名字 shuxing-name' })
    nameLabel: Label | null = null;

    @property({ type: Label, tooltip: '战力 BattleNum/Label' })
    battleLabel: Label | null = null;

    @property({ type: Sprite, tooltip: '品质图标 quality/Sprite（用等级映射表的 rarityFrame）' })
    qualitySprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '星星 start（用等级映射表的 starFrame）' })
    starSprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '属性图标 shuxing-icon' })
    attrSprite: Sprite | null = null;

    @property({ type: Sprite, tooltip: '精灵头像/立绘 Sprite（可选，加载 elves-resource/{id}/avatar）' })
    avatarSprite: Sprite | null = null;

    @property({ type: [ElveLevelStyle], tooltip: '等级映射表（可直接照抄 ElveItem 上的配置）' })
    levelStyles: ElveLevelStyle[] = [];

    @property({ type: [ElveAttrStyle], tooltip: '属性映射表（可直接照抄 ElveItem 上的配置）' })
    attrStyles: ElveAttrStyle[] = [];

    // ---------------- 进入动画 ----------------

    @property({ tooltip: '进入动画时长' })
    enterDuration = 0.35;

    @property({ tooltip: '进入动画右侧偏移量' })
    enterOffset = 20;

    private _originPosition: Vec3 | null = null;

    // ---------------- 回调 ----------------

    /** 关闭回调（弹层模式） */
    onClose: (() => void) | null = null;
    /** 当前精灵切换回调 */
    onElfChanged: ((entry: ElvesDetailEntry, index: number) => void) | null = null;

    /** 面板节点（下标对应 DetailTab），首次切到才创建 */
    private _nodes: (Node | null)[] = [null, null, null];
    private _list: ElvesDetailEntry[] = [];
    private _index = -1;
    /** true = 作为预制体弹层使用；false = 独立场景 */
    private _overlay = false;

    // ---------------- 对外取值 ----------------

    get current(): ElvesDetailEntry | null {
        return this._list[this._index] ?? null;
    }

    get currentIndex(): number {
        return this._index;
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

    // ---------------- 生命周期 ----------------

    /** 本组件是不是"多挂的"：祖先节点上已经有 ElvesDetailScene，则以祖先那个为准 */
    private _duplicate = false;

    protected onLoad() {
        for (let p = this.node.parent; p; p = p.parent) {
            if (p.getComponent(ElvesDetailScene)) {
                this._duplicate = true;
                console.warn(`[ElvesDetail] 节点 ${this.node.name} 上多挂了一个 ElvesDetailScene，已忽略。请在编辑器里删掉它，只保留 ElvesDetail 根节点上的那个`);
                this.enabled = false;
                return;
            }
        }

        this.autoBind();

        // 必须在 DetailTabs.start() 之前挂回调，否则会错过首次选中
        if (this.detailTabs) {
            this.detailTabs.onTabChanged = (index) => this.showPanel(index);
        } else {
            console.warn('[ElvesDetail] 没找到 DetailTabs');
        }

        this.challengeButton?.node.on(Button.EventType.CLICK, this.onChallenge, this);
        this.mineButton?.node.on(Button.EventType.CLICK, this.onMine, this);
        this.prevButton?.node.on(Button.EventType.CLICK, this.showPrev, this);
        this.nextButton?.node.on(Button.EventType.CLICK, this.showNext, this);
        this.closeButton?.node.on(Button.EventType.CLICK, this.close, this);
    }

    protected start() {
        if (this._duplicate) return;
        // 独立场景模式：没人调用 show() 时，从导航参数里取
        if (this._overlay || this._list.length > 0) return;
        const params = SceneNavigator.takeParams<{ elfData?: ElveData; elves?: ElvesCreateData; list?: ElvesDetailEntry[]; index?: number }>();
        if (params?.list?.length) {
            this.show(params.list, params.index ?? 0, false);
        } else if (params?.elves && params.elfData) {
            this.show([{ view: params.elfData, raw: params.elves }], 0, false);
        }
    }

    protected onDestroy() {
        if (this._duplicate) return;
        if (this.detailTabs) this.detailTabs.onTabChanged = null;
        this.challengeButton?.node?.off(Button.EventType.CLICK, this.onChallenge, this);
        this.mineButton?.node?.off(Button.EventType.CLICK, this.onMine, this);
        this.prevButton?.node?.off(Button.EventType.CLICK, this.showPrev, this);
        this.nextButton?.node?.off(Button.EventType.CLICK, this.showNext, this);
        this.closeButton?.node?.off(Button.EventType.CLICK, this.close, this);
        this._nodes = [null, null, null];
        this.onClose = null;
        this.onElfChanged = null;
    }

    /**
 * 详情面板从右侧滑入
 */
    private playEnterAnimation() {
        // 记录预制体原始位置
        if (!this._originPosition) {
            this._originPosition = this.node.position.clone();
        }

        const targetPos = this._originPosition.clone();

        // 获取父节点和自身宽度
        const parentUI = this.node.parent?.getComponent(UITransform);
        const nodeUI = this.node.getComponent(UITransform);

        const parentWidth = parentUI?.contentSize.width ?? 800;
        const nodeWidth = nodeUI?.contentSize.width ?? 0;

        // 确保面板从屏幕右侧外部进入
        const offset = parentWidth / 2 + nodeWidth / 2 + this.enterOffset;

        const startPos = new Vec3(
            targetPos.x + offset,
            targetPos.y,
            targetPos.z
        );

        // 停止之前可能正在执行的动画
        Tween.stopAllByTarget(this.node);

        // 设置初始位置
        this.node.setPosition(startPos);

        // 执行滑入动画
        tween(this.node)
            .to(
                this.enterDuration,
                { position: targetPos },
                { easing: 'quadOut' }
            )
            .start();
    }

    /**
 * 详情面板向右滑出
 */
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

        const endPos = new Vec3(
            targetPos.x + offset,
            targetPos.y,
            targetPos.z
        );

        Tween.stopAllByTarget(this.node);

        tween(this.node)
            .to(
                this.enterDuration,
                { position: endPos },
                { easing: 'quadIn' }
            )
            .call(() => {
                onComplete?.();
            })
            .start();
    }

    // ---------------- 对外接口 ----------------

    /**
     * 打开详情
     * @param list    可左右切换的精灵列表（一般传 ElvesScene 当前页签下的列表）
     * @param index   当前显示第几个
     * @param overlay 是否弹层模式（关闭时隐藏节点而不是返回场景），ElvesScene 调用时默认 true
     */
    show(list: ElvesDetailEntry[], index = 0, overlay = true) {
        this._overlay = overlay;
        this._list = list ?? [];
        this.node.active = true;

        // 播放从右向左进入动画
        this.playEnterAnimation();


        // 再次打开时回到默认页签
        if (this.detailTabs && this.detailTabs.currentIndex >= 0) {
            this.detailTabs.select(this.detailTabs.defaultIndex);
        }

        this.setIndex(index);
    }

    /** 列表数据更新（不重置页签），一般由 ElvesScene 在后台数据回来时调用 */
    updateList(list: ElvesDetailEntry[], index: number) {
        this._list = list ?? [];
        this.setIndex(index);
    }

    /** 只换当前精灵（不改列表） */
    setElf(entry: ElvesDetailEntry) {
        const i = this._list.indexOf(entry);
        if (i >= 0) {
            this.setIndex(i);
        } else {
            this._list = [entry];
            this.setIndex(0);
        }
    }

    showPrev() {
        if (this._index > 0) this.setIndex(this._index - 1);
    }

    showNext() {
        if (this._index < this._list.length - 1) this.setIndex(this._index + 1);
    }

    /** 代码切页签：this.switchTab(DetailTab.Merge) */
    switchTab(tab: DetailTab) {
        this.detailTabs?.select(tab);
    }

    /** 关闭：弹层模式隐藏节点，独立场景模式返回上一页 */
    /** 关闭详情 */
    close() {
        if (this._overlay) {
            // 播放向右退出动画
            this.playExitAnimation(() => {
                if (!this.isValid) return;

                this.node.active = false;

                // 恢复预制体初始位置，方便下次打开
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

    // ---------------- 内部 ----------------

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

    /** 头部：名字 / 战力 / 品质 / 星星 / 属性 / 头像 */
    private refreshHeader(entry: ElvesDetailEntry) {
        const { view, raw } = entry;

        if (this.nameLabel) this.nameLabel.string = view.name;
        if (this.battleLabel) this.battleLabel.string = `战力：${this.calcPower(raw)}`;

        const levelStyle = this.levelStyles.find(s => s.level === view.level);
        if (levelStyle) {
            if (this.qualitySprite && levelStyle.rarityFrame) this.qualitySprite.spriteFrame = levelStyle.rarityFrame;
            if (this.starSprite && levelStyle.starFrame) this.starSprite.spriteFrame = levelStyle.starFrame;
        }

        const attrStyle = this.attrStyles.find(s => s.attr === view.attr);
        if (attrStyle && this.attrSprite && attrStyle.iconFrame) this.attrSprite.spriteFrame = attrStyle.iconFrame;

        if (this.avatarSprite) {
            if (view.icon) this.avatarSprite.spriteFrame = view.icon;
            else this.loadAvatar(entry);
        }
    }

    private async loadAvatar(entry: ElvesDetailEntry) {
        let frame: SpriteFrame | null = null;
        try {
            frame = await util.resource.loadResource<SpriteFrame>(`elves-resource/${entry.raw.id}/avatar/spriteFrame`, SpriteFrame);
        } catch (e) { }
        // 加载期间切换了精灵就丢弃
        if (!frame || !this.isValid || this.current !== entry || !this.avatarSprite) return;
        entry.view.icon = frame;
        this.avatarSprite.spriteFrame = frame;
    }

    /** 战力：优先用服务端 power，没有就按属性估算（与 ElvesDetailCharacterComponent 的公式一致） */
    private calcPower(raw: ElvesCreateData): string {
        const s: any = raw.extra || {};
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

    /** 把当前精灵同步给已创建的面板（面板脚本实现 setElf 即可接收） */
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
                    });
                } catch (e) {
                    console.warn('[ElvesDetail] 面板 setElf 出错', comp.constructor?.name, e);
                }
            }
        }
    }

    private getPrefab(index: number): Prefab | null {
        switch (index) {
            case DetailTab.Property: return this.elfPropertyPrefab;
            case DetailTab.Equipment: return this.elfEquipmentPrefab;
            case DetailTab.Merge: return this.elfMergePrefab;
        }
        return null;
    }

    /** 显示指定面板（首次才实例化），隐藏其余面板 */
    private showPanel(index: number) {
        if (!this.contentRoot) {
            console.warn('[ElvesDetail] contentRoot 未绑定（content）');
            return;
        }

        if (!this._nodes[index]) {
            const prefab = this.getPrefab(index);
            if (!prefab) {
                console.warn(`[ElvesDetail] 第 ${index} 个页签的面板预制体没配置（elfPropertyPrefab / elfEquipmentPrefab / elfMergePrefab）`);
                return;
            }
            const node = instantiate(prefab);
            node.parent = this.contentRoot;
            this._nodes[index] = node;
            this.notifyPanel(node);
        }

        this._nodes.forEach((n, i) => {
            if (n && n.isValid) n.active = i === index;
        });
    }

    private onChallenge() {
        SceneNavigatorManager.push('Challenge', this.current ? { elves: this.current.raw } : undefined);
    }

    private onMine() {
        SceneNavigatorManager.push('Mining', this.current ? { elves: this.current.raw } : undefined);
    }

    /** 编辑器没绑的节点，按节点名在 ElvesDetail 下递归查找（预制体层级调整了也不影响） */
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
