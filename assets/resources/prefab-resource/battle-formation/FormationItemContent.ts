import { _decorator, Button, Enum, Label, Node, sp, Sprite } from 'cc';
import { ElvesEnum } from '../../../common/game/elves/ElvesEnum';
import { BaseListItem } from '../popup-summary/list-pupop/BaseListItem';
import { ElveAttr, elveAttrImage, ElveAttrStyle, showSpriteImage } from '../elves/elves-item/ElveItem';
import { loadSkeleton } from '../level/PveUnit';
const { ccclass, property } = _decorator;

/** 与战斗场景一致的骨骼基础缩放 (BaseUnitComponent) */
const SPINE_SCALE = 0.18;
/** 待机动作 */
const STANDBY = 'standby_loop';

// 用法
// const item = node.getComponent(FormationItemContent)!;
// item.init({ elveId: '1', attr: ElveAttr.FIRE, power: 1200 }, 0);
// // 单独更新
// item.attr = ElveAttr.WATER;
// item.setPower(1500);
// item.setElve('2');

/** 布阵格子内容数据 */
export interface FormationItemData {
    elveId: string;              // 精灵资源编号(elves-resource 下的目录名)，决定显示哪只 spine
    attr: ElveAttr | null;       // 属性：决定 属性图标(shuxing-icon)，null 则隐藏图标
    power: number;               // 战力(power-num)
}

function makeAttrStyle(attr: ElveAttr): ElveAttrStyle {
    const style = new ElveAttrStyle();
    style.attr = attr;
    return style;
}

/**
 * 布阵格子内容 Prefab 脚本 (formation-item-content)
 * 节点结构: formation-item-content -> icon / power(shuxing-icon / power-num)
 */
@ccclass('FormationItemContent')
export class FormationItemContent extends BaseListItem<FormationItemData> {

    @property({ type: sp.Skeleton, tooltip: '精灵动画：icon 节点上的 sp.Skeleton，SkeletonData 留空，由代码按精灵加载' })
    spine: sp.Skeleton | null = null;

    @property({ tooltip: '精灵大小，1 与战斗场景的基础大小一致；站立位置直接调 icon 节点的 Position' })
    spineScale = 1.2;

    @property({ type: Sprite, tooltip: '属性图标 power/shuxing-icon，不挂则按节点名查找' })
    shuxingIcon: Sprite | null = null;

    @property({ type: Label, tooltip: '战力 power/power-num，不挂则按节点名查找' })
    powerLabel: Label | null = null;

    @property({ type: [ElveAttrStyle], tooltip: '属性 -> 图标，图标直接拖进来；没挂的按属性自动加载 property-types 下的图片' })
    attrStyles: ElveAttrStyle[] = [
        makeAttrStyle(ElveAttr.GOLD),
        makeAttrStyle(ElveAttr.WOOD),
        makeAttrStyle(ElveAttr.WATER),
        makeAttrStyle(ElveAttr.FIRE),
        makeAttrStyle(ElveAttr.EARTH),
    ];

    @property({ type: Enum(ElveAttr), visible: false })
    private _attr: ElveAttr | null = ElveAttr.FIRE;

    /** 当前属性，修改后立即切换图标；null 隐藏图标 */
    @property({ type: Enum(ElveAttr), tooltip: '当前属性：GOLD 金 / WOOD 木 / WATER 水 / FIRE 火 / EARTH 土' })
    get attr(): ElveAttr | null { return this._attr; }
    set attr(value: ElveAttr | null) {
        this._attr = value;
        if (this._data) this._data.attr = value;
        this.updateAttrIcon();
    }

    private _elveId = '';   // 正在显示或加载的精灵

    onLoad() {
        // 根节点挂了 Button 才会触发点击
        this.node.on(Button.EventType.CLICK, this.emitClick, this);
    }

    onEnable() {
        // 格子清空再上阵时节点会重新显示，从头播放待机
        this.playStandby();
    }

    onDestroy() {
        this.node?.off(Button.EventType.CLICK, this.emitClick, this);
    }

    updateContent(data: FormationItemData) {
        if (!data) return;
        void this.setElve(data.elveId);
        this.attr = data.attr;
        this.setPower(data.power);
    }

    /** 切换精灵，加载完循环播放待机动作；同一只不会重新加载 */
    async setElve(elveId: string) {
        if (this._data) this._data.elveId = elveId;
        this.bindNodes();
        const spine = this.spine;
        if (!spine) {
            console.error('[FormationItemContent] 没有挂载 spine，请在 icon 节点上添加 sp.Skeleton 并拖到脚本的 Spine 属性');
            return;
        }
        if (elveId === this._elveId) return;
        this._elveId = elveId;
        spine.node.active = false;   // 加载期间不显示上一只

        const mate = ElvesEnum[elveId];
        const data = mate ? await loadSkeleton(elveId) : null;
        // 加载期间节点已销毁，或又换了别的精灵
        if (!this.isValid || !spine.isValid || elveId !== this._elveId) return;
        if (!data) {
            console.warn('[FormationItemContent] 没有精灵的 spine 资源：', elveId);
            this._elveId = '';   // 下次刷新时重试
            return;
        }
        // 朝向与战斗里的我方一致（朝右）
        const scale = SPINE_SCALE * mate.animationScale * this.spineScale;
        spine.node.setScale(mate.animationDirection === 'right' ? scale : -scale, scale, 1);
        spine.node.active = true;
        spine.skeletonData = data;
        this.playStandby();
    }

    private playStandby() {
        const spine = this.spine;
        if (spine?.skeletonData && spine.findAnimation(STANDBY)) spine.setAnimation(0, STANDBY, true);
    }

    /** 设置战力 */
    setPower(power: number) {
        if (this._data) this._data.power = power;
        this.bindNodes();
        if (this.powerLabel) this.powerLabel.string = String(power);
    }

    private updateAttrIcon() {
        this.bindNodes();
        const sprite = this.shuxingIcon;
        if (!sprite) return;
        const frame = this.attrStyles.find(s => s?.attr === this._attr)?.iconFrame;
        // 有挂载图标时传空路径，作废还没加载完的旧图标
        showSpriteImage(sprite, frame ? '' : elveAttrImage(this._attr));
        if (frame) {
            sprite.spriteFrame = frame;
            sprite.node.active = true;
        }
    }

    /** 没挂载的节点按名字补上；节点还没执行 onLoad 时调用 init 也能生效 */
    private bindNodes() {
        const find = (path: string): Node | null => this.node.getChildByPath(path);
        if (!this.spine) this.spine = find('icon')?.getComponent(sp.Skeleton) ?? null;
        if (!this.shuxingIcon) this.shuxingIcon = find('power/shuxing-icon')?.getComponent(Sprite) ?? null;
        if (!this.powerLabel) this.powerLabel = find('power/power-num')?.getComponent(Label) ?? null;
    }
}
