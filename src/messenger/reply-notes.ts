// ── Messenger: reply notes ──────────────────────────────────────────────────
// 9.1.12: everything that goes after the reply instruction: texting style, scene card, conditions,
// texting rules, hex, crushes and Director notes. It was a part of generateChatReply, so the
// Context Preview did not show it. Both use it now.
//
// It changes no whisper, beat or hex timer by itself. Those steps are in "commits", and only a saved
// reply runs them (runReplyCommits). The preview throws them away.
interface ReplyNotesInput {
    contactId: string;
    contact: ChatContact;
    currentPersonaId: string;
    ctx: ChatGenerationContext;
    options?: ChatContextBuildOptions;
    replaceMsgId: string;             // the message that a redo replaces, or ""
    userMessage: string | null;
    instruction: string;              // a note for this one reply, from the caller
    personaHint: string;
    answersPlayer: boolean;           // false for background activity and a message out of the blue
    isIdle: boolean;                  // auto-chat
}
async function replyNotesFor(o: ReplyNotesInput): Promise<{ text: string; inPerson: boolean; commits: ReplyCommits }> {
    const { contactId, contact, currentPersonaId } = o;
    const { enableCoT, chatParams, currentPersonaName, contactName, replyAsPersona } = o.ctx;
    const _alt = o.options?.altReply, _replaceMsgId = o.replaceMsgId;
    let _trimmedTransientInstruction = o.instruction.trim();

    // 9.1.6: in person (scene card "together", or the Location Chat) they speak, so the texting style
    // rule (lowercase, shorthand) is left out and the blurb rule says "out loud".
    // 9.1.12: the value comes from the context, so the notes and the prompt always agree.
    const _inPersonTx = o.ctx.inPerson;
    // 9.1.12: on a voice call they speak too, but they do not see each other.
    const _call = o.ctx.call;
    const _ringing = _call?.state === "ringing" && !replyAsPersona && !o.options?.altReply;   // a Swipe changes only the words
    const _spoken = _inPersonTx || !!_call;
    // 9.1.12: "Act": the reply is one action and no words, so the rules for words stay out.
    const _actOnly = _actOnlyFor === contactId && !contact.isGroup && !replyAsPersona && !_call && roleplayOn(contact);
    const _lines: string[] = [];   // 9.1.12: the marker lines that the notes offer (LEAVE, MODE, HEX, SCENE)

    // Xialong writes to the end of its budget unless told what a reply is.
    // Short, and said once, because a long rule about length gets copied
    // into long messages.
    try {
        const _gp = await getEffectiveGenParams();
        if (isXialongModelCode(String(_gp.model || ""))) {
            const _lenRule = _actOnly ? "" : _call ? "[ A real phone call: one to three short sentences, then stop. ]" : (_inPersonTx
                ? "[ Real talk: usually one or two short sentences out loud. "
                : "[ Real texting: usually ONE short message, sometimes two. ")
                + "Say the one thing, then stop. Never pad, never recap, never write a paragraph. ]";
            if (_lenRule) _trimmedTransientInstruction = _trimmedTransientInstruction
                ? `${_trimmedTransientInstruction}\n\n${_lenRule}`
                : _lenRule;
        }
    } catch (e) { /* a missing rule must never block a reply */ }

    // How they type. Models write immaculate prose by default, which is
    // wrong for SMS.
    try {
        // 9.1.12: a reply written as the player follows the player's own style, not the contact's.
        const _tsWho = replyAsPersona ? (await getChatState()).contacts.find(x => x.lorebookId === currentPersonaId) : contact;
        const _tsRule = _spoken || _actOnly ? "" : textingStyleInstruction(await resolveTextingStyle(_tsWho));
        if (_tsRule) {
            _trimmedTransientInstruction = _trimmedTransientInstruction
                ? `${_trimmedTransientInstruction}\n\n${_tsRule}`
                : _tsRule;
        }
    } catch (e) { /* style is a preference, never a blocker */ }
    // 9.1.10: the character may end the conversation (texting only; in person, MODE covers leaving).
    try {
        if (!contact.isGroup && !replyAsPersona && contactId !== LOCATION_CHAT_ID && !_inPersonTx && !_ringing && await getRpSwitch("rp_npc_leave")) {
            const _lvi = (_call ? callHangUpInstruction : leaveInstruction)(String(contact.displayName || "They"));
            _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_lvi}` : _lvi;
            _lines.push(_call ? "CALL" : "LEAVE");
        }
    } catch (e) { /* never block a reply */ }
    // 9.1.12: the answer to a call: they talk, decline, or do not hear the phone.
    if (_ringing) {
        const _rgi = callRingingInstruction(String(contact.displayName || "They"), await resolveDisplayName(currentPersonaId));
        _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_rgi}` : _rgi;
    }
    // 9.1.10: the character may move the chat in person or back to texting
    // (Settings › Roleplay). Works whether or not roleplay is on for this chat.
    try {
        if (!contact.isGroup && !replyAsPersona && contactId !== LOCATION_CHAT_ID && !_ringing && await getRpSwitch("rp_npc_scene")) {
            const _ssi = sceneSwitchInstruction(String(contact.displayName || "They"), await resolveDisplayName(currentPersonaId), _inPersonTx, !!_call);
            _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_ssi}` : _ssi;
            _lines.push("MODE");
        }
    } catch (e) { /* never block a reply */ }
    const _commits: ReplyCommits = [];   // what this reply uses up, once it is saved
    // 8.66.0: the scene card, for one-to-one roleplay chats.
    try {
        if (!contact.isGroup && !replyAsPersona && roleplayOn(contact)) {
            const _sc = await syncSceneCardFromLocation(getThreadId(currentPersonaId, contactId, false), contactId, currentPersonaId);
            const _meN = (await getChatState()).contacts.find(x => x.lorebookId === currentPersonaId)?.displayName || await resolveDisplayName(currentPersonaId);
            const _si = sceneCardInstruction(_sc, String(contact.displayName || "They"), String(_meN || "the other person"), !!_call, !_ringing);
            if (_si) _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_si}` : _si;
            if (_sc.auto && !_ringing) _lines.push("\u27eaSCENE\u27eb");
            // 8.67.0: "Their move": this one reply is theirs to start.
            // 9.1.12: no hex and no "Action only" on a call: both need eyes.
            if (!_call && await getRpSwitch("rp_npc_hex") && !hexIsActive(await getHex(currentPersonaId))) {
                const _hm = `[ HEX (optional, rare). If it truly fits who ${contact.displayName} is and where the story has gone (magic, a curse, a bargain, a power they have), ${contact.displayName} may cast a hex on ${_meN}. Never out of nowhere, never just because this note exists; most replies have no hex. To cast one, show it happening in the reply and add this line: HEX: what changes about ${_meN}, in a few words | looks: image tags for how ${_meN} looks now, or none | lasts: 5, 15 or forever. ${_meN} stays an adult. ]`;
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_hm}` : _hm;
                _lines.push("HEX");
            }
            if (_actOnly) {
                const _am = `[ ACTION ONLY. This takes the place of the reply instruction above: ${contact.displayName} ${_inPersonTx ? "acts in this reply and does not make conversation" : "does not text in this reply"}. Write ONLY what ${contact.displayName} physically does right now, in the third person and present tense, as one or two sentences on a single line inside ${BLURB_OPEN} ${BLURB_CLOSE} (for example ${BLURB_OPEN}${contact.displayName} crosses the room and takes the phone out of your hand.${BLURB_CLOSE}). A few spoken words may go inside it in quotes. No text message outside it, no asterisks, no "Name:" prefix. ]`;
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_am}` : _am;
            }
            if (_initiativeFor === contactId) {
                const _im = `[ THEIR MOVE. In this reply ${contact.displayName} takes the initiative: they do or say something of their own accord that moves things forward (start something, change the subject, make a decision, go somewhere, bring up what is on their mind). Do not simply answer or react to the last message. Stay in character and consistent with the scene. ]`;
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_im}` : _im;
            }
        }
        // 9.1.12: each note claimed the last line for itself. One rule for all of them.
        if (_lines.length) {
            const _lb = `[ EXTRA LINES. The notes above offer ${_lines.length > 1 ? "extra lines" : "one extra line"} (${_lines.join(", ")}). Put each line that you use on a line of its own, after everything else in the reply. The order does not matter. Most replies use none. ]`;
            _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_lb}` : _lb;
        }
        // 8.67.0: lasting conditions (tipsy, soaked, hurt), in any one-to-one chat.
        if (!contact.isGroup && !replyAsPersona) {
            const _cc = _alt || _replaceMsgId ? null : _commits;
            const _cl = await liveConditions(contactId, _cc);
            const _ci = conditionsInstruction(String(contact.displayName || "They"), _cl, _call ? "call" : o.ctx.sameSpot ? "person" : "text");
            if (_ci) _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_ci}` : _ci;
            // 8.69.0: the player's own conditions, so the character reacts to them.
            const _meC = (await getChatState()).contacts.find(x => x.lorebookId === currentPersonaId);
            const _mcl = await liveConditions(currentPersonaId, _cc);
            if (_mcl.length) {
                const _mi = `[ ${String(_meC?.displayName || "The other person")} (the person ${contact.displayName} is talking to) is right now: ${_mcl.map(x => x.name.trim()).join("; ")}. ${o.ctx.sameSpot && !_call ? `${contact.displayName} notices it when it would show.`
                    // 9.1.12: from another place they do not see it.
                    : _call ? `${contact.displayName} cannot see it, and notices only what the voice gives away.`
                    : `${contact.displayName} cannot see it, and knows it only if the chat says it.`} ]`;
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
            // 9.1.12: not the player, who is a member too: the AI never replies as them.
            else for (const _id of (contact.memberIds || []).filter(x => x !== currentPersonaId).slice(0, 6)) { const _m = _st53.contacts.find(x => x.lorebookId === _id); if (_m) _who.push(_m); }
        } else _who.push(contact);
        for (const _w of _who) {
            // 9.1.10: in the Location Chat every speaker puts actions in their own bubble,
            // whatever their own "Actions as blurbs" and roleplay switches say.
            if (_call) {
                // 9.1.12: no narration of their own. A short sound between asterisks takes its place.
                if (!replyAsPersona) {
                    const _cb = `[ Lines marked Narration describe what happens in the story. Do not write narration yourself: write only ${_w.displayName}'s own words. ]`;
                    _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_cb}` : _cb;
                }
                continue;
            }
            if (_actOnly) {
                // 9.1.12: ACTION ONLY above says what to write.
            } else if ((contactId === LOCATION_CHAT_ID || (_w.narrateActions === true && roleplayOn(_w))) && !replyAsPersona) {
                const _bi = blurbInstruction(String(_w.displayName || "They"), _inPersonTx);
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_bi}` : _bi;
            } else if (!replyAsPersona) {
                // 8.58.1: [ Narration ] lines in the chat are the story's, not a way to reply.
                const _nb = `[ Lines marked Narration describe what happens in the story. Do not write such lines yourself: reply only ${_inPersonTx ? `with ${_w.displayName}'s own words` : `as ${_w.displayName}'s own messages`}. ]`;
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_nb}` : _nb;
            }
            if (_w.soloPhotos === true && !replyAsPersona && o.ctx.images) {   // 9.1.12: only when a photo is possible
                const _sp = `[ Any photo ${_w.displayName} sends shows only ${_w.displayName}: a selfie or a photo of just them. Nobody else in the frame. ]`;
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_sp}` : _sp;
            }
            // 9.1.12: not in person. "HOW ... TEXTS" said that it beats everything, with real texts to
            // copy, so it won over the in-person note and speech read like texts.
            if (_inPersonTx || _actOnly) continue;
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
            let _soText = o.userMessage || "";
            if (!_soText) {
                const _soState = await getChatState();
                const _soThread = replyHistoryView(_soState.threads[getThreadId(_soState.currentPersonaId, contactId, !!contact.isGroup)] || [], o.options);
                const _soLast = _soThread[_soThread.length - 1];
                if (_soLast && _soLast.senderId === _soState.currentPersonaId) _soText = String(_soLast.text || "");
            }
            if (_soText && isSignOffMessage(_soText)) {
                const _so = `[ The player's last message signs off for now. ${contactName} answers, if at all, with a short goodbye in this same moment. Do not skip ahead in time: no "good morning", no next day, no new topic. ]`;
                _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_so}` : _so;
            }
        } catch (e) { }
    }

    if (o.personaHint) {
        const _hintBlock = `[ Persona direction: ${o.personaHint} ]`;
        _trimmedTransientInstruction = _trimmedTransientInstruction
            ? `${_trimmedTransientInstruction}\n\n${_hintBlock}`
            : _hintBlock;
    }
    // Director: scenario, hidden agenda, and the one-shot whisper.
    // 9.1.11: a whisper or a beat waits for a reply that the player asked for. onSuccess
    // means a message out of the blue (Random Ping, a like, a listen-in).
    try {
        const _dirBlock = await directorInstructionFor(contact, contactName, !!replyAsPersona,
            o.answersPlayer && !o.isIdle, o.answersPlayer, _commits, _alt ? _alt.msgId : _replaceMsgId,
            _initiativeFor === contactId || o.instruction.indexOf(DIRECTOR_CLIMAX_INSTRUCTION) >= 0);
        if (_dirBlock) {
            _trimmedTransientInstruction = _trimmedTransientInstruction
                ? `${_trimmedTransientInstruction}\n\n${_dirBlock}`
                : _dirBlock;
        }
    } catch (e) { /* direction is optional, never a blocker */ }

    // API 1.13: external app chat reply_note blocks (scoped by threadId, adult-gated).
    try {
        const _extMembers = contact.isGroup ? (contact.memberIds || []) : [contactId];
        const _extReplyNotes = await getActiveExternalChatContextBlocks(contactId, o.ctx.threadId, "reply_note", _extMembers, currentPersonaId);
        if (_extReplyNotes.length > 0) {
            const _extNoteText = _extReplyNotes.join("\n\n");
            _trimmedTransientInstruction = _trimmedTransientInstruction
                ? `${_trimmedTransientInstruction}\n\n${_extNoteText}`
                : _extNoteText;
        }
    } catch (e) { /* external reply notes are optional, never a blocker */ }

    // Xialong leash: who it is and what matters, as the very last thing it reads.
    try {
        if (!contact.isGroup && !replyAsPersona && isXialongModelCode(String(chatParams?.model || ""))) {
            const _anchor = await xialongAnchor(contact, contactName, currentPersonaName, { inPerson: _inPersonTx, onCall: !!_call, enableCoT, extraLines: _lines.length > 0, actionOnly: _actOnly });
            _trimmedTransientInstruction = _trimmedTransientInstruction ? `${_trimmedTransientInstruction}\n\n${_anchor}` : _anchor;
        }
    } catch (e) { /* the anchor is optional */ }
    return { text: _trimmedTransientInstruction, inPerson: _inPersonTx, commits: _commits };
}

// The notes go into the last message, after the reply instruction.
function addReplyNotes(messages: { content?: string }[], notes: string): void {
    const last = messages.length - 1;
    if (notes && last >= 0) messages[last] = { ...messages[last], content: `${messages[last].content || ""}\n\n${notes}` };
}
