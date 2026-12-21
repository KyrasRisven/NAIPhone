// ── Messenger: generation context ───────────────────────────────────────────
// Shared context builder used by Context Preview (buildDebugContext) and
// generateChatReply. Call AFTER any user messages are already saved to storage.
// Returns null when the contact is not found.
const CONTEXT_HISTORY_SCAN_MAX = 400;

// 8.51.0: prompt caching. NovelAI only charges a script's input allowance for
// tokens that differ from the START of an earlier prompt. The chat prompt used
// to change near the top on every reply (the story excerpt was re-cut to a new
// size each time, and the phone clock sat in the middle), so every reply cost
// the whole prompt. These keep the top of the prompt the same between replies.
const _stickyStoryBudget = new Map<string, number>();
function stickyStoryBudget(key: string, target: number): number {
    // 9.1.7: the step was always 2048, so any story budget under 2048 tokens was
    // rounded down to 0 and the chat got no story text at all. That is the usual
    // case on the 8k context, and more often since 9.1.6, when chats started
    // pulling in more lorebook entries (which leaves less room for the story).
    // Small budgets now use a 256-token step.
    const t = Math.max(0, Math.floor(target));
    const STEP = t >= 4096 ? 2048 : 256;
    const prev = _stickyStoryBudget.get(key);
    // Keep the same cut while it still fits and is not far below what is available.
    if (prev !== undefined && prev <= t && t - prev < STEP * 2) return prev;
    const next = Math.max(0, Math.floor(t / STEP) * STEP);
    _stickyStoryBudget.set(key, next);
    return next;
}
// The transcript keeps the same first message between replies; when it no
// longer fits, it drops a chunk of the oldest at once (not one per reply).
const _transcriptAnchor = new Map<string, string>();
const _groupReplyAsTailRef = { v: "" };

interface ChatGenerationContext {
    messages: {role: "system" | "user" | "assistant"; content?: string}[];
    maxOutputTokens: number;
    enableCoT: boolean;
    forceCotPrefill: boolean;
    useFrozenThought: boolean;
    frozenThought?: string;
    chatParams: any;
    threadId: string;
    groupMembersInfo: {id: string; name: string; keys: string[]}[];
    currentPersonaName: string;
    contactName: string;
    replyAsPersona: boolean;
    inPerson: boolean;                // 9.1.12: they speak face to face (in person or the Location Chat)
    call: CallState | null;           // 9.1.12: this reply is spoken on a voice call (messenger/calls.ts)
    sameSpot: boolean;                // 9.1.12: they can see each other: in person, or the location app has both in one place
    images: boolean;                  // 9.1.12: this reply can hold an image prompt
    photoStep: boolean;               // 9.1.12: a photo comes as a PHOTO line, and a second call writes its tags
    lockedGroupSpeakerId: string | null; // 9.1.12: chosen group NPC speaker (no 【Name】 header needed, CoT prefill on)
}

type ChatContextBuildOptions = {
    excludedScrollrPostId?: string;
    appendTranscriptEntry?: string;
    reactionOnLikedPost?: boolean;
    replyAsPersona?: boolean;
    /** Screen-triggered background messenger activity: use BASE_CONTEXT_BUDGET, no typing UI. */
    backgroundActivity?: boolean;
    /** 9.1.11: redo. The model does not see this message, and the new reply takes its place.
     *  It stays stored until the new reply is saved, so a failed redo loses nothing. */
    replaceMsgId?: string;
    /** 9.1.11: swipe. The model sees the chat up to this message. The result comes back in
     *  `text` and `thought`, and the chat itself is not changed. */
    altReply?: { msgId: string; senderId?: string; text?: string; thought?: string };
};

// 9.1.11: the messages that the model sees for a redo or a swipe.
function replyHistoryView(msgs: ChatMessage[], options?: ChatContextBuildOptions): ChatMessage[] {
    const list = msgs || [];
    const altId = options?.altReply?.msgId, redoId = options?.replaceMsgId;
    if (altId) {
        const i = list.findIndex(m => m.id === altId);
        return i === -1 ? list : list.slice(0, i);
    }
    return redoId ? list.filter(m => !isPartOfReply(m, redoId)) : list;
}
// 9.1.12: is the end of the story newer than this chat? Only until a character answers in the chat
// after the story text changed. A chat can go on for days while the story text stays the same, and
// the repeated end of the story then pulled each reply back to that old scene.
// Saved for each chat (app cache, story_seen): the hash of the end of the story, and the time of the
// last message when that text was first seen. With no record yet, a chat with replies counts as newer.
// view = the messages that the model sees. all = the same, or the whole chat for a swipe.
async function storyIsNewerThanChat(threadId: string, tail: string, view: ChatMessage[], all: ChatMessage[], personaId: string): Promise<boolean> {
    const h = npdHash(tail);
    const c = await getAppCache() as any;
    const seen = (c.story_seen || {})[threadId];
    let at = Number(seen?.at) || 0;
    if (seen?.h !== h) {
        at = seen ? all.reduce((t, m) => Math.max(t, Number(m.timestamp) || 0), 0) : 0;
        c.story_seen = { ...(c.story_seen || {}), [threadId]: { h, at } };
        await saveAppCache(c);
    }
    return !view.some(m => (Number(m.timestamp) || 0) > at && (m.senderId === SYSTEM_ID ? !!m.replyBy : m.senderId !== personaId));
}
// The message itself, or narration that came with it.
function isPartOfReply(m: ChatMessage, replyMsgId: string): boolean {
    return m.id === replyMsgId || (!!m.replyId && m.replyId === replyMsgId);
}
// 9.1.11: what Redo writes again: the last message when a character wrote it, or the
// reply that the last narration came with. null when the last line is something else.
function redoTargetOf(thread: ChatMessage[], personaId: string): { msgId: string; senderId: string } | null {
    const last = (thread || [])[(thread || []).length - 1];
    if (!last) return null;
    const msgId = last.replyId || (last.senderId !== SYSTEM_ID ? last.id : "");
    const main = msgId ? thread.find(m => m.id === msgId) : undefined;
    const senderId = main && main.senderId !== SYSTEM_ID ? main.senderId : String(last.replyBy || "");
    return msgId && senderId && senderId !== personaId ? { msgId, senderId } : null;
}

// 9.1.6: "in person" on the scene card only reached the last instruction, while the rest of the
// prompt still said "text-messaging style", "SMS length", "Private SMS Thread" and "not aware of
// the location". Replies read like texts. Now an in-person scene overrides those parts.
// 9.1.6: the card syncs from the location app first, so the place lines can see it. With
// local context the chat sets its own scene: no sync, and only a card set by hand to "in person" counts.
// 9.1.6: the location chat is always in person (everyone in it is at the player's place).
// 9.1.12: this runs before the chat is read, because a sync that puts the two together ends a voice call.
async function sceneForReply(contactId: string): Promise<{ card: SceneCard | null; inPerson: boolean }> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    let card: SceneCard | null = null;
    let inPerson = contactId === LOCATION_CHAT_ID;
    if (contact && !contact.isGroup && roleplayOn(contact) && !isEavesdropThread(contact)) {
        try {
            const threadId = getThreadId(state.currentPersonaId, contactId, false);
            card = getContactLocalContext(contact)
                ? await getSceneCard(threadId)
                : await syncSceneCardFromLocation(threadId, contactId, state.currentPersonaId);
            inPerson = sceneCardIsInPerson(contact, card);
        } catch {}
    }
    return { card, inPerson };
}

async function buildChatGenerationContext(contactId: string, forceDisableCoT: boolean = false, forceDisableImagePrompt: boolean = false, forceRequireImagePrompt: boolean = false, options?: ChatContextBuildOptions): Promise<ChatGenerationContext | null> {
    const { card: _scCard, inPerson: _sceneInPerson } = await sceneForReply(contactId);
    // 9.1.11: a copy without deleted contacts. Do not save it.
    const state = await withoutDeletedContacts(await getChatState(), contactId);
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return null;

    const currentPersonaId = state.currentPersonaId;
    const threadId = getThreadId(currentPersonaId, contactId, !!contact.isGroup);
    // After a time skip the model sees the recap, not the messages before it.
    // If the divider message has been deleted, the skip no longer applies.
    const _fullHistory = state.threads[threadId] || [];
    const _skipCut = await getChatTimeSkip(contactId, threadId);
    if (_skipCut && !_fullHistory.some(m => m.id === _skipCut.msgId)) { try { await setChatTimeSkip(contactId, threadId, null); } catch {} }
    const _viewHistory = replyHistoryView(_fullHistory, options);
    state.threads[threadId] = _viewHistory;
    const _skipCutIdx = _skipCut ? _viewHistory.findIndex(m => m.id === _skipCut.msgId) : -1;
    const history = _skipCutIdx >= 0 ? _viewHistory.slice(_skipCutIdx) : _viewHistory;
    // 9.1.12: a Redo or a Swipe of a spoken line is spoken too, also when the two are together by now.
    const _isRewrite = !!(options?.altReply || options?.replaceMsgId);
    const _call = !contact.isGroup && (_isRewrite || !_sceneInPerson) ? readCall(_viewHistory, contactId) : null;
    const _inPerson = _sceneInPerson && !_call;
    const localCtx = getContactLocalContext(contact);

    const personaInstructionTemplate = await getLlmInstructionText("online_persona_prompt");
    const messengerContextLine = await getLlmInstructionText("messenger_context");
    const messengerConstraintLine = await getLlmInstructionText("messenger_sms_constraint");
    // casualEmoji: show "expressive emojis/kaomojis" hint only in personal Auto-mode; strip for group chats
    // 8.53.0: never suggest emojis to someone whose rules (or lorebook) forbid them.
    // 9.1.12: the whole prompt follows that rule now. "Use emoticons rarely" stayed in it, next to "No emojis. Ever."
    const _writer = contact.isGroup || options?.replyAsPersona !== true ? contact
        : (state.contacts.find(c => c.lorebookId === currentPersonaId) || contact);
    const _emojiFreq = await emojiFrequencyFor(_writer);
    const _casualEmoji = !contact.isGroup && (_writer.emojiType ?? null) === null && _emojiFreq !== 0 ? ", expressive emojis/kaomojis" : "";
    // 9.1.10: the Location Chat is speech out loud. Its prompt loses the sentences about emoticons
    // (the placeholder goes first, so its sentence is not lost with it), and the *sighs* line:
    // actions there go in their own bubble.
    const _isLocChat = contactId === LOCATION_CHAT_ID;
    const _noEmojiForPersona = _emojiFreq === 0;
    // 9.1.12: on a call and in person, the texting instructions are replaced, not overridden by a later block.
    const _spokenKey = _call ? "messenger_call" : _inPerson ? "messenger_in_person" : "";
    const personaInstructionFull = _spokenKey ? [
        await getLlmInstructionText(`${_spokenKey}_context`),
        await getLlmInstructionText(`${_spokenKey}_persona`),
        await getLlmInstructionText(`${_spokenKey}_constraint`)
    ].map(x => String(x || "").trim()).filter(Boolean).join("\n") : buildMessagingPersonaInstruction(
        _noEmojiForPersona
            ? dropEmojiSentences(String(personaInstructionTemplate || "").replace(/\{, expressive emojis\/kaomojis\}/g, ""))
            : (personaInstructionTemplate || ""),
        messengerContextLine,
        messengerConstraintLine,
        _writer.emojiType ?? null,
        _emojiFreq,
        _writer.replyVerbosity,
        asteriskActions(_writer, options?.replyAsPersona === true),
        _casualEmoji
    );
    // 9.1.12: the texting style at the end of the prompt says how they type, so the typing examples here
    // ("Professional: use standard punctuation") only went against it. A group keeps them: its members differ.
    // A word limit (messenger_private_mode, messenger_in_person_mode) takes the place of the general length line.
    const _dmPersona = !contact.isGroup && !_call;
    const _limitSet = _dmPersona && (_writer.replyVerbosity || 0) > 0;
    const _lengthLine = String(_inPerson ? await getLlmInstructionText("messenger_in_person_constraint") : messengerConstraintLine || "").trim();
    let personaInstruction = personaInstructionFull;
    if (_dmPersona && !_inPerson) personaInstruction = personaInstruction.replace(/Translate their personality into a realistic text-messaging style based on [^\n]*e\.g\.:(?:\n\* [^\n]*)+/, "Show their personality in what they text.");
    // The default context line ("Context: Smartphone Messaging App.") says what the next block says again.
    const _ctxDefault = String(LLM_INSTRUCTION_DEFAULTS.messenger_context?.default || "").trim();
    if (!_spokenKey && _ctxDefault && personaInstruction.startsWith(_ctxDefault + "\n")) personaInstruction = personaInstruction.slice(_ctxDefault.length).trim();
    if (_limitSet && _lengthLine && personaInstruction.endsWith(_lengthLine)) personaInstruction = personaInstruction.slice(0, -_lengthLine.length).trim();
    const genPrefs = await getPrefs();
    const appCache = await getAppCache();
    const enableCoT = forceDisableCoT ? false : (genPrefs.enableCoT || false);
    const enableChatImages = genPrefs.enableChatImages !== false;
    const forceImgReq = (appCache.chat_sim_force_image || {})[contactId] === true;
    const _mustIncludeImage = forceImgReq || forceRequireImagePrompt === true;
    // enableChatImages === false is the hard "no images" block: it wins over force.
    // 9.1.12: no photo on a call. "The next reply will include a photo" waits for the first text after it.
    const allowImagePromptInReply = !enableChatImages || _call ? false : (forceRequireImagePrompt ? true : (forceDisableImagePrompt ? false : (forceImgReq || enableChatImages)));
    // 9.1.12: in person there is no photo to send, so the reply format does not offer one either (Location Chat).
    const _emitImagesNow = allowImagePromptInReply && !(_inPerson && !_mustIncludeImage);
    // 9.1.12: a short note takes the place of the image rules, and a second call writes the tags (chat-photo-two-step.ts).
    const _photoStep = _emitImagesNow && (await getConfigValue("chat_photo_two_step")) === true;
    const imageGenInstructionRaw = await getLlmInstructionText("image_gen_prompt");
    let imageGenInstruction = "";
    if (allowImagePromptInReply) {
        imageGenInstruction = (imageGenInstructionRaw || "").replace(/\n{3,}/g, "\n\n").trim();
    }
    const _cachedThought = ((state.threadThoughts || {})[threadId]?.thought || "").trim();
    const _isThoughtFrozen = !contact.isGroup && !!((appCache.chat_sim_thought_frozen || {})[threadId]);
    const useFrozenThought = _isThoughtFrozen && !!_cachedThought;
    const replyAsPersona = options?.replyAsPersona === true;
    const effectiveEnableCoT = enableCoT && !useFrozenThought;
    let thoughtWordLimit = typeof genPrefs.thoughtWordsLimit === "number" ? genPrefs.thoughtWordsLimit : 32;
    thoughtWordLimit = Math.max(12, Math.min(96, Math.round(thoughtWordLimit / 4) * 4));
    const cotPromptBase = effectiveEnableCoT
        ? await getLlmInstructionText("cot_prompt", undefined, { THOUGHT_WORD_LIMIT: String(thoughtWordLimit) })
        : "";
    let cotPrompt = cotPromptBase as string;
    let forceCotPrefill = false;
    if (effectiveEnableCoT && cotPromptBase) {
        if (contact.isGroup) cotPrompt = cotPrompt.replace(/[Cc]haracter/g, (m: string) => m[0] === 'C' ? 'Chosen character' : 'chosen character');
        // Group chats require strict format: 【Character】 then ⟅THOUGHT⟆ then Message.
        // Prefill can force THOUGHT to appear before the name, so disable it for groups.
        forceCotPrefill = !contact.isGroup;
    }
    const includeAlwaysOn = await getConfigValue("include_always_on") !== false;
    const showTimeInContext = await shouldDisplayTimeInContext();

    const timeContext = buildPhoneEnvironmentContext(state.virtualClock, genPrefs);

    let maxOutputTokens = CHAT_REPLY_BASE_MAX_TOKENS;
    if (effectiveEnableCoT && cotPromptBase) {
        maxOutputTokens += cotOutputTokenExtraFromThoughtWordLimit(thoughtWordLimit);
    }
    if (allowImagePromptInReply && _mustIncludeImage) {
        maxOutputTokens += _photoStep ? 60 : 220;
    }

    const genParams = await getEffectiveGenParams();
    // Xialong does not end its own turn: it writes until the budget runs out,
    // so the budget IS its reply length. 200 tokens is a paragraph of texting.
    // A smaller ceiling means less to cut away, and less temptation to fill.
    if (isXialongModelCode(String(genParams.model || ""))) {
        maxOutputTokens = XIALONG_REPLY_BASE_TOKENS
            + ((effectiveEnableCoT && cotPromptBase) ? cotOutputTokenExtraFromThoughtWordLimit(thoughtWordLimit) : 0)
            + (allowImagePromptInReply ? (_photoStep ? 60 : _mustIncludeImage ? 220 : 120) : 0);
    }
    const contextMode: ContextMode = contact.isGroup ? 'group' : 'dm';
    const totalContextBudget = await resolveContextTokenBudget(options?.backgroundActivity === true);
    const reservedOverhead = CONTEXT_OVERHEAD_RESERVE;

    let globalContext = "";
    try {
        const storyMemory = await api.v1.memory.get();
        const storyAuthorsNote = await api.v1.an.get();
        if (storyMemory) globalContext += `\n--- Global Memory ---\n${storyMemory}\n`;
        if (storyAuthorsNote) globalContext += `\n--- Author's Note ---\n${storyAuthorsNote}\n`;
    } catch(e) {}

    let loreText = globalContext;
    let chatModeInstruction = "";
    let groupChatReplyInstruction = "";
    let lockedGroupSpeakerId: string | null = null;
    let lockedGroupSpeakerName = "";
    let relatedChatsBlock = "";
    const _relatedChats: { head: string; lines: string[] }[] = [];   // 9.1.11: the same text, one item for each group
    let groupMembersInfo: {id: string, name: string, keys: string[]}[] = [];
    const addedLorebookIds = new Set<string>();
    const allEntries = await loreEntriesForContext();
    // 9.1.6: the chat's own characters. The lore trim keeps these blocks first.
    const _firstLoreHeaders: string[] = [];
    const _takenLoreIds = new Set<string>(state.contacts.map(c => c.lorebookId).filter(Boolean));
    const _contactNameFor = (id: string) => state.contacts.find(c => c.lorebookId === id)?.displayName || "";

    if (includeAlwaysOn) {
        for (const e of allEntries) {
            const anyE = e as any;
            const isAlwaysOn = anyE.alwaysOn === true || anyE.forceActivation === true || anyE.insertionSettings?.alwaysOn === true;
            if (anyE.enabled !== false && isAlwaysOn) {
                loreText += `\n--- Context: ${e.displayName || 'General'} ---\n${e.text}\n`;
                addedLorebookIds.add(e.id);
            }
        }
    }

    const currentPersonaName = await resolveContextName(currentPersonaId);
    const contactName = await resolveContextName(contactId);
    const explicitLorebookAwareness = normalizeAwarenessIds(contact.lorebookAwareness);
    const explicitChatAwareness = normalizeChatsAwarenessToThreadIds(
        normalizeAwarenessIds(contact.chatsAwareness),
        state,
        currentPersonaId
    );

    // Explicit awareness lorebook entries are always added to context (subject to validity checks).
    for (const awareLoreId of explicitLorebookAwareness) {
        if (!awareLoreId || awareLoreId === contact.lorebookId) continue;
        if (contact.isGroup && (contact.memberIds || []).includes(awareLoreId)) continue;
        if (addedLorebookIds.has(awareLoreId)) continue;
        const awareEntry = allEntries.find(e => e.id === awareLoreId);
        if (!awareEntry) continue;
        // 9.1.6: a chosen entry goes in even when it is disabled, or Always On with
        // "Include 'Always On' Lore" off. The player picked it for this contact.
        if (!(awareEntry.text || "").trim()) continue;
        loreText += `\n--- Context: ${awareEntry.displayName || 'General'} ---\n${awareEntry.text}\n`;
        addedLorebookIds.add(awareLoreId);
    }

    // Stop sequences have to match the transcript as it is actually written.
    //
    // With the virtual clock on, history reads "Mike (09:05): won't be." — and
    // the old stops were only "\nMike:" and "\n**Mike**:". Nothing ever matched,
    // so a model that does not end its own turn (Xialong) kept continuing the
    // transcript: your reply, then hers, then yours, indefinitely. That is the
    // endless-pattern bug, and the "Mike (09:05):" bubbles are it writing your
    // lines. "\nMike (" covers every timestamp; "\n[Mike" covers Xialong's
    // bracketed speaker headers.
    const _stopFor = (nm: string): string[] => [
        `\n${nm}:`, `\n${nm} :`, `\n${nm} (`,
        `\n**${nm}**:`, `\n**${nm}** :`, `\n**${nm}** (`,
        `\n[${nm}`, `\n\u3010${nm}`
    ];
    const chatParams: any = {
        ...genParams,
        max_tokens: maxOutputTokens,
        stop: [
            ...(replyAsPersona && contact.isGroup
                ? []
                : (replyAsPersona && !contact.isGroup ? _stopFor(contactName) : _stopFor(currentPersonaName))),
            `\nSystem:`,
            `\n[System]`
        ]
    };

    if (contact.isGroup && contact.memberIds) {
        for (const memberId of contact.memberIds) {
            if (memberId === PROTAGONIST_ID) {
                groupMembersInfo.push({ id: memberId, name: await resolveContextName(memberId), keys: [] });
                continue;
            }
            const entry = findLoreEntryForContact(allEntries, memberId, _contactNameFor(memberId), _takenLoreIds);
            if (entry) {
                if (!addedLorebookIds.has(memberId)) {
                    loreText += `\n--- Character: ${entry.displayName} ---\n${entry.text}\n`;
                    _firstLoreHeaders.push(`Character: ${entry.displayName}`);
                    addedLorebookIds.add(memberId);
                    addedLorebookIds.add(entry.id);
                }
                const cleanKeys = (entry.keys || []).map(k => k.replace(/^\/|\/$/g, ''));
                groupMembersInfo.push({ id: memberId, name: await resolveContextName(memberId), keys: cleanKeys });
            } else if (state.contacts.some(c => c.lorebookId === memberId)) {
                // 9.1.11: a member with no lorebook entry is in the group too.
                groupMembersInfo.push({ id: memberId, name: await resolveContextName(memberId), keys: [] });
            }
        }
        // 9.1.11: two members with the same short name ("Anna") get their full names here.
        const _short = groupMembersInfo.map(m => m.name.toLowerCase());
        groupMembersInfo.forEach((m, i) => {
            if (_short.indexOf(m.name.toLowerCase()) === _short.lastIndexOf(m.name.toLowerCase())) return;
            m.name = _contactNameFor(m.id).trim() || m.name;
        });
        const _effectiveOnlineState = await getEffectiveOnlineState(contact);
        const _groupOfflineStates = _effectiveOnlineState.memberOffline;
        const _offlineIds = new Set(
            groupMembersInfo
                .filter(m => m.id !== currentPersonaId)
            .filter(m => _groupOfflineStates[m.id] === true)
                .map(m => m.id)
        );
        const _availableMembers = groupMembersInfo.filter(m =>
            m.id !== currentPersonaId &&
            !_offlineIds.has(m.id) &&
            (_forcedGenSenderId === null || m.id === _forcedGenSenderId)
        );
        const _groupReplyLanguage = (contact.replyLanguage || "").trim();
        const _overridePreferableLanguage = getContactOverridePreferableLanguage(contact);
        const _memberStyles: string[] = [];
        for (const _gm of _availableMembers) {
            const _gmContact = state.contacts.find(c => c.lorebookId === _gm.id);
            const _gmName = _gm.name;
            // 9.1.10: in the Location Chat nobody speaks in emoticons, and actions go in their own
            // bubble, not in *asterisks*. Frequency 0 gives "Do NOT use any emoticons."
            const _gmStyle = _isLocChat
                ? buildPersonaStyleLine(null, 0, false)
                : buildPersonaStyleLine(
                    _gmContact?.emojiType ?? null,
                    await emojiFrequencyFor(_gmContact),
                    asteriskActions(_gmContact)
                );
            const _gmVerbosity = buildPersonaVerbosityLine(_gmContact?.replyVerbosity);
            const _gmLang = (_gmContact?.replyLanguage || "").trim();
            const _gmLangSuffix = (!_overridePreferableLanguage && _gmLang) ? ` Use following language: ${_gmLang}.` : "";
            const _gmStyleParts = [_gmStyle, _gmVerbosity].filter(Boolean).join(" ");
            if (_gmStyleParts || _gmLangSuffix) {
                const _styleLead = (_forcedGenSenderId !== null || _availableMembers.length === 1) && !replyAsPersona
                    ? `${_gmName}'s style: `
                    : `If you choose to answer as ${_gmName}: `;
                _memberStyles.push(`${_styleLead}${_gmStyleParts}${_gmLangSuffix}`);
            }
        }
        const _memberStyleBlock = _memberStyles.length > 0
            ? "\n" + _memberStyles.join("\n")
            : "";

        const _membersLine = groupMembersInfo
            .map(m => m.id === currentPersonaId ? `${m.name} (user)` : m.name)
            .join(', ');
        const _offlineNames = [..._offlineIds]
            .map(id => groupMembersInfo.find(m => m.id === id)?.name)
            .filter((n): n is string => !!n);
        const _forbiddenRoles = replyAsPersona
            ? [..._offlineNames]
            : [`${currentPersonaName} (user)`, ..._offlineNames];
        const _forcedMemberName = _forcedGenSenderId
            ? (groupMembersInfo.find(m => m.id === _forcedGenSenderId)?.name || "")
            : "";
        let _constraintLine = "";
        _groupReplyAsTailRef.v = "";
        if (replyAsPersona) {
            _constraintLine = "";
        } else if ((_forcedGenSenderId && _forcedMemberName) || _availableMembers.length === 1) {
            const _target = _forcedMemberName || _availableMembers[0]?.name || "";
            if (_target) _constraintLine = `You must reply as ${_target}.`;
            lockedGroupSpeakerId = (_forcedGenSenderId && _forcedMemberName) ? _forcedGenSenderId : (_availableMembers[0]?.id || null);
            lockedGroupSpeakerName = _target;
        } else if (_availableMembers.length >= 2) {
            _constraintLine = `You must choose just ONE of the following characters: ${_availableMembers.map(m => m.name).join(', ')}.`;
        }
        // 9.1.12: locked-speaker group turns need no 【Name】 header, so CoT prefill works cleanly.
        forceCotPrefill = !!(effectiveEnableCoT && cotPromptBase) && !replyAsPersona && !!lockedGroupSpeakerId;

        _groupReplyAsTailRef.v = _constraintLine;
        const _groupLangOverrideLine = (_overridePreferableLanguage && _groupReplyLanguage)
            ? `\nMembers write in ${_groupReplyLanguage}, with its grammar, accent and cultural flavor.\n`
            : "";
        let _groupModeTemplate = _isLocChat
            ? dropEmojiSentences(await getLlmInstructionText("messenger_group_mode"))
            : await getLlmInstructionText("messenger_group_mode");
        if (replyAsPersona) {
            _groupModeTemplate = _groupModeTemplate.replace(/\nFormat your reply[^\n]*\n?/i, "\n");
        }
        chatModeInstruction = applyLlmInstructionVars(_groupModeTemplate, {
            GROUP_NAME: contact.displayName || "",
            MEMBERS_LIST: _membersLine,
            // 8.51.0: who may reply changes every turn, so it is said at the end
            // of the prompt (see _groupReplyAsTail), keeping this block cached.
            REPLY_AS: "",
            S: _forbiddenRoles.length <= 1 ? "" : "s",
            FORBIDDEN_NAMES: _forbiddenRoles.length ? _forbiddenRoles.join(", ") : "none",
            MEMBER_STYLE_RULES: _memberStyleBlock,
            LANGUAGE_OVERRIDE: _groupLangOverrideLine
        });
        
        // Group instruction for generation reply
        const _groupAvailableNames = _availableMembers.map(m => m.name).join(', ');
        const _groupChoiceInstruction = _availableMembers.length === 0
            ? "No group member is currently available to reply."
            : ((_forcedGenSenderId !== null || _availableMembers.length === 1)
                ? `You must reply as ${_forcedMemberName || _availableMembers[0]?.name || ""}.`
                : `Choose a character from these available members: ${_groupAvailableNames}.`);
        const _forbidCurrentPersonaLine = (!replyAsPersona && groupMembersInfo.some(m => m.id === currentPersonaId))
            ? ` Do not reply as ${currentPersonaName}.`
            : "";
        const _groupImageClause = !_emitImagesNow
            ? ""
            : _photoStep
                ? (_mustIncludeImage ? " It must end with a PHOTO or OLD PHOTO line." : " It may end with a PHOTO or OLD PHOTO line if the character's last message mentions a photo or the context implies one.")
                : (_mustIncludeImage
                    ? " It must include an image prompt."
                    : " It may contain an image prompt if mentioned in the character's last message or implied by context.");
        const _groupImageFormat = !_emitImagesNow
            ? ""
            : _photoStep
                ? (_mustIncludeImage ? "\nPHOTO: what the photo shows (or OLD PHOTO: for an older one)" : "\nPHOTO: optional, what the photo shows (or OLD PHOTO: for an older one)")
                : (_mustIncludeImage ? "\n⦗image prompt⦘" : "\n⦗optional image prompt⦘");
        const _groupCotMiddle = effectiveEnableCoT ? "their thought block followed by " : "";
        const _groupCotFormat = effectiveEnableCoT ? "\n⟅THOUGHT: ...⟆\n" : " ";
        if (lockedGroupSpeakerId && !replyAsPersona) {
            const _lockedTpl = _isLocChat
                ? dropEmojiSentences(await getLlmInstructionText("messenger_group_reply_locked"))
                : await getLlmInstructionText("messenger_group_reply_locked");
            groupChatReplyInstruction = applyLlmInstructionVars(_lockedTpl, {
                SPEAKER: lockedGroupSpeakerName,
                GROUP_NAME: contact.displayName || contactName,
                IMAGE_CLAUSE: _groupImageClause
            });
        } else {
            const _groupReplyTemplate = _isLocChat
                ? dropEmojiSentences(await getLlmInstructionText("messenger_group_reply"))
                : await getLlmInstructionText("messenger_group_reply");
            groupChatReplyInstruction = applyLlmInstructionVars(_groupReplyTemplate, {
                REPLY_AS: _groupChoiceInstruction,
                EXCLUDE_PERSONA: _forbidCurrentPersonaLine,
                COT_BEFORE_MESSAGE: _groupCotMiddle,
                IMAGE_CLAUSE: _groupImageClause,
                THOUGHT_LINE: _groupCotFormat,
                IMAGE_PROMPT_LINE: _groupImageFormat
            });
        }
    } else {
        if (contactId !== PROTAGONIST_ID) {
            const entry = findLoreEntryForContact(allEntries, contactId, contact.displayName, _takenLoreIds);
            if (entry && !addedLorebookIds.has(contactId)) {
                loreText += `\n--- Character: ${entry.displayName} ---\n${entry.text}\n`;
                _firstLoreHeaders.push(`Character: ${entry.displayName}`);
                addedLorebookIds.add(contactId);
                addedLorebookIds.add(entry.id);
            }
        }
        // 8.71.0: your own linked lorebook entry. In a one-to-one chat you are
        // "you", never named, so it was never activated and the character knew
        // nothing about who they were talking to.
        if (currentPersonaId !== PROTAGONIST_ID && !addedLorebookIds.has(currentPersonaId)) {
            const _pe = findLoreEntryForContact(allEntries, currentPersonaId, _contactNameFor(currentPersonaId), _takenLoreIds);
            if (_pe && (_pe.text || "").trim() && (_pe as any).enabled !== false) {
                loreText += `\n--- Character (user): ${_pe.displayName} ---\n${_pe.text}\n`;
                _firstLoreHeaders.push(`Character (user): ${_pe.displayName}`);
                addedLorebookIds.add(currentPersonaId);
                addedLorebookIds.add(_pe.id);
            }
        }
        chatParams.stop.push(`\n${currentPersonaName}:`, `\n${currentPersonaName} :`);

        // 9.1.6: not the location chat. It is talk in person at the player's place, not a group text
        // the contact reads later, and it showed in their private chat as a "Group SMS Thread".
        const _dmGroups = state.contacts.filter(c =>
            c.isGroup &&
            c.lorebookId !== LOCATION_CHAT_ID &&
            c.contextVisible !== false &&
            c.memberIds &&
            c.memberIds.includes(contactId)
        );
        for (const _grp of _dmGroups) {
            for (const _mid of (_grp.memberIds || [])) {
                if (_mid === PROTAGONIST_ID || _mid === contactId || addedLorebookIds.has(_mid)) continue;
                const _mEntry = allEntries.find(e => e.id === _mid);
                if (_mEntry && (_mEntry.text || "").trim()) {
                    loreText += `\n--- Character: ${_mEntry.displayName} ---\n${_mEntry.text}\n`;
                    addedLorebookIds.add(_mid);
                }
            }
            const _grpThreadId = getThreadId(currentPersonaId, _grp.lorebookId, true);
            const _grpMsgs = state.threads[_grpThreadId] || [];
            if (_grpMsgs.length === 0) continue;
            const _memberNames = await Promise.all((_grp.memberIds || []).map(async id => {
                const _n = await resolveContextName(id);
                return id === currentPersonaId ? `${_n} (user)` : _n;
            }));
            const _related = { head: `\n[ Group SMS Thread: ${_grp.displayName} ]\nMembers: ${_memberNames.join(', ')}`, lines: [] as string[] };
            _relatedChats.push(_related);
            // 9.1.11: one name lookup for each sender. It was one for each message, and
            // each lookup copies all phone data, so a long group took many seconds.
            const _gNames = new Map<string, string>();
            for (const _gm of _grpMsgs) {
                if (_gm.senderId !== SYSTEM_ID && !_gm.senderNameFallback && !_gNames.has(_gm.senderId))
                    _gNames.set(_gm.senderId, await resolveContextName(_gm.senderId));
                if (_gm.senderId === SYSTEM_ID) {
                    _related.lines.push(callContextLine(_gm) || _gm.text);
                } else {
                    const _gSpk = _gm.senderNameFallback ? cleanNameForContext(_gm.senderNameFallback) || _gm.senderNameFallback : _gNames.get(_gm.senderId);
                    const _gTime = (showTimeInContext && state.virtualClock.enabled && _gm.displayTime) ? ` (${_gm.displayTime})` : "";
                    _related.lines.push(`${_gSpk}${_gTime}: ${_gm.text}`);
                }
            }
            relatedChatsBlock += `${_related.head}\n${_related.lines.join("\n")}\n`;
        }
        
        const _privateStyleContact = _writer;
        const _privateStyleLine = buildPersonaStyleLine(
            _privateStyleContact.emojiType ?? null,
            _emojiFreq,
            asteriskActions(_privateStyleContact, replyAsPersona)
        );
        const _privateReplyAs = replyAsPersona
            ? `You must reply as ${currentPersonaName}.\n`
            : `You must reply as ${contactName}.\n`;
        const _privateChatLanguage = (contact.replyLanguage || "").trim();
        const _privateLangOverride = _privateChatLanguage
            ? `\nWrite in ${_privateChatLanguage}, with its grammar, accent and cultural flavor.\n`
            : "";
        const _privateModeTemplate = _spokenKey ? await getLlmInstructionText(`${_spokenKey}_mode`) : _emojiFreq === 0
            ? dropEmojiSentences(await getLlmInstructionText("messenger_private_mode"))
            : await getLlmInstructionText("messenger_private_mode");
        chatModeInstruction = applyLlmInstructionVars(_privateModeTemplate, {
            CONTACT_NAME: contactName,
            PERSONA_NAME: currentPersonaName,
            REPLY_AS: _privateReplyAs,
            SPEAKER: replyAsPersona ? currentPersonaName : contactName,
            LISTENER: replyAsPersona ? contactName : currentPersonaName,
            // 9.1.12: one rule for actions. With "Actions as blurbs" on, the narration note gives it (reply-notes.ts).
            ACTION_RULE: replyAsPersona || asteriskActions(_privateStyleContact) ? "One short action may go between asterisks, such as *sighs*. Use one at most." : "",
            PHOTO_RULE: _mustIncludeImage && allowImagePromptInReply ? "" : " no photos,",
            STYLE_LINE: _privateStyleLine ? `${_privateStyleLine} ` : "",
            VERBOSITY: formatLlmVerbosityVar(_privateStyleContact.replyVerbosity),
            LANGUAGE_OVERRIDE: _privateLangOverride
        });

        // For DM/non-group chats, groupChatReplyInstruction stays empty.
    }

    // One name lookup per sender, not per message: each lookup loads the whole
    // chat state, and a long history has thousands of messages.
    const _ctxNameMemo = new Map<string, string>();
    const _ctxName = async (id: string): Promise<string> => {
        const hit = _ctxNameMemo.get(id);
        if (hit !== undefined) return hit;
        const nm = await resolveContextName(id);
        _ctxNameMemo.set(id, nm);
        return nm;
    };
    const _transcriptLineMemo = new Map<ChatMessage, string>();
    const _txRulesMemo = new Map<string, TextRules>();
    // 9.1.12: inPerson = a line of this chat while they talk in person. A line of another chat (Add Chat) is
    // always a text, so it keeps the texting rules.
    const _buildTranscriptLine = async (msg: ChatMessage, inPerson = false): Promise<string> => {
        const _memoLine = _transcriptLineMemo.get(msg);
        if (_memoLine !== undefined) return _memoLine;
        const _line = await _buildTranscriptLineRaw(msg, inPerson);
        _transcriptLineMemo.set(msg, _line);
        return _line;
    };
    const _buildTranscriptLineRaw = async (msg: ChatMessage, inPerson: boolean): Promise<string> => {
        const spoken = inPerson || !!msg.callId;   // 9.1.12: a line of a voice call, in every chat
        if (msg.senderId === SYSTEM_ID) {
            return callContextLine(msg) || blurbContextLine(msg) || toSceneShotContextLine(getActiveMsgText(msg));
        }
        const speakerName = msg.senderNameFallback
            ? cleanNameForContext(msg.senderNameFallback) || msg.senderNameFallback
            : await _ctxName(msg.senderId);
        const senderContact = state.contacts.find(c => c.lorebookId === msg.senderId);
        const senderFullName = senderContact?.fullName || "";
        // 8.53.0: show their old messages the way their rules say, so the model
        // does not learn emojis (or capitals) back from its own earlier drift.
        let _msgText = getActiveMsgText(msg);
        if (senderContact && !spoken) {
            let _r = _txRulesMemo.get(senderContact.lorebookId);
            if (_r === undefined) {
                const _le = allEntries.find((e: any) => e && e.id === senderContact.lorebookId);
                _r = effectiveTextRules(senderContact, String(_le?.text || ""));
                _txRulesMemo.set(senderContact.lorebookId, _r);
            }
            _msgText = enforceTextRules(_msgText, _r);
        }
        // 9.1.10: in the Location Chat, old lines lose their emoji too (also yours and a stream's), so the
        // model does not copy them into speech. 9.1.12: the same in person, and the other texting rules
        // (lowercase, no full stop) no longer change old speech.
        if (spoken) _msgText = enforceTextRules(_msgText, { emoji: "never" });
        const annotated = annotateImagePrompts(_msgText, speakerName);
        const resolved = senderFullName.trim()
            ? annotated.replace(/\{CHAR\}/g, senderFullName.trim())
            : annotated.replace(/\{CHAR\},?\s*/g, '');
        const resolvedFormatted = resolved.replace(/(\S)(\uFEFF\[)/g, '$1\n$2');
        const timeInfo = formatContextTimeSuffix(showTimeInContext && state.virtualClock.enabled, msg);
        const imagePrefixed = isAttachmentPrefixedLine(resolvedFormatted, speakerName);
        return imagePrefixed
            ? `${speakerName}${timeInfo}:\n${resolvedFormatted}`
            : `${speakerName}${timeInfo}: ${resolvedFormatted}`;
    };

    // Explicit awareness chats (Add Chat): messenger thread IDs with at least one message.
    // 9.1.11: one item for each chat, so the block can be cut to a share of the context below.
    let explicitAwarenessChatsBlock = "";
    const _awareChats: { head: string; lines: string[] }[] = [];
    for (const awareThreadId of explicitChatAwareness) {
        if (awareThreadId === threadId) continue;
        const awareMessages = state.threads[awareThreadId] || [];
        if (awareMessages.length === 0) continue;

        const awareGroup = getGroupContactForThread(awareThreadId, state);
        if (awareGroup) {
            for (const memberId of (awareGroup.memberIds || [])) {
                if (!memberId || memberId === PROTAGONIST_ID || addedLorebookIds.has(memberId)) continue;
                const memberEntry = allEntries.find(e => e.id === memberId);
                if (!memberEntry || !(memberEntry.text || "").trim()) continue;
                loreText += `\n--- Character: ${memberEntry.displayName} ---\n${memberEntry.text}\n`;
                addedLorebookIds.add(memberId);
            }
        } else {
            const pair = resolveDmThreadParticipantIds(awareThreadId, state);
            if (pair) {
                for (const memberId of pair) {
                    if (!memberId || memberId === PROTAGONIST_ID || addedLorebookIds.has(memberId)) continue;
                    const memberEntry = allEntries.find(e => e.id === memberId);
                    if (!memberEntry || !(memberEntry.text || "").trim()) continue;
                    loreText += `\n--- Character: ${memberEntry.displayName} ---\n${memberEntry.text}\n`;
                    addedLorebookIds.add(memberId);
                }
            }
        }
    }

    for (const awareThreadId of explicitChatAwareness) {
        if (awareThreadId === threadId) continue;
        const awareMessages = state.threads[awareThreadId] || [];
        if (awareMessages.length === 0) continue;

        const visibleAwareMessages = awareMessages.slice(-40);
        const _aware: { head: string; lines: string[] } = { head: "", lines: [] };
        const awareGroup = getGroupContactForThread(awareThreadId, state);
        if (awareGroup) {
            const awareMembers = await Promise.all((awareGroup.memberIds || []).map(async (id) => {
                const n = await resolveContextName(id);
                return id === currentPersonaId ? `${n} (user)` : n;
            }));
            _aware.head = `\n[ Group SMS Thread: ${awareGroup.displayName} ]\nMembers: ${awareMembers.join(', ')}`;
        } else {
            const pair = resolveDmThreadParticipantIds(awareThreadId, state);
            if (pair) {
                const nameA = await resolveContextName(pair[0]);
                const nameB = await resolveContextName(pair[1]);
                _aware.head = `\n[ Private SMS Thread: ${nameA} & ${nameB} ]`;
            }
        }

        const _awareLead = callLeadLine(visibleAwareMessages[0]);
        if (_awareLead) _aware.lines.push(_awareLead);
        for (const awareMsg of visibleAwareMessages) {
            _aware.lines.push(await _buildTranscriptLine(awareMsg));
        }
        _awareChats.push(_aware);
        explicitAwarenessChatsBlock += `${_aware.head}\n${_aware.lines.join("\n")}\n`;
    }

    const keywordScanParts: string[] = [];
    if (LOREBOOK_CASCADE_FROM_CONTACT_ENTRY) {
        if (contact.isGroup && contact.memberIds) {
            for (const mid of contact.memberIds) {
                if (!mid || mid === PROTAGONIST_ID) continue;
                const body = (allEntries.find(e => e.id === mid)?.text || "").trim();
                if (body) keywordScanParts.push(body);
            }
        } else if (contactId !== PROTAGONIST_ID) {
            const body = (allEntries.find(e => e.id === contactId)?.text || "").trim();
            if (body) keywordScanParts.push(body);
        }
    } else {
        // Recent messages only: scanning the entire history pulled in lorebook
        // entries for people last mentioned thousands of messages ago.
        for (const msg of (history.length > CONTEXT_HISTORY_SCAN_MAX ? history.slice(-CONTEXT_HISTORY_SCAN_MAX) : history)) {
            const t = getActiveMsgText(msg).trim();
            if (t) keywordScanParts.push(t);
        }
        if (explicitAwarenessChatsBlock.trim()) keywordScanParts.push(explicitAwarenessChatsBlock.trim());
        if (relatedChatsBlock.trim()) keywordScanParts.push(relatedChatsBlock.trim());
        const scrollrScanText = await buildScrollrKeywordScanText(contact, options?.excludedScrollrPostId);
        if (scrollrScanText) keywordScanParts.push(scrollrScanText);
        // 9.1.6: the story text goes into the prompt, so places and people it
        // names should bring their entries too. Only the chat was scanned before.
        const storyScanText = await getStoryTailText(8000);
        if (storyScanText.trim()) keywordScanParts.push(storyScanText);
    }
    forEachKeywordMatchedLorebook(keywordScanParts.join("\n\n"), allEntries, addedLorebookIds, (e) => {
        // 9.1.12: a place or an event got the label "Character" too.
        const _label = state.contacts.some(c => !c.isGroup && c.lorebookId === e.id) ? "Character" : "Context";
        loreText += `\n--- ${_label}: ${e.displayName || e.id} ---\n${e.text}\n`;
    });
    loreText = stripAppTagLines(loreText);

    // Lore has a ceiling (8.28.3). It used to go in whole: a long entry, plus
    // the entry of everyone it names, could exceed the model's entire context
    // and crash the tokenizer on the oversized prompt.
    const _loreCap = Math.max(1024, Math.floor((totalContextBudget - reservedOverhead) * await getLoreBudgetShare()));
    const _loreCapped = await capLoreTextToBudget(loreText, genParams.model, _loreCap, _firstLoreHeaders);
    loreText = _loreCapped.text;
    if (_loreCapped.note && !_loreCapNoticed.has(contactId)) {
        _loreCapNoticed.add(contactId);
        api.v1.ui.toast(_loreCapped.note, { type: "info" });
    }
    const loreTokens = _loreCapped.tokens;
    // 9.1.11: the added chats (Add Chat) count in the token plan. They get at most 30% of what the
    // lore leaves, newest messages first. Before, up to 40 messages of each went in on top of it.
    const _roomAfterLore = Math.max(1024, totalContextBudget - reservedOverhead - loreTokens);
    explicitAwarenessChatsBlock = await trimChatsToTokenLimit(_awareChats, genParams.model, Math.floor(_roomAfterLore * 0.3));
    const availableBudget = Math.max(1024, _roomAfterLore - (explicitAwarenessChatsBlock ? await countTokens(explicitAwarenessChatsBlock, genParams.model) : 0));
    const caps = getBudgetCaps(contextMode);
    // Only the tail of the history can ever fit, so only the tail is examined.
    // This used to build and count a line for every message in the thread, all
    // at once, which is what brought down replies in very long chats.
    const _historyTail = history.length > CONTEXT_HISTORY_SCAN_MAX ? history.slice(-CONTEXT_HISTORY_SCAN_MAX) : history;
    let _historyTailTokens = 0;
    for (let _hi = _historyTail.length - 1; _hi >= 0; _hi--) {
        _historyTailTokens += await countTokens((await _buildTranscriptLine(_historyTail[_hi], _inPerson)) + "\n", genParams.model);
        if (_historyTailTokens > totalContextBudget) break;   // already more than could ever be sent
    }
    const sourceTokens: BudgetUsage = {
        story: availableBudget,
        currentChat: _historyTailTokens,
        // Group mode: claim full relatedChats cap so allocator reserves it for private threads.
        // DM mode: actual token count of related group messages.
        relatedChats: contact.isGroup ? availableBudget : await countTokens(relatedChatsBlock, genParams.model),
        scrollr: availableBudget
    };
    const budgetUsage = allocateTokenUsage(availableBudget, caps, sourceTokens);
    const storyText = await getStoryContextTokens(stickyStoryBudget(`${contactId}|${genParams.model}`, budgetUsage.story), genParams.model);

    const cotBlock = effectiveEnableCoT && cotPrompt ? `\n\n${cotPrompt}\n` : "";
    const strengthenLocalCtx = getContactStrengthenLocalContext(contact);
    const localCtxBlock = (!strengthenLocalCtx && localCtx) ? `\n${formatLocalContextBlock(localCtx)}` : "";
    let providerLocationBlock = "";
    let _togetherLine = "";
    if (!localCtx) {
        try {
            let _sceneCardHasPlace = false;
            if (!contact.isGroup && roleplayOn(contact)) {
                const _scLoc = _scCard || await getSceneCard(threadId);
                const _scPlace = String(_scLoc.place || "").trim();
                // 9.1.6: only a place the player set by hand beats the location app. An automatic
                // scene card guesses the place from chat text ("Mira's Flower Shop") and hid Mapr's place.
                // 9.1.6: a place the AI wrote (SCENE line) after the last copy from the location app wins
                // too. Before, the prompt held that place and the app's old place at once.
                _sceneCardHasPlace = !!_scPlace && (_scLoc.auto === false
                    || (_scLoc.locPlace !== undefined && _scPlace !== String(_scLoc.locPlace).trim()));
            }
            if (!_sceneCardHasPlace) {
                if (contact.isGroup) {
                    const _grpLocParts: string[] = [];
                    for (const _mid of (contact.memberIds || []).slice(0, 6)) {
                        const _rl = await resolveEffectiveLocation(_mid, { appId: "messenger", allowLiveQuery: false });
                        if (_rl.source === "provider") {
                            const _sum = formatLocationContextSummary(_rl);
                            if (_sum) {
                                const _mName = await resolveDisplayName(_mid);
                                _grpLocParts.push(`${_mName}: ${_sum}`);
                            }
                        }
                    }
                    if (_grpLocParts.length > 0) {
                        providerLocationBlock = `[ Current locations: ${_grpLocParts.join("; ")} ]`;
                    }
                } else {
                    const _rl = await resolveEffectiveLocation(contactId, { appId: "messenger", allowLiveQuery: false });
                    const _me = await resolveEffectiveLocation(currentPersonaId, { appId: "messenger", allowLiveQuery: false });
                    // 9.1.6: the same sub-zone too, not only the same locationId.
                    // 9.1.11: they left the scene (MODE: texting), but the app did not move them yet. Its
                    // place is then the one they left, so neither that place nor "together" goes in.
                    const _sameSpot = areLocationsCoLocated(_me, _rl) && await hasOwnLocationSnapshot(contactId);
                    const _justLeft = _sameSpot && !!_scCard && _scCard.together === false;
                    const _together = _sameSpot && !_justLeft && !_call;   // 9.1.12: nobody calls a person next to them
                    if (_rl.source === "provider" && !_justLeft) {
                        const _sum = formatLocationContextSummary(_rl);
                        if (_sum) {
                            const _cName = String(contact.displayName || "They");
                            providerLocationBlock = `[ Current location of ${_cName}: ${_sum} ]`;
                        }
                        // 9.1.6: the location app put you both in one place, but the prompt only said where
                        // they were, so replies placed them somewhere else ("I'm at the shop"). Say so plainly,
                        // near the end of the prompt, where it outweighs the lore.
                        if (_together) {
                            const _cName = String(contact.displayName || "They");
                            const _place = [_rl.locationName, _rl.areaName && _rl.areaName === _me.areaName ? `(${_rl.areaName})` : ""].filter(Boolean).join(" ");
                            _togetherLine = `[ ${currentPersonaName} and ${_cName} are together in person at ${_place || "the same place"} right now. ${_cName} knows this and does not claim to be elsewhere. ]`;
                        }
                    }
                    // 9.1.6: a reply written as the player needs the player's own place too.
                    if (replyAsPersona && !_together && _me.source === "provider") {
                        const _meSum = formatLocationContextSummary(_me);
                        if (_meSum) {
                            const _meLine = `[ Current location of ${currentPersonaName}: ${_meSum} ]`;
                            providerLocationBlock = providerLocationBlock ? `${providerLocationBlock}\n${_meLine}` : _meLine;
                        }
                    }
                }
            }
        } catch {}
    }
    const chatLanguage = (contact.replyLanguage || "").trim();
    const messengerLanguage = (genPrefs.messengerLanguage || "").trim();
    // Deduplicate language instructions: chatModeInstruction already contains contact language for DMs
    // and global override for groups when overridePreferableLanguage is on.
    const _emitFallbackGlobalLang = messengerLanguage && !chatLanguage && !contact.isGroup;
    const messengerLanguageBlock = _emitFallbackGlobalLang ? `[ Use following language: ${messengerLanguage} ]` : "";
    const _effectiveImageGenInstruction = !_emitImagesNow ? "" : _photoStep ? photoStepNote() : imageGenInstruction;
    // 9.1.12: the image rules above say the same. The reminder is for a reply that must have a photo.
    // The reminder is about tags, so it does not apply to a PHOTO line.
    const reinforcementRaw = _emitImagesNow && _mustIncludeImage && !_photoStep ? await getLlmInstructionText("messenger_image_reinforcement") : "";
    const reinforcement = reinforcementRaw ? `\n\n${reinforcementRaw}` : "";
    // 9.1.10: the Location Chat line said only "no emoji standing in for words", so the model still
    // added emoji to speech. It now bans them all.
    // 9.1.12: a one-to-one chat has its own mode block for this (messenger_in_person_mode).
    const _inPersonSystem = _inPerson && contactId === LOCATION_CHAT_ID
        ? `[ IN-PERSON SCENE: everyone in this chat is with ${currentPersonaName} in the same place, face to face, not texting. Each reply is what the speaker says out loud${replyAsPersona ? ", plus at most one short action" : ". An action goes on a line of its own, as the notes below say"}. No texting style (no SMS shorthand, no "lol"), and no mention of typing, phones or messages unless a phone is actually picked up. No emoji, emoticons or kaomoji at all: people do not speak in emoji. The length limit still applies. ]`
        : "";
    let _extChatSystemBlocks: string[] = [];
    try {
        const _extMembers = contact.isGroup ? (contact.memberIds || []) : [contactId];
        _extChatSystemBlocks = await getActiveExternalChatContextBlocks(contactId, threadId, "system", _extMembers, currentPersonaId);
    } catch {}
    const systemBlocks = [
        loreText.trim(),
        personaInstruction,
        _effectiveImageGenInstruction,
        messengerLanguageBlock,
        localCtxBlock.trim(),
        providerLocationBlock.trim(),
        chatModeInstruction.trim(),
        _inPersonSystem,
        ..._extChatSystemBlocks,
        cotBlock.trim(),
        reinforcement.trim()
    ].filter(Boolean);
    const systemBlock = systemBlocks.join("\n\n");

    const messages: Message[] = [];
    // 9.1.12: worked out here, because the note under the story depends on it too.
    let _storyTail = "", _storyIsNew = false;
    if (storyText) {
        _storyTail = storyText.slice(-700);
        const _cut = _storyTail.search(/[.!?…"”]\s+[A-Z"“]/);
        if (storyText.length > 700 && _cut >= 0 && _cut < 300) _storyTail = _storyTail.slice(_cut + 1).trim();
        _storyTail = _storyTail.replace(/\s+/g, " ").trim();
        _storyIsNew = await storyIsNewerThanChat(threadId, _storyTail, _viewHistory, options?.altReply ? _fullHistory : _viewHistory, currentPersonaId);
    }
    let narrativeAwarenessInstr = await getLlmInstructionText("messenger_narrative_awareness");
    // Once the chat went on after the story text, "most recently" and "act on it" went against "Order in time".
    // With the default note, "Order in time" also says who knows the story, and the note goes. An edited note stays.
    const _awarenessInOrder = !_storyIsNew && narrativeAwarenessInstr.trim() === String(LLM_INSTRUCTION_DEFAULTS.messenger_narrative_awareness?.default || "").trim();
    if (_awarenessInOrder) narrativeAwarenessInstr = "";
    const _narrativeBlock = storyText
        ? `[ NARRATIVE CONTEXT ]\n${_awarenessInOrder ? "The recent story text:" : "The following is the recent story text. The characters are aware of these events:"}\n---\n${storyText}\n---\n[ END CONTEXT ]${narrativeAwarenessInstr ? "\n\n" + narrativeAwarenessInstr : ""}`
        : "";
    // Merge narrative context and system block into one leading system turn for standard chat-template compatibility.
    const _combinedSystem = [_narrativeBlock, systemBlock].filter(Boolean).join("\n\n");
    messages.push({ role: 'system', content: _combinedSystem });
    const userBanWords = (contact.banWords || "").trim();
    const _emojiBannedNow = _isLocChat || _inPerson || !!_call || _emojiFreq === 0;
    const autoEmoBans = (!_emojiBannedNow && genPrefs.filterSameEmos !== false)
        ? collectRecentNpcEmoticonBans(history, replyAsPersona ? contactId : currentPersonaId).join(", ").trim()
        : "";
    const banWordsMerged = [userBanWords, autoEmoBans].filter(Boolean).join(", ");
    const banWordsLine = banWordsMerged.trim();
    const scrollrCtxBlock = await buildScrollrContextBlockForChat(contact, currentPersonaId, genParams.model, budgetUsage.scrollr, showTimeInContext, options?.excludedScrollrPostId);
    // Build group private threads block with token budget (after allocation is known)
    const relatedGroupBlock = contact.isGroup
        ? await buildGroupPrivateThreadsBlock(contact, state, currentPersonaId, showTimeInContext, budgetUsage.relatedChats, genParams.model)
        : "";

    const relevantHistory = _historyTail;
    const transcriptLines: string[] = [];
    const _lineTokens: number[] = [];
    let transcriptTokens = 0;
    for (let i = relevantHistory.length - 1; i >= 0; i--) {
            const msg = relevantHistory[i];
            const line = await _buildTranscriptLine(msg, _inPerson);
            const t = await countTokens(line + "\n", genParams.model);
            // Always include at least one most recent message even if it exceeds budget.
            // This prevents an empty transcript when the latest message is very long.
            if (transcriptTokens + t > budgetUsage.currentChat && i > 0 && transcriptLines.length > 0) break;
            transcriptLines.unshift(line);
            _lineTokens.unshift(t);
            transcriptTokens += t;
    }
    // 8.51.0: start the transcript at the same message as last time when it
    // still fits, so the transcript stays cached. When the oldest message has to
    // go, drop about a quarter at once so the next several replies are cached.
    {
        const _firstIdx = relevantHistory.length - transcriptLines.length;
        const _key = `${threadId}|${options?.replyAsPersona === true ? "p" : "n"}`;
        const _anchorId = _transcriptAnchor.get(_key);
        const _ai = _anchorId ? relevantHistory.findIndex(m => m && m.id === _anchorId) : -1;
        if (_ai >= _firstIdx && _ai >= 0) {
            const _drop = _ai - _firstIdx;
            // Keep the anchor unless it would throw away more than half the room.
            const _droppedTokens = _lineTokens.slice(0, _drop).reduce((a, b) => a + b, 0);
            if (_droppedTokens <= transcriptTokens / 2) {
                transcriptLines.splice(0, _drop);
                _lineTokens.splice(0, _drop);
                transcriptTokens -= _droppedTokens;
            } else if (relevantHistory[_firstIdx]) {
                _transcriptAnchor.set(_key, String(relevantHistory[_firstIdx].id));
            }
        } else if (_firstIdx > 0 && transcriptLines.length > 4) {
            // It is full: start a quarter further in.
            let _cut = 0, _cutTok = 0;
            while (_cut < transcriptLines.length - 2 && _cutTok < transcriptTokens / 4) { _cutTok += _lineTokens[_cut]; _cut++; }
            transcriptLines.splice(0, _cut);
            _lineTokens.splice(0, _cut);
            transcriptTokens -= _cutTok;
            const _newFirst = relevantHistory[_firstIdx + _cut];
            if (_newFirst) _transcriptAnchor.set(_key, String(_newFirst.id));
        } else if (relevantHistory[_firstIdx]) {
            _transcriptAnchor.set(_key, String(relevantHistory[_firstIdx].id));
        }
    }
    const _leadLine = transcriptLines.length ? callLeadLine(relevantHistory[relevantHistory.length - transcriptLines.length]) : "";
    const transcript = (_leadLine ? [_leadLine, ...transcriptLines] : transcriptLines).join("\n");

    // Build userContent: avatar → relationships → bloomr profile → scrollr → related chats/threads → transcript
    const _parts: string[] = [];
    let _hasRelatedChatsInContext = false;
    // Avatar description of whoever you are playing (8.71.0: also once your
    // profile is linked to a lorebook entry, which changes your id).
    {
        const _protoCtx = state.contacts.find(c => c.lorebookId === currentPersonaId);
        const _avatarDescr = (_protoCtx?.avatarDecryption || "").trim();
        if (_avatarDescr) {
            const _dot = _avatarDescr.endsWith(".") ? "" : ".";
            _parts.push(`[ ${currentPersonaName} has a publicly visible profile picture with following content: ${_avatarDescr}${_dot} ]`);
        }
    }
    // Relationship context: all pairs among chat participants + Add Lorebook + Add Chat entries.
    const _allRelationships = await getRelationships();
    const _relationshipParticipantIds = collectRelationshipContextParticipantIds(
        state,
        contact,
        contactId,
        currentPersonaId,
        explicitLorebookAwareness,
        explicitChatAwareness
    );
    const _relationshipLines = await buildRelationshipContextLines(_relationshipParticipantIds, _allRelationships, true);
    if (_relationshipLines.length > 0) {
        _parts.push(_relationshipLines.join("\n"));
    }
    // Bloomr profile context (personal chats only)
    const bloomrProfileCtxBlock = await buildBloomrProfileContextBlock(contact);
    if (bloomrProfileCtxBlock) _parts.push(bloomrProfileCtxBlock);
    // 8.71.0: in a chat that began on Bloomr, they can see your profile too.
    if (!contact.isGroup && bloomrProfileCtxBlock) {
        try {
            const _myB = NAIPHONE_LITE ? null : await getBloomrMyProfile(currentPersonaId);
            if (_myB) _parts.push(formatBloomrMyProfile(await resolveContextName(currentPersonaId), _myB, await getContactKnownAge(currentPersonaId)));
        } catch {}
    }
    // Scrollr feed context
    if (scrollrCtxBlock) _parts.push(scrollrCtxBlock);
    // Explicit awareness chats from Context Menu (Add Chat)
    if (explicitAwarenessChatsBlock.trim()) {
        _parts.push(explicitAwarenessChatsBlock.trim());
    }
    // Related chats (DM mode: other group threads; Group mode: private threads)
    if (!contact.isGroup && relatedChatsBlock.trim()) {
        const trimmedRelated = await trimChatsToTokenLimit(_relatedChats, genParams.model, budgetUsage.relatedChats);
        if (trimmedRelated) {
            _parts.push(trimmedRelated);
            _hasRelatedChatsInContext = true;
        }
    }
    if (contact.isGroup && relatedGroupBlock.trim()) {
        _parts.push(relatedGroupBlock.trim());
    }
    // 9.1.12: one heading for this chat and its transcript. Before, two headings came one after the other.
    // Code that looks for the transcript (snapshot.ts, oopsie-context-strip.ts) matches the start only.
    const _threadHead = contact.isGroup ? ""
        : _inPerson ? `in-person conversation of ${currentPersonaName} & ${contactName} (earlier lines may be texts from before they met)`
        : _call ? `voice call of ${currentPersonaName} & ${contactName} (earlier lines may be texts)`
        : `private SMS thread of ${currentPersonaName} & ${contactName}`;
    const _appendedTranscriptEntry = (options?.appendTranscriptEntry || "").trim();
    if (transcript || _appendedTranscriptEntry) {
        const _combinedTranscript = [transcript, _appendedTranscriptEntry].filter(Boolean).join("\n");
        _parts.push(`[ Recent Messages Transcript${_threadHead ? ": " + _threadHead : ""} ]\n${_combinedTranscript}`);
    } else if (_threadHead) _parts.push(`[ ${_threadHead.charAt(0).toUpperCase()}${_threadHead.slice(1)} ]`);
    if (_togetherLine) _parts.push(_togetherLine);
    if (contactId === LOCATION_CHAT_ID) {
        // 9.1.6: the location chat is a conversation in person, not a group text.
        const _lp = await locationChatPlace();
        _parts.push(`[ Everyone in this chat is together in person with ${currentPersonaName}${_lp.name ? ` at ${_lp.name}` : ""} right now. They speak out loud and can see each other. A [ ... left ] line means that person walked away and is no longer here. ]`);
    }
    // 9.1.7: a live stream in the room: the Location Chat, or a chat in person with the streamer or a guest.
    try {
        const _liveBlock = await activeStreamBlockForChat(contactId, _inPerson && !contact.isGroup, currentPersonaId, currentPersonaName);
        if (_liveBlock) _parts.push(_liveBlock);
    } catch { }
    const _strengthenedGlobalCtx = getStrengthenedGlobalContextBlock(genPrefs);
    if (_strengthenedGlobalCtx) _parts.push(_strengthenedGlobalCtx);
    if (strengthenLocalCtx && localCtx) {
        const _strengthenedLocalCtx = formatLocalContextBlock(localCtx);
        if (_strengthenedLocalCtx) _parts.push(_strengthenedLocalCtx);
    }
    const userContent = _parts.join("\n\n").replace(/\n{3,}/g, "\n\n");
    const _dmOtherChatsFragment = _hasRelatedChatsInContext
        ? " Use other chats for context awareness but do not reply to them."
        : "";
    const _likeReactionInstruction = options?.reactionOnLikedPost
        ? ` It must be a reaction on ${currentPersonaName} liking their recent social media post shown above.`
        : "";
    const _personaCotLead = effectiveEnableCoT
        ? " First output your private thought in ⟅THOUGHT: ...⟆, then"
        : "";
    const _imageClause = !_emitImagesNow
        ? ""
        : _photoStep
            ? (_mustIncludeImage ? " It must end with a PHOTO or OLD PHOTO line." : " It may end with a PHOTO or OLD PHOTO line if the character's last message mentions a photo or the context implies one.")
            : (_mustIncludeImage
                ? " It must include an image prompt."
                : " It may contain an image prompt if mentioned in the character's last message or implied by context.");
    const _replyVerbosityContact = replyAsPersona
        ? (state.contacts.find(c => c.lorebookId === currentPersonaId) || contact)
        : contact;
    const _replyVars = {
        PERSONA_NAME: currentPersonaName,
        CONTACT_NAME: contactName,
        GROUP_NAME: contact.displayName || contactName,
        REACTION_NOTE: _likeReactionInstruction,
        IMAGE_CLAUSE: _imageClause,
        OTHER_CHATS_NOTE: _dmOtherChatsFragment,
        SPEAKER: replyAsPersona ? currentPersonaName : contactName,
        LISTENER: replyAsPersona ? contactName : currentPersonaName,
        COT_LEAD: replyAsPersona ? _personaCotLead : "",
        VERBOSITY: formatLlmVerbosityVar(_replyVerbosityContact.replyVerbosity)
    };
    let nextReplyInstruction = "";
    if (_inPerson && !contact.isGroup) {
        nextReplyInstruction = await getLlmInstructionText("messenger_in_person_reply", undefined, _replyVars);
    } else if (replyAsPersona) {
        if (contact.isGroup) {
            nextReplyInstruction = await getLlmInstructionText("messenger_group_reply_persona", undefined, _replyVars);
            if (_isLocChat) nextReplyInstruction = dropEmojiSentences(nextReplyInstruction);
        } else {
            nextReplyInstruction = await getLlmInstructionText(_call ? "messenger_call_reply_persona" : "messenger_dm_reply_persona", undefined, _replyVars);
        }
    } else if (contact.isGroup) {
        nextReplyInstruction = groupChatReplyInstruction;
    } else {
        nextReplyInstruction = await getLlmInstructionText(_call ? "messenger_call_reply_npc" : "messenger_dm_reply_npc", undefined, _replyVars);
    }
    if (_emojiBannedNow) nextReplyInstruction = dropEmojiSentences(nextReplyInstruction);
    // The phone clock changes every reply, so it goes here at the end (8.51.0)
    // instead of high up in the prompt where it made everything after it uncached.
    // 8.52.0: today's outfits, so what they say matches the photos.
    let _wearLine = "";
    // 9.1.12: clothes on the scene card win over the outfit line (sceneCardInstruction), so only one of them goes in.
    const _cardClothes = !contact.isGroup && !replyAsPersona && roleplayOn(contact) && !!_scCard && !!_scCard.wearing.trim();
    try {
        const _castW = (await getCastEverywhere()) ? await getCameraCast() : {};
        const _ids = contact.isGroup ? (contact.memberIds || []) : [contact.lorebookId];
        const _bits: string[] = [];
        const _closet: string[] = [];
        // 9.1.12: an outfit that the wardrobe app marks as intimate was left out as a whole, so the
        // AI did not know what they wear.
        const _intimateOk = await chatMembersWithIntimateOutfitLine(_ids, state.currentPersonaId);
        for (const _id of _ids.slice(0, 8)) {
            const _c = state.contacts.find(x => x.lorebookId === _id);
            const _nm = String(_c?.displayName || "").trim();
            if (!_nm) continue;
            const _w = await outfitFor(_id, _nm, _castW[_nm.toLowerCase()], "messenger", _intimateOk.has(_id));
            if (_w && !_cardClothes) _bits.push(`${_nm} is wearing ${_w}`);
            // 9.1.5: what else they own, and whether they can get to it from where they are.
            const _cl = await wardrobeContextLine(_id, _nm, await _isContactAdultEligibleForIntimate(_id));
            if (_cl) _closet.push(_cl);
        }
        if (_bits.length) _wearLine = `[ Today: ${_bits.join("; ")}. ]\n\n`;
        if (_closet.length) _wearLine += `[ ${_closet.join(". ")}. They can only change into clothes they can get to. ]\n\n`;
    } catch {}
    // 9.1.7: the story text sits at the top of the prompt, far from the reply
    // instruction, and replies often ignored it. Repeat the last few sentences
    // right before the instruction. (The end of the prompt changes every reply
    // anyway, so this costs no prompt caching.)
    let _storyRecap = "";
    const _speakerNow = replyAsPersona ? currentPersonaName : contact.isGroup ? "Each character" : contactName;
    if (storyText) {
        // 9.1.12: only while the story is newer than the chat. Else the model is told the order in time.
        _storyRecap = _storyIsNew
            ? `[ Latest in the story: ${_storyTail} ]\n\n`
            : _awarenessInOrder
            ? `[ Order in time: the story text in NARRATIVE CONTEXT came first, and the last lines of the transcript are now. Characters who were there, or would have heard about it by now, remember the story text as the past. ${_speakerNow} continues from the last line of the transcript. ]\n\n`
            : `[ Order in time: the story text in NARRATIVE CONTEXT happened first. The messages in the transcript happened after it, and the last lines of the transcript are now. ${_speakerNow} remembers the story text as the past and continues from the last line of the transcript. ]\n\n`;
    }
    const _timeLead = _storyRecap + (timeContext.trim() ? `${timeContext.trim()}\n\n` : "")
        + _wearLine
        + (contact.isGroup && _groupReplyAsTailRef.v ? `[ ${_groupReplyAsTailRef.v} ]\n\n` : "");
    // The default instruction says they do not know where the other one is and never propose a meeting.
    // That is false while they stand together, so drop that sentence. 9.1.6: the same goes for a chat with
    // roleplay off (the together line) and the Location Chat (everyone there is present).
    if (_inPerson || _togetherLine) {
        nextReplyInstruction = nextReplyInstruction.replace(/\s*[^.\[\]]*\bis not aware of [^.]*\./i, "");
        if (_isLocChat) nextReplyInstruction += `\n[ In person: write what the speaker says out loud to the others there, not a text message. ]`;
    } else if (!contact.isGroup && !replyAsPersona && !_call && await getRpSwitch("rp_npc_scene")) {
        // 9.1.12: "will not initiate an in-person meeting" is false while the MODE line lets them do it.
        nextReplyInstruction = nextReplyInstruction.replace(/(\bis not aware of [^.]*?) and will not initiate an in-person meeting[^.]*\./i, "$1 unless the context says it.");
    }
    const finalReplyInstruction = _timeLead + (banWordsLine
        ? `${nextReplyInstruction}\n[ NEVER use following words: ${banWordsLine} ]`
        : nextReplyInstruction);
    if (userContent) messages.push({ role: 'user', content: userContent });
    messages.push({ role: 'user', content: finalReplyInstruction });

    return {
        messages,
        maxOutputTokens,
        enableCoT: effectiveEnableCoT,
        forceCotPrefill,
        useFrozenThought,
        frozenThought: useFrozenThought ? _cachedThought : undefined,
        chatParams,
        threadId,
        groupMembersInfo,
        currentPersonaName,
        contactName,
        replyAsPersona,
        inPerson: _inPerson,
        call: _call,
        sameSpot: _inPerson || !!_togetherLine,
        images: _emitImagesNow,
        photoStep: _photoStep,
        lockedGroupSpeakerId
    };
}

