import { _decorator, Button, Component, EventTouch, find, instantiate, Label, Layout, Node, Prefab, resources, ScrollView, SpriteFrame, UITransform, Vec3, view, Widget } from 'cc';
import { getConfig, stockConfig } from '../../common/Config';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { util } from '../../common/util/Util';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';
import { FormationItemContent } from '../../resources/prefab-resource/battle-formation/FormationItemContent';
import { ElveData, ElveItem, ElveLevel } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import { EmptyTip } from '../../resources/prefab-resource/empty-tip/EmptyTip';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { attrFilterIndex, setupAttrFilters } from '../common/AttrFilters';
import FormationService from '../common/FormationService';
import type { SavedFormation } from '../common/FormationService';
import { ELVES_ATTR_NAME, elvesAttrOf, elvesStatusNameOf, elvesStatusOf } from '../elves/ElvesView';
import BagServiceNet, { BagAssetType, ElvesStatus } from '../../serviceNet/BagServiceNet';
import FormationContract from './FormationContract';
import type { FormationUnit } from './FormationContract';
const { ccclass, property } = _decorator;

/** 每行两个格子：formation-item-1/2 是第 1 行，3/4 第 2 行，5/6 第 3 行（与战斗站位 FightPosition 一致） */
const COLS = 2;
/** 手指移动超过这个距离才算拖动 */
const DRAG_DISTANCE = 12;
/** 松手时离格子中心多近算放进去 */
const DROP_DISTANCE = 120;

/** 占用中的状态（extra.action，与 BaseTeamElvesComponent 一致），0 为空闲 */
const ACTION_NAME: Record<number, string> = { 1: '挖矿', 2: '商店', 3: '战斗', 4: '挑战', 5: '驻守' };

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

/** 战力，算法与 ElvesDetailScene.calcPower 一致 */
function powerOf(raw: ElvesCreateData): number {
    const s: any = raw.extra || {};
    const n = (v: any) => Number(v) || 0;
    if (n(s.power) > 0) return Math.floor(n(s.power));
    return Math.floor(
        n(s.maxHp) * 0.1 + n(s.attack) + n(s.ap) + n(s.defence) + n(s.apdef) +
        n(s.speed) * 0.5 + n(s.pierce) + n(s.block) + n(s.critical) + n(s.dodeg)
    );
}

/**
 * 布阵页（挂在 BattleFormation 场景的 MainPage 或 Canvas 上，属性不拖也会按节点名查找）
 * - 点列表里的精灵：上阵到第一个空格子，再点一次下阵
 * - 点格子里的精灵：下阵
 * - 拖格子里的精灵到另一个格子：移动 / 互换
 * - 底部按五行筛选只影响列表显示，不影响已上阵的精灵
 * - 点"保存布阵"：先写入布阵合约（钱包签名），上链成功后再同步本地和服务端
 * 进页面时显示 14-2 已保存的阵容；链上阵容只用来判断要不要发交易，14-2 没有数据时才拿来显示
 */
@ccclass('BattleFormationScene')
export class BattleFormationScene extends Component {
    @property({ type: Node, tooltip: 'formation-wrap，子节点为 formation-item-1 ~ 6' })
    formationWrap: Node | null = null;

    @property({ type: ScrollView, tooltip: '精灵列表 PageBody' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: '保存布阵按钮 confirm-btn' })
    saveButton: Node | null = null;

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
    private chainKey: string | null = null;   // 链上当前阵容的标识，null 表示未知
    private saved: SavedFormation | null = null;   // 14-2 已保存的阵容，null 表示没查到
    private ready = false;
    private saving = false;

    private dragIndex = -1;
    private dragging = false;
    private dragOrigin = new Vec3();
    /** serverId → 状态（挖矿中/出战等，不含空闲），来自背包 15-1 接口 */
    private _statusMap = new Map<string, { code: ElvesStatus; name: string }>();

    protected onLoad() {
        const root = find('Canvas') ?? this.node;
        if (!this.formationWrap) this.formationWrap = this.findByName(root, 'formation-wrap');
        if (!this.scrollView) this.scrollView = this.findByName(root, 'PageBody')?.getComponent(ScrollView) ?? null;
        // 绑到没有 Button 的节点（如 footer）时收不到 CLICK，改用 confirm-btn
        if (!this.saveButton?.getComponent(Button)) {
            if (this.saveButton) console.warn(`[BattleFormation] saveButton 绑定的 ${this.saveButton.name} 没有 Button，改用 confirm-btn`);
            this.saveButton = this.findByName(root, 'confirm-btn');
        }
        if (!this.saveButton?.getComponent(Button)) console.error('[BattleFormation] 没有找到保存按钮 confirm-btn');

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
        this.saveButton?.on(Button.EventType.CLICK, this.onSaveClick, this);
        this.refreshSlots();
    }

    protected start() {
        void this.reload();
    }

    // ================= 数据 =================

    /** 拉取精灵列表和已保存的阵容 */
    public async reload() {
        this.ready = false;
        this.chainKey = null;
        this.saved = null;
        let chainUnits: FormationUnit[] = [];
        try {
            await LoadingManager.run(async () => {
                if (!this.elfPrefab) {
                    this.elfPrefab = await util.resource.loadResource('prefab-resource/elves/elves-item/ElveItem', Prefab);
                }
                if (!this.contentPrefab) {
                    this.contentPrefab = await util.resource.loadResource('prefab-resource/battle-formation/formation-item-content', Prefab);
                }
                // 阵容按 serverId 对应精灵，必须先有精灵列表
                const elvesOk = await ElvesServiceNet.queryElvesAll();
                let savedError = '';
                await Promise.all([
                    // 14-0：更新本地的可出战阵容，供战斗等页面使用
                    FormationService.queryFormation(),
                    FormationService.querySavedFormation()
                        .then(saved => { this.saved = saved; })
                        .catch(e => {
                            console.warn('[BattleFormation] 查询已保存布阵失败', e);
                            savedError = e instanceof Error ? e.message : String(e);
                        }),
                    FormationContract.getElvesFormation()
                        .then(({ units }) => {
                            chainUnits = units;
                            this.chainKey = this.unitsKey(units);
                        })
                        .catch(e => console.warn('[BattleFormation] 读取链上阵容失败', e)),
                    this.loadElvesStatusMap(),
                ]);
                console.log('获取布阵数据', this.saved)
                if (!this.isValid) return;   // 已离开页面，不再提示
                if (!elvesOk) ToastManager.show('精灵加载失败，显示的是本地数据');
                else if (savedError) ToastManager.show(`已保存的布阵加载失败：${savedError}`);
            }, '加载中');
        } catch (e) {
            console.error('[BattleFormation] 加载失败', e);
            if (this.isValid) ToastManager.show('加载失败，请重试');
            return;
        }
        if (!this.isValid) return;

        const units = this.unitsToShow(chainUnits);
        this.entries = getConfig().userData.elves.map(raw => this.toEntry(raw));
        this.restorePlaced(units);
        this.ready = true;
        this.refreshList();
        this.refreshSlots();
    }

    /** elves 和 elvesQueue 里同一只精灵的 uuid 不同，只能用 serverId 对应 */
    private keyOf(raw: ElvesCreateData): string {
        return raw.serverId ? String(raw.serverId) : `uuid_${raw.uuid}`;
    }

    /** 从背包 15-1 接口获取精灵状态（挖矿中/出战等），建立 serverId → 状态 映射 */
    private async loadElvesStatusMap() {
        this._statusMap.clear();
        try {
            const page = await BagServiceNet.queryPage(BagAssetType.Elves, 1, 100);
            for (const vo of page.list) {
                const status = elvesStatusOf(vo);
                if (status && status.code > 0) {
                    this._statusMap.set(String(vo.assetId), status);
                }
            }
        } catch (e) {
            console.warn('[BattleFormation] 加载精灵状态失败（不影响列表显示）:', e);
        }
    }

    private toEntry(raw: ElvesCreateData): FormationEntry {
        const extra = raw.extra as any;
        const action = Number(extra?.action) || 0;
        const key = this.keyOf(raw);
        // 优先用背包 15-1 接口的状态，其次 3-1 的 extra.status，最后用 extra.action
        const status = this._statusMap.get(key);
        const code = status?.code ?? (Number(extra?.status) || 0);
        const statusText = status?.name || elvesStatusNameOf(code) || (action !== 0 ? ACTION_NAME[action] ?? '占用' : '');
        // 「出战」就是已在阵容里，下阵后要能重新上阵；挖矿、出售等才算占用
        const busy = code > 0 ? code !== ElvesStatus.Battle : action !== 0;
        return {
            key,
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

    /** 要显示的阵容：14-2 → 查询失败时保留页面原有的 → 链上 → 本地 */
    private unitsToShow(chainUnits: FormationUnit[]): FormationUnit[] {
        // 14-2 查到了但没有阵容：可能刚在链上设置还没同步，链上也没有就是空阵容
        if (this.saved) return this.saved.elves.length ? this.saved.elves : chainUnits;
        const current = this.placedUnits();
        if (current.length) return current;
        if (chainUnits.length) return chainUnits;
        return getConfig().userData.elvesQueue.map(q => ({
            unitId: this.keyOf(q), row: Number(q.row), clo: Number(q.clo),
        }));
    }

    /** 页面格子上当前的阵容 */
    private placedUnits(): FormationUnit[] {
        const units: FormationUnit[] = [];
        this.placed.forEach((entry, i) => {
            if (entry) units.push({ unitId: entry.key, row: Math.floor(i / COLS) + 1, clo: i % COLS + 1 });
        });
        return units;
    }

    /** 阵容标识，用来判断和链上是否一致（与顺序无关） */
    private unitsKey(units: FormationUnit[]): string {
        return units.map(u => `${u.unitId}-${u.row}-${u.clo}`).sort().join(',');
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
        if (this.emptyTip) {
            const attrName = this.entries.length ? ELVES_ATTR_NAME[this.filterIndex - 1] : '';
            this.emptyTip.setMessage(attrName ? `暂无${attrName}属性的精灵` : '暂无精灵');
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
            this.refreshSelected();
            return;
        }
        const index = this.placed.indexOf(entry);
        if (index >= 0) {
            this.placed[index] = null;
        } else {
            const empty = this.placed.indexOf(null);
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
            const total = this.placed.reduce((sum, e) => sum + (e ? powerOf(e.raw) : 0), 0);
            this.powerLabel.string = `战力：${total}`;
        }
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
        if (this.dragIndex !== index) return;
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

    // ================= 保存 =================

    private async onSaveClick() {
        if (this.saving) return;
        if (!this.ready) {
            ToastManager.show('阵容还没加载完成，请稍后再试');
            return;
        }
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
        // 空阵容不会被 FormationService 识别，下次进入又会自动补满
        if (!queue.length) {
            ToastManager.show('请至少上阵一只精灵');
            return;
        }

        const units = this.placedUnits();
        const key = this.unitsKey(units);
        this.saving = true;
        try {
            const synced = await LoadingManager.run(async () => {
                // 和链上一致就不再发交易，例如上次已上链、只是服务器同步失败
                if (this.chainKey !== key) {
                    await FormationContract.setElvesFormation(units);
                    this.chainKey = key;
                }
                // 已经上链，本地和服务端都跟着更新
                getConfig().userData.elvesQueue = queue;
                stockConfig();
                return FormationService.saveFormation(this.savePayload());
            }, '保存中');
            ToastManager.show(synced ? '布阵已保存' : '布阵已上链，服务器同步失败，请再点一次保存');
        } catch (e) {
            // 页面上的选择保留，可以直接重试
            console.error('[BattleFormation] 保存失败', e);
            ToastManager.show(e instanceof Error ? e.message : '保存失败，请重试');
        } finally {
            this.saving = false;
        }
    }

    /** 14-1 会整体覆盖，这里只改精灵，英雄沿用 14-2 已保存的站位，避免把英雄阵容清掉 */
    private savePayload(): any {
        const payload = FormationService.buildFormationPayload();
        const heroes = this.saved?.heroes;
        if (!payload || !heroes) return payload;
        return {
            ...payload,
            heroIds: heroes.map(h => h.unitId),
            heroRows: heroes.map(h => h.row),
            heroClos: heroes.map(h => h.clo),
        };
    }

    // ================= 工具 =================

    private canEdit(): boolean {
        return this.ready && !this.saving;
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