// ── Messenger: thread realism ───────────────────────────────────────────────

// Per-thread hardcore (realism) state — stored in messenger_data, not on contacts.
type ThreadRealismState = {
    realismEnabled?: boolean;
    realismAttempts?: number;
    realismCooldown?: number;
};

function getThreadRealismMap(state: ChatStorage): Record<string, ThreadRealismState> {
    if (!state.threadRealism || typeof state.threadRealism !== "object") state.threadRealism = {};
    return state.threadRealism;
}

function threadInvolvesContact(threadId: string, contactId: string, state: ChatStorage): boolean {
    const group = getGroupContactForThread(threadId, state);
    if (group) return group.lorebookId === contactId;
    const pair = resolveDmThreadParticipantIds(threadId, state);
    if (pair) return pair[0] === contactId || pair[1] === contactId;
    return threadId === contactId;
}

function getThreadRealismEntry(state: ChatStorage, threadId: string): ThreadRealismState | null {
    const tr = state.threadRealism?.[threadId];
    return tr && typeof tr === "object" ? tr : null;
}

function isThreadRealismEnabled(state: ChatStorage, threadId: string): boolean {
    return getThreadRealismEntry(state, threadId)?.realismEnabled === true;
}

function ensureThreadRealismDefaults(state: ChatStorage, threadId: string): ThreadRealismState {
    const map = getThreadRealismMap(state);
    if (!map[threadId] || typeof map[threadId] !== "object") map[threadId] = {};
    const tr = map[threadId];
    if (typeof tr.realismAttempts !== "number" || !isFinite(tr.realismAttempts)) tr.realismAttempts = 1;
    if (typeof tr.realismCooldown !== "number" || !isFinite(tr.realismCooldown)) tr.realismCooldown = 5;
    tr.realismAttempts = Math.max(0, Math.trunc(tr.realismAttempts));
    tr.realismCooldown = Math.trunc(tr.realismCooldown);
    return tr;
}

function pruneAllEmptyThreadRealism(state: ChatStorage): boolean {
    if (!state.threadRealism || typeof state.threadRealism !== "object") return false;
    let dirty = false;
    for (const threadId of Object.keys(state.threadRealism)) {
        if (clearThreadRealismIfEmpty(state, threadId)) dirty = true;
    }
    return dirty;
}

function resetThreadRealismDefaults(state: ChatStorage, threadId: string): void {
    const map = getThreadRealismMap(state);
    delete map[threadId];
}

function clearThreadRealismIfEmpty(state: ChatStorage, threadId: string): boolean {
    const msgs = state.threads[threadId] || [];
    if (msgs.length > 0) return false;
    const map = state.threadRealism;
    if (!map || !map[threadId]) return false;
    // Keep pre-enabled hardcore on empty threads so the toggle works before the first message.
    if (map[threadId].realismEnabled === true) return false;
    delete map[threadId];
    return true;
}

function migrateLegacyThreadRealismKeys(state: ChatStorage): boolean {
    const map = state.threadRealism;
    if (!map || typeof map !== "object") return false;
    let dirty = false;
    for (const contact of state.contacts) {
        const legacyKey = contact.lorebookId;
        const legacy = map[legacyKey];
        if (!legacy || typeof legacy !== "object") continue;

        const canonicalThreadId = getThreadId(state.currentPersonaId, legacyKey, !!contact.isGroup);
        // Group threads (and any contact whose lorebookId is already the canonical key) store realism here by design.
        if (legacyKey === canonicalThreadId) continue;

        if (legacy.realismEnabled === true) {
            for (const [threadId, messages] of Object.entries(state.threads || {})) {
                if (!Array.isArray(messages) || messages.length === 0) continue;
                if (!threadInvolvesContact(threadId, legacyKey, state)) continue;
                if (threadId === legacyKey) continue;
                if (getThreadRealismEntry(state, threadId)?.realismEnabled === true) continue;
                map[threadId] = {
                    realismEnabled: true,
                    realismAttempts: legacy.realismAttempts,
                    realismCooldown: legacy.realismCooldown
                };
                dirty = true;
            }
        }
        delete map[legacyKey];
        dirty = true;
    }
    return dirty;
}

function migrateLegacyContactRealism(state: ChatStorage): boolean {
    let dirty = false;
    const map = getThreadRealismMap(state);
    for (const contact of state.contacts) {
        const legacy = contact as ChatContact & { realismEnabled?: boolean; realismAttempts?: number; realismCooldown?: number };
        if (legacy.realismEnabled !== true) {
            if ("realismEnabled" in legacy) { delete legacy.realismEnabled; dirty = true; }
            if ("realismAttempts" in legacy) { delete legacy.realismAttempts; dirty = true; }
            if ("realismCooldown" in legacy) { delete legacy.realismCooldown; dirty = true; }
            continue;
        }
        const legacyAttempts = legacy.realismAttempts;
        const legacyCooldown = legacy.realismCooldown;
        for (const [threadId, messages] of Object.entries(state.threads || {})) {
            if (!Array.isArray(messages) || messages.length === 0) continue;
            if (!threadInvolvesContact(threadId, contact.lorebookId, state)) continue;
            const tr = map[threadId] || {};
            if (tr.realismEnabled !== true) {
                tr.realismEnabled = true;
                tr.realismAttempts = typeof legacyAttempts === "number" && isFinite(legacyAttempts)
                    ? Math.max(0, Math.trunc(legacyAttempts))
                    : 1;
                tr.realismCooldown = typeof legacyCooldown === "number" && isFinite(legacyCooldown)
                    ? Math.trunc(legacyCooldown)
                    : 5;
                map[threadId] = tr;
                dirty = true;
            }
        }
        delete legacy.realismEnabled;
        delete legacy.realismAttempts;
        delete legacy.realismCooldown;
        dirty = true;
    }
    return dirty;
}

async function prepareChatRealismOnNavigation(prevContactId: string | null, nextContactId: string | null): Promise<void> {
    const state = await getChatState();
    let dirty = migrateLegacyContactRealism(state);
    if (migrateLegacyThreadRealismKeys(state)) dirty = true;
    if (pruneAllEmptyThreadRealism(state)) dirty = true;
    const clearFor = (contactId: string) => {
        const c = state.contacts.find(x => x.lorebookId === contactId);
        if (!c) return;
        const tid = getThreadId(state.currentPersonaId, contactId, !!c.isGroup);
        if (clearThreadRealismIfEmpty(state, tid)) dirty = true;
    };
    if (prevContactId && prevContactId !== nextContactId) clearFor(prevContactId);
    // Only prune empty-thread realism when switching chats — not on same-chat rerenders (e.g. hardcore toggle).
    if (nextContactId && nextContactId !== prevContactId) clearFor(nextContactId);
    if (dirty) await saveChatState(state);
}

function applyRealismCharacterTick(state: ChatStorage, threadId: string): void {
    const tr = getThreadRealismEntry(state, threadId);
    if (!tr || tr.realismEnabled !== true) return;
    ensureThreadRealismDefaults(state, threadId);

    tr.realismCooldown = (tr.realismCooldown as number) - 1;

    if (tr.realismCooldown === 0) {
        if ((tr.realismAttempts as number) < 2) {
            tr.realismAttempts = (tr.realismAttempts as number) + 1;
            tr.realismCooldown = 5;
        }
    }

    if (tr.realismCooldown === -10 || tr.realismCooldown === -25 || tr.realismCooldown === -50 || tr.realismCooldown === -100) {
        tr.realismAttempts = (tr.realismAttempts as number) + 1;
    }
}

async function consumeRealismAttempt(state: ChatStorage, threadId: string): Promise<void> {
    const tr = getThreadRealismEntry(state, threadId);
    if (!tr || tr.realismEnabled !== true) return;
    ensureThreadRealismDefaults(state, threadId);

    if ((tr.realismAttempts as number) > 0) {
        tr.realismAttempts = Math.max(0, (tr.realismAttempts as number) - 1);
        if ((tr.realismAttempts as number) < 2 && (tr.realismCooldown as number) < 0) {
            tr.realismCooldown = 5;
        }
        return;
    }

    const clickrData = await getClickrData();
    if (clickrData.hardcoreGems > 0) {
        clickrData.hardcoreGems = Math.max(0, clickrData.hardcoreGems - 1);
        await saveClickrData(clickrData);
    }
}

