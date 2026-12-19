// ── Storage: chat state checks & player contact ─────────────────────────────
function isValidChatState(v: any): v is ChatStorage {
    return !!v && typeof v === "object" && !Array.isArray(v) && typeof v.contacts !== "undefined" && typeof v.threads !== "undefined";
}

function tryParseChatState(v: any): ChatStorage | null {
    if (isValidChatState(v)) return v;
    const parsed = _tryParseObjectLikeStorageValue(v);
    if (isValidChatState(parsed)) return parsed;
    if (typeof parsed === "string") {
        const s = parsed.trim();
        if (!s || s === "[object Object]") return null;
        try {
            const reparsed = JSON.parse(s);
            return isValidChatState(reparsed) ? reparsed : null;
        } catch {
            return null;
        }
    }
    return null;
}

function isValidContactsStorage(v: any): v is ContactsStorage {
    return !!v && typeof v === "object" && !Array.isArray(v) && Array.isArray(v.contacts);
}

function tryParseContactsStorage(v: any): ContactsStorage | null {
    const parsed = _tryParseObjectLikeStorageValue(v);
    if (isValidContactsStorage(parsed)) return parsed;
    return null;
}

function isValidMessengerStorage(v: any): v is MessengerStorage {
    return !!v && typeof v === "object" && !Array.isArray(v) && typeof v.threads === "object" && !!v.threads;
}

function tryParseMessengerStorage(v: any): MessengerStorage | null {
    const parsed = _tryParseObjectLikeStorageValue(v);
    if (isValidMessengerStorage(parsed)) return parsed;
    return null;
}

function normalizeContactsStorage(contactsData: ContactsStorage | null | undefined): ContactsStorage {
    const normalized: ContactsStorage = {
        contacts: Array.isArray(contactsData?.contacts) ? contactsData!.contacts : [],
        virtualClock: contactsData?.virtualClock && typeof contactsData.virtualClock === "object"
            ? contactsData.virtualClock
            : { hour: 9, minute: 0, enabled: true },
        currentPersonaId: typeof contactsData?.currentPersonaId === "string" && contactsData.currentPersonaId
            ? contactsData.currentPersonaId
            : PROTAGONIST_ID,
        threadThoughts: contactsData?.threadThoughts && typeof contactsData.threadThoughts === "object"
            ? contactsData.threadThoughts
            : undefined
    };
    return normalized;
}

function normalizeMessengerStorage(messengerData: MessengerStorage | null | undefined): MessengerStorage {
    return {
        threads: messengerData?.threads && typeof messengerData.threads === "object" ? messengerData.threads : {},
        threadRealism: messengerData?.threadRealism && typeof messengerData.threadRealism === "object"
            ? messengerData.threadRealism
            : undefined
    };
}

function combineSplitChatState(contactsData: ContactsStorage | null | undefined, messengerData: MessengerStorage | null | undefined): ChatStorage {
    const normalizedContacts = normalizeContactsStorage(contactsData);
    const normalizedMessenger = normalizeMessengerStorage(messengerData);
    return {
        contacts: normalizedContacts.contacts,
        threads: normalizedMessenger.threads,
        virtualClock: normalizedContacts.virtualClock,
        currentPersonaId: normalizedContacts.currentPersonaId,
        threadThoughts: normalizedContacts.threadThoughts,
        threadRealism: normalizedMessenger.threadRealism
    };
}

function orderContactRecordForStorage(c: ChatContact): ChatContact {
    const src: Record<string, any> = { ...(c as any) };
    const avatar = src.avatar;
    const reference = src.reference;
    const lorebook = src.lorebook;
    delete src.avatar;
    delete src.reference;
    delete src.lorebook;
    const out: Record<string, any> = {};
    for (const key of Object.keys(src)) {
        if (src[key] !== undefined) out[key] = src[key];
    }
    if (lorebook !== undefined) out.lorebook = lorebook;
    if (reference !== undefined) out.reference = reference;
    if (avatar !== undefined) out.avatar = avatar;
    return out as ChatContact;
}

function findPlayerSettingsContact(state: ChatStorage, protagonistName?: string): ChatContact | null {
    const explicit = (state.contacts || []).find(c => c.lorebookId === PROTAGONIST_ID);
    if (explicit) return explicit;
    const nameLc = (protagonistName || "").trim().toLowerCase();
    if (nameLc) {
        const byName = (state.contacts || []).find(c =>
            !c.isGroup && c.inContacts !== false &&
            (c.displayName || "").trim().toLowerCase() === nameLc
        );
        if (byName) return byName;
    }
    const persona = (state.contacts || []).find(c => c.lorebookId === state.currentPersonaId && !c.isGroup && c.inContacts !== false);
    if (persona) {
        const personaNameLc = (persona.displayName || "").trim().toLowerCase();
        if (!nameLc || personaNameLc === nameLc || state.currentPersonaId === PROTAGONIST_ID) {
            return persona;
        }
    }
    // 8.71.0: no longer "the only contact must be you", which turned a lone
    // character into the player profile.
    return null;
}

/** Returns the player profile row for settings/avatarDecryption writes — never spawns a duplicate __PROTAGONIST__ shell. */
function ensurePlayerProfileContact(state: ChatStorage, protagonistName?: string): ChatContact {
    const existing = findPlayerSettingsContact(state, protagonistName);
    if (existing) return existing;
    const name = (protagonistName || "Player").trim() || "Player";
    const created: ChatContact = {
        lorebookId: PROTAGONIST_ID,
        displayName: name,
        charId: cleanNameForContext(name),
        isGroup: false,
        banWords: "",
        banTags: "",
        forceTags: ""
    };
    (state.contacts || []).push(created);
    return created;
}

/** True when nothing was ever set on the player record and nobody has a chat with it. */
function isEmptyProtagonistShell(state: ChatStorage, shell: ChatContact): boolean {
    if (state.currentPersonaId === PROTAGONIST_ID) return false;
    const plain = new Set(["lorebookId", "displayName", "charId", "isGroup", "inContacts"]);
    for (const [k, v] of Object.entries(shell as any)) {
        if (plain.has(k) || v === undefined || v === null || v === "" || v === false) continue;
        if (Array.isArray(v) && v.length === 0) continue;
        return false;
    }
    if (Object.keys(state.threads || {}).some(tid => tid.includes(PROTAGONIST_ID) && (state.threads[tid] || []).length > 0)) return false;
    return !(state.contacts || []).some(c => Array.isArray(c.memberIds) && c.memberIds.includes(PROTAGONIST_ID));
}

function removeDuplicateProtagonistShells(state: ChatStorage): boolean {
    let dirty = false;
    for (const shell of (state.contacts || []).filter(c => c.lorebookId === PROTAGONIST_ID)) {
        const shellName = (shell.displayName || "").trim().toLowerCase();
        if (!shellName) continue;
        // 9.1.11: only an unused, empty shell beside the linked player profile. A
        // contact that has the player's name removed the player profile, with its
        // picture, looks and chats.
        if (!isEmptyProtagonistShell(state, shell)) continue;
        const twin = (state.contacts || []).find(c =>
            c.lorebookId !== PROTAGONIST_ID && !c.isGroup && c.inContacts !== false &&
            c.lorebookId === state.currentPersonaId &&
            (c.displayName || "").trim().toLowerCase() === shellName
        );
        if (twin) {
            state.contacts = (state.contacts || []).filter(c => c !== shell);
            dirty = true;
        }
    }
    return dirty;
}

function dedupeProtagonistContacts(state: ChatStorage): boolean {
    let dirty = removeDuplicateProtagonistShells(state);
    const protags = (state.contacts || []).filter(c => c.lorebookId === PROTAGONIST_ID);
    if (protags.length <= 1) return dirty;
    const score = (c: ChatContact) => {
        let s = 0;
        if (c.avatar) s += 10;
        if (c.fullName) s += 5;
        if (c.imageNegativeTags) s += 3;
        if (c.charId) s += 2;
        if ((c.displayName || "").trim()) s += 1;
        return s;
    };
    protags.sort((a, b) => score(b) - score(a));
    const keep = protags[0];
    state.contacts = (state.contacts || []).filter(c => c.lorebookId !== PROTAGONIST_ID || c === keep);
    return true;
}

