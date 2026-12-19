// ── Clickr: Party Starter, Give a Hand & Oopsie ─────────────────────────────
// 9.1.11: one number for the button, its text and the purchase.
const PARTY_STARTER_MIN_CONTACTS = 2;

function getPartyStarterEligibleContacts(state: any): ChatContact[] {
    return (state.contacts || []).filter((c: ChatContact) =>
        !c.isGroup &&
        c.lorebookId !== state.currentPersonaId &&
        c.lorebookId !== PROTAGONIST_ID &&
        c.inContacts !== false
    );
}

function parsePartyStarterResponse(raw: string): { name: string; members: string[]; context: string; logo: string } | null {
    const cleaned = String(raw || "")
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .replace(/⟅\s*THOUGHT\s*:[\s\S]*?(?:⟆|$)/gi, "")
        .replace(/\[\s*THOUGHT\s*:[\s\S]*?(?:\]|$)/gi, "")
        .trim();
    const getField = (label: string): string => {
        const m = cleaned.match(new RegExp(`^\\s*${label}\\s*:\\s*(.+)$`, "im"));
        return (m?.[1] || "").trim();
    };
    const name = getField("NAME");
    const membersRaw = getField("MEMBERS");
    const context = getField("CONTEXT");
    const logo = getField("LOGO");
    if (!name || !membersRaw || !context || !logo) return null;
    const members = membersRaw
        .split(/[,;\n]+/g)
        .map(v => v.trim())
        .filter(Boolean);
    if (members.length === 0) return null;
    return { name, members, context, logo };
}

async function openPartyStarterWarningModal(): Promise<boolean> {
    return await new Promise<boolean>(async (_resolve) => {
        let modalHandle: any = null;
        let _settled = false;
        const resolve = (v: boolean) => { if (!_settled) { _settled = true; _resolve(v); } };
        modalHandle = await navModalOpen({
            title: "Warning",
            size: "small",
            content: [
                api.v1.ui.part.text({
                    text: "This action will generate a significant amount of messages and may take up to a couple minutes. You will know it is ready when the buttons turn active again. Please, do not interrups the process not to lose your points."
                }),
                api.v1.ui.part.row({
                    style: { justifyContent: "flex-end", gap: "8px", marginTop: "10px" },
                    content: [
                        api.v1.ui.part.button({
                            iconId: "check",
                            text: "Okay",
                            style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                            callback: async () => {
                                if (modalHandle) await modalHandle.close();
                                resolve(true);
                            }
                        }),
                        api.v1.ui.part.button({
                            iconId: "x",
                            text: "Nevermind",
                            callback: async () => {
                                if (modalHandle) await modalHandle.close();
                                resolve(false);
                            }
                        })
                    ]
                })
            ]
        });
        try { modalHandle?.closed?.then(() => resolve(false)).catch(() => resolve(false)); } catch {}
    });
}

async function runPartyStarterPurchase(): Promise<void> {
    if (anyGenerationInProgress()) {
        api.v1.ui.toast("Wait until current generation is finished.", { type: "info" });
        return;
    }

    const accepted = await openPartyStarterWarningModal();
    if (!accepted) return;
    // 9.1.11: check again. A second warning window, or a reply, can be open by now.
    if (anyGenerationInProgress()) {
        api.v1.ui.toast("Wait until current generation is finished.", { type: "info" });
        return;
    }

    let pointsSpent = false;
    _isClickrShopBusy = true;
    if (_currentScreen === "clickr") await renderPhoneClickr();

    const refundPoints = async () => {
        if (!pointsSpent) return;
        const refundData = await getClickrData();
        refundData.clickrScore = (refundData.clickrScore || 0) + PARTY_STARTER_COST;
        await saveClickrData(refundData);
    };

    try {
        const clickrData = await getClickrData();
        if ((clickrData.clickrScore || 0) < PARTY_STARTER_COST) {
            api.v1.ui.toast("Not enough Credits.", { type: "warning" });
            return;
        }
        clickrData.clickrScore -= PARTY_STARTER_COST;
        await saveClickrData(clickrData);
        pointsSpent = true;
        if (_currentScreen === "clickr") await renderPhoneClickr();

        const state = await getChatState();
        const eligibleContacts = getPartyStarterEligibleContacts(state);
        if (eligibleContacts.length < PARTY_STARTER_MIN_CONTACTS) {
            throw new Error(`Need at least ${PARTY_STARTER_MIN_CONTACTS} non-group contacts.`);
        }

        const allEntries = await api.v1.lorebook.entries();
        const loreBlocks: string[] = [];
        for (const contact of eligibleContacts) {
            const entry = allEntries.find(e => e.id === contact.lorebookId);
            if (!entry || !(entry.text || "").trim()) continue;
            loreBlocks.push(`--- Character: ${entry.displayName} ---\n${entry.text}`);
        }
        if (loreBlocks.length === 0) {
            throw new Error("No lorebook text found for eligible contacts.");
        }

        const imageGenInstruction = (await getLlmInstructionText("image_gen_prompt")) || "";
        const genParams = await getEffectiveGenParams();
        const partyStarterBlock = await getLlmInstructionText("clickr_party_starter");
        const requestMessages: Message[] = [
            {
                role: 'user',
                content: [
                    "[ CONTACT LOREBOOKS ]",
                    loreBlocks.join("\n\n"),
                    imageGenInstruction,
                    partyStarterBlock
                ].filter(Boolean).join("\n\n")
            }
        ];

        const response = await routedGenerate(requestMessages, { ...genParams, max_tokens: 400 });
        await appendOutputTokenUsage((response?.choices?.[0]?.text || ""), genParams.model, "Clickr");
        const rawReply = (response?.choices?.[0]?.text || "").trim();
        const parsed = parsePartyStarterResponse(rawReply);
        if (!parsed) {
            throw new Error("Values NAME, MEMBERS, CONTEXT or LOGO were not found.");
        }

        const aliasToLoreId = new Map<string, string>();
        const addAlias = (alias: string, lorebookId: string) => {
            const norm = (alias || "").trim().toLowerCase();
            if (!norm) return;
            if (!aliasToLoreId.has(norm)) aliasToLoreId.set(norm, lorebookId);
            const first = norm.split(/\s+/)[0] || "";
            if (first && !aliasToLoreId.has(first)) aliasToLoreId.set(first, lorebookId);
        };

        for (const contact of eligibleContacts) {
            const entry = allEntries.find(e => e.id === contact.lorebookId);
            addAlias(contact.displayName, contact.lorebookId);
            addAlias(contact.charId || "", contact.lorebookId);
            addAlias(contact.lorebookId, contact.lorebookId);
            if (entry) {
                addAlias(entry.displayName || "", contact.lorebookId);
                for (const key of (entry.keys || [])) {
                    addAlias((key || "").replace(/^\/+|\/+$/g, ""), contact.lorebookId);
                }
            }
        }

        const unresolvedMembers: string[] = [];
        const resolvedMemberIds: string[] = [];
        const seen = new Set<string>();
        for (const rawMember of parsed.members) {
            const norm = rawMember.trim().toLowerCase();
            const first = norm.split(/\s+/)[0] || "";
            const resolvedId = aliasToLoreId.get(norm) || aliasToLoreId.get(first) || "";
            if (!resolvedId) {
                unresolvedMembers.push(rawMember);
                continue;
            }
            if (resolvedId === state.currentPersonaId || resolvedId === PROTAGONIST_ID) continue;
            if (seen.has(resolvedId)) continue;
            seen.add(resolvedId);
            resolvedMemberIds.push(resolvedId);
        }

        if (resolvedMemberIds.length === 0) {
            throw new Error("No valid participants were resolved from MEMBERS.");
        }

        const initialMemberIds = resolvedMemberIds.slice(0, 6);
        const newGroupId = api.v1.uuid();
        const newGroup: ChatContact = {
            lorebookId: newGroupId,
            displayName: parsed.name,
            isGroup: true,
            memberIds: [...initialMemberIds],
            groupMemberOfflineStates: Object.fromEntries(initialMemberIds.map(id => [id, false])),
            localContext: parsed.context,
            avatarPrompt: parsed.logo,
            banWords: "",
            banTags: "",
            forceTags: ""
        };

        const freshState = await getChatState();
        freshState.contacts.push(newGroup);
        freshState.threads[newGroupId] = freshState.threads[newGroupId] || [];
        await saveChatState(freshState);

        for (const memberId of initialMemberIds) {
            const memberName = await resolveDisplayName(memberId);
            await insertSystemMessage(newGroupId, `[ ${memberName} added to «${parsed.name}» ]`);
        }

        if (unresolvedMembers.length > 0) {
            api.v1.ui.toast(`Party Starter: member not found: ${unresolvedMembers.join(", ")}`, { type: "warning" });
        }

        let sentCount = 0;
        const simulateOnce = async (forcedSenderId: string, transientInstruction?: string) => {
            _forcedGenSenderId = forcedSenderId;
            if (await generateChatReply(newGroupId, null, false, false, undefined, async () => {}, transientInstruction, true)) sentCount++;
        };

        const senderPool = [...initialMemberIds];
        const warmupCount = api.v1.random.int(6, 8);
        for (let i = 0; i < warmupCount; i++) {
            if (senderPool.length === 0) break;
            const senderId = senderPool[api.v1.random.int(0, senderPool.length - 1)];
            try { await simulateOnce(senderId); } catch {}
            if (i === 1 && sentCount === 0) break;
        }
        // 9.1.11: two messages in a row failed and there is none yet (offline, or no writing
        // allowance). Take the empty group away again and give the Credits back.
        if (sentCount === 0) {
            const undoState = await getChatState();
            undoState.contacts = undoState.contacts.filter(c => c.lorebookId !== newGroupId);
            delete undoState.threads[newGroupId];
            await saveChatState(undoState);
            throw new Error("No message came. You got your Credits back.");
        }

        const personaNameForInvite = await resolveDisplayName(state.currentPersonaId);
        const inviteInstruction = await getLlmInstructionText("clickr_invite_to_group", undefined, { PERSONA_NAME: personaNameForInvite });

        const inviteCount = api.v1.random.int(3, 4);
        for (let i = 0; i < inviteCount; i++) {
            if (senderPool.length === 0) break;
            const senderId = senderPool[api.v1.random.int(0, senderPool.length - 1)];
            try { await simulateOnce(senderId, inviteInstruction); } catch {}
        }

        await insertSystemMessage(newGroupId, `[ ${personaNameForInvite} added to «${parsed.name}» ]`);

        const finalState = await getChatState();
        const finalGroup = finalState.contacts.find(c => c.lorebookId === newGroupId);
        if (finalGroup) {
            const memberSet = new Set<string>(finalGroup.memberIds || []);
            memberSet.add(state.currentPersonaId); // 9.1.11: the persona who paid, also after a switch
            finalGroup.memberIds = Array.from(memberSet);
            syncGroupMemberOfflineStates(finalGroup);
            await saveChatState(finalState);
        }

        await setNewMessageNotice(newGroupId);
        api.v1.ui.toast(`Party Starter created: ${parsed.name}`, { type: "success" });
    } catch (e) {
        await refundPoints();
        if (_currentScreen === "clickr") await renderPhoneClickr();
        api.v1.ui.toast(`Party Starter failed: ${String(e).slice(0, 140)}`, { type: "error" });
    } finally {
        _forcedGenSenderId = null;
        _isClickrShopBusy = false;
        if (_currentScreen === "clickr") await renderPhoneClickr();
        else await refreshUiAfterGenerationEnded();
    }
}


async function runGiveAHandPurchase(): Promise<void> {
    if (await chatImagesBlocked()) {
        api.v1.ui.toast("Images are off in this story.", { type: "info" });
        return;
    }
    if (anyGenerationInProgress()) {
        api.v1.ui.toast("Wait until current generation is finished.", { type: "info" });
        return;
    }

    let pointsSpent = false;

    _isClickrShopBusy = true;
    if (_currentScreen === "clickr") await renderPhoneClickr();

    const refundPoints = async () => {
        if (!pointsSpent) return;
        const refundData = await getClickrData();
        refundData.clickrScore = (refundData.clickrScore || 0) + GIVE_A_HAND_COST;
        await saveClickrData(refundData);
    };

    try {
        const clickrData = await getClickrData();
        if ((clickrData.clickrScore || 0) < GIVE_A_HAND_COST) {
            api.v1.ui.toast("Not enough Credits.", { type: "warning" });
            return;
        }
        clickrData.clickrScore -= GIVE_A_HAND_COST;
        await saveClickrData(clickrData);
        pointsSpent = true;
        if (_currentScreen === "clickr") await renderPhoneClickr();

        const state = await getChatState();
        const eligibleChats = await clickrAdultTargets(state, false);
        if (eligibleChats.length === 0) {
            await refundPoints();
            api.v1.ui.toast(CLICKR_NO_ADULTS, { type: "warning" });
            return;
        }

        const targetContact = eligibleChats[api.v1.random.int(0, eligibleChats.length - 1)];
        const _handThreadId = getThreadId(state.currentPersonaId, targetContact.lorebookId, false);
        const _handPrefs = await getPrefs();
        if (applyClickrAutoRealismForThread(state, _handThreadId, "gh", _handPrefs)) {
            await saveChatState(state);
        }

        const charaName = targetContact.displayName;
        const charaId = targetContact.lorebookId;
        const firstInstruction = await getLlmInstructionText("clickr_lust_proactive_message", undefined, { CONTACT_NAME: charaName });
        const imageInstruction = await getLlmInstructionText("clickr_lust_proactive_image", undefined, { CONTACT_NAME: charaName });

        const firstCount = api.v1.random.int(2, 3);
        for (let i = 0; i < firstCount; i++) {
            const sent = await generateChatReply(charaId, null, false, false, undefined, async (cid) => { await setNewMessageNotice(cid, "New Message"); }, firstInstruction, true, true, false);
            // 9.1.11: the reply shows its own error and does not throw.
            if (!sent && i === 0) throw new Error("No message came. You got your Credits back.");
        }

        await generateChatReply(charaId, null, false, false, undefined, async (cid) => { await setNewMessageNotice(cid, "New Message"); }, imageInstruction, true, false, true);

        const secondCount = api.v1.random.int(1, 2);
        for (let i = 0; i < secondCount; i++) {
            await generateChatReply(charaId, null, false, false, undefined, async (cid) => { await setNewMessageNotice(cid, "New Message"); }, firstInstruction, true, true, false);
        }
    } catch (e) {
        await refundPoints();
        if (_currentScreen === "clickr") await renderPhoneClickr();
        api.v1.ui.toast(`Give A Hand failed: ${String(e).slice(0, 140)}`, { type: "error" });
    } finally {
        _isClickrShopBusy = false;
        if (_currentScreen === "clickr") await renderPhoneClickr();
        else await refreshUiAfterGenerationEnded();
    }
}

async function openOopsieTargetSelection(startedOnClickr: boolean): Promise<void> {
    const selectState = await getChatState();
    const selectableContacts = await clickrAdultTargets(selectState, true);

    if (selectableContacts.length === 0) {
        api.v1.ui.toast(CLICKR_NO_ADULTS, { type: "warning" });
        return;
    }

    let selModalHandle: any = null;
    const targetButtons = [];

    for (const targetContact of selectableContacts) {
        targetButtons.push(api.v1.ui.part.button({
            text: targetContact.displayName || targetContact.lorebookId,
            style: {
                width: "100%",
                border: "1px solid rgba(200, 200, 200, 0.4)",
                borderRadius: "6px",
                margin: "0",
                padding: "0 10px",
                textAlign: "left",
                cursor: "pointer"
            },
            callback: async () => {
                if (_isClickrShopBusy) return;

                _isClickrShopBusy = true;
                selModalHandle?.close();

                try {
                    const costData = await getClickrData();
                    if (costData.clickrScore < GET_THE_OOPSIE_COST) {
                        api.v1.ui.toast("Not enough Credits.", { type: "warning" });
                        return;
                    }

                    costData.clickrScore -= GET_THE_OOPSIE_COST;
                    await saveClickrData(costData);
                    await renderPhoneClickr();

                    const genState = await getChatState();
                    const selectedContact = genState.contacts.find(c => c.lorebookId === targetContact.lorebookId);
                    if (selectedContact) {
                        await runOopsie(selectedContact, GET_THE_OOPSIE_COST);
                    }
                } catch (e) {
                    const refundData = await getClickrData();
                    refundData.clickrScore = (refundData.clickrScore || 0) + GET_THE_OOPSIE_COST;
                    await saveClickrData(refundData);
                    if (_currentScreen === "clickr") await renderPhoneClickr();
                    api.v1.ui.toast(`Oopsie failed: ${String(e).slice(0, 140)}`, { type: "error" });
                } finally {
                    _isClickrShopBusy = false;
                    if (_currentScreen === "clickr" && startedOnClickr) {
                        await renderPhoneClickr();
                    }
                }
            }
        }));
    }

    selModalHandle = await navModalOpen({
        title: "Pick the Target",
        size: "small",
        content: [
            api.v1.ui.part.column({
                style: { gap: "4px", height: "200px", overflow: "auto" },
                content: targetButtons
            })
        ]
    });
}

