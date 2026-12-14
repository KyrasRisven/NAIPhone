// ── Messenger: lorebook keyword activation ──────────────────────────────────
const LOREBOOK_CASCADE_FROM_CONTACT_ENTRY = false;

function normalizeLorebookActivationKeys(keys: string[] | undefined): string[] {
    return (Array.isArray(keys) ? keys : [])
        .map(k => (k || "").replace(/^\/+|\/+$/g, "").trim().toLowerCase())
        .filter(Boolean);
}

function isLorebookActivationWordChar(ch: string): boolean {
    return /[\p{L}\p{N}]/u.test(ch);
}

/** True when key appears in scan as its own token (Unicode letter/digit boundaries). */
function lorebookActivationKeyMentionedInText(scan: string, key: string): boolean {
    if (!key || key.length <= 2) return false;
    let from = 0;
    while (from <= scan.length - key.length) {
        const idx = scan.indexOf(key, from);
        if (idx === -1) return false;
        const beforeOk = idx === 0 || !isLorebookActivationWordChar(scan[idx - 1]);
        const afterIdx = idx + key.length;
        const afterOk = afterIdx >= scan.length || !isLorebookActivationWordChar(scan[afterIdx]);
        if (beforeOk && afterOk) return true;
        from = idx + 1;
    }
    return false;
}

function lorebookEntryKeysMentionedInText(text: string, keys: string[]): boolean {
    const scan = (text || "").toLowerCase();
    if (!scan) return false;
    return keys.some(k => lorebookActivationKeyMentionedInText(scan, k));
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

