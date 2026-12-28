import {
    _decorator, Button, Color, Component, Enum, instantiate, isValid,
    Label, Node, Prefab, ScrollView, Sprite, SpriteFrame,
} from 'cc';
import { BlindBoxType } from './BlindBoxTypes';
import type { BlindBoxResult, DrawCount } from './BlindBoxTypes';
import { BlindBoxOwnMap, canOpenPrize, fetchBlindBoxRecords, getPrizeTypes, loadPrizeTypes } from './BlindBoxApi';
import BlindBoxOpen from './BlindBoxOpen';
import type { BlindBoxOpenOutcome } from './BlindBoxOpen';
import { buildRewardViews } from './BlindBoxReward';
import BlindBoxServiceNet from '../../serviceNet/BlindBoxServiceNet';
import type { BlindBoxOwnRecord } from '../../serviceNet/BlindBoxServiceNet';
import ContractHelper from '../common/ContractHelper';
import { util } from '../../common/util/Util';
import { addUint, compareUint } from '../common/utils/number';
import { BlindboxRecordItem } from '../../resources/prefab-resource/blindbox/blindbox-record-item/BlindboxRecordItem';
import { BlindboxBuyPop } from '../../resources/prefab-resource/blindbox/buy-blindbox/BlindboxBuyPop';
import { BlindBoxResultPage } from '../../resources/prefab-resource/blindbox/box-result/BlindBoxResultPage';
import { BlindOpen } from '../../resources/prefab-resource/blindbox/open-box-pop/BlindOpen';
import { EmptyTip } from '../../resources/prefab-resource/empty-tip/EmptyTip';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { WALLET_REJECTED_TEXT } from '../../common/util/WalletError';

const { ccclass, property } = _decorator;

/** 带交易哈希的提示内容多，停留久一点 */
const LONG_TOAST = { duration: 4 };

const TYPE_NAMES: Record<number, string> = {
    [BlindBoxType.SPIRIT]: '精灵',
    [BlindBoxType.EQUIP]: '装备',
    [BlindBoxType.PROP]: '道具',
    [BlindBoxType.HERO]: '英雄',
};

function errorText(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

/** 按名称查找后代节点，包含未激活的节点 */
function findNode(root: Node, name: string): Node | null {
    for (const child of root.children) {
        const found = child.name === name ? child : findNode(child, name);
        if (found) return found;
    }
    return null;
}

function hasEnough(owned: string, count: number): boolean {
    return compareUint(owned, String(count)) >= 0;
}

/** 单个页签的配置 */
@ccclass('BlindBoxTab')
export class BlindBoxTab {
    @property({ displayName: '名称' })
    title: string = '';

    @property({ displayName: '全部盲盒', tooltip: '勾选后显示所有类型，忽略下面的盲盒类型' })
    showAll: boolean = false;

    @property({ type: Enum(BlindBoxType), displayName: '盲盒类型' })
    type: BlindBoxType = BlindBoxType.EQUIP;

    @property({ type: SpriteFrame, displayName: '图标-未选中' })
    icon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '图标-选中' })
    iconSelected: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '消耗品图标' })
    costIcon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '拆盒页面-背景图', tooltip: '不配置则用预制体原图' })
    progressBg: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '拆盒页面-盒子图', tooltip: '不配置则用预制体原图' })
    progressBox: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '拆盒页面-光图', tooltip: '不配置则用预制体原图' })
    progressGlow: SpriteFrame | null = null;
}

/**
 * 盲盒页面：进入后显示我的盲盒列表，点哪一行就拆哪个盲盒。
 * 拆盒流程：点“拆盲盒” → 拆盒页面 blind-open（静止）→ 点拆1次 / 拆N次（N 为合约的单次上限）后播放动画
 *   → 成功后显示结果页 blinde-box-result；取消或异常时停止动画，留在拆盒页面。
 * 列表、标题、数量、页签、空提示和三个弹窗没有拖引用时，会按场景里的节点名自动查找。
 */
@ccclass('BlindBox')
export class BlindBox extends Component {
    /** 切换事件名，回调参数为页签下标 */
    static readonly TAB_CHANGED = 'blindbox-tab-changed';

    @property({ type: Node, displayName: 'tabs 容器' })
    tabs: Node | null = null;

    @property({ type: Node, displayName: 'tabs-item 模板' })
    itemTemplate: Node | null = null;

    @property({ type: SpriteFrame, displayName: '页签底图-未选中' })
    tabBg: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '页签底图-选中' })
    tabBgSelected: SpriteFrame | null = null;

    @property({ displayName: '文字描边-未选中' })
    outlineColor: Color = new Color(60, 70, 100, 255);

    @property({ displayName: '文字描边-选中' })
    outlineColorSelected: Color = new Color(140, 80, 0, 255);

    @property({ type: [BlindBoxTab], displayName: '页签列表' })
    tabList: BlindBoxTab[] = [];

    @property({ displayName: '默认选中下标' })
    defaultIndex: number = 0;

    @property({ type: ScrollView, displayName: '盲盒列表', tooltip: 'PageBody' })
    listView: ScrollView | null = null;

    @property({ type: Prefab, displayName: '列表项预制体', tooltip: 'blindbox-record-item；不配置则克隆列表里预放的那一项' })
    recordPrefab: Prefab | null = null;

    @property({ type: Label, displayName: '列表标题', tooltip: 'summary-wrap/Label' })
    titleLabel: Label | null = null;

    @property({ type: Label, displayName: '可拆总数', tooltip: 'summary-wrap/Label-001' })
    numLabel: Label | null = null;

    @property({ type: EmptyTip, displayName: '空提示', tooltip: '场景里的 EmptyTip，当前页签没有盲盒时显示' })
    emptyTip: EmptyTip | null = null;

    @property({ type: Button, displayName: '购买盲盒按钮' })
    buyBtn: Button | null = null;

    @property({ type: BlindboxBuyPop, displayName: '购买弹窗' })
    buyPop: BlindboxBuyPop | null = null;

    @property({ type: BlindOpen, displayName: '拆盒页面', tooltip: '场景里的 blind-open' })
    openPage: BlindOpen | null = null;

    @property({ type: BlindBoxResultPage, displayName: '结果页', tooltip: '场景里的 blinde-box-result' })
    resultPage: BlindBoxResultPage | null = null;

    @property({ displayName: '拆盒最长等待(秒)', tooltip: '超时后关闭拆盒页面并提示交易仍在同步；0 表示一直等到玩家关闭' })
    progressTimeout: number = 300;

    private _items: Node[] = [];
    /** -1 表示没有页签，此时显示全部盲盒 */
    private _index: number = -1;
    private _rows: BlindboxRecordItem[] = [];
    private _recordTemplate: Node | null = null;
    /** null 表示次数还没拿到 */
    private _own: BlindBoxOwnMap | null = null;
    private _myBoxes: BlindBoxOwnRecord[] = [];
    private _loading = false;
    private _drawing = false;
    /** 正在等钱包签名；玩家此时可以关掉拆盒页面，但不能再发起一笔 */
    private _sending = false;

    get currentIndex(): number {
        return this._index;
    }

    private get _tab(): BlindBoxTab | null {
        return this.tabList[this._index] ?? null;
    }

    private get _busy(): boolean {
        return this._drawing || this._sending || !!this.openPage?.isShowing || !!this.resultPage?.isShowing;
    }

    onLoad() {
        this._bindNodes();
        // 进入页面时只显示列表
        if (this.buyPop) this.buyPop.node.active = false;
        if (this.openPage) this.openPage.node.active = false;
        if (this.resultPage) this.resultPage.node.active = false;

        this.buyBtn?.node.on(Button.EventType.CLICK, this._onClickBuy, this);
    }

    /** 每次进入页面都重新获取我的盲盒 */
    onEnable() {
        this._loadOwn();
    }

    start() {
        this._buildTabs();
        this.selectTab(this.defaultIndex);
    }

    /** 没拖引用的节点按名称查找 */
    private _bindNodes() {
        const page = this.node.parent ?? this.node;
        const summary = findNode(this.node, 'summary-wrap');
        this.tabs = this.tabs || findNode(this.node, 'tabs');
        this.itemTemplate = this.itemTemplate || (this.tabs && findNode(this.tabs, 'tabs-item'));
        this.listView = this.listView || this.getComponentInChildren(ScrollView);
        this.titleLabel = this.titleLabel || (summary?.getChildByName('Label')?.getComponent(Label) ?? null);
        this.numLabel = this.numLabel || (summary?.getChildByName('Label-001')?.getComponent(Label) ?? null);
        this.emptyTip = this.emptyTip || this.getComponentInChildren(EmptyTip);
        this.buyPop = this.buyPop || page.getComponentInChildren(BlindboxBuyPop);
        this.openPage = this.openPage || page.getComponentInChildren(BlindOpen);
        this.resultPage = this.resultPage || page.getComponentInChildren(BlindBoxResultPage);

        // 列表里预放的那一项只当模板用
        const placed = this.listView?.content?.getChildByName('blindbox-record-item') ?? null;
        placed?.removeFromParent();
        if (this.recordPrefab) placed?.destroy();
        else this._recordTemplate = placed;
    }

    private _toast(message: string) {
        ToastManager.show(message);
    }

    private async _loadOwn() {
        if (this._loading) return;
        this._loading = true;
        this._own = null;
        this._refresh();

        try {
            const records = await LoadingManager.run(() => fetchBlindBoxRecords(), '加载中');
            if (!isValid(this, true)) return;
            this._setMyBoxes(records);
            this._refresh();
            await this._recoverMissing();
        } catch (err) {
            console.error('[BlindBox] 获取我的盲盒失败', err);
            if (isValid(this, true)) ToastManager.show(`获取我的盲盒失败：${errorText(err)}`);
        } finally {
            this._loading = false;
        }
    }

    private _setMyBoxes(records: BlindBoxOwnRecord[]) {
        this._myBoxes = records;
        const own: BlindBoxOwnMap = {};
        for (const record of records) {
            own[record.boxIdText] = record.countText;
        }
        this._own = own;
    }

    private _getBoxIdText(record: BlindBoxOwnRecord): string {
        const boxIdText = String(record.boxId);
        if (!/^(0|[1-9]\d*)$/.test(boxIdText) || record.boxIdText !== boxIdText) {
            throw new Error('9-7 盲盒记录的 boxId 与 boxIdText 不一致');
        }
        return boxIdText;
    }

    private async _refreshMyBoxesAfterOpen(boxIdText: string, ownedAfter: string) {
        const refreshed = await fetchBlindBoxRecords();
        const oldRecord = this._myBoxes.find(record => record.boxIdText === boxIdText);
        const refreshedIndex = refreshed.findIndex(record => record.boxIdText === boxIdText);
        const refreshedRecord = refreshedIndex >= 0 ? refreshed[refreshedIndex] : null;
        const refreshedCount = refreshedRecord?.countText ?? '0';
        const count = compareUint(refreshedCount, ownedAfter) > 0 ? ownedAfter : refreshedCount;
        const records = refreshed.filter(record => record.boxIdText !== boxIdText);

        if (count !== '0') {
            const source = refreshedRecord || oldRecord;
            if (source) {
                const updated = { ...source, count, countText: count };
                if (refreshedIndex >= 0) records.splice(refreshedIndex, 0, updated);
                else records.unshift(updated);
            }
        }
        this._setMyBoxes(records);
        this._refresh();
    }

    /** 当前页签下的盲盒，顺序与服务端一致 */
    private _visibleBoxes(): BlindBoxOwnRecord[] {
        const tab = this._tab;
        if (!tab || tab.showAll) return this._myBoxes;
        return this._myBoxes.filter(record => canOpenPrize(record.boxIdText, tab.type));
    }

    /** 列表项按哪种类型显示底图和图标：类型页签用页签的类型，“全部”用盲盒的第一个奖品类型 */
    private _styleTypeOf(boxIdText: string): BlindBoxType | null {
        const tab = this._tab;
        if (tab && !tab.showAll) return tab.type;
        return getPrizeTypes(boxIdText)[0] ?? null;
    }

    /** 某个奖品类型对应的页签，图标和进度弹窗的图片都从这里取 */
    private _tabOf(type: BlindBoxType): BlindBoxTab | undefined {
        return this.tabList.find(tab => !tab.showAll && tab.type === type);
    }

    /** 刷新标题、总数、列表、空提示 */
    private _refresh() {
        const boxes = this._own ? this._visibleBoxes() : [];
        if (this.titleLabel) this.titleLabel.string = this._tab?.title || '全部盲盒';
        if (this.numLabel) {
            const total = this._own ? boxes.map(box => box.countText).reduce(addUint, '0') : '--';
            this.numLabel.string = `可拆共${total}个`;
        }
        this._renderList(boxes);
        this._refreshEmptyTip(boxes.length === 0);
    }

    /** 当前页签没有盲盒时显示空提示；数据还没拿到（加载中或请求失败）时不显示 */
    private _refreshEmptyTip(isEmpty: boolean) {
        if (!this.emptyTip) return;
        const visible = !!this._own && isEmpty;
        if (visible) {
            const tab = this._tab;
            const typeName = tab && !tab.showAll ? TYPE_NAMES[tab.type] ?? '' : '';
            this.emptyTip.setMessage(`暂无${typeName}盲盒`);
        }
        this.emptyTip.node.active = visible;
    }

    /** 复用已有的行，多余的隐藏 */
    private _renderList(boxes: BlindBoxOwnRecord[]) {
        boxes.forEach((box, i) => {
            const row = this._rows[i] ?? this._createRow();
            if (!row) return;
            row.node.active = true;
            row.setData(box, this._styleTypeOf(box.boxIdText), record => this._onClickRecord(record));
        });
        this._rows.slice(boxes.length).forEach(row => { row.node.active = false; });
    }

    private _createRow(): BlindboxRecordItem | null {
        const content = this.listView?.content;
        const source = this.recordPrefab ?? this._recordTemplate;
        if (!content || !source) {
            console.warn('[BlindBox] 请配置盲盒列表和列表项预制体');
            return null;
        }
        const node = instantiate(source as Node);
        // 预制体上没挂脚本时自动补上
        const row = node.getComponent(BlindboxRecordItem) ?? node.addComponent(BlindboxRecordItem);
        content.addChild(node);
        this._rows.push(row);
        return row;
    }

    /** 打开购买弹窗，买完刷新我的盲盒 */
    private _onClickBuy() {
        if (this._busy) return;
        if (!this.buyPop) {
            console.warn('[BlindBox] 请配置购买弹窗');
            return;
        }
        void this.buyPop.show(() => { void this._loadOwn(); });
    }

    /** 点击列表里某个盲盒的“拆盲盒” */
    private async _onClickRecord(record: BlindBoxOwnRecord) {
        if (this._sending) ToastManager.show('上一次拆盒还在等待钱包确认');
        if (this._busy) return;
        this._drawing = true;
        try {
            const boxIdText = this._getBoxIdText(record);
            // 上次的交易还没有结果时只补查，不重复发交易
            const pending = BlindBoxOpen.getPendingTransactions().find(item => item.boxIdText === boxIdText);
            if (pending) {
                await this._recover(pending);
                return;
            }
            const type = await this._resolveType(boxIdText);
            if (type === null || !isValid(this, true)) return;
            // 上限在合约上可以调整，每次打开都重新查
            await LoadingManager.run(() => BlindBoxOpen.loadMaxCount(boxIdText), '加载中');
            if (isValid(this, true)) this._showOpenPage(boxIdText, type);
        } catch (err) {
            console.error('[BlindBox] 打开拆盒页面失败', err);
            if (isValid(this, true)) ToastManager.show(errorText(err));
        } finally {
            this._drawing = false;
        }
    }

    /** 合约开盒必须指定奖品类型：类型页签用页签的类型，“全部”用盲盒自己的类型 */
    private async _resolveType(boxIdText: string): Promise<BlindBoxType | null> {
        const tab = this._tab;
        if (tab && !tab.showAll) return tab.type;

        if (getPrizeTypes(boxIdText).length === 0) {
            await LoadingManager.run(() => loadPrizeTypes([boxIdText]), '加载中');
        }
        const types = getPrizeTypes(boxIdText);
        if (types.length === 1) return types[0] as BlindBoxType;
        if (types.length === 0) throw new Error('没有查到该盲盒的奖品类型，请稍后重试');
        // 类型决定抽哪个奖池，不能替玩家选
        const names = types.map(type => TYPE_NAMES[type] ?? `类型${type}`).join('、');
        if (isValid(this, true)) ToastManager.show(`该盲盒可开出${names}，请切换到对应页签再拆`);
        return null;
    }

    /** 查询上次没等到结果的开盒交易；silent 时只在成功后显示结果 */
    private async _recover(
        pending: { boxIdText: string; type: BlindBoxType; count: DrawCount; transactionHash: string },
        silent = false,
    ) {
        const { boxIdText, type, count, transactionHash } = pending;
        const outcome = await LoadingManager.run(
            () => BlindBoxOpen.recheckPending(boxIdText), '正在查询上次开盒结果');
        if (!isValid(this, true)) return;
        if (outcome?.status === 'success') {
            await this._showRecovered(boxIdText, outcome, type, count);
        } else if (silent) {
            console.warn('[BlindBox] 上次开盒还没有结果', transactionHash, outcome?.reason);
        } else if (outcome?.status === 'failed') {
            ToastManager.show(`${outcome.reason || '上次开盒交易失败'}，现在可以重新开盒。`);
        } else {
            const reason = outcome?.reason ? `\n${outcome.reason}` : '';
            ToastManager.show(`上次开盒仍未完成同步，请勿重复开盒。${reason}\n交易哈希：${transactionHash}`, LONG_TOAST);
        }
    }

    /** 已拆完的盲盒不在列表里，点不到，进入页面时主动补查它的结果 */
    private async _recoverMissing() {
        const pending = BlindBoxOpen.getPendingTransactions().find(item => !this._own?.[item.boxIdText]);
        if (!pending || this._busy) return;
        this._drawing = true;
        try {
            await this._recover(pending, true);
        } catch (err) {
            console.error('[BlindBox] 补查开盒结果失败', err);
        } finally {
            this._drawing = false;
        }
    }

    /** 上次开盒超时、这次查到已成功：刷新数量并补上开盒结果 */
    private async _showRecovered(boxIdText: string, outcome: BlindBoxOpenOutcome, type: BlindBoxType, count: DrawCount) {
        await LoadingManager.run(async () => {
            const result = await this._loadRewards(boxIdText, type, outcome);
            if (isValid(this, true)) await this._showResult(boxIdText, type, count, result);
        }, '正在加载奖励');
    }

    // ================= 拆盒 =================

    /** 打开拆盒页面，盒子和光静止，等玩家点拆1次 / 拆N次 */
    private _showOpenPage(boxIdText: string, type: BlindBoxType, fade = true) {
        if (!this.openPage) throw new Error('场景里没有找到拆盒页面 blind-open');
        const tab = this._tabOf(type);
        this.openPage.open({
            own: this._own?.[boxIdText] ?? '0',
            maxCount: BlindBoxOpen.getMaxCount(boxIdText),
            background: tab?.progressBg,
            box: tab?.progressBox,
            glow: tab?.progressGlow,
            costIcon: tab?.costIcon,
            fade,
            onDraw: count => { void this._draw(boxIdText, type, count); },
            onCheckTask: hash => ToastManager.show(`交易哈希：${hash}`, LONG_TOAST),
        });
    }

    private async _showResult(boxIdText: string, type: BlindBoxType, count: DrawCount, result: BlindBoxResult) {
        const page = this.resultPage;
        if (!page) throw new Error('场景里没有找到结果页 blinde-box-result');
        await page.prepare();
        if (!isValid(this, true)) return;
        await page.open({
            result,
            count,
            type,
            costIcon: this._tabOf(type)?.costIcon,
            onAgain: again => { void this._drawAgain(boxIdText, type, again); },
        });
    }

    /** 结果页点“再拆N次”：回到拆盒页面并直接开始 */
    private async _drawAgain(boxIdText: string, type: BlindBoxType, count: DrawCount) {
        try {
            // 从结果页直接切回来，淡入会露出下面的列表
            this._showOpenPage(boxIdText, type, false);
            await this._draw(boxIdText, type, count);
        } catch (err) {
            console.error('[BlindBox] 再次拆盒失败', err);
            if (isValid(this, true)) ToastManager.show(errorText(err));
        }
    }

    /**
     * 拆盒页面点“拆1次 / 拆N次”：播放动画 → 钱包签名（显示 Loading）→ 轮询结果 → 加载奖励 → 显示结果页。
     * 取消签名、交易失败或报错时停止动画，留在拆盒页面可以重试。
     * 玩家中途关闭页面则停止等待，已广播的交易留在待确认列表，下次点该盲盒时补查。
     */
    private async _draw(boxIdText: string, type: BlindBoxType, count: DrawCount) {
        const page = this.openPage;
        const owned = this._own?.[boxIdText] ?? '0';
        if (!page || this._sending || this._drawing || !hasEnough(owned, count)) return;

        let closed = false;
        let opened = false;   // 已确认开盒成功
        const isClosed = () => closed || !isValid(this, true);
        page.startDraw('请在钱包中确认开盒', () => { closed = true; });
        try {
            this._sending = true;
            // 调用合约期间显示 Loading，拿到交易哈希后关闭，改由页面上的动画和提示表示进度
            const sent = await LoadingManager.run(
                () => BlindBoxOpen.send(boxIdText, type, count, owned), '开盒中，请在钱包中确认',
            ).finally(() => { this._sending = false; });
            if (!isClosed()) page.setTransaction(sent.transactionHash);

            const outcome = await BlindBoxOpen.waitResult(sent, {
                isCancelled: isClosed,
                timeout: this.progressTimeout > 0 ? this.progressTimeout * 1000 : 0,
            });
            if (!isValid(this, true)) return;
            if (outcome.status !== 'success') {
                this._onDrawFailed(page, outcome);
                return;
            }

            opened = true;
            // 结果已经拿到，加载奖励期间不让关闭，避免玩家看不到结果
            page.setTip('正在加载奖励');
            page.lockClose();
            const result = await this._loadRewards(boxIdText, type, outcome);
            if (!isValid(this, true)) return;
            // 等结果页淡入完再关拆盒页面，避免露出下面的列表
            await this._showResult(boxIdText, type, count, result);
            page.hide();
        } catch (err) {
            console.error('[BlindBox] 开盒失败', err);
            if (!isValid(this, true)) return;
            if (opened) {
                // 盲盒已经拆掉了，不能提示失败，否则玩家会重复拆
                page.hide();
                ToastManager.show('开盒成功，但奖励显示失败，请到背包查看');
                return;
            }
            if (!closed) {
                page.stopDraw();
                // 发交易前会重新查上限，页面打开期间合约改过的话在这里更新按钮
                page.setMaxCount(BlindBoxOpen.getMaxCount(boxIdText));
            }
            // 关掉页面后再在钱包里取消，不用提示
            if (ContractHelper.isRejected(err)) {
                if (!closed) ToastManager.show(WALLET_REJECTED_TEXT);
            } else {
                ToastManager.show(`开盒失败：${errorText(err)}`);
            }
        }
    }

    /** 没拿到奖励：交易失败可以重试；还在同步或结果异常时关闭页面，避免重复开盒 */
    private _onDrawFailed(page: BlindOpen, outcome: BlindBoxOpenOutcome) {
        const hash = `交易哈希：${outcome.transactionHash}`;
        switch (outcome.status) {
            case 'cancelled':
                ToastManager.show('已停止等待，交易仍在链上执行。稍后再点击该盲盒即可查看本次结果。');
                return;
            case 'failed':
                page.stopDraw();
                ToastManager.show(`${outcome.reason || '开盒交易失败'}。\n${hash}`, LONG_TOAST);
                return;
            case 'pending':
                page.hide();
                ToastManager.show(`交易已提交，开盒结果仍在同步，请勿重复开盒。\n${hash}`, LONG_TOAST);
                return;
            default:
                page.hide();
                ToastManager.show(`${outcome.reason || '开盒结果同步异常'}，请勿重复开盒。\n${hash}`, LONG_TOAST);
        }
    }

    /** 开盒成功：同步页面次数并生成奖励卡片 */
    private async _loadRewards(boxIdText: string, type: BlindBoxType, outcome: BlindBoxOpenOutcome): Promise<BlindBoxResult> {
        const ownedAfter = outcome.ownedAfter ?? '0';
        BlindBoxServiceNet.queryOpenLogPage();
        await this._refreshAfterOpen(boxIdText, ownedAfter);

        const items = await buildRewardViews(outcome.rewards, outcome.transactionHash, type);
        return {
            items: items.length > 0 ? items : [{ type: null, name: '开盒成功，请到背包查看', data: null }],
            own: this._own?.[boxIdText] ?? ownedAfter,
        };
    }

    /** 刷新持有数量；失败不影响展示开盒结果 */
    private async _refreshAfterOpen(boxIdText: string, ownedAfter: string) {
        try {
            await this._refreshMyBoxesAfterOpen(boxIdText, ownedAfter);
        } catch (err) {
            console.error('[BlindBox] 开盒成功后刷新持有数量失败，先按本次消耗更新', err);
            if (!isValid(this, true)) return;
            this._setMyBoxes(this._myBoxes
                .map(box => box.boxIdText === boxIdText ? { ...box, count: ownedAfter, countText: ownedAfter } : box)
                .filter(box => box.countText !== '0'));
            this._refresh();
        }
    }

    private _buildTabs() {
        const { tabs, itemTemplate } = this;
        if (!tabs || !itemTemplate) {
            console.warn('[BlindBox] 请配置 tabs 容器和 tabs-item 模板');
            return;
        }

        // 模板只用来克隆，不参与布局
        itemTemplate.removeFromParent();
        if (this.tabList.length === 0) console.warn('[BlindBox] 页签列表为空，只显示全部盲盒');

        this.tabList.forEach((data, i) => {
            const item = instantiate(itemTemplate);
            item.name = `tabs-item-${i}`;
            item.active = true;

            const label = item.getChildByName('Label')?.getComponent(Label);
            if (label) label.string = data.title;

            // 节点销毁时监听会自动移除
            item.on(Node.EventType.TOUCH_END, () => this.selectTab(i), this);

            tabs.addChild(item);
            this._items.push(item);
        });
    }

    /** 切换页签，也可以在其他脚本里调用 */
    selectTab(index: number) {
        if (index < 0 || index >= this._items.length || this._drawing) return;
        // 列表没拿到时，点页签重新请求
        if (!this._own) this._loadOwn();
        if (index === this._index) return;
        this._index = index;

        this._items.forEach((item, i) => this._refreshItem(item, this.tabList[i], i === index));
        this._refresh();
        this.listView?.scrollToTop();

        this.node.emit(BlindBox.TAB_CHANGED, index);
    }

    private _refreshItem(item: Node, data: BlindBoxTab, selected: boolean) {
        const bg = item.getChildByName('bg')?.getComponent(Sprite);
        this._setFrame(bg, selected ? this.tabBgSelected : this.tabBg);

        const icon = item.getChildByName('icon')?.getComponent(Sprite);
        this._setFrame(icon, selected ? data.iconSelected ?? data.icon : data.icon);

        const label = item.getChildByName('Label')?.getComponent(Label);
        if (label) {
            label.enableOutline = true;
            label.outlineColor = selected ? this.outlineColorSelected : this.outlineColor;
        }
    }

    /** 没配置图片时保留原来的图；keepSize 为 true 时不随图片改变节点大小 */
    private _setFrame(sprite: Sprite | null | undefined, frame: SpriteFrame | null | undefined, keepSize = false) {
        if (!sprite || !frame) return;
        if (keepSize) sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame;
    }

    onDestroy() {
        // 模板已从场景树移除，需要手动销毁
        for (const template of [this.itemTemplate, this._recordTemplate]) {
            if (template && isValid(template, true) && !template.parent) template.destroy();
        }
    }
}