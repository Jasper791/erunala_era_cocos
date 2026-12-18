import type { TokenSymbol } from '../../common/config/contractConfig';

/** 兑换配置 */
export interface SwapConfig {
    /** 1 ERA 可兑换多少 ERG */
    eraToErg: number;
    /** 手续费率，0.003 = 0.30% */
    feeRate: number;
}

/** 可质押资产（质押卡片） */
export interface StakePool {
    symbol: TokenSymbol;
    /** 卡片标题，如 "ERA Chain" / "ERG Network" */
    name: string;
    /** 昨日收益 */
    yesterday: number;
    /** 累计收益 */
    total: number;
    /** 年化，百分数，4.8 = 4.8% */
    apy: number;
    /** 最小质押数量 */
    minAmount: number;
}

/** 我的质押 */
export interface MyPledge {
    symbol: TokenSymbol;
    name: string;
    /** 质押数量 */
    amount: number;
    /** 已质押天数 */
    days: number;
    /** 持仓估值 */
    held: number;
    /** 昨日收益 */
    yesterday: number;
    /** 累计收益 */
    total: number;
    /** 年化，百分数 */
    apy: number;
}

/**
 * 钱包页数据接口。
 * 目前是本地模拟数据；对接合约或服务端时只改这个文件，页面脚本不用动。
 * 写操作失败时 throw new Error('提示文字')，弹窗会直接显示这段文字。
 */
export default class WalletService {
    private static delay(ms = 300) {
        return new Promise(res => setTimeout(res, ms));
    }

    /** TODO: 替换为真实汇率/手续费接口 */
    static async getSwapConfig(): Promise<SwapConfig> {
        await this.delay();
        return { eraToErg: 50, feeRate: 0.003 };
    }

    /** TODO: 替换为真实质押池接口 */
    static async getPools(): Promise<StakePool[]> {
        await this.delay();
        return [
            { symbol: 'ERA', name: 'ERA Chain', yesterday: 7.64, total: 777.64, apy: 4.8, minAmount: 1 },
            { symbol: 'ERG', name: 'ERG Network', yesterday: 7.64, total: 777.64, apy: 6.2, minAmount: 1 },
        ];
    }

    /** TODO: 替换为真实"我的质押"接口；没有质押时返回 null */
    static async getMyPledge(): Promise<MyPledge | null> {
        await this.delay();
        return {
            symbol: 'ERA', name: 'ERA Chain', amount: 700, days: 1,
            held: 777, yesterday: 7.64, total: 777.64, apy: 4.8,
        };
    }

    /** TODO: 兑换。from 为支付币种，amount 为支付数量 */
    static async swap(from: TokenSymbol, amount: number): Promise<void> {
        console.log('[WalletService] swap', from, amount);
        await this.delay(600);
    }

    /** TODO: 质押 */
    static async stake(symbol: TokenSymbol, amount: number): Promise<void> {
        console.log('[WalletService] stake', symbol, amount);
        await this.delay(600);
    }

    /** TODO: 赎回 */
    static async redeem(symbol: TokenSymbol, amount: number): Promise<void> {
        console.log('[WalletService] redeem', symbol, amount);
        await this.delay(600);
    }
}
