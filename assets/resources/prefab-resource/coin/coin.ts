
import {
    _decorator,
    Component,
    Sprite,
    SpriteFrame,
    Label,
    Enum,
} from 'cc';

const { ccclass, property } = _decorator;

/**
 * 币种图标枚举
 */
export enum CoinIcon {
    ERA = 0,
    ERG = 1,
    BTC = 2,
    ETH = 3,
}

/**
 * 币种名称枚举
 */
export enum CoinLabel {
    ERA = 0,
    ERG = 1,
    BTC = 2,
    ETH = 3,
}

/**
 * 币种类型
 */
export enum CoinType {
    ERA = 0,
    ERG = 1,
    BTC = 2,
    ETH = 3,
}

@ccclass('Coin')
export class Coin extends Component {

    @property({
        type: Sprite,
        displayName: 'Coin Icon',
    })
    icon: Sprite = null!;

    @property({
        type: Label,
        displayName: 'Coin Label',
    })
    label: Label = null!;

    @property({
        type: [SpriteFrame],
        displayName: 'Coin Icon 资源',
    })
    iconFrames: SpriteFrame[] = [];

    @property({
        type: [String],
        displayName: 'Coin Label 文本',
    })
    labelTexts: string[] = [];

    @property({
        type: Enum(CoinType),
        displayName: '币种类型',
    })
    coinType: CoinType = CoinType.ERA;

    /**
     * 设置币种
     */
    setCoin(type: CoinType) {
        this.coinType = type;

        const iconType = this.getIconType(type);
        const labelType = this.getLabelType(type);

        this.icon.spriteFrame = this.iconFrames[iconType] ?? null;
        this.label.string = this.labelTexts[labelType] ?? '';
    }

    /**
     * 获取图标枚举
     */
    private getIconType(type: CoinType): CoinIcon {
        return type as unknown as CoinIcon;
    }

    /**
     * 获取名称枚举
     */
    private getLabelType(type: CoinType): CoinLabel {
        return type as unknown as CoinLabel;
    }
}
