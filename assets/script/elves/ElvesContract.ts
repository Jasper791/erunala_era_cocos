import type { Node } from "cc";
import { LinkKit } from "../../common/3rd/LinkKit";
import { ELVES_CONTRACT } from "../../common/config/contractConfig";
import { util } from "../../common/util/Util";
import { chainInfo } from "../../resources/config-rerouce/chain-config";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import BagServiceNet, { BagAssetType } from "../../serviceNet/BagServiceNet";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import ContractHelper, { abiMethod, sameAddress } from "../common/ContractHelper";
import { compareUint, formatUnits, isUint } from "../common/utils/number";
import { elvesStatusOf } from "./ElvesView";
import { WALLET_REJECTED_TEXT } from "../../common/util/WalletError";

/**
 * 精灵合约 ElvesService：合成 mergeElves、升级 upgradeElves。
 *
 * TODO【缺数据】文档里的 abis/ElvesService.json 没有放进项目，这里只声明用到的方法。
 *   mergeElves / upgradeElves 的签名来自文档；费用和经验的查询方法文档没写，
 *   是对照测试网合约的调用过程确认的，拿到完整 ABI 后核对一次。
 */
const SERVICE_ABI = [
  abiMethod("mergeElves", ["uint256", "uint256"], [], "payable"),
  abiMethod("upgradeElves", ["uint256"]),
  abiMethod("MAX_LEVEL", [], ["uint256"]),
  abiMethod("elvesStorage", [], ["address"]),
  abiMethod("expStorage", [], ["address"]),
  abiMethod("costStorage", [], ["address"]),
];

const uints = (count: number): string[] => Array(count).fill("uint256");

const ELVES_STORAGE_ABI = [
  // [1] 等级
  abiMethod("getElvesInfo", ["uint256"], uints(12)),
  // [1] elvesType
  abiMethod("getElvesAttr", ["uint256"], uints(11)),
];

const EXP_STORAGE_ABI = [
  // 当前等级升 1 级所需经验，0 表示该等级还没有配置
  abiMethod("levelUpExp", ["uint256"], ["uint256"]),
  abiMethod("walletExp", ["address"], ["uint256"]),
];

/** 费用合约，精灵和装备共用 */
export const COST_STORAGE_ABI = [{
  type: "function", name: "getCostTier", stateMutability: "view",
  inputs: [{ name: "costType", type: "uint256" }, { name: "level", type: "uint256" }],
  outputs: [{
    name: "", type: "tuple", components: [
      { name: "reserved", type: "uint256" },
      { name: "minLevel", type: "uint256" },
      { name: "maxLevel", type: "uint256" },
      { name: "flag", type: "uint256" },
      { name: "symbol", type: "string" },
      { name: "token", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "enabled", type: "uint256" },
    ],
  }],
}];

/** getCostTier 的费用类型：精灵合成 */
const COST_TYPE_MERGE = "4";
/** 钱包没响应时不能一直等 */
const READ_TIMEOUT = 8000;
/** 每批并发查询的精灵类型数量 */
const TYPE_BATCH = 10;

export interface UpgradeInfo {
  level: number;
  maxLevel: number;
  /** 升 1 级所需经验；"0" 表示该等级没有配置，合约会拒绝升级 */
  needExp: string;
  /** 钱包经验池余额 */
  ownedExp: string;
}

interface MergePreview {
  /** 保留的精灵：等级较高的一只，等级相同时是第一只 */
  keepId: string;
  burnId: string;
  keepLevel: number;
  burnLevel: number;
  feeRaw: string;
  feeSymbol: string;
}

export interface MergeResult {
  keepId: string;
  burnId: string;
  txHash: string;
}

/** 本次运行中已合成销毁的精灵；服务端扫链有延迟，列表要先把它们去掉 */
const burnedIds = new Set<string>();

export function isElvesBurned(id: string | number | null | undefined): boolean {
  return burnedIds.has(String(id));
}

export default class ElvesContract {
  /** 有交易在进行时不再发起新的，避免重复扣费 */
  private static busy = false;
  /** 精灵编号 → elvesType，类型不会变，查过就缓存 */
  private static typeCache = new Map<string, string>();

  // ================= 升级 =================

  /** 查询升级所需经验和钱包经验，不需要签名 */
  static getUpgradeInfo(elvesId: string): Promise<UpgradeInfo> {
    return this.withTimeout(this.readUpgradeInfo(elvesId), "升级信息查询超时");
  }

  /** 升 1 级，等交易上链成功后返回新等级 */
  static upgrade(elvesId: string): Promise<number> {
    return this.exclusive("升级", () => LoadingManager.run(async () => {
      const wallet = await ContractHelper.connect();
      await ContractHelper.verify(wallet, chainInfo.id);
      const info = await this.readUpgradeInfo(elvesId);
      if (info.level >= info.maxLevel) throw new Error("精灵已满级");
      if (info.needExp === "0") throw new Error(`${info.level} 级的升级经验还未配置，暂时不能升级`);
      if (compareUint(info.ownedExp, info.needExp) < 0) {
        throw new Error(`经验不足，需要 ${info.needExp}，当前 ${info.ownedExp}`);
      }
      await this.send(wallet, "upgradeElves", [elvesId], "0", "请在钱包中确认升级");
      return info.level + 1;
    }, "处理中"));
  }

  // ================= 合成 =================

  /**
   * 查询精灵类型（合约的 elvesType），不需要签名；返回 编号 → 类型。
   * 合约按它判断两只能否合成；接口的 resourceId 可能为空，旧接口的 elvesType 经过映射，都不能代替。
   */
  static getElvesTypes(ids: string[]): Promise<Map<string, string>> {
    return this.withTimeout(this.readElvesTypes(ids), "精灵类型查询超时");
  }

  /**
   * 合成两只同类型精灵：查费用 → 玩家确认保留和销毁哪只 → 授权 → 签名 → 等上链。
   * 玩家在确认框取消时返回 null。
   */
  static merge(parent: Node, idA: string, idB: string): Promise<MergeResult | null> {
    return this.exclusive("融合", async () => {
      const preview = await LoadingManager.run(async () => {
        const wallet = await ContractHelper.connect();
        await ContractHelper.verify(wallet, chainInfo.id);
        return this.previewMerge(wallet, idA, idB);
      }, "加载中");

      const agreed = await util.message.confirmData(parent, {
        title: "确认融合",
        message: `保留：精灵 #${preview.keepId}（${preview.keepLevel} 级）\n`
          + `销毁：精灵 #${preview.burnId}（${preview.burnLevel} 级），无法恢复\n`
          + `费用：${formatUnits(preview.feeRaw, 18)} ${preview.feeSymbol}`,
      });
      if (!agreed) return null;

      return LoadingManager.run(async () => {
        const wallet = await ContractHelper.connect();
        await ContractHelper.verify(wallet, chainInfo.id);
        // 合约销毁时要转走等级较低的一只，只授权这一只
        await ContractHelper.approveNft(ELVES_CONTRACT.Nft, preview.burnId, wallet, ELVES_CONTRACT.Service);

        // 确认和授权可能等了很久，重新检查状态；等级或费用变了也不能按玩家确认的内容执行
        await ContractHelper.verify(wallet, chainInfo.id);
        const latest = await this.previewMerge(wallet, idA, idB);
        if (latest.keepId !== preview.keepId || latest.feeRaw !== preview.feeRaw) {
          throw new Error("精灵等级或费用已变化，请重新确认");
        }
        const txHash = await this.send(wallet, "mergeElves", [idA, idB], latest.feeRaw, "请在钱包中确认融合");
        burnedIds.add(preview.burnId);
        return { keepId: preview.keepId, burnId: preview.burnId, txHash };
      }, "处理中");
    });
  }

  /**
   * 只有闲置的精灵才能融合。每次都向服务端重新查，查不到或状态未知时不放行。
   * 布阵出战和 PVE 战斗只有服务端知道，合约不检查；
   * 挖矿、挂单、繁殖、驻守、链上战斗、挑战榜合约也会拦截（send 会先模拟执行）。
   */
  private static async checkIdle(id: string): Promise<void> {
    const status = elvesStatusOf(await BagServiceNet.queryDetail(BagAssetType.Elves, id));
    if (!status) return;
    throw new Error(status.code < 0
      ? `精灵 #${id} 的状态暂时无法确认，请稍后重试`
      : `精灵 #${id} ${status.name}，只有闲置的精灵才能融合`);
  }

  /** 发交易前的检查，并算出保留哪只、费用多少 */
  private static async previewMerge(wallet: string, idA: string, idB: string): Promise<MergePreview> {
    if (!isUint(idA) || !isUint(idB)) throw new Error("精灵编号无效");
    if (idA === idB) throw new Error("请选择两只不同的精灵");
    await Promise.all([this.checkIdle(idA), this.checkIdle(idB)]);
    for (const id of [idA, idB]) {
      if (!sameAddress(await ContractHelper.nftOwner(ELVES_CONTRACT.Nft, id), wallet)) {
        // 挖矿、挂单、繁殖时精灵由合约托管，不在钱包里
        throw new Error(`精灵 #${id} 不在当前钱包，可能正在挖矿、出售或繁殖，不能融合`);
      }
    }

    const service = this.service();
    const [storageAddress, costAddress] = await Promise.all([
      service.methods.elvesStorage().call(), service.methods.costStorage().call(),
    ]);
    const storage = ContractHelper.contract(ELVES_STORAGE_ABI, storageAddress, "精灵数据合约");
    const [infoA, infoB, attrA, attrB] = await Promise.all([
      storage.methods.getElvesInfo(idA).call(), storage.methods.getElvesInfo(idB).call(),
      storage.methods.getElvesAttr(idA).call(), storage.methods.getElvesAttr(idB).call(),
    ]);
    if (String(attrA[1]) !== String(attrB[1])) throw new Error("只能融合相同类型的精灵");

    const levelA = Number(infoA[1]), levelB = Number(infoB[1]);
    const keepA = levelA >= levelB;
    const keepLevel = keepA ? levelA : levelB;

    // 费用按保留那只的等级取档
    const cost = ContractHelper.contract(COST_STORAGE_ABI, costAddress, "费用合约");
    const tier = await cost.methods.getCostTier(COST_TYPE_MERGE, String(keepLevel)).call();
    const feeRaw = String(tier.amount);
    if (String(tier.enabled) === "0" || !isUint(feeRaw)) throw new Error(`${keepLevel} 级的融合费用还未配置`);
    if (!/^0x0{40}$/.test(String(tier.token))) throw new Error("融合费用改为代币支付，当前版本暂不支持");
    if (compareUint(await ContractHelper.balanceOf(wallet), feeRaw) < 0) {
      throw new Error(`余额不足，融合需要 ${formatUnits(feeRaw, 18)} ${tier.symbol}`);
    }

    return {
      keepId: keepA ? idA : idB, burnId: keepA ? idB : idA,
      keepLevel, burnLevel: keepA ? levelB : levelA,
      feeRaw, feeSymbol: String(tier.symbol),
    };
  }

  // ================= 内部 =================

  private static service(): any {
    return ContractHelper.contract(SERVICE_ABI, ELVES_CONTRACT.Service, "精灵合约");
  }

  private static async readElvesTypes(ids: string[]): Promise<Map<string, string>> {
    const missing = ids.filter(id => !this.typeCache.has(id));
    if (missing.length) {
      await this.checkNetwork();
      const address = await this.service().methods.elvesStorage().call();
      const storage = ContractHelper.contract(ELVES_STORAGE_ABI, address, "精灵数据合约");
      // 分批查，避免一次给节点发太多请求
      for (let i = 0; i < missing.length; i += TYPE_BATCH) {
        await Promise.all(missing.slice(i, i + TYPE_BATCH).map(async id => {
          const attr = await storage.methods.getElvesAttr(id).call();
          this.typeCache.set(id, String(attr[1]));
        }));
      }
    }
    return new Map(ids.map((id): [string, string] => [id, this.typeCache.get(id)!]));
  }

  /** 钱包可能停在别的链上，只读查询前先核对，避免读到错误数据 */
  private static async checkNetwork(): Promise<void> {
    const web3 = LinkKit.instance.web3;
    if (!web3) throw new Error("钱包尚未初始化");
    if (Number(await web3.eth.getChainId()) !== chainInfo.id) {
      throw new Error(`请切换到要求的网络（Chain ID: ${chainInfo.id}）`);
    }
  }

  private static async withTimeout<T>(task: Promise<T>, message: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([
        task,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(message)), READ_TIMEOUT);
        }),
      ]);
    } finally {
      clearTimeout(timer!);
    }
  }

  private static async readUpgradeInfo(elvesId: string): Promise<UpgradeInfo> {
    if (!isUint(elvesId)) throw new Error("精灵编号无效");
    const owner = UserTokenManager.address;
    if (!owner) throw new Error("请先登录钱包");
    await this.checkNetwork();

    const service = this.service();
    const [storageAddress, expAddress, maxLevel] = await Promise.all([
      service.methods.elvesStorage().call(), service.methods.expStorage().call(), service.methods.MAX_LEVEL().call(),
    ]);
    const exp = ContractHelper.contract(EXP_STORAGE_ABI, expAddress, "经验合约");
    const storage = ContractHelper.contract(ELVES_STORAGE_ABI, storageAddress, "精灵数据合约");
    const [info, ownedExp] = await Promise.all([
      storage.methods.getElvesInfo(elvesId).call(), exp.methods.walletExp(owner).call(),
    ]);
    const level = Number(info[1]);
    const needExp = await exp.methods.levelUpExp(String(level)).call();
    return { level, maxLevel: Number(maxLevel), needExp: String(needExp), ownedExp: String(ownedExp) };
  }

  /** 先模拟执行一次，合约会拒绝时直接提示，不让玩家白付网络费用 */
  private static async send(wallet: string, method: string, args: string[], value: string, loadingText: string): Promise<string> {
    const contract = this.service();
    await contract.methods[method](...args).call({ from: wallet, value });
    return ContractHelper.send({ contract, method, args, from: wallet, value, loadingText, waitReceipt: true });
  }

  private static async exclusive<T>(action: string, task: () => Promise<T>): Promise<T> {
    if (this.busy) throw new Error("上一笔操作还在处理中，请稍候");
    this.busy = true;
    try {
      return await task();
    } catch (err: any) {
      console.error(`[ElvesContract] ${action}失败`, err);
      throw new Error(this.friendly(err, action));
    } finally {
      this.busy = false;
    }
  }

  private static friendly(err: any, action: string): string {
    const msg = String(err?.message ?? err ?? "");
    if (ContractHelper.isRejected(err)) return WALLET_REJECTED_TEXT;
    if (/insufficient funds/i.test(msg)) return "钱包主币不足以支付费用和网络费用";
    if (/exp insufficient/i.test(msg)) return "经验不足";
    if (/交易哈希/.test(msg)) return `${action}失败，请在钱包中核对交易，勿重复操作`;
    // 状态不符时合约不返回具体原因
    if (/revert/i.test(msg)) return `合约拒绝${action}：精灵可能在战斗、挂单、挖矿、驻守、挑战榜中${action === "融合" ? "或携带装备" : ""}`;
    return msg.length > 80 ? `${action}失败：${msg.slice(0, 80)}…` : msg || `${action}失败，请重试`;
  }
}
