import {
    _decorator, Component, Node, Button, Prefab, ScrollView, find, instantiate, isValid,
} from 'cc';
import { CoinType } from '../../resources/prefab-resource/coin/coin';
import { MiningPoolItem } from '../../resources/prefab-resource/mining/MiningPoolItem';
import { PoolDetailContent } from '../../resources/prefab-resource/mining/pool-detail-content/PoolDetailContent';
import type { PoolAmount, PoolDetailData } from '../../resources/prefab-resource/mining/pool-detail-content/PoolDetailContent';
import { PopupDialogManager } from '../../resources/prefab-resource/popup-summary/PopupDialog/PopupDialogManager';
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import MiningServiceNet from '../../serviceNet/MiningServiceNet';
import type { MiningPool, MiningPoolDetail, MiningPosition, MiningRewardToken } from '../../serviceNet/MiningServiceNet';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import { util } from '../../common/util/Util';
import { ImageLoader } from '../../common/util/resource/ImageLoader';
import { truncateAmount } from '../common/utils/number';
import MiningContract, { formatTokenAmount } from './MiningContract';
import type { MiningTxOutcome } from './MiningContract';
import { elvesResourceId } from './components/MiningItem';
import type { MiningPet } from './components/MiningItem';
import { HarvestContentTip } from './components/HarvestContentTip';
import { StopMiningTip } from './components/StopMiningTip';
import { MineElvesPicker } from './components/MineElvesPicker';
import type { SelectMinePet } from './components/SelectMineItem';

const { ccclass, property } = _decorator;

/** 详情打开时的刷新间隔(秒) */
const DETAIL_INTERVAL = 15;
/** 合约单次批量上限 (MAX_BATCH) */
const MAX_BATCH = 20;

/** resources 下的路径 */
const DETAIL_PREFAB = 'prefab-resource/mining/pool-detail-content/pool-detail-content';
const HARVEST_TIP_PREFAB = 'prefab-resource/mining/harvest-content-tip';
const STOP_TIP_PREFAB = 'prefab-resource/mining/stop-mining-tip';
const ERA_ICON = 'ui-resource/wallet/icon-ERA/spriteFrame';

/**
 * 挖矿主页 (mine 场景), 挂在 Canvas 上
 *
 * 矿池位置完全由场景决定:
 *   ScrollView/view/content
 *     ├ item        <- 一屏
 *     │   ├ pool-1  <- 坑位, 里面放 mining-pool-item
 *     │   ├ pool-2 ...
 *     └ item-001 ...
 * 接口返回的矿池按顺序填入各屏的 pool-1、pool-2 ...; 坑位多了隐藏, 不够时复制第一屏。
 */
@ccclass('MiningPage')
export class MiningPage extends Component {
    @property({ type: ScrollView, tooltip: '矿池列表, 不填则查找 mainPage/ScrollView' })
    scrollView: ScrollView | null = null;

    @property({ type: Prefab, tooltip: '可选: mining-pool-item, 仅当坑位里没有放矿池时使用' })
    poolItemPrefab: Prefab | null = null;

    @property({ type: Button, tooltip: '返回按钮, 不填则查找 mainPage/footer/GoBack' })
    backBtn: Button | null = null;

    @property({ type: MineElvesPicker, tooltip: '选择精灵弹窗, 不填则查找 Canvas/SelectListPopup' })
    picker: MineElvesPicker | null = null;

    private _busy = false;                          // 加载 / 交易中, 防止重复点击
    private _popupOpen = false;                     // 确认框打开中
    private _polling = false;
    private _detail: MiningPoolDetail | null = null;
    private _content: PoolDetailContent | null = null;     // 打开中的矿池详情

    protected onLoad() {
        this.scrollView ??= find('Canvas/mainPage/ScrollView')?.getComponent(ScrollView) ?? null;
        this.backBtn ??= find('Canvas/mainPage/footer/GoBack')?.getComponent(Button) ?? null;
        this.backBtn?.node.on(Button.EventType.CLICK, () => util.scene.back(), this);

        // 选择弹窗常驻场景, 编辑器里忘了隐藏也不会一进来就弹出
        this.picker ??= find('Canvas/SelectListPopup')?.getComponent(MineElvesPicker) ?? null;
        if (this.picker) this.picker.node.active = false;

        this.renderPools([]);       // 数据回来前不显示占位矿池
    }

    protected async start() {
        if (!UserTokenManager.hasToken) {
            ToastManager.show('请先登录钱包');
            return;
        }
        await this.lock('加载中', () => this.loadPools());
        if (!this.alive) return;
        this.schedule(this.pollDetail, DETAIL_INTERVAL);

        // 恢复上次未确认的交易: 只查结果, 不重发
        const outcomes = await MiningContract.resumePending();
        if (!this.alive || outcomes.length === 0) return;
        outcomes.forEach(o => ToastManager.show(`上次的交易: ${o.message}`));
        await this.refreshAll();
    }

    /** 等待网络 / 钱包期间场景可能已切走 */
    private get alive(): boolean {
        return isValid(this) && isValid(this.node);
    }

    // ================= 首页矿池 =================

    private async loadPools() {
        const pools = await MiningServiceNet.queryMiningPoolList();
        if (!this.alive) return;
        this.renderPools(pools);
        if (pools.length === 0) ToastManager.show('暂无开放的矿池');
    }

    private renderPools(pools: MiningPool[]) {
        const content = this.scrollView?.content;
        if (!content) {
            console.error('[MiningPage] 未找到矿池列表 ScrollView');
            return;
        }

        const perPage = content.children.length > 0 ? this.slotsOf(content.children[0]).length : 0;
        if (perPage === 0) {
            console.error('[MiningPage] content 下没有找到 pool-1、pool-2 ... 坑位');
            return;
        }
        let slots = this.collectSlots(content);
        while (slots.length < pools.length) {
            content.addChild(instantiate(content.children[0]));
            slots = this.collectSlots(content);
        }

        slots.forEach((slot, i) => {
            const pool = pools[i];
            slot.active = !!pool;
            if (pool) this.renderPool(slot, pool, i);
        });
        // 整屏都没有矿池时隐藏, 避免底部多出空白
        for (const page of content.children) page.active = this.slotsOf(page).some(s => s.active);
    }

    private renderPool(slot: Node, pool: MiningPool, index: number) {
        let item = slot.getComponentInChildren(MiningPoolItem);
        if (!item && this.poolItemPrefab) {
            const node = instantiate(this.poolItemPrefab);
            slot.addChild(node);
            item = node.getComponent(MiningPoolItem);
        }
        if (!item) {
            console.error(`[MiningPage] ${slot.name} 里没有 mining-pool-item`);
            return;
        }
        item.setPool(pool, index);
        item.onClick = () => this.openDetail(pool.miningId);
    }

    private collectSlots(content: Node): Node[] {
        const slots: Node[] = [];
        content.children.forEach(page => slots.push(...this.slotsOf(page)));
        return slots;
    }

    /** 一屏内的坑位, 按 pool-后面的数字排序 */
    private slotsOf(page: Node): Node[] {
        const order = (n: Node) => Number(n.name.slice('pool-'.length));
        return page.children.filter(n => /^pool-\d+$/.test(n.name)).sort((a, b) => order(a) - order(b));
    }

    // ================= 矿池详情 =================

    private openDetail(miningId: string) {
        return this.lock('加载中', async () => {
            let detail: MiningPoolDetail;
            try {
                detail = await MiningServiceNet.queryMiningPoolDetail(miningId);
            } catch (e) {
                // 矿池可能已隐藏, 重新拉取首页
                this.loadPools().catch(err => console.warn('[MiningPage] 刷新矿池失败:', err));
                throw e;
            }
            if (!this.alive) return;

            let content: PoolDetailContent | null = null;
            const clear = () => {
                if (this._content !== content) return;   // 已经打开了另一个矿池
                this._content = null;
                this._detail = null;
            };
            const popup = await PopupDialogManager.show({
                title: '矿池详情',
                contentPrefabPath: DETAIL_PREFAB,
                paddingTop: 20,
                fill: (node, dialog) => {
                    content = node.getComponent(PoolDetailContent);
                    if (!content) throw new Error('pool-detail-content 根节点没有挂 PoolDetailContent');
                    content.setMaxHeight(dialog.maxContentHeight);
                    this._content = content;
                    this.applyDetail(detail);
                },
                onClose: clear,
            });
            if (!popup) {
                clear();
                throw new Error('打开矿池详情失败');
            }
        });
    }

    private applyDetail(detail: MiningPoolDetail) {
        const content = this._content;
        if (!content || !isValid(content)) return;
        this._detail = detail;
        content.setData(this.toDetailData(detail), {
            onStop: pet => this.onStop(pet),
            onHarvest: pet => this.onHarvest(pet),
            onStopAll: pets => this.onStopAll(pets),
            onChoose: () => this.openPicker(),
        });
    }

    private toDetailData(d: MiningPoolDetail): PoolDetailData {
        return {
            name: d.poolName,
            coins: d.rewardTokens.map(t => this.coinOf(t)).filter((c): c is CoinType => c !== undefined),
            pets: d.elvesList.map(e => this.toPet(e, d.serverTime)),
            maxCount: d.maxElves,
            expected: this.toAmounts(d.rewardTokens, t => t.expectedHourlyReward),
            pending: this.toAmounts(d.rewardTokens, t => t.pendingAmount),
            description: this.descriptionOf(d),
        };
    }

    private toPet(e: MiningPosition, serverTime?: number): MiningPet {
        const start = Number(e.startTime);
        const resourceId = e.elvesType != null ? String(e.elvesType) : elvesResourceId(e.tokenId);
        return {
            id: e.tokenId,
            name: e.name || `精灵 #${e.tokenId}`,
            level: e.level ?? undefined,
            type: 'pet',
            imageUrl: e.image || undefined,
            resourceId,
            isMining: true,
            // 换算成本机时间, 手机时钟不准时时长也正确
            startTime: serverTime ? Date.now() - Math.max(0, serverTime - start) * 1000 : start * 1000,
            power: e.power,
            pendingText: e.pendingAmount ? `${truncateAmount(e.pendingAmount)}ERA` : '--',
        };
    }

    private coinOf(token: MiningRewardToken): CoinType | undefined {
        return CoinType[token.symbol as keyof typeof CoinType];
    }

    /** 金额未知 (null) 的币种不显示 */
    private toAmounts(tokens: MiningRewardToken[], pick: (t: MiningRewardToken) => string | null | undefined): PoolAmount[] {
        const result: PoolAmount[] = [];
        for (const token of tokens) {
            const coin = this.coinOf(token);
            const amount = pick(token);
            if (coin !== undefined && amount) result.push({ coin, amount: truncateAmount(amount) });
        }
        return result;
    }

    private descriptionOf(d: MiningPoolDetail): string {
        const ranges = d.rewardTokens
            .filter(t => t.minHourlyReward && t.maxHourlyReward)
            .map(t => `${t.minHourlyReward}至${t.maxHourlyReward} ${t.symbol}`);
        const lines: string[] = [];
        if (ranges.length > 0) lines.push(`每小时预计产出 ${ranges.join('、')}`);
        if (d.description) lines.push(d.description);
        if (d.cooldownSeconds > 0) lines.push(`停挖冷却时间：${Math.round(d.cooldownSeconds / 360) / 10}小时`);
        return lines.join('\n');
    }

    // ================= 选择挖矿精灵 =================

    /** 在详情之上打开选择弹窗, 关闭后回到详情 */
    private openPicker() {
        return this.lock('加载中', async () => {
            if (!this.picker) throw new Error('SelectListPopup 上没有挂 MineElvesPicker 脚本');
            const d = this._detail;
            if (!d) return;
            if (!d.open) throw new Error('该套餐已关闭，只能停挖和领取');
            const free = d.maxStakeCount ?? (d.maxElves ?? MAX_BATCH) - d.elvesList.length;
            if (free <= 0) throw new Error('精灵数量已满');
            const limit = Math.min(free, d.maxBatch ?? MAX_BATCH, MAX_BATCH);
            await this.picker.open(d.miningId, pets => this.onStake(pets), limit);
        });
    }

    /** 质押选中的精灵: 成功后关闭选择弹窗回到详情, 否则刷新列表 */
    private onStake(pets: SelectMinePet[]) {
        const miningId = this._detail?.miningId;
        if (!miningId) return;
        const tokenIds = pets.map(p => p.id);
        return this.runTx(miningId, () => MiningContract.stakeBatch(miningId, tokenIds, this.popupParent), outcome => {
            if (outcome.status === 'success') this.picker?.close();
            else this.picker?.reload();
        });
    }

    /** 详情打开时定时刷新收益 */
    private async pollDetail() {
        const miningId = this._detail?.miningId;
        if (!miningId || this._polling || this._busy || this._popupOpen) return;
        this._polling = true;
        try {
            const detail = await MiningServiceNet.queryMiningPoolDetail(miningId);
            // 等待期间可能已关闭、换了矿池或开始交易
            if (this.alive && !this._busy && this._detail?.miningId === miningId) this.applyDetail(detail);
        } catch (e) {
            console.warn('[MiningPage] 刷新矿池详情失败, 保留上次的数据:', e);
        } finally {
            this._polling = false;
        }
    }

    // ================= 停挖 / 收获 =================

    private async onStop(pet: MiningPet) {
        const miningId = this._detail?.miningId;
        const stakingId = this.stakingIdOf(pet.id);
        if (!miningId || !stakingId) return;
        const ok = await this.confirm('停止挖矿', STOP_TIP_PREFAB, '确认停止', '继续挖矿', node => {
            node.getComponent(StopMiningTip)?.setData({ name: pet.name });
        });
        if (ok) await this.runTx(miningId, () => MiningContract.unstakeBatch(miningId, [{ stakingId, tokenId: pet.id }], this.popupParent));
    }

    private async onStopAll(pets: MiningPet[]) {
        const batch = pets.slice(0, MAX_BATCH);
        const stakes: { stakingId: string; tokenId: string }[] = [];
        for (const pet of batch) {
            const stakingId = this.stakingIdOf(pet.id);
            if (!stakingId) return;
            stakes.push({ stakingId, tokenId: pet.id });
        }
        const miningId = this._detail?.miningId;
        if (!miningId || stakes.length === 0) return;
        const name = pets.length > MAX_BATCH ? `前 ${MAX_BATCH} 只精灵` : `全部 ${batch.length} 只精灵`;
        const ok = await this.confirm('一键停挖', STOP_TIP_PREFAB, '确认停止', '继续挖矿', node => {
            node.getComponent(StopMiningTip)?.setData({ name });
        });
        if (ok) await this.runTx(miningId, () => MiningContract.unstakeBatch(miningId, stakes, this.popupParent));
    }

    /** 合约停挖 / 领取用的是质押记录 ID, 不是 tokenId */
    private stakingIdOf(tokenId: string): string | undefined {
        console.log('[MiningPage] stakingIdOf', tokenId, this._detail?.elvesList);
        const position = this._detail?.elvesList.find(e => e.tokenId === tokenId) as
            (MiningPosition & { stakingId?: string | number }) | undefined;
        const id = position?.stakingId;
        if (id === undefined || id === null || id === '') {
            ToastManager.show('缺少质押记录 ID，请刷新后重试');
            return undefined;
        }
        return String(id);
    }

    private async onHarvest(pet: MiningPet) {
        const miningId = this._detail?.miningId;
        const stakingId = this.stakingIdOf(pet.id);
        if (!miningId || !stakingId) return;
        const pending = this._detail?.elvesList.find(e => e.tokenId === pet.id)?.pendingAmount;
        if (pending && Number(pending) === 0) {
            ToastManager.show('该精灵暂无可领取的收益');
            return;
        }
        const frame = await ImageLoader.load(ERA_ICON);
        if (!this.alive) return;
        const ok = await this.confirm('收获确认', HARVEST_TIP_PREFAB, '确认收获', '取消', node => {
            const tip = node.getComponent(HarvestContentTip) ?? node.addComponent(HarvestContentTip);
            tip.setData({
                name: pet.name,
                rewards: pending ? [{ key: 'ERA', amount: Number(truncateAmount(pending)), frame }] : [],
            });
        });
        if (ok) await this.runTx(miningId, () => MiningContract.claim(miningId, { stakingId, tokenId: pet.id }, this.popupParent));
    }

    /** 打开确认框, 确认返回 true */
    private async confirm(
        title: string, prefabPath: string, confirmText: string, cancelText: string, fill: (node: Node) => void,
    ): Promise<boolean> {
        if (this._busy || this._popupOpen) return false;
        this._popupOpen = true;
        try {
            const prefab = await util.resource.loadResource<Prefab>(prefabPath, Prefab);
            if (!this.alive) return false;
            if (!prefab) {
                ToastManager.show('弹窗加载失败，请重试');
                return false;
            }
            const contentNode = instantiate(prefab);
            fill(contentNode);
            const ok = await DialogManager.show({ title, contentNode, confirmText, cancelText, closeOnMask: true });
            return ok && this.alive;
        } finally {
            this._popupOpen = false;
        }
    }

    /** 钱包签名 -> 核验 -> 刷新首页和详情 -> 提示; 取消签名时不调用 onDone */
    private runTx(miningId: string, send: () => Promise<MiningTxOutcome>, onDone?: (outcome: MiningTxOutcome) => void) {
        return this.lock('处理中', async () => {
            const outcome = await send();
            if (!this.alive) return;
            const message = await this.outcomeText(miningId, outcome);
            if (outcome.status !== 'cancelled') {
                await this.refreshAll();
                if (!this.alive) return;
                onDone?.(outcome);
            }
            if (this.alive) ToastManager.show(message);
        });
    }

    private async outcomeText(miningId: string, o: MiningTxOutcome): Promise<string> {
        if (o.status !== 'success' || !o.claimedRaw) return o.message;
        try {
            // 精度只能从 10-6 取, 未知时不显示金额
            const { decimals, symbol } = await MiningServiceNet.queryMiningPendingReward(miningId);
            const amount = formatTokenAmount(o.claimedRaw, decimals);
            return amount === '—' ? o.message : `${o.message}，到账 ${truncateAmount(amount)} ${symbol}`;
        } catch (e) {
            console.warn('[MiningPage] 查询代币精度失败:', e);
            return o.message;
        }
    }

    /** 刷新首页; 详情开着时一并刷新。失败只提示, 保留原来的内容 */
    private async refreshAll() {
        const miningId = this._detail?.miningId;
        try {
            const [pools, detail] = await Promise.all([
                MiningServiceNet.queryMiningPoolList(),
                miningId ? MiningServiceNet.queryMiningPoolDetail(miningId) : null,
            ]);
            if (!this.alive) return;
            this.renderPools(pools);
            if (detail && this._detail?.miningId === miningId) this.applyDetail(detail);
        } catch (e: any) {
            console.warn('[MiningPage] 刷新失败:', e);
            if (this.alive) ToastManager.show(`刷新失败：${e?.message ?? e}`);
        }
    }

    // ================= 通用 =================

    /** 显示 Loading 并锁住其它操作, 出错时提示 */
    private async lock(text: string, task: () => Promise<void>) {
        if (this._busy || this._popupOpen) return;
        this._busy = true;
        try {
            await LoadingManager.run(task, text);
        } catch (e: any) {
            console.error('[MiningPage]', e);
            if (this.alive) ToastManager.show(e?.message ?? String(e));
        } finally {
            this._busy = false;
        }
    }

    /** 合约确认框的父节点 */
    private get popupParent(): Node {
        return find('Canvas') ?? this.node;
    }
}
