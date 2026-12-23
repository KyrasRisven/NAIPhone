// ── Clickr: Oopsie image generation ─────────────────────────────────────────
// 9.1.11: who can be the target of the adult purchases (Lucky Mistake, Handpicked
// Slip, Give A Hand): a character with a known age of 18 or more, as in Bloomr and
// Lustron. A group counts only when that is true for every other member.
async function clickrAdultTargets(state: ChatStorage, withGroups: boolean): Promise<ChatContact[]> {
    const sources = await loadAdultCheckSources();
    if (readContactAges(state.currentPersonaId, sources).under18) return [];
    const out: ChatContact[] = [];
    for (const c of state.contacts) {
        if (c.lorebookId === state.currentPersonaId || c.lorebookId === PROTAGONIST_ID || c.inContacts === false) continue;
        if (!c.isGroup) {
            if (await isContactKnownAdult(c.lorebookId, sources)) out.push(c);
            continue;
        }
        if (!withGroups) continue;
        const ids = (c.memberIds || []).filter(id => id !== state.currentPersonaId && !isDeletedContact(state, id));
        let ok = ids.some(id => id !== PROTAGONIST_ID);
        for (const id of ids) {
            const r = readContactAges(id, sources);
            if (!r.adultOverride && (r.under18 || (r.age === null && id !== PROTAGONIST_ID))) ok = false;
        }
        if (ok) out.push(c);
    }
    return out;
}
const CLICKR_NO_ADULTS = "No chat fits. This needs characters with a known age of 18 or more. Enter the age in their character sheet, or write \"Age: N\" in their lorebook entry. For adult characters with an unknown, ageless, or non-standard age, tick \"Treat as adult\" on their character sheet.";

async function runOopsie(overrideContact?: ChatContact, spentPoints: number = 0): Promise<void> {
    const _refund = async () => {
        if (!(spentPoints > 0)) return;
        const _rd = await getClickrData();
        _rd.clickrScore = (_rd.clickrScore || 0) + spentPoints;
        await saveClickrData(_rd);
    };
    if (await chatImagesBlocked()) {
        await _refund();
        api.v1.ui.toast("Images are off in this story. Points refunded.", { type: "info" });
        return;
    }
    if (isGeneratingChat) {
        await _refund();
        api.v1.ui.toast("Wait until current generation is finished.", { type: "info" });
        return;
    }
    const state = await getChatState();
    const adultEligible = await clickrAdultTargets(state, true);
    const eligibleChats = adultEligible.filter(c => c.isGroup
        ? (c.memberIds || []).some(id => id !== state.currentPersonaId && id !== PROTAGONIST_ID && !isDeletedContact(state, id) && canActInTimeHold(id))
        : canActInTimeHold(c.lorebookId)
    );
    if (eligibleChats.length === 0 || (overrideContact && !eligibleChats.some(c => c.lorebookId === overrideContact.lorebookId))) {
        await _refund();
        api.v1.ui.toast(_timeHold && adultEligible.length > 0 ? "Time is stopped. Points refunded." : CLICKR_NO_ADULTS, { type: "warning" });
        return;
    }

    const targetContact = overrideContact || eligibleChats[api.v1.random.int(0, eligibleChats.length - 1)];
    const currentPersonaId = state.currentPersonaId;

    const _targetThreadId = getThreadId(currentPersonaId, targetContact.lorebookId, !!targetContact.isGroup);
    const _oopsiePrefs = await getPrefs();
    const _oopsieRealismKind: ClickrAutoRealismKind = overrideContact ? "hs" : "lm";
    let wasHardcoreAlreadyEnabled = isThreadRealismEnabled(state, _targetThreadId);
    if (applyClickrAutoRealismForThread(state, _targetThreadId, _oopsieRealismKind, _oopsiePrefs)) {
        await saveChatState(state);
    }

    let charaName: string;
    let charaId: string;
    if (targetContact.isGroup) {
        const memberIds = (targetContact.memberIds || []).filter(id => id !== currentPersonaId && id !== PROTAGONIST_ID && !isDeletedContact(state, id) && canActInTimeHold(id));
        if (memberIds.length === 0) {
            await _refund();
            api.v1.ui.toast("No eligible group member found.", { type: "warning" });
            return;
        }
        const pickedId = memberIds[api.v1.random.int(0, memberIds.length - 1)];
        const allEntries = await api.v1.lorebook.entries();
        const pickedContact = state.contacts.find(c => c.lorebookId === pickedId);
        const pickedEntry = allEntries.find(e => e.id === pickedId);
        charaName = pickedContact?.displayName || pickedEntry?.displayName || pickedId;
        charaId = pickedId;
    } else {
        charaName = targetContact.displayName;
        charaId = targetContact.lorebookId;
    }

    await ensureContactOnlineForGeneration(
        targetContact,
        state,
        targetContact.isGroup ? charaId : undefined
    );

    // Store which screen initiated this Oopsie generation
    _generationInitiatorScreen = _currentScreen;
    
    isGeneratingChat = true;
    if (_currentScreen === "clickr") await renderPhoneClickr();
    try {
        // ── Stage 1: image sent to wrong contact ──────────────────────────────
        if (targetContact.isGroup) _forcedGenSenderId = charaId;
        // 9.1.11: force image sending protocol even for in-person chats.
        const ctx1 = await buildChatGenerationContext(targetContact.lorebookId, true, false, true);
        _forcedGenSenderId = null;
        if (!ctx1) return;

        const msgs1 = _stripOopsieContext(ctx1.messages as any[], false);
        const instr1 = await getLlmInstructionText("clickr_wrong_image", undefined, { CONTACT_NAME: charaName });
        msgs1.push({ role: 'user', content: instr1 });

        const resp1 = await routedGenerate(msgs1 as any, ctx1.chatParams);
        await appendOutputTokenUsage((resp1?.choices?.[0]?.text || ""), ctx1.chatParams.model, "Clickr");
        let reply1 = _stripThoughtBlocksFromReply(formatRawModelReply((resp1?.choices?.[0]?.text) || "", String(ctx1.chatParams?.model || ""))).replace(/^"|"$/g, '').trim();
        
        // For group chats, remove the bracket-wrapped character name if present (【Name】)
        if (targetContact.isGroup && reply1) {
            reply1 = reply1.replace(/^\s*【\s*[^】]*\s*】\s*/i, '').trim();
        }

        if (reply1) {
            let aiTime1: string | undefined;
            const fs1 = await getChatState();
            if (fs1.virtualClock.enabled) {
                aiTime1 = await advanceClock(CLOCK_ADVANCE_POOL[api.v1.random.int(0, CLOCK_ADVANCE_POOL.length - 1)]);
            }
            const threadId1 = getThreadId(fs1.currentPersonaId, targetContact.lorebookId, !!targetContact.isGroup);
            fs1.threads[threadId1] = fs1.threads[threadId1] || [];
            fs1.threads[threadId1].push({
                id: api.v1.uuid(),
                senderId: charaId,
                text: reply1,
                timestamp: Date.now(),
                displayTime: aiTime1
            });
            await saveChatState(fs1);
            // Insert alert system block after Stage 1 image
            const fs1b = await getChatState();
            const sysThreadId1 = getThreadId(fs1b.currentPersonaId, targetContact.lorebookId, !!targetContact.isGroup);
            fs1b.threads[sysThreadId1] = fs1b.threads[sysThreadId1] || [];
            fs1b.threads[sysThreadId1].push({
                id: api.v1.uuid(),
                senderId: SYSTEM_ID,
                text: `[ ❗ ${charaName} suddenly realizes (s)he just has accidentally sent a very private photo to a wrong chat and that image was not meant to be seen. ]`,
                timestamp: Date.now()
            });
            await saveChatState(fs1b);
        }

        // ── Stage 2: character realises their mistake ─────────────────────────
        if (targetContact.isGroup) _forcedGenSenderId = charaId;
        const ctx2 = await buildChatGenerationContext(targetContact.lorebookId, true, true);
        _forcedGenSenderId = null;
        if (!ctx2) return;

        const msgs2 = _stripOopsieContext(ctx2.messages as any[], true);
        const instr2 = await getLlmInstructionText("clickr_wrong_image_reaction", undefined, { CONTACT_NAME: charaName });
        msgs2.push({ role: 'user', content: instr2 });

        const resp2 = await routedGenerate(msgs2 as any, ctx2.chatParams);
        await appendOutputTokenUsage((resp2?.choices?.[0]?.text || ""), ctx2.chatParams.model, "Clickr");
        let reply2 = _stripThoughtBlocksFromReply(formatRawModelReply((resp2?.choices?.[0]?.text) || "", String(ctx2.chatParams?.model || ""))).replace(/^"|"$/g, '').trim();
        
        // For group chats, remove the bracket-wrapped character name if present (【Name】)
        if (targetContact.isGroup && reply2) {
            reply2 = reply2.replace(/^\s*【\s*[^】]*\s*】\s*/i, '').trim();
        }

        if (reply2) {
            let aiTime2: string | undefined;
            const fs2 = await getChatState();
            if (fs2.virtualClock.enabled) {
                aiTime2 = await advanceClock(CLOCK_ADVANCE_POOL[api.v1.random.int(0, CLOCK_ADVANCE_POOL.length - 1)]);
            }
            const threadId2 = getThreadId(fs2.currentPersonaId, targetContact.lorebookId, !!targetContact.isGroup);
            fs2.threads[threadId2] = fs2.threads[threadId2] || [];
            fs2.threads[threadId2].push({
                id: api.v1.uuid(),
                senderId: charaId,
                text: reply2,
                timestamp: Date.now(),
                displayTime: aiTime2
            });
            
            if (wasHardcoreAlreadyEnabled) {
                const _trBonus = ensureThreadRealismDefaults(fs2, threadId2);
                _trBonus.realismAttempts = Math.max(0, Math.trunc((_trBonus.realismAttempts || 0) + 2));
            }

            await saveChatState(fs2);
        }

        // Validate the expected Oopsie output sequence in the latest 3 messages:
        // 1) message with image prompt block, 2) system warning block, 3) regular character message.
        const _hasImagePromptBlock = (txt: string): boolean => /\u2997[\s\S]*?(?:\u2998|\u27ed)/.test(String(txt || ""));
        const verifyState = await getChatState();
        const verifyThreadId = getThreadId(verifyState.currentPersonaId, targetContact.lorebookId, !!targetContact.isGroup);
        const verifyThread = verifyState.threads[verifyThreadId] || [];
        const last3 = verifyThread.slice(-3);

        const hasPromptMessage = last3.length >= 1 && last3[0].senderId === charaId && _hasImagePromptBlock(last3[0].text || "");
        const hasSystemMessage = last3.length >= 2 && last3[1].senderId === SYSTEM_ID;
        const hasRegularMessage = last3.length >= 3 && last3[2].senderId === charaId && !_hasImagePromptBlock(last3[2].text || "");
        const isValidOopsieGeneration = last3.length === 3 && hasPromptMessage && hasSystemMessage && hasRegularMessage;

        if (!isValidOopsieGeneration) {
            if (spentPoints > 0) {
                const refundData = await getClickrData();
                refundData.clickrScore = (refundData.clickrScore || 0) + spentPoints;
                await saveClickrData(refundData);
            }
            api.v1.ui.toast("Wrong generation, points refunded. Try again.", { type: "error" });
            return;
        }

        await awardClickrPoints(4);
        await setNewMessageNotice(targetContact.lorebookId);
    } finally {
        isGeneratingChat = false;
        _forcedGenSenderId = null;
        _generationInitiatorScreen = null; // Clear after generation completes
        await refreshUiAfterGenerationEnded();
    }
}


