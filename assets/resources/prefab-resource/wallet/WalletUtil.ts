import { Label, Sprite, SpriteFrame } from 'cc';

/** 钱包页各预制体共用的小工具 */

export function setText(label: Label | null | undefined, text: string) {
    if (label) label.string = text;
}

export function setFrame(sprite: Sprite | null | undefined, frame: SpriteFrame | null | undefined) {
    if (sprite && frame) sprite.spriteFrame = frame;
}

/** 检查编辑器里的属性是否都拖了，没拖的打印出来 */
export function checkBindings(owner: string, props: Record<string, unknown>) {
    const missing = Object.keys(props).filter(k => !props[k]);
    if (missing.length) console.warn(`[${owner}] 以下属性没有在编辑器里绑定: ${missing.join(', ')}`);
}

/** 千分位，截断不四舍五入：12389 -> "12,389.00" */
export function fmt(n: number, digits = 2): string {
    if (!isFinite(n)) return '--';
    const p = Math.pow(10, digits);
    const v = Math.floor(n * p + 1e-9) / p;
    const [i, d = ''] = v.toFixed(digits).split('.');
    const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return digits > 0 ? `${int}.${d}` : int;
}

/** 数值为空时显示 "--"（合约暂缺的字段用） */
export function numOrDash(n: number | null | undefined, digits = 2): string {
    return n == null ? '--' : fmt(n, digits);
}
