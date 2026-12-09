import { CmdDataModel, LoginCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import ResponseHelper from "./mgr/ResponseHelper";
import ServiceNetBasic from "./ServiceNetBasic";
import { encodeRequestProto } from "./protocol/RequestProto";
import LogUtils from "../common/util/LogUtils";
import UserTokenManager from "./mgr/UserTokenManager";

type PendingResolver = (ok: boolean, res?: any, msg?: string) => void;
let pending: PendingResolver = null;
let registered = false;

export default class ResourceServiceNet extends ServiceNetBasic {

  private static registerHandlers(): void {
    if (registered) return;
    registered = true;
    HandleMgr.addHandler(CmdDataModel.LoginCmd, LoginCmd.SyncResource, (d: Uint8Array) => {
      const data = ResponseHelper.parse(d, "Resource.sync");
      if (pending) {
        if (data !== null) {
          pending(true, data);
        } else {
          pending(false, null, "同步失败");
        }
        pending = null;
      }
    });
  }

  static async syncResource(payload: {
    gold?: number;
    diamond?: number;
    soul?: number;
    nickname?: string;
    lv?: number;
    exp?: number;
  }): Promise<{ success: boolean; data?: any; msg?: string }> {
    ResourceServiceNet.registerHandlers();
    return new Promise((resolve) => {
      if (!UserTokenManager.address) {
        resolve({ success: false, msg: "未登录" });
        return;
      }
      if (pending) {
        resolve({ success: false, msg: "有同步请求处理中" });
        return;
      }
      pending = (ok, data, msg) => resolve({ success: ok, data, msg });
      const sent = super.send(
        CmdDataModel.LoginCmd,
        LoginCmd.SyncResource,
        {
          Data: JSON.stringify(payload),
          token: UserTokenManager.token,
          address: UserTokenManager.address,
        },
        encodeRequestProto,
        "资源同步"
      );
      if (!sent) {
        pending = null;
        resolve({ success: false, msg: "网络未连接" });
      }
    });
  }
}