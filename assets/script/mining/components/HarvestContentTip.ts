import { _decorator, Component, Node, Label, RichText, Sprite, SpriteFrame, instantiate } from 'cc';

const { ccclass, property } = _decorator;

/** 一条收益: key 对应 rewardIcons 里配置的图标, amount 为数量 */
export interface MiningReward {
    key: string;
    amount: number;
}

/** 编辑器里配置: 收益 key -> 图标 */
@ccclass('MiningRewardIcon')
export class MiningRewardIcon {
    @property({ tooltip: '收益类型 key, 例如 A / G / ERA' })
    key = '';

    @property({ type: SpriteFrame, tooltip: '该收益显示的图标' })
    frame: SpriteFrame = null!;
}

/** 收获确认弹窗的数据 */
export interface HarvestTipData {
    /** 名字(单个精灵名 / "全部精灵") */
    name: string;
    /** 本次收获的收益列表 */
    rewards: MiningReward[];
    /** 是否一键收获(影响底部提示文案) */
    isAll?: boolean;
}

/**
 * 收获确认弹窗内容 (挂在 harvest-content-tip 预制体根节点)
 *
 * 节点结构建议:
 * harvest-content-tip
 * ├─ RichText   →「名字 本次收获」          拖到 richText
 * ├─ wrap       收益容器 (Layout 横排/网格)  拖到 wrap
 * │   └─ item   收益模板(含 icon + Label)   拖到 rewardTemplate
 * └─ tips       底部提示 (Label / RichText)  拖到 tipsNode
 *
 * 配合 DialogManager 使用:
 *   const node = instantiate(prefab);
 *   node.getComponent(HarvestContentTip)!.setData({ name, rewards, isAll });
 *   DialogManager.show({ title: '收获确认', contentNode: node });
 */
@ccclass('HarvestContentTip')
export class HarvestContentTip extends Component {

    @property({ type: RichText, tooltip: '顶部富文本: 名字 本次收获' })
    richText: RichText | null = null;

    @property({ type: Node, tooltip: '底部提示节点 (Label 或 RichText)' })
    tipsNode: Node | null = null;

    @property({ type: Node, tooltip: '收益容器' })
    wrap: Node | null = null;

    @property({ type: Node, tooltip: '收益模板节点 (wrap 的子节点, 运行时复制)' })
    rewardTemplate: Node | null = null;

    @property({ type: Node, tooltip: '收益模板里的图标节点, 留空则自动查找名为 icon 的节点' })
    iconNode: Node | null = null;

    @property({ type: [MiningRewardIcon], tooltip: '收益图标: key -> 图片' })
    rewardIcons: MiningRewardIcon[] = [];

    @property({ tooltip: '名字高亮色' })
    nameColor = '#2e9e4f';

    @property({ tooltip: '一键收获的提示文案' })
    tipsAll = '收获后收益将转入钱包，所有NFT将继续保持挖矿状态';

    @property({ tooltip: '单个收获的提示文案' })
    tipsOne = '收获后收益将转入钱包，该NFT将继续保持挖矿状态';

    /** 生成的收益节点, 刷新时清理 */
    private _spawned: Node[] = [];

    /** 填充弹窗内容(可在节点加入场景前调用) */
    setData(data: HarvestTipData) {
        if (this.richText) {
            this.richText.string = `<color=${this.nameColor}>${data.name}</color> 本次收获`;
        }
        this.setText(this.tipsNode, data.isAll ? this.tipsAll : this.tipsOne);
        this.fillRewards(data.rewards);
    }

    // ───────────────── 内部 ─────────────────

    private fillRewards(rewards: MiningReward[]) {
        const wrap = this.wrap;
        if (!wrap) return;

        // 清掉上次生成的
        this._spawned.forEach(n => { if (n.isValid) { n.removeFromParent(); n.destroy(); } });
        this._spawned.length = 0;

        const tpl = this.rewardTemplate;
        wrap.active = rewards.length > 0;
        if (!tpl) return;
        tpl.active = false;

        for (const rw of rewards) {
            const n = instantiate(tpl);
            n.active = true;
            n.parent = wrap;
            this._spawned.push(n);

            const label = n.getComponentInChildren(Label);
            if (label) label.string = String(rw.amount);

            const frame = this.rewardIcons.find(r => r.key === rw.key)?.frame;
            if (frame) {
                const icon = this.findIcon(n);
                const sp = icon.getComponent(Sprite) ?? n.getComponentInChildren(Sprite);
                if (sp) sp.spriteFrame = frame;
            }
        }
    }

    /** 在复制出的收益节点里找图标节点: 优先同名 icon, 否则用节点自身 */
    private findIcon(root: Node): Node {
        const name = this.iconNode?.name ?? 'icon';
        const stack: Node[] = [root];
        while (stack.length) {
            const cur = stack.pop()!;
            if (cur.name === name) return cur;
            stack.push(...cur.children);
        }
        return root;
    }

    /** 给 Label / RichText 节点设置文字 */
    private setText(node: Node | null, text: string) {
        if (!node) return;
        const label = node.getComponent(Label) ?? node.getComponentInChildren(Label);
        if (label) { label.string = text; return; }
        const rich = node.getComponent(RichText) ?? node.getComponentInChildren(RichText);
        if (rich) rich.string = text;
    }
}
