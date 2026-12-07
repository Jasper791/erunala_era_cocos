import {
    _decorator, Component, Node, Sprite, Label, LabelOutline, Color, Button,
    Prefab, director, CCInteger, Enum,
} from 'cc';
import { EDITOR } from 'cc/env';
import { SceneNavigatorManager } from '../../../script/common/sceneNavigator/SceneNavigatorManager';
import { PreLoadingManager } from '../pre-loading/PreLoadingManager';
import { PreLoading } from '../pre-loading/PreLoading';
const { ccclass, property, executeInEditMode } = _decorator;

/** 页签切换时使用的导航方式 */
export enum TabNavMode {
    /** 替换当前场景:不入栈(页签切换推荐) */
    Replace = 0,
    /** 回到根场景:清空导航栈,页签相当于一级页面 */
    GoRoot = 1,
    /** 入栈跳转:当前场景入栈,可 back 返回 */
    Push = 2,
}

@ccclass('PageTabItem')
export class PageTabItem {
    @property({ type: Node, tooltip: '页签节点(如 TownBtn)' })
    node: Node = null;

    @property({ tooltip: '点击后跳转的场景名(只填文件名,不带 .scene)' })
    sceneName: string = '';
}

@ccclass('PageTabs')
@executeInEditMode(true)
export class PageTabs extends Component {

    @property({ type: [PageTabItem], tooltip: '页签列表(顺序与索引对应)' })
    tabs: PageTabItem[] = [];

    @property({ type: Enum(TabNavMode), tooltip: '切换场景的导航方式:Replace 不入栈 / GoRoot 清空栈 / Push 入栈' })
    navMode: TabNavMode = TabNavMode.Replace;

    @property({ type: Prefab, tooltip: 'Loading 预制体(根节点挂 PreLoading)。不填则由 PreLoadingManager 从 resources 加载' })
    loadingPrefab: Prefab = null;

    @property({ tooltip: '加载时显示的提示文字' })
    loadingMessage: string = '加载中...';

    @property({ type: Color, tooltip: '选中文字颜色' })
    activeColor: Color = new Color(255, 255, 255, 255);

    @property({ type: Color, tooltip: '未选中文字颜色' })
    normalColor: Color = new Color(60, 60, 60, 255);

    @property({ tooltip: '进入页面后,空闲时在后台预加载其他页签的场景' })
    preloadOthers: boolean = true;

    @property
    private _currentIndex = 0;

    @property({ type: CCInteger, tooltip: '当前页面对应的页签索引(编辑器预览用;运行时会按场景名自动匹配)' })
    get currentIndex(): number { return this._currentIndex; }
    set currentIndex(v: number) {
        this._currentIndex = v;
        this._dirty = true;
    }

    /** 脏标记:为 true 时由 update 统一刷新,刷新后自动复位 */
    private _dirty = true;

    @property({ tooltip: '勾选后在下一帧刷新高亮(刷新完自动取消勾选)' })
    get refresh(): boolean { return this._dirty; }
    set refresh(v: boolean) { this._dirty = v; }

    /** 点击到 Loading 显示完成之间的防重入 */
    private _busy = false;

    onLoad() {
        if (EDITOR) return;

        // 指定了 Loading 预制体就交给 PreLoadingManager
        if (this.loadingPrefab) PreLoadingManager.instance.setPrefab(this.loadingPrefab);

        // 运行时:按当前场景名自动匹配高亮
        const sceneName = director.getScene()?.name;
        const idx = this.tabs.findIndex(t => t.sceneName === sceneName);
        if (idx >= 0) this._currentIndex = idx;
        this._dirty = true;
    }

    onEnable() {
        this._dirty = true;
        if (EDITOR) return;
        this.tabs.forEach(t => t.node?.on(Button.EventType.CLICK, this.onTabClick, this));
    }

    onDisable() {
        if (EDITOR) return;
        this.tabs.forEach(t => t.node?.off(Button.EventType.CLICK, this.onTabClick, this));
    }

    start() {
        if (EDITOR || !this.preloadOthers) return;
        // 延迟一会再后台预加载,避免和当前场景的首屏加载抢资源
        this.scheduleOnce(() => {
            const names = this.tabs
                .filter((_, i) => i !== this._currentIndex)
                .map(t => t.sceneName)
                .filter(n => !!n);
            SceneNavigatorManager.preload(names);
        }, 1);
    }

    update() {
        if (!this._dirty) return;
        this._dirty = false;
        this.refreshView();
    }

    /** 代码里也可以主动调用,下一帧刷新 */
    markDirty() { this._dirty = true; }

    private refreshView() {
        this.tabs.forEach((tab, i) => this.setTabState(tab.node, i === this._currentIndex));
    }

    private setTabState(tabNode: Node, active: boolean) {
        if (!tabNode || !tabNode.isValid) return;

        // 选中底图
        const sprite = tabNode.getComponent(Sprite);
        if (sprite) sprite.enabled = active;

        // 文字颜色 + 描边
        const labelNode = tabNode.getChildByName('Label');
        if (labelNode) {
            const label = labelNode.getComponent(Label);
            if (label) label.color = active ? this.activeColor : this.normalColor;

            const outline = labelNode.getComponent(LabelOutline);
            if (outline) outline.enabled = active;
        }
    }

    /** 根据 navMode 调用 SceneNavigatorManager 对应的导航方法 */
    private navigate(sceneName: string, loading: PreLoading | null): Promise<boolean> {
        const opts = {
            onProgress: (p: number) => loading?.setProgress(p),
            // 预加载完后,等 Loading 进度条走满再切场景
            beforeSwitch: () => loading ? this.waitProgressFull(loading) : Promise.resolve(),
        };

        switch (this.navMode) {
            case TabNavMode.GoRoot: return SceneNavigatorManager.goRoot(sceneName, undefined, opts);
            case TabNavMode.Push:   return SceneNavigatorManager.push(sceneName, undefined, undefined, opts);
            case TabNavMode.Replace:
            default:                return SceneNavigatorManager.replace(sceneName, undefined, opts);
        }
    }

    private async onTabClick(button: Button) {
        if (this._busy || SceneNavigatorManager.isSwitching) return;

        const index = this.tabs.findIndex(t => t.node === button.node);
        if (index < 0 || index === this._currentIndex) return;

        const sceneName = this.tabs[index].sceneName;
        if (!sceneName) {
            console.warn(`[PageTabs] 第 ${index} 个页签未配置场景名`);
            return;
        }

        this._busy = true;
        const manager = PreLoadingManager.instance;
        let loading: PreLoading | null = null;

        try {
            // 已缓存的场景加载很快,不弹 Loading,避免闪一下
            if (!SceneNavigatorManager.isPreloaded(sceneName)) {
                try {
                    loading = await manager.show(this.loadingMessage);
                } catch (e) {
                    console.warn('[PageTabs] Loading 显示失败,将无 Loading 直接跳转', e);
                }
            }

            const ok = await this.navigate(sceneName, loading);
            if (!ok) console.warn(`[PageTabs] 跳转失败: ${sceneName}`);
        } finally {
            this._busy = false;
            // 成功时旧场景节点已销毁,hide 只会清理引用;失败时负责关掉 Loading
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
