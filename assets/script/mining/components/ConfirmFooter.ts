import { _decorator, Component, Node, Label } from 'cc';
const { ccclass, property } = _decorator;

export interface ConfirmFooterData {
    hint?: string;          // 提示文字, 如「提示: 挖矿期间不可再次选取」
    confirmText?: string;   // 确认按钮文案
    cancelText?: string;    // 取消按钮文案
    onConfirm?: () => void;
    onCancel?: () => void;
}

/**
 * 通用「取消 / 确认」底部, 配合 ListPopup 的 footer 使用。
 * 预制体结构示例: hint(Label) + cancel-btn(Node, 子节点带 Label) + confirm-btn(Node, 子节点带 Label)
 */
@ccclass('ConfirmFooter')
export class ConfirmFooter extends Component {
    @property({ type: Node, tooltip: '确认按钮' })
    confirmBtn: Node = null!;

    @property({ type: Node, tooltip: '取消按钮' })
    cancelBtn: Node = null!;

    private _onConfirm: (() => void) | null = null;
    private _onCancel: (() => void) | null = null;

    onLoad() {
        this.confirmBtn?.on(Node.EventType.TOUCH_END, this.onConfirmClick, this);
        this.cancelBtn?.on(Node.EventType.TOUCH_END, this.onCancelClick, this);
    }


    setData(data: ConfirmFooterData) {
        this._onConfirm = data.onConfirm ?? null;
        this._onCancel = data.onCancel ?? null;
    }

    private onConfirmClick() {
        this._onConfirm?.();
    }

    private onCancelClick() {
        this._onCancel?.();
    }
}
