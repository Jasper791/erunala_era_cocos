import { LoadingManager } from "../../resources/prefab-resource/loading/LoadingManager";
import { ToastManager } from "../../resources/prefab-resource/toast/ToastManager";
import BlindBoxServiceNet from "../../serviceNet/BlindBoxServiceNet";
import type { BlindBoxContractInfo } from "../../serviceNet/BlindBoxServiceNet";
import ContractHelper, { abiMethod, sameAddress } from "../common/ContractHelper";
import { isUint, multiplyUint } from "../common/utils/number";
import { clearBlindBoxPrice, queryBlindBoxPreview } from "./BlindBoxPrice";
import type { BlindBoxPreview, BlindBoxPrice } from "./BlindBoxPrice";
import { WALLET_REJECTED_TEXT } from "../../common/util/WalletError";

export interface BlindBoxPurchaseItem {
  id: string | number;
  boxIdText: string;
  boxName?: string;
  boxImage?: string;
  description?: string;
  price?: string;
  myCount?: number | string;
  remainingStock?: number | string;
  /** 9-4 不一定返回；有值时用来核对报价里的合约 */
  contractInfo?: BlindBoxContractInfo;
}

const BUY_BOX_ABI = [abiMethod("buyBox", ["uint256", "uint256"], [], "payable")];

export default class BlindBoxPurchase {
  /**
   * 直接发起购买，不弹二次确认框。返回 true 表示交易已成功或已提交。
   * @param shownPrice 弹窗上展示给玩家的单价；服务端报价与它不一致时中止，避免按玩家没看到的价格扣款
   */
  static async purchase(
    box: BlindBoxPurchaseItem,
    count: number,
    shownPrice?: BlindBoxPrice,
  ): Promise<boolean> {
    let submitted = false;
    let message: string;
    try {
      ({ submitted, message } = await LoadingManager.run(() => this.buy(box, count, shownPrice), "正在查询报价"));
    } catch (err: any) {
      console.error("[BlindBoxPurchase] purchase failed:", err);
      message = ContractHelper.isRejected(err) ? WALLET_REJECTED_TEXT : `购买失败：${err?.message ?? err}`;
    }
    // 带交易哈希的提示内容多，停留久一点
    ToastManager.show(message, { duration: message.includes("交易哈希") ? 4 : 2 });
    return submitted;
  }

  private static async buy(
    box: BlindBoxPurchaseItem,
    count: number,
    shownPrice?: BlindBoxPrice,
  ): Promise<{ submitted: boolean; message: string }> {
    if (!isUint(box.boxIdText)) throw new Error("盲盒链上编号无效");
    if (!Number.isSafeInteger(count) || count < 1) throw new Error("购买数量无效");

    const wallet = await ContractHelper.connect();
    const { preview, total } = await this.quote(box, count, shownPrice);
    await ContractHelper.verify(wallet, preview.chainId);

    if (!preview.isMainCoin) {
      const approved = await ContractHelper.prepareErc20({
        token: preview.tokenAddress,
        wallet,
        amount: total,
        spender: preview.requiresApproval ? preview.spenderAddress ?? "" : undefined,
      });
      if (approved) {
        // 授权等待期间价格、库存可能变化，重新核对报价
        const latest = await this.quote(box, count, shownPrice);
        if (latest.total !== total || latest.preview.isMainCoin
          || !sameAddress(latest.preview.tokenAddress, preview.tokenAddress)) {
          clearBlindBoxPrice(box);
          throw new Error("盲盒报价已变化，请重新打开购买窗口");
        }
        await ContractHelper.verify(wallet, preview.chainId);
      }
    }

    const txHash = await ContractHelper.send({
      contract: ContractHelper.contract(BUY_BOX_ABI, preview.serviceAddress, "盲盒合约"),
      method: "buyBox",
      args: [box.boxIdText, String(count)],
      from: wallet,
      value: preview.isMainCoin ? total : "0",
      loadingText: "请在钱包中确认购买",
    });

    const hashText = `交易哈希：${txHash}`;
    const result = await ContractHelper.poll(async () => {
      const res = await BlindBoxServiceNet.queryPurchaseResult(txHash);
      const finished = res.transactionStatus === "FAILED" || res.syncStatus === "SUCCESS" || res.syncStatus === "ERROR";
      return finished ? res : null;
    });
    if (!result) {
      return { submitted: true, message: `交易已提交，服务端确认可能需要一些时间，请勿重复购买。\n${hashText}` };
    }
    if (result.transactionStatus === "FAILED") return { submitted: false, message: `链上购买失败，${hashText}` };
    if (result.syncStatus === "ERROR") {
      return { submitted: true, message: `${result.reason || "服务端同步异常"}；交易已提交，请勿重复购买。\n${hashText}` };
    }
    BlindBoxServiceNet.queryPurchaseLogPage();
    return { submitted: true, message: "购买成功" };
  }

  /** 查询报价，核对合约、网络和价格；total 为最小单位总价 */
  private static async quote(
    box: BlindBoxPurchaseItem,
    count: number,
    shownPrice?: BlindBoxPrice,
  ): Promise<{ preview: BlindBoxPreview; total: string }> {
    const preview = await queryBlindBoxPreview(box.boxIdText, count);
    if (!preview.canBuy) throw new Error(preview.reason || "当前盲盒不可购买");

    const info = box.contractInfo;
    if (info && (preview.chainId !== info.chainId || !sameAddress(preview.serviceAddress, info.serviceAddress))) {
      throw new Error("盲盒合约信息已变化，请刷新商城列表后重试");
    }
    // 金额只用最小单位计算，display* 字段仅用于展示
    const total = preview.totalAmount;
    if (!isUint(total)
      || (preview.unitPrice !== undefined && multiplyUint(preview.unitPrice, String(count)) !== total)
      || (preview.isMainCoin && preview.value !== undefined && preview.value !== total)) {
      throw new Error("盲盒报价无效，请稍后重试");
    }
    if (shownPrice && (multiplyUint(shownPrice.unitPrice, String(count)) !== total
      || shownPrice.isMainCoin !== preview.isMainCoin
      || shownPrice.symbol !== (preview.tokenSymbol ?? ""))) {
      clearBlindBoxPrice(box);
      throw new Error("盲盒价格已变化，请重新打开购买窗口");
    }
    return { preview, total };
  }
}