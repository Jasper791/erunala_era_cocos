import type { BlindBoxItemData, BlindBoxResult, BlindBoxType, DrawCount } from './BlindBoxPopup';

/** 各类型剩余次数，key 为 BlindBoxType */
export type BlindBoxOwnMap = Partial<Record<BlindBoxType, number>>;

// ===== 以下全部是假数据，接真实接口时整体替换 =====

/** 剩余次数：1 装备，2 道具，3 精灵（精灵给 0，用来测试次数不足） */
const mockOwn: Record<number, number> = { 1: 50, 2: 15, 3: 0 };

/**
 * 每种类型的奖励池。
 * 注意：字段名是猜的，请按各 item 脚本 setData 的参数修改
 */
const mockPool: Record<number, object[]> = {
    1: [
        { id: 101, name: '新手剑', quality: 1, level: 1, num: 1 },
        { id: 102, name: '精钢盾', quality: 2, level: 1, num: 1 },
        { id: 103, name: '龙鳞甲', quality: 4, level: 1, num: 1 },
    ],
    2: [
        { id: 201, name: '金币', quality: 1, num: 100 },
        { id: 202, name: '体力药水', quality: 2, num: 5 },
        { id: 203, name: '强化石', quality: 3, num: 2 },
    ],
    3: [
        { id: 301, name: '火精灵', quality: 2, level: 1, num: 1 },
        { id: 302, name: '水精灵', quality: 3, level: 1, num: 1 },
        { id: 303, name: '光精灵', quality: 4, level: 1, num: 1 },
    ],
};

/** 模拟网络延迟 */
const delay = (ms = 300) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** 获取剩余次数 */
export async function fetchBlindBoxOwn(): Promise<BlindBoxOwnMap> {
    await delay();
    return { ...mockOwn };
}

/** 抽取，返回奖励列表和抽取后的剩余次数；次数不足返回 null */
export async function drawBlindBox(type: BlindBoxType, count: DrawCount): Promise<BlindBoxResult | null> {
    await delay();
    if (mockOwn[type] < count) return null;
    mockOwn[type] -= count;

    const pool = mockPool[type];
    const items: BlindBoxItemData[] = [];
    for (let i = 0; i < count; i++) {
        const data = pool[Math.floor(Math.random() * pool.length)];
        items.push({ ...data } as unknown as BlindBoxItemData);
    }
    return { items, own: mockOwn[type] };
}
