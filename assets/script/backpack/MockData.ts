/**
 * 背包模拟数据（Cocos Creator 3.8.4）
 * 后端接口完成后，只需把 fetchProps / fetchEquipments 内部换成真实请求即可，
 * BackpackView 不用改。
 */

/** 背包分类 */
export enum BackpackTab {
    Prop = 0,       // 道具
    Equipment = 1,  // 装备
}

/** 道具数据 */
export interface PropVO {
    id: number;
    name: string;
    quality: number;     // 品质 1~5，决定背景图
    count: number;       // 数量
    iconPath: string;    // resources 下的图片路径，如 'icons/prop/prop_1/spriteFrame'
}

/** 装备数据 */
export interface EquipmentVO {
    id: number;
    name: string;
    level: number;       // 装备等级，决定背景图
    stars: number;       // 星级 0~5
    iconPath: string;    // resources 下的图片路径
}

/** 简单的可复现随机数（固定种子，每次打开数据一致，方便调试） */
function createRandom(seed: number) {
    let s = seed;
    return () => {
        s = (s * 9301 + 49297) % 233280;
        return s / 233280;
    };
}

const PROP_NAMES = ['经验糖果', '进化石', '精灵球', '回复药', '能量方块', '神秘钥匙', '金币袋', '体力饮料'];
const EQUIP_NAMES = ['铁剑', '皮甲', '护腕', '战靴', '项链', '戒指', '头盔', '披风'];

export class MockData {
    /** 是否模拟空数据（测试"暂无道具"界面时设为 true） */
    static forceEmpty = false;

    /** 模拟网络延迟（毫秒），设为 0 则立即返回 */
    static delay = 200;

    /** 生成道具列表 */
    static genProps(total = 24): PropVO[] {
        const rnd = createRandom(2024);
        const list: PropVO[] = [];
        for (let i = 0; i < total; i++) {
            const nameIdx = i % PROP_NAMES.length;
            list.push({
                id: 1000 + i,
                name: PROP_NAMES[nameIdx],
                quality: 1 + Math.floor(rnd() * 5),
                count: 1 + Math.floor(rnd() * 99),
                // 没有对应图片时 BackpackView 会保留预制体默认图，不会报错
                iconPath: `icons/prop/prop_${nameIdx + 1}/spriteFrame`,
            });
        }
        return list;
    }

    /** 生成装备列表 */
    static genEquipments(total = 16): EquipmentVO[] {
        const rnd = createRandom(8848);
        const list: EquipmentVO[] = [];
        for (let i = 0; i < total; i++) {
            const nameIdx = i % EQUIP_NAMES.length;
            list.push({
                id: 2000 + i,
                name: EQUIP_NAMES[nameIdx],
                level: 1 + Math.floor(rnd() * 5),
                stars: Math.floor(rnd() * 6),
                iconPath: `icons/equipment/equip_${nameIdx + 1}/spriteFrame`,
            });
        }
        return list;
    }

    /** 获取道具（模拟异步请求） */
    static fetchProps(): Promise<PropVO[]> {
        return this.wait(this.forceEmpty ? [] : this.genProps());
    }

    /** 获取装备（模拟异步请求） */
    static fetchEquipments(): Promise<EquipmentVO[]> {
        return this.wait(this.forceEmpty ? [] : this.genEquipments());
    }

    private static wait<T>(data: T): Promise<T> {
        return new Promise(resolve => setTimeout(() => resolve(data), this.delay));
    }
}
