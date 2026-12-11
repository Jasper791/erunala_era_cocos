import { _decorator, Node, Label, Button } from 'cc';
import { BaseSceneUiComponent } from '../common/BaseSceneUiComponent';
import SkillRuntimeData, { SkillRuntime } from '../../common/game/skill/SkillRuntimeData';
import ChainBizManager, { ChainBizEventBus, ChainBizEventName } from '../../serviceNet/chain/ChainBizManager';
import LogUtils from '../../common/util/LogUtils';
import { util } from '../../common/util/Util';
import { PreLoadingManager } from '../../resources/prefab-resource/pre-loading/PreLoadingManager';
const { ccclass, property } = _decorator;

export type SkillKind = "hero" | "elves";

@ccclass('SkillUiComponent')
export class SkillUiComponent extends BaseSceneUiComponent {

    @property(Label) lblNftLv: Label = null!;
    @property(Label) lblNftName: Label = null!;
    @property(Label) lblNoSkill: Label = null!;

    @property(Node) skillSlot0: Node = null!;
    @property(Node) skillSlot1: Node = null!;
    @property(Node) skillSlot2: Node = null!;

    private kind: SkillKind = "elves";
    private nftId: string = "";
    private nftLv: number = 0;
    private skills: SkillRuntime[] = [];
    private scanning: Set<string> = new Set();

    protected async start() {
        const loading = PreLoadingManager.instance;
        await loading.show('加载中...');
        loading.setProgress(0.5);
        await this.rerender();
        loading.setProgress(1);
        await new Promise(res => setTimeout(res, 300));
        await loading.hide();
        this.registerChainEvents();
    }

    protected async onDestroy() {
        ChainBizEventBus.off(ChainBizEventName.Scanned, this.onScanned, this);
        ChainBizEventBus.off(ChainBizEventName.Failed, this.onFailed, this);
    }

    public setContext(kind: SkillKind, nftId: string | number, nftLv: number, nftName?: string) {
        this.kind = kind;
        this.nftId = String(nftId);
        this.nftLv = nftLv;
        if (this.lblNftLv) this.lblNftLv.string = `Lv.${nftLv}`;
        if (this.lblNftName && nftName) this.lblNftName.string = nftName;
    }

    protected async rerender() {
        try {
            await this.loadSkills();
            this.render();
        } catch (e) {
            LogUtils.error('[SkillUiComponent] rerender failed:', e);
        }
    }

    private async loadSkills() {
        this.skills = this.kind === "hero"
            ? await SkillRuntimeData.fetchHeroSkills(this.nftId)
            : await SkillRuntimeData.fetchElvesSkills(this.nftId);

        if (this.kind === "hero") {
            const lv = SkillRuntimeData.getHeroNftLv(this.nftId);
            if (lv != null) this.nftLv = lv;
        } else {
            const lv = SkillRuntimeData.getElvesNftLv(this.nftId);
            if (lv != null) this.nftLv = lv;
        }
    }

    private render() {
        if (this.lblNftLv) this.lblNftLv.string = `Lv.${this.nftLv}`;

        const slots = [this.skillSlot0, this.skillSlot1, this.skillSlot2];
        const maxSlots = this.kind === "elves" ? 2 : 3;

        for (let i = 0; i < maxSlots; i++) {
            const slot = slots[i];
            if (!slot) continue;
            slot.active = i < this.skills.length;

            if (i < this.skills.length) {
                this.renderSlot(slot, this.skills[i], i);
            }
        }

        if (this.lblNoSkill) {
            this.lblNoSkill.node.active = this.skills.length === 0;
            if (this.skills.length === 0) {
                this.lblNoSkill.string = "暂无绑定技能（扫链未入库）";
            }
        }
    }

    private renderSlot(slot: Node, skill: SkillRuntime, slotIdx: number) {
        const labels = this.findLabelsIn(slot);
        if (labels.name) labels.name.string = skill.skillName ?? `技能${slotIdx + 1}`;
        if (labels.lv) labels.lv.string = `Lv.${skill.lv}`;
        if (labels.effective) {
            const nextValue = this.computeNextEffectiveValue(skill);
            const isMax = skill.lv >= 3;
            if (isMax) {
                labels.effective.string = `最大值 ${skill.effectiveValue}%`;
            } else {
                labels.effective.string = `${skill.effectiveValue}% → ${nextValue}%`;
            }
        }

        const rule = skill.upgradeRule;
        if (rule && labels.cost) {
            const parts: string[] = [];
            if (rule.needExp) parts.push(`经验${rule.needExp}`);
            if (rule.needMaterialCnt && rule.needMaterialId) parts.push(`道具×${rule.needMaterialCnt}`);
            const costStr = parts.length > 0 ? parts.join(' + ') : '免费';
            labels.cost.string = isMax || !skill.canUpgrade ? '' : `消耗: ${costStr}`;
        }

        if (labels.status) {
            if (skill.lv >= 3) {
                labels.status.string = "已满级";
            } else if (skill.canUpgrade) {
                labels.status.string = "可修炼";
            } else if (skill.lockReason) {
                labels.status.string = skill.lockReason;
            } else {
                labels.status.string = "未解锁";
            }
        }

        const btn = slot.getComponentInChildren(Button);
        if (btn) {
            btn.node.active = skill.lv < 3;
            btn.interactable = !!skill.canUpgrade && !this.scanning.has(skill.skillId.toString());
            btn.node.off(Button.EventType.CLICK);
            btn.node.on(Button.EventType.CLICK, () => this.onUpgradeClick(slotIdx));
        }
    }

    private findLabelsIn(node: Node): { name?: Label; lv?: Label; effective?: Label; cost?: Label; status?: Label } {
        const result: any = {};
        node.children.forEach(child => {
            const lbl = child.getComponent(Label);
            if (!lbl) return;
            const name = child.name.toLowerCase();
            if (name.includes('name')) result.name = lbl;
            else if (name.includes('lv') || name.includes('level')) result.lv = lbl;
            else if (name.includes('effective')) result.effective = lbl;
            else if (name.includes('cost')) result.cost = lbl;
            else if (name.includes('status')) result.status = lbl;
        });
        return result;
    }

    private computeNextEffectiveValue(skill: SkillRuntime): number {
        const nextLv = skill.lv + 1;
        const multiplier = 1000 + (nextLv - 1) * 500;
        return Math.round(skill.baseValue * multiplier / 1000);
    }

    private async onUpgradeClick(slotIdx: number) {
        if (slotIdx >= this.skills.length) return;
        const skill = this.skills[slotIdx];
        if (!skill.canUpgrade) {
            LogUtils.warn(`[SkillUi] skill ${skill.skillId} cannot upgrade: ${skill.lockReason}`);
            return;
        }

        const contractKey = this.kind === "hero" ? "SkillService" : "SkillService";
        const method = this.kind === "hero" ? "upgradeHeroSkill" : "upgradeElvesSkill";

        const scanKey = `${this.nftId}_${skill.skillId}`;
        this.scanning.add(scanKey);
        this.render();

        try {
            await ChainBizManager.instance.send(
                contractKey,
                method,
                [Number(this.nftId), Number(skill.skillId)],
                { businessTag: 'skill_upgrade', gas: 500000 }
            );
            LogUtils.log(`[SkillUi] sent ${method} nft=${this.nftId} skill=${skill.skillId}`);
        } catch (e: any) {
            LogUtils.error(`[SkillUi] ${method} failed:`, e?.message);
            this.scanning.delete(scanKey);
            this.render();
        }
    }

    private registerChainEvents() {
        ChainBizEventBus.on(ChainBizEventName.Scanned, this.onScanned, this);
        ChainBizEventBus.on(ChainBizEventName.Failed, this.onFailed, this);
    }

    private onScanned = (e: any) => {
        const detail = e.detail;
        if (!detail || !detail.success) return;
        const scanKey = `${this.nftId}_`;
        const match = Array.from(this.scanning).find(k => k.startsWith(scanKey));
        if (match) {
            this.scanning.delete(match);
            SkillRuntimeData.clearAll();
            this.rerender();
        }
    };

    private onFailed = (e: any) => {
        const detail = e.detail;
        const scanKey = `${this.nftId}_`;
        const match = Array.from(this.scanning).find(k => k.startsWith(scanKey));
        if (match) {
            this.scanning.delete(match);
            this.render();
            LogUtils.warn(`[SkillUi] scan failed: ${detail?.message ?? detail}`);
        }
    };

    async goHome() {
        await util.scene.home();
    }
}