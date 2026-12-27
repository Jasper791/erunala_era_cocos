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
import { MergeSuccess } from '../../merge-success/MergeSuccess';
const { ccclass, property } = _decorator;

const ELF_ITEM_PREFAB_PATH = 'prefab-resource/elves/elves-item/ElveItem';
const PAGE_SIZE = 40;

/** 两个槽位：A 在上，固定为当前精灵；B 在下，由玩家选择 */
interface Slot {
    addBtn: Node;
    holder: Node;
    elf: BagAsset | null;
    item: EquipmentItem | null;
}

/**
 * 精灵详情「融合」面板。节点全部在编辑器里挂载。
 * 上槽固定显示详情页当前精灵，下槽选择另一只同类型的
 */
@ccclass('ElvesMerge')
export class ElvesMerge extends Component {
    @property({ type: Node, tooltip: '上槽 "+" 按钮（上槽固定为当前精灵，始终隐藏）' })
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
        if (this.addBtnA) this.addBtnA.active = false;
        this.addBtnB?.on(Node.EventType.TOUCH_END, this.openPicker, this);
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
        if (data.asset && data.asset !== this._current) {   // 重新查过详情时状态可能已变
            this._current = data.asset;
            this.fillCurrent();
        }
        if (this._slots.length) this.refreshAll();   // 还没 onLoad 时由 onLoad 刷新
    }

    /** 上槽放当前精灵，头像加载完再刷新一次 */
    private fillCurrent() {
        const slot = this._slots[0];
        const vo = this._current;
        if (!slot || !vo) return;
        slot.elf = vo;
        if (cachedElvesIcon(vo)) return;
        void loadElvesIcon(vo).then(frame => {
            if (frame && this.isValid && slot.elf === vo) this.refreshSlot(slot);
        });
    }

    /** 当前精灵能否融合，不能时提示原因 */
    private checkCurrent(): boolean {
        if (!this._current) {
            ToastManager.show('精灵数据还在加载，请稍后再试');
            return false;
        }
        const status = elvesStatusOf(this._current);
        if (status) ToastManager.show(`当前精灵状态：${status.name}，不能融合`);
        return !status;
    }

    // ---------------- 选择精灵弹窗 ----------------

    /** 每次打开都重新查 3-5，占用中的精灵由服务端排除，不用背包缓存 */
    private async openPicker() {
        if (this._opening || !this.checkCurrent()) return;
        const current = this._current!;
        this._opening = true;
        this._candidates.clear();
        try {
            let page = 0;
            let hasMore = true;
            // 只留同类型的，过滤后为空时接着查下一页，避免弹窗误以为没有更多
            const next = async (): Promise<ElveData[]> => {
                while (hasMore) {
                    const result = await ElvesServiceNet.queryElvesByScene(ElvesUseScene.Merge, page + 1, PAGE_SIZE);
                    page = result.current;
                    hasMore = result.list.length > 0 && result.current * result.size < result.total;
                    const items = await this.addCandidates(result.list, current);
                    if (items.length) return items;
                }
                return [];
            };
            const first = await LoadingManager.run(next, '加载中');
            if (!this.isValid || !this.node.activeInHierarchy || this._current?.assetId !== current.assetId) return;
            const name = current.name || '精灵';
            await ListPopupManager.show<ElveData>({
                title: `选择另一只${name}`,
                emptyText: `没有其他可融合的${name}`,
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
                onItemClick: data => this.onPick(current, String(data.id)),
            });
        } catch (e) {
            this.showError(e);
        } finally {
            this._opening = false;
        }
    }

    /** 记录和当前精灵同类型的候选并返回卡片数据；翻页期间数据变动可能重复，按编号去重 */
    private async addCandidates(list: BagAsset[], current: BagAsset): Promise<ElveData[]> {
        const others = list.filter(vo => vo.assetId !== current.assetId && !isElvesBurned(vo.assetId) && !this._candidates.has(vo.assetId));
        if (!others.length) return [];
        const types = await ElvesContract.getElvesTypes([current.assetId, ...others.map(vo => vo.assetId)]);
        const added = others.filter(vo => types.get(vo.assetId) === types.get(current.assetId));
        added.forEach(vo => this._candidates.set(vo.assetId, vo));
        await Promise.all(added.map(vo => loadElvesIcon(vo)));
        return added.map(vo => ({ ...toElvesView(vo), icon: cachedElvesIcon(vo) }));
    }

    private onPick(current: BagAsset, assetId: string) {
        const elf = this._candidates.get(assetId);
        if (!elf || !this.isValid) return;
        ListPopupManager.close();
        if (this._current?.assetId !== current.assetId) return;   // 选择期间换了精灵
        this._slots[1].elf = elf;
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

    /** 点击下槽里已选中的精灵，取消选择，恢复 "+" */
    private clearPicked() {
        this._slots[1].elf = null;
        this.refreshAll();
    }

    // ---------------- 刷新 ----------------

    private refreshAll() {
        this._slots.forEach(s => this.refreshSlot(s));
        this.refreshStats();

        const btn = this.mergeBtn?.getComponent(Button);
        if (btn) btn.interactable = this._slots.every(s => !!s.elf);
    }

    /** 有精灵：隐藏 +，显示精灵；没有：隐藏精灵，只有下槽显示 + */
    private refreshSlot(slot: Slot) {
        const pickable = slot === this._slots[1];
        if (slot.addBtn) slot.addBtn.active = pickable && !slot.elf;

        if (!slot.elf) {
            if (slot.item) slot.item.node.active = false;
            return;
        }
        if (!slot.item) {
            const node = instantiate(this.slotItemPrefab);
            node.parent = slot.holder;
            slot.item = node.getComponent(EquipmentItem)!;
            if (pickable) slot.item.setClickCallback(() => this.clearPicked());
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
            ToastManager.show('请先选择另一只同类型的精灵');
            return;
        }
        if (!this.checkCurrent()) return;
        const [a, b] = this._slots.map(s => s.elf!.assetId);
        try {
            const before = MergeSuccess.snapshot([a, b]);   // 要在融合前开始查
            const result = await ElvesContract.merge(this.node, a, b);
            if (!result) return;
            void MergeSuccess.show(result, before);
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