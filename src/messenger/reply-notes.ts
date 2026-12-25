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
interface Section4Base {
    currentMoment: string;
    liveLocation: string;
    outfits: string;
    strengthened: string;
    streamr: string;
    speakerConstraint: string;
    replyInstruction: string;
    banWords: string;
}

interface ReplyNotesResult {
    text: string;
    inPerson: boolean;
    actOnly: boolean;
    commits: ReplyCommits;
    sceneCard: string;
    conditions: string;
    externalReplyNotes: string;
    turnOverrides: string;
    writingStyle: string;
    optionalLines: string;
    narrationFormat: string;
    xialongAnchor: string;
}

function assembleSection4(base: Section4Base, notes: ReplyNotesResult | null): string {
    const blocks: string[] = [];
    // Phase A — Live World & Scene State
    if (base.currentMoment) blocks.push(base.currentMoment);
    const hasSceneCardPlace = !!(notes && notes.sceneCard && /\n- \*\*Place:\*\*/.test(notes.sceneCard));
    if (notes && notes.sceneCard) blocks.push(notes.sceneCard);
    if (base.liveLocation && !hasSceneCardPlace) blocks.push(base.liveLocation);
    if (base.outfits) blocks.push(base.outfits);
    const condParts: string[] = [];
    if (base.strengthened) condParts.push(base.strengthened);
    if (notes && notes.conditions) condParts.push(notes.conditions);
    if (condParts.length) blocks.push(`## Active Conditions\n${condParts.join("\n")}`);
    if (base.streamr) blocks.push(base.streamr);
    if (notes && notes.externalReplyNotes) blocks.push(notes.externalReplyNotes);
    // Phase B — Turn Directives
    if (base.speakerConstraint) blocks.push(base.speakerConstraint);
    if (base.replyInstruction) blocks.push(base.replyInstruction);
    if (notes && notes.turnOverrides) blocks.push(notes.turnOverrides);
    // Phase C — Style & Output Format Rules
    const styleItems: string[] = [];
    if (notes && notes.writingStyle) styleItems.push(notes.writingStyle);
    if (base.banWords) styleItems.push(base.banWords);
    if (styleItems.length) blocks.push(`## Writing Style & Limits\n${styleItems.join("\n")}`);
    if (notes && notes.optionalLines) blocks.push(notes.optionalLines);
    if (notes && notes.narrationFormat) blocks.push(notes.narrationFormat);
    if (notes && notes.xialongAnchor) blocks.push(notes.xialongAnchor);
    return blocks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

function resolveAssistantPrefill(ctx: ChatGenerationContext, actOnly: boolean): string | null {
    // 5.1 Frozen Thought (DM)
    if (!ctx.isGroup && ctx.useFrozenThought && ctx.frozenThought) {
        return `⟅THOUGHT: ${ctx.frozenThought}⟆\n${actOnly ? `${BLURB_OPEN}${ctx.contactName} ` : ""}`;
    }
    // 5.2 Open-Speaker Group Chat (CoT off or on)
    if (ctx.isGroup && !ctx.replyAsPersona && !ctx.lockedGroupSpeakerId) {
        return "【";
    }
    // 5.3 Chain-of-Thought (DM or Locked Group)
    if (ctx.enableCoT && !ctx.useFrozenThought && ctx.forceCotPrefill) {
        return "⟅THOUGHT:";
    }
    // 5.4 Action Only (DM, CoT off)
    if (actOnly && !ctx.enableCoT && !ctx.useFrozenThought) {
        return `${BLURB_OPEN}${ctx.contactName} `;
    }
    // 5.5 No Prefill (Default)
    return null;
}

async function replyNotesFor(o: ReplyNotesInput): Promise<ReplyNotesResult> {
    const { contactId, contact, currentPersonaId } = o;
    const { enableCoT, chatParams, currentPersonaName, contactName, replyAsPersona } = o.ctx;
    const _alt = o.options?.altReply, _replaceMsgId = o.replaceMsgId;
    const _turnOverrideParts: string[] = [];
    const _styleParts: string[] = [];
    const _conditionParts: string[] = [];
    const _narrationParts: string[] = [];
    let _sceneCardBlock = "";
    let _optionalLinesBlock = "";
    let _extReplyNoteBlock = "";
    let _xialongAnchorBlock = "";

    const _push = (arr: string[], s: string) => { if (s && s.trim()) arr.push(s.trim()); };
    _push(_turnOverrideParts, o.instruction);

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
    // Non-Location-Chat groups are always remote/apart texting.
    let _apart = (!contact.isGroup && !o.ctx.sameSpot && !roleplayOn(contact)) || (contact.isGroup && contactId !== LOCATION_CHAT_ID);
    const _opts: string[] = [];   // 9.1.12: the items of the OPTIONAL LINES list

    // Xialong writes to the end of its budget unless told what a reply is.
    try {
        const _gp = await getEffectiveGenParams();
        if (isXialongModelCode(String(_gp.model || ""))) {
            const _lenRule = _actOnly ? "" : _call ? "A real phone call: one to three short sentences, then stop." : o.ctx.groupMultiReply
                ? "1 to 3 characters reply, each on a new line starting with 【Name】. Each speaker writes one or two short sentences. Stop after they reply; never write for the player."
                : (_inPersonTx
                    ? "Real talk: usually one or two short sentences out loud. "
                    : "Real texting: usually ONE short message, sometimes two. ")
                    + "Say the one thing, then stop. Never pad, never recap, never write a paragraph.";
            _push(_turnOverrideParts, _lenRule);
        }
    } catch (e) { /* a missing rule must never block a reply */ }

    // How they type. Models write immaculate prose by default, which is wrong for SMS.
    try {
        const _tsWho = replyAsPersona ? (await getChatState()).contacts.find(x => x.lorebookId === currentPersonaId) : contact;
        const _tsRule = _spoken || _actOnly ? "" : textingStyleInstruction(await resolveTextingStyle(_tsWho));
        _push(_styleParts, _tsRule);
    } catch (e) { /* style is a preference, never a blocker */ }
    // 9.1.10: the character may end the conversation (texting only; in person, MODE covers leaving).
    try {
        if (!contact.isGroup && !replyAsPersona && contactId !== LOCATION_CHAT_ID && !_inPersonTx && !_ringing && await getRpSwitch("rp_npc_leave")) {
            _opts.push((_call ? callHangUpInstruction : leaveInstruction)(String(contact.displayName || "They")));
        }
    } catch (e) { /* never block a reply */ }
    // 9.1.12: the answer to a call: they talk, decline, or do not hear the phone.
    if (_ringing) {
        _push(_turnOverrideParts, callRingingInstruction(String(contact.displayName || "They"), await resolveDisplayName(currentPersonaId)));
    }
    // 9.1.10: MODE: in person / MODE: texting gated by roleplayOn(contact).
    try {
        if (!contact.isGroup && !replyAsPersona && contactId !== LOCATION_CHAT_ID && !_ringing && roleplayOn(contact) && await getRpSwitch("rp_npc_scene")) {
            _opts.push(sceneSwitchInstruction(String(contact.displayName || "They"), await resolveDisplayName(currentPersonaId), _inPersonTx, !!_call));
        }
    } catch (e) { /* never block a reply */ }
    const _commits: ReplyCommits = [];   // what this reply uses up, once it is saved
    // 8.66.0: the scene card, for one-to-one roleplay chats.
    try {
        if (!contact.isGroup && !replyAsPersona && roleplayOn(contact)) {
            const _sc = await syncSceneCardFromLocation(getThreadId(currentPersonaId, contactId, false), contactId, currentPersonaId);
            _apart = !o.ctx.sameSpot && _sc.together === false;
            const _meN = (await getChatState()).contacts.find(x => x.lorebookId === currentPersonaId)?.displayName || await resolveDisplayName(currentPersonaId);
            const _si = sceneCardInstruction(_sc, String(contact.displayName || "They"), String(_meN || "the other person"), !!_call, false);
            if (_si) _sceneCardBlock = _si;
            if (_sc.auto && !_ringing) _opts.push(sceneChangeItem(_sc, String(contact.displayName || "They")));
            // 9.1.12: no hex and no "Action only" on a call: both need eyes.
            if (!_call && await getRpSwitch("rp_npc_hex") && !hexIsActive(await getHex(currentPersonaId))) {
                _opts.push(`HEX: what changes about ${_meN}, in a few words | looks: image tags for how ${_meN} looks now, or none | lasts: 5, 15 or forever. Only when it truly fits who ${contact.displayName} is and where the story has gone (magic, a curse, a bargain, a power they have), never out of nowhere. Show the hex happen in the reply. ${_meN} stays an adult.`);
            }
            if (_actOnly) {
                _push(_turnOverrideParts, `ACTION ONLY. This takes the place of the reply instruction above: ${contact.displayName} ${_inPersonTx ? "acts in this reply and does not make conversation" : "does not text in this reply"}. Write only what ${contact.displayName} physically does right now, in the third person and past tense, as one or two sentences on a single line inside ${BLURB_OPEN} ${BLURB_CLOSE} (for example ${BLURB_OPEN}${contact.displayName} crossed the room and took the phone out of your hand.${BLURB_CLOSE}). A few spoken words may go inside it in quotes. No text message outside it, no asterisks, no "Name:" prefix.`);
            }
            if (_initiativeFor === contactId) {
                _push(_turnOverrideParts, `THEIR MOVE. In this reply ${contact.displayName} takes the initiative: they do or say something of their own accord that moves things forward (start something, change the subject, make a decision, go somewhere, bring up what is on their mind). Do not simply answer or react to the last message. Stay in character and consistent with the scene.`);
            }
        }
        // 9.1.12: one unified Optional Lines section.
        if (_opts.length) {
            _optionalLinesBlock = `## Optional Lines\nMost replies use none. Use one only when it truly fits, never just because it is listed. Put each line that you use on a line of its own, after everything else in the reply, in any order.\n${_opts.map(x => `- ${x}`).join("\n")}`;
        }
        // 8.67.0: lasting conditions (tipsy, soaked, hurt), in any one-to-one chat.
        if (!contact.isGroup && !replyAsPersona) {
            const _cc = _alt || _replaceMsgId ? null : _commits;
            const _cl = await liveConditions(contactId, _cc);
            _push(_conditionParts, conditionsInstruction(String(contact.displayName || "They"), _cl, _call ? "call" : _apart ? "text" : "person"));
            const _meC = (await getChatState()).contacts.find(x => x.lorebookId === currentPersonaId);
            const _mcl = await liveConditions(currentPersonaId, _cc);
            if (_mcl.length && (_call || !_apart)) {
                _push(_conditionParts, `- **${String(_meC?.displayName || "The other person")}:** ${_mcl.map(x => x.name.trim()).join("; ")} (${_call ? `${contact.displayName} cannot see it, and notices only what the voice gives away` : `${contact.displayName} notices it when it would show`}).`);
            }
        }
    } catch (e) { /* the card is a help, never a blocker */ }
    // 8.53.0: narration format, solo photos, and custom texting rules.
    try {
        const _st53 = await getChatState();
        const _who: ChatContact[] = [];
        if (replyAsPersona) { const _p = _st53.contacts.find(x => x.lorebookId === currentPersonaId); if (_p) _who.push(_p); }
        else if (contact.isGroup) {
            const _sp = _forcedGenSenderId ? _st53.contacts.find(x => x.lorebookId === _forcedGenSenderId) : null;
            if (_sp) _who.push(_sp);
            else for (const _id of (contact.memberIds || []).filter(x => x !== currentPersonaId).slice(0, 6)) { const _m = _st53.contacts.find(x => x.lorebookId === _id); if (_m) _who.push(_m); }
        } else _who.push(contact);
        for (const _w of _who) {
            if (_call) {
                if (!replyAsPersona) {
                    _push(_narrationParts, `Lines marked Narration describe what happens in the story. Do not write narration yourself: write only ${_w.displayName}'s own words.`);
                }
                continue;
            }
            if (_actOnly) {
                // ACTION ONLY in Turn Override says what to write.
            } else if ((contactId === LOCATION_CHAT_ID || (_w.narrateActions === true && roleplayOn(_w))) && !replyAsPersona) {
                _push(_narrationParts, blurbInstruction(String(_w.displayName || "They"), _inPersonTx, _apart));
            } else if (!replyAsPersona) {
                _push(_narrationParts, `Lines marked Narration describe what happens in the story. Do not write such lines yourself: reply only ${_inPersonTx ? `with ${_w.displayName}'s own words` : `as ${_w.displayName}'s own messages`}.`);
            }
            if (_w.soloPhotos === true && !replyAsPersona && o.ctx.images) {
                _push(_styleParts, o.ctx.photoStep
                    ? `- **Photos (${_w.displayName}):** Any photo ${_w.displayName} takes now shows only ${_w.displayName} (selfie or solo). An OLD PHOTO can show other people.`
                    : `- **Photos (${_w.displayName}):** Any photo ${_w.displayName} sends shows only ${_w.displayName} (selfie or solo).`);
            }
            if (_inPersonTx || _actOnly) continue;
            const _r = effectiveTextRules(_w, await loreTextFor(_w.lorebookId));
            _push(_styleParts, textRulesInstruction(String(_w.displayName || "They"), _r));
        }
    } catch (e) { /* rules are a preference, never a blocker */ }

    // 9.1.1: sign-off guard.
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
                _push(_turnOverrideParts, `The player's last message signs off for now. ${contactName} answers, if at all, with a short goodbye in this same moment. Do not skip ahead in time: no "good morning", no next day, no new topic.`);
            }
        } catch (e) { }
    }

    if (o.personaHint) {
        _push(_turnOverrideParts, `Persona direction: ${o.personaHint}`);
    }
    // Director: scenario, hidden agenda, and the one-shot whisper.
    try {
        const _dirBlock = await directorInstructionFor(contact, contactName, !!replyAsPersona,
            o.answersPlayer && !o.isIdle, o.answersPlayer, _commits, _alt ? _alt.msgId : _replaceMsgId,
            _initiativeFor === contactId || o.instruction.indexOf(DIRECTOR_CLIMAX_INSTRUCTION) >= 0);
        _push(_turnOverrideParts, _dirBlock);
    } catch (e) { /* direction is optional, never a blocker */ }

    // API 1.13: external app chat reply_note blocks (scoped by threadId, adult-gated).
    try {
        const _extMembers = contact.isGroup ? (contact.memberIds || []) : [contactId];
        const _extReplyNotes = await getActiveExternalChatContextBlocks(contactId, o.ctx.threadId, "reply_note", _extMembers, currentPersonaId);
        if (_extReplyNotes.length > 0) _extReplyNoteBlock = _extReplyNotes.join("\n\n");
    } catch (e) { /* external reply notes are optional, never a blocker */ }

    // Xialong leash: who it is and what matters, as the very last thing it reads.
    try {
        if (!contact.isGroup && !replyAsPersona && isXialongModelCode(String(chatParams?.model || ""))) {
            _xialongAnchorBlock = await xialongAnchor(contact, contactName, currentPersonaName, { inPerson: _inPersonTx, onCall: !!_call, enableCoT, extraLines: _opts.length > 0, actionOnly: _actOnly });
        }
    } catch (e) { /* the anchor is optional */ }

    const _res: ReplyNotesResult = {
        text: "",
        inPerson: _inPersonTx,
        actOnly: _actOnly,
        commits: _commits,
        sceneCard: _sceneCardBlock,
        conditions: _conditionParts.join("\n"),
        externalReplyNotes: _extReplyNoteBlock,
        turnOverrides: _turnOverrideParts.length ? `## Turn Override\n${_turnOverrideParts.join("\n\n")}` : "",
        writingStyle: _styleParts.join("\n"),
        optionalLines: _optionalLinesBlock,
        narrationFormat: _narrationParts.length ? `## Narration Format\n${_narrationParts.join("\n\n")}` : "",
        xialongAnchor: _xialongAnchorBlock
    };
    _res.text = [
        _res.sceneCard,
        _res.conditions ? `## Active Conditions\n${_res.conditions}` : "",
        _res.externalReplyNotes,
        _res.turnOverrides,
        _res.writingStyle ? `## Writing Style & Limits\n${_res.writingStyle}` : "",
        _res.optionalLines,
        _res.narrationFormat,
        _res.xialongAnchor
    ].filter(Boolean).join("\n\n");
    return _res;
}

// Replaces the trailing Section 4 user message using the strict phase order when given structured notes.
function addReplyNotes(messages: { content?: string }[], notes: string | ReplyNotesResult, ctx?: ChatGenerationContext): void {
    const last = messages.length - 1;
    if (last < 0) return;
    if (notes && typeof notes === "object" && ctx && ctx.section4Base) {
        const assembled = assembleSection4(ctx.section4Base, notes);
        messages[last] = { ...messages[last], content: assembled };
        return;
    }
    const text = typeof notes === "string" ? notes : notes.text;
    if (text) messages[last] = { ...messages[last], content: `${messages[last].content || ""}\n\n${text}` };
}
