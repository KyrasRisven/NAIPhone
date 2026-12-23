// ── Director: time skip & pacing ────────────────────────────────────────────
//
// A model continues the pattern in front of it: fifty messages of build-up
// predict a fifty-first. A skip breaks the pattern for real:
//   1. the chat so far is condensed into a recap
//   2. what happened in the gap is written (or supplied by the player)
//   3. a divider goes into the chat and the phone clock moves
//   4. from then on the model is sent the recap INSTEAD of the older messages
interface ChatTimeSkip { msgId: string; recap: string; label: string; }

const TIME_SKIP_SPANS: { label: string; divider: string; hour?: number; minutes?: number }[] = [
    // 9.1.11: every jump moves the phone clock. hour = to that hour, minutes = by that much.
    { label: "A few hours", divider: "A few hours later", minutes: 180 },
    { label: "Later that night", divider: "Later that night", hour: 23 },
    { label: "Next morning", divider: "The next morning", hour: 9 },
    { label: "A few days", divider: "A few days later", minutes: 3 * 1440 },
    { label: "A week", divider: "One week later", minutes: 7 * 1440 },
    { label: "A month", divider: "One month later", minutes: 30 * 1440 }
];
var _timeSkipSpanIdx = 2;

type DirectorPacing = "" | "steady" | "push";
const DIRECTOR_PACING_LABEL: Record<string, string> = { "": "Off (model decides)", steady: "Steady: keep things moving", push: "Push to a turning point" };
const DIRECTOR_PACING_RULE: Record<string, string> = {
    steady: "Keep the conversation moving forward. Each message adds something new: a decision, a disclosure, a change of footing. Do not circle the same beat.",
    push: "This conversation has built long enough. Drive it toward its turning point: within the next few messages the tension must break, be acted on, or be decided. No more stalling, teasing or postponing."
};
const DIRECTOR_CLIMAX_INSTRUCTION = "[ This is the turning point, in this next message: what has been building between them is acted on, said outright, or decided, right now. Commit to it fully. Do not defer, hedge, interrupt it, or leave it for later. ]";

// 9.1.11: a skip belongs to one chat (thread id), not to the contact. Another persona's chat with
// the same character removed it. A skip from before that is still with the Director data.
async function getChatTimeSkip(contactId: string, threadId = ""): Promise<ChatTimeSkip | null> {
    const ok = (sk: any): sk is ChatTimeSkip => !!sk && typeof sk.msgId === "string" && typeof sk.recap === "string";
    const s = await getChatState();
    const tid = threadId || getThreadId(s.currentPersonaId, contactId, !!s.contacts.find(x => x.lorebookId === contactId)?.isGroup);
    const c = await getAppCache() as any;
    const sk = (c.chat_sim_skip || {})[tid];
    if (ok(sk)) return sk;
    const old = ((c.chat_sim_director || {})[contactId] || {}).skip;
    return ok(old) && (s.threads[tid] || []).some(m => m.id === old.msgId) ? old : null;
}
async function setChatTimeSkip(contactId: string, threadId: string, sk: ChatTimeSkip | null): Promise<void> {
    const c = await getAppCache() as any;
    if (!c.chat_sim_skip || typeof c.chat_sim_skip !== "object") c.chat_sim_skip = {};
    const old = (c.chat_sim_director || {})[contactId];
    const was = c.chat_sim_skip[threadId];
    if (sk) c.chat_sim_skip[threadId] = sk; else delete c.chat_sim_skip[threadId];
    if (old && old.skip && (sk || !was || was.msgId === old.skip.msgId)) delete old.skip;
    await saveAppCache(c);
}

// 9.1.11: minutes from now to the time after a skip. It never goes back.
function timeSkipMinutes(span: { hour?: number; minutes?: number }, clock: { hour: number; minute: number }): number {
    if (span.hour === undefined) return span.minutes || 0;
    const now = clock.hour * 60 + clock.minute;
    if (span.hour >= 20 && (clock.hour >= span.hour || clock.hour < 4)) return 60;   // it is that night already
    const to = (span.hour * 60 - now + 1440) % 1440 || 1440;
    // "The next morning" from an early morning is the day after. Before 4 am it is still the old day.
    return span.hour < 12 && clock.hour >= 4 && clock.hour < span.hour ? to + 1440 : to;
}


// opener (9.1.10): who speaks first after the skip. "you" leaves the chat for you to type.
// 9.1.11: the phone counts as busy for the whole skip, so a second tap or a message cannot get in between.
async function performChatTimeSkip(contactId: string, spanIdx: number, mode: "passes" | "head" | "custom", customText: string, opener: "them" | "you" = "them"): Promise<void> {
    if (_isSkippingTime || timeHoldBlocksSkip()) return;
    let openingLine: string | null = null;
    _isSkippingTime = true;
    try { await endOpenCall(contactId, "skip"); } catch (e) { api.v1.error("[Calls] could not end a call", e); }
    try { openingLine = await writeChatTimeSkip(contactId, spanIdx, mode, customText, opener); }
    finally { _isSkippingTime = false; await refreshUiAfterGenerationEnded(); }
    if (openingLine) await generateChatReply(contactId, null, false, false, undefined, undefined, openingLine);
}

// Writes the recap and the divider. Returns the instruction for the first message after the skip, or null.
async function writeChatTimeSkip(contactId: string, spanIdx: number, mode: "passes" | "head" | "custom", customText: string, opener: "them" | "you"): Promise<string | null> {
    const span = TIME_SKIP_SPANS[spanIdx] || TIME_SKIP_SPANS[2];
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return null;
    const me = await resolveDisplayName(state.currentPersonaId);
    const threadId = getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
    const full = state.threads[threadId] || [];
    const prev = await getChatTimeSkip(contactId, threadId);
    const prevIdx = prev ? full.findIndex(m => m.id === prev.msgId) : -1;
    const recent = (prevIdx >= 0 ? full.slice(prevIdx) : full).slice(-120);
    const lines: string[] = [];
    for (const m of recent) {
        const txt = stripImagePromptsForNoImages(String(getActiveMsgText(m) || "")).replace(/\s+/g, " ").trim();
        if (!txt) continue;
        if (m.call) { lines.push(callContextLine(m) || ""); continue; }
        const who = m.senderId === SYSTEM_ID ? "(scene)"
            : (m.senderNameFallback || (state.contacts.find(c => c.lorebookId === m.senderId) || {} as any).displayName || (m.senderId === state.currentPersonaId ? me : "Someone"));
        lines.push(`${who}: ${txt.slice(0, 400)}`);
    }
    let transcript = lines.join("\n");
    if (transcript.length > 9000) transcript = transcript.slice(-9000);

    const modeRule = mode === "head"
        ? "During the skipped time, whatever was building between them CAME TO A HEAD: it actually happened, or was decided, decisively. State concretely what happened and where it leaves them now. No vagueness, no 'almost'."
        : mode === "custom"
            ? `During the skipped time this happened. It is a fact given by the author; state it plainly and add only what follows from it: ${customText.trim()}`
            : "Decide what plausibly happened during the skipped time. Something must have CHANGED between them or around them. It is not a continuation of the same situation.";
    const sys = [
        `A text-message roleplay ${contact.isGroup ? `in the group "${contact.displayName}" (with ${me})` : `between ${me} and ${contact.displayName}`}.`,
        prev && prev.recap ? `--- Earlier summary ---\n${prev.recap}` : "",
        `--- Conversation so far ---\n${transcript || "(no messages yet)"}`
    ].filter(Boolean).join("\n\n");
    const user = [
        `The story now skips ahead: ${span.divider}.\n${modeRule}`,
        `Answer in exactly this format and nothing else (no markdown bolding or bullets):\nRECAP: <3 to 5 sentences. Everything that matters from before the skip: what happened between them, promises, lies, open tensions, where they stand. Include the earlier summary's key facts.>\nGAP: <2 to 3 sentences. What happened during the skipped time, as above. Past tense, concrete.>`
    ].join("\n\n");

    const genParams = await getEffectiveGenParams();
    const raw = await generateShortAnswer([{ role: "system", content: sys }, { role: "user", content: user }], genParams, 600, "Director");
    const recapM = raw.match(/^\s*(?:[-*]\s*)?(?:\*\*)?RECAP(?:\*\*)?\s*:\s*(?:\*\*)?\s*([\s\S]*?)(?=\n\s*(?:[-*]\s*)?(?:\*\*)?GAP(?:\*\*)?\s*:|$)/im);
    const gapM = raw.match(/^\s*(?:[-*]\s*)?(?:\*\*)?GAP(?:\*\*)?\s*:\s*(?:\*\*)?\s*([\s\S]*)$/im);
    const recap = (recapM ? recapM[1] : "").replace(/^\*\*\s*/, "").replace(/\s+/g, " ").trim().slice(0, 1200);
    let gap = (gapM ? gapM[1] : "").replace(/^\*\*\s*/, "").replace(/\s+/g, " ").trim().slice(0, 600);
    if (!gap && mode === "custom") gap = customText.trim();
    if (!recap && !gap) throw new Error("time skip: model returned nothing usable");

    const dividerText = `\u23e9 ${span.divider}` + (gap ? `\n${gap}` : "");
    // 9.1.10: a skip picks up a chat someone left.
    try { if (!contact.isGroup) await setChatLeft(threadId, null); } catch {}
    const newId = await insertSystemMessage(contactId, dividerText, threadId);
    if (!newId) throw new Error("time skip: could not insert the divider");
    await setChatTimeSkip(contactId, threadId, { msgId: newId, recap: recap || (prev ? prev.recap : ""), label: span.divider });

    const _after = await getChatState();
    const _vc = _after.virtualClock;
    if (_vc.enabled) await advanceClock(timeSkipMinutes(span, _vc), "manual_advance");

    // 9.1.11: after a switch of persona the next message would go into another chat.
    if (opener === "you" || _after.currentPersonaId !== state.currentPersonaId) return null;
    return (
        `[ Time has passed: ${span.divider.toLowerCase()}. ${gap} Open the conversation from this new situation, as ${contact.isGroup ? "one of them" : contact.displayName} would after that time and those events. Do not pick the previous exchange back up as if no time had passed. ]`);
}


