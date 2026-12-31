import { _decorator, Component, Label } from 'cc';
import { checkBindings } from '../../wallet/WalletUtil';
import { setIncome } from '../PvpUtil';

const { ccclass, property } = _decorator;

/**
 * PVP 结算的「本场净收益」，挂在 result-tip 预制体根节点
 *
 *   node.getComponent(PvpResultTip)!.setData(9);          // +9.00 ERA，绿色
 *   node.getComponent(PvpResultTip)!.setData(-10);        // -10.00 ERA，红色
 */
@ccclass('PvpResultTip')
export class PvpResultTip extends Component {

    @property({ type: Label, tooltip: '净收益，拖 Label-001' })
    incomeLabel: Label | null = null;

    protected onLoad() {
        checkBindings('PvpResultTip', { incomeLabel: this.incomeLabel });
    }

    /**
     * @param income 本场净收益，展示用的数量（不是最小单位），赢为正数、输为负数
     * @param symbol 币种
     */
    setData(income: number | string, symbol = 'ERA') {
        setIncome(this.incomeLabel, income, symbol);
    }
}
