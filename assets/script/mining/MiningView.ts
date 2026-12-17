import {
    _decorator, Component, Node, Prefab, instantiate, ScrollView, Button, Layout, Label, find, isValid,
} from 'cc';
import { MiningItem, petImageSources } from './components/MiningItem';
import type { MiningPet } from './components/MiningItem';

import { FilterTabs } from '../../resources/prefab-resource/filter-tabs/FilterTabs';
// TODO: 按你项目里 Tabs.ts 实际存放的位置修改路径
import { Tabs } from './components/Tabs';
import { EquipmentItem } from '../../resources/prefab-resource/equipment/EquipmentItem';
// TODO: 按实际存放位置修改以下路径
import { ListItemData } from './components/MineConfrimItem';
import { ListPopup } from '../../resources/prefab-resource/popup-summary/list-pupop/ListPopup';
import { ConfirmFooter } from './components/ConfirmFooter';
// TODO: 按实际存放位置修改以下路径
import { HarvestContentTip, MiningReward } from './components/HarvestContentTip';
import { StopMiningTip } from './components/StopMiningTip';
import { ConfirmOptions } from '../../resources/prefab-resource/popup-summary/confirm-dialog/ConfirmDialog';
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';
import MiningServiceNet from '../../serviceNet/MiningServiceNet';
import type { MiningBagElves, MiningPendingReward, MiningPosition, MiningSummary } from '../../serviceNet/MiningServiceNet';
import MiningContract, { formatTokenAmount } from './MiningContract';
import type { MiningTxOutcome } from './MiningContract';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import { getConfig } from '../../common/Config';
import { util } from '../../common/util/Util';
import { ImageLoader } from '../../common/util/resource/ImageLoader';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { GainPop, GainType } from '../../resources/prefab-resource/gain-pop/GainPop';


const { ccclass, property } = _decorator;

type Tab = 'mining' | 'select';
type Filter = 'all' | 'pet' | 'equip';

/** Tabs 里配置的 type(0/1) 对应的页签, 顺序要和 setTabs 一致 */
const TAB_BY_TYPE: Tab[] = ['mining', 'select'];
/** FilterTabs 里配置的 type(0/1/2) 对应的筛选值 */
const FILTER_BY_TYPE: Filter[] = ['all', 'pet', 'equip'];

/** 目前一次只能质押一个 (合约 stake 只接收一个 nftId) */
const MAX_STAKE_COUNT = 1;
/** 待领取收益刷新间隔(秒) */
const PENDING_INTERVAL = 15;
/** HarvestContentTip.rewardIcons 里 ERA 图标的 key */
const ERA_ICON_KEY = 'A';
/** 领取成功弹窗与 ERA 图标 (resources 下的路径) */
const GAIN_POP_PATH = 'prefab-resource/gain-pop/gain-pop';
const ERA_ICON_PATH = 'ui-resource/wallet/icon-ERA/spriteFrame';

/** 显示用: 小数最多保留 6 位 (直接截断, 不进位) */
function shortAmount(amount: string): string {
    const [whole, fraction = ''] = amount.split('.');
    const cut = fraction.slice(0, 6).replace(/0+$/, '');
    return cut ? `${whole}.${cut}` : whole;
}

@ccclass('MiningView')
export class MiningView extends Component {
    // ===== 顶部标签 (Tabs 预制体: 挖矿中 / 选择挖矿) =====
    @property(Tabs) tabs: Tabs = null!;

    // ===== 列表 (两个页签共用一个 ScrollView, 切换时改 content 的 Layout) =====
    @property({ type: ScrollView, tooltip: '共用的列表 ScrollView (PageBody 上的 ScrollView)' })
    scrollView: ScrollView = null!;
    @property(Prefab) miningItemPrefab: Prefab = null!;
    @property(Prefab) selectItemPrefab: Prefab = null!;
    @property(Node) emptyNode: Node = null!;       // “暂无挖矿”皮卡丘

    // ===== 过滤 =====
    @property(Node) filterRoot: Node = null!;      // 全部/精灵/装备 所在节点（仅选择模式显示）

    // ===== 底部按钮 =====
    @property(Button) oneKeyBtn: Button = null!;   // 一键收获（挖矿中）
    @property(Button) startBtn: Button = null!;    // 挖矿（选择挖矿）

    // ===== 汇总 (可选, 不绑定则不显示) =====
    @property({ type: Label, tooltip: '可选: 钱包矿池待领取 (该钱包全部 NFT 的收益, 每 15 秒刷新)' })
    pendingLabel: Label | null = null;

    @property({ type: Label, tooltip: '可选: 质押数量 / 总算力 / 累计已领取' })
    summaryLabel: Label | null = null;

    // ===== 弹窗内容预制体 (通过 DialogManager 显示) =====
    @property({ type: Prefab, tooltip: '收获确认内容预制体: harvest-content-tip' })
    harvestTipPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: '停止挖矿确认内容预制体: stop-mining-tip' })
    stopTipPrefab: Prefab = null!;

    // ===== 确认挖矿弹窗 (ListPopup 预制体 + MineConfrimItem + ConfirmFooter) =====
    @property({ type: Node, tooltip: '场景里的 ListPopup 节点 (挂 ListPopup 组件, 需设置 footerRoot, 默认可隐藏)' })
    minePopupNode: Node = null!;

    @property({ type: Prefab, tooltip: '列表 item 预制体 (根节点挂 MineConfrimItem)' })
    mineItemPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: '底部预制体 (根节点挂 ConfirmFooter: 提示文字 + 取消 / 确认按钮)' })
    mineFooterPrefab: Prefab = null!;

    @property({ type: Node, tooltip: '弹窗挂载节点, 建议拖 Canvas (显示在最上层); 不填则挂在本节点下' })
    popupRoot: Node = null!;

    private _tab: Tab = 'mining';
    private _filter: Filter = 'all';
    private _miningPets: MiningPet[] = [];          // 10-5 挖矿中
    private _bagPets: MiningPet[] = [];             // 10-4 背包 (含挖矿中的, 不可选)
    private _pending: MiningPendingReward | null = null;   // 最近一次成功的待领取
    private _pendingLoading = false;
    private _selectedIds = new Set<string>();
    private _items: { node: Node; refreshTime?(): void }[] = [];
    private _timer = 0;
    private _busy = false;          // 防止重复点击请求
    private _popupOpen = false;     // 弹窗打开中
    private _filterTabs: FilterTabs = null!;
    private _gainPop: GainPop | null = null;       // 恭喜获得弹窗, 首次领取成功时创建, 之后复用

    onLoad() {
        this.oneKeyBtn.node.on(Button.EventType.CLICK, this.onHarvestAll, this);
        this.startBtn.node.on(Button.EventType.CLICK, this.onStartMining, this);
    }

    async start() {
        this.initTabs();
        this.initFilterTabs();
        this.switchTab('mining');

        if (!UserTokenManager.hasToken) {
            this.toast('请先登录钱包');
            return;
        }
        this._busy = true;
        try {
            await LoadingManager.run(() => this.loadData(), '加载中');
            if (!this.alive) return;
            this.refreshList();

            // 恢复上次断线 / 关闭页面前未确认的交易: 只查结果, 不重发
            const outcomes = await MiningContract.resumePending();
            if (!this.alive) return;
            if (outcomes.length > 0) {
                outcomes.forEach(o => this.toast(`上次的交易: ${this.outcomeText(o)}`));
                await this.loadData();
                if (!this.alive) return;
                this.refreshList();
            }
        } finally {
            this._busy = false;
        }
        // 节点隐藏或游戏切到后台时定时器会自动暂停
        if (this.alive && this.pendingLabel) this.schedule(this.pollPending, PENDING_INTERVAL);
    }

    update(dt: number) {
        this._timer += dt;
        if (this._timer >= 1) {
            this._timer = 0;
            this._items.forEach(i => i.node.activeInHierarchy && i.refreshTime?.());
        }
    }

    /** 等待钱包 / 网络期间场景可能已切走 */
    private get alive(): boolean {
        return isValid(this) && isValid(this.node);
    }

    /** 顶部标签: 挖矿中 / 选择挖矿 */
    private initTabs() {
        if (!this.tabs) {
            console.error('[MiningView] 未设置 tabs (Tabs 组件)');
            return;
        }
        const onClick = (tab: { type?: any }) => this.switchTab(TAB_BY_TYPE[tab.type as number]);
        this.tabs.setTabs([
            { title: '挖矿中', type: 0, onClick },
            { title: '选择挖矿', type: 1, onClick },
        ], 0);
    }

    /** 筛选标签: 全部 / 精灵 / 装备 */
    private initFilterTabs() {
        const node = this.node.getChildByName('filter-tabs') ?? this.filterRoot.getChildByName('filter-tabs');
        const tabs = node?.getComponent(FilterTabs);
        if (!tabs) {
            console.error('[MiningView] 找不到 filter-tabs 节点或 FilterTabs 组件');
            return;
        }
        this._filterTabs = tabs;
        tabs.setTabs([
            { title: '全部', type: 0, onClick: (tab) => this.setFilter(FILTER_BY_TYPE[tab.type as number]) },
            { title: '精灵', type: 1, onClick: (tab) => this.setFilter(FILTER_BY_TYPE[tab.type as number]) },
            { title: '装备', type: 2, onClick: (tab) => this.setFilter(FILTER_BY_TYPE[tab.type as number]) },
        ], 0);
    }

    // ================= 数据 =================

    /** 刷新 10-4 背包、10-5 挖矿中、10-7 汇总; 某个接口失败时保留它上一次的数据 */
    private async loadData() {
        const errors: string[] = [];
        const guard = <T>(p: Promise<T>): Promise<T | null> => p.catch((e: any): null => {
            console.error('[MiningView] 加载挖矿数据失败:', e);
            errors.push(e?.message ?? String(e));
            return null;
        });
        const [bag, positions, summary] = await Promise.all([
            guard(MiningServiceNet.queryAllAvailableElves()),
            guard(MiningServiceNet.queryAllMyElvesMining()),
            guard(MiningServiceNet.queryMiningSummary()),
        ]);
        if (!this.alive) return;

        if (bag) this._bagPets = bag.map(e => this.fromBag(e));
        console.log('minglist',positions )
        if (positions) {
            // 10-5 的名称 / 图片 / 稀有度可能尚未同步, 用 10-4 里同一只精灵的数据补上
            const bagById = new Map((bag ?? []).map(e => [e.tokenId, e] as [string, MiningBagElves]));
            this._miningPets = positions.map(e => this.fromPosition(e, bagById.get(e.tokenId)));
        }
        if (summary) {
            this.applyPending(summary);
            this.renderSummary(summary);
        }
        if (errors.length > 0) this.toast(`挖矿数据加载失败：${errors[0]}`);
    }

    private fromBag(e: MiningBagElves): MiningPet {
        const isMining = e.miningStatus === 2;
        return {
            id: e.tokenId,
            name: e.name || `精灵 #${e.tokenId}`,
            level: e.rarityTier ?? undefined,
            type: 'pet',
            imageUrl: e.image || undefined,
            resourceId: this.elvesResourceId(e.tokenId),
            isMining,
            startTime: 0,
            canStake: e.canStake,
            reason: e.reason,
            isUse: isMining || e.wear === 0,
        };
    }

    private fromPosition(e: MiningPosition, bag?: MiningBagElves): MiningPet {
        return {
            id: e.tokenId,
            name: e.name || bag?.name || `精灵 #${e.tokenId}`,
            level: e.rarityTier ?? bag?.rarityTier ?? undefined,
            type: 'pet',
            imageUrl: e.image || bag?.image || undefined,
            resourceId: this.elvesResourceId(e.tokenId),
            isMining: true,
            startTime: Number(e.startTime) * 1000,   // 接口是 Unix 秒
            power: e.power,
        };
    }

    /** 只有查询成功才覆盖, 失败时保留上次的值 */
    private applyPending(p: MiningPendingReward) {
        if (p.status === 'OK') this._pending = p;
        else console.warn('[MiningView] 待领取收益暂不可用, 保留上次的值');
        if (this.pendingLabel) {
            const amount = this.pendingAmount(this._pending);
            this.pendingLabel.string = `钱包矿池待领取: ${amount === null ? '—' : `${amount} ${this._pending!.symbol}`}`;
        }
    }

    private renderSummary(s: MiningSummary) {
        if (!this.summaryLabel) return;
        const claimed = s.claimedAmount ?? formatTokenAmount(s.claimedRaw, s.decimals);
        this.summaryLabel.string =
            `质押精灵: ${s.stakingCount}  总算力: ${s.power}  累计已领取: ${shortAmount(claimed)} ${s.symbol}`;
    }

    /** 待领取显示金额; 未知(含精度未知)返回 null */
    private pendingAmount(p: MiningPendingReward | null): string | null {
        if (!p || p.status !== 'OK') return null;
        const amount = p.pendingAmount ?? formatTokenAmount(p.rawAmount, p.decimals);
        return amount === '—' ? null : shortAmount(amount);
    }

    private pollPending() {
        if (this._pendingLoading || this._busy) return;   // 避免重叠请求
        this._pendingLoading = true;
        MiningServiceNet.queryMiningPendingReward()
            .then(p => { if (this.alive) this.applyPending(p); })
            .catch(e => console.warn('[MiningView] 刷新待领取收益失败:', e))
            .then(() => { this._pendingLoading = false; });
    }

    // ================= 图标 =================

    /** tokenId -> 本地精灵资源编号: 优先用已加载的精灵数据, 否则用项目现有的临时映射规则 */
    private elvesResourceId(tokenId: string): string | undefined {
        const own = getConfig()?.userData?.elves?.find((e: any) => String(e.serverId) === tokenId);
        if (own) return String(own.id);
        const n = Number(tokenId);
        return Number.isSafeInteger(n) && n > 200000 ? String((n - 200001) % 3 + 1) : undefined;
    }

    // ================= 标签 / 过滤 =================
    private switchTab(tab: Tab) {
        this._tab = tab;
        this._selectedIds.clear();
        this._filter = 'all';
        this._filterTabs?.select(0, false);              // 回到「全部」, 不触发回调
        this.filterRoot.active = tab === 'select';
        this.oneKeyBtn.node.active = tab === 'mining';
        this.startBtn.node.active = tab === 'select';
        this.refreshList();
    }

    private setFilter(f: Filter) {
        this._filter = f;
        this.refreshList();
    }

    // ================= 列表 =================
    private getShowList(): MiningPet[] {
        if (this._tab === 'mining') return this._miningPets;
        return this._bagPets.filter(p => this._filter === 'all' || p.type === this._filter);
    }

    private refreshList() {
        const content = this.scrollView.content!;

        // 先销毁旧 item, 再清空
        for (const child of [...content.children]) child.destroy();
        content.removeAllChildren();
        this._items.length = 0;

        // 根据当前页签切换布局 (纵向列表 / 网格)
        this.applyLayout(content);

        const list = this.getShowList();

        // 已选的精灵可能被筛掉或变为不可质押, 避免「看不见却仍被选中」
        for (const id of [...this._selectedIds]) {
            if (!list.some(p => p.id === id && p.canStake)) this._selectedIds.delete(id);
        }
        this.updateStartBtn();

        this.emptyNode.active = this._tab === 'mining' && list.length === 0;

        const prefab = this._tab === 'mining' ? this.miningItemPrefab : this.selectItemPrefab;

        for (const pet of list) {
            const node = instantiate(prefab);
            content.addChild(node);

            if (this._tab === 'mining') {
                const item = node.getComponent(MiningItem)!;
                item.setData(pet, {
                    onStop: this.onStopOne.bind(this),
                    onHarvest: this.onHarvestOne.bind(this),
                });
                this._items.push(item);
            } else {
                const item = node.getComponent(EquipmentItem)!;
                item.setData({
                    id: pet.id,
                    level: pet.level ?? 1,       // 只决定背景图
                    isUse: pet.isUse ?? false,
                    checkable: !!pet.canStake,
                    checked: this._selectedIds.has(pet.id),
                });
                if (pet.canStake) {
                    item.setCheckedChangeCallback((it, checked) => this.onCheckedChange(it, checked));
                } else {
                    // 不可质押: 点击时提示原因 (挖矿中 / 矿池不可用 / 精灵非空闲)
                    item.setClickCallback(() => this.toast(pet.reason || '暂不可质押'));
                }
                ImageLoader.setSprite(item.equipmentIcon, petImageSources(pet));
                this._items.push(item);
            }
        }

        content.getComponent(Layout)?.updateLayout();
        this.scrollView.scrollToTop(0);
    }

    /** 勾选变化: 单选, 选中新的会自动取消上一个 */
    private onCheckedChange(item: EquipmentItem, checked: boolean) {
        const id = String(item.data.id);
        if (checked) {
            const previous = new Set(this._selectedIds);
            previous.delete(id);
            this._selectedIds.clear();
            this._selectedIds.add(id);
            for (const it of this._items) {
                const other = it as unknown as EquipmentItem;
                if (other !== item && previous.has(String(other.data.id))) other.setChecked(false);
            }
        } else {
            this._selectedIds.delete(id);
        }
        this.updateStartBtn();
    }

    private updateStartBtn() {
        this.startBtn.interactable = this._selectedIds.size === MAX_STAKE_COUNT;
    }

    /** 根据当前页签切换 content 的布局方式 */
    private applyLayout(content: Node) {
        const layout = content.getComponent(Layout);
        if (!layout) {
            console.error('[MiningView] scrollView.content 上缺少 Layout 组件');
            return;
        }
        if (this._tab === 'mining') {
            // 挖矿中: 纵向列表
            layout.type = Layout.Type.VERTICAL;
            layout.resizeMode = Layout.ResizeMode.CONTAINER;
            layout.spacingY = 10;            // TODO: 按设计稿调整
        } else {
            // 选择挖矿: 网格
            layout.type = Layout.Type.GRID;
            layout.resizeMode = Layout.ResizeMode.CONTAINER;
            layout.startAxis = Layout.AxisDirection.HORIZONTAL;
            layout.spacingX = 20;            // TODO: 按设计稿调整
            layout.spacingY = 20;
            layout.paddingLeft = 35
            layout.paddingBottom = 20;
            // layout.paddingRight = 20;
        }
    }

    // ================= 操作 =================

    /** 开始挖矿（选择挖矿页底部按钮）: 一次只质押一个 */
    private async onStartMining() {
        if (this._busy || this._popupOpen) return;
        if (this._selectedIds.size === 0) {
            this.toast('请先选择要挖矿的精灵');
            return;
        }

        // 先弹出「确认挖矿」弹窗, 点确认后才执行挖矿逻辑
        const pets = this._bagPets.filter(p => this._selectedIds.has(p.id));
        if (pets.length !== MAX_STAKE_COUNT) {
            this.toast(pets.length === 0 ? '选中的精灵数据异常' : '目前一次只能质押一个');
            return;
        }
        const pet = pets[0];
        if (!pet.canStake) {
            this.toast(pet.reason || '暂不可质押');
            return;
        }
        const ok = await this.showMineConfirmPopup(pets);
        if (!ok || !this.alive) return;

        await this.runTx(
            () => MiningContract.stake(pet.id, this.toastRoot),
            () => {
                this._selectedIds.clear();
                if (this._tab === 'mining') this.refreshList();
                else this.tabs.select(0);   // 跳回「挖矿中」, 会触发 switchTab('mining')
            },
        );
    }

    /** 停止挖矿(单个): 先弹窗确认 */
    private async onStopOne(pet: MiningPet) {
        if (this._busy || this._popupOpen) return;

        const ok = await this.showStopPopup(pet);
        if (!ok || !this.alive) return;

        await this.runTx(() => MiningContract.unstake(pet.id, this.toastRoot));
    }

    /** 收获(单个): 先调合约 pendingReward 查该 NFT 待领取, 确认后调用合约 claimReward */
    private async onHarvestOne(pet: MiningPet) {
        if (this._busy || this._popupOpen) return;

        const raw = await this.queryPending(() => MiningContract.pendingReward(pet.id));
        if (raw === null || !this.alive) return;
        if (raw === '0') {
            this.toast('该精灵暂无可领取的收益');
            return;
        }

        const ok = await this.showHarvestPopup(pet.name, await this.eraRewards(raw), '收获后收益将转入钱包，该NFT将继续保持挖矿状态');
        if (!ok || !this.alive) return;

        await this.runTx(() => MiningContract.claim(pet.id, this.toastRoot), undefined, o => this.showClaimResult(o));
    }

    /** 一键收获: 先调合约 getUserPendingRewards 查待领取总额, 确认后调用合约 claimAll */
    private async onHarvestAll() {
        if (this._busy || this._popupOpen) return;

        const raw = await this.queryPending(() => MiningContract.getUserPendingRewards());
        if (raw === null || !this.alive) return;
        if (raw === '0') {
            this.toast('暂无可领取的收益');
            return;
        }

        const ok = await this.showHarvestPopup('全部NFT', await this.eraRewards(raw), '收获后收益将转入钱包，所有NFT将继续保持挖矿状态');
        if (!ok || !this.alive) return;

        await this.runTx(() => MiningContract.claimAll(this.toastRoot), undefined, o => this.showClaimResult(o));
    }

    /** 合约查询待领取(最小单位); 失败时提示并返回 null。精度 / 币种来自服务端 10-7, 还没拿到时补查一次 */
    private async queryPending(query: () => Promise<string>): Promise<string | null> {
        this._busy = true;
        try {
            return await LoadingManager.run(async () => {
                const [total] = await Promise.all([
                    query(),
                    this._pending ? null : MiningServiceNet.queryMiningPendingReward()
                        .then(p => { if (this.alive) this.applyPending(p); })
                        .catch(e => console.warn('[MiningView] 查询代币精度失败:', e)),
                ]);
                return total;
            }, '正在查询收益');
        } catch (e: any) {
            console.warn('[MiningView] 合约查询待领取收益失败:', e);
            if (this.alive) this.toast(`查询待领取收益失败：${e?.message ?? e}`);
            return null;
        } finally {
            this._busy = false;
        }
    }

    /** 弹窗里显示的 ERA 收益; 精度未知时返回空 (只显示文字) */
    private async eraRewards(raw: string): Promise<MiningReward[]> {
        const amount = this.rawToAmount(raw);
        if (amount === null) return [];
        // 预制体 rewardIcons 没配图标时用这里加载的
        const frame = await ImageLoader.load(ERA_ICON_PATH).catch((): null => null);
        return [{ key: ERA_ICON_KEY, amount: Number(amount), frame }];
    }

    /** 合约返回的最小单位 -> 显示金额; 未知(含精度未知)返回 null */
    private rawToAmount(raw: string): string | null {
        const amount = formatTokenAmount(raw, this._pending?.decimals);
        return amount === '—' ? null : shortAmount(amount);
    }

    /** 执行一笔链上操作: 锁按钮 -> 钱包签名 -> 核验 -> 提示 -> 刷新 10-4 / 10-5 / 10-7 */
    private async runTx(
        send: () => Promise<MiningTxOutcome>,
        onSuccess?: () => void,
        showResult: (outcome: MiningTxOutcome) => void = o => this.toast(this.outcomeText(o)),
    ) {
        if (this._busy) return;
        this._busy = true;
        try {
            const outcome = await LoadingManager.run(async () => {
                const result = await send();
                if (result.status !== 'cancelled' && this.alive) {
                    // 更新 Loading 文字：show 换文字，hide 抵消计数
                    LoadingManager.show('正在刷新数据');
                    LoadingManager.hide();
                    await this.loadData();
                }
                return result;
            }, '处理中');
            if (!this.alive) return;
            showResult(outcome);
            if (outcome.status === 'cancelled') return;
            if (outcome.status === 'success' && onSuccess) onSuccess();
            else this.refreshList();
        } finally {
            this._busy = false;
        }
    }

    private outcomeText(o: MiningTxOutcome): string {
        const amount = this.claimedAmount(o);
        return amount === null ? o.message : `${o.message}，到账 ${amount} ${this._pending!.symbol}`;
    }

    /** 本次到账的显示金额; 未成功 / 没有领取事件 / 精度未知返回 null */
    private claimedAmount(o: MiningTxOutcome): string | null {
        if (o.status !== 'success' || !o.claimedRaw) return null;
        const amount = formatTokenAmount(o.claimedRaw, this._pending?.decimals);
        return amount === '—' ? null : shortAmount(amount);
    }

    /** 领取结果: 成功且金额明确时弹「恭喜获得」, 其余情况用文字提示 */
    private async showClaimResult(o: MiningTxOutcome) {
        const amount = this.claimedAmount(o);
        if (amount !== null && amount !== '0') {
            try {
                const [pop, icon] = await Promise.all([this.getGainPop(), ImageLoader.load(ERA_ICON_PATH)]);
                if (!this.alive) return;
                // 图标没加载到时不弹, 避免显示预制体里的默认道具图
                if (pop && icon) {
                    pop.node.setSiblingIndex(pop.node.parent!.children.length - 1);   // 置顶
                    pop.open([{ type: GainType.PROP, data: { id: this._pending!.symbol, icon, countText: amount } }]);
                    return;
                }
            } catch (e) {
                console.error('[MiningView] 打开恭喜获得弹窗失败:', e);
            }
        }
        this.toast(this.outcomeText(o));
    }

    private async getGainPop(): Promise<GainPop | null> {
        if (this._gainPop && isValid(this._gainPop.node)) return this._gainPop;
        const prefab = await util.resource.loadResource<Prefab>(GAIN_POP_PATH, Prefab);
        if (!prefab || !this.alive) return null;
        const node = instantiate(prefab);
        const pop = node.getComponent(GainPop);
        if (!pop) {
            console.error('[MiningView] gain-pop 预制体根节点缺少 GainPop 组件');
            node.destroy();
            return null;
        }
        node.active = false;
        this.toastRoot.addChild(node);
        return this._gainPop = pop;
    }

    // ================= 弹窗 (DialogManager) =================

    /** 收获确认弹窗: 内容由 HarvestContentTip 管理 */
    private showHarvestPopup(name: string, rewards: MiningReward[], tips: string): Promise<boolean> {
        if (!this.harvestTipPrefab) { console.error('[MiningView] 未设置 harvestTipPrefab'); return Promise.resolve(false); }

        const content = instantiate(this.harvestTipPrefab);
        // 预制体根节点没挂 HarvestContentTip 时补挂, 否则只会显示预制体里的静态文字
        const tip = content.getComponent(HarvestContentTip) ?? content.addComponent(HarvestContentTip);
        tip.tipsOne = tips;
        tip.setData({ name, rewards, isAll: false });

        return this.openConfirm({
            title: '收获确认',
            contentNode: content,
            confirmText: '确认收获',
            cancelText: '取消',
        });
    }

    /** 停止挖矿确认弹窗: 内容由 StopMiningTip 管理 */
    private showStopPopup(pet: MiningPet): Promise<boolean> {
        if (!this.stopTipPrefab) { console.error('[MiningView] 未设置 stopTipPrefab'); return Promise.resolve(false); }

        const content = instantiate(this.stopTipPrefab);
        const tip = content.getComponent(StopMiningTip);
        tip?.setData({ name: pet.name });

        return this.openConfirm({
            title: '停止挖矿',
            contentNode: content,
            confirmText: '确认停止',
            cancelText: '继续挖矿',
        });
    }

    /** 确认挖矿弹窗: 确认=true, 取消 / 点遮罩 / 点关闭=false (使用场景里已有的 ListPopup 节点) */
    private showMineConfirmPopup(pets: MiningPet[]): Promise<boolean> {
        if (!this.minePopupNode) { console.error('[MiningView] 未设置 minePopupNode'); return Promise.resolve(false); }

        const node = this.minePopupNode;
        if (!node.isValid) {
            console.error('[MiningView] minePopupNode 已被销毁');
            return Promise.resolve(false);
        }
        const popup = node.getComponent(ListPopup);
        if (!popup) {
            console.error('[MiningView] minePopupNode 上缺少 ListPopup 组件');
            return Promise.resolve(false);
        }

        return new Promise<boolean>(resolve => {
            let done = false;
            const finish = (v: boolean) => {
                if (done) return;
                done = true;
                this._popupOpen = false;
                resolve(v);
            };
            this._popupOpen = true;

            // 场景常驻节点: 关闭时只隐藏, 不销毁, 这样可以重复打开
            popup.destroyOnClose = false;

            // 用挖矿的 item 预制体覆盖 ListPopup 里配置的
            if (this.mineItemPrefab) popup.itemPrefab = this.mineItemPrefab;

            // 底部: 取消 / 确认
            let footer: Node | undefined;
            if (this.mineFooterPrefab) {
                footer = instantiate(this.mineFooterPrefab);
                const comp = footer.getComponent(ConfirmFooter);
                if (comp) {
                    comp.setData({
                        hint: '提示: 挖矿期间不可再次选取',
                        confirmText: '确认挖矿',
                        cancelText: '取消',
                        // 先标记确认, 再关闭 (close 会触发 onClose => finish(false), 此时已被忽略)
                        onConfirm: () => { finish(true); popup.close(); },
                        onCancel: () => popup.close(),
                    });
                } else {
                    console.error('[MiningView] mineFooterPrefab 根节点缺少 ConfirmFooter 组件');
                }
            }

            try {
                popup.show<ListItemData>({
                    title: '确认挖矿',
                    items: this.buildConfirmItems(pets),
                    emptyText: '未选择任何精灵',
                    footer,
                    onClose: () => finish(false),   // 点遮罩 / 关闭按钮 / 取消
                });
            } catch (e) {
                console.error('[MiningView] 打开确认弹窗失败 (检查 itemPrefab 是否已设置):', e);
                node.active = false;
                footer?.destroy();
                finish(false);
            }
        });
    }

    /** 把选中的精灵转成弹窗列表数据 (接口没有质押前的速度, 不传则不显示) */
    private buildConfirmItems(pets: MiningPet[]): ListItemData[] {
        return pets.map(pet => ({
            id: pet.id,
            title: pet.name,
            // 列表里已经加载过, 直接取缓存; 没有则保留预制体默认图
            icon: petImageSources(pet).map(s => ImageLoader.get(s)).find(f => !!f) ?? undefined,
            level: pet.level ?? 1,
            isUse: false,
            checkable: false,
        }));
    }

    /** 通过 DialogManager 打开确认框: 确认=true, 取消/点遮罩=false; 同时维护 _popupOpen */
    private async openConfirm(opts: ConfirmOptions): Promise<boolean> {
        this._popupOpen = true;
        try {
            return await DialogManager.show({ closeOnMask: true, ...opts });
        } finally {
            this._popupOpen = false;
        }
    }

    // ================= 提示 =================

    private get toastRoot(): Node {
        return this.popupRoot ?? find('Canvas') ?? this.node;
    }

    private toast(msg: string) {
        console.log('[MiningView]', msg);
        if (this.alive) util.message.showUpMessage(this.toastRoot, msg);
    }
}
