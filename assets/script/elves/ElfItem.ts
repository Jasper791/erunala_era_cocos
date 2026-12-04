import { _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
const { ccclass, property } = _decorator;

/** 精灵数据 */
export interface ElfData {
    id: number;
    name: string;
    level: number;
    star: number;          // 星级 0~5
    category: number;      // 分类 id (1 ~ N),0 保留给"全部"
    icon?: SpriteFrame;    // 头像,可为空(先用预制体默认图)
}

/**
 * 精灵预制体脚本:挂在精灵 Prefab 根节点
 */
@ccclass('ElfItem')
export class ElfItem extends Component {
    @property({ type: Sprite, tooltip: '精灵图标' })
    iconSprite: Sprite | null = null;

    @property({ type: Label, tooltip: '名称' })
    nameLabel: Label | null = null;

    @property({ type: Label, tooltip: '等级' })
    levelLabel: Label | null = null;

    @property({ type: Node, tooltip: '星星容器,子节点依次为每颗星' })
    starsRoot: Node | null = null;

    public data: ElfData | null = null;

    /** 点击回调,由 Elves 注入 */
    public onClick: ((data: ElfData) => void) | null = null;

    onEnable() {
        this.node.on(Node.EventType.TOUCH_END, this.handleClick, this);
    }

    onDisable() {
        this.node.off(Node.EventType.TOUCH_END, this.handleClick, this);
    }

    public setData(data: ElfData) {
        this.data = data;
        if (this.nameLabel) this.nameLabel.string = data.name;
        if (this.levelLabel) this.levelLabel.string = `${data.level}`;
        if (this.iconSprite && data.icon) this.iconSprite.spriteFrame = data.icon;

        if (this.starsRoot) {
            this.starsRoot.children.forEach((star, i) => {
                star.active = i < data.star;
            });
        }
    }

    private handleClick() {
        if (this.data && this.onClick) this.onClick(this.data);
    }
}
