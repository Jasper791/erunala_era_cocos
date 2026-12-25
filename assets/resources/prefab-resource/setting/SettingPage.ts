import { _decorator, BlockInputEvents, Button, Component, find, instantiate, Node, Prefab } from 'cc';
import { loadResource } from '../../../common/util/resource/LoadResource';
import { SceneNavigatorManager } from '../../../script/common/sceneNavigator/SceneNavigatorManager';
import LoginServiceNet from '../../../serviceNet/LoginServiceNet';
import { MainPageFooter } from '../main-page-footer/MainPageFooter';
import { NoticeManager } from '../notice/NoticeManager';
import { DialogManager } from '../popup-summary/confirm-dialog/DialogManager';
import { ToastManager } from '../toast/ToastManager';

const { ccclass, property } = _decorator;

const PREFAB_PATH = 'prefab-resource/setting/settingPage';
const OPERATIONS_PATH = 'PageBody/view/content/operations';
const LOGIN_SCENE = 'Login';

/**
 * 设置页 (挂在 settingPage 预制体根节点)
 * 按钮不拖时按预制体里的节点名自动查找
 *
 *   SettingPage.open(this.node);   // 叠在当前场景上打开, 点底部返回关闭
 */
@ccclass('SettingPage')
export class SettingPage extends Component {
    @property({ type: Button, tooltip: '反馈: operations/feedback-btn' })
    feedbackBtn: Button | null = null;

    @property({ type: Button, tooltip: '公告: operations/announcement-btn' })
    announcementBtn: Button | null = null;

    @property({ type: Button, tooltip: '隐私: operations/privacy-btn' })
    privacyBtn: Button | null = null;

    @property({ type: Button, tooltip: '退出登录: operations/logout-btn' })
    logoutBtn: Button | null = null;

    private static _opening = false;
    private static _current: SettingPage | null = null;

    /** 退出流程进行中, 防止连点 */
    private _loggingOut = false;

    /**
     * 打开设置页
     * @param from 当前页面里的任意节点, 设置页会盖在它所在的页面上, 但在弹窗 / Toast 之下
     */
    static async open(from: Node) {
        if (this._opening || this._current?.isValid) return;
        this._opening = true;
        try {
            const prefab = await loadResource(PREFAB_PATH, Prefab, (e: any) => console.error('[SettingPage] 加载预制体失败', e));
            if (!from.isValid) return;   // 加载期间切了场景
            const canvas = find('Canvas');
            if (!prefab || !canvas) {
                ToastManager.show('设置页打开失败，请重试');
                return;
            }

            let page = from;
            while (page.parent && page.parent !== canvas) page = page.parent;

            const node = instantiate(prefab);
            if (!node.getComponent(BlockInputEvents)) node.addComponent(BlockInputEvents);   // 防止点到下面的页面
            canvas.insertChild(node, page.parent === canvas ? page.getSiblingIndex() + 1 : canvas.children.length);

            const comp = node.getComponent(SettingPage)!;
            const footer = node.getComponentInChildren(MainPageFooter);
            if (footer) footer.onBack = () => comp.close();
            this._current = comp;
        } finally {
            this._opening = false;
        }
    }

    close() {
        if (this.node?.isValid) this.node.destroy();
    }

    onLoad() {
        this.feedbackBtn ??= this.findButton('feedback-btn');
        this.announcementBtn ??= this.findButton('announcement-btn');
        this.privacyBtn ??= this.findButton('privacy-btn');
        this.logoutBtn ??= this.findButton('logout-btn');

        this.feedbackBtn?.node.on(Button.EventType.CLICK, this.onClickFeedback, this);
        this.announcementBtn?.node.on(Button.EventType.CLICK, this.onClickAnnouncement, this);
        this.privacyBtn?.node.on(Button.EventType.CLICK, this.onClickPrivacy, this);
        this.logoutBtn?.node.on(Button.EventType.CLICK, this.onClickLogout, this);
    }

    /** TODO: 接入反馈页面 */
    private onClickFeedback() {
        ToastManager.show('功能暂未开放');
    }

    private onClickAnnouncement() {
        NoticeManager.open();
    }

    /** TODO: 接入隐私政策 */
    private onClickPrivacy() {
        ToastManager.show('功能暂未开放');
    }

    /** 二次确认 -> 退出登录 -> 回登录页 */
    private async onClickLogout() {
        if (this._loggingOut) return;
        this._loggingOut = true;
        try {
            const ok = await DialogManager.confirm('确定要退出登录吗？', '退出登录');
            if (!ok || !this.isValid) return;

            // 服务端失败或超时也会清除本地登录态, 所以不论结果都回登录页
            const result = await LoginServiceNet.Logout();
            if (!result.success) console.warn('[SettingPage] 服务端退出失败:', result.msg);

            const switched = await SceneNavigatorManager.goRoot(LOGIN_SCENE);
            if (!switched) ToastManager.show('返回登录页失败，请重试');
        } catch (e) {
            console.error('[SettingPage] 退出登录失败', e);
            ToastManager.show('退出登录失败，请重试');
        } finally {
            this._loggingOut = false;
        }
    }

    private findButton(name: string): Button | null {
        const btn = this.node.getChildByPath(`${OPERATIONS_PATH}/${name}`)?.getComponent(Button) ?? null;
        if (!btn) console.error(`[SettingPage] 没有找到按钮 ${name}`);
        return btn;
    }
}
