// ── Messenger: listen-in ────────────────────────────────────────────────────
// A private thread between two contacts that the player is not part of. It is
// an ordinary group chat (so everything about groups keeps working) flagged
// isEavesdrop, with the two of them as its only members.

function isEavesdropThread(c: ChatContact | undefined | null): boolean {
    return !!c && c.isGroup === true && (c as any).isEavesdrop === true;
}

async function openOrCreateEavesdropThread(aId: string, bId: string): Promise<string> {
    const state = await getChatState();
    const existing = state.contacts.find(c => isEavesdropThread(c)
        && (c.memberIds || []).length === 2
        && (c.memberIds || []).indexOf(aId) !== -1 && (c.memberIds || []).indexOf(bId) !== -1);
    if (existing) return existing.lorebookId;
    const aName = await resolveDisplayName(aId);
    const bName = await resolveDisplayName(bId);
    const me = await resolveDisplayName(state.currentPersonaId);
    const id = api.v1.uuid();
    const thread: ChatContact = {
        lorebookId: id,
        displayName: `${aName} & ${bName}`,
        isGroup: true,
        memberIds: [aId, bId],
        groupMemberOfflineStates: { [aId]: false, [bId]: false },
        localContext: `A private text conversation between ${aName} and ${bName}. ${me} is not in this chat and cannot see it, so they speak freely, including about ${me}.`,
        banWords: "", banTags: "", forceTags: ""
    } as ChatContact;
    (thread as any).isEavesdrop = true;
    state.contacts.push(thread);
    state.threads[id] = state.threads[id] || [];
    await saveChatState(state);
    return id;
}

// One message in a listen-in thread, from whoever did not speak last.
async function eavesdropAdvance(threadId: string, count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
        const state = await getChatState();
        const thread = state.contacts.find(c => c.lorebookId === threadId);
        if (!isEavesdropThread(thread)) return;
        const members = (thread as ChatContact).memberIds || [];
        if (members.length < 2) return;
        const log = state.threads[threadId] || [];
        let lastSender = "";
        for (let k = log.length - 1; k >= 0; k--) {
            if (members.indexOf(log[k].senderId) !== -1) { lastSender = log[k].senderId; break; }
        }
        const next = lastSender === members[0] ? members[1]
            : lastSender === members[1] ? members[0]
            : members[api.v1.random.int(0, 1)];
        _forcedGenSenderId = next;
        try {
            await generateChatReply(threadId, null, false, false, undefined, async () => {}, undefined, true);
        } finally {
            _forcedGenSenderId = null;
        }
    }
}

