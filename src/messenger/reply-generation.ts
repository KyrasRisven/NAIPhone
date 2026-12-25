// ── Messenger: reply generation ─────────────────────────────────────────────
// 9.1.1: the player signing off: bed, leaving, talk later.
const SIGN_OFF_RE = /\b(?:good\s*night|g'?night|gn|nighty?[\s-]*night|night night|sleep (?:well|tight)|sweet dreams|(?:going|off|heading|headed|gotta go) to (?:bed|sleep)|bed\s*time|time (?:for|to) (?:bed|sleep)|ttyl|talk (?:to (?:you|ya|u) )?(?:later|tomorrow|tmrw|soon)|see (?:you|ya|u) (?:tomorrow|tmrw|later|in the morning)|brb|gotta go|g2g|gtg|logging off|signing off)\b/i;

var _chatGenStage = "";

function isSignOffMessage(text: string): boolean {
    const t = String(text || "").trim();
    return t.length > 0 && t.length <= 240 && SIGN_OFF_RE.test(t);
}

// 9.1.11: true when the first bracket closes only at the end of the text.
function isWholeInBrackets(text: string, open: string, close: string): boolean {
    if (text.charAt(0) !== open || text.charAt(text.length - 1) !== close) return false;
    let depth = 0;
    for (let i = 0; i < text.length - 1; i++) {
        const ch = text.charAt(i);
        if (ch === open) depth++;
        else if (ch === close && --depth <= 0) return false;
    }
    return true;
}

// 9.1.11: removes the message that a redo replaces. Only here, once the new reply
// exists: the old text stays when the generation fails. A redo of a character's
// message uses up a hardcore attempt.
// Narration that came with the message goes too. So does a hex on the player that
// the reply cast, unless the new reply casts one (keepHex).
async function takeOutReplacedMessage(state: ChatStorage, threadId: string, msgId: string, personaId: string, contactId: string, keepHex: boolean): Promise<boolean> {
    const thread = state.threads[threadId] || [];
    const old = thread.filter(m => isPartOfReply(m, msgId));
    if (!old.length) return false;
    if (old.some(m => m.senderId !== personaId)) await consumeRealismAttempt(state, threadId);
    state.threads[threadId] = thread.filter(m => !isPartOfReply(m, msgId));
    if (!keepHex && old.some(m => m.blurb?.hex)) {
        const _hx = await getHex(personaId);
        if (hexIsActive(_hx) && _hx.cause === `c:${contactId}`) await setHex(personaId, { ...await hexEndPatch(personaId, _hx, "undone"), aftermath: null });
    }
    const _oldIds = old.map(m => m.id);
    void emitInRoomRevert(contactId, _oldIds);
    void broadcastThreadMessagesRemoved(contactId, threadId, _oldIds, "redo");
    return true;
}

// 9.1.11: true when a new message (or action) is in the chat. Errors show a toast here and are
// not thrown, so a caller that took Credits for the reply looks at this.
async function generateChatReply(contactId: string, userMessage: string | null, skipAI: boolean = false, isRetry: boolean = false, idleToken?: number, onSuccess?: (contactId: string, messageText: string) => Promise<void> | void, transientInstruction?: string, forceDisableCoT: boolean = false, forceDisableImagePrompt: boolean = false, forceRequireImagePrompt: boolean = false, contextOptions?: ChatContextBuildOptions): Promise<boolean> {
    if (isGeneratingChat) return false;
    let _sentOne = false;
    // 9.1.11: set before the first wait, or a fast second tap on Send starts a second reply.
    isGeneratingChat = true;
    let _frozenNarrate = false;
    const _rawUserInput = typeof userMessage === "string" ? userMessage : "";
    try {
        // 9.1.6: the location chat answers only when someone else is in the player's place.
        if (contactId === LOCATION_CHAT_ID) {
            await syncLocationChat();
            if (!skipAI && !(await locationChatHasOthers())) {
                api.v1.ui.toast("Nobody else is here right now.", { type: "info" });
                skipAI = true;
            }
        }
        // 9.1.10: a chat you or they left (messenger/leaving.ts).
        if (contactId !== LOCATION_CHAT_ID && !isRetry && !skipAI) {
            try {
                const _lv = await chatLeftGate(contactId, contextOptions?.replyAsPersona === true ? "" : userMessage, transientInstruction,
                    contextOptions?.backgroundActivity === true || idleToken !== undefined);
                if (_lv === "stop") { isGeneratingChat = false; return false; }
                if (_lv === "quiet") skipAI = true;
            } catch { }
        }
        // 9.1.12: a chat with an open voice call (messenger/calls.ts).
        if (!isRetry && await callGate(contactId, userMessage, contextOptions?.replyAsPersona === true, contextOptions?.backgroundActivity === true || idleToken !== undefined) === "stop") {
            isGeneratingChat = false;
            return false;
        }
        // 9.1.12: time is stopped (clock/time-hold.ts). Redo and Swipe only write an old message again.
        if (_timeHold && !isRetry && !skipAI && contextOptions?.replyAsPersona !== true) {
            const _tPre = typeof userMessage === "string" ? userMessage.trim() : "";
            const _isBracketNote = !!_tPre && (isWholeInBrackets(_tPre, "[", "]") || isWholeInBrackets(_tPre, "{", "}"));
            if (!_isBracketNote) {
                const _preMode = _composeMode.get(contactId) || "say";
                const _isDirective = /^\s*(?:me|re)\s*:/i.test(_tPre);
                const _holdKind: "text" | "do" | "narrate" = (_preMode === "do" && !_isDirective) ? "do" : (_preMode === "narrate" && !_isDirective) ? "narrate" : "text";
                const _th = await timeHoldGate(contactId, userMessage, contextOptions?.backgroundActivity === true || idleToken !== undefined, _holdKind);
                if (_th === "stop") { isGeneratingChat = false; _forcedGenSenderId = null; return false; }
                if (_th === "quiet") skipAI = true;
                if (_th === "narrate") { _frozenNarrate = true; skipAI = true; }
            }
        }
    } catch (e) { isGeneratingChat = false; throw e; }
    _chatGenStage = "prepare";
    const _isBackgroundActivity = contextOptions?.backgroundActivity === true;
    // 9.1.11: redo and swipe (see ChatContextBuildOptions).
    const _alt = contextOptions?.altReply;
    let _replaceMsgId = contextOptions?.replaceMsgId || "";
    if (_replaceMsgId) _redoMsgId = _replaceMsgId;
    let _userMsgId = "";
    let _rewrite: Record<string, any> | null = null;
    // 9.1.7: set when the reply holds the stream sign-off marker.
    let _streamEndAsked = false;
    // Group turn-taking: decide the speaker unless someone already did.
    if (_forcedGenSenderId === null && !skipAI && !isRetry && contextOptions?.replyAsPersona !== true && _queuedGroupSpeaker[contactId]) {
        // 9.1.11: only when that member is still in the group and online.
        try {
            const _qs = await getChatState();
            const _qg = _qs.contacts.find(c => c.lorebookId === contactId);
            if (_qg && (await groupMembersWhoCanReply(_qs, _qg)).indexOf(_queuedGroupSpeaker[contactId]) !== -1) _forcedGenSenderId = _queuedGroupSpeaker[contactId];
        } catch { }
        delete _queuedGroupSpeaker[contactId];
    }
    if (_forcedGenSenderId === null && !skipAI && !isRetry && contextOptions?.replyAsPersona !== true) {
        let _skipSinglePick = false;
        try {
            if (!_alt && !_replaceMsgId) {
                const _ms = await getChatState();
                const _mg = _ms.contacts.find(c => c.lorebookId === contactId);
                if (_mg && _mg.isGroup && isGroupMultiReplyEnabled(_mg, await getPrefs()) && (await groupMembersWhoCanReply(_ms, _mg)).length >= 2) {
                    _skipSinglePick = true;
                }
            }
        } catch { }
        if (!_skipSinglePick) {
            try { _forcedGenSenderId = await pickGroupSpeakerId(contactId, userMessage); } catch (e) { _forcedGenSenderId = null; }
        }
    }
    if (_currentScreen === "clickr") await renderPhoneClickr();

    try {
        let _reactivatedFromOffline = false;
        let _interceptPersonaReply = false;
        let _personaDirectiveHint = "";
        let tempState = await getChatState();
        const contact = tempState.contacts.find(c => c.lorebookId === contactId);
        if (!contact) throw new Error("Contact not found.");
        
        const currentPersonaId = tempState.currentPersonaId;
        const threadId = getThreadId(currentPersonaId, contactId, !!contact.isGroup);
        // 9.1.12: the voice call that this message is a part of.
        const _openCall = contact.isGroup ? null : readCall(tempState.threads[threadId] || [], contactId);

        // 8.56.0: narrate toggle: what you send is posted as a blurb, and the
        // character(s) then respond to it as something that happened.
        const _cmode = _composeMode.get(contactId) || "say";
        // 8.71.0: "me:" and "re:" directives keep working in Do and Narrate.
        if (userMessage && _cmode !== "say" && !/^\s*[\[{]/.test(userMessage) && !/^\s*(?:me|re)\s*:/i.test(userMessage)) {
            if (_cmode === "do") {
                const _pc = tempState.contacts.find(c => c.lorebookId === tempState.currentPersonaId);
                const _pn = _pc?.displayName || await resolveDisplayName(tempState.currentPersonaId);
                if (_frozenNarrate) {
                    const _actLine = `${_pn} ${userMessage.trim().replace(/^\*+|\*+$/g, "").trim()}`;
                    await insertBlurbMessage(contactId, _actLine, _pn, false, false, false);
                    _composeMode.delete(contactId);
                } else {
                    // 8.67.0: with "actions can fail" on, the outcome is rolled first.
                    // 9.1.12: with the AI rating on, the difficulty sets the odds. A trivial action has no roll.
                    let _outNote = "";
                    let _difficulty: ActionDifficulty | null = null;
                    let _fit: ActionFit = null;
                    let _doCtx: DoContext | null = null;
                    try { _doCtx = await doContext(tempState, threadId, contactId, currentPersonaId, _pn, userMessage); }
                    catch (e) { api.v1.log(`[Do] no notes about the characters: ${String((e as any)?.message || e)}`); }
                    if (await getRpSwitch("rp_uncertain")) {
                        if (await getRpSwitch("rp_ai_difficulty")) {
                            const _rated = await rateActionDifficulty(_doCtx, _pn, userMessage);
                            _difficulty = _rated?.difficulty || null;
                            _fit = _rated?.fit || null;
                        }
                        if (_difficulty !== "trivial") {
                            const _roll = rollActionOutcome(_difficulty || "normal", await getBaseDifficulty());
                            _outNote = _roll.note;
                            api.v1.ui.toast(`\u{1F3B2} ${_difficulty ? `${_difficulty[0].toUpperCase()}${_difficulty.slice(1)}${_fit ? ` (${_fit} at this)` : ""}: ${_roll.label.toLowerCase()}` : _roll.label}`, { type: "info" });
                        }
                    }
                    const _prose = await actionToProse(_pn, _pc?.gender, userMessage, _outNote, _difficulty !== null, _doCtx);
                    await insertBlurbMessage(contactId, _prose, _pn, false);
                    // 8.66.0: Do is for one action; the box goes back to Say.
                    _composeMode.delete(contactId);
                }
            } else {
                await insertBlurbMessage(contactId, userMessage, "Narration", false, false, !_frozenNarrate);
            }
            userMessage = null;
        }
        if (userMessage) {
            const _trimmedUserMessage = userMessage.trim();
            // 9.1.11: one pair of brackets around everything. "[smiles] hi [waves]" is a message.
            const _ctxMatch = isWholeInBrackets(_trimmedUserMessage, "[", "]") ? _trimmedUserMessage.match(/^\[([\s\S]*)\]$/) : null;
            const _insMatch = isWholeInBrackets(_trimmedUserMessage, "{", "}") ? _trimmedUserMessage.match(/^\{([\s\S]*)\}$/) : null;
            if (_ctxMatch || _insMatch) {
                const _innerRaw = (_ctxMatch ? _ctxMatch[1] : _insMatch![1]) || "";
                const _inner = _innerRaw.trim();
                if (_inner) {
                    const _sysText = _ctxMatch
                        ? `[ ${_inner} ]`
                        : `{ ${_inner} }`;
                    await insertSystemMessage(contactId, _sysText);
                    return;
                }
            }

            const _regenPersona = userMessageRequestsPersonaRegen(userMessage);
            const _ghostPersona = !_regenPersona && userMessageRequestsPersonaReply(userMessage);

            if (_regenPersona || _ghostPersona) {
                _interceptPersonaReply = true;
                _personaDirectiveHint = extractPersonaDirectiveHint(userMessage);

                if (_regenPersona) {
                    _replaceMsgId = lastPersonaMessageId((await getChatState()).threads[threadId] || [], currentPersonaId);
                    if (!_replaceMsgId) {
                        api.v1.ui.toast("Nothing to write again: your last message already has an answer, or there is none.", { type: "warning" });
                        return;
                    }
                    _redoMsgId = _replaceMsgId;
                }

                const activeContact = tempState.contacts.find(c => c.lorebookId === contactId);
                if (activeContact) {
                    await setContactOfflineInCache(activeContact, false);
                }
            } else {
                let displayTime = undefined;
                if (tempState.virtualClock.enabled) {
                    // Player messages do not consume response delay; keep current phone clock value.
                    displayTime = formatClockTime(tempState.virtualClock);
                }
                if (!_openCall) phoneCue("out");
                const userMsgObj: ChatMessage = {
                    id: api.v1.uuid(),
                    senderId: currentPersonaId,
                    text: userMessage,
                    timestamp: Date.now(),
                    displayTime: displayTime,
                    ...(_openCall ? { callId: _openCall.id } : {})
                };
                _userMsgId = userMsgObj.id;
                
                const saveState = await getChatState();
                const threadHistory = saveState.threads[threadId] || [];
                threadHistory.push(userMsgObj);
                saveState.threads[threadId] = threadHistory;

                // Auto-return current chat contact/group to online after user sends a message.
                const activeContact = saveState.contacts.find(c => c.lorebookId === contactId);
                if (activeContact && !skipAI) {
                    const _beforeOnline = await getEffectiveOnlineState(activeContact);
                    _reactivatedFromOffline = _beforeOnline.contactOffline === true;
                    await setContactOfflineInCache(activeContact, false);
                }
                await saveChatState(saveState, { fastPath: true });
                await recordRecentChatContact(contactId);
                // 9.1.7: what the player says in the Location Chat reaches a live stream in the room.
                void emitLocationChatToStreamr(contactId, [userMsgObj]);

                // One-shot autoscroll request: player sent a message.
                const _cache = await getAppCache();
                if (!_cache.chat_sim_force_scroll_bottom) _cache.chat_sim_force_scroll_bottom = {};
                _cache.chat_sim_force_scroll_bottom[contactId] = true;
                await saveAppCache(_cache);

                // +1 Clickr score per message sent by player
                await awardClickrPoints(1);
            }
        }

        const _replyAsPersona = _interceptPersonaReply || contextOptions?.replyAsPersona === true;

        // Clickr, background activity, idle mode, retries: force online so generation is not blocked.
        if (!userMessage && !skipAI && !_replyAsPersona) {
            let _onlineStateDirty = false;
            if (contact.isGroup) {
                const _memberIdsToOnline = _forcedGenSenderId
                    ? [_forcedGenSenderId]
                    : (contact.memberIds || []).filter(id => id !== PROTAGONIST_ID);
                for (const mid of _memberIdsToOnline) {
                    if (await setGroupMemberOnlineInCache(contact, mid)) _onlineStateDirty = true;
                }
            }
            await ensureContactOnlineForGeneration(
                contact,
                tempState,
                contact.isGroup ? (_forcedGenSenderId || undefined) : undefined
            );
            if (_onlineStateDirty) await saveChatState(tempState, { fastPath: true });
        }

        // Skip AI generation if: explicitly requested OR contact is offline (persona sim always runs)
        const _effectiveContactOnline = await getEffectiveOnlineState(contact);
        // 9.1.12: somebody on a call is there, whatever the online state says.
        if (!_replyAsPersona && (skipAI || (!_openCall && (_effectiveContactOnline.contactOffline || _reactivatedFromOffline)))) {
            if (_frozenNarrate) {
                return await generateFrozenSceneNarration(contactId, threadId, currentPersonaId, _rawUserInput, forceDisableImagePrompt, forceRequireImagePrompt, { ...(contextOptions || {}), replyAsPersona: false });
            }
            if (!onSuccess) await renderChatWindow(contactId, false);
            return;
        }
        if (!_isBackgroundActivity && !_alt) {
            const c = await getAppCache();
            c.chat_sim_typing_for = contactId;
            if (_replyAsPersona) c.chat_sim_typing_as_persona = contactId;
            else delete c.chat_sim_typing_as_persona;
            await saveAppCache(c);
            if (!onSuccess) await renderChatWindow(contactId, true);
        }

        const _mergedContextOptions: ChatContextBuildOptions = {
            ...(contextOptions || {}),
            replyAsPersona: _replyAsPersona,
            ...(_replaceMsgId ? { replaceMsgId: _replaceMsgId } : {})
        };

        // 9.1.12: optional two-step safe mode for open-speaker group turns.
        // Skipped whenever a speaker is already locked (named, queued, member-to-member, Redo/Swipe, or 1 online).
        if (contact.isGroup && !_replyAsPersona && !skipAI && !isRetry && !_alt && _forcedGenSenderId === null) {
            try {
                const _gPrefs = await getPrefs();
                if (_gPrefs.groupTwoStepSpeaker === true && !isGroupMultiReplyEnabled(contact, _gPrefs)) {
                    _chatGenStage = "pick speaker";
                    const _pickedId = await pickGroupSpeakerWithAI(contactId);
                    if (_pickedId) _forcedGenSenderId = _pickedId;
                }
            } catch (e) {
                api.v1.log(`[Group] two-step speaker skipped: ${String((e as any)?.message || e)}`);
            }
        }

        // 9.1.12: before the context, so an app's blocks no longer count the old reply.
        const _rewriteId = _alt ? _alt.msgId : _replaceMsgId;
        if (_rewriteId) {
            const _oldThread = (await getChatState()).threads[threadId] || [];
            _rewrite = await announceReplyRewrite(contactId, threadId,
                _alt ? [_rewriteId] : _oldThread.filter(m => isPartOfReply(m, _rewriteId)).map(m => m.id), _alt ? "swipe" : "redo");
        }

        // Build the context. Context Preview (buildDebugContext) uses the same two functions.
        _chatGenStage = "build context";
        const ctx = await buildChatGenerationContext(
            contactId,
            forceDisableCoT,
            forceDisableImagePrompt,
            forceRequireImagePrompt,
            _mergedContextOptions
        );
        if (!ctx) throw new Error("Contact not found.");
        const {
            messages,
            enableCoT,
            forceCotPrefill,
            useFrozenThought,
            frozenThought,
            chatParams,
            groupMembersInfo,
            currentPersonaName,
            contactName,
            replyAsPersona,
            call: _call
        } = ctx;
        // 9.1.12: the player hung up during the generation, so nobody hears the reply.
        const _callGone = async (): Promise<boolean> => !!_call && !_alt
            && readCall(replyHistoryView((await getChatState()).threads[threadId] || [], _mergedContextOptions), contactId)?.id !== _call.id;
        // 9.1.12: the notes after the reply instruction (messenger/reply-notes.ts).
        const _notesRes = await replyNotesFor({
            contactId, contact, currentPersonaId, ctx, options: _mergedContextOptions, replaceMsgId: _replaceMsgId, userMessage,
            instruction: transientInstruction || "", personaHint: _personaDirectiveHint,
            answersPlayer: !_isBackgroundActivity && !onSuccess, isIdle: idleToken !== undefined
        });
        const { inPerson: _inPersonTx, commits: _commits } = _notesRes;
        addReplyNotes(messages, _notesRes, ctx);
        const _assistantPrefill = resolveAssistantPrefill(ctx, _notesRes.actOnly);
        const freshState = await getChatState();

        let replyText = "";
        let extractedThought: string | undefined = useFrozenThought && frozenThought ? frozenThought : undefined;
        let finalSenderId: string = replyAsPersona ? currentPersonaId : contact.lorebookId;
        let finalSenderNameFallback: string | undefined = undefined;
        let finalText = "";
        let rawModelReplyAccepted = "";
        let rawParserInputAccepted = "";
        let _preCoTSenderName: string | undefined = undefined;
        let _usedPreCoTSender = false;
        let _partialCotFallbackAccepted = false;
        let _xialongSpeakerQueue: XialongSpeakerSegment[] | null = null;
        let _xialongForcedSpeaker: string | undefined;
        let _xialongChainRejected = false;
        const _chatModelCode = resolveModelCodeForFormatting(String(chatParams?.model || ""));
        const _speakerKeys = (m: { id: string; name: string; keys: string[] }) =>
            speakerNameKeys([m.name, freshState.contacts.find(c => c.lorebookId === m.id)?.displayName || ""], m.keys || []);
        const _xialongKnownSpeakers = [
            currentPersonaName,
            contactName,
            contact.displayName,
            ...groupMembersInfo.map(m => m.name),
            ...groupMembersInfo.flatMap(m => _speakerKeys(m))
        ].filter(Boolean);
        // The blocks of a picture prompt can start with any key.
        const _xialongPromptNames = [..._xialongKnownSpeakers, ...groupMembersInfo.flatMap(m => m.keys || [])].filter(Boolean);

        // 9.1.12: hoist group speaker resolution so format/speaker checks run inside the retry loop.
        const lockedGroupSpeakerId: string | null = (contact.isGroup && !replyAsPersona)
            ? (ctx.lockedGroupSpeakerId || _forcedGenSenderId || null)
            : null;
        let acceptedGroupSenderId: string | null = null;
        let _finalGroupFailureToast = "";
        const _groupAllEntries = (contact.isGroup && !replyAsPersona) ? await getLorebookEntriesBrief() : [];
        const _freshGroup = (contact.isGroup && !replyAsPersona) ? freshState.contacts.find(c => c.lorebookId === contactId) : undefined;
        const _groupOfflineStates = (_freshGroup && !replyAsPersona) ? (await getEffectiveOnlineState(_freshGroup)).memberOffline : {};
        const _offlineIds = new Set<string>(
            contact.isGroup && !replyAsPersona
                ? groupMembersInfo.filter(m => m.id !== currentPersonaId && _groupOfflineStates[m.id] === true).map(m => m.id)
                : []
        );
        const _availableMembers = (contact.isGroup && !replyAsPersona)
            ? groupMembersInfo.filter(m => m.id !== currentPersonaId && !_offlineIds.has(m.id) && canActInTimeHold(m.id))
            : [];
        const _availableMemberNames = _availableMembers.map(m => m.name).join(", ");
        const _protagonistNameLower = (contact.isGroup && !replyAsPersona)
            ? (await resolveDisplayName(PROTAGONIST_ID) || "Player").trim().toLowerCase()
            : "";
        const _currentPersonaNorm = (currentPersonaName || "").trim().toLowerCase();

        const _normalizeGroupName = (raw: string): string => {
            const unwrapped = (raw || "")
                .replace(/^【|】$/g, "")
                .replace(/^\[|\]$/g, "")
                .replace(/^\*\*|\*\*$/g, "")
                .replace(/^"|"$/g, "")
                .replace(/[:：]+$/g, "")
                .trim();
            return cleanNameForContext(unwrapped) || unwrapped;
        };

        const _isPlayerSpeakerName = (name: string): boolean => {
            const norm = _normalizeGroupName(name).toLowerCase();
            if (!norm) return false;
            if ((_protagonistNameLower && norm === _protagonistNameLower) || (_currentPersonaNorm && norm === _currentPersonaNorm)) {
                return true;
            }
            const _pNames = [currentPersonaName, cleanNameForContext(currentPersonaName), _protagonistNameLower].filter(Boolean);
            return xialongSpeakerNameMatches(name, _pNames);
        };

        const _resolveGroupSender = (potentialName: string): { ok: boolean; senderId: string; fallbackName?: string } => {
            // 9.1.11: the full name first. "Dr. Smith" and "Dr. Jones" share their first word.
            const _full = String(potentialName || "").replace(/^\*\*|\*\*$|[:：]+$/g, "").trim().toLowerCase();
            const _exact = !_full ? [] : _availableMembers.filter(m => [
                m.name, cleanNameForContext(m.name),
                freshState.contacts.find(c => c.lorebookId === m.id)?.displayName,
                freshState.contacts.find(c => c.lorebookId === m.id)?.charId,
                _groupAllEntries.find(e => e.id === m.id)?.displayName
            ].some(n => String(n || "").trim().toLowerCase() === _full));
            if (_exact.length === 1) {
                return { ok: true, senderId: _exact[0].id };
            }
            const normalizedName = _normalizeGroupName(potentialName);
            const lowerName = normalizedName.toLowerCase();
            const lowerFirst = (lowerName.split(/\s+/)[0] || "").trim();

            const _aliasVariants = (m: { id: string; name: string; keys: string[] }): string[] => {
                const _contact = freshState.contacts.find(c => c.lorebookId === m.id);
                const _entry = _groupAllEntries.find(e => e.id === m.id);
                const rawAliases = [
                    m.name,
                    cleanNameForContext(m.name),
                    _contact?.displayName,
                    cleanNameForContext(_contact?.displayName || ""),
                    _contact?.charId,
                    _contact?.lorebookId,
                    _entry?.displayName,
                    cleanNameForContext(_entry?.displayName || ""),
                    ...((_entry?.keys || []) as string[]),
                    ...(m.keys || [])
                ];
                return rawAliases
                    .map(v => _normalizeGroupName(String(v || "")))
                    .map(v => v.trim().toLowerCase())
                    .filter(Boolean)
                    .filter((v, idx, arr) => arr.indexOf(v) === idx);
            };

            const _matchesAlias = (aliases: string[]): boolean => {
                return aliases.some(alias => {
                    const aliasFirst = (alias.split(/\s+/)[0] || "").trim();
                    return lowerName === alias ||
                        lowerFirst === alias ||
                        (aliasFirst && (lowerName === aliasFirst || lowerFirst === aliasFirst));
                });
            };

            const _prefix3 = (value: string): string => {
                const first = (value.split(/\s+/)[0] || "").trim();
                return first.slice(0, 3);
            };

            let _candidates = _availableMembers.filter(m => _matchesAlias(_aliasVariants(m)));
            if (_candidates.length !== 1) {
                const targetPrefix = _prefix3(lowerName || lowerFirst);
                if (targetPrefix.length >= 3) {
                    const _prefixMatches = _availableMembers.filter(m =>
                        _aliasVariants(m).some(alias => _prefix3(alias) === targetPrefix)
                    );
                    if (_prefixMatches.length === 1) _candidates = _prefixMatches;
                }
            }
            const matchedMember = _candidates.length === 1 ? _candidates[0] : null;
            if (matchedMember) {
                return { ok: true, senderId: matchedMember.id };
            }
            // Fallback 1 (8.30.2): match the group's members by their contact name.
            // Covers a member with no lorebook entry, who was never in the list above.
            const _isEavesGroup = !!_freshGroup && (_freshGroup as any).isEavesdrop === true;
            const _byContactName = ((_freshGroup && _freshGroup.memberIds) || []).filter(id => {
                if (id === currentPersonaId || (!_isEavesGroup && _offlineIds.has(id))) return false;
                const _c = freshState.contacts.find(x => x.lorebookId === id);
                const _dn = _normalizeGroupName(String((_c && _c.displayName) || "")).trim().toLowerCase();
                const _df = (_dn.split(/\s+/)[0] || "").trim();
                return !!_dn && (_dn === lowerName || _dn === lowerFirst || _df === lowerName || _df === lowerFirst);
            });
            if (_byContactName.length === 1) {
                return { ok: true, senderId: _byContactName[0] };
            }
            // Fallback 2: the script already chose whose turn it is (listen-in or locked speaker).
            // A header with your own name is still refused.
            if (lockedGroupSpeakerId && lockedGroupSpeakerId !== currentPersonaId
                && (_isEavesGroup || (_availableMembers.some(m => m.id === lockedGroupSpeakerId)
                    && !_isPlayerSpeakerName(potentialName)))) {
                api.v1.log(`Chat Sim: speaker header "${potentialName}" matched no one; posted as the character whose turn it was.`);
                return { ok: true, senderId: lockedGroupSpeakerId };
            }
            return { ok: false, senderId: "unknown", fallbackName: normalizedName || potentialName };
        };

        const _isPromptLikeHeader = (value: string): boolean => {
            const v = (value || "").trim();
            if (!v) return true;
            if (/[⦗⦘⟬⟭⟨⟩\[\]]/.test(v)) return true;
            if (/^(rating|subject_tags|scene_desc|angle|location_tags|photo|old photo|narration|scene|mode|hex|call|leave|thought|http|https)$/i.test(v)) return true;
            return false;
        };

        // 9.1.12: accept 【Name】, [Name], **Name**:, Name (HH:MM):, or Name: at start of reply.
        const _extractLeadingGroupHeader = (text: string): { speaker: string; matchLen: number; explicitBracket: boolean } | null => {
            const s = text || "";
            const cjkMatch = s.match(/^\s*【\s*(.{1,50}?)\s*】\s*[:：]?\s*/);
            if (cjkMatch) {
                const cand = cjkMatch[1].trim();
                if (!_isPromptLikeHeader(cand)) {
                    return { speaker: cand, matchLen: cjkMatch[0].length, explicitBracket: true };
                }
            }
            const sqMatch = s.match(/^\s*\[\s*(.{1,50}?)(?:\s*\(\d{1,2}:\d{2}\))?\s*[:：]?\s*\]\s*[:：]?\s*/);
            if (sqMatch) {
                const cand = sqMatch[1].trim();
                if (!_isPromptLikeHeader(cand) && (_resolveGroupSender(cand).ok || _isPlayerSpeakerName(cand))) {
                    return { speaker: cand, matchLen: sqMatch[0].length, explicitBracket: false };
                }
            }
            const colonMatch = s.match(/^\s*\*{0,2}([^\n:：【】\[\]⦗⦘⟬⟭]{1,50}?)\*{0,2}\s*(?:\(\d{1,2}:\d{2}\))?\s*[:：](?=\s|$)\s*/);
            if (colonMatch) {
                const cand = colonMatch[1].trim();
                if (!_isPromptLikeHeader(cand) && (_resolveGroupSender(cand).ok || _isPlayerSpeakerName(cand))) {
                    return { speaker: cand, matchLen: colonMatch[0].length, explicitBracket: false };
                }
            }
            return null;
        };

        const MAX_MULTI_GROUP_REPLIES = 3;
        let _multiGroupSegments: Array<{ senderId: string; text: string }> | null = null;
        const _parseMultiGroupSpeakerSegments = (rawText: string): { segments: Array<{ senderId: string; text: string }>; firstIsPlayer: boolean } => {
            const lines = String(rawText || "").split(/\r?\n/);
            const rawSegs: Array<{ speaker: string; senderId: string; text: string }> = [];
            let current: { speaker: string; senderId: string; text: string } | null = null;
            let firstIsPlayer = false;
            for (const line of lines) {
                const hdr = _extractLeadingGroupHeader(line);
                if (hdr) {
                    if (_isPlayerSpeakerName(hdr.speaker)) {
                        if (rawSegs.length === 0 && !current) firstIsPlayer = true;
                        break;
                    }
                    const res = _resolveGroupSender(hdr.speaker);
                    if (!res.ok || res.senderId === currentPersonaId || res.senderId === PROTAGONIST_ID) {
                        if (current) { rawSegs.push(current); current = null; }
                        continue;
                    }
                    if (current) rawSegs.push(current);
                    current = { speaker: hdr.speaker, senderId: res.senderId, text: line.slice(hdr.matchLen).trim() };
                } else if (current) {
                    const trimmed = line.trim();
                    if (trimmed) current.text = current.text ? `${current.text}\n${trimmed}` : trimmed;
                }
            }
            if (current) rawSegs.push(current);
            const merged: Array<{ senderId: string; text: string }> = [];
            let sawImagePrompt = false;
            for (const seg of rawSegs) {
                let body = seg.text
                    .replace(/⟅\s*THOUGHT\s*:[\s\S]*?(?:⟆|$)/gi, "")
                    .replace(/\[\s*THOUGHT\s*:[\s\S]*?(?:\]|$)/gi, "")
                    .replace(/^[ \t]{1,2}/gm, "")
                    .trim();
                body = stripWrappingQuotes(body);
                if (!body) continue;
                const hasImg = /[\u2997\u27ec]|\uFEFF\[/.test(body);
                if (hasImg && sawImagePrompt) {
                    body = stripImagePromptsForNoImages(body).trim();
                    if (!body) continue;
                } else if (hasImg) {
                    sawImagePrompt = true;
                }
                const prev = merged.length ? merged[merged.length - 1] : null;
                if (prev && prev.senderId === seg.senderId) {
                    prev.text = `${prev.text}\n${body}`;
                } else {
                    if (merged.length >= MAX_MULTI_GROUP_REPLIES) break;
                    merged.push({ senderId: seg.senderId, text: body });
                }
            }
            return { segments: merged, firstIsPlayer };
        };

        const _appendRetryReminder = (note: string): void => {
            const _lastMsg: any = messages[messages.length - 1];
            const _hadPrefill = _lastMsg && _lastMsg.role === "assistant" ? _lastMsg.content : null;
            if (_hadPrefill !== null) messages.pop();
            const _uIdx = messages.length - 1;
            if (_uIdx >= 0 && messages[_uIdx].role === "user") {
                messages[_uIdx] = { ...messages[_uIdx], content: `${messages[_uIdx].content || ""}\n\n${note}` };
            }
            if (_hadPrefill !== null) {
                messages.push({ role: "assistant", content: _hadPrefill });
            }
        };

        if (_assistantPrefill !== null) {
            messages.push({ role: 'assistant', content: _assistantPrefill });
        }

        for (let attempt = 1; attempt <= 2; attempt++) {
            let _partialCotFallbackUsed = false;
            _xialongChainRejected = false;   // 9.1.11: the first try does not decide about the second
            _preCoTSenderName = undefined;
            _xialongForcedSpeaker = undefined;
            _xialongSpeakerQueue = null;
            let _resolvedGroupSenderId: string | null = null;
            let _groupFailReason = "";
            if (!useFrozenThought) extractedThought = undefined;
            // Auto-chat was switched off while this was being prepared: stop
            // before spending a generation, not after.
            if (idleToken !== undefined && (!_idleActive || _idleContactId !== contactId || _idleRunToken !== idleToken)) {
                return;
            }
            for (const _m of messages as any[]) {
                if (_m && typeof _m.content === "string") _m.content = scrubBlobsForGeneration(_m.content);
            }
            _chatGenStage = "generate";
            const response = await generateChatSafely(messages as any[], chatParams, chatParams.model);
            _chatGenStage = "after generate";
            await appendOutputTokenUsage((response?.choices?.[0]?.text || ""), chatParams.model, "Chat");
            const rawModelReply = formatRawModelReply(
                ((response && response.choices && response.choices[0] && response.choices[0].text) || ""),
                _chatModelCode
            );
            replyText = rawModelReply;

            // Re-attach any active Section 5 assistant prefill prefix before parsing.
            const _activePrefill = messages.length > 0 && messages[messages.length - 1].role === 'assistant'
                ? String(messages[messages.length - 1].content || "")
                : "";
            if (_activePrefill === '⟅THOUGHT:' && !/^\s*⟅\s*THOUGHT/i.test(replyText)) {
                replyText = "⟅THOUGHT:" + replyText;
            } else if (_activePrefill === '【' && !/^\s*【/.test(replyText)) {
                replyText = "【" + replyText;
            } else if (_activePrefill.startsWith(BLURB_OPEN) && !useFrozenThought && !replyText.trimStart().startsWith(BLURB_OPEN)) {
                replyText = _activePrefill + replyText;
            }
            const rawParserInput = replyText;
            replyText = replyText.trim();

            // Group: extract sender name from RAW model output (with prefill re-attached) BEFORE CoT stripping.
            // Accepts 【Name】, [Name], **Name**:, Name (HH:MM):, or Name: either before or after ⟅THOUGHT:⟆.
            let _leadBeforeCot: { speaker: string; matchLen: number; explicitBracket: boolean } | null = null;
            if (contact.isGroup && !replyAsPersona) {
                const _rawNoThink = rawParserInput
                    .replace(/<(think|thinking|reasoning|redacted_thinking)>[\s\S]*?<\/\1>/gi, "")
                    .replace(/^[\s\S]*<\/(?:think|thinking|reasoning|redacted_thinking)>/i, "")
                    .trim();
                _leadBeforeCot = _extractLeadingGroupHeader(_rawNoThink);
                if (_leadBeforeCot) {
                    _preCoTSenderName = _leadBeforeCot.speaker;
                } else {
                    const _thoughtCloseIdx = _rawNoThink.indexOf('⟆');
                    if (_thoughtCloseIdx !== -1) {
                        const _rawAfterThought = _rawNoThink.slice(_thoughtCloseIdx + 1);
                        _leadBeforeCot = _extractLeadingGroupHeader(_rawAfterThought);
                        if (_leadBeforeCot) _preCoTSenderName = _leadBeforeCot.speaker;
                    }
                }
            }

            const _cotParsed = parseCoTFromModelReply(replyText, { enableCoT, useFrozenThought });
            if (!useFrozenThought && _cotParsed.thought) extractedThought = _cotParsed.thought;
            replyText = _cotParsed.message;
            _partialCotFallbackUsed = _cotParsed.partialFallback;
            const _leadAfterCot = (contact.isGroup && !replyAsPersona) ? _extractLeadingGroupHeader(replyText) : null;
            if (_leadAfterCot && !_preCoTSenderName) _preCoTSenderName = _leadAfterCot.speaker;

            // Before anything is split into bubbles: remove reasoning that
            // leaked, and cut the reply where the model starts writing YOUR side.
            replyText = scrubLeakedReasoning(replyText);
            if (!replyAsPersona) {
                replyText = truncateAtSpeaker(replyText, [
                    currentPersonaName, cleanNameForContext(currentPersonaName),
                    await resolveDisplayName(PROTAGONIST_ID)
                ]);
            }
            // Nothing left means the whole reply was reasoning or an invented
            // turn of yours. Roll once more rather than posting an empty bubble.
            if (!replyText.trim() && attempt === 1) {
                api.v1.log(`Chat Sim: reply was only reasoning or the player's own lines, retrying\u2026 (max_tokens ${chatParams.max_tokens}). Raw model output:\n${String(rawModelReply).slice(0, 700)}`);
                chatParams.max_tokens = Math.round(Number(chatParams.max_tokens || 200) * 1.6);
                continue;
            }
            // What the reply looked like before speaker headers and names are
            // stripped. If that stripping leaves nothing, this is salvaged.
            // 8.58.3: a model copying the chat can answer with "[ Narration: ... ]"
            // lines. The header clean-up below cut those in half (it took the
            // "[ Narration:" off one and left the "]"), so turn them into the
            // blurb marker first; they become a blurb further on.
            // 8.66.0: a SCENE line updates the scene card and never reaches the chat.
            // 9.1.11: what it set, for a MODE line in the same reply (setChatSceneMode).
            // Scene card, narrative wearing and hex writes wait until final commit so swipes/retries/rejected replies never mutate state.
            var _sceneGiven = { placeGiven: false, presentGiven: false };
            var _pendingScenePatch: Partial<SceneCard> | null = null;
            var _pendingSceneWearing = "";
            try {
                const _sm = extractSceneMarker(replyText);
                if (_sm.text !== replyText) {
                    replyText = _sm.text;
                    if (_sm.patch && !contact.isGroup && roleplayOn(contact)) {
                        const _card = await getSceneCard(threadId);
                        if (_card.auto) {
                            _pendingScenePatch = _sm.patch;
                            _sceneGiven = { placeGiven: !!_sm.patch.place, presentGiven: !!_sm.patch.present };
                        }
                        // 9.1.5: zero-token outfit sync; this turn then skips the extractor.
                        if (_sm.patch.wearing) {
                            _pendingSceneWearing = _sm.patch.wearing;
                        }
                    }
                }
            } catch (e) { /* never let the card break a reply */ }
            // 9.1.7: the streamer ends a live stream in the room (stream-bus.ts). The marker never reaches the chat.
            if (/\u27eaSTREAM_END/.test(replyText)) {
                replyText = replyText.replace(/[ \t]*\u27eaSTREAM_END\u27eb?[ \t]*/g, " ").replace(/[ \t]+\n/g, "\n").trim();
                _streamEndAsked = true;
            }
            // 9.1.10: "MODE: in person" / "MODE: texting". Taken out here; the switch
            // happens once the reply is saved, so it lands after their message.
            var _modeSwitchVar: boolean | null = null;
            var _leaveVar = false;
            // 9.1.10: "HEX BROKEN": a hex's break condition happened. Ends every
            // active hex in this chat that has one (the character, group members, you).
            var _hexBrokenIds: string[] = [];
            try {
                const _hb = extractHexBrokenMarker(replyText);
                if (_hb.broken) {
                    replyText = _hb.text;
                    const _cands = [...(contact.isGroup ? (contact.memberIds || []) : [contactId]), currentPersonaId];
                    for (const _id of Array.from(new Set(_cands))) {
                        const _hx = await getHex(_id);
                        if (hexIsActive(_hx) && _hx.breakWhen.trim()) _hexBrokenIds.push(_id);
                    }
                }
            } catch (e) { /* never block a reply */ }
            try {
                if (!contact.isGroup && !replyAsPersona && contactId !== LOCATION_CHAT_ID && await getRpSwitch("rp_npc_leave")) {
                    const _lm = extractLeaveMarker(replyText);
                    if (_lm.leave) { replyText = _lm.text; _leaveVar = true; }
                }
            } catch (e) { /* never block a reply */ }
            // 9.1.12: "CALL: declined", "CALL: no answer" and "CALL: ended". On a call, LEAVE means ended.
            var _callAction: CallAction | null = null;
            if (_call) {
                const _cm = extractCallMarker(replyText);
                replyText = _cm.text;
                const _asked = _cm.action || (_leaveVar ? "ended" : null);
                _leaveVar = false;
                if (_asked && !replyAsPersona && !_alt) {
                    if (_call.state === "live") _callAction = await getRpSwitch("rp_npc_leave") ? "ended" : null;
                    else _callAction = _asked === "ended" && !spokenReplyText(replyText) ? "declined" : _asked;
                }
                if (_callAction === "no_answer") replyText = "";
            }
            try {
                const _mm = extractModeMarker(replyText);
                if (_mm.text !== replyText) {
                    replyText = _mm.text;
                    if (_mm.inPerson !== null && _mm.inPerson !== _inPersonTx && !contact.isGroup && !replyAsPersona
                        && contactId !== LOCATION_CHAT_ID && await getRpSwitch("rp_npc_scene")) _modeSwitchVar = _mm.inPerson;
                }
            } catch (e) { /* never block a reply */ }
            // 9.0.1: a hex they cast on you.
            var _hexCastVar: { text: string; source: string } | null = null;
            var _pendingHexPatch: any = null;
            var _pendingHexLog = "";
            try {
                const _hx = extractHexMarker(replyText);
                if (_hx.text !== replyText) {
                    replyText = _hx.text;
                    if (_hx.cast && !contact.isGroup && roleplayOn(contact) && !replyAsPersona && !_call
                        && await getRpSwitch("rp_npc_hex") && !hexIsActive(await getHex(currentPersonaId))) {
                        const _durIdx = _hx.cast.lasts === null ? 0 : _hx.cast.lasts === 5 ? 1 : 2;
                        _pendingHexPatch = {
                            facts: _hx.cast.change, looks: _hx.cast.looks, casterId: contactId, cause: `c:${contactId}`,
                            awareness: "aware", othersNotice: true, durIdx: _durIdx, left: _hx.cast.lasts, wornOff: false,
                            creepIdx: 0, creepStep: 0, creepCount: 0
                        };
                        const _meName = await resolveDisplayName(currentPersonaId);
                        _hexCastVar = {
                            text: `${contact.displayName} has hexed ${_meName}: ${_hx.cast.change}${_hx.cast.lasts ? ` (wears off after ${_hx.cast.lasts} of their replies)` : ""}.`,
                            source: contact.displayName
                        };
                        _pendingHexLog = `[Hex] ${contact.displayName} cast a hex on ${_meName}: ${_hx.cast.change}`;
                    }
                }
            } catch (e) { /* never let a hex break a reply */ }
            replyText = replyText.replace(/(^|\n)[ \t]*\[\s*Narration[^:\]\n]*:\s*([^\]\n]*?)\s*\]?[ \t]*(?=\n|$)/gi,
                (m: string, lead: string, inner: string) => String(inner || "").trim() ? `${lead}\u27ea${String(inner).trim()}\u27eb` : m);
            // 9.1.12: a text sent with a declined call is a normal text, without a photo.
            if (_call) replyText = _callAction === "declined" ? stripImagePromptsForNoImages(replyText) : spokenReplyText(replyText);
            if (_callAction && !replyText.trim()) break;   // the line alone is the answer: no second try
            const _preStripReply = replyText;

            if (isXialongModelCode(_chatModelCode)) {
                const _before = replyText;
                replyText = normalizeXialongImagePrompt(replyText, _xialongPromptNames);
                replyText = capXialongReplyLength(replyText, ctx.groupMultiReply ? 6 : pickXialongMessageCount(userMessage));
                // The raw reply, whenever it carried a prompt — the one thing
                // needed to diagnose a picture that still comes out wrong.
                if (/rating\s*:/i.test(_before) || /[\u2997\u27ec]/.test(_before)) {
                    api.v1.log("Chat Sim [Xialong image] raw:\n" + _before + "\n--- normalised:\n" + replyText);
                }
            }

            if (isXialongModelCode(_chatModelCode) && !ctx.groupMultiReply) {
                const _knownSpeakers = _xialongKnownSpeakers;
                // 9.1.11: who must not speak here. In a message for your persona, that is everybody else.
                const _personaNames = (replyAsPersona
                    ? _xialongKnownSpeakers.filter(n => !xialongSpeakerNameMatches(n, [currentPersonaName]))
                    : [currentPersonaName, cleanNameForContext(currentPersonaName), await resolveDisplayName(PROTAGONIST_ID)]
                ).filter(Boolean);
                replyText = stripLeadingBracketArtifact(replyText, _knownSpeakers);
                const _parsedSegs = parseXialongMessengerSpeakerSegments(replyText, _knownSpeakers);
                if (_parsedSegs && _parsedSegs.length >= 2) {
                    const _filtered = filterXialongSpeakerQueue(_parsedSegs, _personaNames);
                    if (_filtered.removedCount > 0) {
                        logXialongChainTrimRawReply(rawModelReply, _filtered.removedCount, _filtered.reasonLabels);
                    }
                    if (_filtered.firstIsPlayer) {
                        _xialongChainRejected = true;
                        replyText = "";
                        if (attempt === 2) {
                            api.v1.ui.toast(replyAsPersona ? "Could not generate messages: the reply is from someone else." : "Could not generate messages: chain starts with player reply.", { type: "warning" });
                        }
                    } else if (_filtered.segments.length >= 2) {
                        if (_filtered.removedCount > 0) {
                            api.v1.ui.toast(
                                `Removed ${_filtered.removedCount} message(s) from chain: ${_filtered.reasonLabels.join(", ")}.`,
                                { type: "info" }
                            );
                        }
                        _xialongSpeakerQueue = _filtered.segments;
                        api.v1.ui.toast(
                            `Xialong generated ${_filtered.segments.length} glued messages; delivering separately.`,
                            { type: "info" }
                        );
                        rawModelReplyAccepted = rawModelReply;
                        rawParserInputAccepted = rawParserInput;
                        _partialCotFallbackAccepted = _partialCotFallbackUsed;
                        break;
                    } else if (_filtered.segments.length === 1) {
                        if (_filtered.removedCount > 0) {
                            api.v1.ui.toast(
                                `Removed ${_filtered.removedCount} message(s) from chain: ${_filtered.reasonLabels.join(", ")}.`,
                                { type: "info" }
                            );
                        }
                        replyText = _filtered.segments[0].text;
                        if (contact.isGroup && !replyAsPersona) {
                            _xialongForcedSpeaker = _filtered.segments[0].speaker;
                        }
                    } else {
                        _xialongChainRejected = true;
                        replyText = "";
                        if (attempt === 2) {
                            api.v1.ui.toast(
                                `Could not generate messages. Removed ${_filtered.removedCount} from chain: ${_filtered.reasonLabels.join(", ")}.`,
                                { type: "warning" }
                            );
                        }
                    }
                } else if (_parsedSegs && _parsedSegs.length === 1) {
                    if (xialongSpeakerNameMatches(_parsedSegs[0].speaker, _personaNames)) {
                        _xialongChainRejected = true;
                        replyText = "";
                        if (attempt === 2) {
                            api.v1.ui.toast(replyAsPersona ? "Could not generate messages: the reply is from someone else." : "Could not generate messages: reply is from player.", { type: "warning" });
                        }
                    } else {
                        replyText = _parsedSegs[0].text;
                        if (contact.isGroup && !replyAsPersona) {
                            _xialongForcedSpeaker = _parsedSegs[0].speaker;
                        }
                    }
                } else {
                    replyText = stripXialongLeakedSpeakerMarkers(replyText, _knownSpeakers);
                }
            }

            if (_xialongChainRejected) {
                if (attempt === 1) api.v1.log("Chat Sim: Xialong chain rejected, retrying…");
                continue;
            }

            replyText = stripWrappingQuotes(replyText);

            if (ctx.groupMultiReply && !replyAsPersona) {
                const _parsedMulti = _parseMultiGroupSpeakerSegments(replyText);
                if (_parsedMulti.firstIsPlayer) {
                    _groupFailReason = "Role error: Please regenerate the message.";
                    if (attempt === 1) {
                        _appendRetryReminder(`[ Your last try replied as ${currentPersonaName}. Start each character's reply on a new line with 【Name】 using 1 to ${Math.min(MAX_MULTI_GROUP_REPLIES, _availableMembers.length)} of: ${_availableMemberNames}. Never reply as ${currentPersonaName}. ]`);
                        continue;
                    }
                    _finalGroupFailureToast = _groupFailReason;
                    replyText = "";
                } else if (_parsedMulti.segments.length === 0) {
                    _groupFailReason = "Role error: Missing 【Name】 header in group reply.";
                    if (attempt === 1) {
                        _appendRetryReminder(`[ Start each character's reply on a new line with 【Name】 using 1 to ${Math.min(MAX_MULTI_GROUP_REPLIES, _availableMembers.length)} of: ${_availableMemberNames}. Never reply as ${currentPersonaName}. ]`);
                        continue;
                    }
                    _finalGroupFailureToast = _groupFailReason;
                    replyText = "";
                } else {
                    _multiGroupSegments = _parsedMulti.segments;
                    finalText = _parsedMulti.segments[0].text;
                    acceptedGroupSenderId = _parsedMulti.segments[0].senderId;
                    rawModelReplyAccepted = rawModelReply;
                    rawParserInputAccepted = rawParserInput;
                    _partialCotFallbackAccepted = _partialCotFallbackUsed;
                    break;
                }
            } else if (!contact.isGroup) {
                 const _stripName = replyAsPersona ? currentPersonaName : contactName;
                 const prefixRegex = new RegExp(`^\\s*${escapeRegExp(_stripName)}[:：]\\s*`, 'i');
                 const prefixTimeRegex = new RegExp(`^\\s*${escapeRegExp(_stripName)}\\s*\\(\\d{1,2}:\\d{2}\\)\\s*[:：]\\s*`, 'i');
                 const prefixSquareRegex = new RegExp(`^\\s*\\[\\s*${escapeRegExp(_stripName)}\\s*(?:\\(\\d{1,2}:\\d{2}\\))?\\s*[:：]?\\s*\\]\\s*`, 'i');
                 replyText = replyText.replace(prefixSquareRegex, '').replace(prefixTimeRegex, '').replace(prefixRegex, '');
            } else if (!replyAsPersona) {
                 const allNamesAndKeys = new Set<string>();
                 allNamesAndKeys.add(currentPersonaName);
                 groupMembersInfo.forEach(m => {
                     allNamesAndKeys.add(m.name);
                     allNamesAndKeys.add((freshState.contacts.find(c => c.lorebookId === m.id)?.displayName || "").trim() || m.name);
                     _speakerKeys(m).forEach(k => allNamesAndKeys.add(k));   // 9.1.11: only keys that are names
                 });
                 
                 let earliestTruncation = replyText.length;
                 
                 for (const alias of allNamesAndKeys) {
                     const searchRegexes = [
                         new RegExp(`\\n\\s*【\\s*${escapeRegExp(alias)}\\s*[:：]?\\s*】`, 'i'),
                         new RegExp(`\\n\\s*\\[\\s*${escapeRegExp(alias)}\\s*(?:\\(\\d{1,2}:\\d{2}\\))?\\s*[:：]?\\s*\\]`, 'i'),
                         new RegExp(`\\n\\s*\\*?\\*?${escapeRegExp(alias)}\\*?\\*?\\s*[:：]`, 'i'),
                         new RegExp(`\\n\\s*\\*?\\*?${escapeRegExp(alias)}\\*?\\*?\\s*\\(\\d{1,2}:\\d{2}\\)\\s*[:：]`, 'i'),
                         new RegExp(`\\n\\s*\\*?\\*?${escapeRegExp(alias)}\\*?\\*?\\s*\\n`, 'i')
                     ];
                     for (const rx of searchRegexes) {
                         const rxMatch = replyText.match(rx);
                         if (rxMatch && rxMatch.index !== undefined && rxMatch.index > 0) {
                             if (rxMatch.index < earliestTruncation) earliestTruncation = rxMatch.index;
                         }
                     }
                 }
                 
                 if (earliestTruncation < replyText.length) {
                     replyText = replyText.substring(0, earliestTruncation).trim();
                 }

                 // Remove leaked speaker headers from body while preserving actual content.
                 // Handles variants like "【Name】", "Name:", "**Name**:".
                 const _allAliases = Array.from(allNamesAndKeys).map(a => a.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
                 if (_allAliases.length > 0) {
                     const _aliasRx = _allAliases.map(a => escapeRegExp(a)).join('|');
                     const _leadBracket = new RegExp(`^(?:\\s*【\\s*(?:${_aliasRx})\\s*[:：]?\\s*】\\s*)+`, 'i');
                     const _leadSquare = new RegExp(`^(?:\\s*\\[\\s*(?:${_aliasRx})\\s*(?:\\(\\d{1,2}:\\d{2}\\))?\\s*[:：]?\\s*\\]\\s*)+`, 'i');
                     const _leadColon = new RegExp(`^(?:\\s*(?:\\*\\*)?(?:${_aliasRx})(?:\\*\\*)?\\s*(?:\\(\\d{1,2}:\\d{2}\\))?\\s*[:：]\\s*)+`, 'i');
                     const _lineBracket = new RegExp(`(?:\\n|^)\\s*【\\s*(?:${_aliasRx})\\s*[:：]?\\s*】\\s*(?=\\n|$)`, 'gi');
                     const _lineSquare = new RegExp(`(?:\\n|^)\\s*\\[\\s*(?:${_aliasRx})\\s*(?:\\(\\d{1,2}:\\d{2}\\))?\\s*[:：]?\\s*\\]\\s*(?=\\n|$)`, 'gi');
                     const _lineColon = new RegExp(`(?:\\n|^)\\s*(?:\\*\\*)?(?:${_aliasRx})(?:\\*\\*)?\\s*(?:\\(\\d{1,2}:\\d{2}\\))?\\s*[:：]\\s*(?=\\n|$)`, 'gi');
                     replyText = replyText
                         .replace(_leadBracket, '')
                         .replace(_leadSquare, '')
                         .replace(_leadColon, '')
                         .replace(_lineBracket, '\n')
                         .replace(_lineSquare, '\n')
                         .replace(_lineColon, '\n')
                         .replace(/\n{3,}/g, '\n\n')
                         .trim();
                 }
                 // 9.1.12: also strip a matched leading header whose alias resolved via prefix/contact fallback.
                 const _extraLead = _extractLeadingGroupHeader(replyText);
                 if (_extraLead && (_resolveGroupSender(_extraLead.speaker).ok || _isPlayerSpeakerName(_extraLead.speaker))) {
                     replyText = replyText.slice(_extraLead.matchLen).trim();
                 }
            } else if (replyAsPersona) {
                const _personaBracket = new RegExp(`^\\s*【\\s*${escapeRegExp(currentPersonaName)}\\s*】\\s*`, 'i');
                const _personaColon = new RegExp(`^\\s*${escapeRegExp(currentPersonaName)}[:：]\\s*`, 'i');
                replyText = replyText.replace(_personaBracket, '').replace(_personaColon, '').trim();
            }

            if (isXialongModelCode(_chatModelCode) && replyText.trim()) {
                replyText = stripLeadingBracketArtifact(replyText, _xialongKnownSpeakers);
            }

            // The clean-up above removed everything from a reply that had text
            // in it (8.30.1). Use the text with only its leading header removed,
            // rather than throwing the reply away and reporting "did not reply".
            if (!replyText.trim() && _preStripReply.trim()) {
                const _salvaged = salvageStrippedReply(_preStripReply, [currentPersonaName, contactName, ...groupMembersInfo.map(m => m.name)]
                    .filter(n => n && !(replyAsPersona && n === currentPersonaName)));
                api.v1.log(`Chat Sim: clean-up emptied a reply (attempt ${attempt}). Before clean-up:\n${_preStripReply.slice(0, 500)}\n--- kept:\n${_salvaged.slice(0, 300) || "(nothing: it was only a speaker header)"}`);
                if (_salvaged) replyText = _salvaged;
            }
            if (!replyText.trim()) {
                api.v1.log(`Chat Sim: empty reply on attempt ${attempt} (max_tokens ${chatParams.max_tokens}). Raw model output:\n${String(rawModelReply).slice(0, 700)}`);
                // A reply that is only a thought or a header usually ran out of
                // room before the message itself. Give the second try more.
                if (attempt === 1) chatParams.max_tokens = Math.round(Number(chatParams.max_tokens || 200) * 1.6);
            }

            // Xialong leash: a broken first try is retried once with a note
            // saying what went wrong; a broken second try is cleaned instead.
            if (isXialongModelCode(_chatModelCode) && replyText.trim() && !contact.isGroup) {
                const _others = [replyAsPersona ? contactName : currentPersonaName, replyAsPersona ? currentPersonaName : contactName].filter(Boolean);
                const _problems = xialongReplyProblems(replyText, _others);
                if (_problems.length && attempt === 1) {
                    api.v1.log(`Chat Sim: Xialong reply broke the format (${_problems.join("; ")}), retrying. Reply was:\n${replyText.slice(0, 400)}`);
                    const _li = messages.length - 1;
                    const _lm: any = messages[_li];
                    if (_lm && _lm.role === "assistant") messages.pop();
                    const _li2 = messages.length - 1;
                    messages[_li2] = { ...messages[_li2], content: `${messages[_li2].content || ""}\n\n[ Your last try was thrown away because ${_problems.join(", and ")}. Write only ${replyAsPersona ? currentPersonaName : contactName}'s text message, in character. ]` };
                    continue;
                }
                if (_problems.length) {
                    const _clean = scrubXialongReply(replyText, _others);
                    if (_clean.trim()) replyText = _clean;
                }
            }

            // 9.1.12: validate group speaker inside the retry loop so format misses auto-retry once.
            if (contact.isGroup && !replyAsPersona && !_xialongSpeakerQueue && replyText.trim()) {
                const candidateSpeaker = (_xialongForcedSpeaker || (_leadBeforeCot ? _leadBeforeCot.speaker : "") || (_leadAfterCot ? _leadAfterCot.speaker : "") || "").trim();
                if (lockedGroupSpeakerId) {
                    if (candidateSpeaker && _isPlayerSpeakerName(candidateSpeaker)) {
                        _groupFailReason = "Role error: Please regenerate the message.";
                        if (attempt === 1) {
                            api.v1.log(`[GroupRoleDebug] Locked-speaker reply impersonated player on attempt 1, retrying…`);
                            _appendRetryReminder(`[ Your last try replied as ${currentPersonaName}. Reply in character instead. ]`);
                        }
                    } else {
                        _resolvedGroupSenderId = lockedGroupSpeakerId;
                    }
                } else {
                    if (candidateSpeaker) {
                        if (_isPlayerSpeakerName(candidateSpeaker)) {
                            _groupFailReason = "Role error: Please regenerate the message.";
                            if (attempt === 1) {
                                api.v1.log(`[GroupRoleDebug] Reply impersonated player ("${candidateSpeaker}") on attempt 1, retrying…`);
                                _appendRetryReminder(`[ Your last try replied as ${currentPersonaName}. Reply as one of: ${_availableMemberNames}. Start with 【Name】 then their message. ]`);
                            }
                        } else {
                            const _res = _resolveGroupSender(candidateSpeaker);
                            if (_res.ok) {
                                _resolvedGroupSenderId = _res.senderId;
                            } else {
                                _groupFailReason = `Role error: Unknown speaker in 【${candidateSpeaker}】 header.`;
                                if (attempt === 1) {
                                    api.v1.log(`[GroupRoleDebug] Unknown speaker "${candidateSpeaker}" on attempt 1, retrying…`);
                                    _appendRetryReminder(`[ Your last try used an unknown speaker "${candidateSpeaker}". Start with 【Name】 using one of: ${_availableMemberNames}, then their message. ]`);
                                }
                            }
                        }
                    } else {
                        _groupFailReason = "Role error: Missing 【Name】 header in group reply.";
                        if (attempt === 1) {
                            api.v1.log(`[GroupRoleDebug] Missing speaker header on attempt 1, retrying…`);
                            _appendRetryReminder(`[ Your last try had no speaker name. Start with 【Name】 using one of: ${_availableMemberNames}, then their message. ]`);
                        }
                    }
                }
                if (_groupFailReason) {
                    if (attempt === 1) continue;
                    api.v1.log("[GroupRoleDebug] " + _groupFailReason + " Raw model reply:\n" + (rawModelReply || "<empty>"));
                    api.v1.log("[GroupRoleDebug] Raw parser input:\n" + (rawParserInput || "<empty>"));
                    _finalGroupFailureToast = _groupFailReason;
                    replyText = "";
                }
            }

            if (replyText.trim()) {
                // Strip leading whitespace (1–2 spaces) from each line — model sometimes adds indent
                finalText = replyText.replace(/^[ \t]{1,2}/gm, '');
                acceptedGroupSenderId = _resolvedGroupSenderId;
                rawModelReplyAccepted = rawModelReply;
                rawParserInputAccepted = rawParserInput;
                _partialCotFallbackAccepted = _partialCotFallbackUsed;
                break;
            } else if (!_groupFailReason && attempt === 1) {
                api.v1.log("Chat Sim: Character thought but did not reply. Auto-retrying...");
            }
        }

        const _repliesToCommit: Array<{ text: string; forcedSpeaker?: string; resolvedSenderId?: string; attachThought: boolean }> = [];
        if (_multiGroupSegments && _multiGroupSegments.length > 0) {
            for (const seg of _multiGroupSegments) {
                _repliesToCommit.push({
                    text: seg.text,
                    resolvedSenderId: seg.senderId,
                    attachThought: _repliesToCommit.length === 0
                });
            }
        } else if (_xialongSpeakerQueue && _xialongSpeakerQueue.length > 0) {
            for (const seg of _xialongSpeakerQueue) {
                _repliesToCommit.push({
                    text: seg.text,
                    forcedSpeaker: contact.isGroup ? seg.speaker : undefined,
                    attachThought: _repliesToCommit.length === 0
                });
            }
        } else if (finalText) {
            _repliesToCommit.push({
                text: finalText,
                forcedSpeaker: contact.isGroup ? _xialongForcedSpeaker : undefined,
                attachThought: true
            });
        }

        if (await _callGone()) return;
        // 9.1.11: both tries were empty. A swipe and a refused Xialong reply have their own notice.
        if (!_repliesToCommit.length && _finalGroupFailureToast && !_alt && !_isBackgroundActivity && idleToken === undefined) {
            api.v1.ui.toast(_finalGroupFailureToast, { type: "warning" });
            return;
        }
        if (!_repliesToCommit.length && !_callAction && !_xialongChainRejected && !_alt && !_isBackgroundActivity && idleToken === undefined) {
            api.v1.ui.toast(replyAsPersona ? "Could not generate a persona message." : extractedThought ? "Character thought, but did not reply." : "No reply came. Try again.", { type: "warning" });
        }

        // 9.1.11: what SCENE, HEX, LEAVE, MODE and HEX BROKEN do. Runs only on final accepted replies.
        const _applyReplyMarkers = async () => {
            let _wornBefore = "";
            if (_pendingSceneWearing) { try { _wornBefore = (await getSceneCard(threadId)).wearing; } catch { } }
            if (_pendingScenePatch) {
                try {
                    const _card = await getSceneCard(threadId);
                    if (_card.auto) {
                        await saveSceneCard(threadId, { ..._card, ..._pendingScenePatch });
                        api.v1.log(`[Scene] updated: ${Object.keys(_pendingScenePatch).map(k => k + " \u2192 " + (_pendingScenePatch as any)[k]).join("; ")}`);
                    }
                } catch (e) { /* never let the card break a reply */ }
            }
            if (_pendingSceneWearing) {
                void applySceneWearingToNarrative(contactId, _pendingSceneWearing, _wornBefore).catch(() => {});
            }
            if (_pendingHexPatch) {
                try {
                    await setHex(currentPersonaId, _pendingHexPatch);
                    if (_pendingHexLog) api.v1.log(_pendingHexLog);
                } catch (e) { /* never let a hex break a reply */ }
            }
            for (const _bid of _hexBrokenIds) {
                try {
                    const _hx = await getHex(_bid);
                    await endHex(_bid, `broken: ${_hx.breakWhen.trim()}`);
                    api.v1.ui.toast(`The hex on ${await resolveDisplayName(_bid)} is broken.`, { type: "info" });
                } catch (e) { }
            }
            if (_leaveVar) {
                try { await leaveChatAsThem(contactId, threadId); api.v1.log(`[Leave] ${contactName} left the chat`); } catch (e) { }
            } else if (_modeSwitchVar !== null) {
                try {
                    await setChatSceneMode(contactId, _modeSwitchVar, _sceneGiven, currentPersonaId);
                    api.v1.log(`[Scene] ${contactName} took the chat ${_modeSwitchVar ? "in person" : "back to texting"}`);
                } catch (e) { /* the reply is saved either way */ }
            }
        };

        // 9.1.12: they declined, did not answer or hung up without a word. The end line is the whole reply.
        if (_call && _callAction && !_repliesToCommit.length) {
            const _cs = await getChatState();
            if (_replaceMsgId) { await takeOutReplacedMessage(_cs, threadId, _replaceMsgId, currentPersonaId, contactId, false); _replaceMsgId = ""; _redoMsgId = null; }
            const _endLine = makeCallEndLine(_cs, contactId, _call, _callAction === "ended" ? "hangup" : _callAction, "them", { id: "", by: contactId });
            _cs.threads[threadId] = [...(_cs.threads[threadId] || []), _endLine];
            await saveChatState(_cs, { fastPath: true });
            // Nobody said a word on a declined or missed call, so a Director note or beat for
            // "the next message" waits for the next reply.
            if (_callAction === "ended") await runReplyCommits(_commits, _endLine.id);
            await _applyReplyMarkers();
            void noteChannelChange(contactId, threadId, { personaId: currentPersonaId });
            return true;
        }
        // 9.1.12: the reply is heard, not read. A text sent with a declined call is read.
        const _spokenNow = !!_call && _callAction !== "declined";

        let _firstAiTime: string | undefined = undefined;
        for (let _replyIdx = 0; _replyIdx < _repliesToCommit.length; _replyIdx++) {
            if (_replyIdx > 0 && await _callGone()) return _sentOne;
            if (isXialongModelCode(_chatModelCode)) {
                _repliesToCommit[_replyIdx].text = stripLeadingBracketArtifact(
                    _repliesToCommit[_replyIdx].text,
                    _xialongKnownSpeakers
                );
            }
            const _commitItem = _repliesToCommit[_replyIdx];
            if (_replyIdx > 0) {
                const _delayMs = ctx.groupMultiReply
                    ? (contactId === LOCATION_CHAT_ID ? 550 : 750)
                    : xialongMessengerStaggerDelayMs(_repliesToCommit[_replyIdx - 1].text);
                await new Promise<void>(r => api.v1.timers.setTimeout(r, _delayMs));
                if (!_isBackgroundActivity && !onSuccess) await redrawChatIfOpen(contactId);
            }
            finalText = _commitItem.text;
            const _queueForcedSpeaker = _commitItem.forcedSpeaker;
            const _resolvedSegSenderId = _commitItem.resolvedSenderId;
            const _commitAttachThought = _commitItem.attachThought;
            _usedPreCoTSender = false;
            finalSenderId = replyAsPersona ? currentPersonaId : contact.lorebookId;
            finalSenderNameFallback = undefined;

        if (finalText) {
            if (_partialCotFallbackAccepted && _replyIdx === 0) {
                api.v1.ui.toast("Bad formatting. CoT partially extracted.", { type: "warning" });
            }

            let aiTime = undefined;
            // 9.1.11: a swipe is a new version of an old message, so no time passes.
            if (freshState.virtualClock.enabled && !_alt) {
                if (_spokenNow) {
                    // 9.1.12: a call takes the time of its words. Time intervals of 0 stop this clock too.
                    const _cs = await getChatState();
                    const _min = isRetry || replyAsPersona || CLOCK_ADVANCE_POOL.every(v => v === 0) ? 0
                        : callMinutesPassed(_cs.threads[threadId] || [], _call!.id, contactId, finalText);
                    aiTime = _min > 0 ? await advanceClock(_min) : formatClockTime(_cs.virtualClock);
                } else if (ctx.groupMultiReply && _replyIdx > 0) {
                    aiTime = _firstAiTime;
                } else if (_replyIdx > 0) {
                    aiTime = await advanceClock(CLOCK_ADVANCE_POOL[api.v1.random.int(0, CLOCK_ADVANCE_POOL.length - 1)]);
                } else if (!isRetry) {
                    aiTime = await advanceClock(CLOCK_ADVANCE_POOL[api.v1.random.int(0, CLOCK_ADVANCE_POOL.length - 1)]);
                } else {
                    aiTime = formatClockTime(freshState.virtualClock);
                }
            }
            if (_replyIdx === 0) _firstAiTime = aiTime;

            if (contact.isGroup && replyAsPersona) {
                finalSenderId = currentPersonaId;
                finalSenderNameFallback = undefined;
            } else if (contact.isGroup) {
                if (_resolvedSegSenderId) {
                    finalSenderId = _resolvedSegSenderId;
                    finalSenderNameFallback = undefined;
                    _usedPreCoTSender = true;
                } else if (_queueForcedSpeaker) {
                    const _headerNameRaw = _queueForcedSpeaker.trim();
                    const _res = _resolveGroupSender(_headerNameRaw);
                    if (!_res.ok) {
                        finalSenderId = "unknown";
                        finalSenderNameFallback = _res.fallbackName;
                        api.v1.ui.toast(`Role error: Unknown speaker "${_headerNameRaw}".`, { type: "warning" });
                        return;
                    }
                    finalSenderId = _res.senderId;
                    finalSenderNameFallback = undefined;
                    _usedPreCoTSender = true;
                } else if (acceptedGroupSenderId) {
                    finalSenderId = acceptedGroupSenderId;
                    finalSenderNameFallback = undefined;
                    _usedPreCoTSender = true;
                } else if (lockedGroupSpeakerId) {
                    finalSenderId = lockedGroupSpeakerId;
                    finalSenderNameFallback = undefined;
                    _usedPreCoTSender = true;
                } else {
                    api.v1.ui.toast("Role error: Missing 【Name】 header in group reply.", { type: "warning" });
                    return;
                }

                // Role-error guard: if AI replied as the protagonist/player, discard and toast
                if (!replyAsPersona) {
                    const protagonistName = _protagonistNameLower || (await resolveDisplayName(PROTAGONIST_ID) || "Player").trim().toLowerCase();
                    const senderFallbackNorm = _normalizeGroupName(finalSenderNameFallback || "").toLowerCase();
                    const currentPersonaNorm = (currentPersonaName || "").trim().toLowerCase();
                    if (
                        finalSenderId === PROTAGONIST_ID ||
                        finalSenderId === currentPersonaId ||
                        (senderFallbackNorm && (senderFallbackNorm === protagonistName || senderFallbackNorm === currentPersonaNorm))
                    ) {
                        api.v1.ui.toast("Role error: Please regenerate the message.", { type: "warning" });
                        return;
                    }
                }
            }

            // 9.1.12: a PHOTO line becomes the image tags here, in a second AI call (chat-photo-two-step.ts).
            // The tags go in before every clean-up below, as if the reply wrote them.
            var _photoFromStepVar = false;
            if (ctx.photoStep) {
                const _pl = extractPhotoLine(finalText);
                if (_pl.ask) {
                    finalText = _pl.text;
                    if (!(await chatImagesBlocked())) {
                        api.v1.log(`[Photo] two steps${_pl.old ? ", old photo" : ""}: ${_pl.ask}`);
                        const _tags = await writePhotoTags(_pl.ask, finalSenderId, finalText, contactId, threadId, _replaceMsgId || undefined, _pl.old);
                        if (_tags) {
                            finalText = finalText ? `${finalText}\n${_tags}` : _tags;
                            _photoFromStepVar = true;
                        } else {
                            api.v1.ui.toast("The photo could not be made. The message comes without it.", { type: "warning" });
                        }
                    }
                    // A reply that was only the photo, and the photo failed: nothing to save.
                    if (!finalText.trim()) {
                        if (_replyIdx === _repliesToCommit.length - 1) await _applyReplyMarkers();
                        continue;
                    }
                }
            }

            if (await chatImagesBlocked()) {
                const _hadPrompt = /[\u2997\u27ec]|\uFEFF\[/.test(finalText);
                finalText = stripImagePromptsForNoImages(finalText);
                if (_hadPrompt && !finalText.trim()) {
                    api.v1.ui.toast("Reply was only a photo, and images are off. Try again.", { type: "info" });
                    return;
                }
            }

            // 8.53.0: enforce the speaker's texting rules on what they wrote.
            var _replyBlurbVar: { text: string; before: boolean; source: string } | null = null;
            try {
                const _spId = replyAsPersona ? currentPersonaId : (contact.isGroup ? finalSenderId : contact.lorebookId);
                const _spC = (await getChatState()).contacts.find(x => x.lorebookId === _spId);
                if (_spC) {
                    // 8.56.0: narration they wrote becomes a blurb of its own.
                    // 8.71.0: taken out BEFORE the texting rules, so lowercase or
                    // "no full stop" rules are not applied to story narration; and
                    // unmarked narration is only guessed at with "Actions as blurbs" on.
                    // 9.1.12: not on a call. Nobody sees the other end.
                    if (!replyAsPersona && !_call) {
                        const _actOnly = _actOnlyFor === contactId;
                        const _guess = _actOnly || contactId === LOCATION_CHAT_ID || (_spC.narrateActions === true && roleplayOn(_spC));
                        const _xb = extractReplyBlurb(finalText, [String(_spC.displayName || ""), String(_spC.fullName || "").split(",")[0]], _guess);
                        if (_xb) { finalText = _xb.text; _replyBlurbVar = { text: _xb.blurb, before: _xb.before, source: String(_spC.displayName || "Narration") }; }
                        // 9.0.1: with Act, whatever text is left is part of the action too
                        // (a photo prompt, if any, stays with the message).
                        if (_actOnly) {
                            const _cut = finalText.indexOf("\u2997");
                            const _txt = (_cut >= 0 ? finalText.slice(0, _cut) : finalText).replace(new RegExp(`^[ \\t]*${escapeRegExp(String(_spC.displayName || ""))}[ \\t]*:[ \\t]*`, "i"), "").replace(/\*/g, "").replace(/\s+/g, " ").trim();
                            const _img = _cut >= 0 ? finalText.slice(_cut).trim() : "";
                            if (_txt) {
                                const _prev = _replyBlurbVar ? _replyBlurbVar.text : "";
                                _replyBlurbVar = { text: [_prev, _txt].filter(Boolean).join(" "), before: true, source: String(_spC.displayName || "Narration") };
                                finalText = _img;
                            }
                        }
                    }
                    // 9.1.10: the Location Chat is speech out loud, so no emoji, whatever the speaker's rules say.
                    // 9.1.12: the same in person, and speech gets no other texting rule (lowercase, no full stop).
                    const _rules: TextRules = _inPersonTx || _spokenNow ? { emoji: "never" } : effectiveTextRules(_spC, await loreTextFor(_spC.lorebookId));
                    const _before = finalText;
                    finalText = enforceTextRules(finalText, _rules);
                    if (_before !== finalText) api.v1.log(_inPersonTx || _spokenNow ? "[Texting] took emoji out of speech" : `[Texting] applied ${_spC.displayName}'s rules to the reply`);
                    finalText = finalText.replace(/[\u27ea\u27eb]/g, "");
                }
            } catch (e) { /* never block a reply */ }

            if (!finalText.trim() && _replyBlurbVar && _alt) {
                api.v1.ui.toast("The new version was only an action, with no message. Try again.", { type: "info" });
                return;
            }
            if (!finalText.trim() && _replyBlurbVar) {
                if (_replaceMsgId) {
                    const _rs = await getChatState();
                    if (await takeOutReplacedMessage(_rs, threadId, _replaceMsgId, currentPersonaId, contactId, !!_hexCastVar)) await saveChatState(_rs, { fastPath: true });
                }
                const _nid = await insertBlurbMessage(contactId, _replyBlurbVar.text, _replyBlurbVar.source, true, false, true, replyAsPersona ? "" : finalSenderId, "", threadId);
                _sentOne = true;
                if (_replyIdx === 0) await runReplyCommits(_commits, _nid || "");
                if (_hexCastVar) await insertBlurbMessage(contactId, _hexCastVar.text, _hexCastVar.source, true, true, true, finalSenderId, _nid || "", threadId);
                if (_replyIdx === _repliesToCommit.length - 1) {
                    await _applyReplyMarkers();
                    return true;
                }
                continue;
            }
            if (!finalText.trim()) {
                api.v1.ui.toast(replyAsPersona ? "Could not generate a persona message." : "Character thought, but did not reply.", { type: "warning" });
                return;
            }

            // Guard: in GROUP chats only — if the response starts with ⦗ without a "Name: " header,
            // the model forgot to prefix the reply with the character name.
            // In personal chats ⦗ at the start is valid (image prompt with no preceding text).
            // Skip this guard when sender was already resolved via pre-CoT name extraction.
            if (contact.isGroup && !_usedPreCoTSender && finalText.trimStart().startsWith('\u2997')) {
                api.v1.ui.toast("Prompt formatting error. Please retry.", { type: "error" });
                return;
            }

            // Collapse newlines, strip think tags, then mark image prompts for renderer detection.
            // New format uses ⦗⦘ (U+2997/U+2998) — no \uFEFF marker needed.
            // Legacy format uses [ ] — inject \uFEFF before [ for renderer detection.
            // Treat both base (⦗⦘) and char (⟬⟭) blocks as new-format prompts.
            // This ensures bracket repair runs even when model outputs only ⟬...⦘ blocks.
            let _hasNewFormat = finalText.includes('\u2997') || finalText.includes('\u27ec');
            let markedText = finalText
                .replace(/^\n+/, '')
                .replace(/\n{2,}/g, '\n')
                .replace(/<\/think>/gi, '')
                .replace(/<think>[\s\S]*/gi, '')
                .trim();
            // 9.1.11: only a bracket with picture tags. "[seriously]" stays normal text.
            if (!_hasNewFormat) markedText = markedText.replace(/(?<!\uFEFF)\[([^\]]*)/g,
                (m: string, inner: string) => looksLikePictureTags(inner) ? '\uFEFF' + m : m);

            // Strip stray [🖼️ ...] image labels the model may copy from context
            markedText = markedText.replace(/\[\s?🖼️.*\]/gu, '').trim();
            // Strip stray trailing ] after last ⟭
            markedText = markedText.replace(/(\u27ed)\s*\](\s*)$/, '$1$2').trim();

            // Apply per-contact prompt tag filter early, before any bracket-repair logic.
            const _toTagList = (s: string): string[] => parseImagePromptTagList(s);
            const _banTagsRaw = (contact.banTags || "").trim();
            const _findSceneBounds = () => {
                const start = markedText.indexOf('\u2997');
                if (start === -1) return null;
                const end = markedText.indexOf('\u2998', start + 1);
                const firstCharBlock = markedText.indexOf('\u27ec', start + 1);
                const endResolved = end !== -1
                    ? end
                    : (firstCharBlock !== -1 ? firstCharBlock : markedText.length);
                if (endResolved <= start) return null;
                return { start, end, endResolved };
            };
            if (_banTagsRaw) {
                markedText = applyBannedTagsToImagePromptText(markedText, _banTagsRaw);
                if (markedText.includes('\u2997') || markedText.includes('\u27ec')) {
                    _hasNewFormat = true;
                }
            }

            // Apply per-contact force-add image tags (insert into base ⦗⦘ block, or append before first ⟬⟭)
            const _forceTagsRaw = (contact.forceTags || "").trim().replace(/[,\s]+$/, "").trim();
            if (_forceTagsRaw) {
                const _sceneBounds = _findSceneBounds();
                if (_sceneBounds) {
                    const _sceneBodyRaw = markedText.slice(_sceneBounds.start + 1, _sceneBounds.endResolved);
                    const _sceneTags = _toTagList(_sceneBodyRaw);
                    const _sceneTagSet = new Set(_sceneTags.map(t => t.toLowerCase()));
                    for (const _tag of _toTagList(_forceTagsRaw)) {
                        const _key = _tag.toLowerCase();
                        if (!_sceneTagSet.has(_key)) {
                            _sceneTags.push(_tag);
                            _sceneTagSet.add(_key);
                        }
                    }
                    const _before = markedText.slice(0, _sceneBounds.start + 1);
                    const _after = markedText.slice(_sceneBounds.endResolved);
                    const _closer = _sceneBounds.end === -1 ? '\u2998' : '';
                    markedText = _before + _sceneTags.join(', ') + _closer + _after;
                    _hasNewFormat = true;
                }
            }

            // ── Bracket repair (known LLM malformation cases) ────────────────────
            if (_hasNewFormat) {
                markedText = repairImagePromptBrackets(markedText);
            }
            if (markedText.includes('\u2997') || markedText.includes('\u27ec') || markedText.includes('\uFEFF[')) {
                markedText = normalizeModelReplyImagePromptRatings(markedText);
            }

            // Step 1: process ⟬⟭ blocks — ⟨⟩ always preserved; ⦇⦈ brackets stripped/removed per appendLoreTraits
            if (_hasNewFormat && markedText.includes('\u27ec')) {
                const _cleanContacts = (await getChatState()).contacts;
                const _cleanLoreEntries = await getLorebookEntriesBrief();

                markedText = repairCharPromptMissingChevronNames(markedText, {
                    contacts: _cleanContacts,
                    loreEntries: _cleanLoreEntries
                });

                const _cleanLoreKeysById = buildLoreKeysByIdFromEntries(_cleanLoreEntries);

                const _findByName = (nm: string) => {
                    if (!nm) return null;
                    return bestContactForImageName(nm, _cleanContacts, _cleanLoreKeysById);
                };

                markedText = markedText.replace(/(\u27ec)([\s\S]*?)(\u27ed)/g, (_, open, inner, close) => {
                    let cleaned = inner;

                    // Find contact by ⟨Name⟩ to check appendLoreTraits
                    const _nm = cleaned.match(/\u27e8([^\u27e9]*)\u27e9/);
                    const _bc = _nm ? _findByName(_nm[1].trim()) : null;

                    // ⟨⟩ always stays — fullName NOT injected here (Step 5 handles it)

                    // 8.71.0: the trait markers stay in the saved message. The photo
                    // builder honours each person's "append lorebook traits" setting
                    // every time it runs (so switching it later and retrying works),
                    // and reference priority can only weigh traits it can still see.
                    // Only a marker left open or closed on its own is removed.
                    void _bc;
                    {
                        const _o = (cleaned.match(/\u2987/g) || []).length, _c = (cleaned.match(/\u2988/g) || []).length;
                        if (_o !== _c) cleaned = cleaned.replace(/[\u2987\u2988]/g, '');
                    }


                    // Clean dangling commas and double spaces
                    cleaned = cleaned
                        .replace(/ +,/g, ',')
                        .replace(/,(\s*,)+/g, ',')
                        .replace(/ {2,}/g, ' ')
                        .replace(/^[\s,]+/, '')
                        .replace(/[\s,]+$/, '')
                        .trim();

                    return open + cleaned + close;
                });
            }

            // Step 2: ensure ⦗ and ⟬ each start on their own line (no blank lines)
            if (_hasNewFormat) {
                markedText = markedText
                    .replace(/([^\n])\u2997/g, '$1\n\u2997')
                    .replace(/([^\n])\u27ec/g, '$1\n\u27ec')
                    .replace(/\n{2,}/g, '\n')
                    .trim();
            }

            if (idleToken !== undefined && (!_idleActive || _idleContactId !== contactId || _idleRunToken !== idleToken)) {
                return;
            }

            // 9.1.11: a swipe stores only the text. Credits, hexes, leaving, scene changes and
            // notices belong to the first version. New narration is left out, because one
            // version of a message cannot hold a second bubble.
            if (_alt) {
                if (_alt.senderId && finalSenderId !== _alt.senderId) continue;
                _alt.text = markedText;
                if (_commitAttachThought && extractedThought) _alt.thought = extractedThought;
                await runReplyCommits(_commits, _alt.msgId);
                return;
            }

            const aiMsgObj: ChatMessage = {
                id: api.v1.uuid(),
                senderId: finalSenderId,
                senderNameFallback: finalSenderNameFallback,
                text: markedText,
                timestamp: Date.now(),
                displayTime: aiTime,
                ...(_spokenNow ? { callId: _call!.id } : {})
            };
            
            let finalState = await getChatState();
            const _skipGenSafety = await isSpeedOverSafetyEnabled();
            // Guard: if getChatState() returned near-empty defaultState due to a transient
            // storage issue during active generation, re-read through the split-aware loader to recover.
            if (!_skipGenSafety && (finalState.contacts || []).filter((c: any) => c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== SYSTEM_ID).length === 0) {
                const _recoveryState = await getChatState();
                if (_recoveryState && (_recoveryState.contacts || []).filter((c: any) => c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== SYSTEM_ID).length > 0) {
                    finalState = _recoveryState;
                }
            }
            // 9.1.11: the player deleted the contact during the reply, so the chat does not come back.
            const _nowC = finalState.contacts.find(c => c.lorebookId === contactId);
            if (!_nowC || (_nowC.inContacts === false && contact.inContacts !== false)) return;
            // 9.1.11: redo. The old message leaves in the same save that adds the new one.
            if (_replaceMsgId) {
                await takeOutReplacedMessage(finalState, threadId, _replaceMsgId, currentPersonaId, contactId, !!_hexCastVar);
                _replaceMsgId = "";
                _redoMsgId = null;
            }
            const finalHistory = finalState.threads[threadId] || [];
            // 8.56.0: their narration goes in as a blurb, before or after the text.
            const _blurbMsg: ChatMessage | null = _replyBlurbVar ? { id: api.v1.uuid(), senderId: SYSTEM_ID, text: _replyBlurbVar.text, timestamp: Date.now(), displayTime: aiTime, blurb: { source: _replyBlurbVar.source }, replyId: aiMsgObj.id, replyBy: finalSenderId } : null;
            if (_blurbMsg && _replyBlurbVar && _replyBlurbVar.before) finalHistory.push(_blurbMsg);
            // 9.1.12: declined = the end line, then the text. Hung up = the last words, then the end line.
            const _endCall = (reason: CallEndReason) => {
                const _now = readCall(finalHistory, contactId);
                if (_now) finalHistory.push(makeCallEndLine(finalState, contactId, _now, reason, "them", { id: aiMsgObj.id, by: finalSenderId }));
            };
            if (_callAction === "declined" && _replyIdx === 0) _endCall("declined");
            finalHistory.push(aiMsgObj);
            if (_callAction === "ended" && _replyIdx === _repliesToCommit.length - 1) _endCall("hangup");
            if (_blurbMsg && _replyBlurbVar && !_replyBlurbVar.before) finalHistory.push(_blurbMsg);
            if (_hexCastVar) finalHistory.push({ id: api.v1.uuid(), senderId: SYSTEM_ID, text: _hexCastVar.text, timestamp: Date.now(), displayTime: aiTime, blurb: { source: _hexCastVar.source, hex: true }, replyId: aiMsgObj.id, replyBy: finalSenderId });
            if (!_spokenNow) phoneCue("in");
            finalState.threads[threadId] = finalHistory;

            const _finalContact = finalState.contacts.find(c => c.lorebookId === contactId);
            if (finalSenderId !== currentPersonaId && finalSenderId !== SYSTEM_ID && !isRetry) {
                applyRealismCharacterTick(finalState, threadId);
            }
            
            if (_commitAttachThought && extractedThought) {
                // Stored per-thread so thoughts never bleed into other contacts' contexts
                // Clear thought when CoT disabled (removes 💡 from Context Menu)
                if (!enableCoT && finalState.threadThoughts && finalState.threadThoughts[threadId]) {
                    delete finalState.threadThoughts[threadId];
                }
                if (!finalState.threadThoughts) finalState.threadThoughts = {};
                const _tSender = replyAsPersona
                    ? (cleanNameForContext(currentPersonaName) || currentPersonaName)
                    : (finalSenderNameFallback
                        ? (cleanNameForContext(finalSenderNameFallback) || finalSenderNameFallback)
                        : (() => {
                            const _tc = finalState.contacts.find(c => c.lorebookId === finalSenderId);
                            return _tc ? (cleanNameForContext(_tc.displayName) || _tc.displayName) : undefined;
                        })());
                finalState.threadThoughts[threadId] = { thought: extractedThought, sender: _tSender, msgId: aiMsgObj.id };
            }

            // Rare-race guard: block catastrophic thread collapse (e.g. ~100 -> 1 message)
            // caused by transient empty state fallback during generation finalization.
            // Low overhead: extra storage read only when incoming thread is suspiciously tiny.
            if (!_skipGenSafety) {
                const _incomingThreadLen = (finalState.threads[threadId] || []).length;
                if (_incomingThreadLen <= 2) {
                    const _storedState = await getChatState();
                    if (_storedState && _storedState.threads) {
                        const _storedThreadLen = ((_storedState.threads[threadId] || []) as any[]).length;
                        const _drop = _storedThreadLen - _incomingThreadLen;
                        // Strong threshold to avoid false positives on legitimate edits/deletions.
                        if (_storedThreadLen >= 30 && _drop >= 25) {
                            api.v1.ui.toast(
                                `SAVE BLOCKED: Detected abrupt thread shrink (${_storedThreadLen} -> ${_incomingThreadLen}). Please retry generation.`,
                                { type: "error" }
                            );
                            throw new Error(
                                `generateChatReply blocked: catastrophic thread shrink detected (thread=${threadId}, stored=${_storedThreadLen}, incoming=${_incomingThreadLen}).`
                            );
                        }
                    }
                }
            }

            // 9.1.11: before the message is in the chat, so the chat does not make the photo from the raw prompt.
            if (markedText.includes('\u2997') || markedText.includes('\uFEFF[')) _photoPromptsInWork.set(aiMsgObj.id, Date.now());
            await saveChatState(finalState, { fastPath: true });
            _sentOne = true;
            if (_replyIdx === 0) await runReplyCommits(_commits, aiMsgObj.id);
            if (_call) void noteChannelChange(contactId, threadId, { personaId: currentPersonaId });
            // 9.1.7: the reply (and its narration) reaches a live stream in the room.
            void emitLocationChatToStreamr(contactId, [_blurbMsg && _replyBlurbVar && _replyBlurbVar.before ? _blurbMsg : null, aiMsgObj, _blurbMsg && _replyBlurbVar && !_replyBlurbVar.before ? _blurbMsg : null]);
            if (_streamEndAsked) void emitStreamSignOff(finalSenderId, markedText);

            // 9.1.5: phone chats feed the narrative outfit sync (player line + reply,
            // batched with blurbs). Texting-only chats also count background
            // replies: a character texting on their own is often changing clothes.
            try {
                const _rpContact = finalState.contacts.find(c => c.lorebookId === contactId);
                if (_rpContact) {
                    const _isRp = roleplayOn(_rpContact);
                    // 9.1.5: texting chats are always queued for the passage broadcast.
                    // The texting outfit setting is checked when the batch is read.
                    if (_isRp ? !_isBackgroundActivity : true) {
                        const _mode: NarrativeScanMode = _isRp ? "rp" : "texting";
                        if (userMessage && _replyIdx === 0) queueNarrativeOutfitText(contactId, userMessage, _mode, currentPersonaId, _userMsgId);
                        queueNarrativeOutfitText(contactId, markedText, _mode, finalSenderId, aiMsgObj.id);
                    }
                }
            } catch { }

            // Global background incoming-message notice: emit once at the common write path.
            // This covers heart/mentions/Receive/Oopsie/Give A Hand/regular gen when user is off-chat.
            if (finalSenderId !== currentPersonaId && finalSenderId !== SYSTEM_ID && _currentScreen !== contactId) {
                await setNewMessageNotice(contactId, "New Message");
            }

            // Character messages in chats grant Credits.
            if (finalSenderId !== currentPersonaId && finalSenderId !== SYSTEM_ID) {
                await awardClickrPoints(2);
            }

            if (_replyIdx === _repliesToCommit.length - 1) await _applyReplyMarkers();
            if (onSuccess) await onSuccess(contactId, markedText);
            // Story arc: is the current beat done? Every few replies, not awaited.
            if (finalSenderId !== currentPersonaId && finalSenderId !== SYSTEM_ID) {
                void storyArcAfterReply(contactId).catch(() => { });
            }

            // autoViewImage: pre-create img request so TM auto-generates on next scan
            const _autoView = (await getPrefs()).autoViewImage === true;
            if (_autoView && (markedText.includes('\u2997') || markedText.includes('\uFEFF['))) {
                const _senderForImg = finalState.contacts.find(c => c.lorebookId === finalSenderId) || null;
                // Extract raw prompt text (new format: ⦗...⦘...; legacy: [\uFEFF[...])
                let _rawPrompt = "";
                if (markedText.includes('\u2997')) {
                    // Pass the full multi-line block starting from ⦗ — upsertImgRequest will parse it
                    const _pIdx = markedText.indexOf('\u2997');
                    _rawPrompt = markedText.slice(_pIdx);
                } else {
                    const _markerIdx = markedText.indexOf('\uFEFF[');
                    const _openIdx   = _markerIdx + 1;
                    const _closeIdx  = markedText.indexOf(']', _openIdx);
                    _rawPrompt = _closeIdx !== -1
                        ? markedText.slice(_openIdx + 1, _closeIdx).trim()
                        : markedText.slice(_openIdx + 1).trim();
                }
                if (_rawPrompt) {
                    const _senderName = _senderForImg
                        ? (_senderForImg.displayName || await resolveDisplayName(finalSenderId))
                        : await resolveDisplayName(finalSenderId);
                    const _prepared = await prepareChatPhotoPrompt(_rawPrompt, _senderName, markedText, _photoFromStepVar);
                    await upsertImgRequest(aiMsgObj.id, _prepared, lastUsedAspect, false, false, _senderForImg, { chatContactId: contactId });
                }
            }
            _photoPromptsInWork.delete(aiMsgObj.id);

        }
        }

    } catch (err) {
        api.v1.error(`Chat Generation Failed (stage: ${_chatGenStage || "unknown"}):`, err);
        api.v1.ui.toast(/call stack|stack size/i.test(String((err as any)?.message || ""))
            ? `Message failed: this chat has text NovelAI cannot process (stage: ${_chatGenStage || "unknown"}).`
            : /output token budget/i.test(String((err as any)?.message || ""))
                ? "NovelAI's writing allowance for scripts is used up for the moment. Wait a minute and try again."
                : "Connection Error: Message failed to send.", { type: "error" });
    } finally {
        isGeneratingChat = false;
        _forcedGenSenderId = null;
        _redoMsgId = null;
        if (_rewrite) void endReplyRewrite(_rewrite);
        {
            const c = await getAppCache();
            c.chat_sim_typing_for = "";
            delete c.chat_sim_typing_as_persona;
            await saveAppCache(c);
        }
        try {
            await refreshUiAfterGenerationEnded();
        } catch (e) {
            api.v1.error("refreshUiAfterGenerationEnded failed:", e);
        }
        try { await redrawChatIfOpen(contactId); } catch (e) {
            api.v1.error("renderChatWindow recovery after generation failed:", e);
        }
    }
    return _sentOne;
}

