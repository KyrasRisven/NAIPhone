// ── Messenger: alternative replies ──────────────────────────────────────────
// Generates an alternative reply for an existing AI message and stores it in msg.attempts[].

async function clearAltRecovery(): Promise<void> {
    try {
        const c = await getAppCache();
        if ((c as any).chat_sim_alt_recovery) { delete (c as any).chat_sim_alt_recovery; await saveAppCache(c); }
    } catch (e) {}
}
// Once per session: what a page that died mid-alt-reply left behind. Before this version
// that was a thread cut short (r.thread holds the whole one).
let _altRecoveryChecked = false;
async function recoverInterruptedAltReply(): Promise<void> {
    if (_altRecoveryChecked || _altGenMsgId) return;
    _altRecoveryChecked = true;
    try {
        const c = await getAppCache();
        const r = (c as any).chat_sim_alt_recovery;
        if (!r || typeof r.tid !== "string") return;
        const st = await getChatState();
        // 9.1.11: only an empty new version can be left over.
        if (r.attemptId) {
            const m = (st.threads[r.tid] || []).find((x: ChatMessage) => x.id === r.msgId);
            if (m && (m.attempts || []).some(a => a.id === r.attemptId && !a.text) && finishAltAttempt(m, r.attemptId, "")) {
                await saveChatState(st, { fastPath: true });
            }
            await clearAltRecovery();
            return;
        }
        if (!Array.isArray(r.thread)) return;
        const cur = st.threads[r.tid] || [];
        if (r.thread.length > cur.length) {
            const have = new Set(cur.map((m: ChatMessage) => m.id));
            const merged = r.thread.concat(cur.filter((m: ChatMessage) => !r.thread.some((x: ChatMessage) => x.id === m.id)));
            void have;
            st.threads[r.tid] = merged;
            await saveChatState(st, { fastPath: true });
            api.v1.ui.toast("Restored messages from an interrupted alternative reply.", { type: "info" });
        }
        await clearAltRecovery();
    } catch (e) { api.v1.error("[Alt] recovery check failed", e); }
}

// 9.1.11: the chat is no longer cut short while a swipe generates. The model gets
// the chat up to the message (altReply in ChatContextBuildOptions), the stored chat
// stays whole, and only the new text is added to the message at the end. Before,
// everything that happened in the chat meanwhile was overwritten, narration could
// take the place of the message, and a group could answer as another member.
async function generateAltReply(contactId: string, msgId: string) {
    if (_altGenMsgId) return;
    if (anyGenerationInProgress()) { api.v1.ui.toast("Wait for the current message to finish.", { type: "info" }); return; }
    _altGenMsgId = msgId;
    const newId = api.v1.uuid();
    const alt: { msgId: string; senderId?: string; text?: string; thought?: string } = { msgId };
    let tid = "";
    const findMsg = (st: ChatStorage) => (st.threads[tid] || []).find(m => m.id === msgId);
    try {
        // 1. An empty attempt shows "typing..." in the bubble.
        const s = await getChatState();
        const contact = s.contacts.find(c => c.lorebookId === contactId);
        if (!contact) return;
        tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
        const origMsg = findMsg(s);
        if (!origMsg) return;
        // 9.1.11: in a hardcore chat a new version uses a retry, like Redo. It was free.
        if (isThreadRealismEnabled(s, tid)) {
            const tr = getThreadRealismEntry(s, tid);
            if (!(Number(tr?.realismAttempts) > 0) && !((await getClickrData()).hardcoreGems > 0)) {
                tid = "";
                api.v1.ui.toast("Hardcore: you have no retries left.", { type: "info" });
                return;
            }
        }
        if (!origMsg.attempts) origMsg.attempts = [];
        origMsg.attempts.push({ id: newId, text: "" });
        origMsg.current = origMsg.attempts.length;
        await saveChatState(s);
        try {
            const _rc = await getAppCache();
            (_rc as any).chat_sim_alt_recovery = { tid, msgId, attemptId: newId };
            await saveAppCache(_rc);
        } catch (e) {}
        await renderChatWindow(contactId, false);

        // 2. The same character writes the new version.
        if (contact.isGroup && (contact.memberIds || []).indexOf(origMsg.senderId) !== -1) {
            alt.senderId = origMsg.senderId;
            _forcedGenSenderId = origMsg.senderId;
        }
        await generateChatReply(contactId, null, false, true, undefined, undefined, undefined, false, false, false, { altReply: alt });
        if (!alt.text) api.v1.ui.toast("Alt generation produced no reply.", { type: "warning" });
    } catch (e) {
        api.v1.error("[Alt] generation failed", e);
        api.v1.ui.toast("Alt generation failed.", { type: "error" });
    } finally {
        // 3. Fill in the attempt, or take it out again.
        try {
            const s = await getChatState();
            const m = tid ? findMsg(s) : undefined;
            if (m && finishAltAttempt(m, newId, alt.text || "")) {
                if (alt.text) await consumeRealismAttempt(s, tid);   // 9.1.11: does nothing outside hardcore
                const said = (s.threads[tid] || []).filter(x => x.senderId !== SYSTEM_ID);
                if (alt.text && alt.thought && said.length && said[said.length - 1].id === msgId) {
                    const who = s.contacts.find(c => c.lorebookId === m.senderId);
                    if (!s.threadThoughts) s.threadThoughts = {};
                    s.threadThoughts[tid] = { thought: alt.thought, sender: who ? (cleanNameForContext(who.displayName) || who.displayName) : undefined, msgId };
                }
                await saveChatState(s, { fastPath: true });
                if (alt.text) void broadcastThreadMessagesRemoved(contactId, tid, [msgId], "swipe");
                await pruneStaleMessengerImageRequests(s);
            }
            await clearAltRecovery();
        } catch (e) { api.v1.error("[Alt] could not store the new version", e); }
        _altGenMsgId = null;
        await redrawChatIfOpen(contactId);
    }
}

// Writes the text into an attempt, or removes the attempt when there is no text.
function finishAltAttempt(m: ChatMessage, attemptId: string, text: string): boolean {
    const i = (m.attempts || []).findIndex(a => a.id === attemptId);
    if (i === -1) return false;
    if (text) { m.attempts![i].text = text; return true; }
    m.attempts!.splice(i, 1);
    if (!m.attempts!.length) { delete m.attempts; delete m.current; }
    else if ((m.current ?? 0) > i) m.current = (m.current as number) - 1;
    return true;
}
