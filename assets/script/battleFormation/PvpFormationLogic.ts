import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import BagServiceNet, { BagAssetType } from '../../serviceNet/BagServiceNet';
import type { BagAsset } from '../../serviceNet/BagServiceNet';
import ElvesServiceNet, { ElvesUseScene } from '../../serviceNet/ElvesServiceNet';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import FormationService from '../common/FormationService';
import { elvesStatusOf, toElvesRaw } from '../elves/ElvesView';
import type { FormationUnit } from './FormationContract';
import { ChainFormationSync } from './FormationLogic';
import type { FormationLogic, FormationState } from './FormationLogic';

const PAGE_SIZE = 100;

/**
 * PVP 布阵：只列出 3-5（scene=2）返回的可出战精灵，显示链上阵容。
 * 挑战别人和发布防守共用，区别只在按钮文字和点击后做什么，由打开页面的地方传入。
 * 阵容在报名或发布时按需同步到链上，不改 PVE 用的本地阵容和 14-1。
 */
export class PvpFormationLogic implements FormationLogic {
    private chain = new ChainFormationSync();

    constructor(
        readonly submitText = '报名并开战',
        private readonly onSubmit: ((units: FormationUnit[], queue: ElvesCreateData[]) => Promise<void>) | null = null,
    ) { }

    async load(current: FormationUnit[]): Promise<FormationState> {
        const [list, chainUnits, saved] = await Promise.all([
            this.queryElves(),
            this.chain.read(),
            FormationService.querySavedFormation().catch((e): null => {
                console.warn('[BattleFormation] 查询已保存布阵失败', e);
                return null;
            }),
        ]);
        // 要显示的阵容：链上 → 14-2 已保存的 → 都没查到时保留页面原有的
        let units = chainUnits?.length ? chainUnits : saved?.elves ?? [];
        if (!units.length && !(chainUnits && saved)) units = current;
        this.logLoaded(list, chainUnits, saved?.elves ?? null, units);
        return {
            // 接口已经过滤掉占用中的精灵，返回的都能上阵
            elves: list.map(vo => ({ raw: toElvesRaw(vo), busy: false, statusText: '' })),
            units,
            warning: chainUnits ? '' : '链上阵容读取失败，请核对阵容',
        };
    }

    async signUp(units: FormationUnit[], queue: ElvesCreateData[]): Promise<string> {
        if (!this.onSubmit) return '请先在挑战池选择对手';
        await this.onSubmit(units, queue);
        return '';
    }

    // ================= 日志 =================

    /** 打印列表和阵容的来源；列表为空或阵容里有精灵不可用时，再查背包说明原因 */
    private logLoaded(list: BagAsset[], chain: FormationUnit[] | null, saved: FormationUnit[] | null, units: FormationUnit[]) {
        const idsOf = (items: FormationUnit[] | null) => items ? `[${items.map(u => u.unitId).join(', ')}]` : '查询失败';
        console.log(`[PvpFormation] 钱包 ${UserTokenManager.address}，可出战精灵 ${list.length} 只：[${list.map(vo => vo.assetId).join(', ')}]`);
        console.log(`[PvpFormation] 链上阵容 ${idsOf(chain)}，14-2 已保存阵容 ${idsOf(saved)}，使用 ${idsOf(units)}`);
        const usable = new Set(list.map(vo => vo.assetId));
        const dropped = units.filter(u => !usable.has(u.unitId));
        if (dropped.length) console.warn(`[PvpFormation] 阵容里这些精灵不在 3-5 的结果里，不会显示在格子上：${idsOf(dropped)}`);
        if (!list.length || dropped.length) void this.logExcluded(usable);
    }

    /** 3-5 不返回排除原因，用背包 15-1 的状态对照。只写日志，不影响页面 */
    private async logExcluded(usable: Set<string>) {
        try {
            const bag = await BagServiceNet.queryPage(BagAssetType.Elves, 1, PAGE_SIZE);
            if (!bag.total) {
                console.warn('[PvpFormation] 背包 15-1 里也没有精灵：当前钱包没有精灵，或服务端还没同步');
                return;
            }
            const excluded = bag.list.filter(vo => !usable.has(vo.assetId));
            console.warn(`[PvpFormation] 背包共 ${bag.total} 只（已查 ${bag.list.length} 只），其中 ${excluded.length} 只没有被 3-5 返回：`);
            excluded.forEach(vo => {
                const status = elvesStatusOf(vo);
                const reason = status ? `${status.name}（status=${status.code}）` : '背包显示空闲，需要后端确认 3-5 为什么没返回';
                console.warn(`[PvpFormation]   #${vo.assetId} ${vo.name ?? ''}：${reason}，miningStatus=${vo.miningStatus}，wear=${vo.wear}`);
            });
        } catch (e) {
            console.warn('[PvpFormation] 查询背包失败，无法对照排除原因', e);
        }
    }

    // ================= 内部 =================

    /** 全部页；翻页期间数据可能变动，按编号去重 */
    private async queryElves(): Promise<BagAsset[]> {
        const result = new Map<string, BagAsset>();
        for (let pageNum = 1; ; pageNum++) {
            const page = await ElvesServiceNet.queryElvesByScene(ElvesUseScene.Pvp, pageNum, PAGE_SIZE);
            console.log(`[PvpFormation] 3-5 第 ${pageNum} 页：返回 ${page.list.length} 只，总数 ${page.total}`);
            page.list.forEach(vo => result.set(vo.assetId, vo));
            if (!page.list.length || pageNum * page.size >= page.total) return Array.from(result.values());
        }
    }
}
