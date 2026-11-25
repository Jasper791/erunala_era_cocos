import { _decorator, Component, Node } from 'cc';
const { ccclass } = _decorator;

/** item 点击回调 */
export type ItemClickHandler<T = any> = (data: T, node: Node, index: number) => void;

/**
 * 所有列表 item 预制体的公共基类
 *
 * ============================== 使用说明 ==============================
 * 1. 新建 item 脚本时继承它,并实现 updateContent:
 *
 *      @ccclass('MyItem')
 *      export class MyItem extends BaseListItem<MyData> {
 *          @property(Label) nameLabel: Label = null!;
 *
 *          updateContent(data: MyData, index: number) {
 *              this.nameLabel.string = data.name;
 *          }
 *
 *          // 按钮的 ClickEvents 指向它,或在代码里调用
 *          onClickBtn() { this.emitClick(); }
 *      }
 *
 * 2. 把该 item 做成预制体,拖到 ListPopup 的 itemPrefab 上即可,
 *    ListPopup 会统一调用 init() -> updateContent()
 *
 * 3. 数据变化后刷新:
 *      item.refresh();            // 用当前数据重新渲染
 *      item.refresh(newData);     // 替换数据并重新渲染
 *
 * 4. 可选生命周期:onRecycle(),item 被移除前调用,可用来清理定时器等
 * ======================================================================
 */
@ccclass('BaseListItem')
export abstract class BaseListItem<T = any> extends Component {
    protected _data: T = null!;
    protected _index = -1;
    private _onClick: ItemClickHandler<T> | null = null;

    get data(): T { return this._data; }
    get index(): number { return this._index; }

    /** 由 ListPopup 调用,子类一般不需要重写 */
    init(data: T, index: number, onClick?: ItemClickHandler<T>) {
        this._data = data;
        this._index = index;
        this._onClick = onClick ?? null;
        this.updateContent(data, index);
    }

    /** 子类必须实现:根据数据渲染界面 */
    abstract updateContent(data: T, index: number): void;

    /** 重新渲染;传入新数据则替换 */
    refresh(data?: T) {
        if (data !== undefined) this._data = data;
        this.updateContent(this._data, this._index);
    }

    /** 触发点击回调(最终会走到 ListPopup 的 onItemClick) */
    protected emitClick() {
        this._onClick?.(this._data, this.node, this._index);
    }

    /** 可选:item 被移除前调用 */
    onRecycle() {}
}
