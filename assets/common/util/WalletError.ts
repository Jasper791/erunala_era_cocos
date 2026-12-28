/** 玩家在钱包里点了取消时的标准错误码（EIP-1193） */
export const WALLET_REJECTED_CODE = 4001;

/** 玩家在钱包里取消时，所有页面统一显示的提示 */
export const WALLET_REJECTED_TEXT = "用户取消操作";

/** 各家钱包的取消文案不统一：user rejected / user denied / user canceled / cancelled by user … */
const REJECTED_PATTERNS = [
  /\buser\s+(has\s+|have\s+)?(rejected|denied|declined|disapproved|cancell?ed|cancel|refused)\b/i,
  /\b(rejected|denied|declined|cancell?ed|refused)\s+by\s+(the\s+)?user\b/i,
  /\baction_rejected\b/i,
  /^\s*(error:\s*)?cancell?ed\s*$/i,
  /用户(已)?(取消|拒绝)/,
];

/** 是否为玩家在钱包里主动取消（连接、授权、签名、发交易都适用） */
export function isWalletRejected(err: any): boolean {
  // 部分钱包会把真正的错误包在里层
  const errors = [err, err?.data, err?.data?.originalError, err?.originalError, err?.cause, err?.error, err?.innerError];
  return errors.some(item => {
    if (!item) return false;
    if (Number(item.code) === WALLET_REJECTED_CODE || item.code === "ACTION_REJECTED") return true;
    const message = typeof item === "string" ? item : String(item.message ?? "");
    // 合约 revert 的原因里也可能带这些词，不能当成玩家取消
    return !/revert/i.test(message) && REJECTED_PATTERNS.some(pattern => pattern.test(message));
  });
}
