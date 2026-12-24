import { _decorator, Button, Component, Game, game, isValid, Layout, UITransform } from 'cc';
import { ListPopup } from '../../../resources/prefab-resource/popup-summary/list-pupop/ListPopup';
import { TabsType1 } from '../../../resources/prefab-resource/tabs-type1/TabsType1';
import { ToastManager } from '../../../resources/prefab-resource/toast/ToastManager';
import MiningServiceNet from '../../../serviceNet/MiningServiceNet';
import { setFooterButton } from './FooterButton';
import { coolingPet, idlePet, miningPet } from './MinePets';
import type { SelectMineItem, SelectMinePet } from './SelectMineItem';

const { ccclass, property } = _decorator;

type PickerTab = 'idle' | 'mining' | 'cooling';

const TABS: { tab: PickerTab; title: string; empty: string }[] = [
    { tab: 'idle', title: '空闲中', empty: '暂无空闲的精灵' },
    { tab: 'mining', title: '挖矿中', empty: '暂无挖矿中的精灵' },
    { tab: 'cooling', title: '冷却中', empty: '暂无冷却中的精灵' },
];

/** 每一项的最大显示宽度, 弹窗内容宽 660, 两侧留边 */
const ITEM_WIDTH = 620;
/** 冷却到期后重查的最小间隔(ms) */
const COOLING_RETRY = 5000;

/**
 * 「选择挖矿精灵」弹窗, 挂在场景里的 SelectListPopup 节点上 (和 ListPopup 同一个节点)。
 *
 * 编辑器绑定:
 *   ListPopup.itemPrefab  <- select-mine-item (必须)
 *   tabs                  <- 弹窗里的 tabs-type1, 不填自动查找
 *   confirmBtn            <- Footer 里的确认按钮, 不填则取 Footer 下第一个 Button
 *
 * 只有空闲中的可以勾选, 支持多选, 上限由 open 的 limit 决定 (合约 stakeNft 接收 tokenId 数组)。
 *
 *   await picker.open(miningId, pets => stake(pets), 3);
 *   picker.reload();   // 重新拉取三个列表
 *   picker.close();    // 只隐藏, 可重复打开
 */
@ccclass('MineElvesPicker')
export class MineElvesPicker extends Component {
    @property({ type: ListPopup, tooltip: '不填则用同节点上的 ListPopup' })
    popup: ListPopup | null = null;

    @property({ type: TabsType1, tooltip: '空闲中 / 挖矿中 / 冷却中 标签, 不填自动查找' })
    tabs: TabsType1 | null = null;

    @property({ type: Button, tooltip: '确认按钮, 不填则取 Footer 下第一个 Button' })
    confirmBtn: Button | null = null;

    private _onConfirm: (pets: SelectMinePet[]) => void = () => { };
    private _lists: Record<PickerTab, SelectMinePet[]> = { idle: [], mining: [], cooling: [] };
    private _tab: PickerTab = 'idle';
    private _selected = new Set<string>();
    private _limit = 1;
    private _miningId = '';
    private _loading = false;
    private _retryAt = 0;

    get isOpen(): boolean {
        return isValid(this) && isValid(this.node) && this.node.activeInHierarchy;
    }

    protected onLoad() {
        this.bindNodes();
        this.confirmBtn?.node.on(Button.EventType.CLICK, this.confirm, this);
        this.schedule(this.tick, 1);        // 弹窗隐藏时自动暂停
        game.on(Game.EVENT_SHOW, this.reload, this);
    }

    protected onDestroy() {
        game.off(Game.EVENT_SHOW, this.reload, this);
    }

    // ================= 对外接口 =================

    /** 加载数据后显示弹窗; 加载失败会抛出错误, 弹窗不显示 */
    async open(miningId: string, onConfirm: (pets: SelectMinePet[]) => void, limit: number) {
        this.checkNodes();
        const lists: MineElvesPicker['_lists'] = { idle: [], mining: [], cooling: [] };
        await this.fetch(miningId, lists);
        if (!isValid(this) || !isValid(this.node)) return;

        this._miningId = miningId;
        this._onConfirm = onConfirm;
        this._lists = lists;
        this._tab = 'idle';
        this._selected.clear();
        this._limit = limit;
        this.popup!.destroyOnClose = false;     // 场景里常驻, 关闭只隐藏
        this.bringToFront();
        this.node.active = true;
        this.tabs!.setTabs(TABS.map(({ tab, title }) => ({ title, type: tab, onClick: () => this.switchTab(tab) })), 0);
        this.render();
    }

    close() {
        if (this.isOpen) this.popup!.close();
    }

    /** 重新拉取三个列表, 失败时保留原来的数据 */
    async reload() {
        if (this._loading || !this.isOpen) return;
        this._loading = true;
        const lists = { ...this._lists };
        const miningId = this._miningId;
        try {
            await this.fetch(miningId, lists);
            if (!this.isOpen || miningId !== this._miningId) return;           // 等待期间已关闭, 不能再渲染, 否则会重新弹出
            this._lists = lists;
            this.render();
        } catch (e) {
            console.warn('[MineElvesPicker] 刷新失败:', e);
        } finally {
            this._loading = false;
            this._retryAt = Date.now() + COOLING_RETRY;
        }
    }

    // ================= 数据 =================

    /** 空闲列表必须成功; 另外两个只用于展示, 失败时保留原来的数据 */
    private async fetch(miningId: string, lists: MineElvesPicker['_lists']) {
        const optional = (p: Promise<void>) => p.catch(e => console.warn('[MineElvesPicker] 加载列表失败:', e));
        await Promise.all([
            MiningServiceNet.queryAllAvailableElves(miningId).then(r => { lists.idle = r.map(idlePet); }),
            optional(MiningServiceNet.queryAllMyElvesMining(miningId).then(r => { lists.mining = r.map(miningPet); })),
            optional(MiningServiceNet.queryAllCoolingElves().then(r => { lists.cooling = r.map(coolingPet); })),
        ]);
    }

    // ================= 界面 =================

    /** 编辑器里没拖引用时自动查找 */
    private bindNodes() {
        this.popup ??= this.getComponent(ListPopup);
        this.tabs ??= this.getComponentInChildren(TabsType1);
        this.confirmBtn ??= this.popup?.footerRoot?.getComponentInChildren(Button) ?? null;
    }

    /** 缺少必要配置时抛出错误, 由调用方提示 */
    private checkNodes() {
        this.bindNodes();
        const missing = !this.popup ? 'ListPopup 组件'
            : !this.popup.itemPrefab ? 'ListPopup 的 itemPrefab (select-mine-item)'
                : !this.tabs ? 'tabs-type1 (TabsType1 组件)'
                    : !this.confirmBtn ? 'Footer 里的确认按钮' : '';
        if (missing) throw new Error(`选择精灵弹窗缺少 ${missing}`);
    }

    /** 矿池详情在 PopupDialogRoot 里, 运行时会被置顶; 打开时排到这些弹窗上面, 其余弹层顺序不变 */
    private bringToFront() {
        const parent = this.node.parent;
        for (const name of ['ListPopupRoot', 'PopupDialogRoot']) {
            const root = parent?.getChildByName(name);
            if (!root) continue;
            const self = this.node.getSiblingIndex();
            const target = root.getSiblingIndex();
            // 自己原本在前面时, 移走后 root 会前移一位
            if (self < target) this.node.setSiblingIndex(target);
        }
    }

    private switchTab(tab: PickerTab) {
        this._tab = tab;
        this.render();
    }

    /** 渲染当前标签 */
    private render() {
        const popup = this.popup!;
        const idle = this._tab === 'idle';
        // 选中的精灵可能已不在空闲列表
        const stakeable = new Set(this._lists.idle.filter(p => p.canStake).map(p => p.id));
        this._selected.forEach(id => { if (!stakeable.has(id)) this._selected.delete(id); });

        popup.getItems().forEach(item => item.isValid && item.node.destroy());
        const content = popup.scrollView.content!;
        const layout = content.getComponent(Layout);
        if (layout) layout.affectedByScale = true;
        popup.show<SelectMinePet>({
            title: '选择挖矿精灵',
            items: this._lists[this._tab],
            emptyText: TABS.find(t => t.tab === this._tab)!.empty,
        });

        const width = Math.min(ITEM_WIDTH, content.getComponent(UITransform)!.width);
        for (const item of popup.getItems() as SelectMineItem[]) {
            const scale = width / item.getComponent(UITransform)!.width;
            item.node.setScale(scale, scale, 1);
            if (idle) {
                item.setData(item.data, this._selected.has(item.data.id), {
                    onCheckedChange: (it, checked) => this.onChecked(it, checked),
                });
            }
        }
        layout?.updateLayout(true);

        this.confirmBtn!.node.active = idle;
        setFooterButton(this.confirmBtn, this._selected.size > 0);
    }

    /** 多选: 超过上限时撤销本次勾选并提示 */
    private onChecked(item: SelectMineItem, checked: boolean) {
        if (!checked) {
            this._selected.delete(item.data.id);
        } else if (this._selected.size < this._limit) {
            this._selected.add(item.data.id);
        } else {
            item.setChecked(false);
            ToastManager.show(`最多选择 ${this._limit} 只精灵`);
        }
        setFooterButton(this.confirmBtn, this._selected.size > 0);
    }

    private confirm() {
        const pets = this._lists.idle.filter(p => this._selected.has(p.id));
        if (pets.length > 0) this._onConfirm(pets);
    }

    /** 每秒刷新冷却倒计时, 有精灵到期时重查 */
    private tick() {
        if (this._tab === 'cooling') (this.popup!.getItems() as SelectMineItem[]).forEach(i => i.refreshTime());
        const now = Date.now();
        if (now >= this._retryAt && this._lists.cooling.some(p => p.coolEndAt! <= now)) this.reload();
    }
}
