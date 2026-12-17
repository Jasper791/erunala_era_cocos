import { Node } from "cc";
import { LinkKit } from "../../common/3rd/LinkKit";
import { util } from "../../common/util/Util";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import BlindBoxServiceNet from "../../serviceNet/BlindBoxServiceNet";
import type { BlindBoxContractInfo, BlindBoxPurchasePreview } from "../../serviceNet/BlindBoxServiceNet";

export interface BlindBoxPurchaseItem {
  id: string | number;
  boxIdText: string;
  boxName?: string;
  boxImage?: string;
  description?: string;
  myCount?: number | string;
  remainingStock?: number | string;
  contractInfo: BlindBoxContractInfo;
}

const BUY_BOX_ABI = [{
  type: "function",
  name: "buyBox",
  stateMutability: "payable",
  inputs: [
    { name: "_boxId", type: "uint256" },
    { name: "_count", type: "uint256" },
  ],
  outputs: [],
}];

const ERC20_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
];

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isUint(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value);
}

function compareUint(left: string, right: string): number {
  const a = left.replace(/^0+(?=\d)/, "");
  const b = right.replace(/^0+(?=\d)/, "");
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

function multiplyUint(left: string, right: string): string {
  const result = Array(left.length + right.length).fill(0) as number[];
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      const position = i + j + 1;
      const product = Number(left[i]) * Number(right[j]) + result[position];
      result[position] = product % 10;
      result[position - 1] += Math.floor(product / 10);
    }
  }
  return result.join("").replace(/^0+(?=\d)/, "");
}

function assertAddress(value: string | undefined, field: string): string {
  if (!value || !/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new Error(`${field} 地址无效`);
  }
  return value;
}

function showMessage(parent: Node, message: string): void {
  if (parent?.isValid) util.message.showUpMessage(parent, message);
}

export default class BlindBoxPurchase {
  static async purchase(box: BlindBoxPurchaseItem, count: number, parent: Node): Promise<boolean> {
    try {
      return await this.purchaseInternal(box, count, parent);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showMessage(parent, `购买失败：${message}`);
      console.error("[BlindBoxPurchase] purchase failed:", err);
      return false;
    }
  }

  private static async purchaseInternal(box: BlindBoxPurchaseItem, count: number, parent: Node): Promise<boolean> {
    if (!UserTokenManager.hasToken) throw new Error("请先登录钱包");
    if (!box.boxIdText || !/^(0|[1-9]\d*)$/.test(box.boxIdText)) {
      throw new Error("盲盒链上编号无效");
    }
    if (!Number.isSafeInteger(count) || count < 1) throw new Error("购买数量无效");

    const linkKit = LinkKit.instance;
    if (!linkKit.web3 || !linkKit.hasWalletProvider) throw new Error("未检测到可用钱包，请连接钱包后重试");
    const walletAddress = await linkKit.connectWallet();
    if (!walletAddress) throw new Error("钱包连接失败");
    if (walletAddress.toLowerCase() !== UserTokenManager.address.toLowerCase()) {
      throw new Error("当前钱包与登录钱包不一致，请重新登录");
    }

    let preview = await BlindBoxServiceNet.queryPurchasePreview(box.id, count, box.boxIdText);
    console.log("[BlindBoxPurchase] 购买预览", box.boxIdText, count, preview);
    this.validatePreview(preview, box.boxIdText, count, box.contractInfo);
    let totalTokenAmount: string | undefined;
    if (!preview.isMainCoin) {
      await this.verifyNetwork(linkKit, preview.chainId);
      totalTokenAmount = await this.validateTokenBalance(linkKit, walletAddress, preview, count);
    }
    if (!preview.canBuy) {
      showMessage(parent, preview.reason || "当前盲盒不可购买");
      return false;
    }
    if (!(await this.confirmPurchase(parent, box, count, preview))) return false;

    const chainId = Number(await linkKit.web3.eth.getChainId());
    if (!Number.isSafeInteger(preview.chainId) || chainId !== preview.chainId) {
      throw new Error(`请切换到盲盒要求的网络（Chain ID: ${preview.chainId}）`);
    }

    let approvalReady = preview.isMainCoin || !preview.requiresApproval;
    for (let attempt = 0; !preview.isMainCoin && preview.requiresApproval && attempt < 3; attempt++) {
      await this.verifyWallet(linkKit, walletAddress);
      await this.verifyNetwork(linkKit, preview.chainId);
      const tokenAddress = assertAddress(preview.tokenAddress, "支付代币");
      const spenderAddress = assertAddress(preview.spenderAddress, "授权目标");
      const totalAmount = this.requireUint(totalTokenAmount, "购买总价");
      const token = new linkKit.web3.eth.Contract(ERC20_ABI, tokenAddress);
      const allowance = String(await token.methods.allowance(walletAddress, spenderAddress).call());
      if (!isUint(allowance)) throw new Error("无法读取 ERC20 授权额度");
      if (compareUint(allowance, totalAmount) >= 0) {
        approvalReady = true;
        break;
      }

      approvalReady = false;
      await this.sendTransaction(token, "approve", [spenderAddress, totalAmount], walletAddress, "0", false);
      const refreshed = await BlindBoxServiceNet.queryPurchasePreview(box.id, count, box.boxIdText);
      this.validatePreview(refreshed, box.boxIdText, count, box.contractInfo);
      if (!refreshed.canBuy) {
        showMessage(parent, refreshed.reason || "授权完成，但当前盲盒已不可购买");
        return false;
      }
      const refreshedTotalAmount = await this.validateTokenBalance(linkKit, walletAddress, refreshed, count);
      if (refreshedTotalAmount !== totalTokenAmount
        || refreshed.displayUnitPrice !== preview.displayUnitPrice
        || refreshed.tokenDecimals !== preview.tokenDecimals
        || refreshed.totalAmount !== preview.totalAmount
        || refreshed.tokenAddress !== preview.tokenAddress
        || refreshed.spenderAddress !== preview.spenderAddress
        || refreshed.serviceAddress !== preview.serviceAddress
        || refreshed.chainId !== preview.chainId
        || refreshed.isMainCoin !== preview.isMainCoin
        || refreshed.value !== preview.value) {
        if (!(await this.confirmPurchase(parent, box, count, refreshed))) return false;
      }
      preview = refreshed;
      totalTokenAmount = refreshedTotalAmount;
      approvalReady = !preview.requiresApproval;
    }
    if (!approvalReady) {
      throw new Error("授权额度未达到购买金额，请重新确认授权");
    }

    await this.verifyWallet(linkKit, walletAddress);
    await this.verifyNetwork(linkKit, preview.chainId);

    const serviceAddress = assertAddress(preview.serviceAddress, "盲盒服务合约");
    const service = new linkKit.web3.eth.Contract(BUY_BOX_ABI, serviceAddress);
    const txHash = await this.sendTransaction(
      service,
      "buyBox",
      preview.args,
      walletAddress,
      preview.isMainCoin ? this.requireUint(preview.value, "主币支付金额") : "0",
      true,
    );
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      throw new Error("钱包未返回有效交易哈希，无法确认购买结果");
    }

    const result = await this.waitForPurchaseResult(txHash);
    if (result.status === "success") {
      BlindBoxServiceNet.queryPurchaseLogPage();
      showMessage(parent, "购买成功");
      return true;
    }
    if (result.status === "failed") {
      showMessage(parent, `链上购买失败，交易哈希：${txHash}`);
      return false;
    }

    if (result.status === "error") {
      showMessage(parent, `${result.reason || "服务端同步异常"}；交易已提交，请勿重复购买。\n交易哈希：${txHash}`);
      return true;
    }
    showMessage(parent, `交易已提交，服务端确认可能需要一些时间，请勿重复购买。\n交易哈希：${txHash}`);
    return true;
  }

  private static validatePreview(
    preview: BlindBoxPurchasePreview,
    boxId: string,
    count: number,
    contractInfo: BlindBoxContractInfo,
  ): void {
    if (!contractInfo || !Number.isSafeInteger(contractInfo.chainId) || contractInfo.chainId < 1) {
      throw new Error("盲盒列表缺少有效的 contractInfo");
    }
    const listedServiceAddress = assertAddress(contractInfo.serviceAddress, "列表中的盲盒服务合约");
    // if (!preview || !Array.isArray(preview.args) || preview.args.length !== 2) {
    //   throw new Error("购买预览缺少合约调用参数");
    // }
    // if (preview.boxIdText !== boxId || preview.countText !== String(count)
    //   || preview.args[0] !== boxId || preview.args[1] !== String(count)) {
    //   throw new Error("购买预览参数与当前选择不一致，请重新打开购买窗口");
    // }
    assertAddress(preview.serviceAddress, "盲盒服务合约");
    if (preview.chainId !== contractInfo.chainId
      || preview.serviceAddress.toLowerCase() !== listedServiceAddress.toLowerCase()) {
      throw new Error("盲盒合约信息已变化，请刷新商城列表后重试");
    }
    if (typeof preview.canBuy !== "boolean" || typeof preview.isMainCoin !== "boolean"
      || typeof preview.requiresApproval !== "boolean"
      || !Number.isSafeInteger(preview.chainId) || preview.chainId < 1) {
      throw new Error("购买预览缺少有效的网络或支付信息");
    }
    if (!preview.isMainCoin) {
      assertAddress(preview.tokenAddress, "支付代币");
      this.calculateTokenAmount(preview.displayUnitPrice, preview.tokenDecimals, count);
      if (preview.totalAmount !== undefined) this.requireUint(preview.totalAmount, "购买总价");
      // if (this.requireUint(preview.value, "ERC20 交易金额") !== "0") {
      //   throw new Error("ERC20 购买交易不能附带主币金额");
      // }
    }
    if (!preview.isMainCoin && preview.requiresApproval) {
      assertAddress(preview.serviceAddress, "授权目标");
    }
    if (preview.isMainCoin) {
      const value = this.requireUint(preview.value, "主币支付金额");
      if (preview.totalAmount !== undefined && preview.totalAmount !== value) {
        throw new Error("主币报价金额与交易支付金额不一致");
      }
    }
  }

  private static requireUint(value: unknown, field: string): string {
    if (!isUint(value)) throw new Error(`${field} 格式无效`);
    return value;
  }

  private static calculateTokenAmount(price: unknown, decimals: unknown, count: number): string {
    if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
      throw new Error("支付代币精度无效");
    }
    if (typeof price !== "string" || !/^\d+(?:\.\d+)?$/.test(price)) {
      throw new Error("支付代币单价格式无效");
    }

    const [whole, fraction = ""] = price.split(".");
    if (fraction.length > decimals && /[1-9]/.test(fraction.slice(decimals))) {
      throw new Error("支付代币单价精度超过代币支持范围");
    }
    const fractionalAmount = fraction.slice(0, decimals);
    const paddedFraction = fractionalAmount + new Array(decimals - fractionalAmount.length + 1).join("0");
    const unitAmount = `${whole}${paddedFraction}`.replace(/^0+(?=\d)/, "");
    return multiplyUint(unitAmount, String(count));
  }

  private static async validateTokenBalance(
    linkKit: LinkKit,
    walletAddress: string,
    preview: BlindBoxPurchasePreview,
    count: number,
  ): Promise<string> {
    const tokenAddress = assertAddress(preview.tokenAddress, "支付代币");
    const totalAmount = this.calculateTokenAmount(preview.displayUnitPrice, preview.tokenDecimals, count);
    const token = new linkKit.web3.eth.Contract(ERC20_ABI, tokenAddress);
    const balance = String(await token.methods.balanceOf(walletAddress).call());
    if (!isUint(balance)) throw new Error("无法读取 ERC20 代币余额");
    if (compareUint(balance, totalAmount) < 0) {
      throw new Error("代币余额不足，无法完成购买");
    }
    return totalAmount;
  }

  private static async verifyWallet(linkKit: LinkKit, expectedAddress: string): Promise<void> {
    const currentAddress = await linkKit.connectWallet();
    if (!currentAddress || currentAddress.toLowerCase() !== expectedAddress.toLowerCase()
      || currentAddress.toLowerCase() !== UserTokenManager.address.toLowerCase()) {
      throw new Error("钱包账户已变化，请重新登录后再购买");
    }
  }

  private static async verifyNetwork(linkKit: LinkKit, expectedChainId: number): Promise<void> {
    const chainId = Number(await linkKit.web3.eth.getChainId());
    if (chainId !== expectedChainId) {
      throw new Error(`请切换到盲盒要求的网络（Chain ID: ${expectedChainId}）`);
    }
  }

  private static confirmPurchase(
    parent: Node,
    box: BlindBoxPurchaseItem,
    count: number,
    preview: BlindBoxPurchasePreview,
  ): Promise<boolean> {
    const formattedTotal = preview.displayTotalAmount;
    const rawTotal = preview.totalAmount || preview.value;
    const total = formattedTotal || `${rawTotal}（最小单位）`;
    const symbol = preview.tokenSymbol ? ` ${preview.tokenSymbol}` : "";
    return util.message.confirmData(parent, {
      title: "确认购买",
      message: `购买「${box.boxName || `盲盒${box.boxIdText}`}」×${count}\n总价：${total}${symbol}`,
    });
  }

  private static sendTransaction(
    contract: any,
    method: string,
    args: string[],
    from: string,
    value: string,
    returnHashOnError: boolean,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      let txHash = "";
      try {
        const tx = contract.methods[method](...args).send({ from, value });
        tx.on("transactionHash", (hash: string) => { txHash = hash; });
        tx.once("receipt", (receipt: any) => {
          const status = receipt?.status;
          if (status === false || status === 0 || status === "0" || status === "0x0" || status === "0x00") {
            reject(new Error(`${method} 交易执行失败${txHash ? `，哈希：${txHash}` : ""}`));
            return;
          }
          resolve(receipt?.transactionHash || txHash);
        });
        tx.on("error", (err: any) => {
          if (returnHashOnError && txHash) {
            resolve(txHash);
            return;
          }
          const message = err?.message || `${method} 钱包交易失败`;
          reject(new Error(`${message}${txHash ? `，哈希：${txHash}` : ""}`));
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  private static async waitForPurchaseResult(
    txHash: string,
  ): Promise<{ status: "success" | "failed" | "error" | "pending"; reason?: string }> {
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      try {
        const result = await BlindBoxServiceNet.queryPurchaseResult(txHash);
        if (result.syncStatus === "SUCCESS") return { status: "success" };
        if (result.transactionStatus === "FAILED") return { status: "failed" };
        if (result.syncStatus === "ERROR") {
          return { status: "error", reason: result.reason };
        }
      } catch (err) {
        console.warn("[BlindBoxPurchase] purchase result query failed:", err);
      }
      await sleep(2000);
    }
    return { status: "pending" };
  }
}
