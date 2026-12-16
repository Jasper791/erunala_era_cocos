import { _decorator, Component, Node, Label, Prefab, instantiate, Button } from 'cc';
import { ListPopupManager } from '../../popup-summary/list-pupop/ListPopupManager'; // TODO: 按实际路径修改
import { EquipmentItem, EquipmentData } from '../../equipment/EquipmentItem';
const { ccclass, property } = _decorator;

interface ElfInfo {
    id: number;
    name: string;
    level: number;
    star: number;
    category?: number;
}

const ELF_ITEM_PREFAB_PATH = 'prefab-resource/equipment/EquipmentItem'; // TODO: 改成真实路径

/** 两个槽位：A 在上，B 在下 */
interface Slot {
    addBtn: Node;
    holder: Node;
    elf: ElfInfo | null;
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

    @property({ tooltip: '没有真实数据时用 mock 精灵列表' })
    useMock = true;

    private _slots: Slot[] = [];
    private _candidates: ElfInfo[] = [];

    protected onLoad() {
        this._slots = [
            { addBtn: this.addBtnA, holder: this.holderA, elf: null, item: null },
            { addBtn: this.addBtnB, holder: this.holderB, elf: null, item: null },
        ];
        this._slots.forEach((s, i) => s.addBtn?.on(Node.EventType.TOUCH_END, () => this.openPicker(i), this));
        this.mergeBtn?.on(Node.EventType.TOUCH_END, this.onMerge, this);
        this._candidates = this.loadCandidates();
    }

    protected start() {
        this.refreshAll();
    }

    protected onDestroy() {
        // this._slots.forEach(s => s.addBtn?.targetOff?.(this));
        //this.mergeBtn?.off(Node.EventType.TOUCH_END, this.onMerge, this);
        // ListPopupManager.close();
    }

    /**
     * 兼容 ElvesDetailScene.pushElf 的调用。
     * 初始没有默认精灵，所以这里只保存候选来源，不自动填槽。
     */
    setElf(_elf: ElfInfo) {
        this._candidates = this.loadCandidates();
        this.refreshAll();
    }

    // ---------------- 选择精灵弹窗 ----------------

    private async openPicker(slotIndex: number) {
        // 排除另一个槽已选的精灵，避免重复
        const other = this._slots[1 - slotIndex].elf;
        const list = this._candidates.filter(e => e.id !== other?.id);

        await ListPopupManager.show<EquipmentData>({
            title: '选择精灵',
            itemPrefabPath: ELF_ITEM_PREFAB_PATH,
            items: list.map(e => this.toItemData(e)),
            layout: 'grid',
            gridColumns: 5,
            gridGap: 8,
            // 假设：ListPopupOptions 有 onItemClick(data)，名字以 ListPopup.ts 为准
            onItemClick: (data: EquipmentData) => this.onPick(slotIndex, data),
        } as any);
    }

    private onPick(slotIndex: number, data: EquipmentData) {
        const elf = this._candidates.find(e => e.id === data.id);
        if (!elf) return;
        this._slots[slotIndex].elf = elf;
        ListPopupManager.close();
        this.refreshAll();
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

    private refreshStats() {
        const [a, b] = this._slots.map(s => s.elf);
        const cur = a ? this.calcStats(a) : null;
        const next = a && b ? this.calcMergedStats(a, b) : null;
        this.curLabels.forEach((l, i) => l && (l.string = cur ? `${cur[i]}` : '--'));
        this.nextLabels.forEach((l, i) => l && (l.string = next ? `${next[i]}` : '??'));
    }

    // ---------------- 数据（mock，接真实接口时替换） ----------------

    private toItemData(e: ElfInfo): EquipmentData {
        return { id: e.id, level: e.level, stars: e.star, checkable: false, isUse: false };
    }

    private loadCandidates(): ElfInfo[] {
        if (!this.useMock) return [];
        return Array.from({ length: 22 }, (_, i) => ({
            id: 2000 + i, name: '蜥蜴王', level: 60, star: 5,
        }));
    }

    /** 力量/血量/速度/攻击/防御 */
    private calcStats(_e: ElfInfo): number[] {
        return [660, 6600, 660, 660, 660];
    }

    private calcMergedStats(a: ElfInfo, _b: ElfInfo): number[] {
        return this.calcStats(a).map(v => Math.floor(v * 1.1));
    }

    private onMerge() {
        const [a, b] = this._slots.map(s => s.elf);
        if (!a || !b) return;
        console.log('[ElvesMerge] 融合', a.id, '+', b.id);
        // TODO: 调融合接口，成功后清空两个槽并 refreshAll
    }
}