/*
 * 【改动 2026-12-23】PVE 关卡
 * - 新增 onMapShown：地图显示完成的回调
 * - 新增 updateLevels()：局部更新关卡，不跳回当前关
 * - 新增 getSeat()：取某一关的座位节点
 * - 新增 getLevelMap()：取某一关所在的地图范围
 * - 原有功能不变
 */
import {
    _decorator,
    Component,
    instantiate,
    isValid,
    Node,
    Prefab,
    resources,
    Sprite,
    UITransform,
    Vec3,
} from 'cc';
import { ImageLoader } from '../../../../common/util/resource/ImageLoader';
import {
    LevelSeatData,
    LevelSeatItem,
    LevelSeatStatus,
    LevelSeatType,
    SelectLevelHandler,
} from '../level-seat-item/LevelSeatItem';

const { ccclass, property } = _decorator;

/** 关卡地图, 每 30 关一张, 按顺序排列。图片目录: ui-resource/level/levels-map */
const LEVEL_MAPS = [
    { start: 1, end: 30, image: 'map-1-30' },
    { start: 31, end: 60, image: 'map-31-60' },
    { start: 61, end: 90, image: 'map-61-90' },
    { start: 91, end: 120, image: 'map-91-120' },
    { start: 121, end: 150, image: 'map-121-150' },
    { start: 151, end: 180, image: 'map-151-180' },
    { start: 181, end: 200, image: 'map-181-200' },
];

/** 某一关所在的地图, 超出范围返回 undefined */
export function getLevelMap(level: number) {
    return LEVEL_MAPS.find(m => level >= m.start && level <= m.end);
}

const MAP_IMAGE_DIR = 'ui-resource/level/levels-map';
const SEAT_ITEM_PATH = 'prefab-resource/level/level-seat-item/level-seat-item';

/**
 * 关卡地图
 * 座位位置取自预制体里的 seat-level-1 ~ seat-level-30, 所有地图共用
 * 节点引用不拖也可以, 会按预制体里的节点名自动查找
 *
 * 用法:
 *   mapContent.setData(levels, data => {});   // levels 里没有的关卡按「普通-未通关」显示
 */
@ccclass('MapContent')
export class MapContent extends Component {

    @property({ type: Sprite, displayName: '地图', tooltip: 'map' })
    map: Sprite | null = null;

    @property({ type: Node, displayName: '关卡座位父节点', tooltip: 'levels-seats' })
    seatsRoot: Node | null = null;

    @property({ type: Node, displayName: '上一张地图按钮', tooltip: 'pre-map' })
    preBtn: Node | null = null;

    @property({ type: Node, displayName: '下一张地图按钮', tooltip: 'next-map' })
    nextBtn: Node | null = null;

    /** 地图显示完成的回调 (包括点击上一张 / 下一张), 参数为这张地图的关卡范围 */
    onMapShown: ((start: number, end: number) => void) | null = null;

    private _inited = false;
    /** 按关卡顺序排列的座位, 及其在预制体里的位置 */
    private _seats: Node[] = [];
    private _seatPos: Vec3[] = [];
    private _items: LevelSeatItem[] = [];
    /** 预制体里的地图高度, 座位是按这个高度摆的 */
    private _baseHeight = 0;

    private _levels = new Map<number, LevelSeatData>();
    private _onSelect: SelectLevelHandler | null = null;
    /** 正在显示的地图下标, -1 为还没显示 */
    private _index = -1;
    /** 最近一次要求显示的地图下标 */
    private _target = -1;
    /** 切换编号, 用于丢弃过期的加载结果 */
    private _requestId = 0;

    protected onLoad() {
        this.init();
    }

    protected start() {
        // 还没有数据时先显示第一张
        if (this._target < 0) void this.showMap(0);
    }

    /** 设置关卡数据, 并显示当前关所在的地图; 数据里没有当前关则停留在原地图 */
    setData(levels: LevelSeatData[], onSelect?: SelectLevelHandler) {
        this._levels.clear();
        levels.forEach(data => this._levels.set(data.level, data));
        this._onSelect = onSelect ?? null;

        const current = levels.find(data => data.isCurrent);
        if (current) this.showLevel(current.level);
        else void this.showMap(Math.max(this._target, 0));
    }

    /** 补充或更新部分关卡数据, 停留在当前地图 */
    updateLevels(levels: LevelSeatData[]) {
        levels.forEach(data => this._levels.set(data.level, data));
        if (this._index >= 0) this.renderSeats();
    }

    /** 某一关的座位节点, 不在当前地图上则返回 null */
    getSeat(level: number): Node | null {
        const map = LEVEL_MAPS[this._index];
        if (!map || level < map.start || level > map.end) return null;
        return this._seats[this._seats.length - 1 - (map.end - level)] ?? null;
    }

    /** 显示某一关所在的地图 */
    showLevel(level: number) {
        const index = LEVEL_MAPS.findIndex(m => level >= m.start && level <= m.end);
        void this.showMap(Math.max(index, 0));
    }

    private init() {
        if (this._inited) return;
        this._inited = true;

        const mapNode = this.map?.node ?? this.node.getChildByName('map');
        this.map = this.map || (mapNode?.getComponent(Sprite) ?? null);
        this.seatsRoot = this.seatsRoot || (mapNode?.getChildByName('levels-seats') ?? null);
        this.preBtn = this.preBtn || (mapNode?.getChildByName('pre-map') ?? null);
        this.nextBtn = this.nextBtn || (mapNode?.getChildByName('next-map') ?? null);

        this._baseHeight = mapNode?.getComponent(UITransform)?.height ?? 0;
        for (let i = 1; ; i++) {
            const seat = this.seatsRoot?.getChildByName(`seat-level-${i}`);
            if (!seat) break;
            this._seats.push(seat);
            this._seatPos.push(seat.position.clone());
        }

        this.preBtn?.on(Node.EventType.TOUCH_END, this.handlePre, this);
        this.nextBtn?.on(Node.EventType.TOUCH_END, this.handleNext, this);
        this.updateButtons();
    }

    private handlePre() {
        if (this._index > 0) void this.showMap(this._index - 1);
    }

    private handleNext() {
        if (this._index >= 0 && this._index < LEVEL_MAPS.length - 1) void this.showMap(this._index + 1);
    }

    /** 图片加载完再一起切换地图和关卡, 加载失败则停留在原地图 */
    private async showMap(index: number) {
        this.init();
        this._target = index;
        const id = ++this._requestId;
        const [frame, prefab] = await Promise.all([
            ImageLoader.load(`${MAP_IMAGE_DIR}/${LEVEL_MAPS[index].image}/spriteFrame`),
            this._items.length ? null : this.loadSeatItem(),
        ]);
        if (!isValid(this.node) || id !== this._requestId) return;

        if (prefab && !this._items.length) this.createItems(prefab);
        if (!frame || !this.map || !this._items.length) {
            this._target = this._index;
            return;
        }

        this._index = index;
        this.map.sizeMode = Sprite.SizeMode.CUSTOM;
        this.map.spriteFrame = frame;
        this.map.getComponent(UITransform)!.setContentSize(frame.originalSize);
        this.renderSeats();
        this.updateButtons();
        this.onMapShown?.(LEVEL_MAPS[index].start, LEVEL_MAPS[index].end);
    }

    private renderSeats() {
        const { start, end } = LEVEL_MAPS[this._index];
        // 181-200 只有 20 关, 图片是同一条路线的上半段: 用后 20 个座位, 并与地图顶部对齐
        const skip = this._seats.length - (end - start + 1);
        const height = this.map!.getComponent(UITransform)!.height;
        const offsetY = (height - this._baseHeight) / 2;

        this._seats.forEach((seat, i) => {
            seat.active = i >= skip;
            if (!seat.active) return;

            const pos = this._seatPos[i];
            seat.setPosition(pos.x, pos.y + offsetY, pos.z);

            const level = start + i - skip;
            const data = this._levels.get(level) ?? {
                level,
                type: LevelSeatType.NORMAL,
                status: LevelSeatStatus.NOT_PASSED,
            };
            this._items[i].setData(data, this._onSelect ?? undefined);
        });
    }

    /** 第一张没有上一张, 最后一张没有下一张 */
    private updateButtons() {
        if (this.preBtn) this.preBtn.active = this._index > 0;
        if (this.nextBtn) this.nextBtn.active = this._index >= 0 && this._index < LEVEL_MAPS.length - 1;
    }

    /** 每个座位放一个 level-seat-item, 切换地图时复用 */
    private createItems(prefab: Prefab) {
        this._items = this._seats.map(seat => {
            const node = instantiate(prefab);
            node.setPosition(0, 0, 0);
            seat.addChild(node);
            return node.getComponent(LevelSeatItem)!;
        });
    }

    private loadSeatItem(): Promise<Prefab | null> {
        return new Promise(resolve => {
            resources.load(SEAT_ITEM_PATH, Prefab, (err, prefab) => {
                if (err) console.warn('[MapContent] 关卡预制体加载失败:', SEAT_ITEM_PATH, err);
                resolve(err ? null : prefab);
            });
        });
    }
}
