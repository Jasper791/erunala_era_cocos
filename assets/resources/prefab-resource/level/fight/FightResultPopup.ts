/*
 * 【新增 2026-12-23】PVE 关卡
 * - 战斗胜负弹窗（胜负共用，PVE、PVP 共用）：双方信息、奖励结算状态、奖励展示、下一关
 * - 挂载：result-pupop 预制体根节点，节点和图片在编辑器里拖；由 FightPage 打开
 * - 状态：未测试；属于战斗逻辑，暂不启用
 */
import {
    _decorator, BlockInputEvents, Button, Component, instantiate, isValid, Label, Node, Prefab, RichText, Sprite,
    SpriteFrame,
} from 'cc';
import { ImageLoader } from '../../../../common/util/resource/ImageLoader';
import { util } from '../../../../common/util/Util';
import PveBattleServiceNet from '../../../../serviceNet/PveBattleServiceNet';
import {
    PveBattleEventBus,
    PveBattleEventName,
    PveChainStatus,
    PveWinner,
} from '../../../../serviceNet/pve/PveBattleEvent';
import type { PveBattleEnd } from '../../../../serviceNet/pve/PveBattleEvent';
import { esliceText } from '../../../../script/common/utils/text';
import { CircleAvatar } from '../../circle-avatar/CircleAvatar';
import { PropItem } from '../../prop/PropItem';
import { PvpResultTip } from '../../pvp-challenge/result/PvpResultTip';
import { FightType } from './FightType';

const { ccclass, property } = _decorator;

const RESULT_PREFAB = 'prefab-resource/level/fight/result-pupop';
const PROP_PREFAB = 'prefab-resource/prop/PropItem';
const DEFAULT_AVATAR = 'ui-resource/level/default-avart/spriteFrame';
const EXP_ICON = 'ui-resource/ui/resource_exprience/spriteFrame';

/** 奖励未确认时的查询间隔(秒) */
const POLL_INTERVAL = 5;
/** 昵称最多显示几个字 */
const NAME_LENGTH = 6;
/** 积分增加 / 减少的颜色 */
const UP_COLOR = '#2ECC9A';
const DOWN_COLOR = '#FF5A5A';

/** 一方的展示数据; 有积分显示「积分:1000(+34)」, 没有则显示战力 */
export interface FightResultUser {
    nickname: string;
    avatar?: string;
    power?: number | string;
    score?: number;
    /** 本场积分变化, 可为负数 */
    scoreChange?: number;
}

interface FightResultBase {
    me: FightResultUser;
    player: FightResultUser;
}

export interface PveResultData extends FightResultBase {
    type: FightType.PVE;
    end: PveBattleEnd;
}

export interface PvpResultData extends FightResultBase {
    type: FightType.PVP;
    win: boolean;
    /** 本场净收益, 展示用的数量(不是最小单位), 输为负数 */
    income: number | string;
    /** 币种, 默认 ERA */
    symbol?: string;
}

export type FightResultData = PveResultData | PvpResultData;

export interface FightResultHandlers {
    onClose?: () => void;
    /** 点击下一关 */
    onNext?: (stageId: number) => void;
}

/** 一方的节点 (me / player) */
@ccclass('FightResultUserItem')
export class FightResultUserItem {
    @property({ type: CircleAvatar, displayName: '头像', tooltip: 'CircleAvatar' })
    avatar: CircleAvatar | null = null;

    @property({ type: Label, displayName: '昵称', tooltip: 'nickname' })
    nickname: Label | null = null;

    @property({ type: RichText, displayName: '积分', tooltip: 'result-richtext' })
    info: RichText | null = null;
}

/**
 * 战斗结果弹窗, 胜负共用, 挂在 result-pupop 预制体根节点上, 用 FightResultPopup.open 打开
 * 下面的节点和图片都要在编辑器里拖
 *
 * PVE 胜利后奖励要等上链确认: 先显示「结算中」, 收到 12-202 或 12-15 查到已确认后, 才显示奖励和下一关
 * PVP 在奖励区域显示本场净收益, 没有下一关:
 *   FightResultPopup.open(parent, { type: FightType.PVP, me, player, win: true, income: 9 }, { onClose });
 */
@ccclass('FightResultPopup')
export class FightResultPopup extends Component {

    @property({ type: Sprite, displayName: '结果图', tooltip: 'result-icon' })
    resultIcon: Sprite | null = null;

    @property({ type: SpriteFrame, displayName: '胜利图片', tooltip: 'icon-success' })
    winIcon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '失败图片', tooltip: 'icon-fail' })
    failIcon: SpriteFrame | null = null;

    @property({ type: Sprite, displayName: '文字背景', tooltip: 'text' })
    textBg: Sprite | null = null;

    @property({ type: SpriteFrame, displayName: '胜利文字背景', tooltip: 'bg-success-text' })
    winTextBg: SpriteFrame | null = null;

    @property({ type: SpriteFrame, displayName: '失败文字背景', tooltip: 'bg-fail-text' })
    failTextBg: SpriteFrame | null = null;

    @property({ type: Label, displayName: '文字', tooltip: 'text/Label' })
    textLabel: Label | null = null;

    @property({ type: FightResultUserItem, displayName: '我方', tooltip: 'user-wrap/me' })
    me: FightResultUserItem = new FightResultUserItem();

    @property({ type: FightResultUserItem, displayName: '对方', tooltip: 'user-wrap/player' })
    player: FightResultUserItem = new FightResultUserItem();

    @property({ type: Node, displayName: '奖励区域', tooltip: 'wrap, 奖励按它的 Layout 排列' })
    wrap: Node | null = null;

    @property({ type: Button, displayName: '关闭按钮', tooltip: 'btns/cancel-btn' })
    closeBtn: Button | null = null;

    @property({ type: Button, displayName: '下一关按钮', tooltip: 'btns/next-btn, 有下一关时才显示' })
    nextBtn: Button | null = null;

    @property({ type: Prefab, displayName: 'PVP 结果内容', tooltip: 'result-tip 预制体, PVP 时显示在奖励区域' })
    pvpTip: Prefab | null = null;

    /** PVE 战斗结果, PVP 时为 null */
    private _end: PveBattleEnd = null!;
    /** PVP 战斗结果, PVE 时为 null */
    private _pvp: PvpResultData | null = null;
    private _handlers: FightResultHandlers = {};
    private _closed = false;

    /** 预制体加载失败返回 null */
    static async open(
        parent: Node, data: FightResultData, handlers: FightResultHandlers = {},
    ): Promise<FightResultPopup | null> {
        const prefab = await util.resource.loadResource<Prefab>(RESULT_PREFAB, Prefab);
        if (!prefab || !isValid(parent)) return null;
        const node = instantiate(prefab);
        parent.addChild(node);
        const popup = node.getComponent(FightResultPopup);
        if (!popup) {
            console.error(`[FightResultPopup] ${RESULT_PREFAB} 根节点上没有挂 FightResultPopup 脚本`);
            node.destroy();
            return null;
        }
        popup.init(data, handlers);
        return popup;
    }

    protected onDestroy() {
        PveBattleEventBus.targetOff(this);
    }

    private init(data: FightResultData, handlers: FightResultHandlers) {
        const { me, player } = data;
        if (data.type === FightType.PVP) this._pvp = data;
        else this._end = data.end;
        this._handlers = handlers;
        this.checkNodes();
        // 挡住下面的战斗页, 避免点穿
        if (!this.getComponent(BlockInputEvents)) this.addComponent(BlockInputEvents);

        const win = this.isWin;
        if (this.resultIcon) this.resultIcon.spriteFrame = win ? this.winIcon : this.failIcon;
        if (this.textBg) this.textBg.spriteFrame = win ? this.winTextBg : this.failTextBg;
        this.renderUser(this.me, me);
        this.renderUser(this.player, player);

        this.closeBtn?.node.on(Button.EventType.CLICK, this.close, this);
        this.nextBtn?.node.on(Button.EventType.CLICK, this.goNext, this);

        this.render();
        if (this.pending) {
            PveBattleEventBus.on(PveBattleEventName.RewardConfirmed, this.onUpdate, this);
            this.schedule(this.poll, POLL_INTERVAL);
        }
    }

    /** 漏拖时在控制台指出 */
    private checkNodes() {
        const nodes: Record<string, unknown> = {
            结果图: this.resultIcon,
            胜利图片: this.winIcon,
            失败图片: this.failIcon,
            文字背景: this.textBg,
            胜利文字背景: this.winTextBg,
            失败文字背景: this.failTextBg,
            文字: this.textLabel,
            奖励区域: this.wrap,
            关闭按钮: this.closeBtn,
            // 下一关按钮是可选的, 只有有下一关时才需要, 不在强制检查列表中
        };
        [{ name: '我方', item: this.me }, { name: '对方', item: this.player }].forEach(({ name, item }) => {
            nodes[`${name}头像`] = item.avatar;
            nodes[`${name}昵称`] = item.nickname;
            nodes[`${name}积分`] = item.info;
        });
        if (this._pvp) nodes['PVP 结果内容'] = this.pvpTip;
        const missing = Object.keys(nodes).filter(name => !nodes[name]);
        if (missing.length) console.error(`[FightResultPopup] 没有拖: ${missing.join('、')}`);
    }

    private get isWin(): boolean {
        return this._pvp ? this._pvp.win : this._end.winner === PveWinner.Player;
    }

    /** PVE 胜利且奖励还没有最终结果 */
    private get pending(): boolean {
        if (this._pvp) return false;
        const { chainStatus } = this._end;
        return this.isWin
            && chainStatus >= PveChainStatus.Queued && chainStatus <= PveChainStatus.WaitScan;
    }

    // ================= 奖励状态 =================

    private async poll() {
        try {
            this.onUpdate(await PveBattleServiceNet.queryBattle(String(this._end.battleId)));
        } catch (e) {
            console.warn('[FightResultPopup] 查询奖励失败, 稍后重试:', e);
        }
    }

    private onUpdate(end: PveBattleEnd) {
        // 已有最终结果时, 不再被晚到的旧状态覆盖
        if (!isValid(this) || this._closed || !this.pending) return;
        if (String(end.battleId) !== String(this._end.battleId)) return;
        this._end = end;
        this.render();
        if (!this.pending) {
            this.unschedule(this.poll);
            PveBattleEventBus.targetOff(this);
        }
    }

    // ================= 界面 =================

    private render() {
        if (this._pvp) {
            this.renderPvp(this._pvp);
            return;
        }
        const end = this._end;
        const confirmed = this.isWin && end.chainStatus === PveChainStatus.Confirmed;
        if (this.nextBtn) this.nextBtn.node.active = confirmed && !!end.hasNextStage && !!end.nextStageId;

        if (!this.isWin) this.setText('快通过以下方式提升实力吧！');
        else if (this.pending) this.setText('奖励结算中');
        else if (!confirmed) {
            console.error('[FightResultPopup] 奖励发放异常, 状态', end.chainStatus, '战斗编号', end.battleId);
            this.setText('奖励发放异常');
        } else {
            this.setText('获得奖励');
            void this.renderRewards();
        }
    }

    private renderPvp({ income, symbol }: PvpResultData) {
        if (this.nextBtn) this.nextBtn.node.active = false;
        this.setText('本场结算');
        if (!this.pvpTip || !this.wrap) return;
        const node = instantiate(this.pvpTip);
        this.wrap.addChild(node);
        const tip = node.getComponent(PvpResultTip);
        if (tip) tip.setData(income, symbol);
        else console.error('[FightResultPopup] result-tip 根节点上没有挂 PvpResultTip 脚本');
    }

    private renderUser(item: FightResultUserItem, user: FightResultUser) {
        if (item.nickname) item.nickname.string = esliceText(user.nickname, NAME_LENGTH);
        if (item.info) item.info.string = this.infoText(user);
        // CircleAvatar 预制体没有默认图, 没有头像或加载失败时用默认头像
        const { avatar } = item;
        if (avatar) {
            void ImageLoader.load([user.avatar, DEFAULT_AVATAR]).then(frame => {
                if (frame && isValid(avatar)) avatar.spriteFrame = frame;
            });
        }
    }

    private infoText({ score, scoreChange, power }: FightResultUser): string {
        if (score === undefined) return `战力:${power ?? '--'}`;
        if (!scoreChange) return `积分:${score}`;
        const up = scoreChange > 0;
        return `积分:${score}(<color=${up ? UP_COLOR : DOWN_COLOR}>${up ? '+' : ''}${scoreChange}</color>)`;
    }

    /** 只会在奖励确认后执行一次; 经验和道具都放在奖励格子里 */
    private async renderRewards() {
        const { bonusExp, rewardList = [] } = this._end;
        const rewards = rewardList.map(({ propId, amount }) => ({
            id: propId, amount, icon: `item-resource/${propId}/icon/spriteFrame`,
        }));
        if (bonusExp && bonusExp !== '0') rewards.unshift({ id: 'exp', amount: bonusExp, icon: EXP_ICON });
        if (rewards.length === 0) {
            this.setText('没有获得奖励');
            return;
        }

        const [prefab, icons] = await Promise.all([
            util.resource.loadResource<Prefab>(PROP_PREFAB, Prefab),
            Promise.all(rewards.map(reward => ImageLoader.load(reward.icon))),
        ]);
        const { wrap } = this;
        if (!prefab || !isValid(wrap)) return;
        rewards.forEach(({ id, amount }, i) => {
            const node = instantiate(prefab);
            wrap!.addChild(node);
            node.getComponent(PropItem)?.setData({ id, icon: icons[i], countText: `x${amount}` });
        });
    }

    private setText(text: string) {
        if (this.textLabel) this.textLabel.string = text;
    }

    // ================= 下一关 / 关闭 =================

    private goNext() {
        const stageId = this._end.nextStageId;
        if (stageId && this.finish()) this._handlers.onNext?.(stageId);
    }

    private close() {
        if (this.finish()) this._handlers.onClose?.();
    }

    /** 只会成功一次, 避免连续点击重复触发 */
    private finish(): boolean {
        if (this._closed) return false;
        this._closed = true;
        this.unscheduleAllCallbacks();
        this.node.destroy();
        return true;
    }
}