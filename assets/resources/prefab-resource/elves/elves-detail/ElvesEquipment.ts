import { _decorator, Button, Component, Label } from 'cc';
import type { ElvesCreateData } from '../../../../common/game/elves/ElvesCreateData';
import type { EquipmentCreateData } from '../../../../common/game/equipment/EquipmentCreateData';
import { ToastManager } from '../../toast/ToastManager';
const { ccclass, property } = _decorator;

/** 没有穿戴装备时的占位 */
const PLACEHOLDER = '--';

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

    private _equipments: EquipmentCreateData[] = [];

    protected onLoad() {
        this.unwearBtn?.node.on(Button.EventType.CLICK, this.onUnwear, this);
        this.wearBtn?.node.on(Button.EventType.CLICK, this.onWear, this);
        this.repairBtn?.node.on(Button.EventType.CLICK, this.onRepair, this);
    }

    /** 由 ElvesDetailScene 在切换精灵、详情返回时调用 */
    setElf(data: { raw?: ElvesCreateData }) {
        // TODO【缺接口】服务端还没返回精灵穿了哪些装备，目前都是空的；接口有了填到 raw.equipments 即可
        this._equipments = data.raw?.equipments ?? [];
        this.setTotal(this.hpLabel, 'hp');
        this.setTotal(this.defenceLabel, 'defence');
        this.setTotal(this.attackLabel, 'attack');
        this.setTotal(this.apdefLabel, 'apdef');
        this.setTotal(this.apLabel, 'ap');
    }

    /** 显示所有已穿戴装备某项属性之和 */
    private setTotal(label: Label | null, key: string) {
        if (!label) return;
        const total = this._equipments.reduce((sum, e) => sum + (Number((e.extra as any)?.[key]) || 0), 0);
        label.string = this._equipments.length ? String(total) : PLACEHOLDER;
    }

    private onUnwear() {
        if (!this.checkWorn()) return;
        // TODO【缺接口】提交卸装
        ToastManager.show('装备卸下暂未开放');
    }

    private onWear() {
        // TODO【缺接口】选择装备后提交穿戴
        ToastManager.show('装备穿戴暂未开放');
    }

    private onRepair() {
        if (!this.checkWorn()) return;
        // TODO【缺接口】提交修复
        ToastManager.show('装备修复暂未开放');
    }

    private checkWorn(): boolean {
        if (this._equipments.length) return true;
        ToastManager.show('当前精灵没有穿戴装备');
        return false;
    }
}
