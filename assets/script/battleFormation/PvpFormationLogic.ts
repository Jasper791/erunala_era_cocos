import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import type { BagAsset } from '../../serviceNet/BagServiceNet';
import ElvesServiceNet, { ElvesUseScene } from '../../serviceNet/ElvesServiceNet';
import FormationService from '../common/FormationService';
import { toElvesRaw } from '../elves/ElvesView';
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

    /** 全部页；翻页期间数据可能变动，按编号去重 */
    private async queryElves(): Promise<BagAsset[]> {
        const result = new Map<string, BagAsset>();
        for (let pageNum = 1; ; pageNum++) {
            const page = await ElvesServiceNet.queryElvesByScene(ElvesUseScene.Pvp, pageNum, PAGE_SIZE);
            page.list.forEach(vo => result.set(vo.assetId, vo));
            if (!page.list.length || pageNum * page.size >= page.total) return Array.from(result.values());
        }
    }
}
