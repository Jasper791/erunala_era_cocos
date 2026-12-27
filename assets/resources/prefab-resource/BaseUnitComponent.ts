import { _decorator, Animation, Asset, AudioClip, AudioSource, Color, Component, dragonBones, error, Label, Node, resources, sp, Sprite, SpriteFrame } from 'cc';
import type { FightMapComponent } from '../../script/fight/FightComponent';
import { BottomAttackPosition, BottomPosition, TopAttackPosition, TopPosition } from '../../script/fight/FightPosition';
import { UnitState } from '../../common/game/UnitState';
import { UnitMateState } from '../../common/game/UnitMateState';
import { CampEnum, getCampHurtRate } from '../../common/game/UnitCampEnum';
import { EquipmentCreateData } from '../../common/game/equipment/EquipmentCreateData';
import { util } from '../../common/util/Util';
import { Option, showString } from '../../common/util/message/ShowData';
import { getConfig } from '../../common/Config';

export type UnitAnimationName = "rest"|"attack"|"dead"|"skill"|"hurt"|"relife"|"hit"|"run_loop"|"skill1"|"skill2"|"standby_loop"|"win_loop"

// 单位创建信息（角色/精灵通用）
export interface UnitCreateData {
    // 单位id
    id: string
    // 服务端链上实体 id（英雄/精灵 NFT 编号），用于从 SkillRuntimeData 读取链上技能
    serverId?: string
    // 等级
    lv: number
    // uuid唯一实体id
    uuid?: number
    // 星级
    star?: number
    // 左侧还是右侧
    direction?: "left"|"right"
    // 纵坐标
    row?: number
    // 横坐标
    clo?: number
    // 是否是boss
    isBoss?: boolean
    // 装备们
    equipments?: EquipmentCreateData[]
    // 额外属性
    extra?: Partial<UnitState<any>>
    // 缩放
    characterScale?: number
}

// 战斗单位组件基类（角色/精灵通用）
export abstract class BaseUnitComponent extends Component {
    // 动画速度
    protected $animationTimeScale: number = 1
    // 战斗地图组件
    protected $fightMap: FightMapComponent
    // 当前位置
    protected $direction: "left"|"right"
    public get direction() { return this.$direction }
    // 当前坐标
    protected $coordinate: {row: number , clo: number}
    public get coordinate() { return this.$coordinate }
    // 当前状态
    protected $state: UnitState<any>
    public get state() { return this.$state }
    // 等待队列
    public awaitQueue: Promise<any>[] = []

    // 资源实际存在的动画名列表（initAnimation 时记录，用于随机攻击动画等按可用性过滤）
    protected $availableAnimations: string[] = []

    // 动画播完后的待机动作名（角色 rest / 精灵 standby_loop）
    protected restAnimation: UnitAnimationName = "rest"

    // 受伤动画名（精灵资源里是 hit，子类覆盖）
    protected hurtAnimation: UnitAnimationName = "hurt"
    // 死亡动画名（精灵资源没有 dead，防御逻辑会跳过播放直接隐藏节点）
    protected deadAnimation: UnitAnimationName = "dead"

    // 单位资源目录（hero-resource / elves-resource）
    // TODO(资源编号临时方案): initAnimation 按 resourceDir + "/" + id 拼接资源路径，id 即
    // 001-006/001-003 的临时目录编号，后期随目录归类优化一并调整（见 CharacterEnum/ElvesEnum 的 TODO）
    protected abstract get resourceDir(): string
    // 按 id 取元数据
    protected abstract getMateData(id: string): UnitMateState<any>
    // 创建状态实例
    protected abstract createState(data: UnitCreateData): UnitState<any>
    // 自己种类的存活队列
    public abstract getOwnLiveQueue(fightMap: FightMapComponent): Set<any>
    // 自己种类的死亡队列
    protected abstract getOwnDeadQueue(fightMap: FightMapComponent): Set<any>

    // 初始化单位
    public async initCharacter(unitCreateData: UnitCreateData , fightMap: FightMapComponent) {
        unitCreateData.row = Math.max(1, Math.min(2, unitCreateData.row ?? 1))
        unitCreateData.clo = Math.max(1, Math.min(3, unitCreateData.clo ?? 1))
        unitCreateData.direction = unitCreateData.direction ?? "left"
        unitCreateData.extra = unitCreateData.extra || {}
        // 元数据
        const unitMateData = this.getMateData(unitCreateData.id)
        // 注入服务端链上实体 id，让 skill settle 能读到链上修炼后的 effectiveValue
        if (unitCreateData.serverId) unitMateData.serverId = unitCreateData.serverId
        // 防御：无元数据的单位id（旧缓存/未对齐的服务端编号）销毁节点并跳过创建，避免单个坏单位导致整个战斗场景崩溃
        if (!unitMateData) {
            error(`[BaseUnitComponent] 单位 id=${unitCreateData.id} 无对应元数据，跳过创建`)
            this.node.destroy()
            return false
        }
        // 设置fightmap
        this.$fightMap = fightMap
        // 设置坐标
        this.$coordinate = {
            row: unitCreateData.row ,
            clo: unitCreateData.clo
        }
        const stateNode = this.node.getChildByName("State")
        // 等级
        stateNode.getChildByName("Level").getComponent(Label).string =
            "Lv: " + unitCreateData.lv
        // 方位
        this.$direction = unitCreateData.direction
        // 血条颜色: 我方(direction=left)绿色, 敌方(direction=right)红色
        const hpBar = stateNode.getChildByName("MaxHp")?.getChildByName("Value")
        if (hpBar) {
            const sp = hpBar.getComponent("cc.Sprite") as Sprite
            if (sp) {
                if (this.$direction === "left") sp.color = new Color(46, 204, 113, 255)
                else sp.color = new Color(231, 76, 60, 255)
            }
        }
        // 缩放程度
        const spineScale = (unitCreateData.characterScale || 1) * 0.18 * unitMateData.animationScale
        this.node.getChildByName("DrangoNode").setScale(
            spineScale * (this.$direction === "left" ? -1 : 1) * (unitMateData.animationDirection === "left" ? 1 : -1),
            spineScale,
            spineScale,
        )
        // 血条位置调小,贴近Spine动画
        stateNode.setPosition(stateNode.position.x, stateNode.position.y * 0.7)
        // boss标志
        if (unitCreateData.isBoss) {
            stateNode.getChildByName("IsBoss").active = true
            this.node.setScale(
                this.node.scale.x * 1.2,
                this.node.scale.y * 1.2,
                this.node.scale.z * 1.2,
            )
        }
        // 初始化状态
        this.$state = this.createState(unitCreateData)
        // 获取位置
        if (unitCreateData.row && unitCreateData.clo) {
            const positionTable = this.$direction === "left" ? BottomPosition : TopPosition
            const rowIdx = unitCreateData.row - 1
            const cloIdx = unitCreateData.clo - 1
            const rowArr = positionTable[rowIdx]
            const position = rowArr ? rowArr[cloIdx] : null
            if (position) {
                this.node.setPosition(
                    position.x,
                    position.y,
                    this.node.position.z,
                )
            } else {
                error(`[BaseUnitComponent] 单位 id=${unitCreateData.id} 位置越界 row=${unitCreateData.row}, clo=${unitCreateData.clo}`)
            }
        }

        const campPromise = util.resource.loadDirResource("ui-resource/camp/", SpriteFrame).then(dir => {
            if (!dir) return
            let name = unitCreateData.extra?.camp && unitCreateData.extra.camp.split(" ")[1]
            name = name || unitMateData.camp.split(" ")[1]
            const campNode = stateNode.getChildByName("Camp")
            if (name !== CampEnum.ORDINARY.split(" ")[1]) {
                campNode.setScale(0.8, 0.8, 1.0)
            }
            const frame = dir.find(v => v.name === name && v instanceof SpriteFrame)
            if (frame) campNode.getComponent(Sprite).spriteFrame = frame
        })

        const musicPromise = this.initMusic()
        const animPromise = this.initAnimation(unitCreateData)

        await Promise.all([campPromise, musicPromise, animPromise])

        // 首次更新ui
        this.updateUi()
        return true
    }

    // 更新ui
    public updateUi(): void {
        // 设置状态条的信息
        const stateNode = this.node.getChildByName("State")
        // buff 框
        const buffIconNod = stateNode.getChildByName("BuffIcon")
        // buff显示设置 遍历所有属性并且设置增益或虚弱buff图标
        Object.keys(this.$state).forEach(async (k) => {
            if (typeof this.$state[k] !== "number") return
            const upIconNode = buffIconNod.getChildByName(k + "_up")
            const downIconNode = buffIconNod.getChildByName(k + "_down")
            if (!upIconNode || !downIconNode) return
            // 如果相等
            if (this.$state[k] === this.$state.ordinaryCharacterState[k]) {
                buffIconNod.getChildByName(k + "_up").active = false
                buffIconNod.getChildByName(k + "_down").active = false
                return
            }
            // 如果要大于原始数值的化
            if (this.$state[k] > this.$state.ordinaryCharacterState[k]) {
                buffIconNod.getChildByName(k + "_up").active = true
                buffIconNod.getChildByName(k + "_down").active = false
            } else {
                buffIconNod.getChildByName(k + "_up").active = false
                buffIconNod.getChildByName(k + "_down").active = true
            }
        })
        // 眩晕判断
        if (this.$state.otherState.isDizziness) buffIconNod.getChildByName("dizziness").active = true
        else buffIconNod.getChildByName("dizziness").active = false
        // 睡眠判断
        if (this.$state.otherState.isSleep) buffIconNod.getChildByName("sleep").active = true
        else buffIconNod.getChildByName("sleep").active = false
        // 恐惧判断
        if (this.$state.otherState.isFrighten) buffIconNod.getChildByName("frighten").active = true
        else buffIconNod.getChildByName("frighten").active = false
        // 烧伤判断
        if (this.$state.otherState.isBurn)  buffIconNod.getChildByName("burn").active = true
        else buffIconNod.getChildByName("burn").active = false
        // 中毒判断
        if (this.$state.otherState.isPoison)  buffIconNod.getChildByName("poison").active = true
        else buffIconNod.getChildByName("poison").active = false
        // 魅惑判断
        if (this.$state.otherState.isCharm)  buffIconNod.getChildByName("charm").active = true
        else buffIconNod.getChildByName("charm").active = false
        // 沉默判断
        if (this.$state.otherState.isSilent)  buffIconNod.getChildByName("silent").active = true
        else buffIconNod.getChildByName("silent").active = false
        // 生命和能量条节点
        const hpValueNode = stateNode.getChildByName("MaxHp").getChildByName("Value")
        const energyValueNode = stateNode.getChildByName("MaxEnerge").getChildByName("Value")
        // 数据合理化
        if (this.$state.hp <= 0) {
            this.$state.hp = 0
            // 死亡
            this.dead()
        }
        if (this.$state.hp > this.$state.maxHp) this.$state.hp = this.$state.maxHp
        if (this.$state.energy < 0) this.$state.energy = 0
        if (this.$state.energy > this.$state.maxEnergy) this.$state.energy = this.$state.maxEnergy
        Object.keys(this.$state.otherState).forEach(k => {
            if (this.$state.otherState[k] < 0)
                this.$state.otherState[k] = 0
        })
        // 进度条展示
        hpValueNode.setScale(
            this.$state.hp / this.$state.maxHp , hpValueNode.scale.y , hpValueNode.scale.z
        )
        energyValueNode.setScale(
            this.$state.energy / this.$state.maxEnergy , energyValueNode.scale.y , energyValueNode.scale.z
        )
        // 满能量特效是否展示
        if (this.$state.energy >= this.$state.maxEnergy)
            this.node.getChildByName("EnergeMaxEffect").active = true
        else this.node.getChildByName("EnergeMaxEffect").active = false
    }

    // 根据传入的队列获取敌方队列
    public getEnemyQueue(queue: Set<any>): Set<any> {
        const newSet = new Set<any>()
        queue.forEach(c => { if (c.$direction !== this.$direction) newSet.add(c) })
        return newSet
    }

    // 根据传入的队列获取友军队列
    public getFriendQueue(queue: Set<any>): Set<any> {
        const newSet = new Set<any>()
        queue.forEach(c => { if (c.$direction === this.$direction) newSet.add(c) })
        return newSet
    }

    // 回合行动
    public async beginAction() {
        if (this.getEnemyQueue(this.getOwnLiveQueue(this.$fightMap)).size <= 0 || this.state.hp <= 0) return
        if (this.$state.otherState.isDizziness > 0) {
            if (this.$fightMap.playAnimation)
                showString(this.node, "眩晕，无法行动", {scaleX: 0.6, scaleY: 0.6})
            return
        }
        if (this.$state.otherState.isSleep > 0) {
            if (this.$fightMap.playAnimation)
                showString(this.node, "睡得正香，别打扰他哦", {scaleX: 0.6, scaleY: 0.6})
            return
        }
        if ((this.$state.otherState.isFrighten > 0) && Math.random() < 0.65) {
            if (this.$fightMap.playAnimation)
                showString(this.node, "害怕", {scaleX: 0.6, scaleY: 0.6})
            return
        }

        const currentSiblingIndex = this.node.getSiblingIndex()
        this.node.setSiblingIndex(99999)
        try {
            if (
                this.$state.energy >= this.$state.maxEnergy &&
                ((this.state.otherState.isSilent <= 0))
            ) {
                try {
                    if (this.$fightMap.playAnimation) {
                        await this.$state.skillBehavior(this, this.$fightMap)
                    }
                } catch {}
                this.$state.energy = 0
                this.updateUi()
                await this.$state.skillSettleAccount(this, this.$fightMap)
            } else {
                if (this.$state.energy >= this.$state.maxEnergy)
                    this.showString("沉默", {r: 200, g: 200, b: 200})
                try {
                    if (this.$fightMap.playAnimation) {
                        await this.$state.attackBehavior(this, this.$fightMap)
                    }
                } catch {}
                this.$state.energy += 20
                await this.$state.attackSettleAccount(this, this.$fightMap)
                this.updateUi()
            }
            this.node.setSiblingIndex(currentSiblingIndex)
            this.updateUi()
            if (this.$fightMap.playAnimation) await new Promise(res => setTimeout(res, 400 / this.$animationTimeScale))
            await this.state.afterAction(this, this.$fightMap)
        } catch (e) {
            console.warn('[beginAction] caught, continue round:', (this.$state as any).mateData?.name ?? '?', e)
            try {
                this.node.setSiblingIndex(currentSiblingIndex)
                this.updateUi()
            } catch {}
        }
    }

    // 播放单位动画函数
    public async playCharacterAnimation(
        name: UnitAnimationName ,
        times?: number ,
        awaitAnimation: boolean = true ,
        complete: any = null
    ) {
        if (this.$fightMap && !this.$fightMap.playAnimation) return
        if (!this.node || !this.node.isValid) {
            complete && complete()
            return true
        }
        if (!this.node.active) {
            complete && complete()
            return true
        }
        if (this.$state?.mateData?.animationType == null) {
            complete && complete()
            return true
        }
        if (this.$availableAnimations.length && !this.$availableAnimations.includes(name)) {
            complete && complete()
            return true
        }
        const isLoop = times == null ? (name === "rest" || name === "standby_loop" || name === "run_loop" || name === "win_loop") : times <= 0
        let animationControl: dragonBones.ArmatureDisplay|sp.Skeleton
        try {
            const drangoNode = this.node.getChildByName("DrangoNode")
            if (!drangoNode || !drangoNode.isValid) {
                complete && complete()
                return true
            }
            if (this.$state.mateData.animationType === "DragonBones") {
                animationControl = drangoNode.getComponent(dragonBones.ArmatureDisplay);
                if (!animationControl) { complete && complete(); return true }
                animationControl.playAnimation(name , isLoop ? -1 : (times ?? 1))
            } else if (this.$state.mateData.animationType === "Spine") {
                animationControl = drangoNode.getComponent(sp.Skeleton);
                if (!animationControl || !animationControl.enabled) {
                    complete && complete()
                    return true
                }
                const skData: any = animationControl?.skeletonData
                if (!skData || !skData.skeletonJson) {
                    console.warn('[playCharacterAnimation] skeletonData not ready, skip:', name)
                    complete && complete()
                    return true
                }
                if (this.$availableAnimations.length && !this.$availableAnimations.includes(name)) {
                    complete && complete()
                    return true
                }
                try {
                    (animationControl as any)._skeleton && (animationControl as any)._skeleton.data
                } catch (e3) {
                    console.warn('[playCharacterAnimation] wasm skeleton corrupted, disable:', name)
                    try { (animationControl as any).enabled = false } catch {}
                    complete && complete()
                    return true
                }
                try {
                    animationControl.setAnimation(0 , name , isLoop)
                } catch (eSet) {
                    console.warn('[playCharacterAnimation] setAnimation wasm crashed, skip:', name, eSet)
                    try { (animationControl as any).enabled = false } catch {}
                    complete && complete()
                    return true
                }
            } else {
                complete && complete()
                return true
            }
        } catch (e) {
            console.warn('[playCharacterAnimation] create/play failed:', name, e)
            complete && complete()
            return true
        }

        if (isLoop) {
            complete && complete()
            return true
        }

        if (!awaitAnimation) {
            complete && complete()
            return true
        }

        // 读取动画实际时长（秒），失败时回退到 5 秒
        let animDurationSec = 5
        try {
            if (animationControl instanceof sp.Skeleton) {
                const skData: any = (animationControl as any).skeletonData
                if (skData?.getAnimation) {
                    const anim = skData.getAnimation(name)
                    if (anim?.duration != null && anim.duration > 0) {
                        animDurationSec = anim.duration
                        console.log(`[Fight] 🎬 动画 "${name}" 实际时长: ${animDurationSec.toFixed(2)}s`)
                    }
                }
            }
        } catch (eDur) {
            console.warn(`[Fight] 获取动画 "${name}" 时长失败, 回退 5s:`, eDur)
        }
        // 精确等待 = 动画实际时长（不使用 *3+2 的兜底，避免动画播完后傻等17秒）
        // complete 事件先触发则提前 resolve，未触发则按动画实际时长精确 resolve
        const waitMs = (animDurationSec * 1000) / Math.max(0.5, this.$animationTimeScale);
        console.log(`[Fight] ⏱️ 动画 "${name}" 等待完成 (精确时长: ${animDurationSec.toFixed(2)}s, 实际等待: ${(waitMs/1000).toFixed(2)}s, timescale=${this.$animationTimeScale})`)
        return new Promise(res => {
            let settled = false
            let animCompleted = false
            const safeComplete = () => {
                if (settled) return
                settled = true
                try { complete && complete() } catch {}
                res(true)
            }
            const timer = setTimeout(() => {
                if (!animCompleted) {
                    console.log(`[Fight] ⏱️ 动画 "${name}" 时长到达 (${animDurationSec.toFixed(2)}s)，结束等待进入下一行动`)
                }
                safeComplete()
            }, waitMs)
            const done = (isFromComplete: boolean) => {
                clearTimeout(timer)
                if (isFromComplete) {
                    animCompleted = true
                    console.log(`[Fight] ✅ 动画 "${name}" 播放完成`)
                }
                safeComplete()
            }
            try {
                if (animationControl instanceof dragonBones.ArmatureDisplay) {
                    animationControl.once(dragonBones.EventObject.COMPLETE , () => {
                        try {
                            if (animationControl instanceof dragonBones.ArmatureDisplay && animationControl.isValid)
                                animationControl.playAnimation("rest" , -1)
                        } catch {}
                        done(true)
                    } , this)
                } else if (animationControl instanceof sp.Skeleton) {
                    animationControl.setCompleteListener((trackEntry: sp.spine.TrackEntry) => {
                        try {
                            if (!animationControl || !animationControl.isValid) { done(false); return }
                            // 检查节点是否还 active（单位可能已在动画播放期间被打死）
                            if (!this.node || !this.node.isValid || !this.node.active) {
                                done(false); return
                            }
                            let spineAnimationName: any = trackEntry?.animation?.name ?? "";
                            if(name === spineAnimationName) {
                                try { animationControl.setAnimation(0 , this.restAnimation , true) } catch {}
                                done(true)
                            }
                        } catch (e) {
                            console.warn('[playCharacterAnimation] completeListener err:', e)
                            done(false)
                        }
                        return
                    })
                } else {
                    done(true)
                }
            } catch (eReg) {
                console.warn('[playCharacterAnimation] register listener failed:', name, eReg)
                done(false)
            }
        })
    }

    // 设置动画速度
    public setAnimationTimeScale(scale: number) {
        this.$animationTimeScale = scale
        // 动画获取
        let animationControl: dragonBones.ArmatureDisplay|sp.Skeleton
        if (this.$state.mateData.animationType === "DragonBones") {
            animationControl =
                this.node.getChildByName("DrangoNode").getComponent(dragonBones.ArmatureDisplay);
        } else if (this.$state.mateData.animationType === "Spine") {
            animationControl =
                this.node.getChildByName("DrangoNode").getComponent(sp.Skeleton);
        }
        animationControl.timeScale = this.$animationTimeScale
        // 音乐速度
        this.node.getComponent(AudioSource)
    }

    // 被伤害
    public async beHurt(
        target: BaseUnitComponent|null ,
        hurt: number ,
        extra?: Partial<UnitState<any>>
    ): Promise<number> {
        // 伤害浮动
        hurt += hurt * (Math.random() < 0.5 ? 1 : -1) * (Math.random() * 0.07)
        // 魅惑以后伤害降低20%
        hurt *= (target.$state.otherState.isCharm > 0 ? 0.8 : 1)
        // 睡眠醒来
        this.$state.otherState.isSleep = 0
        // 眩晕醒来
        this.$state.otherState.isDizziness = 0
        // 获取临时护甲和格挡率
        let block = this.$state.block
        let defence = this.$state.defence
        // 穿甲生效
        if (target)
            defence -= defence * (target.$state.pierce / (target.$state.pierce + 1000))
        // 格挡判断
        const isBlocked = Math.random() * 200 < block
        if (isBlocked) defence *= 1.8
        // 阵营生效
        let campAdd = 1
        if (target) {
            campAdd = getCampHurtRate(this , target)
            hurt *= campAdd
        }
        // 伤害计算 — 先结算,保证动画失败也不影响
        let injury = Math.ceil((-hurt * (defence / (defence + 250)) + hurt))
        this.$state.hp -= injury
        // 播放动画 — 失败不影响伤害结算
        if (this.$fightMap.playAnimation) {
            try {
                if (isBlocked) {
                    const blockEffect = this.node.getChildByName("BlockEffect")
                    if (blockEffect) {
                        const blockEffectAnimation = blockEffect.getComponent(Animation)
                        if (blockEffectAnimation) {
                            blockEffect.active = true
                            blockEffectAnimation.play("blockEffect")
                            blockEffectAnimation.getState(blockEffectAnimation.clips[0].name)
                                .speed = this.$animationTimeScale
                            blockEffectAnimation
                                .once(Animation.EventType.STOP , () => blockEffect.active = false)
                        }
                    }
                } else {
                    await this.playCharacterAnimation(this.hurtAnimation , 1 , false)
                }
            } catch {}
        }
        // 播放文字
        if (this.$fightMap.playAnimation) {
            this.showString(
                (campAdd > 1 ? "克制" : (campAdd < 1 ? "微弱" : "")) + "-" + injury ,
                {r: 240 , g: 15 , b: 15 , fontSize: 28 , speed: this.$animationTimeScale}
            )
        }

        // 额外加成
        this.extra(extra)

        this.updateUi()

        // 返回伤害值
        return injury
    }

    // 被治疗
    public async beCure(
        target: BaseUnitComponent ,
        cure: number ,
        extra?: Partial<UnitState<any>>
    ): Promise<number> {
        // 治疗浮动
        cure += cure * (Math.random() < 0.5 ? 1 : -1) * (Math.random() * 0.04)
        // 临时治疗效率
        const curePercent = this.$state.curePercent * target.$state.curePercent
        cure = Math.ceil(curePercent * cure)

        this.$state.hp += cure

        // 播放文字 和治疗动画
        if (this.$fightMap.playAnimation) {
            try {
                const cureEffect = this.node.getChildByName("CureEffect")
                const cureEffectAnimation = cureEffect?.getComponent(sp.Skeleton)
                const skData: any = cureEffectAnimation?.skeletonData
                if (cureEffectAnimation && skData && skData.skeletonJson) {
                    cureEffect.active = true
                    cureEffectAnimation.timeScale = this.$animationTimeScale
                    cureEffectAnimation.setAnimation(0, "animation", true)
                    cureEffectAnimation.setCompleteListener((trackEntry: sp.spine.TrackEntry) => {
                        let spineAnimationName: any = trackEntry.animation?.name ?? "";
                        if ("animation" === spineAnimationName) cureEffect.active = false
                        return
                    })
                }
            } catch (e) {
                console.warn('[beCure] CureEffect play failed:', e)
            }
            this.showString(
                (curePercent > 1 ? "高效" : (curePercent < 1 ? "低效" : "")) + "+" + cure ,
                {r: 15 , g: 240 , b: 15 , fontSize: 28 , speed: this.$animationTimeScale}
            )
        }

        // 额外加成
        this.extra(extra)

        this.updateUi()

        return cure
    }

    // 被眩晕
    public async beDizziness(
        target: BaseUnitComponent ,
        round: number ,
        extra?: Partial<UnitState<any>> ,
        complete?: any
    ) {
        if (await this.state.onDeBuff(this , "isDizziness" , this.$fightMap)) {
            if (await this.state.onDizziness(target , this.$fightMap)) {
                this.$state.otherState.isDizziness++
                await this.$fightMap.listenRoundEvent(round , () => {
                    if (!this.isValid || !this.$state?.otherState) return
                    this.$state.otherState.isDizziness--
                    complete && complete()
                })
            }
        }

        this.extra(extra)

        this.updateUi()
    }

    // 被休眠
    public async beSleep(
        target: BaseUnitComponent ,
        round: number ,
        extra?: Partial<UnitState<any>> ,
        complete?: any
    ) {
        if (await this.state.onDeBuff(this , "isSleep" , this.$fightMap)) {
            if (await this.state.onSleep(target , this.$fightMap)) {
                this.$state.otherState.isSleep++
                await this.$fightMap.listenRoundEvent(round , () => {
                    if (!this.isValid || !this.$state?.otherState) return
                    this.$state.otherState.isSleep--
                    complete && complete()
                })
            }
        }

        this.extra(extra)

        this.updateUi()
    }

    // 被恐惧
    public async beFrighten(
        target: BaseUnitComponent ,
        round: number ,
        extra?: Partial<UnitState<any>> ,
        complete?: any
    ) {
        if (await this.state.onDeBuff(this , "isSleep" , this.$fightMap)) {
            this.$state.otherState.isFrighten++
            await this.$fightMap.listenRoundEvent(round , () => {
                if (!this.isValid || !this.$state?.otherState) return
                this.$state.otherState.isFrighten--
                complete && complete()
            })
        }

        this.extra(extra)

        this.updateUi()
    }

    // 被烧伤
    public async beBurn(
        target: BaseUnitComponent ,
        round: number ,
        extra?: Partial<UnitState<any>> ,
        complete?: any
    ) {
        if (await this.state.onDeBuff(this , "isBurn" , this.$fightMap)) {
            this.$state.otherState.isBurn++
            await this.$fightMap.listenRoundEvent(round , () => {
                this.$state.otherState.isBurn--
                complete && complete()
            })
        }

        this.extra(extra)

        this.updateUi()
    }

    // 被中毒
    public async bePoison(
        target: BaseUnitComponent ,
        round: number ,
        extra?: Partial<UnitState<any>> ,
        complete?: any
    ) {
        if (await this.state.onDeBuff(this , "isPoison" , this.$fightMap)) {
            this.$state.otherState.isPoison++
            await this.$fightMap.listenRoundEvent(round , () => {
                this.$state.otherState.isPoison--
                complete && complete()
            })
        }

        this.extra(extra)

        this.updateUi()
    }

    // 被魅惑
    public async beCharm(
        target: BaseUnitComponent ,
        round: number ,
        extra?: Partial<UnitState<any>> ,
        complete?: any
    ) {
        if (await this.state.onDeBuff(this , "isCharm" , this.$fightMap)) {
            this.$state.otherState.isCharm++
            await this.$fightMap.listenRoundEvent(round , () => {
                this.$state.otherState.isCharm--
                complete && complete()
            })
        }

        this.extra(extra)

        this.updateUi()
    }

    // 被沉默
    public async beSilent(
        target: BaseUnitComponent ,
        round: number ,
        extra?: Partial<UnitState<any>> ,
        complete?: any
    ) {
        if (await this.state.onDeBuff(this , "isSilent" , this.$fightMap)) {
            this.$state.otherState.isSilent++
            await this.$fightMap.listenRoundEvent(round , () => {
                this.$state.otherState.isSilent--
                complete && complete()
            })
        }

        this.extra(extra)

        this.updateUi()
    }

    // 获取额外属性
    public extra(extra: Partial<UnitState<any>> = {}) {
        const playAnimation = (name: string) => {
            try {
                const buffEffectNode = this.node.getChildByName("BuffEffect")
                if (!buffEffectNode || !this.$fightMap?.playAnimation) return
                const buffEffectAnimation = buffEffectNode.getComponent(sp.Skeleton)
                if (!buffEffectAnimation || !buffEffectAnimation.skeletonData) return
                const skData: any = buffEffectAnimation.skeletonData
                if (!skData || !skData.skeletonJson) return
                buffEffectNode.active = true
                // Spine Skeleton 在节点 onEnable 时才初始化内部 spine skeleton 实例，
                // 刚 active=true 立即 setAnimation 会因为内部 skeleton 还是 null 而报错。
                // 延迟到下一帧，等 Spine 组件完成初始化再播放。
                buffEffectAnimation.scheduleOnce(() => {
                    if (!buffEffectNode?.isValid || !buffEffectAnimation?.isValid) return
                    try {
                        buffEffectAnimation.setAnimation(0, name, false)
                        buffEffectAnimation.setCompleteListener((trackEntry: sp.spine.TrackEntry) => {
                            let spineAnimationName: any = trackEntry.animation?.name ?? "";
                            if (name !== spineAnimationName) return
                            buffEffectNode.active = false
                        })
                    } catch (e2) {
                        console.warn('[extra] BuffEffect setAnimation failed in deferred:', name, e2)
                    }
                }, 0)
            } catch (e) {
                console.warn('[extra] BuffEffect playAnimation failed:', name, e)
            }
        }
        try {
            Object.keys(extra).forEach(k => {
                if (typeof extra[k] === 'number')
                    this.$state[k] += extra[k]
                if (k === "attack" && extra[k] > 0 && this.$fightMap?.playAnimation)
                    playAnimation("attack_up_effect")
                else if (k === "defence" && extra[k] > 0 && this.$fightMap?.playAnimation)
                    playAnimation("defence_up_effect")
                else if (k === "curePercent" && extra[k] > 0 && this.$fightMap?.playAnimation)
                    playAnimation("curePercent_up_effect")
                else if (k === "speed" && extra[k] > 0 && this.$fightMap?.playAnimation)
                    playAnimation("speed_up_effect")
            })
        } catch (e) {
            console.warn('[extra] Object.keys iteration failed:', e)
        }
        this.updateUi()
    }

    // 死亡函数
    protected dead() {
        if (!this.getOwnLiveQueue(this.$fightMap).has(this)) return
        if (this.$direction === 'left') this.$fightMap.leftQueuePopulation--
        else this.$fightMap.rightQueuePopulation--
        this.getOwnDeadQueue(this.$fightMap).add(this)
        this.getOwnLiveQueue(this.$fightMap).delete(this)
        this.node.active = false
        this.cleanupSkeleton()
        this.state.onDead(this , null , this.$fightMap)
        return;
    }

    // 清理 Spine Skeleton,防止节点隐藏后渲染管理器访问已释放的 WASM 内存
    // 调用前必须先 node.active = false，确保渲染管理器已跳过此节点
    private cleanupSkeleton() {
        try {
            const drangoNode = this.node.getChildByName("DrangoNode")
            if (!drangoNode) return
            const skeleton = drangoNode.getComponent(sp.Skeleton)
            if (!skeleton) return
            skeleton.enabled = false
            skeleton.clearTracks()
        } catch {}
    }

    // 复活函数
    public async relife(target: BaseUnitComponent , cure: number = 1) {
        this.node.active = true
        try {
            const drangoNode = this.node.getChildByName("DrangoNode")
            if (drangoNode) {
                const skel = drangoNode.getComponent(sp.Skeleton)
                if (skel) skel.enabled = true
            }
        } catch {}
        if (this.$direction === 'left') this.$fightMap.leftQueuePopulation++
        else this.$fightMap.rightQueuePopulation++
        this.getOwnLiveQueue(this.$fightMap).add(this)
        this.getOwnDeadQueue(this.$fightMap).delete(this)

        // 播放复合动画
        if (this.$fightMap.playAnimation) {
            this.showString("重生" , {r: 240 , g: 20 , b: 20})
            await this.playCharacterAnimation("relife", 1, true)
        }

        await this.beCure(target , cure)

        this.updateUi()
    }

    public async moveCharacterToEnemyCoordinate(row: number , clo: number , toWard: "friend"|"enemy" = "enemy", node: Node = this.node): Promise<Function> {
        const ownPosTable = this.$direction === "left" ? BottomPosition : TopPosition
        const attackPosTable = this.$direction === "left" ? BottomAttackPosition : TopAttackPosition
        const returnSelfCoordinate = async () => {
            return new Promise((res) => {
                const pos = {...ownPosTable[this.$coordinate.row - 1][this.$coordinate.clo - 1]}
                const steps = 20
                let step = 0
                const startX = node.position.x
                const startY = node.position.y
                const stepX = (pos.x - startX) / steps
                const stepY = (pos.y - startY) / steps
                const inter = setInterval(() => {
                    step++
                    if (step >= steps) {
                        clearInterval(inter)
                        node.setPosition(pos.x, pos.y, node.position.z)
                        return res(returnSelfCoordinate)
                    }
                    node.setPosition(
                        startX + stepX * step,
                        startY + stepY * step,
                        node.position.z
                    )
                } , 15 / this.$animationTimeScale)
            })
        }
        return new Promise((res) => {
            row = Math.max(1, Math.min(3, row))
            clo = Math.max(1, Math.min(3, clo))
            const pos = {...attackPosTable[row - 1][clo - 1]}
            const steps = 20
            let step = 0
            const startX = node.position.x
            const startY = node.position.y
            const stepX = (pos.x - startX) / steps
            const stepY = (pos.y - startY) / steps
            const inter = setInterval(() => {
                step++
                if (step >= steps) {
                    clearInterval(inter)
                    node.setPosition(pos.x, pos.y, node.position.z)
                    return res(returnSelfCoordinate)
                }
                node.setPosition(
                    startX + stepX * step,
                    startY + stepY * step,
                    node.position.z
                )
            } , 15 / this.$animationTimeScale)
        })
    }

    // 显示一排字
    public showString(msg: string , option: Option) {
        util.message.showUpMessage(this.node , msg , {
            ...option ,
            speed: this.$animationTimeScale
        })
    }

    // 初始化动画
    private async initAnimation(unitCreateData: UnitCreateData) {
        // 获取文件夹资源
        const resource =
            await util.resource.loadDirResource(this.resourceDir + "/" + unitCreateData.id , Asset)
        const animationType = this.getMateData(unitCreateData.id).animationType
        // 如果是龙骨动画
        if (animationType === "DragonBones") {
            const drangoNode = this.node.getChildByName("DrangoNode")
            let armatureDisplay = drangoNode.getComponent(dragonBones.ArmatureDisplay)
            if (!armatureDisplay)
                armatureDisplay = drangoNode.addComponent(dragonBones.ArmatureDisplay)
            resource.forEach(asset => {
                if (asset instanceof dragonBones.DragonBonesAsset)
                    armatureDisplay.dragonAsset = asset
                else if (asset instanceof dragonBones.DragonBonesAtlasAsset)
                    armatureDisplay.dragonAtlasAsset = asset
            })
            await new Promise(res => this.scheduleOnce(res, 0))
            armatureDisplay.armatureName = JSON.parse(armatureDisplay.dragonAsset?.dragonBonesJson!).armature[0].name;
            this.$availableAnimations =
                (JSON.parse(armatureDisplay.dragonAsset?.dragonBonesJson!).armature[0].animation || [])
                    .map((a: any) => a?.name).filter(Boolean)
            armatureDisplay.playAnimation("", 0)
            setTimeout(() => {
                if (this.$fightMap && this.$fightMap.playAnimation)
                    this.playCharacterAnimation(this.restAnimation)
            }, Math.random() * 60)
        }
        // 如果是Spine
        else if (animationType === "Spine") {
            const drangoNode = this.node.getChildByName("DrangoNode")
            let skeleton = drangoNode.getComponent(sp.Skeleton)
            if (!skeleton)
                skeleton = drangoNode.addComponent(sp.Skeleton)
            resource.forEach(asset => {
                if (asset instanceof sp.SkeletonData)
                    skeleton.skeletonData = asset
            })
            await new Promise(res => this.scheduleOnce(res, 0))
            if (!skeleton.skeletonData) {
                console.warn('[initAnimation] Spine skeletonData 加载失败，禁用渲染:', unitCreateData.id)
                skeleton.enabled = false
                this.$availableAnimations = []
            } else {
                this.$availableAnimations =
                    ((skeleton.skeletonData?.getRuntimeData() as any)?.animations || [])
                        .map((a: any) => a?.name).filter(Boolean)
                skeleton.clearTracks()
                skeleton.setToSetupPose()
                setTimeout(() => {
                    if (this.$fightMap && this.$fightMap.playAnimation)
                        this.playCharacterAnimation(this.restAnimation)
                }, Math.random() * 60)
            }
        }
        return this.updateUi()
    }

    // 随机攻击动画：从资源实际存在的攻击类动画中随机选取（精灵资源带 skill2 时会随机出现 skill2）
    public async playRandomAttackAnimation(): Promise<void> {
        const candidates: UnitAnimationName[] = ["attack", "skill2", "skill1", "skill"]
        const available = candidates.filter(n => this.$availableAnimations.includes(n))
        const name = available.length
            ? available[Math.floor(Math.random() * available.length)]
            : "attack"
        await this.playCharacterAnimation(name, 1)
    }

    // 播放技能音乐 占位函数 无需实现
    public playSkillMusic() {}
    // 播放攻击音乐 占位函数 无需实现
    public playAttackMusic() {}

    // 初始化音乐
    private async initMusic() {
        const config = getConfig()
        const audioSource = this.getComponent(AudioSource)
        const skillClip = await util.resource.loadResource<AudioClip>(
            this.resourceDir + "/" + this.state.id + "/music/skill", AudioClip)
        if (skillClip) {
            this.playSkillMusic = () => {
                audioSource.clip = skillClip
                audioSource.volume = config.volume * config.volumeDetail.character
                audioSource.play()
            }
        }
        const attackClip = await util.resource.loadResource<AudioClip>(
            this.resourceDir + "/" + this.state.id + "/music/attack", AudioClip)
        if (attackClip) {
            this.playAttackMusic = () => {
                audioSource.clip = attackClip
                audioSource.volume = config.volume * config.volumeDetail.character
                audioSource.play()
            }
        }
    }

}