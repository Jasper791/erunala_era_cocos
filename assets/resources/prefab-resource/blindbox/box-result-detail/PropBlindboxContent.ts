import { _decorator, Component, Label, RichText, Sprite, SpriteFrame } from 'cc';
const { ccclass, property } = _decorator;

// 用法
// node.getComponent(PropBlindboxContent)!.setData({
//     name: '生命药水', icon: frame, count: 2, desc: '恢复 <color=#00ff00>50%</color> 生命',
// });

/** 盲盒开出的道具详情 */
export interface PropBlindboxData {
    name: string;
    icon?: SpriteFrame | null;
    count?: number;     // 数量，大于 1 时显示在名称后面
    desc?: string;      // 描述，支持富文本；不传则隐藏
}

/**
 * 盲盒-道具详情，挂在 prop-blindbox-content.prefab 根节点
 * 节点结构: prop-blindbox-content -> name(Label) / icon / desc-richtext
 * 没拖引用的节点按路径自动查找
 */
@ccclass('PropBlindboxContent')
export class PropBlindboxContent extends Component {
    @property({ type: Label, tooltip: 'name/Label，道具名称' })
    nameLabel: Label | null = null;

    @property({ type: Sprite, tooltip: 'icon，道具图标' })
    icon: Sprite | null = null;

    @property({ type: RichText, tooltip: 'desc-richtext，道具描述' })
    descText: RichText | null = null;

    /** 刷新显示；节点还没执行 onLoad 时调用也能生效 */
    setData(data: PropBlindboxData) {
        this._bindNodes();
        const count = data.count ?? 1;
        if (this.nameLabel) this.nameLabel.string = count > 1 ? `${data.name} ×${count}` : data.name;
        this.setIcon(data.icon ?? null);
        if (this.descText) {
            this.descText.string = data.desc ?? '';
            this.descText.node.active = !!data.desc;
        }
    }

    /** 图标异步加载完后单独设置 */
    setIcon(frame: SpriteFrame | null) {
        this._bindNodes();
        if (this.icon) this.icon.spriteFrame = frame;
    }

    private _bindNodes() {
        this.nameLabel = this.nameLabel || (this.node.getChildByPath('name/Label')?.getComponent(Label) ?? null);
        this.icon = this.icon || (this.node.getChildByName('icon')?.getComponent(Sprite) ?? null);
        this.descText = this.descText || (this.node.getChildByName('desc-richtext')?.getComponent(RichText) ?? null);
    }
}
