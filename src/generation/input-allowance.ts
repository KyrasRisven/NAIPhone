// ── Generation: input allowance ─────────────────────────────────────────────
// 8.50.0: NovelAI gives scripts an input allowance (about twice the context size
// every 6 minutes, refilled only after you interact). Only tokens that differ from
// the start of an earlier prompt count. When a generation would not fit, wait for
// the allowance instead of failing with "Insufficient input token budget".
const _rawGenerate = api.v1.generate.bind(api.v1);
let _budgetToastAt = 0;
function inputAllowance(): number {
    try { const sc: any = (api.v1 as any).script; return typeof sc?.getAllowedInput === "function" ? Number(sc.getAllowedInput()) : Infinity; } catch { return Infinity; }
}
// Background posts and texts are skipped while the allowance is low, so your own replies get it.
function inputAllowanceLow(): boolean { return inputAllowance() < 6000; }
async function waitForInputAllowance(messages: any[], need0?: number): Promise<void> {
    const sc: any = (api.v1 as any).script;
    if (!sc || typeof sc.getAllowedInput !== "function") return;
    let need = need0 || 0;
    if (!need) { try { need = Number(await sc.countUncachedInputTokens(messages)) || 0; } catch { return; } }
    let have = 0;
    try { have = Number(await sc.getAllowedInput()) || 0; } catch { return; }
    if (need > 0) api.v1.log(`[Budget] ${need} new input tokens (allowance left: ${have})`);
    if (need <= 0 || have >= need) return;
    let ms = 0;
    try { ms = Number(await sc.getTimeUntilAllowedInput(need)) || 0; } catch {}
    const secs = Math.max(1, Math.round(ms / 1000));
    api.v1.log(`[Budget] this generation needs ${need} new input tokens, ${have} left. Waiting ~${secs}s.`);
    if (Date.now() - _budgetToastAt > 15000) {
        _budgetToastAt = Date.now();
        api.v1.ui.toast(`NovelAI's script allowance is used up for now (needs ${need}, ${have} left). The reply will send by itself in about ${secs >= 60 ? Math.ceil(secs / 60) + " min" : secs + "s"}. NovelAI only refills it after you tap something.`, { type: "warning" });
    }
    await Promise.race([
        sc.waitForAllowedInput(need),
        new Promise<void>(r => { api.v1.timers.setTimeout(() => r(), 7 * 60 * 1000); })
    ]);
}
async function budgetGenerate(messages: any, params?: any, ...rest: any[]): Promise<any> {
    try { await waitForInputAllowance(messages); } catch (e) {}
    try {
        return await (_rawGenerate as any)(messages, params, ...rest);
    } catch (e: any) {
        const m = String((e && (e.message || e)) || "").match(/Insufficient input token budget\. Uncached tokens: (\d+), Available: (\d+)/i);
        if (!m) throw e;
        await waitForInputAllowance(messages, Number(m[1]));
        return await (_rawGenerate as any)(messages, params, ...rest);
    }
}

// Generation that survives a tokenizer crash (8.28.2).
//   1. try as-is
//   2. on a stack-overflow error: sanitize every message and retry
//   3. still failing: test each line against the tokenizer, drop the lines
//      that crash it (and log them), retry once more
async function generateChatSafely(messages: any[], params: any, model: string): Promise<any> {
    const isStackError = (e: any) => /call stack|stack size|RangeError/i.test(String((e && (e.message || e.name)) || e));
    try {
        return await routedGenerate(messages, params);
    } catch (e1) {
        if (!isStackError(e1)) throw e1;
        api.v1.error("[Chat] tokenizer crashed on this chat's text; retrying with cleaned text", e1);
    }
    for (const m of messages) {
        if (m && typeof m.content === "string") m.content = sanitizeForTokenizer(m.content);
    }
    try {
        return await routedGenerate(messages, params);
    } catch (e2) {
        if (!isStackError(e2)) throw e2;
    }
    let dropped = 0;
    for (const m of messages) {
        if (!m || typeof m.content !== "string") continue;
        const lines = m.content.split("\n");
        const kept: string[] = [];
        for (const line of lines) {
            if (!line.trim()) { kept.push(line); continue; }
            try {
                await api.v1.tokenizer.encode(line, model);
                kept.push(line);
            } catch (e) {
                dropped++;
                const codes = Array.from(line.slice(0, 40) as string).map((c: string) => "U+" + (c.codePointAt(0) as number).toString(16).toUpperCase()).join(" ");
                api.v1.error(`[Chat] this line crashes the tokenizer and was left out (${line.length} chars): ${line.slice(0, 200)}`, codes);
            }
        }
        m.content = kept.join("\n");
    }
    if (dropped > 0) api.v1.ui.toast(`${dropped} line${dropped === 1 ? "" : "s"} in this chat could not be read and ${dropped === 1 ? "was" : "were"} skipped. Details are in the console.`, { type: "warning" });
    return await routedGenerate(messages, params);
}


// Share of the usable context that lorebook text may take. The rest is for the
// conversation, the story and instructions.
var _loreCapNoticed = new Set<string>();

// Keeps lore blocks until the budget is used. 9.1.6: the blocks named in
// firstHeaders (the chat's own characters) are kept first. Before, blocks were
// kept in the order added: Memory, Author's Note, Always On entries, and only
// then the contact. So a full budget dropped the contact's own entry. Kept
// blocks still go out in their first order. A first block that is too big on its
// own is cut to fit, at a paragraph or sentence break.
async function capLoreTextToBudget(loreText: string, model: string, capTokens: number, firstHeaders?: string[]): Promise<{ text: string; tokens: number; note: string }> {
    const total = await countTokens(loreText, model);
    if (total <= capTokens) return { text: loreText, tokens: total, note: "" };
    const blocks = loreText.split(/\n(?=--- [^\n]+ ---\n|### [^\n]+\n)/).filter(b => b.trim());
    const headerOf = (b: string) => {
        const m = b.match(/^\s*(?:--- ([^\n]+) ---|### ([^\n]+))\n/);
        return m ? (m[1] || m[2] || "") : "";
    };
    const first = new Set((firstHeaders || []).filter(Boolean));
    const order: number[] = [];
    for (let i = 0; i < blocks.length; i++) if (first.has(headerOf(blocks[i]))) order.push(i);
    for (let i = 0; i < blocks.length; i++) if (!first.has(headerOf(blocks[i]))) order.push(i);
    const kept: { i: number; text: string }[] = [];
    const dropped: string[] = [];
    let used = 0, cutName = "";
    for (let n = 0; n < order.length; n++) {
        const i = order[n];
        const block = blocks[i];
        const t = await countTokens(block, model);
        if (used + t <= capTokens) { kept.push({ i, text: block }); used += t; continue; }
        if (!kept.length) {
            // The first block is over budget alone: keep as much of its start as fits.
            const perTok = block.length / Math.max(1, t);
            const room = Math.max(600, capTokens - used);
            let cut = block.slice(0, Math.max(500, Math.floor(room * perTok * 0.95)));
            const brk = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(". "));
            if (brk > cut.length * 0.6) cut = cut.slice(0, brk + 1);
            cut = cut.trimEnd() + "\n[\u2026]";
            kept.push({ i, text: cut });
            used += await countTokens(cut, model);
            cutName = headerOf(block) || "lorebook";
            for (let r = n + 1; r < order.length; r++) dropped.push(headerOf(blocks[order[r]]));
            break;
        }
        dropped.push(headerOf(block));
    }
    kept.sort((a, b) => a.i - b.i);
    const parts: string[] = [];
    // 9.1.6: the note names the cut block. It used to blame the contact's entry even when Memory was cut.
    if (cutName) parts.push(`"${cutName}" is too long to send whole, so only the first part is used`);
    if (dropped.length) {
        const names = dropped.filter(Boolean).slice(0, 3).map(d => `"${d}"`).join(", ");
        parts.push(`${dropped.length} block${dropped.length === 1 ? " was" : "s were"} left out to fit${names ? " (" + names + (dropped.length > 3 ? ", \u2026" : "") + ")" : ""}`);
    }
    const note = parts.length ? "Lorebook trimmed: " + parts.join("; ") + "." : "";
    return { text: (kept.length ? "\n" : "") + kept.map(k => k.text).join("\n"), tokens: used, note };
}

// Inline image data and other giant unbroken runs have no business in a text
// prompt: they cost thousands of tokens and can crash the tokenizer outright.
function scrubBlobsForGeneration(text: string): string {
    if (!text || text.length < 1500) return text;
    return text
        .replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+\/=]{200,}/gi, "[image]")
        .replace(/\S{2000,}/g, "[data removed]");
}

// 9.1.11: cuts several chats to a token limit. Each one keeps its header and its newest lines.
// Before, all chats were one text and the oldest lines went first, so the header was the first to go.
async function trimChatsToTokenLimit(chats: { head: string; lines: string[] }[], model: string, limitTokens: number): Promise<string> {
    if (!chats.length || limitTokens <= 0) return "";
    const text = (c: { head: string; lines: string[] }) => `${c.head}\n${c.lines.join("\n")}\n`;
    const all = chats.map(text).join("");
    if (await countTokens(all, model) <= limitTokens) return all.trim();
    const sized: { i: number; tokens: number }[] = [];
    for (let i = 0; i < chats.length; i++) sized.push({ i, tokens: await countTokens(text(chats[i]), model) });
    sized.sort((a, b) => a.tokens - b.tokens);   // a short chat leaves the rest of its share to the long ones
    const out: string[] = chats.map(() => "");
    let left = limitTokens;
    for (let k = 0; k < sized.length; k++) {
        const c = chats[sized[k].i];
        const share = Math.floor(left / (sized.length - k));
        if (sized[k].tokens <= share) { out[sized[k].i] = text(c); left -= sized[k].tokens; continue; }
        let used = await countTokens(c.head + "\n", model);
        const kept: string[] = [];
        for (let n = c.lines.length - 1; n >= 0; n--) {
            const t = await countTokens(c.lines[n] + "\n", model);
            if (used + t > share) break;
            kept.unshift(c.lines[n]);
            used += t;
        }
        if (!kept.length) continue;
        out[sized[k].i] = `${c.head}\n${kept.join("\n")}\n`;
        left -= used;
    }
    return out.join("").trim();
}

// 9.1.6: the end of the story as plain text, for the lorebook key scan in chats.
// No token counting, so it stays cheap. The story part of a chat prompt is cut
// later, after the lore, so the scan cannot use that exact text.
async function getStoryTailText(maxChars: number): Promise<string> {
    try {
        const sectionIds = await api.v1.document.sectionIds();
        if (!sectionIds.length) return "";
        const from = sectionIds[Math.max(0, sectionIds.length - 60)];
        const sections = await api.v1.document.scan(undefined, { from });
        let out = "";
        for (let i = sections.length - 1; i >= 0 && out.length < maxChars; i--) {
            const t = sections[i].section.text;
            if (t && t.trim()) out = t + "\n" + out;
        }
        return out.length > maxChars ? out.slice(out.length - maxChars) : out;
    } catch { return ""; }
}

// Extracts the most recent paragraphs from the main story document up to maxTokens.
// Scans backward from the end so the freshest text is always included first.
async function getStoryContextTokens(maxTokens: number, model: string): Promise<string> {
    if (maxTokens <= 0) return "";
    const sectionIds = await api.v1.document.sectionIds();
    if (sectionIds.length === 0) return "";

    const estimatedParagraphsNeeded = Math.ceil(maxTokens / 15) + 20;
    const startIndex = Math.max(0, sectionIds.length - estimatedParagraphsNeeded);
    const fromSectionId = sectionIds[startIndex];
    const sections = await api.v1.document.scan(undefined, { from: fromSectionId });
    
    let accumulatedText = "";
    let currentTokens = 0;
    
    for (let i = sections.length - 1; i >= 0; i--) {
        const text = sections[i].section.text;
        if (!text || !text.trim()) continue;
        const tokenCount = await countTokens(text, model);
        if (currentTokens + tokenCount > maxTokens) {
            // 9.1.11: the newest paragraph alone is too long: keep its end, or the prompt has no story at all.
            if (!accumulatedText) {
                let tail = text;
                let n = tokenCount;
                for (let cut = 0; n > maxTokens && cut < 6; cut++) {
                    tail = tail.slice(-Math.max(1, Math.floor(tail.length * maxTokens / n * 0.95)));
                    n = await countTokens(tail, model);
                }
                if (n <= maxTokens) accumulatedText = tail.replace(/^\S*\s+/, "");
            }
            break;
        }
        accumulatedText = text + "\n\n" + accumulatedText;
        currentTokens += tokenCount;
    }
    return accumulatedText.trim();
}


