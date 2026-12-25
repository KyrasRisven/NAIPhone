// ── Messenger: chat import & export ─────────────────────────────────────────

// 9.1.11: the contact settings that go into a .chat file, with the value that "not set"
// stands for. An unset setting stays out of the file (unset roleplay means "on while a
// location app runs", which is not the same as off), and the import compares with these.
const CHAT_FILE_FIELDS: Record<string, any> = {
    displayName: "", charId: "", emojiFrequency: -1, replyVerbosity: 0, avatarColor: "", fullName: "",
    appendLoreTraits: true, avatarPrompt: "", allowRoleplay: false, emojiType: "", enableVoice: false,
    ttsVoice: "", ttsRate: "", ttsPitch: "", replyLanguage: "", gender: "", imageNegativeTags: "", banWords: "", banTags: "",
    forceTags: "", localContext: "", strengthenLocalContext: false, overridePreferableLanguage: false, groupMultiReply: false,
    textingStyle: -1, textRules: "", soloPhotos: false, narrateActions: false, styleOverride: "",
    lorebookAwareness: "", chatsAwareness: "", contextVisible: true, avatarDecryption: "", isEavesdrop: false
};
function chatFileField(c: any, key: string): string {
    const std = CHAT_FILE_FIELDS[key];
    let v = c?.[key];
    if (key === "localContext") v = getContactLocalContext(c || {});
    else if (key === "strengthenLocalContext") v = getContactStrengthenLocalContext(c || {});
    else if (key === "overridePreferableLanguage") v = getContactOverridePreferableLanguage(c || {});
    else if (key === "emojiFrequency") { const n = Number(v); v = v !== undefined && Number.isFinite(n) && n >= -1 && n <= 3 ? Math.trunc(n) : -1; }
    if (v === undefined || v === null || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Object.keys(v).length)) v = std;
    return JSON.stringify(v);
}

// Exports a single contact's lorebook entry, contact record and chat thread to a .chat JSON file.
async function exportChat(contactId: string) {
    try {
        const state = await getChatState();
        const contact = state.contacts.find(c => c.lorebookId === contactId);
        if (!contact) { api.v1.ui.toast("Contact not found.", { type: "error" }); return; }

        const threadId = getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
        const thread = state.threads[threadId] || [];
        const allEntries = await api.v1.lorebook.entries();
        const allImgRequests: Record<string, any> = await getImageRequests() || {};
        const _exportRefs = await getImageReferencesStore();

        // Collect image data for all thread messages that have generation data in storage
        const images: Record<string, any> = {};
        for (const msg of thread) {
            // 9.1.11: the photos of every swipe too.
            for (const _iid of allImageIdsForMessage(msg)) if (allImgRequests[_iid]) images[_iid] = allImgRequests[_iid];
        }

        const serializeContact = async (c: ChatContact) => {
            const _emojiFreqRaw = Number(c.emojiFrequency);
            const _emojiFreq = Number.isFinite(_emojiFreqRaw) && _emojiFreqRaw >= -1 && _emojiFreqRaw <= 4
                ? Math.trunc(_emojiFreqRaw)
                : -1;
            const base: Record<string, any> = {
                lorebookId:       c.lorebookId,
                displayName:      c.displayName,
                charId:           c.charId || "",
                isGroup:          !!c.isGroup,
                inContacts:       c.inContacts !== false,
                emojiFrequency:   _emojiFreq,
                replyVerbosity:   c.replyVerbosity,
                avatarColor:      c.avatarColor || "",
                fullName:         c.fullName || "",
                appendLoreTraits: c.appendLoreTraits,
                avatarPrompt:     c.avatarPrompt || "",
                allowRoleplay:    c.allowRoleplay,
                emojiType:        c.emojiType ?? null,
                enableVoice:      !!c.enableVoice,
                // legacy alias for compatibility with old importers
                voiceMessagesOnly: !!c.enableVoice,
                ttsVoice: c.ttsVoice || "",
                ttsRate: c.ttsRate,
                ttsPitch: c.ttsPitch,
                replyLanguage: c.replyLanguage || "",
                // legacy alias for compatibility with old importers
                preferableLanguage: c.replyLanguage || "",
                gender:           c.gender === "male" || c.gender === "female" ? c.gender : "",
                imageNegativeTags: c.imageNegativeTags || "",
                banWords:         c.banWords || "",
                banTags:          c.banTags || ""
            };
            // 9.1.11: the settings that were missing in the file (JSON leaves the unset ones out).
            for (const k of ["forceTags", "textingStyle", "textRules", "soloPhotos", "narrateActions", "styleOverride",
                "lorebookAwareness", "chatsAwareness", "contextVisible", "avatarDecryption", "isEavesdrop", "groupMultiReply"]) base[k] = (c as any)[k];
            base.localContext = getContactLocalContext(c) || undefined;
            base.strengthenLocalContext = getContactStrengthenLocalContext(c) || undefined;
            base.overridePreferableLanguage = getContactOverridePreferableLanguage(c) || undefined;
            if (c.avatar) base.avatar = c.avatar;
            const ref = _exportRefs[c.lorebookId];
            return attachReferenceToExportContact(base, referenceEntryHasPhoto(ref) ? normalizeReferenceForExport(ref!) : undefined);
        };

        let exportData: any;
        if (contact.isGroup) {
            const memberIds = (contact.memberIds || []).filter(id => id !== PROTAGONIST_ID);
            const lorebooks  = memberIds.map(id => allEntries.find(e => e.id === id) || null);
            const memberChars: any[] = [];
            for (const id of memberIds) {
                const mc = state.contacts.find(c => c.lorebookId === id);
                if (mc) memberChars.push(await serializeContact(mc));
            }
            // Include the group contact itself (with isGroup:true, lorebookId, memberIds) as first entry
            const groupRecord = {
                ...(await serializeContact(contact)),
                isGroup:   true,
                memberIds: contact.memberIds || []
            };
            exportData = { lorebooks, characters: [groupRecord, ...memberChars], thread, images };
        } else {
            const lorebookEntry = contactId !== PROTAGONIST_ID
                ? (allEntries.find(e => e.id === contactId) || null)
                : null;
            exportData = { lorebook: lorebookEntry, character: await serializeContact(contact), thread, images };
        }

        // 9.1.11: whose messages are "mine". The import gives them to the persona who is logged in then.
        exportData.personaId = state.currentPersonaId;

        const refIds = collectImageReferenceIdsForChatExport(contact);
        const refSubset = await exportImageReferencesSubset(refIds);
        if (Object.keys(refSubset).length > 0) {
            exportData.image_references = { references: refSubset };
        }

        const rawName = thread.length > 0
            ? `${contact.displayName} [${thread.length}].chat`
            : `${contact.displayName}.chat`;
        const fileName = rawName.replace(/[\\/:*?"<>|]/g, "_");
        const json = JSON.stringify(exportData, null, 2);
        await api.v1.file.save(fileName, json);
        api.v1.ui.toast(`Exported "${fileName}".`, { type: "success" });
    } catch(e) {
        api.v1.ui.toast("Export failed: " + String(e).slice(0, 80), { type: "error" });
    }
}

// Reads a .chat JSON file (exported by exportChat), compares with current state,
// and opens a resolution modal for any detected mismatches.
async function importChat() {
    try {
        // Use the documented file API UTF-8 text reader so astral-plane Unicode
        // characters (emoji / styled letters) are preserved correctly on import.
        const raw = await api.v1.file.prompt({ readAs: "text", encoding: "utf-8" }) as string | null;
        if (!raw) return;

        let fileData: any;
        // NAI storage exports may double-encode JSON as a string — unwrap if needed
        const tryParse = (s: string): any => {
            // Strip BOM if present
            const clean = s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
            let parsed: any;
            try {
                parsed = JSON.parse(clean);
            } catch(e1) {
                // Try trimming whitespace/control chars as second attempt
                const trimmed = clean.replace(/^[\s\uFEFF\u200B]+|[\s\uFEFF\u200B]+$/g, '');
                try {
                    parsed = JSON.parse(trimmed);
                } catch(e2) {
                    const preview = trimmed.slice(0, 80).replace(/[\r\n]/g, '↵');
                    throw new Error(`JSON parse error: ${String(e2).slice(0, 100)} | First 80 chars: "${preview}"`);
                }
            }
            if (typeof parsed === "string") {
                try { return JSON.parse(parsed); }
                catch(e3) { throw new Error(`Double-decode failed: ${String(e3).slice(0, 100)}`); }
            }
            return parsed;
        };
        try { fileData = tryParse(raw); } catch(e) {
            api.v1.ui.toast("Import failed: " + String(e).slice(0, 120), { type: "error" }); return;
        }

        // 9.1.11: another kind of JSON file used to give "File matches current state".
        if (!fileData || typeof fileData !== "object" || Array.isArray(fileData)
            || !["character", "characters", "thread"].some(k => fileData[k] && typeof fileData[k] === "object")) {
            api.v1.ui.toast("Import failed: this is not a chat file.", { type: "error" }); return;
        }

        const isGroup = Array.isArray(fileData?.lorebooks) || Array.isArray(fileData?.characters);

        const asArray = (v: any): any[] => Array.isArray(v) ? v : [];
        const asObject = (v: any): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v)) ? v : {};

        // Normalise to arrays for uniform processing
        const fileLorebooks: any[] = isGroup
            ? asArray(fileData?.lorebooks).filter(Boolean)
            : (fileData.lorebook ? [fileData.lorebook] : []);
        const fileCharacters: any[] = isGroup
            ? asArray(fileData?.characters).filter(Boolean)
            : (fileData.character ? [fileData.character] : []);
        const normalizeImportedContact = (fc: any) => {
            const out = { ...(fc || {}) };

            const _emojiTypeRaw = out.emojiType;
            const _validEmojiTypes = ["simple", "western", "eastern", "unicode"];
            if (typeof _emojiTypeRaw === "string") {
                const _trimmed = _emojiTypeRaw.trim().toLowerCase();
                if (!_trimmed || _trimmed === "auto" || _trimmed === "null") {
                    out.emojiType = undefined;
                } else if (_validEmojiTypes.includes(_trimmed)) {
                    out.emojiType = _trimmed;
                } else {
                    out.emojiType = undefined;
                }
            } else if (_emojiTypeRaw === null || _emojiTypeRaw === undefined) {
                out.emojiType = undefined;
            }

            const _emojiFreqRaw = Number(out.emojiFrequency);
            out.emojiFrequency = Number.isFinite(_emojiFreqRaw) && _emojiFreqRaw >= -1 && _emojiFreqRaw <= 3
                ? Math.trunc(_emojiFreqRaw)
                : -1;

            if (out.enableVoice === undefined && out.voiceMessagesOnly !== undefined) {
                out.enableVoice = !!out.voiceMessagesOnly;
            }
            if (typeof out.replyLanguage !== "string" && typeof out.preferableLanguage === "string") {
                out.replyLanguage = out.preferableLanguage;
            }

            return out;
        };
        for (let i = 0; i < fileCharacters.length; i++) {
            fileCharacters[i] = normalizeImportedContact(fileCharacters[i]);
            // 9.1.11: a contact without a name breaks the lists that sort by name.
            const fc = fileCharacters[i];
            const _lbName = fileLorebooks.find(l => l && l.id === fc.lorebookId)?.displayName;
            fc.displayName = (typeof fc.displayName === "string" && fc.displayName.trim()) || (typeof _lbName === "string" && _lbName.trim()) || "";
            if (!fc.displayName || typeof fc.lorebookId !== "string" || !fc.lorebookId) {
                api.v1.ui.toast("Import failed: a character in this file has no name or no id.", { type: "error" });
                return;
            }
        }
        // 9.1.11: only real messages, each with an id.
        const fileThread: any[] = asArray(fileData?.thread)
            .filter(m => m && typeof m === "object" && !Array.isArray(m))
            .map(m => ({
                ...m,
                id: typeof m.id === "string" && m.id ? m.id : api.v1.uuid(),
                senderId: typeof m.senderId === "string" && m.senderId ? m.senderId : (fileCharacters[0]?.lorebookId || SYSTEM_ID),
                text: typeof m.text === "string" ? m.text : String(m.text ?? ""),
                timestamp: Number.isFinite(m.timestamp) ? m.timestamp : Date.now()
            }));
        const fileImages: Record<string, any> = asObject(fileData?.images);
        const fileImageRefs = parseImageReferencesImportPayload((fileData as any)?.image_references);

        const state  = await getChatState();
        // 9.1.11: the player's side of the chat goes to the persona who is logged in now. If that
        // persona is already in this chat, nobody changes.
        const _filePersona = typeof fileData.personaId === "string" ? fileData.personaId : "";
        const _myPersona = state.currentPersonaId;
        const _inFileChat = fileCharacters.some(c => c.lorebookId === _myPersona || (Array.isArray(c.memberIds) && c.memberIds.includes(_myPersona)));
        if (_filePersona && _filePersona !== _myPersona && !_inFileChat) {
            for (const m of fileThread) if (m.senderId === _filePersona) m.senderId = _myPersona;
            for (const c of fileCharacters) if (Array.isArray(c.memberIds)) c.memberIds = c.memberIds.map((id: any) => id === _filePersona ? _myPersona : id);
        }
        const _lbAllRaw = await api.v1.lorebook.entries();
        const lbAll = Array.isArray(_lbAllRaw) ? _lbAllRaw : [];
        const imgReq: Record<string, any> = await getImageRequests() || {};
        const localRefs = await getImageReferencesStore();

        // ── Pending detection ─────────────────────────────────────────────────
        // pendingLorebooks / pendingProfiles: array of lorebookId strings that differ
        const pendingLorebooks: string[] = [];
        const pendingProfiles:  string[] = [];
        const pendingReferences: string[] = [];
        let hasReferencesToImport = false;
        let pendingChat   = false;
        let pendingImages = false;
        let replaceChat   = true;  // default: replace; set to true early for auto-import of empty threads

        // lorebook comparison
        for (const lb of fileLorebooks) {
            if (!lb?.id) continue;
            const existing = lbAll.find(e => e.id === lb.id);
            if (!existing) {
                // Missing → needs creation → treat as "update" (no user choice needed, always import)
                // We still surface it so user can see what's happening — add to pending
                pendingLorebooks.push(lb.id);
            } else {
                // Exists — compare by serialising keys that matter
                const cmp = (o: any) => JSON.stringify({ keys: o.keys, text: o.text, displayName: o.displayName });
                if (cmp(existing) !== cmp(lb)) pendingLorebooks.push(lb.id);
            }
        }

        // character/profile comparison
        for (const fc of fileCharacters) {
            if (!fc?.lorebookId) continue;
            const sc = state.contacts.find(c => c.lorebookId === fc.lorebookId);
            if (!sc) { pendingProfiles.push(fc.lorebookId); continue; }
            // 9.1.11: a setting that is not in the file stays as it is, so it is no difference.
            const _differs = Object.keys(CHAT_FILE_FIELDS).some(k => (k === "emojiType" || fc[k] !== undefined) && chatFileField(sc, k) !== chatFileField(fc, k));
            if (_differs) pendingProfiles.push(fc.lorebookId);
        }

        for (const fc of fileCharacters) {
            const lorebookId = String(fc?.lorebookId || "").trim();
            if (!lorebookId) continue;
            const imported = sanitizeReferenceImport(fc?.reference);
            if (!imported) continue;
            hasReferencesToImport = true;
            if (referencesMismatch(fc?.reference, localRefs[lorebookId])) {
                pendingReferences.push(lorebookId);
            }
        }

        for (const [refId, refEntry] of Object.entries(fileImageRefs)) {
            hasReferencesToImport = true;
            if (referencesMismatch(refEntry, localRefs[refId])) {
                if (!pendingReferences.includes(refId)) pendingReferences.push(refId);
            }
        }

        // thread comparison: use group lorebookId for groups, first character for personal chats
        if (fileThread.length > 0) {
            // For groups the threadId is the group's own lorebookId (stored in fileCharacters as isGroup:true contact)
            const groupContact = fileCharacters.find((c: any) => c.isGroup === true);
            const refId = groupContact ? groupContact.lorebookId : fileCharacters[0]?.lorebookId;
            if (refId) {
                const tId = getThreadId(state.currentPersonaId, refId, isGroup);
                const cur = state.threads[tId] || [];
                if (cur.length === 0) {
                    // Current thread is empty — auto-import without asking
                    replaceChat = true;
                } else {
                    // 9.1.11: every message counts. An edited line in the middle was "nothing to import".
                    const _sig = (m: any) => JSON.stringify([m?.id, m?.senderId, m?.text, m?.activeAttemptIndex || 0, (m?.attempts || []).map((a: any) => a?.text)]);
                    if (cur.length !== fileThread.length || cur.some((m, i) => _sig(m) !== _sig(fileThread[i]))) pendingChat = true;
                }
            }
        }

        // images comparison — sort keys before serialising to avoid false positives from key ordering
        const sortedStr = (o: any) => JSON.stringify(o, Object.keys(o).sort());
        let pendingImagesConflict = false;
        for (const msgId of Object.keys(fileImages)) {
            if (!imgReq[msgId]) {
                pendingImages = true; // new entry — always merge silently
            } else if (sortedStr(imgReq[msgId]) !== sortedStr(fileImages[msgId])) {
                pendingImages = true;
                pendingImagesConflict = true;
            }
        }

        // ── Nothing to resolve ────────────────────────────────────────────────
        // replaceChat is true either from auto-import (empty current thread) or user default.
        // Consider "something to do" if thread will be written (replaceChat && fileThread has data).
        const _autoImportThread = replaceChat && !pendingChat && fileThread.length > 0;

        // For groups: the group contact record itself should never appear as a "profile mismatch"
        // — it is always created/updated silently. Strip it from pendingProfiles.
        const _groupContactId = isGroup
            ? (fileCharacters.find((c: any) => c.isGroup === true)?.lorebookId || null)
            : null;
        const pendingProfilesForUI = pendingProfiles.filter(id => id !== _groupContactId);

        // Ensure the group contact always gets created/merged in Apply regardless of UI
        const _alwaysApplyContacts = _groupContactId ? [_groupContactId] : [];

        const lbReplace:  Record<string, boolean> = {};
        const prReplace:  Record<string, boolean> = {};
        const refReplace: Record<string, boolean> = {};
        let   imgReplace: boolean = true;

        // For personal chats: if the contact doesn't exist or was soft-deleted, always restore/create it
        if (!isGroup && fileCharacters.length > 0) {
            const fc0 = fileCharacters[0];
            if (fc0?.lorebookId) {
                const existing = state.contacts.find(c => c.lorebookId === fc0.lorebookId);
                if (!existing || existing.inContacts === false) {
                    if (!_alwaysApplyContacts.includes(fc0.lorebookId))
                        _alwaysApplyContacts.push(fc0.lorebookId);
                    if (!pendingProfiles.includes(fc0.lorebookId))
                        pendingProfiles.push(fc0.lorebookId);
                    prReplace[fc0.lorebookId] = true;
                }
            }
        }

        if (!pendingLorebooks.length && !pendingProfilesForUI.length && !pendingChat && !pendingImages && !_autoImportThread && !hasReferencesToImport) {
            api.v1.ui.toast("File matches current state — nothing to import.", { type: "info" }); return;
        }

        // ── Apply logic (shared between auto and modal paths) ─────────────────
        const applyImport = async () => {
            const freshState = await getChatState();
            const freshLb    = await api.v1.lorebook.entries();
            const freshImgReq: Record<string, any> = await getImageRequests() || {};

            // Apply lorebook replacements
            for (const lb of fileLorebooks) {
                if (!lb?.id || !lbReplace[lb.id]) continue;
                const existing = freshLb.find(e => e.id === lb.id);
                if (existing) await api.v1.lorebook.removeEntry(lb.id);
                await api.v1.lorebook.createEntry(lb);
                _lorebookBriefCache = null;
            }

            // Apply profile replacements + always-apply contacts (group record, restored personal)
            for (const fc of fileCharacters) {
                if (!fc?.lorebookId) continue;
                const shouldApply = prReplace[fc.lorebookId] || _alwaysApplyContacts.includes(fc.lorebookId);
                const fcClean = contactWithoutReference(fc);
                const idx2 = freshState.contacts.findIndex(c => c.lorebookId === fc.lorebookId);
                if (idx2 >= 0) {
                    if (shouldApply) {
                        // Merge: preserve fields not in export schema; always restore inContacts
                        freshState.contacts[idx2] = { ...freshState.contacts[idx2], ...fcClean, inContacts: true };
                    } else if (freshState.contacts[idx2].inContacts === false) {
                        freshState.contacts[idx2].inContacts = true;
                    }
                } else {
                    // Contact doesn't exist — create it from file data
                    freshState.contacts.push({ ...fcClean, inContacts: true });
                }
            }

            if (hasReferencesToImport) {
                const refReplaceApply: Record<string, boolean> = {};
                for (const fc of fileCharacters) {
                    const lorebookId = String(fc?.lorebookId || "").trim();
                    if (!lorebookId || !sanitizeReferenceImport(fc?.reference)) continue;
                    refReplaceApply[lorebookId] = pendingReferences.includes(lorebookId)
                        ? refReplace[lorebookId] !== false
                        : true;
                }
                for (const refId of Object.keys(fileImageRefs)) {
                    refReplaceApply[refId] = pendingReferences.includes(refId)
                        ? refReplace[refId] !== false
                        : true;
                }
                await applyImportedContactReferences(fileCharacters, refReplaceApply);
                if (Object.keys(fileImageRefs).length > 0) {
                    await applyImportedImageReferences(fileImageRefs, refReplaceApply);
                }
            }

            // Apply chat log — write when replaceChat is true
            if (replaceChat && fileThread.length > 0) {
                const _groupFc = fileCharacters.find((c: any) => c.isGroup === true);
                const _refId   = _groupFc ? _groupFc.lorebookId : fileCharacters[0]?.lorebookId;
                if (_refId) {
                    const tId = getThreadId(freshState.currentPersonaId, _refId, isGroup);
                    freshState.threads[tId] = fileThread;
                    await markImportedThreadsSeen({ [tId]: fileThread });
                }
            }

            // Apply image data — new entries always merged; conflicting entries depend on imgReplace
            if (pendingImages) {
                for (const [msgId, imgData] of Object.entries(fileImages)) {
                    if (!freshImgReq[msgId] || imgReplace) {
                        freshImgReq[msgId] = imgData;
                    }
                }
                await saveImageRequests(freshImgReq);
            }

            await saveChatState(freshState);
            void broadcastNaiphoneHostReady(undefined, true);
            await renderChatWindow(null, false);
            api.v1.ui.toast("Import applied successfully.", { type: "success" });
        };

        // ── Auto-apply: no user decisions needed ──────────────────────────────
        // New-only image entries are merged silently; only conflicts require user input.
        if (!pendingLorebooks.length && !pendingProfilesForUI.length && !pendingChat && !pendingImagesConflict && !pendingReferences.length) {
            try { await applyImport(); } catch(e) { api.v1.ui.toast("Apply failed: " + String(e).slice(0, 80), { type: "error" }); }
            return;
        }

        // ── Resolution modal ──────────────────────────────────────────────────
        // Per-item user decisions: replace=true means "overwrite from file"
        // Defaults requested:
        //   Lorebook mismatch => Keep (false), unless lorebook is missing locally (must create => true)
        //   Profile mismatch  => Replace (true)
        pendingLorebooks.forEach(id => {
            const _existing = lbAll.find(e => e.id === id);
            lbReplace[id] = _existing ? false : true;
        });
        pendingProfilesForUI.forEach(id => prReplace[id] = true);
        pendingReferences.forEach(id => { refReplace[id] = true; });

        // Helper: name for a lorebookId
        const nameOf = (id: string): string =>
            fileCharacters.find((c: any) => c.lorebookId === id)?.displayName ||
            lbAll.find(e => e.id === id)?.displayName || id;

        let importModalHandle: any = null;
        const modalTheme = (await getPrefs()).colorTheme || DEFAULT_THEME;
        const actionBtnStyle = (selected: boolean) => ({
            borderRadius: "20px",
            border: selected ? `2px solid ${modalTheme.textColor}` : "2px solid var(--color-border, #666)",
            background: selected ? modalTheme.textColor : "transparent",
            color: selected ? "var(--background-color, #1a1a2e)" : "inherit"
        });
        const renderChoiceButtons = (
            isReplaceSelected: boolean,
            onKeep: () => Promise<void>,
            onReplace: () => Promise<void>
        ): UIPart => api.v1.ui.part.row({
            style: { gap: "6px", marginBottom: "10px" },
            content: [
                api.v1.ui.part.button({ text: "✉️ Keep", style: actionBtnStyle(!isReplaceSelected), callback: onKeep }),
                api.v1.ui.part.button({ text: "📩 Replace", style: actionBtnStyle(isReplaceSelected), callback: onReplace })
            ]
        });

        const rebuildResolutionModal = async () => {
            if (importModalHandle) importModalHandle.close();
            importModalHandle = await navModalOpen({ title: "Choose An Action", size: "small", content: buildModalContent() });
        };

        const buildModalContent = (): UIPart[] => {
            const modalContent: UIPart[] = [];

            if (!isGroup) {
                // ── Personal chat mismatch UI ─────────────────────────────────
                for (const lbId of pendingLorebooks) {
                    const existing = lbAll.find(e => e.id === lbId);
                    const label = existing
                        ? `Lorebook mismatch detected. What do you want to do with current Lorebook?`
                        : `Lorebook not found locally. It will be created from the file.`;
                    modalContent.push(api.v1.ui.part.text({ text: label, style: { marginBottom: "4px", fontSize: "0.9em" } }));
                    if (existing) {
                        modalContent.push(renderChoiceButtons(
                            !!lbReplace[lbId],
                            async () => { lbReplace[lbId] = false; await rebuildResolutionModal(); },
                            async () => { lbReplace[lbId] = true;  await rebuildResolutionModal(); }
                        ));
                    }
                }

                for (const prId of pendingProfilesForUI) {
                    modalContent.push(api.v1.ui.part.text({ text: `Character Profile mismatch detected. What do you want to do with current Profile?`, style: { marginBottom: "4px", fontSize: "0.9em" } }));
                    modalContent.push(renderChoiceButtons(
                        !!prReplace[prId],
                        async () => { prReplace[prId] = false; await rebuildResolutionModal(); },
                        async () => { prReplace[prId] = true;  await rebuildResolutionModal(); }
                    ));
                }

                for (const refId of pendingReferences) {
                    modalContent.push(api.v1.ui.part.text({ text: `Character Precise Reference image mismatch detected. What do you want to do with current image?`, style: { marginBottom: "4px", fontSize: "0.9em" } }));
                    modalContent.push(renderChoiceButtons(
                        !!refReplace[refId],
                        async () => { refReplace[refId] = false; await rebuildResolutionModal(); },
                        async () => { refReplace[refId] = true;  await rebuildResolutionModal(); }
                    ));
                }

            } else {
                // ── Group chat mismatch UI — only member lorebooks/profiles, never the group record ──
                if (pendingLorebooks.length > 0) {
                    modalContent.push(api.v1.ui.part.text({ text: "Lorebooks mismatch detected. Select the Lorebooks you want to update from the file:", style: { marginBottom: "4px", fontSize: "0.9em" } }));
                    const lbChecks: UIPart[] = pendingLorebooks.map(id =>
                        api.v1.ui.part.checkboxInput({
                            label: nameOf(id),
                            initialValue: !!lbReplace[id],
                            onChange: (v: boolean) => { lbReplace[id] = v; }
                        })
                    );
                    modalContent.push(api.v1.ui.part.box({ style: { marginBottom: "10px", paddingLeft: "8px" }, content: lbChecks }));
                }

                if (pendingProfilesForUI.length > 0) {
                    modalContent.push(api.v1.ui.part.text({ text: "Profiles mismatch detected. Select the Profiles you want to update from the file:", style: { marginBottom: "4px", fontSize: "0.9em" } }));
                    const prChecks: UIPart[] = pendingProfilesForUI.map(id =>
                        api.v1.ui.part.checkboxInput({
                            label: nameOf(id),
                            initialValue: !!prReplace[id],
                            onChange: (v: boolean) => { prReplace[id] = v; }
                        })
                    );
                    modalContent.push(api.v1.ui.part.box({ style: { marginBottom: "10px", paddingLeft: "8px" }, content: prChecks }));
                }

                if (pendingReferences.length > 0) {
                    modalContent.push(api.v1.ui.part.text({ text: "Precise Reference image mismatch detected. Select the references you want to replace from the file:", style: { marginBottom: "4px", fontSize: "0.9em" } }));
                    const refChecks: UIPart[] = pendingReferences.map(id =>
                        api.v1.ui.part.checkboxInput({
                            label: nameOf(id),
                            initialValue: !!refReplace[id],
                            onChange: (v: boolean) => { refReplace[id] = v; }
                        })
                    );
                    modalContent.push(api.v1.ui.part.box({ style: { marginBottom: "10px", paddingLeft: "8px" }, content: refChecks }));
                }
            }

            // Chat log mismatch (shared for personal and group)
            if (pendingChat) {
                const chatLabel = isGroup
                    ? "Group Chat Log mismatch detected. What do you want to do with an existing Group Chat?"
                    : "Chat Log mismatch detected. What do you want to do with an existing Chat?";
                modalContent.push(api.v1.ui.part.text({ text: chatLabel, style: { marginBottom: "4px", fontSize: "0.9em" } }));
                modalContent.push(renderChoiceButtons(
                    !!replaceChat,
                    async () => { replaceChat = false; await rebuildResolutionModal(); },
                    async () => { replaceChat = true;  await rebuildResolutionModal(); }
                ));
            }

            if (pendingImagesConflict) {
                modalContent.push(api.v1.ui.part.text({ text: `Image generation parameters mismatch detected. What do you want to do with current data?`, style: { marginBottom: "4px", fontSize: "0.9em" } }));
                modalContent.push(renderChoiceButtons(
                    imgReplace,
                    async () => { imgReplace = false; await rebuildResolutionModal(); },
                    async () => { imgReplace = true;  await rebuildResolutionModal(); }
                ));
            }

            modalContent.push(api.v1.ui.part.row({
                style: { justifyContent: "flex-end", gap: "8px", marginTop: "8px" },
                content: [
                    api.v1.ui.part.button({ text: "Cancel", callback: () => importModalHandle?.close() }),
                    api.v1.ui.part.button({
                        text: "Apply",
                        iconId: "download",
                        callback: async () => {
                            try { await applyImport(); } catch(e) { api.v1.ui.toast("Apply failed: " + String(e).slice(0, 80), { type: "error" }); }
                            importModalHandle?.close();
                        }
                    })
                ]
            }));

            return modalContent;
        };

        importModalHandle = await navModalOpen({ title: "Choose An Action", size: "small", content: buildModalContent() });

    } catch(e) {
        api.v1.ui.toast("Import failed: " + String(e).slice(0, 80), { type: "error" });
    }
}

