/*
 * 【新增 2026-12-23】PVE 关卡
 * - 关卡挑战页：背景、关卡名、双方精灵、挑战按钮，只负责显示
 * - 挂载：fight-entry 预制体根节点
 * - 状态：主要流程用模拟数据测过；精灵显示后来移到 PveUnit.ts，移动后未再测试
 */
import {
    _decorator,
    BlockInputEvents,
    Button,
    Component,
    Label,
    Layout,
    Node,
    Sprite,
    UITransform,
} from 'cc';
import { getConfig } from '../../../../common/Config';
import { ImageLoader } from '../../../../common/util/resource/ImageLoader';
import { abbreviateString } from '../../../../script/common/utils/text';
import UserTokenManager from '../../../../serviceNet/mgr/UserTokenManager';
import type { PveStageDetail } from '../../../../serviceNet/PveStageServiceNet';
import { UserInfoComponent } from '../../userInfo/UserInfo';
import { getLevelMap } from '../level-map/MapContent';
import { arrangeUnits, PveUnit } from '../PveUnit';

const { ccclass, property } = _decorator;

const SCENE_BG_DIR = 'ui-resource/level/levels-bg';
const ROW_GAP = 140;

export interface FightEntryData {
    /** 地图上的关卡数, 决定用哪张背景 */
    level: number;
    /** 第几章, 从 1 开始 */
    chapterNo: number;
    detail: PveStageDetail;
}

export interface FightEntryHandlers {
    onChallenge?: (data: FightEntryData) => void;
    onClose?: () => void;
}

/**
 * 关卡挑战页, 挂在 fight-entry 预制体根节点上
 * 节点引用不拖也可以, 会按预制体里的节点名自动查找
 *
 * 用法:
 *   fightEntry.show({ level: 34, chapterNo: 2, detail }, { onChallenge: data => {} });
 *   fightEntry.hide();
 */
@ccclass('FightEntry')
export class FightEntry extends Component {

    @property({ type: Sprite, displayName: '背景', tooltip: 'level-bg' })
    bg: Sprite | null = null;

    @property({ type: Label, displayName: '关卡名', tooltip: 'level-num-tip/Label' })
    levelLabel: Label | null = null;

    @property({ type: Node, displayName: '对战双方', tooltip: 'duizhan-wrap, 左边我方, 右边敌方' })
    fightersRoot: Node | null = null;

    @property({ type: Button, displayName: '挑战按钮', tooltip: 'tiaozhan-btn' })
    challengeBtn: Button | null = null;

    @property({ type: Button, displayName: '关闭按钮', tooltip: '可选, 不拖则查找 close-btn' })
    closeBtn: Button | null = null;

    @property({ type: UserInfoComponent, displayName: '用户信息', tooltip: 'UserInfoUi/UserInfo' })
    userInfo: UserInfoComponent | null = null;

    @property({ displayName: '精灵缩放', tooltip: '1 为战斗场景里的大小' })
    unitScale = 1.0;

    private _data: FightEntryData | null = null;
    private _handlers: FightEntryHandlers = {};

    protected onLoad() {
        const root = this.node;
        this.bg ??= root.getChildByName('level-bg')?.getComponent(Sprite) ?? null;
        this.levelLabel ??= root.getChildByPath('level-num-tip/Label')?.getComponent(Label) ?? null;
        this.fightersRoot ??= root.getChildByName('duizhan-wrap');
        this.challengeBtn ??= root.getChildByName('tiaozhan-btn')?.getComponent(Button) ?? null;
        this.closeBtn ??= root.getChildByName('GoBack')?.getComponent(Button)
            ?? root.getChildByName('close-btn')?.getComponent(Button) ?? null;
        this.userInfo ??= root.getChildByPath('UserInfoUi/UserInfo')?.getComponent(UserInfoComponent) ?? null;

        // 单位位置由脚本计算, 不用网格布局
        const layout = this.fightersRoot?.getComponent(Layout);
        if (layout) layout.enabled = false;
        // 挡住下面的地图, 避免点穿
        if (!this.getComponent(BlockInputEvents)) this.addComponent(BlockInputEvents);

        this.challengeBtn?.node.on(Button.EventType.CLICK, this.handleChallenge, this);
        this.closeBtn?.node.on(Button.EventType.CLICK, this.hide, this);
    }

    /** 显示挑战页, 节点原来是隐藏的也可以 */
    show(data: FightEntryData, handlers: FightEntryHandlers = {}) {
        this._data = data;
        this._handlers = handlers;
        this.node.active = true;    // 首次激活时会先执行 onLoad

        if (this.levelLabel) this.levelLabel.string = `主线${data.chapterNo}-${data.detail.stageNo}`;
        this.renderBg(data.level);
        this.renderUserInfo();
        this.renderFighters(data.detail);
    }

    hide() {
        if (!this.node.active) return;
        this.node.active = false;
        this.fightersRoot?.destroyAllChildren();
        this._handlers.onClose?.();
    }

    private handleChallenge() {
        if (this._data) this._handlers.onChallenge?.(this._data);
    }

    // ================= 渲染 =================

    /** 每张地图对应一张挑战背景, 加载失败保留预制体里的图 */
    private renderBg(level: number) {
        const map = getLevelMap(level);
        if (map) void ImageLoader.setSprite(this.bg, `${SCENE_BG_DIR}/level-${map.start}-${map.end}-scence-bg/spriteFrame`);
    }

    /** 与首页一致: 名字位置显示钱包地址 */
    private renderUserInfo() {
        this.userInfo?.updateUserInfo({
            userIcon: null,
            userName: abbreviateString(UserTokenManager.address, 6, 4) || '未连接钱包',
            userID: `ID: ${getConfig().userData.lastUuid}`,
        });
    }

    private renderFighters(detail: PveStageDetail) {
        const root = this.fightersRoot;
        if (!root) return;
        root.destroyAllChildren();
        const uiTransform = root.getComponent(UITransform)!;
        const bounds = {
            halfWidth: uiTransform.width / 2 - 30,
            halfHeight: uiTransform.height / 2 - 40,
        };
        arrangeUnits(detail.playerFormation ?? [], detail.enemyFormation ?? [], {
            width: uiTransform.width,
            rowGap: ROW_GAP,
            scale: this.unitScale,
        }).forEach(slot => {
            void PveUnit.create(root, slot, true).then(unit => {
                unit?.startWandering(bounds);
            });
        });
    }
}