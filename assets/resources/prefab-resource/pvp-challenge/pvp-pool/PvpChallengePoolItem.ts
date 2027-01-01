import { _decorator, Button, Label, Prefab, ScrollView, Sprite } from 'cc';
import type { PveFighter } from '../../../../serviceNet/PveStageServiceNet';
import { BaseListItem } from '../../popup-summary/list-pupop/BaseListItem';
import { ToastManager } from '../../toast/ToastManager';
import { checkBindings, fmt, setText, shortAddress } from '../../wallet/WalletUtil';
import { ElveRow, fmtAmount } from '../PvpUtil';
import type { PvpElveData } from '../PvpUtil';

const { ccclass, property } = _decorator;

/** 挑战池里的一个对手 */
export interface PvpPoolItemData {
    id: number | string;
    /** 对手钱包地址，传完整地址，显示时自动缩写 */
    address: string;
    /** 战力 */
    power: number | string;
    /** 对手阵容，按顺序显示；攻击、防御等定位可以放在 statusText 里，显示在卡片标签上 */
    elves: PvpElveData[];
    /** 对手阵容，战斗画面里用 */
    fighters?: PveFighter[];
    /** 报名费和可赢金额，展示用的数量（不是最小单位） */
    fee: number | string;
    win: number | string;
    /** 币种，默认 ERA */
    symbol?: string;
    /** 现在能否挑战，不传视为可以 */
    canChallenge?: boolean;
    /** 还要等多少个区块才能再次挑战同一桌 */
    cooldownBlocks?: number;
}

/**
 * 挑战池列表项，挂在 pvp-chanllen-pool-item 预制体根节点，节点都在编辑器里拖
 *
 *   const item = node.getComponent(PvpChallengePoolItem)!;
 *   item.onChallenge = data => this.challenge(data);
 *   item.setData({ id: 1, address: '0x...', power: 219968, elves, fee: 10, win: 19 });
 */
@ccclass('PvpChallengePoolItem')
export class PvpChallengePoolItem extends BaseListItem<PvpPoolItemData> {

    @property({ type: Label, tooltip: '钱包地址，拖 header/addr' })
    addrLabel: Label | null = null;

    @property({ type: Label, tooltip: '战力，拖 header/balance' })
    powerLabel: Label | null = null;

    @property({ type: ScrollView, tooltip: '阵容列表，拖 body/ScrollView' })
    scrollView: ScrollView | null = null;

    @property({ type: Prefab, tooltip: '精灵卡片，拖 ElveItem 预制体' })
    elvePrefab: Prefab | null = null;

    @property({ tooltip: '精灵卡片缩放；列表高 110，超过 0.55 会被裁掉' })
    elveScale = 0.54;

    @property({ type: Label, tooltip: '报名费，拖 footer/left/Node/token-num' })
    feeLabel: Label | null = null;

    @property({ type: Label, tooltip: '币种，拖 footer/left/Node/token-symbol' })
    symbolLabel: Label | null = null;

    @property({ type: Label, tooltip: '可赢金额，拖 footer/left/Node/Node/win-num' })
    winLabel: Label | null = null;

    @property({ type: Button, tooltip: '挑战按钮，拖 footer/tiaozhan-btn' })
    challengeBtn: Button | null = null;

    /** 点击「挑战」 */
    onChallenge: ((data: PvpPoolItemData) => void) | null = null;

    private _row = new ElveRow();

    protected onLoad() {
        checkBindings('PvpChallengePoolItem', {
            addrLabel: this.addrLabel, powerLabel: this.powerLabel, scrollView: this.scrollView, elvePrefab: this.elvePrefab,
            feeLabel: this.feeLabel, symbolLabel: this.symbolLabel, winLabel: this.winLabel, challengeBtn: this.challengeBtn,
        });
        this.challengeBtn?.node.on(Button.EventType.CLICK, this.onClickChallenge, this);
    }

    /** 不在 ListPopup 里使用时，直接用它填数据 */
    setData(data: PvpPoolItemData) {
        this.refresh(data);
    }

    updateContent(data: PvpPoolItemData) {
        if (!data) return;
        setText(this.addrLabel, shortAddress(data.address));
        setText(this.powerLabel, fmt(Number(data.power), 0));
        setText(this.feeLabel, fmtAmount(data.fee));
        setText(this.winLabel, fmtAmount(data.win));
        setText(this.symbolLabel, data.symbol ?? 'ERA');
        // 不能挑战时置灰，点击时提示原因
        const btnSprite = this.challengeBtn?.getComponent(Sprite);
        if (btnSprite) btnSprite.grayscale = data.canChallenge === false;
        this._row.render(this.scrollView, this.elvePrefab, this.elveScale, data.elves);
    }

    private onClickChallenge() {
        const data = this._data;
        if (!data) return;
        if (data.canChallenge === false) {
            ToastManager.show(data.cooldownBlocks ? `冷却中，约 ${data.cooldownBlocks} 个区块后可再次挑战` : '当前不可挑战');
            return;
        }
        this.onChallenge?.(data);
    }
}
