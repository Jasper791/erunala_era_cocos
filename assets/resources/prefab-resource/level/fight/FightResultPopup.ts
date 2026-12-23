/*
 * 【新增 2026-12-23】PVE 关卡
 * - 战斗胜负弹窗：奖励结算状态、奖励展示、下一关倒计时
 * - 挂载：不用挂，由 FightPage 打开 success-pupop / fail-pupop
 * - 状态：未测试；属于战斗逻辑，暂不启用
 */
import {
    _decorator, Button, Component, instantiate, isValid, Label, Layout, Node, Prefab, UITransform,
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
import { PropItem } from '../../prop/PropItem';

const { ccclass } = _decorator;

const SUCCESS_PREFAB = 'prefab-resource/level/fight/success-pupop';
const FAIL_PREFAB = 'prefab-resource/level/fight/fail-pupop';
const PROP_PREFAB = 'prefab-resource/prop/PropItem';

/** 奖励未确认时的查询间隔(秒) */
const POLL_INTERVAL = 5;
/** 奖励格子: 每行个数和间距 */
const ITEMS_PER_ROW = 4;
const ITEM_GAP = 130;

export interface FightResultHandlers {
    onClose?: () => void;
    /** 点击下一关, 或倒计时结束 */
    onNext?: (stageId: number) => void;
}

/**
 * 战斗结果弹窗 (success-pupop / fail-pupop), 不用挂到预制体上, 用 FightResultPopup.open 打开
 *
 * 胜利后奖励要等上链确认: 先显示「结算中」, 收到 12-202 或 12-15 查到已确认后, 才显示奖励和下一关
 */
@ccclass('FightResultPopup')
export class FightResultPopup extends Component {
    private _end: PveBattleEnd = null!;
    private _handlers: FightResultHandlers = {};
    private _content: Node = null!;
    private _nextBtn: Node | null = null;
    private _tips: Node | null = null;
    private _countdown = 0;
    private _closed = false;

    /** title 如「主线2-4」; 预制体加载失败返回 null */
    static async open(
        parent: Node, title: string, end: PveBattleEnd, handlers: FightResultHandlers,
    ): Promise<FightResultPopup | null> {
        const path = end.winner === PveWinner.Player ? SUCCESS_PREFAB : FAIL_PREFAB;
        const prefab = await util.resource.loadResource<Prefab>(path, Prefab);
        if (!prefab || !isValid(parent)) return null;
        const node = instantiate(prefab);
        parent.addChild(node);
        const popup = node.addComponent(FightResultPopup);
        popup.init(title, end, handlers);
        return popup;
    }

    protected onDestroy() {
        PveBattleEventBus.targetOff(this);
    }

    private init(title: string, end: PveBattleEnd, handlers: FightResultHandlers) {
        this._end = end;
        this._handlers = handlers;
        const label = this.node.getChildByPath('changci/Label')?.getComponent(Label);
        if (label) label.string = title;

        // 奖励内容放在 wrap 里, 并对齐到屏幕中间
        const wrap = this.node.getChildByName('wrap') ?? this.node;
        this._content = this.createNode(wrap, 'content');
        this._content.setPosition(-wrap.position.x, 0, 0);

        this.node.getChildByPath('btns/cancel-btn')?.on(Button.EventType.CLICK, this.close, this);
        this._nextBtn = this.node.getChildByPath('btns/next-btn');
        this._nextBtn?.on(Button.EventType.CLICK, this.goNext, this);
        this._tips = this.node.getChildByName('tips');
        // 隐藏「下一关」时, 「关闭」要居中
        const layout = this.node.getChildByName('btns')?.getComponent(Layout);
        if (layout) layout.resizeMode = Layout.ResizeMode.CONTAINER;

        this.render();
        if (this.pending) {
            PveBattleEventBus.on(PveBattleEventName.RewardConfirmed, this.onUpdate, this);
            this.schedule(this.poll, POLL_INTERVAL);
        }
    }

    /** 胜利且奖励还没有最终结果 */
    private get pending(): boolean {
        const { winner, chainStatus } = this._end;
        return winner === PveWinner.Player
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
        const end = this._end;
        const confirmed = end.winner === PveWinner.Player && end.chainStatus === PveChainStatus.Confirmed;
        const hasNext = confirmed && !!end.hasNextStage && !!end.nextStageId;
        if (this._nextBtn) this._nextBtn.active = hasNext;
        if (this._tips) this._tips.active = false;

        this._content.destroyAllChildren();
        if (end.winner !== PveWinner.Player) return;

        if (confirmed) void this.renderRewards();
        else if (this.pending) this.addText('奖励结算中，请稍候...', 0);
        else this.addText(`奖励发放异常，请联系客服\n战斗编号：${end.battleId}`, 0);

        if (hasNext && end.autoNextSeconds) this.startCountdown(end.autoNextSeconds);
    }

    private async renderRewards() {
        const { bonusExp, rewardList = [] } = this._end;
        const hasExp = !!bonusExp && bonusExp !== '0';
        if (hasExp) this.addText(`经验 +${bonusExp}`, 110);
        if (rewardList.length === 0) {
            if (!hasExp) this.addText('本次没有获得奖励', 0);
            return;
        }

        const content = this._content;
        const [prefab, icons] = await Promise.all([
            util.resource.loadResource<Prefab>(PROP_PREFAB, Prefab),
            Promise.all(rewardList.map(r => ImageLoader.load(`item-resource/${r.propId}/icon/spriteFrame`))),
        ]);
        if (!prefab || !isValid(content)) return;
        rewardList.forEach((reward, i) => {
            const node = instantiate(prefab);
            content.addChild(node);
            const row = Math.floor(i / ITEMS_PER_ROW);
            const count = Math.min(ITEMS_PER_ROW, rewardList.length - row * ITEMS_PER_ROW);
            node.setPosition((i % ITEMS_PER_ROW - (count - 1) / 2) * ITEM_GAP, 20 - row * ITEM_GAP, 0);
            node.getComponent(PropItem)?.setData({ id: reward.propId, icon: icons[i], countText: `x${reward.amount}` });
        });
    }

    private addText(text: string, y: number) {
        const node = this.createNode(this._content, 'text');
        node.setPosition(0, y, 0);
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = 28;
        label.lineHeight = 40;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
    }

    private createNode(parent: Node, name: string): Node {
        const node = new Node(name);
        node.layer = this.node.layer;
        node.addComponent(UITransform);
        parent.addChild(node);
        return node;
    }

    // ================= 下一关 / 关闭 =================

    private startCountdown(seconds: number) {
        this._countdown = seconds;
        if (this._tips) this._tips.active = true;
        this.renderCountdown();
        this.schedule(this.tick, 1);
    }

    private tick() {
        this._countdown--;
        this.renderCountdown();
        if (this._countdown <= 0) this.goNext();
    }

    private renderCountdown() {
        const label = this._tips?.getChildByName('num')?.getComponent(Label);
        if (label) label.string = `${Math.max(0, this._countdown)}秒`;
    }

    private goNext() {
        const stageId = this._end.nextStageId;
        if (stageId && this.finish()) this._handlers.onNext?.(stageId);
    }

    private close() {
        if (this.finish()) this._handlers.onClose?.();
    }

    /** 只会成功一次, 避免倒计时和点击同时触发 */
    private finish(): boolean {
        if (this._closed) return false;
        this._closed = true;
        this.unscheduleAllCallbacks();
        this.node.destroy();
        return true;
    }
}
