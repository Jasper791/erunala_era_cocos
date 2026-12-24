import {
    _decorator, BlockInputEvents, Component, instantiate, Layout, Node, Prefab, tween, Tween, UIOpacity,
} from 'cc';
import { BlindBoxType } from '../../../../script/blindbox/BlindBoxTypes';
import type { BlindBoxRewardView } from '../../../../script/blindbox/BlindBoxTypes';
import BagServiceNet, { BagAssetType } from '../../../../serviceNet/BagServiceNet';
import type { BagAsset } from '../../../../serviceNet/BagServiceNet';
import type { EquipmentAttr } from '../../equipment/EquipmentDetail';
import { EquipmentBlindboxContent } from './EquipmentBlindboxContent';
import { PropBlindboxContent } from './PropBlindboxContent';
const { ccclass, property } = _decorator;

function hasValue(value: string | number | null | undefined): value is string | number {
    return value !== null && value !== undefined && value !== '' && String(value) !== '0';
}

/** 道具描述：介绍 + 效果值 */
function propDesc(asset: BagAsset): string {
    return [
        asset.description,
        hasValue(asset.hp) ? `生命 ${asset.hp}` : '',
        hasValue(asset.power) ? `战力 ${asset.power}` : '',
        hasValue(asset.exp) ? `经验 ${asset.exp}` : '',
    ].filter(Boolean).join('\n');
}

/** 装备主属性：优先生命，没有则用战力 */
function equipAttr(asset: BagAsset | null): EquipmentAttr | undefined {
    if (hasValue(asset?.hp)) return { name: '生命', value: `+${asset!.hp}` };
    if (hasValue(asset?.power)) return { name: '战力', value: `+${asset!.power}` };
    return undefined;
}

/**
 * 开盒结果-装备 / 道具详情，挂在 blinde-box-result-detail.prefab 根节点。
 * 先用开盒结果显示，再查 15-2 补上级别、属性和描述。
 */
@ccclass('BlindBoxResultDetail')
export class BlindBoxResultDetail extends Component {
    @property({ type: Prefab, tooltip: '装备内容 equipment-blindbox-content' })
    equipContentPrefab: Prefab | null = null;

    @property({ type: Prefab, tooltip: '道具内容 prop-blindbox-content' })
    propContentPrefab: Prefab | null = null;

    @property({ type: Node, tooltip: 'mask，点击关闭' })
    mask: Node | null = null;

    @property({ type: Node, tooltip: 'wrap，内容容器' })
    wrap: Node | null = null;

    private _view: BlindBoxRewardView | null = null;
    private _equip: EquipmentBlindboxContent | null = null;
    private _prop: PropBlindboxContent | null = null;
    /** 正在淡出 */
    private _closing = false;

    onLoad() {
        this.mask = this.mask || this.node.getChildByName('mask');
        this.wrap = this.wrap || this.node.getChildByName('wrap');
        // 内容居中显示，不使用 wrap 上的 Layout
        const layout = this.wrap?.getComponent(Layout);
        if (layout) layout.enabled = false;
        // 避免点到下面的结果页
        if (!this.getComponent(BlockInputEvents)) this.addComponent(BlockInputEvents);
        this.mask?.on(Node.EventType.TOUCH_END, this.close, this);
        if (!this._view) this.node.active = false;
    }

    onDisable() {
        this._closing = false;
        const op = this.getComponent(UIOpacity);
        if (op) Tween.stopAllByTarget(op);
    }

    /** 显示一个装备或道具奖励。调用前请先把节点添加到场景中 */
    show(view: BlindBoxRewardView) {
        this._view = view;
        this.node.active = true;
        if (!this._render(view, null)) {
            this._view = null;
            this.node.active = false;
            return;
        }
        this._closing = false;
        this._fade(0, 255);
        void this._loadAsset(view);
    }

    /** 淡出后隐藏 */
    close() {
        if (this._closing || !this.node.activeInHierarchy) return;
        this._closing = true;
        this._view = null;
        this._fade(null, 0, () => { this.node.active = false; });
    }

    /** from 传 null 表示从当前透明度开始 */
    private _fade(from: number | null, to: number, done?: () => void) {
        const op = this.getComponent(UIOpacity) ?? this.addComponent(UIOpacity)!;
        Tween.stopAllByTarget(op);
        if (from !== null) op.opacity = from;
        tween(op).to(0.2, { opacity: to }).call(() => done?.()).start();
    }

    /** 刚开出的资产可能还没同步，查不到时保留已有内容 */
    private async _loadAsset(view: BlindBoxRewardView) {
        if (!view.assetId) return;
        const type = view.type === BlindBoxType.EQUIP ? BagAssetType.Equipment : BagAssetType.Prop;
        try {
            const asset = await BagServiceNet.queryDetail(type, view.assetId);
            // 等待期间可能已关闭或换了别的奖励
            if (this.isValid && this._view === view) this._render(view, asset);
        } catch (err) {
            console.warn('[BlindBoxResultDetail] 查询详情失败，只显示开盒结果', err);
        }
    }

    /** 返回 false 表示没有对应的内容预制体 */
    private _render(view: BlindBoxRewardView, asset: BagAsset | null): boolean {
        const isEquip = view.type === BlindBoxType.EQUIP;
        if (isEquip) this._equip = this._equip ?? this._getContent(EquipmentBlindboxContent, this.equipContentPrefab);
        else this._prop = this._prop ?? this._getContent(PropBlindboxContent, this.propContentPrefab);

        if (this._equip) this._equip.node.active = isEquip;
        if (this._prop) this._prop.node.active = !isEquip;
        if (isEquip) {
            // TODO【缺字段】精炼星级、品质系数、精炼上限、耐久上限、满精炼面板比例接口还没有，有了在这里传，没传的格子会隐藏
            this._equip?.setData({
                name: view.name,
                icon: view.icon,
                rarity: asset?.rarityTier ?? view.rarity,
                attr: equipAttr(asset),
            });
            return !!this._equip;
        }
        this._prop?.setData({
            name: view.name,
            icon: view.icon,
            count: view.count,
            desc: asset ? propDesc(asset) : '',
        });
        return !!this._prop;
    }

    /** 优先用 wrap 里摆好的，没有就用预制体创建 */
    private _getContent<T extends Component>(type: new (...args: any[]) => T, prefab: Prefab | null): T | null {
        const placed = this.wrap?.getComponentInChildren(type);
        if (placed) return placed;
        if (!prefab || !this.wrap) {
            console.error(`[BlindBoxResultDetail] 请在面板上配置 ${type.name} 对应的内容预制体`);
            return null;
        }
        const node = instantiate(prefab);
        this.wrap.addChild(node);
        node.setPosition(0, 0, 0);
        return node.getComponent(type) ?? node.addComponent(type);
    }
}
