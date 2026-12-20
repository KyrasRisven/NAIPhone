// ── Storage: chat state load & save ─────────────────────────────────────────

let _chatStateRecoveredWarned = false;

let _chatStateWriteCorruptionWarned = false;

// 9.1.11: true after the message store was missing on two reads in a row.
let _messengerMissingConfirmed = false;

function normalizeLoadedContacts(contacts: ChatContact[], fallbackPersonaId: string): void {
    for (const c of contacts) {
        // 9.1.11: a value that waits for the lorebook block (npdLb, storage/lorebook-data.ts) stays
        // missing. An empty one here was saved over it, and the block did not bring it back.
        const _waits: string[] = Array.isArray((c as any).npdLb) ? (c as any).npdLb : [];
        for (const k of ["avatarPrompt", "banWords", "banTags", "forceTags"]) {
            if (typeof (c as any)[k] !== "string" && _waits.indexOf(k) < 0) (c as any)[k] = "";
        }
        if (c.isGroup) {
            const rawMembers = Array.isArray(c.memberIds) ? c.memberIds : [];
            const normalizedMembers = Array.from(new Set(rawMembers
                .map((id: any) => typeof id === "string" ? id.trim() : "")
                .filter((id: string) => !!id)));
            c.memberIds = normalizedMembers.length > 0
                ? normalizedMembers
                : [fallbackPersonaId];
        }
        if (c.lorebookAwareness || _waits.indexOf("lorebookAwareness") < 0) c.lorebookAwareness = normalizeAwarenessIds(c.lorebookAwareness);
        if (c.chatsAwareness || _waits.indexOf("chatsAwareness") < 0) c.chatsAwareness = normalizeAwarenessIds(c.chatsAwareness);
        // 9.1.11: a short name that the old rule cut wrong ("The", "Dr", "O").
        if (c.charId && c.displayName && (!/^[A-Za-z]{4,}$/.test(c.charId) || NAME_LEAD_RE.test(c.charId)) && c.charId === oldCleanNameForContext(c.displayName)) {
            c.charId = cleanNameForContext(c.displayName) || c.charId;
        }
        syncGroupMemberOfflineStates(c);
    }
}

async function getChatState(): Promise<ChatStorage> {
    const _snapNow = _chatStateSnap;
    if (_snapNow && Date.now() - _snapNow.at < CHAT_STATE_SNAP_TTL_MS) {
        const _copy = cloneChatStateTree(_snapNow.state);
        _chatStateBases.set(_copy, _snapNow.base);
        return _copy;
    }
    const _snapEpochAtStart = _chatStateSnapEpoch;
    // 9.1.11: deduplicate concurrent cold loads sharing the same epoch.
    if (_chatStateLoadInFlight && _chatStateLoadInFlight.epoch === _snapEpochAtStart) {
        const _res = await _chatStateLoadInFlight.promise;
        const _copy = cloneChatStateTree(_res.state);
        _chatStateBases.set(_copy, _res.base);
        return _copy;
    }
    const _loadPromise = (async (): Promise<{ state: ChatStorage; base: ChatStorage }> => {
    const defaultState: ChatStorage = {
        contacts: [],
        threads: {},
        virtualClock: { hour: 9, minute: 0, enabled: true },
        currentPersonaId: PROTAGONIST_ID
    };

    const rawContacts = await guardedStoryStorageGet(STORAGE_KEY_CONTACTS);
    let splitContacts = tryParseContactsStorage(rawContacts);
    let rawMessenger = await guardedHistoryStorageGet(STORAGE_KEY_DATA);
    // 9.1.11: after an undo to a story point from before the phone's first save,
    // there is no message store. That means "no messages yet", not damaged data.
    // A missed read looks the same, so it is read a second time once.
    const _missing = (v: any) => v === null || v === undefined || v === "";
    if (!_missing(rawMessenger)) _messengerMissingConfirmed = false;
    else if (splitContacts && !_messengerMissingConfirmed) {
        await new Promise<void>(resolve => api.v1.timers.setTimeout(resolve, 150));
        rawMessenger = await guardedHistoryStorageGet(STORAGE_KEY_DATA);
        _messengerMissingConfirmed = _missing(rawMessenger);
    }
    const splitMessenger = tryParseMessengerStorage(rawMessenger);

    let stored: ChatStorage | null = null;
    let shouldPersistSplit = false;

    if (!splitContacts) {
        const healed = await healContactsStorageIfNeeded();
        if (healed) {
            splitContacts = healed;
            shouldPersistSplit = true;
        }
    } else {
        // 9.1.11: defer contact backup off the cold read path so opening the Phone does not stall.
        if (Date.now() - _contactsBackupAt >= 5 * 60 * 1000) {
            const _bkCopy = splitContacts;
            api.v1.timers.setTimeout(() => {
                if (_chatStateSnapEpoch === _snapEpochAtStart) void maybeBackupContacts(_bkCopy);
            }, 0);
        }
    }

    const combinedMessenger = tryParseChatState(rawMessenger);
    if (combinedMessenger && combinedMessenger.contacts && combinedMessenger.threads) {
        stored = combinedMessenger;
        shouldPersistSplit = true;
    } else if (splitContacts && splitMessenger) {
        stored = combineSplitChatState(splitContacts, splitMessenger);
    } else {
        const legacyStored = await guardedHistoryStorageGet("chat_sim_data_v3");
        const legacyCombined = tryParseChatState(legacyStored);
        if (legacyCombined) {
            stored = legacyCombined;
            shouldPersistSplit = true;
            try { await guardedHistoryStorageSet("chat_sim_data_v3", "[DELETE]"); } catch (e) {}
        } else if (splitContacts && _missing(rawMessenger) && tryParseContactsStorage(rawContacts)) {
            stored = combineSplitChatState(splitContacts, null);
        }
    }

    if (!stored) {
        const recovered = await readLastGoodChatStateFromTemp();
        if (recovered) {
            stored = recovered;
            shouldPersistSplit = true;
            if (!_chatStateRecoveredWarned) {
                _chatStateRecoveredWarned = true;
                api.v1.ui.toast("DATA CORRUPTION DETECTED. CHAT DATA RESTORED FROM TEMP SNAPSHOT.", { type: "error" });
            }
        } else if (splitContacts || splitMessenger) {
            stored = combineSplitChatState(splitContacts, splitMessenger);
        } else {
            stored = defaultState;
        }
    }

    if (!stored.threads) stored.threads = {};
    if (!stored.contacts) stored.contacts = [];
    // 9.1.11: an imported file could put an empty message in a chat. Then no Messenger screen opened.
    for (const tid of Object.keys(stored.threads)) {
        const list = stored.threads[tid];
        if (!Array.isArray(list)) stored.threads[tid] = [];
        else if (list.some(m => !m || typeof m !== "object")) stored.threads[tid] = list.filter(m => m && typeof m === "object");
    }
    if (!stored.currentPersonaId) stored.currentPersonaId = pickDefaultPersonaId(stored.contacts);
    if (!stored.virtualClock) stored.virtualClock = { hour: 9, minute: 0, enabled: true };
    normalizeLoadedContacts(stored.contacts, stored.currentPersonaId || PROTAGONIST_ID);

    if (migrateLegacyContactRealism(stored)) shouldPersistSplit = true;
    if (migrateLegacyThreadRealismKeys(stored)) shouldPersistSplit = true;
    if (pruneAllEmptyThreadRealism(stored)) shouldPersistSplit = true;
    if (dedupeProtagonistContacts(stored)) shouldPersistSplit = true;

    const prefs = await getPrefs();
    const protagName = prefs.protagonistName || "Player";
    const pContact = findPlayerSettingsContact(stored, protagName);
    let _addedPlayer = false;
    if (!pContact) {
        if ((stored.contacts || []).length === 0) {
            _addedPlayer = true;
            stored.contacts.push({
                lorebookId: PROTAGONIST_ID,
                displayName: protagName,
                charId: cleanNameForContext(protagName),
                isGroup: false,
                avatarPrompt: "",
                banWords: "",
                banTags: "",
                forceTags: "",
                lorebookAwareness: [],
                chatsAwareness: []
            });
            stored.currentPersonaId = PROTAGONIST_ID;
        }
    } else {
        if (!String(pContact.displayName || "").trim()) {
            pContact.displayName = protagName;
        }
        if (!pContact.charId) {
            pContact.charId = cleanNameForContext(pContact.displayName || protagName);
        }
    }

    const _hasCurrentPersona = (stored.contacts || []).some(c => c.lorebookId === stored.currentPersonaId);
    if (!_hasCurrentPersona) {
        stored.currentPersonaId = pickDefaultPersonaId(stored.contacts);
    }

    if (!_chatForceImageResetOnLoadDone) {
        _chatForceImageResetOnLoadDone = true;
        const { stateChanged, cacheChanged } = await resetForceImageOnChatInit(stored);
        if (stateChanged) shouldPersistSplit = true;
        if (cacheChanged) { /* cache already saved in resetForceImageOnChatInit */ }
    }

    if (!_contactsOnlineResetOnLoadDone) {
        _contactsOnlineResetOnLoadDone = true;
        const { stateChanged } = await resetAllContactsOnlineOnChatInit(stored);
        if (stateChanged) shouldPersistSplit = true;
    }

    // 9.1.11: not when a save ran since this load started. The save wrote newer
    // data, and the next load makes the same repairs on it.
    if (shouldPersistSplit && _chatStateSnapEpoch === _snapEpochAtStart) {
        const split = splitChatState(stored);
        await guardedStoryStorageSet(STORAGE_KEY_CONTACTS, split.contactsData);
        await guardedHistoryStorageSet(STORAGE_KEY_DATA, split.messengerData);
    }

    // Keep it only if nothing was written while this load was running.
    const _loaded = cloneChatStateTree(stored);
    // 8.37.0: this rewrote the entire chat state on EVERY read. With many
    // contacts that is a lot of large writes, overlapping with real saves.
    // 9.1.11: defer the periodic temp snapshot off the cold read path as well.
    if (!(await isSpeedOverSafetyEnabled()) && Date.now() - _lastGoodReadWriteAt > 30000) {
        _lastGoodReadWriteAt = Date.now();
        api.v1.timers.setTimeout(() => {
            if (_chatStateSnapEpoch === _snapEpochAtStart) void writeLastGoodChatStateToTemp(_loaded);
        }, 0);
    }
    // 9.1.11: what a later save compares with (chat-state-merge.ts). A player
    // profile that this load made is not stored yet, so it counts as new.
    const _base: ChatStorage = _addedPlayer ? { ..._loaded, contacts: [] } : _loaded;
    _chatStateBases.set(stored, _base);
    if (_chatStateSnapEpoch === _snapEpochAtStart) {
        _chatStateSnap = { at: Date.now(), state: _loaded, base: _base };
    }
    return { state: _loaded, base: _base };
    })();
    _chatStateLoadInFlight = { epoch: _snapEpochAtStart, promise: _loadPromise };
    try {
        const _res = await _loadPromise;
        const _copy = cloneChatStateTree(_res.state);
        _chatStateBases.set(_copy, _res.base);
        return _copy;
    } finally {
        if (_chatStateLoadInFlight && _chatStateLoadInFlight.epoch === _snapEpochAtStart) {
            _chatStateLoadInFlight = null;
        }
    }
}

// Persists full chat state across split storages.
// Concurrent calls are serialized via _saveStateQueue to prevent interleaved writes.
async function saveChatState(state: ChatStorage, options?: { fastPath?: boolean }): Promise<void> {
    invalidateChatStateSnap();
    try {
        return await saveChatStateInner(state, options);
    } finally {
        invalidateChatStateSnap();
    }
}

// 9.1.12 (API 1.13): apps keep a copy of the contact list, and they heard of a new group only when
// the player opened them. This signature holds what such a copy needs.
let _lastContactListSig: string | null = null;

function contactListSignature(contacts: ChatContact[] | undefined): string {
    return JSON.stringify((contacts || []).map(c => [c.lorebookId, c.displayName || "", c.isGroup === true, c.inContacts !== false, c.isGroup ? c.memberIds || [] : 0]));
}

function announceContactListChange(contacts: ChatContact[], stored: ChatContact[] | undefined): void {
    const sig = contactListSignature(contacts);
    const before = _lastContactListSig ?? (stored ? contactListSignature(stored) : null);
    _lastContactListSig = sig;
    if (before === null || before === sig) return;
    void _broadcastHookMessage({ type: "naiphone:contacts:changed", updatedAt: Date.now() });
}

async function saveChatStateInner(state: ChatStorage, options?: { fastPath?: boolean }): Promise<void> {
    const fastPath = options?.fastPath === true;
    const skipSafety = await isSpeedOverSafetyEnabled();
    if (!state || typeof state !== "object" || Array.isArray(state)) {
        throw new Error("Invalid chat state payload.");
    }
    if (!Array.isArray(state.contacts)) state.contacts = [];
    dedupeProtagonistContacts(state);
    if (!state.threads || typeof state.threads !== "object" || Array.isArray(state.threads)) state.threads = {};
    if (!state.virtualClock || typeof state.virtualClock !== "object") state.virtualClock = { hour: 9, minute: 0, enabled: true };
    if (!state.currentPersonaId) state.currentPersonaId = pickDefaultPersonaId(state.contacts);
    for (const c of state.contacts) {
        if (typeof c.avatarPrompt !== "string") c.avatarPrompt = "";
    }

    // Data-loss guard: if new state has no real contacts/threads, check what's currently stored.
    // If the stored state has real contacts, refuse the write — this prevents accidental wipes.
    // 9.1.11: only for a state with no base. A save of a loaded state writes only
    // what the caller changed, so it cannot empty the stored data by mistake, and
    // these guards blocked deletes that the player asked for (the last contact,
    // the chat purge, a new lorebook link).
    const _tracked = _chatStateBases.has(state);
    if (!skipSafety && !_tracked) {
        const realContacts = (state.contacts || []).filter(c => c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== SYSTEM_ID);
        const realThreads  = Object.keys(state.threads || {}).length;
        if (realContacts.length === 0 && realThreads === 0) {
            let rawStored = await guardedStoryStorageGet(STORAGE_KEY_CONTACTS);
            if (!rawStored) {
                rawStored = await healContactsStorageIfNeeded();
            }
            if (rawStored) {
                let ex = tryParseContactsStorage(rawStored);
                if (!ex) {
                    ex = await healContactsStorageIfNeeded();
                }
                if (!ex) {
                    api.v1.error(`[Storage] save blocked, stored contact list unreadable: ${describeUnreadableStorage(rawStored)}`);
                    api.v1.ui.toast("SAVE BLOCKED: STORED CONTACT DATA IS CORRUPTED. RESTORE OR REFRESH FIRST.", { type: "error" });
                    throw new Error("saveChatState blocked: stored contacts data is corrupted.");
                }
                const existingContacts = (ex.contacts || []).filter((c: any) => c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== SYSTEM_ID).length;
                if (existingContacts > 0) {
                    api.v1.ui.toast("SAVE BLOCKED: OPERATION WOULD ERASE EXISTING CONTACTS.", { type: "error" });
                    throw new Error("saveChatState blocked: new state is empty but stored state has contacts.");
                }
            }
        }
    }
    _saveStateQueue = _saveStateQueue
        .catch(() => {})
        .then(async () => {
            if (!skipSafety && !_tracked) {
                await assertContactsRosterNotStaleWiped(state);
            }
            if (!skipSafety && !fastPath && !_tracked) {
                // Last-resort guard: re-read stored contacts and block if incoming would silently
                // erase all non-player contacts (symptom of stale-state overwrite / transient-null race).
                // Threshold >=2 stored: user deleting their single remaining contact is still allowed.
                const _preWriteRaw = await guardedStoryStorageGet(STORAGE_KEY_CONTACTS);
                const _preWrite = tryParseContactsStorage(_preWriteRaw);
                if (_preWrite) {
                    const _storedReal = (_preWrite.contacts || []).filter(
                        (c: any) => c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== SYSTEM_ID
                    ).length;
                    const _incomingReal = (state.contacts || []).filter(
                        (c: any) => c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== SYSTEM_ID
                    ).length;
                    if (_storedReal >= 2 && _incomingReal === 0) {
                        api.v1.ui.toast(
                            `SAVE BLOCKED: Would erase ${_storedReal} contacts (stale-state write detected). Reload if UI is stuck.`,
                            { type: "error" }
                        );
                        throw new Error(`saveChatState blocked: stale-state overwrite (stored=${_storedReal} contacts, incoming=0).`);
                    }
                }
            }
            // 9.1.2: messages guard. The checks above only protect contacts, so a
            // state that loaded with no messages (the message store failed to read)
            // could be saved over every chat, even after the player sent a new one.
            // Block a save that empties two or more chats whose contact still
            // exists, or that writes over a message store that is there but
            // unreadable. Deleting a contact (and with it the chat) is still
            // allowed, and the purge in Settings does not go through here.
            // 9.1.11: the unreadable store blocks every save; the rest is only for
            // a state with no base (see above).
            const _storedRaw = await guardedHistoryStorageGet(STORAGE_KEY_DATA);
            const _storedParsed = tryParseMessengerStorage(_storedRaw);
            if (!skipSafety) {
                const _storedPresent = _storedRaw !== null && _storedRaw !== undefined && _storedRaw !== "";
                let _lost = 0, _lostMsgs = 0;
                if (_storedParsed && !_tracked) {
                    const _liveIds = (state.contacts || [])
                        .map(c => String(c.lorebookId || ""))
                        .filter(id => id && id !== PROTAGONIST_ID && id !== SYSTEM_ID);
                    for (const [tid, msgs] of Object.entries(_storedParsed.threads || {})) {
                        if (!Array.isArray(msgs) || !msgs.length) continue;
                        const now = (state.threads || {})[tid];
                        if (Array.isArray(now) && now.length) continue;
                        if (_liveIds.some(id => tid === id || tid.includes(id))) { _lost++; _lostMsgs += msgs.length; }
                    }
                }
                if ((_storedPresent && !_storedParsed) || _lost >= 2) {
                    api.v1.error(`[Storage] save blocked: would erase ${_lostMsgs} messages in ${_lost} chats (stored readable: ${!!_storedParsed}).`);
                    api.v1.ui.toast("SAVE BLOCKED: this would erase your messages. Refresh the page; if they are still missing, restore a backup in Settings > Data.", { type: "error" });
                    throw new Error("saveChatState blocked: would erase messages.");
                }
            }
            // 9.1.11: put only the changes of this state onto what is stored now.
            // 9.1.12: apply the same load-time contact defaults to stored contacts before
            // comparing with base, so unnormalized stored contacts do not trigger a false
            // merge conflict against base on every save.
            const _storedContacts = _tracked ? tryParseContactsStorage(await guardedStoryStorageGet(STORAGE_KEY_CONTACTS)) : null;
            const _mergeContacts = _storedContacts ? cloneChatStateTree(_storedContacts) : null;
            if (_mergeContacts) normalizeLoadedContacts(_mergeContacts.contacts, _mergeContacts.currentPersonaId || PROTAGONIST_ID);
            const merged = mergeChatStateForSave(state, _mergeContacts, _storedParsed);
            const _savedCopy = _tracked ? cloneChatStateTree(state) : null;
            const split = splitChatState(merged);
            await guardedStoryStorageSet(STORAGE_KEY_CONTACTS, split.contactsData);
            await guardedHistoryStorageSet(STORAGE_KEY_DATA, split.messengerData);
            announceContactListChange(merged.contacts, _storedContacts?.contacts);
            // The caller can change and save the same object again later.
            if (_savedCopy) _chatStateBases.set(state, _savedCopy);
            if (fastPath || skipSafety) {
                if (!skipSafety) {
                    await writeLastGoodChatStateToTemp(merged);
                }
                return;
            }
            const verifyContactsRaw = await guardedStoryStorageGet(STORAGE_KEY_CONTACTS);
            const verifyMessengerRaw = await guardedHistoryStorageGet(STORAGE_KEY_DATA);
            const verifiedContacts = tryParseContactsStorage(verifyContactsRaw);
            const verifiedMessenger = tryParseMessengerStorage(verifyMessengerRaw);
            if (!verifiedContacts || !verifiedMessenger) {
                const rollback = await readLastGoodChatStateFromTemp();
                if (rollback) {
                    const rollbackSplit = splitChatState(rollback);
                    await guardedStoryStorageSet(STORAGE_KEY_CONTACTS, rollbackSplit.contactsData);
                    await guardedHistoryStorageSet(STORAGE_KEY_DATA, rollbackSplit.messengerData);
                }
                if (!_chatStateWriteCorruptionWarned) {
                    _chatStateWriteCorruptionWarned = true;
                    api.v1.ui.toast("DATA CORRUPTION DETECTED AFTER SAVE. LAST GOOD SNAPSHOT RESTORED.", { type: "error" });
                }
                throw new Error("saveChatState failed integrity check after write.");
            }
            await writeLastGoodChatStateToTemp(combineSplitChatState(verifiedContacts, verifiedMessenger));
            await maybeBackupContacts(verifiedContacts);
        });
    return _saveStateQueue;
}

/** Once per script session: forceImage off in app cache and contact records. */
async function resetForceImageOnChatInit(state: ChatStorage): Promise<{ stateChanged: boolean; cacheChanged: boolean }> {
    let stateChanged = false;
    for (const c of state.contacts || []) {
        if ((c as ChatContact).forceImage !== undefined) {
            delete (c as any).forceImage;
            stateChanged = true;
        }
    }
    const cache = await getAppCache();
    const prev = cache.chat_sim_force_image;
    const hadActive = prev && typeof prev === "object" && Object.values(prev).some(v => v === true);
    if (hadActive) {
        cache.chat_sim_force_image = {};
        await saveAppCache(cache);
        return { stateChanged, cacheChanged: true };
    }
    return { stateChanged, cacheChanged: false };
}

