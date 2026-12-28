import {
    _decorator, BlockInputEvents, Button, Component, EditBox, instantiate, Label, Layout,
    Node, Prefab, ScrollView, Sprite, Tween, tween, UIOpacity, UITransform, Vec3,
} from 'cc';
import { BlindboxItem } from '../blindbox-item/BlindboxItem';
import { LoadingManager } from '../../loading/LoadingManager';
import { util } from '../../../../common/util/Util';
import { ToastManager } from '../../toast/ToastManager';
import { formatBlindBoxAmount, loadBlindBoxPrice } from '../../../../script/blindbox/BlindBoxPrice';
import type { BlindBoxPrice } from '../../../../script/blindbox/BlindBoxPrice';
import BlindBoxPurchase from '../../../../script/blindbox/BlindBoxPurchase';
import { loadFirstIcon } from '../../../../script/blindbox/BlindBoxReward';
import { PopupAdapter } from '../../../../script/common/PopupAdapter';
import ContractHelper from '../../../../script/common/ContractHelper';
import { shortAmount } from '../../../../script/common/TokenBalance';
import { formatUnits } from '../../../../script/common/utils/number';
import BlindBoxServiceNet from '../../../../serviceNet/BlindBoxServiceNet';
import type { BlindBoxListItem } from '../../../../serviceNet/BlindBoxServiceNet';
import UserTokenManager from '../../../../serviceNet/mgr/UserTokenManager';
const { ccclass, property } = _decorator;

/** 数据没加载完或加载失败时的占位 */
const PLACEHOLDER = '--';

function isSoldOut(box: BlindBoxListItem): boolean {
    return box.soldOut === true || String(box.remainingStock) === '0';
}

/**
 * 盲盒购买弹窗：列表来自 9-4，选中后用 9-11 查单价，购买由玩家钱包签名。
 * 只需要拖“盲盒卡片预制体”，其他节点没拖时按预制体里的路径自动查找。
 *
 *   buyPop.show(() => 刷新我的盲盒());
 */
@ccclass('BlindboxBuyPop')
export class BlindboxBuyPop extends Component {
    @property({ type: Prefab, displayName: '盲盒卡片预制体', tooltip: 'blindbox-item' })
    itemPrefab: Prefab | null = null;

    @property({ displayName: '单次最多购买数量', tooltip: '服务端有更小的上限或库存不足时，以更小的为准' })
    maxCount: number = 99;

    @property({ type: Node, tooltip: 'mask，点击关闭' })
    mask: Node | null = null;

    @property({ type: Node, tooltip: 'panel' })
    panel: Node | null = null;

    @property({ type: ScrollView, tooltip: 'select-goods-wrap/ScrollView' })
    listView: ScrollView | null = null;

    @property({ type: Label, tooltip: 'info-item-coin/value/coin-text' })
    coinLabel: Label | null = null;

    @property({ type: Sprite, tooltip: 'info-item-coin/value/coin-icon' })
    coinIcon: Sprite | null = null;

    @property({ type: Label, tooltip: 'info-item-price/price' })
    priceLabel: Label | null = null;

    @property({ type: EditBox, tooltip: 'info-item-num/InputWrap/EditBox' })
    countInput: EditBox | null = null;

    @property({ type: Button, tooltip: 'info-item-num/InputWrap/plus-button' })
    plusBtn: Button | null = null;

    @property({ type: Button, tooltip: 'info-item-num/InputWrap/minus-button' })
    minusBtn: Button | null = null;

    @property({ type: Label, tooltip: 'footer/total/Label-001' })
    totalLabel: Label | null = null;

    @property({ type: Label, tooltip: 'footer/balance' })
    balanceLabel: Label | null = null;

    @property({ type: Button, tooltip: 'footer/buy-button' })
    buyBtn: Button | null = null;

    private _items: BlindboxItem[] = [];
    private _boxes: BlindBoxListItem[] = [];
    private _selected: BlindBoxListItem | null = null;
    /** 选中盲盒的单价，加载完成前不能购买 */
    private _price: BlindBoxPrice | null = null;
    private _count = 1;
    private _onPurchased: (() => void) | null = null;
    private _buying = false;
    /** 每次打开或关闭时加一，用于丢弃过期的列表请求 */
    private _session = 0;
    private _opacity: UIOpacity | null = null;
    /** panel 在编辑器里的原始位置，动画以它为基准 */
    private _panelPos = new Vec3();
    /** 正在播放关闭动画 */
    private _closing = false;

    onLoad() {
        this._bindNodes();
        // 手机键盘弹起时保持面板宽度；要在记录 panel 位置之前
        if (!this.getComponent(PopupAdapter)) this.addComponent(PopupAdapter);
        this._opacity = this.getComponent(UIOpacity) || this.addComponent(UIOpacity);
        if (this.panel) this._panelPos.set(this.panel.position);
        this.mask?.on(Node.EventType.TOUCH_END, this.close, this);
        this.buyBtn?.node.on(Button.EventType.CLICK, this._onClickBuy, this);
        this.plusBtn?.node.on(Button.EventType.CLICK, () => this._setCount(this._count + 1), this);
        this.minusBtn?.node.on(Button.EventType.CLICK, () => this._setCount(this._count - 1), this);
        this.countInput?.node.on(EditBox.EventType.EDITING_DID_ENDED, this._commitCount, this);
        // 避免点击面板空白处时穿透到 mask 导致弹窗关闭
        if (this.panel && !this.panel.getComponent(BlockInputEvents)) this.panel.addComponent(BlockInputEvents);
        // 清掉编辑器里预放的占位节点
        this.listView?.content?.destroyAllChildren();
    }

    onDestroy() {
        this._stopTween();
    }

    /** 没拖引用的节点按路径查找 */
    private _bindNodes() {
        const root = this.node;
        const info = 'panel/content/info';
        const footer = 'panel/content/footer';
        const get = <T extends Component>(path: string, type: new (...args: any[]) => T): T | null =>
            root.getChildByPath(path)?.getComponent(type) ?? null;

        this.mask = this.mask || root.getChildByPath('mask');
        this.panel = this.panel || root.getChildByPath('panel');
        this.listView = this.listView || get('panel/content/select-goods-wrap/ScrollView', ScrollView);
        this.coinLabel = this.coinLabel || get(`${info}/info-item-coin/value/coin-text`, Label);
        this.coinIcon = this.coinIcon || get(`${info}/info-item-coin/value/coin-icon`, Sprite);
        this.priceLabel = this.priceLabel || get(`${info}/info-item-price/price`, Label);
        this.countInput = this.countInput || get(`${info}/info-item-num/InputWrap/EditBox`, EditBox);
        this.plusBtn = this.plusBtn || get(`${info}/info-item-num/InputWrap/plus-button`, Button);
        this.minusBtn = this.minusBtn || get(`${info}/info-item-num/InputWrap/minus-button`, Button);
        this.totalLabel = this.totalLabel || get(`${footer}/total/Label-001`, Label);
        this.balanceLabel = this.balanceLabel || get(`${footer}/balance`, Label);
        this.buyBtn = this.buyBtn || get(`${footer}/buy-button`, Button);
    }

    /** 打开弹窗并重新获取盲盒列表；购买成功或交易已提交后调用 onPurchased */
    async show(onPurchased?: () => void) {
        if (this._buying) return;
        this.node.active = true;
        this._onPurchased = onPurchased ?? null;
        const session = ++this._session;
        this._boxes = [];
        this._renderList();
        this._select(null);
        this._playOpen();

        try {
            const list = await LoadingManager.run(() => BlindBoxServiceNet.queryBoxList(), '加载中');
            console.log('blindbox list', list)
            if (!this.isValid || session !== this._session) return;
            this._boxes = list.filter(box => box.isOpen !== false);
            this._renderList();
            this._select(this._boxes.find(box => !isSoldOut(box)) ?? this._boxes[0] ?? null);
            if (this._boxes.length === 0) ToastManager.show('暂无可购买的盲盒');
        } catch (err) {
            console.error('[BlindboxBuyPop] 获取盲盒列表失败', err);
            if (this.isValid && session === this._session) ToastManager.show(`获取盲盒列表失败：${this._errorText(err)}`);
        }
    }

    /** 关闭弹窗（购买进行中不允许关闭） */
    close() {
        if (this._buying || this._closing) return;
        this._session++;
        this._selected = null;
        this._onPurchased = null;
        this._playClose(() => { this.node.active = false; });
    }

    // ================= 盲盒列表 =================

    /** 复用已有的卡片，多余的隐藏 */
    private _renderList() {
        const content = this.listView?.content;
        if (!content || !this.itemPrefab) {
            console.warn('[BlindboxBuyPop] 请配置盲盒卡片预制体');
            return;
        }
        this._boxes.forEach((box, i) => {
            const item = this._items[i] ?? this._createItem(content);
            item.node.active = true;
            item.setData(box, () => this._onClickItem(box));
        });
        this._items.slice(this._boxes.length).forEach(item => { item.node.active = false; });

        content.getComponent(Layout)?.updateLayout();
        this.listView!.stopAutoScroll();
        this.listView!.scrollToLeft(0);
    }

    private _createItem(content: Node): BlindboxItem {
        const node = instantiate(this.itemPrefab!);
        const item = node.getComponent(BlindboxItem) ?? node.addComponent(BlindboxItem);
        // 横向 Layout 只排 x，这里让卡片在 content 里垂直居中
        const ui = content.getComponent(UITransform)!;
        node.setPosition(0, (0.5 - ui.anchorY) * ui.height, 0);
        content.addChild(node);
        this._items.push(item);
        return item;
    }

    private _onClickItem(box: BlindBoxListItem) {
        if (!this._buying && box !== this._selected) this._select(box);
    }

    private _select(box: BlindBoxListItem | null) {
        this._selected = box;
        this._price = null;
        this._items.forEach((item, i) => item.setSelected(!!box && this._boxes[i] === box));
        this._refreshInfo();
        this._setCount(1);
        if (this.balanceLabel) this.balanceLabel.string = `可用余额:${PLACEHOLDER}`;
        if (box) void this._loadPrice(box);
    }

    // ================= 单价、合计、余额 =================

    private async _loadPrice(box: BlindBoxListItem) {
        try {
            const price = await loadBlindBoxPrice(box);
            // 等待期间可能已关闭弹窗或选了别的盲盒
            if (!this.isValid || box !== this._selected) return;
            this._price = price;
            this._refreshInfo();
            this._setCount(this._count);   // 拿到单次上限后重新限制数量
            void this._loadCoinIcon(box, price.symbol);
            void this._loadBalance(box, price);
        } catch (err) {
            console.warn('[BlindboxBuyPop] 盲盒价格加载失败', err);
            if (this.isValid && box === this._selected) ToastManager.show(`价格加载失败：${this._errorText(err)}`);
        }
    }

    private async _loadCoinIcon(box: BlindBoxListItem, symbol: string) {
        const known = symbol === 'ERA' || symbol === 'ERG';
        const frame = known ? await loadFirstIcon([`ui-resource/common/icon-${symbol}`]) : undefined;
        if (!this.isValid || box !== this._selected || !this.coinIcon || !frame) return;
        this.coinIcon.sizeMode = Sprite.SizeMode.CUSTOM;
        this.coinIcon.spriteFrame = frame;
        this.coinIcon.node.active = true;
    }

    /** 余额只用于展示，查询失败不影响购买；付款前会再检查 */
    private async _loadBalance(box: BlindBoxListItem, price: BlindBoxPrice) {
        try {
            if (!price.isMainCoin && !price.tokenAddress) throw new Error('缺少支付代币地址');
            const raw = await ContractHelper.balanceOf(
                UserTokenManager.address, price.isMainCoin ? undefined : price.tokenAddress);
            if (!this.isValid || box !== this._selected || !this.balanceLabel) return;
            this.balanceLabel.string = `可用余额:${shortAmount(formatUnits(raw, price.decimals))}${price.symbol}`;
        } catch (err) {
            console.warn('[BlindboxBuyPop] 余额查询失败', err);
        }
    }

    /** 数量上限取配置、库存、服务端单次上限中最小的 */
    private get _limit(): number {
        const limits = [this.maxCount, Number(this._selected?.remainingStock ?? NaN), this._price?.maxCount ?? NaN];
        return Math.max(1, Math.min(...limits.filter(n => n > 0)));
    }

    /** 设置购买数量，超出范围时取边界值，并刷新输入框、加减按钮和合计 */
    private _setCount(count: number) {
        const limit = this._limit;
        this._count = Math.min(limit, Math.max(1, count));
        if (this.countInput) this.countInput.string = String(this._count);
        if (this.plusBtn) this.plusBtn.interactable = this._count < limit;
        if (this.minusBtn) this.minusBtn.interactable = this._count > 1;
        this._refreshTotal();
    }

    /** 提交手动输入的数量，不是数字时恢复原来的值 */
    private _commitCount() {
        const count = parseInt(this.countInput?.string ?? '', 10);
        this._setCount(isNaN(count) ? this._count : count);
    }

    private _refreshInfo() {
        const price = this._price;
        if (this.coinLabel) this.coinLabel.string = price ? price.symbol || '未知代币' : PLACEHOLDER;
        if (this.coinIcon) this.coinIcon.node.active = false;   // 图标加载完再显示
        if (this.priceLabel) this.priceLabel.string = price ? formatBlindBoxAmount(price, 1) : PLACEHOLDER;
        this._refreshTotal();
        this._refreshBuyBtn();
    }

    private _refreshTotal() {
        if (!this.totalLabel) return;
        this.totalLabel.string = this._price ? formatBlindBoxAmount(this._price, this._count) : PLACEHOLDER;
    }

    private _refreshBuyBtn() {
        if (!this.buyBtn) return;
        const soldOut = !!this._selected && isSoldOut(this._selected);
        this.buyBtn.interactable = !this._buying && !!this._price && !soldOut;
        const label = this.buyBtn.getComponentInChildren(Label);
        if (label) label.string = soldOut ? '已售罄' : '购买';
    }

    // ================= 购买 =================

    private async _onClickBuy() {
        const box = this._selected;
        const price = this._price;
        if (this._buying || !box || !price || isSoldOut(box)) return;
        this._commitCount();
        const count = this._count;

        this._buying = true;
        this._refreshBuyBtn();
        // 报价核对、授权、签名、等待结果和提示都在 purchase 里，不会抛错
        const submitted = await BlindBoxPurchase.purchase(box, count, price);
        if (!this.isValid) return;
        this._buying = false;

        if (submitted) {
            const onPurchased = this._onPurchased;
            this.close();
            onPurchased?.();
            return;
        }
        // 失败时保留弹窗方便重试；价格可能已变化，重新取一次
        this._price = null;
        this._refreshInfo();
        void this._loadPrice(box);
    }

    // ================= 动画（与质押、赎回弹窗一致） =================
    // 只做淡入淡出和上下位移，不要缩放 panel：panel 上有 Widget，激活时缩放不为 1 会把宽度算错

    private _stopTween() {
        if (this.panel) Tween.stopAllByTarget(this.panel);
        if (this._opacity) Tween.stopAllByTarget(this._opacity);
    }

    private _playOpen() {
        this._closing = false;
        if (!this._opacity || !this.panel) return;
        this._stopTween();
        const base = this._panelPos;
        this.panel.setPosition(base.x, base.y - 40, base.z);
        this._opacity.opacity = 0;
        tween(this._opacity).to(0.18, { opacity: 255 }).start();
        tween(this.panel).to(0.22, { position: new Vec3(base.x, base.y, base.z) }, { easing: 'backOut' }).start();
    }

    private _playClose(done: () => void) {
        // 没显示时不用播动画，直接关闭
        if (!this._opacity || !this.panel || !this.node.activeInHierarchy) return done();
        this._closing = true;
        this._stopTween();
        const base = this._panelPos;
        tween(this.panel).to(0.15, { position: new Vec3(base.x, base.y - 30, base.z) }).start();
        tween(this._opacity).to(0.15, { opacity: 0 }).call(() => {
            this._closing = false;
            this.panel!.setPosition(base);
            done();
        }).start();

    }
    
    private _toast(message: string) {
        ToastManager.show(message);
    }

    private _errorText(err: unknown): string {
        return err instanceof Error ? err.message : String(err);
    }
}