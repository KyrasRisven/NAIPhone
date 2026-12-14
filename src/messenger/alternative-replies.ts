// ── Messenger: alternative replies ──────────────────────────────────────────
// Generates an alternative reply for an existing AI message and stores it in msg.attempts[].

var _altFullThread: { tid: string; thread: ChatMessage[] } | null = null;

async function clearAltRecovery(): Promise<void> {
    try {
        const c = await getAppCache();
        if ((c as any).chat_sim_alt_recovery) { delete (c as any).chat_sim_alt_recovery; await saveAppCache(c); }
    } catch (e) {}
}
// Once per session: a thread left cut short by a page that died mid-alt-reply.
let _altRecoveryChecked = false;
async function recoverInterruptedAltReply(): Promise<void> {
    if (_altRecoveryChecked || _altGenMsgId) return;
    _altRecoveryChecked = true;
    try {
        const c = await getAppCache();
        const r = (c as any).chat_sim_alt_recovery;
        if (!r || typeof r.tid !== "string" || !Array.isArray(r.thread)) return;
        const st = await getChatState();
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

async function generateAltReply(contactId: string, msgId: string) {
    if (_altGenMsgId) return;
    _altGenMsgId = msgId;
    _altFullThread = null;
    try {
        // 1. Add empty attempt placeholder (don't trim thread — keep all messages visible)
        const s = await getChatState();
        const contact = s.contacts.find(c => c.lorebookId === contactId);
        if (!contact) return;
        const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
        const thread = s.threads[tid] || [];
        const msgIdx = thread.findIndex(m => m.id === msgId);
        if (msgIdx === -1) return;
        const origMsg = thread[msgIdx];
        if (!origMsg.attempts) origMsg.attempts = [];
        const newId = api.v1.uuid();
        origMsg.attempts.push({ id: newId, text: "" });
        origMsg.current = origMsg.attempts.length;
        await saveChatState(s);
        await renderChatWindow(contactId, false); // show typing... bubble, rest of thread intact

        // 2. Temporarily trim thread ONLY for generation context (don't save trimmed state)
        //    We do this by saving the trimmed state, generating, then restoring
        //    But we do it atomically: save trim → generate → capture → restore in one sequence
        //    To avoid the full-thread disappearing during generation render calls,
        //    we use a special sentinel: store trimmed state, generate, restore immediately after
        const s2 = await getChatState();
        const fullThread = s2.threads[tid].map(m => ({
            ...m,
            attempts: m.attempts ? m.attempts.map(a => ({...a})) : undefined
        }));
        // 8.37.0: if generation failed after this point, the thread stayed cut
        // short and every later message was lost. Kept here for the catch, and in
        // the app cache in case the page dies mid-generation.
        _altFullThread = { tid, thread: fullThread };
        try {
            const _rc = await getAppCache();
            (_rc as any).chat_sim_alt_recovery = { tid, thread: fullThread, at: Date.now() };
            await saveAppCache(_rc);
        } catch (e) {}
        s2.threads[tid] = s2.threads[tid].slice(0, msgIdx);
        await saveChatState(s2, { fastPath: true });

        // 3. Generate (uses trimmed context, pushes new AI msg to trimmed thread)
        // Suppress re-renders during generation so the trimmed thread doesn't flash on screen
        _suppressRender = true;
        await generateChatReply(contactId, null, false, false);
        _suppressRender = false;

        // 4. Capture generated text from trimmed thread
        const sGen = await getChatState();
        const genThread = sGen.threads[tid] || [];
        const generatedMsg = genThread[msgIdx]; // AI reply appended at position msgIdx
        const generatedText = generatedMsg?.text || "";

        // 5. Restore full thread and write generated text into the attempt
        const sRestore = await getChatState();
        sRestore.threads[tid] = fullThread;
        const targetMsg = sRestore.threads[tid].find(m => m.id === msgId);
        if (targetMsg) {
            if (!targetMsg.attempts) targetMsg.attempts = [];
            const aidx = targetMsg.attempts.findIndex(a => a.id === newId);
            if (aidx !== -1) {
                if (generatedText) {
                    targetMsg.attempts[aidx].text = generatedText;
                } else {
                    targetMsg.attempts.splice(aidx, 1);
                    if (targetMsg.attempts.length === 0) { delete targetMsg.attempts; delete targetMsg.current; }
                    else { targetMsg.current = Math.max(0, (targetMsg.current ?? 1) - 1); }
                    api.v1.ui.toast("Alt generation produced no reply.", { type: "warning" });
                }
            }
        }
        await saveChatState(sRestore, { fastPath: true });
        _altFullThread = null;
        await clearAltRecovery();
        await pruneStaleMessengerImageRequests(sRestore);
    } catch(e) {
        api.v1.ui.toast("Alt generation failed.", { type: "error" });
        // 8.37.0: put the whole thread back first.
        if (_altFullThread) {
            try {
                const sFix = await getChatState();
                const back = _altFullThread.thread;
                const tm = back.find(m => m.id === msgId);
                if (tm && tm.attempts) {
                    tm.attempts = tm.attempts.filter(a => a.text);
                    if (tm.attempts.length === 0) { delete tm.attempts; delete tm.current; }
                    else if (typeof tm.current === "number" && tm.current > tm.attempts.length) tm.current = tm.attempts.length;
                }
                sFix.threads[_altFullThread.tid] = back;
                await saveChatState(sFix, { fastPath: true });
                _altFullThread = null;
                await clearAltRecovery();
            } catch (e2) { api.v1.error("[Alt] restore failed; recovery copy kept", e2); }
        }
        // Best-effort: restore original thread if possible
        try {
            const sErr = await getChatState();
            const contact2 = sErr.contacts.find(c => c.lorebookId === contactId);
            if (contact2) {
                const tid2 = getThreadId(sErr.currentPersonaId, contactId, !!contact2.isGroup);
                const m = (sErr.threads[tid2] || []).find(m => m.id === msgId);
                if (m?.attempts) {
                    m.attempts = m.attempts.filter(a => a.text);
                    if (m.attempts.length === 0) { delete m.attempts; delete m.current; }
                    await saveChatState(sErr, { fastPath: true });
                }
            }
        } catch {}
    } finally {
        _suppressRender = false;
        _altGenMsgId = null;
        await renderChatWindow(contactId, false);
    }
}

