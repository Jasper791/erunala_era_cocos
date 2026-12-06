// 时间


/**
 * 时间格式化工具
 * @param time 时间戳（秒/毫秒）、日期字符串或 Date 对象
 * @param now 当前时间，默认 Date.now()
 */
// 刚刚 ,5分钟前,2小时前,1天前,7天前
export function formatRelativeTime(
    time: string | number | Date,
    now: number = Date.now()
): string {
    if (!time) return '';

    let timestamp: number;

    if (time instanceof Date) {
        timestamp = time.getTime();
    } else if (typeof time === 'number') {
        // 自动识别秒级和毫秒级时间戳
        timestamp = time < 1e12 ? time * 1000 : time;
    } else {
        // 兼容数字形式的时间戳字符串
        const numericTime = Number(time);
        timestamp = /^\d+$/.test(time)
            ? (numericTime < 1e12 ? numericTime * 1000 : numericTime)
            : new Date(time).getTime();
    }

    if (!Number.isFinite(timestamp)) return '';

    const diff = now - timestamp;
    const absDiff = Math.abs(diff);
    const isFuture = diff < 0;

    const units = [
        { value: 60 * 1000, label: '分钟' },
        { value: 60 * 60 * 1000, label: '小时' },
        { value: 24 * 60 * 60 * 1000, label: '天' },
        { value: 30 * 24 * 60 * 60 * 1000, label: '个月' },
        { value: 365 * 24 * 60 * 60 * 1000, label: '年' },
    ];

    if (absDiff < 60 * 1000) {
        return isFuture ? '即将' : '刚刚';
    }

    // 超过一年显示具体日期
    if (absDiff >= units[4].value) {
        return new Date(timestamp).toLocaleDateString('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        });
    }

    for (let i = units.length - 1; i >= 0; i--) {
        const unit = units[i];

        if (absDiff >= unit.value) {
            const count = Math.floor(absDiff / unit.value);
            return isFuture
                ? `${count}${unit.label}后`
                : `${count}${unit.label}前`;
        }
    }

    return '';
}
