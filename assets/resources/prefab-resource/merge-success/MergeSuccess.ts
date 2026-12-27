import { _decorator, Canvas, Component, director, instantiate, Label, Node, Sprite, UITransform, Widget } from 'cc';
import { loadElvesIcon, toElvesRaw, toElvesView } from '../../../script/elves/ElvesView';
import type { MergeResult } from '../../../script/elves/ElvesContract';
import BagServiceNet, { BagAssetType } from '../../../serviceNet/BagServiceNet';
import type { BagAsset } from '../../../serviceNet/BagServiceNet';
import ElvesServiceNet from '../../../serviceNet/ElvesServiceNet';
import { ListPopupManager } from '../popup-summary/list-pupop/ListPopupManager';
import { PopupAnim } from '../popup-summary/PopupAnim';
import { ToastManager } from '../toast/ToastManager';
const { ccclass, property } = _decorator;

const PREFAB_PATH = 'prefab-resource/merge-success/MergeSuccess';
/** 没有查到的属性 */
const PLACEHOLDER = '--';
/** 融合后的属性还没同步 */
const PENDING = '??';
/** 服务端扫链有延迟，每隔几秒查一次融合后的属性 */
const POLL_INTERVAL = 3000;
const POLL_TIMES = 20;
/** 3-1 没有自带超时 */
const ELVES_TIMEOUT = 10000;

interface ElvesSnapshot {
    asset: BagAsset;
    /** 力量值、物理攻击、物理防护、魔法攻击、魔法防护，与预制体 Content 里的行顺序一致 */
    stats: unknown[];
}

/** 融合前的数据：精灵编号 → 属性 */
export type MergeSnapshot = Map<string, ElvesSnapshot>;

/**
 * 融合成功弹窗，挂在 MergeSuccess 预制体根节点，点击遮罩关闭。
 *
 *   const before = MergeSuccess.snapshot([idA, idB]);        // 融合前调用，不用 await
 *   const result = await ElvesContract.merge(node, idA, idB);
 *   if (result) void MergeSuccess.show(result, before);
 */
@ccclass('MergeSuccess')
export class MergeSuccess extends Component {
    @property({ type: Node, tooltip: '遮罩 mask，点击关闭' })
    mask: Node = null!;

    @property({ type: Sprite, tooltip: '精灵头像 AvartWrap/Icon' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: '精灵名字 Label' })
    nameLabel: Label = null!;

    @property({ type: [Label], tooltip: '融合前的属性，按行顺序：Content/Row*/Label-001' })
    curLabels: Label[] = [];

    @property({ type: [Label], tooltip: '融合后的属性，按行顺序：Content/Row*/Label-002' })
    nextLabels: Label[] = [];

    private _anim: PopupAnim | null = null;
    private _closing = false;

    /** 记录融合前的属性。查询失败不影响融合，对应的属性显示 -- */
    static async snapshot(ids: string[]): Promise<MergeSnapshot> {
        const result: MergeSnapshot = new Map();
        try {
            await refreshElves();
            for (const id of ids) result.set(id, toSnapshot(await queryElf(id)));
        } catch (e) {
            console.warn('[MergeSuccess] 查询融合前的属性失败', e);
        }
        return result;
    }

    /** 显示在当前场景最上层；弹窗打不开时改用文字提示 */
    static async show(result: MergeResult, before: Promise<MergeSnapshot>): Promise<void> {
        try {
            const prefab = await ListPopupManager.preload(PREFAB_PATH);
            const canvas = director.getScene()?.getComponentInChildren(Canvas);
            if (!canvas) throw new Error('当前场景没有 Canvas');
            const node = instantiate(prefab);
            const popup = node.getComponent(MergeSuccess);
            if (!popup) {
                node.destroy();
                throw new Error('预制体根节点没有挂 MergeSuccess');
            }
            canvas.node.addChild(node);
            void popup.init(result, before);
        } catch (e) {
            console.error('[MergeSuccess] 打开弹窗失败', e);
            ToastManager.show('融合成功');
        }
    }

    protected onLoad() {
        this.mask.on(Node.EventType.TOUCH_END, this.close, this);
    }

    protected onDestroy() {
        this._anim?.stop();
    }

    close() {
        if (this._closing) return;
        this._closing = true;
        if (this._anim) this._anim.close(() => this.node.destroy());
        else this.node.destroy();
    }

    /** 预制体里内容是平铺的，先收进一个面板，动画时整体移动、遮罩不动 */
    private playOpen() {
        this.node.getComponent(Widget)?.updateAlignment();
        const panel = new Node('Panel');
        panel.layer = this.node.layer;
        panel.addComponent(UITransform).setContentSize(this.node.getComponent(UITransform)!.contentSize);
        const contents = this.node.children.filter(child => child !== this.mask);
        this.node.addChild(panel);
        contents.forEach(child => panel.addChild(child));
        this._anim = new PopupAnim(this.node, panel);
        this._anim.open();
    }

    private async init({ keepId, burnId }: MergeResult, before: Promise<MergeSnapshot>) {
        // 先清掉预制体里的示例文字
        this.nameLabel.string = `精灵 #${keepId}`;
        this.curLabels.forEach(label => { label.string = PLACEHOLDER; });
        this.nextLabels.forEach(label => { label.string = PENDING; });
        this.playOpen();

        const old = (await before).get(keepId);
        if (!this.isValid) return;
        if (old) {
            this.renderElf(old.asset);
            this.renderStats(this.curLabels, old.stats);
        }
        await this.waitForResult(keepId, burnId, old);
    }

    /** 等服务端同步完再显示融合后的属性；一直没同步就保留 ??，不拿旧数据冒充结果 */
    private async waitForResult(keepId: string, burnId: string, old?: ElvesSnapshot) {
        for (let i = 0; i < POLL_TIMES; i++) {
            try {
                const synced = await isGone(burnId);
                const asset = await queryElf(keepId);
                if (!this.isValid) return;
                if (!old) this.renderElf(asset);
                if (synced || (old && String(asset.power) !== String(old.asset.power))) {
                    await refreshElves();
                    if (this.isValid) this.renderStats(this.nextLabels, toSnapshot(asset).stats);
                    return;
                }
            } catch (e) {
                console.warn('[MergeSuccess] 查询融合后的属性失败，稍后重试', e);
            }
            await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL));
            if (!this.isValid) return;
        }
        console.warn(`[MergeSuccess] 精灵 ${keepId} 的融合结果一直没有同步`);
    }

    private renderElf(asset: BagAsset) {
        this.nameLabel.string = toElvesView(asset).name;
        void loadElvesIcon(asset).then(frame => {
            if (frame && this.isValid) this.icon.spriteFrame = frame;
        });
    }

    private renderStats(labels: Label[], stats: unknown[]) {
        labels.forEach((label, i) => { label.string = String(stats[i] ?? PLACEHOLDER); });
    }
}

function queryElf(id: string): Promise<BagAsset> {
    return BagServiceNet.queryDetail(BagAssetType.Elves, id);
}

/** 被销毁的精灵已经查不到，说明服务端已同步这次融合 */
async function isGone(id: string): Promise<boolean> {
    try {
        await queryElf(id);
        return false;
    } catch (e: any) {
        if (e?.code === 404) return true;
        throw e;
    }
}

/** 接口 15 没有攻防属性，要重新拉取 3-1 的精灵数据，toElvesRaw 会合并进来 */
async function refreshElves(): Promise<void> {
    let timer: ReturnType<typeof setTimeout>;
    try {
        const success = await Promise.race([
            ElvesServiceNet.queryElvesAll(),
            new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), ELVES_TIMEOUT); }),
        ]);
        if (!success) throw new Error('精灵数据加载失败');
    } finally {
        clearTimeout(timer!);
    }
}

function toSnapshot(asset: BagAsset): ElvesSnapshot {
    const extra: any = toElvesRaw(asset).extra ?? {};
    return { asset, stats: [asset.power, extra.attack, extra.defence, extra.ap, extra.apdef] };
}
