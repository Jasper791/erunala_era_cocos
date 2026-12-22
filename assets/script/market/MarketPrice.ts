import { SpriteFrame } from 'cc';
import { util } from '../../common/util/Util';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import ContractHelper from '../common/ContractHelper';
import { shortAmount } from '../common/TokenBalance';
import { formatUnits, multiplyUint } from '../common/utils/number';
import type { PayOption } from './MarketTypes';

/** 换算和显示价格需要的字段 */
export type PriceInfo = Pick<PayOption, 'symbol' | 'price' | 'token'>;

/** 精度未知时的占位 */
const PLACEHOLDER = '—';

/** 市场价格显示：接口只返回最小单位金额，精度从代币合约读取，全局缓存 */
export default class MarketPrice {
    /** key 为代币地址，原生币为空字符串 */
    private static decimals = new Map<string, number>();
    private static icons = new Map<string, SpriteFrame>();

    /** 读取精度和币种图标；某个币种失败不影响其他币种，最后再抛出 */
    static async load(options: PriceInfo[]): Promise<void> {
        const errors: unknown[] = [];
        const tokens = Array.from(new Set(options.map(o => o.token ?? '')));
        const symbols = Array.from(new Set(options.map(o => o.symbol)));
        await Promise.all([
            ...tokens.map(async token => {
                try {
                    this.decimals.set(token, await ContractHelper.decimalsOf(token || undefined));
                } catch (err) {
                    errors.push(err);
                }
            }),
            ...symbols.map(symbol => this.loadIcon(symbol)),
        ]);
        if (errors.length > 0) throw errors[0];
    }

    private static async loadIcon(symbol: string) {
        if ((symbol !== 'ERA' && symbol !== 'ERG') || this.icons.has(symbol)) return;
        const frame = await util.resource.loadResource<SpriteFrame>(
            `ui-resource/common/icon-${symbol}/spriteFrame`, SpriteFrame);
        if (frame) this.icons.set(symbol, frame);
    }

    static iconOf(option: PayOption): SpriteFrame | null {
        return this.icons.get(option.symbol) ?? null;
    }

    /** 不带币种的金额 */
    static amount(option: PriceInfo, count = 1): string {
        const decimals = this.decimals.get(option.token ?? '');
        return decimals === undefined ? PLACEHOLDER : formatUnits(multiplyUint(option.price, String(count)), decimals);
    }

    /** 带币种的金额，例如 "60 ERA" */
    static text(option: PriceInfo, count = 1): string {
        return `${this.amount(option, count)} ${option.symbol}`;
    }

    /** 可用余额，只用于展示，查询失败返回占位 */
    static async balanceText(option: PayOption): Promise<string> {
        try {
            const raw = await ContractHelper.balanceOf(UserTokenManager.address, option.token);
            return `${shortAmount(formatUnits(raw, this.decimals.get(option.token ?? '')!))} ${option.symbol}`;
        } catch (err) {
            console.warn(`[MarketPrice] ${option.symbol} 余额查询失败`, err);
            return `${PLACEHOLDER} ${option.symbol}`;
        }
    }
}
