import { _decorator, Component, instantiate, Layout } from 'cc';
import { checkBindings } from '../../wallet/WalletUtil';
import { PvpDescItem } from './PvpDescItem';

const { ccclass, property } = _decorator;

/** 规则说明，改文案、增删段落都在这里 */
const SECTIONS = [
    { title: '发布布阵', desc: '上阵6只精灵，最多同时上架1套。' },
    { title: '发起挑战', desc: '挑战不限次数，每场按对方设置的报名费付费入场；防守方每被挑战一场，系统自动从其余额锁定等额报名费。' },
    { title: '奖池分配', desc: '双方报名费进入奖池，胜方获得全部奖池，平台抽取一定比例作为服务费。' },
    { title: '胜负判定', desc: '双方各6只按阵位顺序接战，先击破对方全部精灵者胜；10回合未分胜负按剩余总血量比例判定。' },
    { title: '结算', desc: '即时到账，战绩、连胜、被挑战次数同步刷新；余额不足锁定押注时布阵自动下架。' },
];

/**
 * PVP 规则说明，挂在 pvp-desc-content 预制体根节点，打开后自动显示，不用传数据
 *
 *   PopupDialogManager.show({
 *       title: '规则说明',
 *       contentPrefabPath: 'prefab-resource/pvp-challenge/desc-tip/pvp-desc-content',
 *   });
 */
@ccclass('PvpDescContent')
export class PvpDescContent extends Component {

    @property({ type: PvpDescItem, tooltip: '段落模板，拖 content/section-item（要先挂 PvpDescItem），只放一个，其余由脚本复制' })
    item: PvpDescItem | null = null;

    protected onLoad() {
        checkBindings('PvpDescContent', { item: this.item });
        const template = this.item;
        if (!template) return;
        const list = template.node.parent!;
        SECTIONS.forEach(({ title, desc }, i) => {
            const item = i === 0 ? template : instantiate(template.node).getComponent(PvpDescItem)!;
            if (i > 0) item.node.parent = list;
            item.setData(title, desc);
            item.getComponent(Layout)?.updateLayout(true);
        });
        // 从里到外立即算好高度，弹窗打开时就是正确的大小
        list.getComponent(Layout)?.updateLayout(true);
        this.getComponent(Layout)?.updateLayout(true);
    }
}
