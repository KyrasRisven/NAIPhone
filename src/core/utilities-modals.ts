// ============================================================================
// Core: utilities & modals
// ============================================================================

function escapeRegExp(string: string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Requests clipboard write permission if needed, then copies text to clipboard.
async function copyToClipboard(text: string, successToast = "Image prompt copied to clipboard!", errorToast = "Failed to copy to clipboard."): Promise<boolean> {
    try {
        const hasPermission = await api.v1.permissions.has("clipboardWrite");
        if (!hasPermission) {
            const granted = await api.v1.permissions.request("clipboardWrite", "Required to copy to clipboard.");
            if (!granted) {
                api.v1.ui.toast("Permission denied.", { type: "error" });
                return false;
            }
        }
        await api.v1.clipboard.writeText(text);
        api.v1.ui.toast(successToast, { type: "success" });
        return true;
    } catch (e) {
        api.v1.error("Clipboard error", e);
        api.v1.ui.toast(errorToast, { type: "error" });
        return false;
    }
}

async function openAttachmentPromptPreviewModal(cleanPrompt: string): Promise<void> {
    let tokenCount = 0;
    try {
        const _gp = await api.v1.generationParameters.get();
        tokenCount = await countTokens(cleanPrompt, _gp.model);
    } catch {
        tokenCount = Math.round(cleanPrompt.split(/\s+/).filter(Boolean).length * 2.0);
    }
    await navModalOpen({
        title: "Attachment Content",
        size: "small",
        content: [
            api.v1.ui.part.text({ text: cleanPrompt, style: { fontFamily: "monospace", fontSize: "0.82em", whiteSpace: "pre-wrap", wordBreak: "break-word", background: "rgba(0,0,0,0.25)", padding: "10px", borderRadius: "6px", lineHeight: "1.5" } }),
            api.v1.ui.part.row({
                style: { alignItems: "center", justifyContent: "space-between", marginTop: "8px", gap: "8px" },
                content: [
                    api.v1.ui.part.text({ text: `Tokens: ${tokenCount}`, style: { fontSize: "0.85em", opacity: "0.7" } }),
                    api.v1.ui.part.button({ text: "📋 Copy", callback: async () => { await copyToClipboard(cleanPrompt, "Copied.", "Copy failed."); } })
                ]
            })
        ]
    });
}

// Opens a modal listing all non-group contacts as selectable POV (persona) options.
// Selecting a contact sets currentPersonaId and re-renders the contact list.
async function switchPersonaModal() {
    const state = await getChatState();
    const options: UIPart[] = [];

    const createBtn = (id: string, label: string, btnIconId: IconId) => {
        const isCurrent = state.currentPersonaId === id;
        return api.v1.ui.part.button({
            iconId: btnIconId,
            text: ` ${label}${isCurrent ? " (Active)" : ""}`,
            style: { 
                height: "20px", marginTop: "0", marginBottom: "4px", padding: "0 6px",
                backgroundColor: isCurrent ? "#007acc" : "transparent",
                border: isCurrent ? "1px solid #005999" : "1px solid var(--color-border, #444)",
                textAlign: "left", display: "flex", alignItems: "center"
            },
            callback: async () => {
                if (!isCurrent) await endAllOpenCalls("persona");   // 9.1.12: it is another person's phone now
                // 9.1.11: read it now. The state from when the window opened put
                // back older messages and an older clock.
                const fresh = await getChatState();
                const _prevPersona = fresh.currentPersonaId;
                fresh.currentPersonaId = id;
                const _self = fresh.contacts.find(c => c.lorebookId === id);
                if (_self && _self.inContacts === false) delete _self.inContacts; // 9.1.11: a deleted "Player" comes back
                if (_prevPersona !== id) await clearRecentChatsOnPersonaChange();
                migrateLegacyContactRealism(fresh);
                pruneAllEmptyThreadRealism(fresh);
                await saveChatState(fresh);
                void noteAllChannels();
                await renderChatWindow(null, false);
                modalHandle?.close();
            }
        });
    };

    state.contacts
        .filter(c => !c.isGroup && (c.inContacts !== false || c.lorebookId === PROTAGONIST_ID))
        .sort((a, b) => a.displayName.localeCompare(b.displayName))
        .forEach(c => {
            const btnIcon: IconId = c.lorebookId === PROTAGONIST_ID ? "star" : "user";
            options.push(createBtn(c.lorebookId, c.displayName, btnIcon));
        });

    let modalHandle: any = null;
    modalHandle = await navModalOpen({
        title: "Switch Persona",
        size: "small",
        content: [
            api.v1.ui.part.text({ text: "Log in as another character to acquire their POV. This determines which conversations you can see and who you are sending messages as.", style: { marginBottom: "15px", opacity: 0.8, fontSize: "0.9em" } }),
            api.v1.ui.part.column({
                style: { maxHeight: "400px", overflowY: "auto" },
                content: options
            })
        ]
    });
}

// 9.1.11: for a button whose work waits before its window closes. A second tap
// does nothing while the first one still runs, so nothing happens twice.
function noDoubleTap<A extends any[]>(job: (...args: A) => Promise<void>): (...args: A) => Promise<void> {
    let busy = false;
    return async (...args: A) => {
        if (busy) return;
        busy = true;
        try { await job(...args); } finally { busy = false; }
    };
}

// 9.1.11: the "accept" value for a contact picture upload. NovelAI copies it onto
// the hidden <input type=file> that file.prompt makes. With "Convert uploaded
// contact pictures to WebP" on (Data Management), the extra ".naiphone-webp"
// entry tells the bridge (8.4.27+) to swap the picked file for a WebP copy before
// NovelAI reads it. No real file has that extension, so the picker is unchanged.
// Without the bridge, the upload works as before.
async function avatarUploadAccept(): Promise<string> {
    return (await getAppCache()).avatar_webp === true ? "image/*,.naiphone-webp" : "image/*";
}

// Prompts the user to pick an image file, enforces 300 KB limit, then stores it as avatar data URL.
async function uploadAvatar(contactId: string) {
    const fileData = await api.v1.file.prompt({ accept: await avatarUploadAccept(), readAs: "dataURL" });
    if (!fileData) return;
    
    const sizeInBytes = fileData.length * 0.75;
    if (sizeInBytes > 300 * 1024) {
        api.v1.ui.toast("Image too large! Maximum size is 300KB.", { type: "error" });
        return;
    }

    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (contact) {
        contact.avatar = fileData;
        await saveChatState(state);
        const refreshChatId = (_activeChatContactId && _currentScreen === _activeChatContactId) ? _activeChatContactId : contactId;
        await renderChatWindow(refreshChatId, false);
        api.v1.ui.toast("Avatar updated.", { type: "success" });
    }
}

// Removes the last message from a contact's thread.
async function deleteLastMessage(contactId: string) {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return;
    
    const threadId = getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);

    if (state.threads[threadId] && state.threads[threadId].length > 0) {
        const removed = state.threads[threadId].pop();
        if (removed) {
            void emitInRoomRevert(contactId, [removed.id]);
            const _gone = withoutCallPartner(state.threads[threadId], removed);   // 9.1.12
            state.threads[threadId] = _gone.thread;
            void broadcastThreadMessagesRemoved(contactId, threadId, _gone.ids, "delete");
        }
        // Only consume realismAttempt if message is from AI (not from player and not from system)
        if (removed && removed.senderId !== state.currentPersonaId && removed.senderId !== SYSTEM_ID) {
            await consumeRealismAttempt(state, threadId);
        }
        if ((state.threads[threadId] || []).length === 0) {
            resetThreadRealismDefaults(state, threadId);
        }
        if (removed) await rollbackClockToMessage(removed.displayTime, state, removed.timestamp);
        await saveChatState(state, { fastPath: true });
        void noteChannelChange(contactId, threadId);
        await pruneStaleMessengerImageRequests(state);
    } else {
        api.v1.ui.toast("No messages to delete.");
    }
}

// 9.1.5: api.v1.timers.setTimeout returns a Promise of the id, not the id. Passing that
// Promise to clearTimeout rejects ("timerId must be a number, got object"), and the
// rejection escapes a plain try/catch, so wait for the id first.
function clearPendingTimer(timer: any): void {
    void Promise.resolve(timer).then((id: any) => {
        if (typeof id === "number") return api.v1.timers.clearTimeout(id);
    }).catch(() => { });
}

function appendEmojiWithLeadingSpace(text: string, token: string): string {
    let nextText = text.trimEnd();
    if (nextText.length > 0 && !nextText.endsWith(" ")) {
        const lastChar = [...nextText].at(-1) ?? "";
        const lastCp = lastChar.codePointAt(0) ?? 0;
        const lastIsEmoji = lastCp >= 0x1F000 || (lastCp >= 0x2600 && lastCp <= 0x27BF);
        if (!lastIsEmoji) nextText += " ";
    }
    return nextText + token;
}


