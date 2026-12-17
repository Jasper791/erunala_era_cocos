import {
    _decorator, Component, Node, Prefab, instantiate, Layout, Size, Tween, tween, UITransform, Vec3, Widget,
} from 'cc';
import { PropItem, PropItemData } from '../prop/PropItem';
import { ElveItem, ElveData } from '../elves/elves-item/ElveItem';
const { ccclass, property } = _decorator;

// 用法
// gainPop.open([
//     { type: GainType.PROP, data: { id: 1, icon: propFrame, quality: 2, count: 10 } },
//     { type: GainType.SPIRIT, data: { id: 1, name: '妙蛙草', level: ElveLevel.A, attr: ElveAttr.GRASS, num: 60, icon: elveFrame } },
// ], () => console.log('弹窗已关闭'));

/** 奖励类型（值与后端 prizeType / BagAssetType 一致） */
export enum GainType {
    SPIRIT = 1, // 精灵
    PROP = 3,   // 道具
}

/** 一项奖励：type 决定使用哪个预制体，以及 data 的结构 */
export type GainReward =
    | { type: GainType.PROP; data: PropItemData }
    | { type: GainType.SPIRIT; data: ElveData };

/** 排版时的一行 */
interface GainRow {
    indexes: number[];
    width: number;
    height: number;
}

/**
 * 恭喜获得弹窗，挂在 gain-pop 根节点
 * 节点结构: gain-pop -> mask-001(Label) / contantiner -> list-wrap
 */
@ccclass('GainPop')
export class GainPop extends Component {
    @property({ type: Node, tooltip: '遮罩 (mask-001)，点击关闭' })
    mask: Node = null!;

    @property({ type: Node, tooltip: '奖励容器 (contantiner/list-wrap)' })
    listWrap: Node = null!;

    @property({ type: Prefab, tooltip: '道具预制体（根节点挂 PropItem）' })
    propItemPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: '精灵预制体（根节点挂 ElveItem）' })
    spiritItemPrefab: Prefab = null!;

    @property({ tooltip: '奖励之间的间距' })
    gap = 20;

    @property({ tooltip: '奖励过多时允许缩小到的最小比例', range: [0.1, 1, 0.05] })
    minScale = 0.4;

    private _onClose: (() => void) | null = null;

    onLoad() {
        this.mask?.on(Node.EventType.TOUCH_END, this.close, this);
    }

    onDestroy() {
        // 弹窗整体销毁时 mask 可能已先被销毁
        if (this.mask?.isValid) this.mask.off(Node.EventType.TOUCH_END, this.close, this);
    }

    /**
     * 打开弹窗。调用前请先把节点添加到场景中
     * @param rewards 奖励列表，道具和精灵可以混排
     * @param onClose 关闭后的回调
     */
    open(rewards: GainReward[], onClose?: () => void) {
        this._onClose = onClose ?? null;
        this.node.active = true;
        this.renderItems(rewards);
    }

    /** 关闭弹窗（只隐藏不销毁，下次可复用） */
    close() {
        if (!this.node.active) return;
        const onClose = this._onClose;
        this._onClose = null;
        this.clearItems();
        this.node.active = false;
        onClose?.();
    }

    // ------------------------ 创建奖励 ------------------------

    private renderItems(rewards: GainReward[]) {
        this.clearItems();

        // 位置由脚本居中排列；Layout 的网格只能从左上角排，且无法混排不同尺寸
        const layout = this.listWrap.getComponent(Layout);
        if (layout) layout.enabled = false;
        // 首次打开时 Widget 可能还没适配屏幕，先对齐再取容器尺寸
        this.listWrap.getComponent(Widget)?.updateAlignment();

        const nodes = rewards
            .map(reward => this.createItem(reward))
            .filter((node): node is Node => !!node);
        this.layoutItems(nodes);
    }

    /** 根据类型创建对应的预制体并填充数据 */
    private createItem(reward: GainReward): Node | null {
        switch (reward.type) {
            case GainType.PROP: {
                const node = this.instantiateItem(this.propItemPrefab, 'propItemPrefab');
                node?.getComponent(PropItem)?.setData(reward.data);
                return node;
            }
            case GainType.SPIRIT: {
                const node = this.instantiateItem(this.spiritItemPrefab, 'spiritItemPrefab');
                node?.getComponent(ElveItem)?.init(reward.data);
                return node;
            }
            default:
                console.error('[GainPop] 未支持的奖励类型', reward);
                return null;
        }
    }

    private instantiateItem(prefab: Prefab | null, name: string): Node | null {
        if (prefab) return instantiate(prefab);
        console.error(`[GainPop] ${name} 未绑定`);
        return null;
    }

    private clearItems() {
        for (const child of [...this.listWrap.children]) {
            Tween.stopAllByTarget(child);
            child.removeFromParent();
            child.destroy();
        }
    }

    // ------------------------ 排版 ------------------------

    /** 自动换行并整体居中；放不下时统一缩小 */
    private layoutItems(nodes: Node[]) {
        if (nodes.length === 0) return;

        const wrap = this.listWrap.getComponent(UITransform)!;
        const sizes = nodes.map(node => node.getComponent(UITransform)!.contentSize);

        let scale = 1;
        let rows = this.splitRows(sizes, wrap.width);
        while (!this.isFit(rows, scale, wrap) && scale > this.minScale) {
            scale = Math.max(scale - 0.05, this.minScale);
            rows = this.splitRows(sizes, wrap.width / scale);
        }
        if (!this.isFit(rows, scale, wrap)) {
            console.warn(`[GainPop] 奖励过多(${nodes.length})，已超出 list-wrap 区域`);
        }

        // list-wrap 的中心（本地坐标）
        const centerX = (0.5 - wrap.anchorX) * wrap.width;
        const centerY = (0.5 - wrap.anchorY) * wrap.height;

        let top = centerY + this.totalHeight(rows) * scale / 2;
        for (const row of rows) {
            const y = top - row.height * scale / 2;
            let left = centerX - row.width * scale / 2;
            for (const index of row.indexes) {
                const width = sizes[index].width * scale;
                this.showItem(nodes[index], new Vec3(left + width / 2, y, 0), scale, index);
                left += width + this.gap * scale;
            }
            top -= (row.height + this.gap) * scale;
        }
    }

    /** 按可用宽度分行（未缩放的尺寸） */
    private splitRows(sizes: Readonly<Size>[], maxWidth: number): GainRow[] {
        const rows: GainRow[] = [];
        let row: GainRow | null = null;
        sizes.forEach((size, index) => {
            if (!row || row.width + this.gap + size.width > maxWidth) {
                row = { indexes: [index], width: size.width, height: size.height };
                rows.push(row);
                return;
            }
            row.indexes.push(index);
            row.width += this.gap + size.width;
            row.height = Math.max(row.height, size.height);
        });
        return rows;
    }

    private totalHeight(rows: GainRow[]): number {
        return rows.reduce((sum, row) => sum + row.height, 0) + this.gap * (rows.length - 1);
    }

    private isFit(rows: GainRow[], scale: number, wrap: UITransform): boolean {
        return this.totalHeight(rows) * scale <= wrap.height
            && rows.every(row => row.width * scale <= wrap.width);
    }

    /** 依次弹出 */
    private showItem(node: Node, position: Vec3, scale: number, index: number) {
        // 先设好最终缩放再加入场景：Button 会在激活时记录初始缩放
        node.setScale(scale, scale, 1);
        node.setPosition(position);
        this.listWrap.addChild(node);

        node.setScale(0, 0, 1);
        tween(node)
            .delay(index * 0.06)
            .to(0.25, { scale: new Vec3(scale, scale, 1) }, { easing: 'backOut' })
            .start();
    }
}
