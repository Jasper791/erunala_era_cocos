import BlindBoxServiceNet from "../../serviceNet/BlindBoxServiceNet";
import type { BlindBoxPurchasePreview } from "../../serviceNet/BlindBoxServiceNet";
import { formatUnits, isUint, multiplyUint } from "../common/utils/number";

export { formatUnits };   // Market.ts 从这里引用

/** 9-11 返回但 BlindBoxPurchasePreview 里还没声明的字段 */
export type BlindBoxPreview = BlindBoxPurchasePreview & {
  /** 每盒最小单位价格 */
  unitPrice?: string;
  purchaseInfo?: { minCount?: number; maxCount?: string };
};

/** 盲盒单价，unitPrice 为最小单位整数字符串 */
export interface BlindBoxPrice {
  unitPrice: string;
  decimals: number;
  symbol: string;
  isMainCoin: boolean;
  /** ERC20 支付代币地址，主币支付时忽略 */
  tokenAddress?: string;
  /** 单次购买上限，未知时缺失 */
  maxCount?: number;
}

interface PriceSource {
  boxIdText: string;
  price?: string;
}

const cache = new Map<string, BlindBoxPrice>();
/** 9-11 同一时间只能有一个请求，商城查价和购买共用这个队列 */
let queue: Promise<unknown> = Promise.resolve();

function cacheKey(box: PriceSource): string {
  return `${box.boxIdText}:${box.price ?? ""}`;
}

/** 排队查询 9-11。id 必须传链上 boxId，不是商城行的数据库 id */
export function queryBlindBoxPreview(boxIdText: string, count: number): Promise<BlindBoxPreview> {
  const current = queue.then(() => BlindBoxServiceNet.queryPurchasePreview(boxIdText, count, boxIdText));
  queue = current.catch((): void => undefined);
  return current as Promise<BlindBoxPreview>;
}

/** 查询盲盒单价与币种（9-4 列表不返回币种精度，所以用 9-11 查 1 盒的报价） */
export async function loadBlindBoxPrice(box: PriceSource): Promise<BlindBoxPrice> {
  const key = cacheKey(box);
  const cached = cache.get(key);
  if (cached) return cached;

  const preview = await queryBlindBoxPreview(box.boxIdText, 1);
  const unitPrice = preview.unitPrice ?? box.price;
  const decimals = preview.tokenDecimals;
  if (!isUint(unitPrice)) throw new Error("盲盒价格无效");
  // 精度未知时不能默认按 18 位换算
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new Error("支付币种精度未知，暂时无法显示价格");
  }
  const maxCount = Number(preview.purchaseInfo?.maxCount);
  const price: BlindBoxPrice = {
    unitPrice,
    decimals,
    symbol: preview.tokenSymbol ?? "",
    isMainCoin: preview.isMainCoin,
    tokenAddress: preview.tokenAddress,
    maxCount: Number.isSafeInteger(maxCount) && maxCount > 0 ? maxCount : undefined,
  };
  cache.set(key, price);
  return price;
}

/** 价格变化后清除缓存，下次打开弹窗重新查询 */
export function clearBlindBoxPrice(box: PriceSource): void {
  cache.delete(cacheKey(box));
}

/** 金额 + 币种，例如 "198000 ERA" */
export function formatBlindBoxAmount(price: BlindBoxPrice, count: number): string {
  const amount = formatUnits(multiplyUint(price.unitPrice, String(count)), price.decimals);
  return price.symbol ? `${amount} ${price.symbol}` : amount;
}
