import { _decorator, Component, Node, Prefab, SpriteFrame, ScrollView, instantiate, resources, isValid } from 'cc';

import { FilterTabs } from '../../resources/prefab-resource/filter-tabs/FilterTabs';
import { EquipmentItem } from '../../resources/prefab-resource/equipment/EquipmentItem';
import { EquipmentDetail, EquipmentAttr } from '../../resources/prefab-resource/equipment/EquipmentDetail';
import { PropItem } from '../../resources/prefab-resource/prop/PropItem';
import { PropUsePop } from '../../resources/prefab-resource/prop/PropUsePop';

import { BackpackTab, MockData, PropVO, EquipmentVO } from './MockData';

const { ccclass, property } = _decorator;

/**
 * 详情 / 使用弹窗需要的额外字段。
 * 如果 MockData 里的 PropVO / EquipmentVO 已经有这些字段，可以直接删掉这两个类型，
 * 并把下面的 PropVOEx / EquipmentVOEx 换回 PropVO / EquipmentVO。
 */
type PropVOEx = PropVO & { desc?: string };
type EquipmentVOEx = EquipmentVO & {
    desc?: string;
    typeName?: string;        // 装备类型文案（手套等）
    attrs?: EquipmentAttr[];  // 基础属性
    equipped?: boolean;       // 是否已穿戴
};

/** 标签页配置：想加"全部 / 精灵"等，在这里追加并在 refresh() 里处理即可 */
const TAB_CONFIG: { title: string; type: BackpackTab }[] = [
    { title: '道具', type: BackpackTab.Prop },
    { title: '装备', type: BackpackTab.Equipment },
];

@ccclass('BackpackView')
export class BackpackView extends Component {
    @property({ type: Prefab, tooltip: '道具格子预制体（挂 PropItem）' })
    propItemPrefab: Prefab = null!;

    @property({ type: Prefab, tooltip: '装备格子预制体（挂 EquipmentItem）' })
    equipmentItemPrefab: Prefab = null!;

    @property({ type: ScrollView, tooltip: '背包列表的 ScrollView' })
    scrollView: ScrollView | null = null;

    @property({ type: Node, tooltip: '列表容器（ScrollView 的 content，需挂 Layout 做网格）' })
    contentNode: Node | null = null;

    @property({ type: Node, tooltip: '空数据时的提示节点' })
    emptyTipNode: Node | null = null;

    @property({ type: PropUsePop, tooltip: '道具使用弹窗（场景里的 PropUsePop 节点，默认可隐藏）' })
    propUsePop: PropUsePop | null = null;

    @property({ type: EquipmentDetail, tooltip: '装备详情弹窗（场景里的 EquipmentDetail 节点，默认可隐藏）' })
    equipmentDetail: EquipmentDetail | null = null;

    private _currentTab: BackpackTab | null = null;
    private _renderToken = 0;                                   // 防止快速切换标签时旧请求覆盖新结果
    private _iconCache = new Map<string, SpriteFrame | null>(); // 图标缓存

    start() {
        // 弹窗初始隐藏
        if (this.propUsePop) this.propUsePop.node.active = false;
        if (this.equipmentDetail) this.equipmentDetail.node.active = false;

        this.initFilterTabs();
        this.setFilter(TAB_CONFIG[0].type);   // 已处理重复调用，不会重复渲染
    }

    onDestroy() {
        this._renderToken++;   // 让还在等待中的异步结果作废
    }

    /** 筛选标签: 道具 / 装备 */
    private initFilterTabs() {
        const node = this.node.getChildByName('filter-tabs');
        const tabs = node?.getComponent(FilterTabs);
        if (!tabs) {
            console.error('[BackpackView] 找不到 filter-tabs 节点或 FilterTabs 组件');
            return;
        }
        tabs.setTabs(
            TAB_CONFIG.map(cfg => ({
                title: cfg.title,
                type: cfg.type,
                onClick: () => this.setFilter(cfg.type),
            })),
            0,
        );
    }

    /** 切换分类（同一分类重复点击不会重复刷新） */
    setFilter(tab: BackpackTab) {
        if (this._currentTab === tab) return;
        this._currentTab = tab;
        this.closePopups();
        this.refresh();
    }

    /** 手动刷新当前分类（比如从服务器重新拉取数据后） */
    async refresh() {
        const tab = this._currentTab;
        if (tab === null || !this.contentNode) return;

        const token = ++this._renderToken;
        this.clearContent();
        this.setEmpty(false);

        try {
            if (tab === BackpackTab.Prop) {
                const list = await MockData.fetchProps();
                if (token !== this._renderToken) return;
                this.renderProps(list);
            } else {
                const list = await MockData.fetchEquipments();
                if (token !== this._renderToken) return;
                this.renderEquipments(list);
            }
        } catch (e) {
            console.error('[BackpackView] 加载背包数据失败', e);
            if (token === this._renderToken) this.setEmpty(true);
        }
    }

    // ================= 渲染 =================

    private renderProps(list: PropVO[]) {
        this.setEmpty(list.length === 0);
        if (!this.propItemPrefab) {
            console.error('[BackpackView] 未配置 propItemPrefab');
            return;
        }
        for (const vo of list) {
            const node = instantiate(this.propItemPrefab);
            node.parent = this.contentNode!;
            const item = node.getComponent(PropItem);
            if (!item) continue;

            item.setData({ id: vo.id, quality: vo.quality, count: vo.count });
            item.setClickCallback(it => this.onPropClick(it, vo));

            this.loadIcon(vo.iconPath).then(frame => {
                if (frame && isValid(item.node) && item.icon) item.icon.spriteFrame = frame;
            });
        }
        this.scrollView?.scrollToTop();
    }

    private renderEquipments(list: EquipmentVO[]) {
        this.setEmpty(list.length === 0);
        if (!this.equipmentItemPrefab) {
            console.error('[BackpackView] 未配置 equipmentItemPrefab');
            return;
        }
        for (const vo of list) {
            const node = instantiate(this.equipmentItemPrefab);
            node.parent = this.contentNode!;
            const item = node.getComponent(EquipmentItem);
            if (!item) continue;

            // 背包里只是查看，不需要勾选
            item.setData({ id: vo.id, level: vo.level, stars: vo.stars, checkable: false });
            item.setClickCallback(it => this.onEquipmentClick(it, vo));

            this.loadIcon(vo.iconPath).then(frame => {
                if (frame && isValid(item.node) && item.equipmentIcon) item.equipmentIcon.spriteFrame = frame;
            });
        }
        this.scrollView?.scrollToTop();
    }

    private clearContent() {
        const content = this.contentNode;
        if (!content) return;
        // 拷贝一份再销毁，避免遍历时修改 children
        [...content.children].forEach(child => child.destroy());
    }

    /** 空数据：显示提示、隐藏列表 */
    private setEmpty(empty: boolean) {
        if (this.emptyTipNode) this.emptyTipNode.active = empty;
        if (this.scrollView) this.scrollView.node.active = !empty;
    }

    // ================= 点击事件 =================

    /** 点击道具：打开使用弹窗 */
    private async onPropClick(item: PropItem, voBase: PropVO) {
        const vo = voBase as PropVOEx;
        if (!this.propUsePop) {
            console.warn('[BackpackView] 未配置 propUsePop');
            return;
        }
        const icon = await this.loadIcon(vo.iconPath);
        if (!isValid(this.node)) return;

        this.propUsePop.openPop(
            {
                id: vo.id,
                name: vo.name,
                desc: vo.desc ?? '',
                count: vo.count,
                quality: vo.quality,
                icon,
            },
            (_data, useCount) => this.onPropUsed(item, vo, useCount),
        );
    }

    /** 道具使用完成：更新数量，用完则移除格子 */
    private onPropUsed(item: PropItem, vo: PropVOEx, useCount: number) {
        console.log(`[BackpackView] 使用道具: ${vo.name} x${useCount}`);
        // TODO: 这里调用服务器 / 数据层真正扣除道具；成功后再更新界面

        vo.count = Math.max(0, vo.count - useCount);
        if (!isValid(item.node)) return;

        if (vo.count <= 0) {
            item.node.destroy();
            const remain = this.contentNode?.children.filter(c => c !== item.node).length ?? 0;
            this.setEmpty(remain === 0);
        } else {
            item.setCount(vo.count);
        }
    }

    /** 点击装备：打开装备详情弹窗 */
    private async onEquipmentClick(_item: EquipmentItem, voBase: EquipmentVO) {
        const vo = voBase as EquipmentVOEx;
        if (!this.equipmentDetail) {
            console.warn('[BackpackView] 未配置 equipmentDetail');
            return;
        }
        const icon = await this.loadIcon(vo.iconPath);
        if (!isValid(this.node)) return;

        this.equipmentDetail.setEquipCallback(() => this.onEquipToggle(vo));
        this.equipmentDetail.show({
            id: vo.id,
            name: vo.name,
            type: vo.typeName ?? '',
            desc: vo.desc ?? '',
            icon,
            level: vo.level,
            stars: vo.stars,
            attrs: vo.attrs ?? [],
            equipped: vo.equipped ?? false,
        });
    }

    /** 穿戴 / 卸下 */
    private onEquipToggle(vo: EquipmentVOEx) {
        vo.equipped = !vo.equipped;
        console.log(`[BackpackView] ${vo.equipped ? '穿戴' : '卸下'}装备: ${vo.name}`);
        // TODO: 这里调用服务器 / 数据层真正穿戴或卸下装备
        this.equipmentDetail?.hide();
    }

    /** 关闭所有弹窗（切换标签时调用） */
    private closePopups() {
        if (this.propUsePop?.node.active) this.propUsePop.closePop();
        if (this.equipmentDetail?.node.active) this.equipmentDetail.hide();
    }

    // ================= 图标加载 =================

    /** 从 resources 加载图标，带缓存；失败返回 null（保留预制体默认图） */
    private loadIcon(path: string): Promise<SpriteFrame | null> {
        if (this._iconCache.has(path)) {
            return Promise.resolve(this._iconCache.get(path)!);
        }
        return new Promise(resolve => {
            resources.load(path, SpriteFrame, (err, frame) => {
                const result = err ? null : frame;
                this._iconCache.set(path, result);
                resolve(result);
            });
        });
    }
}
