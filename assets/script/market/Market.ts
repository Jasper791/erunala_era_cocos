import { _decorator, Component, Prefab, ScrollView, Layout, instantiate, Button } from 'cc';
import { MarketItem } from '../../resources/prefab-resource/market/market-item/MarketItem';
import { createMockMarketData } from '../../resources/prefab-resource/market/market-item/MarketData';
import type { MarketData } from '../../resources/prefab-resource/market/market-item/MarketData';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
import { BuyPop } from '../../resources/prefab-resource/market/buy/BuyPop';
const { ccclass, property } = _decorator;

@ccclass('Market')
export class Market extends Component {
    @property({ type: Button, tooltip: '返回按钮' })
    backBtn: Button = null!;

    @property({ type: ScrollView, tooltip: 'PageBody 上的 ScrollView' })
    scrollView: ScrollView = null!;

    @property({ type: Prefab, tooltip: '商品 item 预制体（根节点挂 MarketItem）' })
    itemPrefab: Prefab = null!;

    @property({ type: BuyPop, tooltip: '购买弹窗（BuyPop 节点）' })
    buyPop: BuyPop = null!;

    private _goods: MarketData[] = [];
    private _items: MarketItem[] = [];

    /**
     * 购买处理，由外部赋值（扣货币、请求服务器等）。
     * 返回 true 表示购买成功。
     */
    buyHandler: ((goods: MarketData, count: number) => boolean | Promise<boolean>) | null = null;

    private _buying = false;   // 防止连点重复购买

    onLoad() {
        if (this.buyPop) this.buyPop.node.active = false;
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

    private onItemClick(item: MarketItem) {
        if (this._buying) return;
        const goods = this._goods.find((g) => g.id === item.data?.id);
        if (!goods || this.isSoldOut(goods)) return;

        if (!this.buyPop) {
            console.warn('[Market] 请在属性检查器中绑定 buyPop');
            return;
        }
        this.buyPop.show(goods, (count) => this.purchase(goods, count));
    }

    private isSoldOut(goods: MarketData): boolean {
        return !!goods.soldOut || (goods.limit !== undefined && (goods.bought ?? 0) >= goods.limit);
    }

    private async purchase(goods: MarketData, count: number): Promise<boolean> {
        if (this._buying || this.isSoldOut(goods)) return false;
        if (goods.limit !== undefined && count > goods.limit - (goods.bought ?? 0)) return false;

        this._buying = true;
        try {
            // 未设置 buyHandler 时默认购买成功，方便调试
            const ok = this.buyHandler ? await this.buyHandler(goods, count) : true;
            if (!ok || !this.isValid) return false;

            goods.bought = (goods.bought ?? 0) + count;
            // 等待期间列表可能已更换，重新找对应的 item
            const index = this._goods.indexOf(goods);
            if (index >= 0 && this._items[index]) {
                this.renderItem(this._items[index], goods);
            }
            return true;
        } catch (err) {
            console.warn(`[Market] 购买失败: ${goods.id}`, err);
            return false;
        } finally {
            this._buying = false;
        }
    }
}
