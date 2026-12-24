// ============================================================================
// Messenger: blurbs
// 8.56.0: BLURBS. Narration in the chat: what happens in the story, not a text
// from anyone. Shown as a grey card with a label, collapsible when long.
//   - New ones carry msg.blurb (sent with the narrate toggle, or written by a
//     character with "Narrate actions as blurbs" on).
//   - Older narration (Skip ahead, long {instructions}/[context]) is shown the
//     same way once it runs past a sentence.
// The model reads them as [ Narration: ... ].
// ============================================================================
const BLURB_MIN_CHARS = 110;
const BLURB_COLLAPSE_CHARS = 330;
const _blurbExpanded = new Set<string>();
// 8.57.0: the message box has three modes, per chat:
//   say     - a normal text
//   do      - an action ("runs away"), written up as a line of prose about
//             the character you play, posted as a blurb
//   narrate - posted as a blurb word for word
type ComposeMode = "say" | "do" | "narrate";
const _composeMode = new Map<string, ComposeMode>();
// Write "runs away" up as "Mike runs away as fast as he can." One short
// generation; falls back to the plain words if it fails.
// rated (9.1.12): the AI already rated the difficulty, so the outcome always counts.
// ctx (9.1.12): who acts, the other characters of the chat, and the scene.
async function actionToProse(personaName: string, gender: string | undefined, action: string, outcomeNote = "", rated = false, ctx: DoContext | null = null): Promise<string> {
    const a = action.trim().replace(/^\*+|\*+$/g, "").trim();
    const fallback = `${personaName} ${a.replace(/[.!?]*$/, "")}.`;
    try {
        const pron = gender === "male" ? " (he/him)" : gender === "female" ? " (she/her)" : "";
        const _baseRule = outcomeNote
            ? `Rewrite this action by ${personaName}${pron} as ONE or TWO sentences of third-person, present-tense story narration. Incorporate the outcome below naturally. Do not add dialogue or other people's reactions. Output only the narration.`
            : `Rewrite this action by ${personaName}${pron} as ONE or TWO sentences of third-person, present-tense story narration. Keep exactly what they do, in a natural, vivid way. Do not add dialogue, other people's reactions, or new events. Output only the narration.`;
        const _who = [ctx?.people || "", ctx?.scene || "", ctx?.extContext || ""].filter(Boolean).join("\n\n");
        const prompt = `${_baseRule}${_who ? ` Use the notes below only to get names, pronouns, places and details right. The other characters do not act, speak or react. The one who acts is ${personaName}: use this name, also when the notes talk about someone else.\n\n${_who}` : ""}\n\nACTION: ${a}`;
        const gp = await getEffectiveGenParams();
        const _on = outcomeNote ? `\n${outcomeNote.trim()}${rated ? "" : " If the action is something that cannot reasonably fail (smiling, sitting down, speaking), ignore the outcome and just write it."}` : "";
        const res = await routedGenerate([{ role: "user", content: prompt + _on }], { ...gp, max_tokens: outcomeNote ? 320 : 260, temperature: 0.6 });
        try { await appendOutputTokenUsage(String(res?.choices?.[0]?.text || ""), String(gp.model || ""), "Do action"); } catch {}   // 8.71.0
        let t = stripReasoningArtifacts(String(res?.choices?.[0]?.text || "")).trim();
        t = t.replace(/^(narration\s*:\s*)/i, "").replace(/^["\u201c]|["\u201d]$/g, "").replace(/\n+/g, " ").trim();
        return t && t.length < 600 ? t : fallback;
    } catch { return fallback; }
}

const BLURB_OPEN = "\u27ea", BLURB_CLOSE = "\u27eb";
function blurbInfoFor(msg: ChatMessage): { label: string; text: string } | null {
    const raw = String(msg.text || "").trim();
    if (!raw) return null;
    if (msg.blurb) return { label: msg.blurb.source || "Narration", text: raw };
    if (/^\s*(?:\[\s*)?\u2757/.test(raw)) return null;              // alerts keep their own look
    if (extractSceneShotPromptBlock(raw)) return null;               // scene photos too
    if (raw.startsWith("\u23e9")) {
        const nl = raw.indexOf("\n");
        const head = (nl === -1 ? raw : raw.slice(0, nl)).replace(/^\u23e9\s*/, "").trim();
        const body = nl === -1 ? "" : raw.slice(nl + 1).trim();
        if (!body) return null;
        return { label: head ? `Skip ahead \u00b7 ${head}` : "Skip ahead", text: body };
    }
    const inner = raw.replace(/^\[\s*([\s\S]*?)\s*\]$/, "$1").replace(/^\{\s*([\s\S]*?)\s*\}$/, "$1").trim();
    if (inner.length < BLURB_MIN_CHARS) return null;
    return { label: raw.startsWith("{") ? "Instruction" : raw.startsWith("[") ? "Context" : "Narration", text: inner };
}
function blurbContextLine(msg: ChatMessage): string | null {
    if (!msg.blurb) return null;
    const src = msg.blurb.source && msg.blurb.source !== "Narration" ? ` (${msg.blurb.source})` : "";
    return `[ Narration${src}: ${String(msg.text || "").trim()} ]`;
}
// 9.1.11: story = false for a line that only reports a switch of the chat. It names a place, and
// Mapr's scan of chat text could take it for a move of the player.
async function insertBlurbMessage(contactId: string, text: string, source: string, render = true, hex = false, story = true, replyBy = "", replyId = "", inThread = ""): Promise<string | null> {
    const t = String(text || "").trim();
    if (!t) return null;
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return null;
    // 9.1.11: inThread = the chat of the reply. The player can switch persona before it arrives.
    const threadId = inThread || getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
    const history = state.threads[threadId] || [];
    const id = api.v1.uuid();
    history.push({ id, senderId: SYSTEM_ID, text: t, timestamp: Date.now(), displayTime: state.virtualClock.enabled ? formatClockTime(state.virtualClock) : undefined, blurb: hex ? { source, hex: true } : { source }, ...(replyBy ? { replyBy, replyId: replyId || id } : {}) });
    state.threads[threadId] = history;
    await saveChatState(state);
    // 9.1.5: narration can undress someone too.
    if (story && roleplayOn(contact)) queueNarrativeOutfitText(contactId, t, "rp", replyBy || "", id);
    // 9.1.7: a Do or Narrate line in the Location Chat reaches a live stream in the room.
    void emitLocationChatToStreamr(contactId, [history[history.length - 1]]);
    const _cache = await getAppCache();
    if (!_cache.chat_sim_force_scroll_bottom) _cache.chat_sim_force_scroll_bottom = {};
    _cache.chat_sim_force_scroll_bottom[contactId] = true;
    await saveAppCache(_cache);
    if (render && _currentScreen === contactId) await renderChatWindow(contactId, false);
    return id;
}

// 9.1.12: Narrate an in-person action while every target speaker is frozen in time.
// Produces one third-person blurb detailing the action and the frozen character's total stillness,
// then emits a single combined narrative passage so wardrobe/physiology apps see both halves.
async function generateFrozenSceneNarration(
    contactId: string,
    threadId: string,
    currentPersonaId: string,
    rawUserInput: string,
    forceDisableImagePrompt: boolean,
    forceRequireImagePrompt: boolean,
    contextOptions?: ChatContextBuildOptions
): Promise<boolean> {
    const _setTyping = async (on: boolean) => {
        try {
            const c = await getAppCache();
            if (on) {
                c.chat_sim_typing_for = contactId;
                delete c.chat_sim_typing_as_persona;
            } else {
                delete c.chat_sim_typing_for;
            }
            await saveAppCache(c);
        } catch { }
    };
    await _setTyping(true);
    if (_currentScreen === contactId) await renderChatWindow(contactId, true);
    try {
        const state = await getChatState();
        const contact = state.contacts.find(c => c.lorebookId === contactId);
        if (!contact) return false;
        const currentPersonaName = await resolveDisplayName(currentPersonaId);
        const frozenIds = contact.isGroup
            ? (contact.memberIds || []).filter(id => id !== currentPersonaId && !canActInTimeHold(id))
            : [contactId];
        const frozenNames = frozenIds
            .map(id => state.contacts.find(c => c.lorebookId === id)?.displayName || "")
            .filter(Boolean);
        const frozenLabel = frozenNames.length === 0
            ? "the frozen character"
            : frozenNames.length === 1
                ? frozenNames[0]
                : frozenNames.slice(0, -1).join(", ") + " and " + frozenNames[frozenNames.length - 1];

        const ctx = await buildChatGenerationContext(contactId, true, forceDisableImagePrompt, forceRequireImagePrompt, contextOptions);
        if (!ctx) return false;
        ctx.messages.push({
            role: "user",
            content: `[ NARRATE FROZEN SCENE ONLY ]\n`
                + `Time is stopped. ${frozenLabel} ${frozenNames.length > 1 ? "are" : "is"} completely frozen in place and CANNOT move, speak, think, feel, notice, or react.\n`
                + `Write 2 to 4 sentences of vivid third-person narration continuing directly from what ${currentPersonaName} just did in the transcript above. `
                + `Focus on the character(s) ${currentPersonaName} is interacting with right now (name them explicitly). Describe the concrete physical result of ${currentPersonaName}'s action (posture, touch, clothing displacement, physical state) and detail their motionless, unblinking, unresponsive stillness.\n`
                + `Never write dialogue, thoughts, or voluntary movement for any frozen character. Output only the narration with no character name prefix and no brackets.`
        });
        const maxTok = Math.max(220, Math.min(420, Number(ctx.chatParams?.max_tokens) || 300));
        const res = await routedGenerate(ctx.messages as any, { ...ctx.chatParams, max_tokens: maxTok });
        const rawOut = String(res?.choices?.[0]?.text || "");
        try { await appendOutputTokenUsage(rawOut, String(ctx.chatParams?.model || ""), "Frozen Narration"); } catch { }
        let cleaned = stripReasoningArtifacts(rawOut).trim();
        cleaned = cleaned
            .replace(/^(narration\s*:\s*)/i, "")
            .replace(/^[\u27ea\s]+|[\u27eb\s]+$/g, "")
            .replace(/^["\u201c]|["\u201d]$/g, "")
            .replace(/\s*\n+\s*/g, " ")
            .trim();
        if (!cleaned) return false;

        const nid = await insertBlurbMessage(contactId, cleaned, "Narration", true, false, false, "", "", threadId);
        const combined = rawUserInput.trim() ? `${currentPersonaName}: ${rawUserInput.trim()}\n${cleaned}` : cleaned;
        queueNarrativeOutfitText(contactId, combined, "rp", "", nid || "");
        return true;
    } catch (e) {
        api.v1.error("[FrozenNarration] failed:", e);
        return false;
    } finally {
        await _setTyping(false);
        if (_currentScreen === contactId) await renderChatWindow(contactId, false);
    }
}
// Pull narration out of a character's reply: text inside the blurb marker, or
// (as a fallback, because models forget the marker) a whole paragraph that is
// one *action*. Short inline *actions* stay in the text. One blurb per reply.
// guess = also treat unmarked third-person paragraphs and long *action* lines as
// narration. 8.71.0: only for characters with "Actions as blurbs" on; explicit
// narration ([ Narration: ], the blurb marker) is always taken out.
function extractReplyBlurb(text: string, speakerNames: string[] = [], guess = true): { text: string; blurb: string; before: boolean } | null {
    let out = text, found: string[] = [], firstAt = -1;
    // 8.58.1: models copy what they see. Once blurbs are in the chat, a reply
    // can come back as "[ Narration: ... ]" or as a paragraph of third-person
    // prose about the speaker ("Mal leans against the counter..."). Both are
    // narration, so both become the blurb.
    // 8.71.0: the lookahead's group is non-capturing; it used to take the place of
    // the match position, so narration at the end was put before the message.
    out = out.replace(/(^|\n)[ \t]*\[\s*Narration[^:\]]*:\s*([\s\S]*?)\s*\](?=[ \t]*(?:\n|$))/gi, (m: string, lead: string, inner: string, off: number) => {
        const t = String(inner || "").trim();
        if (!t) return m;
        found.push(t); if (firstAt === -1) firstAt = off;
        return lead;
    });
    const names = speakerNames.map(n => String(n || "").trim()).filter(Boolean);
    const firsts = names.map(n => n.split(/\s+/)[0]).filter(Boolean);
    const starts = [...names, ...firsts, "He", "She", "They"].map(escapeRegExp);
    if (guess && starts.length) {
        const paraRe = new RegExp(`(^|\\n)[ \\t]*((?:${starts.join("|")})\\s+(?:[a-z]+ly\\s+)?[a-z]+(?:s|ed)\\b[^\\n]{40,})(?=\\n|$)`, "g");
        out = out.replace(paraRe, (m: string, lead: string, para: string, off: number) => {
            const p = String(para || "").trim();
            // Narration is about them, not from them: no "I", "my", "me" outside quotes.
            const unquoted = p.replace(/"[^"]*"|\u201c[^\u201d]*\u201d/g, "");
            if (/\b(I|I'm|I've|I'll|my|me)\b/.test(unquoted) || /\?/.test(unquoted) || /^\S+\s+(says|said|told|thinks|knows|wants|was|is|has|had)\b/i.test(p)) return m;
            found.push(p); if (firstAt === -1) firstAt = off;
            return lead;
        });
    }
    const re = new RegExp(`${BLURB_OPEN}([\\s\\S]*?)${BLURB_CLOSE}`, "g");
    out = out.replace(re, (m: string, inner: string, off: number) => {
        const t = String(inner || "").trim();
        if (!t) return "\n";
        // Do not publish SCENE or STREAM_END control markers as visible narration blurbs.
        if (/^(?:SCENE\b|STREAM_END\b)/i.test(t)) return "\n";
        found.push(t); if (firstAt === -1) firstAt = off;
        return "\n";
    });
    if (guess) {
        // 9.0.1: *actions* in asterisks become the blurb: whole lines of any length,
        // and one at the start or the end of a line ("*leans in* hey you").
        // A single *word* in the middle of a sentence is emphasis and stays.
        const isAction = (t: string) => /\s/.test(t.trim()) || /^[a-z]+(?:s|ed)$/i.test(t.trim());
        // "*leans in*" reads as "Mal leans in" in the story.
        const who = (t: string) => { const x = t.trim(); return /^[a-z]/.test(x) && firsts[0] ? `${firsts[0]} ${x}` : x; };
        out = out.replace(/(^|\n)[ \t]*\*([^*\n]+)\*[ \t]*(?=\n|$)/g, (m: string, lead: string, inner: string, off: number) => {
            if (!isAction(inner)) return m;
            found.push(who(inner)); if (firstAt === -1) firstAt = off;
            return lead;
        });
        out = out.replace(/(^|\n)([ \t]*)\*([^*\n]+)\*[ \t]+(?=\S)/g, (m: string, lead: string, sp: string, inner: string, off: number) => {
            if (!isAction(inner)) return m;
            found.push(who(inner)); if (firstAt === -1) firstAt = off;
            return lead + sp;
        });
        out = out.replace(/(\S)[ \t]+\*([^*\n]+)\*[ \t]*(?=\n|$)/g, (m: string, prev: string, inner: string, off: number) => {
            if (!isAction(inner)) return m;
            found.push(who(inner)); if (firstAt === -1) firstAt = off + 1;
            return prev;
        });
    }
    if (!found.length) return null;
    out = out.replace(/[\u27ea\u27eb]/g, "").replace(/\n{3,}/g, "\n\n").trim();
    const before = firstAt <= 0 || !text.slice(0, firstAt).replace(/[\s\u27ea]/g, "");
    return { text: out, blurb: found.join(" ").replace(/\s+/g, " ").trim(), before };
}
// 9.1.6: inPerson: the rest of the reply is speech, not "ordinary texting".
// 9.1.12: apart: the scene card says that they are in different places, so only their own side. The
// offer of "a touch, handing something over" went against the card.
function blurbInstruction(name: string, inPerson = false, apart = false): string {
    if (apart) return `${name} may narrate what physically happens on their own side (what they do, where they are), never a touch or anything else that needs the two of them in one place. Put it on its own line inside ${BLURB_OPEN} ${BLURB_CLOSE} as one or two sentences of third-person, past-tense narration, e.g. ${BLURB_OPEN}${name} put the kettle on and sat down by the window.${BLURB_CLOSE} At most one per reply, only when something happens.`;
    return `${name} may narrate what physically happens in person (arriving, a touch, handing something over, a look across the room). Put it on its own line inside ${BLURB_OPEN} ${BLURB_CLOSE} as one or two sentences of third-person, past-tense narration, e.g. ${BLURB_OPEN}${name} slid into the booth across from you and pushed a coffee your way.${BLURB_CLOSE} At most one per reply, only when something actually happens; everything else is ${inPerson ? "what they say out loud" : "ordinary texting"}.`;
}

// Rewrites «oldName» → «newName» in existing group join/leave system messages after a rename.
function patchGroupSystemLogNames(state: ChatStorage, groupId: string, oldName: string, newName: string): boolean {
    const prev = (oldName || "").trim();
    const next = (newName || "").trim();
    if (!prev || !next || prev === next) return false;
    const thread = state.threads[groupId];
    if (!Array.isArray(thread) || thread.length === 0) return false;
    const oldQuoted = `«${prev}»`;
    const newQuoted = `«${next}»`;
    let dirty = false;
    for (const m of thread) {
        if (m.senderId !== SYSTEM_ID || !m.text || !m.text.includes(oldQuoted)) continue;
        m.text = m.text.split(oldQuoted).join(newQuoted);
        dirty = true;
    }
    return dirty;
}

