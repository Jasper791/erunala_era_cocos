import type { Node } from "cc";
import { LinkKit } from "../../common/3rd/LinkKit";
import { ARMS_CONTRACT } from "../../common/config/contractConfig";
import { util } from "../../common/util/Util";
import { chainInfo } from "../../resources/config-rerouce/chain-config";
import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import ContractHelper, { abiMethod, sameAddress } from "../common/ContractHelper";
import { compareUint, formatUnits, isUint, multiplyUint } from "../common/utils/number";
import { COST_STORAGE_ABI } from "../elves/ElvesContract";
import { WALLET_REJECTED_TEXT } from "../../common/util/WalletError";

/**
 * 装备合约 ArmsService：穿戴、卸下（可批量）、升级、融合、修复（可批量）。
 * 完整 ABI 见 abis/ArmsService.json，这里只声明用到的方法。
 *
 * TODO【缺数据】ArmsStorage 和费用合约的 ABI 没给，下面这两个合约的查询方法
 *   是对照测试网合约的调用过程确认的，拿到 ABI 后核对一次。
 */
const SERVICE_ABI = [
  abiMethod("equipArms", ["uint256", "uint256", "uint256"]),
  abiMethod("unequipArms", ["uint256"]),
  abiMethod("unequipArmsBatch", ["uint256[]"]),
  abiMethod("repairArms", ["uint256"], [], "payable"),
  abiMethod("repairArmsBatch", ["uint256[]"], [], "payable"),
  abiMethod("upgradeArms", ["uint256", "uint256"], [], "payable"),
  abiMethod("mergeArms", ["uint256", "uint256"], [], "payable"),
  abiMethod("MAX_ARMS_LEVEL", [], ["uint256"]),
  abiMethod("maxArmsPerNft", [], ["uint256"]),
  abiMethod("armsStorage", [], ["address"]),
  abiMethod("costStorage", [], ["address"]),
];

const ARMS_STORAGE_ABI = [
  // [1] armsType，[2] 等级，[4] 磨损
  abiMethod("getArmsInfo", ["uint256"], Array(11).fill("uint256")),
  abiMethod("isArmsEquipped", ["uint256"], ["bool"]),
  // 英雄 / 精灵身上的装备编号
  abiMethod("getHeroArms", ["uint256"], ["uint256[]"]),
  abiMethod("getElvesArms", ["uint256"], ["uint256[]"]),
];

const COST_ABI = [
  ...COST_STORAGE_ABI,
  // 该档位要消耗的道具，目前都是空的；这里只用来判断有没有
  abiMethod("getTierProps", ["uint256", "uint256"], ["uint256[]"]),
];

/** getCostTier 的费用类型 */
const COST_TYPE_UPGRADE = "5";
const COST_TYPE_MERGE = "6";
const COST_TYPE_REPAIR = "7";
/** 批量卸下、批量修复单次最多件数，与合约 MAX_BATCH 一致 */
export const ARMS_BATCH_MAX = 20;
/** 钱包没响应时不能一直等 */
const READ_TIMEOUT = 8000;

/** 宿主类型，数值与合约 _nftType 一致 */
export enum ArmsHostType {
  Hero = 1,
  Elves = 2,
}

export interface ArmsState {
  type: number;
  level: number;
  /** 磨损，0 表示不需要修复 */
  abrase: number;
  worn: boolean;
}

export interface ArmsMergeResult {
  keepId: string;
  burnId: string;
}

interface Fee {
  raw: string;
  text: string;
}

interface MergePreview {
  /** 保留等级较高的一件，等级相同时保留第一件 */
  keepId: string;
  burnId: string;
  keepLevel: number;
  burnLevel: number;
  fee: Fee;
}

/** 服务端扫链有延迟，本次运行中的操作结果先记在本地，列表显示时优先使用 */
const burnedIds = new Set<string>();
const wornIds = new Map<string, boolean>();

export function isArmsBurned(id: string): boolean {
  return burnedIds.has(String(id));
}

/** 是否已穿戴；wear 是服务端的值：0 已佩戴，1 未佩戴 */
export function isArmsWorn(id: string, wear: number | null | undefined): boolean {
  return wornIds.get(String(id)) ?? wear === 0;
}

export default class ArmsContract {
  /** 有交易在进行时不再发起新的，避免重复扣费 */
  private static busy = false;

  // ================= 查询（不需要签名） =================

  static getState(armsId: string): Promise<ArmsState> {
    return this.query(async () => {
      const state = await this.readState(armsId);
      wornIds.set(armsId, state.worn);
      return state;
    });
  }

  /** 英雄 / 精灵当前穿戴的装备编号 */
  static getHostArms(hostType: ArmsHostType, hostId: string): Promise<string[]> {
    return this.query(() => this.readHostArms(hostType, hostId));
  }

  /** 从中找出有磨损的装备 */
  static getDamaged(armsIds: string[]): Promise<Set<string>> {
    return this.query(async () => {
      const storage = await this.storage();
      const infos: any[] = await Promise.all(armsIds.map(id => storage.methods.getArmsInfo(id).call()));
      return new Set(armsIds.filter((_, i) => Number(infos[i][4]) > 0));
    });
  }

  // ================= 穿戴 / 卸下 =================

  /** 穿戴装备，等交易上链成功后返回 true；玩家不同意授权时返回 false */
  static equip(parent: Node, armsId: string, hostType: ArmsHostType, hostId: string): Promise<boolean> {
    return this.exclusive("穿戴", async () => {
      const wallet = await LoadingManager.run(async () => {
        const address = await this.connect();
        await this.checkFree(address, armsId);
        const [worn, max] = await Promise.all([
          this.readHostArms(hostType, hostId), this.service().methods.maxArmsPerNft().call(),
        ]);
        if (worn.length >= Number(max)) throw new Error(`最多穿戴 ${max} 件装备，请先卸下一件`);
        return address;
      }, "加载中");
      if (!await this.authorize(parent, wallet)) return false;

      await LoadingManager.run(async () => {
        await ContractHelper.verify(wallet, chainInfo.id);
        await this.send(wallet, "equipArms", [armsId, String(hostType), hostId], "0", "请在钱包中确认穿戴");
      }, "处理中");
      wornIds.set(armsId, true);
      return true;
    });
  }

  /** 卸下一件或多件，多件时只签名一次，任何一件失败则全部不卸 */
  static unequip(armsIds: string[]): Promise<void> {
    return this.exclusive("卸下", () => LoadingManager.run(async () => {
      this.checkBatch(armsIds);
      const wallet = await this.connect();
      await Promise.all(armsIds.map(async id => {
        await this.checkOwner(wallet, id);
        if ((await this.readState(id)).worn) return;
        wornIds.set(id, false);
        throw new Error(`装备 #${id} 没有被穿戴`);
      }));
      const [method, arg] = armsIds.length === 1 ? ["unequipArms", armsIds[0]] : ["unequipArmsBatch", armsIds];
      await this.send(wallet, method as string, [arg], "0", "请在钱包中确认卸下");
      armsIds.forEach(id => wornIds.set(id, false));
    }, "处理中"));
  }

  // ================= 修复 =================

  /**
   * 修复一件或多件，把磨损归零：查费用 → 玩家确认 → 签名 → 等上链。玩家取消时返回 false。
   * 多件时只签名一次，任何一件失败则全部不修。穿戴中的装备要先卸下
   */
  static repair(parent: Node, armsIds: string[]): Promise<boolean> {
    return this.exclusive("修复", async () => {
      this.checkBatch(armsIds);
      const load = async (wallet: string) => {
        const states = await Promise.all(armsIds.map(id => this.checkFree(wallet, id)));
        const intact = states.findIndex(s => s.abrase === 0);
        if (intact >= 0) throw new Error(`装备 #${armsIds[intact]} 没有磨损，无需修复`);
        // 多件时单价统一按其中最高等级取档
        const level = Math.max(...states.map(s => s.level));
        return this.readFee(wallet, COST_TYPE_REPAIR, level, armsIds.length, "修复");
      };
      const fee = await LoadingManager.run(async () => load(await this.connect()), "加载中");
      const agreed = await util.message.confirmData(parent, {
        title: "确认修复",
        message: (armsIds.length === 1 ? `装备 #${armsIds[0]}\n` : `共 ${armsIds.length} 件装备，单价按其中最高等级计算\n`)
          + `费用：${fee.text}`,
      });
      if (!agreed) return false;

      await LoadingManager.run(async () => {
        const wallet = await this.connect();
        if ((await load(wallet)).raw !== fee.raw) throw new Error("修复费用已变化，请重新确认");
        const [method, arg] = armsIds.length === 1 ? ["repairArms", armsIds[0]] : ["repairArmsBatch", armsIds];
        await this.send(wallet, method as string, [arg], fee.raw, "请在钱包中确认修复");
      }, "处理中");
      return true;
    });
  }

  // ================= 升级 =================

  /** 升 count 级：查费用 → 玩家确认 → 签名 → 等上链。返回新等级，玩家取消时返回 null */
  static upgrade(parent: Node, armsId: string, count = 1): Promise<number | null> {
    return this.exclusive("升级", async () => {
      const load = async (wallet: string) => {
        const { level } = await this.checkFree(wallet, armsId);
        const max = Number(await this.service().methods.MAX_ARMS_LEVEL().call());
        if (level >= max) throw new Error("装备已满级");
        if (level + count > max) throw new Error(`最高 ${max} 级，最多还能升 ${max - level} 级`);
        return { level, fee: await this.readFee(wallet, COST_TYPE_UPGRADE, level, count, "升级") };
      };
      const preview = await LoadingManager.run(async () => load(await this.connect()), "加载中");
      const agreed = await util.message.confirmData(parent, {
        title: "确认升级",
        message: `装备 #${armsId}\n${preview.level} 级 → ${preview.level + count} 级\n费用：${preview.fee.text}`,
      });
      if (!agreed) return null;

      return LoadingManager.run(async () => {
        const wallet = await this.connect();
        const latest = await load(wallet);
        if (latest.level !== preview.level || latest.fee.raw !== preview.fee.raw) {
          throw new Error("装备等级或费用已变化，请重新确认");
        }
        await this.send(wallet, "upgradeArms", [armsId, String(count)], latest.fee.raw, "请在钱包中确认升级");
        return latest.level + count;
      }, "处理中");
    });
  }

  // ================= 融合 =================

  /** 融合两件同类型装备：查费用 → 玩家确认保留和销毁哪件 → 授权 → 签名 → 等上链。玩家取消时返回 null */
  static merge(parent: Node, idA: string, idB: string): Promise<ArmsMergeResult | null> {
    return this.exclusive("融合", async () => {
      const { wallet, preview } = await LoadingManager.run(async () => {
        const address = await this.connect();
        return { wallet: address, preview: await this.previewMerge(address, idA, idB) };
      }, "加载中");
      const { keepId, burnId } = preview;
      const agreed = await util.message.confirmData(parent, {
        title: "确认融合",
        message: `保留：装备 #${keepId}（${preview.keepLevel} 级）\n`
          + `销毁：装备 #${burnId}（${preview.burnLevel} 级），无法恢复\n`
          + `费用：${preview.fee.text}`,
      });
      if (!agreed || !await this.authorize(parent, wallet)) return null;

      return LoadingManager.run(async () => {
        // 确认和授权可能等了很久，等级或费用变了就不能按玩家确认的内容执行
        await ContractHelper.verify(wallet, chainInfo.id);
        const latest = await this.previewMerge(wallet, idA, idB);
        if (latest.keepId !== keepId || latest.fee.raw !== preview.fee.raw) {
          throw new Error("装备等级或费用已变化，请重新确认");
        }
        await this.send(wallet, "mergeArms", [idA, idB], latest.fee.raw, "请在钱包中确认融合");
        burnedIds.add(burnId);
        return { keepId, burnId };
      }, "处理中");
    });
  }

  private static async previewMerge(wallet: string, idA: string, idB: string): Promise<MergePreview> {
    if (idA === idB) throw new Error("请选择两件不同的装备");
    const [a, b] = await Promise.all([this.checkFree(wallet, idA), this.checkFree(wallet, idB)]);
    if (a.type !== b.type) throw new Error("只能融合相同类型的装备");
    const keepA = a.level >= b.level;
    const [keep, burn] = keepA ? [a, b] : [b, a];
    return {
      keepId: keepA ? idA : idB, burnId: keepA ? idB : idA,
      keepLevel: keep.level, burnLevel: burn.level,
      // 费用按保留那件的等级取档
      fee: await this.readFee(wallet, COST_TYPE_MERGE, keep.level, 1, "融合"),
    };
  }

  // ================= 内部 =================

  private static async connect(): Promise<string> {
    const wallet = await ContractHelper.connect();
    await ContractHelper.verify(wallet, chainInfo.id);
    return wallet;
  }

  private static service(): any {
    return ContractHelper.contract(SERVICE_ABI, ARMS_CONTRACT.Service, "装备合约");
  }

  private static async storage(): Promise<any> {
    return ContractHelper.contract(ARMS_STORAGE_ABI, await this.service().methods.armsStorage().call(), "装备数据合约");
  }

  private static async readState(armsId: string): Promise<ArmsState> {
    if (!isUint(armsId)) throw new Error("装备编号无效");
    const storage = await this.storage();
    const [info, worn] = await Promise.all([
      storage.methods.getArmsInfo(armsId).call(), storage.methods.isArmsEquipped(armsId).call(),
    ]);
    return { type: Number(info[1]), level: Number(info[2]), abrase: Number(info[4]), worn: !!worn };
  }

  private static async readHostArms(hostType: ArmsHostType, hostId: string): Promise<string[]> {
    if (!isUint(hostId)) throw new Error("英雄或精灵编号无效");
    const { getHeroArms, getElvesArms } = (await this.storage()).methods;
    const ids: any[] = await (hostType === ArmsHostType.Hero ? getHeroArms : getElvesArms)(hostId).call();
    return ids.map(String);
  }

  private static checkBatch(armsIds: string[]): void {
    if (!armsIds.length) throw new Error("请选择装备");
    if (armsIds.length > ARMS_BATCH_MAX) throw new Error(`一次最多选择 ${ARMS_BATCH_MAX} 件装备`);
  }

  private static async checkOwner(wallet: string, armsId: string): Promise<void> {
    if (!isUint(armsId)) throw new Error("装备编号无效");
    if (!sameAddress(await ContractHelper.nftOwner(ARMS_CONTRACT.Nft, armsId), wallet)) {
      throw new Error(`当前钱包不是装备 #${armsId} 的持有人`);
    }
  }

  /** 穿戴、升级、融合、修复都要求装备属于当前钱包且没有被穿戴 */
  private static async checkFree(wallet: string, armsId: string): Promise<ArmsState> {
    await this.checkOwner(wallet, armsId);
    const state = await this.readState(armsId);
    wornIds.set(armsId, state.worn);
    if (state.worn) throw new Error(`装备 #${armsId} 正在穿戴中，请先卸下`);
    return state;
  }

  /** 单价 × 次数，并检查余额 */
  private static async readFee(wallet: string, costType: string, level: number, count: number, action: string): Promise<Fee> {
    const cost = ContractHelper.contract(COST_ABI, await this.service().methods.costStorage().call(), "费用合约");
    const tier = await cost.methods.getCostTier(costType, String(level)).call();
    const price = String(tier.amount);
    if (String(tier.enabled) === "0" || !isUint(price)) throw new Error(`${level} 级的${action}费用还未配置`);
    if (!/^0x0{40}$/.test(String(tier.token))) throw new Error(`${action}费用改为代币支付，当前版本暂不支持`);
    // reserved 是档位序号
    const props = await cost.methods.getTierProps(costType, String(tier.reserved)).call();
    if (props.length) throw new Error(`${action}需要消耗道具，当前版本暂不支持`);

    const raw = multiplyUint(price, String(count));
    const text = `${formatUnits(raw, 18)} ${tier.symbol}`;
    if (compareUint(await ContractHelper.balanceOf(wallet), raw) < 0) throw new Error(`余额不足，${action}需要 ${text}`);
    return { raw, text };
  }

  /** 合约只认「授权全部装备」，单件授权会被拒绝。玩家不同意时返回 false */
  private static async authorize(parent: Node, wallet: string): Promise<boolean> {
    if (await ContractHelper.isAllNftApproved(ARMS_CONTRACT.Nft, wallet, ARMS_CONTRACT.Service)) return true;
    const agreed = await util.message.confirmData(parent, {
      title: "授权全部装备",
      message: "穿戴和融合需要先授权装备合约管理您钱包中的全部装备（包括以后获得的），只需授权一次。",
    });
    if (!agreed) return false;
    await LoadingManager.run(async () => {
      await ContractHelper.verify(wallet, chainInfo.id);
      await ContractHelper.approveAllNft(ARMS_CONTRACT.Nft, wallet, ARMS_CONTRACT.Service, "装备");
    }, "处理中");
    return true;
  }

  private static async query<T>(task: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      const web3 = LinkKit.instance.web3;
      if (!web3) throw new Error("钱包尚未初始化");
      // 钱包可能停在别的链上，先核对，避免读到错误数据
      if (Number(await web3.eth.getChainId()) !== chainInfo.id) {
        throw new Error(`请切换到要求的网络（Chain ID: ${chainInfo.id}）`);
      }
      return task();
    };
    try {
      return await Promise.race([read(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("装备信息查询超时")), READ_TIMEOUT);
      })]);
    } finally {
      clearTimeout(timer!);
    }
  }

  /** 先模拟执行一次，合约会拒绝时直接提示，不让玩家白付网络费用 */
  private static async send(wallet: string, method: string, args: any[], value: string, loadingText: string): Promise<void> {
    const contract = this.service();
    await contract.methods[method](...args).call({ from: wallet, value });
    await ContractHelper.send({ contract, method, args, from: wallet, value, loadingText, waitReceipt: true });
  }

  private static async exclusive<T>(action: string, task: () => Promise<T>): Promise<T> {
    if (this.busy) throw new Error("上一笔操作还在处理中，请稍候");
    this.busy = true;
    try {
      return await task();
    } catch (err: any) {
      console.error(`[ArmsContract] ${action}失败`, err);
      throw new Error(this.friendly(err, action));
    } finally {
      this.busy = false;
    }
  }

  private static friendly(err: any, action: string): string {
    const msg = String(err?.message ?? err ?? "");
    if (ContractHelper.isRejected(err)) return WALLET_REJECTED_TEXT;
    if (/insufficient funds|insufficient native/i.test(msg)) return "钱包主币不足以支付费用和网络费用";
    if (/交易哈希/.test(msg)) return `${action}失败，请在钱包中核对交易，勿重复操作`;
    if (/in (battle|challenge)/i.test(msg)) return `英雄或精灵正在战斗或挑战中，暂时不能${action}`;
    if (/(hero|elves) mining/i.test(msg)) return `英雄或精灵正在挖矿，暂时不能${action}`;
    if (/arms full/i.test(msg)) return "穿戴数量已达上限，请先卸下一件";
    // 状态不符时合约不一定返回具体原因
    if (/revert/i.test(msg)) {
      return action === "穿戴" ? "合约拒绝穿戴：装备可能已挂单，或英雄、精灵不属于当前钱包、正在占用中"
        : `合约拒绝${action}：装备可能已挂单或状态已变化`;
    }
    return msg.length > 80 ? `${action}失败：${msg.slice(0, 80)}…` : msg || `${action}失败，请重试`;
  }
}
