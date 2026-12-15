# ListPopup 使用说明

ListPopup 是一个通用的列表弹窗：提供一个 item 预制体和一组数据，它负责创建列表、加载更多、空提示和关闭。

相关文件（放在同一目录 `list-pupop`）：

| 文件 | 作用 |
|---|---|
| `ListPopup.ts` | 弹窗本体（列表、加载更多、空提示、底部插槽） |
| `BaseListItem.ts` | item 基类，所有列表 item 继承它 |
| `ConfirmFooter.ts` | 通用「取消 / 确认」底部组件 |
| `ListConfirm.ts` | `showListConfirm()`：带确认 / 取消的列表弹窗，返回 Promise |

---

## 一、编辑器准备

### 1. ListPopup 预制体

| 属性 | 作用 | 必填 |
|---|---|---|
| `titleLabel` | 标题文字 | 是 |
| `scrollView` | 列表 ScrollView | 是 |
| `itemPrefab` | item 预制体，根节点必须挂**继承 BaseListItem 的脚本** | 是 |
| `mask` | 遮罩，点击关闭 | 否 |
| `btnClose` | 关闭按钮 | 否 |
| `emptyTip` | 空列表提示，**不要放在 content 里面** | 否 |
| `footerRoot` | 底部容器（传 `footer` 时用），一般拖 Footer 节点 | 否 |

### 2. item 脚本

继承 `BaseListItem<T>`，实现 `updateContent(data)`：

```ts
@ccclass('MyItem')
export class MyItem extends BaseListItem<MyData> {
    @property(Label) nameLabel: Label = null!;

    updateContent(data: MyData) {
        this.nameLabel.string = data.title;
    }
}
```

> 注意：不要在子类里定义名为 `_data` 的成员，基类已有，会冲突。

### 3. 底部预制体（仅「取消 / 确认」场景需要）

根节点挂 `ConfirmFooter`，里面放提示文字、取消按钮、确认按钮，并拖好：

| 属性 | 说明 |
|---|---|
| `hintLabel` | 提示文字（可选） |
| `confirmBtn` | 确认按钮 |
| `cancelBtn` | 取消按钮 |
| `confirmLabel` / `cancelLabel` | 按钮上的文字（可选，用于动态改文案） |

---

## 二、用法示例

### 1. 普通列表弹窗

```ts
const node = instantiate(this.listPopupPrefab);
this.node.addChild(node);                  // 建议挂到 Canvas
const popup = node.getComponent(ListPopup)!;

popup.show<MyData>({
    title: '我的列表',
    items: [{ id: 1, title: 'A' }, { id: 2, title: 'B' }],
    emptyText: '暂无数据',
    onClose: () => console.log('弹窗关闭'),
});
```

### 2. 点击 item

```ts
popup.show<MyData>({
    title: '选择',
    items,
    onItemClick: (data, node, popup, index) => {
        console.log('点了', data.id);
        popup.close();
    },
});
```

item 内部需要调用 `emitClick` 才会触发这个回调。

### 3. 滚动到底部加载更多

```ts
let page = 1;
popup.show<MyData>({
    title: '好友列表',
    items: await fetchPage(page),
    onLoadMore: async () => {
        page++;
        return await fetchPage(page);   // 返回空数组表示没有更多了
    },
});
```

内容不足一屏时，会自动补一次加载。

### 4. 取消 / 确认弹窗

```ts
const ok = await showListConfirm<MyData>({
    popupPrefab: this.listPopupPrefab,
    parent: this.node,
    itemPrefab: this.myItemPrefab,       // 覆盖 ListPopup 里的 itemPrefab（可选）
    footerPrefab: this.footerPrefab,     // 根节点挂 ConfirmFooter（可选）
    title: '确认挖矿',
    items,
    emptyText: '未选择任何精灵/装备',
    hint: '提示: 挖矿期间不可再次选取',
    confirmText: '确认挖矿',
    cancelText: '取消',
});
if (!ok) return;      // 取消 / 点遮罩 / 点关闭 => false
// 确认后的逻辑
```

返回值：点确认为 `true`；点取消、点遮罩、点关闭按钮为 `false`。

### 5. 自定义底部

```ts
const footer = instantiate(this.myFooterPrefab);
popup.show({
    title: '好友申请',
    items,
    footer,        // 会替换 footerRoot 下原有的子节点
});
```

不传 `footer` 时，保持 ListPopup 预制体里原来的 Footer 不变。

---

## 三、`show()` 选项

| 选项 | 类型 | 说明 |
|---|---|---|
| `title` | `string` | 标题 |
| `items` | `T[]` | 首屏数据 |
| `emptyText` | `string?` | 空列表提示文案，不传用 EmptyTip 上的默认值 |
| `onItemClick` | `(data, node, popup, index) => void` | 点击 item 回调 |
| `onLoadMore` | `() => Promise<T[]> \| T[]` | 滚动到底部加载更多；返回空数组表示没有更多 |
| `footer` | `Node?` | 底部内容，放进 `footerRoot` |
| `onClose` | `() => void` | 关闭回调（点遮罩、关闭按钮、调用 `close()` 都会触发） |
| `prefabPath` / `bundleName` | `string?` | 仅 ListPopupManager 使用 |

---

## 四、其他方法

```ts
popup.getItems();                        // 所有 item
popup.getItem<MyItem>(id)?.refresh();    // 按 data.id 获取 item
popup.findItem<MyItem>(i => i.xxx);      // 按条件获取 item
popup.appendItems([...]);                // 追加数据
popup.clear();                           // 清空列表
popup.close();                           // 关闭（会销毁节点）
```

---

## 五、注意事项

1. **`close()` 会销毁节点。** 每次打开都要重新实例化预制体，不要复用场景里的同一个节点。
2. **item 预制体的根节点必须挂继承 BaseListItem 的脚本。** 否则控制台报「item 预制体根节点没有挂继承 BaseListItem 的脚本」，列表为空。
3. **`itemPrefab` 没设置会在 `show()` 里抛异常。** `showListConfirm` 已经做了 try/catch 并打印提示。
4. **`onLoad` 会清掉 content 里编辑器摆的示例 item。** 在编辑器里放示例做预览是安全的。
5. **`emptyTip` 在「没有 item、没有更多数据、也不在加载」时才显示。** 别放在 content 里，否则会被清掉。
6. **`footer` 只在传入时才替换 `footerRoot` 的子节点。** 没设置 `footerRoot` 却传了 `footer`，会打印错误。
7. **ListPopup 销毁时可能报 `reading 'off'`。** 原因是 `onDestroy` 里对已失效的 `mask`、`btnClose` 调用了 `off`。`showListConfirm` 里已通过置空这两个属性规避；直接用 `show()` 时如遇到同样报错，可在 `show()` 之前自行设置 `popup.mask = null!` 和 `popup.btnClose = null!`（监听已在 `onLoad` 注册，会随节点销毁）。

---

## 六、挖矿页示例（MiningView）

```ts
// MiningView 里的属性
@property(Prefab) minePopupPrefab: Prefab = null!;   // ListPopup 预制体
@property(Prefab) mineItemPrefab: Prefab = null!;    // MineConfrimItem 预制体
@property(Prefab) mineFooterPrefab: Prefab = null!;  // ConfirmFooter 预制体
@property(Node)   popupRoot: Node = null!;           // Canvas

// 点击「挖矿」
const pets = this._allPets.filter(p => this._selectedIds.has(p.id));
const ok = await this.showMineConfirmPopup(pets);
if (!ok) return;
// 执行挖矿逻辑
```



```ts

纵向列表(默认,不用改)
ts
await ListPopupManager.show<ChallengeRecordData>({
    itemPrefabPath: 'prefab-resource/chanllenge/spriteChallegeComponents/RecordItem',
    title: '对战记录',
    items: records,
});
网格列表
ts
await ListPopupManager.show<ShopItemData>({
    itemPrefabPath: 'prefab-resource/shop/ShopItem',
    title: '商店',
    items: list,
    layout: 'grid',     // 开启网格
    gridColumns: 3,     // 列数,默认 2
    gridGap: 20,        // 间距,默认 20
});

只想要 2 列、间距 20 的话,写一个 layout: 'grid' 就够了:

ts
await ListPopupManager.show({
    itemPrefabPath: '...',
    title: '商店',
    items: list,
    layout: 'grid',
});
配合加载更多和点击
ts
await ListPopupManager.show<ShopItemData>({
    itemPrefabPath: 'prefab-resource/shop/ShopItem',
    title: '商店',
    items: firstPage,
    layout: 'grid',
    gridColumns: 3,
    onLoadMore: async () => await fetchNextPage(),   // 返回 [] 表示没有更多
    onItemClick: (data, node, popup, index) => {
        console.log('点击了', data);
    },
    onClose: () => console.log('弹窗关闭'),
});
关闭
ts
ListPopupManager.close();
