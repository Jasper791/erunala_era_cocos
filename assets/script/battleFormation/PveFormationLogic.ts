import { getConfig, stockConfig } from '../../common/Config';
import type { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import BagServiceNet, { BagAssetType, ElvesStatus } from '../../serviceNet/BagServiceNet';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
import FormationService from '../common/FormationService';
import type { SavedFormation } from '../common/FormationService';
import { elvesStatusNameOf, elvesStatusOf } from '../elves/ElvesView';
import type { FormationUnit } from './FormationContract';
import { ChainFormationSync, elfKeyOf } from './FormationLogic';
import type { FormationElf, FormationLogic, FormationState } from './FormationLogic';

/** 占用中的状态（extra.action，与 BaseTeamElvesComponent 一致），0 为空闲 */
const ACTION_NAME: Record<number, string> = { 1: '挖矿', 2: '商店', 3: '战斗', 4: '挑战', 5: '驻守' };

type StatusMap = Map<string, { code: ElvesStatus; name: string }>;

/**
 * PVE 布阵：精灵来自 3-1，显示 14-2 已保存的阵容；
 * 保存时先写入布阵合约，上链成功后再同步本地和服务端（14-1）。
 * 链上阵容只用来判断要不要发交易，14-2 没有数据时才拿来显示。
 */
export class PveFormationLogic implements FormationLogic {
    private chain = new ChainFormationSync();
    /** 14-2 已保存的阵容，null 表示没查到 */
    private saved: SavedFormation | null = null;

    async load(current: FormationUnit[]): Promise<FormationState> {
        this.saved = null;
        // 阵容按 serverId 对应精灵，必须先有精灵列表
        const elvesOk = await ElvesServiceNet.queryElvesAll();
        let savedError = '';
        const [chainUnits, statusMap] = await Promise.all([
            this.chain.read(),
            this.loadStatusMap(),
            FormationService.querySavedFormation()
                .then(saved => { this.saved = saved; })
                .catch(e => {
                    console.warn('[BattleFormation] 查询已保存布阵失败', e);
                    savedError = e instanceof Error ? e.message : String(e);
                }),
            // 14-0：更新本地的可出战阵容，供战斗等页面使用
            FormationService.queryFormation(),
        ]);
        console.log('获取布阵数据', this.saved);

        let warning = '';
        if (!elvesOk) warning = '精灵加载失败，显示的是本地数据';
        else if (savedError) warning = `已保存的布阵加载失败：${savedError}`;
        return {
            elves: getConfig().userData.elves.map(raw => this.toElf(raw, statusMap)),
            units: this.unitsToShow(chainUnits ?? [], current),
            warning,
        };
    }

    async save(units: FormationUnit[], queue: ElvesCreateData[]): Promise<string> {
        await this.chain.write(units);
        // 已经上链，本地和服务端都跟着更新
        getConfig().userData.elvesQueue = queue;
        stockConfig();
        const synced = await FormationService.saveFormation(this.savePayload());
        return synced ? '布阵已保存' : '布阵已上链，服务器同步失败，请再点一次保存';
    }

    /** 要显示的阵容：14-2 → 查询失败时保留页面原有的 → 链上 → 本地 */
    private unitsToShow(chainUnits: FormationUnit[], current: FormationUnit[]): FormationUnit[] {
        // 14-2 查到了但没有阵容：可能刚在链上设置还没同步，链上也没有就是空阵容
        if (this.saved) return this.saved.elves.length ? this.saved.elves : chainUnits;
        if (current.length) return current;
        if (chainUnits.length) return chainUnits;
        return getConfig().userData.elvesQueue.map(q => ({
            unitId: elfKeyOf(q), row: Number(q.row), clo: Number(q.clo),
        }));
    }

    /** 从背包 15-1 接口获取精灵状态（挖矿中/出战等，不含空闲），建立 serverId → 状态 映射 */
    private async loadStatusMap(): Promise<StatusMap> {
        const map: StatusMap = new Map();
        try {
            const page = await BagServiceNet.queryPage(BagAssetType.Elves, 1, 100);
            for (const vo of page.list) {
                const status = elvesStatusOf(vo);
                if (status && status.code > 0) map.set(String(vo.assetId), status);
            }
        } catch (e) {
            console.warn('[BattleFormation] 加载精灵状态失败（不影响列表显示）:', e);
        }
        return map;
    }

    private toElf(raw: ElvesCreateData, statusMap: StatusMap): FormationElf {
        const extra = raw.extra as any;
        const action = Number(extra?.action) || 0;
        // 优先用背包 15-1 接口的状态，其次 3-1 的 extra.status，最后用 extra.action
        const status = statusMap.get(elfKeyOf(raw));
        const code = status?.code ?? (Number(extra?.status) || 0);
        return {
            raw,
            // 「出战」就是已在阵容里，下阵后要能重新上阵；挖矿、出售等才算占用
            busy: code > 0 ? code !== ElvesStatus.Battle : action !== 0,
            statusText: status?.name || elvesStatusNameOf(code) || (action !== 0 ? ACTION_NAME[action] ?? '占用' : ''),
        };
    }

    /** 14-1 会整体覆盖，这里只改精灵，英雄沿用 14-2 已保存的站位，避免把英雄阵容清掉 */
    private savePayload(): any {
        const payload = FormationService.buildFormationPayload();
        const heroes = this.saved?.heroes;
        if (!payload || !heroes) return payload;
        return {
            ...payload,
            heroIds: heroes.map(h => h.unitId),
            heroRows: heroes.map(h => h.row),
            heroClos: heroes.map(h => h.clo),
        };
    }
}
