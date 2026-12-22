import { Button, Label, Sprite } from 'cc';

/** 设置弹窗底部按钮的可用状态, 不可用时置灰; text 不传则保留原文字 */
export function setFooterButton(button: Button | null, enabled: boolean, text?: string) {
    if (!button || !button.isValid) return;
    button.interactable = enabled;
    const sprite = button.getComponent(Sprite);
    if (sprite) sprite.grayscale = !enabled;
    const label = button.getComponentInChildren(Label);
    if (label && text !== undefined) label.string = text;
}
