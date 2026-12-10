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

/** 装备属性（与 EquipmentDetail 的 EquipmentAttr 结构一致） */
export interface EquipmentAttrVO {
    name: string;            // 如 "攻击"
    value: string | number;  // 如 "+43" 或 "+3%"
}

/** 装备数据 */
export interface EquipmentVO {
    id: number;
    name: string;
    type: string;            // 装备类型，如 "手套"
    desc: string;            // 装备描述
    level: number;           // 装备等级，决定背景图
    stars: number;           // 星级 0~5
    iconPath: string;        // resources 下的图片路径
    attrs: EquipmentAttrVO[];// 基础属性
    equipped: boolean;       // 是否已穿戴（已穿戴才可修复）
    durability: number;      // 当前耐久
    maxDurability: number;   // 最大耐久（当前 < 最大 时详情页用红色凸显）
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
/** 与 EQUIP_NAMES 一一对应的装备类型 */
const EQUIP_TYPES = ['武器', '衣服', '手套', '鞋子', '项链', '戒指', '头盔', '披风'];
const EQUIP_DESC = '这是一段物品的详细描述文案，建议最多显示两行文字，超出部分用省略号表示。';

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
            const level = 1 + Math.floor(rnd() * 5);
            const stars = Math.floor(rnd() * 6);

            // 耐久：最大耐久随等级提升；约 1/3 满耐久，其余有不同程度损耗
            const maxDurability = 100 + (level - 1) * 20;
            const damaged = rnd() > 0.33;
            const durability = damaged
                ? Math.max(1, Math.floor(maxDurability * (0.2 + rnd() * 0.75)))
                : maxDurability;

            // 约 1/4 已穿戴；固定让前 3 件穿戴，保证调试时一定能看到"修复"按钮
            const equipped = i < 3 || rnd() < 0.25;

            list.push({
                id: 2000 + i,
                name: EQUIP_NAMES[nameIdx],
                type: EQUIP_TYPES[nameIdx],
                desc: EQUIP_DESC,
                level,
                stars,
                iconPath: `icons/equipment/equip_${nameIdx + 1}/spriteFrame`,
                attrs: [
                    { name: '攻击', value: `+${20 + level * 8 + Math.floor(rnd() * 10)}` },
                    { name: '暴击', value: `+${1 + Math.floor(rnd() * 5)}%` },
                ],
                equipped,
                durability,
                maxDurability,
            });
        }
        // 保证第 1 件是"已穿戴 + 有损耗"，方便直接验证红色耐久 + 修复按钮
        if (list.length > 0) {
            list[0].equipped = true;
            list[0].durability = Math.floor(list[0].maxDurability * 0.8);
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

    /** 模拟修复：耐久恢复到最大值（接口完成后换成真实请求） */
    static repairEquipment(vo: EquipmentVO): Promise<EquipmentVO> {
        vo.durability = vo.maxDurability;
        return this.wait(vo);
    }

    private static wait<T>(data: T): Promise<T> {
        return new Promise(resolve => setTimeout(() => resolve(data), this.delay));
    }
}
