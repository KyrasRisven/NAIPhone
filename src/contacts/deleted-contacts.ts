// ── Contacts: deleted contacts ──────────────────────────────────────────────
// 9.1.11: "Delete" on a personal contact only sets inContacts = false, so that
// the settings come back when the player adds the contact again. The record stays
// in state.contacts, in the member list of each group, and in awareness lists.
// Code that builds a prompt or picks a character must use these helpers, or a
// deleted character comes back in the context.
// Only contacts/delete.ts sets inContacts to false. The persona that the player
// uses now is never "deleted" here.
function isDeletedContact(state: ChatStorage, id: string): boolean {
    if (!id || id === PROTAGONIST_ID || id === SYSTEM_ID || id === state.currentPersonaId) return false;
    const c = (state.contacts || []).find(x => x.lorebookId === id);
    return !!c && !c.isGroup && c.inContacts === false;
}

// True for a deleted contact, and for an id with no contact and no lorebook
// entry (removed with "Delete everything", or an entry the player deleted).
// Such an id only has the name "Unknown".
async function isGoneCharacter(state: ChatStorage, id: string): Promise<boolean> {
    if (!id || id === PROTAGONIST_ID || id === SYSTEM_ID || id === "system" || id === state.currentPersonaId) return false;
    if (id.startsWith("public_user_")) return false;
    if ((state.contacts || []).some(c => c.lorebookId === id)) return isDeletedContact(state, id);
    try { return !(await getLorebookEntriesBrief()).some(e => e && e.id === id); } catch { return false; }
}

// A listen-in thread has exactly two members. With one of them deleted it is over.
function isEndedListenIn(state: ChatStorage, c: ChatContact): boolean {
    return isEavesdropThread(c) && (c.memberIds || []).some(id => isDeletedContact(state, id));
}

// A copy of the state for prompts. Group chats lose their gone members, and the
// "aware of this chat" lists lose the private chats with a gone character. The
// deleted contact records stay, because old messages still need their names.
// Never save this copy: the group would lose the member for good.
// openId is the chat that the prompt is for. An ended listen-in thread keeps its
// members there.
async function withoutDeletedContacts(state: ChatStorage, openId = ""): Promise<ChatStorage> {
    const memo = new Map<string, boolean>();
    const gone = async (id: string): Promise<boolean> => {
        if (!memo.has(id)) memo.set(id, await isGoneCharacter(state, id));
        return memo.get(id) === true;
    };
    const contacts: ChatContact[] = [];
    for (const c of (state.contacts || [])) {
        const copy: ChatContact = { ...c };
        if (c.isGroup && Array.isArray(c.memberIds) && !(isEavesdropThread(c) && c.lorebookId === openId)) {
            const kept: string[] = [];
            for (const id of c.memberIds) if (!(await gone(id))) kept.push(id);
            copy.memberIds = kept;
            if (isEndedListenIn(state, c)) copy.contextVisible = false;
        }
        if (Array.isArray(c.chatsAwareness) && c.chatsAwareness.length) {
            const kept: string[] = [];
            for (const tid of c.chatsAwareness) {
                const group = getGroupContactForThread(tid, state);
                // An old entry can be a contact id, not a thread id.
                const ids = group ? [] : (resolveDmThreadParticipantIds(tid, state) || [tid]);
                let drop = !!group && isEndedListenIn(state, group);
                for (const id of ids) if (isDeletedContact(state, id)) drop = true;
                if (!drop) kept.push(tid);
            }
            copy.chatsAwareness = kept;
        }
        contacts.push(copy);
    }
    return { ...state, contacts };
}

// Scrollr posts for a prompt: no posts and no comments by a gone character.
async function scrollrPostsWithoutDeleted(posts: ScrollrPost[]): Promise<ScrollrPost[]> {
    const state = await getChatState();
    const memo = new Map<string, boolean>();
    const gone = async (id: string): Promise<boolean> => {
        if (!memo.has(id)) memo.set(id, await isGoneCharacter(state, id));
        return memo.get(id) === true;
    };
    const out: ScrollrPost[] = [];
    for (const p of posts) {
        if (await gone(p.authorId)) continue;
        const comments: any[] = [];
        for (const c of (p.comments || [])) if (!(await gone(c.authorId))) comments.push(c);
        out.push(comments.length === (p.comments || []).length ? p : { ...p, comments });
    }
    return out;
}

