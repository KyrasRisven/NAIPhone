// ── Images: sizes, brackets & import meta ───────────────────────────────────
// Maps aspect ratio shorthand ('V'|'S'|'H') to NAI diffusion pixel dimensions.
function aspectToDimensions(aspect: 'V'|'S'|'H'): { width: number; height: number } {
    if (aspect === 'S') return { width: 1024, height: 1024 };
    if (aspect === 'H') return { width: 1216, height: 832 };
    return { width: 832, height: 1216 };
}

function dimensionsToAspect(width: number, height: number): 'V'|'S'|'H' {
    if (width > height * 1.08) return 'H';
    if (height > width * 1.08) return 'V';
    return 'S';
}

function getImageRequestDimensions(req: any, fallbackAspect: 'V'|'S'|'H' = 'V'): { width: number; height: number; aspect: 'V'|'S'|'H' } {
    const width = Number(req?.width) || 0;
    const height = Number(req?.height) || Number(req?.heght) || 0;
    if (width > 0 && height > 0) {
        return { width, height, aspect: dimensionsToAspect(width, height) };
    }
    const aspect: 'V'|'S'|'H' = req?.aspect === 'H' || req?.aspect === 'S' || req?.aspect === 'V'
        ? req.aspect
        : fallbackAspect;
    const dims = aspectToDimensions(aspect);
    return { width: dims.width, height: dims.height, aspect };
}

// Cycles image aspect with square between vertical/horizontal modes.
// Sequence: V → S → H → S → V and H → S → V → S → H.
function cycleAspectWithSquare(current: 'V'|'S'|'H', lastRect?: 'V'|'H'): { next: 'V'|'S'|'H'; nextRect: 'V'|'H' } {
    const remembered: 'V'|'H' = lastRect === 'V' || lastRect === 'H'
        ? lastRect
        : (current === 'S' ? 'V' : current);
    if (current === 'S') {
        const nextRect: 'V'|'H' = remembered === 'V' ? 'H' : 'V';
        return { next: nextRect, nextRect };
    }
    return { next: 'S', nextRect: current };
}

const ASPECT_ICONS: Record<string, string> = { V: "↕️", S: "🟦", H: "↔️" };

function trimPromptTagCommas(s: string): string {
    return s.replace(/ +,/g, ',').replace(/,{2,}/g, ',').replace(/ {2,}/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '').trim();
}

const IMG_BASE_OPEN = '\u2997';   // ⦗
const IMG_BASE_CLOSE = '\u2998'; // ⦘
const IMG_CHAR_OPEN = '\u27ec';   // ⟬
const IMG_CHAR_CLOSE = '\u27ed';  // ⟭

type CharPromptNameRepairContext = {
    contacts: ChatContact[];
    loreEntries: { id?: string; keys?: string[] }[];
};

/** LLM sometimes emits these instead of ⟭ inside ⟬ blocks (incl. ⦭ U+298D, ⦘ U+2998). */
const IMG_WRONG_CHAR_CLOSE_RE = /[\u298d\u298e\u298f\u3015\u27ef\u2998]/g;

function _charBlockSegmentEnd(text: string, bodyStart: number): number {
    let segEnd = text.length;
    for (const boundary of [
        text.indexOf(IMG_CHAR_OPEN, bodyStart),
        text.indexOf(IMG_BASE_OPEN, bodyStart)
    ]) {
        if (boundary !== -1) segEnd = Math.min(segEnd, boundary);
    }
    return segEnd;
}

function _fixUnclosedCharBlockBody(body: string): string {
    const fixed = body.replace(IMG_WRONG_CHAR_CLOSE_RE, IMG_CHAR_CLOSE);
    const trimmed = fixed.replace(/\s+$/, '');
    if (trimmed.includes(IMG_CHAR_CLOSE)) return trimmed;
    const last = trimmed.slice(-1);
    const code = last.codePointAt(0) || 0;
    const isMiscWrongTail = code >= 0x2980 && code <= 0x299f
        && last !== IMG_CHAR_OPEN && last !== IMG_BASE_OPEN && last !== IMG_BASE_CLOSE;
    if (isMiscWrongTail) {
        return trimmed.slice(0, -1) + IMG_CHAR_CLOSE;
    }
    return trimmed + IMG_CHAR_CLOSE;
}

/** Per ⟬ block: normalize wrong closers and append ⟭ before the next block (not at EOF of whole string). */
function repairCharBlockWrongClosers(text: string): string {
    const parts: string[] = [];
    let i = 0;
    while (i < text.length) {
        const openAt = text.indexOf(IMG_CHAR_OPEN, i);
        if (openAt === -1) {
            parts.push(text.slice(i));
            break;
        }
        parts.push(text.slice(i, openAt + 1));
        const bodyStart = openAt + 1;
        const segEnd = _charBlockSegmentEnd(text, bodyStart);
        let body = text.slice(bodyStart, segEnd);
        const closeAt = body.indexOf(IMG_CHAR_CLOSE);
        if (closeAt !== -1) {
            parts.push(body.slice(0, closeAt + 1));
            i = bodyStart + closeAt + 1;
        } else {
            parts.push(_fixUnclosedCharBlockBody(body));
            i = segEnd;
        }
    }
    return parts.join('');
}

// Bracket repair (known LLM malformation cases) — idempotent.
function repairImagePromptBrackets(text: string): string {
    if (!text) return text;
    if (!text.includes(IMG_BASE_OPEN) && !text.includes(IMG_CHAR_OPEN)) return text;

    let markedText = repairCharBlockWrongClosers(text);

    // Case 3: orphan ⟭ before any ⟬ (inside ⦗… block) → ⦘
    const _firstEC = markedText.indexOf(IMG_CHAR_OPEN);
    const _firstED = markedText.indexOf(IMG_CHAR_CLOSE);
    if (_firstED !== -1 && (_firstEC === -1 || _firstED < _firstEC)) {
        markedText = markedText.slice(0, _firstED) + IMG_BASE_CLOSE + markedText.slice(_firstED + 1);
    }
    // Case 1: ⦗ without matching ⦘ before first ⟬
    const _sceneStart = markedText.indexOf(IMG_BASE_OPEN);
    if (_sceneStart !== -1 && markedText.indexOf(IMG_BASE_CLOSE) === -1) {
        const _firstBlock = markedText.indexOf(IMG_CHAR_OPEN);
        if (_firstBlock !== -1) {
            markedText = markedText.slice(0, _firstBlock) + IMG_BASE_CLOSE + '\n' + markedText.slice(_firstBlock);
        } else {
            markedText = markedText + IMG_BASE_CLOSE;
        }
    }
    // Case 5: after first ⟬, any ⦘ is invalid → ⟭
    const _firstCharOpen = markedText.indexOf(IMG_CHAR_OPEN);
    if (_firstCharOpen !== -1) {
        const _charTail = markedText.slice(_firstCharOpen);
        if (_charTail.includes(IMG_BASE_CLOSE)) {
            markedText = markedText.slice(0, _firstCharOpen) + _charTail.replace(/\u2998/g, IMG_CHAR_CLOSE);
        }
    }
    // Case 6: any ⦘ after the first ⦘ (base closer) must be ⟭
    const _firstBaseClose = markedText.indexOf(IMG_BASE_CLOSE);
    if (_firstBaseClose !== -1) {
        const _afterBase = markedText.slice(_firstBaseClose + 1);
        if (_afterBase.includes(IMG_BASE_CLOSE)) {
            markedText = markedText.slice(0, _firstBaseClose + 1) + _afterBase.replace(/\u2998/g, IMG_CHAR_CLOSE);
        }
    }
    // Case 2: unclosed ⟬ blocks — per-block repair first; append remainder only if still open
    let _openCount = (markedText.match(/\u27ec/g) || []).length;
    let _closeCount = (markedText.match(/\u27ed/g) || []).length;
    if (_openCount > _closeCount) {
        markedText = markedText + IMG_CHAR_CLOSE.repeat(_openCount - _closeCount);
    }
    // Excess ⟭ (e.g. ⟬…⟭⟭ after two-block repair) — strip from end only
    while (_closeCount > _openCount && markedText.endsWith(IMG_CHAR_CLOSE)) {
        markedText = markedText.slice(0, -1);
        _closeCount--;
    }

    // Case 4: orphan ⟩ inside ⟬…⟭ without ⟨
    markedText = markedText.replace(/(\u27ec)([\s\S]*?)(\u27ed)/g, (_m, open, inner, close) => {
        if (inner.includes('\u27e9') && !inner.includes('\u27e8')) {
            return open + '\u27e8' + inner + close;
        }
        return open + inner + close;
    });

    // Base block balance ⦗⦘
    const _baseOpenCount = (markedText.match(/\u2997/g) || []).length;
    const _baseCloseCount = (markedText.match(/\u2998/g) || []).length;
    if (_baseOpenCount > _baseCloseCount) {
        markedText = markedText + IMG_BASE_CLOSE.repeat(_baseOpenCount - _baseCloseCount);
    }
    return markedText;
}

// Normalizes LLM prompt blocks: full ⦗…⦘⟬…⟭ span, optional synthetic ⟬ for Bloomr.
function normalizeRawImagePrompt(
    rawPrompt: string,
    fallbackCharName?: string,
    nameRepairCtx?: CharPromptNameRepairContext
): string {
    let t = repairImagePromptBrackets((rawPrompt || "").trim());
    if (nameRepairCtx) {
        t = repairCharPromptMissingChevronNames(t, nameRepairCtx);
    }
    if (!t) return t;
    const block = extractFullPromptBlock(t);
    if (block?.full) t = block.full;
    if (fallbackCharName && t.includes('\u2997') && !/\u27ec[\s\S]*?\u27ed/.test(t)) {
        const name = fallbackCharName.trim();
        if (name) {
            t += `\n\u27ec\u27e8${name}\u27e9, looking at viewer, portrait, dating app profile photo\u27ed`;
        }
    }
    return t;
}

// One-shot import meta from PNG drag&drop (seed:/aspect:/size: lines). -1 seed = random once.
type PendingImportMeta = {
    seed?: number;
    aspect?: 'V' | 'S' | 'H';
    width?: number;
    height?: number;
};

const _pendingImportMeta: Record<string, PendingImportMeta> = {};


function extractAndStripImportMetaLines(text: string): {
    text: string;
    seed: number | null;
    importAspect?: 'V' | 'S' | 'H';
    importWidth?: number;
    importHeight?: number;
    importStyle?: string;
    importQuality?: string;
    importNegative?: string;
} {
    const lines = (text || "").split("\n");
    let seed: number | null = null;
    let importAspect: 'V' | 'S' | 'H' | undefined;
    let importWidth: number | undefined;
    let importHeight: number | undefined;
    // Per-generation overrides. Same one-line shape as seed/aspect/size, so a
    // prompt can carry the exact settings that produced an image without
    // touching the user's global ones.
    let importStyle: string | undefined;
    let importQuality: string | undefined;
    let importNegative: string | undefined;
    const kept: string[] = [];
    for (const line of lines) {
        const seedM = line.match(/^\s*seed:\s*(-?\d+)\s*$/i);
        if (seedM) {
            const n = parseInt(seedM[1], 10);
            if (!Number.isNaN(n)) seed = n;
            continue;
        }
        const aspectM = line.match(/^\s*aspect:\s*([VHS])\s*$/i);
        if (aspectM) {
            const a = aspectM[1].toUpperCase();
            if (a === 'V' || a === 'S' || a === 'H') importAspect = a;
            continue;
        }
        const styleM = line.match(/^\s*style:\s*(.+?)\s*$/i);
        if (styleM) { importStyle = styleM[1].trim(); continue; }

        const qualM = line.match(/^\s*quality:\s*(.+?)\s*$/i);
        if (qualM) { importQuality = qualM[1].trim(); continue; }

        const negM = line.match(/^\s*negative:\s*(.+?)\s*$/i);
        if (negM) { importNegative = negM[1].trim(); continue; }

        const sizeM = line.match(/^\s*size:\s*(\d+)\s*x\s*(\d+)\s*$/i);
        if (sizeM) {
            const w = parseInt(sizeM[1], 10);
            const h = parseInt(sizeM[2], 10);
            if (w > 0 && h > 0) {
                importWidth = w;
                importHeight = h;
                importAspect = undefined;
            }
            continue;
        }
        kept.push(line);
    }
    const out = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return { text: out, seed, importAspect, importWidth, importHeight, importStyle, importQuality, importNegative };
}


function stashPendingImportMeta(msgId: string, meta: Partial<PendingImportMeta>): void {
    if (!msgId) return;
    const cur: PendingImportMeta = { ...(_pendingImportMeta[msgId] || {}) };
    if (meta.seed !== undefined && meta.seed !== null) cur.seed = meta.seed;
    if (meta.width && meta.height && meta.width > 0 && meta.height > 0) {
        cur.width = meta.width;
        cur.height = meta.height;
        delete cur.aspect;
    } else if (meta.aspect === 'V' || meta.aspect === 'S' || meta.aspect === 'H') {
        cur.aspect = meta.aspect;
        delete cur.width;
        delete cur.height;
    }
    if (cur.seed === undefined && cur.aspect === undefined && !cur.width) return;
    _pendingImportMeta[msgId] = cur;
}


function pendingImportMetaFromStrip(
    strip: ReturnType<typeof extractAndStripImportMetaLines>
): Partial<PendingImportMeta> | null {
    const meta: Partial<PendingImportMeta> = {};
    if (strip.seed !== null) meta.seed = strip.seed;
    if (strip.importWidth && strip.importHeight) {
        meta.width = strip.importWidth;
        meta.height = strip.importHeight;
    } else if (strip.importAspect) {
        meta.aspect = strip.importAspect;
    }
    if (meta.seed === undefined && meta.aspect === undefined && !meta.width) return null;
    return meta;
}

function stashPendingImportMetaFromStrip(
    msgId: string,
    strip: ReturnType<typeof extractAndStripImportMetaLines>
): void {
    const meta = pendingImportMetaFromStrip(strip);
    if (meta) stashPendingImportMeta(msgId, meta);
}

function resolveGenerationDimensions(
    buttonAspect: 'V' | 'S' | 'H',
    meta?: PendingImportMeta | null
): { width: number; height: number; previewAspectLocked: 'V' | 'S' | 'H'; hasImportOverride: boolean } {
    if (meta?.width && meta?.height && meta.width > 0 && meta.height > 0) {
        return {
            width: meta.width,
            height: meta.height,
            previewAspectLocked: dimensionsToAspect(meta.width, meta.height),
            hasImportOverride: true
        };
    }
    if (meta?.aspect === 'V' || meta?.aspect === 'S' || meta?.aspect === 'H') {
        const d = aspectToDimensions(meta.aspect);
        return { width: d.width, height: d.height, previewAspectLocked: meta.aspect, hasImportOverride: true };
    }
    const d = aspectToDimensions(buttonAspect);
    return { width: d.width, height: d.height, previewAspectLocked: buttonAspect, hasImportOverride: false };
}

function messageTextHasImagePrompt(text: string): boolean {
    const t = text || "";
    return t.includes("\u2997") || t.includes("\uFEFF[") || /^\s*\[/.test(t) || t.includes("\u27ec");
}

/** Outgoing chat/attachment text: literal `\n` and `\т` (Cyrillic) → line break. */
function expandChatMessageEscapes(text: string): string {
    return (text || "")
        .replace(/\\n/g, "\n")
        .replace(/\\т/g, "\n");
}

// Creates or updates an image request record in STORAGE_KEY_IMAGE storage.
// New format: ⦗scene⦘ ⟬⟨Name⟩ ⦇traits⦈ tags⟭ ...
// Legacy format: [ tags ] (still supported for old messages)
// updateAspectOnly=true skips prompt/seed changes and only updates dimensions.

// Extracts the full image prompt block starting from the first ⦗ (U+2997) to the
// last closing ⦘ (U+2998) or ⟭ (U+27ED), capturing all ⟬⟭ character blocks.
// Returns null if no ⦗ found.
function extractFullPromptBlock(src: string): { full: string; inner: string; start: number; end: number } | null {
    if (!src) return null;
    const baseStart = src.indexOf(IMG_BASE_OPEN);
    const charStart = src.indexOf(IMG_CHAR_OPEN);
    if (baseStart === -1 && charStart === -1) return null;

    const blockStart = baseStart === -1
        ? charStart
        : (charStart === -1 ? baseStart : Math.min(baseStart, charStart));

    const rest = src.slice(blockStart);
    // Stop at the last closing ⦘ (U+2998) or ⟭ (U+27ED) so trailing prose/hashtags are not swallowed.
    const lastBaseClose = rest.lastIndexOf(IMG_BASE_CLOSE);
    const lastCharClose = rest.lastIndexOf(IMG_CHAR_CLOSE);
    const lastClose = Math.max(lastBaseClose, lastCharClose);
    const rawTail = (lastClose !== -1 ? rest.slice(0, lastClose + 1) : rest).replace(/\s+$/, "");
    if (!rawTail) return null;

    const full = repairImagePromptBrackets(rawTail.trim());
    if (!full.includes(IMG_BASE_OPEN) && !full.includes(IMG_CHAR_OPEN)) return null;

    const sceneMatch = full.match(/\u2997([\s\S]*?)\u2998/);
    const inner = sceneMatch ? sceneMatch[1].trim() : full;
    const end = blockStart + rawTail.length;
    return { full, inner, start: blockStart, end };
}

// Decode UTF-8 bytes without TextDecoder (naiscript host may not provide it).
function _decodeUtf8Bytes(bytes: Uint8Array): string {
    let out = "";
    let i = 0;
    while (i < bytes.length) {
        const b0 = bytes[i];
        if (b0 < 0x80) {
            out += String.fromCharCode(b0);
            i += 1;
        } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
            const b1 = bytes[i + 1];
            if ((b1 & 0xc0) !== 0x80) { out += "\uFFFD"; i += 1; continue; }
            out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
            i += 2;
        } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
            const b1 = bytes[i + 1];
            const b2 = bytes[i + 2];
            if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) { out += "\uFFFD"; i += 1; continue; }
            out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
            i += 3;
        } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
            const b1 = bytes[i + 1];
            const b2 = bytes[i + 2];
            const b3 = bytes[i + 3];
            if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) { out += "\uFFFD"; i += 1; continue; }
            const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
            if (cp > 0x10ffff) { out += "\uFFFD"; i += 4; continue; }
            const adj = cp - 0x10000;
            out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
            i += 4;
        } else {
            out += "\uFFFD";
            i += 1;
        }
    }
    return out;
}

// Repair UTF-8 Cyrillic/etc. that was mis-read as Latin-1 (e.g. "Ð³Ð¾Ð»Ð¾Ð²Ñƒ" → "голову").
function fixUtf8Mojibake(text: string): string {
    const s = (text || "");
    if (!s || !/[\u00C0-\u00DF][\u0080-\u00BF]/.test(s)) return s;
    try {
        const bytes = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i) & 0xff;
        const fixed = _decodeUtf8Bytes(bytes);
        if (fixed && fixed !== s && fixed.indexOf("\uFFFD") === -1) return fixed;
    } catch {}
    return s;
}

function findContactByAngleName(
    namePart: string,
    allContacts: ChatContact[],
    loreKeysById: Map<string, string[]>,
    fallbackContact?: ChatContact | null,
    nameAliases?: Record<string, string>
): ChatContact | null {
    const trimmed = (namePart || "").trim();
    if (!trimmed) return fallbackContact || null;
    return bestContactForImageName(trimmed, allContacts, loreKeysById, nameAliases);
}

// 8.38.0: the name in ⟨Name⟩ used to go to the FIRST contact that matched
// loosely: same first name, or a display name merely starting with it. With
// many contacts that is often the wrong person, so a character got someone
// else's settings. One symptom: their appearance (⦇⦈) was dropped because
// the wrong contact had lorebook traits switched off. Now the best match wins.
function bestContactForImageName(
    name: string,
    contacts: ChatContact[],
    loreKeysById?: Map<string, string[]>,
    nameAliases?: Record<string, string>
): ChatContact | null {
    const lc = (name || "").trim().toLowerCase();
    if (!lc) return null;
    const baseLc = lc.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    const parenMatch = lc.match(/\(([^)]+)\)/);
    const innerLc = parenMatch ? parenMatch[1].trim() : "";
    if (nameAliases) {
        const aliasTargetId = nameAliases[lc] || (baseLc && baseLc !== lc ? nameAliases[baseLc] : "") || (innerLc ? nameAliases[innerLc] : "");
        if (aliasTargetId) {
            const aliasHit = (contacts || []).find(c => c && c.lorebookId === aliasTargetId);
            if (aliasHit) return aliasHit;
        }
    }
    const lcFst = lc.split(/\s+/)[0] || lc;
    const baseFst = baseLc ? (baseLc.split(/\s+/)[0] || baseLc) : lcFst;
    let best: ChatContact | null = null;
    let bestScore = 0;
    for (const c of contacts || []) {
        if (!c) continue;
        const displayName = typeof c.displayName === "string" ? c.displayName : "";
        const cDN = displayName.toLowerCase();
        const cFull = (typeof (c as any).fullName === "string" ? (c as any).fullName : "").toLowerCase().trim();
        const cCtx = cleanNameForContext(displayName).toLowerCase();
        const cId = (c.charId || "").toLowerCase();
        const cLB = (c.lorebookId || "").toLowerCase();
        const keys = loreKeysById ? (loreKeysById.get(cLB) || []) : [];
        let sc = 0;
        if (
            cDN === lc || cCtx === lc || cFull === lc || cId === lc || cLB === lc ||
            (baseLc && (cDN === baseLc || cCtx === baseLc || cFull === baseLc || cId === baseLc || cLB === baseLc))
        ) sc = 100;
        else if (keys.some(k => k === lc || (baseLc && k === baseLc))) sc = 90;
        else if (
            (lc !== lcFst && (cDN === lcFst || cCtx === lcFst)) ||
            (baseLc && baseLc !== baseFst && (cDN === baseFst || cCtx === baseFst))
        ) sc = 55;
        else if (
            cDN.split(/\s+/)[0] === lcFst || cCtx.split(/\s+/)[0] === lcFst || cFull.split(/\s+/)[0] === lcFst || cId === lcFst ||
            (baseFst && (cDN.split(/\s+/)[0] === baseFst || cCtx.split(/\s+/)[0] === baseFst || cFull.split(/\s+/)[0] === baseFst || cId === baseFst))
        ) sc = 60;
        else if (keys.some(k => k === lcFst || (k.split(/\s+/)[0] || "") === lc || (k.split(/\s+/)[0] || "") === lcFst || (baseFst && (k === baseFst || (k.split(/\s+/)[0] || "") === baseFst)))) sc = 45;
        else if ((lcFst.length >= 3 && cDN.startsWith(lcFst)) || (baseFst && baseFst.length >= 3 && cDN.startsWith(baseFst))) sc = 15;
        if (sc > bestScore) { bestScore = sc; best = c; }
        if (sc === 100) break;
    }
    return best;
}

function buildAllLorebookActivationKeys(loreEntries: { keys?: string[] }[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const entry of loreEntries || []) {
        for (const k of normalizeLorebookActivationKeys(entry.keys)) {
            if (!seen.has(k)) {
                seen.add(k);
                out.push(k);
            }
        }
    }
    return out;
}

/** True when first char-prompt tag matches a contact id/name or any lorebook activation key. */
function charPromptFirstTagIdentifiable(
    firstTag: string,
    contacts: ChatContact[],
    loreKeysById: Map<string, string[]>,
    allLoreKeys: string[]
): boolean {
    const tag = (firstTag || "").trim();
    if (!tag || /^\u2987/.test(tag)) return false;
    if (findContactByAngleName(tag, contacts, loreKeysById)) return true;

    const lc = tag.toLowerCase();
    const lcFst = lc.split(/\s+/)[0] || lc;
    for (const c of contacts) {
        const candidates = [
            c.charId,
            c.displayName,
            cleanNameForContext(typeof c.displayName === "string" ? c.displayName : ""),
            c.fullName
        ];
        for (const raw of candidates) {
            const n = (typeof raw === "string" ? raw : "").trim().toLowerCase();
            if (!n) continue;
            const nFst = n.split(/\s+/)[0] || n;
            if (n === lc || nFst === lc || n === lcFst || nFst === lcFst || n.startsWith(lcFst)) return true;
        }
    }

    return lorebookEntryKeysMentionedInText(tag, allLoreKeys, true);
}

/** Wraps bare first tag in ⟬…⟭ with ⟨⟩ when it matches a known character or lorebook key. */
function repairCharPromptMissingChevronNames(text: string, ctx: CharPromptNameRepairContext): string {
    if (!text || !text.includes(IMG_CHAR_OPEN)) return text || "";

    const contacts = Array.isArray(ctx.contacts) ? ctx.contacts : [];
    const loreEntries = Array.isArray(ctx.loreEntries) ? ctx.loreEntries : [];
    const loreKeysById = buildLoreKeysByIdFromEntries(loreEntries);
    const allLoreKeys = buildAllLorebookActivationKeys(loreEntries);

    return text.replace(/(\u27ec)([\s\S]*?)(\u27ed)/g, (_m, open, inner, close) => {
        if (/\u27e8[\s\S]*?\u27e9/.test(inner)) return open + inner + close;

        const leadWs = (inner.match(/^\s*/) || [""])[0];
        const body = inner.slice(leadWs.length);
        const commaIdx = body.indexOf(",");
        const firstTagRaw = (commaIdx === -1 ? body : body.slice(0, commaIdx)).trim();
        if (!firstTagRaw || !charPromptFirstTagIdentifiable(firstTagRaw, contacts, loreKeysById, allLoreKeys)) {
            return open + inner + close;
        }

        const rest = commaIdx === -1 ? "" : body.slice(commaIdx);
        return open + leadWs + "\u27e8" + firstTagRaw + "\u27e9" + rest + close;
    });
}

function parseImagePromptTagList(raw: string): string[] {
    return (raw || "").split(",").map(t => t.trim()).filter(Boolean);
}

function imagePromptTagIsBanned(tag: string, banSet: Set<string>): boolean {
    const t = tag.trim().replace(/^⦇+|⦈+$/g, "").trim().toLowerCase();
    if (!t || banSet.size === 0) return false;
    if (banSet.has(t)) return true;
    const weighted = t.match(/^-?[\d.]+::(.+)::$/);
    if (weighted && banSet.has(weighted[1].trim().toLowerCase())) return true;
    return false;
}

function filterImagePromptBlockBody(body: string, banSet: Set<string>): string {
    const parts = parseImagePromptTagList(body);
    const kept: string[] = [];
    let pendingOpen = false;
    for (const raw of parts) {
        const hasOpen = raw.indexOf("\u2987") !== -1;
        const hasClose = raw.indexOf("\u2988") !== -1;
        if (imagePromptTagIsBanned(raw, banSet)) {
            if (hasOpen && !hasClose) pendingOpen = true;
            else if (hasClose && !hasOpen && kept.length) kept[kept.length - 1] += "\u2988";
            continue;
        }
        let item = raw;
        if (pendingOpen && !hasOpen) { item = "\u2987" + item; pendingOpen = false; }
        kept.push(item);
    }
    return kept.join(", ");
}

/** Remove banned tags from ⦗⦘ and every ⟬⟭ block in model reply / stored prompt text. */
function applyBannedTagsToImagePromptText(text: string, banTagsRaw: string): string {
    if (!text || !(banTagsRaw || "").trim()) return text || "";
    const banSet = new Set(parseImagePromptTagList(banTagsRaw).map(t => t.toLowerCase()));
    if (banSet.size === 0) return text;

    let out = text;

    const sceneStart = out.indexOf(IMG_BASE_OPEN);
    if (sceneStart !== -1) {
        const sceneEnd = out.indexOf(IMG_BASE_CLOSE, sceneStart + 1);
        const firstChar = out.indexOf(IMG_CHAR_OPEN, sceneStart + 1);
        const endResolved = sceneEnd !== -1
            ? sceneEnd
            : (firstChar !== -1 ? firstChar : out.length);
        if (endResolved > sceneStart) {
            const body = out.slice(sceneStart + 1, endResolved);
            const filtered = filterImagePromptBlockBody(body, banSet);
            const closer = sceneEnd === -1 ? IMG_BASE_CLOSE : "";
            out = out.slice(0, sceneStart + 1) + filtered + closer + out.slice(endResolved);
        }
    }

    out = out.replace(/(\u27ec)([\s\S]*?)(\u27ed)/g, (_m, open, inner, close) =>
        open + filterImagePromptBlockBody(inner, banSet) + close
    );

    return out;
}

function promptOmitsGlobalStyleTags(
    contactIds: string[],
    refs: Record<string, ImageReferenceEntry>
): boolean {
    for (const id of contactIds) {
        const r = refs[id];
        if (r?.styleOverride === true && referenceEntryHasImage(r)) return true;
    }
    return false;
}

