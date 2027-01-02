import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import FormationContract from './FormationContract';
import type { FormationUnit } from './FormationContract';

/** 列表里的一只精灵 */
export interface FormationElf {
    raw: ElvesCreateData;
    /** 占用中，不能上阵 */
    busy: boolean;
    /** 卡片标签文字，空闲为空串 */
    statusText: string;
}

export interface FormationState {
    /** 可选的精灵 */
    elves: FormationElf[];
    /** 进页面时显示的阵容 */
    units: FormationUnit[];
    /** 部分数据加载失败时的提示 */
    warning?: string;
    /** 列表为空时显示的文字，不传显示「暂无精灵」 */
    emptyText?: string;
}

/**
 * 布阵页的业务逻辑。BattleFormationScene 只管界面（列表、筛选、格子、拖动），
 * 数据从哪来、保存到哪，由 PveFormationLogic / PvpFormationLogic 各自实现，互不影响。
 */
export interface FormationLogic {
    /** current 为页面上现有的阵容，查询失败时可以沿用 */
    load(current: FormationUnit[]): Promise<FormationState>;

    /** 保存布阵，返回提示文字，失败抛错；实现了它，底部按钮就是「保存布阵」。queue 是带站位的完整精灵数据，和 units 一一对应 */
    save?(units: FormationUnit[], queue: ElvesCreateData[]): Promise<string>;

    /** 只能选哪些精灵出战，不能换位置：不能拖动，重新上阵时回到原来的格子 */
    readonly fixedPosition?: boolean;

    /** 有值时阵容只能看不能改，点击精灵时提示这段文字 */
    readonly readonlyText?: string;

    /** 执行 signUp 时底部按钮的文字，不传显示「报名并开战」 */
    submitText?: string;

    /** 报名开战、发布布阵等，返回提示文字（空串不提示），失败抛错；Loading 自己处理。save 和 signUp 都没有实现时不显示按钮 */
    signUp?(units: FormationUnit[], queue: ElvesCreateData[]): Promise<string>;
}

/** 精灵的标识。elves 和 elvesQueue 里同一只精灵的 uuid 不同，只能用 serverId 对应 */
export function elfKeyOf(raw: ElvesCreateData): string {
    return raw.serverId ? String(raw.serverId) : `uuid_${raw.uuid}`;
}

/** 战力，算法与 ElvesDetailScene.calcPower 一致 */
export function elfPowerOf(raw: ElvesCreateData): number {
    const s: any = raw.extra || {};
    const n = (v: any) => Number(v) || 0;
    if (n(s.power) > 0) return Math.floor(n(s.power));
    return Math.floor(
        n(s.maxHp) * 0.1 + n(s.attack) + n(s.ap) + n(s.defence) + n(s.apdef) +
        n(s.speed) * 0.5 + n(s.pierce) + n(s.block) + n(s.critical) + n(s.dodeg)
    );
}

/** 链上精灵阵容的读写，和链上一致时不重复发交易 */
export class ChainFormationSync {
    /** 链上当前阵容的标识，null 表示未知 */
    private key: string | null = null;

    /** 读取失败返回 null */
    async read(): Promise<FormationUnit[] | null> {
        this.key = null;
        try {
            const { units } = await FormationContract.getElvesFormation();
            this.key = this.keyOf(units);
            return units;
        } catch (e) {
            console.warn('[BattleFormation] 读取链上阵容失败', e);
            return null;
        }
    }

    /** 写入链上，需要钱包签名 */
    async write(units: FormationUnit[]): Promise<void> {
        const key = this.keyOf(units);
        if (this.key === key) return;
        await FormationContract.setElvesFormation(units);
        this.key = key;
    }

    /** 与顺序无关 */
    private keyOf(units: FormationUnit[]): string {
        return units.map(u => `${u.unitId}-${u.row}-${u.clo}`).sort().join(',');
    }
}
