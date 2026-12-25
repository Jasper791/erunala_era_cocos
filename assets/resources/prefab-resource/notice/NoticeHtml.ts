/**
 * 公告正文: HTML -> Cocos RichText
 *
 * 白名单转换, 只输出 <color> <size> <b> <i> <u> 和换行:
 *  - 脚本 / 样式 / 事件属性 / 链接地址全部丢弃, 链接只保留文字
 *  - 图片、视频等 RichText 无法直接显示的内容会被忽略
 *  - 原文中的 < > & 会转义, 不会被当成 RichText 标签
 */

/** 连同内容一起丢弃的标签 */
const DROP_WITH_CONTENT = 'script|style|iframe|object|template|noscript|title';

const TOKEN = new RegExp(
    '<!--[\\s\\S]*?-->'
    + `|<(${DROP_WITH_CONTENT})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`
    + '|<(\\/?)([a-z][\\w-]*)((?:"[^"]*"|\'[^\']*\'|[^\'">])*)>'
    + '|[^<]+|<',
    'gi',
);

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'source', 'wbr', 'col', 'embed']);

const BLOCK_TAGS = new Set([
    'p', 'div', 'section', 'article', 'header', 'footer', 'blockquote', 'pre',
    'ul', 'ol', 'li', 'table', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
]);

/** 标签 -> RichText 开始 / 结束标签 (正文字号 24) */
const STYLE_TAGS: Record<string, [string, string]> = {
    b: ['<b>', '</b>'], strong: ['<b>', '</b>'],
    i: ['<i>', '</i>'], em: ['<i>', '</i>'],
    u: ['<u>', '</u>'], ins: ['<u>', '</u>'],
    h1: ['<size=32><b>', '</b></size>'],
    h2: ['<size=30><b>', '</b></size>'],
    h3: ['<size=28><b>', '</b></size>'],
    h4: ['<b>', '</b>'], h5: ['<b>', '</b>'], h6: ['<b>', '</b>'],
};

const NAMED_COLORS: Record<string, string> = {
    red: '#ff0000', green: '#008000', blue: '#0000ff', orange: '#ffa500', yellow: '#ffff00',
    purple: '#800080', black: '#000000', gray: '#808080', grey: '#808080', white: '#ffffff',
};

const ENTITIES: Record<string, string> = {
    lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0',
    ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…',
    mdash: '—', ndash: '–', middot: '·', bull: '•', times: '×', copy: '©', reg: '®', yen: '¥',
};

interface Frame {
    tag: string;
    close: string;
    /** ol 的当前序号, ul 为 -1 */
    listIndex?: number;
}

export function htmlToRichText(html: string): string {
    const src = (html ?? '').replace(/\r\n?/g, '\n');
    // 后台填的是纯文本时保留原有换行
    const isPlain = !/<[a-z!\/]/i.test(src);

    let out = '';
    let breaks = 0;          // 还没输出的换行, 等到有文字时再输出, 首尾空行自然被去掉
    let lineHasText = false;
    const stack: Frame[] = [];

    const endLine = () => {
        if (lineHasText) breaks++;
        lineHasText = false;
    };
    const forceBreak = () => {
        breaks++;
        lineHasText = false;
    };
    const addText = (raw: string) => {
        let text = decodeEntities(raw);
        if (!isPlain) {
            text = text.replace(/[ \t\n\f]+/g, ' ');
            if (!lineHasText || /\s$/.test(out)) text = text.replace(/^ /, '');
        }
        if (!text) return;
        if (breaks > 0 && out) out += repeat('\n', breaks);
        breaks = 0;
        out += escapeRichText(text);
        lineHasText = true;
    };

    TOKEN.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = TOKEN.exec(src))) {
        const tag = m[3]?.toLowerCase();
        if (!tag) {
            // 注释和丢弃的标签不输出, 其余是文字(包含落单的 <)
            if (!m[1] && m[0].slice(0, 4) !== '<!--') addText(m[0]);
            continue;
        }

        if (m[2]) {   // 结束标签
            let at = stack.length - 1;
            while (at >= 0 && stack[at].tag !== tag) at--;
            if (at >= 0) while (stack.length > at) out += stack.pop()!.close;
            if (BLOCK_TAGS.has(tag)) endLine();
            else if ((tag === 'td' || tag === 'th') && lineHasText) out += '  ';
            continue;
        }

        if (tag === 'br') {
            forceBreak();
            continue;
        }
        if (BLOCK_TAGS.has(tag) || tag === 'hr') endLine();
        if (VOID_TAGS.has(tag)) continue;

        const list = tag === 'li' ? findList(stack) : null;
        const [open, close] = STYLE_TAGS[tag] ?? ['', ''];
        const color = parseColor(tag, m[4]);
        out += (color ? `<color=${color}>` : '') + open;
        stack.push({
            tag,
            close: close + (color ? '</color>' : ''),
            listIndex: tag === 'ol' ? 0 : tag === 'ul' ? -1 : undefined,
        });
        if (tag === 'li') addText(list && list.listIndex! >= 0 ? `${++list.listIndex!}.\u00a0` : '•\u00a0');
    }
    while (stack.length) out += stack.pop()!.close;
    return out;
}

function findList(stack: Frame[]): Frame | null {
    for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].listIndex !== undefined) return stack[i];
    }
    return null;
}

/** 只认 style 里的 color 和 <font color>, 返回 #rrggbb, 其他写法一律忽略 */
function parseColor(tag: string, attrs: string): string {
    const style = getAttr(attrs, 'style');
    let value = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(style)?.[1] ?? '';
    if (!value && tag === 'font') value = getAttr(attrs, 'color');
    value = value.replace(/!important/i, '').trim().toLowerCase();

    if (/^#[0-9a-f]{6}$/.test(value)) return value;
    if (/^#[0-9a-f]{3}$/.test(value)) return '#' + value.slice(1).split('').map(c => c + c).join('');
    const rgb = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})/.exec(value);
    if (rgb) {
        return '#' + rgb.slice(1, 4)
            .map(n => ('0' + Math.min(255, Number(n)).toString(16)).slice(-2))
            .join('');
    }
    return Object.prototype.hasOwnProperty.call(NAMED_COLORS, value) ? NAMED_COLORS[value] : '';
}

function getAttr(attrs: string, name: string): string {
    const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs);
    return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

function decodeEntities(text: string): string {
    return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
        if (name) return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : all;
        const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function escapeRichText(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function repeat(s: string, n: number): string {
    return new Array(n + 1).join(s);
}
