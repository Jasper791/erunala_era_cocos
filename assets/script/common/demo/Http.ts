/**
 * 简单的 GET 请求封装（XMLHttpRequest，Web / 原生通用）
 * 微信等小游戏平台需改用 wx.request 并配置合法域名
 */
export class Http {
    static get<T = any>(url: string, timeout = 10000): Promise<T> {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', url, true);
            xhr.timeout = timeout;
            // xhr.setRequestHeader('Authorization', 'Bearer xxx');
            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try { resolve(JSON.parse(xhr.responseText)); }
                    catch (e) { reject(e); }
                } else {
                    reject(new Error(`HTTP ${xhr.status}`));
                }
            };
            xhr.onerror = () => reject(new Error('network error'));
            xhr.ontimeout = () => reject(new Error('timeout'));
            xhr.send();
        });
    }
}
