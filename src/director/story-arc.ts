// ── Director: story arc ─────────────────────────────────────────────────────
//
// An outline the AI works toward: an ending and the beats on the way there.
// There are two kinds:
//   story arc  one per story, kept in story storage. Steers every chat (unless
//              switched off for chats) and, if chosen, the NovelAI story text.
//   chat arc   optional, one per chat, kept with the chat's Director data.
//              Steers only that chat, on top of the story arc.
// Only the CURRENT beat and the ending are shown to the model, so it leans
// toward them without racing to the finale. Every few replies (or story
// generations) a short check asks whether the current beat has happened; the
// player decides whether that marks it done on its own or asks first.

interface ArcBeat { id: string; text: string; done?: boolean; }
interface StoryArc {
    enabled: boolean;
    ending: string;
    endingMode: "lean" | "fixed";      // lean: a direction; fixed: the story must end this way
    beats: ArcBeat[];
    inChats: boolean;                  // story arc only: steer chat replies
    inStory: boolean;                  // story arc only: steer the NovelAI story text
    advance: "ask" | "auto" | "off";   // what a positive beat check does
    checkEvery: number;                // replies (or story generations) between checks
    sinceCheck: number;
    // 9.1.7: pace. How many replies (or story generations) each beat takes at
    // least. Until then the beat is only built toward, and never checked.
    pace: ArcPace;
    sinceBeat: number;                 // replies since the last beat was done (or the arc was set)
    pendingBeatId?: string;            // the check thinks this beat happened; waiting for the player
}

const STORAGE_KEY_STORY_ARC = "naiphone_story_arc";
type ArcPace = "slow" | "steady" | "quick";
const ARC_PACE: Record<ArcPace, { label: string; minReplies: number }> = {
    slow: { label: "slow burn", minReplies: 30 },
    steady: { label: "steady", minReplies: 12 },
    quick: { label: "quick", minReplies: 4 }
};
type ArcScope = "story" | string;      // "story" or a chat's contact id

function emptyStoryArc(): StoryArc {
    return { enabled: true, ending: "", endingMode: "lean", beats: [], inChats: true, inStory: false, advance: "ask", checkEvery: 6, sinceCheck: 0, pace: "slow", sinceBeat: 0 };
}

function normalizeStoryArc(raw: any): StoryArc | null {
    if (!raw || typeof raw !== "object") return null;
    const a = emptyStoryArc();
    a.enabled = raw.enabled !== false;
    a.ending = String(raw.ending || "");
    a.endingMode = raw.endingMode === "fixed" ? "fixed" : "lean";
    a.beats = (Array.isArray(raw.beats) ? raw.beats : [])
        .filter((b: any) => b && String(b.text || "").trim())
        .map((b: any) => ({ id: String(b.id || arcBeatId()), text: String(b.text).trim(), ...(b.done ? { done: true } : {}) }));
    a.inChats = raw.inChats !== false;
    a.inStory = raw.inStory === true;
    a.advance = raw.advance === "auto" || raw.advance === "off" ? raw.advance : "ask";
    a.checkEvery = Math.max(2, Math.min(30, Number(raw.checkEvery) || 6));
    a.sinceCheck = Math.max(0, Number(raw.sinceCheck) || 0);
    // Arcs saved before pacing existed keep the old behaviour (steady, and ready).
    a.pace = raw.pace === "slow" || raw.pace === "quick" || raw.pace === "steady" ? raw.pace : "steady";
    a.sinceBeat = Number.isFinite(Number(raw.sinceBeat)) ? Math.max(0, Number(raw.sinceBeat)) : ARC_PACE[a.pace].minReplies;
    if (raw.pendingBeatId && a.beats.some(b => b.id === raw.pendingBeatId && !b.done)) a.pendingBeatId = String(raw.pendingBeatId);
    return a;
}

function arcBeatId(): string {
    return `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

async function getArc(scope: ArcScope): Promise<StoryArc | null> {
    if (scope === "story") {
        try { return normalizeStoryArc(await guardedStoryStorageGet(STORAGE_KEY_STORY_ARC)); } catch { return null; }
    }
    return normalizeStoryArc(((await getDirectorData(scope)) as any).arc);
}

async function saveArc(scope: ArcScope, arc: StoryArc | null): Promise<void> {
    if (scope === "story") {
        await guardedStoryStorageSet(STORAGE_KEY_STORY_ARC, arc ? arc : null);
        return;
    }
    await setDirectorData(scope, { arc: arc || undefined } as any);
}

function arcCurrentBeat(arc: StoryArc): ArcBeat | null {
    return arc.beats.find(b => !b.done) || null;
}

function arcIsActive(arc: StoryArc | null): arc is StoryArc {
    return !!arc && arc.enabled && (!!arc.ending.trim() || arc.beats.some(b => !b.done));
}

// The block the model sees. "where" is "chat" or "story".
// How far along the current beat is: 0 at the start, 1 when it may happen.
function arcBeatProgress(arc: StoryArc): number {
    const min = ARC_PACE[arc.pace].minReplies;
    return min <= 0 ? 1 : Math.min(1, arc.sinceBeat / min);
}

// movesOn (9.1.12): another Director note wants something to happen now, so only this beat waits.
function arcInstructionBlock(arc: StoryArc, label: string, where: "chat" | "story", movesOn = false): string {
    const cur = arcCurrentBeat(arc);
    const lines: string[] = [];
    const unit = where === "chat" ? "messages" : "passages";
    if (cur) {
        const prog = arcBeatProgress(arc);
        if (prog < 0.5) {
            // Early: the beat is a distant destination. Nothing decisive.
            lines.push(`Far ahead, the story is heading toward: ${cur.text}`);
            lines.push(movesOn
                ? `That is NOT for now: this event does not happen yet, and no one names it. Other things can happen and change in these ${unit}, and they can drift a little closer to it.`
                : `That is NOT for now. It is a slow burn: in these ${unit}, only small, ordinary moments that drift a little closer (a look, a hesitation, a passing thought, a detail that sticks). Nothing decisive happens, nothing about it is confessed or resolved, and no one names it. Let the present moment play out on its own terms.`);
        } else if (prog < 1) {
            // Middle: tension builds, still no payoff.
            lines.push(`The story is getting closer to: ${cur.text}`);
            lines.push(`Let the tension and the signs build, but do NOT let it happen yet. Hold back the payoff; the ${unit} can circle it, almost get there, and pull away.`);
        } else {
            // Ready: it may happen when it feels natural.
            lines.push(`The story is now ready for: ${cur.text}`);
            lines.push(where === "chat"
                ? "Let it happen when the moment feels natural. It does not have to be this message, and it should not feel forced. Nothing beyond it happens yet."
                : "Let it happen when the moment feels natural. It does not have to be this passage. Nothing beyond it happens yet.");
        }
    }
    if (arc.ending.trim()) {
        lines.push(arc.endingMode === "fixed"
            ? `Where the story must eventually end: ${arc.ending.trim()} That is far off; do not move toward it yet unless every beat is done.`
            : `Where the story is heading in the long run: ${arc.ending.trim()} This is a direction, not the next step.`);
    }
    return `[ ${label} (the author's outline; never mention it, never treat it as dialogue):\n${lines.join("\n")} ]`;
}

// Called from directorInstructionFor. Story arc first, then the chat's own.
// consumeNote is false for background and idle messages, so Plix's note waits
// for a reply the player asked for, like a whisper.
async function storyArcInstructionFor(contact: ChatContact, replyAsPersona: boolean, consumeNote: boolean, commits: ReplyCommits, movesOn = false): Promise<string> {
    if (replyAsPersona) return "";
    const out: string[] = [];
    const sa = await getArc("story");
    if (arcIsActive(sa) && sa.inChats) out.push(arcInstructionBlock(sa, "Story direction", "chat", movesOn));
    const ca = await getArc(contact.lorebookId);
    if (arcIsActive(ca)) out.push(arcInstructionBlock(ca, "Direction for this chat", "chat", movesOn));
    const pn = consumeNote ? await peekPlixNote() : "";
    if (pn) commits.push(async () => { if ((await peekPlixNote()) === pn) await consumePlixNote(); });
    if (pn) out.push(`[ The author's note for what comes next: ${pn} Follow it without mentioning it. ]`);
    return out.join("\n\n");
}

// Added to the story context by the onBeforeContextBuild wrapper.
async function storyArcLorebookEntry(): Promise<any | null> {
    const sa = await getArc("story");
    if (!arcIsActive(sa) || !sa.inStory) return null;
    return { name: "🧭 Story Arc", content: arcInstructionBlock(sa, "Story direction", "story"), appearWithPermanent: true, active: true };
}

// ── Beat checks ────────────────────────────────────────────────────────────

let _arcCheckRunning = false;

async function askModelBeatHappened(beat: string, transcript: string): Promise<boolean> {
    const sys = `You check whether a story beat has already happened in the events provided.\n\n--- Recent events ---\n${transcript.slice(-6000)}`;
    const user = `Has this clearly happened in the recent events above (not just talked about or planned)?\n"${beat}"\nAnswer with one word: YES or NO.`;
    const genParams = await getEffectiveGenParams();
    const raw = await generateShortAnswer([{ role: "system", content: sys }, { role: "user", content: user }], genParams, 180, "Story arc", "background");
    return /^\W*YES\b/.test(raw.toUpperCase());
}

// One check of one arc, if it is due. transcript() is only called when needed.
// One reply (or story generation) passed for this arc. Counts toward the
// beat's pace, and checks the beat only once the pace allows it to happen.
async function maybeCheckArc(scope: ArcScope, transcript: () => Promise<string>): Promise<void> {
    const arc = await getArc(scope);
    if (!arcIsActive(arc)) return;
    const cur = arcCurrentBeat(arc);
    if (!cur) return;
    arc.sinceBeat++;
    if (arc.advance === "off" || arc.pendingBeatId || arcBeatProgress(arc) < 1) { await saveArc(scope, arc); return; }
    arc.sinceCheck++;
    if (arc.sinceCheck < arc.checkEvery) { await saveArc(scope, arc); return; }
    arc.sinceCheck = 0;
    await saveArc(scope, arc);
    const text = await transcript();
    if (!text.trim()) return;
    if (!(await askModelBeatHappened(cur.text, text))) return;
    const fresh = await getArc(scope);
    if (!fresh) return;
    const b = fresh.beats.find(x => x.id === cur.id);
    if (!b || b.done) return;
    if (fresh.advance === "auto") {
        b.done = true;
        fresh.sinceBeat = 0;
        await saveArc(scope, fresh);
        const next = arcCurrentBeat(fresh);
        api.v1.ui.toast(`🫧 Beat reached: ${cur.text}${next ? `\nNext: ${next.text}` : "\nThat was the last beat."}`, { type: "info" });
    } else {
        fresh.pendingBeatId = cur.id;
        await saveArc(scope, fresh);
        api.v1.ui.toast(`🫧 Plix thinks this beat happened: "${cur.text}". Open Plix or the Story Arc to confirm.`, { type: "info" });
    }
}

async function chatTranscriptForArc(contactId: string): Promise<string> {
    const s = await getChatState();
    const c = s.contacts.find(x => x.lorebookId === contactId);
    if (!c) return "";
    const msgs = (s.threads[getThreadId(s.currentPersonaId, contactId, !!c.isGroup)] || []).slice(-24);
    const lines: string[] = [];
    for (const m of msgs) {
        const t = stripImagePromptsForNoImages(String(getActiveMsgText(m) || "")).replace(/\s+/g, " ").trim();
        if (!t) continue;
        if (m.call) { lines.push(callContextLine(m) || ""); continue; }
        const who = m.senderId === SYSTEM_ID ? "(scene)" : (m.senderNameFallback || (s.contacts.find(x => x.lorebookId === m.senderId) || {} as any).displayName || "Someone");
        lines.push(`${who}: ${t.slice(0, 400)}`);
    }
    return lines.join("\n");
}

async function storyTailForArc(maxChars = 6000): Promise<string> {
    try {
        const ids: number[] = await api.v1.document.sectionIds();
        if (!ids.length) return "";
        const from = ids[Math.max(0, ids.length - 40)];
        const sections = await api.v1.document.scan(undefined, { from });
        const text = (sections || []).map((s: any) => String((s && s.section && s.section.text) || "")).join("\n");
        return text.slice(-maxChars);
    } catch { return ""; }
}

// After a character's chat reply. Not awaited by the caller.
async function storyArcAfterReply(contactId: string): Promise<void> {
    if (_arcCheckRunning) return;
    _arcCheckRunning = true;
    try {
        const sa = await getArc("story");
        if (arcIsActive(sa) && sa.inChats) await maybeCheckArc("story", () => chatTranscriptForArc(contactId));
        await maybeCheckArc(contactId, () => chatTranscriptForArc(contactId));
    } catch (e) { api.v1.log("[Story arc] check skipped:", e); }
    finally { _arcCheckRunning = false; }
}

// After a story generation. Not awaited by the caller.
async function storyArcAfterStoryGeneration(): Promise<void> {
    if (_arcCheckRunning) return;
    _arcCheckRunning = true;
    try {
        const sa = await getArc("story");
        if (arcIsActive(sa) && sa.inStory) await maybeCheckArc("story", () => storyTailForArc());
    } catch (e) { api.v1.log("[Story arc] check skipped:", e); }
    finally { _arcCheckRunning = false; }
}

async function confirmPendingBeat(scope: ArcScope, happened: boolean): Promise<void> {
    const arc = await getArc(scope);
    if (!arc || !arc.pendingBeatId) return;
    const b = arc.beats.find(x => x.id === arc.pendingBeatId);
    if (b && happened) { b.done = true; arc.sinceBeat = 0; }
    delete arc.pendingBeatId;
    await saveArc(scope, arc);
}

// ── Drafting an arc ────────────────────────────────────────────────────────

async function draftArcWithModel(scope: ArcScope, idea: string): Promise<StoryArc | null> {
    const entries = await getLorebookEntriesBrief();
    const s = await getChatState();
    const me = await resolveDisplayName(s.currentPersonaId);
    let cast = "";
    let recent = "";
    let isGroupScope = false;
    if (scope === "story") {
        cast = entries.filter((e: any) => s.contacts.some(c => c.lorebookId === e.id) && !isDeletedContact(s, e.id))
            .slice(0, 8).map((e: any) => `${e.displayName}: ${String(e.text || "").replace(/\s+/g, " ").slice(0, 400)}`).join("\n");
        recent = await storyTailForArc(3000);
    } else {
        const c = s.contacts.find(x => x.lorebookId === scope);
        isGroupScope = !!c?.isGroup;
        if (c?.isGroup && Array.isArray(c.memberIds) && c.memberIds.length) {
            cast = c.memberIds
                .filter(id => id !== s.currentPersonaId && !isDeletedContact(s, id))
                .slice(0, 8)
                .map(id => {
                    const mc = s.contacts.find(x => x.lorebookId === id);
                    const me2 = entries.find((x: any) => x.id === id);
                    return `${mc?.displayName || me2?.displayName || id}: ${String((me2 && me2.text) || "").replace(/\s+/g, " ").slice(0, 400)}`;
                }).join("\n");
        } else {
            const e = entries.find((x: any) => x.id === scope);
            cast = `${c ? c.displayName : "Them"}: ${String((e && e.text) || "").replace(/\s+/g, " ").slice(0, 1200)}`;
        }
        recent = await chatTranscriptForArc(scope);
    }
    const sys = [
        cast ? `--- Characters ---\n${cast}` : "",
        recent ? `--- Recent events ---\n${recent}` : "",
        idea.trim() ? `--- What the author wants ---\n${idea.trim()}` : ""
    ].filter(Boolean).join("\n\n");
    const whoLabel = isGroupScope ? "these characters" : (s.contacts.find(x => x.lorebookId === scope)?.displayName || "the other character");
    const user = [
        `Outline the rest of this ${scope === "story" ? "story" : `text-message story between ${me} and ${whoLabel}`} as 4 to 7 beats and an ending. Each beat is one short sentence saying what happens. Start from where things stand now.`,
        "Answer in exactly this format and nothing else (no markdown bolding or bullets):\nBEAT: <sentence>\nBEAT: <sentence>\n...\nENDING: <one or two sentences>"
    ].join("\n\n");
    const genParams = await getEffectiveGenParams();
    const raw = await generateShortAnswer(sys ? [{ role: "system", content: sys }, { role: "user", content: user }] : [{ role: "user", content: user }], genParams, 650, "Story arc");
    const beats = Array.from(raw.matchAll(/^\s*(?:[-*\u2022]|\d+[.)])?\s*(?:\*\*)?BEAT(?:\s*\d+)?(?:\*\*)?\s*:\s*(.+)$/gim)).map(m => m[1].replace(/^\*\*\s*/, "").trim()).filter(Boolean).slice(0, 10);
    const endM = raw.match(/^\s*(?:[-*\u2022]\s*)?(?:\*\*)?ENDING(?:\*\*)?\s*:\s*(?:\*\*)?\s*([\s\S]+)$/im);
    if (!beats.length && !endM) return null;
    const arc = (await getArc(scope)) || emptyStoryArc();
    if (beats.length) arc.beats = beats.map(t => ({ id: arcBeatId(), text: t }));
    if (endM) arc.ending = endM[1].replace(/^\*\*\s*/, "").replace(/\s+/g, " ").trim().slice(0, 500);
    arc.enabled = true;
    delete arc.pendingBeatId;
    arc.sinceCheck = 0;
    arc.sinceBeat = 0;
    return arc;
}

// ── Editor ─────────────────────────────────────────────────────────────────

async function openStoryArcModal(scope: ArcScope, parentReopen?: () => Promise<void>, idea = ""): Promise<void> {
    const isStory = scope === "story";
    const s = await getChatState();
    const chatName = isStory ? "" : ((s.contacts.find(c => c.lorebookId === scope) || {} as any).displayName || "this chat");
    const arc = (await getArc(scope)) || emptyStoryArc();
    let beatsDraft = arc.beats.filter(b => !b.done).map(b => b.text).join("\n");
    let endingDraft = arc.ending;
    let ideaDraft = idea;
    let handle: any = null;
    const _beatsAtOpen = beatsDraft, _endingAtOpen = endingDraft;
    const applyTyped = (a: StoryArc) => {
        const keepDone = a.beats.filter(b => b.done);
        const open = beatsDraft.split("\n").map(x => x.trim()).filter(Boolean);
        const openOld = a.beats.filter(b => !b.done);
        a.beats = [...keepDone, ...open.map((t, i) => ({ id: openOld[i] && openOld[i].text === t ? openOld[i].id : arcBeatId(), text: t }))];
        a.ending = endingDraft.trim();
        // A different beat to work toward starts its build-up from the beginning.
        const _newCur = arcCurrentBeat(a);
        if (!_newCur || !openOld[0] || _newCur.id !== openOld[0].id) a.sinceBeat = 0;
        if (a.pendingBeatId && !a.beats.some(b => b.id === a.pendingBeatId)) delete a.pendingBeatId;
    };
    // 9.1.11: the other buttons open this window again, so they save the typed text first.
    const saveTyped = async () => {
        if (beatsDraft === _beatsAtOpen && endingDraft === _endingAtOpen) return;
        const a = (await getArc(scope)) || emptyStoryArc();
        applyTyped(a);
        await saveArc(scope, a);
    };
    const close = async () => { try { if (handle) await handle.close(); } catch { } };
    const reopen = async () => { await close(); await openStoryArcModal(scope, parentReopen, ideaDraft); };
    const head = (t: string) => api.v1.ui.part.text({ text: t, style: { fontWeight: "700", fontSize: "0.82em", letterSpacing: "0.04em", margin: "10px 0 2px", opacity: "0.85" } });
    const note = (t: string) => api.v1.ui.part.text({ text: t, style: { fontSize: "0.74em", opacity: "0.7", margin: "0 0 4px" } });
    const btn = (text: string, callback: () => Promise<void>) => api.v1.ui.part.button({ text, style: { width: "100%", margin: "2px 0" }, callback });
    const toggle = async (patch: Partial<StoryArc>) => { await saveTyped(); const a = (await getArc(scope)) || emptyStoryArc(); await saveArc(scope, { ...a, ...patch }); await reopen(); };
    const content: any[] = [];

    content.push(note(isStory
        ? "List every beat you want, in order, and an ending. The AI only sees the next beat, and on slow burn it spends many replies building toward each one before it may happen."
        : `An arc for ${chatName} only. It works on top of the story arc.`));

    if (arc.pendingBeatId) {
        const pb = arc.beats.find(b => b.id === arc.pendingBeatId);
        if (pb) {
            content.push(head("DID THIS HAPPEN?"));
            content.push(note(`Plix thinks so: "${pb.text}"`));
            content.push(btn("✓ Yes, mark it done", async () => { await saveTyped(); await confirmPendingBeat(scope, true); await reopen(); }));
            content.push(btn("Not yet", async () => { await saveTyped(); await confirmPendingBeat(scope, false); await reopen(); }));
        }
    }

    const done = arc.beats.filter(b => b.done);
    const cur = arcCurrentBeat(arc);
    content.push(head("BEATS"));
    if (done.length) content.push(note(`Done: ${done.map(b => `✓ ${b.text}`).join("  ·  ")}`));
    content.push(note(cur ? `Now working toward: ${cur.text}` : "One beat per line, in order. The first line is the one the AI works toward."));
    if (cur) {
        const _min = ARC_PACE[arc.pace].minReplies;
        const _p = arcBeatProgress(arc);
        content.push(note(_p >= 1
            ? `Ready: it can happen whenever it feels natural (${Math.min(arc.sinceBeat, _min)} of ${_min} ${isStory && arc.inStory && !arc.inChats ? "story generations" : "replies"}).`
            : `${_p < 0.5 ? "Building up" : "Getting close"}: ${arc.sinceBeat} of ${_min} ${isStory && arc.inStory && !arc.inChats ? "story generations" : "replies"} before it can happen.`));
        if (_p < 1) content.push(btn("Let it happen now", async () => {
            await saveTyped();
            const a = (await getArc(scope)) || emptyStoryArc(); a.sinceBeat = ARC_PACE[a.pace].minReplies; await saveArc(scope, a); await reopen();
        }));
    }
    content.push(btn(`Pace: ${ARC_PACE[arc.pace].label} (each beat takes at least ${ARC_PACE[arc.pace].minReplies} replies)  · tap to change`, async () => {
        const order: ArcPace[] = ["slow", "steady", "quick"];
        await toggle({ pace: order[(order.indexOf(arc.pace) + 1) % order.length] });
    }));
    content.push(api.v1.ui.part.multilineTextInput({
        initialValue: beatsDraft,
        placeholder: "e.g. (one beat per line)\nthey admit they lied about the job\nthey fight and stop talking for a few days\nthey show up at the door",
        onChange: (v: string) => { beatsDraft = v; },
        style: { width: "100%", minHeight: "90px", resize: "none" }
    }));
    content.push(head("ENDING"));
    content.push(api.v1.ui.part.multilineTextInput({
        initialValue: endingDraft,
        placeholder: "Where it all ends up",
        onChange: (v: string) => { endingDraft = v; },
        style: { width: "100%", minHeight: "45px", resize: "none" }
    }));
    content.push(btn(`Ending: ${arc.endingMode === "fixed" ? "must end this way" : "a direction to lean toward"}  (tap to change)`,
        async () => toggle({ endingMode: arc.endingMode === "fixed" ? "lean" : "fixed" })));
    content.push(btn("Save arc", async () => {
        const a = (await getArc(scope)) || emptyStoryArc();
        applyTyped(a);
        await saveArc(scope, a);
        api.v1.ui.toast("Arc saved", { type: "info" });
        await reopen();
    }));
    if (cur) {
        content.push(btn("✓ Mark the current beat done", async () => {
            await saveTyped();
            const a = (await getArc(scope)) || emptyStoryArc();
            const c2 = arcCurrentBeat(a); if (c2) { c2.done = true; a.sinceBeat = 0; }
            delete a.pendingBeatId;
            await saveArc(scope, a); await reopen();
        }));
    }
    if (done.length) {
        content.push(btn("↩ Undo the last done beat", async () => {
            await saveTyped();
            const a = (await getArc(scope)) || emptyStoryArc();
            const last = [...a.beats].reverse().find(b => b.done); if (last) delete last.done;
            await saveArc(scope, a); await reopen();
        }));
    }

    content.push(head("DRAFT ONE FOR ME"));
    content.push(note("Writes beats and an ending from the characters and what has happened so far. Replaces the beats above."));
    content.push(api.v1.ui.part.textInput({ initialValue: ideaDraft, placeholder: "Optional: what you want, e.g. slow burn, ends with them moving in", onChange: (v: string) => { ideaDraft = v; }, style: { width: "100%", margin: "2px 0" } }));
    content.push(btn("✨ Draft an arc", async () => {
        if (anyGenerationInProgress()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
        api.v1.ui.toast("Drafting an arc…", { type: "info" });
        try {
            const a = await draftArcWithModel(scope, ideaDraft);
            if (!a) throw new Error("empty");
            await saveArc(scope, a);
            await reopen();
        } catch (e) { api.v1.ui.toast("Could not draft an arc. Try again.", { type: "warning" }); }
    }));

    content.push(head("SETTINGS"));
    content.push(btn(`Arc: ${arc.enabled ? "on" : "paused"}`, async () => toggle({ enabled: !arc.enabled })));
    if (isStory) {
        content.push(btn(`Steers chats: ${arc.inChats ? "yes" : "no"}`, async () => toggle({ inChats: !arc.inChats })));
        content.push(btn(`Steers the story text: ${arc.inStory ? "yes" : "no"}`, async () => toggle({ inStory: !arc.inStory })));
    }
    const advLabel: Record<string, string> = { ask: "ask me first", auto: "mark it done on its own", off: "never check" };
    content.push(btn(`When a beat seems to happen: ${advLabel[arc.advance]}`, async () => {
        const order: StoryArc["advance"][] = ["ask", "auto", "off"];
        await toggle({ advance: order[(order.indexOf(arc.advance) + 1) % order.length] });
    }));
    if (arc.advance !== "off") {
        content.push(btn(`Check every ${arc.checkEvery} ${isStory && arc.inStory && !arc.inChats ? "story generations" : "replies"}  (tap to change)`, async () => {
            const steps = [3, 6, 10, 15];
            await toggle({ checkEvery: steps[(steps.indexOf(arc.checkEvery) + 1) % steps.length] || 6 });
        }));
        content.push(note("Each check is one very short generation."));
    }
    content.push(btn("🗑 Clear this arc", async () => { await saveArc(scope, null); await reopen(); }));

    handle = await navModalOpen({ title: isStory ? "🧭 Story arc" : `🧭 Arc · ${chatName}`, size: "small", content }, parentReopen);
}
