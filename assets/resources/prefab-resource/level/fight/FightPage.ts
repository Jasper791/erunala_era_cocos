/*
 * 【新增 2026-12-23】PVE 关卡
 * - 关卡战斗页：双方信息、精灵、回合、伤害、倍速、跳过
 * - 挂载：fight 预制体根节点
 * - 状态：未测试。目前包含战斗逻辑，点「战斗开始」会真的向服务器创建房间；待改为只显示
 */
import {
    _decorator,
    BlockInputEvents,
    Button,
    Component,
    director,
    instantiate,
    isValid,
    Label,
    Layout,
    Node,
    Prefab,
    Sprite,
    SpriteFrame,
    Tween,
    tween,
    UITransform,
    Vec3,
} from 'cc';
import { util } from '../../../../common/util/Util';
import { ImageLoader } from '../../../../common/util/resource/ImageLoader';
import PveBattleServiceNet from '../../../../serviceNet/PveBattleServiceNet';
import { PveChainStatus, PveEventType, PveWinner } from '../../../../serviceNet/pve/PveBattleEvent';
import type { PveAttackEvent, PveBattleEnd, PveInt64, PveRoom, PveRoundResult } from '../../../../serviceNet/pve/PveBattleEvent';
import { PvpReplayEventType } from '../../../../serviceNet/PvpBattleServiceNet';
import type { PvpReplay, PvpReplayEvent } from '../../../../serviceNet/PvpBattleServiceNet';
import { isPveServerError } from '../../../../serviceNet/pve/PveServiceNetBasic';
import type { PveFighter, PveStageDetail } from '../../../../serviceNet/PveStageServiceNet';
import { FightUserInfo } from '../../fight/fight-user-info/FightUserInfo';
import type { FightUserItem } from '../../fight/fight-user-info/FightUserInfo';
import { FightResultPopup } from './FightResultPopup';
import type { FightResultUser } from './FightResultPopup';
import { FightType } from './FightType';
import { getLevelMap } from '../level-map/MapContent';
import { arrangeUnits, PveUnit } from '../PveUnit';
import type { PveUnitAnimation } from '../PveUnit';
import { ToastManager } from '../../toast/ToastManager';

const { ccclass, property } = _decorator;

const PREFAB_PATH = 'prefab-resource/level/fight/fight';
const FIGHT_BG_DIR = 'ui-resource/level/levels-bg';

/** 站位: 行距, 以及中间一排相对 fight-area 中心的高度 (让单位站在地面上) */
const ROW_GAP = 240;
const CENTER_Y = -175;

/** 加速倍数 */
const FAST_SPEED = 3;
/** 以下为 1 倍速的时长(秒); 精灵动作长短差别很大, 超过上限的会加速播完 */
const MOVE_TIME = 0.2;
const ATTACK_MAX = 1.4;
const SKILL_MAX = 2.2;
const HIT_MAX = 0.5;
const HEAL_TIME = 0.5;
const ROUND_GAP = 0.3;
const WIN_TIME = 1;
/** 攻击动作播到多少时命中 */
const HIT_POINT = 0.5;
/** 攻击时停在目标前方的距离 */
const ATTACK_DISTANCE = 100;

/** actionType 0、1、2 对应的动作 */
const ACTIONS: PveUnitAnimation[] = ['attack', 'skill1', 'skill2'];

export interface FightPageData {
    /** 地图上的关卡数, 决定用哪张背景 */
    level: number;
    /** 第几章, 从 1 开始 */
    chapterNo: number;
    detail: PveStageDetail;
    /** 12-14 校验通过的挑战凭证 */
    nftId: string;
}

/** PVP 战斗回放的数据 */
export interface PvpFightData {
    me: FightResultUser;
    player: FightResultUser;
    /** 双方阵容，uid 和战报里的一致 */
    players: PveFighter[];
    enemies: PveFighter[];
    /** 11-10 战报 */
    replay: PvpReplay;
}

export interface FightPageHandlers {
    /** 关闭结果弹窗后 */
    onClose?: (win: boolean) => void;
    onNext?: (stageId: number) => void;
}

/**
 * 关卡战斗页, 挂在 fight 预制体根节点上
 * 节点引用不拖也可以, 会按预制体里的节点名自动查找
 *
 * 点「战斗开始」后才创建房间 (房间只有 60 秒有效期), 之后每播完一回合再请求下一回合。
 * 中途断网或超时会重新显示「战斗开始」, 再点会先核对房间, 从服务端的进度继续。
 *
 * 用法:
 *   fightPage.show({ level, chapterNo, detail, nftId }, { onClose: win => {}, onNext: stageId => {} });
 *   await FightPage.openPvp(parent, { me, player, players, enemies, replay });   // PVP 按战报播放，播完后自动关闭
 */
@ccclass('FightPage')
export class FightPage extends Component {

    @property({ type: FightType, displayName: '战斗类型', tooltip: '默认 PVE；也可以在 show 之前用代码改 fightType' })
    fightType: FightType = FightType.PVE;

    @property({ type: Sprite, displayName: '战斗背景', tooltip: '显示背景的节点，拖 bg' })
    bgSprite: Sprite | null = null;

    @property({ type: SpriteFrame, displayName: 'PVP 背景图', tooltip: 'PVE 不用设置，会按关卡自动换图' })
    pvpBg: SpriteFrame | null = null;

    @property({ type: FightUserInfo, displayName: '双方信息', tooltip: 'user-wrap' })
    userInfo: FightUserInfo | null = null;

    @property({ type: Node, displayName: '战斗区域', tooltip: 'fight-area' })
    fightArea: Node | null = null;

    @property({ type: Button, displayName: '战斗开始按钮', tooltip: 'begin-fight-btn' })
    beginBtn: Button | null = null;

    @property({ type: Node, displayName: '返回按钮', tooltip: 'GoBack' })
    goBackBtn: Node | null = null;

    @property({ type: Node, displayName: '遮罩层', tooltip: 'Mask' })
    maskNode: Node | null = null;

    @property({ type: Label, displayName: '回合数', tooltip: 'fight-num/Label' })
    roundLabel: Label | null = null;

    @property({ type: Label, displayName: '伤害', tooltip: 'footer/shanhai/Label' })
    damageLabel: Label | null = null;

    @property({ type: Node, displayName: '倍速按钮', tooltip: 'footer/beishu-btn' })
    speedBtn: Node | null = null;

    @property({ type: Node, displayName: '跳过按钮', tooltip: 'footer/skip-btn' })
    skipBtn: Node | null = null;

    @property({ displayName: '精灵缩放', tooltip: '1 为原战斗场景里的大小' })
    unitScale = 1.6;

    /** 倍速在多场战斗之间保留 */
    private static speed = 1;

    private _data: FightPageData | null = null;
    private _handlers: FightPageHandlers = {};
    /** PVP 战斗回放，PVE 时为 null */
    private _pvp: { data: PvpFightData; finish: () => void } | null = null;
    private _units = new Map<string, PveUnit>();
    /** 场上单位全部创建完 */
    private _unitsReady: Promise<unknown> = Promise.resolve();
    /** 已创建的房间, 中断后用来继续 */
    private _roomId: PveInt64 | null = null;
    private _fighting = false;
    private _skip = false;
    private _damage = 0;
    /** 双方信息, 结果弹窗也要用 */
    private _me: FightResultUser = { nickname: '' };
    private _enemy: FightResultUser = { nickname: '' };
    /** 正在等待的动画时间 */
    private _wait: { left: number; resolve: () => void } | null = null;

    protected onLoad() {
        const root = this.node;
        const labelAt = (path: string) => root.getChildByPath(path)?.getComponent(Label) ?? null;
        this.userInfo ??= root.getChildByName('user-wrap')?.getComponent(FightUserInfo) ?? null;
        this.fightArea ??= root.getChildByName('fight-area');
        this.beginBtn ??= root.getChildByName('begin-fight-btn')?.getComponent(Button) ?? null;
        this.goBackBtn ??= root.getChildByName('GoBack');
        this.maskNode ??= root.getChildByName('Mask');
        this.roundLabel ??= labelAt('fight-num/Label');
        this.damageLabel ??= labelAt('footer/shanhai/Label');
        this.speedBtn ??= root.getChildByPath('footer/beishu-btn');
        this.skipBtn ??= root.getChildByPath('footer/skip-btn');

        // 单位位置由脚本计算, 不用网格布局; 里面的「战斗区域」只是占位文字
        const layout = this.fightArea?.getComponent(Layout);
        if (layout) layout.enabled = false;
        this.fightArea?.destroyAllChildren();
        // 挡住下面的页面, 避免点穿
        if (!this.getComponent(BlockInputEvents)) this.addComponent(BlockInputEvents);

        this.beginBtn?.node.on(Button.EventType.CLICK, this.begin, this);
        this.bindClick(this.goBackBtn, this.onGoBack);
        this.bindClick(this.speedBtn, this.toggleSpeed);
        this.bindClick(this.skipBtn, this.onSkip);
    }

    /** skip-btn 上没有 Button 组件, 自动补上 */
    private bindClick(node: Node | null, handler: () => void) {
        if (!node) return;
        if (!node.getComponent(Button)) node.addComponent(Button);
        node.on(Button.EventType.CLICK, handler, this);
    }

    protected update(dt: number) {
        const wait = this._wait;
        if (!wait) return;
        wait.left -= dt * FightPage.speed;
        if (wait.left <= 0) this.endWait();
    }

    /** 显示战斗页, 节点原来是隐藏的也可以 */
    show(data: FightPageData, handlers: FightPageHandlers = {}) {
        this._data = data;
        this._handlers = handlers;
        this._roomId = null;
        this._skip = false;
        this._fighting = false;
        this.node.active = true;    // 首次激活时会先执行 onLoad

        const { detail } = data;
        this.renderBg(data.level);
        this.renderUsers(detail);
        this.renderUnits(detail.playerFormation ?? [], detail.enemyFormation ?? []);
        this.setRound(1);
        this.setDamage(0);
        this.applySpeed();
        this.setBeginVisible(true);

        // 打印预览阵容 (参考 PVP FightComponent 日志风格)
        const fmt = (f: PveFighter, isEnemy: boolean) => {
            const sa = f.serverAttr;
            const hp = sa?.maxHp ?? f.maxHp;
            const atk = sa?.attack ?? f.ad ?? '?';
            const def = sa?.defence ?? f.defenceGrowth ?? '?';
            const crit = sa?.critical ?? f.critical ?? '?';
            const dod = sa?.dodge ?? f.dodge ?? '?';
            const spd = sa?.speed ?? f.speed ?? '?';
            return `${f.name}(id=${f.fighterId},Lv${f.lv},星${f.star},HP=${f.hp}/${hp},攻=${atk},防=${def},暴=${crit},闪=${dod},速=${spd},uid=${f.uid})`;
        };
        console.log('[PVE] ═══════════════════════════════════════════');
        console.log(`[PVE] ✅ 战斗页已显示, stageId=${detail.stageId}, nftId=${data.nftId}`);
        console.log(`[PVE]    我方(${detail.playerFormation?.length ?? 0}): ${(detail.playerFormation ?? []).map(f => fmt(f, false)).join(' | ')}`);
        console.log(`[PVE]    敌方(${detail.enemyFormation?.length ?? 0}): ${(detail.enemyFormation ?? []).map(f => fmt(f, true)).join(' | ')}`);
        console.log('[PVE] ═══════════════════════════════════════════');
    }

    /** 叠在 parent 上打开 PVP 战斗，播完或点返回后关闭；结算弹窗由调用方显示 */
    static async openPvp(parent: Node, data: PvpFightData): Promise<void> {
        const prefab = await util.resource.loadResource<Prefab>(PREFAB_PATH, Prefab);
        if (!prefab) throw new Error('战斗页加载失败');
        if (!isValid(parent)) return;
        const node = instantiate(prefab);
        const page = node.getComponent(FightPage);
        if (!page) {
            node.destroy();
            throw new Error('fight 预制体根节点没有挂 FightPage');
        }
        page.fightType = FightType.PVP;
        parent.addChild(node);
        await new Promise<void>(resolve => page.showPvp(data, resolve));
        if (!isValid(node)) return;
        page.hide();
        node.destroy();
    }

    private showPvp(data: PvpFightData, finish: () => void) {
        this._pvp = { data, finish };
        this.node.active = true;
        this.renderBg(0);
        const { me, player } = data;
        this.userInfo?.setData(
            { nickName: me.nickname, power: Number(me.power) || 0 },
            { nickName: player.nickname, power: Number(player.power) || 0 },
        );
        // 预制体里对方信息是隐藏的（PVE 不显示）
        const enemyRoot = this.userInfo?.playerInfo.root;
        if (enemyRoot) enemyRoot.active = true;
        // 战报里缺少战力时不显示成 0
        const hidePower = (label: Label | null | undefined, power: unknown) => {
            if (label && !Number(power)) label.string = '--';
        };
        hidePower(this.userInfo?.meInfo.powerLabel, me.power);
        hidePower(this.userInfo?.playerInfo.powerLabel, player.power);
        this.renderUnits(data.players, data.enemies);
        this.setRound(1);
        this.setDamage(0);
        this.applySpeed();
        this.setBeginVisible(true);
    }

    protected onDestroy() {
        this._pvp?.finish();    // 切场景时不让 openPvp 一直等着
    }

    hide() {
        // 销毁子节点前先清理所有单位的 Spine WASM 内存, 防止渲染管理器访问已释放的内存
        this._units.forEach(unit => unit.dispose());
        this._units.clear();
        this.fightArea?.destroyAllChildren();
        this.node.active = false;
    }

    private get alive(): boolean {
        return isValid(this) && isValid(this.node);
    }

    // ================= 战斗流程 =================

    private async begin() {
        if (this._fighting) return;
        if (this._pvp) {
            await this.playPvp(this._pvp);
            return;
        }
        if (!this._data) return;
        // 下面的流程都是 PVE 接口，类型设成 PVP 时不能往下走，否则会创建 PVE 房间
        if (this.fightType === FightType.PVP) {
            console.error('[FightPage] PVP 战斗请用 FightPage.openPvp 打开');
            return;
        }
        this._fighting = true;
        this.setBeginVisible(false);
        try {
            const end = await this.fight(this._data);
            if (end && this.alive) await this.showResult(end);
        } catch (e: any) {
            console.error('[FightPage]', e);
            if (!this.alive) return;
            const msg = e?.message ?? String(e);
            // 发奖权限是战斗胜利后才需要的, 战斗流程不应被此错误中断
            if (/发奖|奖励权限|奖励账户/.test(msg)) {
                ToastManager.show('奖励权限不足，战斗将继续，胜利后可能无法发放奖励');
            } else {
                ToastManager.show(msg);
            }
            this._fighting = false;
            this._skip = false;
            this.setBeginVisible(true);     // 再点一次从中断处继续
        }
    }

    /** 打完整场战斗, 返回结果; 页面已销毁时返回 null */
    private async fight(data: FightPageData): Promise<PveBattleEnd | null> {
        const entered = await this.enterRoom(data);
        if (!this.alive) return null;
        if (entered.end) return entered.end;

        const room = entered.room!;
        const { roomId } = room;
        this.applyRoom(room);
        if (room.winner !== PveWinner.None) return PveBattleServiceNet.settle(roomId);

        for (let round = room.roundNumber + 1; ; round++) {
            if (this._skip) return PveBattleServiceNet.quickFinish(roomId);
            const push = await PveBattleServiceNet.nextRound(roomId, round);
            if (!this.alive) return null;
            if (push.end) return push.end;

            await this.playRound(push.round!);
            if (!this.alive) return null;
            if (push.round!.winner !== PveWinner.None) return PveBattleServiceNet.waitEnd(roomId);
        }
    }

    /** 创建房间并上阵; 上次中断的房间还在则继续用, 已打完则直接取结果 */
    private async enterRoom({ detail, nftId }: FightPageData): Promise<{ room?: PveRoom; end?: PveBattleEnd }> {
        if (this._roomId !== null) {
            const resumed = await this.resumeRoom(this._roomId);
            if (resumed) return resumed;
        }
        const { roomId } = await PveBattleServiceNet.createRoom(detail.stageId, nftId);
        this._roomId = roomId;
        return { room: await PveBattleServiceNet.joinRoom(roomId) };
    }

    private async resumeRoom(roomId: PveInt64): Promise<{ room?: PveRoom; end?: PveBattleEnd } | null> {
        // 只有服务端明确说没有, 才放弃这个房间; 断网、超时要抛出, 否则可能重复开战
        const orNull = (e: any): null => {
            if (isPveServerError(e)) return null;
            throw e;
        };
        const room = await PveBattleServiceNet.queryRoom(roomId).catch(orNull);
        if (room) return { room: room.players?.length ? room : await PveBattleServiceNet.joinRoom(roomId) };
        // 结算后房间会被清理, 结果仍可取回
        const end = await PveBattleServiceNet.settle(roomId).catch(orNull);
        return end ? { end } : null;
    }

    /** 以服务端房间数据为准刷新双方 */
    private applyRoom(room: PveRoom) {
        const players = room.players ?? [];
        const enemies = room.bosses ?? [];
        const fighters = [...players, ...enemies];
        const same = fighters.length === this._units.size && fighters.every(f => {
            const old = this._units.get(f.uid)?.slot.fighter;
            return old && old.templateId === f.templateId && String(old.fighterId) === String(f.fighterId);
        });
        if (same) fighters.forEach(f => this._units.get(f.uid)!.setHp(f.hp, f.maxHp));
        else this.renderUnits(players, enemies);
        this.renderUsers(room);
        this.setRound(Math.max(1, room.roundNumber));
        this.setDamage(room.totalDamage);

        // 打印服务端真实阵容 (参考 PVP FightComponent 日志风格)
        const fmt = (f: PveFighter) => {
            const sa = f.serverAttr;
            const hp = sa?.maxHp ?? f.maxHp;
            const atk = sa?.attack ?? f.ad ?? '?';
            const def = sa?.defence ?? f.defenceGrowth ?? '?';
            const crit = sa?.critical ?? f.critical ?? '?';
            const dod = sa?.dodge ?? f.dodge ?? '?';
            const spd = sa?.speed ?? f.speed ?? '?';
            return `${f.name}(id=${f.fighterId},Lv${f.lv},星${f.star},HP=${f.hp}/${hp},攻=${atk},防=${def},暴=${crit},闪=${dod},速=${spd},uid=${f.uid})`;
        };
        console.log('[PVE] ═══════════════════════════════════════════');
        console.log(`[PVE] ✅ 房间已创建, roomId=${room.roomId}, battleId=${room.battleId}`);
        console.log(`[PVE]    我方(${players.length}): ${players.map(fmt).join(' | ')}`);
        console.log(`[PVE]    敌方(${enemies.length}): ${enemies.map(fmt).join(' | ')}`);
        console.log(`[PVE]    我方战力=${room.playerPower}, 敌方战力=${room.enemyPower}`);
        console.log('[PVE] ═══════════════════════════════════════════');
    }

    private async showResult(end: PveBattleEnd) {
        this.setDamage(end.totalDamage);
        const win = end.winner === PveWinner.Player;
        this._units.forEach(unit => {
            if (!unit.isDead && unit.slot.isEnemy !== win) unit.loop('win_loop');
        });

        // 打印战斗结束信息 (参考 PVP FightComponent 日志风格)
        const aliveMy = Array.from(this._units.values()).filter(u => !u.slot.isEnemy && !u.isDead).length;
        const aliveEn = Array.from(this._units.values()).filter(u => u.slot.isEnemy && !u.isDead).length;
        console.log('[PVE] ═══════════════════════════════════════════');
        console.log(`[PVE] 🏁 战斗结束 | 结果=${win ? '我方胜利🎉' : '敌方胜利💀'} | 回合=${end.round} | 星级=${end.star}星`);
        console.log(`[PVE]    我方存活=${aliveMy} | 敌方存活=${aliveEn} | 总伤害=${end.totalDamage}`);
        console.log(`[PVE]    奖励上链状态=${end.chainStatus} | 有下一关=${end.hasNextStage ?? false}${end.nextStageId ? ` → ${end.nextStageName}` : ''}`);
        console.log('[PVE] ═══════════════════════════════════════════');

        if (!this._skip) await this.wait(WIN_TIME);
        if (!this.alive) return;

        // 胜利后检查发奖状态：只有 Confirmed 才表示奖励已到账
        if (win && end.chainStatus === PveChainStatus.Reverted) {
            ToastManager.show('战斗胜利，但奖励发放失败，请联系客服');
        } else if (win && end.chainStatus === PveChainStatus.Abnormal) {
            ToastManager.show('战斗胜利，但奖励发放异常，请联系客服');
        }

        const popup = await FightResultPopup.open(this.node, {
            type: FightType.PVE, me: this._me, player: this._enemy, end,
        }, {
            onClose: () => this.exit(() => this._handlers.onClose?.(win)),
            onNext: stageId => this.exit(() => this._handlers.onNext?.(stageId)),
        });
        if (!popup && this.alive) {
            ToastManager.show(win ? '战斗胜利' : '战斗失败');
            this.exit(() => this._handlers.onClose?.(win));
        }
    }

    /** 按战报顺序逐个动作播放；跳过时直接显示终局 */
    private async playPvp({ data, finish }: { data: PvpFightData; finish: () => void }) {
        this._fighting = true;
        this.setBeginVisible(false);
        const { replay } = data;
        try {
            await this._unitsReady;
            for (const { round, events } of replay.rounds) {
                if (!this.alive || this._skip) break;
                this.setRound(round);
                for (const event of events) {
                    await this.playPvpEvent(event);
                    if (!this.alive || this._skip) break;
                }
                await this.wait(ROUND_GAP);
            }
            if (!this.alive) return;

            // 群体动作没有逐个目标的血量，最后统一以终局血量为准
            this._skip = false;
            this.setRound(replay.totalRounds);
            this.setDamage(replay.totalDamage);
            [...replay.players, ...replay.enemies].forEach(({ uid, finalHp }) => this._units.get(uid)?.setHp(finalHp));
            this._units.forEach(unit => {
                if (!unit.isDead && unit.slot.isEnemy === (replay.winner === 2)) unit.loop('win_loop');
            });
            await this.wait(WIN_TIME);
        } catch (e) {
            console.error('[FightPage] PVP 战斗播放失败', e);
        } finally {
            finish();
        }
    }

    private async playPvpEvent(event: PvpReplayEvent) {
        const attacker = this._units.get(event.attackerUid);
        const target = event.defenderUid ? this._units.get(event.defenderUid) : undefined;
        const apply = () => this.applyPvpEvent(event, attacker, target);
        if (!attacker || this._skip) {
            apply();
            return;
        }
        if (event.eventType === PvpReplayEventType.Damage && target && target !== attacker) {
            // 战报没有具体的技能编号，技能统一用 skill1
            await this.playStrike(attacker, target, event.skillTriggered || event.activeDamage ? 1 : 0, apply);
            return;
        }
        // 群体、治疗、减益在原地放技能；作用于自身的（如持续伤害）只飘字
        const seconds = event.targetType === 'SELF' ? 0 : attacker.play('skill1', SKILL_MAX);
        await this.wait(seconds * HIT_POINT);
        if (!this.alive) return;
        apply();
        await this.wait(Math.max(seconds * (1 - HIT_POINT), HEAL_TIME));
    }

    private applyPvpEvent(event: PvpReplayEvent, attacker?: PveUnit, target?: PveUnit) {
        this.setDamage(event.totalDamage);
        if (!this._skip) this.showPvpEffect(event, attacker, target);
        // 血量以战报为准，不按伤害推算；没有返回的保持不变，等后面的动作校准
        if (attacker && event.attackerNewHp != null) attacker.setHp(event.attackerNewHp);
        if (target && event.defenderNewHp != null) target.setHp(event.defenderNewHp);
    }

    private showPvpEffect(event: PvpReplayEvent, attacker?: PveUnit, target?: PveUnit) {
        const isGroup = event.targetType === 'ALL_ALLIES' || event.targetType === 'ALL_ENEMIES';
        // 群体动作只有一个总的数值，显示在发起者头上，避免看成每个目标都是这个数
        const textUnit = isGroup ? attacker : target;
        const show = (text: string, r: number, g: number, b: number) => {
            if (textUnit) this.showText(textUnit, `${isGroup ? '群体' : ''}${text}`, { r, g, b });
        };

        if (event.eventType === PvpReplayEventType.Heal) {
            show(`治疗 +${event.heal}`, 80, 230, 120);
            return;
        }
        if (event.eventType === PvpReplayEventType.Effect) {
            show(event.stunned ? '眩晕' : event.debuff ? '减益' : '技能', 200, 160, 255);
            return;
        }
        if (event.dodged) {
            show('闪避', 255, 255, 255);
            return;
        }
        const tag = [
            event.debuff && event.targetType === 'SELF' ? '持续伤害' : '',
            event.crit ? '暴击' : '',
            event.blocked ? '格挡' : '',
            event.stunned ? '眩晕' : '',
        ].filter(Boolean).join(' ');
        show(`${tag || (isGroup ? '伤害' : '')} -${event.damage}`.trim(), 255, event.crit ? 200 : 80, 60);
        const hurt = isGroup ? event.targetUids.map(uid => this._units.get(uid)) : [target];
        hurt.forEach(unit => { if (unit && !unit.isDead) unit.play('hit', HIT_MAX); });
    }

    private exit(callback: () => void) {
        this.hide();
        callback();
    }

    // ================= 播放回合 =================

    private async playRound(round: PveRoundResult) {
        this.setRound(round.round);
        // 按攻击者阵营分组: 先我方攻击, 后敌方攻击 (参考 BattleEngine 的回合逻辑)
        const myEvents: PveAttackEvent[] = [];
        const enemyEvents: PveAttackEvent[] = [];
        for (const event of round.events) {
            const attacker = this._units.get(event.attackerUid);
            if (attacker?.slot.isEnemy) enemyEvents.push(event);
            else myEvents.push(event);
        }

        // 打印回合开始信息 (参考 PVP FightComponent 日志风格)
        const aliveMy = Array.from(this._units.values()).filter(u => !u.slot.isEnemy && !u.isDead).length;
        const aliveEn = Array.from(this._units.values()).filter(u => u.slot.isEnemy && !u.isDead).length;
        console.log(`[PVE] ⚔️ === Round ${round.round} begin | 我方=${aliveMy} 敌方=${aliveEn} | 我方动作=${myEvents.length} 敌方动作=${enemyEvents.length} | winner=${round.winner}`);

        // 依次播放我方攻击
        for (const event of myEvents) {
            if (event.eventType === PveEventType.Heal) await this.playHeal(event);
            else await this.playAttack(event);
            if (!this.alive) return;
        }
        // 依次播放敌方攻击
        for (const event of enemyEvents) {
            if (event.eventType === PveEventType.Heal) await this.playHeal(event);
            else await this.playAttack(event);
            if (!this.alive) return;
        }
        this.setDamage(round.totalDamage);
        await this.wait(ROUND_GAP);
    }

    private async playAttack(event: PveAttackEvent) {
        const attacker = this._units.get(event.attackerUid);
        const defender = this._units.get(event.defenderUid);
        if (attacker && defender && attacker !== defender) {
            await this.playStrike(attacker, defender, event.actionType, () => this.applyAttack(event, attacker, defender));
        } else {
            this.applyAttack(event, attacker, defender);
        }
    }

    /** 冲到目标前攻击再退回，命中时调用 onHit；跳过时只调用 onHit */
    private async playStrike(attacker: PveUnit, defender: PveUnit, actionType: number, onHit: () => void) {
        if (this._skip) {
            onHit();
            return;
        }
        const { slot } = attacker;
        const home = new Vec3(slot.x, slot.y, 0);
        const side = defender.slot.isEnemy ? -1 : 1;
        attacker.node.setSiblingIndex(-1);      // 冲过去时不被挡住
        await this.move(attacker.node, new Vec3(defender.slot.x + side * ATTACK_DISTANCE, defender.slot.y, 0));
        if (!this.alive) return;

        const action = ACTIONS[actionType] ?? 'attack';
        const seconds = attacker.play(action, action === 'attack' ? ATTACK_MAX : SKILL_MAX);
        await this.wait(seconds * HIT_POINT);
        if (!this.alive) return;
        onHit();
        await this.wait(Math.max(seconds * (1 - HIT_POINT), HIT_MAX));
        if (!this.alive) return;
        await this.move(attacker.node, home);
        if (this.alive) this.sortUnits();
    }

    private applyAttack(event: PveAttackEvent, attacker?: PveUnit, defender?: PveUnit) {
        if (attacker && !attacker.slot.isEnemy) this.setDamage(this._damage + Number(event.damage));
        if (defender && !this._skip) {
            if (event.dodged) {
                this.showText(defender, '闪避', { r: 255, g: 255, b: 255 });
            } else {
                const tag = [
                    event.crit ? '暴击' : '',
                    event.blocked ? '格挡' : '',
                    event.cohereType === 1 ? event.cohere : '',
                ].filter(Boolean).join(' ');
                this.showText(defender, `${tag} -${event.damage}`.trim(), { r: 255, g: event.crit ? 200 : 80, b: 60 });
                defender.play('hit', HIT_MAX);
            }
        }
        // 血量以服务端为准; 反弹等情况下攻击方也会变化
        attacker?.setHp(event.attackerNewHp);
        defender?.setHp(event.isDead ? 0 : event.defenderNewHp);

        // 打印攻击详情 (参考 PVP FightComponent 日志风格)
        const flags: string[] = [];
        if (event.dodged) flags.push('闪避');
        if (event.crit) flags.push('暴击');
        if (event.blocked) flags.push('格挡');
        if (event.cohereType === 1) flags.push(`克制(${event.cohere})`);
        if (event.cohereType === -1) flags.push(`被克制`);
        const flagStr = flags.length ? ` [${flags.join(',')}]` : '';
        const atkName = attacker?.slot.fighter?.name ?? event.attackerUid;
        const defName = defender?.slot.fighter?.name ?? event.defenderUid;
        const atkCamp = attacker?.slot.isEnemy ? '敌方' : '我方';
        console.log(`[PVE] ⚔️ ${atkCamp} ${atkName} → ${defName} | dmg=${event.damage}${flagStr} | 攻击者HP=${event.attackerNewHp} → 防守方HP=${event.defenderNewHp}${event.isDead ? ' 💀阵亡' : ''}`);
    }

    private async playHeal(event: PveAttackEvent) {
        const target = this._units.get(event.defenderUid);
        if (!target) return;
        target.setHp(event.defenderNewHp);
        if (this._skip) return;
        this.showText(target, `+${event.heal ?? 0}`, { r: 80, g: 230, b: 120 });
        await this.wait(HEAL_TIME);
    }

    private showText(unit: PveUnit, text: string, color: { r: number; g: number; b: number }) {
        util.message.showUpMessage(unit.textRoot, text, { ...color, speed: FightPage.speed });
    }

    private async move(node: Node, position: Vec3) {
        if (!this._skip) {
            tween(node).to(MOVE_TIME / FightPage.speed, { position }).start();
            await this.wait(MOVE_TIME);
        }
        if (!isValid(node)) return;
        Tween.stopAllByTarget(node);
        node.setPosition(position);
    }

    /** 等待 1 倍速下的秒数; 加速时按比例缩短, 跳过时立即结束 */
    private wait(seconds: number): Promise<void> {
        if (this._skip || seconds <= 0) return Promise.resolve();
        return new Promise(resolve => { this._wait = { left: seconds, resolve }; });
    }

    private endWait() {
        const wait = this._wait;
        this._wait = null;
        wait?.resolve();
    }

    // ================= 倍速 / 跳过 =================

    private toggleSpeed() {
        FightPage.speed = FightPage.speed === 1 ? FAST_SPEED : 1;
        this.applySpeed();
    }

    private applySpeed() {
        const label = this.speedBtn?.getChildByName('Label')?.getComponent(Label);
        if (label) label.string = `x${FightPage.speed}`;
        this._units.forEach(unit => unit.setSpeed(FightPage.speed));
    }

    /** 立即结束当前动画, 战斗流程会改为请求 12-5 */
    private onSkip() {
        if (!this._fighting || this._skip) return;
        this._skip = true;
        this.endWait();
    }

    // ================= 界面 =================

    private get stageTitle(): string {
        return this._data ? `主线${this._data.chapterNo}-${this._data.detail.stageNo}` : '';
    }

    /** PVP 用编辑器里绑定的图; PVE 每张地图对应一张, 加载失败保留预制体里的图 */
    private renderBg(level: number) {
        if (!this.bgSprite) {
            console.error('[FightPage] 请在属性检查器中绑定「战斗背景」');
            return;
        }
        if (this.fightType === FightType.PVP) {
            if (this.pvpBg) this.bgSprite.spriteFrame = this.pvpBg;
            else console.error('[FightPage] 请在属性检查器中绑定「PVP 背景图」');
            return;
        }
        const map = getLevelMap(level);
        if (map) void ImageLoader.setSprite(this.bgSprite, `${FIGHT_BG_DIR}/level-${map.start}-${map.end}-fight-bg/spriteFrame`);
    }

    private renderUsers(info: Pick<PveRoom, 'playerName' | 'playerAvatar' | 'enemyAvatar' | 'playerPower' | 'enemyPower'>) {
        this._me = { nickname: info.playerName, avatar: info.playerAvatar, power: info.playerPower };
        this._enemy = { nickname: this.stageTitle, avatar: info.enemyAvatar, power: info.enemyPower };
        if (!this.userInfo) return;
        const { meInfo, playerInfo } = this.userInfo;
        this.userInfo.setData(
            { nickName: info.playerName, power: Number(info.playerPower) || 0 },
            { nickName: this.stageTitle, power: Number(info.enemyPower) || 0 },
        );
        // 头像可能是网络图片, 也可能是本地资源名, 加载失败保留默认头像
        const setAvatar = (item: FightUserItem, avatar: string) => void ImageLoader.setSprite(item.avatarSprite, avatar);
        setAvatar(meInfo, info.playerAvatar);
        setAvatar(playerInfo, info.enemyAvatar);
    }

    private renderUnits(players: PveFighter[], enemies: PveFighter[]) {
        const area = this.fightArea;
        // 销毁旧节点前先清理 Spine WASM 内存
        this._units.forEach(unit => unit.dispose());
        this._units.clear();
        if (!area) return;
        area.destroyAllChildren();
        const slots = arrangeUnits(players, enemies, {
            width: area.getComponent(UITransform)!.width,
            rowGap: ROW_GAP,
            centerY: CENTER_Y,
            scale: this.unitScale,
        });
        // PVP 合约没有能量，不显示能量条
        const showEnergy = this.fightType !== FightType.PVP;
        this._unitsReady = Promise.all(slots.map(slot => PveUnit.create(area, slot, true, showEnergy).then(unit => {
            if (!unit) return;
            unit.setSpeed(FightPage.speed);
            this._units.set(slot.fighter.uid, unit);
        })));
    }

    /** 恢复从后到前的层级, _units 就是按这个顺序保存的 */
    private sortUnits() {
        let index = 0;
        this._units.forEach(unit => unit.node.setSiblingIndex(index++));
    }

    private setRound(round: number) {
        if (this.roundLabel) this.roundLabel.string = `第${round}回合`;
    }

    private setDamage(damage: PveInt64) {
        this._damage = Number(damage) || 0;
        if (this.damageLabel) this.damageLabel.string = `伤害：${this._damage}`;
    }

    private setBeginVisible(visible: boolean) {
        if (this.beginBtn) this.beginBtn.node.active = visible;
        if (this.goBackBtn) this.goBackBtn.active = visible;
        if (this.maskNode) this.maskNode.active = visible;
    }

    /** 返回上一场景 */
    private onGoBack() {
        if (this._fighting) return;
        if (this._pvp) {
            this._pvp.finish();     // 已经结算，直接看结果
            return;
        }
        this.hide();
        director.loadScene('LevelMap');
    }
}