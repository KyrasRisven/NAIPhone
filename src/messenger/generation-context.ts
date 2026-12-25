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
    lockedGroupSpeakerName: string;
    groupMultiReply?: boolean;        // 1-3 members may respond in the same turn
    isGroup: boolean;
    actOnly: boolean;
    section4Base: Section4Base;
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
    const replyAsPersona = options?.replyAsPersona === true;
    const _actOnly = _actOnlyFor === contactId && !contact.isGroup && !replyAsPersona && !_call && roleplayOn(contact);
    const _spokenKey = _call ? "messenger_call" : _inPerson ? "messenger_in_person" : "";
    const _dmPersona = !contact.isGroup && !_call;
    const _limitSet = _dmPersona && (_writer.replyVerbosity || 0) > 0;
    const _roleHeading = "## Role\n";
    let personaInstruction = "";
    if (_call) {
        personaInstruction = `${_roleHeading}Roleplay as the character defined in Characters below on a live smartphone voice call. Translate their personality into how they speak out loud on the phone based on their age, traits, habits, and mood. Generate one turn of speech only (one to three short sentences). Exclude names, timestamps, and emotion labels.`;
    } else if (_inPerson) {
        const who = contact.isGroup ? "chosen character" : "character";
        personaInstruction = `${_roleHeading}Roleplay as the ${who} defined in Characters below in a face-to-face conversation. Translate their personality into how they speak out loud based on their age, traits, habits, and mood. Avoid cliches.${_limitSet ? "" : " Keep replies short, as people do when they talk."}`;
    } else if (contact.isGroup) {
        personaInstruction = `${_roleHeading}Roleplay as the chosen character defined in Characters below. Show their personality in how they text. Avoid cliches. Keep replies short (SMS length).`;
    } else {
        personaInstruction = `${_roleHeading}Roleplay as the character defined in Characters below. Show their personality in how they text. Avoid cliches.${_limitSet ? "" : " Keep replies short (SMS length)."}`;
    }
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

    // Separate Section 2 cached lore buckets from Section 3 keyword-activated lore.
    const _memParts: string[] = [];
    try {
        const storyMemory = await api.v1.memory.get();
        const storyAuthorsNote = await api.v1.an.get();
        if (storyMemory && String(storyMemory).trim()) _memParts.push(`### Memory\n${String(storyMemory).trim()}`);
        if (storyAuthorsNote && String(storyAuthorsNote).trim()) _memParts.push(`### Author's Note\n${String(storyAuthorsNote).trim()}`);
    } catch(e) {}

    const _charBlocks: string[] = [];
    const _worldRefBlocks: { sortKey: string; text: string }[] = [];
    const _addedExtraCharIds = new Set<string>();
    const _extraCharBlocks: string[] = [];
    let chatModeInstruction = "";
    let groupChatReplyInstruction = "";
    let lockedGroupSpeakerId: string | null = null;
    let lockedGroupSpeakerName = "";
    let lockedGroupSpeakerStyle = "";
    let relatedChatsBlock = "";
    const _relatedChats: { head: string; lines: string[] }[] = [];
    let groupMembersInfo: {id: string, name: string, keys: string[]}[] = [];
    const addedLorebookIds = new Set<string>();
    const allEntries = await loreEntriesForContext();
    const _firstLoreHeaders: string[] = [];
    const _takenLoreIds = new Set<string>(state.contacts.map(c => c.lorebookId).filter(Boolean));
    const _contactNameFor = (id: string) => state.contacts.find(c => c.lorebookId === id)?.displayName || "";

    if (includeAlwaysOn) {
        for (const e of allEntries) {
            const anyE = e as any;
            const isAlwaysOn = anyE.alwaysOn === true || anyE.forceActivation === true || anyE.insertionSettings?.alwaysOn === true;
            if (anyE.enabled !== false && isAlwaysOn) {
                const title = String(e.displayName || "General").trim();
                const text = stripAppTagLines(String(e.text || "")).trim();
                if (text) {
                    _worldRefBlocks.push({ sortKey: `${title.toLowerCase()}|${e.id}`, text: `### ${title}\n${text}` });
                    addedLorebookIds.add(e.id);
                }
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

    // Explicit awareness lorebook entries stay in Section 2 World Reference.
    for (const awareLoreId of explicitLorebookAwareness) {
        if (!awareLoreId || awareLoreId === contact.lorebookId) continue;
        if (contact.isGroup && (contact.memberIds || []).includes(awareLoreId)) continue;
        if (addedLorebookIds.has(awareLoreId)) continue;
        const awareEntry = allEntries.find(e => e.id === awareLoreId);
        if (!awareEntry) continue;
        const text = stripAppTagLines(String(awareEntry.text || "")).trim();
        if (!text) continue;
        const title = String(awareEntry.displayName || "General").trim();
        _worldRefBlocks.push({ sortKey: `${title.toLowerCase()}|${awareEntry.id}`, text: `### ${title}\n${text}` });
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

    let _groupSpeakerConstraintLine = "";
    let _groupMultiReply = false;
    if (contact.isGroup && contact.memberIds) {
        for (const memberId of contact.memberIds) {
            if (memberId === PROTAGONIST_ID) {
                groupMembersInfo.push({ id: memberId, name: await resolveContextName(memberId), keys: [] });
                continue;
            }
            const entry = findLoreEntryForContact(allEntries, memberId, _contactNameFor(memberId), _takenLoreIds);
            if (entry) {
                if (!addedLorebookIds.has(memberId)) {
                    const mLabel = memberId === currentPersonaId ? `${entry.displayName} (User)` : entry.displayName;
                    const text = stripAppTagLines(String(entry.text || "")).trim();
                    if (text) {
                        _charBlocks.push(`### ${mLabel}\n${text}`);
                        _firstLoreHeaders.push(mLabel);
                    }
                    addedLorebookIds.add(memberId);
                    addedLorebookIds.add(entry.id);
                }
                const cleanKeys = (entry.keys || []).map(k => k.replace(/^\/|\/$/g, ''));
                groupMembersInfo.push({ id: memberId, name: await resolveContextName(memberId), keys: cleanKeys });
            } else if (state.contacts.some(c => c.lorebookId === memberId)) {
                groupMembersInfo.push({ id: memberId, name: await resolveContextName(memberId), keys: [] });
            }
        }
        const _short = groupMembersInfo.map(m => m.name.toLowerCase());
        groupMembersInfo.forEach((m) => {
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
        const _frozenIds = new Set(
            _timeHold
                ? groupMembersInfo.filter(m => m.id !== currentPersonaId && !canActInTimeHold(m.id)).map(m => m.id)
                : []
        );
        const _availableMembers = groupMembersInfo.filter(m =>
            m.id !== currentPersonaId &&
            !_offlineIds.has(m.id) &&
            !_frozenIds.has(m.id) &&
            (_forcedGenSenderId === null || m.id === _forcedGenSenderId)
        );
        const _groupReplyLanguage = (contact.replyLanguage || "").trim();
        const _overridePreferableLanguage = getContactOverridePreferableLanguage(contact);

        const _membersLine = groupMembersInfo
            .map(m => m.id === currentPersonaId ? `${m.name} (user)` : m.name)
            .join(', ');
        const _offlineNames = [..._offlineIds]
            .map(id => groupMembersInfo.find(m => m.id === id)?.name)
            .filter((n): n is string => !!n);
        const _frozenNames = [..._frozenIds]
            .map(id => groupMembersInfo.find(m => m.id === id)?.name)
            .filter((n): n is string => !!n);
        const _forbiddenRoles = replyAsPersona
            ? [..._offlineNames, ..._frozenNames]
            : [`${currentPersonaName} (user)`, ..._offlineNames, ..._frozenNames];
        const _forcedMemberName = _forcedGenSenderId
            ? (groupMembersInfo.find(m => m.id === _forcedGenSenderId)?.name || "")
            : "";
        _groupMultiReply = !replyAsPersona
            && !isEavesdropThread(contact)
            && !_isRewrite
            && _forcedGenSenderId === null
            && _availableMembers.length >= 2
            && isGroupMultiReplyEnabled(contact, genPrefs);
        const _maxResponders = _groupMultiReply ? Math.min(3, _availableMembers.length) : 1;
        if (_groupMultiReply) {
            const _extraTokens = Math.min(2, _availableMembers.length - 1)
                * (isXialongModelCode(String(genParams.model || "")) ? 90 : 140);
            maxOutputTokens += _extraTokens;
            chatParams.max_tokens = maxOutputTokens;
        }
        _groupReplyAsTailRef.v = "";
        if (replyAsPersona) {
            _groupSpeakerConstraintLine = "";
        } else if ((_forcedGenSenderId && _forcedMemberName) || _availableMembers.length === 1) {
            const _target = _forcedMemberName || _availableMembers[0]?.name || "";
            if (_target) _groupSpeakerConstraintLine = `You must reply as ${_target}.`;
            lockedGroupSpeakerId = (_forcedGenSenderId && _forcedMemberName) ? _forcedGenSenderId : (_availableMembers[0]?.id || null);
            lockedGroupSpeakerName = _target;
        } else if (_groupMultiReply) {
            _groupSpeakerConstraintLine = `Choose 1 to ${_maxResponders} different characters from: ${_availableMembers.map(m => m.name).join(', ')}.`;
        } else if (_availableMembers.length >= 2) {
            _groupSpeakerConstraintLine = `Choose just ONE of the following characters: ${_availableMembers.map(m => m.name).join(', ')}.`;
        }
        // Locked-speaker group turns need no 【Name】 header, so CoT prefill works cleanly.
        forceCotPrefill = !!(effectiveEnableCoT && cotPromptBase) && !replyAsPersona && !!lockedGroupSpeakerId;
        _groupReplyAsTailRef.v = _groupSpeakerConstraintLine;

        // Per-speaker asterisk rule moves to Section 4 (4.6b) when locked so Section 1 stays cache-stable.
        if (lockedGroupSpeakerId && !replyAsPersona) {
            const _lkContact = state.contacts.find(c => c.lorebookId === lockedGroupSpeakerId);
            if (!_isLocChat && _lkContact && asteriskActions(_lkContact)) {
                lockedGroupSpeakerStyle = `Rarely, ${lockedGroupSpeakerName} may include at most one brief action in asterisks (e.g., *sighs*). Do not write separate narration blocks.`;
            }
        }

        // Section 1 Channel block (1.6f Group Texting or 1.6h Location Chat absorbing 1.7)
        const _groupLangLine = (_overridePreferableLanguage && _groupReplyLanguage)
            ? `\n- Members write in ${_groupReplyLanguage}, with its grammar, accent, and cultural flavor.`
            : "";
        if (_isLocChat) {
            chatModeInstruction = [
                "## Channel: In-Person Group Conversation",
                `Everyone in "${contact.displayName || "Nearby"}" is together with ${currentPersonaName} (user) in the same place, face to face, not texting.`,
                `- Present: ${_membersLine}`,
                `- Never reply as: ${_forbiddenRoles.length ? _forbiddenRoles.join(", ") : "none"}`,
                _groupMultiReply
                    ? "- Each reply is what that speaker says out loud. Put any physical action on its own line as described in the final instructions."
                    : "- Each reply is what the chosen speaker says out loud. Put any physical action on its own line as described in the final instructions.",
                `- Do not use texting style (no SMS shorthand, no "lol"), emoji, emoticons, kaomoji, or photos. Do not mention typing, phones, or messages unless someone picks up a phone.`,
                `- Follow the exact reply format and length limit in the final instructions.${_groupLangLine}`
            ].join("\n");
        } else {
            chatModeInstruction = [
                "## Channel: Group Text Message",
                `This is a group SMS thread named "${contact.displayName || ""}".`,
                `- Members: ${_membersLine}`,
                `- Never reply as: ${_forbiddenRoles.length ? _forbiddenRoles.join(", ") : "none"}`,
                "- If you use emoticons, never repeat the same emoticon consecutively or reuse one from recent messages.",
                `- Follow the exact reply format in the final instructions.${_groupLangLine}`
            ].join("\n");
        }

        // Group instruction for generation reply (Section 4, 4.7)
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
        } else if (_groupMultiReply) {
            const _multiTpl = _isLocChat
                ? dropEmojiSentences(await getLlmInstructionText("messenger_group_reply_multi"))
                : await getLlmInstructionText("messenger_group_reply_multi");
            groupChatReplyInstruction = applyLlmInstructionVars(_multiTpl, {
                REPLY_AS: _groupChoiceInstruction,
                EXCLUDE_PERSONA: _forbidCurrentPersonaLine,
                MAX_RESPONDERS: String(_maxResponders),
                PERSONA_NAME: currentPersonaName,
                COT_BEFORE_MESSAGE: _groupCotMiddle,
                IMAGE_CLAUSE: _groupImageClause,
                THOUGHT_LINE: _groupCotFormat,
                IMAGE_PROMPT_LINE: _groupImageFormat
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
                const text = stripAppTagLines(String(entry.text || "")).trim();
                if (text) {
                    _charBlocks.push(`### ${entry.displayName}\n${text}`);
                    _firstLoreHeaders.push(entry.displayName);
                }
                addedLorebookIds.add(contactId);
                addedLorebookIds.add(entry.id);
            }
        }
        if (currentPersonaId !== PROTAGONIST_ID && !addedLorebookIds.has(currentPersonaId)) {
            const _pe = findLoreEntryForContact(allEntries, currentPersonaId, _contactNameFor(currentPersonaId), _takenLoreIds);
            if (_pe && (_pe.text || "").trim() && (_pe as any).enabled !== false) {
                const text = stripAppTagLines(String(_pe.text || "")).trim();
                if (text) {
                    const pLabel = `${_pe.displayName} (User)`;
                    _charBlocks.push(`### ${pLabel}\n${text}`);
                    _firstLoreHeaders.push(pLabel);
                }
                addedLorebookIds.add(currentPersonaId);
                addedLorebookIds.add(_pe.id);
            }
        }
        chatParams.stop.push(`\n${currentPersonaName}:`, `\n${currentPersonaName} :`);

        const _dmGroups = state.contacts.filter(c =>
            c.isGroup &&
            c.lorebookId !== LOCATION_CHAT_ID &&
            c.contextVisible !== false &&
            c.memberIds &&
            c.memberIds.includes(contactId)
        );
        for (const _grp of _dmGroups) {
            for (const _mid of (_grp.memberIds || [])) {
                if (_mid === PROTAGONIST_ID || _mid === contactId || addedLorebookIds.has(_mid) || _addedExtraCharIds.has(_mid)) continue;
                const _mEntry = allEntries.find(e => e.id === _mid);
                if (_mEntry && (_mEntry.text || "").trim()) {
                    const text = stripAppTagLines(String(_mEntry.text || "")).trim();
                    if (text) _extraCharBlocks.push(`### ${_mEntry.displayName}\n${text}`);
                    _addedExtraCharIds.add(_mid);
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
            const _related = { head: `### Group Thread: ${_grp.displayName}\nMembers: ${_memberNames.join(', ')}`, lines: [] as string[] };
            _relatedChats.push(_related);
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
            relatedChatsBlock += `${_related.head}\n${_related.lines.join("\n")}\n\n`;
        }

        const _privateStyleContact = _writer;
        const _speaker = replyAsPersona ? currentPersonaName : contactName;
        const _hasAsterisks = replyAsPersona || asteriskActions(_privateStyleContact, replyAsPersona);
        const _privateChatLanguage = (contact.replyLanguage || "").trim();
        const _langBullet = _privateChatLanguage ? `- Write in ${_privateChatLanguage}, with its grammar, accent, and cultural flavor.` : "";
        const _verbBullet = _limitSet ? `- Message must be limited to ${_privateStyleContact.replyVerbosity} words.` : "";
        if (_call) {
            // 1.6e Voice Call
            const lines = [
                "## Channel: Voice Call",
                `${contactName} and ${currentPersonaName} (user) are on a live phone call in different places. They can hear each other but cannot see each other.`,
                `- Reply only as ${_speaker} with what is said out loud. Let the words carry the mood.`,
                "- You may include at most one audible sound in asterisks, in four words or fewer (e.g., `*laughs softly*`, `*a door closes*`), only when it adds something.",
                `- Never describe a look, gesture, clothes, or anything that can only be seen. ${_speaker} knows only what can be heard on the call.`,
                "- Do not use texting shorthand, emoji, emoticons, links, or photos.",
                "- Include any protocol lines explicitly requested in the final instructions."
            ];
            if (_langBullet) lines.push(_langBullet);
            chatModeInstruction = lines.join("\n");
        } else if (_inPerson && _actOnly) {
            // 1.6c Action-Only sub-variant (eliminates contradiction with Turn Override ACTION ONLY)
            const lines = [
                "## Channel: In-Person Action Only",
                `${contactName} and ${currentPersonaName} (user) are together face to face and can see and hear each other.`,
                "- Do not write conversation or dialogue outside the action line.",
                "- Follow the exact action-line format given in the final instructions.",
                "- Do not use asterisks, emoji, emoticons, or texting shorthand."
            ];
            if (_langBullet) lines.push(_langBullet);
            chatModeInstruction = lines.join("\n");
        } else if (_inPerson) {
            // 1.6c (with asterisks) or 1.6d (blurbs on / no asterisks)
            const _photoBan = _mustIncludeImage && allowImagePromptInReply ? "" : ", or photos";
            const lines = [
                "## Channel: In-Person Conversation",
                `${contactName} and ${currentPersonaName} (user) are together face to face and can see and hear each other.`,
                `- Reply only as ${_speaker} with what ${_speaker} says out loud to ${replyAsPersona ? contactName : currentPersonaName}.`,
                _hasAsterisks
                    ? "- You may include at most one short action in asterisks (e.g., `*sighs*`)."
                    : "- Put any physical action on its own line inside `⟪ ⟫` as described in the final instructions, not in asterisks.",
                `- Do not use texting shorthand (no "lol"), emoji, emoticons${_photoBan}. Do not mention typing, phones, or messages unless someone picks up a phone.`
            ];
            if (_verbBullet) lines.push(_verbBullet);
            lines.push("- Include any protocol lines explicitly requested in the final instructions.");
            if (_langBullet) lines.push(_langBullet);
            chatModeInstruction = lines.join("\n");
        } else if (_actOnly) {
            // Remote Action-Only sub-variant
            const lines = [
                "## Channel: Action Only",
                `This is a private SMS conversation between ${contactName} and ${currentPersonaName} (user).`,
                "- Do not write text messages outside the action line.",
                "- Follow the exact action-line format given in the final instructions.",
                "- Do not use asterisks, emoji, emoticons, or texting shorthand."
            ];
            if (_langBullet) lines.push(_langBullet);
            chatModeInstruction = lines.join("\n");
        } else {
            // 1.6a (no asterisks) or 1.6b (with asterisks)
            const _styleLineOnly = buildPersonaStyleLine(_privateStyleContact.emojiType ?? null, _emojiFreq, false);
            const lines = [
                "## Channel: Private Text Message",
                `This is a private SMS conversation between ${contactName} and ${currentPersonaName} (user).`,
                `- Reply only as ${_speaker}.`
            ];
            if (_hasAsterisks) {
                lines.push("- Rarely, you may include at most one brief action in asterisks (e.g., `*sighs*`). Do not write separate narration blocks.");
            }
            if (_styleLineOnly) lines.push(`- ${_styleLineOnly}`);
            if (_verbBullet) lines.push(_verbBullet);
            if (_emojiFreq !== 0) {
                lines.push("- If you use emoticons, never repeat the same emoticon consecutively or reuse one from recent messages.");
            }
            lines.push("- Output only the raw message text plus any protocol lines or blocks explicitly requested in the final instructions.");
            if (_langBullet) lines.push(_langBullet);
            chatModeInstruction = lines.join("\n");
        }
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
    let explicitAwarenessChatsBlock = "";
    const _awareChats: { head: string; lines: string[] }[] = [];
    for (const awareThreadId of explicitChatAwareness) {
        if (awareThreadId === threadId) continue;
        const awareMessages = state.threads[awareThreadId] || [];
        if (awareMessages.length === 0) continue;

        const awareGroup = getGroupContactForThread(awareThreadId, state);
        if (awareGroup) {
            for (const memberId of (awareGroup.memberIds || [])) {
                if (!memberId || memberId === PROTAGONIST_ID || addedLorebookIds.has(memberId) || _addedExtraCharIds.has(memberId)) continue;
                const memberEntry = allEntries.find(e => e.id === memberId);
                if (!memberEntry || !(memberEntry.text || "").trim()) continue;
                const text = stripAppTagLines(String(memberEntry.text || "")).trim();
                if (text) _extraCharBlocks.push(`### ${memberEntry.displayName}\n${text}`);
                _addedExtraCharIds.add(memberId);
                addedLorebookIds.add(memberId);
            }
        } else {
            const pair = resolveDmThreadParticipantIds(awareThreadId, state);
            if (pair) {
                for (const memberId of pair) {
                    if (!memberId || memberId === PROTAGONIST_ID || addedLorebookIds.has(memberId) || _addedExtraCharIds.has(memberId)) continue;
                    const memberEntry = allEntries.find(e => e.id === memberId);
                    if (!memberEntry || !(memberEntry.text || "").trim()) continue;
                    const text = stripAppTagLines(String(memberEntry.text || "")).trim();
                    if (text) _extraCharBlocks.push(`### ${memberEntry.displayName}\n${text}`);
                    _addedExtraCharIds.add(memberId);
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
            _aware.head = `### Group Thread: ${awareGroup.displayName}\nMembers: ${awareMembers.join(', ')}`;
        } else {
            const pair = resolveDmThreadParticipantIds(awareThreadId, state);
            if (pair) {
                const nameA = await resolveContextName(pair[0]);
                const nameB = await resolveContextName(pair[1]);
                _aware.head = `### Private Thread: ${nameA} & ${nameB}`;
            }
        }

        const _awareLead = callLeadLine(visibleAwareMessages[0]);
        if (_awareLead) _aware.lines.push(_awareLead);
        for (const awareMsg of visibleAwareMessages) {
            _aware.lines.push(await _buildTranscriptLine(awareMsg));
        }
        _awareChats.push(_aware);
        explicitAwarenessChatsBlock += `${_aware.head}\n${_aware.lines.join("\n")}\n\n`;
    }

    // Dynamic keyword-activated lore stays strictly in Section 3 (3.5) so new hits never bust Section 2 cache.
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
        for (const msg of (history.length > CONTEXT_HISTORY_SCAN_MAX ? history.slice(-CONTEXT_HISTORY_SCAN_MAX) : history)) {
            const t = getActiveMsgText(msg).trim();
            if (t) keywordScanParts.push(t);
        }
        if (explicitAwarenessChatsBlock.trim()) keywordScanParts.push(explicitAwarenessChatsBlock.trim());
        if (relatedChatsBlock.trim()) keywordScanParts.push(relatedChatsBlock.trim());
        const scrollrScanText = await buildScrollrKeywordScanText(contact, options?.excludedScrollrPostId);
        if (scrollrScanText) keywordScanParts.push(scrollrScanText);
        const storyScanText = await getStoryTailText(8000);
        if (storyScanText.trim()) keywordScanParts.push(storyScanText);
    }
    const _keywordLoreEntries: string[] = [];
    forEachKeywordMatchedLorebook(keywordScanParts.join("\n\n"), allEntries, addedLorebookIds, (e) => {
        const text = stripAppTagLines(String(e.text || "")).trim();
        if (text) _keywordLoreEntries.push(`### ${e.displayName || e.id}\n${text}`);
    });

    // Assemble Section 2 static lore buckets deterministically (2.1 Characters → 2.2 Memory/AN → 2.3 World Reference).
    _worldRefBlocks.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    const _allStaticCharBlocks = [..._charBlocks, ..._extraCharBlocks];
    const _staticLoreCap = Math.max(1024, Math.floor((totalContextBudget - reservedOverhead) * await getLoreBudgetShare()));
    const _staticCharText = _allStaticCharBlocks.join("\n\n");
    const _staticMemText = _memParts.join("\n\n");
    const _staticRefText = _worldRefBlocks.map(b => b.text).join("\n\n");
    const _combinedStaticLoreForCap = [
        _staticCharText,
        _staticMemText,
        _staticRefText
    ].filter(Boolean).join("\n\n");
    const _loreCapped = await capLoreTextToBudget(_combinedStaticLoreForCap, genParams.model, _staticLoreCap, _firstLoreHeaders);
    if (_loreCapped.note && !_loreCapNoticed.has(contactId)) {
        _loreCapNoticed.add(contactId);
        api.v1.ui.toast(_loreCapped.note, { type: "info" });
    }
    const _allStaticKept = !_loreCapped.note;
    const _keptStaticBlocks = _loreCapped.tokens > 0
        ? new Set(_loreCapped.text.split(/\n(?=### [^\n]+\n)/).map(b => b.trim()).filter(Boolean))
        : new Set<string>();
    const _keptChars = _allStaticCharBlocks.filter(b => _allStaticKept || _keptStaticBlocks.has(b.trim()) || _firstLoreHeaders.some(h => b.startsWith(`### ${h}\n`)));
    const _keptMem = _memParts.filter(b => _allStaticKept || _keptStaticBlocks.has(b.trim()));
    const _keptRef = _worldRefBlocks.map(b => b.text).filter(b => _allStaticKept || _keptStaticBlocks.has(b.trim()));

    const _kwBudgetLeft = Math.max(0, _staticLoreCap - _loreCapped.tokens);
    let _mentionedLoreBlock = "";
    if (_keywordLoreEntries.length && _kwBudgetLeft > 0) {
        const _kwCapped = await capLoreTextToBudget(_keywordLoreEntries.join("\n\n"), genParams.model, _kwBudgetLeft);
        if (_kwCapped.text.trim()) _mentionedLoreBlock = `## Mentioned Lore\n\n${_kwCapped.text.trim()}`;
    }
    const loreTokens = _loreCapped.tokens + (_mentionedLoreBlock ? await countTokens(_mentionedLoreBlock, genParams.model) : 0);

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

    const cotBlock = effectiveEnableCoT && cotPrompt ? cotPrompt.trim() : "";
    const strengthenLocalCtx = getContactStrengthenLocalContext(contact);
    const _sceneSettingBlock = (!strengthenLocalCtx && localCtx) ? `## Scene Setting\n${localCtx.trim()}` : "";
    const _locationLines: string[] = [];
    let _togetherLine = "";
    if (!localCtx) {
        try {
            let _sceneCardHasPlace = false;
            if (!contact.isGroup && roleplayOn(contact)) {
                const _scLoc = _scCard || await getSceneCard(threadId);
                const _scPlace = String(_scLoc.place || "").trim();
                _sceneCardHasPlace = !!_scPlace && (_scLoc.auto === false
                    || (_scLoc.locPlace !== undefined && _scPlace !== String(_scLoc.locPlace).trim()));
            }
            if (!_sceneCardHasPlace) {
                if (contact.isGroup) {
                    for (const _mid of (contact.memberIds || []).slice(0, 6)) {
                        const _rl = await resolveEffectiveLocation(_mid, { appId: "messenger", allowLiveQuery: false });
                        if (_rl.source === "provider") {
                            const _sum = formatLocationContextSummary(_rl);
                            if (_sum) {
                                const _mName = await resolveDisplayName(_mid);
                                _locationLines.push(`- **${_mName}:** ${_sum}`);
                            }
                        }
                    }
                } else {
                    const _rl = await resolveEffectiveLocation(contactId, { appId: "messenger", allowLiveQuery: false });
                    const _me = await resolveEffectiveLocation(currentPersonaId, { appId: "messenger", allowLiveQuery: false });
                    const _sameSpot = areLocationsCoLocated(_me, _rl) && await hasOwnLocationSnapshot(contactId);
                    const _justLeft = _sameSpot && !!_scCard && _scCard.together === false;
                    // Gate _togetherLine on roleplayOn(contact) so RP-OFF SMS chats are not told they are together in person.
                    const _together = roleplayOn(contact) && _sameSpot && !_justLeft && !_call;
                    if (_rl.source === "provider" && !_justLeft) {
                        const _sum = formatLocationContextSummary(_rl);
                        if (_sum) {
                            const _cName = String(contact.displayName || "They");
                            _locationLines.push(`- **${_cName}:** ${_sum}`);
                        }
                        if (_together) {
                            const _cName = String(contact.displayName || "They");
                            const _place = [_rl.locationName, _rl.areaName && _rl.areaName === _me.areaName ? `(${_rl.areaName})` : ""].filter(Boolean).join(" ");
                            _togetherLine = `${currentPersonaName} and ${_cName} are together in person at ${_place || "the same place"} right now. ${_cName} knows this and does not claim to be elsewhere.`;
                        }
                    }
                    if (replyAsPersona && !_together && _me.source === "provider") {
                        const _meSum = formatLocationContextSummary(_me);
                        if (_meSum) _locationLines.push(`- **${currentPersonaName}:** ${_meSum}`);
                    }
                }
            }
        } catch {}
    }
    const chatLanguage = (contact.replyLanguage || "").trim();
    const messengerLanguage = (genPrefs.messengerLanguage || "").trim();
    const _emitFallbackGlobalLang = messengerLanguage && !chatLanguage && !contact.isGroup;
    const messengerLanguageBlock = _emitFallbackGlobalLang ? `## Language\nWrite in ${messengerLanguage}.` : "";
    const _effectiveImageGenInstruction = !_emitImagesNow ? "" : _photoStep ? photoStepNote() : imageGenInstruction;
    const reinforcementRaw = _emitImagesNow && _mustIncludeImage && !_photoStep ? await getLlmInstructionText("messenger_image_reinforcement") : "";
    const reinforcement = reinforcementRaw ? reinforcementRaw.trim() : "";
    let _extChatSystemBlocks: string[] = [];
    try {
        const _extMembers = contact.isGroup ? (contact.memberIds || []) : [contactId];
        _extChatSystemBlocks = await getActiveExternalChatContextBlocks(contactId, threadId, "system", _extMembers, currentPersonaId);
        const _thawBlock = await getPendingThawContextBlock(_extMembers);
        if (_thawBlock) _extChatSystemBlocks.push(_thawBlock);
    } catch {}

    // ── Section 1 ([system]): Pure Static Behavioral Rules ONLY ──────────────
    const section1Blocks = [
        personaInstruction,
        chatModeInstruction.trim(),
        _effectiveImageGenInstruction,
        messengerLanguageBlock,
        cotBlock,
        reinforcement
    ].filter(Boolean);
    const messages: Message[] = [];
    messages.push({ role: 'system', content: section1Blocks.join("\n\n") });

    // ── Section 2 ([user]): Cached Data ONLY (2.1 → 2.2 → 2.3 → 2.4 → 2.5) ───
    const section2Blocks: string[] = [];
    if (_keptChars.length) {
        section2Blocks.push(`## Characters\n\n${_keptChars.join("\n\n")}`);
    }
    {
        const _protoCtx = state.contacts.find(c => c.lorebookId === currentPersonaId);
        const _avatarDescr = (_protoCtx?.avatarDecryption || "").trim();
        if (_avatarDescr) {
            const _dot = _avatarDescr.endsWith(".") ? "" : ".";
            section2Blocks.push(`${currentPersonaName} has a publicly visible profile picture showing: ${_avatarDescr}${_dot}`);
        }
    }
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
        section2Blocks.push(_relationshipLines.join("\n"));
    }
    const bloomrProfileCtxBlock = await buildBloomrProfileContextBlock(contact);
    if (bloomrProfileCtxBlock) section2Blocks.push(bloomrProfileCtxBlock);
    if (!contact.isGroup && bloomrProfileCtxBlock) {
        try {
            const _myB = NAIPHONE_LITE ? null : await getBloomrMyProfile(currentPersonaId);
            if (_myB) section2Blocks.push(formatBloomrMyProfile(await resolveContextName(currentPersonaId), _myB, await getContactKnownAge(currentPersonaId)));
        } catch {}
    }
    if (_keptMem.length) {
        section2Blocks.push(`## World Memory & Notes\n\n${_keptMem.join("\n\n")}`);
    }
    if (_keptRef.length) {
        section2Blocks.push(`## World Reference\n\n${_keptRef.join("\n\n")}`);
    }
    if (_sceneSettingBlock) section2Blocks.push(_sceneSettingBlock);
    for (const _eb of _extChatSystemBlocks) {
        if (_eb && _eb.trim()) section2Blocks.push(_eb.trim());
    }
    if (section2Blocks.length > 0) {
        messages.push({ role: 'user', content: section2Blocks.join("\n\n").replace(/\n{3,}/g, "\n\n") });
    }

    // ── Section 3 ([user]): Changing Context (3.1 → 3.2 → 3.3 → 3.4 → 3.5 → 3.6)
    let _storyTail = "", _storyIsNew = false;
    if (storyText) {
        _storyTail = storyText.slice(-700);
        const _cut = _storyTail.search(/[.!?…"”]\s+[A-Z"“]/);
        if (storyText.length > 700 && _cut >= 0 && _cut < 300) _storyTail = _storyTail.slice(_cut + 1).trim();
        _storyTail = _storyTail.replace(/\s+/g, " ").trim();
        _storyIsNew = await storyIsNewerThanChat(threadId, _storyTail, _viewHistory, options?.altReply ? _fullHistory : _viewHistory, currentPersonaId);
    }
    let narrativeAwarenessInstr = await getLlmInstructionText("messenger_narrative_awareness");
    const _awarenessInOrder = !_storyIsNew && narrativeAwarenessInstr.trim() === String(LLM_INSTRUCTION_DEFAULTS.messenger_narrative_awareness?.default || "").trim();
    if (_awarenessInOrder) narrativeAwarenessInstr = "";
    const _narrativeBlock = storyText
        ? (_awarenessInOrder
            ? `## Earlier Story Events\n${storyText}`
            : `## Recent Story Events\n${narrativeAwarenessInstr ? narrativeAwarenessInstr.trim() + "\n\n" : ""}${storyText}`)
        : "";

    const userBanWords = (contact.banWords || "").trim();
    const _emojiBannedNow = _isLocChat || _inPerson || !!_call || _emojiFreq === 0;
    const autoEmoBans = (!_emojiBannedNow && genPrefs.filterSameEmos !== false)
        ? collectRecentNpcEmoticonBans(history, replyAsPersona ? contactId : currentPersonaId).join(", ").trim()
        : "";
    const banWordsMerged = [userBanWords, autoEmoBans].filter(Boolean).join(", ");
    const banWordsLine = banWordsMerged.trim();
    const scrollrCtxBlock = await buildScrollrContextBlockForChat(contact, currentPersonaId, genParams.model, budgetUsage.scrollr, showTimeInContext, options?.excludedScrollrPostId);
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
        if (transcriptTokens + t > budgetUsage.currentChat && i > 0 && transcriptLines.length > 0) break;
        transcriptLines.unshift(line);
        _lineTokens.unshift(t);
        transcriptTokens += t;
    }
    {
        const _firstIdx = relevantHistory.length - transcriptLines.length;
        const _key = `${threadId}|${options?.replyAsPersona === true ? "p" : "n"}`;
        const _anchorId = _transcriptAnchor.get(_key);
        const _ai = _anchorId ? relevantHistory.findIndex(m => m && m.id === _anchorId) : -1;
        if (_ai >= _firstIdx && _ai >= 0) {
            const _drop = _ai - _firstIdx;
            const _droppedTokens = _lineTokens.slice(0, _drop).reduce((a, b) => a + b, 0);
            if (_droppedTokens <= transcriptTokens / 2) {
                transcriptLines.splice(0, _drop);
                _lineTokens.splice(0, _drop);
                transcriptTokens -= _droppedTokens;
            } else if (relevantHistory[_firstIdx]) {
                _transcriptAnchor.set(_key, String(relevantHistory[_firstIdx].id));
            }
        } else if (_firstIdx > 0 && transcriptLines.length > 4) {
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

    const section3Blocks: string[] = [];
    let _hasRelatedChatsInContext = false;
    if (_narrativeBlock) section3Blocks.push(_narrativeBlock);
    if (scrollrCtxBlock) section3Blocks.push(scrollrCtxBlock);
    if (explicitAwarenessChatsBlock.trim()) {
        section3Blocks.push(`## Added Chats\n\n${explicitAwarenessChatsBlock.trim()}`);
    }
    if (!contact.isGroup && relatedChatsBlock.trim()) {
        const trimmedRelated = await trimChatsToTokenLimit(_relatedChats, genParams.model, budgetUsage.relatedChats);
        if (trimmedRelated) {
            section3Blocks.push(`## Related Chats\n\n${trimmedRelated}`);
            _hasRelatedChatsInContext = true;
        }
    }
    if (contact.isGroup && relatedGroupBlock.trim()) {
        section3Blocks.push(relatedGroupBlock.trim());
    }
    if (_mentionedLoreBlock) section3Blocks.push(_mentionedLoreBlock);

    // 3.6 Current Chat Transcript (ALWAYS LAST in Section 3)
    const _groupMembersLabel = contact.isGroup
        ? groupMembersInfo.map(m => m.id === currentPersonaId ? `${m.name} (user)` : m.name).join(", ")
        : "";
    const _transcriptHeader = _isLocChat
        ? `## In-Person Group Transcript: ${contact.displayName || "Nearby"}\nPresent: ${_groupMembersLabel}`
        : contact.isGroup
        ? `## Group SMS Transcript: ${contact.displayName || contactName}\nMembers: ${_groupMembersLabel}`
        : _inPerson
        ? `## In-Person Transcript: ${currentPersonaName} & ${contactName}\n(Earlier lines may be texts from before they met face to face.)`
        : _call
        ? `## Voice Call Transcript: ${currentPersonaName} & ${contactName}\n(Earlier lines may be texts.)`
        : `## Private SMS Transcript: ${currentPersonaName} & ${contactName}`;
    const _appendedTranscriptEntry = (options?.appendTranscriptEntry || "").trim();
    const _combinedTranscript = [transcript, _appendedTranscriptEntry].filter(Boolean).join("\n");
    section3Blocks.push(_combinedTranscript ? `${_transcriptHeader}\n${_combinedTranscript}` : _transcriptHeader);
    messages.push({ role: 'user', content: section3Blocks.join("\n\n").replace(/\n{3,}/g, "\n\n") });

    // ── Section 4 Base ([user]): Final States & Directives ───────────────────
    const _dmOtherChatsFragment = _hasRelatedChatsInContext
        ? " Use other chats for context awareness but do not reply to them."
        : "";
    const _likeReactionInstruction = options?.reactionOnLikedPost
        ? ` It must be a reaction on ${currentPersonaName} liking their recent social media post shown above.`
        : "";
    const _personaCotLead = effectiveEnableCoT
        ? "First output your private thought in ⟅THOUGHT: ...⟆, then "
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
    // Strip legacy outer "[ Instruction: ... ]" wrapper if a default/custom string had one
    nextReplyInstruction = nextReplyInstruction.replace(/^\[\s*Instruction:\s*/i, "").replace(/\s*\]$/, "").trim();

    if (_inPerson || _togetherLine) {
        nextReplyInstruction = nextReplyInstruction.replace(/\s*[^.\[\]]*\bis not aware of [^.]*\./i, "");
        if (_isLocChat) nextReplyInstruction += " Write what the speaker says out loud to the others there, not a text message.";
    } else if (!contact.isGroup && !replyAsPersona && !_call && roleplayOn(contact) && await getRpSwitch("rp_npc_scene")) {
        nextReplyInstruction = nextReplyInstruction.replace(/(\bis not aware of [^.]*?) and will not initiate an in-person meeting[^.]*\./i, "$1 unless the context says it.");
    }

    // 4.1 Current Moment
    const _momentBullets: string[] = [];
    const _speakerNow = replyAsPersona ? currentPersonaName : contact.isGroup ? "Each character" : contactName;
    if (storyText) {
        _momentBullets.push(_storyIsNew
            ? `- **Latest in the story:** ${_storyTail}`
            : `- **Order in time:** The story events above happened first; the transcript lines happened after them. ${_speakerNow} continues from the last line of the transcript.`);
    }
    if (timeContext.trim()) {
        for (const rawLine of timeContext.trim().split("\n").map(l => l.trim()).filter(Boolean)) {
            const clean = rawLine.replace(/^\[\s*/, "").replace(/\s*\]$/, "").trim();
            if (/^Current Phone Time:\s*/i.test(clean)) {
                _momentBullets.push(`- **Phone time:** ${clean.replace(/^Current Phone Time:\s*/i, "")}`);
            } else {
                _momentBullets.push(`- ${clean}`);
            }
        }
    }
    const _s4CurrentMoment = _momentBullets.length ? `## Current Moment\n${_momentBullets.join("\n")}` : "";

    // 4.2b Live Location & Presence
    if (_togetherLine) _locationLines.push(`- ${_togetherLine}`);
    if (contactId === LOCATION_CHAT_ID) {
        const _lp = await locationChatPlace();
        _locationLines.push(`- Everyone in this chat is together in person with ${currentPersonaName}${_lp.name ? ` at ${_lp.name}` : ""} right now. They speak out loud and can see each other. A \`[ ... left ]\` line means that person walked away and is no longer here.`);
    }
    const _s4LiveLocation = _locationLines.length ? `## Live Location\n${_locationLines.join("\n")}` : "";

    // 4.3 Current Outfits (worn only; omitted when Scene Card sets wearing)
    let _s4Outfits = "";
    const _cardClothes = !contact.isGroup && !replyAsPersona && roleplayOn(contact) && !!_scCard && !!_scCard.wearing.trim();
    if (!_cardClothes) {
        try {
            const _castW = (await getCastEverywhere()) ? await getCameraCast() : {};
            const _ids = contact.isGroup ? (contact.memberIds || []) : [contact.lorebookId];
            const _entries: string[] = [];
            const _intimateOk = await chatMembersWithIntimateOutfitLine(_ids, state.currentPersonaId);
            for (const _id of _ids.slice(0, 8)) {
                const _c = state.contacts.find(x => x.lorebookId === _id);
                const _nm = String(_c?.displayName || "").trim();
                if (!_nm) continue;
                const _entry = await outfitContextEntryFor(_id, _nm, _castW[_nm.toLowerCase()], "messenger", _intimateOk.has(_id));
                if (_entry) _entries.push(_entry);
            }
            if (_entries.length) _s4Outfits = `## Current Outfits\n${_entries.join("\n\n")}`;
        } catch {}
    }

    // 4.4 Strengthened context overrides (combined with Active Conditions in assembleSection4)
    const _strengthParts: string[] = [];
    const _strengthenedGlobalCtx = getStrengthenedGlobalContextBlock(genPrefs);
    if (_strengthenedGlobalCtx) _strengthParts.push(_strengthenedGlobalCtx);
    if (strengthenLocalCtx && localCtx) {
        const _strengthenedLocalCtx = formatLocalContextBlock(localCtx);
        if (_strengthenedLocalCtx) _strengthParts.push(_strengthenedLocalCtx);
    }

    // 4.5a Streamr live stream state (Section 4 Phase A)
    let _s4Streamr = "";
    try {
        const _liveBlock = await activeStreamBlockForChat(contactId, _inPerson && !contact.isGroup, currentPersonaId, currentPersonaName);
        if (_liveBlock) _s4Streamr = _liveBlock;
    } catch {}

    // 4.6 Speaker Constraint (Groups only)
    const _s4SpeakerParts: string[] = [];
    if (contact.isGroup && _groupSpeakerConstraintLine) _s4SpeakerParts.push(_groupSpeakerConstraintLine);
    if (contact.isGroup && lockedGroupSpeakerStyle) _s4SpeakerParts.push(lockedGroupSpeakerStyle);
    const _s4SpeakerConstraint = _s4SpeakerParts.length ? `## Speaker Constraint\n${_s4SpeakerParts.join(" ")}` : "";

    const section4Base: Section4Base = {
        currentMoment: _s4CurrentMoment,
        liveLocation: _s4LiveLocation,
        outfits: _s4Outfits,
        strengthened: _strengthParts.join("\n"),
        streamr: _s4Streamr,
        speakerConstraint: _s4SpeakerConstraint,
        replyInstruction: nextReplyInstruction ? `## Reply Instruction\n${nextReplyInstruction}` : "",
        banWords: banWordsLine ? `- **Never use:** ${banWordsLine}` : ""
    };
    messages.push({ role: 'user', content: assembleSection4(section4Base, null) });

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
        lockedGroupSpeakerId,
        lockedGroupSpeakerName,
        groupMultiReply: _groupMultiReply,
        isGroup: !!contact.isGroup,
        actOnly: _actOnly,
        section4Base
    };
}

