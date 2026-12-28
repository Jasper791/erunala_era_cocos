import type { MarketTask } from './MarketTx';

/** 一种支付方式 */
export interface PayOption {
    /** 币种符号 */
    symbol: string;
    /** 每件价格，最小单位 */
    price: string;
    /** ERC20 代币地址；原生币支付时不传 */
    token?: string;
    /** 生成购买交易，count 为件数 */
    createTask(count: number): Promise<MarketTask>;
}

/** 列表里的一个商品，三种市场统一成这个结构给页面显示 */
export interface MarketEntry {
    /** 查详情用的编号 */
    id: string;
    name: string;
    desc: string;
    /** 商品图片地址；不传则显示预制体默认图 */
    image?: string;
    /** 空数组表示暂不支持购买 */
    options: PayOption[];
    /** 单次最多可买件数 */
    maxCount: number;
    /** 剩余件数；不传则不显示 */
    stock?: string;
    /** 仅自己的挂单有值，此时不能购买，只能撤单 */
    cancelTask?: MarketTask;
}

export interface MarketPage {
    entries: MarketEntry[];
    hasMore: boolean;
}

/** 一种市场，对应商店页面的一个页签 */
export interface MarketSource {
    title: string;
    /** 分页查询，不分页的市场只有第 1 页 */
    load(pageNum: number): Promise<MarketPage>;
    /** 购买前重新核价；返回 null 表示已下架或失效 */
    detail(id: string): Promise<MarketEntry | null>;
}
