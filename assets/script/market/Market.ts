import { _decorator, Component, Prefab, ScrollView, Layout, instantiate, Button } from 'cc';
import { MarketItem } from '../../resources/prefab-resource/market/market-item/MarketItem';
import { createMockMarketData } from '../../resources/prefab-resource/market/market-item/MarketData';
import type { MarketData } from '../../resources/prefab-resource/market/market-item/MarketData';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
const { ccclass, property } = _decorator;

@ccclass('Market')
export class Market extends Component {
    @property({ type: Button, tooltip: '返回按钮' })
    backBtn: Button = null!;

    @property({ type: ScrollView, tooltip: 'PageBody 上的 ScrollView' })
    scrollView: ScrollView = null!;

    @property({ type: Prefab, tooltip: '商品 item 预制体（根节点挂 MarketItem）' })
    itemPrefab: Prefab = null!;

    private _goods: MarketData[] = [];
    private _items: MarketItem[] = [];

    /**
     * 购买处理，由外部赋值（扣货币、请求服务器等）。
     * 返回 true 表示购买成功。
     */
    buyHandler: ((goods: MarketData) => boolean | Promise<boolean>) | null = null;

    private _buying = false;   // 防止连点重复购买

    onLoad() {
        this.backBtn?.node.on(Button.EventType.CLICK, () => {
           SceneNavigatorManager.back();
        });
    }

    start() {
        // 外部没有调用过 setGoods 时，显示测试数据
        if (this._goods.length === 0) {
            this.setGoods(createMockMarketData());
        }
    }

    /** 设置商品列表并刷新，滚动回顶部 */
    setGoods(list: MarketData[]) {
        this._goods = list;
        this.refreshList();
        this.scrollView?.stopAutoScroll();
        this.scrollView?.scrollToTop(0);
    }

    private refreshList() {
        const content = this.scrollView?.content;
        if (!content || !this.itemPrefab) {
            console.warn('[Market] 请在属性检查器中绑定 scrollView（含 content）和 itemPrefab');
            return;
        }
        this._goods.forEach((goods, index) => {
            let item = this._items[index];
            if (!item) {
                const node = instantiate(this.itemPrefab);
                item = node.getComponent(MarketItem)!;
                if (!item) {
                    console.error('[Market] itemPrefab 根节点缺少 MarketItem 组件');
                    node.destroy();
                    return;
                }
                content.addChild(node);
                item.setClickCallback((target) => this.onItemClick(target));
                this._items[index] = item;
            }
            item.node.active = true;
            this.renderItem(item, goods);
        });

        // 多余的 item 隐藏，下次复用
        for (let i = this._goods.length; i < this._items.length; i++) {
            if (this._items[i]) this._items[i].node.active = false;
        }

        content.getComponent(Layout)?.updateLayout();
    }

    private renderItem(item: MarketItem, goods: MarketData) {
        const limited = goods.limit !== undefined;
        const left = limited ? Math.max(0, goods.limit! - (goods.bought ?? 0)) : 0;

        item.setData({
            ...goods,
            desc: limited ? `永久限购<color=#3cb371>${left}</color>/${goods.limit}` : goods.desc,
            soldOut: goods.soldOut || (limited && left === 0),
        });
    }

    private async onItemClick(item: MarketItem) {
        if (this._buying) return;
        const goods = this._goods.find((g) => g.id === item.data?.id);
        if (!goods) return;

        this._buying = true;
        try {
            // 未设置 buyHandler 时默认购买成功，方便调试
            const ok = this.buyHandler ? await this.buyHandler(goods) : true;
            if (!ok || !this.isValid) return;

            goods.bought = (goods.bought ?? 0) + 1;
            // 等待期间列表可能已更换，按 id 重新找对应的 item
            const index = this._goods.indexOf(goods);
            if (index >= 0 && this._items[index]) {
                this.renderItem(this._items[index], goods);
            }
        } catch (err) {
            console.warn(`[Market] 购买失败: ${goods.id}`, err);
        } finally {
            this._buying = false;
        }
    }
}
