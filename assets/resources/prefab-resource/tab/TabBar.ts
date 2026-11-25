import { _decorator, Component, EventHandler } from 'cc';
import { TabItem } from './TabItem';
const { ccclass, property } = _decorator;

@ccclass('TabBar')
export class TabBar extends Component {
    @property({ type: [TabItem], tooltip: '按顺序拖入所有页签' })
    items: TabItem[] = [];

    @property({ tooltip: '默认选中的下标' })
    defaultIndex = 0;

    @property({ type: [EventHandler], tooltip: '切换时回调：参数为下标(字符串)' })
    changeEvents: EventHandler[] = [];

    /** 代码监听：tabBar.onChange = (index, item) => {...} */
    onChange: ((index: number, item: TabItem) => void) | null = null;

    private _index = -1;

    get selectedIndex() { return this._index; }

    onLoad() {
        // 把点击回调交给每个 TabItem，TabBar 不再直接监听节点事件
        this.items.forEach((item, i) => {
            item.onClick = () => this.select(i);
        });
    }

    start() {
        this.select(this.defaultIndex, false);
    }

    onDestroy() {
        this.items.forEach(item => (item.onClick = null));
    }

    select(index: number, emit = true) {
        if (index < 0 || index >= this.items.length) return;
        if (index === this._index) return;

        this._index = index;
        this.items.forEach((item, i) => item.setSelected(i === index));

        if (emit) {
            this.onChange?.(index, this.items[index]);
            EventHandler.emitEvents(this.changeEvents, index.toString());
        }
    }
}