import type { Node } from "cc";
import { LinkKit } from "../../common/3rd/LinkKit";
import { EXP_CONTRACT } from "../../common/config/contractConfig";
import { util } from "../../common/util/Util";
import { chainInfo } from "../../resources/config-rerouce/chain-config";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import ContractHelper, { abiMethod } from "../common/ContractHelper";
import { compareUint, isUint, multiplyUint } from "../common/utils/number";
import { WALLET_REJECTED_TEXT } from "../../common/util/WalletError";

/**
 * 经验合约 ExpService：使用经验包，烧掉道具换成钱包经验（精灵升级消耗的就是它）。
 * 完整 ABI 见 abis/ExpService.json，这里只声明用到的方法。
 *
 * TODO【缺数据】ExpStorage 的 ABI 没给，expPackExp 是对照测试网合约确认的，拿到 ABI 后核对一次。
 */
const SERVICE_ABI = [
  abiMethod("useExpPack", ["uint256", "uint256"]),
  abiMethod("expStorage", [], ["address"]),
];

const EXP_STORAGE_ABI = [
  // 每包经验值，0 表示该道具不是经验包
  abiMethod("expPackExp", ["uint256"], ["uint256"]),
];

const PROP_ABI = [
  abiMethod("balanceOf", ["address", "uint256"], ["uint256"]),
];

/** 钱包没响应时不能一直等 */
const READ_TIMEOUT = 8000;

export interface ExpPack {
  /** 每包经验值 */
  exp: string;
  /** 链上持有数量 */
  balance: string;
}

export default class ExpContract {
  /** 有交易在进行时不再发起新的，避免重复消耗 */
  private static busy = false;

  /** 查询经验包，不需要签名；该道具不是经验包时返回 null */
  static async getPack(propId: string): Promise<ExpPack | null> {
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      const web3 = LinkKit.instance.web3;
      if (!web3) throw new Error("钱包尚未初始化");
      // 钱包可能停在别的链上，先核对，避免读到错误数据
      if (Number(await web3.eth.getChainId()) !== chainInfo.id) {
        throw new Error(`请切换到要求的网络（Chain ID: ${chainInfo.id}）`);
      }
      return this.readPack(UserTokenManager.address, propId);
    };
    try {
      return await Promise.race([read(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("经验包信息查询超时")), READ_TIMEOUT);
      })]);
    } finally {
      clearTimeout(timer!);
    }
  }

  /** 使用 count 个经验包：检查数量 → 授权 → 签名 → 等上链。返回获得的经验，玩家不同意授权时返回 null */
  static async usePack(parent: Node, propId: string, count: number): Promise<string | null> {
    if (this.busy) throw new Error("上一笔操作还在处理中，请稍候");
    this.busy = true;
    try {
      const amount = String(count);
      if (!isUint(amount) || amount === "0") throw new Error("使用数量无效");
      const { wallet, gained } = await LoadingManager.run(async () => {
        const address = await ContractHelper.connect();
        await ContractHelper.verify(address, chainInfo.id);
        const pack = await this.readPack(address, propId);
        if (!pack) throw new Error("该道具不是经验包，暂不能使用");
        if (compareUint(pack.balance, amount) < 0) throw new Error(`经验包数量不足，当前持有 ${pack.balance} 个`);
        return { wallet: address, gained: multiplyUint(pack.exp, amount) };
      }, "加载中");
      if (!await this.authorize(parent, wallet)) return null;

      await LoadingManager.run(async () => {
        await ContractHelper.verify(wallet, chainInfo.id);
        const contract = this.service();
        const args = [propId, amount];
        // 先模拟执行一次，合约会拒绝时直接提示，不让玩家白付网络费用
        await contract.methods.useExpPack(...args).call({ from: wallet });
        await ContractHelper.send({
          contract, method: "useExpPack", args, from: wallet, loadingText: "请在钱包中确认使用", waitReceipt: true,
        });
      }, "处理中");
      return gained;
    } catch (err: any) {
      console.error("[ExpContract] 使用经验包失败", err);
      throw new Error(this.friendly(err));
    } finally {
      this.busy = false;
    }
  }

  private static service(): any {
    return ContractHelper.contract(SERVICE_ABI, EXP_CONTRACT.Service, "经验合约");
  }

  private static async readPack(owner: string, propId: string): Promise<ExpPack | null> {
    if (!isUint(propId)) throw new Error("道具编号无效");
    const storage = ContractHelper.contract(
      EXP_STORAGE_ABI, await this.service().methods.expStorage().call(), "经验数据合约",
    );
    const exp = String(await storage.methods.expPackExp(propId).call());
    if (exp === "0") return null;
    const prop = ContractHelper.contract(PROP_ABI, EXP_CONTRACT.Prop, "道具合约");
    return { exp, balance: String(await prop.methods.balanceOf(owner, propId).call()) };
  }

  /** 道具合约（ERC1155）只能一次授权全部道具，授权方法与 NFT 相同。玩家不同意时返回 false */
  private static async authorize(parent: Node, wallet: string): Promise<boolean> {
    const approved = await LoadingManager.run(
      () => ContractHelper.isAllNftApproved(EXP_CONTRACT.Prop, wallet, EXP_CONTRACT.Service), "加载中",
    );
    if (approved) return true;
    const agreed = await util.message.confirmData(parent, {
      title: "授权全部道具",
      message: "使用经验包需要先授权经验合约管理您钱包中的全部道具（包括以后获得的），只需授权一次。",
    });
    if (!agreed) return false;
    await LoadingManager.run(async () => {
      await ContractHelper.verify(wallet, chainInfo.id);
      await ContractHelper.approveAllNft(EXP_CONTRACT.Prop, wallet, EXP_CONTRACT.Service, "道具");
    }, "处理中");
    return true;
  }

  private static friendly(err: any): string {
    const msg = String(err?.message ?? err ?? "");
    if (ContractHelper.isRejected(err)) return WALLET_REJECTED_TEXT;
    if (/insufficient funds/i.test(msg)) return "钱包主币不足以支付网络费用";
    if (/交易哈希/.test(msg)) return "使用失败，请在钱包中核对交易，勿重复操作";
    if (/not exp pack/i.test(msg)) return "该道具不是经验包，暂不能使用";
    if (/not allowed/i.test(msg)) return "道具授权还未生效，请稍后重试";
    if (/paused/i.test(msg)) return "经验合约已暂停，暂时不能使用";
    if (/revert/i.test(msg)) return "合约拒绝使用：经验包数量可能已变化，请刷新背包后重试";
    return msg.length > 80 ? `使用失败：${msg.slice(0, 80)}…` : msg || "使用失败，请重试";
  }
}
