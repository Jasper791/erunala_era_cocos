import { _decorator, Button, Component, find, Label } from 'cc';
import type { ElvesCreateData } from '../../../../common/game/elves/ElvesCreateData';
import ArmsContract, { ArmsHostType } from '../../../../script/arms/ArmsContract';
import { armsDataOf, loadArmsData, pickArms, pickWornArms } from '../../../../script/arms/ArmsPicker';
import { ToastManager } from '../../toast/ToastManager';
const { ccclass, property } = _decorator;

/** 没有穿戴装备时的占位 */
const PLACEHOLDER = '--';
/** 连续左右切换时，停下来才查 */
const LOAD_DELAY = 150;

/** 精灵详情「装备」面板：显示已穿戴装备的属性加成。节点全部在编辑器里挂载 */
@ccclass('ElvesEquipment')
export class ElvesEquipment extends Component {
    @property({ type: Label, displayName: '生命值', tooltip: 'Row-1/ExpImg/Value' })
    hpLabel: Label | null = null;

    @property({ type: Label, displayName: '物理防护', tooltip: 'Row-1/AddefImg/Value' })
    defenceLabel: Label | null = null;

    @property({ type: Label, displayName: '物理攻击', tooltip: 'Row-2/AdImg/Value' })
    attackLabel: Label | null = null;

    @property({ type: Label, displayName: '魔法防护', tooltip: 'Row-2/ApdefImg/Value' })
    apdefLabel: Label | null = null;

    @property({ type: Label, displayName: '魔法攻击', tooltip: 'Row-3/ApImg/Value' })
    apLabel: Label | null = null;

    @property({ type: Button, displayName: '卸装按钮', tooltip: 'operate-btns/xiezhuang-btn' })
    unwearBtn: Button | null = null;

    @property({ type: Button, displayName: '穿戴按钮', tooltip: 'operate-btns/chuandai-btn' })
    wearBtn: Button | null = null;

    @property({ type: Button, displayName: '修复按钮', tooltip: 'operate-btns/xiufu-btn' })
    repairBtn: Button | null = null;

    private _elvesId = '';
    /** 当前精灵穿戴的装备编号，从合约读取；null 表示还没查到 */
    private _arms: string[] | null = null;
    /** 切换精灵或重新查询后，旧请求的结果作废 */
    private _token = 0;
    private _busy = false;

    protected onLoad() {
        this.unwearBtn?.node.on(Button.EventType.CLICK, this.onUnwear, this);
        this.wearBtn?.node.on(Button.EventType.CLICK, this.onWear, this);
        this.repairBtn?.node.on(Button.EventType.CLICK, this.onRepair, this);
    }

    protected onEnable() {
        // 切回本页签时穿戴情况可能已变化
        if (this._elvesId) void this.loadArms();
    }

    /** 由 ElvesDetailScene 在切换精灵、详情返回时调用 */
    setElf(data: { raw?: ElvesCreateData }) {
        const id = String(data.raw?.serverId ?? '');
        if (id === this._elvesId) return;
        this._elvesId = id;
        this._arms = null;
        this.refreshTotals();
        void this.loadArms();
    }

    /** 穿了哪些装备从合约读取，属性用服务端的装备数据 */
    private async loadArms() {
        const token = ++this._token;
        const id = this._elvesId;
        if (!id) return;
        await new Promise(resolve => setTimeout(resolve, LOAD_DELAY));
        if (!this.isValid || token !== this._token) return;
        try {
            const arms = await ArmsContract.getHostArms(ArmsHostType.Elves, id);
            await loadArmsData(arms);
            if (!this.isValid || token !== this._token) return;
            this._arms = arms;
            this.refreshTotals();
        } catch (e) {
            console.warn('[ElvesEquipment] 查询穿戴的装备失败', e);
        }
    }

    private refreshTotals() {
        this.setTotal(this.hpLabel, 'hp');
        this.setTotal(this.defenceLabel, 'addef');
        this.setTotal(this.attackLabel, 'ad');
        this.setTotal(this.apdefLabel, 'apdef');
        this.setTotal(this.apLabel, 'ap');
    }

    /** 显示所有已穿戴装备某项属性之和；有装备的数据还没同步时不显示，避免少算 */
    private setTotal(label: Label | null, key: string) {
        if (!label) return;
        const list = (this._arms ?? []).map(armsDataOf);
        const ready = list.length > 0 && list.every(Boolean);
        label.string = ready ? String(list.reduce((sum, e) => sum + (Number(e[key]) || 0), 0)) : PLACEHOLDER;
    }

    private onUnwear() {
        if (!this.checkWorn()) return;
        const arms = this._arms!;
        void this.run(async () => {
            const ids = arms.length === 1 ? arms : await pickWornArms(arms, this.unwearBtn!.node);
            if (!ids.length) return '';
            await ArmsContract.unequip(ids);
            return ids.length > 1 ? `已卸下 ${ids.length} 件` : '已卸下';
        });
    }

    private onWear() {
        const elvesId = this._elvesId;
        if (!elvesId) return;
        void this.run(async () => {
            const armsId = await pickArms('选择装备', '暂无可穿戴的装备');
            if (!armsId) return '';
            const done = await ArmsContract.equip(find('Canvas') ?? this.node, armsId, ArmsHostType.Elves, elvesId);
            return done ? '穿戴成功' : '';
        });
    }

    /** 返回提示文字表示成功，返回空串表示玩家取消 */
    private async run(task: () => Promise<string>) {
        if (this._busy) return;
        this._busy = true;
        try {
            const message = await task();
            if (!message) return;
            ToastManager.show(message);
            if (this.isValid) void this.loadArms();
        } catch (e) {
            ToastManager.show(e instanceof Error ? e.message : String(e));
        } finally {
            this._busy = false;
        }
    }

    private onRepair() {
        if (!this.checkWorn()) return;
        // 合约不允许修复穿戴中的装备
        ToastManager.show('穿戴中的装备不能修复，请先卸下，再到背包的装备详情里修复');
    }

    private checkWorn(): boolean {
        if (this._arms === null) {
            ToastManager.show('穿戴信息还未加载，请稍后重试');
            void this.loadArms();
            return false;
        }
        if (this._arms.length) return true;
        ToastManager.show('当前精灵没有穿戴装备');
        return false;
    }
}
