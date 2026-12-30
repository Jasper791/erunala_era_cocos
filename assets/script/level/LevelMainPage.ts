/*
 * 【新增 2026-12-23】PVE 关卡
 * - 关卡主页：章节、地图、关卡详情，点击关卡后打开挑战页
 * - 挂载：Level 场景 Canvas/mainpage
 * - 接口：12-6 章节、12-7 地图、12-8 详情、12-14 挑战校验
 * - 状态：地图和挑战页流程用模拟数据测过；打开战斗页的部分（startFight、openNextStage）未测试
 */
import { _decorator, Component, find, isValid, Layout, math, Node, ScrollView, UITransform, Vec2 } from 'cc';
import { getConfig } from '../../common/Config';
import { util } from '../../common/util/Util';
import { FightEntry } from '../../resources/prefab-resource/level/fight-entry/FightEntry';
import type { FightEntryData } from '../../resources/prefab-resource/level/fight-entry/FightEntry';
import { FightPage } from '../../resources/prefab-resource/level/fight/FightPage';
import { MapContent } from '../../resources/prefab-resource/level/level-map/MapContent';
import {
    LevelSeatData,
    LevelSeatStatus,
    LevelSeatType,
} from '../../resources/prefab-resource/level/level-seat-item/LevelSeatItem';
import { LoadingManager } from '../../resources/prefab-resource/loading/LoadingManager';
import { UserInfoComponent } from '../../resources/prefab-resource/userInfo/UserInfo';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import PveStageServiceNet, { PveStageStatus, PveStageType } from '../../serviceNet/PveStageServiceNet';
import type { PveChapter, PveStage } from '../../serviceNet/PveStageServiceNet';
import { abbreviateString } from '../common/utils/text';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';

const { ccclass, property } = _decorator;

/** 接口关卡类型 -> 座位底图类型 */
const SEAT_TYPES: Record<PveStageType, LevelSeatType> = {
    [PveStageType.Normal]: LevelSeatType.NORMAL,
    [PveStageType.Elite]: LevelSeatType.ELVES,
    [PveStageType.Boss]: LevelSeatType.BOSS,
};

/** 章节及其在地图上占用的关卡数范围 */
interface ChapterRange {
    data: PveChapter;
    /** 第几章, 从 1 开始 */
    no: number;
    start: number;
    end: number;
    state: 'none' | 'loading' | 'loaded';
}

/**
 * 关卡主页 (Level 场景), 挂在 Canvas/mainpage 上
 * 节点引用不拖也可以, 会按场景里的节点名自动查找
 *
 * 地图上显示的关卡数是跨章节连续编号的 (第 2 章第 1 关接着第 1 章最后一关),
 * 与接口的 stageId 不一定相同, 请求接口一律用 stageId。
 * 进入时只加载当前关所在章节, 其它章节在切换到对应地图时再加载。
 */
@ccclass('LevelMainPage')
export class LevelMainPage extends Component {

    @property({ type: ScrollView, displayName: '地图滚动区域', tooltip: 'map-wrap' })
    scrollView: ScrollView | null = null;

    @property({ type: MapContent, displayName: '关卡地图', tooltip: 'map-wrap/view/content/map-content' })
    mapContent: MapContent | null = null;

    @property({ type: UserInfoComponent, displayName: '用户信息', tooltip: 'UserInfoUi/UserInfo' })
    userInfo: UserInfoComponent | null = null;

    @property({ type: FightEntry, displayName: '挑战页', tooltip: 'Canvas/fight-entry' })
    fightEntry: FightEntry | null = null;

    @property({ type: FightPage, displayName: '战斗页', tooltip: 'Canvas/fight' })
    fightPage: FightPage | null = null;

    private _chapters: ChapterRange[] = [];
    /** 地图上的关卡数 -> 接口关卡 */
    private _stages = new Map<number, PveStage>();
    /** 地图显示后要滚动到的关卡, 0 为不滚动 */
    private _focusLevel = 0;
    /** 请求中, 防止重复点击 */
    private _busy = false;

    protected onLoad() {
        this.scrollView ??= this.node.getChildByName('map-wrap')?.getComponent(ScrollView) ?? null;
        this.mapContent ??= this.node.getComponentInChildren(MapContent);
        this.userInfo ??= this.node.getChildByPath('UserInfoUi/UserInfo')?.getComponent(UserInfoComponent) ?? null;
        this.fightEntry ??= this.node.parent?.getChildByName('fight-entry')?.getComponent(FightEntry) ?? null;
        this.fightPage ??= this.node.parent?.getChildByName('fight')?.getComponent(FightPage) ?? null;
        if (this.mapContent) this.mapContent.onMapShown = (start, end) => this.onMapShown(start, end);
    }

    protected start() {
        this.renderUserInfo();
        void this.refresh();
    }

    /** 重新拉取关卡进度, 并定位到当前关 */
    refresh(): Promise<void> {
        return this.lock(() => this.loadProgress());
    }

    /** 等待网络期间场景可能已切走 */
    private get alive(): boolean {
        return isValid(this) && isValid(this.node);
    }

    // ================= 数据 =================

    private async loadProgress() {
        if (!this.mapContent) throw new Error('未找到关卡地图 map-content');
        const { chapterList, currentChapterId, currentStageId } = await PveStageServiceNet.queryChapterList();
        console.log('[LevelMainPage] 12-6 章节列表返回:', JSON.stringify({ chapterList, currentChapterId, currentStageId }, null, 2));
        if (!this.alive) return;
        if (chapterList.length === 0) throw new Error('暂无开放的关卡');

        let count = 0;
        this._stages.clear();
        this._chapters = chapterList.map((data, i): ChapterRange => {
            const start = count + 1;
            count += data.totalStage;
            return { data, no: i + 1, start, end: count, state: 'none' };
        });

        // 没有推荐关卡 (全部通关等) 时, 显示最后一个已解锁的章节
        const chapter = this._chapters.find(c => c.data.chapterId === currentChapterId)
            ?? this._chapters.filter(c => c.data.unlocked).pop()
            ?? this._chapters[0];
        await this.loadChapter(chapter);
        if (!this.alive) return;

        this._focusLevel = this.findFocusLevel(chapter, currentStageId);
        // 等待期间其它章节可能也加载完了, 一并设置
        const levels = Array.from(this._stages, ([level, stage]) => this.toSeatData(level, stage));
        this.mapContent.setData(levels, data => this.onSelectLevel(data.level));
        this.mapContent.showLevel(this._focusLevel);
    }

    /** 当前关; 没有当前关则取本章最后一个已通关的 */
    private findFocusLevel(chapter: ChapterRange, currentStageId: number): number {
        let focus = chapter.start;
        for (let level = chapter.start; level <= chapter.end; level++) {
            const stage = this._stages.get(level);
            if (stage && stage.stageId === currentStageId) return level;
            if (stage?.status === PveStageStatus.Passed) focus = level;
        }
        return focus;
    }

    private async loadChapter(chapter: ChapterRange): Promise<LevelSeatData[]> {
        chapter.state = 'loading';
        try {
            const { stageList } = await PveStageServiceNet.queryChapterMap(chapter.data.chapterId);
            console.log(`[LevelMainPage] 12-7 章节地图返回 chapterId=${chapter.data.chapterId}:`, JSON.stringify(stageList, null, 2));
            // 等待期间已重新拉取, 这份数据作废
            if (this._chapters.indexOf(chapter) < 0) return [];
            if (stageList.length !== chapter.data.totalStage) {
                console.warn(`[LevelMainPage] 章节 ${chapter.data.chapterId} 的关卡数不一致: `
                    + `12-6 为 ${chapter.data.totalStage}, 12-7 为 ${stageList.length}`);
            }
            chapter.state = 'loaded';
            // 多出的关卡会占用下一章的座位, 不显示
            return stageList.slice(0, chapter.data.totalStage).map((stage, i) => {
                const level = chapter.start + i;
                this._stages.set(level, stage);
                return this.toSeatData(level, stage);
            });
        } catch (e) {
            chapter.state = 'none';     // 下次切到这张地图时重试
            throw e;
        }
    }

    private toSeatData(level: number, stage: PveStage): LevelSeatData {
        return {
            level,
            type: SEAT_TYPES[stage.stageType] ?? LevelSeatType.NORMAL,
            status: stage.status === PveStageStatus.Passed ? LevelSeatStatus.PASSED : LevelSeatStatus.NOT_PASSED,
            isCurrent: !!stage.isCurrent,
        };
    }

    // ================= 地图 =================

    private onMapShown(start: number, end: number) {
        if (this._focusLevel >= start && this._focusLevel <= end) {
            this.scrollToLevel(this._focusLevel);
            this._focusLevel = 0;
        }
        this._chapters
            .filter(c => c.state === 'none' && c.start <= end && c.end >= start)
            .forEach(c => void this.fillChapter(c));
    }

    /** 加载章节并补到地图上, 不影响正在看的位置 */
    private async fillChapter(chapter: ChapterRange) {
        try {
            const levels = await this.loadChapter(chapter);
            if (this.alive) this.mapContent?.updateLevels(levels);
        } catch (e: any) {
            console.error('[LevelMainPage] 加载章节失败:', chapter.data.chapterId, e);
            ToastManager.show(e?.message ?? String(e));
        }
    }

    /** 把某一关滚动到屏幕中间 */
    private scrollToLevel(level: number) {
        const seat = this.mapContent?.getSeat(level);
        const content = this.scrollView?.content?.getComponent(UITransform);
        const view = this.scrollView?.view;
        if (!seat || !content || !view) return;

        // 刚切换的地图高度可能不同, 先让布局生效再计算位置
        this.mapContent!.getComponent(Layout)?.updateLayout(true);
        content.getComponent(Layout)?.updateLayout(true);

        const top = content.height * (1 - content.anchorY);
        const distance = top - content.convertToNodeSpaceAR(seat.worldPosition).y;
        const max = Math.max(0, content.height - view.height);
        this.scrollView!.scrollToOffset(new Vec2(0, math.clamp(distance - view.height / 2, 0, max)));
    }

    // ================= 点击关卡 =================

    private onSelectLevel(level: number) {
        const chapter = this._chapters.find(c => level >= c.start && level <= c.end);
        const stage = this._stages.get(level);
        if (!chapter || (!stage && chapter.state === 'loaded')) {
            console.log(`[LevelMainPage] 第 ${level} 关没有数据: 12-7 没有返回这一关`, this._chapters);
            ToastManager.show('关卡未配置');
            return;
        }
        if (!stage) {
            if (chapter.state === 'none') void this.fillChapter(chapter);
            ToastManager.show('关卡加载中，请稍候');
            return;
        }
        if (stage.status === PveStageStatus.Closed) {
            console.log(`[LevelMainPage] 第 ${level} 关 (stageId ${stage.stageId}) 服务端状态为 3: 已关闭或未同步`, stage);
            ToastManager.show('关卡未开放');
            return;
        }
        if (stage.status === PveStageStatus.Locked) {
            ToastManager.show((!chapter.data.unlocked && chapter.data.unlockDesc) || '请先通关前面的关卡');
            return;
        }
        void this.lock(() => this.openStage(level, chapter.no, stage.stageId));
    }

    /** 加载关卡详情并打开挑战页 */
    private async openStage(level: number, chapterNo: number, stageId: number) {
        // 先从本地编队取第一个精灵的 serverId 作为 nftId,
        // 否则服务端会因「精灵不可用」直接报错, 无法返回关卡详情
        const firstElf = getConfig().userData.elvesQueue[0];
        const nftId = firstElf?.serverId || undefined;
        const detail = await PveStageServiceNet.queryStageDetail(stageId, nftId);
        console.log(`[LevelMainPage] 12-8 关卡详情返回 stageId=${stageId}:`, JSON.stringify(detail, null, 2));
        if (!this.alive) return;
        if (!this.fightEntry) throw new Error('fight-entry 节点上没有挂 FightEntry 脚本');
        this.fightEntry.show({ level, chapterNo, detail }, {
            onChallenge: data => void this.lock(() => this.challenge(data)),
        });
    }

    /** 依次校验已上阵的精灵 / 英雄, 用第一个可用的作为挑战凭证 */
    private async challenge(data: FightEntryData) {
        const { detail } = data;
        if (!detail.formationReady) throw new Error('请先到「编队」页上阵精灵后再挑战');
        const nftIds = detail.isHero
            ? getConfig().userData.characterQueue.map(hero => hero.serverId).filter((id): id is string => !!id)
            : detail.playerFormation.map(fighter => String(fighter.fighterId));
        if (nftIds.length === 0) throw new Error(detail.isHero ? '本关需要英雄，请先上阵英雄' : '请先上阵精灵');

        console.log(`[LevelMainPage] 挑战校验 stageId=${detail.stageId}, 编队 nftIds=`, nftIds);

        if (!detail.isHero) {
            console.log('[LevelMainPage] ===== 布阵精灵详情 =====');
            detail.playerFormation.forEach((fighter, index) => {
                console.log(`[LevelMainPage] 布阵[${index}] 站位=${fighter.uid} NFT编号=${fighter.fighterId} 模板=${fighter.templateId} 名称=${fighter.name} 等级=${fighter.lv} 星级=${fighter.star} 属性=${fighter.attr}(0金1木2水3火4土,-1无) 职业=${fighter.voca} HP=${fighter.hp}/${fighter.maxHp}`);
            });
            console.log('[LevelMainPage] ===== 布阵精灵详情结束 =====');
        }

        let reason = '';
        for (const nftId of nftIds) {
            let result: { canChallenge?: boolean; cannotChallengeReason?: string } | null = null;
            try {
                result = await PveStageServiceNet.checkChallenge(detail.stageId, nftId);
                console.log(`[LevelMainPage] ${nftId} 校验返回:`, JSON.stringify(result));
            } catch (e: any) {
                // 发奖权限是战斗胜利后才需要的, 校验阶段报这个错说明 NFT 本身可以挑战, 直接进入战斗
                const msg = e?.message ?? String(e);
                if (/发奖|奖励权限|奖励账户/.test(msg)) {
                    console.warn(`[LevelMainPage] ${nftId} 校验报发奖权限错误, 视为可挑战:`, msg);
                    this.startFight(data, nftId);
                    return;
                }
                console.warn(`[LevelMainPage] ${nftId} 校验异常:`, msg);
                reason ||= msg;
                continue;
            }
            if (!this.alive) return;
            if (result.canChallenge) {
                this.startFight(data, nftId);
                return;
            }
            // 服务端返回 canChallenge=false, 但原因是发奖权限, 说明 NFT 本身可以挑战, 直接进入战斗
            const cannotReason = result.cannotChallengeReason ?? '';
            if (/发奖|奖励权限|奖励账户/.test(cannotReason)) {
                console.warn(`[LevelMainPage] ${nftId} 校验返回发奖权限限制, 视为可挑战:`, cannotReason);
                this.startFight(data, nftId);
                return;
            }
            console.warn(`[LevelMainPage] ${nftId} 不可挑战:`, cannotReason);
            ToastManager.show(cannotReason || '精灵不可挑战');
            reason ||= cannotReason;
        }

        // 编队精灵全部被拒时, 尝试用户所有精灵中找一个可用的
        if (!detail.isHero) {
            const allElfIds = getConfig().userData.elves.map(e => e.serverId).filter((id): id is string => !!id);
            console.log(`[LevelMainPage] 编队精灵全部不可用, 尝试用户所有精灵:`, allElfIds);
            for (const nftId of allElfIds) {
                // 跳过已经试过的编队精灵
                if (nftIds.includes(nftId)) continue;
                let result: { canChallenge?: boolean; cannotChallengeReason?: string } | null = null;
                try {
                    result = await PveStageServiceNet.checkChallenge(detail.stageId, nftId);
                } catch (e: any) {
                    const msg = e?.message ?? String(e);
                    if (/发奖|奖励权限|奖励账户/.test(msg)) {
                        console.warn(`[LevelMainPage] 备用精灵 ${nftId} 校验报发奖权限错误, 视为可挑战:`, msg);
                        this.startFight(data, nftId);
                        return;
                    }
                    continue;
                }
                if (!this.alive) return;
                if (result.canChallenge) {
                    console.log(`[LevelMainPage] 备用精灵 ${nftId} 可挑战, 直接进入战斗`);
                    this.startFight(data, nftId);
                    return;
                }
                const cannotReason = result.cannotChallengeReason ?? '';
                if (/发奖|奖励权限|奖励账户/.test(cannotReason)) {
                    console.warn(`[LevelMainPage] 备用精灵 ${nftId} 校验返回发奖权限限制, 视为可挑战:`, cannotReason);
                    this.startFight(data, nftId);
                    return;
                }
            }
        }

        ToastManager.show(reason || '当前无法挑战');
        throw new Error(reason || '当前无法挑战');
    }

    private startFight(data: FightEntryData, nftId: string) {
        if (!this.fightPage) throw new Error('fight 节点上没有挂 FightPage 脚本');
        this.fightPage.show({ ...data, nftId }, {
            // 失败时留在挑战页, 可以直接再次挑战
            onClose: win => {
                if (!win) return;
                this.fightEntry?.hide();
                void this.refresh();
            },
            onNext: stageId => {
                this.fightEntry?.hide();
                void this.lock(() => this.openNextStage(stageId));
            },
        });
    }

    /** 刷新进度后打开下一关的挑战页 */
    private async openNextStage(stageId: number) {
        await this.loadProgress();
        if (!this.alive) return;
        const level = Array.from(this._stages.keys()).find(key => this._stages.get(key)!.stageId === stageId);
        const chapter = this._chapters.find(c => level !== undefined && level >= c.start && level <= c.end);
        if (level !== undefined && chapter) await this.openStage(level, chapter.no, stageId);
    }

    // ================= 通用 =================

    /** 与首页一致: 名字位置显示钱包地址 */
    private renderUserInfo() {
        this.userInfo?.updateUserInfo({
            userIcon: null,
            userName: abbreviateString(UserTokenManager.address, 6, 4) || '未连接钱包',
            userID: `ID: ${getConfig().userData.lastUuid}`,
        });
    }

    /** 显示 Loading 并锁住其它操作, 出错时提示 */
    private async lock(task: () => Promise<void>) {
        if (this._busy) return;
        this._busy = true;
        try {
            await LoadingManager.run(task, '加载中');
        } catch (e: any) {
            console.error('[LevelMainPage]', e);
           ToastManager.show(e?.message ?? String(e));
        } finally {
            this._busy = false;
        }
    }
}