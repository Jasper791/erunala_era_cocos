import { Color, instantiate, Label, Layout, Node, Prefab, ScrollView, UITransform } from 'cc';
import { ImageLoader } from '../../../common/util/resource/ImageLoader';
import type { ImageSource } from '../../../common/util/resource/ImageLoader';
import { ElveData, ElveItem } from '../elves/elves-item/ElveItem';

/** PVP 各列表项共用的显示逻辑 */

/** 收益的颜色：赚绿、亏红、持平用灰色 */
const GAIN_COLOR = new Color(46, 157, 89);
const LOSS_COLOR = new Color(255, 82, 97);
const EVEN_COLOR = new Color(96, 121, 146);

/** 金额最多显示几位小数 */
const MAX_DIGITS = 6;

/** 金额：千分位，至少两位小数，更小的数也能看到：10 -> 10.00，0.018 -> 0.018；截断不四舍五入 */
export function fmtAmount(value: number | string): string {
    const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(String(value ?? '').trim());
    if (!match) return '--';
    const [, sign, int, decimals = ''] = match;
    let digits = decimals.slice(0, MAX_DIGITS).replace(/0+$/, '');
    while (digits.length < 2) digits += '0';
    return `${sign}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${digits}`;
}

/** 显示带正负号和颜色的收益：+18.00 / -18.00 / 0.00；传 symbol 时后面带币种 */
export function setIncome(label: Label | null, value: number | string, symbol = '') {
    if (!label) return;
    const income = Number(value);
    const sign = income > 0 ? '+' : income < 0 ? '-' : '';
    label.string = `${sign}${fmtAmount(String(value).replace(/^[+-]/, ''))}${symbol && ` ${symbol}`}`;
    label.color = income > 0 ? GAIN_COLOR : income < 0 ? LOSS_COLOR : EVEN_COLOR;
}

/** 卡片间距，content 的 Layout 里填了 Spacing X 时以编辑器为准 */
const CARD_GAP = 12;
/** ElveItem 的名字超出底边，画面中心比节点中心低这么多，摆放时往上补回来，避免名字被裁掉 */
const CARD_CENTER_OFFSET = 10;

/** 阵容里的一张精灵卡片 */
export interface PvpElveData extends ElveData {
    /** 头像来源，依次尝试，显示第一张加载成功的 */
    images?: ImageSource[];
}

/** 横向 ScrollView 里的一排精灵卡片，重复渲染时复用卡片 */
export class ElveRow {
    private cards: ElveItem[] = [];

    render(scrollView: ScrollView | null, prefab: Prefab | null, scale: number, elves: PvpElveData[]) {
        const content = scrollView?.content;
        if (!content || !prefab) return;
        // 预制体里预放的占位 item 不显示
        content.children.forEach(child => { child.active = false; });

        elves.forEach((elf, i) => {
            const card = this.cards[i] ?? this.createCard(content, prefab, scale);
            if (!card) return;
            card.node.active = true;
            card.init(elf);
            if (elf.images && card.petIcon) {
                card.petIcon.spriteFrame = null;   // 卡片是复用的，先清掉上一只的头像
                void ImageLoader.setSprite(card.petIcon, elf.images);
            }
        });

        const layout = content.getComponent(Layout);
        if (layout) {
            layout.affectedByScale = true;   // 按缩放后的宽度排列
            layout.spacingX = layout.spacingX || CARD_GAP;
            layout.updateLayout();
        }

        // 从左边开始显示；卡片放得下时关掉横向滑动，否则会挡住外层列表的上下滑动
        const ui = content.getComponent(UITransform)!;
        const viewWidth = content.parent!.getComponent(UITransform)!.width;
        content.setPosition(ui.width * ui.anchorX - viewWidth / 2, content.position.y);
        scrollView!.enabled = ui.width > viewWidth;
    }

    private createCard(content: Node, prefab: Prefab, scale: number): ElveItem | null {
        const node = instantiate(prefab);
        const card = node.getComponent(ElveItem);
        if (!card) {
            console.error('[ElveRow] elvePrefab 根节点缺少 ElveItem 组件');
            node.destroy();
            return null;
        }
        node.parent = content;
        node.setScale(scale, scale, 1);
        // 对齐到可视区域的垂直中心，不受 content 高度影响
        node.setPosition(0, -content.position.y + CARD_CENTER_OFFSET * scale);
        this.cards.push(card);
        return card;
    }
}
