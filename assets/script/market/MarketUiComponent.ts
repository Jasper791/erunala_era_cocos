import { _decorator, Component, director, find, Node, Prefab } from 'cc';
import { PreLoadingManager } from "../../resources/prefab-resource/pre-loading/PreLoadingManager";
import { util } from '../../common/util/Util';
import MarketServiceNet from "../../serviceNet/MarketServiceNet";
import LogUtils from "../../common/util/LogUtils";
import { MarketItem, MarketItemData } from "../../resources/prefab-resource/marketItem/MarketItem";
const { ccclass, property } = _decorator;

type TabKey = 'nft' | 'shop';

@ccclass('MarketUiComponent')
export class MarketUiComponent extends Component {

    @property({ type: Node, tooltip: '列表容器' })
    public content: Node = null

    @property({type:Node, tooltip:'详情'})
    public detail:Node = null

    @property({type:Node, tooltip:'空状态提示'})
    public emptyTip:Node = null

    private _currentTab: TabKey = 'nft';
    private _destroyed = false

    onDestroy() {
        this._destroyed = true
    }

    protected async start() {
        MarketServiceNet.registerHandlers();
        const loading = PreLoadingManager.instance;
        await loading.show('加载中...');
        loading.setProgress(0.3);
        MarketServiceNet.queryGoodsAll();
        loading.setProgress(0.6);
        MarketServiceNet.queryShopGoodsAll();
        loading.setProgress(0.9);
        await this.waitDataReady(1500);
        loading.setProgress(1);
        await new Promise(res => setTimeout(res, 300));
        if (this._destroyed) return
        await loading.hide();
        if (this._destroyed) return
        this.renderList();
    }

    private waitDataReady(maxMs = 1500): Promise<void> {
        return new Promise(res => {
            const start = Date.now();
            const check = () => {
                if (MarketServiceNet.goodsList.length > 0 || MarketServiceNet.shopList.length > 0) {
                    res();
                } else if (Date.now() - start > maxMs) {
                    LogUtils.warn('[Market] 服务端返回超时，用空数据继续');
                    res();
                } else {
                    setTimeout(check, 150);
                }
            };
            check();
        });
    }

    async renderList() {
        if (this._destroyed || !this.node?.isValid) return
        const prefab = await util.resource.loadResource(
            "prefab-resource/marketItem/MarketItem",
            Prefab
        )
        if (this._destroyed || !this.node?.isValid || !this.content?.isValid) return
        this.content?.children.forEach(c => c.destroy())
        if (this.emptyTip) this.emptyTip.active = false;

        const list = this._buildList();
        if (!list.length) {
            LogUtils.warn('[Market] 当前分类无数据，goods=', MarketServiceNet.goodsList.length, ' shop=', MarketServiceNet.shopList.length);
            if (this.emptyTip) this.emptyTip.active = true;
            return;
        }

        for (const d of list) {
            if (this._destroyed || !this.node?.isValid || !this.content?.isValid) break
            const node = await util.resource.createNodeByPrefab(prefab)
            if (this._destroyed || !this.node?.isValid || !this.content?.isValid) break
            const mi = node.getComponent(MarketItem);
            if (mi) {
                mi.render(d, () => {
                    LogUtils.log('[Market] 点击商品 id=', d.id, ' source=', d.source);
                    if (this.detail?.isValid) this.detail.active = true;
                });
            }
            this.content?.addChild(node)
        }
    }

    private _buildList(): MarketItemData[] {
        const out: MarketItemData[] = [];
        if (this._currentTab === 'nft') {
            for (const g of MarketServiceNet.goodsList) {
                out.push({
                    source: 'goods',
                    id: g.goods_id ?? g.goodsId ?? g.id,
                    tokenSymbol: g.token_symbol ?? g.tokenSymbol,
                    tokenTypeName: g.tokenTypeName,
                    tokenId: g.token_id ?? g.tokenId,
                    tokenType: g.token_type_id ?? g.tokenTypeId,
                    tradeSymbol: g.tradeSymbol,
                    tradeTypeId: g.trade_type_id ?? g.tradeTypeId,
                    amount: g.amount,
                });
            }
        } else {
            for (const s of MarketServiceNet.shopList) {
                out.push({
                    source: 'shop',
                    id: s.item_id ?? s.itemId ?? s.id,
                    itemName: s.name,
                    priceErg: s.price_erg ?? s.priceErg,
                    priceEra: s.price_era ?? s.priceEra,
                    itemType: s.item_type ?? s.itemType,
                });
            }
        }
        return out;
    }

    public switchTab(tab: TabKey) {
        if (this._currentTab === tab) return;
        this._currentTab = tab;
        this.renderList();
    }

    // 关闭详情
    public closeDetail() {
        this.detail.active = false
    }

    // 回主界面
    public async goHome() {
        await util.scene.home()
    }
}