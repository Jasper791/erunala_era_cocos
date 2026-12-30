import { _decorator, Button, Component, Label, Node, RichText, UITransform } from 'cc';
import { BagAssetType } from '../../../../serviceNet/BagServiceNet';
import type { BagAsset } from '../../../../serviceNet/BagServiceNet';
import type { ElvesCreateData } from '../../../../common/game/elves/ElvesCreateData';
import { ELVES_SEX_NAME, elvesAttrNameOf, elvesAttrText, elvesStarOf, elvesStatusOf } from '../../../../script/elves/ElvesView';
import ElvesContract from '../../../../script/elves/ElvesContract';
import type { UpgradeInfo } from '../../../../script/elves/ElvesContract';
import { shortAmount } from '../../../../script/common/TokenBalance';
import { compareUint } from '../../../../script/common/utils/number';
import { ToastManager } from '../../toast/ToastManager';
const { ccclass, property } = _decorator;

/** 连续左右切换时，停下来才查升级信息 */
const UPGRADE_DELAY = 150;

/** 未同步的属性显示占位符 */
const PLACEHOLDER = '--';

/** 「升级所需经验」的颜色：拥有的经验够用 / 不够，以及其余文字 */
const ENOUGH_COLOR = '#2ECC9A';
const LACK_COLOR = '#FF5A5A';
const TEXT_COLOR = '#242631';

function textOf(value: unknown): string {
    return value === null || value === undefined || value === '' ? PLACEHOLDER : String(value);
}

/** 精灵详情「属性」面板。节点全部在编辑器里挂载 */
@ccclass('ElvesProperty')
export class ElvesProperty extends Component {
    @property({ type: Label, displayName: '等级', tooltip: 'info-sub/level-num' })
    levelLabel: Label | null = null;

    @property({ type: Label, displayName: '性别', tooltip: 'info-sub/sex' })
    sexLabel: Label | null = null;

    @property({ type: Label, displayName: '经验', tooltip: 'info-sub/jinyan，显示钱包经验' })
    expLabel: Label | null = null;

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

    @property({ type: Node, displayName: '属性列表', tooltip: 'Info/ScrollView/view/content，五行、状态等信息接在它后面' })
    infoContent: Node | null = null;

    @property({ type: RichText, displayName: '升级所需经验', tooltip: 'shenji-tip/RichText' })
    upgradeCostText: RichText | null = null;

    @property({ type: Button, displayName: '升级按钮', tooltip: 'operate-btns/shengji-btn' })
    upgradeBtn: Button | null = null;

    /** 五行、星级、特征等预制体里没有对应节点的信息，接在属性列表后面 */
    private _extraLabel: Label | null = null;
    private _elvesId = '';
    /** 切换精灵或重新查询后，旧请求的结果作废 */
    private _upgradeToken = 0;

    /** 钱包经验，所有精灵共用，升级消耗的就是它；空串表示还没查到 */
    private _walletExp = '';

    /** 升级成功后回调，由 ElvesDetailScene 设置 */
    onUpgraded: ((elvesId: string, level: number) => void) | null = null;

    protected onLoad() {
        if (!this.upgradeCostText) console.error('[ElvesProperty] 没有拖「升级所需经验」shenji-tip/RichText');
        this.upgradeBtn?.node.on(Button.EventType.CLICK, this.onUpgrade, this);
    }

    protected onEnable() {
        // 切回本页签时经验可能已变化
        if (this._elvesId) void this.loadUpgradeInfo();
    }

    /** 由 ElvesDetailScene 在切换精灵、详情返回时调用 */
    setElf(data: { asset?: BagAsset; raw?: ElvesCreateData }) {
        if (!data.asset && !data.raw) return;
        const extra: any = data.raw?.extra ?? {};
        // 15-2 还没返回或查询失败时，先用列表里的数据
        const vo = data.asset ?? this.fromRaw(data.raw!);

        this.setText(this.levelLabel, String(vo.lv ?? 1));
        this.setText(this.sexLabel, `性别:${ELVES_SEX_NAME[vo.sex ?? 0] ?? '未知'}`);

        this.setText(this.hpLabel, textOf(vo.hp));
        // 接口 15 没有攻防属性，用登录时拉取的精灵数据
        this.setText(this.defenceLabel, textOf(extra.defence));
        this.setText(this.attackLabel, textOf(extra.attack));
        this.setText(this.apdefLabel, textOf(extra.apdef));
        this.setText(this.apLabel, textOf(extra.ap));

        const elvesId = String(data.raw?.serverId ?? data.asset?.assetId ?? '');
        if (elvesId !== this._elvesId) {
            this._elvesId = elvesId;
            void this.loadUpgradeInfo();
        }

        const label = this.extraLabel();
        if (label) label.string = this.extraLines(vo, !!data.asset).join('\n');
    }

    // ---------------- 升级 ----------------

    /**
     * 「升级所需经验」显示 钱包经验/所需经验，顶部的经验也显示钱包经验，两处用同一次合约查询的结果。
     * 不要用接口里精灵自己的 exp：升级不消耗它，显示出来会和这里对不上
     */
    private async loadUpgradeInfo() {
        const token = ++this._upgradeToken;
        const id = this._elvesId;
        this.setUpgradeCost(PLACEHOLDER);
        this.setText(this.expLabel, `经验:${this._walletExp ? shortAmount(this._walletExp) : PLACEHOLDER}`);
        if (!id) return;
        await new Promise(resolve => setTimeout(resolve, UPGRADE_DELAY));
        if (!this.isValid || token !== this._upgradeToken) return;
        try {
            const info = await ElvesContract.getUpgradeInfo(id);
            if (!this.isValid || token !== this._upgradeToken) return;
            this._walletExp = info.ownedExp;
            this.setText(this.expLabel, `经验:${shortAmount(info.ownedExp)}`);
            this.renderUpgradeCost(info);
        } catch (e) {
            console.warn('[ElvesProperty] 查询升级信息失败', e);
        }
    }

    /** 例如 88.8万/66.6万：够用时拥有的经验显示绿色，不够显示红色 */
    private renderUpgradeCost({ level, maxLevel, needExp, ownedExp }: UpgradeInfo) {
        if (level >= maxLevel) return this.setUpgradeCost('已满级');
        if (needExp === '0') return this.setUpgradeCost('暂未开放');
        const color = compareUint(ownedExp, needExp) >= 0 ? ENOUGH_COLOR : LACK_COLOR;
        this.setUpgradeCost(`/${shortAmount(needExp)}`, `<color=${color}>${shortAmount(ownedExp)}</color>`);
    }

    /** RichText 没有单独的文字颜色，默认是白色，所以颜色都写在标签里 */
    private setUpgradeCost(text: string, prefix = '') {
        if (this.upgradeCostText) this.upgradeCostText.string = `${prefix}<color=${TEXT_COLOR}>${text}</color>`;
    }

    private async onUpgrade() {
        const id = this._elvesId;
        if (!id) return;
        try {
            const level = await ElvesContract.upgrade(id);
            ToastManager.show(`升级成功，当前 ${level} 级`);
            if (!this.isValid) return;
            this.onUpgraded?.(id, level);
            void this.loadUpgradeInfo();
        } catch (e) {
            ToastManager.show(e instanceof Error ? e.message : String(e));
            // 提示里的经验是刚查的，页面上的也刷新成最新的
            if (this.isValid) void this.loadUpgradeInfo();
        }
    }

    private fromRaw(raw: ElvesCreateData): BagAsset {
        const extra: any = raw.extra ?? {};
        return {
            assetType: BagAssetType.Elves,
            assetId: raw.serverId ?? '',
            quantity: '1',
            lv: raw.lv,
            star: raw.star,
            hp: extra.maxHp ?? extra.hp,
            exp: extra.exp,
            attrName: elvesAttrText(extra.attr),
            sex: extra.sex,
            isShiny: extra.isShiny,
            isFirstEdition: extra.isFirstEdition,
            generation: extra.generation,
        };
    }

    /** hasStatus：列表数据里没有状态，显示占位符，不能当成空闲 */
    private extraLines(vo: BagAsset, hasStatus: boolean): string[] {
        const tags = [vo.isShiny === 1 ? '闪光' : '', vo.isFirstEdition === 1 ? '初版' : ''].filter(Boolean);
        const lines = [
            `五行：${elvesAttrNameOf(vo)}　　星级：${elvesStarOf(vo.star)} 星`,
            `状态：${hasStatus ? elvesStatusOf(vo)?.name ?? '空闲' : PLACEHOLDER}　　代数：${textOf(vo.generation)}`,
        ];
        if (tags.length) lines.push(`标记：${tags.join('、')}`);
        //if (vo.description) lines.push(`介绍：${vo.description}`);
        // 特征仅展示，战斗暂不结算被动效果
        //(vo.traits ?? []).forEach(t => lines.push(`特征【${t.name}】${t.description ?? ''}`));
        return lines;
    }

    private setText(label: Label | null, text: string) {
        if (label) label.string = text;
    }

    private extraLabel(): Label | null {
        if (this._extraLabel?.isValid) return this._extraLabel;
        const content = this.infoContent;
        const style = this.hpLabel;   // 字号和颜色与属性数值一致
        if (!content || !style) return null;

        const node = new Node('Extra');
        node.layer = content.layer;
        node.addComponent(UITransform).setContentSize(540, 32);
        const label = node.addComponent(Label);
        label.fontSize = style.fontSize;
        label.lineHeight = 34;
        label.color = style.color;
        label.horizontalAlign = Label.HorizontalAlign.LEFT;
        // 宽度固定、高度随内容变化，由 content 的 Layout 撑开滚动区域
        label.overflow = Label.Overflow.RESIZE_HEIGHT;
        label.enableWrapText = true;
        node.parent = content;
        this._extraLabel = label;
        return label;
    }
}
