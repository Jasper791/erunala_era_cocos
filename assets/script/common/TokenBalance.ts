import { EventTarget } from "cc";
import { LinkKit } from "../../common/3rd/LinkKit";
import { TOKEN_ADDRESS } from "../../common/config/contractConfig";
import type { TokenSymbol } from "../../common/config/contractConfig";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import ContractHelper, { abiMethod } from "./ContractHelper";
import { formatUnits } from "./utils/number";

const TOKEN_ABI = [
  abiMethod("balanceOf", ["address"], ["uint256"]),
  abiMethod("decimals", [], ["uint8"]),
];
const CHANGED = "token-balance-changed";
const TIMEOUT = 10000;

export interface TokenInfo {
  /** 最小单位整数字符串，计算、比较时用这个 */
  raw: string;
  decimals: number;
  /** 完整金额，例如 "77123.5" */
  amount: string;
  /** 简写，界面显示用，例如 "7777"、"7.7万" */
  text: string;
}

/** 截断小数，不四舍五入，避免显示的余额比实际多 */
function truncate(amount: string, digits: number): string {
  const [whole, fraction = ""] = amount.split(".");
  const kept = fraction.slice(0, digits).replace(/0+$/, "");
  return kept ? `${whole}.${kept}` : whole;
}

/** 不足一万最多 2 位小数；一万以上显示「万」「亿」，保留 1 位小数 */
export function shortAmount(amount: string): string {
  const whole = amount.split(".")[0];
  if (whole.length > 8) return `${truncate(formatUnits(whole, 8), 1)}亿`;
  if (whole.length > 4) return `${truncate(formatUnits(whole, 4), 1)}万`;
  return truncate(amount, 2);
}

/**
 * ERA / ERG 余额，全局共用一份数据，任何地方都能用：
 *
 *   await TokenBalance.refresh();               // 手动刷新，返回是否全部成功
 *   TokenBalance.get("ERA")?.text;              // 同步读取，还没查到时为 null
 *   TokenBalance.onChange(this.render, this);   // 余额更新时通知，已有数据会立即回调一次
 *   TokenBalance.offChange(this.render, this);  // 在 onDestroy 里取消
 */
export default class TokenBalance {
  private static events = new EventTarget();
  private static balances: Partial<Record<TokenSymbol, TokenInfo>> = {};
  private static decimals: Partial<Record<TokenSymbol, number>> = {};
  /** balances 属于哪个钱包 */
  private static owner = "";
  private static version = 0;

  /** 读取已查到的余额；没查过或切换了账户时返回 null */
  static get(symbol: TokenSymbol): TokenInfo | null {
    return this.owner === UserTokenManager.address ? this.balances[symbol] ?? null : null;
  }

  /** 重新查询两个代币的余额；某个失败时保留它上次的值 */
  static async refresh(): Promise<boolean> {
    const owner = UserTokenManager.address;
    const version = ++this.version;
    const symbols = Object.keys(TOKEN_ADDRESS) as TokenSymbol[];
    const results = await Promise.all(symbols.map(symbol => this.query(symbol, owner).catch((err): null => {
      console.warn(`[TokenBalance] ${symbol} 余额查询失败:`, err);
      return null;
    })));
    const success = results.every(info => info !== null);
    // 全部失败不更新；期间又刷新过或切换了账户，以最新一次为准
    if (results.every(info => info === null)) return false;
    if (version !== this.version || owner !== UserTokenManager.address) return success;

    if (this.owner !== owner) this.balances = {};
    this.owner = owner;
    symbols.forEach((symbol, i) => {
      const info = results[i];
      if (info) this.balances[symbol] = info;
    });
    this.events.emit(CHANGED);
    return success;
  }

  static onChange(callback: () => void, target?: unknown): void {
    this.events.on(CHANGED, callback, target);
    if (this.owner && this.owner === UserTokenManager.address) callback.call(target);
  }

  static offChange(callback: () => void, target?: unknown): void {
    this.events.off(CHANGED, callback, target);
  }

  private static async query(symbol: TokenSymbol, owner: string): Promise<TokenInfo> {
    if (!owner) throw new Error("请先登录钱包");
    if (!LinkKit.instance.web3) throw new Error("钱包尚未初始化");
    const { methods } = ContractHelper.contract(TOKEN_ABI, TOKEN_ADDRESS[symbol], symbol);
    const read = async () => {
      // 精度不会变，只查一次
      const decimals = this.decimals[symbol] ??= Number(await methods.decimals().call());
      const raw = String(await methods.balanceOf(owner).call());
      const amount = formatUnits(raw, decimals);
      return { raw, decimals, amount, text: shortAmount(amount) };
    };
    // 钱包插件失联时请求可能一直不返回
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("查询超时")), TIMEOUT);
    });
    return Promise.race([read(), timeout]).finally(() => clearTimeout(timer));
  }
}
