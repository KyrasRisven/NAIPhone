// ── Messenger: calls ────────────────────────────────────────────────────────
//
// 9.1.12. A voice call is a third way to talk in a private chat, next to texting and in person
// (docs/voice-calls-spec.md). You read the call as text. Nothing here plays a sound or looks at a
// voice setting, because text-to-speech can be off or missing at each point of a call.
//
// The state of a call is not stored by itself. It comes from the lines in the chat: a start line and
// an end line (ChatMessage.call), and the spoken messages between them (ChatMessage.callId). The chat
// follows Undo, Redo and Rewind, so the call does too.
type ChatChannel = "text" | "call" | "in_person";
type CallState = { id: string; by: "you" | "them"; state: "ringing" | "live"; startLineId: string; seconds: number };
type CallAction = "declined" | "no_answer" | "ended";

const CALL_MARK = "\u{1F4DE}";
const CALL_TIME_STEP_MINUTES = 60;      // one clock step this big ends a call
var _callDialing = "";                  // the contact whose answer is on its way

// Seconds of speech in a call: the words of each line, and a pause of 2 seconds between two lines.
function callSeconds(history: ChatMessage[], callId: string): number {
    let total = 0;
    for (const m of history || []) {
        if (m && callId && m.callId === callId) total += Math.max(4, speechSeconds(getActiveMsgText(m))) + 2;
    }
    return total;
}

// Full minutes that this turn of a call completed: everything since their last words, and newText.
function callMinutesPassed(history: ChatMessage[], callId: string, contactId: string, newText: string): number {
    const lines = (history || []).filter(m => m && m.callId === callId);
    let last = -1;
    lines.forEach((m, i) => { if (m.senderId === contactId) last = i; });
    const after = callSeconds(lines, callId) + Math.max(4, speechSeconds(newText)) + 2;
    return Math.floor(after / 60) - Math.floor(callSeconds(lines.slice(0, last + 1), callId) / 60);
}

// The call that is open at the end of this history, or null.
function readCall(history: ChatMessage[], contactId: string): CallState | null {
    const list = history || [];
    let at = -1;
    for (let i = list.length - 1; i >= 0; i--) if (list[i] && list[i].call) { at = i; break; }
    const line = at >= 0 ? list[at].call : undefined;
    if (!line || line.phase === "end") return null;
    const live = line.by === "you"
        ? list.slice(at + 1).some(m => m && m.callId === line.id && m.senderId === contactId)
        : line.answered === true;
    return { id: line.id, by: line.by, state: live ? "live" : "ringing", startLineId: list[at].id, seconds: callSeconds(list, line.id) };
}

// Rule 3 of the spec: the scene card says "together". A chat with local context sets its own scene,
// so only a card that the player set by hand counts there (generation-context.ts does the same).
function sceneCardIsInPerson(contact: ChatContact, card: SceneCard): boolean {
    if (contact.isGroup || !roleplayOn(contact) || card.together !== true) return false;
    return !getContactLocalContext(contact) || card.auto === false;
}

// history = the messages that the model sees for a Redo or a Swipe (replyHistoryView). If they end in an
// open call, the new version of that old message is spoken, whatever the chat is now.
async function getChatChannel(contactId: string, threadId: string, history?: ChatMessage[]): Promise<ChatChannel> {
    if (contactId === LOCATION_CHAT_ID) return "in_person";
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || contact.isGroup) return "text";
    if (history && readCall(history, contactId)) return "call";
    if (threadId && sceneCardIsInPerson(contact, await getSceneCard(threadId))) return "in_person";
    return readCall(history || state.threads[threadId] || [], contactId) ? "call" : "text";
}

// ── Lines ───────────────────────────────────────────────────────────────────
function callLengthText(seconds: number): string {
    return seconds < 60 ? "less than 1 min" : `${Math.floor(seconds / 60)} min`;
}
function callEndText(reason: CallEndReason, name: string, seconds: number, wasLive: boolean): string {
    if (reason === "declined") return `${CALL_MARK} ${name} declined the call.`;
    if (reason === "no_answer") return `${CALL_MARK} No answer.`;
    if (reason === "missed") return `${CALL_MARK} Missed call.`;
    if (reason === "cancelled") return `${CALL_MARK} You canceled the call.`;
    return wasLive ? `${CALL_MARK} Call ended \u00b7 ${callLengthText(seconds)}` : `${CALL_MARK} Call ended.`;
}
// What the model reads for a call line. Every place that writes chat lines into a prompt uses it,
// because the model copies the style of the lines that it reads. null = not a call line.
function callContextLine(msg: ChatMessage): string | null {
    const line = msg?.call;
    if (!line) return null;
    if (line.phase === "start") return "[ Voice call starts. The next lines are spoken. ]";
    const said = String(msg.text || "").replace(/^\s*\ud83d\udcde\s*/, "").replace(/[.\s]+$/, "");
    const after = line.reason === "together" ? "They meet in person." : "The next lines are text messages.";
    if (typeof line.seconds === "number") return `[ The call ends (${callLengthText(line.seconds)}). ${after} ]`;
    return `[ ${said || "The call ends"}. ${after} ]`;
}
// For a prompt that starts in the middle of a call, with the start line cut off.
function callLeadLine(firstMsg: ChatMessage | undefined): string {
    return firstMsg && firstMsg.callId ? "[ This part was spoken on a voice call. ]" : "";
}

function makeCallLine(state: ChatStorage, line: CallLine, text: string, reply?: { id: string; by: string }): ChatMessage {
    const id = api.v1.uuid();
    return {
        id, senderId: SYSTEM_ID, text, timestamp: Date.now(),
        displayTime: state.virtualClock.enabled ? formatClockTime(state.virtualClock) : undefined,
        call: line,
        ...(reply ? { replyId: reply.id || id, replyBy: reply.by } : {})
    };
}
// The end line of an open call. reply = the message that the character hung up (or declined) with, so
// a Redo of that message removes this line too. An empty reply id means the line is the whole reply.
function makeCallEndLine(state: ChatStorage, contactId: string, call: CallState, reason: CallEndReason, by: "you" | "them", reply?: { id: string; by: string }): ChatMessage {
    const name = state.contacts.find(c => c.lorebookId === contactId)?.displayName || "They";
    const wasLive = call.state === "live";
    return makeCallLine(state, { id: call.id, phase: "end", by, reason, ...(wasLive ? { seconds: call.seconds } : {}) },
        callEndText(reason, name, call.seconds, wasLive), reply);
}

// Takes the "CALL: ..." line out of a reply. Only the last line counts, or the line before a MODE line.
function extractCallMarker(text: string): { text: string; action: CallAction | null } {
    const re = /(^|\n)[ \t]*[\u27ea\[(]?[ \t]*CALL[ \t]*:[ \t]*(declined?|no[ _-]?answer|ended?|hang(?:s|ing)? up|hung up)[ \t]*[\u27eb\])]?[ \t]*\.?[ \t]*(?=\s*$|\s*\n[^\n]*MODE[ \t]*:[^\n]*\s*$)/i;
    const m = String(text || "").match(re);
    if (!m) return { text, action: null };
    const word = m[2].toLowerCase();
    return {
        text: text.replace(re, "$1").replace(/\n{3,}/g, "\n\n").trim(),
        action: word.startsWith("decline") ? "declined" : word.startsWith("no") ? "no_answer" : "ended"
    };
}

// A reply on a call is only what is said out loud: no picture prompt, no narration, and at most two
// short sounds between asterisks.
function spokenReplyText(text: string): string {
    let blurbs = "";
    let t = stripImagePromptsForNoImages(String(text || "")).replace(/[\u2997\u2998\u27ec\u27ed]/g, "")
        .replace(/\u27ea([\s\S]*?)(?:\u27eb|$)/g, (_m: string, inner: string) => { blurbs += ` ${inner}`; return "\n"; });
    let sounds = 0;
    t = t.replace(/\*+([^*\n]+)\*+/g, (_m: string, inner: string) => {
        let s = inner.trim();
        if (!s || ++sounds > 2) return "";
        if (s.length > 60) s = s.slice(0, 60).replace(/\s+\S*$/, "");
        return `*${s}*`;
    });
    t = t.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n").trim();
    if (t) return stripWrappingQuotes(t);
    // The whole reply was narration. The words in quotes inside it were still said.
    return (blurbs.match(/"[^"]+"|\u201c[^\u201d]+\u201d/g) || []).map(q => q.slice(1, -1).trim()).filter(Boolean).join(" ");
}

// ── Prompt notes ────────────────────────────────────────────────────────────
function callRingingInstruction(name: string, me: string): string {
    return `RINGING: ${me} calls ${name} right now. Decide from who ${name} is, where they are, what they do, the hour and how things stand between them. Most people answer. If ${name} answers, write only the first words that they say. If ${name} sees the call and does not want to talk, write only this line: CALL: declined. They may write one short text message above that line. If ${name} cannot reach or hear the phone, write only this line: CALL: no answer.`;
}
function callHangUpInstruction(name: string): string {
    // 9.1.12: one item of the OPTIONAL LINES list (reply-notes.ts).
    return `CALL: ended: ${name} ends the call now, because of who they are or what was just said (a goodbye, an interruption, anger). Write their last words first.`;
}

// ── Start and end ───────────────────────────────────────────────────────────
// The other private chats of a persona with an open call.
function openCallsOf(state: ChatStorage, personaId: string): { contactId: string; threadId: string; call: CallState }[] {
    const out: { contactId: string; threadId: string; call: CallState }[] = [];
    for (const c of state.contacts) {
        if (c.isGroup || c.lorebookId === personaId || c.lorebookId === SYSTEM_ID) continue;
        const threadId = getThreadId(personaId, c.lorebookId, false);
        const call = readCall(state.threads[threadId] || [], c.lorebookId);
        if (call) out.push({ contactId: c.lorebookId, threadId, call });
    }
    return out;
}

// Ends the open call of one chat. Changes nothing and returns false when there is none.
async function endOpenCall(contactId: string, reason: CallEndReason, by: "you" | "them" = "you", personaId = ""): Promise<boolean> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || contact.isGroup) return false;
    const me = personaId || state.currentPersonaId;
    const threadId = getThreadId(me, contactId, false);
    const thread = state.threads[threadId] || [];
    const call = readCall(thread, contactId);
    if (!call) return false;
    state.threads[threadId] = [...thread, makeCallEndLine(state, contactId, call, reason, by)];
    await saveChatState(state, { fastPath: true });
    void noteChannelChange(contactId, threadId, { personaId: me });
    return true;
}

// Ends every open call of a persona: a switch of persona, or a big step of the phone clock.
async function endAllOpenCalls(reason: CallEndReason, personaId = ""): Promise<void> {
    const state = await getChatState();
    const me = personaId || state.currentPersonaId;
    for (const o of openCallsOf(state, me)) await endOpenCall(o.contactId, reason, "you", me);
}

// You have one phone. An import can bring in a second open call, so the older one ends at load.
async function settleOpenCalls(): Promise<void> {
    const state = await getChatState();
    const open = openCallsOf(state, state.currentPersonaId);
    const lastAt = (threadId: string) => { const t = state.threads[threadId] || []; return t.length ? t[t.length - 1].timestamp || 0 : 0; };
    open.sort((a, b) => lastAt(b.threadId) - lastAt(a.threadId));
    for (const o of open.slice(1)) await endOpenCall(o.contactId, "time");
}

async function startCall(contactId: string): Promise<void> {
    if (anyGenerationInProgress() || _callDialing || _chatActionPendingContactId === contactId) {
        api.v1.ui.toast("Wait for the current message to finish.", { type: "info" });
        return;
    }
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || contact.isGroup || contactId === state.currentPersonaId) return;
    const me = state.currentPersonaId;
    const threadId = getThreadId(me, contactId, false);
    if (readCall(state.threads[threadId] || [], contactId)) {
        api.v1.ui.toast(`You are on a call with ${contact.displayName}.`, { type: "info" });
        return;
    }
    if (await getChatChannel(contactId, threadId) === "in_person") {
        api.v1.ui.toast("You are together. Just talk.", { type: "info" });
        return;
    }
    const other = openCallsOf(state, me)[0];
    if (other) {
        const otherName = state.contacts.find(c => c.lorebookId === other.contactId)?.displayName || "someone";
        api.v1.ui.toast(`You are on a call with ${otherName}. Hang up first.`, { type: "info" });
        return;
    }
    const left = await getChatLeft(threadId);
    if (left?.by === "you") await setChatLeft(threadId, null);
    const thread = state.threads[threadId] || [];
    const start = makeCallLine(state, { id: api.v1.uuid(), phase: "start", by: "you" }, `${CALL_MARK} You called ${contact.displayName}.`);
    thread.push(start);
    const noAnswer = left?.by === "them" || (await getEffectiveOnlineState(contact)).contactOffline === true || !canActInTimeHold(contactId);
    if (noAnswer) thread.push(makeCallEndLine(state, contactId, readCall(thread, contactId)!, "no_answer", "them"));
    state.threads[threadId] = thread;
    await saveChatState(state, { fastPath: true });
    await recordRecentChatContact(contactId);
    await scrollChatToEnd(contactId);
    if (noAnswer) { await redrawChatIfOpen(contactId); return; }
    await ringContact(contactId, threadId);
}

// The answer: the first try, and "Try again" after a failed one.
async function ringContact(contactId: string, threadId: string): Promise<void> {
    if (!canActInTimeHold(contactId)) {
        api.v1.ui.toast(`${(await resolveDisplayName(contactId)) || "They"} is frozen in time.`, { type: "info" });
        return;
    }
    if (anyGenerationInProgress() || _callDialing) { api.v1.ui.toast("Wait for the current message to finish.", { type: "info" }); return; }
    _callDialing = contactId;
    try {
        await redrawChatIfOpen(contactId);
        // The apps can put their context in first: hands that are not free, a covered mouth.
        await noteChannelChange(contactId, threadId, { wait: true });
        // The player can tap Cancel during the wait.
        const call = readCall((await getChatState()).threads[threadId] || [], contactId);
        if (call && call.state === "ringing") await generateChatReply(contactId, null);
    } finally {
        _callDialing = "";
        await redrawChatIfOpen(contactId);
    }
}

async function hangUpCall(contactId: string): Promise<void> {
    const state = await getChatState();
    const call = readCall(state.threads[getThreadId(state.currentPersonaId, contactId, false)] || [], contactId);
    if (!call) return;
    await endOpenCall(contactId, call.state === "ringing" ? "cancelled" : "hangup", "you");
    await scrollChatToEnd(contactId);
    await redrawChatIfOpen(contactId);
}

async function scrollChatToEnd(contactId: string): Promise<void> {
    const c = await getAppCache();
    if (!c.chat_sim_force_scroll_bottom) c.chat_sim_force_scroll_bottom = {};
    c.chat_sim_force_scroll_bottom[contactId] = true;
    await saveAppCache(c);
}

// What generateChatReply does in a chat with an open call. Background and idle replies wait. A call that
// still rings has nobody to talk to, so your words go back into the input.
async function callGate(contactId: string, userMessage: string | null, asPersona: boolean, quietCall: boolean): Promise<"go" | "stop"> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || contact.isGroup) return "go";
    const call = readCall(state.threads[getThreadId(state.currentPersonaId, contactId, false)] || [], contactId);
    if (!call) return "go";
    if (quietCall) return "stop";
    if (call.state === "ringing" && !canActInTimeHold(contactId)) {
        api.v1.ui.toast(`${contact.displayName} is frozen in time.`, { type: "info" });
        return "stop";
    }
    if (call.state === "live" || (userMessage === null && !asPersona)) return "go";
    if (userMessage) {
        const c = await getAppCache();
        c.chat_sim_draft_msg[contactId] = userMessage;
        await saveAppCache(c);
        await redrawChatIfOpen(contactId);
    }
    api.v1.ui.toast(`${contact.displayName} did not answer yet. Try again, or cancel the call.`, { type: "info" });
    return "stop";
}

// A deleted start or end line takes the other line of the same call with it. Without this, a deleted
// end line starts the old call again. Returns the chat that is left, and every id that went.
function withoutCallPartner(thread: ChatMessage[], removed: ChatMessage | undefined): { thread: ChatMessage[]; ids: string[] } {
    const callId = removed?.call?.id;
    if (!removed || !callId) return { thread, ids: removed ? [removed.id] : [] };
    const gone = thread.filter(m => m.call?.id === callId);
    return { thread: thread.filter(m => m.call?.id !== callId), ids: [removed.id, ...gone.map(m => m.id)] };
}

// saveSceneCard calls this when "together" changes: the location app, the AI's SCENE line, the scene
// button or the scene window. Two people in one place have no call.
async function onSceneTogetherChanged(threadId: string, card: SceneCard | null): Promise<void> {
    const state = await getChatState();
    const pair = resolveDmThreadParticipantIds(threadId, state);
    if (!pair) return;
    const me = pair[0] === state.currentPersonaId || pair[1] === state.currentPersonaId ? state.currentPersonaId : pair[1];
    const contact = state.contacts.find(c => c.lorebookId === (pair[0] === me ? pair[1] : pair[0]));
    if (!contact) return;
    if (card && sceneCardIsInPerson(contact, card) && await endOpenCall(contact.lorebookId, "together", "them", me)) return;
    void noteChannelChange(contact.lorebookId, threadId, { personaId: me });
}

// ── The call bar ────────────────────────────────────────────────────────────
// Above the input, in the place of the "left the chat" bar. null when there is no open call.
async function buildCallBar(contactId: string): Promise<UIPart | null> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || contact.isGroup) return null;
    const threadId = getThreadId(state.currentPersonaId, contactId, false);
    const call = readCall(state.threads[threadId] || [], contactId);
    if (!call) return null;
    const btn = (id: string, text: string, color: string, cb: () => Promise<void>) => api.v1.ui.part.button({
        id, text, callback: cb,
        style: { flex: "0 0 auto", padding: "5px 12px", fontSize: "0.76em", margin: "0", whiteSpace: "nowrap", borderRadius: "12px", ...(color ? { backgroundColor: color, color: "#fff" } : {}) }
    });
    const dialing = _callDialing === contactId || isGeneratingChat;
    const text = call.state === "live" ? `${CALL_MARK} On a call with ${contact.displayName} \u00b7 ${callLengthText(call.seconds)}`
        : dialing ? `${CALL_MARK} Calling ${contact.displayName}\u2026`
        : `${CALL_MARK} The call did not connect.`;
    return api.v1.ui.part.row({
        id: "chat-sim-call-bar",
        style: { gap: "6px", alignItems: "center", width: "100%", margin: "6px 0 0", padding: "5px 10px", boxSizing: "border-box" as const,
            borderRadius: "12px", background: "rgba(46,160,67,0.16)", border: "1px solid rgba(46,160,67,0.45)" },
        content: [
            api.v1.ui.part.text({ id: "chat-sim-call-text", text, style: { flex: "1 1 0", minWidth: "0", fontSize: "0.82em", margin: "0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }),
            ...(call.state === "ringing" && !dialing ? [btn("chat-sim-call-again", "Try again", "", async () => { await ringContact(contactId, threadId); })] : []),
            btn("chat-sim-call-end", call.state === "live" ? "Hang up" : "Cancel", "#b3261e", async () => { await hangUpCall(contactId); })
        ]
    });
}

// ── Apps ────────────────────────────────────────────────────────────────────
// API 1.14: naiphone:thread:channelChanged. Before it, an app learned the channel from the passage after
// the first reply, so the first words of a call used the old state.
type ChannelSeen = { channel: ChatChannel; callId: string; callState: "" | "ringing" | "live" };
const _channelSeen = new Map<string, ChannelSeen>();      // by threadId. No entry = texting
let _channelQueue: Promise<void> = Promise.resolve();

async function readChannelNow(contactId: string, threadId: string): Promise<ChannelSeen> {
    const channel = await getChatChannel(contactId, threadId);
    const call = channel === "call" ? readCall((await getChatState()).threads[threadId] || [], contactId) : null;
    return { channel, callId: call ? call.id : "", callState: call ? call.state : "" };
}
async function peopleNearChannel(contactId: string, threadId: string, personaId: string): Promise<string[]> {
    return (await contactsNearChat(contactId, threadId)).filter(id => id !== contactId && id !== personaId);
}

// Compares the chat with what the apps know, and tells them about a change. wait = until the apps that
// registered with handlesChannelChange sent their context, 1 second at most.
async function noteChannelChange(contactId: string, threadId: string, opts?: { wait?: boolean; personaId?: string }): Promise<void> {
    let message: Record<string, any> | null = null;
    const step = async () => {
        try {
            const now = await readChannelNow(contactId, threadId);
            const before = _channelSeen.get(threadId) || { channel: "text" as ChatChannel, callId: "", callState: "" as const };
            if (now.channel === before.channel && now.callId === before.callId && now.callState === before.callState) return;
            _channelSeen.set(threadId, now);
            const state = await getChatState();
            const personaId = opts?.personaId || state.currentPersonaId;
            const callId = now.callId || before.callId;
            const endLine = !now.callId && callId ? (state.threads[threadId] || []).find(m => m.call?.id === callId && m.call.phase === "end") : undefined;
            message = {
                type: "naiphone:thread:channelChanged",
                requestId: `channel_${Date.now()}_${api.v1.random.int(1000, 9999)}`,
                contactId, threadId, personaId,
                memberIds: [contactId, personaId],
                nearbyIds: now.channel === "text" ? [] : (await peopleNearChannel(contactId, threadId, personaId)).slice(0, 200),
                previousChannel: before.channel,
                channel: now.channel,
                ...(callId ? { callId, callState: now.callState || "ended" } : {}),
                ...(endLine?.call?.reason ? { reason: endLine.call.reason } : {}),
                updatedAt: Date.now()
            };
        } catch (e) { api.v1.error("[Calls] could not read the channel", e); }
    };
    _channelQueue = _channelQueue.then(step, step);
    await _channelQueue;
    if (!message) return;
    const send = message as Record<string, any>;
    if (opts?.wait) await askScriptsAndWait(await _scriptsThatHandle("handlesChannelChange"), send.requestId, () => { void _broadcastHookMessage(send); });
    else await _broadcastHookMessage(send);
}

// After an undo, or a change of persona: every private chat of the persona.
async function noteAllChannels(): Promise<void> {
    for (const c of await chatsNotByText()) await noteChannelChange(c.contactId, c.threadId);
}
// The private chats that are, or were, a call or in person. All others need no check.
async function chatsNotByText(): Promise<{ contactId: string; threadId: string }[]> {
    const state = await getChatState();
    const cards = (await getAppCache() as any).scene_cards || {};
    return state.contacts.filter(c => !c.isGroup && c.lorebookId !== state.currentPersonaId)
        .map(c => ({ contactId: c.lorebookId, threadId: getThreadId(state.currentPersonaId, c.lorebookId, false) }))
        .filter(c => (_channelSeen.get(c.threadId)?.channel || "text") !== "text" || cards[c.threadId]?.together === true
            || !!readCall(state.threads[c.threadId] || [], c.contactId));
}
// At load the apps know nothing yet and ask with getChatChannel, so this sends no message.
async function rememberChannels(): Promise<void> {
    for (const c of await chatsNotByText()) {
        if (!_channelSeen.has(c.threadId)) _channelSeen.set(c.threadId, await readChannelNow(c.contactId, c.threadId));
    }
}
// The RPC method getChatChannel.
async function chatChannelForApp(contactId: string): Promise<Record<string, any> | null> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return null;
    const threadId = getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
    const channel = await getChatChannel(contactId, threadId);
    const call = channel === "call" ? readCall(state.threads[threadId] || [], contactId) : null;
    const members = contact.isGroup ? contact.memberIds || [] : [];
    return {
        channel, threadId,
        ...(call ? { callId: call.id, callState: call.state, callSeconds: call.seconds } : {}),
        nearbyIds: channel === "text" ? [] : (await peopleNearChannel(contactId, threadId, state.currentPersonaId)).filter(id => members.indexOf(id) === -1).slice(0, 200)
    };
}
