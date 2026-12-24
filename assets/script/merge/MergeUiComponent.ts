import { _decorator, Component, Node, Prefab, Layout, Button, Label, NodeEventType, find, UITransform, Color, UIOpacity, Sprite, Widget, director, Size, SpriteFrame, instantiate } from 'cc';
import { ElveItem, ElveLevel, ElveData } from "../../resources/prefab-resource/elves/elves-item/ElveItem";
import { elvesAttrOf } from '../elves/ElvesView';
import { PreLoadingManager } from "../../resources/prefab-resource/pre-loading/PreLoadingManager";
import { util } from '../../common/util/Util';
import { getConfig } from '../../common/Config';
import ElvesServiceNet from '../../serviceNet/ElvesServiceNet';
import ChainBizManager from '../../serviceNet/chain/ChainBizManager';
import { BaseTeamCharacterComponent } from '../common/BaseTeamCharacterComponent';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';

const { ccclass, property } = _decorator;

const ACTION_AVAILABLE = 0;
const ACTION_MINING = 1;
const ACTION_MARKET = 2;
const ACTION_BATTLE = 3;
const ACTION_CHALLENGE = 4;
const ACTION_STATIONED = 5;
const ACTION_BREEDING = 6;
const ACTION_CHAIN_PENDING = 10;

/** 阵营文案 → CategoryFilters.keys 里的 key（与 ElvesScene 保持一致） */
const CAMP_TO_KEY: Record<string, string> = {
    '普通 ORDINARY': 'ordinary',
    '神圣 SACRED': 'sacred',
    '深渊 ABYSS': 'abyss',
    '机械 MACHINE': 'machine',
    '自然 NATURE': 'nature',
    '暗夜 DARK': 'dark',
};

function extraAction(extra: any): number {
    if (!extra) return ACTION_AVAILABLE;
    const a = extra.action;
    return a == null ? ACTION_AVAILABLE : a;
}

function actionLabel(action: number): string | null {
    switch (action) {
        case ACTION_MINING: return '⛏️挖矿';
        case ACTION_MARKET: return '🏪商店';
        case ACTION_BATTLE: return '⚔️战斗中';
        case ACTION_CHALLENGE: return '🏆挑战榜';
        case ACTION_STATIONED: return '🛡️驻守';
        case ACTION_BREEDING: return '🥚繁殖中';
        case ACTION_CHAIN_PENDING: return '⏳上链中';
        default: return null;
    }
}

function isMergeableAction(action: number): boolean {
    return action === ACTION_AVAILABLE;
}

interface PoolEntry {
    elves: any;
    avatarNode: Node;
    itemComp: ElveItem;
    pending: boolean;
    category: string;
    seatCloneNode?: Node;
    seatCloneComp?: ElveItem;
    inSeat: boolean;
}

@ccclass('MergeUiComponent')
export class MergeUiComponent extends Component {

    static ensureAutoBound() {
        if (MergeUiComponent._injectNow()) return;
        let retry = 0;
        const timer = setInterval(() => {
            retry++;
            if (MergeUiComponent._injectNow() || retry > 20) clearInterval(timer);
        }, 100);
    }

    private static _injectNow(): boolean {
        const cur = director.getScene()?.name;
        if (cur !== 'Merge') return false;

        const canvas = find('Canvas');
        if (!canvas) {
            console.warn('[MergeUi] Canvas 未找到');
            return false;
        }

        const existing = canvas.getComponent(MergeUiComponent);
        if (existing) {
            console.log('[MergeUi] Canvas 已有 MergeUiComponent');
            return true;
        }

        const mainPage = canvas.getChildByName('MainPage');
        const target = mainPage ?? canvas;
        if (target.getComponent(MergeUiComponent)) return true;

        try {
            target.addComponent(MergeUiComponent);
            console.log('[MergeUi] 成功注入到', target === canvas ? 'Canvas' : 'Canvas/MainPage');
            return true;
        } catch (e: any) {
            console.error('[MergeUi] addComponent 失败:', e?.message || e);
            return false;
        }
    }

    @property(Node) seatItem1: Node = null!;
    @property(Node) seatItem2: Node = null!;
    @property(Node) mergeBtnNode: Node = null!;
    @property(Label) mergeBtnLabel: Label = null!;
    @property(Node) cancelBtnNode: Node = null!;
    @property({ type: CategoryFilters, tooltip: 'category-filters 节点（挂 CategoryFilters 脚本）' })
    categoryFilters: CategoryFilters | null = null;

    private poolContent: Node = null!;
    private poolLayout: Layout = null!;
    private poolEntries: Map<string, PoolEntry> = new Map();
    private _currentFilterKey = 'all';

    private seat1Entry: PoolEntry | null = null;
    private seat2Entry: PoolEntry | null = null;

    protected start() {
        const baseComp = this.node.getComponent(BaseTeamCharacterComponent);
        if (baseComp) {
            baseComp.enabled = false;
            console.log('[MergeUi] 已禁用 BaseTeamCharacterComponent（MergeCharacterComponent）');
        }

        console.log('[MergeUi] start() node.name="' + this.node.name + '" childCount=' + this.node.children.length);
        this.bindSceneNodes();
        this.bindSeatClick();
        this.bindButtons();

        // 订阅分类过滤事件
        if (this.categoryFilters) {
            this._currentFilterKey = this.categoryFilters.currentKey || 'all';
            this.categoryFilters.events.on(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
            console.log('[MergeUi] categoryFilters 已绑定，当前 key=' + this._currentFilterKey);
        }

        const loading = PreLoadingManager.instance;
        (async () => {
            console.log('[MergeUi] 开始加载精灵...');
            try {
                await loading.show('加载精灵列表...');
                console.log('[MergeUi] loading.show 完成，开始 queryElvesAll');
                await ElvesServiceNet.queryElvesAll();
                console.log('[MergeUi] queryElvesAll 完成，开始 rerender');
                await this.rerender();
                console.log('[MergeUi] rerender 完成');
            } catch (e: any) {
                console.error('[MergeUi] 加载精灵异常:', e?.message || e);
            } finally {
                await loading.hide();
            }
            this.updateMergeBtn();
        })();
    }

    protected onDestroy() {
        this.categoryFilters?.events?.off(CategoryFilters.EVENT_CHANGE, this.onCategoryChange, this);
    }

    private _findDescendant(root: Node, name: string): Node | null {
        if (!root?.isValid) return null;
        if (root.name === name) return root;
        for (const child of root.children) {
            const r = this._findDescendant(child, name);
            if (r) return r;
        }
        return null;
    }

    private _waitAndBind() {
        const root = this.node;
        if (root.children.length === 0) {
            console.warn('[MergeUi] Prefab 子节点还没实例化，延迟重试...');
            setTimeout(() => this.bindSceneNodes(), 100);
            return;
        }

        console.log('[MergeUi] root.children:', root.children.map(c => c.name).join(', '));

        let contentNode = this._findDescendant(root, 'content');
        if (!contentNode) contentNode = this._findDescendant(root, 'ScrollView');
        if (!contentNode) {
            console.error('[MergeUi] 找不到 content 节点！');
            return;
        }

        this.poolContent = contentNode;
        this.poolLayout = this.poolContent.getComponent(Layout) ?? this.poolContent.addComponent(Layout);
        this.poolLayout.type = Layout.Type.GRID;
        this.poolLayout.resizeMode = Layout.ResizeMode.CONTAINER;
        this.poolLayout.cellSize = new Size(140, 140);
        this.poolLayout.spacingX = 20;
        this.poolLayout.spacingY = 20;
        this.poolLayout.paddingTop = 15;
        this.poolLayout.paddingBottom = 15;
        this.poolLayout.paddingLeft = 15;
        this.poolLayout.paddingRight = 15;
        this.poolLayout.startAxis = Layout.AxisDirection.HORIZONTAL;
        console.log('[MergeUi] poolContent OK:', this.poolContent.name, 'parent=', this.poolContent.parent?.name);
    }

    private bindSceneNodes() {
        this._waitAndBind();

        if (!this.seatItem1 || !this.seatItem2) {
            const seatsNode = find('Canvas/seat-section/seats')
                ?? find('seat-section/seats')
                ?? this._findDescendant(this.node, 'seats');
            if (seatsNode) {
                if (!this.seatItem1) this.seatItem1 = seatsNode.getChildByName('seat-item-1');
                if (!this.seatItem2) this.seatItem2 = seatsNode.getChildByName('seat-item-2');
                console.log('[MergeUi] seats OK seat1=', !!this.seatItem1, 'seat2=', !!this.seatItem2);
            }
        }

        if (!this.cancelBtnNode) {
            this.cancelBtnNode = find('Canvas/seat-section/cancel-btn')
                ?? find('seat-section/cancel-btn')
                ?? this._findDescendant(this.node, 'cancel-btn');
            if (this.cancelBtnNode) console.log('[MergeUi] cancelBtn OK');
        }

        if (!this.mergeBtnNode) {
            this.mergeBtnNode = find('Canvas/strengthen-integration-btn')
                ?? find('strengthen-integration-btn')
                ?? this._findDescendant(this.node, 'strengthen-integration-btn');
            if (this.mergeBtnNode) console.log('[MergeUi] mergeBtn OK');
        }

        const lblNode = this.mergeBtnNode?.getChildByName('Label');
        if (lblNode) this.mergeBtnLabel = lblNode.getComponent(Label) ?? lblNode.addComponent(Label);

        // 自动查找 category-filters 节点
        if (!this.categoryFilters) {
            const filtersNode = find('Canvas/category-filters')
                ?? find('category-filters')
                ?? this._findDescendant(this.node, 'category-filters');
            if (filtersNode) {
                this.categoryFilters = filtersNode.getComponent(CategoryFilters);
                if (this.categoryFilters) console.log('[MergeUi] categoryFilters OK');
            }
        }
    }

    private bindSeatClick() {
    }

    private bindButtons() {
        this.mergeBtnNode?.on(NodeEventType.TOUCH_END, () => this.onMergeClick(), this);
        this.cancelBtnNode?.on(NodeEventType.TOUCH_END, () => {
            this.clearAllSeats();
        }, this);
    }

    public async rerender() {
        if (!this.poolContent?.isValid) return;

        this.clearAllSeats();

        for (const e of this.poolEntries.values()) {
            if (e.avatarNode?.isValid) e.avatarNode.destroy();
        }
        this.poolEntries.clear();
        this.poolContent.removeAllChildren();

        const config = getConfig();
        const allElves = config.userData?.elves ?? [];
        if (allElves.length === 0) {
            console.warn('[MergeUi] 当前钱包地址没有精灵');
            return;
        }

        console.log('[MergeUi] 精灵数据示例:', JSON.stringify(allElves[0], null, 2));

        const prefab = await util.resource.loadResource("prefab-resource/elves-item/ElveItem", Prefab);
        if (!prefab || !this.poolContent?.isValid) return;

        for (const elves of allElves) {
            const serverId = String(elves.serverId ?? elves.id);
            const avatarNode = await util.resource.createNodeByPrefab(prefab);
            if (!avatarNode?.isValid || !this.poolContent?.isValid) return;

            this.poolContent.addChild(avatarNode);
            const itemComp = avatarNode.getComponent(ElveItem);
            if (itemComp) {
                const elveData = await this._toElveData(elves);
                itemComp.init(elveData);
            }

            // 计算精灵阵营 category
            const mateData = ElvesEnum[elves.id];
            const camp: string = mateData?.camp || '';
            const category = CAMP_TO_KEY[camp] || 'all';

            const entry: PoolEntry = { elves, avatarNode, itemComp: itemComp, pending: false, category };
            this.poolEntries.set(serverId, entry);

            avatarNode.on(NodeEventType.TOUCH_END, () => {
                this.onPoolEntryClick(entry);
            }, this);

            this.applyEntryVisual(entry);
        }

        // 初始应用过滤
        this.applyFilter();
        this.poolLayout?.updateLayout();
    }

    /** 按当前分类 key 显示/隐藏精灵卡片 */
    private applyFilter() {
        if (!this.poolContent?.isValid) return;
        this.poolEntries.forEach((entry) => {
            if (!entry.avatarNode?.isValid) return;
            const visible = this._currentFilterKey === 'all' || entry.category === this._currentFilterKey;
            entry.avatarNode.active = visible;
        });
        this.poolLayout?.updateLayout();
    }

    /** category-filters 选中变化 */
    private onCategoryChange(_index: number, key: string) {
        this._currentFilterKey = key;
        console.log('[MergeUi] 切换分类：' + key);
        this.applyFilter();
    }

    private async _toElveData(elves: any): Promise<ElveData> {
        const star = elves.star ?? 1;
        let level: ElveLevel;
        if (star >= 10) level = ElveLevel.SS;
        else if (star >= 8) level = ElveLevel.S_PLUS;
        else if (star >= 5) level = ElveLevel.S;
        else if (star >= 3) level = ElveLevel.A;
        else level = ElveLevel.B;

        const attr = elvesAttrOf(elves.extra?.attr ?? elves.attr);

        let icon: SpriteFrame | undefined;
        try {
            const resourceId = elves.id;
            if (resourceId) {
                icon = await util.resource.loadResource<SpriteFrame>(
                    `elves-resource/${resourceId}/avatar/spriteFrame`,
                    SpriteFrame,
                );
            }
        } catch (e) {
            console.warn('[MergeUi] 加载精灵头像失败 id=' + elves.id, e);
        }

        return {
            id: Number(elves.serverId ?? elves.id) || 0,
            name: elves.extra?.name ?? String(elves.id ?? ''),
            level,
            attr,
            num: Number(elves.lv ?? 0),
            icon,
            isFight: false,
        };
    }

    private applyEntryVisual(entry: PoolEntry) {
        const action = entry.pending ? ACTION_CHAIN_PENDING : extraAction(entry.elves.extra);
        const disable = !isMergeableAction(action);
        const label = disable ? actionLabel(action) : null;

        entry.itemComp?.setStatusLabel(label);
    }

    private highlightPoolEntry(entry: PoolEntry, highlighted: boolean) {
        if (!entry?.avatarNode?.isValid) return;
        entry.itemComp?.setSelected(highlighted);

        let op = entry.avatarNode.getComponent(UIOpacity);
        if (!op) op = entry.avatarNode.addComponent(UIOpacity);
        op.opacity = highlighted ? 200 : 255;
    }

    private onPoolEntryClick(entry: PoolEntry) {
        if (!entry?.avatarNode?.isValid) return;

        const action = entry.pending ? ACTION_CHAIN_PENDING : extraAction(entry.elves.extra);
        if (!isMergeableAction(action)) {
            if (entry.pending) {
                util.message.confirmData(this.node, { message: '⏳ 此精灵正在上链中，请稍候' });
            }
            return;
        }

        if (entry.inSeat) return;

        if (this.seat1Entry == null) {
            this.cloneEntryToSeat(entry, this.seatItem1);
            this.seat1Entry = entry;
        } else if (this.seat2Entry == null) {
            this.cloneEntryToSeat(entry, this.seatItem2);
            this.seat2Entry = entry;
        } else {
            util.message.confirmData(this.node, { message: '两个槽位已满，请先点击槽位取消选中' });
            return;
        }

        this.highlightPoolEntry(entry, true);
        this.updateMergeBtn();
    }

    private cloneEntryToSeat(entry: PoolEntry, seatNode: Node) {
        if (!seatNode || !entry?.avatarNode?.isValid) return;

        const placeholder = seatNode.getChildByName('placehoder-icon');
        if (placeholder) placeholder.active = false;

        const clone = instantiate(entry.avatarNode);
        clone.setPosition(0, 0, 0);
        const seatSize = seatNode.getComponent(UITransform);
        if (seatSize) {
            const at = clone.getComponent(UITransform);
            if (at) at.setContentSize(seatSize.width, seatSize.height);
        }
        clone.setSiblingIndex(999);
        seatNode.addChild(clone);

        const cloneComp = clone.getComponent(ElveItem);
        if (cloneComp) {
            cloneComp.setSelected(false);
            cloneComp.setStatusLabel(null);
        }

        clone.off(NodeEventType.TOUCH_END);
        seatNode.on(NodeEventType.TOUCH_END, () => {
            this.onSeatClick(seatNode);
        }, this);

        entry.seatCloneNode = clone;
        entry.seatCloneComp = cloneComp;
        entry.inSeat = true;
    }

    private onSeatClick(seatNode: Node) {
        if (seatNode === this.seatItem1 && this.seat1Entry) {
            this.removeSeatClone(this.seat1Entry, this.seatItem1);
            this.seat1Entry = null;
        } else if (seatNode === this.seatItem2 && this.seat2Entry) {
            this.removeSeatClone(this.seat2Entry, this.seatItem2);
            this.seat2Entry = null;
        }
        this.updateMergeBtn();
    }

    private removeSeatClone(entry: PoolEntry, seatNode: Node) {
        if (!entry) return;

        if (entry.seatCloneNode?.isValid) {
            entry.seatCloneNode.destroy();
        }
        entry.seatCloneNode = undefined;
        entry.seatCloneComp = undefined;
        entry.inSeat = false;

        if (seatNode?.isValid) {
            const placeholder = seatNode.getChildByName('placehoder-icon');
            if (placeholder) placeholder.active = true;
        }

        this.highlightPoolEntry(entry, false);
    }

    private clearAllSeats() {
        if (this.seat1Entry) { this.removeSeatClone(this.seat1Entry, this.seatItem1); this.seat1Entry = null; }
        if (this.seat2Entry) { this.removeSeatClone(this.seat2Entry, this.seatItem2); this.seat2Entry = null; }
    }

    private refreshPoolVisual() {
        for (const e of this.poolEntries.values()) {
            if (e.inSeat) continue;
            this.applyEntryVisual(e);
        }
    }

    private updateMergeBtn() {
        const ready = this.seat1Entry != null && this.seat2Entry != null;
        const btn = this.mergeBtnNode?.getComponent(Button);
        if (btn) btn.interactable = ready;
        if (this.mergeBtnLabel) {
            if (ready) this.mergeBtnLabel.string = '开始融合 ✨';
            else if (this.seat1Entry) this.mergeBtnLabel.string = '再选 1 只';
            else this.mergeBtnLabel.string = '选 2 只精灵';
        }
    }

    public async onMergeClick() {
        if (!this.seat1Entry || !this.seat2Entry) {
            util.message.confirmData(this.node, { message: '请选 2 只精灵' });
            return;
        }
        if (this.seat1Entry === this.seat2Entry) {
            util.message.confirmData(this.node, { message: '两只精灵不能相同' });
            return;
        }

        const kept = this.seat1Entry;
        const consumed = this.seat2Entry;
        if (kept.pending || consumed.pending) {
            util.message.confirmData(this.node, { message: '精灵正在上链中，请稍候' });
            return;
        }

        const loading = PreLoadingManager.instance;
        await loading.show('发起融合交易...');
        try {
            await this.markPending(kept, consumed);
            this.clearSeatVisualOnly(kept, this.seatItem1);
            this.clearSeatVisualOnly(consumed, this.seatItem2);
            kept.inSeat = false;
            consumed.inSeat = false;
            this.seat1Entry = null;
            this.seat2Entry = null;
            this.refreshPoolVisual();
            this.updateMergeBtn();

            const keptId = String(kept.elves.serverId ?? kept.elves.id);
            const consumedId = String(consumed.elves.serverId ?? consumed.elves.id);

            await ChainBizManager.instance.send(
                'ElvesService',
                'mergeElves',
                [keptId, consumedId],
                { businessTag: 'merge_elves' },
            );

            await ElvesServiceNet.queryElvesAll();
            await this.rerender();
        } catch (err: any) {
            console.error('[MergeUi] 融合失败:', err);
            await util.message.confirmData(this.node, {
                message: '融合失败: ' + (err?.message ?? err),
            });
            await this.unmarkPending(kept, consumed);
            await this.rerender();
        } finally {
            await loading.hide();
        }
    }

    private async markPending(...es: PoolEntry[]) {
        for (const e of es) {
            e.pending = true;
            if (e.elves.extra != null) e.elves.extra.action = ACTION_CHAIN_PENDING;
        }
    }

    private async unmarkPending(...es: PoolEntry[]) {
        for (const e of es) {
            e.pending = false;
            if (e.elves.extra != null && e.elves.extra.action === ACTION_CHAIN_PENDING) {
                delete e.elves.extra.action;
            }
        }
    }

    private clearSeatVisualOnly(entry: PoolEntry, seatNode: Node) {
        if (!entry) return;
        if (entry.seatCloneNode?.isValid) {
            entry.seatCloneNode.destroy();
        }
        entry.seatCloneNode = undefined;
        entry.seatCloneComp = undefined;

        if (seatNode?.isValid) {
            const placeholder = seatNode.getChildByName('placehoder-icon');
            if (placeholder) placeholder.active = true;
        }

        if (entry?.avatarNode?.isValid) {
            entry.itemComp?.setSelected(false);
            entry.itemComp?.setStatusLabel('⏳上链中');
        }
    }

    public async goHome() {
        await util.scene.home();
    }
}

const _mergeEv = (director as any).EVENT_AFTER_SCENE_LAUNCH || 'director.EVENT_AFTER_SCENE_LAUNCH';
director.on(_mergeEv, () => {
    console.log('[MergeUi] EVENT_AFTER_SCENE_LAUNCH 触发');
    MergeUiComponent.ensureAutoBound();
});
console.log('[MergeUi] 模块加载完成，已注册场景监听');