import {
    _decorator, Component, Node, Label, Button, ProgressBar,
    Prefab, instantiate, tween, Vec3, Color,
} from 'cc';
import { NumberInput } from '../../resources/prefab-resource/number-input/NumberInput';
import { FilterTabs } from '../../resources/prefab-resource/filter-tabs/FilterTabs';
import { EquipItemView, EquipData, EquipType, Quality } from './EquipItemView';
const { ccclass, property } = _decorator;
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';

/** 升星规则(按需修改) */
const RULE = {
    /** 最高星级 */
    maxStar: 5,
    /** 当前星级升到下一星需要的进度点数(1 星 → 3,对应设计稿 1/3) */
    needPoints: (star: number) => 2 + star,
    /** 每 1 点进度消耗的材料数量(即输入框数字 × 此值 = 消耗) */
    costPerPoint: 1,
};

@ccclass('EquipEnhanceUI')
export class EquipEnhanceUI extends Component {
    // ======== 中间:当前装备 → 预览装备 ========
    @property({ type: EquipItemView, tooltip: '左侧:当前装备' }) leftView: EquipItemView = null!;
    @property({ type: EquipItemView, tooltip: '右侧:升星后预览' }) rightView: EquipItemView = null!;
    @property({ type: ProgressBar, tooltip: '左侧下方进度条(1/3)' }) progressBar: ProgressBar = null!;
    @property({ type: Label, tooltip: '进度文字 1/3' }) progressLabel: Label = null!;

    // ======== 消耗 + 数量输入 ========
    @property({ type: Label, tooltip: '“消耗”后面的数字' }) costLabel: Label = null!;
    @property({ type: Label, tooltip: '拥有的材料数量,可不填' }) materialLabel: Label | null = null;
    @property({ type: NumberInput, tooltip: 'NumberInput 预制体上的组件' }) numberInput: NumberInput = null!;
    @property({ type: Button, tooltip: '“最大”按钮,可不填' }) maxBtn: Button | null = null;
    @property({ type: Button, tooltip: '“最小”按钮,可不填' }) minBtn: Button | null = null;
    @property({ type: Label, tooltip: '结果提示,可不填' }) tipLabel: Label | null = null;

    // ======== 装备列表 ========
    @property({ type: Node, tooltip: 'ScrollView 的 content' }) listContent: Node = null!;
    @property({ type: Prefab, tooltip: '列表项预制体(挂 EquipItemView)' }) itemPrefab: Prefab = null!;

    // ======== 底部 ========
    @property({ type: FilterTabs, tooltip: '底部页签(FilterTabs 预制体)' }) filterTabs: FilterTabs = null!;
    @property({ type: Button, tooltip: '橙色“强化”按钮' }) enhanceBtn: Button = null!;
    
    // ======== 运行时数据 ========
    private _material = 30; // 玩家拥有的强化材料
    private _allEquips: EquipData[] = [];
    private _curType: EquipType = EquipType.Claw;
    private _selected: EquipData | null = null;
    private _views: EquipItemView[] = [];
    private _busy = false;

    onLoad() {
        if (!this.enhanceBtn || !this.numberInput || !this.listContent) {
            console.warn('[EquipEnhanceUI] 关键属性未绑定，跳过初始化');
            this.enabled = false;
            return;
        }
        this.enhanceBtn.node.on(Button.EventType.CLICK, this.onClickEnhance, this);
        this.numberInput.node.on('value-changed', this.refreshPanel, this);
        this.maxBtn?.node.on(Button.EventType.CLICK, () => this.numberInput.setMax(), this);
        this.minBtn?.node.on(Button.EventType.CLICK, () => this.numberInput.setMin(), this);
        if (this.filterTabs) this.filterTabs.onChange = (tab) => this.switchTab(tab.type as EquipType);
    }

    start() {
        if (!this.enabled) return;
        this.initMockData();
        if (this.filterTabs) {
            this.filterTabs.setTabs([
                { title: '爪饰', type: EquipType.Claw },
                { title: '护甲', type: EquipType.Armor },
                { title: '头饰', type: EquipType.Head },
                { title: '耳环', type: EquipType.Earring },
                { title: '护符', type: EquipType.Amulet },
            ], EquipType.Claw, false);
        }
        this.switchTab(EquipType.Claw);
    }

    onDestroy() {
        if (this.enhanceBtn?.node?.isValid) {
            this.enhanceBtn.node.off(Button.EventType.CLICK, this.onClickEnhance, this);
        }
        if (this.numberInput?.node?.isValid) {
            this.numberInput.node.off('value-changed', this.refreshPanel, this);
        }
        if (this.maxBtn?.node?.isValid) {
            this.maxBtn.node.off(Button.EventType.CLICK);
        }
        if (this.minBtn?.node?.isValid) {
            this.minBtn.node.off(Button.EventType.CLICK);
        }
    }

    /** 对外接口:从背包系统传入装备列表和材料数量 */
    public setData(equips: EquipData[], material: number) {
        this._allEquips = equips;
        this._material = material;
        this.switchTab(this._curType);
    }

    // -------------------- 测试数据(接入真实数据后删除) --------------------
    private initMockData() {
        if (this._allEquips.length > 0) return;
        let id = 1;
        for (let t = 0; t < 5; t++) {
            for (let i = 0; i < 11; i++) {
                const star = (i % 4) + 1;
                this._allEquips.push({
                    id: id++,
                    name: `装备${id}`,
                    type: t,
                    quality: (i % 3) as Quality,
                    star,
                    progress: i % RULE.needPoints(star),
                });
            }
        }
    }

    // -------------------- 页签 & 列表 --------------------
    private switchTab(type: EquipType) {
        this._curType = type;
        this.refreshList();
        const first = this._allEquips.find(e => e.type === type) || null;
        this.selectEquip(first);
    }

    private refreshList() {
        if (!this.listContent) return;
        this.listContent.removeAllChildren();
        this._views = [];
        this._allEquips
            .filter(e => e.type === this._curType)
            .forEach(data => {
                const node = instantiate(this.itemPrefab);
                const view = node.getComponent(EquipItemView)!;
                view.setData(data);
                view.clickHandler = (v) => this.selectEquip(v.data);
                this.listContent.addChild(node);
                this._views.push(view);
            });
        this.refreshRedDots();
    }

    /** 选中装备:对勾、左右预览、输入框范围全部刷新 */
    private selectEquip(data: EquipData | null) {
        this._selected = data;
        this._views.forEach(v => v.setSelected(v.data === data));
        this.resetInput();
        this.refreshPanel();
    }

    // -------------------- 规则计算 --------------------
    private remainPoints(d: EquipData) {
        return RULE.needPoints(d.star) - d.progress;
    }

    /** 是否可升星(材料足够补满当前星级进度) → 红点 */
    private canUpgrade(d: EquipData) {
        return d.star < RULE.maxStar && this._material >= this.remainPoints(d) * RULE.costPerPoint;
    }

    private refreshRedDots() {
        this._views.forEach(v => v.setRedDot(!!v.data && this.canUpgrade(v.data)));
        // 页签红点:页签节点下需要有名为 RedDot 的子节点(没有就自动忽略)
        const root = this.filterTabs.content ?? this.filterTabs.node;
        root.children.filter(c => c.active).forEach((tabNode, i) => {
            const dot = tabNode.getChildByName('RedDot');
            if (dot) dot.active = this._allEquips.some(e => e.type === i && this.canUpgrade(e));
        });
    }

    // -------------------- 面板刷新 --------------------
    /** 输入框范围:0 ~ min(材料能买的点数, 补满当前星级所需点数) */
    private resetInput() {
        const d = this._selected;
        let max = 0;
        if (d && d.star < RULE.maxStar) {
            max = Math.min(Math.floor(this._material / RULE.costPerPoint), this.remainPoints(d));
        }
        this.numberInput.setRange(0, max);
        this.numberInput.setValue(0, false);
    }

    private refreshPanel() {
        if (this.materialLabel) this.materialLabel.string = `${this._material}`;
        const d = this._selected;

        if (!d) {
            this.leftView.setData(null);
            this.rightView.setData(null);
            this.progressLabel.string = '';
            this.progressBar.progress = 0;
            this.costLabel.string = '0';
            this.enhanceBtn.interactable = false;
            return;
        }

        this.leftView.setData(d);

        // 已满星
        if (d.star >= RULE.maxStar) {
            this.rightView.setData(d);
            this.progressLabel.string = 'MAX';
            this.progressBar.progress = 1;
            this.costLabel.string = '0';
            this.enhanceBtn.interactable = false;
            return;
        }

        const need = RULE.needPoints(d.star);
        const n = this.numberInput.value;
        const cost = n * RULE.costPerPoint;

        // 右侧预览:升一星后的样子
        this.rightView.setData({ ...d, star: d.star + 1, progress: 0 });

        // 进度条预览:当前进度 + 本次投入
        this.progressLabel.string = `${d.progress + n}/${need}`;
        this.progressBar.progress = (d.progress + n) / need;

        this.costLabel.string = `${cost}`;
        this.costLabel.color = this._material >= cost ? Color.GREEN : Color.RED;
        this.enhanceBtn.interactable = !this._busy && n > 0 && this._material >= cost;
    }

    // -------------------- 升星 --------------------
    private onClickEnhance() {
        const d = this._selected;
        if (!d || this._busy) return;
        if (d.star >= RULE.maxStar) return ToastManager.instance.show('已满星');

        const n = this.numberInput.value;
        const cost = n * RULE.costPerPoint;
        if (n <= 0) return ToastManager.instance.show('请选择数量');
        if (this._material < cost) return ToastManager.instance.show('材料不足');

        this._busy = true;
        this._material -= cost;
        d.progress += n;

        const need = RULE.needPoints(d.star);
        if (d.progress >= need) {
            d.star++;
            d.progress = 0;
            ToastManager.instance.show(`升星成功!${d.star} 星`);
            this.playPop(this.leftView.node);
            this.playPop(this.rightView.node);
        } else {
            ToastManager.show(`进度 +${n}`);
        }

        // 刷新列表里对应的格子(星级可能变了)
        this._views.find(v => v.data === d)?.setData(d);
        this._busy = false;
        this.refreshRedDots();
        this.resetInput();
        this.refreshPanel();
    }

    // -------------------- 表现 --------------------
    private playPop(node: Node) {
        tween(node)
            .to(0.1, { scale: new Vec3(1.25, 1.25, 1) })
            .to(0.1, { scale: new Vec3(1, 1, 1) })
            .start();
    }
}