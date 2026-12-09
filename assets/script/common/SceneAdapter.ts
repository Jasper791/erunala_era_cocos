import {
    _decorator, Component, Node, UITransform, Widget,
    view, screen, sys, ResolutionPolicy, Vec3,
} from 'cc';
const { ccclass, property, menu } = _decorator;

/**
 * 场景适配脚本 (Cocos Creator 3.8.4)
 *
 * 用法:
 *  1. 挂在场景 Canvas 节点上
 *  2. (可选) bgNode 拖入背景节点 -> 自动等比铺满屏幕 (cover)
 *  3. (可选) safeAreaNode 拖入 UI 根节点 -> 自动避开刘海/圆角/底部横条
 *
 * 适配策略:
 *  屏幕比设计分辨率"更宽"  -> 适配高度 (FIXED_HEIGHT), 左右多出内容
 *  屏幕比设计分辨率"更窄"  -> 适配宽度 (FIXED_WIDTH),  上下多出内容
 *  => 设计内容始终完整显示, 不会被裁掉
 */
@ccclass('SceneAdapter')
@menu('自定义/SceneAdapter')
export class SceneAdapter extends Component {

    @property({ tooltip: '设计分辨率 - 宽' })
    // designWidth = 1280;
     designWidth = 1080;

    @property({ tooltip: '设计分辨率 - 高 (竖屏游戏请填 宽<高, 如 720 x 1280)' })
    // designHeight = 720;
     designHeight = 1920;

    @property({ type: Node, tooltip: '背景节点: 等比缩放铺满整个可见区域, 可不填' })
    bgNode: Node | null = null;

    @property({ type: Node, tooltip: '安全区节点: 自动缩进到安全区内, 可不填' })
    safeAreaNode: Node | null = null;

    onLoad() {
        this.adapt();
        // 窗口/画布尺寸变化 (旋转屏幕、浏览器缩放、分屏等)
        view.on('canvas-resize', this.adapt, this);
    }

    onDestroy() {
        view.off('canvas-resize', this.adapt, this);
    }

    private adapt() {
        const winSize = screen.windowSize;           // 物理像素
        if (winSize.width <= 0 || winSize.height <= 0) return;

        const screenRatio = winSize.width / winSize.height;
        const designRatio = this.designWidth / this.designHeight;

        const policy = screenRatio > designRatio
            ? ResolutionPolicy.FIXED_HEIGHT
            : ResolutionPolicy.FIXED_WIDTH;

        view.setDesignResolutionSize(this.designWidth, this.designHeight, policy);

        this.fitBackground();
        this.fitSafeArea();
    }

    /** 背景等比放大, 覆盖整个可见区域 */
    private fitBackground() {
        if (!this.bgNode) return;
        const ui = this.bgNode.getComponent(UITransform);
        if (!ui || ui.width <= 0 || ui.height <= 0) return;

        const visible = view.getVisibleSize();
        const scale = Math.max(visible.width / ui.width, visible.height / ui.height);
        this.bgNode.setScale(scale, scale, 1);
        this.bgNode.setPosition(Vec3.ZERO);
    }

    /** 让 safeAreaNode 的大小/位置贴合设备安全区 */
    private fitSafeArea() {
        if (!this.safeAreaNode) return;
        const ui = this.safeAreaNode.getComponent(UITransform);
        if (!ui) return;

        const visible = view.getVisibleSize();
        const safe = sys.getSafeAreaRect();          // 设计坐标系下, 原点在左下角

        ui.setAnchorPoint(0.5, 0.5);
        ui.setContentSize(safe.width, safe.height);
        this.safeAreaNode.setPosition(
            safe.x + safe.width / 2 - visible.width / 2,
            safe.y + safe.height / 2 - visible.height / 2,
            0,
        );

        // 刷新子节点的 Widget 对齐
        this.safeAreaNode.getComponentsInChildren(Widget).forEach(w => w.updateAlignment());
    }
}
