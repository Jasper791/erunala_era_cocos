import { ArmsCmd, CmdDataModel } from "./mgr/CmdData";
import HandleMgr from "./mgr/HandleMgr";
import ResponseHelper from "./mgr/ResponseHelper";
import ServiceNetBasic from "./ServiceNetBasic";
import { getConfig, stockConfig } from "../common/Config";
import { EquipmentEnum } from "../common/game/equipment/EquipmentEnum";
import LogUtils from "../common/util/LogUtils";

export default class ArmsServiceNet extends ServiceNetBasic {
  private static registered: boolean = false;
  private static _pendingArmsAll: Array<() => void> = [];

  public static armsList: any[] = [];
  public static armsAllPage: any = null;
  public static armsOne: any = null;
  public static armsEqualData: any = null;
  public static armsEqualDataPage: any = null;

  public static registerHandlers(): void {
    if (ArmsServiceNet.registered) return;
    ArmsServiceNet.registered = true;
    HandleMgr.addHandler(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsAll, (data: Uint8Array) => {
      const list = ResponseHelper.parseList(data, "Arms.queryArmsAll");
      LogUtils.log("[ArmsServiceNet] queryArmsAll 返回 list.length=", list ? list.length : 0, list);
      if (list) {
        ArmsServiceNet.armsList = list;
        ArmsServiceNet.applyArmsList(list);
      }
      const pending = ArmsServiceNet._pendingArmsAll.slice();
      ArmsServiceNet._pendingArmsAll.length = 0;
      pending.forEach(r => r());
    });
    HandleMgr.addHandler(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsAllPage, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Arms.queryArmsAllPage");
      if (v) ArmsServiceNet.armsAllPage = v;
    });
    HandleMgr.addHandler(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsEqualDataPage, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Arms.queryArmsEqualDataPage");
      if (v) ArmsServiceNet.armsEqualDataPage = v;
    });
    HandleMgr.addHandler(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsOne, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Arms.queryArmsOne");
      if (v) ArmsServiceNet.armsOne = v;
    });
    HandleMgr.addHandler(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsEqualData, (d: Uint8Array) => {
      const v = ResponseHelper.parse(d, "Arms.queryArmsEqualData");
      if (v) ArmsServiceNet.armsEqualData = v;
    });
  }

  private static applyArmsList(list: any[]): void {
    const config = getConfig();
    config.userData.equipments.length = 0;
    list.forEach((a) => {
      const armsType = a.armsType;
      const id = armsType != null && armsType > 0
        ? String(armsType)
        : String(a.armsId ?? a.id);
      const extra: any = {
        name: a.name ?? undefined,
        attack: a.ad ?? a.attack ?? undefined,
        defence: a.addef ?? a.defence ?? undefined,
        ap: a.ap ?? undefined,
        apdef: a.apdef ?? undefined,
        speed: a.speed ?? undefined,
        pierce: a.pierce ?? undefined,
        block: a.block ?? undefined,
        hp: a.hp ?? undefined,
        lv: a.lv ?? 1,
        rarityTier: a.rarityTier ?? undefined,
        isShiny: a.isShiny ?? undefined,
        isFirstEdition: a.isFirstEdition ?? undefined,
      };
      LogUtils.log("[ArmsServiceNet] applyArmsList item:", { rawId: a.id, armsId: a.armsId, armsType, finalId: id, lv: a.lv, name: a.name });
      config.userData.addNewEquipment(id, a.lv ?? 1, a.name, extra);
    });
    LogUtils.log("[ArmsServiceNet] applyArmsList 完成, equipments.length=", config.userData.equipments.length);
    stockConfig();
  }

  public static queryArmsAll(): Promise<void> {
    ArmsServiceNet.registerHandlers();
    return new Promise((resolve) => {
      ArmsServiceNet._pendingArmsAll.push(resolve);
      if (ArmsServiceNet._pendingArmsAll.length === 1) {
        this.query(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsAll, "查询所有装备");
      }
    });
  }

  public static queryArmsAllPage(pageNum: number, pageSize: number): void {
    ArmsServiceNet.registerHandlers();
    this.query(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsAllPage, "分页查询所有装备", { pageNum, pageSize });
  }

  public static queryArmsEqualDataPage(dataJson: string, pageNum: number, pageSize: number): void {
    ArmsServiceNet.registerHandlers();
    this.query(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsEqualDataPage, "分页条件查询装备", { data: dataJson, pageNum, pageSize });
  }

  public static queryArmsOne(armsId: string): void {
    ArmsServiceNet.registerHandlers();
    this.query(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsOne, "查询单个装备", { id: armsId });
  }

  public static queryArmsEqualData(dataJson: string): void {
    ArmsServiceNet.registerHandlers();
    this.query(CmdDataModel.ArmsCmd, ArmsCmd.QueryArmsEqualData, "条件查询装备", { data: dataJson });
  }
}