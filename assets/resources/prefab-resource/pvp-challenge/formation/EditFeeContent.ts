import { _decorator, Button, CCFloat, Component, EditBox, instantiate, Label } from 'cc';
import { ToastManager } from '../../toast/ToastManager';
import { checkBindings, fmt, setText } from '../../wallet/WalletUtil';
import { PvpFeeOption } from './PvpFeeOption';

const { ccclass, property } = _decorator;

/** 报名费最多保留的小数位数 */
const DECIMALS = 2;

export interface EditFeeOptions {
    /** 当前报名费，展示用的数量（不是最小单位）；新发布时为默认选中的报名费 */
    current: number;
    /** 新发布，不传为调整已有的报名费 */
    isNew?: boolean;
    /** 快捷档位，不传则用属性检查器里的 */
    options?: number[];
    /** 平台服务费比例，0.05 = 5%，不传则用属性检查器里的 */
    serviceRate?: number;
    /** 是否允许输入自定义金额，默认允许 */
    allowCustom?: boolean;
    /** 币种，来自接口 */
    symbol: string;
    /** 点确认并通过校验后调用；抛错会提示原因 */
    onConfirm: (fee: number) => void | Promise<void>;
}

/**
 * 调整报名费，挂在 edit-fee-content 预制体根节点，节点都在编辑器里拖
 *
 *   PopupDialogManager.show({
 *       title: '调整报名费',
 *       contentPrefabPath: 'prefab-resource/pvp-challenge/formation/edit-fee-content',
 *       fill: node => node.getComponent(EditFeeContent)!.setData({ current: 10, symbol: 'ERA', onConfirm: fee => 调接口(fee) }),
 *   });
 */
@ccclass('EditFeeContent')
export class EditFeeContent extends Component {

    @property({ type: Label, tooltip: '当前报名费，拖 title/Label' })
    currentLabel: Label | null = null;

    @property({ type: PvpFeeOption, tooltip: '档位模板，拖 fee-select/select-item（要先挂 PvpFeeOption），只放一个，其余由脚本复制' })
    optionItem: PvpFeeOption | null = null;

    @property({ type: [CCFloat], tooltip: '报名费档位，从左到右' })
    options: number[] = [5, 10, 20, 50, 100];

    @property({ type: EditBox, tooltip: '自定义报名费，拖 custom/right/EditBox' })
    feeInput: EditBox | null = null;

    @property({ type: Label, tooltip: '输入框右边的币种，拖 custom/right/symbol' })
    symbolLabel: Label | null = null;

    @property({ tooltip: '最低报名费' })
    minFee = 1;

    @property({ tooltip: '最高报名费' })
    maxFee = 1000;

    @property({ type: Label, tooltip: '胜方到手的数量，拖 fee-detail 里右边的文字' })
    winLabel: Label | null = null;

    @property({ type: Label, tooltip: '平台服务费的数量，拖 fee-detail 里右边的文字' })
    serviceLabel: Label | null = null;

    @property({ tooltip: '平台服务费比例，按双方报名费之和收取，0.05 = 5%' })
    serviceRate = 0.05;

    @property({ type: Button, tooltip: '确认按钮，拖 btn/confirm-btn' })
    confirmBtn: Button | null = null;

    @property({ type: Label, tooltip: '确认按钮文字，拖 btn/confirm-btn/Label' })
    confirmLabel: Label | null = null;

    private _opts: EditFeeOptions | null = null;
    private _items: PvpFeeOption[] = [];
    private _busy = false;

    protected onLoad() {
        checkBindings('EditFeeContent', {
            currentLabel: this.currentLabel, optionItem: this.optionItem, feeInput: this.feeInput, symbolLabel: this.symbolLabel, winLabel: this.winLabel,
            serviceLabel: this.serviceLabel, confirmBtn: this.confirmBtn, confirmLabel: this.confirmLabel,
        });
        this.feeInput?.node.on(EditBox.EventType.TEXT_CHANGED, this.onInputChanged, this);
        this.feeInput?.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onInputEnded, this);
        this.confirmBtn?.node.on(Button.EventType.CLICK, this.onConfirm, this);
    }

    /** 可在节点加入场景前调用 */
    setData(opts: EditFeeOptions) {
        this._opts = opts;
        if (opts.options?.length) this.options = opts.options;
        if (opts.serviceRate !== undefined) this.serviceRate = opts.serviceRate;
        if (this.feeInput) this.feeInput.enabled = opts.allowCustom !== false;
        setText(this.currentLabel, `当前 ${fmt(opts.current)} ${this.symbol}`);
        setText(this.symbolLabel, this.symbol);
        this.createOptions();
        this.setFee(opts.current);
    }

    private get symbol(): string {
        return this._opts?.symbol ?? '';
    }

    /** 输入框里的报名费，没填时是 NaN */
    private get fee(): number {
        return parseFloat(this.feeInput?.string ?? '');
    }

    // ================= 档位和输入 =================

    private createOptions() {
        const template = this.optionItem;
        if (!template) return;
        if (!this._items.length) {
            // 先全部复制再绑定事件，避免把第一个档位的点击事件带过去
            this._items = this.options.map((_, i) => i === 0 ? template : instantiate(template.node).getComponent(PvpFeeOption)!);
            this._items.forEach((item, i) => {
                if (i > 0) item.node.parent = template.node.parent;
                item.node.on(Button.EventType.CLICK, () => { if (!this._busy) this.setFee(this.options[i]); }, this);
                if (!item.getComponent(Button)) item.addComponent(Button);
            });
        }
        this._items.forEach((item, i) => item.init(this.options[i], this.symbol));
    }

    private setFee(fee: number) {
        if (this.feeInput) this.feeInput.string = String(fee);
        this.refresh();
    }

    private onInputChanged(box: EditBox) {
        // 只留数字和一个小数点，小数最多 2 位
        const [whole, ...rest] = box.string.replace(/[^\d.]/g, '').split('.');
        const text = rest.length ? `${whole}.${rest.join('').slice(0, DECIMALS)}` : whole;
        if (text !== box.string) box.string = text;
        this.refresh();
    }

    private onInputEnded(box: EditBox) {
        if (!isNaN(this.fee)) box.string = String(this.fee);   // 去掉 "010"、"5." 这类多余的字符
        this.refresh();
    }

    private refresh() {
        const { fee, symbol } = this;
        const valid = fee > 0;
        const service = fee * 2 * this.serviceRate;
        this._items.forEach((item, i) => item.setSelected(this.options[i] === fee));
        setText(this.winLabel, valid ? `${fmt(fee * 2 - service)} ${symbol}` : '--');
        setText(this.serviceLabel, valid ? `-${fmt(service)} ${symbol}` : '--');
        setText(this.confirmLabel, this.confirmText(valid));
    }

    private confirmText(valid: boolean): string {
        const { fee, symbol } = this;
        if (this._opts?.isNew) return valid ? `确认发布·缴纳${fmt(fee)} ${symbol}` : '确认发布';
        const diff = fee - (this._opts?.current ?? 0);
        if (!valid || !diff) return '确认调整';
        return `确认调整·${diff > 0 ? '补缴' : '退还'}${fmt(Math.abs(diff))} ${symbol}`;
    }

    // ================= 确认 =================

    private async onConfirm() {
        const opts = this._opts;
        if (!opts || this._busy) return;
        const { fee } = this;
        const error = isNaN(fee) ? '请输入报名费'
            : this.options.indexOf(fee) < 0 && (fee < this.minFee || fee > this.maxFee) ? `报名费范围 ${this.minFee}–${this.maxFee} ${this.symbol}`
            : !opts.isNew && fee === opts.current ? '报名费没有变化' : '';
        if (error) return ToastManager.show(error);

        this.setBusy(true);
        try {
            await opts.onConfirm(fee);
        } catch (e) {
            console.error('[EditFeeContent] 调整报名费失败', e);
            ToastManager.show(e instanceof Error ? e.message : String(e));
        } finally {
            if (this.isValid) this.setBusy(false);
        }
    }

    private setBusy(busy: boolean) {
        this._busy = busy;
        if (this.confirmBtn) this.confirmBtn.interactable = !busy;
    }
}
