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
 * ════════════════ 一、节点结构 ════════════════
 * ActiveBoxBar (挂本脚本)
 * ├── ProgressBar   (ProgressBar 组件, mode=HORIZONTAL, 背景图在自身 Sprite, 子节点 Bar 为 barSprite)
 * └── BoxRoot       (空节点, 位置与 ProgressBar 节点中心对齐, 层级在 ProgressBar 之上)
 *
 * ════════════════ 二、编辑器设置 ════════════════
 * 1. 把 ProgressBar 节点拖到本组件的 progressBar 属性
 * 2. 把 BoxRoot 节点拖到 boxRoot 属性(位置需与 ProgressBar 节点中心对齐)
 * 3. 把宝箱 prefab(挂了 ActiveBoxItem)拖到 itemPrefab 属性
 * 4. Bar 子节点(barSprite)锚点 x 设为 0,保证从左向右填充
 * 5. paddingLeft / paddingRight:进度条两端的空白像素
 *    - paddingRight 用于给最右侧圆角留位置,让最后一个宝箱不贴边(默认 45,按 UI 微调)
 *    - totalLength 无需手填,setup 时会自动同步为 ProgressBar 节点宽度
 *
 * ════════════════ 三、代码用法 ════════════════
 * // 1) 获取组件(例如在面板脚本中)
 * @property(ActiveBoxBar) activeBar: ActiveBoxBar = null!;
 *
 * // 2) 初始化,只需调用一次(configs 会自动按 need 升序)
 * this.activeBar.setup(
 *     [
 *         { id: 1, need: 25 },
 *         { id: 2, need: 50 },
 *         { id: 3, need: 75 },
 *         { id: 4, need: 100 },
 *     ],
 *     (id) => this.onClaimBox(id),   // 玩家点击“可领取”宝箱时回调
 * );
 *
 * // 3) 刷新进度与状态(打开面板 / 活跃值变化时调用)
 * this.activeBar.refresh(60, [1]);          // 当前活跃 60,已领取 id=1,带动画
 * this.activeBar.refresh(60, [1], false);   // 不播放进度动画(首次进入面板推荐)
 *
 * // 4) 领取流程示例
 * private async onClaimBox(id: number) {
 *     const ok = await Api.claimActiveBox(id);   // 先请求服务器
 *     if (ok) {
 *         this.activeBar.markClaimed(id);        // 成功后单独置为“已领取”
 *     }
 * }
 *
 * ════════════════ 四、状态规则 ════════════════
 * - id 在 claimedIds 中         → Claimed   (打开的宝箱)
 * - 否则 current >= need        → Claimable (星光 + 红点 + 摇晃,可点击领取)
 * - 否则                        → Locked    (关闭的宝箱)
 *
 * ════════════════ 五、注意事项 ════════════════
 * - 必须先 setup 再 refresh,否则 refresh 会被忽略
 * - 重复调用 setup 会销毁并重建所有宝箱,可用于配置变化的情况
 * - 点击非 Claimable 状态的宝箱不会触发回调;如需“奖励预览”,
 *   在 _handleBoxClick 里扩展即可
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

    private _items: ActiveBoxItem[] = [];
    private _configs: BoxConfig[] = [];
    private _max = 1;
    private _total = 0;
    private _onClaim: ((id: number) => void) | null = null;

    /** 生成宝箱。内部会自动按 need 升序排序 */
    setup(configs: BoxConfig[], onClaim: (id: number) => void) {
        this._configs = [...configs].sort((a, b) => a.need - b.need);
        this._max = this._configs.length ? this._configs[this._configs.length - 1].need : 1;
        this._onClaim = onClaim;

        // 销毁旧宝箱(removeAllChildren 不会销毁节点,会造成泄漏)
        this.boxRoot.destroyAllChildren();
        this._items.length = 0;

        // 读取真实宽度,并同步给 ProgressBar
        this._total = this.progressBar.node.getComponent(UITransform)!.width;
        this.progressBar.totalLength = this._total;

        const usable = this._usable;

        for (const cfg of this._configs) {
            const node = instantiate(this.itemPrefab);
            this.boxRoot.addChild(node);

            // 以进度条中心为原点,左端为 -total/2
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
        // 未 setup 就调用,直接忽略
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

    /** 领取成功后调用,单独更新某个宝箱为已领取 */
    markClaimed(id: number) {
        const item = this._items.find(it => it.id === id);
        item?.setState(BoxState.Claimed);
    }

    /** 可用于摆放宝箱的长度(扣除左右空白) */
    private get _usable() {
        return Math.max(0, this._total - this.paddingLeft - this.paddingRight);
    }

    /**
     * 把活跃值换算成 ProgressBar 的 progress(0~1)
     * 保证填充末端正好落在对应宝箱的中心
     */
    private _calcProgress(current: number) {
        if (current <= 0 || this._total <= 0) return 0;
        const ratio = Math.min(current / this._max, 1);
        const fillPx = this.paddingLeft + ratio * this._usable;
        return Math.min(fillPx / this._total, 1);
    }

    private _handleBoxClick = (id: number, state: BoxState) => {
        // 仅可领取状态才触发领取回调,其他状态可自行扩展(如弹出奖励预览)
        if (state === BoxState.Claimable) {
            this._onClaim?.(id);
        }
    };

    protected onDestroy() {
        Tween.stopAllByTarget(this.progressBar);
    }
}
