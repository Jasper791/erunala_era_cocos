import {
    _decorator, Button, Node, Prefab, Label, RichText, ScrollView, Layout, UITransform, Widget, instantiate,
} from 'cc';
import { Coin, CoinType } from '../../coin/coin';
import { MiningItem } from '../../../../script/mining/components/MiningItem';
import type { MiningPet } from '../../../../script/mining/components/MiningItem';
import { setFooterButton } from '../../../../script/mining/components/FooterButton';
import { BaseListItem } from '../../popup-summary/list-pupop/BaseListItem';

const { ccclass, property } = _decorator;

/** 屏幕放不下时, 精灵列表最少保留的高度 (约一项) */
const MIN_LIST_HEIGHT = 130;

/** 一种币的数量 */
export interface PoolAmount {
    coin: CoinType;
    /** 显示用金额字符串, 原样显示, 不转 Number (避免丢精度) */
    amount: string;
}

/** 矿池详情数据 */
export interface PoolDetailData {
    /** 矿池名称 */
    name: string;
    /** 挖矿产出的币种, 双币矿池传两个 */
    coins: CoinType[];
    /** 该矿池中正在挖矿的精灵 */
    pets: MiningPet[];
    /** 精灵数量上限, 不传则只显示当前数量 */
    maxCount?: number;
    /** 预计收益 (每小时), 未知时不传, 显示 "--" */
    expected?: PoolAmount[];
    /** 待收获, 未知时不传, 显示 "--" */
    pending?: PoolAmount[];
    /** 挖矿说明, 没有精灵在挖矿时代替列表显示 */
    description?: string;
}

export interface PoolDetailCallbacks {
    /** 点击某只精灵的「停挖」 */
    onStop?: (pet: MiningPet) => void;
    /** 点击某只精灵的「收获」 */
    onHarvest?: (pet: MiningPet) => void;
    /** 点击底部「一键停挖」 */
    onStopAll?: (pets: MiningPet[]) => void;
    /** 点击底部「选择挖矿精灵」 */
    onChoose?: () => void;
}

/**
 * 矿池详情内容 (挂在 pool-detail-content 预制体根节点)
 *
 * 只需在编辑器里拖 coinPrefab / mineItemPrefab, 其余节点不拖时按节点名自动查找。
 *
 * 作为 PopupDialog 的内容显示 (见 MiningPage.openDetail):
 *   PopupDialogManager.show({ title: '矿池详情', contentPrefabPath, fill: (node, popup) => {
 *       const content = node.getComponent(PoolDetailContent)!;
 *       content.setMaxHeight(popup.maxContentHeight);
 *       content.setData(data, { onStop, onHarvest, onChoose });
 *   } });
 */
@ccclass('PoolDetailContent')
export class PoolDetailContent extends BaseListItem<PoolDetailData> {

    // ===== 预制体 =====
    @property({ type: Prefab, tooltip: '币种图标预制体: coin' })
    coinPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '列表每一项的预制体: mine-item' })
    mineItemPrefab: Prefab | null = null;

    // ===== 节点 (可不拖) =====
    @property({ type: Node, tooltip: '「挖矿中」标签: banner/is-mining-tag' })
    miningTag: Node | null = null;

    @property({ type: Label, tooltip: '矿池名称: name' })
    nameLabel: Label | null = null;

    @property({ type: Node, tooltip: '挖矿产出的币种容器: reward-row/right' })
    coinWrap: Node | null = null;

    @property({ type: RichText, tooltip: '精灵数量: summary-row/right/summary-richtext' })
    summaryText: RichText | null = null;

    @property({ type: ScrollView, tooltip: '挖矿精灵列表: ScrollView' })
    scrollView: ScrollView | null = null;

    @property({ type: RichText, tooltip: '预计收益: Expected-Earnings-row/right/Expected-RichText' })
    expectedText: RichText | null = null;

    @property({ type: RichText, tooltip: '待收获: Awaiting-harvest-row/right/harvest-RichText' })
    harvestText: RichText | null = null;

    @property({ type: Node, tooltip: '挖矿说明 (空矿池时显示): description' })
    descNode: Node | null = null;

    @property({ type: RichText, tooltip: '挖矿说明正文: description 下的 RichText' })
    descText: RichText | null = null;

    @property({ type: Button, tooltip: '选择挖矿精灵按钮: footer/select-btn' })
    chooseBtn: Button | null = null;

    @property({ type: Button, tooltip: '一键停挖按钮: footer/stop-btn' })
    stopAllBtn: Button | null = null;

    @property({ tooltip: '列表每一项的间距' })
    itemSpacing = 10;

    private _items: MiningItem[] = [];
    private _cbs: PoolDetailCallbacks = {};
    private _chooseText: string | null = null;     // 按钮在预制体里的文字
    private _stopBound = false;
    private _maxHeight = 0;                        // 0 表示不限制
    private _listHeight = 0;                       // 列表在预制体里的高度

    protected onLoad() {
        // 每秒刷新挖矿时长, 节点隐藏时自动暂停
        this.schedule(this.refreshTime, 1);
    }

    // ================= 对外接口 =================

    /** 限制总高度: 放不下时缩短精灵列表, 保证底部按钮始终可见 */
    setMaxHeight(height: number) {
        this._maxHeight = height;
    }

    /** 由 ListPopup 调用 */
    updateContent(data: PoolDetailData) {
        this.setData(data);
    }

    /** 填充全部内容 (可在节点加入场景前调用, 也可重复调用刷新); cbs 不传则沿用上一次的 */
    setData(data: PoolDetailData, cbs: PoolDetailCallbacks = this._cbs) {
        this._data = data;
        this._cbs = cbs;
        this.bindNodes();
        const count = data.pets.length;

        if (this.miningTag) this.miningTag.active = count > 0;
        if (this.nameLabel) this.nameLabel.string = data.name;
        if (this.summaryText) {
            this.summaryText.string = `精灵数量:${data.maxCount === undefined ? count : `${count}/${data.maxCount}`}`;
        }
        this.renderCoins(data.coins);
        this.renderList(data.pets, cbs);
        this.setExpected(data.expected);
        this.setPending(data.pending);
        this.renderDescription(count === 0, data.description);
        this.renderChooseBtn(data.maxCount !== undefined && count >= data.maxCount);
        this.renderStopAllBtn(count > 0);
        this.fitList();
    }

    /** 单独刷新预计收益 (每小时) */
    setExpected(list?: PoolAmount[]) {
        this.bindNodes();
        if (this.expectedText) this.expectedText.string = this.formatAmounts(list, '/时');
    }

    /** 单独刷新待收获, 定时轮询时用, 不会重建列表 */
    setPending(list?: PoolAmount[]) {
        this.bindNodes();
        if (this.harvestText) this.harvestText.string = this.formatAmounts(list);
    }

    // ================= 渲染 =================

    private fitList() {
        const list = this.scrollView;
        const layout = this.getComponent(Layout);
        if (!list || !layout || this._maxHeight <= 0 || !list.node.active) return;

        const tf = list.getComponent(UITransform)!;
        if (!this._listHeight) this._listHeight = tf.height;
        const others = this.node.children.filter(n => n.active && n !== list.node);
        const used = others.reduce((sum, n) => sum + n.getComponent(UITransform)!.height + layout.spacingY, 0);
        const height = Math.min(this._listHeight, Math.max(MIN_LIST_HEIGHT, this._maxHeight - used));
        if (Math.abs(height - tf.height) < 0.5) return;   // 没变就不动, 保留列表的滚动位置

        tf.height = height;
        list.view?.getComponent(Widget)?.updateAlignment();
        list.content?.getComponent(Widget)?.updateAlignment();
        layout.updateLayout();
    }

    /** 币种: 先复用容器里已有的 coin, 不够再用预制体创建, 多余的隐藏 */
    private renderCoins(coins: CoinType[]) {
        const wrap = this.coinWrap;
        if (!wrap) return;

        coins.forEach((type, i) => {
            let node = wrap.children[i];
            if (!node) {
                if (!this.coinPrefab) {
                    console.error('[PoolDetailContent] 未设置 coinPrefab');
                    return;
                }
                node = instantiate(this.coinPrefab);
                wrap.addChild(node);
            }
            node.active = true;
            node.getComponent(Coin)?.setCoin(type);
        });
        for (let i = coins.length; i < wrap.children.length; i++) wrap.children[i].active = false;
    }

    private renderList(pets: MiningPet[], cbs: PoolDetailCallbacks) {
        const content = this.scrollView?.content;
        if (!content) {
            console.error('[PoolDetailContent] 未找到 ScrollView 的 content');
            return;
        }

        // 精灵没变 (定时刷新): 只更新文字, 不重建, 保留滚动位置
        if (pets.length > 0 && pets.length === this._items.length
            && pets.every((pet, i) => pet.id === this._items[i].data.id)) {
            pets.forEach((pet, i) => this._items[i].setData(pet, cbs));
            return;
        }

        for (const child of [...content.children]) child.destroy();
        content.removeAllChildren();
        this._items.length = 0;

        if (!this.mineItemPrefab) {
            console.error('[PoolDetailContent] 未设置 mineItemPrefab');
            return;
        }

        const layout = content.getComponent(Layout);
        if (layout) {
            layout.affectedByScale = true;   // 列表项有缩放, 按缩放后的高度排列
            layout.spacingY = this.itemSpacing;
        }

        const contentWidth = content.getComponent(UITransform)!.width;
        for (const pet of pets) {
            const node = instantiate(this.mineItemPrefab);
            const item = node.getComponent(MiningItem);
            if (!item) {
                console.error('[PoolDetailContent] mineItemPrefab 根节点缺少 MiningItem 组件');
                node.destroy();
                return;
            }
            // mine-item 宽 660, 本列表宽 600: 等比缩小, 避免两侧被 Mask 裁掉
            const scale = Math.min(1, contentWidth / node.getComponent(UITransform)!.width);
            node.setScale(scale, scale, 1);
            content.addChild(node);
            item.setData(pet, cbs);
            this._items.push(item);
        }

        // 未加入场景时由 Layout 在启用后自动排列
        if (this.node.activeInHierarchy) {
            layout?.updateLayout();
            this.scrollView!.scrollToTop(0);
        }
    }

    /** 精灵数量已满时置灰, 否则显示预制体里的文字 */
    private renderChooseBtn(full: boolean) {
        if (!this.chooseBtn) {
            console.error('[PoolDetailContent] 未找到按钮 footer/select-btn, 或节点上没有 Button 组件');
            return;
        }
        if (this._chooseText === null) {
            // 首次渲染: 记下原文字并绑定点击
            this._chooseText = this.chooseBtn.getComponentInChildren(Label)?.string ?? '';
            this.chooseBtn.node.on(Button.EventType.CLICK, () => this._cbs.onChoose?.(), this);
        }
        setFooterButton(this.chooseBtn, !full, full ? '精灵数量已满' : this._chooseText);
    }

    /** 没有精灵在挖矿时隐藏「一键停挖」 */
    private renderStopAllBtn(visible: boolean) {
        const btn = this.stopAllBtn;
        if (!btn) {
            console.error('[PoolDetailContent] 未找到按钮 footer/stop-btn, 或节点上没有 Button 组件');
            return;
        }
        if (!this._stopBound) {
            this._stopBound = true;
            btn.node.on(Button.EventType.CLICK, () => this._cbs.onStopAll?.(this._data.pets), this);
        }
        btn.node.active = visible;
    }

    /** 空矿池: 用「挖矿说明」代替列表和两行收益 */
    private renderDescription(empty: boolean, text = '') {
        if (this.scrollView) this.scrollView.node.active = !empty;
        for (const name of ['Expected-Earnings-row', 'Awaiting-harvest-row']) {
            const row = this.node.getChildByName(name);
            if (row) row.active = !empty;
        }
        if (this.descNode) this.descNode.active = empty && !!text;
        else if (empty) console.warn('[PoolDetailContent] 未找到挖矿说明节点 description');
        if (this.descText) this.descText.string = text;
    }

    private refreshTime() {
        this._items.forEach(item => item.refreshTime());
    }

    /** 例: 150 ERA/时、50 ERG/时 */
    private formatAmounts(list?: PoolAmount[], unit = ''): string {
        if (!list || list.length === 0) return '--';
        return list.map(({ coin, amount }) => `${amount} ${CoinType[coin]}${unit}`).join('、');
    }

    /** 编辑器里没拖引用时, 按预制体里的节点名查找 */
    private bindNodes() {
        const find = (path: string) => this.node.getChildByPath(path);
        this.miningTag ??= find('banner/is-mining-tag');
        this.nameLabel ??= find('name')?.getComponent(Label) ?? null;
        this.coinWrap ??= find('reward-row/right');
        this.summaryText ??= find('summary-row/right/summary-richtext')?.getComponent(RichText) ?? null;
        this.scrollView ??= find('ScrollView')?.getComponent(ScrollView) ?? null;
        this.expectedText ??= find('Expected-Earnings-row/right/Expected-RichText')?.getComponent(RichText) ?? null;
        this.harvestText ??= find('Awaiting-harvest-row/right/harvest-RichText')?.getComponent(RichText) ?? null;
        this.descNode ??= find('description');
        this.descText ??= this.descNode?.getComponentInChildren(RichText) ?? null;
        this.chooseBtn ??= find('footer/select-btn')?.getComponent(Button) ?? null;
        this.stopAllBtn ??= find('footer/stop-btn')?.getComponent(Button) ?? null;
    }
}
