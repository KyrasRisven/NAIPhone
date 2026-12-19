// ── Messenger: reply hygiene ────────────────────────────────────────────────
//
// Two things a model writes that must never become messages.

// Reasoning that escaped its tags. parseCoTFromModelReply removes a CLOSED
// <think>…</think>; Xialong regularly opens one and never closes it, or writes
// planning notes ("*Context:**", "The user wants me to…") with no tags at all.
// Left in, each line became its own bubble.
function scrubLeakedReasoning(text: string): string {
    let t = text || "";
    // Well-formed reasoning blocks first.
    t = t.replace(/<\s*(think|thinking|reasoning|redacted_thinking)\s*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "");
    // A close tag with no open tag: everything before the last unmatched close tag is reasoning.
    const closeRe = /<\s*\/\s*(?:think|thinking|reasoning|redacted_thinking)\s*>/gi;
    let lastCloseEnd = -1, cm: RegExpExecArray | null;
    while ((cm = closeRe.exec(t)) !== null) lastCloseEnd = cm.index + cm[0].length;
    if (lastCloseEnd !== -1) t = t.slice(lastCloseEnd);
    const hadOpenThink = /<\s*(?:think|thinking|reasoning|redacted_thinking)\s*>/i.test(t);
    // An unclosed reasoning tag: drop everything from the tag onward (handles multi-paragraph truncated thoughts).
    t = t.replace(/<\s*(?:think|thinking|reasoning|redacted_thinking)\s*>[\s\S]*$/i, "");
    t = t.replace(/<\s*\/?\s*(?:think|thinking|reasoning|redacted_thinking)\s*\/?\s*>/gi, "");

    const meta = /^\**\s*(context|note|notes|analysis|plan|planning|reasoning|instructions?|thoughts?|response|reply|output|message)\s*\**\s*[:：]?\s*\**\s*$/i;
    const narrates = /^(the user|the player|i need to|i should|i will write|let me|okay,? so|now i|as \w+,? i (?:should|need|will))\b/i;

    const kept: string[] = [];
    for (const line of t.split("\n")) {
        const l = line.trim();
        if (meta.test(l)) continue;
        // Narrated planning is only dropped when there was a reasoning block —
        // "let me know" is an ordinary text, and stripping it everywhere would
        // eat real messages.
        if (hadOpenThink && narrates.test(l)) continue;
        kept.push(line);
    }
    return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Last resort for a reply the header clean-up reduced to nothing: drop one
// leading speaker header ("[Name (09:05):]", "【Name】", "**Name**:",
// "Name (09:05):") and keep the rest, if there is any real text in it.
// 9.1.11: names = the other speakers. What they "say" after it is not part of this message.
function salvageStrippedReply(text: string, names: string[] = []): string {
    let t = stripWrappingQuotes(String(text || ""));
    const bracket = t.match(/^\s*[\[\u3010]\s*[^\]\u3011\n]{1,50}[\]\u3011]\s*/);
    if (bracket) t = t.slice(bracket[0].length);
    else {
        const colon = t.match(/^\s*\*{0,2}[^\n:\uff1a]{1,40}?\*{0,2}\s*(?:\(\d{1,2}:\d{2}\))?\s*[:\uff1a]\s*/);
        if (colon) t = t.slice(colon[0].length);
    }
    t = t.trim();
    const next = t.search(/\n\s*\u3010[^\u3011\n]{1,50}\u3011/);
    if (next !== -1) t = t.slice(0, next);
    t = truncateAtSpeaker(t, names).trim();
    return /[\p{L}\p{N}]/u.test(t) ? t : "";
}

// 9.1.11: removes the quotation marks around a whole reply, and a single one that was never closed.
// A quoted word at the start or the end, or an inch mark, stays.
function stripWrappingQuotes(text: string): string {
    const t = String(text || "").trim();
    const n = (t.match(/"/g) || []).length;
    if (n === 2 && t.length > 2 && t[0] === '"' && t[t.length - 1] === '"') return t.slice(1, -1).trim();
    if (n === 1 && t[0] === '"') return t.slice(1).trim();
    if (n === 1 && t[t.length - 1] === '"' && !/\d"$/.test(t)) return t.slice(0, -1).trim();
    return t;
}

// 9.1.11: the lorebook keys that are a name of this character ("Annie" for "Annie Smith").
// Any other key ("coffee") can start a normal line, so it is no speaker.
function speakerNameKeys(names: string[], keys: string[]): string[] {
    const full = names.map(n => String(n || "").trim().toLowerCase()).filter(Boolean);
    const words = full.join(" ").split(/[\s,.()]+/).filter(w => w.length >= 2 && !NAME_LEAD_RE.test(w));
    return (keys || []).map(k => String(k || "").trim()).filter(k => {
        const l = k.toLowerCase();
        return !!l && (full.indexOf(l) !== -1 || l.split(/\s+/).some(w => words.indexOf(w) !== -1));
    });
}

// 9.1.11: true for the inside of an old [picture prompt]. "[seriously]" is normal text.
function looksLikePictureTags(inner: string): boolean {
    const t = String(inner || "");
    return /rating\s*:|\bnsfw\b|\b\d\+?(?:girl|boy|other)s?\b|\bno humans\b/i.test(t) || (t.match(/,/g) || []).length >= 3;
}

// Cut the reply at the first line written as someone else. Once a model writes
// "Mike (09:05): won't be.", everything after it is the model imagining the
// conversation forward — including her answer to a message you never sent.
// Truncating, rather than dropping that one line, removes the answer too.
function truncateAtSpeaker(text: string, names: string[]): string {
    const ns = Array.from(new Set((names || []).map(x => (x || "").trim()).filter(Boolean)));
    if (!ns.length) return text;
    const esc = escapeRegExp;
    const re = new RegExp(
        "^\\s*[\\[\u3010*]*\\s*(?:" + ns.map(esc).join("|") + ")\\s*[*\\]\u3011]*\\s*"
        + "(?:\\(\\s*\\d{1,2}:\\d{2}\\s*\\))?\\s*[*\\]\u3011]*\\s*[:：]", "i");
    // 9.1.11: also the header form of groups, which has no colon.
    const head = new RegExp("^\\s*\u3010\\s*(?:" + ns.map(esc).join("|") + ")\\s*\u3011", "i");
    const lines = (text || "").split("\n");
    for (let k = 0; k < lines.length; k++) {
        if (re.test(lines[k]) || head.test(lines[k])) {
            // A reply that OPENS as the player is nothing but an invented turn;
            // returning empty lets the retry loop roll again.
            return lines.slice(0, k).join("\n").trim();
        }
    }
    return text;
}

function parseXialongSpeakerHeaderLine(line: string, knownSpeakers: string[]): { speaker: string; body: string } | null {
    const trimmed = (line || "").trim();
    if (!trimmed) return null;

    const bracketTime = trimmed.match(/^\[\s*(.{1,50}?)\s*\(\d{1,2}:\d{2}\)\s*[:：]\s*\]\s*(.*)$/);
    if (bracketTime) {
        return { speaker: bracketTime[1].trim(), body: (bracketTime[2] || "").trim() };
    }

    const bracketColon = trimmed.match(/^\[\s*(.{1,50}?)\s*[:：]\s*\]\s*(.*)$/);
    if (bracketColon) {
        const speaker = bracketColon[1].trim();
        if (/^(rating|emotion|subject_tags|scene_desc|angle|location_tags)$/i.test(speaker)) return null;
        if (!xialongSpeakerNameMatches(speaker, knownSpeakers)) return null;
        return { speaker, body: (bracketColon[2] || "").trim() };
    }

    const timeColon = trimmed.match(/^(.{1,50}?)\s*\(\d{1,2}:\d{2}\)\s*[:：]\s*(.*)$/);
    if (timeColon) {
        const speaker = timeColon[1].trim();
        if (/^(rating|emotion|subject_tags|scene_desc|angle|location_tags)$/i.test(speaker)) return null;
        if (!xialongSpeakerNameMatches(speaker, knownSpeakers)) return null;   // "dinner (19:30): bring wine"
        return { speaker, body: (timeColon[2] || "").trim() };
    }

    const plainColon = trimmed.match(/^(.{1,50}?)\s*[:：]\s*(.*)$/);
    if (plainColon) {
        const speaker = plainColon[1].trim();
        if (/^(rating|emotion|subject_tags|scene_desc|angle|location_tags)$/i.test(speaker)) return null;
        if (!xialongSpeakerNameMatches(speaker, knownSpeakers)) return null;
        return { speaker, body: (plainColon[2] || "").trim() };
    }

    return null;
}

/** Removes leaked speaker-marker lines (header-only) from message body. */
function stripXialongLeakedSpeakerMarkers(text: string, knownSpeakers: string[]): string {
    const lines = (text || "").split(/\r?\n/);
    const out: string[] = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
            if (out.length > 0 && out[out.length - 1] !== "") out.push("");
            continue;
        }
        const header = parseXialongSpeakerHeaderLine(trimmed, knownSpeakers);
        if (header) {
            if (header.body) out.push(header.body);
            continue;
        }
        out.push(line);
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Removes leading/trailing [bracket] artifacts unless one is a Xialong speaker marker. */
function stripLeadingBracketArtifact(text: string, knownSpeakers: string[]): string {
    let result = (text || "").trim();
    const trimmedBlocks: string[] = [];

    // An image prompt is NOT an artifact. Xialong often wraps its prompt in
    // square brackets, and both loops below used to delete any [...] block at
    // either end of the reply — which silently threw the picture away.
    const _isPromptBlock = (b: string) =>
        /[\u2997\u2998\u27ec\u27ed]/.test(b) || /^\[\s*rating\s*:/i.test(b);

    while (true) {
        const match = result.match(/^(\[[^\]]*\])\s*/);
        if (!match) break;
        const block = match[1];
        if (_isPromptBlock(block)) break;
        if (parseXialongSpeakerHeaderLine(block, knownSpeakers)) break;
        trimmedBlocks.push(block);
        result = result.slice(match[0].length).trimStart();
    }

    while (true) {
        const match = result.match(/\s*(\[[^\]]*\])\s*$/);
        if (!match) break;
        const block = match[1];
        if (_isPromptBlock(block)) break;
        if (parseXialongSpeakerHeaderLine(block, knownSpeakers)) break;
        trimmedBlocks.push(block);
        result = result.slice(0, result.length - match[0].length).trimEnd();
    }

    if (trimmedBlocks.length > 0) {
        api.v1.ui.toast(`Trimmed suffix:\n${trimmedBlocks.join("\n")}`, { type: "info" });
    }
    return result;
}

function parseXialongMessengerSpeakerSegments(text: string, knownSpeakers: string[]): XialongSpeakerSegment[] | null {
    const lines = (text || "").split(/\r?\n/);
    const segments: XialongSpeakerSegment[] = [];
    let current: XialongSpeakerSegment | null = null;
    let sawHeader = false;

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
            if (current) current.text = current.text ? `${current.text}\n` : current.text;
            continue;
        }
        const header = parseXialongSpeakerHeaderLine(trimmed, knownSpeakers);
        if (header) {
            sawHeader = true;
            if (current) segments.push(current);
            current = { speaker: header.speaker, text: header.body };
        } else if (current) {
            current.text = current.text ? `${current.text}\n${trimmed}` : trimmed;
        } else {
            return null;
        }
    }
    if (current) segments.push(current);
    if (!sawHeader || segments.length === 0) return null;
    return segments.map(seg => ({
        speaker: seg.speaker,
        text: stripLeadingBracketArtifact(stripXialongLeakedSpeakerMarkers(seg.text, knownSpeakers), knownSpeakers)
    }));
}

type XialongQueueFilterResult = {
    segments: XialongSpeakerSegment[];
    removedCount: number;
    reasonLabels: string[];
    firstIsPlayer: boolean;
};

function xialongMessageHasImagePrompt(text: string): boolean {
    const t = text || "";
    return t.includes("\u2997") || t.includes("\u27ec") || t.includes("\uFEFF[");
}

function filterXialongSpeakerQueue(
    segments: XialongSpeakerSegment[],
    personaNames: string[]
): XialongQueueFilterResult {
    if (!segments.length) {
        return { segments: [], removedCount: 0, reasonLabels: [], firstIsPlayer: false };
    }

    if (xialongSpeakerNameMatches(segments[0].speaker, personaNames)) {
        return {
            segments: [],
            removedCount: segments.length,
            reasonLabels: ["player reply"],
            firstIsPlayer: true
        };
    }

    let personaCutAt = segments.length;
    for (let i = 0; i < segments.length; i++) {
        if (xialongSpeakerNameMatches(segments[i].speaker, personaNames)) {
            personaCutAt = i;
            break;
        }
    }

    const kept = segments.slice(0, personaCutAt);
    let removedCount = segments.length - kept.length;
    const reasonLabels: string[] = removedCount > 0 ? ["player reply"] : [];

    const out: XialongSpeakerSegment[] = [];
    let sawPrompt = false;
    for (let i = 0; i < kept.length; i++) {
        const seg = kept[i];
        const hasPrompt = xialongMessageHasImagePrompt(seg.text);
        if (sawPrompt && hasPrompt) {
            removedCount += kept.length - i;
            if (!reasonLabels.includes("duplicate prompt")) reasonLabels.push("duplicate prompt");
            break;
        }
        out.push(seg);
        if (hasPrompt) sawPrompt = true;
    }

    return { segments: out, removedCount, reasonLabels, firstIsPlayer: false };
}

function xialongMessengerStaggerDelayMs(text: string): number {
    const len = (text || "").length;
    let delay = 1000 + len * 30;
    if (xialongMessageHasImagePrompt(text)) delay += 2000;
    return delay;
}

function logXialongChainTrimRawReply(rawModelReply: string, removedCount: number, reasonLabels: string[]): void {
    if (removedCount <= 0) return;
    const reasons = reasonLabels.length ? reasonLabels.join(", ") : "unknown";
    api.v1.log(
        `Xialong chain trim (${removedCount} removed, ${reasons}) — raw model reply:\n\n` +
        (rawModelReply || "<empty>")
    );
}

/** Collect graphic emojis and ((...)) emoticons from the last NPC messages for ban-word hints. */
function collectRecentNpcEmoticonBans(history: ChatMessage[], personaId = "", maxMessages = 2): string[] {
    const bans = new Set<string>();
    let found = 0;
    for (let i = history.length - 1; i >= 0 && found < maxMessages; i--) {
        const msg = history[i];
        if (!msg || msg.senderId === PROTAGONIST_ID || msg.senderId === personaId || msg.senderId === SYSTEM_ID) continue;
        found++;
        const text = getActiveMsgText(msg);
        const emojiMatches = text.match(/\p{Extended_Pictographic}+/gu) || [];
        for (const e of emojiMatches) bans.add(e);
        const kaomojiMatches = text.match(/\(\([^)]*\)\)/g) || [];
        for (const k of kaomojiMatches) bans.add(k);
    }
    return [...bans];
}

/** When false, keyword-matched lorebooks activate only from chat/scrollr text — not contact entry bodies. */

