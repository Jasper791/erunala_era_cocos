import { _decorator, Component, Label, Button, Sprite, SpriteFrame } from 'cc';
import type { MyPledge as MyPledgeData } from '../../../script/wallet/WalletService';
import { formatTime } from '../../../script/wallet/WalletContract';
import { checkBindings, fmt, numOrDash, setFrame, setText } from './WalletUtil';
const { ccclass, property } = _decorator;

/**
 * 我的质押（挂在 my-pledge.prefab 根节点）
 * setData(null) 时隐藏整张卡片，质押数量为 0 也照常显示；点"赎回"回调 onRedeem(data)，点"领取"回调 onClaim(data)。
 * 由 WalletScene 在 my-pledge-wrap 容器里按 ERA、ERG 各生成一张。
 *
 * 编辑器绑定：
 *   icon ← token/icon   nameLabel ← token/symbol   amountLabel ← token/pledge-num   daysLabel ← token/pledge-time
 *   heldNum ← content/column-held/held-num         yesterdayNum ← content/column-yesterday/yesterday-num
 *   totalNum ← content/column-total/total-num      apyNum ← content/column-apy/APY-Num
 *   redeemBtn ← shuhui-btn
 *   eraFrame / ergFrame ← ERA、ERG 图标（SpriteFrame），按 data.symbol 自动切换，ERA/ERG 共用这一个预制体
 *   claimBtn  ← TODO【缺节点】预制体里还没有"领取收益"按钮，需要美术/UI 在 shuhui-btn 旁边加一个再绑定；
 *               不绑也能运行，只是不能单独领取（赎回时合约会一并发放利息）
 *   claimLabel ← claimBtn 下的 Label（可选），显示 "领取 12.34"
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
    @property({ type: Button, tooltip: '领取收益按钮（预制体里暂无，需新增）' }) claimBtn: Button | null = null;
    @property({ type: Label, tooltip: '领取按钮文字（可选）' }) claimLabel: Label | null = null;
    @property({ type: SpriteFrame, tooltip: 'ERA 图标' }) eraFrame: SpriteFrame | null = null;
    @property({ type: SpriteFrame, tooltip: 'ERG 图标' }) ergFrame: SpriteFrame | null = null;

    onRedeem: ((data: MyPledgeData) => void) | null = null;
    onClaim: ((data: MyPledgeData) => void) | null = null;

    private data: MyPledgeData | null = null;

    protected onLoad() {
        checkBindings('MyPledge', {
            icon: this.icon, nameLabel: this.nameLabel, amountLabel: this.amountLabel, daysLabel: this.daysLabel,
            heldNum: this.heldNum, yesterdayNum: this.yesterdayNum, totalNum: this.totalNum, apyNum: this.apyNum,
            redeemBtn: this.redeemBtn,
        });
        this.redeemBtn?.node.on(Button.EventType.CLICK, this.onClickRedeem, this);
        this.claimBtn?.node.on(Button.EventType.CLICK, this.onClickClaim, this);
    }

    protected onDestroy() {
        if (this.redeemBtn?.isValid) this.redeemBtn?.node?.targetOff(this);
        if (this.claimBtn?.isValid) this.claimBtn?.node?.targetOff(this);
    }

    get symbol() {
        return this.data?.symbol ?? null;
    }

    /** 图标优先用预制体上挂的 eraFrame / ergFrame；没挂时用传入的 icon，都没有则保留预制体里的图标 */
    setData(data: MyPledgeData | null, icon?: SpriteFrame | null) {
        this.data = data;
        this.node.active = !!data; // 没质押时也显示，数值为 0
        if (!data) return;
        const locked = Date.now() < data.unlockAt;
        setFrame(this.icon, (data.symbol === 'ERA' ? this.eraFrame : this.ergFrame) ?? icon);
        setText(this.nameLabel, data.name);
        setText(this.amountLabel, `质押数量 ${fmt(data.amount, 0)} ${data.symbol}`);
        // 质押时间在数量下面单独一行，数量再长也不会重叠
        setText(this.daysLabel, locked
            ? `已质押 ${data.days} 天 · ${formatTime(data.unlockAt)} 解锁`
            : `已质押 ${data.days} 天`);
        setText(this.heldNum, numOrDash(data.held));
        setText(this.yesterdayNum, numOrDash(data.yesterday));
        setText(this.totalNum, numOrDash(data.total));
        setText(this.apyNum, data.apy != null ? `${fmt(data.apy, 1)}%` : '--');
        // 锁定期内按钮保持可点，点了提示解锁时间（比置灰更直观）
        if (this.redeemBtn) this.redeemBtn.interactable = true;
        if (this.claimBtn) this.claimBtn.interactable = data.pending > 0;
        if (this.claimLabel) setText(this.claimLabel, data.pending > 0 ? `领取 ${fmt(data.pending)}` : '暂无收益');
    }

    private onClickRedeem() {
        if (this.data) this.onRedeem?.(this.data);
    }

    private onClickClaim() {
        if (this.data && this.data.pending > 0) this.onClaim?.(this.data);
    }
}