import { Layout, Node, resources, SpriteFrame, UITransform } from 'cc';
import { CategoryFilters } from '../../resources/prefab-resource/category-filters/CategoryFilters';
import { ElveAttr, elveAttrImage } from '../../resources/prefab-resource/elves/elves-item/ElveItem';

/**
 * 五行筛选：精灵页、布阵页共用。第一个是“全部”，后面依次为金木水火土。
 *
 *   onLoad：void setupAttrFilters(this.categoryFilters);
 *   筛选：  index === 0 || attrFilterIndex(view.attr) === index
 */
const FILTER_ATTRS = [ElveAttr.GOLD, ElveAttr.WOOD, ElveAttr.WATER, ElveAttr.FIRE, ElveAttr.EARTH];
const FILTER_KEYS = ['all', 'gold', 'wood', 'water', 'fire', 'earth'];
const FILTER_ALL_IMAGE = 'ui-resource/elves/icon-all';

/** 五行 → 筛选下标；0 为“全部”，五行未同步的精灵只在“全部”里出现 */
export function attrFilterIndex(attr: ElveAttr | null): number {
    return attr === null ? 0 : FILTER_ATTRS.indexOf(attr) + 1;
}

/** 用五行图标配置筛选条，要在页面的 onLoad 里调用：它的列表项在 start 里生成，所以图标加载完再激活 */
export async function setupAttrFilters(filters: CategoryFilters): Promise<void> {
    filters.node.active = false;
    const icons = await Promise.all([FILTER_ALL_IMAGE, ...FILTER_ATTRS.map(elveAttrImage)].map(loadFrame));
    if (!filters.isValid) return;
    filters.keys = FILTER_KEYS.slice();
    filters.icons = icons as SpriteFrame[];
    centerItems(filters.node, icons.length);
    filters.node.active = true;
}

/** 筛选条的 Layout 从左边开始排，用左边距让图标整体居中 */
function centerItems(node: Node, count: number) {
    const layout = node.getComponent(Layout);
    const itemWidth = node.children[0]?.getComponent(UITransform)?.width ?? 0;
    if (!layout || !itemWidth) return;
    const used = itemWidth * count + layout.spacingX * (count - 1);
    layout.paddingLeft = Math.max(0, (node.getComponent(UITransform)!.width - used) / 2);
}

/** 加载失败返回 null，该项保留模板图标，不影响筛选 */
function loadFrame(path: string): Promise<SpriteFrame | null> {
    return new Promise(resolve => {
        resources.load(`${path}/spriteFrame`, SpriteFrame, (err, frame) => {
            if (err) console.warn(`[AttrFilters] 筛选图标加载失败: ${path}`, err);
            resolve(err ? null : frame);
        });
    });
}
