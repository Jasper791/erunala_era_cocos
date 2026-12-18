import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import TokenBalance from '../../../script/common/TokenBalance';
import type { TokenSymbol } from '../../../common/config/contractConfig';
import { checkBindings, fmt, setText } from './WalletUtil';
const { ccclass, property } = _decorator;

/**
 * 顶部余额（挂在 BalanceSummary.prefab 根节点）
 * 自己监听 TokenBalance，余额变化时自动刷新。
 *
 * 编辑器绑定：
 *   eraNum  ← ERA/ERANum      ergNum  ← ERG/ERGNum
 *   eraIcon ← ERA/Icon        ergIcon ← ERG/Icon
 */
@ccclass('BalanceSummary')
export class BalanceSummary extends Component {
    @property({ type: Label, tooltip: 'ERA/ERANum' }) eraNum: Label = null!;
    @property({ type: Label, tooltip: 'ERG/ERGNum' }) ergNum: Label = null!;
    @property({ type: Sprite, tooltip: 'ERA/Icon' }) eraIcon: Sprite = null!;
    @property({ type: Sprite, tooltip: 'ERG/Icon' }) ergIcon: Sprite = null!;

    protected onLoad() {
        checkBindings('BalanceSummary', {
            eraNum: this.eraNum, ergNum: this.ergNum, eraIcon: this.eraIcon, ergIcon: this.ergIcon,
        });
        this.render();
        TokenBalance.onChange(this.render, this);
    }

    protected onDestroy() {
        TokenBalance.offChange(this.render, this);
    }

    /** 代币图标，给弹窗、我的质押复用 */
    getIcon(symbol: TokenSymbol): SpriteFrame | null {
        return (symbol === 'ERA' ? this.eraIcon : this.ergIcon)?.spriteFrame ?? null;
    }

    private render() {
        setText(this.eraNum, BalanceSummary.text('ERA'));
        setText(this.ergNum, BalanceSummary.text('ERG'));
    }

    /** 余额数值，还没查到时为 0 */
    static amount(symbol: TokenSymbol): number {
        const v = parseFloat(TokenBalance.get(symbol)?.amount ?? '');
        return isNaN(v) ? 0 : v;
    }

    /** 余额显示文字，还没查到时为 "--" */
    static text(symbol: TokenSymbol): string {
        return TokenBalance.get(symbol) ? fmt(this.amount(symbol)) : '--';
    }
}
