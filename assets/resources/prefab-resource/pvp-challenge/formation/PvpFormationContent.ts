import { _decorator, Button, Component, Node } from 'cc';
import { LoadingManager } from '../../loading/LoadingManager';
import { DialogManager } from '../../popup-summary/confirm-dialog/DialogManager';
import { ToastManager } from '../../toast/ToastManager';
import { checkBindings } from '../../wallet/WalletUtil';
import { MyFormationItem } from './MyFormationItem';
import type { MyFormationItemData } from './MyFormationItem';

const { ccclass, property } = _decorator;

/**
 * 我的防守布阵页，挂在 pvp-formation-content 预制体根节点，节点都在编辑器里拖。
 * 有布阵时显示卡片，卡片下面（最后）是说明文字；没有时显示空提示和「新建防守布阵并发布」。
 *
 *   const page = node.getComponent(PvpFormationContent)!;
 *   page.loader = () => 查接口();                     // 没有布阵时返回 null
 *   page.onAdd = () => this.openAddFormation();
 *   page.onEditFee = data => this.editFee(data);
 *   page.onDelete = data => 调删除接口(data.id);      // 已经二次确认过；成功后自动刷新，失败抛错会提示
 *   await page.reload();                              // 新建、调整报名费成功后也调它刷新
 */
@ccclass('PvpFormationContent')
export class PvpFormationContent extends Component {

    @property({ type: MyFormationItem, tooltip: '布阵卡片，拖 my-formation-item' })
    formationItem: MyFormationItem | null = null;

    @property({ type: Node, tooltip: '可选：有布阵时显示的外层节点。卡片和下面的说明文字放在同一个节点里时拖它，不拖只控制卡片' })
    formationWrap: Node | null = null;

    @property({ type: Node, tooltip: '有布阵时显示在卡片下面的说明文字，拖 content/tips-richtext' })
    tipsNode: Node | null = null;

    @property({ type: Node, tooltip: '没有布阵时显示，拖 empty' })
    emptyNode: Node | null = null;

    @property({ type: Button, tooltip: '新建防守布阵，拖 empty/Node/add-formation-btn' })
    addBtn: Button | null = null;

    /** 数据来源，由打开页面的地方设置；没有布阵时返回 null */
    loader: (() => Promise<MyFormationItemData | null>) | null = null;
    /** 点击「新建防守布阵并发布」 */
    onAdd: (() => void) | null = null;
    /** 点击「调整报名费」 */
    onEditFee: ((data: MyFormationItemData) => void) | null = null;
    /** 确认删除后调用，等它完成再刷新 */
    onDelete: ((data: MyFormationItemData) => void | Promise<void>) | null = null;

    private _loaded = false;
    private _deleting = false;
    /** 重复刷新时，之前还没返回的请求作废 */
    private _token = 0;

    protected onLoad() {
        checkBindings('PvpFormationContent', {
            formationItem: this.formationItem, tipsNode: this.tipsNode, emptyNode: this.emptyNode, addBtn: this.addBtn,
        });
        this.addBtn?.node.on(Button.EventType.CLICK, () => this.onAdd?.(), this);
        if (this.formationItem) {
            this.formationItem.onEditFee = data => this.onEditFee?.(data);
            this.formationItem.onDelete = data => void this.confirmDelete(data);
        }
        this.placeTips();
        // 数据回来前两种状态都不显示，避免闪一下
        if (!this._loaded) this.show(false, false);
    }

    /** 重新加载；失败时保留原来的显示 */
    async reload(): Promise<void> {
        if (!this.loader) {
            console.error('[PvpFormationContent] 请先设置 loader');
            return;
        }
        const token = ++this._token;
        try {
            const data = await LoadingManager.run(() => this.loader!(), '加载中');
            if (!this.isValid || token !== this._token) return;
            this.setData(data);
        } catch (e) {
            console.error('[PvpFormationContent] 加载失败', e);
            if (this.isValid && token === this._token) ToastManager.show(`加载失败：${messageOf(e)}`);
        }
    }

    /** 直接填数据；null 表示没有布阵 */
    setData(data: MyFormationItemData | null) {
        this._loaded = true;
        if (data) this.formationItem?.setData(data);
        this.show(!!data, !data);
    }

    /** 卡片和说明文字放进同一个列表，说明文字排最后，位置由列表的 Layout 排 */
    private placeTips() {
        const list = this.tipsNode?.parent;
        if (!this.tipsNode || !list) return;
        const card = this.formationItem?.node;
        if (card && card.parent !== list) card.setParent(list, false);
        this.tipsNode.setSiblingIndex(list.children.length - 1);
    }

    private show(formation: boolean, empty: boolean) {
        if (this.formationItem) this.formationItem.node.active = formation;
        if (this.formationWrap) this.formationWrap.active = formation;
        // 空状态里自带一份同样的说明，这里只在有布阵时显示
        if (this.tipsNode) this.tipsNode.active = formation;
        if (this.emptyNode) this.emptyNode.active = empty;
    }

    private async confirmDelete(data: MyFormationItemData) {
        if (this._deleting || !this.onDelete) return;
        this._deleting = true;
        try {
            const ok = await DialogManager.confirm('确定要删除这套防守布阵吗？', '删除阵容');
            if (!ok || !this.isValid) return;
            await LoadingManager.run(async () => this.onDelete!(data), '删除中');
            if (!this.isValid) return;
            ToastManager.show('已删除');
            await this.reload();
        } catch (e) {
            console.error('[PvpFormationContent] 删除失败', e);
            ToastManager.show(`删除失败：${messageOf(e)}`);
        } finally {
            this._deleting = false;
        }
    }
}

function messageOf(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}
