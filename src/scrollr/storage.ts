// ── Scrollr: storage ────────────────────────────────────────────────────────

const STORAGE_KEY_SCROLLR = "scrollr_data";

// Loads Scrollr state from historyStorage, returning a safe default on first run.
async function getScrollrState(): Promise<ScrollrStorage> {
    let stored = await guardedHistoryStorageGet(STORAGE_KEY_SCROLLR) as ScrollrStorage;
    // Fallback to legacy key if new key is empty
    if (!stored) {
        stored = await guardedHistoryStorageGet("chat_sim_scrollr_data_v1") as ScrollrStorage;
        // If we found data in legacy key, migrate it to new key and mark old key as deleted
        if (stored) {
            await guardedHistoryStorageSet(STORAGE_KEY_SCROLLR, stored);
            try { await guardedHistoryStorageSet("chat_sim_scrollr_data_v1", "[DELETE]"); } catch(e) {}
        }
    }
    if (!stored)       stored = { posts: [] };
    if (!stored.posts) stored.posts = [];
    return stored;
}

// Persists Scrollr state to historyStorage.
async function saveScrollrState(state: ScrollrStorage): Promise<void> {
    await guardedHistoryStorageSet(STORAGE_KEY_SCROLLR, state);
}

