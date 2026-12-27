import type { SpriteFrame } from 'cc';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import type { ElveItem } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import type { EquipmentItem } from '../../resources/prefab-resource/equipment/EquipmentItem';
import type { PropItem } from '../../resources/prefab-resource/prop/PropItem';
import { compareUint } from '../common/utils/number';

/** 盲盒类型，值就是合约的 prizeType */
export enum BlindBoxType {
    EQUIP = 2,  // 装备
    PROP = 3,   // 道具
    SPIRIT = 1, // 精灵
    HERO = 4,   // 英雄
}

/** 抽取次数；单次上限由合约的 openBatchMax 决定，不能写死 */
export type DrawCount = number;

/** 直接取各 item 脚本 setData 的参数类型 */
export type EquipItemData = Parameters<EquipmentItem['setData']>[0];
export type PropItemData = Parameters<PropItem['setData']>[0];
export type SpiritItemData = Parameters<ElveItem['setData']>[0];

/** 一个奖励卡片 */
export interface BlindBoxRewardView {
    /** null 表示没有对应的卡片预制体，只显示名称 */
    type: BlindBoxType | null;
    name: string;
    /** 装备 / 道具图标；精灵图标在 data 里 */
    icon?: SpriteFrame;
    data: EquipItemData | PropItemData | SpiritItemData | null;

    // ---------- 以下用于点击卡片查看详情 ----------
    /** 精灵：详情页需要的精灵数据 */
    elves?: ElvesCreateData;
    /** 装备 / 道具：资产编号，用来查 15-2 详情 */
    assetId?: string;
    /** 装备：级别（rarityTier 1~5） */
    rarity?: number | null;
    /** 道具：本次开出的数量 */
    count?: number;
}

/** 一次抽取的结果 */
export interface BlindBoxResult {
    items: BlindBoxRewardView[];
    /** 开盒后剩余的盲盒数量 */
    own: string;
}

/** 消耗数量文字：够用为绿色，不够为红色 */
export function costText(own: string, count: number): string {
    return `<color=${compareUint(own, String(count)) >= 0 ? '#00ff00' : '#ff5050'}>${own}</color>/${count}`;
}
