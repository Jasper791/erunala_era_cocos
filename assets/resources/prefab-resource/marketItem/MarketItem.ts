import { _decorator, Component, Label, Node, Sprite } from 'cc';
const { ccclass, property } = _decorator;

export interface MarketItemData {
  source: 'goods' | 'shop';
  id: number | string;
  itemName?: string;
  tokenSymbol?: string;
  tokenTypeName?: string;
  tokenId?: string;
  tokenType?: string;
  tradeSymbol?: string;
  tradeTypeId?: string;
  price?: string;
  priceErg?: string;
  priceEra?: string;
  itemType?: number;
  amount?: string;
}

@ccclass('MarketItem')
export class MarketItem extends Component {
    @property({type:Label, tooltip:'商品名称'})
    public itemName:Label = null

    @property({type:Sprite, tooltip:'商品图片'})
    public itemIcon:Sprite = null

    @property({type:Sprite, tooltip:'币种图标'})
    public icon:Sprite = null

    @property({type:Label, tooltip:'商品价格'})
    public price:Label = null

    @property({type:Label, tooltip:'数量'})
    public num:Label = null

    @property({type:Label, tooltip:'类型标签'})
    public typeTag:Label = null

    private _onClick: (() => void) | null = null;

    public render(data: MarketItemData, onClick?: () => void) {
      this._onClick = onClick || null;
      this._apply(data);
      try {
        this.node.off(Node.EventType.TOUCH_END);
        this.node.on(Node.EventType.TOUCH_END, () => {
          if (this._onClick) this._onClick();
        });
      } catch (e) {}
    }

    private _apply(d: MarketItemData) {
      if (!this.itemName) return;

      if (d.source === 'shop') {
        this.itemName.string = d.itemName ?? 'Unknown';
        if (this.price) {
          const erg = (d.priceErg && d.priceErg !== '0' && d.priceErg !== '0')
            ? `${this._formatAmount(d.priceErg)} ERG` : '';
          const era = (d.priceEra && d.priceEra !== '0' && d.priceEra !== '0')
            ? `${this._formatAmount(d.priceEra)} ERA` : '';
          this.price.string = [erg, era].filter(Boolean).join(' / ') || 'Free';
        }
        if (this.typeTag) {
          const typeMap: Record<number, string> = {1:'Hero',2:'Elves',3:'Arms',4:'Prop',5:'BlindBox'};
          this.typeTag.string = typeMap[d.itemType ?? 0] ?? `Type${d.itemType}`;
        }
        if (this.num) this.num.string = d.itemType != null ? `Type:${d.itemType}` : '';
      } else {
        const typeName = d.tokenTypeName || d.tokenSymbol || 'NFT';
        this.itemName.string = `${typeName} #${d.tokenId ?? d.id}`;
        if (this.price) {
          const sym = d.tradeSymbol || 'ERA';
          this.price.string = d.amount ? `${this._formatAmount(d.amount)} ${sym}` : '—';
        }
        if (this.typeTag) this.typeTag.string = typeName;
        if (this.num) this.num.string = `NFT ID: ${d.tokenId ?? '—'}`;
      }
    }

    private _formatAmount(v: string | number): string {
      const n = typeof v === 'number' ? v : parseFloat(v);
      if (!isFinite(n)) return String(v);
      if (n >= 1e18) return (n / 1e18).toFixed(2);
      if (n >= 1e9) return (n / 1e9).toFixed(2);
      if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K';
      return n.toFixed(2);
    }
}