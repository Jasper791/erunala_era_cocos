import { _decorator, BlockInputEvents, Button, Component, EventTouch, instantiate, Label, Layout, Node, Prefab, resources, ScrollView, SpriteFrame, UITransform, Vec3, view, Widget } from 'cc';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { util } from '../../common/util/Util';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';
import { FormationItemContent } from '../../resources/prefab-resource/battle-formation/FormationItemContent';
import { ElveData, ElveItem, ElveLevel } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import { EmptyTip } from '../../resources/prefab-resource/empty-tip/EmptyTip';
import { setFooterButton } from '../mining/components/FooterButton';
import { FightType } from '../../resources/prefab-resource/level/fight/FightType';
import { MainPageFooter } from '../../resources/prefab-resource/main-page-footer/MainPageFooter';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { PageSlideAnim } from '../common/PageSlideAnim';
import { attrFilterIndex, setupAttrFilters } from '../common/AttrFilters';
import { ELVES_ATTR_NAME, elvesAttrOf } from '../elves/ElvesView';
import type { FormationUnit } from './FormationContract';
import { elfKeyOf, elfPowerOf } from './FormationLogic';
import type { FormationElf, FormationLogic, FormationState } from './FormationLogic';
import { PveFormationLogic } from './PveFormationLogic';
import { PvpFormationLogic } from './PvpFormationLogic';
const { ccclass, property } = _decorator;

const PREFAB_PATH = 'prefab-resource/battle-formation/battle-formation';

/** 每行两个格子：formation-item-1/2 是第 1 行，3/4 第 2 行，5/6 第 3 行（与战斗站位 FightPosition 一致） */
const COLS = 2;
/** 手指移动超过这个距离才算拖动 */
const DRAG_DISTANCE = 12;
/** 松手时离格子中心多近算放进去 */
const DROP_DISTANCE = 120;

const iconCache = new Map<string, SpriteFrame>();

interface FormationEntry {
    key: string;
    raw: ElvesCreateData;
    view: ElveData;
    busy: boolean;      // 占用中，不能上阵
}

/** 列表卡片 */
interface ListCard {
    item: ElveItem;
    entry: FormationEntry | null;
}

/** 星级 → 卡片等级（与 ElvesScene 保持一致） */
function starToElveLevel(star: number): ElveLevel {
    if (star >= 10) return ElveLevel.SS;
    if (star >= 8) return ElveLevel.S_PLUS;
    if (star >= 5) return ElveLevel.S;
    if (star >= 3) return ElveLevel.A;
    return ElveLevel.B;
}

/**
 * 布阵页，挂在 battle-formation 预制体根节点。这里只管界面：
 * - 点列表里的精灵：上阵到第一个空格子，再点一次下阵
 * - 点格子里的精灵：下阵
 * - 拖格子里的精灵到另一个格子：移动 / 互换
 * - 底部按五行筛选只影响列表显示，不影响已上阵的精灵
 * 可以放在 BattleFormation 场景里，也可以用 BattleFormationScene.open() 叠在别的页面上。
 * 加载、保存、报名的业务逻辑按「布阵类型」分开：PveFormationLogic、PvpFormationLogic。
 * PVP 只能从已有布阵里选精灵，不能换位置，见 FormationLogic 的 fixedPosition、readonlyText
 */
@ccclass('BattleFormationScene')
export class BattleFormationScene extends Component {
    @property({ type: FightType, tooltip: '布阵类型，默认 PVE；用 open() 打开时以传入的逻辑为准' })
    formationType: FightType = FightType.PVE;

    @property({ type: Node, tooltip: 'formation-wrap，子节点为 formation-item-1 ~ 6' })
    formationWrap: Node | null = null;

    @property({ type: ScrollView, tooltip: '精灵列表 PageBody' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: '底部唯一的按钮 confirm-btn，文字和点击动作由脚本按场景切换' })
    saveButton: Node | null = null;

    @property({ type: MainPageFooter, tooltip: '底部栏 Footer/footer，叠在别的页面上时点返回关闭自己；不拖会自动查找' })
    footer: MainPageFooter | null = null;

    @property({ type: EmptyTip, tooltip: '没有精灵时的空提示 EmptyTip' })
    emptyTip: EmptyTip | null = null;

    @property({ type: CategoryFilters, tooltip: '五行筛选 category-filters' })
    categoryFilters: CategoryFilters | null = null;

    @property({ type: Label, tooltip: '可选：总战力文字' })
    powerLabel: Label | null = null;

    @property({ type: Prefab, tooltip: '精灵卡片 ElveItem.prefab，不填自动加载' })
    elfPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '格子内容 formation-item-content.prefab，不填自动加载' })
    contentPrefab: Prefab | null = null;

    private filterIndex = 0;          // 0 = 全部，1~5 = 金木水火土
    private entries: FormationEntry[] = [];
    private slots: Node[] = [];
    private contents: (FormationItemContent | null)[] = [];
    private placed: (FormationEntry | null)[] = [];   // 下标即格子，保存前只改这里
    private cards: ListCard[] = [];
    private defaultIcon: SpriteFrame | null = null;
    /** 固定站位时，每只精灵原来的格子 */
    private homes = new Map<FormationEntry, number>();
    private emptyText = '暂无精灵';
    private logic: FormationLogic | null = null;
    private anim: PageSlideAnim | null = null;
    private closing = false;
    private ready = false;
    private saving = false;       // 保存或报名中

    private dragIndex = -1;
    private dragging = false;
    private dragOrigin = new Vec3();

    /** 叠在 parent 上从右边滑入，点返回时滑出并销毁。bound 为编辑器里绑定好的预制体，不传则自动加载 */
    static async open(parent: Node, logic: FormationLogic, bound?: Prefab | null): Promise<BattleFormationScene> {
        const prefab = bound ?? await LoadingManager.run(() => util.resource.loadResource<Prefab>(PREFAB_PATH, Prefab), '加载中');
        if (!prefab) throw new Error('布阵页加载失败');
        const node = instantiate(prefab);
        const page = node.getComponent(BattleFormationScene);
        if (!page || !parent.isValid) {
            node.destroy();
            throw new Error('布阵页打开失败');
        }
        page.logic = logic;
        parent.addChild(node);
        page.showAsOverlay();
        return page;
    }

    private showAsOverlay() {
        if (!this.getComponent(BlockInputEvents)) this.addComponent(BlockInputEvents);   // 挡住下面的页面
        this.footer ??= this.getComponentInChildren(MainPageFooter);
        if (this.footer) {
            this.footer.onBack = () => {
                if (this.saving) ToastManager.show('正在处理，请稍候');
                else this.close();
            };
        }
        this.anim = new PageSlideAnim(this.node);
        this.anim.open();
    }

    /** 关闭用 open() 打开的页面 */
    close() {
        if (this.closing || !this.isValid || !this.anim) return;
        this.closing = true;
        this.anim.close(() => this.node.destroy());
    }

    protected onLoad() {
        this.logic ??= this.formationType === FightType.PVP ? new PvpFormationLogic() : new PveFormationLogic();

        // 只在自己下面找，叠在别的页面上时不会找错节点
        const root = this.node;
        if (!this.formationWrap) this.formationWrap = this.findByName(root, 'formation-wrap');
        if (!this.scrollView) this.scrollView = this.findByName(root, 'PageBody')?.getComponent(ScrollView) ?? null;
        // 绑到没有 Button 的节点（如 footer）时收不到 CLICK，改用 confirm-btn
        if (!this.saveButton?.getComponent(Button)) {
            if (this.saveButton) console.warn(`[BattleFormation] saveButton 绑定的 ${this.saveButton.name} 没有 Button，改用 confirm-btn`);
            this.saveButton = this.findByName(root, 'confirm-btn');
        }
        if (!this.saveButton?.getComponent(Button)) console.error('[BattleFormation] 没有找到底部按钮 confirm-btn');


        if (!this.emptyTip) this.emptyTip = this.findByName(root, 'EmptyTip')?.getComponent(EmptyTip) ?? null;
        if (this.emptyTip) {
            this.emptyTip.setMessage('暂无精灵');
            this.emptyTip.node.active = false;   // 加载完再决定显不显示
        }

        if (!this.categoryFilters) {
            this.categoryFilters = this.findByName(root, 'category-filters')?.getComponent(CategoryFilters) ?? null;
        }
        this.initFilters();

        for (let i = 1; ; i++) {
            const slot = this.formationWrap?.getChildByName(`formation-item-${i}`);
            if (!slot) break;
            this.slots.push(slot);
        }
        if (!this.slots.length) console.error('[BattleFormation] 没有找到 formation-wrap/formation-item-*');
        if (!this.scrollView?.content) console.error('[BattleFormation] 没有找到精灵列表 PageBody');

        this.slots.forEach((slot, i) => {
            this.contents.push(null);
            this.placed.push(null);
            slot.on(Node.EventType.TOUCH_START, () => this.onSlotStart(i), this);
            slot.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => this.onSlotMove(i, e), this);
            slot.on(Node.EventType.TOUCH_END, (e: EventTouch) => this.onSlotEnd(i, e, true), this);
            // 手指在格子外松开时触发的是 CANCEL
            slot.on(Node.EventType.TOUCH_CANCEL, (e: EventTouch) => this.onSlotEnd(i, e, false), this);
        });
        this.saveButton?.on(Button.EventType.CLICK, this.onButtonClick, this);
        this.refreshSlots();
    }

    protected start() {
        void this.reload();
    }

    /**
     * 底部只有一个按钮，文字按场景切换：PVE 保存布阵，PVP 发布布阵 / 报名并开战。
     * 没有上阵的精灵、或者还没加载完时置灰；只读页会显示被占用的精灵，这些不算。
     */
    private refreshButton() {
        const button = this.saveButton?.getComponent(Button);
        const { save, signUp, submitText, readonlyText } = this.logic!;
        if (!button) return;
        button.node.active = !!save || !!signUp;
        const enabled = this.ready && this.placed.some(entry => entry && !(readonlyText && entry.busy));
        setFooterButton(button, enabled, save ? '保存布阵' : submitText ?? '报名并开战');
    }

    // ================= 数据 =================

    /** 拉取精灵列表和已保存的阵容 */
    public async reload() {
        this.ready = false;
        let state: FormationState;
        try {
            state = await LoadingManager.run(async () => {
                if (!this.elfPrefab) {
                    this.elfPrefab = await util.resource.loadResource('prefab-resource/elves/elves-item/ElveItem', Prefab);
                }
                if (!this.contentPrefab) {
                    this.contentPrefab = await util.resource.loadResource('prefab-resource/battle-formation/formation-item-content', Prefab);
                }
                return this.logic!.load(this.placedUnits());
            }, '加载中');
        } catch (e) {
            console.error('[BattleFormation] 加载失败', e);
            if (this.isValid) ToastManager.show(`加载失败：${e instanceof Error ? e.message : '请重试'}`);
            return;
        }
        if (!this.isValid) return;   // 已离开页面，不再提示
        if (state.warning) ToastManager.show(state.warning);

        this.emptyText = state.emptyText ?? '暂无精灵';
        this.entries = state.elves.map(elf => this.toEntry(elf));
        this.restorePlaced(state.units);
        this.ready = true;
        this.refreshList();
        this.refreshSlots();
    }

    private toEntry({ raw, busy, statusText }: FormationElf): FormationEntry {
        const extra = raw.extra as any;
        return {
            key: elfKeyOf(raw),
            raw,
            busy,
            view: {
                id: raw.serverId ?? raw.id,
                name: extra?.name || ElvesEnum[raw.id]?.name || '精灵',
                level: starToElveLevel(raw.star || 1),
                attr: elvesAttrOf(extra?.attr),
                num: raw.lv,
                star: raw.star,
                statusText,
                sex: extra?.sex ?? 0,
                isShiny: extra?.isShiny === 1,
                isFirstEdition: extra?.isFirstEdition === 1,
                generation: extra?.generation ?? null,
                checkable: true,
            },
        };
    }

    /** 页面格子上当前的阵容 */
    private placedUnits(): FormationUnit[] {
        const units: FormationUnit[] = [];
        this.placed.forEach((entry, i) => {
            if (entry) units.push({ unitId: entry.key, row: Math.floor(i / COLS) + 1, clo: i % COLS + 1 });
        });
        return units;
    }

    /** 阵容 → 格子。旧阵容可能有第 3 列或位置重复，这些补到空格子里 */
    private restorePlaced(units: FormationUnit[]) {
        this.placed = this.slots.map(() => null);
        const rest: FormationEntry[] = [];
        for (const { unitId, row, clo } of units) {
            const entry = this.entries.find(e => e.key === unitId);
            if (!entry || this.placed.includes(entry) || rest.includes(entry)) continue;
            const index = row >= 1 && clo >= 1 && clo <= COLS ? (row - 1) * COLS + clo - 1 : -1;
            if (index >= 0 && index < this.placed.length && !this.placed[index]) this.placed[index] = entry;
            else rest.push(entry);
        }
        for (const entry of rest) {
            const empty = this.placed.indexOf(null);
            if (empty < 0) break;
            this.placed[empty] = entry;
        }
        if (!this.logic?.fixedPosition) return;
        this.homes.clear();
        this.placed.forEach((entry, i) => {
            if (!entry) return;
            this.homes.set(entry, i);
            // 占用中的不能出战；只读时要显示完整布阵，所以保留
            if (entry.busy && !this.logic!.readonlyText) this.placed[i] = null;
        });
    }

    // ================= 列表 =================

    private initFilters() {
        const filters = this.categoryFilters;
        if (!filters) return;
        filters.events.on(CategoryFilters.EVENT_CHANGE, this.onFilterChange, this);

        // 场景里按 1280 高摆放，长屏上要跟着底部走，否则会飘到列表中间
        const node = filters.node;
        const height = node.getComponent(UITransform)!.height;
        let widget = node.getComponent(Widget);
        if (!widget) {
            const bottom = view.getDesignResolutionSize().height / 2 + node.position.y - height / 2;
            widget = node.addComponent(Widget);
            widget.isAlignBottom = true;
            widget.bottom = bottom;
        }
        // 筛选条盖在列表上，列表底部留出空间，最后一排才能滑到它上面
        const layout = this.scrollView?.content?.getComponent(Layout);
        const listBottom = this.scrollView?.getComponent(Widget)?.bottom ?? 0;
        if (layout) layout.paddingBottom = Math.max(layout.paddingBottom, widget.bottom + height - listBottom + 20);

        void setupAttrFilters(filters);
    }

    private onFilterChange(index: number) {
        this.filterIndex = index;
        // 还没加载完时只记下选择，加载完会按它显示
        if (this.ready) this.refreshList();
    }

    private refreshList() {
        const entries = this.entries.filter(e => this.filterIndex === 0 || attrFilterIndex(e.view.attr) === this.filterIndex);
        console.log(`[BattleFormation] 列表显示 ${entries.length} / ${this.entries.length} 只，五行筛选：${ELVES_ATTR_NAME[this.filterIndex - 1] ?? '全部'}`);
        if (this.emptyTip) {
            const attrName = this.entries.length ? ELVES_ATTR_NAME[this.filterIndex - 1] : '';
            this.emptyTip.setMessage(attrName ? `暂无${attrName}属性的精灵` : this.emptyText);
            this.emptyTip.node.active = entries.length === 0;
        }
        const content = this.scrollView?.content;
        if (!content || !this.elfPrefab) return;
        entries.forEach((entry, i) => {
            const card = this.cards[i] ?? this.createCard(content);
            card.entry = entry;
            card.item.node.active = true;
            this.renderCard(card, entry);
        });
        for (let i = entries.length; i < this.cards.length; i++) {
            this.cards[i].entry = null;
            this.cards[i].item.node.active = false;
        }
        this.refreshSelected();
        content.getComponent(Layout)?.updateLayout();
        this.scrollView!.scrollToTop(0);
    }

    private createCard(content: Node): ListCard {
        const node = instantiate(this.elfPrefab!);
        node.parent = content;
        const item = node.getComponent(ElveItem)!;
        if (!this.defaultIcon) this.defaultIcon = item.petIcon?.spriteFrame ?? null;
        const card: ListCard = { item, entry: null };
        this.cards.push(card);
        return card;
    }

    private renderCard(card: ListCard, entry: FormationEntry) {
        const { item } = card;
        const { view } = entry;
        view.icon = iconCache.get(entry.raw.id);
        // 复用卡片时先还原默认头像，防止显示上一个精灵的头像
        if (!view.icon && item.petIcon) item.petIcon.spriteFrame = this.defaultIcon;
        item.init(view, () => this.onCardClick(entry));
        if (view.icon) return;
        this.loadIcon(entry, frame => {
            if (item.isValid && card.entry === entry && item.petIcon) item.petIcon.spriteFrame = frame;
        });
    }

    private loadIcon(entry: FormationEntry, done: (frame: SpriteFrame) => void) {
        const id = entry.raw.id;
        resources.load(`elves-resource/${id}/avatar/spriteFrame`, SpriteFrame, (err, frame) => {
            if (err || !frame) return;
            iconCache.set(id, frame);
            entry.view.icon = frame;
            if (this.isValid) done(frame);
        });
    }

    private refreshSelected() {
        for (const { item, entry } of this.cards) {
            if (!entry) continue;
            const selected = this.placed.includes(entry);
            // 已在阵上的即使被占用也要能点，否则没法下阵
            item.setDisabled(entry.busy && !selected);
            item.setChecked(selected);
        }
    }

    private onCardClick(entry: FormationEntry) {
        // 点击后卡片会先自己切换勾选，没能上阵时要按实际阵容还原
        if (!this.canEdit()) {
            if (this.ready && this.logic?.readonlyText) ToastManager.show(this.logic.readonlyText);
            this.refreshSelected();
            return;
        }
        const index = this.placed.indexOf(entry);
        if (index >= 0) {
            this.placed[index] = null;
        } else {
            const empty = this.homes.get(entry) ?? this.placed.indexOf(null);
            if (empty < 0) {
                ToastManager.show(`最多上阵 ${this.slots.length} 只精灵`);
                this.refreshSelected();
                return;
            }
            this.placed[empty] = entry;
        }
        this.refreshSlots();
        this.refreshSelected();
    }

    // ================= 格子 =================

    private refreshSlots() {
        this.slots.forEach((slot, i) => {
            const entry = this.placed[i];
            const shadow = slot.getChildByName('Formation-shadow');
            if (shadow) shadow.active = !!entry;

            let content = this.contents[i];
            if (!entry) {
                if (content) content.node.active = false;
                return;
            }
            if (!content) {
                content = this.createContent(slot);
                if (!content) return;
                this.contents[i] = content;
            }
            content.node.active = true;
            content.init({
                elveId: String(entry.raw.id),
                attr: entry.view.attr,
                power: entry.view.num,   // 与列表卡片右上角的数值一致
            }, i);
        });

        if (this.powerLabel) {
            const total = this.placed.reduce((sum, e) => sum + (e ? elfPowerOf(e.raw) : 0), 0);
            this.powerLabel.string = `战力：${total}`;
        }
        this.refreshButton();
    }

    private createContent(slot: Node): FormationItemContent | null {
        if (!this.contentPrefab) return null;
        const node = instantiate(this.contentPrefab);
        const content = node.getComponent(FormationItemContent) ?? node.addComponent(FormationItemContent);
        node.parent = slot.getChildByName('formation-item-wrap') ?? slot;
        node.setPosition(0, 0, 0);
        return content;
    }

    private onSlotStart(index: number) {
        // 多指时只认第一根
        if (this.dragIndex >= 0 || !this.placed[index] || !this.canEdit()) return;
        const node = this.contents[index]?.node;
        if (!node) return;
        this.dragIndex = index;
        this.dragging = false;
        this.dragOrigin.set(node.worldPosition);
    }

    private onSlotMove(index: number, e: EventTouch) {
        if (this.dragIndex !== index || this.logic?.fixedPosition) return;
        const from = e.getUIStartLocation(), to = e.getUILocation();
        const dx = to.x - from.x, dy = to.y - from.y;
        if (!this.dragging) {
            if (Math.hypot(dx, dy) < DRAG_DISTANCE) return;
            this.dragging = true;
            // 拖动时显示在其他格子上面
            this.slots[index].setSiblingIndex(this.formationWrap!.children.length - 1);
        }
        this.contents[index]!.node.setWorldPosition(this.dragOrigin.x + dx, this.dragOrigin.y + dy, this.dragOrigin.z);
    }

    private onSlotEnd(index: number, e: EventTouch, inside: boolean) {
        if (this.dragIndex !== index) return;
        const dragged = this.dragging;
        this.dragIndex = -1;
        this.dragging = false;

        if (dragged) {
            this.contents[index]!.node.setPosition(0, 0, 0);
            // 恢复格子的前后顺序
            this.slots.forEach(slot => slot.setSiblingIndex(this.formationWrap!.children.length - 1));
            const target = this.slotAt(e);
            if (target < 0 || target === index) return;
            [this.placed[index], this.placed[target]] = [this.placed[target], this.placed[index]];
        } else {
            if (!inside) return;
            this.placed[index] = null;
        }
        this.refreshSlots();
        this.refreshSelected();
    }

    /** 离松手位置最近的格子，太远返回 -1 */
    private slotAt(e: EventTouch): number {
        const p = e.getUILocation();
        let best = -1, min = DROP_DISTANCE;
        this.slots.forEach((slot, i) => {
            const w = slot.worldPosition;
            const d = Math.hypot(w.x - p.x, w.y - p.y);
            if (d < min) { min = d; best = i; }
        });
        return best;
    }

    // ================= 保存 / 报名 =================

    private onButtonClick() {
        const logic = this.logic!;
        if (logic.save) void this.submit(units => LoadingManager.run(() => logic.save!(units, this.placedQueue()), '保存中'));
        else if (logic.signUp) void this.submit(units => logic.signUp!(units, this.placedQueue()));
    }

    /** 检查阵容后执行，期间不能改阵容；失败时页面上的选择保留，可以直接重试 */
    private async submit(action: (units: FormationUnit[]) => Promise<string>) {
        if (this.saving) return;
        if (!this.ready) {
            ToastManager.show('阵容还没加载完成，请稍后再试');
            return;
        }
        // 空阵容不会被 FormationService 识别，下次进入又会自动补满
        const units = this.placedUnits();
        if (!units.length) {
            ToastManager.show('请至少上阵一只精灵');
            return;
        }
        this.saving = true;
        try {
            const text = await action(units);
            if (text) ToastManager.show(text);
        } catch (e) {
            console.error('[BattleFormation] 操作失败', e);
            ToastManager.show(e instanceof Error ? e.message : '操作失败，请重试');
        } finally {
            this.saving = false;
        }
    }

    /** 当前阵容的完整精灵数据，带站位 */
    private placedQueue(): ElvesCreateData[] {
        const queue: ElvesCreateData[] = [];
        this.placed.forEach((entry, i) => {
            if (!entry) return;
            queue.push({
                ...entry.raw,
                direction: 'left',
                row: Math.floor(i / COLS) + 1,
                clo: i % COLS + 1,
            });
        });
        return queue;
    }

    // ================= 工具 =================

    private canEdit(): boolean {
        return this.ready && !this.saving && !this.logic?.readonlyText;
    }

    private findByName(root: Node, name: string): Node | null {
        if (root.name === name) return root;
        for (const child of root.children) {
            const found = this.findByName(child, name);
            if (found) return found;
        }
        return null;
    }
}