import { _decorator, Component, EditBox, Node, Button, EventHandler } from 'cc';
const { ccclass, property } = _decorator;

/**
 * 数字输入框(加减按钮 + EditBox)
 * 适用于 Cocos Creator 3.8.4
 *
 * 最大/最小按钮由外部脚本处理,点击时调用 setMax() / setMin() 即可。
 */
@ccclass('NumberInput')
export class NumberInput extends Component {
    @property({ type: EditBox, tooltip: '输入框' })
    editBox: EditBox | null = null;

    @property({ type: Node, tooltip: '加号按钮节点' })
    plusButton: Node | null = null;

    @property({ type: Node, tooltip: '减号按钮节点' })
    minusButton: Node | null = null;

    @property({ tooltip: '最小值' })
    minValue = 0;

    @property({ tooltip: '最大值' })
    maxValue = 99;

    @property({ tooltip: '每次点击加减的步长' })
    step = 1;

    @property({ tooltip: '初始值' })
    defaultValue = 0;

    @property({ tooltip: '是否只允许整数' })
    integerOnly = true;

    @property({ type: [EventHandler], tooltip: '数值变化回调(参数:当前值)' })
    changeEvents: EventHandler[] = [];

    private _value = 0;
    /** 是否已经被外部或 start 设置过值，避免 start 覆盖外部先设置的值 */
    private _inited = false;

    get value(): number {
        return this._value;
    }

    set value(v: number) {
        this.setValue(v);
    }

    onLoad() {
        this.plusButton?.on(Node.EventType.TOUCH_END, this.onPlus, this);
        this.minusButton?.on(Node.EventType.TOUCH_END, this.onMinus, this);
        this.editBox?.node.on(EditBox.EventType.EDITING_DID_ENDED, this.onEditEnd, this);
        this.editBox?.node.on(EditBox.EventType.EDITING_RETURN, this.onEditEnd, this);
    }

    start() {
        if (!this._inited) {
            this.setValue(this.defaultValue, false);
        }
    }

    onDestroy() {
        if (this.plusButton && this.plusButton.isValid) this.plusButton?.off(Node.EventType.TOUCH_END, this.onPlus, this);
        if (this.minusButton && this.minusButton.isValid) this.minusButton?.off(Node.EventType.TOUCH_END, this.onMinus, this);
        if (this.editBox && this.editBox.node && this.editBox.node.isValid) {
            this.editBox?.node?.off(EditBox.EventType.EDITING_DID_ENDED, this.onEditEnd, this);
            this.editBox?.node?.off(EditBox.EventType.EDITING_RETURN, this.onEditEnd, this);
        }

    }

    /** 设为最大值(由外部脚本调用) */
    setMax() {
        this.setValue(this.maxValue);
    }

    /** 设为最小值(由外部脚本调用) */
    setMin() {
        this.setValue(this.minValue);
    }

    /** 设置最大/最小值范围 */
    setRange(min: number, max: number) {
        if (min > max) [min, max] = [max, min];
        this.minValue = min;
        this.maxValue = max;
        this.setValue(this._value);
    }

    /** 提交输入框里尚未确认的内容，并返回当前值（读取数值前调用） */
    commitInput(): number {
        if (this.editBox) {
            const str = this.editBox.string;
            const num = this.integerOnly ? parseInt(str) : parseFloat(str);
            this.setValue(isNaN(num) ? this._value : num);
        }
        return this._value;
    }

    setValue(v: number, emit = true) {
        if (isNaN(v)) v = this.minValue;
        if (this.integerOnly) v = Math.round(v);
        v = Math.min(this.maxValue, Math.max(this.minValue, v));

        const changed = v !== this._value;
        this._value = v;
        this._inited = true;

        if (this.editBox) this.editBox.string = String(v);
        this.refreshButtons();

        if (emit && changed) {
            EventHandler.emitEvents(this.changeEvents, v);
            this.node.emit('value-changed', v);
        }
    }

    /** 已到边界时数值不变，发出 reach-limit 事件，由外部决定怎么提示 */
    private onPlus() {
        if (this._value >= this.maxValue) {
            this.node.emit('reach-limit', 'max');
            return;
        }
        this.setValue(this._value + this.step);
    }

    private onMinus() {
        if (this._value <= this.minValue) {
            this.node.emit('reach-limit', 'min');
            return;
        }
        this.setValue(this._value - this.step);
    }

    private onEditEnd() {
        this.commitInput();
    }

    /** 到达边界时禁用对应按钮(若按钮节点上有 Button 组件) */
    private refreshButtons() {
        const plusBtn = this.plusButton?.getComponent(Button);
        const minusBtn = this.minusButton?.getComponent(Button);
        if (plusBtn) plusBtn.interactable = this._value < this.maxValue;
        if (minusBtn) minusBtn.interactable = this._value > this.minValue;
    }
}
