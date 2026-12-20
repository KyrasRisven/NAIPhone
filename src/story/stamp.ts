// ============================================================================
// Story: stamp
// ============================================================================
//
// The phone and the story are two registers of the same events, and switching
// between them by hand is where continuity gets lost: you finish a text
// exchange, go back to writing prose, and the story has no idea it happened.
//
// Two converters, in opposite directions:
//
//   STAMP TO STORY  — narrates what just happened in the chat, in the story's
//                     own voice, and appends it to the document.
//   RESUME IN CHAT  — reads what the story has just established and opens the
//                     thread again with messages that follow from it.
//
// NOT THE SAME AS THE TWO THINGS THAT ALREADY EXIST. "Insert To Story" pastes
// the raw transcript, which is exactly what the register firewall is there to
// prevent the story from imitating. "Summarize Chat" writes a summary and puts
// it back in the CHAT as a system note. Stamp is prose, in the story, in the
// story's voice.
//
// THE WATERMARK. Each thread remembers the last message it stamped, so a second
// stamp narrates only what has happened since. Without it, every stamp re-tells
// the whole conversation and the story fills with duplicates.

type StampWatermarks = Record<string, string>;   // threadId -> last stamped message id

async function getStampWatermarks(): Promise<StampWatermarks> {
    const raw = await guardedStoryStorageGet("chat_stamp_watermarks");
    return (raw && typeof raw === "object") ? raw as StampWatermarks : {};
}

async function setStampWatermark(threadId: string, messageId: string): Promise<void> {
    const marks = await getStampWatermarks();
    marks[threadId] = messageId;
    await guardedStoryStorageSet("chat_stamp_watermarks", marks);
}

// Messages after the last stamp. Falls back to a recent slice the first time,
// so the very first stamp on a long thread narrates a scene rather than a saga.
function messagesSinceStamp(history: ChatMessage[], lastId: string | undefined, firstRunLimit: number): ChatMessage[] {
    if (!lastId) return history.slice(-firstRunLimit);
    const idx = history.findIndex(m => m.id === lastId);
    if (idx < 0) return history.slice(-firstRunLimit);   // stamped message was deleted
    return history.slice(idx + 1);
}

// 9.1.12: how many messages fit in maxChars, counted from the oldest or from the newest one.
// sizes = the characters of each message. The first one with text always fits.
function countThatFits(sizes: number[], maxChars: number, fromOldest: boolean): number {
    const order = fromOldest ? sizes : sizes.slice().reverse();
    let used = 0, n = 0;
    for (const size of order) {
        if (used > 0 && used + size > maxChars) break;
        used += size;
        n++;
    }
    return n;
}

// The text of a message as the stamp sends it: the swipe that is shown, without image prompts.
function stampMessageText(m: ChatMessage): string {
    return stripImagePromptsForNoImages(getActiveMsgText(m)).trim();
}

async function buildThreadTranscript(state: ChatStorage, msgs: ChatMessage[]): Promise<string> {
    let out = "";
    for (const m of msgs) {
        const clean = stampMessageText(m);
        if (!clean) continue;
        if (m.senderId === SYSTEM_ID) { out += (callContextLine(m) || clean) + "\n"; continue; }
        const spk = m.senderNameFallback || await resolveDisplayName(m.senderId);
        const t = (state.virtualClock.enabled && m.displayTime) ? " (" + m.displayTime + ")" : "";
        out += spk + t + ": " + clean + "\n";
    }
    return out.trim();
}

