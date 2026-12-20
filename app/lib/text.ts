/** --- 文档统计；字符按 Unicode 码点计数，换行不合并字符数 --- */
export interface ITextSummary {
    'characterCount': number;
    'lineCount': number;
    'lineEnding': 'CRLF' | 'CR' | 'LF';
}

/** --- 光标行列均从 1 开始，列按 Unicode 码点计数 --- */
export interface ICursorPosition {
    'line': number;
    'column': number;
}

/**
 * --- 统计文档；空文档为一行，CRLF 视为一个换行 ---
 * @param text 文档文本
 * @returns 字符数、行数及换行类型；混合换行优先 CRLF，其次 CR，否则 LF
 */
export function summarize(text: string): ITextSummary {
    let characterCount = 0;
    let lineCount = 1;
    let cr = false;
    let crlf = false;
    for (let index = 0; index < text.length; ++index) {
        ++characterCount;
        const code = text.charCodeAt(index);
        if (code === 13) {
            ++lineCount;
            cr = true;
            crlf ||= text.charCodeAt(index + 1) === 10;
        }
        else if (code === 10 && text.charCodeAt(index - 1) !== 13) {
            ++lineCount;
        }
        if (code >= 0xd800 && code <= 0xdbff && isSurrogatePair(text, index, text.length)) {
            ++index;
        }
    }
    return {
        'characterCount': characterCount,
        'lineCount': lineCount,
        'lineEnding': crlf ? 'CRLF' : cr ? 'CR' : 'LF',
    };
}

/**
 * --- 统计选区字符，颠倒的端点按正向选区处理 ---
 * @param text 文档文本
 * @param start UTF-16 选区端点，限定到文档范围并截断小数
 * @param end UTF-16 选区端点，不含结束位置；切开的代理项单独计数
 * @returns 选区的 Unicode 码点数，空选区为 0
 */
export function countSelection(text: string, start: number, end: number): number {
    const from = Math.trunc(Math.max(0, Math.min(start, end, text.length))) || 0;
    const to = Math.trunc(Math.max(0, Math.min(Math.max(start, end), text.length))) || 0;
    let count = 0;
    for (let index = from; index < to; ++index) {
        ++count;
        if (isSurrogatePair(text, index, to)) {
            ++index;
        }
    }
    return count;
}

/**
 * --- 计算光标前文本的行列，CRLF 中间的光标按已越过 CR 处理 ---
 * @param text 文档文本
 * @param offset UTF-16 光标偏移，限定到文档范围并截断小数
 * @returns 从 1 开始的行列；NaN 偏移按 0 处理
 */
export function cursorPosition(text: string, offset: number): ICursorPosition {
    const end = Math.trunc(Math.max(0, Math.min(offset, text.length))) || 0;
    const prefix = end === text.length ? text : text.slice(0, end);
    let line = 1;
    let lastBreak = -1;
    for (let index = prefix.indexOf('\n'); index >= 0; index = prefix.indexOf('\n', index + 1)) {
        ++line;
        lastBreak = index;
    }
    for (let index = prefix.indexOf('\r'); index >= 0; index = prefix.indexOf('\r', index + 1)) {
        if (index + 1 >= end || text.charCodeAt(index + 1) !== 10) {
            ++line;
        }
        if (index > lastBreak) {
            lastBreak = index;
        }
    }
    let column = 1;
    for (let index = lastBreak + 1; index < end; ++index) {
        ++column;
        if (isSurrogatePair(text, index, end)) {
            ++index;
        }
    }
    return {
        'line': line,
        'column': column,
    };
}

/**
 * --- 判断指定 UTF-16 位置与后一位是否构成完整代理对 ---
 * @param text 文档文本
 * @param index 当前 UTF-16 索引
 * @param end 有效范围结束位置（不含）
 * @returns 是否为有效代理对
 */
function isSurrogatePair(text: string, index: number, end: number): boolean {
    const first = text.charCodeAt(index);
    const second = index + 1 < end ? text.charCodeAt(index + 1) : 0;
    return first >= 0xd800 && first <= 0xdbff && second >= 0xdc00 && second <= 0xdfff;
}
