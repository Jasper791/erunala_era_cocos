// 十进制整数字符串运算：链上编号、金额会超过 Number 精度，统一用字符串处理

/** 是否为不带前导零的非负整数字符串 */
export function isUint(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value);
}

function trimZero(value: string): string {
  return value.replace(/^0+(?=\d)/, "");
}

/** a > b 返回 1，a < b 返回 -1，相等返回 0 */
export function compareUint(left: string, right: string): number {
  const a = trimZero(left);
  const b = trimZero(right);
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

export function addUint(left: string, right: string): string {
  let carry = 0;
  let result = "";
  for (let i = left.length - 1, j = right.length - 1; i >= 0 || j >= 0 || carry; i--, j--) {
    const sum = (i >= 0 ? Number(left[i]) : 0) + (j >= 0 ? Number(right[j]) : 0) + carry;
    result = String(sum % 10) + result;
    carry = Math.floor(sum / 10);
  }
  return trimZero(result);
}

/** left - right，要求 left >= right */
export function subtractUint(left: string, right: string): string {
  let borrow = 0;
  let result = "";
  for (let i = left.length - 1, j = right.length - 1; i >= 0; i--, j--) {
    const diff = Number(left[i]) - (j >= 0 ? Number(right[j]) : 0) - borrow;
    borrow = diff < 0 ? 1 : 0;
    result = String(diff + borrow * 10) + result;
  }
  return trimZero(result);
}

export function multiplyUint(left: string, right: string): string {
  const result = Array(left.length + right.length).fill(0) as number[];
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      const position = i + j + 1;
      const product = Number(left[i]) * Number(right[j]) + result[position];
      result[position] = product % 10;
      result[position - 1] += Math.floor(product / 10);
    }
  }
  return trimZero(result.join(""));
}

/** 最小单位 → 展示金额，例如 ("1500000000000000000", 18) → "1.5" */
export function formatUnits(raw: string | undefined, decimals: number): string {
  let digits = trimZero(raw ?? "");
  while (digits.length <= decimals) digits = "0" + digits;
  const split = digits.length - decimals;
  const fraction = digits.slice(split).replace(/0+$/, "");
  return fraction ? `${digits.slice(0, split)}.${fraction}` : digits.slice(0, split);
}

/** 显示用：小数最多保留 digits 位（直接截断，不进位） */
export function truncateAmount(amount: string, digits = 6): string {
  const [whole, fraction = ""] = amount.split(".");
  const cut = fraction.slice(0, digits).replace(/0+$/, "");
  return cut ? `${whole}.${cut}` : whole;
}

/** 整理玩家输入的金额：去掉多余的 0 和末尾的小数点；格式不对或超过 decimals 位小数时返回 null */
export function normalizeAmount(amount: string, decimals: number): string | null {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(amount.trim());
  if (!match) return null;
  const whole = trimZero(match[1]);
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  if (fraction.length > decimals) return null;
  return fraction ? `${whole}.${fraction}` : whole;
}

/** 展示金额 → 最小单位，例如 ("1.5", 18) → "1500000000000000000"；多出的小数直接截断 */
export function parseUnits(amount: string, decimals: number): string {
  const text = amount.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error("金额格式不正确");
  const [whole, fraction = ""] = text.split(".");
  return trimZero(whole + fraction.slice(0, decimals).padEnd(decimals, "0"));
}
