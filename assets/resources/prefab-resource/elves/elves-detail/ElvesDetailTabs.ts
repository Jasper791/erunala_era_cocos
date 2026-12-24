import { _decorator, Component, Node, Sprite, SpriteFrame, Label, Color, UITransform, Size } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('DetailTabItem')
export class DetailTabItem {
    @property({ type: Node, tooltip: '按钮节点 (InfoBtn / ArmsBtn / MergeBtn)' })
    btnNode: Node = null!;

    @property({ type: Node, tooltip: '该页签对应的内容面板 (可选)' })
    content: Node = null!;
}

@ccclass('DetailTabs')
export class DetailTabs extends Component {

    @property({ type: [DetailTabItem], tooltip: '页签列表' })
    tabs: DetailTabItem[] = [];

    @property({ type: SpriteFrame, tooltip: '未选中背景贴图 (bg-tab)' })
    normalFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '选中背景贴图 (bg-tab-active)' })
    activeFrame: SpriteFrame = null!;

    @property({ tooltip: '选中文字颜色' })
    activeLabelColor: Color = new Color(255, 255, 255, 255);

    @property({ tooltip: '未选中文字颜色' })
    normalLabelColor: Color = new Color(160, 160, 160, 255);

    @property({ tooltip: '切换贴图时保持按钮尺寸不变' })
    keepSize: boolean = true;

    @property({ tooltip: '默认选中的页签索引' })
    defaultIndex: number = 0;

    /** 切换回调: tabs.onTabChanged = (index) => {} */
    onTabChanged: ((index: number) => void) | null = null;

    private _current = -1;

    get currentIndex(): number {
        return this._current;
    }

    onLoad() {
        this.tabs.forEach((tab, i) => {
            tab.btnNode?.on(Node.EventType.TOUCH_END, () => this.select(i), this);
        });
    }

    start() {
        this.select(this.defaultIndex, true);
    }

    onDestroy() {
        this.tabs.forEach(tab => {
            if (tab.btnNode && tab.btnNode.isValid) {
                tab.btnNode.targetOff(this);
            }
        });
    }

    /** 选中指定页签 */
    select(index: number, force = false) {
        console.log(`[DetailTabs] 点击页签 ${index}，当前 ${this._current}，已监听=${!!this.onTabChanged}`);   // TODO 排查用，定位后删除
        if (index < 0 || index >= this.tabs.length) return;
        if (!force && index === this._current) return;

        this._current = index;
        this.tabs.forEach((tab, i) => this._refresh(tab, i === index));
        this.onTabChanged?.(index);
    }

    private _refresh(tab: DetailTabItem, active: boolean) {
        const node = tab.btnNode;
        if (!node) return;

        // 1. 背景贴图
        const sprite = node.getComponent(Sprite);
        if (sprite) {
            const ui = node.getComponent(UITransform);
            const oldSize = ui ? new Size(ui.contentSize) : null;

            sprite.spriteFrame = active ? this.activeFrame : this.normalFrame;

            if (this.keepSize && ui && oldSize) {
                ui.setContentSize(oldSize);
            }
        }

        // 2. 文字颜色
        const label = node.getChildByName('Label')?.getComponent(Label);
        if (label) {
            label.color = active ? this.activeLabelColor : this.normalLabelColor;
        }

        // 3. 内容面板显隐
        if (tab.content) {
            tab.content.active = active;
        }
    }
}
