import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import BagServiceNet, { BagAssetType } from '../../serviceNet/BagServiceNet';
import type { BagAsset } from '../../serviceNet/BagServiceNet';
import ElvesServiceNet, { ElvesUseScene } from '../../serviceNet/ElvesServiceNet';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import { elvesStatusOf, toElvesRaw } from '../elves/ElvesView';
import FormationContract from './FormationContract';
import type { FormationUnit } from './FormationContract';
import type { FormationElf, FormationLogic, FormationState } from './FormationLogic';

const PAGE_SIZE = 100;

/** challenge 挑战别人：从布阵里选几只出战；publish 发布防守：合约固定使用整套布阵，不能选 */
export type PvpFormationMode = 'challenge' | 'publish';

type SubmitHandler = (units: FormationUnit[], queue: ElvesCreateData[]) => Promise<void>;

/**
 * PVP 选择阵容。和 PVE 共用链上的同一份布阵，这里只读取，不会修改；
 * 设置布阵、换精灵或站位，都从主页的「布阵」进去改。
 */
export class PvpFormationLogic implements FormationLogic {
    readonly fixedPosition = true;
    readonly submitText: string;
    readonly readonlyText?: string;

    /** 链上布阵，提交时的站位以它为准 */
    private formation: FormationUnit[] = [];
    /** 布阵里被占用的精灵数量 */
    private busyCount = 0;

    constructor(
        private readonly mode: PvpFormationMode = 'challenge',
        private readonly onSubmit: SubmitHandler | null = null,
    ) {
        this.submitText = mode === 'publish' ? '发布布阵' : '报名并开战';
        if (mode === 'publish') this.readonlyText = '发布会使用整套布阵，要换阵容请到主页的「布阵」修改';
    }

    async load(): Promise<FormationState> {
        const [chain, list] = await Promise.all([FormationContract.getElvesFormation(), this.queryElves()]);
        const usable = new Map(list.map(vo => [vo.assetId, vo] as [string, BagAsset]));
        const elves = await Promise.all(chain.units.map(u => this.toElf(u.unitId, usable.get(u.unitId))));
        this.formation = chain.units;
        this.busyCount = elves.filter(elf => elf.busy).length;
        this.logLoaded(list, elves);
        return { elves, units: chain.units, warning: this.warningText(), emptyText: '还没有布阵，请先到主页的「布阵」设置' };
    }

    async signUp(units: FormationUnit[], queue: ElvesCreateData[]): Promise<string> {
        if (!this.onSubmit) return '请先在挑战池选择对手';
        if (this.mode === 'publish') {
            if (this.busyCount) throw new Error(this.warningText());
            await this.onSubmit(this.formation, queue);
            return '';
        }
        // 界面只有两列，格子不一定等于链上站位，按编号取回链上的
        const picked = this.formation.filter(f => units.some(u => u.unitId === f.unitId));
        await this.onSubmit(picked, queue);
        return '';
    }

    private warningText(): string {
        const { busyCount, formation } = this;
        if (!busyCount) return '';
        if (this.mode === 'publish') return `布阵里有 ${busyCount} 只精灵被占用，请先到主页的「布阵」调整`;
        return busyCount === formation.length ? '布阵里的精灵都被占用，请先到主页的「布阵」调整' : '';
    }

    /** vo 为 3-5 返回的数据；没有说明被占用，再查背包取名称和状态 */
    private async toElf(unitId: string, vo?: BagAsset): Promise<FormationElf> {
        if (vo) return { raw: toElvesRaw(vo), busy: false, statusText: '' };
        let detail: BagAsset = { assetType: BagAssetType.Elves, assetId: unitId, quantity: '1' };
        try {
            detail = await BagServiceNet.queryDetail(BagAssetType.Elves, unitId);
        } catch (e) {
            console.warn(`[PvpFormation] 查询精灵 #${unitId} 失败，只显示编号对应的本地数据`, e);
        }
        return { raw: toElvesRaw(detail), busy: true, statusText: elvesStatusOf(detail)?.name ?? '占用中' };
    }

    /** 3-5（scene=2）返回的可出战精灵，全部页；翻页期间数据可能变动，按编号去重 */
    private async queryElves(): Promise<BagAsset[]> {
        const result = new Map<string, BagAsset>();
        for (let pageNum = 1; ; pageNum++) {
            const page = await ElvesServiceNet.queryElvesByScene(ElvesUseScene.Pvp, pageNum, PAGE_SIZE);
            console.log(`[PvpFormation] 3-5 第 ${pageNum} 页：返回 ${page.list.length} 只，总数 ${page.total}`);
            page.list.forEach(vo => result.set(vo.assetId, vo));
            if (!page.list.length || pageNum * page.size >= page.total) return Array.from(result.values());
        }
    }

    private logLoaded(list: BagAsset[], elves: FormationElf[]) {
        console.log(`[PvpFormation] 钱包 ${UserTokenManager.address}，可出战精灵 ${list.length} 只：[${list.map(vo => vo.assetId).join(', ')}]`);
        console.log(`[PvpFormation] 链上布阵 ${this.formation.length} 只：`, this.formation);
        elves.filter(elf => elf.busy).forEach(({ raw, statusText }) => {
            console.warn(`[PvpFormation] 布阵里的 #${raw.serverId} 不在 3-5 的结果里，不能出战，背包状态：${statusText}`);
        });
    }
}
