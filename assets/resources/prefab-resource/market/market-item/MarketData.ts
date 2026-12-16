import type { SpriteFrame } from 'cc';

/** 商品数据 */
export interface MarketData {
    id: number | string;
    name?: string;                      // 商品名称
    desc?: string;                      // 商品描述（支持富文本标签）
    price?: number;                     // 实际售价（折后价）
    currencyIcon?: SpriteFrame | null;  // 货币图标
    icon?: string | SpriteFrame | null; // 商品图标：远程 URL、resources 下路径或 SpriteFrame
    num?: number;                       // 商品数量，不传则隐藏
    discount?: number;                  // 折扣，3 表示 3 折；不传或不在 (0, 10) 内则隐藏
    soldOut?: boolean;                  // 是否已售罄（默认 false）
    limit?: number;                     // 限购次数，不传表示不限购
    bought?: number;                    // 已购买次数
}

/** 生成测试数据（每次返回新对象，购买次数互不影响） */
export function createMockMarketData(count = 18): MarketData[] {
    return Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        name: '商品名称',
        price: 200,
        num: 10,
        discount: 3,
        limit: 5,
        bought: 0,
    }));
}
