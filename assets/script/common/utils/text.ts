// 文本


/**
 * 字符串中间省略
 * @param value 原始字符串
 * @param start 保留前几位，默认 4
 * @param end 保留后几位，默认 4
 * @param separator 省略符号，默认 ...
 */
// abbreviateString('0xxxxxxxxxxxx7x7x', 6, 4);
// 0xxxxx...7x7x
export function abbreviateString(
  value: string | number | null | undefined,
  start = 4,
  end = 4,
  separator = '...'
): string {
  if (value === null || value === undefined) return '';

  const str = String(value);

  if (!str || start < 0 || end < 0) return str;

  // 长度不足时不进行省略
  if (str.length <= start + end) return str;

  return `${str.slice(0, start)}${separator}${str.slice(-end || undefined)}`;
}


/**
 * 文字截取
 * @param text 原始文本
 * @param maxLength 最大显示长度
 * @param suffix 超出后的后缀，默认 ...
 * @returns 截取后的文本
 */
export const esliceText = (
  text: string | null | undefined,
  maxLength: number,
  suffix = '...'
): string => {
  if (!text) return '';

  if (maxLength <= 0) return '';

  if (text.length <= maxLength) return text;

  return text.slice(0, maxLength) + suffix;
};

