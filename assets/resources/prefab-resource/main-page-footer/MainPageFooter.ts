import { _decorator, Component, Node, Button, Prefab, input, Input, EventKeyboard, KeyCode } from 'cc';
import { EDITOR } from 'cc/env';
import { SceneNavigatorManager } from '../../../script/common/sceneNavigator/SceneNavigatorManager';
import { PreLoadingManager } from '../pre-loading/PreLoadingManager';
import { PreLoading } from '../pre-loading/PreLoading';
const { ccclass, property } = _decorator;

/**
 * 底部栏(Footer)
 * - 返回按钮:调用 SceneNavigatorManager.back(),导航栈为空时可回退到指定的兜底场景
 * - 复用 PreLoading 显示加载进度,逻辑与 PageTabs 一致
 * - 可选:监听安卓物理返回键
 */
@ccclass('MainPageFooter')
export class MainPageFooter extends Component {

    @property({ type: Node, tooltip: '返回按钮节点(需带 Button 组件)' })
    backBtn: Node = null;

    @property({ tooltip: '导航栈为空时跳转的兜底场景名(留空则不处理)。例如主页场景' })
    fallbackScene: string = 'Home';

    @property({ tooltip: '导航栈为空且没有兜底场景时,隐藏返回按钮' })
    hideWhenCannotBack: boolean = false;

    @property({ tooltip: '监听安卓物理返回键,等同点击返回按钮' })
    listenMobileBack: boolean = true;

    @property({ type: Prefab, tooltip: 'Loading 预制体(根节点挂 PreLoading)。不填则由 PreLoadingManager 自行处理' })
    loadingPrefab: Prefab = null;

    @property({ tooltip: '加载时显示的提示文字' })
    loadingMessage: string = '加载中...';

    /** 自定义返回行为(页面以预制体形式叠在场景上时用来关闭自己), 设置后不再切换场景 */
    onBack: (() => void) | null = null;

    /** 点击到跳转结束之间的防重入 */
    private _busy = false;

    onLoad() {
        if (EDITOR) return;
        if (this.loadingPrefab) PreLoadingManager.instance.setPrefab(this.loadingPrefab);
    }

    onEnable() {
        if (EDITOR) return;
        this.backBtn?.on(Button.EventType.CLICK, this.onBackClick, this);
        if (this.listenMobileBack) input.on(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    onDisable() {
        if (EDITOR) return;
        this.backBtn?.off(Button.EventType.CLICK, this.onBackClick, this);
        input?.off(Input.EventType.KEY_UP, this.onKeyUp, this);
    }

    start() {
        if (EDITOR) return;
        this.refreshBackBtn();
    }

    /** 根据导航栈状态刷新返回按钮显隐 */
    refreshBackBtn() {
        if (!this.backBtn || !this.hideWhenCannotBack) return;
        this.backBtn.active = SceneNavigatorManager.canBack || !!this.fallbackScene;
    }

    private onKeyUp(e: EventKeyboard) {
        if (e.keyCode === KeyCode.MOBILE_BACK || e.keyCode === KeyCode.ESCAPE) {
            this.onBackClick();
        }
    }

    private async onBackClick() {
        if (this._busy || SceneNavigatorManager.isSwitching) return;
        if (this.onBack) {
            this.onBack();
            return;
        }

        // 决定目标场景(用于判断是否已缓存、是否需要显示 Loading)
        const canBack = SceneNavigatorManager.canBack;
        if (!canBack && !this.fallbackScene) {
            console.warn('[Footer] 没有上一页,且未配置兜底场景');
            return;
        }

        this._busy = true;
        const manager = PreLoadingManager.instance;
        let loading: PreLoading | null = null;

        try {
            // 目标场景已缓存时加载很快,不弹 Loading,避免闪一下
            const needLoading = canBack ? true : !SceneNavigatorManager.isPreloaded(this.fallbackScene);
            if (needLoading) {
                try {
                    loading = await manager.show(this.loadingMessage);
                } catch (e) {
                    console.warn('[Footer] Loading 显示失败,将无 Loading 直接跳转', e);
                }
            }

            const opts = {
                onProgress: (p: number) => loading?.setProgress(p),
                beforeSwitch: () => loading ? this.waitProgressFull(loading) : Promise.resolve(),
            };

            const ok = canBack
                ? await SceneNavigatorManager.back(opts)
                : await SceneNavigatorManager.goRoot(this.fallbackScene, undefined, opts);

            if (!ok) console.warn('[Footer] 返回失败');
        } finally {
            this._busy = false;
            if (loading) await manager.hide();
        }
    }

    /** 等进度条走满;带超时兜底,防止 Loading 预制体没配进度条导致卡死 */
    private waitProgressFull(loading: PreLoading): Promise<void> {
        return new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 1500);
            loading.complete(() => {
                clearTimeout(timer);
                resolve();
            });
        });
    }
}
