import { _decorator, Component, Node, Label, Prefab, instantiate, Button, find } from 'cc';
import { util } from '../../../../common/util/Util';
import { cachedElvesIcon, elvesStarOf, loadElvesIcon, toElvesRaw, toElvesView } from '../../../../script/elves/ElvesView';
import type { BagAsset } from '../../../../serviceNet/BagServiceNet';
import ElvesServiceNet, { ElvesUseScene } from '../../../../serviceNet/ElvesServiceNet';
import { LoadingManager } from '../../loading/LoadingManager';
import { ListPopupManager } from '../../popup-summary/list-pupop/ListPopupManager';
import type { ElveData } from '../elves-item/ElveItem';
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

    @property({ type: [Label], tooltip: '当前属性：力量/血量/速度/攻击/防御' })
    curLabels: Label[] = [];

    @property({ type: [Label], tooltip: '融合后属性（箭头右边的 ??）' })
    nextLabels: Label[] = [];

    private _slots: Slot[] = [];
    private _candidates = new Map<string, BagAsset>();   // 弹窗里已加载的候选
    private _opening = false;

    protected onLoad() {
        this._slots = [
            { addBtn: this.addBtnA, holder: this.holderA, elf: null, item: null },
            { addBtn: this.addBtnB, holder: this.holderB, elf: null, item: null },
        ];
        this._slots.forEach((s, i) => s.addBtn?.on(Node.EventType.TOUCH_END, () => this.openPicker(i), this));
        this.mergeBtn?.on(Node.EventType.TOUCH_END, this.onMerge, this);
        this.bindLabels();
    }

    protected start() {
        this.refreshAll();
    }

    protected onDestroy() {
        // this._slots.forEach(s => s.addBtn?.targetOff?.(this));
        //this.mergeBtn?.off(Node.EventType.TOUCH_END, this.onMerge, this);
        // ListPopupManager.close();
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
        const added = list.filter(vo => vo.assetId !== other?.assetId && !this._candidates.has(vo.assetId));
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
        if (this.isValid) this.toast(`精灵加载失败：${e instanceof Error ? e.message : e}`);
    }

    private toast(msg: string) {
        util.message.showUpMessage(find('Canvas') ?? this.node, msg);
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
        this.curLabels.forEach((l, i) => l && (l.string = String(cur[i] ?? '--')));
        this.nextLabels.forEach(l => l && (l.string = '??'));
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

    /** 预制体里没绑定属性文字时，按节点名查找 */
    private bindLabels() {
        const rows = [1, 2, 3, 4, 5].map(i => this.node.getChildByPath(`Info/rows/Row-${i}`)?.children[0]);
        const labels = (name: string) => rows.map(row => row?.getChildByName(name)?.getComponent(Label) ?? null!);
        if (!this.curLabels.length) this.curLabels = labels('CurVal');
        if (!this.nextLabels.length) this.nextLabels = labels('NextVal');
    }

    private onMerge() {
        if (!this._slots.every(s => !!s.elf)) return;
        // TODO: 融合还没有服务端提交入口（文档 12），接入后提交并清空两个槽
        this.toast('融合暂未开放');
    }
}
