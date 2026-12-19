// ── Plix ────────────────────────────────────────────────────────────────────
//
// A little gooey assistant who talks to the player OUTSIDE the story. He takes
// feedback ("this is dragging", "make Vic more jealous") and turns it into
// changes to the controls the story already has: the story arc, a chat's arc,
// a chat's pacing, a whisper for one chat's next reply, or a one-time note for
// whatever is generated next. He never writes story or chat text himself.
// Every change he makes is listed in his reply and can be undone.
//
// He answers in a small line protocol, so his "actions" are easy to check:
//   SAY: what Plix tells the player
//   DO: <action> | <argument>
// Unknown or malformed actions are ignored.

interface PlixLogEntry { who: "me" | "plix"; text: string; at: number; }
interface PlixSnapshot { story: StoryArc | null; chats: Record<string, { arc: StoryArc | null; pacing: string; whisper: string }>; note: string; }
// 9.1.11: what the controls were before and after Plix's changes, so an undo touches only those.
interface PlixUndo { before: PlixSnapshot; after: PlixSnapshot; }
const STORAGE_KEY_PLIX = "naiphone_plix";
const PLIX_LOG_MAX = 40;
let _isPlixBusy = false; // 9.1.11: Plix writes an answer; included in anyGenerationInProgress()

// used (9.1.11): the last note that went into the story text. See peekStoryPlixNote.
type PlixState = { log: PlixLogEntry[]; note: string; undo: PlixUndo | null; used?: { id: string; text: string } };
const STORAGE_KEY_PLIX_USED = "plix_note_used";
async function getPlixState(): Promise<PlixState> {
    let raw: any = null;
    try { raw = await guardedStoryStorageGet(STORAGE_KEY_PLIX); } catch { }
    return {
        log: Array.isArray(raw?.log) ? raw.log.slice(-PLIX_LOG_MAX) : [],
        note: String(raw?.note || ""),
        undo: raw?.undo?.before && raw.undo.after ? raw.undo : null,
        ...(raw?.used && typeof raw.used.id === "string" && typeof raw.used.text === "string" ? { used: raw.used } : {})
    };
}

async function savePlixState(st: PlixState): Promise<void> {
    st.log = st.log.slice(-PLIX_LOG_MAX);
    await guardedStoryStorageSet(STORAGE_KEY_PLIX, st);
}

// A note for the next generation anywhere: the next chat reply, or the next
// story generation if the story arc steers the story. Used once.
async function consumePlixNote(): Promise<string> {
    const st = await getPlixState();
    if (!st.note.trim()) return "";
    const n = st.note.trim();
    st.note = "";
    await savePlixState(st);
    return n;
}

// 9.1.11: the note for the story text. A finished text marks the note as used in the story
// history, so an undo or a retry of that text takes the mark away and the note counts again.
let _storyPlixNoteOut = "";
async function peekStoryPlixNote(): Promise<string> {
    const st = await getPlixState();
    let n = st.note.trim();
    if (!n && st.used) {
        let mark: any = null;
        try { mark = await guardedHistoryStorageGet(STORAGE_KEY_PLIX_USED); } catch { }
        if (mark !== st.used.id) n = st.used.text;
    }
    _storyPlixNoteOut = n;
    return n;
}
async function markStoryPlixNoteUsed(): Promise<void> {
    const n = _storyPlixNoteOut;
    _storyPlixNoteOut = "";
    if (!n) return;
    const st = await getPlixState();
    if (st.note.trim() === n) { st.note = ""; st.used = { id: api.v1.uuid(), text: n }; await savePlixState(st); }
    if (st.used && st.used.text === n) await guardedHistoryStorageSet(STORAGE_KEY_PLIX_USED, st.used.id);
}

async function peekPlixNote(): Promise<string> {
    return (await getPlixState()).note.trim();
}

function plixFace(mood: string): string {
    return mood === "think" ? "◕ ‿ ◕" : mood === "oops" ? "◕ ︵ ◕" : "◕ ᴗ ◕";
}

function plixBlob(mood: string, size = 64): UIPart {
    const hue = mood === "think" ? "#7c5cff, #b388ff" : mood === "oops" ? "#ff6b9a, #ffb3c7" : "#a259ff, #ff7ad9";
    return api.v1.ui.part.row({
        style: { justifyContent: "center", margin: "4px 0 6px" },
        content: [api.v1.ui.part.text({
            text: plixFace(mood),
            style: {
                width: `${size}px`, height: `${size}px`, lineHeight: `${size}px`, textAlign: "center",
                borderRadius: "46% 54% 52% 48% / 55% 45% 55% 45%",
                background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.55), transparent 40%), linear-gradient(135deg, ${hue})`,
                boxShadow: "0 6px 18px rgba(162,89,255,0.45), inset 0 -6px 12px rgba(0,0,0,0.15)",
                color: "#2a1050", fontWeight: "700", fontSize: `${Math.round(size * 0.22)}px`, margin: "0"
            }
        })]
    });
}

// What Plix knows when he answers. Arcs in full (he is the author's helper),
// plus each chat's pacing and the last few messages of the chat in focus.
async function buildPlixContext(focusId: string | null): Promise<string> {
    const s = await getChatState();
    const me = await resolveDisplayName(s.currentPersonaId);
    const parts: string[] = [`The player is ${me}.`];
    const sa = await getArc("story");
    parts.push(sa
        ? `STORY ARC (${sa.enabled ? "on" : "paused"}; pace: ${ARC_PACE[sa.pace].label}, ${Math.min(sa.sinceBeat, ARC_PACE[sa.pace].minReplies)} of ${ARC_PACE[sa.pace].minReplies} replies into the current beat; steers chats: ${sa.inChats ? "yes" : "no"}; steers story text: ${sa.inStory ? "yes" : "no"}):\n` +
          sa.beats.map((b, i) => `${i + 1}. ${b.done ? "[done] " : ""}${b.text}`).join("\n") + `\nEnding (${sa.endingMode === "fixed" ? "fixed" : "direction"}): ${sa.ending || "(none)"}`
        : "STORY ARC: none yet.");
    const chats = s.contacts.filter(c => c.inContacts !== false && c.lorebookId !== s.currentPersonaId && c.lorebookId !== PROTAGONIST_ID && !isEavesdropThread(c));
    const rows: string[] = [];
    for (const c of chats.slice(0, 25)) {
        const d: any = await getDirectorData(c.lorebookId);
        const ca = normalizeStoryArc(d.arc);
        rows.push(`- ${c.displayName}${c.isGroup ? " (group)" : ""}: pacing ${d.pacing || "off"}${ca && arcIsActive(ca) ? `; chat arc next beat: ${(arcCurrentBeat(ca) || { text: "(all done)" }).text}` : ""}`);
    }
    parts.push(`CHATS:\n${rows.join("\n") || "(none)"}`);
    if (focusId) {
        const fc = s.contacts.find(c => c.lorebookId === focusId);
        if (fc) parts.push(`THE PLAYER OPENED YOU FROM THE CHAT WITH ${fc.displayName}. Recent messages there:\n${(await chatTranscriptForArc(focusId)).slice(-3000) || "(empty)"}`);
    } else {
        const tail = await storyTailForArc(1500);
        if (tail.trim()) parts.push(`END OF THE STORY TEXT:\n${tail}`);
    }
    const pn = await peekPlixNote();
    if (pn) parts.push(`A note for the next generation is already waiting: ${pn}`);
    return parts.join("\n\n");
}

const PLIX_RULES = `You are Plix, a small cheerful gooey assistant who lives in the player's phone. You talk with the player OUT OF CHARACTER about the story: you are not in it, and you never write story text or messages for characters.
You can change the story's controls. Use an action only when the player asks for a change or clearly wants one. Actions, one per line:
DO: beat add | <one short sentence>          (adds a beat to the story arc, right after the current one)
DO: beat replace | <one short sentence>      (rewrites the story arc's current beat)
DO: beat done                                (marks the story arc's current beat as happened)
DO: pace | slow|steady|quick                 (how many replies each story beat takes: slow burn 30, steady 12, quick 4)
DO: ending | <one or two sentences>          (sets where the story is heading)
DO: chat beat add | <chat name> | <sentence> (a beat for that one chat's own arc)
DO: pacing | <chat name> | off|steady|push   (steady keeps things moving, push drives to a turning point)
DO: whisper | <chat name> | <note>           (shapes only that chat's next reply)
DO: note | <note>                            (shapes the very next thing generated, in any chat or the story)
Rules: keep beats concrete and short. Do not reveal beats the player has not seen when they ask where things are going; give a teasing, spoiler-light answer unless they ask for spoilers. If they only ask a question, answer it with no actions.
Answer in this format and nothing else:
SAY: <one to three short, friendly sentences, with at most one emoji>
DO: ... (zero or more lines)`;

function findChatByName(s: ChatStorage, name: string): ChatContact | null {
    const n = name.trim().toLowerCase();
    if (!n) return null;
    const cs = s.contacts.filter(c => c.lorebookId !== s.currentPersonaId && !isDeletedContact(s, c.lorebookId));
    return cs.find(c => c.displayName.toLowerCase() === n) || cs.find(c => c.displayName.toLowerCase().startsWith(n)) || cs.find(c => n.startsWith(c.displayName.toLowerCase())) || null;
}

async function takePlixSnapshot(chatIds: string[]): Promise<PlixSnapshot> {
    const chats: PlixSnapshot["chats"] = {};
    for (const id of chatIds) {
        const d: any = await getDirectorData(id);
        chats[id] = { arc: normalizeStoryArc(d.arc), pacing: d.pacing || "", whisper: d.whisper || "" };
    }
    // A copy: the next getArc can give the same stored object.
    return JSON.parse(JSON.stringify({ story: await getArc("story"), chats, note: (await getPlixState()).note }));
}

// Applies Plix's actions. Returns a readable line per change.
async function applyPlixActions(lines: string[]): Promise<string[]> {
    const s = await getChatState();
    const done: string[] = [];
    let storyBeatInsertOffset = 0;
    const chatBeatInsertOffsets = new Map<string, number>();
    const storyArc = (): Promise<StoryArc> => getArc("story").then(a => a || emptyStoryArc());
    for (const line of lines) {
        const p = line.split("|").map(x => x.trim().replace(/^<(.+)>$/, "$1").trim());
        const cmd = (p[0] || "").toLowerCase().replace(/\s+/g, " ");
        try {
            if (cmd === "beat add" && p[1]) {
                const a = await storyArc();
                const at = a.beats.findIndex(b => !b.done);
                const nb = { id: arcBeatId(), text: p[1] };
                if (at < 0) a.beats.push(nb); else { a.beats.splice(at + 1 + storyBeatInsertOffset, 0, nb); storyBeatInsertOffset++; }
                a.enabled = true;
                await saveArc("story", a); done.push(`➕ Story beat: ${p[1]}`);
            } else if (cmd === "beat replace" && p[1]) {
                const a = await storyArc();
                const cur = arcCurrentBeat(a);
                if (cur) { cur.text = p[1]; } else a.beats.push({ id: arcBeatId(), text: p[1] });
                if (a.pendingBeatId === cur?.id) delete a.pendingBeatId;
                await saveArc("story", a); done.push(`✏️ Current story beat: ${p[1]}`);
            } else if (cmd === "beat done") {
                const a = await storyArc();
                const cur = arcCurrentBeat(a);
                if (cur) { cur.done = true; a.sinceBeat = 0; delete a.pendingBeatId; await saveArc("story", a); done.push(`✓ Beat done: ${cur.text}`); }
            } else if (cmd === "pace" && p[1]) {
                const v = p[1].toLowerCase();
                const pace: ArcPace = v.startsWith("slow") ? "slow" : v.startsWith("quick") || v.startsWith("fast") ? "quick" : "steady";
                const a = await storyArc(); a.pace = pace;
                await saveArc("story", a); done.push(`🐢 Story pace: ${ARC_PACE[pace].label}`);
            } else if (cmd === "ending" && p[1]) {
                const a = await storyArc();
                a.ending = p[1]; a.enabled = true;
                await saveArc("story", a); done.push(`🏁 Ending: ${p[1]}`);
            } else if (cmd === "chat beat add" && p[1] && p[2]) {
                const c = findChatByName(s, p[1]); if (!c) continue;
                const a = (await getArc(c.lorebookId)) || emptyStoryArc();
                const at = a.beats.findIndex(b => !b.done);
                const off = chatBeatInsertOffsets.get(c.lorebookId) || 0;
                const nb = { id: arcBeatId(), text: p[2] };
                if (at < 0) a.beats.push(nb); else { a.beats.splice(at + 1 + off, 0, nb); chatBeatInsertOffsets.set(c.lorebookId, off + 1); }
                a.enabled = true;
                await saveArc(c.lorebookId, a); done.push(`➕ Beat for ${c.displayName}: ${p[2]}`);
            } else if (cmd === "pacing" && p[1] && p[2]) {
                const c = findChatByName(s, p[1]); if (!c) continue;
                const v = p[2].toLowerCase();
                const pace = v.startsWith("push") ? "push" : v.startsWith("steady") ? "steady" : "";
                await setDirectorData(c.lorebookId, { pacing: pace } as any);
                done.push(`⏱ ${c.displayName}: pacing ${DIRECTOR_PACING_LABEL[pace]}`);
            } else if (cmd === "whisper" && p[1] && p[2]) {
                const c = findChatByName(s, p[1]); if (!c) continue;
                await setDirectorData(c.lorebookId, { whisper: p[2] });
                done.push(`🤫 Whisper for ${c.displayName}'s next reply: ${p[2]}`);
            } else if (cmd === "note" && p[1]) {
                const st = await getPlixState(); st.note = p[1]; await savePlixState(st);
                done.push(`📝 Note for what comes next: ${p[1]}`);
            }
        } catch (e) { api.v1.log("[Plix] action failed:", line, e); }
    }
    return done;
}

async function askPlix(message: string, focusId: string | null): Promise<{ say: string; changes: string[] }> {
    const st = await getPlixState();
    const history = st.log.slice(-8).map(e => `${e.who === "me" ? "Player" : "Plix"}: ${e.text.split("\n\n")[0].trim()}`).join("\n");
    const sys = [
        PLIX_RULES,
        `--- What you can see ---\n${await buildPlixContext(focusId)}`
    ].filter(Boolean).join("\n\n");
    const user = [
        history ? `--- Earlier conversation ---\n${history}` : "",
        `--- The player says ---\n${message}`,
        "Answer in this format and nothing else (no markdown bolding or bullets on SAY/DO):\nSAY: <one to three short, friendly sentences, with at most one emoji>\nDO: ... (zero or more lines)"
    ].filter(Boolean).join("\n\n");
    const genParams = await getEffectiveGenParams();
    const response = await routedGenerate([{ role: "system", content: sys }, { role: "user", content: user }], { ...genParams, max_tokens: 520 });
    let raw = String(response?.choices?.[0]?.text || "");
    await appendOutputTokenUsage(raw, genParams.model, "Plix");
    raw = stripReasoningArtifacts(raw).trim();
    const sayM = raw.match(/^\s*(?:[-*]\s*)?(?:\*\*)?SAY(?:\*\*)?\s*:\s*(?:\*\*)?\s*([\s\S]*?)(?=\n\s*(?:[-*]\s*)?(?:\*\*)?DO(?:\*\*)?\s*:|$)/im);
    const doRx = /^\s*(?:[-*]\s*)?(?:\*\*)?DO(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.+)$/gim;
    const say = (sayM ? sayM[1] : raw.split("\n").filter(l => !/^\s*(?:[-*]\s*)?(?:\*\*)?DO(?:\*\*)?\s*:/i.test(l)).join(" ")).replace(/^\*\*\s*/, "").replace(/\s+/g, " ").trim().slice(0, 600) || "Hmm, I got a bit wobbly there. Try again? 🫧";
    const actions = Array.from(raw.matchAll(doRx)).map(m => m[1].replace(/^\*\*\s*/, "").trim()).slice(0, 6);
    let changes: string[] = [];
    if (actions.length) {
        const ids = s_allChatIds(await getChatState());
        const before = await takePlixSnapshot(ids);
        changes = await applyPlixActions(actions);
        const after = await takePlixSnapshot(ids);
        for (const id of ids) if (JSON.stringify(before.chats[id]) === JSON.stringify(after.chats[id])) { delete before.chats[id]; delete after.chats[id]; }
        const st2 = await getPlixState();
        st2.undo = changes.length ? { before, after } : st2.undo;
        await savePlixState(st2);
    }
    return { say, changes };
}

function s_allChatIds(s: ChatStorage): string[] {
    return s.contacts.filter(c => c.lorebookId !== s.currentPersonaId).map(c => c.lorebookId);
}

// 9.1.11: takes Plix's own changes out of an arc. What the player (or the story) changed after
// them stays: a value goes back only while it is still the one that Plix set.
function plixArcUndone(before: StoryArc | null, after: StoryArc | null, now: StoryArc | null): StoryArc | null {
    if (!after || !now || JSON.stringify(before) === JSON.stringify(after)) return now;
    const b: any = before || emptyStoryArc(), a: any = after, out: any = now;
    for (const k of ["enabled", "ending", "pace"]) if (b[k] !== a[k] && out[k] === a[k]) out[k] = b[k];
    out.sinceBeat = Math.max(0, out.sinceBeat + b.sinceBeat - a.sinceBeat);
    const byId = (arc: StoryArc, id: string) => arc.beats.find(x => x.id === id);
    out.beats = now.beats.filter(x => !!byId(b, x.id) || byId(a, x.id)?.text !== x.text);
    for (const x of out.beats as ArcBeat[]) {
        const o = byId(b, x.id), p = byId(a, x.id);
        if (!o || !p) continue;
        if (o.text !== p.text && x.text === p.text) x.text = o.text;
        if (!o.done && p.done) delete x.done;
    }
    if (b.pendingBeatId && !a.pendingBeatId && !out.pendingBeatId) out.pendingBeatId = b.pendingBeatId;
    return !before && !out.beats.length && !String(out.ending).trim() ? null : out;
}

async function undoPlixChanges(): Promise<boolean> {
    const st = await getPlixState();
    const u = st.undo;
    if (!u) return false;
    await saveArc("story", plixArcUndone(u.before.story, u.after.story, await getArc("story")));
    for (const [id, a] of Object.entries(u.after.chats || {})) {
        const b = u.before.chats[id], d: any = await getDirectorData(id);
        if (!b) continue;
        const patch: any = { arc: plixArcUndone(b.arc, a.arc, normalizeStoryArc(d.arc)) || undefined };
        if (b.pacing !== a.pacing && (d.pacing || "") === a.pacing) patch.pacing = b.pacing;
        if (b.whisper !== a.whisper && d.whisper === a.whisper) patch.whisper = b.whisper;   // a used whisper stays used
        await setDirectorData(id, patch);
    }
    if (u.before.note !== u.after.note && st.note === u.after.note) st.note = u.before.note;
    st.undo = null;
    await savePlixState(st);
    return true;
}

// focusId: the chat Plix was opened from (out of character), or null from the home screen.
async function openPlix(focusId: string | null = null, mood = "happy"): Promise<any> {
    const st = await getPlixState();
    const s = await getChatState();
    const focusName = focusId ? ((s.contacts.find(c => c.lorebookId === focusId) || {} as any).displayName || "") : "";
    let draft = "";
    let handle: any = null;
    const close = async () => { try { if (handle) await handle.close(); } catch { } };
    const reopen = (m = "happy") => async () => { await close(); await openPlix(focusId, m); };
    const bubble = (e: PlixLogEntry) => api.v1.ui.part.text({
        text: e.text,
        style: {
            alignSelf: e.who === "me" ? "flex-end" : "flex-start", maxWidth: "85%", whiteSpace: "pre-line",
            background: e.who === "me" ? "rgba(0,114,255,0.25)" : "rgba(162,89,255,0.22)",
            borderRadius: e.who === "me" ? "12px 12px 2px 12px" : "12px 12px 12px 2px",
            padding: "6px 10px", margin: "3px 0", fontSize: "0.85em", lineHeight: "1.4"
        }
    });
    const send = async (text: string) => {
        if (!text.trim()) return;
        if (anyGenerationInProgress()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
        _isPlixBusy = true;
        let reply: { say: string; changes: string[] } = { say: "", changes: [] };
        // 9.1.11: the "thinking" window is closed by its own handle, and Plix stays closed when the
        // player closed it during the wait.
        let think: any = null;
        let closedByPlayer = false;
        try {
            const st1 = await getPlixState();
            st1.log.push({ who: "me", text: text.trim(), at: Date.now() });
            await savePlixState(st1);
            await close();
            think = await openPlix(focusId, "think");
            try { think?.closed?.then?.(() => { closedByPlayer = true; }); } catch { }
            try { reply = await askPlix(text.trim(), focusId); }
            catch (e) { api.v1.error("[Plix]", e); reply = { say: "Oops, I couldn't think just now. Try again in a moment? 🫧", changes: [] }; }
            const st2 = await getPlixState();
            st2.log.push({ who: "plix", text: reply.say + (reply.changes.length ? `\n\n${reply.changes.join("\n")}` : ""), at: Date.now() });
            await savePlixState(st2);
        } finally { _isPlixBusy = false; }
        // A chat that was drawn meanwhile has its buttons off.
        await refreshUiAfterGenerationEnded();
        if (closedByPlayer) { api.v1.ui.toast("Plix has an answer for you. Open Plix to read it.", { type: "info" }); return; }
        try { await think?.close(); } catch { }
        await openPlix(focusId, reply.say.startsWith("Oops") ? "oops" : "happy");
    };

    const content: any[] = [plixBlob(mood)];
    content.push(api.v1.ui.part.text({
        text: mood === "think" ? "Plix is thinking…" : focusName ? `Out of character · about ${focusName}` : "Tell me how the story feels, or ask where it's going.",
        style: { textAlign: "center", fontSize: "0.76em", opacity: "0.7", margin: "0 0 6px" }
    }));

    const sa = await getArc("story");
    const pending: Array<{ scope: ArcScope; label: string; text: string }> = [];
    if (sa?.pendingBeatId) { const b = sa.beats.find(x => x.id === sa.pendingBeatId); if (b) pending.push({ scope: "story", label: "story", text: b.text }); }
    if (focusId) { const ca = await getArc(focusId); if (ca?.pendingBeatId) { const b = ca.beats.find(x => x.id === ca.pendingBeatId); if (b) pending.push({ scope: focusId, label: focusName, text: b.text }); } }
    for (const pb of pending) {
        content.push(api.v1.ui.part.text({ text: `I think this happened (${pb.label}): "${pb.text}"`, style: { fontSize: "0.8em", margin: "4px 0 2px" } }));
        content.push(api.v1.ui.part.row({ style: { gap: "6px" }, content: [
            api.v1.ui.part.button({ text: "✓ Yes", style: { flex: "1" }, callback: async () => { await confirmPendingBeat(pb.scope, true); await reopen()(); } }),
            api.v1.ui.part.button({ text: "Not yet", style: { flex: "1" }, callback: async () => { await confirmPendingBeat(pb.scope, false); await reopen()(); } })
        ] }));
    }

    const log = st.log.slice(-12);
    content.push(api.v1.ui.part.column({
        style: { maxHeight: "38vh", overflowY: "auto", width: "100%", gap: "0", margin: "4px 0" },
        content: log.length ? log.map(bubble) : [bubble({ who: "plix", text: "Hi! I'm Plix 🫧 Tell me what you'd like more or less of, and I'll nudge the story. I never write it myself.", at: 0 })]
    }));

    if (mood !== "think") {
        content.push(api.v1.ui.part.multilineTextInput({
            initialValue: "",
            placeholder: focusName ? `e.g. this is dragging / ${focusName} should be more jealous` : "e.g. give me a quiet day / where is this going?",
            onChange: (v: string) => { draft = v; },
            style: { width: "100%", minHeight: "48px", resize: "none" }
        }));
        content.push(api.v1.ui.part.button({ text: "Send to Plix", style: { width: "100%", margin: "2px 0", fontWeight: "bold" }, callback: async () => { await send(draft); } }));
        const quick = focusName
            ? ["This is dragging", `Where is this going with ${focusName}?`, "Bring it to a head soon"]
            : ["Where is this going?", "Give me a quiet day", "More drama, please"];
        content.push(api.v1.ui.part.row({ style: { gap: "4px", flexWrap: "wrap" }, content: quick.map(q =>
            api.v1.ui.part.button({ text: q, style: { flex: "1 1 30%", fontSize: "0.75em", padding: "4px" }, callback: async () => { await send(q); } })) }));
        const extra: any[] = [];
        if (st.undo) extra.push(api.v1.ui.part.button({ text: "↩ Undo my last changes", style: { flex: "1", fontSize: "0.78em" }, callback: async () => {
            if (await undoPlixChanges()) {
                const st3 = await getPlixState();
                st3.log.push({ who: "plix", text: "Okay, I put everything back the way it was. 🫧", at: Date.now() });
                await savePlixState(st3);
            }
            await reopen()();
        } }));
        extra.push(api.v1.ui.part.button({ text: "🧭 Story arc", style: { flex: "1", fontSize: "0.78em" }, callback: async () => { await close(); await openStoryArcModal("story", () => openPlix(focusId)); } }));
        if (st.log.length) extra.push(api.v1.ui.part.button({ text: "Clear chat", style: { flex: "1", fontSize: "0.78em" }, callback: async () => {
            const st4 = await getPlixState(); st4.log = []; await savePlixState(st4); await reopen()();
        } }));
        content.push(api.v1.ui.part.row({ style: { gap: "4px", margin: "6px 0 0" }, content: extra }));
    }
    handle = await navModalOpen({ title: "🫧 Plix", size: "small", content });
    return handle;
}
