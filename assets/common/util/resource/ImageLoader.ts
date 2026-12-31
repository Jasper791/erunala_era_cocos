import { assetManager, ImageAsset, isValid, resources, Sprite, SpriteFrame, Texture2D } from 'cc';
import { apiHost } from '../../config/NetConfig';

/** 图片来源: 服务器地址 / 相对路径 / resources 下的路径 (如 elves-resource/1/avatar/spriteFrame) */
export type ImageSource = string | null | undefined;

export interface SetSpriteOptions {
    /** 加载期间先显示的图, 不传则保留当前图 */
    placeholder?: SpriteFrame | null;
    /** 保持节点原有大小, 默认 true; false 则按 Sprite 自身的 sizeMode */
    keepSize?: boolean;
}

interface CacheEntry {
    frame: SpriteFrame;
    /** 释放该图片占用的资源 */
    dispose: () => void;
}

/**
 * 通用图片加载 (全局缓存, 所有页面共用)
 *
 * - 同一张图只加载一次, 之后直接取缓存
 * - 多处同时请求同一张图时, 共用同一次加载
 * - 加载失败不缓存, 下次会重试
 *
 * 用法:
 *   // 直接给 Sprite 设置图片
 *   ImageLoader.setSprite(this.icon, data.image);
 *   // 依次尝试: 服务器图片失败就用本地图
 *   ImageLoader.setSprite(this.icon, [data.image, 'elves-resource/1/avatar/spriteFrame']);
 *   // 只取 SpriteFrame
 *   const frame = await ImageLoader.load(data.image);
 */
export class ImageLoader {
    /** 已加载完成的图 */
    private static cache = new Map<string, CacheEntry>();
    /** 正在加载的图 */
    private static loading = new Map<string, Promise<SpriteFrame | null>>();
    /** 每个 Sprite 最近一次请求的编号, 防止旧请求后返回时覆盖新图 */
    private static requests = new WeakMap<Sprite, number>();
    private static requestId = 0;

    /** 加载图片; 传数组则依次尝试, 返回第一张成功的; 全部失败返回 null */
    static async load(source: ImageSource | ImageSource[]): Promise<SpriteFrame | null> {
        for (const s of Array.isArray(source) ? source : [source]) {
            const key = this.resolve(s);
            if (!key) continue;
            const frame = await this.loadOne(key);
            if (frame) return frame;
        }
        return null;
    }

    /** 同步取缓存, 没加载过返回 null */
    static get(source: ImageSource): SpriteFrame | null {
        const entry = this.cache.get(this.resolve(source));
        return entry && isValid(entry.frame) ? entry.frame : null;
    }

    /** 加载图片并设置到 Sprite 上, 返回是否设置成功 */
    static async setSprite(
        sprite: Sprite | null | undefined,
        source: ImageSource | ImageSource[],
        options: SetSpriteOptions = {},
    ): Promise<boolean> {
        if (!sprite || !isValid(sprite)) return false;
        const id = ++this.requestId;
        this.requests.set(sprite, id);

        // 首选图已有缓存: 立即显示, 不闪烁
        const first = (Array.isArray(source) ? source : [source]).find(s => this.resolve(s));
        let frame = this.get(first);
        if (!frame) {
            if (options.placeholder) this.apply(sprite, options.placeholder, options);
            frame = await this.load(source);
        }

        // 加载期间节点已销毁, 或这个 Sprite 又请求了别的图
        if (!frame || !isValid(sprite) || this.requests.get(sprite) !== id) return false;
        this.apply(sprite, frame, options);
        return true;
    }

    /** 释放一张图。只能在确定没有任何界面使用它时调用 */
    static release(source: ImageSource): void {
        const key = this.resolve(source);
        const entry = this.cache.get(key);
        if (!entry) return;
        this.cache.delete(key);
        entry.dispose();
    }

    /** 释放全部图片。只能在确定没有任何界面使用它们时调用 */
    static clear(): void {
        const entries = Array.from(this.cache.values());
        this.cache.clear();
        entries.forEach(e => e.dispose());
    }

    // ================= 内部 =================

    private static apply(sprite: Sprite, frame: SpriteFrame, options: SetSpriteOptions) {
        if (options.keepSize !== false) sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame;
    }

    /** 统一成缓存 key: 服务器图片为完整 url, 本地图片为 resources 路径 */
    private static resolve(source: ImageSource): string {
        const s = String(source ?? '').trim();
        if (!s || this.isRemote(s)) return s;
        if (s.startsWith('//')) return 'https:' + s;
        // 相对路径 (如 /upload/18.png): 拼接接口域名。图片若在别的域名, 改这里
        if (s.startsWith('/') || /\.(png|jpe?g|webp)(\?|$)/i.test(s)) {
            const origin = /^https?:\/\/[^/]+/i.exec(apiHost)?.[0] ?? '';
            return origin + (s.startsWith('/') ? s : '/' + s);
        }
        // 服务端占位符: avatar_default 表示无头像, 交给调用方用预制体默认头像
        if (s === 'avatar_default') return '';
        return s;
    }

    private static isRemote(key: string): boolean {
        return /^(https?:|data:image)/i.test(key);
    }

    private static loadOne(key: string): Promise<SpriteFrame | null> {
        const cached = this.cache.get(key);
        if (cached) {
            if (isValid(cached.frame)) return Promise.resolve(cached.frame);
            this.cache.delete(key);     // 被外部销毁了, 重新加载
        }
        const pending = this.loading.get(key);
        if (pending) return pending;

        const task = (this.isRemote(key) ? this.loadRemote(key) : this.loadLocal(key)).then(entry => {
            this.loading.delete(key);
            if (!entry) return null;
            this.cache.set(key, entry);
            return entry.frame;
        });
        this.loading.set(key, task);
        return task;
    }

    private static loadRemote(url: string): Promise<CacheEntry | null> {
        return new Promise(resolve => {
            // 指定 ext, 否则不带后缀的 url 会识别不出是图片
            assetManager.loadRemote<ImageAsset>(url, { ext: '.png' }, (err, image) => {
                if (err || !image) {
                    console.warn('[ImageLoader] 服务器图片加载失败:', url, err);
                    resolve(null);
                    return;
                }
                const texture = new Texture2D();
                texture.image = image;
                const frame = new SpriteFrame();
                frame.texture = texture;
                resolve({
                    frame,
                    dispose: () => {
                        frame.destroy();
                        texture.destroy();
                        assetManager.releaseAsset(image);
                    },
                });
            });
        });
    }

    private static loadLocal(path: string): Promise<CacheEntry | null> {
        return new Promise(resolve => {
            resources.load(path, SpriteFrame, (err, frame) => {
                if (err || !frame) {
                    console.warn('[ImageLoader] 本地图片加载失败:', path, err);
                    resolve(null);
                    return;
                }
                frame.addRef();         // 防止切场景时被自动释放
                resolve({ frame, dispose: () => frame.decRef() });
            });
        });
    }
}