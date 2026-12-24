import { _decorator, Component, Label, Node, UITransform } from 'cc';
import { BagAssetType } from '../../../../serviceNet/BagServiceNet';
import type { BagAsset } from '../../../../serviceNet/BagServiceNet';
import type { ElvesCreateData } from '../../../../common/game/elves/ElvesCreateData';
import { ELVES_SEX_NAME, elvesAttrNameOf, elvesStarOf, elvesStatusOf } from '../../../../script/elves/ElvesView';
const { ccclass } = _decorator;

/** 未同步的属性显示占位符 */
const PLACEHOLDER = '--';

function textOf(value: unknown): string {
    return value === null || value === undefined || value === '' ? PLACEHOLDER : String(value);
}

/** 精灵详情「属性」面板，节点按预制体里的名字查找 */
@ccclass('ElvesProperty')
export class ElvesProperty extends Component {
    /** 五行、星级、特征等预制体里没有对应节点的信息，接在属性列表后面 */
    private _extraLabel: Label | null = null;

    /** 由 ElvesDetailScene 在切换精灵、详情返回时调用 */
    setElf(data: { asset?: BagAsset; raw?: ElvesCreateData }) {
        if (!data.asset && !data.raw) return;
        const extra: any = data.raw?.extra ?? {};
        // 15-2 还没返回或查询失败时，先用列表里的数据
        const vo = data.asset ?? this.fromRaw(data.raw!);

        this.setText('info-sub/level-num', String(vo.lv ?? 1));
        this.setText('info-sub/sex', `性别:${ELVES_SEX_NAME[vo.sex ?? 0] ?? '未知'}`);
        this.setText('info-sub/jinyan', `经验:${textOf(vo.exp)}`);

        const rows = 'Info/ScrollView/view/content';
        this.setText(`${rows}/Row-1/ExpImg/Value`, textOf(vo.hp));
        // 接口 15 没有攻防属性，用登录时拉取的精灵数据
        this.setText(`${rows}/Row-1/AddefImg/Value`, textOf(extra.defence));
        this.setText(`${rows}/Row-2/AdImg/Value`, textOf(extra.attack));
        this.setText(`${rows}/Row-2/ApdefImg/Value`, textOf(extra.apdef));
        this.setText(`${rows}/Row-3/ApImg/Value`, textOf(extra.ap));

        const label = this.extraLabel(rows);
        if (label) label.string = this.extraLines(vo, !!data.asset).join('\n');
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
            attr: extra.attr,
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
        if (vo.description) lines.push(`介绍：${vo.description}`);
        // 特征仅展示，战斗暂不结算被动效果
        (vo.traits ?? []).forEach(t => lines.push(`特征【${t.name}】${t.description ?? ''}`));
        return lines;
    }

    private setText(path: string, text: string) {
        const label = this.node.getChildByPath(path)?.getComponent(Label);
        if (label) label.string = text;
    }

    private extraLabel(rows: string): Label | null {
        if (this._extraLabel?.isValid) return this._extraLabel;
        const content = this.node.getChildByPath(rows);
        const style = content?.getChildByPath('Row-1/ExpImg/Value')?.getComponent(Label);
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
