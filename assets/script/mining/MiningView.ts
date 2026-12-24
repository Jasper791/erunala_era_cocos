import {
    _decorator, Component, Node, Prefab, instantiate, ScrollView, Button, Layout, Label, UITransform, Game, game,
    find, isValid,
} from 'cc';
import { coolingPet, idlePet, miningPet } from './components/MinePets';

// TODO: 按你项目里 Tabs.ts 实际存放的位置修改路径
import { Tabs } from './components/Tabs';
import { SelectMineItem } from './components/SelectMineItem';
import type { SelectMinePet } from './components/SelectMineItem';
// TODO: 按实际存放位置修改以下路径
import { HarvestContentTip, MiningReward } from './components/HarvestContentTip';
import { ConfirmOptions } from '../../resources/prefab-resource/popup-summary/confirm-dialog/ConfirmDialog';
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';
import MiningServiceNet from '../../serviceNet/MiningServiceNet';
import type { MiningPendingReward, MiningSummary } from '../../serviceNet/MiningServiceNet';
import MiningContract, { formatTokenAmount } from './MiningContract';
import type { MiningTxOutcome } from './MiningContract';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import { truncateAmount as shortAmount } from '../common/utils/number';
import { util } from '../../common/util/Util';
import { ImageLoader } from '../../common/util/resource/ImageLoader';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { EmptyTip } from '../../resources/prefab-resource/empty-tip/EmptyTip';
import { GainPop, GainType } from '../../resources/prefab-resource/gain-pop/GainPop';


const { ccclass, property } = _decorator;

type Tab = 'mining' | 'select' | 'cooling';

/** 页签顺序, 下标即 Tabs 的 type */
const TAB_BY_TYPE: Tab[] = ['mining', 'select', 'cooling'];
const TAB_TITLE: Record<Tab, string> = { mining: '挖矿中', select: '空闲中', cooling: '冷却中' };
const EMPTY_TEXT: Record<Tab, string> = {
    mining: '暂无挖矿', select: '暂无空闲的精灵', cooling: '暂无冷却中的精灵',
};
/** 三个标签之间的间距 */
const TAB_SPACING = 8;
/** 冷却到期后重查的最小间隔(ms), 服务端稍有延迟时避免每秒请求 */
const COOLING_RETRY = 5000;

/** 目前一次只能质押一个 (合约 stake 只接收一个 nftId) */
const MAX_STAKE_COUNT = 1;
/** 待领取收益刷新间隔(秒) */
const PENDING_INTERVAL = 15;
/** HarvestContentTip.rewardIcons 里 ERA 图标的 key */
const ERA_ICON_KEY = 'A';
/** 领取成功弹窗与 ERA 图标 (resources 下的路径) */
const GAIN_POP_PATH = 'prefab-resource/gain-pop/gain-pop';
const ERA_ICON_PATH = 'ui-resource/wallet/icon-ERA/spriteFrame';

@ccclass('MiningView')
export class MiningView extends Component {
    // ===== 顶部标签 (Tabs 预制体: 挖矿中 / 空闲中 / 冷却中) =====
    @property(Tabs) tabs: Tabs = null!;

    // ===== 列表 (三个页签共用一个 ScrollView 和 select-mine-item 预制体) =====
    @property({ type: ScrollView, tooltip: '共用的列表 ScrollView (PageBody 上的 ScrollView)' })
    scrollView: ScrollView = null!;
    @property({ type: Prefab, tooltip: '列表每一项: select-mine-item' }) selectItemPrefab: Prefab = null!;
    @property(Node) emptyNode: Node = null!;       // “暂无挖矿”皮卡丘

    // ===== 底部按钮 =====
    @property(Button) oneKeyBtn: Button = null!;   // 一键收获（挖矿中）
    @property(Button) startBtn: Button = null!;    // 挖矿（空闲中）

    // ===== 汇总 (可选, 不绑定则不显示) =====
    @property({ type: Label, tooltip: '可选: 钱包矿池待领取 (该钱包全部 NFT 的收益, 每 15 秒刷新)' })
    pendingLabel: Label | null = null;

    @property({ type: Label, tooltip: '可选: 质押数量 / 总算力 / 累计已领取' })
    summaryLabel: Label | null = null;

    // ===== 弹窗内容预制体 (通过 DialogManager 显示) =====
    @property({ type: Prefab, tooltip: '收获确认内容预制体: harvest-content-tip' })
    harvestTipPrefab: Prefab = null!;

    @property({ type: Node, tooltip: '弹窗挂载节点, 建议拖 Canvas (显示在最上层); 不填则挂在本节点下' })
    popupRoot: Node = null!;

    private _tab: Tab = 'mining';
    private _miningPets: SelectMinePet[] = [];      // 10-5 挖矿中
    private _bagPets: SelectMinePet[] = [];         // 10-4 空闲中 (可质押)
    private _coolingPets: SelectMinePet[] = [];     // 10-13 冷却中
    private _coolingLoading = false;
    private _coolingRetryAt = 0;
    private _pending: MiningPendingReward | null = null;   // 最近一次成功的待领取
    private _pendingLoading = false;
    private _selectedIds = new Set<string>();
    private _items: SelectMineItem[] = [];
    private _timer = 0;
    private _busy = false;          // 防止重复点击请求
    private _popupOpen = false;     // 弹窗打开中
    private _gainPop: GainPop | null = null;       // 恭喜获得弹窗, 首次领取成功时创建, 之后复用

    onLoad() {
        this.oneKeyBtn.node.on(Button.EventType.CLICK, this.onHarvestAll, this);
        this.startBtn.node.on(Button.EventType.CLICK, this.onStartMining, this);
        game.on(Game.EVENT_SHOW, this.reloadCooling, this);     // 切回前台时重查冷却
    }

    onDestroy() {
        game.off(Game.EVENT_SHOW, this.reloadCooling, this);
    }

    async start() {
        this.initTabs();
        this.switchTab('mining');

        if (!UserTokenManager.hasToken) {
            ToastManager.show('请先登录钱包');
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
                outcomes.forEach(o => ToastManager.show(`上次的交易: ${this.outcomeText(o)}`));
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
            this._items.forEach(i => i.node.activeInHierarchy && i.refreshTime());
            const now = Date.now();
            if (now >= this._coolingRetryAt && this._coolingPets.some(p => p.coolEndAt! <= now)) this.reloadCooling();
        }
    }

    /** 等待钱包 / 网络期间场景可能已切走 */
    private get alive(): boolean {
        return isValid(this) && isValid(this.node);
    }

    /** 顶部标签: 挖矿中 / 空闲中 / 冷却中 */
    private initTabs() {
        if (!this.tabs) {
            console.error('[MiningView] 未设置 tabs (Tabs 组件)');
            return;
        }
        const onClick = (tab: { type?: any }) => this.switchTab(TAB_BY_TYPE[tab.type as number]);
        this.tabs.setTabs(TAB_BY_TYPE.map((tab, type) => ({ title: TAB_TITLE[tab], type, onClick })), 0);

        // 预制体按两个标签设计; 标签栏左边是返回按钮, 三个标签要收紧间距才不会超出屏幕
        const wrap = this.tabs.content;
        const layout = wrap?.getComponent(Layout);
        const itemWidth = this.tabs.selectTemplate?.getComponent(UITransform)?.width;
        if (layout && itemWidth) {
            const count = TAB_BY_TYPE.length;
            layout.spacingX = TAB_SPACING;
            wrap.getComponent(UITransform)!.width = layout.paddingLeft + itemWidth * count + layout.spacingX * (count - 1);
        }
    }

    // ================= 数据 =================

    /** 刷新 10-4 空闲中、10-5 挖矿中、10-13 冷却中、10-7 汇总; 某个接口失败时保留它上一次的数据 */
    private async loadData() {
        const errors: string[] = [];
        const guard = <T>(p: Promise<T>): Promise<T | null> => p.catch((e: any): null => {
            console.error('[MiningView] 加载挖矿数据失败:', e);
            errors.push(e?.message ?? String(e));
            return null;
        });
        const [bag, positions, cooling, summary] = await Promise.all([
            guard(MiningServiceNet.queryAllAvailableElves()),
            guard(MiningServiceNet.queryAllMyElvesMining()),
            guard(MiningServiceNet.queryAllCoolingElves()),
            guard(MiningServiceNet.queryMiningSummary()),
        ]);
        if (!this.alive) return;

        if (bag) this._bagPets = bag.map(idlePet);
        if (positions) this._miningPets = positions.map(miningPet);
        if (cooling) this._coolingPets = cooling.map(coolingPet);
        if (summary) {
            this.applyPending(summary);
            this.renderSummary(summary);
        }
        if (errors.length > 0) ToastManager.show(`挖矿数据加载失败：${errors[0]}`);
    }

    /** 冷却到期 / 切回前台: 重查 10-13 和 10-4, 失败时保留原来的数据 */
    private async reloadCooling() {
        if (this._busy || this._popupOpen || this._coolingLoading || !UserTokenManager.hasToken) return;
        this._coolingLoading = true;
        try {
            const [cooling, bag] = await Promise.all([
                MiningServiceNet.queryAllCoolingElves(),
                MiningServiceNet.queryAllAvailableElves(),
            ]);
            if (!this.alive || this._busy) return;      // 交易流程自己会刷新
            this._coolingPets = cooling.map(coolingPet);
            this._bagPets = bag.map(idlePet);
            if (this._tab !== 'mining') this.refreshList();
        } catch (e) {
            console.warn('[MiningView] 刷新冷却列表失败:', e);
        } finally {
            this._coolingLoading = false;
            this._coolingRetryAt = Date.now() + COOLING_RETRY;
        }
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

    // ================= 标签 =================
    private switchTab(tab: Tab) {
        this._tab = tab;
        this._selectedIds.clear();
        this.oneKeyBtn.node.active = tab === 'mining';
        this.startBtn.node.active = tab === 'select';
        this.refreshList();
    }

    // ================= 列表 =================
    private getShowList(): SelectMinePet[] {
        if (this._tab === 'mining') return this._miningPets;
        if (this._tab === 'cooling') return this._coolingPets;
        return this._bagPets;
    }

    private refreshList() {
        const content = this.scrollView.content!;

        // 先销毁旧 item, 再清空
        for (const child of [...content.children]) child.destroy();
        content.removeAllChildren();
        this._items.length = 0;

        this.applyLayout(content);

        const list = this.getShowList();

        // 已选的精灵可能已不在列表或变为不可质押, 避免「看不见却仍被选中」
        for (const id of [...this._selectedIds]) {
            if (!list.some(p => p.id === id && p.canStake)) this._selectedIds.delete(id);
        }
        this.updateStartBtn();

        this.emptyNode.active = list.length === 0;
        this.emptyNode.getComponent(EmptyTip)?.setMessage(EMPTY_TEXT[this._tab]);

        for (const pet of list) {
            const node = instantiate(this.selectItemPrefab);
            content.addChild(node);

            const item = node.getComponent(SelectMineItem);
            if (!item) {
                console.error('[MiningView] selectItemPrefab 根节点缺少 SelectMineItem 组件');
                node.destroy();
                continue;
            }
            // 只有空闲中的可以勾选, 其它两个列表只展示
            item.setData(pet, this._selectedIds.has(pet.id), this._tab === 'select' ? {
                onCheckedChange: (it, checked) => this.onCheckedChange(it, checked),
                onDisabledClick: () => ToastManager.show(pet.reason || '暂不可质押'),
            } : {});
            this._items.push(item);
        }

        content.getComponent(Layout)?.updateLayout();
        this.scrollView.scrollToTop(0);
    }

    /** 勾选变化: 单选, 选中新的会自动取消上一个 */
    private onCheckedChange(item: SelectMineItem, checked: boolean) {
        const id = String(item.data.id);
        if (checked) {
            const previous = new Set(this._selectedIds);
            previous.delete(id);
            this._selectedIds.clear();
            this._selectedIds.add(id);
            for (const it of this._items) {
                if (it !== item && previous.has(String(it.data.id))) it.setChecked(false);
            }
        } else {
            this._selectedIds.delete(id);
        }
        this.updateStartBtn();
    }

    private updateStartBtn() {
        this.startBtn.interactable = this._selectedIds.size === MAX_STAKE_COUNT;
    }

    /** 三个页签都是纵向列表 */
    private applyLayout(content: Node) {
        const layout = content.getComponent(Layout);
        if (!layout) {
            console.error('[MiningView] scrollView.content 上缺少 Layout 组件');
            return;
        }
        layout.type = Layout.Type.VERTICAL;
        layout.resizeMode = Layout.ResizeMode.CONTAINER;
        layout.spacingY = 10;            // TODO: 按设计稿调整
        layout.paddingLeft = 0;
        layout.paddingRight = 0;
        layout.paddingBottom = 20;
    }

    // ================= 操作 =================

    /** 开始挖矿（空闲中页底部按钮）: 一次只质押一个 */
    private async onStartMining() {
        if (this._busy || this._popupOpen) return;
        if (this._selectedIds.size === 0) {
            ToastManager.show('请先选择要挖矿的精灵');
            return;
        }

        const pets = this._bagPets.filter(p => this._selectedIds.has(p.id));
        if (pets.length !== MAX_STAKE_COUNT) {
            ToastManager.show(pets.length === 0 ? '选中的精灵数据异常' : '目前一次只能质押一个');
            return;
        }
        const pet = pets[0];
        if (!pet.canStake) {
            ToastManager.show(pet.reason || '暂不可质押');
            return;
        }
        // 不再弹「确认挖矿」弹窗, 直接调用合约质押
        await this.runTx(
            () => MiningContract.stake(pet.id, this.popupParent),
            () => {
                this._selectedIds.clear();
                if (this._tab === 'mining') this.refreshList();
                else this.tabs.select(0);   // 跳回「挖矿中」, 会触发 switchTab('mining')
            },
        );
    }

    /** 一键收获: 先调合约 getUserPendingRewards 查待领取总额, 确认后调用合约 claimAll */
    private async onHarvestAll() {
        if (this._busy || this._popupOpen) return;

        const raw = await this.queryPending(() => MiningContract.getUserPendingRewards());
        if (raw === null || !this.alive) return;
        if (raw === '0') {
            ToastManager.show('暂无可领取的收益');
            return;
        }

        const ok = await this.showHarvestPopup('全部NFT', await this.eraRewards(raw), '收获后收益将转入钱包，所有NFT将继续保持挖矿状态');
        if (!ok || !this.alive) return;

        await this.runTx(() => MiningContract.claimAll(this.popupParent), undefined, o => this.showClaimResult(o));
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
            if (this.alive) ToastManager.show(`查询待领取收益失败：${e?.message ?? e}`);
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

    /** 执行一笔链上操作: 锁按钮 -> 钱包签名 -> 核验 -> 提示 -> 刷新 10-4 / 10-5 / 10-13 / 10-7 */
    private async runTx(
        send: () => Promise<MiningTxOutcome>,
        onSuccess?: () => void,
        showResult: (outcome: MiningTxOutcome) => void = o => ToastManager.show(this.outcomeText(o)),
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
        if (this.alive) ToastManager.show(this.outcomeText(o));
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
        this.popupParent.addChild(node);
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

    /** 通过 DialogManager 打开确认框: 确认=true, 取消/点遮罩=false; 同时维护 _popupOpen */
    private async openConfirm(opts: ConfirmOptions): Promise<boolean> {
        this._popupOpen = true;
        try {
            return await DialogManager.show({ closeOnMask: true, ...opts });
        } finally {
            this._popupOpen = false;
        }
    }

    /** 确认框、恭喜获得弹窗的父节点 */
    private get popupParent(): Node {
        return this.popupRoot ?? find('Canvas') ?? this.node;
    }
}
