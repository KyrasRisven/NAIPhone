// ── Messenger: reply parsing & Xialong cleanup ──────────────────────────────

// 9.1.1: me: and re: are anchored to the start of the message. Unanchored, they
// matched inside ordinary text ("I'm here :)" contains "re :", "score: 5"), so the
// message was swallowed and the persona replied instead.
function userMessageRequestsPersonaReply(userMessage: string | null | undefined): boolean {
    return !!(userMessage && /^\s*me\s*:/i.test(userMessage));
}

function userMessageRequestsPersonaRegen(userMessage: string | null | undefined): boolean {
    return !!(userMessage && /^\s*re\s*:/i.test(userMessage));
}


function extractPersonaDirectiveHint(userMessage: string): string {
    const reMatch = userMessage.match(/^\s*re\s*:\s*([\s\S]*)/i);
    if (reMatch) return (reMatch[1] || "").trim();
    const meMatch = userMessage.match(/^\s*me\s*:\s*([\s\S]*)/i);
    if (meMatch) return (meMatch[1] || "").trim();
    return "";
}

// 9.1.11: only when nobody answered it yet. The new text goes to the end of the chat, so a redo of
// an older message left its answers without a question.
function lastPersonaMessageId(thread: ChatMessage[], personaId: string): string {
    for (let i = thread.length - 1; i >= 0; i--) {
        const _from = thread[i]?.senderId;
        if (_from === personaId) return thread[i].id;
        if (_from && _from !== SYSTEM_ID && _from !== "system") return "";
    }
    return "";
}

function parseCoTFromModelReply(
    rawReply: string,
    options: { enableCoT: boolean; useFrozenThought: boolean }
): { message: string; thought?: string; partialFallback: boolean } {
    let replyText = (rawReply || "").trim();
    let extractedThought: string | undefined;
    let partialFallback = false;

    const deepSeekMatch = replyText.match(/<think>([\s\S]*?)<\/think>/i);
    if (!options.useFrozenThought && deepSeekMatch && options.enableCoT) {
        extractedThought = deepSeekMatch[1].trim();
    }
    replyText = replyText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

    const assignThought = (body: string, truncated: boolean) => {
        if (options.useFrozenThought || !options.enableCoT) return;
        const trimmed = body.trim();
        extractedThought = truncated && trimmed ? `${trimmed} [TRUNCATED]` : trimmed;
    };

    const stripFirstModernCoTBlock = (text: string): string =>
        text.replace(/⟅\s*THOUGHT\s*:\s*[\s\S]*?⟆/i, "").trim();

    let separated = false;
    const closedMatch = replyText.match(/⟅\s*THOUGHT\s*:\s*([\s\S]*?)⟆/i);
    if (closedMatch) {
        assignThought(closedMatch[1], false);
        replyText = stripFirstModernCoTBlock(replyText);
        separated = true;
    } else {
        const headerMatch = replyText.match(/⟅\s*THOUGHT\s*:\s*/i);
        if (headerMatch && headerMatch.index !== undefined) {
            const bodyStart = headerMatch.index + headerMatch[0].length;
            const body = replyText.slice(bodyStart);
            const closeIdx = body.indexOf("⟆");
            if (closeIdx !== -1) {
                assignThought(body.slice(0, closeIdx), false);
                replyText = body.slice(closeIdx + 1).trim();
                separated = true;
            } else {
                assignThought(body, true);
                replyText = replyText.slice(0, headerMatch.index).trim();
                separated = true;
            }
        }
    }

    if (!separated) {
        const legacyClosed = replyText.match(/\[\s*THOUGHT\s*:\s*([\s\S]*?)\]/i);
        if (legacyClosed) {
            assignThought(legacyClosed[1], false);
            replyText = replyText.replace(/\[\s*THOUGHT\s*:[\s\S]*?\]/i, "").trim();
            separated = true;
        } else {
            const legacyHeader = replyText.match(/\[\s*THOUGHT\s*:\s*/i);
            if (legacyHeader && legacyHeader.index !== undefined) {
                const bodyStart = legacyHeader.index + legacyHeader[0].length;
                const body = replyText.slice(bodyStart);
                const closeIdx = body.indexOf("]");
                if (closeIdx !== -1) {
                    assignThought(body.slice(0, closeIdx), false);
                    replyText = body.slice(closeIdx + 1).trim();
                    separated = true;
                } else {
                    assignThought(body, true);
                    replyText = replyText.slice(0, legacyHeader.index).trim();
                    separated = true;
                }
            }
        }
    }

    if (!separated && options.enableCoT && !options.useFrozenThought && !extractedThought) {
        const orphanClose = replyText.indexOf("⟆");
        if (orphanClose !== -1) {
            const orphanThought = replyText.slice(0, orphanClose).trim();
            if (orphanThought) {
                extractedThought = orphanThought;
                replyText = replyText.slice(orphanClose + 1).trim();
                partialFallback = true;
                separated = true;
            }
        }
    }

    if (separated && extractedThought) {
        const normThought = extractedThought.replace(/\s*\[TRUNCATED\]\s*$/i, "").trim();
        const orphanClose = replyText.indexOf("⟆");
        if (orphanClose !== -1 && orphanClose < Math.max(280, normThought.length * 2)) {
            const orphanPrefix = replyText.slice(0, orphanClose).trim();
            if (orphanPrefix && normThought && (
                normThought.startsWith(orphanPrefix) ||
                orphanPrefix.startsWith(normThought) ||
                orphanPrefix.startsWith(normThought.slice(0, Math.min(48, normThought.length)))
            )) {
                replyText = replyText.slice(orphanClose + 1).trim();
            }
        }
    }

    replyText = replyText
        .replace(/⟅\s*THOUGHT\s*:[\s\S]*?(?:⟆|$)/gi, "")
        .replace(/\[\s*THOUGHT\s*:[\s\S]*?(?:\]|$)/gi, "")
        .trim();
    replyText = replyText
        .replace(/^\s*(?:thought|мысль)\s*\]\s*/i, "")
        .replace(/^\s*\]\s*/, "")
        .trim();

    return { message: replyText, thought: extractedThought, partialFallback };
}

type XialongSpeakerSegment = { speaker: string; text: string };

function isXialongModelCode(modelCode: string): boolean {
    return modelCode === "xialong-v1";
}

function resolveModelCodeForFormatting(model?: string): string {
    const raw = (model || "").trim();
    if (!raw) return "";
    return mapModelDisplayNameToCode(raw) || raw;
}

/** Strips Xialong trailing meta lines such as "Emotion: excited". */
function stripXialongTrailingEmotion(text: string): string {
    return (text || "").replace(/\s*\n\s*Emotion\s*:\s*[^\n\r]+(?:\s*[^\n\r]*)*$/i, "").trimEnd();
}

/** Applies model-specific cleanup immediately after a raw model reply is received. */
function formatRawModelReply(raw: string, model?: string): string {
    const modelCode = resolveModelCodeForFormatting(model);
    if (!isXialongModelCode(modelCode)) return raw || "";
    return stripXialongTrailingEmotion(raw || "");
}

// 9.1.11: the whole text must be a known name. Before, a text whose first word only started
// like a name was taken for one ("same here: ..." with a character called Sam).
function xialongSpeakerNameMatches(candidate: string, knownNames: string[]): boolean {
    const norm = (x: string) => String(x || "").toLowerCase().replace(/[*_.\u3010\u3011]/g, " ").replace(/\s+/g, " ").trim();
    const n = norm(candidate);
    if (!n) return false;
    for (const raw of knownNames) {
        const k = norm(raw);
        if (!k) continue;
        if (n === k || n === norm(cleanNameForContext(raw))) return true;
        const first = k.split(" ")[0];
        if (n === first && first.length >= 2 && !NAME_LEAD_RE.test(first)) return true;
        // "Ann Smith" for a character who is only known as "Ann" (both words with a capital letter)
        if (n.split(" ")[0] === k && /^\S+ [^a-z\s]\S*$/.test(candidate.trim()) && candidate.trim() !== candidate.trim().toLowerCase()) return true;
    }
    return false;
}

// Xialong's image prompts, in the shape the rest of the pipeline expects.
//
// It knows the structure but not the characters: it wraps the whole prompt in
// [ ], or writes the base block as [rating:safe, …] or 【rating:safe, …】, and
// the character blocks as [Ash, red hair, …]. None of those were recognised as a
// prompt, so the picture either vanished or was generated from whatever text
// happened to survive. This only rewrites brackets it can identify with
// certainty — a base block starts with rating:, a character block follows one
// and names a known character — so ordinary bracketed text is left alone.
function normalizeXialongImagePrompt(text: string, knownNames: string[]): string {
    let t = text || "";

    // [⦗…⦘ ⟬…⟭] — the whole prompt wrapped.
    t = t.replace(/\[\s*(\u2997[\s\S]*?\u2998(?:\s*\u27ec[\s\S]*?\u27ed)*)\s*\]/g, "$1");

    const names = (knownNames || []).map(x => (x || "").trim().toLowerCase()).filter(Boolean);
    const OPEN = "[\\[\u3010(\u2985\u3016]";
    const CLOSE = "[\\]\u3011)\u2986\u3017]";
    const lines = t.split("\n");
    let afterBase = false;
    for (let k = 0; k < lines.length; k++) {
        const raw = lines[k].trim();
        if (/^\u2997/.test(raw)) { afterBase = true; continue; }
        if (/^\u27ec/.test(raw)) continue;

        const base = raw.match(new RegExp("^" + OPEN + "\\s*(rating\\s*:[^\\n]*?)\\s*" + CLOSE + "\\s*$", "i"));
        if (base) { lines[k] = "\u2997" + base[1].trim() + "\u2998"; afterBase = true; continue; }

        if (afterBase) {
            const ch = raw.match(new RegExp("^" + OPEN + "\\s*([^\\n]+?)\\s*" + CLOSE + "\\s*$"));
            if (ch) {
                let inner = ch[1].trim();
                const first = inner.replace(/^\u27e8|\u27e9.*$/g, "").split(",")[0].trim().toLowerCase();
                const named = /^\u27e8/.test(inner) || names.some(nm => nm && (first === nm || first.startsWith(nm)));
                if (named) {
                    if (!/^\u27e8/.test(inner)) {
                        const parts = inner.split(",");
                        inner = "\u27e8" + parts[0].trim() + "\u27e9" + (parts.length > 1 ? "," + parts.slice(1).join(",") : "");
                    }
                    lines[k] = "\u27ec" + inner + "\u27ed";
                    continue;
                }
            }
            // Anything else ends the prompt.
            if (raw) afterBase = false;
        }
    }
    return lines.join("\n");
}

// Texts, not letters. Xialong runs long when it is not stopped — every extra
// token budgeted for thinking it does not use goes into the message instead —
// so a reply is held to a few messages, each cut at a sentence. Prompt lines
// are never touched: shortening one corrupts the picture.
const XIALONG_MAX_MESSAGES = 4;
const XIALONG_MAX_MESSAGE_CHARS = 240;
const XIALONG_REPLY_BASE_TOKENS = 110;

// How many messages this reply should be.
//
// The first version kept up to four, and since Xialong always writes until its
// budget runs out, every reply came back at exactly four — the ceiling became
// the norm. People mostly send one text, sometimes two, occasionally a burst,
// and they answer a long message at more length than a one-word one. So the
// count is drawn, and weighted by what it is answering.
function pickXialongMessageCount(answering: string | null | undefined): number {
    const len = (answering || "").trim().length;
    // [one, two, three]
    const w = len === 0  ? [0.55, 0.33, 0.12]     // unprompted: a nudge, a follow-up
            : len < 40   ? [0.68, 0.26, 0.06]     // "ok" / "lol" / one line
            : len < 160  ? [0.50, 0.36, 0.14]
            :              [0.34, 0.40, 0.26];    // they wrote you a paragraph
    const r = Math.random();
    return r < w[0] ? 1 : r < w[0] + w[1] ? 2 : 3;
}

// Cut a degeneration loop where it starts.
//
// Xialong falls into a spiral of same-shaped sentences — "I am here. I will
// always be here. I am going to help you. I am going to save you." — and keeps
// going until the length cap stops it. That is not a character being intense;
// it is the model stuck. Two signs, either is enough:
//
//   a RUN   three or more consecutive short sentences opening the same way
//   an ECHO a three-word phrase appearing three or more times in one message
//
// The first two sentences of a run survive, because two can be emphasis. The
// third is where it stops being a person.
function cutRepetitionLoop(message: string): string {
    const m = (message || "").trim();
    if (m.length < 40) return m;
    const sents = m.match(/[^.!?\u2026]+(?:[.!?\u2026]+["\u201d')\]]*|$)/g)?.map(x => x.trim()).filter(Boolean) || [m];
    if (sents.length < 3) return m;

    const opener = (x: string) => {
        const w = x.toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean);
        return w.length ? w[0] : "";
    };

    // a run
    let cut = -1;
    for (let k = 0; k + 2 < sents.length; k++) {
        const o = opener(sents[k]);
        if (!o) continue;
        let len = 1;
        while (k + len < sents.length && opener(sents[k + len]) === o && sents[k + len].length < 70) len++;
        if (len >= 3 && sents[k].length < 70) { cut = k + 2; break; }
    }

    // an echo, if no run was found
    if (cut < 0) {
        const seen: Record<string, number> = {};
        for (let k = 0; k < sents.length; k++) {
            const w = sents[k].toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean);
            let hit = false;
            for (let j = 0; j + 2 < w.length; j++) {
                const g = w[j] + " " + w[j + 1] + " " + w[j + 2];
                seen[g] = (seen[g] || 0) + 1;
                if (seen[g] >= 3) hit = true;
            }
            if (hit) { cut = Math.max(1, k); break; }
        }
    }

    return cut < 0 ? m : sents.slice(0, cut).join(" ").trim();
}

function capXialongReplyLength(text: string, maxMessages: number = XIALONG_MAX_MESSAGES): string {
    const msgs: string[] = [];
    let count = 0, header = "";
    const prompt: string[] = [];
    let inPrompt = false;
    for (const line of (text || "").split("\n")) {
        const l = line.trim();
        if (/^[\u2997\u27ec]/.test(l) || /^\uFEFF\[/.test(l)) { inPrompt = true; prompt.push(line); continue; }
        if (inPrompt && !l) continue;
        if (inPrompt) { prompt.push(line); continue; }
        if (!l) continue;
        // Exempt ⟪...⟫ narration blurb lines so they do not consume the message cap.
        if (/^\u27ea/.test(l)) { if (header) { msgs.push(header); header = ""; } msgs.push(l); continue; }
        if (count >= maxMessages) continue;
        // 9.1.11: a 【Name】 line is no message. It goes in with the first text under it.
        if (/^\u3010[^\u3011]{1,50}\u3011$/.test(l)) { header = l; continue; }
        let m = cutRepetitionLoop(l);
        // A message that merely repeats an earlier one is the same loop spread
        // across bubbles.
        if (msgs.some(p => p.toLowerCase() === m.toLowerCase())) continue;
        if (m.length > XIALONG_MAX_MESSAGE_CHARS) {
            const cut = m.slice(0, XIALONG_MAX_MESSAGE_CHARS);
            const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "),
                                 cut.lastIndexOf(".\u201d"), cut.lastIndexOf("\u2026"));
            m = end > XIALONG_MAX_MESSAGE_CHARS * 0.4 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "") + "\u2026";
        }
        if (header) { msgs.push(header); header = ""; }
        msgs.push(m);
        count++;
    }
    return [...msgs, ...prompt].join("\n").trim();
}

