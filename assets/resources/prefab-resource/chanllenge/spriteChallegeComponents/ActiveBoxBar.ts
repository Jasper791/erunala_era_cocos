import { _decorator, Component, instantiate, Node, Prefab, ProgressBar, Tween, tween, UITransform } from 'cc';
import { ActiveBoxItem, BoxState } from './ActiveBoxItem';
const { ccclass, property } = _decorator;

export interface BoxConfig {
    id: number;    // 宝箱唯一 id
    need: number;  // 所需活跃值,如 25 / 50 / 75 / 100
}

/**
 * 活跃宝箱进度条(Cocos Creator 3.8.4)
 *
 * 节点结构:
 * ActiveBoxBar (挂本脚本)
 * ├── ProgressBar   (mode=HORIZONTAL, 子节点 Bar 为 barSprite, Bar 锚点 x = 0)
 * └── BoxRoot       (空节点, 与 ProgressBar 中心对齐, 层级在其之上)
 *
 * 用法:
 *   bar.onBoxClick = (id, need, state) => { ... };     // 任意状态点击都会触发
 *   bar.setup([{id:0,need:25},{id:1,need:50}]);        // 只需一次
 *   bar.refresh(60, [0], false);                       // 刷新进度与状态
 *   bar.claimBox(1, () => {});                         // 领取成功后播放开箱动画
 *
 * 状态规则:id 在 claimedIds → Claimed;current >= need → Claimable;否则 Locked
 * 注意:必须先 setup 再 refresh,否则 refresh 被忽略
 */
@ccclass('ActiveBoxBar')
export class ActiveBoxBar extends Component {
    @property(ProgressBar)
    progressBar: ProgressBar = null!;

    @property({ type: Node, tooltip: '宝箱容器,需与 ProgressBar 节点中心对齐' })
    boxRoot: Node = null!;

    @property(Prefab)
    itemPrefab: Prefab = null!;

    @property({ tooltip: '进度条动画时长(秒)' })
    animDuration = 0.3;

    @property({ tooltip: '进度条左侧空白(像素)' })
    paddingLeft = 0;

    @property({ tooltip: '进度条右侧空白(像素),给末端圆角留位置' })
    paddingRight = 45;

    /** 宝箱点击回调(任意状态都会触发):id、所需活跃值、当前状态 */
    onBoxClick: ((id: number, need: number, state: BoxState) => void) | null = null;

    private _items: ActiveBoxItem[] = [];
    private _configs: BoxConfig[] = [];
    private _max = 1;
    private _total = 0;
    private _onClaim: ((id: number) => void) | null = null;

    get isReady() {
        return this._items.length > 0;
    }

    /**
     * 生成宝箱。内部会自动按 need 升序排序
     * @param onClaim 可选:仅在点击"可领取"宝箱时回调
     */
    setup(configs: BoxConfig[], onClaim?: (id: number) => void) {
        this._configs = [...configs].sort((a, b) => a.need - b.need);
        this._max = this._configs.length ? this._configs[this._configs.length - 1].need : 1;
        this._onClaim = onClaim ?? null;

        this.boxRoot.destroyAllChildren();
        this._items.length = 0;

        this._total = this.progressBar.node.getComponent(UITransform)!.width;
        this.progressBar.totalLength = this._total;

        const usable = this._usable;

        for (const cfg of this._configs) {
            const node = instantiate(this.itemPrefab);
            this.boxRoot.addChild(node);

            const x = -this._total / 2 + this.paddingLeft + (cfg.need / this._max) * usable;
            node.setPosition(x, 0, 0);

            const item = node.getComponent(ActiveBoxItem)!;
            item.init(cfg.id, cfg.need, this._handleBoxClick);
            this._items.push(item);
        }
    }

    /**
     * 刷新进度与宝箱状态
     * @param current    当前活跃值
     * @param claimedIds 已领取的宝箱 id
     * @param animate    是否播放进度动画
     */
    refresh(current: number, claimedIds: number[] = [], animate = true) {
        if (!this._items.length) return;

        const progress = this._calcProgress(current);

        Tween.stopAllByTarget(this.progressBar);
        if (animate) {
            tween(this.progressBar).to(this.animDuration, { progress }).start();
        } else {
            this.progressBar.progress = progress;
        }

        this._configs.forEach((cfg, i) => {
            const item = this._items[i];
            if (!item) return;

            const state = claimedIds.indexOf(cfg.id) !== -1
                ? BoxState.Claimed
                : current >= cfg.need
                    ? BoxState.Claimable
                    : BoxState.Locked;
            item.setState(state);
        });
    }

    /** 领取成功后调用:直接置为已领取(无动画) */
    markClaimed(id: number) {
        this._items.find(it => it.id === id)?.setState(BoxState.Claimed);
    }

    /** 领取成功后调用:播放开箱动画并置为已领取 */
    claimBox(id: number, onDone?: () => void) {
        const item = this._items.find(it => it.id === id);
        if (!item) {
            onDone?.();
            return;
        }
        item.playOpen(onDone);
    }

    /** 可用于摆放宝箱的长度(扣除左右空白) */
    private get _usable() {
        return Math.max(0, this._total - this.paddingLeft - this.paddingRight);
    }

    /** 活跃值换算成 progress(0~1),保证填充末端落在对应宝箱中心 */
    private _calcProgress(current: number) {
        if (current <= 0 || this._total <= 0) return 0;
        const ratio = Math.min(current / this._max, 1);
        const fillPx = this.paddingLeft + ratio * this._usable;
        return Math.min(fillPx / this._total, 1);
    }

    private _handleBoxClick = (id: number, state: BoxState) => {
        const cfg = this._configs.find(c => c.id === id);
        this.onBoxClick?.(id, cfg ? cfg.need : 0, state);
        if (state === BoxState.Claimable) {
            this._onClaim?.(id);
        }
    };

    protected onDestroy() {
        Tween.stopAllByTarget(this.progressBar);
    }
}
