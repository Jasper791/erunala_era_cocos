/*
 * 【新增 2026-12-23】PVE 关卡
 * - 关卡里的单个精灵（骨骼动画、血条）和双方站位，挑战页、战斗页共用
 * - 挂载：不用挂，由代码创建
 * - 状态：未测试
 */
import { _decorator, Color, Component, Graphics, isValid, Node, resources, sp } from 'cc';
import { getConfig } from '../../../common/Config';
import { ElvesEnum } from '../../../common/game/elves/ElvesEnum';
import type { PveFighter } from '../../../serviceNet/PveStageServiceNet';

const { ccclass } = _decorator;

/** 与战斗场景一致的骨骼基础缩放 (BaseUnitComponent) */
const SPINE_SCALE = 0.18;
/** 单独一个单位 (精英 / BOSS) 的放大倍数 */
const SINGLE_SCALE = 1.3;
/** 每列最多几个单位 */
const ROWS = 3;
/** 第一列离中线的距离、列间距上限、最外列离边缘的距离 */
const FIRST_COL_X = 80;
const MAX_COL_GAP = 110;
const EDGE = 40;

const HP_WIDTH = 80;
const HP_HEIGHT = 10;
/** 血条离脚底的高度 (缩放为 1 时) */
const HP_Y = 190;
const HP_BACK = new Color(0, 0, 0, 160);
const HP_SELF = new Color(46, 204, 113, 255);
const HP_ENEMY = new Color(231, 76, 60, 255);

export type PveUnitAnimation = 'standby_loop' | 'attack' | 'hit' | 'skill1' | 'skill2' | 'win_loop';

/** 单位的站位, 坐标为脚底位置 */
export interface PveUnitSlot {
    fighter: PveFighter;
    isEnemy: boolean;
    x: number;
    y: number;
    scale: number;
}

export interface ArrangeOptions {
    /** 场地宽度 */
    width: number;
    rowGap: number;
    /** 中间一排的 y */
    centerY?: number;
    scale: number;
}

/** 我方在左, 敌方在右, 从中线向两侧排列, 每列最多 3 个并垂直居中; 返回值按从后到前排序 */
export function arrangeUnits(players: PveFighter[], enemies: PveFighter[], options: ArrangeOptions): PveUnitSlot[] {
    const half = options.width / 2;
    const side = (fighters: PveFighter[], isEnemy: boolean) => {
        const cols = Math.ceil(fighters.length / ROWS);
        const gap = cols > 1 ? Math.min(MAX_COL_GAP, (half - FIRST_COL_X - EDGE) / (cols - 1)) : 0;
        const single = fighters.length === 1;
        return fighters.map((fighter, i): PveUnitSlot => {
            const col = Math.floor(i / ROWS);
            const count = Math.min(ROWS, fighters.length - col * ROWS);
            const x = single ? half / 2 : FIRST_COL_X + col * gap;
            return {
                fighter,
                isEnemy,
                x: isEnemy ? x : -x,
                y: (options.centerY ?? 0) + ((count - 1) / 2 - i % ROWS) * options.rowGap,
                scale: options.scale * (single ? SINGLE_SCALE : 1),
            };
        });
    };
    return [...side(players, false), ...side(enemies, true)].sort((a, b) => b.y - a.y);
}

/** 骨骼文件: elves-resource/1/001 */
export function loadSkeleton(id: string): Promise<sp.SkeletonData | null> {
    const path = `elves-resource/${id}/${`00${id}`.slice(-3)}`;
    return new Promise(resolve => {
        resources.load(path, sp.SkeletonData, (err, data) => {
            if (err) console.warn('[PveUnit] 精灵骨骼加载失败:', path, err);
            resolve(err ? null : data);
        });
    });
}

/**
 * 关卡里的一个精灵, 挑战页和战斗页共用; 用 PveUnit.create 创建, 不用挂到预制体上
 */
@ccclass('PveUnit')
export class PveUnit extends Component {
    slot: PveUnitSlot = null!;
    /** 飘字挂在这里 */
    textRoot: Node = null!;

    private _spine: Node = null!;
    private _skeleton: sp.Skeleton | null = null;
    private _hpBar: Graphics | null = null;
    private _hp = 0;
    private _maxHp = 0;
    /** 整体播放倍速 */
    private _speed = 1;
    /** 当前动作自身的倍速, 用于压缩过长的动作 */
    private _rate = 1;

    static create(root: Node, slot: PveUnitSlot, showHp = false): PveUnit {
        const child = (parent: Node, name: string) => {
            const node = new Node(name);
            node.layer = root.layer;
            parent.addChild(node);
            return node;
        };
        const node = child(root, slot.fighter.uid);
        node.setPosition(slot.x, slot.y, 0);
        const unit = node.addComponent(PveUnit);
        unit.slot = slot;
        unit._spine = child(node, 'spine');
        const hpNode = child(node, 'hp');
        hpNode.setPosition(0, HP_Y * slot.scale, 0);
        if (showHp) unit._hpBar = hpNode.addComponent(Graphics);
        unit.textRoot = child(node, 'text');
        unit.textRoot.setPosition(0, HP_Y * slot.scale * 0.6, 0);
        unit.setHp(slot.fighter.hp, slot.fighter.maxHp);
        void unit.load();
        return unit;
    }

    get isDead(): boolean {
        return this._maxHp > 0 && this._hp <= 0;
    }

    /** 血量为 0 时隐藏 */
    setHp(hp: number | string, maxHp: number | string = this._maxHp) {
        this._hp = Math.max(0, Number(hp) || 0);
        this._maxHp = Number(maxHp) || 0;
        this.node.active = !this.isDead;
        this.drawHp();
    }

    setSpeed(speed: number) {
        this._speed = speed;
        this.applyTimeScale();
    }

    /** 播放一次动作后回到待机, 返回 1 倍速下的时长; 超过 maxSeconds 时加速播完 */
    play(name: PveUnitAnimation, maxSeconds: number): number {
        const duration = this._skeleton?.findAnimation(name)?.duration ?? 0;
        if (!duration) return 0;
        this._rate = Math.max(1, duration / maxSeconds);
        this.applyTimeScale();
        this._skeleton!.setAnimation(0, name, false);
        return duration / this._rate;
    }

    /** 循环播放 */
    loop(name: PveUnitAnimation) {
        this._rate = 1;
        this.applyTimeScale();
        if (this._skeleton?.findAnimation(name)) this._skeleton.setAnimation(0, name, true);
    }

    private applyTimeScale() {
        if (this._skeleton) this._skeleton.timeScale = this._speed * this._rate;
    }

    private drawHp() {
        const bar = this._hpBar;
        if (!bar) return;
        const rate = this._maxHp > 0 ? Math.min(1, this._hp / this._maxHp) : 0;
        bar.clear();
        bar.fillColor = HP_BACK;
        bar.rect(-HP_WIDTH / 2, 0, HP_WIDTH, HP_HEIGHT);
        bar.fill();
        bar.fillColor = this.slot.isEnemy ? HP_ENEMY : HP_SELF;
        bar.rect(-HP_WIDTH / 2 + 1, 1, (HP_WIDTH - 2) * rate, HP_HEIGHT - 2);
        bar.fill();
    }

    private async load() {
        const { fighter, isEnemy, scale: slotScale } = this.slot;
        const id = this.resourceId();
        if (!id) {
            console.warn('[PveUnit] 没有对应的精灵资源:', fighter.name, fighter.templateId);
            return;
        }
        const mate = ElvesEnum[id];
        const scale = SPINE_SCALE * mate.animationScale * slotScale;
        const facesRight = mate.animationDirection === 'right';
        // 双方都朝向中线
        this._spine.setScale(facesRight === isEnemy ? -scale : scale, scale, 1);

        const data = await loadSkeleton(id);
        if (!data || !isValid(this.node)) return;       // 加载期间已关闭或换了关卡
        this._skeleton = this._spine.addComponent(sp.Skeleton);
        this._skeleton.skeletonData = data;
        this.loop('standby_loop');
        // 单次动作播完回到待机
        this._skeleton.setCompleteListener(entry => {
            if (!entry.loop) this.loop('standby_loop');
        });
    }

    /** 本地精灵资源编号; 我方优先用自己的精灵数据, 没有再看模板编号 ("001" -> "1") */
    private resourceId(): string | null {
        const { fighter, isEnemy } = this.slot;
        const own = isEnemy
            ? null
            : getConfig().userData.elves.find(e => String(e.serverId) === String(fighter.fighterId));
        const ids = [own?.id, String(Number(fighter.templateId))];
        return ids.find((id): id is string => !!id && !!ElvesEnum[id]) ?? null;
    }
}
