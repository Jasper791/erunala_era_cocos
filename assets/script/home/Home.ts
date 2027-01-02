import { _decorator, Button, Component, Node, Prefab, instantiate, find, view, UITransform } from 'cc';
import { UserInfoComponent } from '../../resources/prefab-resource/userInfo/UserInfo';
import { UserInfoDetail, UserInfoMode } from '../../resources/prefab-resource/friends/user-info-detail/UserInfoDetail';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import { getConfig } from '../../common/Config';
import { loadResource } from '../../common/util/resource/LoadResource';
import { ListPopup } from '../../resources/prefab-resource/popup-summary/list-pupop/ListPopup';                    // 按你项目实际路径修改
import { EmailDetail } from '../../resources/prefab-resource/email/email-detail/EmailDetail';                // 按你项目实际路径修改
import { EmailItem, EmailData } from '../../resources/prefab-resource/email/email-item/EmailItem';         // 按你项目实际路径修改
import { NoticeManager } from '../../resources/prefab-resource/notice/NoticeManager';
import { PvpChallengePage } from '../../resources/prefab-resource/pvp-challenge/PvpChallengePage';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { BattleFormationScene } from '../battleFormation/BattleFormationScene';
import { PveFormationLogic } from '../battleFormation/PveFormationLogic';
const { ccclass, property } = _decorator;

/** 用户详情弹窗预制体路径(resources 下) */
const USER_INFO_DETAIL_PREFAB = 'prefab-resource/friends/user-info-detail/user-info-detail';

@ccclass('Home')
export class Home extends Component {
    @property({ type: Node, tooltip: '邮箱按钮(UiLeftButtons / UiTopButtons 里的邮箱图标)' })
    btnEmail: Node = null!;

    @property({ type: Node, tooltip: '公告按钮(可选), 点击打开公告列表' })
    btnNotice: Node | null = null;

    @property({ type: ListPopup, tooltip: 'page/email-list 节点上的 ListPopup' })
    emailList: ListPopup = null!;

    @property({ type: EmailDetail, tooltip: 'page/email-detail 节点上的 EmailDetail' })
    emailDetail: EmailDetail = null!;

    @property({ type: UserInfoComponent, tooltip: '左上角用户信息(不拖则自动查找 UserInfoUi/UserInfo)' })
    userInfo: UserInfoComponent | null = null;

    @property({ type: Button, tooltip: 'PVP 挑战按钮，拖 page/BattleBtn' })
    btnPvp: Button | null = null;

    @property({ type: PvpChallengePage, tooltip: 'PVP 挑战页，拖 Canvas/pvp-chanllenge' })
    pvpPage: PvpChallengePage | null = null;

    @property({ type: Button, tooltip: '布阵按钮，拖 page/TeamBtn（按钮上原来的 goTeamForm 点击事件要删掉，否则会同时跳场景）' })
    btnFormation: Button | null = null;

    @property({ type: Prefab, tooltip: '布阵预制体，从资源管理器拖 battle-formation.prefab' })
    formationPrefab: Prefab | null = null;

    /** 防止连点重复打开用户详情 */
    private _openingDetail = false;

    /** 已打开的布阵页，关闭时会自行销毁 */
    private _formation: BattleFormationScene | null = null;
    private _openingFormation = false;

    /** 邮件数据缓存(已读 / 领取状态改在这里,重新打开列表仍然保留) */
    private _emails: EmailData[] = [];

    onLoad() {
        this.btnEmail?.on(Node.EventType.TOUCH_END, this.onClickEmail, this);
        this.btnNotice?.on(Node.EventType.TOUCH_END, this.onClickNotice, this);
        this.btnPvp?.node.on(Button.EventType.CLICK, this.onClickPvp, this);
        this.btnFormation?.node.on(Button.EventType.CLICK, this.onClickFormation, this);
        if (this.pvpPage) this.pvpPage.node.active = false;   // 场景里常驻，点按钮才打开

        this.userInfo ||= this.node.getChildByPath('UserInfoUi/UserInfo')?.getComponent(UserInfoComponent) ?? null;
        this.userInfo?.node.on(Node.EventType.TOUCH_END, this.onClickUserInfo, this);
    }

    private adjustMapButtonsForScreen() {
        const DESIGN_HEIGHT = 1280;
        const canvasNode = find('Canvas');
        const canvasUIT = canvasNode?.getComponent(UITransform);
        const canvasHeight = canvasUIT?.contentSize.height || DESIGN_HEIGHT;
        const ratioY = canvasHeight / DESIGN_HEIGHT;

        if (Math.abs(ratioY - 1) < 0.01) {
            return;
        }

        const mapButtonNames = [
            'MarketBtn', 'MiningBtn', 'BlindBoxBtn', 'BattleBtn',
            'TeamBtn', 'MergeBtn', 'HatchBtn', 'StrongBtn',
            'SkillBtn', 'AttackBtn',
        ];

        for (const name of mapButtonNames) {
            const btn = this.node.getChildByName(name);
            if (!btn) continue;
            const pos = btn.position;
            btn.setPosition(pos.x, pos.y * ratioY, pos.z);
        }
    }

    start() {
        this.adjustMapButtonsForScreen();

        this.refreshUserInfo();

        // 两个弹窗是场景里常驻的,默认隐藏
        if (this.emailList) this.emailList.node.active = false;
        if (this.emailDetail) this.emailDetail.node.active = false;
    }

    onDestroy() {
        if (this.btnEmail?.isValid) this.btnEmail.off(Node.EventType.TOUCH_END, this.onClickEmail, this);
        if (this.btnNotice?.isValid) this.btnNotice.off(Node.EventType.TOUCH_END, this.onClickNotice, this);
        if (this.btnPvp?.node?.isValid) this.btnPvp.node.off(Button.EventType.CLICK, this.onClickPvp, this);
        if (this.btnFormation?.node?.isValid) this.btnFormation.node.off(Button.EventType.CLICK, this.onClickFormation, this);
        if (this.userInfo?.node?.isValid) this.userInfo.node.off(Node.EventType.TOUCH_END, this.onClickUserInfo, this);
    }

    // ------------------------------------------------------------ 用户信息

    /** 左上角用户信息: 名字位置显示钱包地址 */
    refreshUserInfo() {
        if (!this.userInfo) return;
        this.userInfo.updateUserInfo({
            userIcon: null,
            userName: Home.shortAddr(UserTokenManager.address) || '未连接钱包',
            userID: `ID: ${getConfig().userData.lastUuid}`,
        });
    }

    /** 点击用户信息: 打开 user-info-detail 弹窗(关闭时弹窗会自行销毁, 所以每次重新实例化) */
    private async onClickUserInfo() {
        return
        
        if (this._openingDetail) return;
        this._openingDetail = true;

        const prefab = await loadResource(USER_INFO_DETAIL_PREFAB, Prefab, (e: any) => console.error('[Home] 加载用户详情弹窗失败', e));
        if (!prefab || !this.isValid) {
            this._openingDetail = false;
            return;
        }

        const node = instantiate(prefab);
        (find('Canvas') ?? this.node).addChild(node);   // 挂在 Canvas 上保证盖住整个页面
        const comp = node.getComponent(UserInfoDetail);
        if (!comp) {
            console.error('[Home] user-info-detail 预制体上缺少 UserInfoDetail 组件');
            node.destroy();
            this._openingDetail = false;
            return;
        }

        const userData = getConfig().userData;
        comp.show(UserInfoMode.SELF, {
            nickname: userData.name,
            uid: userData.lastUuid,
            wallet: UserTokenManager.address,
            power: Home.calcTeamPower(),
            avatar: this.userInfo?.userIcon?.spriteFrame ?? undefined,
            equips: [],
        }, {
            onClosed: () => { this._openingDetail = false; },
        });
    }

    /** 出战英雄 + 精灵的战力之和(有服务端 power 才计入) */
    private static calcTeamPower(): number {
        const u = getConfig().userData;
        const sum = (list: { extra?: any }[]) =>
            (list || []).reduce((t, c) => t + (Number(c?.extra?.power) || 0), 0);
        return Math.floor(sum(u.characterQueue) + sum(u.elvesQueue));
    }

    /** 0x1234567890abcdef7x7x => 0x1234...7x7x */
    private static shortAddr(addr: string, head = 6, tail = 4) {
        if (!addr || addr.length <= head + tail + 3) return addr || '';
        return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
    }

    /** 点击 PVP 挑战 */
    private onClickPvp() {
        if (this.pvpPage) this.pvpPage.open();
        else console.error('[Home] 请在属性检查器中绑定 pvpPage');
    }

    /** 点击布阵: 打开 PVE 布阵页 */
    private async onClickFormation() {
        if (!this.formationPrefab) {
            console.error('[Home] 请在属性检查器中绑定 formationPrefab');
            return;
        }
        if (this._openingFormation || this._formation?.isValid) return;
        this._openingFormation = true;
        try {
            // 挂在 Canvas 上保证盖住整个页面
            this._formation = await BattleFormationScene.open(find('Canvas') ?? this.node, new PveFormationLogic(), this.formationPrefab);
        } catch (e) {
            console.error('[Home] 打开布阵页失败', e);
            ToastManager.show('打开失败，请重试');
        } finally {
            this._openingFormation = false;
        }
    }

    /** 点击公告按钮: 打开公告列表 */
    private onClickNotice() {
        NoticeManager.open();
    }

    /** 点击邮箱按钮:打开邮件列表 */
    private onClickEmail() {
        if (this._emails.length === 0) this._emails = this.getEmails();

        // 必须先激活节点再 show,否则 ListPopup.onLoad 会在 show 之后执行,把刚加的 item 清掉
        this.emailList.node.active = true;
        this.emailList.show<EmailData>({
            title: '邮箱',
            items: this._emails,
            emptyText: '暂无邮件',
            onItemClick: (data, node) => this.openDetail(data, node),
            // onLoadMore: async () => await this.fetchMoreEmails(),   // 需要分页时打开
        });
    }

    /** 点击某封邮件:标记已读 + 打开详情 */
    private openDetail(data: EmailData, itemNode: Node) {
        const item = itemNode.getComponent(EmailItem);
        item?.markRead();   // 同时修改 data.isRead 并刷新外观

        // 同样先激活再 show(EmailDetail.onLoad 里要读取初始布局)
        this.emailDetail.node.active = true;
        this.emailDetail.show({
            title: data.title,
            content: data.content ?? '',
            gifts: data.gifts ?? [],
            claimed: data.isClaimed,
        });
    }

    /** 领取礼物后调用(在领取按钮的回调里):刷新列表 item */
    claimGift(id: number | string) {
        const item = this.emailList.getItem<EmailItem>(id);
        item?.markClaimed();
    }

    /** TODO: 换成你的真实数据(服务器 / 本地存储) */
    private getEmails(): EmailData[] {
        return [
            {
                id: 1,
                title: '系统公告',
                timeText: '2天内',
                isRead: false,
                hasGift: false,
                isClaimed: false,
                content: '<color=#ff0000>欢迎来到游戏!</color>\n这是一封没有礼物的邮件。',
                gifts: [],
            },
            {
                id: 2,
                title: '新手礼包',
                timeText: '2天前',
                isRead: false,
                hasGift: true,
                isClaimed: false,
                content: '恭喜你完成新手引导,请领取奖励。',
                gifts: [{ id: 1001, count: 100 }],
            },
        ];
    }
}