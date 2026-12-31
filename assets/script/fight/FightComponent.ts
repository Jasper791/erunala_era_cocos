import { _decorator, AudioClip, AudioSource, Button, Color, Component, dragonBones, error, find, Label, log, Node, Prefab, resources, Sprite, SpriteFrame, sp, UITransform, Widget, EditBox } from 'cc';
import { CharacterCreateData } from '../../common/game/character/CharacterCreateData';
import { ElvesCreateData } from '../../common/game/elves/ElvesCreateData';
import { CharacterComponent } from '../../resources/prefab-resource/CharacterComponent';
import { ElvesComponent } from '../../resources/prefab-resource/ElvesComponent';
import { BaseUnitComponent } from '../../resources/prefab-resource/BaseUnitComponent';
import { PreLoadingManager } from '../../resources/prefab-resource/pre-loading/PreLoadingManager';
import { CharacterEnum } from '../../common/game/character/CharacterEnum';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import {util} from "../../common/util/Util";
import { getConfig } from '../../common/Config';
import { common } from '../../common/Common';
import HttpApi from '../../serviceNet/http/HttpApi';
import { CombatStep } from '../../common/game/battle/BattleLogDecoder';
import { resolveReplaySteps } from '../../common/game/battle/BattleEngine';
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';
export { LeftPosition, LeftAttackPosition } from './FightPosition';
const { ccclass, property } = _decorator;

export type FightPhase = 'idle' | 'loading' | 'round-begin' | 'unit-acting' | 'round-end' | 'finished'
export type Camp = 'left' | 'right' | null

export interface FightState {
    phase: FightPhase
    currentRound: number
    activeUnitName: string | null
    activeUnitCamp: Camp
    activeUnitType: 'character' | 'elves' | null
    leftAlive: number
    rightAlive: number
    animationEnabled: boolean
    isFinished: boolean
    winner: Camp
}

@ccclass('FightMapComponent')
export class FightMapComponent extends Component {
    public playAnimation: boolean = true

    private $phase: FightPhase = 'idle'
    public get phase(): FightPhase { return this.$phase }

    private $currentRound = 0
    public get currentRound() { return this.$currentRound }

    private $currentActiveUnit: BaseUnitComponent | null = null
    public get currentActiveUnit(): BaseUnitComponent | null { return this.$currentActiveUnit }

    private $currentActiveCamp: Camp = null
    public get currentActiveCamp(): Camp { return this.$currentActiveCamp }

    private $currentActiveCharacter: BaseUnitComponent | null = null
    public get currentActiveCharacter(): BaseUnitComponent | null {
        return this.$currentActiveCharacter
    }

    private $winner: Camp = null
    public get winner(): Camp { return this.$winner }

    public readonly leftQueue: Set<BaseUnitComponent> = new Set()
    public readonly rightQueue: Set<BaseUnitComponent> = new Set()

    public leftQueuePopulation = 0
    public rightQueuePopulation = 0

    public animationTimeScale: number = 1
    private $skipped = false
    private $replayFinalHps: number[] = []

    private $allCharacterQueue: Set<CharacterComponent> = new Set
    public get allCharacterQueue() { return this.$allCharacterQueue }
    private $allLiveCharacterQueue: Set<CharacterComponent> = new Set
    public get allLiveCharacterQueue() { return this.$allLiveCharacterQueue }
    private $allDeadCharacterQueue: Set<CharacterComponent> = new Set
    public get allDeadCharacterQueue() { return this.$allDeadCharacterQueue }

    private $allElvesQueue: Set<ElvesComponent> = new Set
    public get allElvesQueue() { return this.$allElvesQueue }
    private $allLiveElvesQueue: Set<ElvesComponent> = new Set
    public get allLiveElvesQueue() { return this.$allLiveElvesQueue }
    private $allDeadElvesQueue: Set<ElvesComponent> = new Set
    public get allDeadElvesQueue() { return this.$allDeadElvesQueue }

    private atkUnits: BaseUnitComponent[] = []
    private defUnits: BaseUnitComponent[] = []

    public getState(): FightState {
        const u = this.$currentActiveUnit
        return {
            phase: this.$phase,
            currentRound: this.$currentRound,
            activeUnitName: u ? (u.state?.mateData?.name ?? u.state?.name ?? null) : null,
            activeUnitCamp: this.$currentActiveCamp,
            activeUnitType: u instanceof CharacterComponent ? 'character' : u instanceof ElvesComponent ? 'elves' : null,
            leftAlive: this.leftQueuePopulation,
            rightAlive: this.rightQueuePopulation,
            animationEnabled: this.playAnimation,
            isFinished: this.$phase === 'finished',
            winner: this.$winner,
        }
    }

    private setPhase(p: FightPhase) {
        this.$phase = p
    }

    private beginUnitAction(unit: BaseUnitComponent) {
        this.$currentActiveUnit = unit
        this.$currentActiveCharacter = unit
        this.$currentActiveCamp = (unit as any).direction ?? null
        this.$phase = 'unit-acting'
    }

    private endUnitAction() {
        this.$currentActiveUnit = null
        this.$currentActiveCharacter = null
        this.$currentActiveCamp = null
        this.$phase = 'round-begin'
    }

    @property(Node)
    private progressNode: Node

    protected async onLoad() {
        this.playAnimation = false
        this.setPhase('loading')
        const w = window as any;
        if (w.__AUTO_REPLAY && w.__AUTO_REPLAY.battleType) {
            common.replay.battleType = w.__AUTO_REPLAY.battleType;
            common.replay.seed = w.__AUTO_REPLAY.seed || "999999";
            log('[Replay] ✅ 注入: battleType=' + common.replay.battleType + ' seed=' + common.replay.seed);
        }
        const isReplayMode = common.replay.isReplay;

        const loading = PreLoadingManager.instance;
        loading.lock();
        await loading.show('战斗加载中...');
        loading.setProgress(0.05)

        if (isReplayMode) {
            loading.setMessage('加载布阵数据...');
            await this.$prepareReplayQueues();
            loading.setProgress(0.2)
        }

        let progress = 0.2;
        loading.setProgress(progress)

        if (isReplayMode) {
            loading.setMessage('创建战斗单位...');
            await this.$createReplayUnitsInOrder(loading);
        } else {
            let heroProgress = 0.2, elfProgress = 0.5
            const onHeroStep = () => { heroProgress = Math.min(0.5, heroProgress + 0.3 / Math.max(common.leftCharacterQueue.length + common.rightCharacterQueue.length, 1)); loading.setProgress(heroProgress) }
            const onElfStep = () => { elfProgress = Math.min(0.7, elfProgress + 0.2 / Math.max(common.leftElvesQueue.length + common.rightElvesQueue.length, 1)); loading.setProgress(elfProgress) }
            const padQueue = (queue: any[], direction: string) => {
                const valid = queue.filter((q: any) => q && q.id && ElvesEnum[q.id])
                const dropped = queue.filter((q: any) => !(q && q.id && ElvesEnum[q.id]))
                if (dropped.length > 0) {
                    log(`[Fight] ⚠️ ${direction} 队列丢弃 ${dropped.length} 只无效精灵(id=${dropped.map((q: any) => q && q.id).join(',')})`)
                }
                return valid
            }
            common.leftElvesQueue = padQueue(common.leftElvesQueue, "left") as any
            common.rightElvesQueue = padQueue(common.rightElvesQueue, "right") as any
            const heroQueue = [ ...common.leftCharacterQueue , ...common.rightCharacterQueue ]
            const elfQueue = [ ...common.leftElvesQueue , ...common.rightElvesQueue ]
            log(`[Fight] heroQueue directions: ${heroQueue.map((q: any) => `${q.id}(dir=${q.direction})`).join(', ')}`)
            log(`[Fight] elfQueue directions: ${elfQueue.map((q: any) => `${q.id}(dir=${q.direction})`).join(', ')}`)
            await Promise.all([
                this.createCharacterToMap(heroQueue, onHeroStep, false),
                this.createElvesToMap(elfQueue, onElfStep, false),
            ])
        }

        loading.setProgress(0.8)
        loading.setMessage('初始化场景...');
        await this.setFightScene()
        loading.setProgress(0.95)
        loading.setMessage('准备战斗...');
        await new Promise(res => setTimeout(res, 300));

        log(`[Fight] ═══════════════════════════════════════════`)
        log(`[Fight] ✅ 所有战斗资源加载完成, 即将开始战斗`)
        log(`[Fight]    我方存活: ${this.leftQueuePopulation} | 敌方存活: ${this.rightQueuePopulation}`)
        log(`[Fight]    战斗模式: ${isReplayMode ? '回放模式' : '实时对战模式'}`)
        log(`[Fight] ═══════════════════════════════════════════`)

        loading.setProgress(1)
        loading.unlock()
        await loading.hide()
        await new Promise(res => setTimeout(res, 100))

        if (isReplayMode) {
            this.$fistRoundHideDone = true
            this.playAnimation = true
            for (const unit of this.getAllLiveUnits()) {
                if (!unit || typeof (unit as any).playCharacterAnimation !== 'function') continue
                await unit.playCharacterAnimation(
                    (unit as any).restAnimation || "rest",
                    null, false
                )
            }
            await this.replayBattle();
        } else {
            if (await this.nextRound()) this.fightSuccess()
            else this.fightFailure()
        }

        w.__AUTO_REPLAY = null;
    }

    /**
     * 回放专用: 从 battle_log 拉数据 → 排序 → 存 common.replay.units 给 $createReplayUnitsInOrder 按顺序创建
     * - DB units JSON 可能未排序, 这里按合约 sortUnitsByPosition 规则 (row↑ clo↑) 全局排序
     * - 排序后 push 顺序 = CombatStep attackerIdx/targetIdx 索引顺序
     */
    private async $prepareReplayQueues() {
        const rp = common.replay;
        const row = await HttpApi.getBattleLog(rp.battleType, rp.seed);
        if (!row) {
            log('[Replay] ❌ $prepareReplayQueues: 未找到 battle_log');
            return;
        }
        const atkRaw = JSON.parse(row.atkUnitsJson || "[]") || [];
        const defRaw = JSON.parse(row.defUnitsJson || "[]") || [];
        log('[Replay] atkRaw样例=', JSON.stringify(atkRaw[0]));
        log('[Replay] defRaw样例=', JSON.stringify(defRaw[0]));

        const sortByPosition = (units: any[]) => {
            return units.sort((a, b) => {
                const ar = a.row ?? 2, ac = a.clo ?? 2;
                const br = b.row ?? 2, bc = b.clo ?? 2;
                if (ar !== br) return ar - br;
                return ac - bc;
            });
        };
        const atkSorted = sortByPosition(atkRaw);
        const defSorted = sortByPosition(defRaw);
        log('[Replay] $prepareReplayQueues: atk=' + atkSorted.length + ' def=' + defSorted.length);

        rp.atkUnitsData = atkSorted;
        rp.defUnitsData = defSorted;
    }

    /**
     * 回放专用: 按 $prepareReplayQueues 排好序的 atkUnitsData / defUnitsData
     * 依次创建英雄和精灵, push 到 atkUnits / defUnits
     * 关键: push 顺序 = 合约 sortUnitsByPosition 排序后顺序 = CombatStep 索引!
     */
    private async $createReplayUnitsInOrder(loading?: PreLoadingManager) {
        const rp = common.replay;
        const fighterOf = (u: any) => u.fighter || {};
        const heroKeys = Object.keys(CharacterEnum);
        const elfKeys = Object.keys(ElvesEnum);
        let heroCounter = 0, elfCounter = 0;

        const allUnits = [...rp.atkUnitsData, ...rp.defUnitsData];
        const total = Math.max(allUnits.length, 1);
        let done = 0;
        const reportProgress = () => {
            if (!loading) return;
            const p = 0.2 + (done / total) * 0.6;
            loading.setProgress(Math.min(0.78, p));
        };

        const createOne = async (u: any, direction: "left" | "right"): Promise<BaseUnitComponent | null> => {
            const fighter = fighterOf(u);
            const row = u.row ?? 2;
            const clo = u.clo ?? 2;
            // 兼容不同的type字段命名：elves/elf/spirit/精灵 → 精灵类型；其他走英雄类型
            const unitType = String(u.type ?? "").toLowerCase();
            const isElf = unitType === "elves" || unitType === "elf" || unitType === "spirit" || u.kind === "elves";
            log('[Replay] 单位创建 direction=', direction, ' type=', u.type, ' isElf=', isElf, ' row=', row, ' clo=', clo);
            if (isElf) {
                // 优先使用服务端下发的精灵模板ID，没有的话再轮询兜底
                const serverTemplateId = String(u.templateId ?? u.elfId ?? u.id ?? "").trim();
                let enumId = "";
                if (serverTemplateId && ElvesEnum[serverTemplateId]) {
                    enumId = serverTemplateId;
                } else {
                    enumId = elfKeys[elfCounter++ % elfKeys.length];
                    log('[Replay] 精灵模板ID兜底轮询 server=', serverTemplateId, ' 使用=', enumId);
                }
                log('[Replay] 创建精灵 serverId=', u.serverId ?? u.id, ' 模板ID=', enumId, ' row=', row, ' clo=', clo);
                const prefab = await util.resource.loadResource<Prefab>("prefab-resource/Elves", Prefab);
                return await new Promise<BaseUnitComponent | null>((res) => {
                    prefab.createNode(async (err, node) => {
                        if (err) { log('[Replay] create elf err: ' + err); res(null); return; }
                        this.node.addChild(node);
                        const comp = node.getComponent(ElvesComponent);
                        const ok = await comp.initCharacter({
                            id: enumId,
                            serverId: String(u.serverId ?? u.id ?? 0),
                            lv: u.lv ?? 1,
                            star: u.star ?? 1,
                            direction, row, clo,
                            extra: {
                                maxHp: fighter.hp ?? 1000,
                                attack: fighter.atk ?? 100,
                                defence: fighter.defenceGrowth ?? 50,
                                critical: fighter.critical ?? 5,
                                dodge: fighter.dodge ?? 5,
                                pierce: fighter.pierce ?? 5,
                                speed: fighter.speed ?? 100,
                                block: fighter.block ?? 0,
                                curePercent: fighter.curePercent ?? 0,
                            } as any,
                        } as any, this);
                        if (!ok) { res(null); return; }
                        if (direction === "left") { this.leftQueuePopulation++; this.atkUnits.push(comp); }
                        else { this.rightQueuePopulation++; this.defUnits.push(comp); }
                        this.$allElvesQueue.add(comp);
                        this.$allLiveElvesQueue.add(comp);
                        done++; reportProgress();
                        res(comp);
                    });
                });
            } else {
                // 优先使用服务端下发的英雄模板ID，没有的话再轮询兜底
                const serverHeroId = String(u.templateId ?? u.heroId ?? u.id ?? "").trim();
                let enumId = "";
                if (serverHeroId && CharacterEnum[serverHeroId]) {
                    enumId = serverHeroId;
                } else {
                    enumId = heroKeys[heroCounter++ % heroKeys.length];
                    log('[Replay] 英雄模板ID兜底轮询 server=', serverHeroId, ' 使用=', enumId);
                }
                log('[Replay] 创建英雄 serverId=', u.serverId ?? u.id, ' 模板ID=', enumId, ' row=', row, ' clo=', clo);
                const prefab = await util.resource.loadResource<Prefab>("prefab-resource/Character", Prefab);
                return await new Promise<BaseUnitComponent | null>((res) => {
                    prefab.createNode(async (err, node) => {
                        if (err) { log('[Replay] create hero err: ' + err); res(null); return; }
                        this.node.addChild(node);
                        const comp = node.getComponent(CharacterComponent);
                        const ok = await comp.initCharacter({
                            id: enumId,
                            serverId: String(u.serverId ?? u.id ?? 0),
                            lv: u.lv ?? 1,
                            star: u.star ?? 1,
                            direction, row, clo,
                            extra: {
                                maxHp: fighter.hp ?? 1000,
                                attack: fighter.atk ?? 100,
                                defence: fighter.defenceGrowth ?? 50,
                                critical: fighter.critical ?? 5,
                                dodge: fighter.dodge ?? 5,
                                pierce: fighter.pierce ?? 5,
                                speed: fighter.speed ?? 100,
                                block: fighter.block ?? 0,
                                curePercent: fighter.curePercent ?? 0,
                            } as any,
                        }, this);
                        if (!ok) { res(null); return; }
                        if (direction === "left") { this.leftQueuePopulation++; this.atkUnits.push(comp); }
                        else { this.rightQueuePopulation++; this.defUnits.push(comp); }
                        this.$allCharacterQueue.add(comp);
                        this.$allLiveCharacterQueue.add(comp);
                        done++; reportProgress();
                        res(comp);
                    });
                });
            }
        };

        log('[Replay] $createReplayUnitsInOrder: atk (' + rp.atkUnitsData.length + ') def (' + rp.defUnitsData.length + ')');
        for (const u of rp.atkUnitsData) {
            await createOne(u, "left");
        }
        for (const u of rp.defUnitsData) {
            await createOne(u, "right");
        }
        log('[Replay] 顺序创建完成: atkUnits=' + this.atkUnits.length + ' defUnits=' + this.defUnits.length);

        const scale = this.animationTimeScale;
        [...this.atkUnits, ...this.defUnits].forEach(u => u.setAnimationTimeScale(scale));
        log('[Replay] ✅ 单位动画速度已同步: ' + scale);
    }

    /**
     * 回放模式: 从服务端拉 battle_log, 解码 CombatStep[], 逐帧执行
     * 约定: 攻方=左侧(leftQueue), 守方=右侧(rightQueue)
     */
    private async replayBattle() {
        const rp = common.replay;
        log('[Replay] battleType=', rp.battleType, 'seed=', rp.seed, 'atk units=', this.atkUnits.length, 'def units=', this.defUnits.length);

        this.$replayLog('[Replay] 战斗类型=' + rp.battleType + ' seed=' + rp.seed);

        const row = await HttpApi.getBattleLog(rp.battleType, rp.seed);
        if (!row) {
            this.$replayLog('[Replay] ❌ 未找到 battle_log, 直接失败');
            log('[Replay] 未找到 battle_log, 直接失败');
            this.fightFailure();
            return;
        }
        this.$replayLog('[Replay] ✅ 服务端返回 battle_log (id=' + row.id + ')');

        const resolved = resolveReplaySteps(
            rp.battleType, rp.seed,
            row.atkUnitsJson || "[]",
            row.defUnitsJson || "[]",
            row.logsData || ""
        );
        log('[Replay] steps=', resolved.steps.length, 'finalHps=', resolved.finalHps);
        this.$replayFinalHps = resolved.finalHps || [];
        const fhStr = (resolved.finalHps || []).join(',');
        this.$replayLog('[Replay] 📋 共 ' + resolved.steps.length + ' 步, finalHps=[' + fhStr + ']  (来源: ' + resolved.source + ')');

        if (!resolved.steps || !resolved.steps.length) {
            this.fightFailure();
            return;
        }

        for (let i = 0; i < resolved.steps.length; i++) {
            if (this.$skipped) {
                log('[Replay] ⏭️ 跳过触发, 提前终止回放');
                this.$replayLog('[Replay] ⏭️ 用户跳过回放, 直接结算结果');
                break;
            }
            const step = resolved.steps[i];
            if (!step) continue;
            this.$currentRound = step.round;
            const roundLabel = find("Canvas/RoundNode")?.getComponent(Label);
            if (roundLabel) roundLabel.string = "回合: " + step.round;

            this.$replayStepLog(i, step);

            const timeoutMs = 10000 / Math.max(0.5, this.animationTimeScale);
            try {
                await Promise.race([
                    this.playReplayStep(step),
                    new Promise(res => setTimeout(() => {
                        log('[Replay] ⚠️ step#' + i + ' R' + step.round + ' 超时(' + timeoutMs.toFixed(0) + 'ms), 强制跳过');
                        res(null);
                    }, timeoutMs))
                ]);
            } catch (err) {
                log('[Replay] ❌ step#' + i + ' R' + step.round + ' 异常: ' + err);
            }

            if (this.playAnimation) {
                const stepDelay = 500 / Math.max(0.5, this.animationTimeScale);
                await new Promise(res => setTimeout(res, stepDelay));
            }
        }

        await new Promise(res => setTimeout(res, 300));

        if (this.$skipped && this.$replayFinalHps.length > 0) {
            log('[Replay] ⏭️ 跳过结算: 应用最终HP');
            this.$replayLog('[Replay] ⏭️ 跳过结算: 应用最终HP [' + this.$replayFinalHps.join(',') + ']');
            for (let i = 0; i < this.atkUnits.length && i < this.$replayFinalHps.length; i++) {
                this.atkUnits[i].state.hp = this.$replayFinalHps[i];
                this.atkUnits[i].updateUi();
            }
            for (let i = 0; i < this.defUnits.length && (this.atkUnits.length + i) < this.$replayFinalHps.length; i++) {
                this.defUnits[i].state.hp = this.$replayFinalHps[this.atkUnits.length + i];
                this.defUnits[i].updateUi();
            }
        }

        const atkAlive = this.atkUnits.some(u => this.isUnitAlive(u) && u.state.hp > 0);
        const result = atkAlive ? '攻方胜' : '守方胜';
        this.$replayLog('[Replay] 🏁 回放结束: ' + result + ' (DB fh=[' + row.finalHps + '])');
        if (atkAlive) this.fightSuccess(); else this.fightFailure();
    }

    private $replayLogPanel: Node | null = null;
    private $replayLogLines: Label[] = [];
    private $replayLogMaxLines = 40;

    private $ensureLogPanel() {
        if (this.$replayLogPanel && this.$replayLogPanel.isValid) return;
        const canvas = find("Canvas");
        if (!canvas) return;
        const panel = new Node("ReplayLogPanel");
        panel.layer = canvas.layer;
        const ui = panel.addComponent(UITransform);
        ui.setContentSize(360, 800);
        const w = panel.addComponent(Widget);
        w.isAlignRight = true; w.right = 10;
        w.isAlignTop = true; w.top = 10;
        w.isAlignBottom = false;
        panel.setParent(canvas);
        panel.setSiblingIndex(999);

        const titleNode = new Node("Title");
        titleNode.layer = canvas.layer;
        const tui = titleNode.addComponent(UITransform); tui.setContentSize(360, 28);
        const tlabel = titleNode.addComponent(Label);
        tlabel.string = "⚔️ 战斗回放调试 (seed=" + common.replay.seed + ")";
        tlabel.fontSize = 16;
        tlabel.color = new Color(255, 220, 100, 255);
        titleNode.setParent(panel);
        titleNode.setPosition(0, 386);

        this.$replayLogPanel = panel;
    }

    private $replayLog(msg: string) {
        log('[Replay-UI]', msg);
        this.$ensureLogPanel();
        if (!this.$replayLogPanel) return;

        const canvas = find("Canvas");
        const lineNode = new Node("Line_" + this.$replayLogLines.length);
        lineNode.layer = canvas.layer;
        const ui = lineNode.addComponent(UITransform);
        ui.setContentSize(350, 22);
        const label = lineNode.addComponent(Label);
        label.string = msg;
        label.fontSize = 12;
        label.lineHeight = 16;
        label.color = new Color(200, 220, 255, 255);
        lineNode.setParent(this.$replayLogPanel);

        this.$replayLogLines.push(label);
        this.$repositionLogLines();
    }

    private $replayStepLog(idx: number, step: CombatStep) {
        const flags: string[] = [];
        if (step.dodged) flags.push('闪避');
        if (step.crit) flags.push('暴击');
        if (step.blocked) flags.push('格挡');
        const flagStr = flags.length ? ' [' + flags.join(',') + ']' : '';
        const msg = '#' + idx + ' R' + step.round + ' ' + (step.side === 1 ? 'ATK' : 'DEF') + '[' + step.attackerIdx + ']→[' + step.targetIdx + '] dmg=' + step.damage + flagStr + ' → tHp=' + step.targetHpAfter;
        this.$replayLog(msg);
    }

    private $repositionLogLines() {
        if (!this.$replayLogPanel) return;
        const lines = this.$replayLogLines;
        if (lines.length > this.$replayLogMaxLines) {
            const toRemove = lines.splice(0, lines.length - this.$replayLogMaxLines);
            for (const l of toRemove) {
                if (l.node && l.node.isValid) l.node.destroy();
            }
        }
        const total = lines.length;
        for (let i = 0; i < total; i++) {
            const ln = lines[i].node;
            const y = 360 - i * 18;
            ln.setPosition(-5, y);
        }
    }

    private async playReplayStep(step: CombatStep) {
        const isGlobalIdx = common.replay.battleType === 1 || common.replay.battleType === 2;

        let attacker: any, target: any;
        if (isGlobalIdx) {
            attacker = step.attackerIdx === 0 ? this.atkUnits[0] : this.defUnits[0];
            target = step.targetIdx === 0 ? this.atkUnits[0] : this.defUnits[0];
        } else {
            const isAtkAttacker = step.side === 1;
            const attackerTeam = isAtkAttacker ? this.atkUnits : this.defUnits;
            const targetTeam = isAtkAttacker ? this.defUnits : this.atkUnits;
            attacker = attackerTeam[step.attackerIdx];
            target = targetTeam[step.targetIdx];
        }

        if (!attacker || !target) {
            log('[Replay] R' + step.round + ' skip: idx 越界 (attackerIdx=' + step.attackerIdx + ' targetIdx=' + step.targetIdx + ' atkLen=' + this.atkUnits.length + ' defLen=' + this.defUnits.length + ')');
            return;
        }

        if (!this.isUnitAlive(attacker) || !this.isUnitAlive(target)) {
            log('[Replay] R' + step.round + ' skip: 单位已死亡');
            return;
        }

        log('[Replay] R' + step.round + ' ' + (step.side === 1 ? 'ATK' : 'DEF') + '[' + step.attackerIdx + '] → [' + step.targetIdx + '] dmg=' + step.damage + ' dodged=' + step.dodged + ' crit=' + step.crit + ' blocked=' + step.blocked);

        /** 复用 BaseUnitComponent 现成的移动: 走到敌方攻击位, 返回归位函数 */
        const goBack = await attacker.moveCharacterToEnemyCoordinate(target.coordinate.row, target.coordinate.clo);

        await attacker.playCharacterAnimation("attack", 1, true);

        if (step.dodged) {
            target.showString("闪避!", { r: 255, g: 255, b: 0, fontSize: 32 });
        } else if (step.blocked) {
            const blockEffect = target.node.getChildByName("BlockEffect");
            if (blockEffect) {
                blockEffect.active = true;
                const anim = blockEffect.getComponent(dragonBones.ArmatureDisplay);
                if (anim) {
                    anim.playAnimation("blockEffect", 1);
                    anim.once(dragonBones.EventObject.COMPLETE as any, () => { blockEffect.active = false; }, this);
                }
            }
            target.showString("格挡-" + Math.ceil(step.damage * 0.5), { r: 180, g: 180, b: 255, fontSize: 28 });
            target.state.hp = step.targetHpAfter;
            target.updateUi();
        } else {
            const critPrefix = step.crit ? "暴击!" : "";
            const color = step.crit ? { r: 255, g: 50, b: 0 } : { r: 240, g: 15, b: 15 };
            target.showString(critPrefix + "-" + step.damage, { ...color, fontSize: step.crit ? 36 : 28 });
            target.state.hp = step.targetHpAfter;
            target.updateUi();
            if (this.playAnimation) {
                await target.playCharacterAnimation("hurt", 1, false);
            }
        }

        if (target.state.hp <= 0) {
            target.state.hp = 0;
            target.updateUi();
            await this.$unitDead(target);
        }

        /** 复用现成的归位函数 */
        await goBack();
    }

    private $unitDead(unit: BaseUnitComponent): Promise<void> {
        return new Promise((res) => {
            if (!unit.getOwnLiveQueue(this).has(unit)) {
                res()
                return
            }
            unit.getOwnLiveQueue(this).delete(unit);
            unit.direction === "left" ? this.leftQueuePopulation-- : this.rightQueuePopulation--;

            try {
                const drangoNode = unit.node.getChildByName("DrangoNode")
                if (drangoNode) {
                    const skel = drangoNode.getComponent(sp.Skeleton)
                    if (skel) {
                        // 清除 complete listener，防止动画完成时回调到已死亡单位
                        try { skel.setCompleteListener(null) } catch {}
                        // 停止所有动画轨道，防止 WASM 内部状态不一致
                        try { skel.clearTracks() } catch {}
                        // 禁用 Spine 组件
                        skel.enabled = false
                    }
                }
            } catch {}
            // 立即禁用节点
            unit.node.active = false;
            // 延迟到下一帧销毁节点，让 Cocos 渲染管理器有时间从 dirty 列表中移除组件
            // 这是阻止 WASM 内存访问崩溃的关键：节点销毁后，渲染管理器不再遍历到这个 Spine
            const deadNode = unit.node
            setTimeout(() => {
                try {
                    if (deadNode && deadNode.isValid) deadNode.destroy()
                } catch {}
            }, 0)
            unit.state.onDead(unit, null, this);
            res();
        });
    }

    private $firstRoundHideDone = false

    public async nextRound(): Promise<boolean> {
        const allLive = this.getAllLiveUnits()
        for (let i = 0; i < allLive.length; i++) {
            if (this.isUnitAlive(allLive[i]))
                await allLive[i].state.onFightBegin(allLive[i], this)
        }
        this.setPhase('round-begin')

        if (!this.$firstRoundHideDone) {
            this.$firstRoundHideDone = true
            this.playAnimation = true
            const loading = PreLoadingManager.instance
            loading.setProgress(1)
            try { await loading.hide() } catch (e) { log('[Fight] ⚠️ loading.hide() failed, ignore:', e) }
            await new Promise(res => setTimeout(res, 100))
            for (const unit of this.getAllLiveUnits()) {
                if (!unit || typeof (unit as any).playCharacterAnimation !== 'function') continue
                try {
                    await unit.playCharacterAnimation(
                        (unit as any).restAnimation || "rest",
                        null, false
                    )
                } catch (e) {
                    log('[Fight] ⚠️ rest animation failed for', unit.state?.name ?? '?', e)
                }
            }
        }

        while(1) {
            if (this.$skipped) {
                log('[Fight] ⏭️ 跳过触发, 提前终止 nextRound');
                this.setPhase('finished')
                this.$winner = this.leftQueuePopulation > 0 && this.rightQueuePopulation <= 0 ? 'left' : 'right'
                return this.$winner === 'left';
            }
            this.$currentRound++
            const allUnits = this.getAllLiveUnits()
            const leftUnits = allUnits.filter(u => (u as any).direction === 'left').sort((a , b) => b.state.speed - a.state.speed)
            const rightUnits = allUnits.filter(u => (u as any).direction === 'right').sort((a , b) => b.state.speed - a.state.speed)
            this.leftQueuePopulation = leftUnits.length
            this.rightQueuePopulation = rightUnits.length
            const sorted: BaseUnitComponent[] = []
            const maxN = Math.max(leftUnits.length, rightUnits.length)
            for (let i = 0; i < maxN; i++) {
                if (i < leftUnits.length) sorted.push(leftUnits[i])
                if (i < rightUnits.length) sorted.push(rightUnits[i])
            }
            find("Canvas/RoundNode").getComponent(Label).string = "回合: " + this.$currentRound
            log(`[Fight] === Round ${this.$currentRound} begin | L=${this.leftQueuePopulation} R=${this.rightQueuePopulation} | speed order: ${sorted.map(u => u.state?.mateData?.name ?? u.state?.name ?? '?').join(' > ')}`)
            if (this.leftQueuePopulation <= 0) { this.$winner = 'right'; this.setPhase('finished'); return false }
            else if (this.rightQueuePopulation <= 0) { this.$winner = 'left'; this.setPhase('finished'); return true }
            else if (this.$currentRound >= 150) { this.$winner = 'right'; this.setPhase('finished'); return false }
            if (this.playAnimation) await new Promise(res => setTimeout(res, 600))
            const roundEventQueue = this.$roundEventMap.get(this.$currentRound)
            if (roundEventQueue) {
                this.$roundEventMap.delete(this.$currentRound)
                for (let i = 0; i < roundEventQueue.length; i++) {
                    try {
                        await roundEventQueue[i](this)
                    } catch (e) {
                        log(`[Fight] ⚠️ roundEvent callback [${i}] failed, skip:`, e)
                    }
                }
            }
            for (let i = 0; i < sorted.length; i++) {
                await sorted[i].state.onRoundBegin(sorted[i] , this)
                if (this.isUnitAlive(sorted[i])) {
                    if (sorted[i].state.otherState && sorted[i].state.otherState.isBurn > 0) {
                        sorted[i].state.hp -= sorted[i].state.hp * (Math.random() * 0.03 + 0.05)
                        if (this.playAnimation) {
                            setTimeout(() => {
                                sorted[i].showString(
                                    "烧伤-" + Math.ceil(sorted[i].state.hp * 0.05) ,
                                    {scaleX: 0.6, scaleY: 0.6, r: 240 , g: 10, b: 10}
                                )
                            } , 100)
                        }
                    }
                    sorted[i].updateUi()
                }
                if (this.isUnitAlive(sorted[i])) {
                    if (sorted[i].state.otherState && sorted[i].state.otherState.isPoison > 0) {
                        sorted[i].state.hp -= sorted[i].state.hp * (Math.random() * 0.05 + 0.03)
                        if (this.playAnimation) {
                            setTimeout(() => {
                                sorted[i].showString(
                                    "中毒-" + Math.ceil(sorted[i].state.hp * 0.05) ,
                                    {scaleX: 0.6, scaleY: 0.6, r: 240 , g: 10, b: 10}
                                )
                            } , 150)
                        }
                    }
                    sorted[i].updateUi()
                }
            }
            for (let i = 0; i < sorted.length; i++) {
                if (this.isUnitAlive(sorted[i])) {
                    const unit = sorted[i]
                    const name = unit.state?.mateData?.name ?? unit.state?.name ?? '?'
                    const camp = (unit as any).direction === 'left' ? '我方' : '敌方'
                    log(`[Fight] ⚔️ [Round ${this.$currentRound}] ${camp} ${name} 开始行动...`)
                    this.beginUnitAction(unit)
                    await unit.beginAction()
                    if (unit.awaitQueue.length > 0) {
                        log(`[Fight]   ⏳ ${name} 等待 ${unit.awaitQueue.length} 个尾端动画完成...`)
                        try { await Promise.all(unit.awaitQueue) } catch (e) { console.warn('[Fight]   ⚠️ awaitQueue exception, skip:', e) }
                    }
                    unit.awaitQueue = []
                    this.endUnitAction()
                    log(`[Fight] ✅ [Round ${this.$currentRound}] ${camp} ${name} 行动完毕 | L=${this.leftQueuePopulation} R=${this.rightQueuePopulation}`)
                }
                const liveNow = this.getAllLiveUnits()
                this.leftQueuePopulation = liveNow.filter(u => (u as any).direction === 'left').length
                this.rightQueuePopulation = liveNow.filter(u => (u as any).direction === 'right').length
                if (this.$skipped) {
                    log('[Fight] ⏭️ 跳过触发, 终止当前回合');
                    this.setPhase('finished')
                    this.$winner = this.leftQueuePopulation > 0 && this.rightQueuePopulation <= 0 ? 'left' : 'right'
                    return this.$winner === 'left'
                }
                if (this.leftQueuePopulation <= 0) { this.$winner = 'right'; this.setPhase('finished'); return false }
                else if (this.rightQueuePopulation <= 0) { this.$winner = 'left'; this.setPhase('finished'); return true }
                else if (this.$currentRound >= 150) { this.$winner = 'right'; this.setPhase('finished'); return false }
                if (this.playAnimation) await new Promise(res => setTimeout(res, 350))
            }
            for (let i = 0; i < sorted.length; i++) {
                if (this.isUnitAlive(sorted[i]))
                    await sorted[i].state.onRoundEnd(sorted[i] , this)
            }
        }
    }

    public getAllLiveUnits(): BaseUnitComponent[] {
        const aliveFilter = (u: BaseUnitComponent) => {
            if (!u || typeof (u as any).playCharacterAnimation !== 'function') return false
            if (!u.node || !u.node.isValid || !u.node.active) return false
            if (!u.state || u.state.hp <= 0) return false
            return true
        }
        const chars: BaseUnitComponent[] = Array.from(this.$allLiveCharacterQueue).filter(u => {
            const ok = aliveFilter(u)
            if (!ok && u && u.node) this.$allLiveCharacterQueue.delete(u)
            return ok
        }) as any
        const elves: BaseUnitComponent[] = Array.from(this.$allLiveElvesQueue).filter(u => {
            const ok = aliveFilter(u)
            if (!ok && u && u.node) this.$allLiveElvesQueue.delete(u)
            return ok
        }) as any
        return [...chars, ...elves]
    }

    private isUnitAlive(unit: BaseUnitComponent): boolean {
        if (!unit || !unit.node || !unit.node.isValid || !unit.node.active) return false
        if (unit instanceof CharacterComponent) return this.$allLiveCharacterQueue.has(unit)
        if (unit instanceof ElvesComponent) return this.$allLiveElvesQueue.has(unit)
        return false
    }

    public async createCharacterToMap(queue: CharacterCreateData[] , ever?: any, skipSort?: boolean): Promise<boolean> {
        if (!skipSort) queue = queue.sort((a , b) => a.row - b.row)
        log(`[Fight] createCharacterToMap queue: ${queue.map((q: any) => `id=${q.id}(dir=${q.direction},row=${q.row})`).join(', ')}`)
        const prefab =
            await util.resource.loadResource<Prefab>("prefab-resource/Character" , Prefab)
        let successCount = 0
        for (const ccd of queue) {
            await new Promise<void>((res) => {
                prefab.createNode(async (err , node) => {
                    if (err) { error('[Fight] ❌ 英雄节点创建失败: ' + err); res(); return; }
                    this.node.addChild(node)
                    const characterComponent = node.getComponent(CharacterComponent)
                    const ok = await characterComponent.initCharacter(ccd , this)
                    if (!ok) { error(`[Fight] ❌ 英雄 id=${ccd.id} initCharacter 失败`); res(); return; }
                    if (characterComponent.direction === "left") {
                        this.leftQueuePopulation++
                        this.atkUnits.push(characterComponent)
                    } else {
                        this.rightQueuePopulation++
                        this.defUnits.push(characterComponent)
                    }
                    this.$allCharacterQueue.add(characterComponent)
                    this.$allLiveCharacterQueue.add(characterComponent)
                    successCount++
                    ever && ever()
                    res()
                })
            })
        }
        log(`[Fight] ✅ 英雄资源加载完成: 成功 ${successCount}/${queue.length} 只`)
        return true;
    }

    public async createElvesToMap(queue: ElvesCreateData[] , ever?: any, skipSort?: boolean): Promise<boolean> {
        if (!skipSort) queue = queue.sort((a , b) => a.row - b.row)
        if (queue.length === 0) {
            log('[Fight] ✅ 精灵资源加载完成: 本方/敌方均无精灵队伍 (0 只)')
            return true
        }
        const prefab =
            await util.resource.loadResource<Prefab>("prefab-resource/Elves" , Prefab)
        let successCount = 0
        for (const ecd of queue) {
            await new Promise<void>((res) => {
                prefab.createNode(async (err , node) => {
                    if (err) { error('[Fight] ❌ 精灵节点创建失败: ' + err); res(); return; }
                    this.node.addChild(node)
                    const elvesComponent = node.getComponent(ElvesComponent)
                    const ok = await elvesComponent.initCharacter(ecd as any , this)
                    if (!ok) { error(`[Fight] ❌ 精灵 id=${(ecd as any).id} initCharacter 失败`); res(); return; }
                    if (elvesComponent.direction === "left") {
                        this.leftQueuePopulation++
                        this.atkUnits.push(elvesComponent)
                    } else {
                        this.rightQueuePopulation++
                        this.defUnits.push(elvesComponent)
                    }
                    this.$allElvesQueue.add(elvesComponent)
                    this.$allLiveElvesQueue.add(elvesComponent)
                    successCount++
                    ever && ever()
                    res()
                })
            })
        }
        log(`[Fight] ✅ 精灵资源加载完成: 成功 ${successCount}/${queue.length} 只`)
        return true;
    }

    private $roundEventMap = new Map<number , ((fightMap: FightMapComponent) => any)[]>()

    public listenRoundEvent(round: number , callback: (fightMap: FightMapComponent) => void) {
        const eventQueue = this.$roundEventMap.get(round + 1 + this.$currentRound)
        if (eventQueue) return eventQueue.push(callback)
        this.$roundEventMap.set(round + 1 + this.$currentRound , [callback])
    }

    public async skipFight() {
        const result = await DialogManager.confirm("确定要跳过战斗吗")
        if(!result) return
        this.$skipped = true
        this.playAnimation = false
        const skipBtn = this.node.parent.getChildByName("SkipButton")
        if (skipBtn) skipBtn.active = false
        log('[Fight] ⏭️ skipFight: $skipped=true')
    }

    private async setFightScene() {
        const config = getConfig()
        const promiseQueue: Promise<any>[] = []
        promiseQueue.push(new Promise(res => {
            resources.loadDir("fight-resource" , SpriteFrame , (err , s) => {
                if (err) {
                    error('[Fight] ❌ 背景图片加载失败: ' + err)
                    res(0)
                    return
                }
                this.node.getComponent(Sprite).spriteFrame =
                    s[Math.floor(Math.random() * s.length)]
                log(`[Fight] ✅ 背景图片加载完成 (共 ${s.length} 张, 已随机选中 1 张)`)
                res(1)
            })
        }))
        promiseQueue.push(new Promise(res => {
            resources.loadDir("music-resource/fight/bg_music" , AudioClip , (err , s) => {
                if (err) {
                    error('[Fight] ❌ 背景音乐加载失败: ' + err)
                    res(0)
                    return
                }
                const audioSource = this.node.getComponent(AudioSource)
                audioSource.clip = s[Math.floor(Math.random() * s.length)]
                audioSource.volume = config.volume * config.volumeDetail.fight
                audioSource.play()
                log(`[Fight] ✅ 背景音乐加载完成 (共 ${s.length} 首, 已随机播放 1 首)`)
                res(1)
            })
        }))
        await Promise.all(promiseQueue)
        log('[Fight] ✅ 场景资源(背景图+音乐)全部就绪')
    }

    private fightSuccess() {
        this.node.parent.getChildByName("SuccessEnd").active = true
    }

    private fightFailure() {
        this.node.parent.getChildByName("FailureEnd").active = true
    }
}