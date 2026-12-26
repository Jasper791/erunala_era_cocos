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

/**
 * 兑换价格、到账数量用：小数保留 min~max 位，截断不四舍五入，超过 min 位的末尾 0 去掉。
 * 传十进制字符串（formatUnits 的结果），不经过浮点数：
 *   "0.0196078431" -> "0.019607"   "12389.5" -> "12,389.5000"   "0.0000001" -> "<0.000001"
 */
export function fmtDecimal(amount: string, min = 4, max = 6): string {
    const [whole, fraction = ''] = amount.split('.');
    const cut = fraction.slice(0, max);
    if (/[1-9]/.test(amount) && !/[1-9]/.test(whole + cut)) return `<0.${'0'.repeat(max - 1)}1`;
    const kept = cut.replace(/0+$/, '').padEnd(min, '0');
    return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${kept}`;
}

/** 数值为空时显示 "--"（合约暂缺的字段用） */
export function numOrDash(n: number | null | undefined, digits = 2): string {
    return n == null ? '--' : fmt(n, digits);
}
