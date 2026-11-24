import {
    _decorator, Component, Node, Label, Sprite, SpriteFrame,
    Button, Prefab, instantiate, ScrollView,
} from 'cc';

const { ccclass, property } = _decorator;

/** 领取状态 */
export enum RewardState {
    Locked = 0,    // 未达成
    Claimable = 1, // 可领取
    Claimed = 2,   // 已领取
}

/** 单个奖励物品 */
export interface RewardGoods {
    id: number;
    count: number;
    icon?: SpriteFrame; // 可选:图标;不传则保持预制体默认图
}

/** 一条奖励记录 */
export interface RewardData {
    id: number;
    title: string;          // 例如:通关主线1-20
    goods: RewardGoods[];   // 奖励物品列表
    state: RewardState;
}

/**
 * 奖励记录条目
 * 挂载在 reward-item 根节点上
 *
 * 节点对应关系:
 *   reward-item
 *   ├─ reward-header          -> headerNode(内含 Label,显示标题)
 *   ├─ reward-content
 *   │   ├─ scrollBar
 *   │   └─ view/content       -> contentNode(奖励物品的父节点)
 *   ├─ reward-right
 *   │   ├─ claim-btn          -> claimBtn
 *   │   └─ claimed-flag       -> claimedFlag
 *   └─ item (icon, num)       -> itemTemplate(物品模板)
 */
@ccclass('RewardItem')
export class RewardItem extends Component {
    @property({ type: Node, tooltip: '标题节点 reward-header(其自身或子节点上要有 Label)' })
    headerNode: Node | null = null;

    @property({ type: ScrollView, tooltip: 'reward-content 上的 ScrollView(可选)' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: 'view/content 节点,奖励物品会生成在这里' })
    contentNode: Node | null = null;

    @property({ type: Node, tooltip: '场景内的 item 模板节点(含 icon、num);与下方 Prefab 二选一' })
    itemTemplate: Node | null = null;

    @property({ type: Prefab, tooltip: 'item 预制体(含 icon、num);与上方模板节点二选一' })
    itemPrefab: Prefab | null = null;

    @property({ type: Button, tooltip: '领取按钮 claim-btn' })
    claimBtn: Button | null = null;

    @property({ type: Node, tooltip: '已领取标记 claimed-flag' })
    claimedFlag: Node | null = null;

    private _data: RewardData | null = null;
    private _onClaim: ((data: RewardData, item: RewardItem) => void) | null = null;

    onLoad() {
        // 场景内的模板节点只作为模板,不显示
        if (this.itemTemplate) this.itemTemplate.active = false;

        // ==================== 点击事件说明 ====================
        // 1. 在这里给 claim-btn 注册点击监听,点击后进入 onClickClaim()
        // 2. onClickClaim() 只在"可领取"状态下,才会触发 setData 传入的 onClaim 回调
        // 3. 领取逻辑(请求服务器等)写在外部回调里,成功后调用 refreshState(RewardState.Claimed)
        //
        // 点击没反应时请检查:
        //   - claim-btn 节点上是否有 Button 组件,并已拖到 claimBtn 属性
        //   - 按钮 interactable 是否为 true(数据状态非 Claimable 时会被置灰)
        //   - claim-btn 是否有大小(UITransform)
        //   - 按钮上层是否被其他节点(如 content 区域)遮挡
        // =====================================================
        this.claimBtn?.node.on(Button.EventType.CLICK, this.onClickClaim, this);

        // 【可选】整条记录可点击(例如点击查看详情),需要时取消下面注释,
        // 并取消注释文件底部的 onClickItem 方法。按钮会先拦截触摸,两者互不影响。
        // this.node.on(Node.EventType.TOUCH_END, this.onClickItem, this);
    }

    onDestroy() {
        // 销毁时注销监听,避免内存泄漏
        this.claimBtn?.node.off(Button.EventType.CLICK, this.onClickClaim, this);
        // this.node.off(Node.EventType.TOUCH_END, this.onClickItem, this);
    }

    /**
     * 刷新条目
     * @param data    奖励数据
     * @param onClaim 点击领取的回调
     */
    setData(data: RewardData, onClaim?: (data: RewardData, item: RewardItem) => void) {
        this._data = data;
        this._onClaim = onClaim ?? null;

        this.refreshTitle();
        this.refreshGoods();
        this.refreshState(data.state);
    }

    /** 单独更新领取状态(领取成功后调用) */
    refreshState(state: RewardState) {
        if (this._data) this._data.state = state;

        const claimed = state === RewardState.Claimed;
        const claimable = state === RewardState.Claimable;

        if (this.claimedFlag) this.claimedFlag.active = claimed;
        if (this.claimBtn) {
            this.claimBtn.node.active = !claimed;
            this.claimBtn.interactable = claimable; // 未达成时置灰
        }
    }

    get data() {
        return this._data;
    }

    // ------------------------ 内部实现 ------------------------

    private refreshTitle() {
        if (!this.headerNode || !this._data) return;
        const label = this.headerNode.getComponentInChildren(Label)
            ?? this.headerNode.getComponent(Label);
        if (label) label.string = this._data.title;
    }

    private refreshGoods() {
        if (!this.contentNode || !this._data) return;

        // 清空旧物品
        this.contentNode.removeAllChildren();

        for (const goods of this._data.goods) {
            const node = this.createItemNode();
            if (!node) continue;
            node.active = true;
            node.parent = this.contentNode;

            const num = node.getChildByName('num')?.getComponent(Label);
            if (num) num.string = String(goods.count);

            if (goods.icon) {
                const icon = node.getChildByName('icon')?.getComponent(Sprite);
                if (icon) icon.spriteFrame = goods.icon;
            }
        }

        // 回到最左侧
        this.scrollView?.scrollToLeft(0);
    }

    private createItemNode(): Node | null {
        if (this.itemPrefab) return instantiate(this.itemPrefab);
        if (this.itemTemplate) return instantiate(this.itemTemplate);
        console.warn('[RewardItem] 未设置 itemPrefab 或 itemTemplate');
        return null;
    }

    /**
     * 点击领取按钮
     * 仅"可领取"状态下才会触发外部回调,防止未达成/已领取时误触
     *
     * 外部回调写法示例:
     *   item.setData(data, async (rewardData, comp) => {
     *       comp.claimBtn!.interactable = false;               // 1. 防止重复点击
     *       const ok = await api.claimReward(rewardData.id);   // 2. 请求服务器(换成你的接口)
     *       if (ok) {
     *           comp.refreshState(RewardState.Claimed);        // 3a. 成功:隐藏按钮,显示 claimed-flag
     *       } else {
     *           comp.refreshState(RewardState.Claimable);      // 3b. 失败:恢复按钮
     *       }
     *   });
     */
    private onClickClaim() {
        if (!this._data || this._data.state !== RewardState.Claimable) return;
        this._onClaim?.(this._data, this);
    }

    // 【可选】整条记录点击(如查看详情),配合 onLoad 里的注释一起打开
    // private onClickItem() {
    //     if (!this._data) return;
    //     console.log('点击了奖励记录', this._data.id);
    // }
}
