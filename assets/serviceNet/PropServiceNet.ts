import LogUtils from "../common/util/LogUtils";
import { getConfig, stockConfig } from "../common/Config";
import { CmdDataModel, PropCmd } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import ResponseHelper from "./mgr/ResponseHelper";
import ServiceNetBasic from "./ServiceNetBasic";

export default class PropServiceNet extends ServiceNetBasic {
  private static registered: boolean = false;
  private static _pendingPropAll: Array<() => void> = [];

  public static propList: any[] = [];
  public static propAllPage: any = null;
  public static propOne: any = null;
  public static propEqualData: any = null;
  public static propEqualDataPage: any = null;

  public static registerHandlers(): void {
    if (PropServiceNet.registered) return;
    PropServiceNet.registered = true;
    HandleMgr.addHandler(CmdDataModel.PropCmd, PropCmd.QueryPropAll, (data: Uint8Array) => {
      const list = ResponseHelper.parseList(data, "Prop.queryPropAll");
      LogUtils.log("[PropServiceNet] queryPropAll 返回 list.length=", list ? list.length : 0, list);
      if (list) {
        PropServiceNet.propList = list;
        PropServiceNet.applyPropList(list);
      }
      const pending = PropServiceNet._pendingPropAll.slice();
      PropServiceNet._pendingPropAll.length = 0;
      pending.forEach(r => r());
    });
    HandleMgr.addHandler(CmdDataModel.PropCmd, PropCmd.QueryPropAllPage, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Prop.queryPropAllPage");
      if (v) PropServiceNet.propAllPage = v;
    });
    HandleMgr.addHandler(CmdDataModel.PropCmd, PropCmd.QueryPropEqualDataPage, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Prop.queryPropEqualDataPage");
      if (v) PropServiceNet.propEqualDataPage = v;
    });
    HandleMgr.addHandler(CmdDataModel.PropCmd, PropCmd.QueryPropOne, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Prop.queryPropOne");
      if (v) PropServiceNet.propOne = v;
    });
    HandleMgr.addHandler(CmdDataModel.PropCmd, PropCmd.QueryPropEqualData, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Prop.queryPropEqualData");
      if (v) PropServiceNet.propEqualData = v;
    });
  }

  private static applyPropList(list: any[]): void {
    const config = getConfig();
    config.userData.backpack.length = 0;
    list.forEach((p) => {
      const num = Number(p?.amount ?? 0);
      const propId = p?.propId;
      LogUtils.log("[PropServiceNet] applyPropList item:", { propId, amount: num, raw: p });
      if (!isFinite(num) || num <= 0) return;
      if (propId == null) return;
      config.userData.addNewItem(String(propId), num);
    });
    LogUtils.log("[PropServiceNet] applyPropList 完成, backpack.length=", config.userData.backpack.length);
    stockConfig();
  }

  public static queryPropAll(): Promise<void> {
    PropServiceNet.registerHandlers();
    return new Promise((resolve) => {
      PropServiceNet._pendingPropAll.push(resolve);
      if (PropServiceNet._pendingPropAll.length === 1) {
        this.query(CmdDataModel.PropCmd, PropCmd.QueryPropAll, "查询所有道具");
      }
    });
  }

  public static queryPropAllPage(pageNum: number, pageSize: number): void {
    PropServiceNet.registerHandlers();
    this.query(CmdDataModel.PropCmd, PropCmd.QueryPropAllPage, "分页查询所有道具", { pageNum, pageSize });
  }

  public static queryPropEqualDataPage(dataJson: string, pageNum: number, pageSize: number): void {
    PropServiceNet.registerHandlers();
    this.query(CmdDataModel.PropCmd, PropCmd.QueryPropEqualDataPage, "分页条件查询道具", { data: dataJson, pageNum, pageSize });
  }

  public static queryPropOne(propId: string): void {
    PropServiceNet.registerHandlers();
    this.query(CmdDataModel.PropCmd, PropCmd.QueryPropOne, "查询单个道具", { id: propId });
  }

  public static queryPropEqualData(dataJson: string): void {
    PropServiceNet.registerHandlers();
    this.query(CmdDataModel.PropCmd, PropCmd.QueryPropEqualData, "条件查询道具", { data: dataJson });
  }
}