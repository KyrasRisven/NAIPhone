// ── Messenger: threads, awareness & names ───────────────────────────────────

// Quick emoji set for the Scrollr inline comment emoji picker (6-column grid)

// Returns the storage key for a thread. Groups use contactId directly; DMs sort both IDs so the key is order-independent.
function getThreadId(personaA: string, personaB: string, isGroup: boolean): string {
    if (isGroup) return personaB;
    return [personaA, personaB].sort().join('_');
}

function getGroupContactForThread(threadId: string, state: ChatStorage): ChatContact | undefined {
    return (state.contacts || []).find(c => c.isGroup && c.lorebookId === threadId);
}

function resolveDmThreadParticipantIds(threadId: string, state: ChatStorage): [string, string] | null {
    if (getGroupContactForThread(threadId, state)) return null;
    const pool = new Set<string>([PROTAGONIST_ID]);
    for (const c of (state.contacts || [])) {
        if (!c.isGroup) pool.add(c.lorebookId);
    }
    const ids = Array.from(pool);
    for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
            if (getThreadId(ids[i], ids[j], false) === threadId) return [ids[i], ids[j]];
        }
    }
    const senders = new Set<string>();
    for (const m of (state.threads[threadId] || [])) {
        if (m.senderId && m.senderId !== SYSTEM_ID) senders.add(m.senderId);
    }
    const sArr = Array.from(senders).sort();
    if (sArr.length >= 2 && getThreadId(sArr[0], sArr[1], false) === threadId) return [sArr[0], sArr[1]];
    return null;
}

/** Contact to open from Gallery "go to chat" for a thread that contains the image. */
function resolveGalleryContactIdForThread(threadId: string, state: ChatStorage): string {
    const group = getGroupContactForThread(threadId, state);
    if (group && group.inContacts !== false) return group.lorebookId;

    const pair = resolveDmThreadParticipantIds(threadId, state);
    if (!pair) return "";

    const personaId = state.currentPersonaId || PROTAGONIST_ID;
    const [a, b] = pair;
    const partnerId = a === personaId ? b : (b === personaId ? a : "");
    if (partnerId && partnerId !== personaId) {
        const partner = state.contacts.find(c => c.lorebookId === partnerId && !c.isGroup && c.inContacts !== false);
        if (partner) return partnerId;
    }

    for (const id of pair) {
        if (id === PROTAGONIST_ID || id === personaId) continue;
        const c = state.contacts.find(x => x.lorebookId === id && !x.isGroup && x.inContacts !== false);
        if (c && getThreadId(personaId, id, false) === threadId) return id;
    }
    return "";
}

function migrateChatsAwarenessEntryToThreadId(
    entryId: string,
    state: ChatStorage,
    currentPersonaId: string
): string | null {
    if ((state.threads[entryId] || []).length > 0) return entryId;
    const legacyContact = (state.contacts || []).find(c => c.lorebookId === entryId);
    if (!legacyContact) return null;
    const tid = getThreadId(currentPersonaId, legacyContact.lorebookId, !!legacyContact.isGroup);
    return (state.threads[tid] || []).length > 0 ? tid : null;
}

function normalizeChatsAwarenessToThreadIds(
    ids: string[],
    state: ChatStorage,
    currentPersonaId: string
): string[] {
    const out: string[] = [];
    for (const raw of normalizeAwarenessIds(ids)) {
        const tid = migrateChatsAwarenessEntryToThreadId(raw, state, currentPersonaId);
        if (tid && !out.includes(tid)) out.push(tid);
    }
    return out;
}

async function formatThreadAwarenessLabel(threadId: string, state: ChatStorage): Promise<string | null> {
    const messages = state.threads[threadId] || [];
    if (messages.length === 0) return null;
    const groupContact = getGroupContactForThread(threadId, state);
    if (groupContact) {
        const n = (groupContact.memberIds || []).length;
        const name = (groupContact.displayName || "").trim() || "Group";
        return `(${n}) ${name}`;
    }
    const pair = resolveDmThreadParticipantIds(threadId, state);
    if (!pair) return threadId;
    const nameA = await resolveDisplayName(pair[0]);
    const nameB = await resolveDisplayName(pair[1]);
    return `${nameA} ↭ ${nameB}`;
}

async function buildThreadAwarenessCandidates(
    state: ChatStorage,
    excludeThreadId: string
): Promise<Array<{ id: string; label: string }>> {
    const out: Array<{ id: string; label: string }> = [];
    const threadIds = Object.keys(state.threads || {})
        .filter(tid => tid && tid !== excludeThreadId)
        .sort();
    for (const tid of threadIds) {
        if ((state.threads[tid] || []).length === 0) continue;
        // 9.1.11: no chats with a deleted contact. The prompt leaves them out.
        if ((resolveDmThreadParticipantIds(tid, state) || []).some(id => isDeletedContact(state, id))) continue;
        const label = await formatThreadAwarenessLabel(tid, state);
        if (label) out.push({ id: tid, label });
    }
    return out;
}

// Resolves a lorebookId to a human-readable display name.
// Falls back through: protagonist name pref → contact record → lorebook entry → "Unknown".
// Lorebook entries, shared for two seconds. A single redraw asks for colours and
// names once per contact or message; each ask was a full lorebook read. Two
// seconds covers one redraw and is short enough that an edit shows up at once.
var _lorebookBriefCache: { at: number; p: Promise<any[]> } | null = null;
var _lorebookCategoriesBriefCache: { at: number; p: Promise<any[]> } | null = null;
function invalidateLorebookBriefCache(): void {
    _lorebookBriefCache = null;
    _lorebookCategoriesBriefCache = null;
}
async function getLorebookEntriesBrief(): Promise<any[]> {
    const now = Date.now();
    if (!_lorebookBriefCache || now - _lorebookBriefCache.at > 2000) {
        const p = (async () => {
            const r = await api.v1.lorebook.entries();
            return Array.isArray(r) ? r : [];
        })();
        _lorebookBriefCache = { at: now, p };
        p.catch(() => { _lorebookBriefCache = null; });
    }
    return _lorebookBriefCache.p;
}
async function getLorebookCategoriesBrief(): Promise<any[]> {
    const now = Date.now();
    if (!_lorebookCategoriesBriefCache || now - _lorebookCategoriesBriefCache.at > 2000) {
        const p = (async () => {
            const r = await api.v1.lorebook.categories();
            return Array.isArray(r) ? r : [];
        })();
        _lorebookCategoriesBriefCache = { at: now, p };
        p.catch(() => { _lorebookCategoriesBriefCache = null; });
    }
    return _lorebookCategoriesBriefCache.p;
}

async function resolveDisplayName(id: string): Promise<string> {
    if (id === PROTAGONIST_ID) {
        const state = await getChatState();
        const prefs = await getPrefs();
        const pContact = findPlayerSettingsContact(state, prefs.protagonistName);
        if (pContact && String(pContact.displayName || "").trim()) {
            return pContact.displayName;
        }
        return prefs.protagonistName || "Player";
    }
    if (id === SYSTEM_ID || id === 'system') return "System";

    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === id);
    if (contact && contact.displayName) return contact.displayName;

    try {
        const entries = await getLorebookEntriesBrief();
        const entry = entries.find(e => e.id === id);
        if (entry && entry.displayName) return entry.displayName;
    } catch(e) {}

    return "Unknown";
}

// Steps: strip bracket/paren groups → collapse non-letter runs to spaces → extract first name token.
// Examples: "~ Kate-O'Neill☕ (barber) ♥♥ [2]" → "Kate-O'Neill"
//           "~🌸 -=✧цукаса✧=-" → "цукаса"
//           "Konata✨ (ﾉ◕ヮ◕)ﾉ*:･ﾟ✧" → "Konata"
//           "Miyuki ✿ Takara" → "Miyuki"
//           "Lily🌸White" → "Lily"  (emoji between letters becomes space, take first word)
// 9.1.11: a title or "The" keeps the word after it ("Dr. Smith", "The Doctor"), initials stay
// together ("J.D."), and accents, vowel marks, digits and the curly apostrophe are part of the name.
const NAME_LEAD_RE = /^(?:the|dr|mr|mrs|ms|mx|miss|sir|lady|lord|madam|prof|professor|doctor|captain|capt|st|saint|king|queen|prince|princess|agent|officer|sister|brother|father|mother|uncle|aunt|old|big|little)$/i;
function cleanNameForContext(name: string): string {
    if (!name || !name.trim()) return name;
    // Step 1: remove content in () and [] with surrounding whitespace
    let s = name.replace(/\s*[\(\[][^\)\]]*[\)\]]\s*/g, ' ').trim();
    // Emoji selectors count as marks below, so they go first.
    s = s.replace(/[\uFE00-\uFE0F\u20E3]/g, '');
    // The dots of initials are kept as \u0001 until the end.
    s = s.replace(/(^|[^\p{L}\p{M}])((?:\p{L}\.){2,})/gu, (_m: string, a: string, b: string) => a + b.replace(/\./g, "\u0001"));
    // Step 2: every other character becomes a space ("Lily🌸White" → "Lily White")
    s = s.replace(/[^\p{L}\p{M}\p{Nd}\u002D\u0027\u2019\u0001]+/gu, ' ').trim();
    // Step 3: the words that are left, without hyphens or apostrophes at their ends
    const words = s.split(/\s+/).map(w => w.replace(/^[-'\u2019]+|[-'\u2019]+$/g, '')).filter(Boolean);
    const at = words.findIndex(w => /\p{L}/u.test(w));
    if (at === -1) {
        // Fallback: extract text from first bracket group in original name
        const bracketMatch = name.match(/[\(\[]([^\)\]]+)[\)\]]/);
        if (!words.length && bracketMatch) return bracketMatch[1].trim();
        return words[0] || name.trim();
    }
    let token = words[at];
    const next = words[at + 1];
    if (next && /\p{L}/u.test(next) && NAME_LEAD_RE.test(token)) {
        const dot = new RegExp("(?:^|\\s)" + escapeRegExp(token) + "\\.", "i").test(name) ? "." : "";
        token = `${token}${dot} ${next}`;
    }
    return token.replace(/\u0001/g, ".");
}

// 9.1.11: what cleanNameForContext gave before. A stored charId with this wrong short name is made again on load.
function oldCleanNameForContext(name: string): string {
    const s = String(name || "").replace(/\s*[\(\[][^\)\]]*[\)\]]\s*/g, ' ').trim().replace(/[^\p{L}\u002D\u0027]+/gu, ' ').trim();
    return (s.split(/\s+/)[0] || "").replace(/^[-']+|[-']+$/g, '') || String(name || "").trim();
}

function getFirstLetter(displayName: string): string {
    if (!displayName) return "?";

    // Normalize styled Unicode math letters (bold, italic, script, fraktur, double-struck, etc.)
    // to their ASCII equivalents before any other processing.
    // Ranges defined in Unicode Mathematical Alphanumeric Symbols (U+1D400–U+1D7FF).
    function normalizeMathLetter(cp: number): string | null {
        // Each block is 26 uppercase + 26 lowercase unless noted.
        // Bold:             U+1D400–U+1D419 (A–Z), U+1D41A–U+1D433 (a–z)
        // Italic:           U+1D434–U+1D44D (A–Z), U+1D44E–U+1D467 (a–z)  [h=U+210E exempt]
        // Bold Italic:      U+1D468–U+1D481 (A–Z), U+1D482–U+1D49B (a–z)
        // Script:           U+1D49C–U+1D4B5 (A–Z sparse), U+1D4B6–U+1D4CF (a–z sparse)
        // Bold Script:      U+1D4D0–U+1D4E9 (A–Z), U+1D4EA–U+1D503 (a–z)
        // Fraktur:          U+1D504–U+1D51C (A–Z sparse), U+1D51E–U+1D537 (a–z)
        // Double-struck:    U+1D538–U+1D550 (A–Z sparse), U+1D552–U+1D56B (a–z)
        // Bold Fraktur:     U+1D56C–U+1D585 (A–Z), U+1D586–U+1D59F (a–z)
        // Sans-serif:       U+1D5A0–U+1D5B9 (A–Z), U+1D5BA–U+1D5D3 (a–z)
        // Sans Bold:        U+1D5D4–U+1D5ED (A–Z), U+1D5EE–U+1D607 (a–z)
        // Sans Italic:      U+1D608–U+1D621 (A–Z), U+1D622–U+1D63B (a–z)
        // Sans Bold Italic: U+1D63C–U+1D655 (A–Z), U+1D656–U+1D66F (a–z)
        // Monospace:        U+1D670–U+1D689 (A–Z), U+1D68A–U+1D6A3 (a–z)
        const blocks: [number, number, number][] = [
            // [start_upper, start_lower, block_size=26]
            [0x1D400, 0x1D41A, 26], // Bold
            [0x1D434, 0x1D44E, 26], // Italic
            [0x1D468, 0x1D482, 26], // Bold Italic
            [0x1D4D0, 0x1D4EA, 26], // Bold Script
            [0x1D56C, 0x1D586, 26], // Bold Fraktur
            [0x1D5A0, 0x1D5BA, 26], // Sans-serif
            [0x1D5D4, 0x1D5EE, 26], // Sans Bold
            [0x1D608, 0x1D622, 26], // Sans Italic
            [0x1D63C, 0x1D656, 26], // Sans Bold Italic
            [0x1D670, 0x1D68A, 26], // Monospace
        ];
        for (const [su, sl] of blocks) {
            if (cp >= su && cp < su + 26) return String.fromCharCode(65 + (cp - su));   // A–Z
            if (cp >= sl && cp < sl + 26) return String.fromCharCode(97 + (cp - sl));   // a–z
        }
        // Sparse blocks (Script, Fraktur, Double-struck) — map by offset, gaps filled by Unicode
        // Script upper U+1D49C–U+1D4B5, lower U+1D4B6–U+1D4CF
        if (cp >= 0x1D49C && cp <= 0x1D4CF) {
            const off = cp - 0x1D49C;
            return off < 26
                ? String.fromCharCode(65 + off)
                : String.fromCharCode(97 + (off - 26));
        }
        // Fraktur upper U+1D504–U+1D51C, lower U+1D51E–U+1D537
        if (cp >= 0x1D504 && cp <= 0x1D537) {
            if (cp <= 0x1D51C) return String.fromCharCode(65 + (cp - 0x1D504));
            if (cp >= 0x1D51E) return String.fromCharCode(97 + (cp - 0x1D51E));
        }
        // Double-struck upper U+1D538–U+1D550, lower U+1D552–U+1D56B
        if (cp >= 0x1D538 && cp <= 0x1D56B) {
            if (cp <= 0x1D550) return String.fromCharCode(65 + (cp - 0x1D538));
            if (cp >= 0x1D552) return String.fromCharCode(97 + (cp - 0x1D552));
        }
        return null;
    }

    // Try cleaned name first (strips digits/emoji/symbols from the front)
    const cleaned = cleanNameForContext(displayName);
    const sources = cleaned ? [cleaned, displayName] : [displayName];
    for (const src of sources) {
        for (const char of src) {
            const cp = char.codePointAt(0) ?? 0;
            // Try math-letter normalization first (covers bold/italic/script/etc.)
            const normalized = normalizeMathLetter(cp);
            if (normalized) return normalized.toUpperCase();
            if (cp >= 0x1F000) continue;                     // emoji / misc symbols above BMP
            if (cp >= 0x2000 && cp <= 0x2BFF) continue;      // general punctuation, arrows, symbols
            if (cp >= 0xFE00 && cp <= 0xFE0F) continue;      // variation selectors
            if (cp >= 0x0030 && cp <= 0x0039) continue;      // ASCII digits 0-9
            if (cp >= 0xFF10 && cp <= 0xFF19) continue;      // fullwidth digits
            if (cp >= 0x3000 && cp <= 0x9FFF) return char.toUpperCase();  // CJK
            if (cp >= 0xAC00 && cp <= 0xD7AF) return char;               // Hangul
            if (/^\p{L}$/u.test(char)) return char.toUpperCase();
        }
    }
    return "?";
}

// Like resolveDisplayName but returns the cleaned first-name token used in AI transcripts.
// Uses cached charId from contact when available to avoid redundant computation per message.
async function resolveContextName(id: string): Promise<string> {
    if (id !== PROTAGONIST_ID && id !== 'system') {
        const state = await getChatState();
        const contact = state.contacts.find(c => c.lorebookId === id);
        if (contact && contact.charId) return contact.charId;
    }
    const raw = await resolveDisplayName(id);
    return cleanNameForContext(raw) || raw;
}

// Appends a SYSTEM_ID message (context block) to the thread and re-renders the chat.
// 9.1.12: with afterId, the message goes right after that message. If that message is gone, it goes to the end.
async function insertSystemMessage(contactId: string, text: string, inThread = "", afterId = "", extra?: Partial<ChatMessage>): Promise<string | null> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return null;

    const threadId = inThread || getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
    const history = state.threads[threadId] || [];

    const newId = api.v1.uuid();
    const _at = afterId ? history.findIndex(m => m.id === afterId) : -1;
    const _inMiddle = _at >= 0 && _at < history.length - 1;
    const _note: ChatMessage = {
        ...(extra || {}),
        id: newId,
        senderId: SYSTEM_ID,
        text: text,
        // The time of the message before it, so a sort by time keeps the place.
        timestamp: _inMiddle ? (history[_at].timestamp || Date.now()) : Date.now()
    };
    if (_inMiddle) history.splice(_at + 1, 0, _note);
    else history.push(_note);

    state.threads[threadId] = history;
    await saveChatState(state);

    // One-shot autoscroll request for system insertions from Context Menu.
    if (!_inMiddle) {
        const _cache = await getAppCache();
        if (!_cache.chat_sim_force_scroll_bottom) _cache.chat_sim_force_scroll_bottom = {};
        _cache.chat_sim_force_scroll_bottom[contactId] = true;
        await saveAppCache(_cache);
    }

    if (_currentScreen === contactId) {
        await renderChatWindow(contactId, false);
    }
    return newId;
}

