// ── Roleplay: end scene & past scenes ───────────────────────────────────────
// archive; a short summary card takes their place. The model then reads the
// summary instead of the whole scene, and the chat stays short. A past scene
// can be read again or put back.
type ArchivedScene = { id: string; title: string; summary: string; endedAt: number; messages: ChatMessage[] };
const STORAGE_KEY_SCENE_ARCHIVE = "scene_archive";
async function getSceneArchive(): Promise<Record<string, ArchivedScene[]>> {
    const v = _tryParseObjectLikeStorageValue(await guardedHistoryStorageGet(STORAGE_KEY_SCENE_ARCHIVE));
    return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, ArchivedScene[]> : {};
}
async function saveSceneArchive(all: Record<string, ArchivedScene[]>): Promise<void> {
    await guardedHistoryStorageSet(STORAGE_KEY_SCENE_ARCHIVE, all);
}
// 9.1.11: what the app cache keeps for one chat (by thread id) and for one contact (by contact id).
// Wipe, Delete and Link Lorebook all use these lists, so add a new store here.
const CACHE_KEYS_BY_CHAT = ["snapshot_memo", "scene_cards", "chat_sim_left", "chat_sim_skip", "chat_sim_thought_frozen", "chat_sim_thoughts_read", "chat_sim_thought_peek"];
const CACHE_KEYS_BY_CONTACT = ["chat_sim_hex", "snapshot_pov", "rp_conditions", "chat_sim_director", "daily_outfits",
    "chat_sim_draft_msg", "chat_sim_attachment_media_body", "chat_sim_force_image", "chat_sim_force_scroll_bottom", "live_avatar_sd", "onlineState"];
// A wiped or deleted chat also forgets its scene card and where its snapshots
// were taken (8.71.0: those leaked into the next chat's photos).
async function dropSceneArchive(tid: string): Promise<void> {
    try { const a = await getSceneArchive(); if (a[tid]) { delete a[tid]; await saveSceneArchive(a); } } catch {}
    try {
        const c = await getAppCache() as any;
        let dirty = false;
        for (const k of CACHE_KEYS_BY_CHAT) if (c[k] && typeof c[k] === "object" && tid in c[k]) { delete c[k][tid]; dirty = true; }
        if (dirty) await saveAppCache(c);
    } catch {}
}
async function archivedSceneImageIds(): Promise<Set<string>> {
    const out = new Set<string>();
    try {
        for (const list of Object.values(await getSceneArchive())) {
            for (const sc of (Array.isArray(list) ? list : [])) for (const m of (sc.messages || [])) { for (const id of allImageIdsForMessage(m)) out.add(id); }
        }
    } catch {}
    return out;
}
function sceneLineForSummary(m: ChatMessage, nameOf: (id: string) => string): string {
    if (m.call) return callContextLine(m) || "";
    let t = String(getActiveMsgText(m) || "").replace(/\[?\s*⦗[\s\S]*?(?:⟭|⦘)\s*\]?/g, "[photo]").replace(/\s+/g, " ").trim();
    if (!t) return "";
    if (t.length > 500) t = t.slice(0, 500) + "…";
    return m.senderId === SYSTEM_ID ? `(${t})` : `${nameOf(m.senderId)}: ${t}`;
}
async function endScene(contactId: string, count: number): Promise<boolean> {
    if (count >= 2 && await endOpenCall(contactId, "scene_end")) count++;   // 9.1.12: the new end line belongs to the scene
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || contact.isGroup) return false;
    const tid = getThreadId(state.currentPersonaId, contactId, false);
    const hist = state.threads[tid] || [];
    const n = Math.min(count, hist.length);
    if (n < 2) return false;
    const sceneMsgs = hist.slice(hist.length - n);
    const nameOf = (id: string) => state.contacts.find(c => c.lorebookId === id)?.displayName || "Someone";
    let tx = sceneMsgs.map(m => sceneLineForSummary(m, nameOf)).filter(Boolean).join("\n");
    if (tx.length > 14000) tx = "(the start of the scene is left out)\n" + tx.slice(-14000);
    const _allEnts = await api.v1.lorebook.entries();
    const _ce = (_allEnts || []).find((e: any) => e && e.id === contactId);
    const _sys = [
        "You summarize completed roleplay scenes factually. Do NOT write in character, do NOT include thoughts or narration markers.",
        _ce && String(_ce.text || "").trim() ? `--- Character: ${_ce.displayName || contact.displayName} ---\n${String(_ce.text).slice(0, 3000)}` : ""
    ].filter(Boolean).join("\n\n");
    const _user = `[ THE SCENE ]\n${tx}\n\n[ TASK. This scene is over. Write it up so the story can carry on without the full text. Answer in exactly this form and nothing else (no markdown bolding or bullets):\nTITLE: a title of at most five words\nSUMMARY: three to five sentences, past tense, third person, using the characters' names: where it was, what happened in order, how it ended, and anything that matters afterwards (promises, decisions, changed feelings, secrets learned, where people are now). Only what the scene shows. ]`;
    const _gp = await getEffectiveGenParams();
    const params = { ..._gp, max_tokens: 1100, temperature: Math.min(Number((_gp as any).temperature ?? 1), 0.5) } as GenerationParams;
    const res = await routedGenerate([{ role: "system", content: _sys }, { role: "user", content: _user }], params);
    try { await appendOutputTokenUsage(String(res?.choices?.[0]?.text || ""), String(params.model || ""), "End scene"); } catch {}   // 8.71.0
    const raw = stripReasoningArtifacts(formatRawModelReply(String(res?.choices?.[0]?.text || "").trim(), resolveModelCodeForFormatting(String(params.model || ""))));
    const tm = raw.match(/^\s*(?:[-*]\s*)?(?:\*\*)?TITLE(?:\*\*)?\s*[:\-]\s*([^\n]*)/im);
    const sm = raw.match(/^\s*(?:[-*]\s*)?(?:\*\*)?SUMMARY(?:\*\*)?\s*[:\-]\s*([\s\S]*)$/im);
    const title = (tm ? tm[1] : "").replace(/["*]/g, "").trim().slice(0, 60) || "Scene";
    const summary = (sm ? sm[1] : raw.replace(/^\s*TITLE[^\n]*\n?/im, "")).replace(/^\*\*\s*/, "").replace(/\s+/g, " ").trim().slice(0, 1400);
    if (summary.length < 30) { api.v1.error(`[Scene] the summary came back empty. The model returned:\n${raw.slice(0, 600)}`); return false; }
    // Re-read: the chat may have moved while the summary was written.
    const st2 = await getChatState();
    const h2 = st2.threads[tid] || [];
    const ids = new Set(sceneMsgs.map(m => m.id));
    const firstIdx = h2.findIndex(m => ids.has(m.id));
    if (firstIdx < 0) return false;
    const kept = h2.filter(m => !ids.has(m.id));
    const last = sceneMsgs[sceneMsgs.length - 1];
    const sceneId = api.v1.uuid();
    const card: any = { id: api.v1.uuid(), senderId: SYSTEM_ID, text: summary, timestamp: Number(last.timestamp) || Date.now(), displayTime: last.displayTime, blurb: { source: `Scene · ${title}` }, scene: { id: sceneId } };
    kept.splice(firstIdx, 0, card);
    const arch = await getSceneArchive();
    arch[tid] = [...(Array.isArray(arch[tid]) ? arch[tid] : []), { id: sceneId, title, summary, endedAt: Date.now(), messages: sceneMsgs }];
    await saveSceneArchive(arch);          // archive first: if the next save fails nothing is lost
    st2.threads[tid] = kept;
    await saveChatState(st2);
    delete viewEnds[tid];
    api.v1.log(`[Scene] ended "${title}": ${sceneMsgs.length} messages folded into a summary`);
    return true;
}

async function restoreScene(contactId: string, tid: string, sceneId: string): Promise<boolean> {
    const arch = await getSceneArchive();
    const list = Array.isArray(arch[tid]) ? arch[tid] : [];
    const sc = list.find(x => x.id === sceneId);
    if (!sc) return false;
    const st = await getChatState();
    const h = st.threads[tid] || [];
    const at = h.findIndex(m => (m as any).scene && (m as any).scene.id === sceneId);
    if (at >= 0) h.splice(at, 1, ...sc.messages);
    else {
        const firstTs = Number(sc.messages[0]?.timestamp) || 0;
        let pos = h.findIndex(m => (Number(m.timestamp) || 0) > firstTs);
        if (pos < 0) pos = h.length;
        h.splice(pos, 0, ...sc.messages);
    }
    st.threads[tid] = h;
    await saveChatState(st);
    arch[tid] = list.filter(x => x.id !== sceneId);
    if (!arch[tid].length) delete arch[tid];
    await saveSceneArchive(arch);
    delete viewEnds[tid];
    return true;
}
async function openPastScenesModal(contactId: string, tid: string): Promise<void> {
    const st = await getChatState();
    const nameOf = (id: string) => st.contacts.find(c => c.lorebookId === id)?.displayName || "Someone";
    let handle: any = null;
    const openList = async () => {
        const list = ((await getSceneArchive())[tid] || []).slice().reverse();
        handle = await navModalOpen({
            title: "Past scenes", size: "small",
            content: list.length ? list.map(sc => api.v1.ui.part.button({
                text: `${sc.title}  ·  ${sc.messages.length} messages  ›`,
                style: { width: "100%", padding: "8px", margin: "3px 0", textAlign: "left", fontSize: "0.85em" },
                callback: async () => { try { await handle?.close(); } catch {} await openOne(sc.id); }
            })) : [api.v1.ui.part.text({ text: "No scenes have been ended in this chat yet.", style: { fontSize: "0.85em", opacity: "0.7" } })]
        });
    };
    const openOne = async (sceneId: string) => {
        const sc = ((await getSceneArchive())[tid] || []).find(x => x.id === sceneId);
        if (!sc) { await openList(); return; }
        let body = sc.messages.map(m => sceneLineForSummary(m, nameOf)).filter(Boolean).join("\n\n");
        if (body.length > 9000) body = body.slice(0, 9000) + "\n\n… (the rest is shown when you put the scene back)";
        handle = await navModalOpen({
            title: sc.title, size: "small",
            content: [
                api.v1.ui.part.text({ text: sc.summary, style: { fontSize: "0.82em", fontStyle: "italic", opacity: "0.85", margin: "0 0 8px", lineHeight: "1.45" } }),
                api.v1.ui.part.text({ text: body, style: { fontSize: "0.8em", whiteSpace: "pre-wrap", lineHeight: "1.45", maxHeight: "50vh", overflowY: "auto" } }),
                api.v1.ui.part.row({ style: { gap: "8px", margin: "10px 0 0" }, content: [
                    api.v1.ui.part.button({ text: "Put back in the chat", style: { flex: "2", padding: "6px" }, callback: noDoubleTap(async () => {
                        const ok = await restoreScene(contactId, tid, sceneId);
                        try { await handle?.close(); } catch {}
                        api.v1.ui.toast(ok ? "Scene put back in the chat." : "Could not find that scene.", { type: ok ? "success" : "warning" });
                        await renderChatWindow(contactId, false);
                    }) }),
                ] }),
            ]
        });
    };
    await openList();
}
async function openEndSceneModal(contactId: string, tid: string): Promise<void> {
    const st = await getChatState();
    const hist = st.threads[tid] || [];
    let lastBreak = -1;
    for (let i = hist.length - 1; i >= 0; i--) { if ((hist[i] as any).scene) { lastBreak = i; break; } }
    const since = hist.length - (lastBreak + 1);
    let handle: any = null;
    const run = async (count: number) => {
        try { await handle?.close(); } catch {}
        if (isGeneratingChat || isGeneratingSceneShot || isSummarizingChat) { api.v1.ui.toast("Wait until the current generation is finished.", { type: "info" }); return; }
        api.v1.ui.toast("Writing up the scene…", { type: "info" });
        try {
            const ok = await endScene(contactId, count);
            api.v1.ui.toast(ok ? "Scene ended. Its summary is in the chat; the full scene is under Past scenes." : "Could not end the scene. See the console.", { type: ok ? "success" : "warning" });
        } catch (e) { api.v1.error("[Scene] could not end the scene", e); api.v1.ui.toast("Could not end the scene. See the console.", { type: "error" }); }
        await redrawChatIfOpen(contactId);
    };
    const opts: UIPart[] = [];
    if (since >= 2) opts.push(api.v1.ui.part.button({ text: lastBreak >= 0 ? `Everything since the last scene (${since} messages)` : `The whole chat so far (${since} messages)`, style: { width: "100%", padding: "8px", margin: "3px 0" }, callback: async () => { await run(since); } }));
    for (const k of [20, 40, 80]) if (since > k) opts.push(api.v1.ui.part.button({ text: `Only the last ${k} messages`, style: { width: "100%", padding: "8px", margin: "3px 0" }, callback: async () => { await run(k); } }));
    handle = await navModalOpen({
        title: "End scene", size: "small",
        content: [
            api.v1.ui.part.text({ text: "The scene's messages are folded into a short summary card. The character then remembers the summary instead of every line, and the chat gets shorter. Nothing is deleted: the full scene stays under Past scenes and can be put back.", style: { fontSize: "0.78em", opacity: "0.75", margin: "0 0 8px", lineHeight: "1.45" } }),
            ...(opts.length ? opts : [api.v1.ui.part.text({ text: "There is nothing to end yet.", style: { fontSize: "0.85em", opacity: "0.7" } })])
        ]
    });
}

// Core generation pipeline: saves the user's message, builds the full AI context
// (persona, lorebook, story text, transcript), calls the NAI API, parses the response,
// extracts optional CoT THOUGHT block, timestamps and stores the AI reply.

