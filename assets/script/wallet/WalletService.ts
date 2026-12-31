import type { TokenSymbol } from '../../common/config/contractConfig';
import { formatUnits } from '../common/utils/number';
import WalletContract, { DEFAULT_SLIPPAGE_BPS } from './WalletContract';
import type { SwapReserves } from './WalletContract';

/**
 * 页面字段 ↔ 合约字段 对照（缺的字段统一标 TODO【缺字段】，界面上显示 "--"）：
 *
 *   区域        字段          来源
 *   ─────────  ────────────  ──────────────────────────────────────────────
 *   兑换        汇率/预计到账   SwapPool.getReserves()
 *               手续费率       SwapPool.FEE_BPS()
 *   可质押卡片  APY           getPoolInfo().actualRatePerDay 按 365 天复利
 *               质押周期       getPoolInfo().lockDuration
 *               累计收益       暂用 getPendingReward（待领取）
 *   我的质押    每条质押记录一张卡片，数据来自 getPositionsPaged
 *               质押数量/天数   amount / stakedAt
 *               质押周期       lockDuration（质押时冻结）
 *               近24小时收益   last24h
 *               累计收益       暂用 pending（待领取）
 *               APY           冻结的 ratePerDay × 当前衰减，按 365 天复利
 *               锁定到期       lockEnd
 */

/** 兑换配置 */
export interface SwapConfig {
    /** 手续费率，0.003 = 0.30% */
    feeRate: number;
    /** 池子储备（最小单位整数）和手续费基点，汇率、预计到账都用它做整数运算，避免浮点误差；没加载到时为 null */
    reserves: SwapReserves | null;
    /** 滑点保护，基点（100 = 1%） */
    slippageBps: bigint;
}

/** 可质押资产（质押卡片） */
export interface StakePool {
    symbol: TokenSymbol;
    /** 卡片标题，如 "ERA Chain" / "ERG Network" */
    name: string;
    /** 累计收益。TODO【缺字段】合约只有「当前待领取」，没有历史已领取总额；暂用待领取，null 显示 "--" */
    total: number | null;
    /** 年化，百分数，4.8 = 4.8%；衰减后的实际值 */
    apy: number | null;
    /** 每日收益率（相对本金），0.001 = 0.1%；衰减后的实际值 */
    dailyRate: number | null;
    /** 最小质押数量 */
    minAmount: number;
    /** 质押周期（锁定期），秒 */
    lockDuration: number;
    /** 全池质押总额 */
    totalStaked: number;
}

/** 我的质押：一条质押记录 */
export interface MyPledge {
    /** 质押记录编号，赎回和领取都按它操作 */
    stakeId: string;
    symbol: TokenSymbol;
    name: string;
    /** 质押数量 */
    amount: number;
    /** 已质押天数 */
    days: number;
    /** 质押周期（锁定期），秒 */
    lockDuration: number;
    /** 近 24 小时收益 */
    income24h: number;
    /** 累计收益。TODO【缺字段】暂用待领取 */
    total: number | null;
    /** 当前可领取利息 */
    pending: number;
    /** 年化，百分数 */
    apy: number | null;
    /** 锁定到期时间，毫秒时间戳 */
    unlockAt: number;
}

const POOL_NAME: Record<TokenSymbol, string> = { ERA: 'ERA Chain', ERG: 'ERG Network' };
const SYMBOLS: TokenSymbol[] = ['ERA', 'ERG'];

function num(raw: string, decimals: number): number {
    return parseFloat(formatUnits(raw || '', decimals));
}

/**
 * 链上日利率 → 每日收益率。
 * TODO【待确认】文档只说是「相对 1 个代币本金的日产出(wei)」，这里按 rate / 10^decimals 理解。
 */
function dailyRate(rateRaw: string, decimals: number): number | null {
    const v = num(rateRaw, decimals);
    return isFinite(v) ? v : null;
}

/** 每日收益率 → APY（百分数），按 365 天复利，和合约 actualApy 的口径一致 */
function apyOf(rate: number | null): number | null {
    if (rate == null) return null;
    const apy = (Math.pow(1 + rate, 365) - 1) * 100;
    return isFinite(apy) ? apy : null;
}

/**
 * 钱包页数据接口：把合约数据整理成页面要用的结构。
 * 写操作失败时 throw new Error('提示文字')，弹窗会直接显示这段文字。
 */
export default class WalletService {
    static async getSwapConfig(): Promise<SwapConfig> {
        const r = await WalletContract.getSwapReserves();
        return {
            feeRate: Number(r.feeBps) / 10000,
            reserves: r,
            slippageBps: DEFAULT_SLIPPAGE_BPS,
        };
    }

    static async getPools(): Promise<StakePool[]> {
        return Promise.all(SYMBOLS.map(async symbol => {
            const [info, pending] = await Promise.all([
                WalletContract.getPoolInfo(symbol),
                WalletContract.getPendingReward(symbol).catch((): null => null),
            ]);
            const rate = dailyRate(info.actualRatePerDayRaw, info.decimals);
            return {
                symbol,
                name: POOL_NAME[symbol],
                total: pending == null ? null : num(pending, info.decimals),
                apy: apyOf(rate),
                dailyRate: rate,
                minAmount: num(info.minStakeRaw, info.decimals),
                lockDuration: info.lockDuration,
                totalStaked: num(info.totalStakedRaw, info.decimals),
            };
        }));
    }

    /** 当前钱包的全部质押记录：先 ERA 后 ERG，同一币种最新的在最前 */
    static async getMyPledges(): Promise<MyPledge[]> {
        const lists = await Promise.all(SYMBOLS.map(async symbol => {
            const [info, positions] = await Promise.all([
                WalletContract.getPoolInfo(symbol),
                WalletContract.getPositions(symbol),
            ]);
            const nominal = dailyRate(info.rewardRatePerDayRaw, info.decimals);
            const actual = dailyRate(info.actualRatePerDayRaw, info.decimals);
            // TODO【待确认】记录里冻结的是名义日利率，实际利率按池子当前的衰减比例折算
            const decay = nominal && actual != null ? actual / nominal : null;
            return positions.map((p): MyPledge => {
                const rate = dailyRate(p.ratePerDayRaw, p.decimals);
                const pending = num(p.pendingRaw, p.decimals);
                return {
                    stakeId: p.stakeId,
                    symbol,
                    name: POOL_NAME[symbol],
                    amount: num(p.amountRaw, p.decimals),
                    days: p.stakedAt > 0 ? Math.max(0, Math.floor((Date.now() / 1000 - p.stakedAt) / 86400)) : 0,
                    lockDuration: p.lockDuration,
                    income24h: num(p.last24hRaw, p.decimals),
                    total: pending,
                    pending,
                    apy: rate == null || decay == null ? null : apyOf(rate * decay),
                    unlockAt: p.lockEnd * 1000,
                };
            });
        }));
        return lists.reduce((all, list) => all.concat(list), []);
    }

    static async swap(from: TokenSymbol, amount: number, slippage?: number): Promise<void> {
        const bps = slippage == null ? undefined : BigInt(Math.round(slippage * 10000));
        await WalletContract.swap(from, amount, bps);
    }

    static async stake(symbol: TokenSymbol, amount: number): Promise<void> {
        await WalletContract.stake(symbol, amount);
    }

    static async redeem(symbol: TokenSymbol, stakeId: string, amount: number): Promise<void> {
        await WalletContract.unstake(symbol, stakeId, amount);
    }

    static async claim(symbol: TokenSymbol, stakeId: string): Promise<void> {
        await WalletContract.claim(symbol, stakeId);
    }
}
