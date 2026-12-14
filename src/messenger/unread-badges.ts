// ── Messenger: unread badges ────────────────────────────────────────────────
// A red count on the Messenger, Scrollr and Lustron icons and on each chat in the
// contact list. What has been seen is kept per story: the last message id seen in
// each thread, and when Scrollr was last opened. The first time this runs every
// existing chat is marked read, so updating does not light up old conversations;
// after that, a thread with no entry is new and all of it counts.
type UnreadSeen = { init: boolean; threads: Record<string, string>; scrollrAt: number };
const STORAGE_KEY_UNREAD = "unread_seen";

async function getUnreadSeen(): Promise<UnreadSeen> {
    const raw = await guardedStoryStorageGet<any>(STORAGE_KEY_UNREAD);
    const threads = raw && raw.threads && typeof raw.threads === "object" && !Array.isArray(raw.threads) ? raw.threads : {};
    return { init: !!(raw && raw.init === true), threads, scrollrAt: raw && typeof raw.scrollrAt === "number" ? raw.scrollrAt : 0 };
}

async function saveUnreadSeen(seen: UnreadSeen): Promise<void> {
    try { await guardedStoryStorageSet(STORAGE_KEY_UNREAD, seen); } catch { }
}

// First run: everything that exists now counts as read. Returns true if it changed anything.
function baselineUnreadSeen(seen: UnreadSeen, state: ChatStorage): boolean {
    if (seen.init) return false;
    for (const [tid, msgs] of Object.entries(state.threads || {})) {
        if (Array.isArray(msgs) && msgs.length) seen.threads[tid] = String(msgs[msgs.length - 1]?.id || "");
    }
    if (!seen.scrollrAt) seen.scrollrAt = Date.now();
    seen.init = true;
    return true;
}

function countUnreadInThread(msgs: ChatMessage[] | undefined, seenId: string | undefined, personaId: string): number {
    if (!Array.isArray(msgs) || !msgs.length) return 0;
    let from = 0;
    if (seenId !== undefined) {
        const idx = msgs.findIndex(m => m && m.id === seenId);
        if (idx < 0) return 0;   // the seen message was deleted: do not guess
        from = idx + 1;
    }
    let n = 0;
    for (let i = from; i < msgs.length; i++) {
        const sid = msgs[i]?.senderId;
        if (sid && sid !== personaId && sid !== SYSTEM_ID && sid !== "system") n++;
    }
    return n;
}

// 9.1.6: hideLocationChat: the location chat is hidden, so its messages count for nothing.
function countMessengerUnread(state: ChatStorage, seen: UnreadSeen, hideLocationChat = false): number {
    let total = 0;
    for (const c of state.contacts) {
        if (c.lorebookId === LOCATION_CHAT_ID && (hideLocationChat || !hasLocationProvider())) continue;
        if (c.lorebookId === state.currentPersonaId || c.lorebookId === PROTAGONIST_ID && !c.isGroup) continue;
        if (c.inContacts === false || c.contactVisible === false) continue;
        const tid = getThreadId(state.currentPersonaId, c.lorebookId, !!c.isGroup);
        total += countUnreadInThread(state.threads[tid], seen.threads[tid], state.currentPersonaId);
    }
    return total;
}

function countScrollrUnread(posts: ScrollrPost[], seen: UnreadSeen, personaId: string): number {
    const at = seen.scrollrAt || 0;
    let n = 0;
    for (const p of posts || []) {
        if (!p || p.isArchived) continue;
        if (p.authorId !== personaId && (p.timestamp || 0) > at) n++;
        for (const cm of p.comments || []) {
            if (cm && cm.authorId !== personaId && (cm.timestamp || 0) > at) n++;
        }
    }
    return n;
}

async function markThreadSeen(threadId: string, msgs: ChatMessage[] | undefined): Promise<void> {
    const seen = await getUnreadSeen();
    const lastId = Array.isArray(msgs) && msgs.length ? String(msgs[msgs.length - 1]?.id || "") : undefined;
    if (lastId === undefined || seen.threads[threadId] === lastId) return;
    seen.threads[threadId] = lastId;
    await saveUnreadSeen(seen);
}

function unreadBadgeText(n: number): string {
    return n > 99 ? "99+" : String(n);
}

