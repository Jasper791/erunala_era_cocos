import type { ElvesCreateData } from '../../../common/game/elves/ElvesCreateData';
import { elvesStarOf } from '../../../script/elves/ElvesView';
import PvpBattleServiceNet from '../../../serviceNet/PvpBattleServiceNet';
import type { PvpElves } from '../../../serviceNet/PvpBattleServiceNet';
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

type Placed<T> = T & { row?: number | null; clo?: number | null };

/** 战斗画面从中线往外、从上往下排，第 2 列靠近中线 */
function bySlot(a: Placed<{}>, b: Placed<{}>): number {
    return (b.clo ?? 0) - (a.clo ?? 0) || (a.row ?? 0) - (b.row ?? 0);
}

/** 没有战斗属性，血量不显示，填 1 只用来区分存活和倒下 */
function toFighter(uid: string, id: string, type: string, name: string, lv: number, star: number): PveFighter {
    return { uid, fighterId: id, templateId: type, name, lv, star, hp: 1, maxHp: 1 };
}

/** 对手阵容 → 战斗画面 */
function enemyFighters(elves: PvpElves[]): PveFighter[] {
    return elves.slice().sort(bySlot).map((e, i) =>
        toFighter(`E_${i + 1}`, e.elvesId, String(e.elvesType ?? ''), e.name ?? '', e.lv ?? 1, elvesStarOf(e.star)));
}

/** 我方阵容 → 战斗画面 */
export function myFighters(queue: ElvesCreateData[]): PveFighter[] {
    return queue.slice().sort(bySlot).map((e, i) =>
        toFighter(`P_${i + 1}`, String(e.serverId), String(e.id), (e.extra as any)?.name ?? '', e.lv, e.star));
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
                fighters: enemyFighters(entry.elves ?? []),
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
            feeRate: defense.feeRate,
            challenged: defense.challengeCount ?? 0,
            wins: defense.winCount ?? 0,
            losses: defense.loseCount ?? 0,
            income: defense.totalProfit ?? 0,
        };
    }
}
