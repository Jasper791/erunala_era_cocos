import { _decorator, BlockInputEvents, Button, Component, instantiate, Node, Prefab, SpriteFrame } from 'cc';
import type { ElvesCreateData } from '../../../common/game/elves/ElvesCreateData';
import { BattleFormationScene } from '../../../script/battleFormation/BattleFormationScene';
import type { FormationUnit } from '../../../script/battleFormation/FormationContract';
import { elfPowerOf } from '../../../script/battleFormation/FormationLogic';
import { PvpFormationLogic } from '../../../script/battleFormation/PvpFormationLogic';
import ContractHelper from '../../../script/common/ContractHelper';
import DefenseContract from '../../../script/pvp/DefenseContract';
import PvpBattleServiceNet from '../../../serviceNet/PvpBattleServiceNet';
import type { PvpSettlement } from '../../../serviceNet/PvpBattleServiceNet';
import { FightPage } from '../level/fight/FightPage';
import { FightResultPopup } from '../level/fight/FightResultPopup';
import { FightType } from '../level/fight/FightType';
import { PageSlideAnim } from '../../../script/common/PageSlideAnim';
import { LoadingManager } from '../loading/LoadingManager';
import { MainPageFooter } from '../main-page-footer/MainPageFooter';
import { DialogManager } from '../popup-summary/confirm-dialog/DialogManager';
import { PopupDialogManager } from '../popup-summary/PopupDialog/PopupDialogManager';
import { ToastManager } from '../toast/ToastManager';
import { checkBindings, shortAddress } from '../wallet/WalletUtil';
import { PvpRecordContent } from './challenge-record/PvpRecordContent';
import { EditFeeContent } from './formation/EditFeeContent';
import type { MyFormationItemData } from './formation/MyFormationItem';
import { PvpFormationContent } from './formation/PvpFormationContent';
import PvpChallengeService, { myFighters } from './PvpChallengeService';
import type { PvpPoolItemData } from './pvp-pool/PvpChallengePoolItem';
import { PvpPoolPage } from './pvp-pool/PvpPoolPage';
import { PvpTabItem } from './PvpTabItem';

const { ccclass, property } = _decorator;

const EDIT_FEE_PATH = 'prefab-resource/pvp-challenge/formation/edit-fee-content';
const DESC_PATH = 'prefab-resource/pvp-challenge/desc-tip/pvp-desc-content';

/** 交易上链后，等服务端同步的时间 */
const SYNC_INTERVAL = 2000;
const SYNC_TIMEOUT = 30000;

/** 页签下标，和属性检查器里 tabs 的顺序一致 */
export enum PvpTab {
    /** 挑战池 */
    Pool = 0,
    /** 防守布阵 */
    Formation = 1,
    /** 战绩 */
    Record = 2,
}

/** 一个页签的配置 */
@ccclass('PvpTabConfig')
export class PvpTabConfig {
    @property({ tooltip: '页签文字' })
    title = '';

    @property({ type: SpriteFrame, tooltip: '未选中图标' })
    icon: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '选中图标' })
    activeIcon: SpriteFrame | null = null;

    @property({ type: Prefab, tooltip: '选中时显示的内容预制体' })
    content: Prefab | null = null;
}

function makeTab(title: string): PvpTabConfig {
    const tab = new PvpTabConfig();
    tab.title = title;
    return tab;
}

/**
 * PVP 挑战页，挂在 pvp-chanllenge 预制体根节点，节点都在编辑器里拖。
 * 点底部页签切换 body 里的内容；内容第一次打开时才创建，之后只切换显隐，每次切过去都刷新数据。
 *
 *   page.open();    // 从右边滑入；点底部返回会滑出并隐藏
 */
@ccclass('PvpChallengePage')
export class PvpChallengePage extends Component {

    @property({ type: Node, tooltip: '内容容器，拖 body' })
    body: Node | null = null;

    @property({ type: PvpTabItem, tooltip: '页签模板，拖 Footer/footer/bts-wrap/btn-item（要先挂 PvpTabItem），只放一个，其余由脚本复制' })
    tabItem: PvpTabItem | null = null;

    @property({ type: [PvpTabConfig], tooltip: '页签：依次为挑战池、防守布阵、战绩，顺序不能换' })
    tabs: PvpTabConfig[] = [makeTab('挑战池'), makeTab('防守布阵'), makeTab('战绩')];

    @property({ type: MainPageFooter, tooltip: '底部栏，拖 Footer/footer，点返回时关闭本页' })
    footer: MainPageFooter | null = null;

    @property({ type: Button, tooltip: '标题旁的感叹号按钮，拖 Header/HeaderTitle/tip-btn，点击打开玩法规则' })
    tipBtn: Button | null = null;

    private _items: PvpTabItem[] = [];
    private _contents: (Node | null)[] = [];
    private _current = -1;
    private _anim: PageSlideAnim | null = null;
    private _closing = false;
    /** 叠在上面的布阵页 */
    private _formation: BattleFormationScene | null = null;
    private _opening = false;

    protected onLoad() {
        checkBindings('PvpChallengePage', { body: this.body, tabItem: this.tabItem, footer: this.footer, tipBtn: this.tipBtn });
        this.createTabs();
        this.tipBtn?.node.on(Button.EventType.CLICK, this.openDesc, this);
        // 盖在首页上面，挡住点击，避免点到下面的建筑
        if (!this.getComponent(BlockInputEvents)) this.addComponent(BlockInputEvents);
    }

    protected start() {
        if (this._current < 0) this.select(PvpTab.Pool);
    }

    /** 从右边滑入；再次打开时停在上次的页签并刷新 */
    open() {
        if (this.node.active && !this._closing) return;
        this._closing = false;
        this.node.active = true;
        // 布阵页开着时，安卓返回键会同时触发两个底部栏，这里不处理
        if (this.footer) this.footer.onBack = () => { if (!this._formation?.isValid) this.close(); };
        this._anim ??= new PageSlideAnim(this.node);
        this._anim.open();
        const content = this._contents[this._current];
        if (content) this.reload(this._current, content);
    }

    /** 滑出并隐藏 */
    close() {
        if (this._closing || !this.node.active) return;
        this._closing = true;
        this._anim ??= new PageSlideAnim(this.node);
        this._anim.close(() => {
            this._closing = false;
            if (this.isValid) this.node.active = false;
        });
    }

    /** 切换页签；已经在这个页签时不处理 */
    select(tab: PvpTab) {
        if (tab === this._current || !this.tabs[tab]) return;
        this._current = tab;
        this._items.forEach((item, i) => item.setSelected(i === tab));
        this._contents.forEach(node => { if (node) node.active = false; });

        const node = this._contents[tab] ?? this.createContent(tab);
        if (!node) return;
        node.active = true;
        this.reload(tab, node);
    }

    /** 打开玩法规则弹窗，文案在 PvpDescContent 里 */
    private openDesc() {
        void PopupDialogManager.show({ title: '玩法规则', contentPrefabPath: DESC_PATH });
    }

    // ================= 页签 =================

    private createTabs() {
        const template = this.tabItem;
        if (!template) return;
        // 先全部复制再绑定事件，避免把第一个页签的点击事件带过去
        this._items = this.tabs.map((_, i) => i === 0 ? template : instantiate(template.node).getComponent(PvpTabItem)!);
        this._items.forEach((item, i) => {
            if (i > 0) item.node.parent = template.node.parent;
            const { title, icon, activeIcon } = this.tabs[i];
            item.init(title, icon, activeIcon);
            item.node.on(Button.EventType.CLICK, () => this.select(i), this);
        });
    }

    // ================= 内容 =================

    private createContent(tab: PvpTab): Node | null {
        const { content, title } = this.tabs[tab];
        if (!this.body || !content) {
            console.error(`[PvpChallengePage] 页签「${title}」没有拖内容预制体`);
            return null;
        }
        const node = instantiate(content);
        this.setup(tab, node);
        this.body.addChild(node);
        return this._contents[tab] = node;
    }

    /** 给内容设置数据来源和按钮回调 */
    private setup(tab: PvpTab, node: Node) {
        if (tab === PvpTab.Pool) {
            const pool = node.getComponent(PvpPoolPage);
            if (!pool) return this.missing(tab, 'PvpPoolPage');
            pool.loader = pageNum => PvpChallengeService.queryPool(pageNum);
            pool.onChallenge = data => void this.openFormation('报名并开战', (units, queue) => this.challenge(data, units, queue));
        } else if (tab === PvpTab.Formation) {
            const formation = node.getComponent(PvpFormationContent);
            if (!formation) return this.missing(tab, 'PvpFormationContent');
            formation.loader = () => PvpChallengeService.queryMyFormation();
            formation.onDelete = async data => {
                await DefenseContract.close(String(data.id));
                await this.waitDefense(defense => defense?.id !== data.id);
            };
            formation.onAdd = () => void this.openFormation('发布布阵', units => this.openSetFee(formation, units));
            formation.onEditFee = data => void this.openEditFee(formation, data);
        } else {
            const record = node.getComponent(PvpRecordContent);
            if (!record) return this.missing(tab, 'PvpRecordContent');
            record.loader = pageNum => PvpChallengeService.queryRecords(pageNum);
        }
    }

    // ================= 布阵 =================

    private async openFormation(submitText: string, onSubmit: (units: FormationUnit[], queue: ElvesCreateData[]) => Promise<void>) {
        if (this._opening || this._formation?.isValid) return;
        this._opening = true;
        try {
            this._formation = await BattleFormationScene.open(this.node, new PvpFormationLogic(submitText, onSubmit));
        } catch (e) {
            console.error('[PvpChallengePage] 打开布阵页失败', e);
            ToastManager.show('打开失败，请重试');
        } finally {
            this._opening = false;
        }
    }

    // ================= 挑战 =================

    /** 付报名费并开战，合约在同一笔交易里出结果 */
    private async challenge(target: PvpPoolItemData, units: FormationUnit[], queue: ElvesCreateData[]) {
        const receipt = await DefenseContract.challenge({ tableId: String(target.id), fee: String(target.fee) }, units);
        if (!receipt) return;   // 玩家取消

        const result = await LoadingManager.run(() => this.waitSettlement(receipt.hash), '正在获取战斗结果');
        if (!this.isValid) return;
        this._formation?.close();
        const refreshPool = () => {
            const pool = this._contents[PvpTab.Pool];
            if (pool) this.reload(PvpTab.Pool, pool);
        };
        if (!result) {
            refreshPool();
            await DialogManager.alert('挑战已上链，结果还在同步，稍后可以在战绩里查看，请勿重复挑战');
            return;
        }

        const { myPower, opponentPower } = receipt.check;
        const win = result.result === 1;
        // 接口没有返回战力时用本地的
        const me = { nickname: '我', power: Number(myPower) || queue.reduce((sum, e) => sum + elfPowerOf(e), 0) };
        const player = { nickname: shortAddress(target.address), power: Number(opponentPower) || Number(target.power) || 0 };
        try {
            await FightPage.openPvp(this.node, { me, player, players: myFighters(queue), enemies: target.fighters ?? [], win });
        } catch (e) {
            console.error('[PvpChallengePage] 战斗画面打开失败，直接显示结算', e);
        }
        if (!this.isValid) return;
        refreshPool();
        const popup = await FightResultPopup.open(this.node, {
            type: FightType.PVP, me, player, win, income: result.netProfit ?? 0, symbol: result.symbol,
        });
        if (!popup) ToastManager.show(win ? '挑战胜利' : '挑战失败');
    }

    /** 轮询 11-9，超时返回 null */
    private waitSettlement(hash: string): Promise<PvpSettlement | null> {
        return ContractHelper.poll(async () => {
            const list = await PvpBattleServiceNet.querySettlement(hash);
            return list.find(item => item.status === 'SETTLED') ?? null;
        }, SYNC_INTERVAL, SYNC_TIMEOUT);
    }

    // ================= 防守 =================

    /** 选好阵容后设置报名费，确认后发布 */
    private async openSetFee(formation: PvpFormationContent, units: FormationUnit[]) {
        const config = await LoadingManager.run(() => PvpBattleServiceNet.queryConfig(), '加载中');
        // 界面上没有选币种的地方，优先用 ERA
        const coin = config.tradeTypes.find(c => c.symbol === 'ERA') ?? config.tradeTypes[0];
        if (!coin) throw new Error('暂未开放支付币种');
        const options = config.feeOptions.map(Number).filter(n => n > 0);
        await PopupDialogManager.show({
            title: '设置报名费',
            contentPrefabPath: EDIT_FEE_PATH,
            fill: node => node.getComponent(EditFeeContent)?.setData({
                isNew: true,
                current: options.indexOf(10) >= 0 ? 10 : options[0] ?? 10,
                symbol: coin.symbol,
                options,
                serviceRate: config.defenseFeeRate / 100,
                allowCustom: config.allowCustomFee,
                onConfirm: async fee => {
                    await DefenseContract.create(units, String(coin.tradeTypeId), String(fee));
                    PopupDialogManager.close();
                    this._formation?.close();
                    await this.finishDefense(formation, '发布成功，已进入挑战池', defense => !!defense);
                },
            }),
        });
    }

    private async openEditFee(formation: PvpFormationContent, data: MyFormationItemData) {
        try {
            const config = await LoadingManager.run(() => PvpBattleServiceNet.queryConfig(), '加载中');
            await PopupDialogManager.show({
                title: '调整报名费',
                contentPrefabPath: EDIT_FEE_PATH,
                fill: node => node.getComponent(EditFeeContent)?.setData({
                    current: Number(data.fee),
                    symbol: data.symbol,
                    options: config.feeOptions.map(Number).filter(n => n > 0),
                    // 已有的桌按创建时的费率
                    serviceRate: (data.feeRate ?? config.defenseFeeRate) / 100,
                    allowCustom: config.allowCustomFee,
                    onConfirm: async fee => {
                        await DefenseContract.updateFee(String(data.id), String(data.fee), String(fee));
                        PopupDialogManager.close();
                        await this.finishDefense(formation, '报名费已调整', defense => Number(defense?.fee) === fee);
                    },
                }),
            });
        } catch (e) {
            console.error('[PvpChallengePage] 打开调整报名费失败', e);
            ToastManager.show(`打开失败：${e instanceof Error ? e.message : '请重试'}`);
        }
    }

    /** 交易成功后提示，等服务端同步完再刷新 */
    private async finishDefense(
        formation: PvpFormationContent, text: string, done: (defense: MyFormationItemData | null) => boolean,
    ) {
        ToastManager.show(text);
        await LoadingManager.run(() => this.waitDefense(done), '同步中');
        if (formation.isValid) await formation.reload();
    }

    /** 轮询 11-13，直到符合条件；超时也正常返回，页面可以再手动刷新 */
    private async waitDefense(done: (defense: MyFormationItemData | null) => boolean): Promise<void> {
        await ContractHelper.poll(async () => done(await PvpChallengeService.queryMyFormation()) || null, SYNC_INTERVAL, SYNC_TIMEOUT);
    }

    private reload(tab: PvpTab, node: Node) {
        if (tab === PvpTab.Pool) void node.getComponent(PvpPoolPage)?.reload();
        else if (tab === PvpTab.Formation) void node.getComponent(PvpFormationContent)?.reload();
        else void node.getComponent(PvpRecordContent)?.reload();
    }

    private missing(tab: PvpTab, name: string) {
        console.error(`[PvpChallengePage] 页签「${this.tabs[tab].title}」的内容预制体根节点缺少 ${name} 组件`);
    }
}
