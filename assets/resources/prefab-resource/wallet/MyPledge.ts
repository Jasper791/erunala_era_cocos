import { _decorator, Component, Label, Button, Sprite, SpriteFrame } from 'cc';
import type { MyPledge as MyPledgeData } from '../../../script/wallet/WalletService';
import { checkBindings, fmt, setFrame, setText } from './WalletUtil';
const { ccclass, property } = _decorator;

/**
 * 我的质押（挂在 my-pledge-era.prefab 根节点）
 * setData(null) 或质押数量为 0 时隐藏整张卡片；点"赎回"回调 onRedeem(data)。
 *
 * 编辑器绑定：
 *   icon ← token/icon   nameLabel ← token/symbol   amountLabel ← token/pledge-num   daysLabel ← token/pledge-time
 *   heldNum ← content/column-held/held-num         yesterdayNum ← content/column-yesterday/yesterday-num
 *   totalNum ← content/column-total/total-num      apyNum ← content/column-apy/APY-Num
 *   redeemBtn ← shuhui-btn
 *
 *   myPledge.setData(data, eraFrame);
 *   myPledge.onRedeem = data => this.openRedeem(data);
 */
@ccclass('MyPledge')
export class MyPledge extends Component {
    @property({ type: Sprite, tooltip: 'token/icon' }) icon: Sprite = null!;
    @property({ type: Label, tooltip: 'token/symbol' }) nameLabel: Label = null!;
    @property({ type: Label, tooltip: 'token/pledge-num' }) amountLabel: Label = null!;
    @property({ type: Label, tooltip: 'token/pledge-time' }) daysLabel: Label = null!;
    @property({ type: Label, tooltip: 'content/column-held/held-num 持仓估值' }) heldNum: Label = null!;
    @property({ type: Label, tooltip: 'content/column-yesterday/yesterday-num 昨日收益' }) yesterdayNum: Label = null!;
    @property({ type: Label, tooltip: 'content/column-total/total-num 累计收益' }) totalNum: Label = null!;
    @property({ type: Label, tooltip: 'content/column-apy/APY-Num' }) apyNum: Label = null!;
    @property({ type: Button, tooltip: 'shuhui-btn 赎回' }) redeemBtn: Button = null!;

    onRedeem: ((data: MyPledgeData) => void) | null = null;

    private data: MyPledgeData | null = null;

    protected onLoad() {
        checkBindings('MyPledge', {
            icon: this.icon, nameLabel: this.nameLabel, amountLabel: this.amountLabel, daysLabel: this.daysLabel,
            heldNum: this.heldNum, yesterdayNum: this.yesterdayNum, totalNum: this.totalNum, apyNum: this.apyNum,
            redeemBtn: this.redeemBtn,
        });
        this.redeemBtn?.node.on(Button.EventType.CLICK, this.onClickRedeem, this);
    }

    protected onDestroy() {
        this.redeemBtn?.node?.targetOff(this);
    }

    /** icon 不传时保留预制体里的图标 */
    setData(data: MyPledgeData | null, icon?: SpriteFrame | null) {
        this.data = data;
        this.node.active = !!data && data.amount > 0;
        if (!data) return;
        setFrame(this.icon, icon);
        setText(this.nameLabel, data.name);
        setText(this.amountLabel, `质押数量 ${fmt(data.amount, 0)} ${data.symbol}`);
        setText(this.daysLabel, `| 已质押 ${data.days} 天`);
        setText(this.heldNum, fmt(data.held));
        setText(this.yesterdayNum, fmt(data.yesterday));
        setText(this.totalNum, fmt(data.total));
        setText(this.apyNum, `${fmt(data.apy, 1)}%`);
    }

    private onClickRedeem() {
        if (this.data && this.data.amount > 0) this.onRedeem?.(this.data);
    }
}
