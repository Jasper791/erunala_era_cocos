import { _decorator, Label, resources, Sprite, SpriteFrame } from 'cc';
import { BaseListItem } from '../../popup-summary/list-pupop/BaseListItem';
const { ccclass, property } = _decorator;

/** 单条购买记录数据 */
export interface BuyRecordData {
    /** 记录唯一编号 */
    id: string;
    /** 购买时间,毫秒时间戳;没有时显示 -- */
    time?: number | null;
    /** 商品名称 */
    name: string;
    /** 购买数量 */
    num: number;
    /** 价格文字,已换算精度并带币种(链上金额不能用 number,会丢精度) */
    price: string;
    /** 总价文字,不传则隐藏 */
    total?: string;
    /** 商品图标在 resources 下的路径,例如 'icons/goods_1001' */
    icon?: string;
}

@ccclass('BuyRecordItem')
export class BuyRecordItem extends BaseListItem<BuyRecordData> {
    @property({ type: Sprite, tooltip: 'goods-icon 节点' })
    goodsIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'time 节点' })
    timeLabel: Label = null!;

    @property({ type: Label, tooltip: 'num 节点' })
    numLabel: Label = null!;

    @property({ type: Label, tooltip: 'name 节点' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'price 节点' })
    priceLabel: Label = null!;

    @property({ type: Label, tooltip: 'total 节点' })
    totalLabel: Label = null!;

    /** 当前需要显示的图标路径,用于丢弃过期的异步加载结果 */
    private _iconPath = '';

    updateContent(data: BuyRecordData, index: number) {
        this.timeLabel.string = data.time ? this.formatTime(data.time) : '--';
        this.nameLabel.string = data.name;
        this.numLabel.string = `x${data.num}`;
        this.priceLabel.string = data.price;
        this.totalLabel.node.active = !!data.total;
        this.totalLabel.string = data.total ?? '';
        this.setIcon(data.icon ?? '');
    }

    onRecycle() {
        // 让尚未返回的加载回调失效
        this._iconPath = '';
        this.goodsIcon.spriteFrame = null;
    }

    private setIcon(path: string) {
        this._iconPath = path;
        this.goodsIcon.spriteFrame = null;
        if (!path) return;

        resources.load(`${path}/spriteFrame`, SpriteFrame, (err, spriteFrame) => {
            // item 已销毁,或已经换成了别的数据
            if (!this.isValid || this._iconPath !== path) return;
            if (err) {
                console.warn(`[BuyRecordItem] 图标加载失败: ${path}`, err);
                return;
            }
            this.goodsIcon.spriteFrame = spriteFrame;
        });
    }

    /** 格式:2026-12-22 09:05 */
    private formatTime(timestamp: number): string {
        const d = new Date(timestamp);
        const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
}
