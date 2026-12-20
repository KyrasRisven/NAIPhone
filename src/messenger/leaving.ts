// ── Messenger: leaving a chat ───────────────────────────────────────────────
//
// 9.1.10. You, or the character, can end a one-to-one conversation. A "left
// the chat" line goes in, and from then on:
//   - they left: you can still send messages, but they don't answer;
//   - you left: they don't text you, and typing again brings you back;
//   - either way, idle and background replies stop;
//   - the bar above the input skips time (the Director's skip), then they text
//     first or you do. Undo puts the chat back as it was.
// The character leaves by ending a reply with a line "LEAVE" (Settings ›
// Roleplay › "Characters can end a conversation", on by default).

type ChatLeft = { by: "you" | "them"; at: number };
var _leaveSkipIdx = 2;   // the span the bar offers; cycles through TIME_SKIP_SPANS

async function getChatLeft(threadId: string): Promise<ChatLeft | null> {
    const v = ((await getAppCache() as any).chat_sim_left || {})[threadId];
    return v && (v.by === "you" || v.by === "them") ? v : null;
}
async function setChatLeft(threadId: string, v: ChatLeft | null): Promise<void> {
    const c = await getAppCache() as any;
    if (!c.chat_sim_left) c.chat_sim_left = {};
    if (v) c.chat_sim_left[threadId] = v; else delete c.chat_sim_left[threadId];
    await saveAppCache(c);
}
async function chatLeftFor(contactId: string): Promise<{ threadId: string; left: ChatLeft | null; contact: ChatContact | null }> {
    const s = await getChatState();
    const contact = s.contacts.find(c => c.lorebookId === contactId) || null;
    if (!contact || contact.isGroup) return { threadId: "", left: null, contact };
    const threadId = getThreadId(s.currentPersonaId, contactId, false);
    return { threadId, left: await getChatLeft(threadId), contact };
}

// You end the conversation.
async function leaveChatAsYou(contactId: string): Promise<void> {
    const { threadId, contact } = await chatLeftFor(contactId);
    if (!contact || !threadId) return;
    await endOpenCall(contactId, "hangup");   // 9.1.12
    const me = await resolveDisplayName((await getChatState()).currentPersonaId);
    await setChatLeft(threadId, { by: "you", at: Date.now() });
    await insertSystemMessage(contactId, `\u{1F6AA} ${me} left the chat.`);
}
// They end it (the LEAVE line in their reply).
async function leaveChatAsThem(contactId: string, inThread = ""): Promise<void> {
    const { threadId: _now, contact } = await chatLeftFor(contactId);
    const threadId = inThread || _now;
    if (!contact || !threadId) return;
    await setChatLeft(threadId, { by: "them", at: Date.now() });
    await insertSystemMessage(contactId, `\u{1F6AA} ${contact.displayName} has left the chat.`, threadId);
}

// What generateChatReply does in a chat someone left:
//   "go" = as normal, "quiet" = save your message with no reply, "stop" = nothing.
// A call with an instruction (a time skip, the Director) always goes ahead.
async function chatLeftGate(contactId: string, userMessage: string | null, transient: string | undefined, quietCall: boolean): Promise<"go" | "quiet" | "stop"> {
    const { threadId, left, contact } = await chatLeftFor(contactId);
    if (!left || !contact) return "go";
    if ((transient || "").trim()) return "go";
    if (left.by === "you") {
        if (userMessage !== null) { await setChatLeft(threadId, null); return "go"; }   // you came back
        if (!quietCall) api.v1.ui.toast("You left this chat. Type to come back, or skip ahead from the bar.", { type: "info" });
        return "stop";
    }
    if (userMessage !== null) {
        api.v1.ui.toast(`${contact.displayName} left the chat. They'll see it after you skip ahead.`, { type: "info" });
        return "quiet";
    }
    if (!quietCall) api.v1.ui.toast(`${contact.displayName} left the chat. Skip ahead to pick it up later.`, { type: "info" });
    return "stop";
}

function leaveInstruction(name: string): string {
    return `[ LEAVING (optional, rare). If ${name} would end this conversation now, because of who they are or what just happened (done talking, upset, busy, going to sleep, storming off), they can. Write their last message, then add this line: LEAVE. They can come back to it later. Never just because this note exists; most conversations go on. ]`;
}
// 9.1.11: only the last line. A shouted "LEAVE." above other text is a message.
// 9.1.12: other marker lines (MODE, HEX, CALL) can come after it, in any order.
const OTHER_MARKERS_TO_END = "(?=(?:\\s*\\n[^\\n]*\\b(?:MODE|HEX|CALL)[ \\t]*:[^\\n]*)*\\s*$)";
function extractLeaveMarker(text: string): { text: string; leave: boolean } {
    const re = new RegExp("(^|\\n)[ \\t]*[\\u27ea\\[(]?[ \\t]*LEAVE[ \\t]*[\\u27eb\\])]?[ \\t]*\\.?[ \\t]*" + OTHER_MARKERS_TO_END);
    if (!re.test(text)) return { text, leave: false };
    return { text: text.replace(re, "$1").replace(/\n{3,}/g, "\n\n").trim(), leave: true };
}

// The bar above the input while a chat is left. Empty when it isn't.
async function buildChatLeftBar(contactId: string, isTyping: boolean): Promise<UIPart | null> {
    const { threadId, left, contact } = await chatLeftFor(contactId);
    if (!left || !contact) return null;
    const busy = () => { if (anyGenerationInProgress()) { api.v1.ui.toast("Wait for the current message to finish.", { type: "info" }); return true; } return false; };
    const span = TIME_SKIP_SPANS[_leaveSkipIdx] || TIME_SKIP_SPANS[2];
    const skip = (opener: "them" | "you") => async () => {
        if (busy()) return;
        api.v1.ui.toast("Skipping ahead\u2026", { type: "info" });
        try { await performChatTimeSkip(contactId, _leaveSkipIdx, "passes", "", opener); }
        catch (e) { api.v1.error("[Leave] time skip failed", e); api.v1.ui.toast("The skip did not work. Nothing was changed; try again.", { type: "warning" }); }
        await redrawChatIfOpen(contactId);
    };
    const btn = (text: string, cb: () => Promise<void>, grow = "1") => api.v1.ui.part.button({
        text, callback: cb,
        style: { flex: `${grow} 1 0`, minWidth: "0", padding: "6px 4px", fontSize: "0.72em", margin: "0", whiteSpace: "nowrap", overflow: "hidden" }
    });
    return api.v1.ui.part.column({
        style: { gap: "4px", padding: "6px 0 0", margin: "0", width: "100%" },
        content: [
            api.v1.ui.part.text({
                text: left.by === "them" ? `\u{1F6AA} ${contact.displayName} left the chat. Pick it up later:` : "\u{1F6AA} You left the chat. Type to come back, or pick it up later:",
                style: { fontSize: "0.74em", opacity: "0.75", textAlign: "center", margin: "0" }
            }),
            api.v1.ui.part.row({
                style: { gap: "5px", width: "100%", margin: "0" },
                content: [
                    btn(`\u23e9 ${span.label}`, async () => { _leaveSkipIdx = (_leaveSkipIdx + 1) % TIME_SKIP_SPANS.length; await renderChatWindow(contactId, isTyping); }, "1.3"),
                    btn("They text first", skip("them")),
                    btn("I text first", skip("you")),
                    btn("Undo", async () => { await setChatLeft(threadId, null); await renderChatWindow(contactId, isTyping); }, "0.7")
                ]
            })
        ]
    });
}
