// ── Director: data & instructions ───────────────────────────────────────────
//
// Roleplay steering that lives outside the transcript. Four things, one
// injection point (generateChatReply's transient instruction):
//   scenario  a premise for this chat, stays until cleared
//   secret    this contact's hidden agenda, stays, the player sees it only on Peek
//   whisper   a note for the NEXT reply only, then gone
//   twist     "something happens": a one-off instruction plus an immediate reply
// None of it is written into the chat or the story.

interface DirectorData { scenario: string; secret: string; whisper: string; lastWhisper: string; }

const DIRECTOR_SCENARIO_CARDS: { name: string; text: string }[] = [
    { name: "Wrong number", text: "This message was meant for someone else. They realise it a beat too late." },
    { name: "2am", text: "It is very late and they should not be texting. Guard down, typos, saying more than they would in daylight." },
    { name: "Caught lying", text: "They have just found out the other person lied to them about something that matters, and they are deciding how to bring it up." },
    { name: "Big news", text: "They have news they are bursting to share but want to make the other person guess first." },
    { name: "Needs a favour", text: "They need a favour they are embarrassed to ask for, and keep circling it before getting to the point." },
    { name: "Jealous", text: "They saw or heard something that made them jealous and are pretending, badly, that it does not bother them." },
    { name: "The morning after", text: "Something happened between them last night. Neither has said what it means yet." },
    { name: "Stuck somewhere", text: "They are stuck somewhere boring or awkward with only their phone, and the other person is their entertainment." },
    { name: "Apology", text: "They owe an apology and they know it. Pride keeps getting in the way." },
    { name: "Secret plan", text: "They are organising a surprise for the other person and trying to get information without giving it away." },
    { name: "Thinks you're someone else", text: "They believe they are texting a different person entirely, and talk accordingly." },
    { name: "Dare", text: "Someone they are with has dared them to send these messages. They are half committed, half mortified." },
    { name: "Bad day", text: "Their day has gone badly wrong and they are venting, wanting company more than solutions." },
    { name: "Countdown", text: "They are about to do something they cannot take back, soon, and are texting in the minutes before." }
];

const DIRECTOR_TWIST_INSTRUCTION = "[ Something unexpected happens right now, in this next message: an interruption, an accident, a slip of the tongue, a message clearly meant for someone else, another person taking the phone, or news arriving. Choose whatever fits these people and this moment. It must change the direction of the conversation. Do not announce it as a twist or explain it. ]";

async function getDirectorData(contactId: string): Promise<DirectorData> {
    const c = await getAppCache();
    const d = ((c as any).chat_sim_director || {})[contactId] || {};
    return {
        scenario: String(d.scenario || ""), secret: String(d.secret || ""),
        whisper: String(d.whisper || ""), lastWhisper: String(d.lastWhisper || ""),
        ...(d.pacing ? { pacing: d.pacing } : {}),
        ...(d.goal ? { goal: d.goal } : {}), ...(d.stance ? { stance: d.stance } : {}),
        ...(d.beats ? { beats: d.beats } : {}), ...(d.noCarry ? { noCarry: true } : {}),
        ...(d.guardSecrets ? { guardSecrets: true } : {}),
        // 9.1.8: the chat's own story arc. 9.1.7 saved it but this read left it
        // out, so chat arcs never took effect.
        ...(d.arc ? { arc: d.arc } : {}),
        ...(d.lastBeat ? { lastBeat: d.lastBeat } : {})
    } as DirectorData;
}

async function setDirectorData(contactId: string, patch: Partial<DirectorData>): Promise<void> {
    const c = await getAppCache();
    if (!(c as any).chat_sim_director) (c as any).chat_sim_director = {};
    const cur = (c as any).chat_sim_director[contactId] || {};
    (c as any).chat_sim_director[contactId] = { ...cur, ...patch };
    await saveAppCache(c);
}

// 9.1.11: what a reply uses up (a whisper, a beat, one reply of a hex). The steps
// run only after the reply is saved, with the id of its message. Before, a reply
// that failed used them up too.
type ReplyCommits = Array<(replyMsgId: string) => Promise<void>>;
async function runReplyCommits(commits: ReplyCommits, replyMsgId: string): Promise<void> {
    for (const step of commits.splice(0)) {
        try { await step(replyMsgId); } catch (e) { api.v1.error("[Reply] a follow-up step failed", e); }
    }
}

// The block appended to the reply instruction. consumeWhisper is false for
// background and idle messages, so a whisper waits for the reply it was meant for.
// redoOf: the message that this reply replaces (Redo, swipe). It does not count
// again for a hex, and it plays the same beat again.
async function directorInstructionFor(contact: ChatContact, contactName: string, replyAsPersona: boolean, consumeWhisper: boolean, playBeat: boolean, commits: ReplyCommits, redoOf: string, movesOn = false): Promise<string> {
    const _countHex = !redoOf;
    const d = await getDirectorData(contact.lorebookId);
    const out: string[] = [];
    // Hex: the speaker's, or in a group with no chosen speaker, everyone's
    // (without counting this reply against their timers).
    if (!replyAsPersona) {
        try {
            // 9.0.1: a hex on you, whoever cast it, is known to the one replying
            // (one-to-one chats; each of their replies counts toward it wearing off).
            if (!contact.isGroup) {
                const _pid = (await getChatState()).currentPersonaId;
                if (_pid && _pid !== contact.lorebookId) {
                    const ph = await hexInstructionFor(_pid, await resolveDisplayName(_pid), _countHex, contact.lorebookId, commits);
                    if (ph) out.push(ph);
                }
            }
            // 9.1.10: crushBlockFor adds the speaker's usual crushes from their
            // sheet (empty when a hex is on them, since the hex lists them).
            if (!contact.isGroup) {
                const hb = await hexInstructionFor(contact.lorebookId, contactName, _countHex, contact.lorebookId, commits);
                if (hb) out.push(hb);
                const cb = await crushBlockFor(contact.lorebookId, contactName);
                if (cb) out.push(cb);
            } else if (_forcedGenSenderId) {
                const _fn = await resolveDisplayName(_forcedGenSenderId);
                const hb = await hexInstructionFor(_forcedGenSenderId, _fn, _countHex, contact.lorebookId, commits);
                if (hb) out.push(hb);
                const cb = await crushBlockFor(_forcedGenSenderId, _fn);
                if (cb) out.push(cb);
            } else {
                const _you = (await getChatState()).currentPersonaId;
                for (const mid of (contact.memberIds || [])) {
                    const _mn = await resolveDisplayName(mid);
                    const hb = await hexInstructionFor(mid, _mn, false, contact.lorebookId);
                    if (hb) out.push(hb);
                    // 9.1.12: your own crushes stay private, as in a one-to-one chat.
                    const cb = mid === _you ? "" : await crushBlockFor(mid, _mn);
                    if (cb) out.push(cb);
                }
            }
        } catch (e) { /* a hex is optional, never a blocker */ }
    }
    if (d.scenario.trim()) {
        out.push(`[ Premise of this conversation: ${d.scenario.trim()} Play it naturally. Never refer to it as a premise or scenario. ]`);
    }
    if (!replyAsPersona && !contact.isGroup && d.secret.trim()) {
        out.push(`[ ${contactName}'s hidden agenda. The other person does NOT know this. Never state it outright; let it shape what ${contactName} says, avoids and steers toward, and let it slip only under real pressure:\n${d.secret.trim()} ]`);
    }
    const _skipNow = await getChatTimeSkip(contact.lorebookId);
    if (_skipNow && _skipNow.recap) {
        out.push(`[ Before the time skip (summary; the earlier messages themselves are no longer shown):\n${_skipNow.recap} ]`);
    }
    const _pacing = String((d as any).pacing || "");
    if (!replyAsPersona && DIRECTOR_PACING_RULE[_pacing]) out.push(`[ Pacing: ${DIRECTOR_PACING_RULE[_pacing]} ]`);
    if (!replyAsPersona && !contact.isGroup) {
        const carry = await eavesdropCarryOver(contact.lorebookId);
        if (carry) {
            out.push(`[ Recent private texts ${contactName} exchanged with someone else. The other person has NOT seen these. ${contactName} remembers them and they colour this conversation, but ${contactName} does not quote or reveal them unprompted:\n${carry} ]`);
        }
    }
    if (!replyAsPersona && isEavesdropThread(contact)) {
        const dx = d as any;
        const speakerId = _forcedGenSenderId || "";
        const speaker = speakerId ? await resolveDisplayName(speakerId) : "";
        if (String(dx.goal || "").trim()) {
            out.push(`[ Where this private conversation is heading: ${String(dx.goal).trim()} Move toward it over the next few messages, in character. Do not announce it. ]`);
        }
        const stance = speakerId && dx.stance ? String(dx.stance[speakerId] || "").trim() : "";
        if (speaker && stance) out.push(`[ What ${speaker} wants out of this conversation: ${stance} ]`);
        if (speaker && !dx.guardSecrets) {
            const own = (await getDirectorData(speakerId)).secret.trim();
            if (own) {
                const meName = await resolveDisplayName((await getChatState()).currentPersonaId);
                out.push(`[ ${speaker}'s private agenda concerning ${meName}, which ${meName} does not know. Here, away from ${meName}, ${speaker} can talk about it far more openly, if they trust who they are texting:\n${own} ]`);
            }
        }
    }
    // 9.1.12: pacing, a beat, "Their move" and the turning point ask for something new now. The story
    // arc then holds back only its own next beat. It said "nothing decisive happens" before.
    let _movesOn = movesOn || !!DIRECTOR_PACING_RULE[_pacing];
    let _beatLine = "";
    // Beats: a queue of things that should happen. Each reply plays the next.
    // 9.1.11: a message out of the blue does not play one.
    if (!replyAsPersona && playBeat) {
        const beats = String((d as any).beats || "").split("\n").map(x => x.trim()).filter(Boolean);
        const _lastBeat = (d as any).lastBeat;
        const _again = !!redoOf && !!_lastBeat && _lastBeat.msgId === redoOf;
        const _beat = _again ? String(_lastBeat.text || "") : beats[0];
        if (_beat) {
            _movesOn = true;
            _beatLine = _beat;
            commits.push(async (msgId) => {
                // Read again: the player can change the beats while the reply is written.
                const now = String(((await getDirectorData(contact.lorebookId)) as any).beats || "").split("\n").map(x => x.trim()).filter(Boolean);
                if (!_again && now[0] === _beat) now.shift();
                await setDirectorData(contact.lorebookId, { beats: now.join("\n"), lastBeat: { text: _beat, msgId } } as any);
            });
        }
    }
    // Story arc and the chat's own arc, plus a waiting note from Plix.
    try { const _arcBlock = await storyArcInstructionFor(contact, replyAsPersona, consumeWhisper, commits, _movesOn); if (_arcBlock) out.push(_arcBlock); } catch (e) { }
    // 9.1.12: one block when a beat and a note come together. The beat goes after the arc now.
    const _wh = !replyAsPersona && consumeWhisper ? d.whisper.trim() : "";
    const _end = (x: string) => /[.!?"]$/.test(x) ? x : x + ".";
    if (_beatLine && _wh) out.push(`[ Director's notes, for this next message: ${_end(_beatLine)} ${_end(_wh)} Play both naturally. Never mention these notes. ]`);
    else if (_beatLine) out.push(`[ Director's beat, for this next message: ${_beatLine} Play it now, naturally. Never mention this note. ]`);
    if (_wh) {
        if (!_beatLine) out.push(`[ Director's note, for this next message only: ${_wh} Follow it. Never mention this note. ]`);
        const _used = d.whisper.trim();
        commits.push(async () => {
            const now = (await getDirectorData(contact.lorebookId)).whisper.trim();
            await setDirectorData(contact.lorebookId, { ...(now === _used ? { whisper: "" } : {}), lastWhisper: _used });
        });
    }
    return out.join("\n\n");
}

async function generateContactSecret(contact: ChatContact): Promise<string> {
    const entries = await getLorebookEntriesBrief();
    const entry = entries.find((e: any) => e.id === contact.lorebookId);
    const state = await getChatState();
    const me = await resolveDisplayName(state.currentPersonaId);
    const them = contact.displayName || (entry && entry.displayName) || "This character";
    const sys = `--- Character: ${them} ---\n${String((entry && entry.text) || "").slice(0, 3000)}`;
    const user = [
        `Write ${them}'s hidden agenda toward ${me}, for a text-message roleplay. It must fit the character above, give them a reason to steer conversations, and be something ${me} could plausibly uncover.`,
        `Answer in exactly two short lines and nothing else (no markdown bolding or bullets):\nWANTS: <what ${them} secretly wants from ${me}>\nHIDING: <what ${them} is keeping from ${me}>`
    ].join("\n\n");
    const genParams = await getEffectiveGenParams();
    const raw = await generateShortAnswer([{ role: "system", content: sys }, { role: "user", content: user }], genParams, 300, "Director");
    const wants = raw.match(/^\s*(?:[-*]\s*)?(?:\*\*)?WANTS(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.+)/im);
    const hiding = raw.match(/^\s*(?:[-*]\s*)?(?:\*\*)?HIDING(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.+)/im);
    if (wants || hiding) {
        return [wants ? `Wants: ${wants[1].replace(/^\*\*\s*/, "").trim()}` : "", hiding ? `Hiding: ${hiding[1].replace(/^\*\*\s*/, "").trim()}` : ""].filter(Boolean).join("\n").slice(0, 500);
    }
    return raw.split("\n").map(x => x.trim()).filter(Boolean).slice(0, 2).join("\n").slice(0, 500);
}

// Removes the last message (if a character wrote it) and has the SAME
// character write it again. Returns false when there is nothing to redo.
// 9.1.11: the old message goes away only when the new one is there.
async function directorRedoLast(contactId: string): Promise<boolean> {
    const s = await getChatState();
    const contact = s.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return false;
    const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
    const thread = s.threads[tid] || [];
    const last = redoTargetOf(thread, s.currentPersonaId);
    if (!last) return false;
    if (anyGenerationInProgress()) return false;
    if (contact.isGroup && (contact.memberIds || []).indexOf(last.senderId) !== -1) _forcedGenSenderId = last.senderId;
    await generateChatReply(contactId, null, false, true, undefined, undefined, undefined, false, false, false, { replaceMsgId: last.msgId });
    await pruneStaleMessengerImageRequests(await getChatState());
    return true;
}

// Puts a premise card into a chat's circumstances text. A card already there
// is swapped out, so shuffling does not pile premises up.
function applyPremiseCard(existing: string, cardText: string): string {
    let base = String(existing || "");
    for (const c of DIRECTOR_SCENARIO_CARDS) base = base.split(c.text).join("");
    base = base.replace(/\n{2,}/g, "\n").trim();
    return base ? `${base}\n${cardText}` : cardText;
}

// 8.27.0 kept a separate "scenario" per chat. It is the same thing as the
// Context Menu's circumstances, so fold it in there once.
async function migrateDirectorScenario(contactId: string): Promise<void> {
    const d = await getDirectorData(contactId);
    if (!d.scenario.trim()) return;
    const st = await getChatState();
    const c = st.contacts.find(x => x.lorebookId === contactId);
    if (c) {
        const cur = String(c.localContext || "");
        if (cur.indexOf(d.scenario.trim()) === -1) c.localContext = cur.trim() ? `${cur.trim()}\n${d.scenario.trim()}` : d.scenario.trim();
        await saveChatState(st);
    }
    await setDirectorData(contactId, { scenario: "" });
}


