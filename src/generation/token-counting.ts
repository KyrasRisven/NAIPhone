// ── Generation: token counting ──────────────────────────────────────────────
// Token counting that cannot take a reply down with it (8.28.1).
//
// The tokenizer is WebAssembly with a small stack. Handed a whole long chat
// history as one string, or a single enormous unbroken run (old inline image
// data in a message), it dies with "Maximum call stack size exceeded" and the
// reply fails. So: count in pieces, estimate anything that looks like a data
// blob, estimate the tail of very long text from the measured part, and fall
// back to an estimate if the tokenizer throws anyway.
const TOKEN_COUNT_CHUNK_CHARS = 6000;
const TOKEN_COUNT_EXACT_CHARS = 48000;
function estimateTokenCount(text: string): number { return Math.ceil(text.length / 3.2); }
function hasUnbrokenBlob(text: string): boolean { return /\S{300,}/.test(text) || /([^\n])\1{60,}/u.test(text); }

// Token counts are remembered (the same lines are counted more than once while
// a reply is prepared), and every few tokenizer requests the script pauses for
// a timer tick. A long unbroken run of back-to-back requests to NovelAI stacks
// up inside the script engine until it runs out of call stack.
var _tokenCountMemo = new Map<string, number>();
var _hostCallStreak = 0;
async function hostBreather(): Promise<void> {
    if (++_hostCallStreak % 12 !== 0) return;
    await new Promise<void>(r => { api.v1.timers.setTimeout(() => r(), 0); });
}
async function encodeCountRaw(text: string, model: string): Promise<number> {
    const key = text.length <= 600 ? model + "\u0000" + text : "";
    if (key) {
        const hit = _tokenCountMemo.get(key);
        if (hit !== undefined) return hit;
    }
    await hostBreather();
    const n = (await api.v1.tokenizer.encode(text, model)).length;
    if (key) {
        if (_tokenCountMemo.size > 4000) _tokenCountMemo.clear();
        _tokenCountMemo.set(key, n);
    }
    return n;
}

async function countTokens(text: string, model: string): Promise<number> {
    if (!text || !text.trim()) return 0;
    if (text.length <= TOKEN_COUNT_CHUNK_CHARS && !hasUnbrokenBlob(text)) {
        try { return await encodeCountRaw(text, model); }
        catch (e) { return estimateTokenCount(text); }
    }
    let total = 0, pos = 0, measured = 0;
    while (pos < text.length && measured < TOKEN_COUNT_EXACT_CHARS) {
        let end = Math.min(text.length, pos + TOKEN_COUNT_CHUNK_CHARS);
        if (end < text.length) {
            const nl = text.lastIndexOf("\n", end);
            if (nl > pos + TOKEN_COUNT_CHUNK_CHARS / 2) end = nl + 1;
        }
        const piece = text.slice(pos, end);
        if (hasUnbrokenBlob(piece)) total += estimateTokenCount(piece);
        else {
            try { total += await encodeCountRaw(piece, model); }
            catch (e) { total += estimateTokenCount(piece); }
        }
        measured += piece.length;
        pos = end;
    }
    if (pos < text.length) {
        const perChar = measured > 0 ? total / measured : 1 / 3.2;
        total += Math.ceil((text.length - pos) * perChar);
    }
    return total;
}

// Text shapes that can crash the tokenizer even when short: one character or
// a short unit repeated hundreds of times ("hahahaha…", "!!!!!!", a row of
// box-drawing or emoji, a model stuck in a loop), and long unbroken runs.
function sanitizeForTokenizer(text: string): string {
    if (!text) return text;
    return text
        .replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+\/=]{100,}/gi, "[image]")
        .replace(/([^\n])\1{30,}/gu, (_m, ch) => String(ch).repeat(30))
        .replace(/([^\n]{2,8}?)\1{15,}/gu, (_m, unit) => String(unit).repeat(15))
        .replace(/\S{300,}/g, m => m.slice(0, 120) + "\u2026");
}

