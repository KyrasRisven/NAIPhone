// ── Contacts: lorebook links & groups ───────────────────────────────────────
// Replaces all occurrences of oldId with newId across main chat state, relationships, and scrollr storage.
// Migrates thread keys, message senderIds, contact memberIds/awareness arrays, and relationship/scrollr authorIds.
async function migrateLorebookId(oldId: string, newId: string): Promise<void> {
    if (!oldId || !newId || oldId === newId) return;

    // 1. Migrate main chat state (contacts + threads)
    const state = await getChatState();
    if (state.currentPersonaId === oldId) state.currentPersonaId = newId;
    // Thread key rename (group thread id === group lorebook id; DM keys are sorted participant pairs).
    // 9.1.11: the new keys come from the known pairs. The old way needed a message from each side,
    // so a chat where only one side wrote stayed behind.
    const _partners = new Set<string>([PROTAGONIST_ID]);
    for (const c of (state.contacts || [])) if (!c.isGroup) _partners.add(c.lorebookId);
    for (const msgs of Object.values(state.threads)) for (const m of (msgs || [])) if (m && m.senderId && m.senderId !== SYSTEM_ID) _partners.add(m.senderId);
    _partners.delete(oldId);
    _partners.delete(newId);
    const _newTid: Record<string, string> = { [oldId]: newId };
    for (const p of Array.from(_partners)) _newTid[getThreadId(p, oldId, false)] = getThreadId(p, newId, false);
    const _rekeyChats = (obj: any): boolean => {
        if (!obj || typeof obj !== "object") return false;
        let changed = false;
        for (const tid of Object.keys(obj)) {
            const to = Object.prototype.hasOwnProperty.call(_newTid, tid) ? _newTid[tid] : "";
            if (!to || to === tid) continue;
            obj[to] = obj[tid];
            delete obj[tid];
            changed = true;
        }
        return changed;
    };
    for (const tid of Object.keys(state.threads)) {
        const to = Object.prototype.hasOwnProperty.call(_newTid, tid) ? _newTid[tid] : "";
        if (!to || to === tid) continue;
        const oldMsgs = Array.isArray(state.threads[tid]) ? state.threads[tid] : [];
        const existingMsgs = Array.isArray(state.threads[to]) ? state.threads[to] : [];
        // 9.1.11: merge non-empty threads, and never let an empty old thread wipe an existing target thread.
        if (existingMsgs.length && oldMsgs.length) {
            state.threads[tid] = [...existingMsgs, ...oldMsgs].sort((a, b) => (a?.timestamp || 0) - (b?.timestamp || 0));
        } else if (existingMsgs.length && !oldMsgs.length) {
            delete state.threads[tid];
        }
    }
    _rekeyChats(state.threads);
    _rekeyChats(state.threadThoughts);
    _rekeyChats(state.threadRealism);
    // Message senderIds and replyBy inside all threads
    for (const msgs of Object.values(state.threads as Record<string, any[]>)) {
        for (const msg of (msgs || [])) {
            if (msg.senderId === oldId) msg.senderId = newId;
            if (msg.replyBy === oldId) msg.replyBy = newId;
        }
    }
    // Contact array fields (memberIds, lorebookAwareness, chatsAwareness)
    for (const c of (state.contacts || [])) {
        if (Array.isArray(c.memberIds))
            c.memberIds = c.memberIds.map((id: string) => id === oldId ? newId : id);
        if (c.groupMemberOfflineStates && oldId in c.groupMemberOfflineStates) {
            c.groupMemberOfflineStates[newId] = c.groupMemberOfflineStates[oldId];
            delete c.groupMemberOfflineStates[oldId];
        }
        if (Array.isArray(c.lorebookAwareness))
            c.lorebookAwareness = c.lorebookAwareness.map((id: string) => id === oldId ? newId : id);
        if (Array.isArray(c.chatsAwareness)) {
            c.chatsAwareness = c.chatsAwareness.map((id: string) => _newTid[id] || id);
        }
    }
    // lastConversation
    if ((state as any).lastConversation === oldId) (state as any).lastConversation = newId;
    await saveChatState(state);

    // 1b. Migrate app cache keys that use lorebook/contact IDs
    const cache = await getAppCache();
    if (cache.lastConversation === oldId) cache.lastConversation = newId;
    if (cache.new_message_notice_contact_id === oldId) cache.new_message_notice_contact_id = newId;
    const _rekey = (obj: any) => {
        if (!obj || typeof obj !== "object") return;
        if (Object.prototype.hasOwnProperty.call(obj, oldId)) {
            (obj as any)[newId] = (obj as any)[oldId];
            delete (obj as any)[oldId];
        }
    };
    // 9.1.11: every store of a contact and of a chat moves (hex, conditions, beats, scene card ...).
    for (const k of CACHE_KEYS_BY_CONTACT) _rekey((cache as any)[k]);
    for (const k of CACHE_KEYS_BY_CHAT) _rekeyChats((cache as any)[k]);
    for (const e of Object.values((cache as any).onlineState || {}) as any[]) if (e && typeof e === "object") _rekey(e.members);
    for (const hx of Object.values((cache as any).chat_sim_hex || {}) as any[]) if (hx) _rekey(hx.crushes);
    if (Array.isArray(cache.recentChats)) cache.recentChats = cache.recentChats.map((id: string) => id === oldId ? newId : id);
    if (Array.isArray(cache.npd_gone)) cache.npd_gone = cache.npd_gone.filter((id: string) => id !== newId);
    await saveAppCache(cache);

    // 2. Migrate relationships (from/to fields)
    const rawRel = await guardedStoryStorageGet(STORAGE_KEY_RELATIONSHIPS) as RelationshipsStorage | null;
    if (rawRel && Array.isArray(rawRel.relationships)) {
        let relChanged = false;
        for (const rel of rawRel.relationships) {
            if (rel.from === oldId) { rel.from = newId; relChanged = true; }
            if (rel.to   === oldId) { rel.to   = newId; relChanged = true; }
        }
        if (relChanged) await guardedStoryStorageSet(STORAGE_KEY_RELATIONSHIPS, rawRel);
    }

    // 3. Migrate scrollr (post authorIds + comment authorIds)
    const scrollr = await getScrollrState();
    let scrollrChanged = false;
    for (const post of (scrollr.posts || [])) {
        if ((post as any).authorId === oldId) { (post as any).authorId = newId; scrollrChanged = true; }
        for (const comment of ((post as any).comments || [])) {
            if (comment.authorId === oldId) { comment.authorId = newId; scrollrChanged = true; }
        }
    }
    if (scrollrChanged) await guardedHistoryStorageSet(STORAGE_KEY_SCROLLR, scrollr);

    // 4. Migrate Bloomr profile keys (profile id is lorebook id)
    const bloomr = await getBloomrData();
    if (bloomr && typeof bloomr === "object" && Object.prototype.hasOwnProperty.call(bloomr, oldId)) {
        (bloomr as any)[newId] = (bloomr as any)[oldId];
        delete (bloomr as any)[oldId];
        await saveBloomrData(bloomr);
    }
    // 5. 8.71.0: the Lustron account moves with the character too.
    try {
        const lus = await getLustronData();
        let lusChanged = false;
        if (lus.creators && lus.creators[oldId] && !lus.creators[newId]) {
            lus.creators[newId] = lus.creators[oldId];
            delete lus.creators[oldId];
            lusChanged = true;
        }
        for (const cr of Object.values(lus.creators || {})) {
            for (const k of ["collab", "peers"] as const) {
                const arr = (cr as any)[k];
                if (Array.isArray(arr) && arr.includes(oldId)) { (cr as any)[k] = arr.map((x: string) => x === oldId ? newId : x); lusChanged = true; }
            }
        }
        if (lusChanged) await saveLustronData(lus);
        if (_lustronActiveCreatorId === oldId) _lustronActiveCreatorId = newId;
    } catch {}
    // 6. 9.1.6: the character sheet moves too. It stayed under the old id, so a
    // "use instead" sheet stopped replacing the entry, and its Camera look and
    // Hex stats stopped applying. A sheet already on the new entry is kept.
    try {
        const sheets = await getCharacterSheets();
        let sheetsChanged = false;
        if (sheets[oldId] && !sheets[newId]) {
            sheets[newId] = sheets[oldId];
            delete sheets[oldId];
            sheetsChanged = true;
        }
        for (const sh of Object.values(sheets)) {
            if (!sh || !sh.crushes || !(oldId in sh.crushes)) continue;
            sh.crushes[newId] = sh.crushes[oldId];
            delete sh.crushes[oldId];
            sheetsChanged = true;
        }
        if (sheetsChanged) await guardedStoryStorageSet(STORAGE_KEY_SHEETS, sheets);
    } catch {}
    // 7. 9.1.11: the past scenes, the unread marks, the reference photos and the own Bloomr profile.
    try { const a = await getSceneArchive(); if (_rekeyChats(a)) await saveSceneArchive(a); } catch {}
    try { const u = await getUnreadSeen(); const c1 = _rekeyChats(u.threads); const c2 = _rekeyChats(u.at); if (c1 || c2) await saveUnreadSeen(u); } catch {}
    try {
        const refs = await getImageReferencesStore();
        if (refs[oldId]) {
            refs[newId] = refs[oldId];
            delete refs[oldId];
            await saveImageReferencesStore(refs);
            pushImageReferenceBridgeUpsert(newId, refs[newId]);
        }
    } catch {}
    try {
        const mine = _tryParseObjectLikeStorageValue(await guardedStoryStorageGet(STORAGE_KEY_BLOOMR_MINE)) as any;
        if (mine && mine[oldId]) { mine[newId] = mine[oldId]; delete mine[oldId]; await guardedStoryStorageSet(STORAGE_KEY_BLOOMR_MINE, mine); }
    } catch {}
    void broadcastNaiphoneHostReady(undefined, true);
}

// Opens a "Link Lorebook" picker modal (modelled on openAddContactsModal) that lets the user assign
// an unimported lorebook entry as the context identity for a contact.
// On selection, updates contact.lorebookId and runs migrateLorebookId for the old→new swap.
async function openLinkLorebookModal(contact: ChatContact, onDone: (newId: string) => Promise<void>): Promise<void> {
    const entries = await api.v1.lorebook.entries();
    const state   = await getChatState();

    // Candidates: entries not already used as the lorebookId of any active contact
    const candidates = entries.filter(e => {
        if (e.id === contact.lorebookId) return false; // own lorebook entry
        const ex = state.contacts.find(c => c.lorebookId === e.id && c.inContacts !== false);
        return !ex;
    });

    let searchText = "";
    let lbHandle: any = null;
    let debounceTimer: any = null;

    const renderContent = () => {
        const query = searchText.trim().toLowerCase();
        const visible = query
            ? candidates.filter(e => {
                const dn = (e.displayName || "").toLowerCase();
                const eid = (e.id || "").toLowerCase();
                const keys = Array.isArray(e.keys) ? e.keys : [];
                return dn.includes(query) || eid.includes(query) || keys.some((k: string) => k.toLowerCase().includes(query));
            })
            : candidates;

        const linkBtns: UIPart[] = visible.map(e => {
            const isLinked = contact.lorebookId === e.id;
            return api.v1.ui.part.button({
                text: isLinked ? `✔ ${e.displayName || e.id}` : (e.displayName || e.id || "Unknown"),
                style: { height: "28px", width: "100%", textAlign: "left", justifyContent: "flex-start", padding: "0 8px", margin: "0", fontSize: "0.9em", ...(isLinked ? { opacity: 0.55, pointerEvents: "none" } : {}) },
                callback: async () => {
                    if (isLinked) return;
                    const oldId = contact.lorebookId;
                    const freshState = await getChatState();
                    const c = freshState.contacts.find(x => x.lorebookId === contact.lorebookId);
                    if (!c) return;
                    // 9.1.11: a deleted contact can still hold this entry. With two records of one id,
                    // the phone finds only the first.
                    freshState.contacts = freshState.contacts.filter(x => x === c || x.lorebookId !== e.id);
                    c.lorebookId = e.id;
                    if (freshState.currentPersonaId === oldId) freshState.currentPersonaId = e.id;
                    await saveChatState(freshState);
                    await migrateLorebookId(oldId, e.id);
                    if (lbHandle) lbHandle.close();
                    api.v1.ui.toast(`Linked to "${e.displayName || e.id}".`, { type: "success" });
                    await onDone(e.id);
                }
            });
        });

        return [
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "0", marginBottom: "8px" },
                content: [
                    api.v1.ui.part.button({
                        iconId: "search", text: "",
                        style: { width: "28px", minWidth: "28px", height: "28px", padding: "0", border: "none", background: "transparent", opacity: 0.55, cursor: "default", pointerEvents: "none", marginRight: "2px", display: "flex", alignItems: "center", justifyContent: "center" },
                        callback: async () => {}
                    }),
                    api.v1.ui.part.textInput({
                        initialValue: searchText,
                        placeholder: "Filter lorebook...",
                        onChange: async (val) => {
                            searchText = val;
                            if (debounceTimer) api.v1.timers.clearTimeout(debounceTimer);
                            debounceTimer = api.v1.timers.setTimeout(async () => {
                                if (lbHandle) lbHandle.close();
                                lbHandle = await navModalOpen({ title: "Link Lorebook", size: "small", content: renderContent() });
                            }, 300);
                        },
                        style: { flexGrow: "1", marginTop: "0", marginBottom: "0", paddingRight: "24px" }
                    }),
                    api.v1.ui.part.button({
                        iconId: "x", text: "",
                        style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                        callback: async () => {
                            if (!searchText) return;
                            searchText = "";
                            if (lbHandle) lbHandle.close();
                            lbHandle = await navModalOpen({ title: "Link Lorebook", size: "small", content: renderContent() });
                        }
                    })
                ]
            }),
            api.v1.ui.part.column({
                style: { maxHeight: "240px", overflowY: "auto", border: "1px solid var(--color-border)", padding: "4px", gap: "2px" },
                content: linkBtns.length > 0 ? linkBtns : [api.v1.ui.part.text({ text: "No unassigned lorebook entries found." })]
            })
        ];
    };

    lbHandle = await navModalOpen({ title: "Link Lorebook", size: "small", content: renderContent() });
}

// Opens a modal to create a new group chat from existing contacts.
// Always includes the current persona; protagonist is added as a member automatically.
async function createGroupModal() {
    const entries = await api.v1.lorebook.entries();
    const state = await getChatState();
    const availableContacts = state.contacts.filter(c =>
        !c.isGroup && c.lorebookId !== PROTAGONIST_ID &&
        c.lorebookId !== state.currentPersonaId && c.inContacts !== false
    );

    let groupName = "";
    let selectedIds: string[] = [];
    let modalHandle: any = null;
    let _creating = false;

    const renderContent = () => {
        const checkboxes = availableContacts.map(c => 
            api.v1.ui.part.checkboxInput({
                label: c.displayName,
                initialValue: selectedIds.includes(c.lorebookId),
                onChange: (checked) => {
                    if (checked) selectedIds.push(c.lorebookId);
                    else selectedIds = selectedIds.filter(id => id !== c.lorebookId);
                }
            })
        );

        return [
            api.v1.ui.part.textInput({
                label: "Group Name",
                placeholder: "e.g. The Gang",
                onChange: (val) => groupName = val,
                style: { margin: "0 0 8px 0" }
            }),
            api.v1.ui.part.text({ text: "Select Members", style: { marginTop: "0", marginBottom: "5px" } }),
            api.v1.ui.part.column({
                style: { maxHeight: "200px", overflowY: "auto", border: "1px solid var(--color-border, #444)", padding: "4px 10px", borderRadius: "5px" },
                content: checkboxes.length > 0 ? checkboxes : [api.v1.ui.part.text({ text: "No contacts available." })]
            }),
            api.v1.ui.part.button({
                text: "Create Group",
                style: { margin: "16px 0 0 0", width: "100%", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                callback: async () => {
                    if (!groupName.trim()) {
                        api.v1.ui.toast("Please enter a group name.");
                        return;
                    }
                    if (selectedIds.length < 1) {
                        api.v1.ui.toast("Select at least 1 other member.");
                        return;
                    }
                    // 9.1.11: a double tap made two groups.
                    if (_creating) return;
                    _creating = true;

                    const newGroup: ChatContact = {
                        lorebookId: api.v1.uuid(),
                        displayName: groupName.trim(),
                        isGroup: true,
                        memberIds: [...selectedIds, state.currentPersonaId],
                        groupMemberOfflineStates: Object.fromEntries(selectedIds.map(id => [id, false])),
                        avatarPrompt: "",
                        banWords: "",
                        banTags: "",
                        forceTags: "",
                    };
                    
                    const s = await getChatState();
                    s.contacts.push(newGroup);
                    await saveChatState(s);
                    await renderChatWindow(null, false);
                    if (modalHandle) modalHandle.close();
                }
            })
        ];
    };

    modalHandle = await navModalOpen({ title: "Create Group Chat", size: "small", content: renderContent() });
}

// Opens the Group Settings modal: rename group, manage members, upload/generate group avatar.
// Inserts auto-generated system messages for added/removed members.
async function editGroupModal(group: ChatContact, keepSelected?: string[]) {
    const state = await getChatState();
    const initialMemberIds = [...(group.memberIds || [])];  // snapshot at open time
    // 9.1.11: a deleted contact shows only while it is a member, so the player can take it out.
    const availableContacts = state.contacts.filter(c => !c.isGroup && c.lorebookId !== state.currentPersonaId
        && (c.inContacts !== false || initialMemberIds.includes(c.lorebookId)));
    let selectedIds = [...(keepSelected || initialMemberIds)];
    let newGroupName = group.displayName;

    const prefs = await getPrefs();
    const sdNegative = prefs.imageNegativeTags || "";
    const buildGroupLogoPrompt = (name: string) => `cool logo, no humans, big text "${name}",\nText: ${name}`;

    let modalHandle: any = null;
    const openGroupImageModal = async (draftPrompt: string) => {
        let generateHandle: any = null;
        const openModal = async (nextPrompt: string) => {
            let groupPrompt = nextPrompt;
            generateHandle = await navModalOpen({
                title: "Generate Group Chat Image",
                size: "small",
                content: [
                    api.v1.ui.part.multilineTextInput({ placeholder: "Describe your group chat profile picture...", initialValue: groupPrompt, onChange: (v) => {
                        groupPrompt = v;
                        // 8.71.0: the bridge reads the prompt from the hidden part below; keep it current.
                        void api.v1.ui.updateParts([{ id: `nai-avatar-sd-prompt-text-${group.lorebookId}`, text: v } as any]).catch(() => {});
                    }, style: { width: "100%", minHeight: "116px", marginBottom: "8px" } }),
                    api.v1.ui.part.box({ id: `nai-avatar-sd-prompt-${group.lorebookId}`, style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" }, content: [api.v1.ui.part.text({ id: `nai-avatar-sd-prompt-text-${group.lorebookId}`, text: groupPrompt, style: { fontSize: "0px" } })] }),
                    api.v1.ui.part.box({ id: `nai-avatar-sd-negative-${group.lorebookId}`, style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" }, content: [api.v1.ui.part.text({ text: sdNegative, style: { fontSize: "0px" } })] }),
                    api.v1.ui.part.row({ style: { justifyContent: "space-between", gap: "8px", alignItems: "center" }, content: [
                        api.v1.ui.part.row({ style: { gap: "4px", alignItems: "center", margin: "0" }, content: [
                            api.v1.ui.part.button({ text: "+⦗ ⦘", style: { padding: "0 4px", fontSize: "1.2em", fontWeight: "normal", height: "28px", minWidth: "unset", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }, callback: async () => { if (generateHandle) generateHandle.close(); await openModal((groupPrompt || "") + "⦗⦘"); } }),
                            api.v1.ui.part.button({ text: "+⟬ ⟭", style: { padding: "0 4px", fontSize: "1.2em", fontWeight: "normal", height: "28px", minWidth: "unset", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }, callback: async () => { if (generateHandle) generateHandle.close(); await openModal((groupPrompt || "") + "⟬⟭"); } }),
                            api.v1.ui.part.button({ text: "+⟨ ⟩", style: { padding: "0 4px", fontSize: "1.2em", fontWeight: "normal", height: "28px", minWidth: "unset", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }, callback: async () => { if (generateHandle) generateHandle.close(); await openModal((groupPrompt || "") + "⟨⟩"); } }),
                            api.v1.ui.part.button({ iconId: "help-circle", text: "", style: { width: "28px", height: "28px", minWidth: "28px", padding: "0", fontWeight: "normal", fontSize: "1.2em", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center" }, callback: openImagePromptFormatGuideModal })
                        ] }),
                        api.v1.ui.part.row({ style: { justifyContent: "flex-end", gap: "8px", alignItems: "center", margin: "0" }, content: [
                            api.v1.ui.part.button({ text: "❌ Cancel", callback: () => { if (generateHandle) generateHandle.close(); } }),
                            api.v1.ui.part.button({ id: `nai-avatar-gen-btn-${group.lorebookId}`, text: "🖌️ Create", disabled: true, style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d", opacity: 0.4, textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" }, callback: async () => {
                                const s = await getChatState();
                                const c = s.contacts.find(x => x.lorebookId === group.lorebookId);
                                if (c) {
                                    c.avatarPrompt = (groupPrompt || "").trim();
                                    await saveChatState(s);
                                }
                            } })
                        ] })
                    ] })
                ]
            });
        };
        await openModal(draftPrompt);
    };

    const renderContent = () => {
        const checkboxes = availableContacts.map(c => 
            api.v1.ui.part.checkboxInput({
                label: c.displayName,
                initialValue: selectedIds.includes(c.lorebookId),
                onChange: (checked) => {
                    if (checked) {
                        if (!selectedIds.includes(c.lorebookId)) selectedIds.push(c.lorebookId);
                    } else {
                        selectedIds = selectedIds.filter(id => id !== c.lorebookId);
                    }
                }
            })
        );

        return [
            api.v1.ui.part.textInput({
                label: "Group Name",
                initialValue: newGroupName,
                onChange: (val) => newGroupName = val,
                style: { margin: "0 0 6px" }
            }),
            api.v1.ui.part.text({ text: "Manage Members", style: { marginTop: "0", marginBottom: "5px" } }),
            api.v1.ui.part.column({
                style: { maxHeight: "300px", overflowY: "auto", border: "1px solid var(--color-border, #444)", padding: "10px", borderRadius: "5px" },
                content: checkboxes
            }),
            // ── Group Picture (bottom, same box style as Edit Contact) ────────
            api.v1.ui.part.collapsibleSection({
                id: `group-settings-picture-section-${group.lorebookId}`,
                title: "Group Picture",
                initialCollapsed: false,
                style: { padding: "0" },
                content: [
                            api.v1.ui.part.row({
                        style: { gap: "4px", alignItems: "center" },
                        content: [
                            api.v1.ui.part.image({
                                src: group.avatar || makeAvatarSvg(getFirstLetter(newGroupName.trim() || group.displayName || "?"), 36, group.avatarColor),
                                style: { width: "36px", height: "36px", margin: "0", borderRadius: "50%", objectFit: "cover", flexShrink: "0" }
                            }),
                            api.v1.ui.part.button({
                                text: "📤 Upload",
                                style: { flexGrow: 1, margin: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => {
                                    await uploadAvatar(group.lorebookId);
                                    if (modalHandle) modalHandle.close();
                                }
                            }),
                            api.v1.ui.part.button({
                                id: `nai-group-open-gen-btn-${group.lorebookId}`,
                                text: "🎨 Generate",
                                style: { flexGrow: 1, margin: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => {
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === group.lorebookId);
                                    const storedPrompt = (c?.avatarPrompt || "").trim();
                                    await openGroupImageModal(storedPrompt || buildGroupLogoPrompt(newGroupName.trim() || group.displayName));
                                }
                            }),
                            api.v1.ui.part.button({
                                text: "♻️ Reset",
                                style: { flexGrow: 1, margin: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => {
                                    const s = await getChatState();
                                    const c = s.contacts.find(x => x.lorebookId === group.lorebookId);
                                    if (c) { c.avatar = undefined; await saveChatState(s); }
                                    if (modalHandle) modalHandle.close();
                                    await editGroupModal({ ...group, avatar: undefined, displayName: newGroupName }, [...selectedIds]);
                                }
                            })
                        ]
                            }),
                    // api.v1.ui.part.text({
                    //     text: "Uploaded image must be 300KB or less",
                    //     style: { fontSize: "0.78em", opacity: 0.5, marginTop: "-4px", marginBottom: "0" }
                    // })
                ]
            }),
            // ── Cancel / Save ─────────────────────────────────────────────────
            api.v1.ui.part.row({
                style: { marginTop: "8px", marginBottom: "4px", justifyContent: "flex-end", gap: "8px" },
                content: [
                    api.v1.ui.part.button({
                        text: "❌ Cancel",
                        callback: () => { if (modalHandle) modalHandle.close(); }
                    }),
                    api.v1.ui.part.button({
                        text: "✔️ Save Changes",
                        style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                        callback: noDoubleTap(async () => {
                            if (!newGroupName.trim()) {
                                api.v1.ui.toast("Group name cannot be empty.", { type: "warning" });
                                return;
                            }

                            const latestState = await getChatState();
                            // 9.1.11: as in Create Group. Nobody answers in a group with no members.
                            if (!selectedIds.some(id => id !== latestState.currentPersonaId && latestState.contacts.some(c => c.lorebookId === id) && !isDeletedContact(latestState, id))) {
                                api.v1.ui.toast("Select at least 1 other member.", { type: "warning" });
                                return;
                            }
                            const targetGroup = latestState.contacts.find(c => c.lorebookId === group.lorebookId);
                            if (targetGroup) {
                                const chatName = newGroupName.trim();
                                const prevDisplayName = targetGroup.displayName;
                                targetGroup.memberIds = [...selectedIds];
                                syncGroupMemberOfflineStates(targetGroup);
                                targetGroup.displayName = chatName;
                                patchGroupSystemLogNames(latestState, group.lorebookId, prevDisplayName, chatName);
                                await saveChatState(latestState);

                                const added   = selectedIds.filter(id => !initialMemberIds.includes(id));
                                const removed = initialMemberIds.filter(id => !selectedIds.includes(id));
                                for (const id of added) {
                                    const name = await resolveDisplayName(id);
                                    await insertSystemMessage(group.lorebookId, `[ ${name} added to «${chatName}» ]`);
                                }
                                for (const id of removed) {
                                    const name = await resolveDisplayName(id);
                                    await insertSystemMessage(group.lorebookId, `[ ${name} has left «${chatName}» ]`);
                                }

                                await renderChatWindow(group.lorebookId, false);
                                if (modalHandle) modalHandle.close();
                            }
                        })
                    })
                ]
            })
        ];
    };

    modalHandle = await navModalOpen({
        title: "Group Settings",
        size: "small",
        content: renderContent()
    });
}

