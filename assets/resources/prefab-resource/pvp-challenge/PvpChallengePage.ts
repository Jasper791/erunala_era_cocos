import { _decorator, BlockInputEvents, Button, Component, instantiate, Node, Prefab, SpriteFrame } from 'cc';
import { PageSlideAnim } from '../../../script/common/PageSlideAnim';
import { LoadingManager } from '../loading/LoadingManager';
import { MainPageFooter } from '../main-page-footer/MainPageFooter';
import { PopupDialogManager } from '../popup-summary/PopupDialog/PopupDialogManager';
import { ToastManager } from '../toast/ToastManager';
import { checkBindings } from '../wallet/WalletUtil';
import { PvpRecordContent } from './challenge-record/PvpRecordContent';
import { EditFeeContent } from './formation/EditFeeContent';
import type { MyFormationItemData } from './formation/MyFormationItem';
import { PvpFormationContent } from './formation/PvpFormationContent';
import PvpChallengeService from './PvpChallengeService';
import { PvpPoolPage } from './pvp-pool/PvpPoolPage';
import { PvpTabItem } from './PvpTabItem';

const { ccclass, property } = _decorator;

const EDIT_FEE_PATH = 'prefab-resource/pvp-challenge/formation/edit-fee-content';
const DESC_PATH = 'prefab-resource/pvp-challenge/desc-tip/pvp-desc-content';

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
        if (this.footer) this.footer.onBack = () => this.close();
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
            // TODO【缺接口】选择出战阵容、支付报名费、进入战斗
            pool.onChallenge = () => ToastManager.show('挑战功能暂未开放');
        } else if (tab === PvpTab.Formation) {
            const formation = node.getComponent(PvpFormationContent);
            if (!formation) return this.missing(tab, 'PvpFormationContent');
            formation.loader = () => PvpChallengeService.queryMyFormation();
            formation.onDelete = data => PvpChallengeService.deleteFormation(data.id);
            // TODO 打开 add-defensive-formation，等它的脚本做好后接上
            formation.onAdd = () => ToastManager.show('新建布阵暂未开放');
            formation.onEditFee = data => void this.openEditFee(formation, data);
        } else {
            const record = node.getComponent(PvpRecordContent);
            if (!record) return this.missing(tab, 'PvpRecordContent');
            record.loader = pageNum => PvpChallengeService.queryRecords(pageNum);
        }
    }

    private async openEditFee(formation: PvpFormationContent, data: MyFormationItemData) {
        try {
            await PopupDialogManager.show({
                title: '调整报名费',
                contentPrefabPath: EDIT_FEE_PATH,
                fill: node => node.getComponent(EditFeeContent)?.setData({
                    current: Number(data.fee),
                    onConfirm: async fee => {
                        await LoadingManager.run(() => PvpChallengeService.updateFee(data.id, fee), '处理中');
                        PopupDialogManager.close();
                        ToastManager.show('报名费已调整');
                        if (formation.isValid) void formation.reload();
                    },
                }),
            });
        } catch (e) {
            console.error('[PvpChallengePage] 打开调整报名费失败', e);
            ToastManager.show('打开失败，请重试');
        }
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
