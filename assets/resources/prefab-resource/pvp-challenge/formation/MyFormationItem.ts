import { _decorator, Button, Label, Prefab, ScrollView } from 'cc';
import { ElveData } from '../../elves/elves-item/ElveItem';
import { BaseListItem } from '../../popup-summary/list-pupop/BaseListItem';
import { checkBindings, fmt, setText } from '../../wallet/WalletUtil';
import { ElveRow, fmtAmount, setIncome } from '../PvpUtil';

const { ccclass, property } = _decorator;

/** 我的一套防守布阵 */
export interface MyFormationItemData {
    id: number | string;
    /** 战力 */
    power: number | string;
    elves: ElveData[];
    /** 报名费，展示用的数量（不是最小单位） */
    fee: number | string;
    /** 币种，来自接口 */
    symbol: string;
    /** 币种编号，调整报名费时用它找对应的规则 */
    tradeTypeId: string;
    /** 手续费百分数，5 表示 5% */
    feeRate?: number;
    /** 被挑战次数 */
    challenged: number;
    /** 防守战绩 */
    wins: number;
    losses: number;
    /** 累计收益，亏损为负数 */
    income: number | string;
}

/**
 * 我的防守布阵，挂在 my-formation-item 预制体根节点，节点都在编辑器里拖
 *
 *   const item = node.getComponent(MyFormationItem)!;
 *   item.onEditFee = data => this.editFee(data);
 *   item.onDelete = data => this.deleteFormation(data);   // 二次确认由页面处理
 *   item.setData({ id: 1, power: 249355, elves, fee: 10, challenged: 26, wins: 17, losses: 9, income: 63, symbol: 'ERA', tradeTypeId: '2' });
 */
@ccclass('MyFormationItem')
export class MyFormationItem extends BaseListItem<MyFormationItemData> {

    @property({ type: Label, tooltip: '战力，拖 header/Label-001' })
    powerLabel: Label | null = null;

    @property({ type: ScrollView, tooltip: '阵容列表，拖 ScrollView' })
    scrollView: ScrollView | null = null;

    @property({ type: Prefab, tooltip: '精灵卡片，拖 ElveItem 预制体' })
    elvePrefab: Prefab | null = null;

    @property({ tooltip: '精灵卡片缩放；列表高 110，超过 0.55 会被裁掉' })
    elveScale = 0.54;

    @property({ type: Label, tooltip: '报名费，拖 fee/fee-item/Label' })
    feeLabel: Label | null = null;

    @property({ type: Label, tooltip: '可选：「报名费 币种」文字，拖 fee/fee-item/Label-001，不拖自动查找' })
    feeTipLabel: Label | null = null;

    @property({ type: Label, tooltip: '被挑战次数，拖 fee/fee-item-001/Label' })
    challengedLabel: Label | null = null;

    @property({ type: Label, tooltip: '防守战绩，拖 fee/fee-item-002/Label' })
    recordLabel: Label | null = null;

    @property({ type: Label, tooltip: '累计收益，拖 fee/fee-item-003/Label' })
    incomeLabel: Label | null = null;

    @property({ type: Button, tooltip: '调整报名费，拖 btns/edit-registration-fee' })
    editFeeBtn: Button | null = null;

    @property({ type: Button, tooltip: '删除阵容，拖 btns/delete-formaton' })
    deleteBtn: Button | null = null;

    /** 点击「调整报名费」 */
    onEditFee: ((data: MyFormationItemData) => void) | null = null;
    /** 点击「删除阵容」 */
    onDelete: ((data: MyFormationItemData) => void) | null = null;

    private _row = new ElveRow();

    protected onLoad() {
        checkBindings('MyFormationItem', {
            powerLabel: this.powerLabel, scrollView: this.scrollView, elvePrefab: this.elvePrefab, feeLabel: this.feeLabel,
            challengedLabel: this.challengedLabel, recordLabel: this.recordLabel, incomeLabel: this.incomeLabel,
            editFeeBtn: this.editFeeBtn, deleteBtn: this.deleteBtn,
        });
        this.editFeeBtn?.node.on(Button.EventType.CLICK, () => { if (this._data) this.onEditFee?.(this._data); }, this);
        this.deleteBtn?.node.on(Button.EventType.CLICK, () => { if (this._data) this.onDelete?.(this._data); }, this);
    }

    /** 不在 ListPopup 里使用时，直接用它填数据 */
    setData(data: MyFormationItemData) {
        this.refresh(data);
    }

    updateContent(data: MyFormationItemData) {
        if (!data) return;
        setText(this.powerLabel, fmt(Number(data.power), 0));
        setText(this.feeLabel, fmtAmount(data.fee));
        this.feeTipLabel ??= this.feeLabel?.node.parent?.getChildByName('Label-001')?.getComponent(Label) ?? null;
        setText(this.feeTipLabel, `报名费 ${data.symbol}`);
        setText(this.challengedLabel, String(data.challenged));
        setText(this.recordLabel, `${data.wins}胜 ${data.losses}负`);
        setIncome(this.incomeLabel, data.income);
        this._row.render(this.scrollView, this.elvePrefab, this.elveScale, data.elves);
    }
}
