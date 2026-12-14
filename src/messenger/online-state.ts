// ── Messenger: online state ─────────────────────────────────────────────────

function syncGroupMemberOfflineStates(contact: ChatContact): void {
    if (!contact.isGroup) {
        delete contact.groupMemberOfflineStates;
        return;
    }
    const prev = (contact.groupMemberOfflineStates && typeof contact.groupMemberOfflineStates === "object")
        ? contact.groupMemberOfflineStates
        : {};
    const next: Record<string, boolean> = {};
    for (const id of (contact.memberIds || [])) {
        if (id === PROTAGONIST_ID) continue;
        next[id] = prev[id] === true;
    }
    contact.groupMemberOfflineStates = next;
}

type OnlineStateCacheEntry = boolean | { offline?: boolean; members?: Record<string, boolean> };

function _getContactOfflineFromCache(cache: AppCache, contact: ChatContact): boolean {
    const map = (cache.onlineState && typeof cache.onlineState === "object") ? cache.onlineState : {};
    const entry = map[contact.lorebookId] as OnlineStateCacheEntry | undefined;
    if (typeof entry === "boolean") return entry;
    if (entry && typeof entry === "object" && typeof entry.offline === "boolean") return entry.offline;
    return contact.isOffline === true;
}

function _getGroupMemberOfflineFromCache(cache: AppCache, contact: ChatContact): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    if (!contact.isGroup) return out;

    const fallback = (contact.groupMemberOfflineStates && typeof contact.groupMemberOfflineStates === "object")
        ? contact.groupMemberOfflineStates
        : {};
    const map = (cache.onlineState && typeof cache.onlineState === "object") ? cache.onlineState : {};
    const entry = map[contact.lorebookId] as OnlineStateCacheEntry | undefined;
    const cacheMembers = (entry && typeof entry === "object" && entry.members && typeof entry.members === "object")
        ? entry.members
        : {};

    for (const id of (contact.memberIds || [])) {
        if (id === PROTAGONIST_ID) continue;
        out[id] = (cacheMembers[id] === true) || (fallback[id] === true);
    }
    return out;
}

async function getEffectiveOnlineState(contact: ChatContact): Promise<{ contactOffline: boolean; memberOffline: Record<string, boolean> }> {
    // A listen-in thread has no "offline": it is two characters the player is
    // watching. A member marked offline there could not be given a turn, and a
    // reply written as them was rejected with "Role error: Unknown speaker".
    if ((contact as any).isGroup === true && (contact as any).isEavesdrop === true) {
        return { contactOffline: false, memberOffline: {} };
    }
    const cache = await getAppCache();
    return {
        contactOffline: _getContactOfflineFromCache(cache, contact),
        memberOffline: _getGroupMemberOfflineFromCache(cache, contact)
    };
}

async function setContactOfflineInCache(contact: ChatContact, offline: boolean): Promise<void> {
    const cache = await getAppCache();
    if (!cache.onlineState || typeof cache.onlineState !== "object") cache.onlineState = {};
    const current = cache.onlineState[contact.lorebookId] as OnlineStateCacheEntry | undefined;
    if (contact.isGroup) {
        const members = (current && typeof current === "object" && current.members && typeof current.members === "object")
            ? { ...current.members }
            : _getGroupMemberOfflineFromCache(cache, contact);
        cache.onlineState[contact.lorebookId] = { offline, members };
    } else {
        cache.onlineState[contact.lorebookId] = offline;
    }
    await saveAppCache(cache);
}

// On app load, mark every contact (and group members) online in cache and contact records.
async function resetAllContactsOnlineOnChatInit(state: ChatStorage): Promise<{ stateChanged: boolean; cacheChanged: boolean }> {
    let stateChanged = false;
    let cacheChanged = false;
    const cache = await getAppCache();
    if (cache.onlineState && typeof cache.onlineState === "object" && Object.keys(cache.onlineState).length > 0) {
        cache.onlineState = {};
        cacheChanged = true;
    }
    for (const c of state.contacts || []) {
        if (c.isOffline === true) {
            delete c.isOffline;
            stateChanged = true;
        }
        if (c.isGroup && c.groupMemberOfflineStates && typeof c.groupMemberOfflineStates === "object") {
            for (const id of Object.keys(c.groupMemberOfflineStates)) {
                if (c.groupMemberOfflineStates[id] === true) {
                    c.groupMemberOfflineStates[id] = false;
                    stateChanged = true;
                }
            }
        }
        syncGroupMemberOfflineStates(c);
    }
    if (cacheChanged) await saveAppCache(cache);
    return { stateChanged, cacheChanged };
}

type ClickrAutoRealismKind = "rp" | "lm" | "hs" | "gh";

function applyClickrAutoRealismForThread(
    state: ChatStorage,
    threadId: string,
    kind: ClickrAutoRealismKind,
    prefs: UserPrefs
): boolean {
    const autoOn = kind === "rp" ? prefs.autoRealismRP !== false
        : kind === "lm" ? prefs.autoRealismLM !== false
        : kind === "hs" ? prefs.autoRealismHS !== false
        : prefs.autoRealismGH !== false;
    if (!autoOn) return false;
    const tr = ensureThreadRealismDefaults(state, threadId);
    if (tr.realismEnabled === true) {
        const delta = kind === "rp" ? 1 : 3;
        tr.realismAttempts = Math.max(0, Math.trunc((tr.realismAttempts || 0) + delta));
    } else {
        tr.realismEnabled = true;
        tr.realismAttempts = 3;
    }
    return true;
}

async function setGroupMemberOnlineInCache(contact: ChatContact, memberId: string): Promise<boolean> {
    if (!contact.isGroup || memberId === PROTAGONIST_ID) return false;
    let changed = false;
    if (contact.groupMemberOfflineStates?.[memberId] === true) {
        contact.groupMemberOfflineStates[memberId] = false;
        changed = true;
    }
    const cache = await getAppCache();
    if (!cache.onlineState || typeof cache.onlineState !== "object") cache.onlineState = {};
    const entry = cache.onlineState[contact.lorebookId] as OnlineStateCacheEntry | undefined;
    const offline = (entry && typeof entry === "object" && typeof entry.offline === "boolean")
        ? entry.offline
        : (contact.isOffline === true);
    const members = (entry && typeof entry === "object" && entry.members && typeof entry.members === "object")
        ? { ...entry.members }
        : _getGroupMemberOfflineFromCache(cache, contact);
    if (members[memberId] === true) {
        members[memberId] = false;
        cache.onlineState[contact.lorebookId] = { offline, members };
        await saveAppCache(cache);
        changed = true;
    }
    return changed;
}

// Scripted/background outgoing messages require the target contact (and optional group member) to be online.
async function ensureContactOnlineForGeneration(
    contact: ChatContact,
    state?: ChatStorage,
    memberId?: string | null
): Promise<void> {
    let stateDirty = false;
    if (contact.isOffline === true) {
        delete contact.isOffline;
        stateDirty = true;
    }
    const online = await getEffectiveOnlineState(contact);
    if (online.contactOffline) {
        await setContactOfflineInCache(contact, false);
    }
    if (contact.isGroup && memberId) {
        if (await setGroupMemberOnlineInCache(contact, memberId)) stateDirty = true;
    }
    if (stateDirty && state) await saveChatState(state, { fastPath: true });
}

async function toggleContactOfflineInCache(contact: ChatContact): Promise<void> {
    const current = await getEffectiveOnlineState(contact);
    await setContactOfflineInCache(contact, !current.contactOffline);
}

async function toggleGroupMemberOfflineInCache(contact: ChatContact, memberId: string): Promise<void> {
    if (!contact.isGroup || memberId === PROTAGONIST_ID) return;
    const cache = await getAppCache();
    if (!cache.onlineState || typeof cache.onlineState !== "object") cache.onlineState = {};
    const entry = cache.onlineState[contact.lorebookId] as OnlineStateCacheEntry | undefined;
    const offline = (entry && typeof entry === "object" && typeof entry.offline === "boolean")
        ? entry.offline
        : (contact.isOffline === true);
    const members = (entry && typeof entry === "object" && entry.members && typeof entry.members === "object")
        ? { ...entry.members }
        : _getGroupMemberOfflineFromCache(cache, contact);
    members[memberId] = members[memberId] !== true;
    cache.onlineState[contact.lorebookId] = { offline, members };
    await saveAppCache(cache);
}

function normalizeAwarenessIds(raw: any): string[] {
    const source = Array.isArray(raw) ? raw : [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const v of source) {
        if (typeof v !== "string") continue;
        const id = v.trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
    }
    return out;
}

