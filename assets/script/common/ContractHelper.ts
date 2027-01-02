import { LinkKit } from "../../common/3rd/LinkKit";
import { isWalletRejected, WALLET_REJECTED_CODE, WALLET_REJECTED_TEXT } from "../../common/util/WalletError";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import { compareUint, isUint } from "./utils/number";

/**
 * 合约操作公共方法，盲盒、挖矿等业务共用。标准流程：
 *
 *   const wallet = await ContractHelper.connect();                      // 1. 连接并核对钱包
 *   await ContractHelper.verify(wallet, chainId);                       // 2. 核对账户和网络
 *   await ContractHelper.prepareErc20({ ... });                         // 3. 需要时授权
 *   const hash = await ContractHelper.send({ ... });                    // 4. 钱包签名并广播
 *   const result = await ContractHelper.poll(() => 查服务端结果(hash)); // 5. 等待结果
 */

type Mutability = "view" | "nonpayable" | "payable";

/** 声明一个合约方法，例如 abiMethod("stake", ["uint256", "uint8"]) */
export function abiMethod(
  name: string,
  inputs: string[],
  outputs: string[] = [],
  stateMutability: Mutability = outputs.length > 0 ? "view" : "nonpayable",
) {
  const params = (types: string[]) => types.map((type, i) => ({ name: `arg${i}`, type }));
  return { type: "function", name, stateMutability, inputs: params(inputs), outputs: params(outputs) };
}

const ERC20_ABI = [
  abiMethod("balanceOf", ["address"], ["uint256"]),
  abiMethod("allowance", ["address", "address"], ["uint256"]),
  abiMethod("approve", ["address", "uint256"]),
  abiMethod("decimals", [], ["uint8"]),
];

const ERC721_ABI = [
  abiMethod("ownerOf", ["uint256"], ["address"]),
  abiMethod("getApproved", ["uint256"], ["address"]),
  abiMethod("isApprovedForAll", ["address", "address"], ["bool"]),
  abiMethod("approve", ["address", "uint256"]),
  abiMethod("setApprovalForAll", ["address", "bool"]),
];

export interface SendOptions {
  contract: any;
  method: string;
  /** bool 参数必须传 boolean，字符串 "false" 会被当成 true */
  args?: Array<string | boolean>;
  from: string;
  /** 附带的主币（最小单位），默认 0 */
  value?: string;
  /** 固定的 gasLimit；不传时由钱包估算 */
  gas?: number;
  /** 等待签名时的 Loading 文字 */
  loadingText?: string;
  /** true：等交易上链成功才返回；默认广播后立即返回哈希，结果由 poll 查询 */
  waitReceipt?: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function sameAddress(a: unknown, b: unknown): boolean {
  return typeof a === "string" && typeof b === "string" && !!a && a.toLowerCase() === b.toLowerCase();
}

function assertAddress(value: string | undefined, name: string): string {
  if (!value || !/^0x[0-9a-fA-F]{40}$/.test(value)) throw new Error(`${name}地址无效`);
  return value;
}

export default class ContractHelper {
  private static get web3(): any {
    return LinkKit.instance.web3;
  }

  // ================= 钱包与网络 =================

  /** 连接钱包，并确认与登录账户一致 */
  static async connect(): Promise<string> {
    if (!UserTokenManager.hasToken) throw new Error("请先登录钱包");
    const linkKit = LinkKit.instance;
    if (!linkKit.web3 || !linkKit.hasWalletProvider) throw new Error("未检测到可用钱包，请连接钱包后重试");
    const wallet = await linkKit.connectWallet();
    if (!wallet) {
      const error: any = new Error(linkKit.lastWalletError || "钱包连接失败");
      if (linkKit.lastWalletRejected) error.code = WALLET_REJECTED_CODE;
      throw error;
    }
    if (!sameAddress(wallet, UserTokenManager.address)) throw new Error("当前钱包与登录钱包不一致，请重新登录");
    return wallet;
  }

  /** 发交易前确认账户没变、网络正确 */
  static async verify(wallet: string, chainId: number): Promise<void> {
    const current = await LinkKit.instance.connectWallet();
    if (!sameAddress(current, wallet) || !sameAddress(current, UserTokenManager.address)) {
      throw new Error("钱包账户已变化，请重新登录后再操作");
    }
    if (Number(await this.web3.eth.getChainId()) !== chainId) {
      throw new Error(`请切换到要求的网络（Chain ID: ${chainId}）`);
    }
  }

  // ================= 合约与交易 =================

  static contract(abi: any[], address: string | undefined, name = "合约"): any {
    return new this.web3.eth.Contract(abi, assertAddress(address, name));
  }

  /** 玩家钱包签名并发送交易，返回交易哈希；玩家拒签时抛出的错误可用 isRejected 判断 */
  static send(options: SendOptions): Promise<string> {
    const { contract, method, args = [], from, value = "0", gas, loadingText, waitReceipt = false } = options;
    if (loadingText) this.setLoadingText(loadingText);
    return new Promise<string>((resolve, reject) => {
      let txHash = "";
      const tx = contract.methods[method](...args).send(gas ? { from, value, gas } : { from, value });
      tx.on("transactionHash", (hash: string) => {
        txHash = hash;
        this.setLoadingText("等待链上确认");
        if (!waitReceipt) resolve(hash);
      });
      // 执行失败的交易 web3 会走 error，不会触发 receipt 成功回调
      tx.once("receipt", () => resolve(txHash));
      tx.on("error", (err: any) => reject(this.toError(err, method, txHash)));
    }).then((hash) => {
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) {
        throw new Error("钱包未返回有效交易哈希，请在钱包中确认交易状态，勿重复操作");
      }
      return hash;
    });
  }

  /**
   * 轮询交易结果。query 返回 null 表示还没有最终结果；查询报错会继续重试。
   * 超时返回 null：不等于失败，不能自动重发交易。
   */
  static async poll<T>(query: () => Promise<T | null>, interval = 2000, timeout = 60000): Promise<T | null> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      await sleep(interval);
      try {
        const result = await query();
        if (result !== null) return result;
      } catch (err) {
        console.warn("[ContractHelper] 查询交易结果失败，稍后重试:", err);
      }
    }
    return null;
  }

  /** 是否为玩家在钱包里点了取消或拒绝 */
  static isRejected(err: any): boolean {
    // send 抛出的错误带交易哈希时，交易已经发出去了，不算取消
    return !/交易哈希/.test(String(err?.message ?? "")) && isWalletRejected(err);
  }

  /** 交易已经上链但执行失败（合约回滚或 gas 用尽）：资金没有变动，只消耗了网络费用 */
  static isReverted(err: any): boolean {
    return err?.reverted === true;
  }

  // ================= 余额与授权 =================

  /** 查询余额（最小单位）；不传 token 时查主币 */
  static async balanceOf(owner: string, token?: string): Promise<string> {
    if (!this.web3) throw new Error("钱包尚未初始化");
    const value = String(token
      ? await this.contract(ERC20_ABI, token, "支付代币").methods.balanceOf(owner).call()
      : await this.web3.eth.getBalance(owner));
    if (!isUint(value)) throw new Error("无法读取余额");
    return value;
  }

  private static decimals = new Map<string, number>();

  /** 查询代币精度；不传 token 时是主币，固定 18 位 */
  static async decimalsOf(token?: string): Promise<number> {
    if (!token) return 18;
    const key = token.toLowerCase();
    let value = this.decimals.get(key);
    if (value === undefined) {
      if (!this.web3) throw new Error("钱包尚未初始化");
      value = Number(await this.contract(ERC20_ABI, token, "支付代币").methods.decimals().call());
      if (!Number.isInteger(value) || value < 0 || value > 255) throw new Error("无法读取代币精度");
      this.decimals.set(key, value);
    }
    return value;
  }

  /** ERC20 支付前置：检查余额，额度不足时授权。返回是否发起过授权 */
  static async prepareErc20(options: {
    token: string | undefined;
    wallet: string;
    amount: string;
    /** 授权对象；不需要授权时不传 */
    spender?: string;
  }): Promise<boolean> {
    const { wallet, amount, spender } = options;
    const token = this.contract(ERC20_ABI, options.token, "支付代币");
    const atLeast = async (method: string, ...args: string[]) => {
      const value = String(await token.methods[method](...args).call());
      if (!isUint(value)) throw new Error("无法读取代币余额或授权额度");
      return compareUint(value, amount) >= 0;
    };

    if (!await atLeast("balanceOf", wallet)) throw new Error("代币余额不足");
    if (spender === undefined) return false;
    assertAddress(spender, "授权目标");
    if (await atLeast("allowance", wallet, spender)) return false;

    await this.send({
      contract: token, method: "approve", args: [spender, amount], from: wallet,
      loadingText: "第 1 步：请在钱包中授权", waitReceipt: true,
    });
    // 节点读到新额度可能有延迟，只重查，不重复发起授权
    for (let attempt = 0; attempt < 5; attempt++) {
      if (await atLeast("allowance", wallet, spender)) return true;
      await sleep(1000);
    }
    throw new Error("授权额度未达到支付金额，请稍后重试");
  }

  /** 查询 NFT 持有人 */
  static nftOwner(nft: string, tokenId: string): Promise<string> {
    return this.contract(ERC721_ABI, nft, "NFT 合约").methods.ownerOf(tokenId).call();
  }

  /** 把单个 NFT 授权给 spender；已授权则跳过 */
  static async approveNft(nft: string, tokenId: string, wallet: string, spender: string): Promise<void> {
    const contract = this.contract(ERC721_ABI, nft, "NFT 合约");
    if (sameAddress(await contract.methods.getApproved(tokenId).call(), spender)) return;
    if (await contract.methods.isApprovedForAll(wallet, spender).call()) return;
    await this.send({
      contract, method: "approve", args: [spender, tokenId], from: wallet,
      loadingText: "第 1 步：请在钱包中授权", waitReceipt: true,
    });
  }

  /** 这些 NFT 是否都已授权给 spender（全部授权或逐个授权都算） */
  static async isNftApproved(nft: string, tokenIds: string[], wallet: string, spender: string): Promise<boolean> {
    const contract = this.contract(ERC721_ABI, nft, "NFT 合约");
    if (await contract.methods.isApprovedForAll(wallet, spender).call()) return true;
    for (const tokenId of tokenIds) {
      if (!sameAddress(await contract.methods.getApproved(tokenId).call(), spender)) return false;
    }
    return true;
  }

  /** 是否已把该 NFT 合约下的全部 NFT 授权给 spender（不看单个授权） */
  static isAllNftApproved(nft: string, wallet: string, spender: string): Promise<boolean> {
    return this.contract(ERC721_ABI, nft, "NFT 合约").methods.isApprovedForAll(wallet, spender).call();
  }

  /**
   * 把钱包在该 NFT 合约下的全部 NFT（包括以后获得的）授权给 spender；已授权则跳过。
   * 权限比 approveNft 大，调用前要让玩家知道授权范围。
   */
  static async approveAllNft(nft: string, wallet: string, spender: string, name = "精灵"): Promise<void> {
    const contract = this.contract(ERC721_ABI, nft, "NFT 合约");
    assertAddress(spender, "授权目标");
    const approved = () => contract.methods.isApprovedForAll(wallet, spender).call();
    if (await approved()) return;
    await this.send({
      contract, method: "setApprovalForAll", args: [spender, true], from: wallet,
      loadingText: `第 1 步：请在钱包中授权全部${name}`, waitReceipt: true,
    });
    // 节点读到新授权可能有延迟，只重查，不重复发起授权
    for (let attempt = 0; attempt < 5; attempt++) {
      if (await approved()) return;
      await sleep(1000);
    }
    throw new Error("授权还未生效，请稍后重试");
  }

  // ================= 内部 =================

  /** 更新正在显示的 Loading 文字：show 换文字，hide 抵消计数 */
  private static setLoadingText(text: string): void {
    if (!LoadingManager.isShowing) return;
    LoadingManager.show(text);
    LoadingManager.hide();
  }

  private static toError(err: any, method: string, txHash: string): Error {
    const message = err?.message ? String(err.message) : `${method} 交易失败`;
    // 已经有交易哈希说明交易发出去了，不能再提示“已取消”，否则玩家会重复操作
    const rejected = !txHash && isWalletRejected(err);
    const error: any = new Error(rejected ? WALLET_REJECTED_TEXT : `${message}${txHash ? `，交易哈希：${txHash}` : ""}`);
    error.code = rejected ? WALLET_REJECTED_CODE : txHash ? undefined : err?.code;
    // 等待超时等错误没有失败的回执，不算回滚，结果仍然未知
    error.reverted = !!txHash && (err?.receipt?.status === false || /reverted by the EVM|ran out of gas/i.test(message));
    return error;
  }
}
