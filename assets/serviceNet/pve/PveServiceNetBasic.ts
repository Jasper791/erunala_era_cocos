/*
 * 【新增 2026-12-23】PVE 关卡
 * - PVE 请求公共部分：同一接口排队、超时、回包解析
 * - PveStageServiceNet 和 PveBattleServiceNet 都继承它，不能单独删除
 * - 状态：未测试
 */
import LogUtils from "../../common/util/LogUtils";
import { parseLosslessJson } from "../../common/util/LosslessJson";
import { CmdDataModel, PveBattleCmd } from "../mgr/CmdData";
import HandleMgr from "../mgr/HandleMgr";
import UserTokenManager from "../mgr/UserTokenManager";
import { decodeResponseProto } from "../protocol/ResponseProto";
import ServiceNetBasic from "../ServiceNetBasic";

export const PVE_REQUEST_TIMEOUT = 10000;

const SERVER_ERROR = "PveServerError";

/** 服务端明确返回的失败（区别于超时、断网） */
export function pveServerError(msg: string): Error {
  const error = new Error(msg);
  error.name = SERVER_ERROR;
  return error;
}

export function isPveServerError(error: any): boolean {
  return error?.name === SERVER_ERROR;
}

/** 解析回包 / 推送；失败时 data 可能缺失或为空串，不能解析 */
export function parsePveResponse(data: Uint8Array, tag: string): any {
  const response = decodeResponseProto(data);
  if (!response.success) {
    // 发奖权限是战斗胜利后才需要的, 校验阶段报这个错说明房间可能已创建, 尝试从 data 中提取 roomId
    const msg = response.msg || `${tag}失败`;
    if (/发奖|奖励权限|奖励账户/.test(msg) && response.data) {
      try {
        const body = parseLosslessJson(response.data);
        if (body && body.roomId != null) {
          console.warn(`[PVE] ${tag} 返回发奖权限错误, 但房间已创建, 继续战斗:`, msg, 'roomId=', body.roomId);
          return body;
        }
      } catch {
        // data 不是 JSON, 忽略
      }
    }
    throw pveServerError(msg);
  }
  const body = parseLosslessJson(response.data || "null");
  if (!body) throw new Error(`${tag}数据为空`);
  return body;
}

interface PendingRequest {
  tag: string;
  /** 回包是否属于这次请求 */
  match: (body: any) => boolean;
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** 主指令 12 的「一问一答」请求，关卡和战斗接口共用 */
export default class PveServiceNetBasic extends ServiceNetBasic {
  private static handled: Set<number> = new Set();
  private static pendingRequests: Map<number, PendingRequest> = new Map();
  /** 回包不带请求标识，同一子命令必须排队，一次只发一个 */
  private static queues: Map<number, Promise<any>> = new Map();

  /** data 为 JSON 字符串，无参时传 undefined */
  protected static request(
    subCmd: PveBattleCmd, tag: string, data: string | undefined, match: (body: any) => boolean,
  ): Promise<any> {
    const net = PveServiceNetBasic;
    if (!net.handled.has(subCmd)) {
      net.handled.add(subCmd);
      HandleMgr.addHandler(CmdDataModel.PveBattleCmd, subCmd, (d: Uint8Array) => net.resolveRequest(subCmd, d));
    }
    const previous = net.queues.get(subCmd) || Promise.resolve();
    const current = previous.catch((): void => undefined)
      .then(() => net.sendRequest(subCmd, tag, data, match));
    net.queues.set(subCmd, current);
    return current;
  }

  private static sendRequest(
    subCmd: PveBattleCmd, tag: string, data: string | undefined, match: (body: any) => boolean,
  ): Promise<any> {
    if (!UserTokenManager.hasToken) return Promise.reject(new Error("请先登录钱包"));
    const { pendingRequests } = PveServiceNetBasic;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRequests.delete(subCmd);
        reject(new Error(`${tag}请求超时`));
      }, PVE_REQUEST_TIMEOUT);
      pendingRequests.set(subCmd, { tag, match, resolve, reject, timer });
      if (!this.query(CmdDataModel.PveBattleCmd, subCmd, tag, data ? { data } : undefined)) {
        clearTimeout(timer);
        pendingRequests.delete(subCmd);
        reject(new Error(`${tag}请求发送失败，请检查网络连接`));
      }
    });
  }

  private static resolveRequest(subCmd: PveBattleCmd, data: Uint8Array): void {
    const { pendingRequests } = PveServiceNetBasic;
    const pending = pendingRequests.get(subCmd);
    if (!pending) {
      LogUtils.warn(`[PVE] 收到无对应请求的响应: 12-${subCmd}`);
      return;
    }

    let body: any = null;
    let error: Error | null = null;
    try {
      body = parsePveResponse(data, pending.tag);
    } catch (err) {
      error = err instanceof Error ? err : new Error(String(err));
    }

    // 上一次超时的请求可能现在才回包，忽略它，继续等本次的
    if (!error && !pending.match(body)) {
      LogUtils.warn(`[PVE] 12-${subCmd} 回包与请求不符，已忽略`, body);
      return;
    }
    clearTimeout(pending.timer);
    pendingRequests.delete(subCmd);
    if (error) pending.reject(error);
    else pending.resolve(body);
  }
}