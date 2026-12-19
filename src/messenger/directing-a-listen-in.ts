// ── Messenger: directing a listen-in ────────────────────────────────────────

// The last few lines of one private thread, as "Name: text".
async function eavesdropThreadDigest(threadId: string, count: number): Promise<string> {
    const state = await getChatState();
    const lines: string[] = [];
    for (const m of (state.threads[threadId] || []).slice(-count)) {
        if (m.senderId === SYSTEM_ID) continue;
        const who = (state.contacts.find(c => c.lorebookId === m.senderId) || {} as any).displayName || m.senderNameFallback || "";
        const txt = stripImagePromptsForNoImages(String(getActiveMsgText(m) || "")).replace(/\s+/g, " ").trim().slice(0, 200);
        if (who && txt) lines.push(`${who}: ${txt}`);
    }
    return lines.join("\n");
}

// A line the player wrote, posted as one of the characters.
async function insertMessageAs(threadContactId: string, senderId: string, text: string): Promise<void> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === threadContactId);
    if (!contact || !text.trim()) return;
    const threadId = getThreadId(state.currentPersonaId, threadContactId, !!contact.isGroup);
    const msg: ChatMessage = { id: api.v1.uuid(), senderId, text: text.trim(), timestamp: Date.now() } as ChatMessage;
    if (state.virtualClock && state.virtualClock.enabled) msg.displayTime = formatClockTime(state.virtualClock);
    const history = state.threads[threadId] || [];
    history.push(msg);
    state.threads[threadId] = history;
    await saveChatState(state);
    const c = await getAppCache();
    if (!c.chat_sim_force_scroll_bottom) c.chat_sim_force_scroll_bottom = {};
    c.chat_sim_force_scroll_bottom[threadContactId] = true;
    await saveAppCache(c);
    if (_currentScreen === threadContactId) await renderChatWindow(threadContactId, false);
}

// In a listen-in thread the player is not a participant, so typed text is a
// direction for the next message, never a message from the player.
async function eavesdropDirectTyped(contactId: string, text: string): Promise<void> {
    await setDirectorData(contactId, { whisper: text.trim() });
    await generateChatReply(contactId, null);
}

// What a contact has recently said in private threads, for their chats with
// the player. Short on purpose: it is colour, not a transcript.
async function eavesdropCarryOver(contactId: string): Promise<string> {
    const state = await getChatState();
    const lines: string[] = [];
    const _dirAll = ((await getAppCache()) as any).chat_sim_director || {};
    for (const t of state.contacts) {
        if (!isEavesdropThread(t) || (t.memberIds || []).indexOf(contactId) === -1) continue;
        if (isEndedListenIn(state, t)) continue;   // 9.1.11: the other one is a deleted contact
        if ((_dirAll[t.lorebookId] || {}).noCarry) continue;   // "stays between them"
        const log = (state.threads[t.lorebookId] || []).slice(-6);
        for (const m of log) {
            const who = (state.contacts.find(c => c.lorebookId === m.senderId) || {} as any).displayName || m.senderNameFallback || "";
            const txt = stripImagePromptsForNoImages(String(getActiveMsgText(m) || "")).replace(/\s+/g, " ").trim().slice(0, 160);
            if (who && txt) lines.push(`${who}: ${txt}`);
        }
    }
    if (!lines.length) return "";
    return lines.slice(-8).join("\n").slice(0, 900);
}

