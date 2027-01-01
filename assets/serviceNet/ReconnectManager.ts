import SocketClient from "../common/socket/SocketClient";
import { NET_CONST } from "../common/config/NetConfig";
import LogUtils from "../common/util/LogUtils";
import { LinkKit } from "../common/3rd/LinkKit";
import { LoadingManager } from "../resources/prefab-resource/loading/LoadingManager";
import { ToastManager } from "../resources/prefab-resource/toast/ToastManager";
import LoginServiceNet from "./LoginServiceNet";
import UserTokenManager from "./mgr/UserTokenManager";

/**
 * 断线重连：连接意外断开后第 1 次立即重连，之后按 NET_CONST.reconnectDelays 延时重试。
 * 连上后用本地 token 恢复登录；次数用完或 token 失效时，清空 token 并刷新页面，由玩家重新登录。
 */
export default class ReconnectManager {
  private static running = false;
  /** 已经尝试的次数 */
  private static attempts = 0;
  private static recoveredAt = 0;

  /** 登录页初始化时调用，可重复调用 */
  static init(): void {
    SocketClient.ins.onDisconnect = () => this.onDisconnect();
  }

  private static onDisconnect(): void {
    // 正在等待的登录请求不会再有响应，立即结束
    LoginServiceNet.abortPendingLogin("网络连接已断开，请稍后重试");
    // 还没登录成功（停在登录页）时不用一直连着，下次点登录会重新连接
    if (!LoginServiceNet.loggedIn) return;
    // 恢复登录途中又断开：由正在进行的重连继续处理
    if (this.running) return;
    if (Date.now() - this.recoveredAt >= NET_CONST.reconnectStableTime) this.attempts = 0;
    this.run().catch((err) => LogUtils.error("[Reconnect] 重连异常", err));
  }

  private static async run(): Promise<void> {
    const delays = NET_CONST.reconnectDelays;
    /** 这次断线试了几次；this.attempts 在反复断线时会累计，不能用来判断 */
    let tries = 0;
    this.running = true;
    LoadingManager.show("网络已断开，正在重连");
    try {
      while (this.attempts < delays.length) {
        const delay = delays[this.attempts++];
        tries++;
        this.setLoadingText(`网络已断开，正在重连（${this.attempts}/${delays.length}）`);
        if (delay > 0) await new Promise<void>((resolve) => setTimeout(resolve, delay));

        LogUtils.log(`[Reconnect] 第 ${this.attempts}/${delays.length} 次重连`);
        const result = await this.tryOnce();
        if (result === "ok") {
          this.recoveredAt = Date.now();
          // 一次就连上的短暂断线不提示，避免反复弹
          if (tries > 1) ToastManager.show("网络已恢复");
          return;
        }
        if (result === "expired") break;
      }
      this.backToLogin();
    } finally {
      this.running = false;
      LoadingManager.hide();
    }
  }

  /** ok：已恢复；retry：网络问题，继续重试；expired：token 失效，重试没有意义 */
  private static async tryOnce(): Promise<"ok" | "retry" | "expired"> {
    try {
      await SocketClient.ins.connect();
    } catch (err) {
      LogUtils.warn("[Reconnect] 连接失败", err);
      return "retry";
    }
    if (!SocketClient.ins.isOpen) return "retry";
    // 还没登录（停在登录页）时，连上就行
    if (!UserTokenManager.hasToken) return "ok";

    const result = await LoginServiceNet.LoginWithToken();
    if (result.success) return SocketClient.ins.isOpen ? "ok" : "retry";
    LogUtils.warn("[Reconnect] 恢复登录失败", result.msg);
    return result.networkError ? "retry" : "expired";
  }

  private static backToLogin(): void {
    LogUtils.warn("[Reconnect] 无法恢复连接，清空 token 并刷新页面");
    UserTokenManager.clear();
    LinkKit.instance.token = "";
    window.location.reload();
  }

  /** 更新正在显示的 Loading 文字：show 换文字，hide 抵消计数 */
  private static setLoadingText(text: string): void {
    LoadingManager.show(text);
    LoadingManager.hide();
  }
}
