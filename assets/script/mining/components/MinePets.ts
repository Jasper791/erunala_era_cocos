import type { MiningBagElves, MiningCoolingElves, MiningPosition } from '../../../serviceNet/MiningServiceNet';
import { elvesResourceId } from './MiningItem';
import type { SelectMinePet } from './SelectMineItem';

// 接口数据 -> select-mine-item 列表数据, 旧挖矿页和选择弹窗共用

function basePet(e: { tokenId: string; name?: string | null; image?: string | null; rarityTier?: number | null }): SelectMinePet {
    return {
        id: e.tokenId,
        name: e.name || `精灵 #${e.tokenId}`,
        level: e.rarityTier ?? undefined,
        type: 'pet',
        imageUrl: e.image || undefined,
        resourceId: elvesResourceId(e.tokenId),
        isMining: false,
        startTime: 0,
    };
}

/** 预期收益原样显示, 不做换算 / 截断; 缺失时返回 undefined (显示 "--") */
function hourlyReward(v: string | number | null | undefined): string | undefined {
    return v === null || v === undefined || v === '' ? undefined : String(v);
}

/** 10-4 空闲中 */
export function idlePet(e: MiningBagElves): SelectMinePet {
    return {
        ...basePet(e),
        canStake: e.canStake,
        reason: e.reason,
        profit: hourlyReward(e.expectedHourlyReward),
    };
}

/** 10-5 挖矿中 */
export function miningPet(e: MiningPosition): SelectMinePet {
    return {
        ...basePet(e),
        isMining: true,
        startTime: Number(e.startTime) * 1000,   // 接口是 Unix 秒
        power: e.power,
        profit: hourlyReward(e.expectedHourlyReward),
    };
}

/** 10-13 冷却中; 用剩余秒数换算成本机时间, 手机时钟不准时倒计时也正确 */
export function coolingPet(e: MiningCoolingElves): SelectMinePet {
    return { ...basePet(e), coolEndAt: Date.now() + e.remainingSeconds * 1000 };
}
