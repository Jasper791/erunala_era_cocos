import { _decorator, Button, Component, EditBox, instantiate, Label, Layout, Node, UITransform } from 'cc';
import { compareUint, multiplyUint, normalizeAmount, formatUnits, parseUnits, subtractUint } from '../../../../script/common/utils/number';
import type { PvpTradeType } from '../../../../serviceNet/PvpBattleServiceNet';
import { ToastManager } from '../../toast/ToastManager';
import { checkBindings, setText } from '../../wallet/WalletUtil';
import { fmtAmount } from '../PvpUtil';
import { PvpFeeOption } from './PvpFeeOption';

const { ccclass, property } = _decorator;

/** 选项每行几个，和 fee-select 的宽度对应 */
const COLUMNS = 5;
const ITEM_GAP = 12;

export interface EditFeeOptions {
    /** 可选的币种，快捷金额、上下限、精度都来自各币种自己的规则；只有一个时不显示选择 */
    coins: PvpTradeType[];
    /** 现在的报名费，调整已有的布阵时传；不传为新发布 */
    current?: string;
    /** 平台服务费百分数，5 表示 5% */
    feeRate: number;
    /** 点确认并通过校验后调用，fee 是十进制字符串；抛错会提示原因 */
    onConfirm: (fee: string, coin: PvpTradeType) => void | Promise<void>;
}

/**
 * 设置 / 调整报名费，挂在 edit-fee-content 预制体根节点，节点都在编辑器里拖。
 * 金额全程用字符串，不转成数字，避免丢精度。
 *
 *   PopupDialogManager.show({
 *       title: '调整报名费',
 *       contentPrefabPath: 'prefab-resource/pvp-challenge/formation/edit-fee-content',
 *       fill: node => node.getComponent(EditFeeContent)!.setData({ coins: [coin], current: '10', feeRate: 5, onConfirm: fee => 调接口(fee) }),
 *   });
 */
@ccclass('EditFeeContent')
export class EditFeeContent extends Component {

    @property({ type: Label, tooltip: '当前报名费，拖 title/Label' })
    currentLabel: Label | null = null;

    @property({ type: PvpFeeOption, tooltip: '档位模板，拖 fee-select/select-item（要先挂 PvpFeeOption），只放一个，其余由脚本复制' })
    optionItem: PvpFeeOption | null = null;

    @property({ type: PvpFeeOption, tooltip: '可选：币种模板，用法和档位模板一样。不拖时由脚本在档位上面生成一行' })
    coinItem: PvpFeeOption | null = null;

    @property({ type: EditBox, tooltip: '自定义报名费，拖 custom/right/EditBox' })
    feeInput: EditBox | null = null;

    @property({ type: Label, tooltip: '输入框右边的币种，拖 custom/right/symbol' })
    symbolLabel: Label | null = null;

    @property({ type: Label, tooltip: '胜方到手的数量，拖 fee-detail 里右边的文字' })
    winLabel: Label | null = null;

    @property({ type: Label, tooltip: '平台服务费的数量，拖 fee-detail 里右边的文字' })
    serviceLabel: Label | null = null;

    @property({ type: Button, tooltip: '确认按钮，拖 btn/confirm-btn' })
    confirmBtn: Button | null = null;

    @property({ type: Label, tooltip: '确认按钮文字，拖 btn/confirm-btn/Label' })
    confirmLabel: Label | null = null;

    private _opts: EditFeeOptions | null = null;
    private _coin: PvpTradeType | null = null;
    private _feeItems: PvpFeeOption[] = [];
    private _coinItems: PvpFeeOption[] = [];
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

    /** 可在节点加入场景前调用，只调用一次 */
    setData(opts: EditFeeOptions) {
        this._opts = opts;
        this.createItems(opts.coins);
        this.selectCoin(opts.coins[0]);
    }

    private get symbol(): string {
        return this._coin?.symbol ?? '';
    }

    /** 这个币种的快捷金额 */
    private get options(): string[] {
        return (this._coin?.feeOptions ?? []).map(String);
    }

    /** 输入框里的报名费；没填或格式不对时为 null */
    private get fee(): string | null {
        return this._coin ? normalizeAmount(this.feeInput?.string ?? '', this._coin.decimals) : null;
    }

    private toRaw(amount: string): string {
        return parseUnits(amount, this._coin!.decimals);
    }

    private compare(a: string, b: string): number {
        return compareUint(this.toRaw(a), this.toRaw(b));
    }

    // ================= 选项 =================

    private createItems(coins: PvpTradeType[]) {
        const template = this.optionItem;
        if (!template) return;
        // 每个币种的快捷金额数量不同，按最多的创建，切换币种时只改显隐
        const feeCount = Math.max(1, ...coins.map(c => c.feeOptions?.length ?? 0));
        // 币种行要用还没改动过的模板复制，所以先建
        if (coins.length > 1) {
            this.coinItem ??= this.createCoinRow(template);
            this._coinItems = this.cloneItems(this.coinItem, coins.length, i => this.selectCoin(coins[i]));
            this._coinItems.forEach((item, i) => item.init(coins[i].symbol, ''));
        } else if (this.coinItem) {
            this.coinItem.node.active = false;
        }
        this._feeItems = this.cloneItems(template, feeCount, i => this.setFee(this.options[i]));
    }

    /**
     * 【脚本生成的 UI】选币种的一行，预制体里还没有，所以复制「报名费档位」的样式放在它上面。
     * 以后要换成编辑器里做的节点：在 edit-fee-content 里加一行（带 Layout），放一个挂了 PvpFeeOption 的模板，
     * 拖到属性检查器的 coinItem，这个方法就不会再执行。
     */
    private createCoinRow(template: PvpFeeOption): PvpFeeOption {
        const feeRow = template.node.parent!;
        const size = feeRow.getComponent(UITransform)!;
        const row = new Node('coin-select');
        row.layer = feeRow.layer;
        row.addComponent(UITransform).setContentSize(size.width, size.height);
        const layout = row.addComponent(Layout);
        layout.type = Layout.Type.HORIZONTAL;
        layout.spacingX = ITEM_GAP;
        const item = instantiate(template.node);
        row.addChild(item);
        feeRow.parent!.insertChild(row, feeRow.getSiblingIndex());
        this.growHeight(size.height + (feeRow.parent!.getComponent(Layout)?.spacingY ?? 0));
        return item.getComponent(PvpFeeOption)!;
    }

    /** 把模板复制到 count 个；超过一行时改成网格并加高 */
    private cloneItems(template: PvpFeeOption, count: number, onClick: (index: number) => void): PvpFeeOption[] {
        const row = template.node.parent!;
        // 先全部复制再绑定事件，避免把第一个的点击事件带过去
        const items = Array.from({ length: count }, (_, i) => i === 0 ? template : instantiate(template.node).getComponent(PvpFeeOption)!);
        items.forEach((item, i) => {
            if (i > 0) row.addChild(item.node);
            if (!item.getComponent(Button)) item.addComponent(Button);
            item.node.on(Button.EventType.CLICK, () => { if (!this._busy) onClick(i); }, this);
        });
        const lines = Math.ceil(count / COLUMNS);
        const layout = row.getComponent(Layout);
        if (lines > 1 && layout) {
            layout.type = Layout.Type.GRID;
            layout.startAxis = Layout.AxisDirection.HORIZONTAL;
            layout.verticalDirection = Layout.VerticalDirection.TOP_TO_BOTTOM;
            layout.spacingY = ITEM_GAP;
            const extra = (lines - 1) * (template.getComponent(UITransform)!.height + ITEM_GAP);
            row.getComponent(UITransform)!.height += extra;
            this.growHeight(extra);
        }
        layout?.updateLayout();
        return items;
    }

    /** 根节点高度是固定的，多出来的行要手动加高，弹窗才能完整显示 */
    private growHeight(extra: number) {
        this.getComponent(UITransform)!.height += extra;
        this.getComponent(Layout)?.updateLayout();
    }

    // ================= 币种和金额 =================

    private selectCoin(coin: PvpTradeType) {
        const opts = this._opts!;
        this._coin = coin;
        const { options, symbol } = this;
        this._coinItems.forEach((item, i) => item.setSelected(opts.coins[i] === coin));
        this._feeItems.forEach((item, i) => {
            item.node.active = i < options.length;
            if (i < options.length) item.init(options[i], symbol);
        });
        if (this.feeInput) this.feeInput.enabled = coin.allowCustomFee === true;
        setText(this.symbolLabel, symbol);
        setText(this.currentLabel, opts.current !== undefined ? `当前 ${fmtAmount(opts.current)} ${symbol}`
            : opts.coins.length > 1 ? '选择币种和报名费' : '选择报名费');
        // 新发布默认选第一个快捷金额，没有就用下限
        this.setFee(opts.current ?? options[0] ?? coin.minEntryFee ?? '');
    }

    private setFee(fee: string) {
        if (this.feeInput) this.feeInput.string = (this._coin && normalizeAmount(fee, this._coin.decimals)) ?? '';
        this.refresh();
    }

    private onInputChanged(box: EditBox) {
        if (!this._coin) return;
        // 只留数字和一个小数点，小数位数不超过币种精度
        const [whole, ...rest] = box.string.replace(/[^\d.]/g, '').split('.');
        const { decimals } = this._coin;
        const text = rest.length && decimals > 0 ? `${whole}.${rest.join('').slice(0, decimals)}` : whole;
        if (text !== box.string) box.string = text;
        this.refresh();
    }

    private onInputEnded(box: EditBox) {
        const { fee } = this;
        if (fee !== null) box.string = fee;   // 去掉 "010"、"5." 这类多余的字符
        this.refresh();
    }

    private refresh() {
        if (!this._coin) return;
        const { fee, symbol, options } = this;
        this._feeItems.forEach((item, i) => {
            if (i < options.length) item.setSelected(fee !== null && this.compare(options[i], fee) === 0);
        });
        const valid = fee !== null && this.compare(fee, '0') > 0;
        let win = '--', service = '--';
        if (valid) {
            const { decimals } = this._coin;
            const total = multiplyUint(this.toRaw(fee!), '2');
            // 除以 100 向下取整，和合约一致
            const cut = multiplyUint(total, String(this._opts!.feeRate)).slice(0, -2) || '0';
            win = `${fmtAmount(formatUnits(subtractUint(total, cut), decimals))} ${symbol}`;
            service = `-${fmtAmount(formatUnits(cut, decimals))} ${symbol}`;
        }
        setText(this.winLabel, win);
        setText(this.serviceLabel, service);
        setText(this.confirmLabel, this.confirmText(valid ? fee : null));
    }

    private confirmText(fee: string | null): string {
        const current = this._opts!.current;
        if (current === undefined) return fee === null ? '确认发布' : `确认发布·缴纳${fmtAmount(fee)} ${this.symbol}`;
        const diff = fee === null ? 0 : this.compare(fee, current);
        if (!diff) return '确认调整';
        const [more, less] = diff > 0 ? [fee!, current] : [current, fee!];
        const amount = formatUnits(subtractUint(this.toRaw(more), this.toRaw(less)), this._coin!.decimals);
        return `确认调整·${diff > 0 ? '补缴' : '退还'}${fmtAmount(amount)} ${this.symbol}`;
    }

    // ================= 确认 =================

    /** 报名费不能用时返回原因 */
    private errorOf(fee: string | null, coin: PvpTradeType): string {
        if (fee === null || this.compare(fee, '0') === 0) return '请输入报名费';
        const { minEntryFee: min, maxEntryFee: max } = coin;
        if (min && this.compare(fee, min) < 0) return `报名费不能低于 ${min} ${coin.symbol}`;
        if (max && this.compare(fee, max) > 0) return `报名费不能高于 ${max} ${coin.symbol}`;
        if (coin.allowCustomFee !== true && !this.options.some(o => this.compare(o, fee) === 0)) return '请选择上面的报名费';
        const current = this._opts!.current;
        return current !== undefined && this.compare(fee, current) === 0 ? '报名费没有变化' : '';
    }

    private async onConfirm() {
        const { _opts: opts, _coin: coin, fee } = this;
        if (!opts || !coin || this._busy) return;
        const error = this.errorOf(fee, coin);
        if (error) return ToastManager.show(error);

        this.setBusy(true);
        try {
            await opts.onConfirm(fee!, coin);
        } catch (e) {
            console.error('[EditFeeContent] 设置报名费失败', e);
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
