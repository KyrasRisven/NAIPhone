// ── Messenger: lorebook keyword activation ──────────────────────────────────
const LOREBOOK_CASCADE_FROM_CONTACT_ENTRY = false;

// 9.1.6: keys follow NovelAI's rules more closely. A key between slashes
// ("/Mik(e|ey)/i") is a regex. It used to lose its slashes and never match as
// plain text. Plain keys match inside words ("dragon" in "dragons") like NovelAI.
// Keys of 1-2 characters still need whole words, so "Al" does not match "also".
// 9.1.12: so do keys of 3-4 characters: "Tim" matched "time" and "Mark" matched "market", and the
// entry of that character went into the prompt. A plural or a possessive "s" is allowed ("cats").
// Other alphabets add endings to names, so there only the start of the word has to fit.
function normalizeLorebookActivationKeys(keys: string[] | undefined): string[] {
    return (Array.isArray(keys) ? keys : [])
        .map(k => {
            const t = (k || "").trim();
            return LORE_REGEX_KEY.test(t) ? t : t.replace(/^\/+|\/+$/g, "").trim().toLowerCase();
        })
        .filter(Boolean);
}

const LORE_REGEX_KEY = /^\/(.+)\/([a-z]*)$/;
const _loreKeyRegexCache = new Map<string, RegExp | null>();
// NovelAI regex keys are case-sensitive and take the flags i, s and m.
// 9.1.6: the u flag is dropped, because QuickJS mishandles it.
function loreKeyRegex(key: string): RegExp | null {
    if (_loreKeyRegexCache.has(key)) return _loreKeyRegexCache.get(key) || null;
    const m = key.match(LORE_REGEX_KEY);
    let re: RegExp | null = null;
    if (m) {
        const flags = (m[2] || "").replace(/[^ism]/g, "");
        try { re = new RegExp(m[1], flags); } catch { re = null; }
    }
    _loreKeyRegexCache.set(key, re);
    return re;
}

// 9.1.6: no u flag or \p{...} (QuickJS). A letter has an upper and a lower
// case form, which covers Latin, Greek and Cyrillic.
function isLorebookActivationWordChar(ch: string): boolean {
    return !!ch && (/[0-9_]/.test(ch) || ch.toLowerCase() !== ch.toUpperCase());
}

/** True when the lowercase key appears in the lowercase scan. Short keys, or all keys with wholeWord, need word edges. */
function lorebookActivationKeyMentionedInText(scan: string, key: string, wholeWord?: boolean): boolean {
    if (!key) return false;
    if (!wholeWord && key.length > 4) return scan.indexOf(key) !== -1;
    const _short = !wholeWord && key.length > 2;
    const _latin = /^[\x00-\x7f]*$/.test(key);
    let from = 0;
    while (from <= scan.length - key.length) {
        const idx = scan.indexOf(key, from);
        if (idx === -1) return false;
        const beforeOk = idx === 0 || !isLorebookActivationWordChar(scan[idx - 1]);
        const afterIdx = idx + key.length;
        const afterOk = (_short && !_latin) || afterIdx >= scan.length || !isLorebookActivationWordChar(scan[afterIdx])
            || (_short && scan[afterIdx] === "s" && !isLorebookActivationWordChar(scan[afterIdx + 1] || ""));
        if (beforeOk && afterOk) return true;
        from = idx + 1;
    }
    return false;
}

// keys come from normalizeLorebookActivationKeys. wholeWord is for name checks
// (image tags), where a key inside a longer word is not a match.
function lorebookEntryKeysMentionedInText(text: string, keys: string[], wholeWord?: boolean): boolean {
    const raw = text || "";
    if (!raw) return false;
    const scan = raw.toLowerCase();
    return keys.some(k => {
        if (LORE_REGEX_KEY.test(k)) { const re = loreKeyRegex(k); return !!re && re.test(raw); }
        return lorebookActivationKeyMentionedInText(scan, k, wholeWord);
    });
}

/** Append lorebook entries whose activation keys appear in scanText; skips ids already in addedIds. */
function forEachKeywordMatchedLorebook(
    scanText: string,
    allEntries: { id?: string; displayName?: string; text?: string; keys?: string[]; enabled?: boolean }[],
    addedIds: Set<string>,
    onMatch: (entry: { id?: string; displayName?: string; text?: string }) => boolean | void
): void {
    const scan = (scanText || "").trim();
    if (!scan) return;
    for (const e of allEntries) {
        const eid = e.id || "";
        if (!eid || eid === PROTAGONIST_ID || addedIds.has(eid)) continue;
        if (e.enabled === false) continue;
        const keys = normalizeLorebookActivationKeys(e.keys);
        if (!lorebookEntryKeysMentionedInText(scan, keys)) continue;
        if (!(e.text || "").trim()) continue;
        if (onMatch(e) !== false) addedIds.add(eid);
    }
}

