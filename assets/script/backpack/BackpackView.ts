import {
    _decorator, Component, Node, Prefab, SpriteFrame, ScrollView, instantiate, isValid, find,
    Label, Layout, UITransform, assetManager, ImageAsset,
} from 'cc';

import { FilterTabs } from '../../resources/prefab-resource/filter-tabs/FilterTabs';
import { EquipmentItem } from '../../resources/prefab-resource/equipment/EquipmentItem';
import { EquipmentDetail, EquipmentAttr } from '../../resources/prefab-resource/equipment/EquipmentDetail';
import { PropItem } from '../../resources/prefab-resource/prop/PropItem';
import { PropUsePop } from '../../resources/prefab-resource/prop/PropUsePop';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import BagServiceNet, { BagAssetType, BagAssetTypeName, ElvesStatus } from '../../serviceNet/BagServiceNet';
import type { BagAsset, BagPage, BagStats } from '../../serviceNet/BagServiceNet';
import { getConfig } from '../../common/Config';
import { util } from '../../common/util/Util';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { ElveItem } from '../../resources/prefab-resource/elves/elves-item/ElveItem';
import ArmsContract, { ArmsHostType, isArmsBurned, isArmsWorn } from '../arms/ArmsContract';
import type { ArmsState } from '../arms/ArmsContract';
import ExpContract from '../exp/ExpContract';
import type { ExpPack } from '../exp/ExpContract';
import { armsDataOf, loadArmsData, pickDamagedArms, pickIdleElves } from '../arms/ArmsPicker';
import { ELVES_SEX_NAME, elvesAttrNameOf, elvesStarOf, elvesStatusOf, loadElvesIcon, toElvesView } from '../elves/ElvesView';
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';

const { ccclass, property } = _decorator;

/** 标签页配置：顺序即显示顺序，不需要的分类删掉对应一行即可 */
const TAB_CONFIG: BagAssetType[] = [
    BagAssetType.Prop,
    BagAssetType.Equipment,
    // BagAssetType.Elves,   // 精灵只在精灵页面查看
    // BagAssetType.Hero,
];

/** 打开背包时默认选中的分类 */
const DEFAULT_TAB: BagAssetType = BagAssetType.Prop;

const PAGE_SIZE = 40;
/** 精灵卡片比道具格子宽，间距收窄到 20 才能一行放 4 张（与精灵列表页一致） */
const ELVES_SPACING_X = 20;

/** 卡片键：同编号可跨分类出现，不能只用 assetId */
function cardKey(vo: BagAsset): string {
    return `${vo.assetType}:${vo.assetId}`;
}

function assetName(vo: BagAsset): string {
    return vo.name || `${BagAssetTypeName[vo.assetType]} #${vo.assetId}`;
}

/** 背景品质 1~5，缺失时用 1 */
function tierOf(vo: BagAsset): number {
    return Math.min(5, Math.max(1, vo.rarityTier ?? 1));
}

/** 装备的五项属性，字段名和 4-1 装备接口一致；生命单独用背包已有的「生命」 */
const ARMS_ATTRS: Array<[string, string]> = [
    ['ad', '物理攻击'], ['addef', '物理防护'], ['ap', '魔法攻击'], ['apdef', '魔法防护'],
];

/** 15-2 背包详情里装备常缺名称、图片、介绍和属性，缺的用 4-1 装备数据补上 */
function withArmsData(vo: BagAsset): BagAsset {
    const data = vo.assetType === BagAssetType.Equipment ? armsDataOf(vo.assetId) : null;
    if (!data) return vo;
    return {
        ...vo,
        name: vo.name || data.name,
        image: vo.image || data.image,
        description: vo.description || data.intro,
        rarityTier: vo.rarityTier ?? data.rarityTier,
        hp: vo.hp ?? data.hp,
        power: vo.power ?? data.power,
    };
}

function hasValue(value: string | number | null | undefined): value is string | number {
    return value !== null && value !== undefined && value !== '';
}

@ccclass('BackpackView')
export class BackpackView extends Component {
    @property({ type: Prefab, tooltip: '道具格子预制体（挂 PropItem）' })
    propItemPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: '装备 / 英雄格子预制体（挂 EquipmentItem）' })
    equipmentItemPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: '精灵卡片预制体 ElveItem.prefab（挂 ElveItem）' })
    elvesItemPrefab: Prefab = null!;

    @property({ type: ScrollView, tooltip: '背包列表的 ScrollView' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: '列表容器（ScrollView 的 content，需挂 Layout 做网格）' })
    contentNode: Node | null = null;

    @property({ type: Node, tooltip: '空数据时的提示节点' })
    emptyTipNode: Node | null = null;

    @property({ type: Label, tooltip: '可选：当前分类的持有总件数' })
    countLabel: Label | null = null;

    @property({ type: PropUsePop, tooltip: '道具使用弹窗（场景里的 PropUsePop 节点，默认可隐藏）' })
    propUsePop: PropUsePop | null = null;

    @property({ type: EquipmentDetail, tooltip: '装备详情弹窗（场景里的 EquipmentDetail 节点，默认可隐藏）' })
    equipmentDetail: EquipmentDetail | null = null;

    private _currentTab: BagAssetType | null = null;   // 0 是有效分类，判断时要和 null 比较
    private _renderToken = 0;                          // 防止快速切换标签时旧请求覆盖新结果
    private _iconCache = new Map<string, SpriteFrame | null>(); // 图标缓存
    private _stats: BagStats | null = null;
    private _shown = new Set<string>();                // 已显示的卡片键（assetType:assetId），翻页期间数据变动时去重
    private _page = 0;                                 // 已加载到第几页
    private _hasMore = false;
    private _loadingMore = false;
    private _openingDetail = false;
    private _armsBusy = false;
    private _spacingX: number | null = null;           // 场景里配置的列间距

    onLoad() {
        this.scrollView?.node.on(ScrollView.EventType.SCROLL_TO_BOTTOM, this.loadMore, this);
    }

    start() {
        // 弹窗初始隐藏
        if (this.propUsePop) this.propUsePop.node.active = false;
        if (this.equipmentDetail) this.equipmentDetail.node.active = false;

        this.initFilterTabs();
        // 打开背包时 15-0 统计和 15-1 第一页并行请求
        void this.loadStats();
        this.setFilter(this.defaultTab);   // 已处理重复调用，不会重复渲染
    }

    onDestroy() {
        this._renderToken++;   // 让还在等待中的异步结果作废
    }

    private get defaultTab(): BagAssetType {
        return TAB_CONFIG.indexOf(DEFAULT_TAB) >= 0 ? DEFAULT_TAB : TAB_CONFIG[0];
    }

    /** 筛选标签 */
    private initFilterTabs() {
        const node = this.node.getChildByName('filter-tabs');
        const tabs = node?.getComponent(FilterTabs);
        if (!tabs) {
            console.error('[BackpackView] 找不到 filter-tabs 节点或 FilterTabs 组件');
            return;
        }
        tabs.setTabs(
            // type 用下标即可，真正的分类在 onClick 里
            TAB_CONFIG.map((type, index) => ({
                title: BagAssetTypeName[type],
                type: index,
                onClick: () => this.setFilter(type),
            })),
            TAB_CONFIG.indexOf(this.defaultTab),
        );
    }

    /** 切换分类（同一分类重复点击不会重复刷新） */
    setFilter(tab: BagAssetType) {
        if (this._currentTab === tab) return;
        this._currentTab = tab;
        this.closePopups();
        this.refreshCount();
        void this.loadFirstPage();
    }

    /** 重新拉取统计和当前分类（开盒、挖矿成功后可调用） */
    async refresh() {
        await Promise.all([this.loadStats(), this.loadFirstPage()]);
    }

    /**
     * 按分类刷新：统计总是刷新，当前分类在 types 里才重新拉列表。
     * - 开盒结果同步后：refreshTypes([奖品 prizeType])
     * - 挖矿交易经 10-8 核验后：refreshTypes([Elves])
     */
    async refreshTypes(types: BagAssetType[]) {
        const tasks: Promise<void>[] = [this.loadStats()];
        if (this._currentTab !== null && types.indexOf(this._currentTab) >= 0) tasks.push(this.loadFirstPage());
        await Promise.all(tasks);
    }

    // ================= 数据 =================

    /** 15-0 分类统计 */
    private async loadStats() {
        try {
            const stats = await BagServiceNet.queryStats();
            console.log('[BackpackView] 15-0 分类统计原始返回:', JSON.parse(JSON.stringify(stats)));
            if (!isValid(this.node)) return;
            this._stats = stats;
            this.refreshCount();
        } catch (e) {
            console.error('[BackpackView] 加载背包统计失败', e);   // 统计失败不影响列表
        }
    }

    private refreshCount() {
        if (!this.countLabel) return;
        const stat = this._stats?.list.find(s => s.assetType === this._currentTab);
        this.countLabel.string = stat ? `共 ${stat.quantity} 件` : '';
    }

    /** 15-1 当前分类第一页 */
    private async loadFirstPage() {
        const tab = this._currentTab;
        if (tab === null || !this.contentNode) return;

        const token = ++this._renderToken;
        this._page = 0;
        this._hasMore = false;
        this._loadingMore = false;
        this._shown.clear();
        this.clearContent();
        this.applySpacing(tab);
        this.setEmpty(false);

        try {
            const page = await LoadingManager.run(() => BagServiceNet.queryPage(tab, 1, PAGE_SIZE), '加载中');
            console.log(`[BackpackView] 15-1 第一页返回 tab=${tab} size=${PAGE_SIZE}:`, JSON.parse(JSON.stringify(page)));
            if (token !== this._renderToken) return;
            this.setEmpty(page.list.length === 0);
            this.appendPage(page);
            this.scrollView?.scrollToTop();
            if (page.miningSynced === false) this.toast('矿池数据暂未同步，可能缺少挖矿中的精灵');
            this.fillViewport();
        } catch (e) {
            console.error('[BackpackView] 加载背包数据失败', e);
            if (token !== this._renderToken) return;
            this.setEmpty(true);
            this.toast(`背包加载失败：${this.messageOf(e)}`);
        }
    }

    /** 滚动到底部时加载下一页 */
    private async loadMore() {
        const tab = this._currentTab;
        if (tab === null || !this._hasMore || this._loadingMore) return;
        const token = this._renderToken;
        this._loadingMore = true;
        try {
            const page = await BagServiceNet.queryPage(tab, this._page + 1, PAGE_SIZE);
            console.log(`[BackpackView] 15-1 下一页返回 tab=${tab} page=${this._page + 1}:`, JSON.parse(JSON.stringify(page)));
            if (token !== this._renderToken) return;
            this.appendPage(page);
        } catch (e) {
            console.error('[BackpackView] 加载下一页失败', e);
            if (token === this._renderToken) this.toast(`加载更多失败：${this.messageOf(e)}`);
            return;
        } finally {
            if (token === this._renderToken) this._loadingMore = false;
        }
        this.fillViewport();
    }

    /** 一页不够撑满列表时无法滚动，自动继续加载 */
    private fillViewport() {
        const content = this.contentNode?.getComponent(UITransform);
        const view = this.contentNode?.parent?.getComponent(UITransform);
        if (this._hasMore && content && view && content.contentSize.height <= view.contentSize.height) {
            void this.loadMore();
        }
    }

    // ================= 渲染 =================

    private appendPage(page: BagPage) {
        this._page = page.current;
        this._hasMore = page.list.length > 0 && page.current * page.size < page.total;
        for (const vo of page.list) {
            const key = cardKey(vo);
            if (this._shown.has(key)) continue;
            if (vo.assetType === BagAssetType.Equipment && isArmsBurned(vo.assetId)) continue;
            this._shown.add(key);
            switch (vo.assetType) {
                case BagAssetType.Prop:
                    this.renderStackItem(vo);
                    break;
                case BagAssetType.Elves:
                    this.renderElvesItem(vo);
                    break;
                default:   // 装备、英雄
                    this.renderUnitItem(vo);
            }
        }
        this.contentNode?.getComponent(Layout)?.updateLayout();
    }

    /** 道具：可堆叠，显示数量 */
    private renderStackItem(vo: BagAsset) {
        if (!this.propItemPrefab) {
            console.error('[BackpackView] 未配置 propItemPrefab');
            return;
        }
        const node = instantiate(this.propItemPrefab);
        node.parent = this.contentNode!;
        const item = node.getComponent(PropItem);
        if (!item) return;

        item.setData({ id: vo.assetId as any, quality: tierOf(vo), count: Number(vo.quantity) });
        item.setClickCallback(() => this.onItemClick(vo));
        this.loadIcon(vo).then(frame => {
            if (frame && isValid(node) && item.icon) item.icon.spriteFrame = frame;
        });
    }

    /** 精灵：与精灵列表页共用卡片和展示规则 */
    private renderElvesItem(vo: BagAsset) {
        if (!this.elvesItemPrefab) {
            console.error('[BackpackView] 未配置 elvesItemPrefab');
            return;
        }
        const node = instantiate(this.elvesItemPrefab);
        const item = node.getComponent(ElveItem);
        if (!item) {
            console.error('[BackpackView] elvesItemPrefab 根节点缺少 ElveItem 组件');
            node.destroy();
            return;
        }
        node.parent = this.contentNode!;
        item.init(toElvesView(vo), () => this.onItemClick(vo));
        this.loadIcon(vo).then(frame => {
            if (frame && isValid(node) && item.petIcon) item.petIcon.spriteFrame = frame;
        });
    }

    /** 装备、英雄：每件一格 */
    private renderUnitItem(vo: BagAsset) {
        if (!this.equipmentItemPrefab) {
            console.error('[BackpackView] 未配置 equipmentItemPrefab');
            return;
        }
        const node = instantiate(this.equipmentItemPrefab);
        const item = node.getComponent(EquipmentItem);
        if (!item) {
            console.error('[BackpackView] equipmentItemPrefab 根节点缺少 EquipmentItem 组件');
            node.destroy();
            return;
        }
        node.parent = this.contentNode!;

        // 背包里只是查看，不需要勾选
        item.setData({
            id: vo.assetId,
            level: tierOf(vo),   // 只决定背景图
            stars: 0,
            isUse: vo.assetType === BagAssetType.Equipment ? isArmsWorn(vo.assetId, vo.wear) : vo.wear === 0,
            checkable: false,
        });
        item.setClickCallback(() => this.onItemClick(vo));
        this.loadIcon(vo).then(frame => {
            if (frame && isValid(node) && item.equipmentIcon) item.equipmentIcon.spriteFrame = frame;
        });
    }

    private applySpacing(tab: BagAssetType) {
        const layout = this.contentNode?.getComponent(Layout);
        if (!layout) return;
        if (this._spacingX === null) this._spacingX = layout.spacingX;
        layout.spacingX = tab === BagAssetType.Elves ? ELVES_SPACING_X : this._spacingX;
    }

    private clearContent() {
        const content = this.contentNode;
        if (!content) return;
        // 拷贝一份再销毁，避免遍历时修改 children
        const old = [...content.children];
        content.removeAllChildren();
        old.forEach(child => child.destroy());
    }

    /** 空数据：显示提示、隐藏列表 */
    private setEmpty(empty: boolean) {
        if (this.emptyTipNode) this.emptyTipNode.active = empty;
        if (this.scrollView) this.scrollView.node.active = !empty;
    }

    // ================= 详情 =================

    /** 点击卡片：查 15-2 详情后打开对应弹窗 */
    private async onItemClick(vo: BagAsset) {
        if (this._openingDetail) return;
        this._openingDetail = true;
        const token = this._renderToken;
        try {
            // 装备的属性、介绍在 4-1 接口；查过一次就有缓存
            const armsData = vo.assetType === BagAssetType.Equipment ? loadArmsData([vo.assetId]) : Promise.resolve();
            const [detail, icon, arms, pack] = await LoadingManager.run(() => Promise.all([
                BagServiceNet.queryDetail(vo.assetType, vo.assetId).then(asset => armsData.then(() => withArmsData(asset))),
                armsData.then(() => this.loadIcon(withArmsData(vo))),
                // 服务端扫链有延迟，装备的等级和穿戴状态以链上为准；查不到时用服务端的
                vo.assetType === BagAssetType.Equipment ? ArmsContract.getState(vo.assetId).catch((e): null => {
                    console.warn('[BackpackView] 查询装备链上状态失败', e);
                    return null;
                }) : null,
                // 返回 null 表示不是经验包，undefined 表示没查到
                vo.assetType === BagAssetType.Prop ? ExpContract.getPack(vo.assetId).catch((e): undefined => {
                    console.warn('[BackpackView] 查询经验包信息失败', e);
                    return undefined;
                }) : null,
            ]), '加载中');
            console.log(`[BackpackView] 15-2 物品详情 assetType=${vo.assetType} assetId=${vo.assetId}:`, JSON.parse(JSON.stringify(detail)));
            if (token !== this._renderToken) return;   // 已切换分类或离开页面
            this.showDetail(arms ? { ...detail, lv: arms.level } : detail, icon, arms, pack);
        } catch (e: any) {
            console.error('[BackpackView] 加载物品详情失败', e);
            if (token !== this._renderToken) return;
            if (e?.code === 404) {
                this.toast('该物品已不在背包中');
                void this.refresh();
            } else if (e?.code === 503) {
                this.toast('数据暂不可用，请稍后重试');
            } else {
                this.toast(`详情加载失败：${this.messageOf(e)}`);
            }
        } finally {
            this._openingDetail = false;
        }
    }

    private showDetail(vo: BagAsset, icon: SpriteFrame | null, arms: ArmsState | null, pack: ExpPack | null | undefined) {
        if (vo.assetType === BagAssetType.Prop && this.propUsePop) {
            if (pack?.balance === '0') {
                this.toast('该经验包已用完，背包数量稍后更新');
                return;
            }

            this.propUsePop.openPop(
                {
                    id: vo.assetId as any,
                    name: assetName(vo),
                    desc: [
                        vo.description,
                        ...this.attrsOf(vo).map(a => `${a.name} ${a.value}`),
                        pack ? `每个可获得 ${pack.exp} 钱包经验` : '',
                    ].filter(Boolean).join('\n'),
                    // 服务端扫链有延迟，经验包数量以链上为准
                    count: Number(pack?.balance ?? vo.quantity),
                    quality: tierOf(vo),
                    icon,
                },
                // 目前只有经验包能使用；没查到时交给 usePack 重新核对
                (_, count) => pack === null ? this.toast('该道具暂不能使用') : void this.useExpPack(vo.assetId, count),
            );
            return;
        }
        if (vo.assetType === BagAssetType.Equipment && this.equipmentDetail) {
            const id = vo.assetId;
            const worn = arms?.worn ?? isArmsWorn(id, vo.wear);
            this.equipmentDetail.setEquipCallback(() => this.runArms(() => worn ? this.unequipArms(id) : this.equipArms(id)));
            this.equipmentDetail.setRepairCallback(() => this.runArms(() => this.repairArms(id)));
            const attrs = this.attrsOf(vo);
            const armsData = armsDataOf(id);
            ARMS_ATTRS.forEach(([key, name]) => {
                const value = armsData?.[key];
                if (hasValue(value) && String(value) !== '0') attrs.push({ name, value: String(value) });
            });
            const damaged = !!arms && arms.abrase > 0;
            if (damaged) attrs.push({ name: '磨损', value: `${arms.abrase}${worn ? '（卸下后可修复）' : ''}` });
            this.equipmentDetail.show({
                id: vo.assetId as any,
                name: assetName(vo),
                type: BagAssetTypeName[vo.assetType],
                desc: vo.description ?? '',
                icon,
                level: tierOf(vo),
                stars: 0,
                attrs,
                equipped: worn,
                repairable: damaged && !worn,
            });
            return;
        }
        // 精灵、英雄没有专用详情弹窗，用通用弹窗展示
        const lines = [
            vo.description,
            ...this.attrsOf(vo).map(a => `${a.name}：${a.value}`),
            ...this.elvesLines(vo),
            this.statusOf(vo),
            ...this.traitLines(vo),
        ];
        void DialogManager.show({
            title: assetName(vo),
            message: lines.filter(Boolean).join('\n') || '暂无介绍',
            confirmText: '关闭',
            showCancel: false,
            closeOnMask: true,
        });
    }

    // ================= 道具操作 =================

    private async useExpPack(propId: string, count: number) {
        try {
            const gained = await ExpContract.usePack(this.root, propId, count);
            if (gained === null) return;
            this.toast(`使用成功，获得 ${gained} 钱包经验`);
            if (isValid(this.node)) await this.refreshTypes([BagAssetType.Prop]);
        } catch (e) {
            this.toast(this.messageOf(e));
        }
    }

    // ================= 装备操作 =================

    /** 执行装备操作；返回提示文字表示成功，返回 null 表示玩家取消 */
    private async runArms(task: () => Promise<string | null>) {
        if (this._armsBusy) return;
        this._armsBusy = true;
        try {
            const message = await task();
            if (message === null) return;
            this.toast(message);
            if (!isValid(this.node)) return;
            this.equipmentDetail?.hide();
            await this.refreshTypes([BagAssetType.Equipment]);
        } catch (e) {
            this.toast(this.messageOf(e));
        } finally {
            this._armsBusy = false;
        }
    }

    private async equipArms(id: string): Promise<string | null> {
        const elvesId = await pickIdleElves();
        if (!elvesId) return null;
        return await ArmsContract.equip(this.root, id, ArmsHostType.Elves, elvesId) ? '穿戴成功' : null;
    }

    private async unequipArms(id: string): Promise<string | null> {
        await ArmsContract.unequip([id]);
        return '已卸下';
    }

    /** 还有其他磨损的装备时可以一起修复 */
    private async repairArms(id: string): Promise<string | null> {
        const ids = await pickDamagedArms(id, this.equipmentDetail!.equipBtn);
        if (!ids.length) return null;
        return await ArmsContract.repair(this.root, ids) ? '修复成功' : null;
    }

    /** 属性未同步时可能为 null 或缺失，缺失的不显示 */
    private attrsOf(vo: BagAsset): EquipmentAttr[] {
        const attrs: EquipmentAttr[] = [];
        // 道具、装备的值为 0 表示没有该属性
        const hideZero = vo.assetType === BagAssetType.Prop || vo.assetType === BagAssetType.Equipment;
        const isElves = vo.assetType === BagAssetType.Elves;
        // 精灵等级缺失时显示 1
        if (hasValue(vo.lv)) attrs.push({ name: '等级', value: String(vo.lv) });
        else if (isElves) attrs.push({ name: '等级', value: '1' });
        if (hasValue(vo.hp) && !(hideZero && String(vo.hp) === '0')) attrs.push({ name: '生命', value: vo.hp });
        if (hasValue(vo.power) && !(hideZero && String(vo.power) === '0')) attrs.push({ name: '战力', value: vo.power });
        // 精灵不显示经验：升级消耗的是钱包经验，不是精灵自己的 exp；道具为 0 表示没有该效果
        if (!isElves && hasValue(vo.exp) && String(vo.exp) !== '0') attrs.push({ name: '经验', value: String(vo.exp) });
        return attrs;
    }

    private statusOf(vo: BagAsset): string {
        if (vo.assetType === BagAssetType.Hero) {
            return vo.action === 0 ? '状态：活动中' : vo.action === 1 ? '状态：非活动' : '';
        }
        if (vo.assetType !== BagAssetType.Elves) return '';
        const status = elvesStatusOf(vo);
        if (!status) return '状态：空闲';
        if (status.code === ElvesStatus.Unknown) return `状态：${status.name}，请稍后重试`;
        return `状态：${status.name}`;
    }

    /** 精灵专属信息：五行、星级、性别、代数、闪光 / 初版 */
    private elvesLines(vo: BagAsset): string[] {
        if (vo.assetType !== BagAssetType.Elves) return [];
        const lines: string[] = [];
        lines.push(`五行：${elvesAttrNameOf(vo)}`);
        lines.push(`星级：${elvesStarOf(vo.star)} 星`);
        if (hasValue(vo.sex)) lines.push(`性别：${ELVES_SEX_NAME[vo.sex] ?? '未知'}`);
        if (hasValue(vo.generation)) lines.push(`代数：第 ${vo.generation} 代`);
        const tags = [vo.isShiny === 1 ? '闪光' : '', vo.isFirstEdition === 1 ? '初版' : ''].filter(Boolean);
        if (tags.length) lines.push(`标记：${tags.join('、')}`);
        return lines;
    }

    /** 精灵特征（当前仅展示，战斗暂不结算被动效果） */
    private traitLines(vo: BagAsset): string[] {
        if (vo.assetType !== BagAssetType.Elves || !vo.traits?.length) return [];
        return ['特征：', ...vo.traits.map(t => `【${t.name}】${t.description ?? ''}`)];
    }

    /** 关闭所有弹窗（切换标签时调用） */
    private closePopups() {
        if (this.propUsePop?.node.active) this.propUsePop.closePop();
        if (this.equipmentDetail?.node.active) this.equipmentDetail.hide();
    }

    // ================= 图标加载 =================

    /** 带缓存；加载不到返回 null（保留预制体默认图） */
    private async loadIcon(vo: BagAsset): Promise<SpriteFrame | null> {
        // 精灵用本地 elves-resource/{resourceId}/avatar，规则和缓存都在 ElvesView
        if (vo.assetType === BagAssetType.Elves) return loadElvesIcon(vo);

        const key = `${vo.assetType}:${vo.assetId}:${vo.image ?? ''}`;
        const cached = this._iconCache.get(key);
        if (cached !== undefined) return cached;

        let frame: SpriteFrame | null = null;
        for (const source of this.iconSources(vo)) {
            frame = /^https?:\/\//i.test(source)
                ? await this.loadRemoteIcon(source)
                : await util.resource.loadResource<SpriteFrame>(`${source}/spriteFrame`, SpriteFrame);
            if (frame) break;
        }
        this._iconCache.set(key, frame);
        return frame;
    }

    /** 图片来源，按顺序尝试：接口返回的图片 → 本地头像 */
    private iconSources(vo: BagAsset): string[] {
        const sources: string[] = [];
        const image = vo.image ?? '';
        if (/^https?:\/\//i.test(image)) sources.push(image);
        // 只有文件名（如 1002.png）时不知道目录，跳过；带目录的当作 resources 下的路径
        else if (image.includes('/')) {
            sources.push(image.replace(/^\/+/, '').replace(/\.(png|jpe?g|webp)$/i, '').replace(/\/spriteFrame$/, ''));
        }
        if (vo.assetType === BagAssetType.Hero) {
            const id = this.localResourceId(vo, getConfig()?.userData?.characters, 100000, 6);
            if (id) sources.push(`hero-resource/${id}/avatar`);
        }
        return sources;
    }

    /** 服务端编号 → 本地资源编号：优先用已加载的数据，否则用项目现有的临时映射规则（见 Config.ts） */
    private localResourceId(vo: BagAsset, owned: any[] | undefined, base: number, kinds: number): string {
        const own = owned?.find(e => String(e.serverId) === vo.assetId);
        if (own) return String(own.id);
        const n = Number(vo.assetId);
        return Number.isSafeInteger(n) && n > base ? String((n - base - 1) % kinds + 1) : '';
    }

    private loadRemoteIcon(url: string): Promise<SpriteFrame | null> {
        return new Promise(resolve => {
            assetManager.loadRemote<ImageAsset>(url, (err, image) => {
                if (err) console.warn(`[BackpackView] 图标加载失败: ${url}`, err);
                resolve(err || !image ? null : SpriteFrame.createWithImage(image));
            });
        });
    }

    // ================= 提示 =================

    private get root(): Node {
        return find('Canvas') ?? this.node;
    }

    private messageOf(e: unknown): string {
        return e instanceof Error ? e.message : String(e);
    }

    private toast(msg: string) {
        ToastManager.show(msg);
    }
}