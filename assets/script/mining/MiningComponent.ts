import { _decorator, Component, Node, Prefab } from "cc";
import { util } from "../../common/util/Util";
import MiningServiceNet from "../../serviceNet/MiningServiceNet";
import LogUtils from "../../common/util/LogUtils";
import { MiningItem, MiningItemData } from "../../resources/prefab-resource/MiningItem";
const { ccclass, property } = _decorator;

@ccclass("Mining")
export class Mining extends Component {

  @property({ type: Node, tooltip: "列表容器" })
  public content: Node = null;

  @property({ type: Node, tooltip: "详情" })
  public detail: Node = null;

  @property({ type: Node, tooltip: "空状态提示" })
  public emptyTip: Node = null;

  protected async start() {
    MiningServiceNet.registerHandlers();
    MiningServiceNet.queryMiningAll();
    MiningServiceNet.queryMiningStaking();
    MiningServiceNet.queryMiningProvide();
    MiningServiceNet.queryMiningRewardConfig();
    this.scheduleOnce(() => this.renderList(), 0.6);
  }

  private _mergeData(): MiningItemData[] {
    const all: any[] = MiningServiceNet.miningAll || [];
    const staking: any[] = MiningServiceNet.staking || [];
    const provide: any[] = MiningServiceNet.provide || [];

    const stakingMap = new Map<string, any>();
    staking.forEach((s: any) => { stakingMap.set(String(s.mining_id ?? s.miningId), s); });
    const provideMap = new Map<string, number>();
    provide.forEach((p: any) => {
      const k = String(p.mining_id ?? p.miningId);
      const v = Number(p.amount ?? 0);
      provideMap.set(k, (provideMap.get(k) || 0) + v);
    });

    return all.map((cfg: any): MiningItemData => {
      const mid = String(cfg.mining_id ?? cfg.miningId);
      const stake = stakingMap.get(mid);
      const periodDays = Number(cfg.date_time ?? cfg.dateTime ?? 0);
      const periodSeconds = periodDays * 86400;
      return {
        miningId: mid,
        tokenSymbol: cfg.token_symbol || cfg.tokenSymbol || '',
        tokenAddress: cfg.token_address || cfg.tokenAddress || '',
        configAmount: Number(cfg.amount ?? 0),
        periodSeconds,
        periodDays,
        stakedAmount: stake?.amount ?? null,
        startTimestamp: stake?.start_timestamp ? new Date(stake.start_timestamp).getTime() : null,
        lastTimestamp: stake?.last_timestamp ? new Date(stake.last_timestamp).getTime() : null,
        myReward: provideMap.get(mid) ?? 0,
        hasStaking: !!stake,
      };
    });
  }

  async renderList() {
    const prefab = await util.resource.loadResource(
      "prefab-resource/MiningItem",
      Prefab
    );
    this.content?.children.forEach((c) => c.destroy());

    const list = this._mergeData();
    if (!list.length) {
      LogUtils.warn("[Mining] 无矿池配置或后端未返回数据");
      if (this.emptyTip) this.emptyTip.active = true;
      return;
    }
    if (this.emptyTip) this.emptyTip.active = false;

    for (const d of list) {
      const node = await util.resource.createNodeByPrefab(prefab);
      const mi = node.getComponent(MiningItem);
      if (mi) {
        mi.render(d, () => {
          LogUtils.log("[Mining] 领取奖励 miningId=", d.miningId);
        });
      }
      node.on(Node.EventType.TOUCH_END, () => {
        LogUtils.log("[Mining] 点击矿池 miningId=", d.miningId);
        if (this.detail) this.detail.active = true;
      });
      this.content?.addChild(node);
    }
  }

  public closeDetail() {
    if (this.detail) this.detail.active = false;
  }
}