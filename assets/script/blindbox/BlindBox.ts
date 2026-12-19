import {
    _decorator, Button, Color, Component, Enum, instantiate, isValid,
    Label, Node, RichText, Sprite, SpriteFrame,
} from 'cc';
import { BlindBoxPopup, BlindBoxResult, BlindBoxType, DrawCount } from './BlindBoxPopup';
import { BlindBoxOwnMap, canOpenPrize, fetchBlindBoxRecords } from './BlindBoxApi';
import BlindBoxOpen from './BlindBoxOpen';
import type { BlindBoxOpenOutcome, BlindBoxSent } from './BlindBoxOpen';
import { BlindeBoxProgress } from './BlindeBoxProgress';
import { buildRewardViews } from './BlindBoxReward';
import BlindBoxServiceNet from '../../serviceNet/BlindBoxServiceNet';
import type { BlindBoxOwnRecord } from '../../serviceNet/BlindBoxServiceNet';
import { util } from '../../common/util/Util';
import { addUint, compareUint } from '../common/utils/number';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';

const { ccclass, property } = _decorator;

function hasEnough(owned: string, count: number): boolean {
    return compareUint(owned, String(count)) >= 0;
}

/** 单个页签的配置 */
@ccclass('BlindBoxTab')
export class BlindBoxTab {
    @property({ displayName: '名称' })
    title: string = '';

    @property({ type: Enum(BlindBoxType), displayName: '盲盒类型' })
    type: BlindBoxType = BlindBoxType.EQUIP;

    @property({ type: SpriteFrame, displayName: '图标-未选中' })
    icon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '图标-选中' })
    iconSelected: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '消耗品图标' })
    costIcon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '页面背景图' })
    background: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '顶部数量图标', tooltip: '不配置则使用消耗品图标' })
    numIcon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '开启进度-背景图', tooltip: '不配置则保留弹窗原图' })
    progressBg: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '开启进度-盒子图', tooltip: '不配置则保留弹窗原图' })
    progressBox: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '开启进度-光图', tooltip: '不配置则保留弹窗原图' })
    progressGlow: SpriteFrame | null = null;
}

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

    @property({ type: Button, displayName: '拆1次按钮' })
    openOneBtn: Button | null = null;

    @property({ type: Button, displayName: '拆10次按钮' })
    openTenBtn: Button | null = null;

    @property({ type: RichText, displayName: '拆1次-消耗数量' })
    costOneNum: RichText | null = null;

    @property({ type: RichText, displayName: '拆10次-消耗数量' })
    costTenNum: RichText | null = null;

    @property({ type: Sprite, displayName: '拆1次-消耗图标' })
    costOneIcon: Sprite | null = null;

    @property({ type: Sprite, displayName: '拆10次-消耗图标' })
    costTenIcon: Sprite | null = null;

    @property({ type: Sprite, displayName: '页面背景', tooltip: 'blind/bg' })
    bgSprite: Sprite | null = null;

    @property({ type: Sprite, displayName: '顶部数量-图标', tooltip: 'body/blindbox-num/icon' })
    numIconSprite: Sprite | null = null;

    @property({ type: Label, displayName: '顶部数量-文字', tooltip: 'body/blindbox-num/num' })
    numLabel: Label | null = null;

    @property({ type: BlindBoxPopup, displayName: '结果弹窗' })
    popup: BlindBoxPopup | null = null;

    @property({ type: BlindeBoxProgress, displayName: '开启进度弹窗', tooltip: 'blind-progress-tip' })
    progress: BlindeBoxProgress | null = null;

    @property({ displayName: '进度弹窗最长等待(秒)', tooltip: '超时后关闭弹窗并提示交易仍在同步；0 表示一直等到玩家关闭' })
    progressTimeout: number = 300;

    private _items: Node[] = [];
    private _index: number = -1; // 0 精灵 1 装备 2 道具
    /** null 表示次数还没拿到 */
    private _own: BlindBoxOwnMap | null = null;
    private _myBoxes: BlindBoxOwnRecord[] = [];
    private _loading = false;
    private _drawing = false;

    get currentIndex(): number {
        return this._index;
    }

    onLoad() {
        // 进入页面时弹窗保持隐藏
        if (this.popup) this.popup.node.active = false;
        if (this.progress) this.progress.node.active = false;

        this.openOneBtn?.node.on(Button.EventType.CLICK, () => this._onClickOpen(1), this);
        this.openTenBtn?.node.on(Button.EventType.CLICK, () => this._onClickOpen(10), this);
    }

    /** 每次进入页面都重新获取次数 */
    onEnable() {
        this._loadOwn();
    }

    start() {
        this._buildTabs();
        this.selectTab(this.defaultIndex);
    }

    private async _loadOwn() {
        if (this._loading) return;
        this._loading = true;
        this._own = null;
        this._refreshCost();

        try {
            const records = await LoadingManager.run(() => fetchBlindBoxRecords(), '加载中');
            console.log('[BlindBox] 获取次数成功', records);
            if (!isValid(this, true)) return;
            this._setMyBoxes(records);
            this._refreshCost();
        } catch (err) {
            console.error('[BlindBox] 获取次数失败', err);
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
        this._refreshCost();
    }

    /** 当前页签类型可以开的盲盒，数量多的在前 */
    private _boxesOf(type: BlindBoxType): BlindBoxOwnRecord[] {
        return this._myBoxes
            .filter(record => canOpenPrize(record.boxIdText, type))
            .sort((a, b) => compareUint(this._own?.[b.boxIdText] ?? '0', this._own?.[a.boxIdText] ?? '0'));
    }

    /** 刷新顶部数量和两个按钮的消耗 */
    private _refreshCost() {
        const tab = this.tabList[this._index];
        if (!tab) return;

        const counts = this._own ? this._boxesOf(tab.type).map(box => this._own![box.boxIdText] ?? '0') : null;
        // 一次只能开同一种盲盒，按钮用数量最多的那种；顶部显示该类型的总数
        const own = counts ? counts[0] ?? '0' : null;
        this._setCost(this.costOneNum, this.costOneIcon, tab, own, 1);
        this._setCost(this.costTenNum, this.costTenIcon, tab, own, 10);
        if (this.numLabel) this.numLabel.string = counts ? counts.reduce(addUint, '0') : '--';
    }

    private _setCost(label: RichText | null, icon: Sprite | null, tab: BlindBoxTab, own: string | null, count: DrawCount) {
        this._setFrame(icon, tab.costIcon);
        if (!label) return;
        const countString = '<color=#00ff00>' + count + '</color>';
        label.string = own !== null
            ? `${own} ${countString}`
            : `<color=#00ff00>--</color> ${countString}`

    }

    private async _onClickOpen(count: DrawCount) {
        const tab = this.tabList[this._index];
        if (!tab || this._drawing || this.popup?.node.active || this.progress?.isShowing) return;

        const pendingTransaction = BlindBoxOpen.getPendingTransactions()[0];
        if (pendingTransaction) {
            this._drawing = true;
            try {
                const pending = await LoadingManager.run(
                    () => BlindBoxOpen.recheckPending(pendingTransaction.boxIdText), '正在查询上次开盒结果');
                if (pending?.status === 'success') {
                    await this._showRecovered(pendingTransaction.boxIdText, pending, tab);
                } else if (pending?.status === 'failed') {
                    util.message.showUpMessage(
                        this.node,
                        `${pending.reason || '上次开盒交易失败'}，现在可以重新开盒。`,
                    );
                } else {
                    const reason = pending?.reason ? `\n${pending.reason}` : '';
                    util.message.showUpMessage(
                        this.node,
                        `上次开盒仍未完成同步，请勿重复开盒。${reason}\n交易哈希：${pending?.transactionHash || pendingTransaction.transactionHash}`,
                    );
                }
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                util.message.showUpMessage(
                    this.node,
                    `查询上次开盒结果失败：${message}\n请勿重复开盒。\n交易哈希：${pendingTransaction.transactionHash}`,
                );
            } finally {
                this._drawing = false;
            }
            return;
        }

        // 次数没拿到时重新请求
        if (!this._own) {
            this._loadOwn();
            return;
        }

        const box = this._boxesOf(tab.type)[0];
        if (!box) {
            util.message.showUpMessage(this.node, `当前没有可开的「${tab.title}」`);
            return;
        }

        let boxIdText: string;
        try {
            boxIdText = this._getBoxIdText(box);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            util.message.showUpMessage(this.node, `持有盲盒数据无效：${message}`);
            return;
        }
        const owned = this._own[boxIdText] ?? '0';
        if (!hasEnough(owned, count)) {
            util.message.showUpMessage(this.node, `「${tab.title}」数量不足`);
            return;
        }

        if (!this.popup) {
            console.warn('[BlindBox] 请配置结果弹窗');
            return;
        }

        // 请求期间可能切换页签，这里固定住类型
        const { type, costIcon } = tab;
        this._drawing = true;
        try {
            const result = await this._draw(boxIdText, type, count);
            console.log('[BlindBox] 开盒结果', result);
            if (result && isValid(this, true)) {
                this._openPopup(boxIdText, type, count, result, costIcon);
            }
        } catch (err) {
            console.error('[BlindBox] 抽取失败', err);
            const message = err instanceof Error ? err.message : String(err);
            util.message.showUpMessage(this.node, `开盒失败：${message}`);
        } finally {
            this._drawing = false;
        }
    }

    /** 上次开盒超时、这次查到已成功：刷新数量并补上开盒结果 */
    private async _showRecovered(boxIdText: string, outcome: BlindBoxOpenOutcome, tab: BlindBoxTab) {
        const { type, costIcon } = tab;
        const ownedAfter = outcome.ownedAfter ?? '0';
        const items = await LoadingManager.run(async () => {
            await this._refreshAfterOpen(boxIdText, ownedAfter);
            return buildRewardViews(outcome.rewards, outcome.transactionHash, type);
        }, '正在加载奖励');
        if (!isValid(this, true)) return;
        if (!this.popup || items.length === 0) {
            util.message.showUpMessage(this.node, '上次开盒已确认，盲盒数量已刷新。');
            return;
        }
        this._openPopup(boxIdText, items[0].type ?? type, items.length >= 10 ? 10 : 1, {
            items,
            own: this._own?.[boxIdText] ?? ownedAfter,
        }, costIcon);
    }

    /**
     * 首次抽取和弹窗“再拆”共用：
     * 钱包签名期间显示 Loading，拿到哈希后显示开启进度弹窗并轮询结果，查到奖励后关闭弹窗返回结果。
     * 玩家关闭进度弹窗则停止轮询，交易留在待确认列表，下次点开盒时补查。
     */
    private async _draw(boxIdText: string, type: BlindBoxType, count: DrawCount): Promise<BlindBoxResult | null> {
        const owned = this._own?.[boxIdText] ?? '0';
        if (!hasEnough(owned, count)) return null;

        const sent = await LoadingManager.run(
            () => BlindBoxOpen.send(boxIdText, type, count, owned), '开盒中，请在钱包中确认');
        const outcome = await this._waitWithProgress(sent, type);
        if (!isValid(this, true)) return null;

        if (outcome.status === 'cancelled') {
            util.message.showUpMessage(this.node, '已停止等待，交易仍在链上执行。稍后再点击拆盲盒即可查看本次结果。');
            if (this.popup?.node.active) this.popup.close();
            return null;
        }
        if (outcome.status !== 'success') {
            const message = outcome.status === 'pending'
                ? `交易已提交，开盒结果仍在同步，请勿重复开盒。\n交易哈希：${outcome.transactionHash}`
                : `${outcome.reason || '开盒结果同步异常'}${outcome.status === 'error' ? '，请勿重复开盒' : ''}。\n交易哈希：${outcome.transactionHash}`;
            util.message.showUpMessage(this.node, message);
            if (outcome.status !== 'failed' && this.popup?.node.active) this.popup.close();
            return null;
        }

        return LoadingManager.run(() => this._loadRewards(boxIdText, type, outcome), '正在加载奖励');
    }

    /** 显示开启进度弹窗并轮询开盒结果；弹窗背景和盒子按盲盒类型切换 */
    private async _waitWithProgress(sent: BlindBoxSent, type: BlindBoxType): Promise<BlindBoxOpenOutcome> {
        const progress = this.progress;
        const timeout = this.progressTimeout > 0 ? this.progressTimeout * 1000 : 0;
        if (!progress) {
            console.warn('[BlindBox] 请配置开启进度弹窗，暂时用 Loading 代替');
            return LoadingManager.run(() => BlindBoxOpen.waitResult(sent, { timeout: timeout || 60000 }), '等待链上确认');
        }

        const tab = this.tabList.find(item => item.type === type);
        let closed = false;
        progress.show({
            background: tab?.progressBg,
            box: tab?.progressBox,
            glow: tab?.progressGlow,
            transactionHash: sent.transactionHash,
            onClose: () => { closed = true; },
            onCheckTask: hash => util.message.showUpMessage(this.node, `交易哈希：${hash}`),
        });
        try {
            return await BlindBoxOpen.waitResult(sent, {
                isCancelled: () => closed || !isValid(this, true),
                timeout,
            });
        } finally {
            if (!closed && isValid(progress, true)) progress.hide();
        }
    }

    /** 开盒成功：同步页面次数并生成奖励卡片 */
    private async _loadRewards(boxIdText: string, type: BlindBoxType, outcome: BlindBoxOpenOutcome): Promise<BlindBoxResult> {
        const ownedAfter = outcome.ownedAfter ?? '0';
        if (this._own) {
            this._own[boxIdText] = ownedAfter;
            this._refreshCost();
        }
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
            console.error('[BlindBox] 开盒成功后刷新持有数量失败', err);
        }
    }

    private _openPopup(
        boxIdText: string,
        type: BlindBoxType,
        count: DrawCount,
        result: BlindBoxResult,
        costIcon: SpriteFrame | null,
    ) {
        this.popup?.open({
            ...result,
            type,
            count,
            costIcon: costIcon ?? undefined,
            onAgain: (t, c) => this._draw(boxIdText, t, c),
        });
    }

    private _buildTabs() {
        const { tabs, itemTemplate } = this;
        if (!tabs || !itemTemplate) {
            console.warn('[BlindBox] 请配置 tabs 容器和 tabs-item 模板');
            return;
        }

        // 模板只用来克隆，不参与布局
        itemTemplate.removeFromParent();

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
        if (index < 0 || index >= this._items.length || index === this._index) return;
        this._index = index;

        const tab = this.tabList[index];
        this._items.forEach((item, i) => this._refreshItem(item, this.tabList[i], i === index));
        this._setFrame(this.bgSprite, tab.background, true);
        this._setFrame(this.numIconSprite, tab.numIcon ?? tab.costIcon, true);
        this._refreshCost();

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
    private _setFrame(sprite: Sprite | null | undefined, frame: SpriteFrame | null, keepSize = false) {
        if (!sprite || !frame) return;
        if (keepSize) sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame;
    }

    onDestroy() {
        // 模板已从场景树移除，需要手动销毁
        if (this._items.length > 0) this.itemTemplate?.destroy();
    }
}
