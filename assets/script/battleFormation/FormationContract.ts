import { LinkKit } from "../../common/3rd/LinkKit";
import { FORMATION_CONTRACT } from "../../common/config/contractConfig";
import { chainInfo } from "../../resources/config-rerouce/chain-config";
import UserTokenManager from "../../serviceNet/mgr/UserTokenManager";
import ContractHelper from "../common/ContractHelper";
import { isUint } from "../common/utils/number";
import { WALLET_REJECTED_TEXT } from "../../common/util/WalletError";

/** 阵型里的一个单位；unitId 是 NFT 的 tokenId，行列都是 1~3 */
export interface FormationUnit {
  unitId: string;
  row: number;
  clo: number;
}

export interface ChainFormation {
  /** 已布阵的单位，空表示链上还没有阵型 */
  units: FormationUnit[];
  /** 最后更新时间（秒），没设置过为 0 */
  updateTime: number;
}

const MAX_ELVES = 6;
const MAX_HERO = 3;
/** 钱包没响应时不能一直等，否则布阵页会卡在加载中 */
const READ_TIMEOUT = 8000;

const UNIT = [
  { name: "unitId", type: "uint256" },
  { name: "row", type: "uint8" },
  { name: "clo", type: "uint8" },
];

function setterAbi(name: string) {
  return {
    type: "function", name, stateMutability: "nonpayable",
    inputs: [{ name: "input", type: "tuple[]", components: UNIT }],
    outputs: [] as any[],
  };
}

function getterAbi(name: string, field: string, max: number) {
  return {
    type: "function", name, stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{
      name: "", type: "tuple", components: [
        { name: field, type: `tuple[${max}]`, components: UNIT },
        { name: "count", type: "uint8" },
        { name: "updateTime", type: "uint64" },
      ],
    }],
  };
}

/** 只声明用到的方法，完整 ABI 在 common/config/abis/FormationStorageAbi.json */
const FORMATION_ABI = [
  setterAbi("setElvesFormation"),
  setterAbi("setHeroFormation"),
  getterAbi("getElvesFormation", "elves", MAX_ELVES),
  getterAbi("getHeroFormation", "heroes", MAX_HERO),
];

/** 布阵合约 FormationStorage：组队战报名时按这里的站位取阵型 */
export default class FormationContract {
  // ================= 精灵 =================

  /** 查询精灵阵型，不需要签名；不传 owner 时查当前登录钱包 */
  static getElvesFormation(owner?: string): Promise<ChainFormation> {
    return this.read("getElvesFormation", "elves", owner);
  }

  /** 设置精灵阵型（整表覆盖），等交易上链成功后返回交易哈希 */
  static setElvesFormation(units: FormationUnit[]): Promise<string> {
    return this.write("setElvesFormation", units, MAX_ELVES, "精灵");
  }

  // ================= 英雄 =================
  // TODO 英雄布阵页面还没接，接的时候直接调用这两个方法

  /** 查询英雄阵型，不需要签名；不传 owner 时查当前登录钱包 */
  static getHeroFormation(owner?: string): Promise<ChainFormation> {
    return this.read("getHeroFormation", "heroes", owner);
  }

  /** 设置英雄阵型（整表覆盖），等交易上链成功后返回交易哈希 */
  static setHeroFormation(units: FormationUnit[]): Promise<string> {
    return this.write("setHeroFormation", units, MAX_HERO, "英雄");
  }

  // ================= 内部 =================

  private static contract(): any {
    return ContractHelper.contract(FORMATION_ABI, FORMATION_CONTRACT, "布阵合约");
  }

  private static async read(method: string, field: string, owner = UserTokenManager.address): Promise<ChainFormation> {
    if (!owner) throw new Error("请先登录钱包");
    const web3 = LinkKit.instance.web3;
    if (!web3) throw new Error("钱包尚未初始化");

    const query = async (): Promise<ChainFormation> => {
      // 钱包可能停在别的链上，先核对，避免读到错误数据
      if (Number(await web3.eth.getChainId()) !== chainInfo.id) {
        throw new Error(`请切换到要求的网络（Chain ID: ${chainInfo.id}）`);
      }
      const data = await this.contract().methods[method](owner).call();
      // 合约返回定长数组，只有前 count 个有效
      const units = Array.from(data[field] as any[]).slice(0, Number(data.count)).map(u => ({
        unitId: String(u.unitId), row: Number(u.row), clo: Number(u.clo),
      }));
      return { units, updateTime: Number(data.updateTime) };
    };

    let timer: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([
        query(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("链上阵容查询超时")), READ_TIMEOUT);
        }),
      ]);
    } finally {
      clearTimeout(timer!);
    }
  }

  private static async write(method: string, units: FormationUnit[], max: number, name: string): Promise<string> {
    this.check(units, max, name);
    try {
      const wallet = await ContractHelper.connect();
      await ContractHelper.verify(wallet, chainInfo.id);
      // tuple[] 按 [unitId, row, clo] 传
      const input: any = units.map(u => [u.unitId, String(u.row), String(u.clo)]);
      return await ContractHelper.send({
        contract: this.contract(), method, args: [input], from: wallet,
        loadingText: "请在钱包中确认布阵", waitReceipt: true,
      });
    } catch (err: any) {
      console.error(`[FormationContract] ${method} failed`, err);
      throw new Error(this.friendly(err));
    }
  }

  /** 发交易前先检查，避免浪费网络费用 */
  private static check(units: FormationUnit[], max: number, name: string): void {
    if (units.length > max) throw new Error(`最多上阵 ${max} 个${name}`);
    const ids = new Set<string>(), cells = new Set<string>();
    for (const { unitId, row, clo } of units) {
      if (!isUint(unitId)) throw new Error(`${name}编号无效`);
      if (![row, clo].every(n => Number.isInteger(n) && n >= 1 && n <= 3)) throw new Error(`${name}站位无效`);
      ids.add(unitId);
      cells.add(`${row}-${clo}`);
    }
    if (ids.size !== units.length) throw new Error(`${name}重复上阵`);
    if (cells.size !== units.length) throw new Error(`${name}站位重复`);
  }

  private static friendly(err: any): string {
    const msg = String(err?.message ?? err ?? "");
    if (ContractHelper.isRejected(err)) return WALLET_REJECTED_TEXT;
    if (/insufficient funds/i.test(msg)) return "钱包主币不足以支付网络费用";
    if (/revert/i.test(msg)) {
      const reason = msg.match(/reverted:?\s*([^,\n{]+)/i)?.[1]?.trim();
      return `布阵失败：合约拒绝${reason ? `（${reason}）` : ""}`;
    }
    return msg.length > 80 ? `布阵失败：${msg.slice(0, 80)}…` : msg || "布阵失败，请重试";
  }
}
