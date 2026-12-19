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
    void emitInRoomRevert(contactId, old.map(m => m.id));
    return true;
}

// 9.1.11: true when a new message (or action) is in the chat. Errors show a toast here and are
// not thrown, so a caller that took Credits for the reply looks at this.
async function generateChatReply(contactId: string, userMessage: string | null, skipAI: boolean = false, isRetry: boolean = false, idleToken?: number, onSuccess?: (contactId: string, messageText: string) => Promise<void> | void, transientInstruction?: string, forceDisableCoT: boolean = false, forceDisableImagePrompt: boolean = false, forceRequireImagePrompt: boolean = false, contextOptions?: ChatContextBuildOptions): Promise<boolean> {
    if (isGeneratingChat) return false;
    let _sentOne = false;
    // 9.1.11: set before the first wait, or a fast second tap on Send starts a second reply.
    isGeneratingChat = true;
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
    } catch (e) { isGeneratingChat = false; throw e; }
    _chatGenStage = "prepare";
    const _isBackgroundActivity = contextOptions?.backgroundActivity === true;
    // 9.1.11: redo and swipe (see ChatContextBuildOptions).
    const _alt = contextOptions?.altReply;
    let _replaceMsgId = contextOptions?.replaceMsgId || "";
    if (_replaceMsgId) _redoMsgId = _replaceMsgId;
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
        try { _forcedGenSenderId = await pickGroupSpeakerId(contactId, userMessage); } catch (e) { _forcedGenSenderId = null; }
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

        // 8.56.0: narrate toggle: what you send is posted as a blurb, and the
        // character(s) then respond to it as something that happened.
        const _cmode = _composeMode.get(contactId) || "say";
        // 8.71.0: "me:" and "re:" directives keep working in Do and Narrate.
        if (userMessage && _cmode !== "say" && !/^\s*[\[{]/.test(userMessage) && !/^\s*(?:me|re)\s*:/i.test(userMessage)) {
            if (_cmode === "do") {
                const _pc = tempState.contacts.find(c => c.lorebookId === tempState.currentPersonaId);
                const _pn = _pc?.displayName || await resolveDisplayName(tempState.currentPersonaId);
                // 8.67.0: with "actions can fail" on, the outcome is rolled first.
                // 9.1.12: with the AI rating on, the difficulty sets the odds. A trivial action has no roll.
                let _outNote = "";
                let _difficulty: ActionDifficulty | null = null;
                let _doCtx: DoContext | null = null;
                try { _doCtx = await doContext(tempState, threadId, contactId, currentPersonaId, _pn, userMessage); }
                catch (e) { api.v1.log(`[Do] no notes about the characters: ${String((e as any)?.message || e)}`); }
                if (await getRpSwitch("rp_uncertain")) {
                    if (await getRpSwitch("rp_ai_difficulty")) _difficulty = await rateActionDifficulty(_doCtx, _pn, userMessage);
                    if (_difficulty !== "trivial") {
                        const _roll = rollActionOutcome(_difficulty || "normal", await getBaseDifficulty());
                        _outNote = _roll.note;
                        api.v1.ui.toast(`\u{1F3B2} ${_difficulty ? `${_difficulty[0].toUpperCase()}${_difficulty.slice(1)}: ${_roll.label.toLowerCase()}` : _roll.label}`, { type: "info" });
                    }
                }
                const _prose = await actionToProse(_pn, _pc?.gender, userMessage, _outNote, _difficulty !== null, _doCtx);
                await insertBlurbMessage(contactId, _prose, _pn, false);
                // 8.66.0: Do is for one action; the box goes back to Say.
                _composeMode.delete(contactId);
            } else {
                await insertBlurbMessage(contactId, userMessage, "Narration", false);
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
                phoneCue("out");
                const userMsgObj: ChatMessage = {
                    id: api.v1.uuid(),
                    senderId: currentPersonaId,
                    text: userMessage,
                    timestamp: Date.now(),
                    displayTime: displayTime 
                };
                
                const saveState = await getChatState();
                const threadHistory = saveState.threads[threadId] || [];
                threadHistory.push(userMsgObj);
                saveState.threads[threadId] = threadHistory;

                // Auto-return current chat contact/group to online after user sends a message.
                const activeContact = saveState.contacts.find(c => c.lorebookId === contactId);
                if (activeContact) {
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
        if (!_replyAsPersona && (skipAI || _effectiveContactOnline.contactOffline || _reactivatedFromOffline)) {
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

        // Build full context — identical to Context Preview (buildDebugContext)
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
            replyAsPersona
        } = ctx;
        let _trimmedTransientInstruction = (transientInstruction || "").trim();

        // Xialong writes to the end of its budget unless told what a reply is.
        // Short, and said once, because a long rule about length gets copied
        // into long messages.
        try {
            const _gp = await getEffectiveGenParams();
            if (isXialongModelCode(String(_gp.model || ""))) {
                const _lenRule = "[ Real texting: usually ONE short message, sometimes two. "
                    + "Say the one thing, then stop. Never pad, never recap, never write a paragraph. ]";
                _trimmedTransientInstruction = _trimmedTransientInstruction
                    ? `${_trimmedTransientInstruction}\n\n${_lenRule}`
                    : _lenRule;
            }
        } catch (e) { /* a missing rule must never block a reply */ }

        // 9.1.6: in an in-person scene (scene card "together") they speak, so the texting
        // style rule (lowercase, shorthand) is left out and the blurb rule says "out loud".
        // 9.1.6: the location chat is always in person.
        let _inPersonTx = contactId === LOCATION_CHAT_ID;
        try {
            if (!contact.isGroup && roleplayOn(contact)) {
                _inPersonTx = (await getSceneCard(getThreadId(currentPersonaId, contactId, false))).together === true;
            }
        } catch {}
        // How they type. Models write immaculate prose by default, which is
        // wrong for SMS.
        try {
            const _tsRule = _inPersonTx ? "" : textingStyleInstruction(await resolveTextingStyle(contact));
            if (_tsRule) {
                _trimmedTransientInstruction = _trimmedTransientInstruction
                    ? `${_trimmedTransientInstruction}\n\n${_tsRule}`
                    : _tsRule;
            }
        } catch (e) { /* style is a preference, never a blocker */ }
        // 9.1.10: the character may end the conversation (texting only; in person, MODE covers leaving).
        try {
            if (!contact.isGroup && !replyAsPersona && contactId !== LOCATION_CHAT_ID && !_inPersonTx && await getRpSwitch("rp_npc_leave")) {
                const _lvi = leaveInstruction(String(contact.displayName || "They"));
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_lvi}` : _lvi;
            }
        } catch (e) { /* never block a reply */ }
        // 9.1.10: the character may move the chat in person or back to texting
        // (Settings › Roleplay). Works whether or not roleplay is on for this chat.
        try {
            if (!contact.isGroup && !replyAsPersona && contactId !== LOCATION_CHAT_ID && await getRpSwitch("rp_npc_scene")) {
                const _ssi = sceneSwitchInstruction(String(contact.displayName || "They"), await resolveDisplayName(currentPersonaId), _inPersonTx);
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_ssi}` : _ssi;
            }
        } catch (e) { /* never block a reply */ }
        const _commits: ReplyCommits = [];   // what this reply uses up, once it is saved
        // 8.66.0: the scene card, for one-to-one roleplay chats.
        try {
            if (!contact.isGroup && !replyAsPersona && roleplayOn(contact)) {
                const _sc = await syncSceneCardFromLocation(getThreadId(currentPersonaId, contactId, false), contactId, currentPersonaId);
                const _meN = (await getChatState()).contacts.find(x => x.lorebookId === currentPersonaId)?.displayName || await resolveDisplayName(currentPersonaId);
                const _si = sceneCardInstruction(_sc, String(contact.displayName || "They"), String(_meN || "the other person"));
                if (_si) _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_si}` : _si;
                // 8.67.0: "Their move": this one reply is theirs to start.
                if (await getRpSwitch("rp_npc_hex") && !hexIsActive(await getHex(currentPersonaId))) {
                    const _hm = `[ HEX (optional, rare). If it truly fits who ${contact.displayName} is and where the story has gone (magic, a curse, a bargain, a power they have), ${contact.displayName} may cast a hex on ${_meN}. Never out of nowhere, never just because this note exists; most replies have no hex. To cast one, show it happening in the reply and add one last line on its own: HEX: what changes about ${_meN}, in a few words | looks: image tags for how ${_meN} looks now, or none | lasts: 5, 15 or forever. ${_meN} stays an adult. ]`;
                    _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_hm}` : _hm;
                }
                if (_actOnlyFor === contactId) {
                    const _am = `[ ACTION ONLY. ${contact.displayName} does not text in this reply. Write ONLY what ${contact.displayName} physically does right now, in the third person and present tense, as one or two sentences on a single line inside ${BLURB_OPEN} ${BLURB_CLOSE} (for example ${BLURB_OPEN}${contact.displayName} crosses the room and takes the phone out of your hand.${BLURB_CLOSE}). A few spoken words may go inside it in quotes. No text message outside it, no asterisks, no "Name:" prefix. ]`;
                    _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_am}` : _am;
                }
                if (_initiativeFor === contactId) {
                    const _im = `[ THEIR MOVE. In this reply ${contact.displayName} takes the initiative: they do or say something of their own accord that moves things forward (start something, change the subject, make a decision, go somewhere, bring up what is on their mind). Do not simply answer or react to the last message. Stay in character and consistent with the scene. ]`;
                    _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_im}` : _im;
                }
            }
            // 8.67.0: lasting conditions (tipsy, soaked, hurt), in any one-to-one chat.
            if (!contact.isGroup && !replyAsPersona) {
                const _cc = _alt || _replaceMsgId ? null : _commits;
                const _cl = await liveConditions(contactId, _cc);
                const _ci = conditionsInstruction(String(contact.displayName || "They"), _cl);
                if (_ci) _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_ci}` : _ci;
                // 8.69.0: the player's own conditions, so the character reacts to them.
                const _meC = (await getChatState()).contacts.find(x => x.lorebookId === currentPersonaId);
                const _mcl = await liveConditions(currentPersonaId, _cc);
                if (_mcl.length) {
                    const _mi = `[ ${String(_meC?.displayName || "The other person")} (the person ${contact.displayName} is talking to) is right now: ${_mcl.map(x => x.name.trim()).join("; ")}. ${contact.displayName} notices it when it would show. ]`;
                    _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_mi}` : _mi;
                }
            }
        } catch (e) { /* the card is a help, never a blocker */ }
        // 8.53.0: their own texting rules and examples, last of all.
        try {
            const _st53 = await getChatState();
            const _who: ChatContact[] = [];
            if (replyAsPersona) { const _p = _st53.contacts.find(x => x.lorebookId === currentPersonaId); if (_p) _who.push(_p); }
            else if (contact.isGroup) {
                const _sp = _forcedGenSenderId ? _st53.contacts.find(x => x.lorebookId === _forcedGenSenderId) : null;
                if (_sp) _who.push(_sp);
                else for (const _id of (contact.memberIds || []).slice(0, 6)) { const _m = _st53.contacts.find(x => x.lorebookId === _id); if (_m) _who.push(_m); }
            } else _who.push(contact);
            for (const _w of _who) {
                // 9.1.10: in the Location Chat every speaker puts actions in their own bubble,
                // whatever their own "Actions as blurbs" and roleplay switches say.
                if ((contactId === LOCATION_CHAT_ID || (_w.narrateActions === true && roleplayOn(_w))) && !replyAsPersona) {
                    const _bi = blurbInstruction(String(_w.displayName || "They"), _inPersonTx);
                    _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_bi}` : _bi;
                } else if (!replyAsPersona) {
                    // 8.58.1: [ Narration ] lines in the chat are the story's, not a way to reply.
                    const _nb = `[ Lines marked Narration describe what happens in the story. Do not write narration yourself: reply only as ${_w.displayName}'s own messages. ]`;
                    _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_nb}` : _nb;
                }
                if (_w.soloPhotos === true && !replyAsPersona) {
                    const _sp = `[ Any photo ${_w.displayName} sends shows only ${_w.displayName}: a selfie or a photo of just them. Nobody else in the frame. ]`;
                    _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_sp}` : _sp;
                }
                const _r = effectiveTextRules(_w, await loreTextFor(_w.lorebookId));
                const _blk = textRulesInstruction(String(_w.displayName || "They"), _r);
                if (_blk) _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_blk}` : _blk;
            }
        } catch (e) { /* rules are a preference, never a blocker */ }

        // 9.1.1: when the player signs off ("good night", "brb", "ttyl"), the
        // character answers in the same moment instead of jumping ahead to
        // "good morning". Checks the message just sent, or for an idle reply the
        // last message in the chat if it was the player's.
        if (!replyAsPersona) {
            try {
                let _soText = userMessage || "";
                if (!_soText) {
                    const _soState = await getChatState();
                    const _soThread = replyHistoryView(_soState.threads[getThreadId(_soState.currentPersonaId, contactId, !!contact.isGroup)] || [], _mergedContextOptions);
                    const _soLast = _soThread[_soThread.length - 1];
                    if (_soLast && _soLast.senderId === _soState.currentPersonaId) _soText = String(_soLast.text || "");
                }
                if (_soText && isSignOffMessage(_soText)) {
                    const _so = `[ The player's last message signs off for now. ${contactName} answers, if at all, with a short goodbye in this same moment. Do not skip ahead in time: no "good morning", no next day, no new topic. ]`;
                    _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_so}` : _so;
                }
            } catch (e) { }
        }

        if (_personaDirectiveHint) {
            const _hintBlock = `[ Persona direction: ${_personaDirectiveHint} ]`;
            _trimmedTransientInstruction = _trimmedTransientInstruction
                ? `${_trimmedTransientInstruction}\n\n${_hintBlock}`
                : _hintBlock;
        }
        // Director: scenario, hidden agenda, and the one-shot whisper.
        // 9.1.11: a whisper or a beat waits for a reply that the player asked for. onSuccess
        // means a message out of the blue (Random Ping, a like, a listen-in).
        try {
            const _dirBlock = await directorInstructionFor(contact, contactName, !!replyAsPersona,
                idleToken === undefined && !_isBackgroundActivity && !onSuccess, !_isBackgroundActivity && !onSuccess, _commits, _alt ? _alt.msgId : _replaceMsgId);
            if (_dirBlock) {
                _trimmedTransientInstruction = _trimmedTransientInstruction
                    ? `${_trimmedTransientInstruction}\n\n${_dirBlock}`
                    : _dirBlock;
            }
        } catch (e) { /* direction is optional, never a blocker */ }

        // Xialong leash: who it is and what matters, as the very last thing it reads.
        try {
            if (!contact.isGroup && !replyAsPersona && isXialongModelCode(String(chatParams?.model || ""))) {
                const _xlInPerson = messages.some(m => typeof m.content === "string" && m.content.includes("[ IN-PERSON SCENE:"));
                const _anchor = await xialongAnchor(contact, contactName, currentPersonaName, { inPerson: _xlInPerson, enableCoT });
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_anchor}` : _anchor;
            }
        } catch (e) { /* the anchor is optional */ }

        if (_trimmedTransientInstruction && messages.length > 0) {
            const _lastIdx = messages.length - 1;
            const _last = messages[_lastIdx];
            messages[_lastIdx] = {
                ..._last,
                content: `${_last.content || ""}\n\n${_trimmedTransientInstruction}`
            };
        }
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

        if (useFrozenThought && frozenThought) {
            // Keep frozen thought in context for generation continuity without requesting a new CoT.
            messages.push({ role: 'assistant', content: `⟅THOUGHT: ${frozenThought}⟆\n` });
        }

        for (let attempt = 1; attempt <= 2; attempt++) {
            let _partialCotFallbackUsed = false;
            _xialongChainRejected = false;   // 9.1.11: the first try does not decide about the second
            if (!useFrozenThought) extractedThought = undefined;
            if (forceCotPrefill && attempt === 1) {
                messages.push({ role: 'assistant', content: '⟅THOUGHT:' });
            }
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

            // 9.1.11: also on the second try, when it continues the same opening.
            const _prefilled = forceCotPrefill && messages.length > 0 && messages[messages.length - 1].role === 'assistant'
                && messages[messages.length - 1].content === '⟅THOUGHT:';
            if (_prefilled && !/^\s*⟅\s*THOUGHT/i.test(replyText)) replyText = "⟅THOUGHT:" + replyText;
            const rawParserInput = replyText;
            replyText = replyText.trim();

            // Group: extract sender name from RAW model output BEFORE any stripping.
            // This keeps sender resolution stable when enableCoT is off and header cleanup runs.
            if (contact.isGroup) {
                const _rawNoThink = rawModelReply
                    .replace(/<(think|thinking|reasoning|redacted_thinking)>[\s\S]*?<\/\1>/gi, "")
                    .replace(/^[\s\S]*<\/(?:think|thinking|reasoning|redacted_thinking)>/i, "")
                    .trim();
                const _thoughtCloseIdx = _rawNoThink.indexOf('⟆');
                const _rawAfterThought = _thoughtCloseIdx !== -1 ? _rawNoThink.slice(_thoughtCloseIdx + 1) : _rawNoThink;
                const _looksLikePromptHeader = (value: string): boolean => {
                    const v = (value || "").trim();
                    if (!v) return true;
                    if (/[⦗⦘⟬⟭⟨⟩\[\]]/.test(v)) return true;
                    if (/^(rating|subject_tags|scene_desc|angle|location_tags)$/i.test(v)) return true;
                    return false;
                };

                // Read only a leading speaker header after thought block, not arbitrary headers later in body.
                const _rawBracketHeader = _rawAfterThought.match(/^\s*【\s*(.{1,50}?)\s*】/);
                if (_rawBracketHeader) {
                    const _candidate = _rawBracketHeader[1].trim();
                    if (!_looksLikePromptHeader(_candidate)) {
                        _preCoTSenderName = _candidate;
                    }
                } else {
                    // Legacy fallback: allow only a leading "Name: ..." header, but reject prompt-like tokens.
                    // The lookahead `(?=\s|$)` avoids catching `rating:safe` and similar prompt tags.
                    const _rawColonHeader = _rawAfterThought.match(/^\s*([^\n:：【】⦗⦘⟬⟭]{1,50}?)\s*[:：](?=\s|$)/);
                    if (_rawColonHeader) {
                        const _candidate = _rawColonHeader[1].trim();
                        if (!_looksLikePromptHeader(_candidate)) {
                            _preCoTSenderName = _candidate;
                        }
                    }
                }
            }

            const _cotParsed = parseCoTFromModelReply(replyText, { enableCoT, useFrozenThought });
            if (!useFrozenThought && _cotParsed.thought) extractedThought = _cotParsed.thought;
            replyText = _cotParsed.message;
            _partialCotFallbackUsed = _cotParsed.partialFallback;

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
                    if (_hx.cast && !contact.isGroup && roleplayOn(contact) && !replyAsPersona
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
            const _preStripReply = replyText;

            if (isXialongModelCode(_chatModelCode)) {
                const _before = replyText;
                replyText = normalizeXialongImagePrompt(replyText, _xialongPromptNames);
                replyText = capXialongReplyLength(replyText, pickXialongMessageCount(userMessage));
                // The raw reply, whenever it carried a prompt — the one thing
                // needed to diagnose a picture that still comes out wrong.
                if (/rating\s*:/i.test(_before) || /[\u2997\u27ec]/.test(_before)) {
                    api.v1.log("Chat Sim [Xialong image] raw:\n" + _before + "\n--- normalised:\n" + replyText);
                }
            }

            if (isXialongModelCode(_chatModelCode)) {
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
            
            if (!contact.isGroup) {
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

            if (replyText.trim()) {
                // Strip leading whitespace (1–2 spaces) from each line — model sometimes adds indent
                finalText = replyText.replace(/^[ \t]{1,2}/gm, '');
                rawModelReplyAccepted = rawModelReply;
                rawParserInputAccepted = rawParserInput;
                _partialCotFallbackAccepted = _partialCotFallbackUsed;
                break;
            } else if (attempt === 1) {
                api.v1.log("Chat Sim: Character thought but did not reply. Auto-retrying...");
            }
        }

        const _repliesToCommit: Array<{ text: string; forcedSpeaker?: string; attachThought: boolean }> = [];
        if (_xialongSpeakerQueue && _xialongSpeakerQueue.length > 0) {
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

        // 9.1.11: both tries were empty. A swipe and a refused Xialong reply have their own notice.
        if (!_repliesToCommit.length && !_xialongChainRejected && !_alt && !_isBackgroundActivity && idleToken === undefined) {
            api.v1.ui.toast(replyAsPersona ? "Could not generate a persona message." : extractedThought ? "Character thought, but did not reply." : "No reply came. Try again.", { type: "warning" });
        }

        // 9.1.11: what SCENE, HEX, LEAVE, MODE and HEX BROKEN do. Runs only on final accepted replies.
        const _applyReplyMarkers = async () => {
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
                void applySceneWearingToNarrative(contactId, _pendingSceneWearing).catch(() => {});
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

        for (let _replyIdx = 0; _replyIdx < _repliesToCommit.length; _replyIdx++) {
            if (isXialongModelCode(_chatModelCode)) {
                _repliesToCommit[_replyIdx].text = stripLeadingBracketArtifact(
                    _repliesToCommit[_replyIdx].text,
                    _xialongKnownSpeakers
                );
            }
            const _commitItem = _repliesToCommit[_replyIdx];
            if (_replyIdx > 0) {
                await new Promise<void>(r => api.v1.timers.setTimeout(r, xialongMessengerStaggerDelayMs(_repliesToCommit[_replyIdx - 1].text)));
                if (!_isBackgroundActivity && !onSuccess) await redrawChatIfOpen(contactId);
            }
            finalText = _commitItem.text;
            const _queueForcedSpeaker = _commitItem.forcedSpeaker;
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
                if (_replyIdx > 0) {
                    aiTime = await advanceClock(CLOCK_ADVANCE_POOL[api.v1.random.int(0, CLOCK_ADVANCE_POOL.length - 1)]);
                } else if (!isRetry) {
                    aiTime = await advanceClock(CLOCK_ADVANCE_POOL[api.v1.random.int(0, CLOCK_ADVANCE_POOL.length - 1)]);
                } else {
                    aiTime = formatClockTime(freshState.virtualClock);
                }
            }

            if (contact.isGroup && replyAsPersona) {
                finalSenderId = currentPersonaId;
                finalSenderNameFallback = undefined;
            } else if (contact.isGroup) {
                // Redefine available members for sender resolution
                const _groupAllEntries = await getLorebookEntriesBrief();
                const _freshGroup = freshState.contacts.find(c => c.lorebookId === contactId);
                const _groupOfflineStates = _freshGroup ? (await getEffectiveOnlineState(_freshGroup)).memberOffline : {};
                const _offlineIds = new Set(
                    groupMembersInfo
                        .filter(m => m.id !== currentPersonaId)
                    .filter(m => _groupOfflineStates[m.id] === true)
                        .map(m => m.id)
                );
                const _availableMembers = groupMembersInfo.filter(m =>
                    m.id !== currentPersonaId &&
                    !_offlineIds.has(m.id)
                );

                // Strict group+CoT format gate.
                // Required order: 【Character】 -> ⟅THOUGHT: ...⟆ -> Message.
                if (enableCoT) {
                    const _strictInput = (rawParserInputAccepted || "")
                        .replace(/<(think|thinking|reasoning|redacted_thinking)>[\s\S]*?<\/\1>/gi, "")
                        .replace(/^[\s\S]*<\/(?:think|thinking|reasoning|redacted_thinking)>/i, "")
                        .trim();
                    const _strictOrder = _strictInput.match(/^\s*【\s*(.{1,50}?)\s*】\s*(?:\r?\n|\s)*⟅\s*THOUGHT\s*:/i);
                    if (!_strictOrder) {
                        if (!(_partialCotFallbackAccepted && _preCoTSenderName)) {
                            api.v1.ui.toast("Format error: Group CoT reply must start with 【Name】 then ⟅THOUGHT: ...⟆.", { type: "warning" });
                            return;
                        }
                    }
                    if (_strictOrder) _preCoTSenderName = _strictOrder[1].trim();
                }
                
                const _normalizeGroupName = (raw: string): string => {
                    const unwrapped = (raw || "")
                        .replace(/^【|】$/g, "")
                        .replace(/^\*\*|\*\*$/g, "")
                        .replace(/^"|"$/g, "")
                        .replace(/[:：]+$/g, "")
                        .trim();
                    return cleanNameForContext(unwrapped) || unwrapped;
                };
                // Helper: resolve sender from a candidate name string
                // Only check against AVAILABLE members (not offline, not protagonist, not current persona)
                const _resolveSender = (potentialName: string): boolean => {
                    // 9.1.11: the full name first. "Dr. Smith" and "Dr. Jones" share their first word.
                    const _full = String(potentialName || "").replace(/^\*\*|\*\*$|[:：]+$/g, "").trim().toLowerCase();
                    const _exact = !_full ? [] : _availableMembers.filter(m => [
                        m.name, cleanNameForContext(m.name),
                        freshState.contacts.find(c => c.lorebookId === m.id)?.displayName,
                        freshState.contacts.find(c => c.lorebookId === m.id)?.charId,
                        _groupAllEntries.find(e => e.id === m.id)?.displayName
                    ].some(n => String(n || "").trim().toLowerCase() === _full));
                    if (_exact.length === 1) {
                        finalSenderId = _exact[0].id;
                        finalSenderNameFallback = undefined;
                        return true;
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
                        finalSenderId = matchedMember.id;
                        finalSenderNameFallback = undefined;
                        return true;
                    }
                    // Fallback 1 (8.30.2): match the group's members by their
                    // contact name. Covers a member with no lorebook entry,
                    // who was never in the list above.
                    const _isEavesGroup = !!_freshGroup && (_freshGroup as any).isEavesdrop === true;
                    const _byContactName = ((_freshGroup && _freshGroup.memberIds) || []).filter(id => {
                        if (id === currentPersonaId || (!_isEavesGroup && _offlineIds.has(id))) return false;
                        const _c = freshState.contacts.find(x => x.lorebookId === id);
                        const _dn = _normalizeGroupName(String((_c && _c.displayName) || "")).trim().toLowerCase();
                        const _df = (_dn.split(/\s+/)[0] || "").trim();
                        return !!_dn && (_dn === lowerName || _dn === lowerFirst || _df === lowerName || _df === lowerFirst);
                    });
                    if (_byContactName.length === 1) {
                        finalSenderId = _byContactName[0];
                        finalSenderNameFallback = undefined;
                        return true;
                    }
                    // Fallback 2: the script already chose whose turn it is (always in a listen-in
                    // thread, and 9.1.11: in a group when a member was named or picked). Post it as
                    // them rather than fail. A header with your own name is still refused.
                    if (_forcedGenSenderId && _forcedGenSenderId !== currentPersonaId
                        && (_isEavesGroup || (_availableMembers.some(m => m.id === _forcedGenSenderId)
                            && !xialongSpeakerNameMatches(potentialName, [currentPersonaName])))) {
                        api.v1.log(`Chat Sim: speaker header "${potentialName}" matched no one; posted as the character whose turn it was.`);
                        finalSenderId = _forcedGenSenderId;
                        finalSenderNameFallback = undefined;
                        return true;
                    }
                    finalSenderId = 'unknown';
                    finalSenderNameFallback = normalizedName || potentialName;
                    return false;
                };

                const bracketMatch = _queueForcedSpeaker ? null : finalText.match(/^\s*【\s*(.{1,50}?)\s*】\s*/);
                if (_queueForcedSpeaker) {
                    const _headerNameRaw = _queueForcedSpeaker.trim();
                    const _ok = _resolveSender(_headerNameRaw);
                    if (!_ok) {
                        api.v1.ui.toast(`Role error: Unknown speaker "${_headerNameRaw}".`, { type: "warning" });
                        return;
                    }
                    _usedPreCoTSender = true;
                } else if (bracketMatch) {
                    // Primary: 【Name】 found in finalText (non-CoT, or CoT with unclosed thought)
                    const _headerNameRaw = bracketMatch[1].trim();
                    const _ok = _resolveSender(_headerNameRaw);
                    if (!_ok) {
                        api.v1.ui.toast(`Role error: Unknown speaker in 【${_headerNameRaw}】 header.`, { type: "warning" });
                        return;
                    }
                    finalText = finalText.slice(bracketMatch[0].length).trim();
                    _usedPreCoTSender = true;
                } else if (_preCoTSenderName) {
                    // CoT path: 【Name】 was before ⟅THOUGHT:⟆ and got stripped along with it
                    const _headerNameRaw = _preCoTSenderName.trim();
                    const _ok = _resolveSender(_headerNameRaw);
                    if (!_ok) {
                        api.v1.ui.toast(`Role error: Unknown speaker in 【${_headerNameRaw}】 header.`, { type: "warning" });
                        return;
                    }
                    _usedPreCoTSender = true;
                } else {
                    // No 【Name】 header and no pre-CoT sender resolved — reject.
                    api.v1.log(
                        "[GroupRoleDebug] Missing 【Name】 header. Raw model reply before processing:\n" +
                        (rawModelReplyAccepted || "<empty>")
                    );
                    api.v1.log(
                        "[GroupRoleDebug] Missing 【Name】 header. Raw parser input before processing:\n" +
                        (rawParserInputAccepted || "<empty>")
                    );
                    api.v1.ui.toast("Role error: Missing 【Name】 header in group reply.", { type: "warning" });
                    return;
                }

                // Role-error guard: if AI replied as the protagonist/player, discard and toast
                if (!replyAsPersona) {
                    const protagonistName = (await resolveDisplayName(PROTAGONIST_ID) || "Player").trim().toLowerCase();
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
                    if (!replyAsPersona) {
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
                    const _rules = effectiveTextRules(_spC, await loreTextFor(_spC.lorebookId));
                    // 9.1.10: the Location Chat is speech out loud, so no emoji, whatever the speaker's rules say.
                    // Before, emoji were taken out only for a character whose own rule said "never".
                    if (contactId === LOCATION_CHAT_ID) _rules.emoji = "never";
                    const _before = finalText;
                    finalText = enforceTextRules(finalText, _rules);
                    if (_before !== finalText) api.v1.log(`[Texting] applied ${_spC.displayName}'s rules to the reply`);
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
                await runReplyCommits(_commits, _nid || "");
                if (_hexCastVar) await insertBlurbMessage(contactId, _hexCastVar.text, _hexCastVar.source, true, true, true, finalSenderId, _nid || "", threadId);
                await _applyReplyMarkers();
                return true;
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
                displayTime: aiTime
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
            finalHistory.push(aiMsgObj);
            if (_blurbMsg && _replyBlurbVar && !_replyBlurbVar.before) finalHistory.push(_blurbMsg);
            if (_hexCastVar) finalHistory.push({ id: api.v1.uuid(), senderId: SYSTEM_ID, text: _hexCastVar.text, timestamp: Date.now(), displayTime: aiTime, blurb: { source: _hexCastVar.source, hex: true }, replyId: aiMsgObj.id, replyBy: finalSenderId });
            phoneCue("in");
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
            await runReplyCommits(_commits, aiMsgObj.id);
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
                        if (userMessage) queueNarrativeOutfitText(contactId, userMessage, _mode, currentPersonaId);
                        queueNarrativeOutfitText(contactId, markedText, _mode, finalSenderId);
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
                    const _prepared = await prepareChatPhotoPrompt(_rawPrompt, _senderName, markedText);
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

