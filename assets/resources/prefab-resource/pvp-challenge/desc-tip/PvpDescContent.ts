import { _decorator, Component, instantiate, Layout } from 'cc';
import { checkBindings } from '../../wallet/WalletUtil';
import { PvpDescItem } from './PvpDescItem';

const { ccclass, property } = _decorator;

/** 规则说明，改文案、增删段落都在这里。内容依据《防守布阵与组队战V2流程说明》，改合约规则时要同步改 */
const SECTIONS = [
    { title: '发布布阵', desc: '使用当前整套布阵，1～6只精灵，最多同时上架1套。发布时缴纳一次报名费作为押金，上架期间这些精灵会被锁定。' },
    { title: '发起挑战', desc: '从当前布阵里选1～6只精灵出战，数量不必和对方相同。每场按对方设置的报名费付费入场，挑战不限次数。' },
    { title: '奖池分配', desc: '双方报名费组成奖池，平台按比例收取服务费。挑战方获胜，得到扣除服务费后的全部奖池；防守方获胜，得到挑战方的报名费减去服务费，押金继续保留。' },
    { title: '胜负判定', desc: '双方精灵按阵位接战，先击破对方全部精灵者胜；达到回合上限仍未分胜负时，按剩余血量判定。' },
    { title: '结算', desc: '每场即时结算到账。防守失败后布阵关闭、精灵解锁；防守成功则继续上架。也可以随时主动下架，押金全额退还。' },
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
