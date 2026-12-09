import type { MiningPet } from './components/MiningItem';

/**
 * 挖矿 Mock 服务
 * - 模拟网络延迟
 * - 数据保存在内存中，切换标签/刷新列表时状态保持一致
 * - 接入真实后端时，只需把 MiningMock 的方法替换成网络请求即可
 */

interface Template {
    name: string;
    type: 'pet' | 'equip';
    level: number;
    reward: string;
}

const TEMPLATES: Template[] = [
    { name: '喷火龙', type: 'pet', level: 60, reward: '100ERA、100ERG' },
    { name: '妙蛙花', type: 'pet', level: 60, reward: '100ERA' },
    { name: '妙蛙种子', type: 'pet', level: 1, reward: '50ERA' },
    { name: '小火龙', type: 'pet', level: 12, reward: '30ERA' },
    { name: '杰尼龟', type: 'pet', level: 25, reward: '60ERA' },
    { name: '皮卡丘', type: 'pet', level: 40, reward: '80ERA、20ERG' },
    { name: '铁剑', type: 'equip', level: 3, reward: '10ERA' },
    { name: '白银盾', type: 'equip', level: 8, reward: '20ERA' },
    { name: '黄金头盔', type: 'equip', level: 15, reward: '45ERA、10ERG' },
];

export class MiningMock {
    private static _pets: MiningPet[] | null = null;
    private static _nextId = 1;

    /** 模拟网络延迟(ms)，设为 0 则同步返回 */
    static latency = 300;

    // ================= 数据生成 =================

    /**
     * 重置并生成数据
     * @param total 总数量（选择挖矿页的网格需要足够多，才能测试滚动）
     * @param miningCount 其中处于挖矿中的数量
     */
    static reset(total = 24, miningCount = 6): void {
        const now = Date.now();
        this._nextId = 1;
        this._pets = [];

        for (let i = 0; i < total; i++) {
            const t = TEMPLATES[i % TEMPLATES.length];
            const mining = i < miningCount;
            this._pets.push({
                id: this._nextId++,
                name: t.name,
                level: t.level,
                type: t.type,
                isMining: mining,
                // 挖矿中的，开始时间错开：20分钟 ~ 2天不等
                startTime: mining ? now - (20 + i * 137) * 60 * 1000 : 0,
                reward: t.reward,
            });
        }
    }

    /** 生成空数据，用来测试「暂无挖矿」空状态 */
    static resetEmpty(total = 12): void {
        this.reset(total, 0);
    }

    private static ensure(): MiningPet[] {
        if (!this._pets) this.reset();
        return this._pets!;
    }

    private static delay<T>(value: T): Promise<T> {
        if (this.latency <= 0) return Promise.resolve(value);
        return new Promise(resolve => setTimeout(() => resolve(value), this.latency));
    }

    private static clone(list: MiningPet[]): MiningPet[] {
        return list.map(p => ({ ...p }));
    }

    // ================= 模拟接口 =================

    /** 获取全部精灵/装备（含挖矿状态） */
    static fetchPets(): Promise<MiningPet[]> {
        return this.delay(this.clone(this.ensure()));
    }

    /** 开始挖矿（批量） */
    static startMining(ids: number[]): Promise<{ ok: boolean; msg: string }> {
        const pets = this.ensure();
        const now = Date.now();
        let count = 0;
        for (const p of pets) {
            if (ids.includes(p.id) && !p.isMining) {
                p.isMining = true;
                p.startTime = now;
                count++;
            }
        }
        return this.delay({ ok: count > 0, msg: count > 0 ? `已开始挖矿 ${count} 个` : '没有可挖矿的目标' });
    }

    /** 停止挖矿（单个） */
    static stopMining(id: number): Promise<{ ok: boolean; msg: string }> {
        const p = this.ensure().find(x => x.id === id);
        if (!p || !p.isMining) return this.delay({ ok: false, msg: '该目标未在挖矿' });
        p.isMining = false;
        p.startTime = 0;
        return this.delay({ ok: true, msg: '已停止挖矿' });
    }

    /** 收获（单个），收获后重新计时 */
    static harvest(id: number): Promise<{ ok: boolean; msg: string; reward: string }> {
        const p = this.ensure().find(x => x.id === id);
        if (!p || !p.isMining) return this.delay({ ok: false, msg: '该目标未在挖矿', reward: '' });
        p.startTime = Date.now();
        return this.delay({ ok: true, msg: '收获成功', reward: p.reward });
    }

    /** 一键收获 */
    static harvestAll(): Promise<{ ok: boolean; msg: string; count: number }> {
        const mining = this.ensure().filter(p => p.isMining);
        if (mining.length === 0) return this.delay({ ok: false, msg: '暂无可收获的挖矿', count: 0 });
        const now = Date.now();
        mining.forEach(p => (p.startTime = now));
        return this.delay({ ok: true, msg: '一键收获成功', count: mining.length });
    }
}
