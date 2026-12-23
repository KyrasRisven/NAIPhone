// ── Contacts: delete ────────────────────────────────────────────────────────
// Opens a delete confirmation modal with two options: "Wipe" (clear log, keep contact) or "Delete" (soft-delete, hide from list).
async function confirmDeleteContact(contactId: string) {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return;
    const _isGroup = !!contact.isGroup;

    let modalHandle: any = null;
    const content: UIPart[] = [
        api.v1.ui.part.text({ 
            text: _isGroup ? "You are about to disband the group chat" : "You are about to delete contact",
            style: { marginBottom: "2px", fontSize: "1.1em", textAlign: "center", display: "block" }
        }),
        api.v1.ui.part.text({ 
            text: `**«${contact.displayName}»**`,
            markdown: true,
            style: { marginBottom: "10px", fontSize: "1.1em", textAlign: "center", display: "block" }
        }),
        api.v1.ui.part.text({ 
            text: _isGroup
                ? "ℹ️ **Note**: The members, their individual chats and settings will not be affected."
                : "⚠️ **Warning**: The character will be removed from contacts list and your chat with them as the persona you use now will be erased permanently. Chats that they have with your other personas stay. However, individual settings (name, profile picture, tags, habits) will persist and automatically restored if you add this contact again.",
            markdown: true,
            style: { color: _isGroup ? "#3794ff" : "#ff6b6b", marginBottom: "6px" } 
        }),
        api.v1.ui.part.text({ 
            text: _isGroup
                ? "If you only want to restart the conversation by clearing the chat log but keep the group chat — press **Wipe** instead."
                : "If you only want to restart the conversation by clearing the chat log but keep the contact — press **Wipe** instead.",
            markdown: true,
            style: { marginBottom: "20px" } 
        }),
        api.v1.ui.part.row({
            style: { justifyContent: "flex-end", gap: "8px" },
            content: [
                api.v1.ui.part.button({ text: "Cancel", callback: () => modalHandle?.close() }),
                api.v1.ui.part.button({
                    text: "Wipe Conversation",
                    iconId: "wind",
                    style: { backgroundColor: "#374151", borderColor: "#4b5563" },
                    callback: async () => {
                        const latestState = await getChatState();
                        const targetContact = latestState.contacts.find(c => c.lorebookId === contactId);
                        const threadId = getThreadId(latestState.currentPersonaId, contactId, !!targetContact?.isGroup);
                        // Clear thread log
                        const _wipedIds = (latestState.threads[threadId] || []).map(m => m.id);
                        if (latestState.threads[threadId]) delete latestState.threads[threadId];
                        if (_wipedIds.length) void broadcastThreadMessagesRemoved(contactId, threadId, _wipedIds, "wipe");
                        // Clear cached thought for this thread
                        if (latestState.threadThoughts && latestState.threadThoughts[threadId]) {
                            delete latestState.threadThoughts[threadId];
                        }
                        resetThreadRealismDefaults(latestState, threadId);
                        await saveChatState(latestState);
                        void noteChannelChange(contactId, threadId);   // 9.1.12
                        await dropSceneArchive(threadId);
                        await pruneStaleMessengerImageRequests(latestState);
                        await renderChatWindow(null, false);
                        api.v1.ui.toast("Conversation wiped.", { type: "info" });
                        modalHandle?.close();
                    }
                }),
                api.v1.ui.part.button({
                    text: "Delete",
                    iconId: "trash",
                    style: { backgroundColor: "#7f1d1d", borderColor: "#7f1d1d" }, 
                    callback: async () => {
                        const latestState = await getChatState();
                        const targetContact = latestState.contacts.find(c => c.lorebookId === contactId);
                        const threadId = getThreadId(latestState.currentPersonaId, contactId, !!contact.isGroup);
                        const _prevPersona = latestState.currentPersonaId;
                        if (targetContact) {
                            if (targetContact.isGroup) {
                                // Groups: fully remove (no lorebook entry to preserve)
                                latestState.contacts = latestState.contacts.filter(c => c.lorebookId !== contactId);
                            } else if (targetContact.lorebookId === PROTAGONIST_ID) {
                                // 9.1.11: the player keeps the record (name, picture, looks). It leaves the
                                // contact list, and Switch Persona still offers it and puts it back.
                                // Before, the record was removed, and nobody could log in as the player.
                                targetContact.inContacts = false;
                                if (latestState.currentPersonaId === PROTAGONIST_ID) {
                                    latestState.currentPersonaId = pickDefaultPersonaId(latestState.contacts);
                                }
                            } else {
                                // Personal chats: soft-delete — preserve lorebook settings, clear chat data
                                targetContact.inContacts = false;
                                targetContact.localContext = undefined;
                                delete (targetContact as any).persistentContext;
                            }
                        }
                        // Always clear the thread log and thought cache
                        if (latestState.threads[threadId]) delete latestState.threads[threadId];
                        resetThreadRealismDefaults(latestState, threadId);
                        if (latestState.threadThoughts && latestState.threadThoughts[threadId]) {
                            delete latestState.threadThoughts[threadId];
                        }
                        await saveChatState(latestState);
                        if (_prevPersona !== latestState.currentPersonaId) void broadcastPersonaChanged(_prevPersona, latestState);
                        void noteChannelChange(contactId, threadId);   // 9.1.12
                        await dropSceneArchive(threadId);
                        await pruneStaleMessengerImageRequests(latestState);
                        await renderChatWindow(null, false);
                        // 9.1.11: each app reads its contact list again after host:ready.
                        void broadcastNaiphoneHostReady(undefined, true);
                        api.v1.ui.toast(_isGroup ? "Group disbanded." : "Contact deleted.", { type: "info" });
                        modalHandle?.close();
                    }
                }),
                // 8.65.0: Delete keeps a contact's settings so re-adding them is
                // painless. This one keeps nothing.
                ...(_isGroup || contactId === PROTAGONIST_ID ? [] : [api.v1.ui.part.button({
                    text: "Delete everything",
                    iconId: "trash",
                    style: { backgroundColor: "#450a0a", borderColor: "#7f1d1d" },
                    callback: async () => {
                        const latestState = await getChatState();
                        const _name = latestState.contacts.find(c => c.lorebookId === contactId)?.displayName || "";
                        // 8.71.0: their threads are found by who is in them (checked before
                        // they are removed), not by matching the end of a thread id, which
                        // could hit someone else whose id ends the same way.
                        const _gone = Object.keys(latestState.threads || {}).filter(tid => {
                            try { return threadInvolvesContact(tid, contactId, latestState); } catch { return false; }
                        });
                        const _ownTid = getThreadId(latestState.currentPersonaId, contactId, false);
                        if (_gone.indexOf(_ownTid) === -1) _gone.push(_ownTid);
                        latestState.contacts = latestState.contacts.filter(c => c.lorebookId !== contactId);
                        for (const c of latestState.contacts) {
                            if (Array.isArray(c.memberIds)) c.memberIds = c.memberIds.filter(id => id !== contactId);
                            if (c.groupMemberOfflineStates) delete c.groupMemberOfflineStates[contactId];
                            if (Array.isArray(c.lorebookAwareness)) c.lorebookAwareness = c.lorebookAwareness.filter(id => id !== contactId);
                            if (Array.isArray(c.chatsAwareness)) c.chatsAwareness = c.chatsAwareness.filter(id => _gone.indexOf(id) === -1);
                        }
                        for (const tid of _gone) {
                            delete latestState.threads[tid];
                            if (latestState.threadThoughts) delete latestState.threadThoughts[tid];
                            if (latestState.threadRealism) delete (latestState.threadRealism as any)[tid];
                        }
                        const _prevPersona = latestState.currentPersonaId;
                        if (latestState.currentPersonaId === contactId) latestState.currentPersonaId = pickDefaultPersonaId(latestState.contacts);
                        await saveChatState(latestState);
                        if (_prevPersona !== latestState.currentPersonaId) void broadcastPersonaChanged(_prevPersona, latestState);
                        for (const tid of _gone) await dropSceneArchive(tid);
                        await forgetContactData(contactId, _name);
                        await pruneStaleMessengerImageRequests(latestState);
                        try { await maybeBackupContacts(splitChatState(latestState).contactsData, true); } catch {}
                        await renderChatWindow(null, false);
                        void broadcastNaiphoneHostReady(undefined, true);
                        api.v1.ui.toast("Contact and everything kept about them deleted. Their lorebook entry is untouched.", { type: "info" });
                        modalHandle?.close();
                    }
                })])
            ]
        })
    ];

    modalHandle = await navModalOpen({
        title: _isGroup ? "Delete Group" : "Delete Contact",
        size: "small",
        content: content
    });
}

// 8.65.0: everything kept about one contact outside the contact list itself.
async function forgetContactData(contactId: string, displayName = ""): Promise<void> {
    try {
        const c = await getAppCache() as any;
        for (const k of CACHE_KEYS_BY_CONTACT) {
            if (c[k] && typeof c[k] === "object" && contactId in c[k]) delete c[k][contactId];
        }
        // 9.1.10: and any hex crush on them.
        for (const hx of Object.values(c.chat_sim_hex || {}) as any[]) if (hx && hx.crushes && contactId in hx.crushes) delete hx.crushes[contactId];
        const nameLc = String(displayName || "").trim().toLowerCase();
        // 9.1.11: the Cast is kept by name. Another contact with this name keeps it.
        const _twin = nameLc && (await getChatState()).contacts.some(x => x.lorebookId !== contactId && String(x.displayName || "").trim().toLowerCase() === nameLc);
        if (nameLc && !_twin && c.camera_cast && typeof c.camera_cast === "object") delete c.camera_cast[nameLc];
        // 9.1.11: the <<<NAIPHONE_DATA>>> blocks can still hold them. An automatic Load skips these ids.
        c.npd_gone = Array.from(new Set([...(Array.isArray(c.npd_gone) ? c.npd_gone : []), contactId]));
        await saveAppCache(c);
    } catch {}
    // 9.1.11: and the clothes that the story gave them.
    try { await clearNarrativeOutfit(contactId); } catch {}
    // 8.71.0: their reference photos, Bloomr profile and Lustron account too.
    try {
        const refs = await getImageReferencesStore();
        if (refs[contactId]) { delete refs[contactId]; await saveImageReferencesStore(refs); pushImageReferenceBridgeDelete(contactId); }
    } catch {}
    try { const b = await getBloomrData(); if (b[contactId]) { delete b[contactId]; await saveBloomrData(b); } } catch {}
    try {
        const l = await getLustronData();
        if (l.creators[contactId]) {
            delete l.creators[contactId];
            for (const cr of Object.values(l.creators)) {
                if (Array.isArray((cr as any).collab)) (cr as any).collab = (cr as any).collab.filter((x: string) => x !== contactId);
                if (Array.isArray((cr as any).peers)) (cr as any).peers = (cr as any).peers.filter((x: string) => x !== contactId);
            }
            await saveLustronData(l);
            if (_lustronActiveCreatorId === contactId) _lustronActiveCreatorId = null;
        }
    } catch {}
    try { await pruneOrphanImageRequests(); } catch {}
    try { await saveCharacterSheet(contactId, null); } catch {}
    // 9.1.10: crushes on them in other characters' sheets.
    try {
        const all = await getCharacterSheets();
        let dirty = false;
        for (const sh of Object.values(all)) if (sh && sh.crushes && contactId in sh.crushes) { delete sh.crushes[contactId]; dirty = true; }
        if (dirty) await guardedStoryStorageSet(STORAGE_KEY_SHEETS, all);
    } catch {}
    try {
        const rel = await getRelationships();
        const kept = rel.filter(r => r.from !== contactId && r.to !== contactId);
        if (kept.length !== rel.length) await saveRelationships(kept);
    } catch {}
}

