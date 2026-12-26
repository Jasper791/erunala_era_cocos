import { _decorator, Component, Node, Label, Prefab, instantiate, Button } from 'cc';
import { cachedElvesIcon, elvesStarOf, elvesStatusOf, loadElvesIcon, toElvesRaw, toElvesView } from '../../../../script/elves/ElvesView';
import type { ElvesCreateData } from '../../../../common/game/elves/ElvesCreateData';
import { util } from '../../../../common/util/Util';
import { ToastManager } from '../../toast/ToastManager';
import type { BagAsset } from '../../../../serviceNet/BagServiceNet';
import ElvesServiceNet, { ElvesUseScene } from '../../../../serviceNet/ElvesServiceNet';
import { LoadingManager } from '../../loading/LoadingManager';
import { ListPopupManager } from '../../popup-summary/list-pupop/ListPopupManager';
import type { ElveData } from '../elves-item/ElveItem';
import ElvesContract, { isElvesBurned } from '../../../../script/elves/ElvesContract';
import type { MergeResult } from '../../../../script/elves/ElvesContract';
import { EquipmentItem, EquipmentData } from '../../equipment/EquipmentItem';
const { ccclass, property } = _decorator;

const ELF_ITEM_PREFAB_PATH = 'prefab-resource/elves/elves-item/ElveItem';
const PAGE_SIZE = 40;

/** 两个槽位：A 在上，B 在下 */
interface Slot {
    addBtn: Node;
    holder: Node;
    elf: BagAsset | null;
    item: EquipmentItem | null;
}

/**
 * 精灵详情「融合」面板。节点全部在编辑器里挂载。
 * 上槽默认放当前精灵（空闲时），下槽选择另一只
 */
@ccclass('ElvesMerge')
export class ElvesMerge extends Component {
    @property({ type: Node, tooltip: '上槽 "+" 按钮' })
    addBtnA: Node = null!;

    @property({ type: Node, tooltip: '上槽精灵容器（选中后精灵显示在这里）' })
    holderA: Node = null!;

    @property({ type: Node, tooltip: '下槽 "+" 按钮' })
    addBtnB: Node = null!;

    @property({ type: Node, tooltip: '下槽精灵容器' })
    holderB: Node = null!;

    @property({ type: Node, tooltip: '融合按钮' })
    mergeBtn: Node = null!;

    @property({ type: Prefab, tooltip: '槽位里显示精灵用的 EquipmentItem 预制体' })
    slotItemPrefab: Prefab = null!;

    @property({ type: Label, displayName: '力量-当前', tooltip: 'rows/Row-1/ExpImg/CurVal' })
    curPower: Label | null = null;

    @property({ type: Label, displayName: '力量-融合后', tooltip: 'rows/Row-1/NextVal' })
    nextPower: Label | null = null;

    @property({ type: Label, displayName: '血量-当前', tooltip: 'rows/Row-2/AdImg/CurVal' })
    curHp: Label | null = null;

    @property({ type: Label, displayName: '血量-融合后', tooltip: 'rows/Row-2/NextVal' })
    nextHp: Label | null = null;

    @property({ type: Label, displayName: '速度-当前', tooltip: 'rows/Row-3/ApImg/CurVal' })
    curSpeed: Label | null = null;

    @property({ type: Label, displayName: '速度-融合后', tooltip: 'rows/Row-3/NextVal' })
    nextSpeed: Label | null = null;

    @property({ type: Label, displayName: '攻击-当前', tooltip: 'rows/Row-4/ApImg/CurVal' })
    curAttack: Label | null = null;

    @property({ type: Label, displayName: '攻击-融合后', tooltip: 'rows/Row-4/NextVal' })
    nextAttack: Label | null = null;

    @property({ type: Label, displayName: '防御-当前', tooltip: 'rows/Row-5/ApImg/CurVal' })
    curDefence: Label | null = null;

    @property({ type: Label, displayName: '防御-融合后', tooltip: 'rows/Row-5/NextVal' })
    nextDefence: Label | null = null;

    private _slots: Slot[] = [];
    private _candidates = new Map<string, BagAsset>();   // 弹窗里已加载的候选
    private _opening = false;
    private _currentId = '';                             // 详情页当前精灵的编号
    private _current: BagAsset | null = null;            // 详情页当前的精灵，15-2 返回后才有

    /** 融合成功后回调，由 ElvesDetailScene 设置 */
    onMerged: ((result: MergeResult) => void) | null = null;

    protected onLoad() {
        this._slots = [
            { addBtn: this.addBtnA, holder: this.holderA, elf: null, item: null },
            { addBtn: this.addBtnB, holder: this.holderB, elf: null, item: null },
        ];
        this._slots.forEach((s, i) => s.addBtn?.on(Node.EventType.TOUCH_END, () => this.openPicker(i), this));
        this.mergeBtn?.on(Node.EventType.TOUCH_END, this.onMerge, this);
        this.fillCurrent();
        this.refreshAll();
    }

    /** 由 ElvesDetailScene 在切换精灵、详情返回时调用；换了精灵才清空槽位，刷新数据时保留已选的 */
    setElf(data: { raw?: ElvesCreateData; asset?: BagAsset }) {
        const id = String(data.raw?.serverId ?? '');
        if (id !== this._currentId) {
            this._currentId = id;
            this._current = null;
            this._slots.forEach(s => { s.elf = null; });
        }
        if (!this._current && data.asset) {
            this._current = data.asset;
            this.fillCurrent();
        }
        if (this._slots.length) this.refreshAll();   // 还没 onLoad 时由 onLoad 刷新
    }

    /** 上槽空着时放当前精灵；占用中的不能融合，留空由玩家选择 */
    private fillCurrent() {
        const [slot, other] = this._slots;
        const vo = this._current;
        if (!slot || !vo || slot.elf || other.elf?.assetId === vo.assetId || elvesStatusOf(vo)) return;
        slot.elf = vo;
        if (cachedElvesIcon(vo)) return;
        void loadElvesIcon(vo).then(frame => {
            if (frame && this.isValid && slot.elf === vo) this.refreshSlot(slot, 0);
        });
    }

    // ---------------- 选择精灵弹窗 ----------------

    /** 每次打开都重新查 3-5，占用中的精灵由服务端排除，不用背包缓存 */
    private async openPicker(slotIndex: number) {
        if (this._opening) return;
        this._opening = true;
        this._candidates.clear();
        try {
            let page = 0;
            let hasMore = true;
            // 另一个槽已选的要排除，排除后为空时接着查下一页，避免弹窗误以为没有更多
            const next = async (): Promise<ElveData[]> => {
                while (hasMore) {
                    const result = await ElvesServiceNet.queryElvesByScene(ElvesUseScene.Merge, page + 1, PAGE_SIZE);
                    page = result.current;
                    hasMore = result.list.length > 0 && result.current * result.size < result.total;
                    const items = await this.addCandidates(result.list, this._slots[1 - slotIndex].elf);
                    if (items.length) return items;
                }
                return [];
            };
            const first = await LoadingManager.run(next, '加载中');
            if (!this.isValid || !this.node.activeInHierarchy) return;
            await ListPopupManager.show<ElveData>({
                title: '选择精灵',
                emptyText: '暂无可融合的精灵',
                itemPrefabPath: ELF_ITEM_PREFAB_PATH,
                items: first,
                layout: 'grid',
                gridColumns: 4,
                gridGap: 20,
                onLoadMore: async () => {
                    try {
                        return await next();
                    } catch (e) {
                        this.showError(e);
                        return [];
                    }
                },
                onItemClick: data => this.onPick(slotIndex, String(data.id)),
            });
        } catch (e) {
            this.showError(e);
        } finally {
            this._opening = false;
        }
    }

    /** 记录新候选并返回卡片数据；翻页期间数据变动可能重复，按编号去重 */
    private async addCandidates(list: BagAsset[], other: BagAsset | null): Promise<ElveData[]> {
        const added = list.filter(vo => vo.assetId !== other?.assetId && !isElvesBurned(vo.assetId) && !this._candidates.has(vo.assetId));
        added.forEach(vo => this._candidates.set(vo.assetId, vo));
        await Promise.all(added.map(vo => loadElvesIcon(vo)));
        return added.map(vo => ({ ...toElvesView(vo), icon: cachedElvesIcon(vo) }));
    }

    private onPick(slotIndex: number, assetId: string) {
        const elf = this._candidates.get(assetId);
        if (!elf || !this.isValid) return;
        this._slots[slotIndex].elf = elf;
        ListPopupManager.close();
        this.refreshAll();
    }

    private showError(e: unknown) {
        console.error('[ElvesMerge] 查询可融合精灵失败', e);
        if (this.isValid) ToastManager.show(`精灵加载失败：${e instanceof Error ? e.message : e}`);
        if (this.isValid) this.toast(`精灵加载失败：${e instanceof Error ? e.message : e}`);
    }

    private toast(msg: string) {
        ToastManager.show(msg);
    }

    /** 点击槽位里已选中的精灵，取消选择，恢复 "+" */
    private onSlotItemClick(slotIndex: number) {
        this._slots[slotIndex].elf = null;
        this.refreshAll();
    }

    // ---------------- 刷新 ----------------

    private refreshAll() {
        this._slots.forEach((s, i) => this.refreshSlot(s, i));
        this.refreshStats();

        const btn = this.mergeBtn?.getComponent(Button);
        if (btn) btn.interactable = this._slots.every(s => !!s.elf);
    }

    /** 有精灵：隐藏 +，显示精灵；没有：显示 +，隐藏精灵 */
    private refreshSlot(slot: Slot, index: number) {
        if (slot.addBtn) slot.addBtn.active = !slot.elf;

        if (!slot.elf) {
            if (slot.item) slot.item.node.active = false;
            return;
        }
        if (!slot.item) {
            const node = instantiate(this.slotItemPrefab);
            node.parent = slot.holder;
            slot.item = node.getComponent(EquipmentItem)!;
            slot.item.setClickCallback(() => this.onSlotItemClick(index));
        }
        slot.item.node.active = true;
        slot.item.setData(this.toItemData(slot.elf));
        slot.item.setCheckable(false);   // setData 之后调用，保证不可勾选
    }

    /** 没有融合结果的预估接口，「融合后」固定显示 ?? */
    private refreshStats() {
        const elf = this._slots[0].elf;
        const cur = elf ? this.statsOf(elf) : [];
        [this.curPower, this.curHp, this.curSpeed, this.curAttack, this.curDefence]
            .forEach((l, i) => { if (l) l.string = String(cur[i] ?? '--'); });
        [this.nextPower, this.nextHp, this.nextSpeed, this.nextAttack, this.nextDefence]
            .forEach(l => { if (l) l.string = '??'; });
    }

    // ---------------- 数据 ----------------

    /** 力量/血量/速度/攻击/防御；接口没有速度和攻防，用登录时拉取的精灵数据 */
    private statsOf(vo: BagAsset): unknown[] {
        const extra: any = toElvesRaw(vo).extra ?? {};
        return [vo.power, vo.hp, extra.speed, extra.attack, extra.defence];
    }

    private toItemData(vo: BagAsset): EquipmentData {
        return {
            id: vo.assetId,
            icon: cachedElvesIcon(vo) ?? null,   // 槽位节点会复用，没有头像时清掉上一只的
            level: Math.min(5, Math.max(1, vo.rarityTier ?? 1)),   // 只决定背景图
            stars: elvesStarOf(vo.star),
            checkable: false,
            isUse: false,
        };
    }

    private async onMerge() {
        if (!this._slots.every(s => !!s.elf)) {
            ToastManager.show('请先选择两只精灵');
            return;
        }
        const [a, b] = this._slots.map(s => s.elf!.assetId);
        try {
            const result = await ElvesContract.merge(this.node, a, b);
            if (!result) return;
            ToastManager.show('融合成功');
            if (!this.isValid) return;
            this._slots.forEach(s => { s.elf = null; });
            this._current = null;
            this._currentId = '';
            this.refreshAll();
            this.onMerged?.(result);
        } catch (e) {
            ToastManager.show(e instanceof Error ? e.message : String(e));
        }
    }
}