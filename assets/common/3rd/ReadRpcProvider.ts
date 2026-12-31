/**
 * 给 web3 用的 provider：链上读取直接请求项目自己的节点，签名、发交易、切换网络等仍走钱包。
 * 这样玩家钱包里的网络没配好时，余额、质押等页面数据也能正常显示。
 */

/** 只读方法。eth_chainId 不在里面：发交易前要核对的是钱包当前的网络 */
const READ_METHODS = [
    'eth_call', 'eth_getBalance', 'eth_getCode', 'eth_getStorageAt', 'eth_getLogs', 'eth_blockNumber',
    'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getTransactionByHash', 'eth_getTransactionReceipt',
    'eth_estimateGas', 'eth_gasPrice', 'eth_feeHistory',
]

/** 单次请求超时。要小于各页面自己的查询超时（10 秒），才来得及换节点 */
const REQUEST_TIMEOUT = 4000
/** 节点连不上后，这段时间内先跳过它 */
const RETRY_AFTER = 60000

/** 节点连不上、超时或返回的不是 JSON-RPC 数据；合约拒绝执行不算，不能换节点重试 */
function nodeError(message: string): Error {
    const error: any = new Error(message)
    error.isNodeError = true
    return error
}

interface RpcRequest {
    method: string
    params?: any[]
}

export class ReadRpcProvider {
    private id = 0
    /** 节点 → 核对链 ID 的结果，防止配错节点读到别的链 */
    private verified = new Map<string, Promise<void>>()
    /** 节点 → 恢复使用的时间 */
    private blockedUntil = new Map<string, number>()
    private urls: string[]

    constructor(private wallet: any, urls: string[], private chainId: number) {
        this.urls = urls.filter((url, i) => /^https?:\/\//i.test(url) && urls.indexOf(url) === i)
    }

    async request(args: RpcRequest): Promise<any> {
        if (READ_METHODS.indexOf(args.method) < 0) return this.wallet.request(args)
        for (const url of this.urls) {
            if ((this.blockedUntil.get(url) ?? 0) > Date.now()) continue
            try {
                await this.verify(url)
                return await this.post(url, args)
            } catch (err: any) {
                if (!err?.isNodeError) throw err
                console.warn(`[ReadRpc] 节点不可用，稍后再试 ${url}:`, err.message)
                this.blockedUntil.set(url, Date.now() + RETRY_AFTER)
            }
        }
        return this.requestByWallet(args)
    }

    // web3 用它监听新区块和钱包断开
    on(event: string, listener: (...args: any[]) => void): this {
        this.wallet.on?.(event, listener)
        return this
    }

    removeListener(event: string, listener: (...args: any[]) => void): this {
        this.wallet.removeListener?.(event, listener)
        return this
    }

    /** 自己的节点都连不上时改用钱包，但钱包必须在正确的链上，否则会读到错误数据 */
    private async requestByWallet(args: RpcRequest): Promise<any> {
        if (Number(await this.wallet.request({ method: 'eth_chainId' })) !== this.chainId) {
            throw new Error(`链节点连接失败，请把钱包切换到要求的网络（Chain ID: ${this.chainId}）后重试`)
        }
        return this.wallet.request(args)
    }

    private verify(url: string): Promise<void> {
        let task = this.verified.get(url)
        if (!task) {
            task = this.post(url, { method: 'eth_chainId' }).then(id => {
                if (Number(id) !== this.chainId) throw nodeError(`链 ID 是 ${Number(id)}，应为 ${this.chainId}`)
            })
            this.verified.set(url, task)
            task.catch(() => this.verified.delete(url))   // 失败的不缓存，下次重新核对
        }
        return task
    }

    private async post(url: string, { method, params }: RpcRequest): Promise<any> {
        let body: any
        let timer: ReturnType<typeof setTimeout>
        try {
            const timeout = new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error('请求超时')), REQUEST_TIMEOUT)
            })
            const load = fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params: params ?? [] }),
            }).then(res => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`)
                return res.json()
            })
            body = await Promise.race([load, timeout])
        } catch (err: any) {
            throw nodeError(err?.message ?? String(err))
        } finally {
            clearTimeout(timer!)
        }
        if (body?.error) {
            const { message, code, data } = body.error
            if (code === -32005) throw nodeError(message || '节点限流')
            const error: any = new Error(message || `${method} 请求失败`)
            error.code = code
            error.data = data
            throw error
        }
        if (!body || !('result' in body)) throw nodeError('返回数据格式错误')
        return body.result
    }
}
