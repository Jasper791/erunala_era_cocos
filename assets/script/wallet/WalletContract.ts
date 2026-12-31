import { TOKEN_ADDRESS, WALLET_CONTRACT } from "../../common/config/contractConfig";
import type { TokenSymbol } from "../../common/config/contractConfig";
import { chainInfo } from "../../resources/config-rerouce/chain-config";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import ContractHelper, { abiMethod, sameAddress } from "../common/ContractHelper";
import TokenBalance from "../common/TokenBalance";
import { compareUint, formatUnits, isUint, parseUnits } from "../common/utils/number";
import { WALLET_REJECTED_TEXT } from "../../common/util/WalletError";

/**
 * 资产页合约：ERA / ERG 单币质押 + ERA⇄ERG 兑换。
 * 签名来自《ERA质押 / ERG质押 / swap兑换》接口文档（2026/12/18 Constantin）。
 *
 * 质押池完整 ABI 见 common/config/abis/StakingPool.json、StakingPoolERG.json，这里只声明用到的方法。
 * 每次质押是一条独立的记录（stakeId），利率和锁定期在质押时冻结，赎回、领取都按记录操作。
 * TODO【缺数据】abis/SwapPool.json 没有放进项目，拿到后核对一次签名。
 */
const STAKING_POOL_ABI = [
  // minStake / lockDuration / ratePerDay / totalStaked / poolBalance / decayFactor / actualRatePerDay / actualApy
  // 文档返回的是全 uint256 的 tuple，编码和 8 个 uint256 一样
  abiMethod("getPoolInfo", [], Array(8).fill("uint256")),
  abiMethod("getPendingReward", ["address"], ["uint256"]),
  abiMethod("stake", ["uint256"]),
  // (stakeId, 赎回数量)，合约会同时发放这条记录的全部未领利息
  abiMethod("unstakePosition", ["uint256", "uint256"]),
  abiMethod("claimPosition", ["uint256"]),
  // owner / amount / stakedAt / lastRewardAt / ratePerDay / lockDuration
  abiMethod("positions", ["uint256"], ["address", "uint256", "uint256", "uint256", "uint256", "uint256"]),
  // (钱包, 跳过条数, 每页条数) → (记录列表, 总数)，最新的在最前
  {
    type: "function", name: "getPositionsPaged", stateMutability: "view",
    inputs: ["address", "uint256", "uint256"].map((type, i) => ({ name: `arg${i}`, type })),
    outputs: [
      {
        name: "page", type: "tuple[]",
        components: ["stakeId", "amount", "stakedAt", "lockEnd", "stakedDays", "pending", "last24h", "ratePerDay", "lockDuration"]
          .map(name => ({ name, type: "uint256" })),
      },
      { name: "total", type: "uint256" },
    ],
  },
];

/** 质押记录每页条数，合约单页上限默认也是 20 */
const POSITION_PAGE_SIZE = 20;

const SWAP_POOL_ABI = [
  // 手续费率，基点制（30 = 0.3%），常量
  abiMethod("FEE_BPS", [], ["uint256"]),
  // (ERA 储备, ERG 储备)
  abiMethod("getReserves", [], ["uint256", "uint256"]),
  abiMethod("swapERAForERG", ["uint256", "uint256"]),
  abiMethod("swapERGForERA", ["uint256", "uint256"]),
];

const ERC20_ABI = [
  abiMethod("balanceOf", ["address"], ["uint256"]),
  abiMethod("decimals", [], ["uint8"]),
];

/** 默认滑点 1%；TODO【待确认】产品没给滑点值，也没有滑点设置入口 */
export const DEFAULT_SLIPPAGE_BPS = 100n;

const ACTION_TEXT = { stake: "质押", unstake: "赎回", claimPosition: "领取收益", swap: "兑换" };

/** 质押池的链上参数（金额均为最小单位字符串） */
export interface PoolChainInfo {
  symbol: TokenSymbol;
  decimals: number;
  /** 锁定期，秒 */
  lockDuration: number;
  minStakeRaw: string;
  /** 每日奖励率：相对 1 个代币本金的日产出（最小单位）。TODO【待确认】精度是否固定 1e18 */
  rewardRatePerDayRaw: string;
  /** 衰减后的实际日利率，精度同上 */
  actualRatePerDayRaw: string;
  totalStakedRaw: string;
}

/** 一条质押记录 */
export interface StakePosition {
  symbol: TokenSymbol;
  decimals: number;
  stakeId: string;
  amountRaw: string;
  /** 质押时间、解锁时间，秒级时间戳 */
  stakedAt: number;
  lockEnd: number;
  /** 质押时冻结的锁定期（秒）和日利率 */
  lockDuration: number;
  ratePerDayRaw: string;
  /** 当前可领取利息、近 24 小时收益（最小单位） */
  pendingRaw: string;
  last24hRaw: string;
}

/** 兑换池储备（最小单位）和手续费率 */
export interface SwapReserves {
  eraRaw: string;
  ergRaw: string;
  /** 手续费率，基点（30 = 0.3%），来自 FEE_BPS() */
  feeBps: bigint;
  eraDecimals: number;
  ergDecimals: number;
}

export default class WalletContract {
  private static decimalsCache: Partial<Record<TokenSymbol, number>> = {};
  /** FEE_BPS 是合约常量，读一次就缓存 */
  private static feeBpsCache: bigint | null = null;

  // ================= 只读 =================

  static async decimals(symbol: TokenSymbol): Promise<number> {
    const cached = this.decimalsCache[symbol] ?? TokenBalance.get(symbol)?.decimals;
    if (cached !== undefined) return cached;
    const value = Number(await this.token(symbol).methods.decimals().call());
    if (!Number.isInteger(value) || value < 0) throw new Error(`无法读取 ${symbol} 精度`);
    return (this.decimalsCache[symbol] = value);
  }

  static async getPoolInfo(symbol: TokenSymbol): Promise<PoolChainInfo> {
    const [decimals, info] = await Promise.all([
      this.decimals(symbol),
      this.pool(symbol).methods.getPoolInfo().call(),
    ]);
    return {
      symbol, decimals,
      minStakeRaw: this.uint(info[0]),
      lockDuration: Number(info[1]),
      rewardRatePerDayRaw: this.uint(info[2]),
      totalStakedRaw: this.uint(info[3]),
      actualRatePerDayRaw: this.uint(info[6]),
    };
  }

  /** 当前钱包在这个池子的全部待领取利息（最小单位）；没登录时返回 null */
  static async getPendingReward(symbol: TokenSymbol): Promise<string | null> {
    const owner = UserTokenManager.address;
    return owner ? this.uint(await this.pool(symbol).methods.getPendingReward(owner).call()) : null;
  }

  /** 当前钱包在这个池子的全部质押记录，最新的在最前；没登录时为空 */
  static async getPositions(symbol: TokenSymbol): Promise<StakePosition[]> {
    const owner = UserTokenManager.address;
    if (!owner) return [];
    const { methods } = this.pool(symbol);
    const decimals = await this.decimals(symbol);
    const list = new Map<string, StakePosition>();   // 翻页期间有新质押时，前一页的记录会重复出现
    for (let offset = 0; ;) {
      const result = await methods.getPositionsPaged(owner, offset, POSITION_PAGE_SIZE).call();
      const page: any[] = result[0];
      page.forEach(p => {
        const stakeId = this.uint(p.stakeId);
        list.set(stakeId, {
          symbol, decimals, stakeId,
          amountRaw: this.uint(p.amount),
          stakedAt: Number(p.stakedAt),
          lockEnd: Number(p.lockEnd),
          lockDuration: Number(p.lockDuration),
          ratePerDayRaw: this.uint(p.ratePerDay),
          pendingRaw: this.uint(p.pending),
          last24hRaw: this.uint(p.last24h),
        });
      });
      offset += page.length;
      if (page.length === 0 || offset >= Number(result[1])) return Array.from(list.values());
    }
  }

  /** 兑换池储备 getReserves() + 手续费率 FEE_BPS() */
  static async getSwapReserves(): Promise<SwapReserves> {
    const pool = this.swapPool();
    const [reserves, feeBps, eraDecimals, ergDecimals] = await Promise.all([
      pool.methods.getReserves().call(),
      this.feeBps(),
      this.decimals("ERA"),
      this.decimals("ERG"),
    ]);
    return { eraRaw: this.uint(reserves[0]), ergRaw: this.uint(reserves[1]), feeBps, eraDecimals, ergDecimals };
  }

  static async feeBps(): Promise<bigint> {
    if (this.feeBpsCache !== null) return this.feeBpsCache;
    const value = BigInt(this.uint(await this.swapPool().methods.FEE_BPS().call()));
    if (value >= 10000n) throw new Error("兑换手续费率异常");
    return (this.feeBpsCache = value);
  }

  /** 恒定乘积报价：扣手续费后 out = in·Rout / (Rin + in)，最小单位 */
  static quote(inRaw: string, reserveInRaw: string, reserveOutRaw: string, feeBps: bigint): string {
    const amountIn = BigInt(inRaw) * (10000n - feeBps);
    const rin = BigInt(reserveInRaw) * 10000n;
    if (amountIn <= 0n || BigInt(reserveOutRaw) <= 0n) return "0";
    return ((amountIn * BigInt(reserveOutRaw)) / (rin + amountIn)).toString();
  }

  /** 池子当前价格：1 个 from 能换多少 to（十进制字符串，18 位小数，不含手续费和价格冲击）；没有流动性时返回 "0" */
  static spotRate(from: TokenSymbol, r: SwapReserves): string {
    const [rin, rout, inDecimals, outDecimals] = from === "ERA"
      ? [r.eraRaw, r.ergRaw, r.eraDecimals, r.ergDecimals]
      : [r.ergRaw, r.eraRaw, r.ergDecimals, r.eraDecimals];
    if (rin === "0" || rout === "0") return "0";
    return formatUnits((BigInt(rout) * pow10(inDecimals + 18) / (BigInt(rin) * pow10(outDecimals))).toString(), 18);
  }

  // ================= 写操作（需要钱包签名） =================

  /** 质押；amount 为界面上的数量 */
  static stake(symbol: TokenSymbol, amount: number): Promise<string> {
    return this.run("stake", async wallet => {
      const poolAddress = WALLET_CONTRACT.StakingPool[symbol];
      // 发交易前统一校验（弹窗不做校验）：数量 > 0、不低于 minStakeAmount（实时读合约）、余额足够（prepareErc20）
      const info = await this.getPoolInfo(symbol);
      const raw = this.toRaw(amount, info.decimals, TokenBalance.get(symbol)?.raw);
      if (compareUint(raw, info.minStakeRaw) < 0) {
        throw new Error(`最低质押 ${formatUnits(info.minStakeRaw, info.decimals)} ${symbol}`);
      }
      // 余额检查 + 额度不足时先授权给质押池（本金托管在质押合约）
      await ContractHelper.prepareErc20({ token: TOKEN_ADDRESS[symbol], wallet, amount: raw, spender: poolAddress });
      return { contract: this.pool(symbol), method: "stake", args: [raw] };
    });
  }

  /** 赎回一条质押记录的本金（可部分赎回），合约会同时发放这条记录的全部未领利息 */
  static unstake(symbol: TokenSymbol, stakeId: string, amount: number): Promise<string> {
    return this.run("unstake", async wallet => {
      const [decimals, position] = await Promise.all([
        this.decimals(symbol),
        this.pool(symbol).methods.positions(stakeId).call(),
      ]);
      const hold = this.uint(position[1]);
      if (hold === "0" || !sameAddress(position[0], wallet)) throw new Error("这笔质押不存在或已赎回，请刷新页面");
      const unlockAt = (Number(position[2]) + Number(position[5])) * 1000;
      if (Date.now() < unlockAt) throw new Error(`锁定期未满，${formatTime(unlockAt)} 后可赎回`);
      let raw = this.toRaw(amount, decimals, hold);
      if (compareUint(raw, hold) > 0) throw new Error("赎回数量不能超过持仓数量");
      // 输入框只有 2 位小数，「全部赎回」会剩下不到 0.01 的零头，这时按全部赎回处理
      if (BigInt(hold) - BigInt(raw) < pow10(Math.max(decimals - 2, 0))) raw = hold;
      return { contract: this.pool(symbol), method: "unstakePosition", args: [stakeId, raw] };
    });
  }

  /** 单独领取一条质押记录的利息，不动本金 */
  static claim(symbol: TokenSymbol, stakeId: string): Promise<string> {
    return this.run("claimPosition", async () => (
      { contract: this.pool(symbol), method: "claimPosition", args: [stakeId] }
    ));
  }

  /** 兑换：from 为支付币种，amount 为支付数量；按当前储备和滑点算最少到账 */
  static swap(from: TokenSymbol, amount: number, slippageBps = DEFAULT_SLIPPAGE_BPS): Promise<string> {
    return this.run("swap", async wallet => {
      const r = await this.getSwapReserves();
      const isEraIn = from === "ERA";
      const raw = this.toRaw(amount, isEraIn ? r.eraDecimals : r.ergDecimals, TokenBalance.get(from)?.raw);
      const out = this.quote(raw, isEraIn ? r.eraRaw : r.ergRaw, isEraIn ? r.ergRaw : r.eraRaw, r.feeBps);
      const minOut = ((BigInt(out) * (10000n - slippageBps)) / 10000n).toString();
      if (minOut === "0") throw new Error("兑换数量过小或池子流动性不足");
      await ContractHelper.prepareErc20({ token: TOKEN_ADDRESS[from], wallet, amount: raw, spender: WALLET_CONTRACT.SwapPool });
      return { contract: this.swapPool(), method: isEraIn ? "swapERAForERG" : "swapERGForERA", args: [raw, minOut] };
    });
  }

  // ================= 内部 =================

  /**
   * 写操作统一流程：连接钱包 → 核对网络 → 业务检查/授权 → 再核对一次 → 签名 → 等上链。
   * TODO【缺接口】这几个合约没有服务端交易结果查询（挖矿有 queryMiningTxResult），
   *   这里直接等 receipt；等待期间关掉页面不会丢交易，但回来后不会提示结果，只能靠刷新数据。
   */
  private static async run(
    action: keyof typeof ACTION_TEXT,
    build: (wallet: string) => Promise<{ contract: any; method: string; args: string[] }>,
  ): Promise<string> {
    return LoadingManager.run(async () => {
      try {
        const wallet = await ContractHelper.connect();
        await ContractHelper.verify(wallet, chainInfo.id);
        const { contract, method, args } = await build(wallet);
        // 授权可能等了很久，发交易前再核对一次
        await ContractHelper.verify(wallet, chainInfo.id);
        const hash = await ContractHelper.send({
          contract, method, args, from: wallet,
          loadingText: `请在钱包中确认${ACTION_TEXT[action]}`, waitReceipt: true,
        });
        TokenBalance.refresh();
        return hash;
      } catch (err: any) {
        console.error(`[WalletContract] ${action} failed`, err);
        throw new Error(this.friendly(err, ACTION_TEXT[action]));
      }
    }, "处理中");
  }

  /**
   * 界面数量 → 最小单位。点「全部」时输入框会按 2 位小数四舍五入，可能比实际余额多一点点，
   * 超出不到 0.01 时按 cap（余额 / 持仓）全部处理，避免交易 revert。
   */
  private static toRaw(amount: number, decimals: number, cap?: string): string {
    if (!isFinite(amount) || amount <= 0) throw new Error("请输入正确的数量");
    const raw = parseUnits(amount.toFixed(Math.min(decimals, 8)), decimals);
    if (raw === "0") throw new Error("数量过小");
    if (cap && isUint(cap) && compareUint(raw, cap) > 0) {
      const dust = pow10(Math.max(decimals - 2, 0));
      if (BigInt(raw) - BigInt(cap) <= dust) return cap;
    }
    return raw;
  }

  private static friendly(err: any, action: string): string {
    const msg = String(err?.message ?? err ?? "");
    if (ContractHelper.isRejected(err)) return WALLET_REJECTED_TEXT;
    if (/insufficient funds/i.test(msg)) return "钱包主币不足以支付网络费用";
    if (/reverted|revert/i.test(msg)) {
      // TODO【缺数据】合约 revert 原因文档没给，拿到错误码表后在这里翻译成中文
      const reason = msg.match(/reverted:?\s*([^,\n]+)/i)?.[1];
      return `${action}失败：合约拒绝${reason ? `（${reason.trim()}）` : ""}`;
    }
    return msg.length > 80 ? `${action}失败：${msg.slice(0, 80)}…` : msg || `${action}失败，请重试`;
  }

  private static pool(symbol: TokenSymbol): any {
    return ContractHelper.contract(STAKING_POOL_ABI, WALLET_CONTRACT.StakingPool[symbol], `${symbol} 质押合约`);
  }

  private static swapPool(): any {
    return ContractHelper.contract(SWAP_POOL_ABI, WALLET_CONTRACT.SwapPool, "兑换合约");
  }

  private static token(symbol: TokenSymbol): any {
    return ContractHelper.contract(ERC20_ABI, TOKEN_ADDRESS[symbol], symbol);
  }

  private static uint(value: unknown): string {
    const text = String(value);
    if (!isUint(text)) throw new Error("合约返回数据异常");
    return text;
  }
}

/** 10 的 n 次方。不用 ** ：编译到低版本 JS 时会变成 Math.pow，遇到 BigInt 直接报错 */
function pow10(n: number): bigint {
  return BigInt("1" + "0".repeat(n));
}

/** 毫秒时间戳 → "12-25 14:30" */
export function formatTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
