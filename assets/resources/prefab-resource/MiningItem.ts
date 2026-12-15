import { _decorator, Component, Label, Node, Sprite, Button } from "cc";
const { ccclass, property } = _decorator;

export interface MiningItemData {
  miningId: number | string;
  tokenSymbol?: string;
  tokenAddress?: string;
  configAmount?: number;
  periodSeconds?: number;
  periodDays?: number;
  stakedAmount?: string | number;
  startTimestamp?: number;
  lastTimestamp?: number;
  myReward?: string | number;
  hasStaking?: boolean;
}

@ccclass("MiningItem")
export class MiningItem extends Component {

  @property({ type: Label, tooltip: "矿池名称" })
  public itemName: Label = null;

  @property({ type: Sprite, tooltip: "矿池主图" })
  public itemIcon: Sprite = null;

  @property({ type: Sprite, tooltip: "矿池图标" })
  public icon: Sprite = null;

  private _data: MiningItemData = null;
  private _onClaim: (() => void) | null = null;

  public render(data: MiningItemData, onClaim?: () => void) {
    this._data = data;
    this._onClaim = onClaim;
    this._apply(data);
  }

  private _apply(d: MiningItemData) {
    if (!this.node) return;
    const findLabel = (names: string[]): Label | null => {
      for (const n of names) {
        const child = this._findChildRecursive(this.node, n);
        if (child) {
          const l = child.getComponent(Label);
          if (l) return l;
        }
      }
      return null;
    };

    if (this.itemName) {
      this.itemName.string = `${d.tokenSymbol || 'Miner'} Pool #${d.miningId}`;
    }

    const stakedLbl = findLabel(['StakedAmount', 'stakedAmount', 'staked', '质押金额']);
    if (stakedLbl) {
      stakedLbl.string = d.hasStaking
        ? `${d.stakedAmount ?? '0'} ${d.tokenSymbol ?? ''}`
        : '— 未参与';
    }

    const remainLbl = findLabel(['RemainingTime', 'remainingTime', 'remainTime', '剩余时间']);
    if (remainLbl) {
      remainLbl.string = this._calcRemainTime(d);
    }

    const rewardLbl = findLabel(['MyReward', 'myReward', 'reward', '我的收益']);
    if (rewardLbl) {
      rewardLbl.string = d.myReward
        ? `${d.myReward} ${d.tokenSymbol ?? ''}`
        : '0';
    }

    const claimBtn = this._findChildRecursive(this.node, 'ClaimBtn')
      || this._findChildRecursive(this.node, 'claimBtn')
      || this._findChildRecursive(this.node, 'claim-btn')
      || this._findChildRecursive(this.node, '领取按钮');
    if (claimBtn) {
      claimBtn?.off(Node.EventType.TOUCH_END);
      claimBtn.on(Node.EventType.TOUCH_END, () => {
        if (this._onClaim) this._onClaim();
      });
      if (!d.hasStaking) claimBtn.active = false;
    }
  }

  private _calcRemainTime(d: MiningItemData): string {
    if (!d.hasStaking) return '—';
    if (d.startTimestamp == null || d.periodSeconds == null) return '—';
    const end = d.startTimestamp + d.periodSeconds * 1000;
    const diff = end - Date.now();
    if (diff <= 0) return '已到期';
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    if (days > 0) return `${days}天${hours}时`;
    if (hours > 0) return `${hours}时${mins}分`;
    return `${mins}分`;
  }

  private _findChildRecursive(parent: Node, name: string): Node | null {
    if (!parent) return null;
    const lower = name.toLowerCase();
    const match = (n: string) => n && n.toLowerCase() === lower;
    for (let i = 0; i < parent.children.length; i++) {
      const c = parent.children[i];
      if (match(c.name)) return c;
      const r = this._findChildRecursive(c, name);
      if (r) return r;
    }
    return null;
  }

  start() { }
  update(deltaTime: number) { }
}