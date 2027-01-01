/*
 * 【新增 2026-12-23】PVE 关卡
 * - 关卡里的单个精灵，使用战斗场景同款 Elves.prefab 预制体
 * - 挑战页、战斗页共用；用 PveUnit.create 创建，不用挂到预制体上
 */
import { _decorator, Color, Component, instantiate, isValid, Label, Node, Prefab, resources, sp, Sprite, UITransform } from 'cc';
import { getConfig } from '../../../common/Config';
import { ElvesEnum } from '../../../common/game/elves/ElvesEnum';
import type { PveFighter } from '../../../serviceNet/PveStageServiceNet';

const { ccclass } = _decorator;

/** 单独一个单位 (精英 / BOSS) 的放大倍数 */
const SINGLE_SCALE = 1.3;
/** 每列最多几个单位 */
const ROWS = 3;
/** 第一列离中线的距离、列间距上限、最外列离边缘的距离 */
const FIRST_COL_X = 80;
const MAX_COL_GAP = 110;
const EDGE = 40;

const HP_SELF = new Color(46, 204, 113, 255);
const HP_ENEMY = new Color(231, 76, 60, 255);

export type PveUnitAnimation = 'standby_loop' | 'run_loop' | 'attack' | 'hit' | 'skill1' | 'skill2' | 'win_loop';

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

/** 随机行走范围 (相对 duizhan-wrap 中心的半宽/半高) */
export interface WanderBounds {
    halfWidth: number;
    halfHeight: number;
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

/** 缓存的 Elves 预制体（战斗场景同款） */
let _elvesPrefab: Prefab | null = null;
let _loading = false;

function loadElvesPrefab(): Promise<Prefab | null> {
    if (_elvesPrefab) return Promise.resolve(_elvesPrefab);
    if (_loading) return new Promise(resolve => {
        const check = () => _elvesPrefab ? resolve(_elvesPrefab) : setTimeout(check, 50);
        check();
    });
    _loading = true;
    return new Promise(resolve => {
        resources.load('prefab-resource/Elves', Prefab, (err, prefab) => {
            _loading = false;
            if (err) { console.warn('[PveUnit] Elves 预制体加载失败', err); resolve(null); return; }
            prefab.addRef();
            _elvesPrefab = prefab;
            resolve(prefab);
        });
    });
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
 * 关卡里的一个精灵，使用战斗场景同款 Elves.prefab；
 * 只做视觉展示（spine + 血条 + 等级），不走战斗逻辑（不调用 initCharacter）
 */
@ccclass('PveUnit')
export class PveUnit extends Component {
    slot: PveUnitSlot = null!;
    /** 飘字挂在这里 */
    textRoot: Node = null!;

    private _drangoNode: Node = null!;
    private _stateNode: Node = null!;
    private _skeleton: sp.Skeleton | null = null;
    private _hpValue: Sprite | null = null;
    private _energyValue: Sprite | null = null;
    private _hp = 0;
    private _maxHp = 0;
    private _energy = 0;
    private _maxEnergy = 0;
    private _speed = 1;
    private _rate = 1;

    // 随机行走状态机
    private _wanderBounds: WanderBounds | null = null;
    private _wanderTarget: { x: number; y: number } | null = null;
    private _wanderIdleTimer = 0;
    private _wanderFacingRight = true;
    private _baseSpineScale = 1;
    private _isEnemy = false;

    /** 开启随机行走, bounds 为 duizhan-wrap 的可视范围 */
    startWandering(bounds: WanderBounds) {
        this._wanderBounds = bounds;
        this._wanderIdleTimer = Math.random() * 1.5;
        this.pickWanderTarget();
    }

    /** 在 bounds 内随机选一个目标点 */
    private pickWanderTarget() {
        if (!this._wanderBounds) return;
        const { halfWidth, halfHeight } = this._wanderBounds;
        this._wanderTarget = {
            x: (Math.random() * 2 - 1) * halfWidth,
            y: (Math.random() * 2 - 1) * halfHeight,
        };
    }

    update(dt: number) {
        if (!this._wanderBounds || !this._skeleton || !this.node.active) return;

        // 待机阶段: 等一会再出发
        if (this._wanderIdleTimer > 0) {
            this._wanderIdleTimer -= dt;
            if (this._wanderIdleTimer <= 0) {
                this.pickWanderTarget();
                if (this._wanderTarget) this.loop('run_loop');
            }
            return;
        }

        if (!this._wanderTarget) return;

        // 行走阶段: 朝目标移动
        const pos = this.node.position;
        const dx = this._wanderTarget.x - pos.x;
        const dy = this._wanderTarget.y - pos.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const walkSpeed = 60; // 像素/秒

        if (dist < 5) {
            // 到达目标, 切回待机
            this._wanderTarget = null;
            this._wanderIdleTimer = 0.8 + Math.random() * 2.2;
            this.loop('standby_loop');
            return;
        }

        // 移动
        const moveX = (dx / dist) * walkSpeed * dt;
        const moveY = (dy / dist) * walkSpeed * dt;
        this.node.setPosition(pos.x + moveX, pos.y + moveY, 0);

        // 水平方向朝向翻转
        if (Math.abs(dx) > 5) {
            const facingRight = dx > 0;
            if (facingRight !== this._wanderFacingRight) {
                this._wanderFacingRight = facingRight;
                this.applyFacing();
            }
        }
    }

    /** 根据朝向翻转 spine（行走时不强制面向中线，跟随移动方向） */
    private applyFacing() {
        if (!this._drangoNode) return;
        const s = this._baseSpineScale;
        // 敌方默认面向左(中线), 我方默认面向右; 行走时跟随水平方向
        const baseDir = this._isEnemy ? -1 : 1;
        const flip = this._wanderFacingRight ? 1 : -1;
        this._drangoNode.setScale(s * baseDir * flip, s, s);
    }

    static async create(root: Node, slot: PveUnitSlot, showHp = false, showEnergy = showHp): Promise<PveUnit | null> {
        const prefab = await loadElvesPrefab();
        if (!prefab || !isValid(root)) return null;
        const node = instantiate(prefab);
        node.name = slot.fighter.uid;
        node.layer = root.layer;
        root.addChild(node);
        node.setPosition(slot.x, slot.y, 0);

        const unit = node.addComponent(PveUnit);
        unit.slot = slot;
        unit._isEnemy = slot.isEnemy;
        unit._drangoNode = node.getChildByName('DrangoNode')!;
        unit._stateNode = node.getChildByName('State')!;

        // 战斗场景显示血条/等级/能量条; 挑战预览页隐藏
        const stateNode = unit._stateNode;
        const toggle = (name: string, show: boolean) => {
            const child = stateNode.getChildByName(name);
            if (child) child.active = show;
        };

        // 始终隐藏的特效节点（挑战页和战斗页都不需要）
        toggle('Camp', false);
        toggle('IsBoss', false);
        toggle('BuffIcon', false);
        toggle('EnergeMaxEffect', false);
        toggle('BlockEffect', false);
        toggle('CureEffect', false);
        toggle('BuffEffect', false);

        // 战斗专属节点: 血条、能量条、等级
        toggle('MaxHp', showHp);
        toggle('MaxEnerge', showEnergy);
        toggle('Level', showHp);

        // 血条颜色（参考 BaseUnitComponent: 我方绿、敌方红）
        unit._hpValue = unit._stateNode.getChildByName('MaxHp')?.getChildByName('Value')?.getComponent(Sprite) ?? null;
        if (unit._hpValue) {
            unit._hpValue.color = slot.isEnemy ? HP_ENEMY : HP_SELF;
        }

        // 能量条
        unit._energyValue = unit._stateNode.getChildByName('MaxEnerge')?.getChildByName('Value')?.getComponent(Sprite) ?? null;

        // 等级文字
        if (showHp) {
            const levelLabel = unit._stateNode.getChildByName('Level')?.getComponent(Label);
            if (levelLabel) levelLabel.string = `Lv: ${slot.fighter.lv ?? 1}`;
        }

        // 飘字挂载点
        unit.textRoot = new Node('text');
        unit.textRoot.layer = node.layer;
        node.addChild(unit.textRoot);

        unit.setHp(slot.fighter.hp, slot.fighter.maxHp);
        unit.setEnergy(0, 100);
        void unit.load();
        return unit;
    }

    get isDead(): boolean {
        return this._maxHp > 0 && this._hp <= 0;
    }

    /** 血量为 0 时隐藏 */
    setHp(hp: number | string, maxHp: number | string = this._maxHp) {
        const prevHp = this._hp;
        this._hp = Math.max(0, Number(hp) || 0);
        this._maxHp = Number(maxHp) || 0;
        const wasDead = prevHp <= 0 && this._maxHp > 0;
        const willBeDead = this._hp <= 0 && this._maxHp > 0;

        if (wasDead && !willBeDead) {
            // 复活: 先激活节点, 再重新启用 Skeleton
            this.node.active = true;
            this.reviveSkeleton();
        } else if (!wasDead && willBeDead) {
            // 死亡: 先停用节点(让渲染管理器跳过此节点), 再清理 Spine WASM 内存
            this.node.active = false;
            this.cleanupSkeleton();
        }

        this.drawHp();
    }

    /** 清理 Spine Skeleton: 必须在 node.active=false 之后调用, 确保渲染管理器已跳过此节点 */
    private cleanupSkeleton() {
        try {
            if (this._skeleton && this._skeleton.isValid) {
                this._skeleton.enabled = false;
                this._skeleton.clearTracks();
            }
        } catch {}
    }

    /** 销毁前调用: 安全清理 Spine WASM 内存, 防止 destroyAllChildren 后渲染崩溃 */
    dispose() {
        this.node.active = false;
        this.cleanupSkeleton();
    }

    /** 复活时重新启用 Skeleton */
    private reviveSkeleton() {
        try {
            if (this._skeleton && this._skeleton.isValid && this._skeleton.skeletonData) {
                this._skeleton.enabled = true;
                this._skeleton.setToSetupPose();
                this.loop('standby_loop');
            }
        } catch {}
    }

    /** 设置能量条 */
    setEnergy(energy: number | string, maxEnergy: number | string = this._maxEnergy) {
        this._energy = Math.max(0, Number(energy) || 0);
        this._maxEnergy = Number(maxEnergy) || 0;
        this.drawEnergy();
    }

    setSpeed(speed: number) {
        this._speed = speed;
        this.applyTimeScale();
    }

    /** 播放一次动作后回到待机, 返回 1 倍速下的时长; 超过 maxSeconds 时加速播完 */
    play(name: PveUnitAnimation, maxSeconds: number): number {
        const skeleton = this._skeleton;
        if (!skeleton || !skeleton.isValid || !isValid(this.node) || !this.node.active) return 0;
        const duration = skeleton.findAnimation(name)?.duration ?? 0;
        if (!duration) return 0;
        this._rate = Math.max(1, duration / maxSeconds);
        this.applyTimeScale();
        skeleton.setAnimation(0, name, false);
        return duration / this._rate;
    }

    /** 循环播放 */
    loop(name: PveUnitAnimation) {
        const skeleton = this._skeleton;
        if (!skeleton || !skeleton.isValid || !isValid(this.node) || !this.node.active) return;
        this._rate = 1;
        this.applyTimeScale();
        if (skeleton.findAnimation(name)) skeleton.setAnimation(0, name, true);
    }

    private applyTimeScale() {
        if (this._skeleton && this._skeleton.isValid) this._skeleton.timeScale = this._speed * this._rate;
    }

    private drawHp() {
        const sprite = this._hpValue;
        if (!sprite) return;
        const rate = this._maxHp > 0 ? Math.min(1, this._hp / this._maxHp) : 0;
        // 血条横向缩放（参考 BaseUnitComponent:240）
        sprite.node.setScale(rate, sprite.node.scale.y, sprite.node.scale.z);
    }

    private drawEnergy() {
        const sprite = this._energyValue;
        if (!sprite) return;
        const rate = this._maxEnergy > 0 ? Math.min(1, this._energy / this._maxEnergy) : 0;
        sprite.node.setScale(rate, sprite.node.scale.y, sprite.node.scale.z);
    }

    private async load() {
        const { fighter, isEnemy, scale: slotScale } = this.slot;
        const id = this.resourceId();
        if (!id) {
            console.warn('[PveUnit] 没有对应的精灵资源:', fighter.name, fighter.templateId);
            return;
        }
        const mate = ElvesEnum[id];
        // 与 BaseUnitComponent 一致的骨骼缩放
        const spineScale = 0.18 * mate.animationScale * slotScale;
        this._baseSpineScale = spineScale;
        const facesRight = mate.animationDirection === 'right';
        // 双方都朝向中线
        this._wanderFacingRight = facesRight !== isEnemy;
        this._drangoNode.setScale(
            facesRight === isEnemy ? -spineScale : spineScale,
            spineScale,
            spineScale,
        );

        const data = await loadSkeleton(id);
        if (!data || !isValid(this.node)) return;
        let skeleton = this._drangoNode.getComponent(sp.Skeleton);
        if (!skeleton) skeleton = this._drangoNode.addComponent(sp.Skeleton);
        this._skeleton = skeleton;
        skeleton.skeletonData = data;
        await new Promise(res => this.scheduleOnce(res, 0));
        if (!isValid(this.node) || !skeleton.isValid || !skeleton.skeletonData) {
            console.warn('[PveUnit] Spine 初始化失败，禁用渲染:', fighter.name);
            if (skeleton && skeleton.isValid) skeleton.enabled = false;
            return;
        }
        skeleton.clearTracks();
        skeleton.setToSetupPose();
        this.loop('standby_loop');
        skeleton.setCompleteListener(entry => {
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