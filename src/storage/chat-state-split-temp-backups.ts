// ── Storage: chat state split & temp backups ────────────────────────────────
function splitChatState(state: ChatStorage): { contactsData: ContactsStorage; messengerData: MessengerStorage } {
    return {
        contactsData: {
            contacts: Array.isArray(state.contacts) ? state.contacts.map(orderContactRecordForStorage) : [],
            virtualClock: state.virtualClock,
            currentPersonaId: state.currentPersonaId,
            threadThoughts: state.threadThoughts
        },
        messengerData: {
            threads: state.threads || {},
            threadRealism: state.threadRealism && typeof state.threadRealism === "object" ? state.threadRealism : undefined
        }
    };
}


function hasRealChatStateData(state: ChatStorage | null | undefined): boolean {
    if (!state) return false;
    const contacts = (state.contacts || []).filter(c => c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== SYSTEM_ID);
    const threads = Object.keys(state.threads || {});
    return contacts.length > 0 || threads.length > 0;
}

// Blocks stale-state writes that collapse the roster to a lone default profile while chats remain.
async function assertContactsRosterNotStaleWiped(state: ChatStorage): Promise<void> {
    const incomingTotal = (state.contacts || []).length;
    if (incomingTotal > 1) return;
    const threadCount = Object.keys(state.threads || {}).length;
    if (threadCount === 0) return;

    const rawStored = await guardedStoryStorageGet(STORAGE_KEY_CONTACTS);
    const stored = tryParseContactsStorage(rawStored);
    if (!stored) return;
    const storedTotal = (stored.contacts || []).length;
    if (storedTotal <= 1) return;

    api.v1.ui.toast(
        `SAVE BLOCKED: Contact roster collapsed (${storedTotal} -> ${incomingTotal}) while chats remain. Reload if UI is stuck.`,
        { type: "error" }
    );
    throw new Error(
        `saveChatState blocked: stale roster wipe (stored=${storedTotal}, incoming=${incomingTotal}, threads=${threadCount}).`
    );
}

async function tryTempStorageGet(key: string): Promise<any | null> {
    const tempStorage = (api.v1 as any).tempStorage;
    if (!tempStorage || typeof tempStorage.get !== "function") return null;
    try {
        return await tempStorage.get(key);
    } catch {
        return null;
    }
}

async function tryTempStorageSet(key: string, value: any): Promise<void> {
    const tempStorage = (api.v1 as any).tempStorage;
    if (!tempStorage || typeof tempStorage.set !== "function") return;
    try {
        await tempStorage.set(key, _serializeStorageValue(value));
    } catch {
        return;
    }
}

async function readLastGoodChatStateFromTemp(): Promise<ChatStorage | null> {
    const raw = await tryTempStorageGet(STORAGE_KEY_DATA_TEMP_LAST_GOOD);
    return tryParseChatState(raw);
}

async function writeLastGoodChatStateToTemp(state: ChatStorage): Promise<void> {
    if (!isValidChatState(state)) return;
    if (!hasRealChatStateData(state)) return;
    // Do not replace a healthy snapshot with the lone-Player + orphan-threads corruption pattern.
    const incomingTotal = (state.contacts || []).length;
    if (incomingTotal <= 1 && Object.keys(state.threads || {}).length > 0) return;
    await tryTempStorageSet(STORAGE_KEY_DATA_TEMP_LAST_GOOD, state);
}

async function flushUiFrame(): Promise<void> {
    await new Promise<void>(resolve => api.v1.timers.setTimeout(resolve, 0));
}

// Loads full chat state from split storage, applying defaults and syncing protagonist display name.

