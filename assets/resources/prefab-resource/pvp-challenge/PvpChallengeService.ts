import { elvesStarOf } from '../../../script/elves/ElvesView';
import PvpBattleServiceNet from '../../../serviceNet/PvpBattleServiceNet';
import type { PvpElves, PvpReplayUnit } from '../../../serviceNet/PvpBattleServiceNet';
import type { PveFighter } from '../../../serviceNet/PveStageServiceNet';
import { ElveAttr, ElveLevel } from '../elves/elves-item/ElveItem';
import type { PvpRecordItemData } from './challenge-record/PvpChallengeRecordItem';
import type { MyFormationItemData } from './formation/MyFormationItem';
import type { PagedData } from './PvpPagedList';
import type { PvpPoolItemData } from './pvp-pool/PvpChallengePoolItem';
import type { PvpElveData } from './PvpUtil';

const LEVELS = [ElveLevel.B, ElveLevel.A, ElveLevel.S, ElveLevel.S_PLUS, ElveLevel.SS];

/** 接口精灵 → 卡片数据；空字段不显示，不猜 */
function toCard(elf: PvpElves): PvpElveData {
    return {
        id: elf.elvesId,
        name: elf.name ?? '',
        // 文档要求品质只看 quality，不能用 rarityTier 代替；后台没配置时为空
        level: LEVELS.find(level => level === elf.quality?.trim().toUpperCase()) ?? null,
        attr: typeof elf.attr === 'number' && ElveAttr[elf.attr] !== undefined ? elf.attr : null,
        num: elf.lv ?? 1,
        star: elvesStarOf(elf.star),
        statusText: elf.career ?? '',
        images: [elf.elvesType ? `elves-resource/${elf.elvesType}/avatar/spriteFrame` : '', elf.image],
    };
}

/** 回放单位 → 战斗画面；从中线往外、从上往下排，第 3 列靠近中线 */
export function toFighters(units: PvpReplayUnit[]): PveFighter[] {
    return units.slice().sort((a, b) => b.col - a.col || a.row - b.row).map(unit => {
        // 英雄和精灵的编号会重合，不是精灵时不能按编号找精灵模型
        const isElves = unit.unitType === 2;
        return {
            uid: unit.uid,
            fighterId: isElves ? unit.unitId : '',
            templateId: isElves ? unit.templateId ?? '' : '',
            name: unit.name ?? '',
            lv: unit.lv ?? 1,
            star: unit.star ?? 0,
            hp: unit.hp,
            maxHp: unit.maxHp,
        };
    });
}

/**
 * PVP 挑战的数据接口。
 * 这里只负责查询并转换成界面数据；发布、挑战、调价、下架等钱包操作在 script/pvp/DefenseContract。
 */
export default class PvpChallengeService {
    /** 挑战池（只查防守桌），pageNum 从 1 开始 */
    static async queryPool(pageNum: number): Promise<PagedData<PvpPoolItemData>> {
        const page = await PvpBattleServiceNet.queryPool(pageNum);
        return {
            total: page.total,
            challengeable: page.challengeableTotal,
            list: page.list.map(entry => ({
                id: entry.tableId!,
                address: entry.address,
                power: entry.totalPower,
                elves: (entry.elves ?? []).map(toCard),
                fee: entry.entryFee,
                win: entry.winnerAmount,
                symbol: entry.symbol,
                canChallenge: entry.canChallenge,
                cooldownBlocks: entry.cooldownBlocks,
            })),
        };
    }

    /** 我的挑战记录（主动挑战和被挑战都有），pageNum 从 1 开始 */
    static async queryRecords(pageNum: number): Promise<PagedData<PvpRecordItemData>> {
        const page = await PvpBattleServiceNet.queryRecords(pageNum);
        return {
            total: page.total,
            list: page.list.map(record => ({
                id: record.recordId,
                isWin: record.sameWallet || !record.result ? null : record.result === 1,
                address: record.opponentAddress,
                time: Number(record.createTime),
                fee: record.entryFee,
                income: record.netProfit,
                symbol: record.symbol,
                hash: record.transactionHash,
                canReplay: !!record.replayReady,
            })),
        };
    }

    /** 我的防守布阵，没有在架的桌时返回 null */
    static async queryMyFormation(): Promise<MyFormationItemData | null> {
        const defense = await PvpBattleServiceNet.queryMyDefense();
        if (!defense.hasDefense) return null;
        return {
            id: defense.tableId!,
            power: defense.totalPower ?? 0,
            elves: (defense.elves ?? []).map(toCard),
            fee: defense.entryFee ?? 0,
            symbol: defense.symbol ?? '',
            tradeTypeId: String(defense.tradeTypeId ?? ''),
            feeRate: defense.feeRate,
            challenged: defense.challengeCount ?? 0,
            wins: defense.winCount ?? 0,
            losses: defense.loseCount ?? 0,
            income: defense.totalProfit ?? 0,
        };
    }
}
