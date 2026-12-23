// ============================================================================
// Story: context injection
// ============================================================================

// NAI hook — fires before every story generation.
// Injects all chat threads as a temporary lorebook entry so the main story AI sees phone history.
const _phoneHistoryContextBuild: OnBeforeContextBuild = async (params) => {
    // If auto story injection is disabled, skip entirely
    const _storyPrefs = await getPrefs();
    if (_storyPrefs.autoStoryInjection === false) return;
    // 9.1.0: external apps can add their own context blocks.
    const _extOnly = async () => {
        const blocks = await getActiveExternalContextBlocks();
        return blocks.length === 0 ? undefined : {
            temporaryLorebookEntries: [{ name: "📱 Phone History (Omniscient)", content: blocks.join("\n\n"), appearWithPermanent: true, active: true }]
        };
    };
    // 9.1.11: a copy without deleted contacts (group member names). Do not save it.
    const state = await withoutDeletedContacts(await getChatState());
    if (Object.keys(state.threads).length === 0) return _extOnly();

    let limit = await getConfigValue("injection_token_limit") as number;
    if (typeof limit !== 'number' || limit <= 0 || isNaN(limit)) limit = 4096;

    const formatMessageEntry = async (msg: ChatMessage): Promise<string> => {
        // 9.1.11: a system block goes in as its text alone. The old
        // "[ system block ]" header line only cost tokens.
        if (msg.senderId === SYSTEM_ID) return callContextLine(msg) || getActiveMsgText(msg).trim();

        const speakerName = msg.senderNameFallback
            ? cleanNameForContext(msg.senderNameFallback) || msg.senderNameFallback
            : await resolveDisplayName(msg.senderId);
        const rawText = getActiveMsgText(msg).trim();
        const annotated = annotateImagePrompts(rawText, speakerName)
            .replace(/(\S)(\uFEFF\[)/g, '$1\n$2')
            .trim();
        // 9.1.11: use the phone-clock time that the chat bubble shows. Before,
        // this printed the real-world time when the message was saved, which
        // did not match the story time in any Messenger chat.
        // A message with no phone-clock time gets no time.
        const timestampText = String(msg.displayTime || "").trim();
        const imageOrDocPrefix = isAttachmentPrefixedLine(annotated, speakerName);

        if (imageOrDocPrefix) return annotated;
        return timestampText ? `${speakerName} (${timestampText}): ${annotated}` : `${speakerName}: ${annotated}`;
    };

    const selectMessagesForThread = async (messages: ChatMessage[], maxTokens: number): Promise<string[]> => {
        const selected: string[] = [];
        let usedTokens = 0;
        let first: ChatMessage | undefined;

        for (let i = messages.length - 1; i >= 0; i--) {
            const entry = await formatMessageEntry(messages[i]);
            if (!entry) continue;
            const entryTokens = await countTokens(entry + "\n", params.model);
            if (usedTokens + entryTokens > maxTokens && selected.length > 0) break;
            selected.unshift(entry);
            usedTokens += entryTokens;
            first = messages[i];
        }
        const lead = callLeadLine(first);

        return lead ? [lead, ...selected] : selected;
    };

    const candidateThreads = state.contacts
        .filter(c => {
            if (c.lorebookId === state.currentPersonaId) return false;
            if (c.contextVisible === false) return false;
            if (!c.isGroup && c.inContacts === false) return false;
            if (c.isGroup) return c.memberIds?.includes(state.currentPersonaId) !== false;
            return true;
        })
        .map(contact => {
            const threadId = getThreadId(state.currentPersonaId, contact.lorebookId, !!contact.isGroup);
            const messages = ((state.threads[threadId] || []) as ChatMessage[])
                .filter(msg => !!getActiveMsgText(msg)?.trim())
                .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
            const lastTimestamp = messages.length > 0 ? (messages[messages.length - 1].timestamp || 0) : 0;
            return { contact, threadId, messages, lastTimestamp };
        })
        .filter(item => item.messages.length > 0)
        .sort((a, b) => a.lastTimestamp - b.lastTimestamp);

    // 9.1.11: the newest chat always stays, also with a limit below 512.
    while (candidateThreads.length > 1 && Math.floor(limit / candidateThreads.length) < 512) {
        candidateThreads.shift();
    }

    if (candidateThreads.length === 0) return _extOnly();

    const perThreadTokenBudget = Math.floor(limit / candidateThreads.length);
    const perThreadContentBudget = Math.max(0, perThreadTokenBudget - 64);
    if (perThreadContentBudget <= 0) return _extOnly();

    const threadBlocks: string[] = [];
    for (const { contact, messages } of candidateThreads) {
        const lines = await selectMessagesForThread(messages, perThreadContentBudget);
        if (lines.length === 0) continue;

        let header = "";
        if (contact.isGroup) {
            const memberNames = await Promise.all((contact.memberIds || []).map(async id => {
                const _name = await resolveDisplayName(id);
                return id === state.currentPersonaId ? `${_name} (user)` : _name;
            }));
            header = `[ Group SMS Thread: ${contact.displayName} ]\nMembers: ${memberNames.join(', ')}`;
        } else {
            const personaName = await resolveDisplayName(state.currentPersonaId);
            const contactName = await resolveDisplayName(contact.lorebookId);
            header = `[ Private SMS Thread: ${personaName} & ${contactName} ]`;
        }

        threadBlocks.push([
            header,
            // 9.1.12: "and phone calls" only when the lines have a call, so a chat without one keeps its text.
            `(Context: The following is an objective transcript of recent text messages${messages.some(m => !!m.call || !!m.callId) ? " and phone calls" : ""}. Use this to inform the narrative.)`,
            ...lines,
            `[ End of the thread ]`
        ].join("\n"));
    }
    for (const _eb of await getActiveExternalContextBlocks(threadBlocks.join("\n\n"))) threadBlocks.push(_eb);

    if (threadBlocks.length === 0) return;

    const finalInjectionText = threadBlocks.join("\n\n");

    return {
        temporaryLorebookEntries: [{
            name: "📱 Phone History (Omniscient)",
            content: finalInjectionText,
            appearWithPermanent: true,
            active: true
        }]
    };
};

// 9.1.11: Settings › Memory and model › Phone time in the story. The story gets
// the phone-clock time, and the date when the date is on. It needs the phone
// clock: with the clock off, the phone shows the real time, which is not story time.
// It goes in also with the phone history off (Story Context Injection: MANUAL).
async function storyTimeLorebookEntry(): Promise<any> {
    const prefs = await getPrefs();
    if (prefs.storyContextTime !== true) return null;
    const vc = (await getChatState()).virtualClock;
    if (!vc || !vc.enabled) return null;
    const date = prefs.enableDate === true ? `, ${getMonthName(prefs.currentMonth ?? 5)} ${prefs.currentDay ?? 9}` : "";
    return { name: "🕒 Phone Time", content: `[ Current time: ${formatClockTime(vc)}${date} ]`, appearWithPermanent: true, active: true };
}

// Phone history, plus the story arc (and a waiting note from Plix) when the
// story arc steers the story text. The arc goes in even with phone history off.
const onBeforeContextBuildHook: OnBeforeContextBuild = async (params) => {
    const base: any = await _phoneHistoryContextBuild(params);
    let alwaysEntry: any = null;
    try {
        if ((await getPrefs()).autoStoryInjection === false) {
            const alwaysBlocks = await getActiveExternalContextBlocks("", true);
            if (alwaysBlocks.length > 0) {
                alwaysEntry = { name: "📱 World State", content: alwaysBlocks.join("\n\n"), appearWithPermanent: true, active: true };
            }
        }
    } catch (e) { alwaysEntry = null; }
    let timeEntry: any = null;
    try { timeEntry = await storyTimeLorebookEntry(); } catch (e) { timeEntry = null; }
    let thawEntry: any = null;
    try {
        const thawBlock = await getPendingThawContextBlock();
        if (thawBlock) thawEntry = { name: "⚡ Sudden Changes", content: thawBlock, appearWithPermanent: true, active: true };
    } catch (e) { thawEntry = null; }
    let arcEntry: any = null;
    try {
        arcEntry = await storyArcLorebookEntry();
        if (arcEntry) {
            // 9.1.11: used up when the story text arrives (off-screen-activity.ts), not here.
            const pn = await peekStoryPlixNote();
            if (pn) arcEntry.content += `\n[ The author's note for what comes next: ${pn} Follow it. Never mention this note. ]`;
        }
    } catch (e) { arcEntry = null; }
    if (!arcEntry && !timeEntry && !alwaysEntry && !thawEntry) return base;
    const entries = [...((base && base.temporaryLorebookEntries) || []), ...(alwaysEntry ? [alwaysEntry] : []), ...(thawEntry ? [thawEntry] : []), ...(timeEntry ? [timeEntry] : []), ...(arcEntry ? [arcEntry] : [])];
    return { ...(base || {}), temporaryLorebookEntries: entries };
};
