import type { TokenSymbol } from '../../common/config/contractConfig';
import { formatUnits } from '../common/utils/number';
import WalletContract, { DEFAULT_SLIPPAGE_BPS } from './WalletContract';

/**
 * 页面字段 ↔ 合约字段 对照（缺的字段统一标 TODO【缺字段】，界面上显示 "--"）：
 *
 *   区域        字段          来源
 *   ─────────  ────────────  ──────────────────────────────────────────────
 *   兑换        汇率/预计到账   SwapPool.getReserves()
 *               手续费率       SwapPool.FEE_BPS()
 *   可质押卡片  APY           rewardRatePerDay × 365（名义值，未计平方根衰减）
 *               昨日收益       【缺字段】
 *               累计收益       暂用 getPendingReward（待领取）
 *   我的质押    质押数量/天数   stakes(user).amount / stakedAt
 *               持仓估值       暂用 本金 + 待领取（同币种数量，非法币估值）
 *               昨日收益       【缺字段】
 *               累计收益       暂用 getPendingReward（待领取）
 *               锁定到期       stakedAt + lockDuration
 */

/** 兑换配置 */
export interface SwapConfig {
    /** 手续费率，0.003 = 0.30% */
    feeRate: number;
    /** 池子 ERA 储备（展示单位） */
    reserveEra: number;
    /** 池子 ERG 储备（展示单位） */
    reserveErg: number;
    /** 滑点保护，0.01 = 1% */
    slippage: number;
}

/** 可质押资产（质押卡片） */
export interface StakePool {
    symbol: TokenSymbol;
    /** 卡片标题，如 "ERA Chain" / "ERG Network" */
    name: string;
    /** 昨日收益。TODO【缺字段】合约无此数据，需服务端按日统计或合约加事件聚合；null 显示 "--" */
    yesterday: number | null;
    /** 累计收益。TODO【缺字段】合约只有「当前待领取」，没有历史已领取总额；暂用待领取，null 显示 "--" */
    total: number | null;
    /** 年化，百分数，4.8 = 4.8%；名义值 */
    apy: number | null;
    /** 每日收益率（相对本金），0.001 = 0.1%；名义值 */
    dailyRate: number | null;
    /** 最小质押数量 */
    minAmount: number;
    /** 锁定期，秒 */
    lockDuration: number;
    /** 全池质押总额 */
    totalStaked: number;
}

/** 我的质押 */
export interface MyPledge {
    symbol: TokenSymbol;
    name: string;
    /** 质押数量 */
    amount: number;
    /** 已质押天数 */
    days: number;
    /** 持仓估值。TODO【缺字段】没有价格接口，暂用「本金 + 待领取」的同币种数量 */
    held: number | null;
    /** 昨日收益。TODO【缺字段】同质押卡片 */
    yesterday: number | null;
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
    return parseFloat(formatUnits(raw, decimals));
}

/**
 * rewardRatePerDay → 每日收益率。
 * TODO【待确认】文档只说是「相对 1 个代币本金的日产出(wei)」，这里按 rate / 10^decimals 理解；
 *   另外实际发放会按「池余额平方根」衰减，衰减公式文档没给，所以这里的 APY、预计每日收益都是名义值，
 *   会比实际到账偏高。请合约方给出衰减公式或直接提供 getCurrentDailyRate()。
 */
function dailyRate(rateRaw: string, decimals: number): number | null {
    const v = num(rateRaw, decimals);
    return isFinite(v) ? v : null;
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
            reserveEra: num(r.eraRaw, r.eraDecimals),
            reserveErg: num(r.ergRaw, r.ergDecimals),
            slippage: Number(DEFAULT_SLIPPAGE_BPS) / 10000,
        };
    }

    static async getPools(): Promise<StakePool[]> {
        return Promise.all(SYMBOLS.map(async symbol => {
            const [info, mine] = await Promise.all([
                WalletContract.getPoolInfo(symbol),
                WalletContract.getUserStake(symbol).catch(() => null),
            ]);
            const rate = dailyRate(info.rewardRatePerDayRaw, info.decimals);
            return {
                symbol,
                name: POOL_NAME[symbol],
                yesterday: null,
                total: mine ? num(mine.pendingRaw, info.decimals) : null,
                apy: rate == null ? null : rate * 365 * 100,
                dailyRate: rate,
                minAmount: num(info.minStakeRaw, info.decimals),
                lockDuration: info.lockDuration,
                totalStaked: num(info.totalStakedRaw, info.decimals),
            };
        }));
    }

    /** 当前钱包在两个池子的质押，没质押的不返回 */
    static async getMyPledges(): Promise<MyPledge[]> {
        const list = await Promise.all(SYMBOLS.map(async symbol => {
            const [info, mine] = await Promise.all([
                WalletContract.getPoolInfo(symbol),
                WalletContract.getUserStake(symbol),
            ]);
            if (!mine || mine.amountRaw === '0') return null;
            const amount = num(mine.amountRaw, mine.decimals);
            const pending = num(mine.pendingRaw, mine.decimals);
            const rate = dailyRate(info.rewardRatePerDayRaw, info.decimals);
            const now = Date.now();
            return {
                symbol,
                name: POOL_NAME[symbol],
                amount,
                days: mine.stakedAt > 0 ? Math.max(0, Math.floor((now / 1000 - mine.stakedAt) / 86400)) : 0,
                held: amount + pending,
                yesterday: null,
                total: pending,
                pending,
                apy: rate == null ? null : rate * 365 * 100,
                unlockAt: (mine.stakedAt + info.lockDuration) * 1000,
            } as MyPledge;
        }));
        return list.filter((p): p is MyPledge => !!p);
    }

    static async swap(from: TokenSymbol, amount: number, slippage?: number): Promise<void> {
        const bps = slippage == null ? undefined : BigInt(Math.round(slippage * 10000));
        await WalletContract.swap(from, amount, bps);
    }

    static async stake(symbol: TokenSymbol, amount: number): Promise<void> {
        await WalletContract.stake(symbol, amount);
    }

    static async redeem(symbol: TokenSymbol, amount: number): Promise<void> {
        await WalletContract.unstake(symbol, amount);
    }

    static async claim(symbol: TokenSymbol): Promise<void> {
        await WalletContract.claim(symbol);
    }
}
