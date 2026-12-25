// ── Messenger: This chat menu ───────────────────────────────────────────────
// Context Menu for a chat (bookmark button). Callable from chat header or Crucial Circumstances manager.
// 8.70.0: the lorebook / chat picker, shared by the chat menu and the character page.
async function openAwarenessPicker(
    title: string,
    candidates: Array<{ id: string; label: string }>,
    selectedIds: string[],
    applySelected: (ids: string[]) => Promise<void>,
    emptyLabel: string,
    filterPlaceholder = "Filter lorebook...",
    after?: () => Promise<void>
): Promise<void> {
    let _pickerHandle: any = null;
    let _search = "";
    let _selected = [...selectedIds];
    let _debounce: any = null;

    const _renderPicker = () => {
        const query = _search.trim().toLowerCase();
        const visible = query
            ? candidates.filter(e => (e.label || "").toLowerCase().includes(query) || (e.id || "").toLowerCase().includes(query))
            : candidates;
        const checks = visible.map(e => api.v1.ui.part.box({
            style: { background: "transparent", margin: "0", border: "none" },
            content: [api.v1.ui.part.checkboxInput({
                label: e.label,
                initialValue: _selected.includes(e.id),
                    style: { margin: "0", border: "none", background: "transparent" },
                onChange: (checked) => {
                    if (checked) {
                        if (!_selected.includes(e.id)) _selected.push(e.id);
                    } else {
                        _selected = _selected.filter(id => id !== e.id);
                    }
                }
            })]
        }));
        return [
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "0", marginBottom: "8px", paddingRight: "4px" },
                content: [
                    api.v1.ui.part.button({
                        iconId: "search",
                        text: "",
                        style: { width: "28px", minWidth: "28px", height: "28px", padding: "0", border: "none", background: "transparent", opacity: 0.55, cursor: "default", pointerEvents: "none", marginRight: "2px", display: "flex", alignItems: "center", justifyContent: "center" },
                        callback: async () => {}
                    }),
                    api.v1.ui.part.textInput({
                        initialValue: _search,
                        placeholder: filterPlaceholder,
                        onChange: async (val) => {
                            _search = val;
                            if (_debounce) api.v1.timers.clearTimeout(_debounce);
                            _debounce = api.v1.timers.setTimeout(async () => {
                                if (_pickerHandle) _pickerHandle.close();
                                _pickerHandle = await navModalOpen({ title, size: "small", content: _renderPicker() });
                            }, 300);
                        },
                        style: { flexGrow: "1", marginTop: "0", marginBottom: "0", paddingRight: "24px" }
                    }),
                    api.v1.ui.part.button({
                        iconId: "x",
                        text: "",
                        style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "24px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                        callback: async () => {
                            if (!_search) return;
                            _search = "";
                            if (_pickerHandle) _pickerHandle.close();
                            _pickerHandle = await navModalOpen({ title, size: "small", content: _renderPicker() });
                        }
                    })
                ]
            }),
            api.v1.ui.part.column({
                style: { maxHeight: "240px", overflowY: "auto", border: "1px solid var(--color-border, #444)", padding: "4px 10px", borderRadius: "5px", margin: "0", background: "transparent" },
                content: checks.length > 0 ? checks : [api.v1.ui.part.text({ text: emptyLabel })]
            }),
            api.v1.ui.part.row({
                style: { gap: "6px", marginTop: "6px" },
                content: [
                    api.v1.ui.part.button({
                        text: "Select ALL",
                        style: { height: "24px", fontSize: "0.78em", flexGrow: 1, padding: "0", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            _selected = visible.map(e => e.id);
                            if (_pickerHandle) _pickerHandle.close();
                            _pickerHandle = await navModalOpen({ title, size: "small", content: _renderPicker() });
                        }
                    }),
                    api.v1.ui.part.button({
                        text: "Reset Selection",
                        style: { height: "24px", fontSize: "0.78em", flexGrow: 1, padding: "0", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            _selected = [];
                            if (_pickerHandle) _pickerHandle.close();
                            _pickerHandle = await navModalOpen({ title, size: "small", content: _renderPicker() });
                        }
                    })
                ]
            }),
            api.v1.ui.part.button({
                text: "Apply",
                style: { marginTop: "10px", height: "32px", width: "100%", display: "flex", alignItems: "center", justifyContent: "center" },
                callback: async () => {
                    await applySelected(normalizeAwarenessIds(_selected));
                    if (_pickerHandle) _pickerHandle.close();
                    if (after) await after();
                }
            })
        ];
    };

    _pickerHandle = await navModalOpen({ title, size: "small", content: _renderPicker() });
}

async function openContactContextMenuModal(contactId: string, isTyping = false): Promise<void> {
    try { await migrateDirectorScenario(contactId); } catch {}
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return;
    const threadId = getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
    const headerPrefs = await getPrefs();
    let thoughtModalHandle: any = null;

                    const s = await getChatState();
                    const _curThought = (s.threadThoughts || {})[threadId];
                    const _thoughtHas = !!((_curThought?.thought || "").trim());
                    const _modalPrefs = await getPrefs();
                    const _ctxCache = await getAppCache();
                    const _thoughtWordsDisplay = Math.max(12, Math.min(96, Math.round(((_modalPrefs.thoughtWordsLimit ?? 32)) / 4) * 4));
                    const _threadLogs = s.threads[threadId] || [];
                    const _lastMsg = (() => {
                        for (let i = _threadLogs.length - 1; i >= 0; i--) {
                            const _m = _threadLogs[i];
                            if (_m && _m.senderId !== SYSTEM_ID) return _m;
                        }
                        return null;
                    })();
                    const _thoughtMsgId = (_curThought as any)?.msgId as string | undefined;
                    const _thoughtFrozen = !!((_ctxCache.chat_sim_thought_frozen || {})[threadId]);
                    const _thoughtIsStale = !!_curThought && (_modalPrefs.enableCoT !== true) && !!_lastMsg && (
                        (_thoughtMsgId ? _thoughtMsgId !== _lastMsg.id : false) || _lastMsg.senderId === s.currentPersonaId
                    );
                    const _cmContact = s.contacts.find(x => x.lorebookId === contact.lorebookId) || contact;
                    let _cmPcText = getContactLocalContext(_cmContact);
                    let _cmForceLocal = getContactStrengthenLocalContext(_cmContact);
                    let _cmPcLang = (_cmContact.replyLanguage || "").trim();
                    let _cmLorebookAwareness = normalizeAwarenessIds(_cmContact.lorebookAwareness);
                    let _cmChatsAwareness = normalizeAwarenessIds(_cmContact.chatsAwareness);
                    let _cmOverrideLang = contact.isGroup ? getContactOverridePreferableLanguage(_cmContact) : false;
                    const _cmHalfBtnStyle: Record<string, string> = {
                        flexGrow: "1",
                        maxWidth: "50%",
                        margin: "0",
                        padding: "4px 8px",
                        textAlign: "center",
                        justifyContent: "center"
                    };
                    const _cmHalfBtnRowStyle: Record<string, string> = {
                        gap: "4px",
                        margin: "0 0 6px",
                        flexWrap: "wrap"
                    };
                    const _cmCheckboxWrapStyle: Record<string, string> = {
                        width: "100px",
                        minWidth: "100px",
                        flexShrink: "0",
                        margin: "0",
                        border: "none"
                    };
                    const _cmCheckboxStyle: Record<string, string> = {
                        margin: "0",
                        padding: "0",
                        fontSize: "0.8em",
                        border: "none"
                    };
                    const _buildLorebookAwarenessCandidates = async (_state: ChatStorage): Promise<Array<{ id: string; label: string }>> => {
                        const _groupMemberSet = new Set<string>((contact.isGroup ? (contact.memberIds || []) : []).filter(Boolean));
                        const entries = await api.v1.lorebook.entries();
                        return entries
                            .filter(e => e.id !== contact.lorebookId)
                            .filter(e => !(contact.isGroup && _groupMemberSet.has(e.id)))
                            .map(e => ({ id: e.id, label: loreAwarenessLabel(e) }));
                    };
                    const _buildChatAwarenessCandidates = async (_state: ChatStorage): Promise<Array<{ id: string; label: string }>> => {
                        return buildThreadAwarenessCandidates(_state, threadId);
                    };
                    // 9.1.11: one save at a time, and keys pressed meanwhile share the next one.
                    // So the last letters are never lost.
                    let _cmSaveRun: Promise<void> = Promise.resolve();
                    let _cmSaveWaits = false;
                    const _cmSavePc = (): Promise<void> => {
                        if (!_cmSaveWaits) {
                            _cmSaveWaits = true;
                            _cmSaveRun = _cmSaveRun.catch(() => {}).then(() => { _cmSaveWaits = false; return _cmSavePcNow(); });
                        }
                        return _cmSaveRun;
                    };
                    const _cmSavePcNow = async () => {
                        const s2 = await getChatState();
                        const c = s2.contacts.find(x => x.lorebookId === contact.lorebookId);
                        if (c) {
                            c.localContext = _cmPcText.trim() || undefined;
                            delete (c as any).persistentContext;
                            c.strengthenLocalContext = _cmForceLocal ? true : undefined;
                            delete (c as any).strengthenPersistentContext;
                            c.replyLanguage = _cmPcLang.trim() || undefined;
                            c.lorebookAwareness = normalizeAwarenessIds(_cmLorebookAwareness);
                            c.chatsAwareness = normalizeChatsAwarenessToThreadIds(
                                normalizeAwarenessIds(_cmChatsAwareness),
                                s2,
                                s2.currentPersonaId
                            );
                            if (contact.isGroup) {
                                c.overridePreferableLanguage = _cmOverrideLang ? true : undefined;
                                delete (c as any).disableMembersSettings;
                            }
                            await saveChatState(s2);
                        }
                    };
                    const _sanitizeAwarenessLists = async () => {
                        const s2 = await getChatState();
                        const loreCandidates = await _buildLorebookAwarenessCandidates(s2);
                        const chatCandidates = await _buildChatAwarenessCandidates(s2);
                        const loreSet = new Set(loreCandidates.map(x => x.id));
                        const chatSet = new Set(chatCandidates.map(x => x.id));
                        const nextLore = normalizeAwarenessIds(_cmLorebookAwareness).filter(id => loreSet.has(id));
                        const nextChats = normalizeChatsAwarenessToThreadIds(
                            normalizeAwarenessIds(_cmChatsAwareness),
                            s2,
                            s2.currentPersonaId
                        ).filter(id => chatSet.has(id));
                        const changed =
                            nextLore.length !== _cmLorebookAwareness.length || nextLore.some((id, i) => id !== _cmLorebookAwareness[i]) ||
                            nextChats.length !== _cmChatsAwareness.length || nextChats.some((id, i) => id !== _cmChatsAwareness[i]);
                        _cmLorebookAwareness = nextLore;
                        _cmChatsAwareness = nextChats;
                        if (changed) await _cmSavePc();
                    };
                    await _sanitizeAwarenessLists();
                    const _cmLangPlaceholders = [
                        "Russian pre-revolutionary",
                        "USA with rural Southern accent",
                        "broken English with strong Japanese accent",
                        "no words, strict emoji communication"
                    ];
                    const _cmLangPlaceholder = _cmLangPlaceholders[Math.floor(Math.random() * _cmLangPlaceholders.length)];
                    const _cmInsertPlaceholders = [
                        "Liru remembers something",
                        "Pachira will go to bed now",
                        "Aiko hears a noise outside",
                        "Uma will write in japanese from now on"
                    ];
                    const _cmInsertPlaceholder = _cmInsertPlaceholders[Math.floor(Math.random() * _cmInsertPlaceholders.length)];
                    const _openAwarenessPickerModal = async (
                        title: string,
                        candidates: Array<{ id: string; label: string }>,
                        selectedIds: string[],
                        applySelected: (ids: string[]) => Promise<void>,
                        emptyLabel: string,
                        filterPlaceholder = "Filter lorebook..."
                    ) => openAwarenessPicker(title, candidates, selectedIds, applySelected, emptyLabel, filterPlaceholder, async () => {
                        if (thoughtModalHandle) thoughtModalHandle.close();
                        await openContactContextMenuModal(contactId, isTyping);
                    });
                    const _openLorebookAwarenessModal = async () => {
                        const s2 = await getChatState();
                        const candidates = await _buildLorebookAwarenessCandidates(s2);
                        await _openAwarenessPickerModal(
                            "Find By Name",
                            candidates,
                            _cmLorebookAwareness,
                            async (ids: string[]) => {
                                _cmLorebookAwareness = ids;
                                await _cmSavePc();
                            },
                            "No lorebook entries found."
                        );
                    };
                    const _openChatAwarenessModal = async () => {
                        const s2 = await getChatState();
                        const candidates = await _buildChatAwarenessCandidates(s2);
                        const selectedThreadIds = normalizeChatsAwarenessToThreadIds(
                            _cmChatsAwareness,
                            s2,
                            s2.currentPersonaId
                        );
                        await _openAwarenessPickerModal(
                            "Add Chat",
                            candidates,
                            selectedThreadIds,
                            async (ids: string[]) => {
                                _cmChatsAwareness = normalizeChatsAwarenessToThreadIds(ids, s2, s2.currentPersonaId);
                                await _cmSavePc();
                            },
                            "No chats with messages found.",
                            "Filter chats..."
                        );
                    };
                    let insertLabel = "";
                    const _createSceneShot = async () => {
                        if (isGeneratingChat || isGeneratingSceneShot || isSummarizingChat) {
                            api.v1.ui.toast("Wait until current generation is finished.", { type: "info" });
                            return;
                        }
                        isGeneratingSceneShot = true;
                        await renderChatWindow(contactId, false);
                        try {
                            if (thoughtModalHandle) thoughtModalHandle.close();
                            const sceneContext = await buildSceneShotGenerationContext(contactId);
                            if (!sceneContext) {
                                api.v1.ui.toast("Could not build scene shot context.", { type: "error" });
                                return;
                            }
                            api.v1.ui.toast("Generating scene shot prompt...", { type: "info" });
                            const scenePrompt = await generateSceneShotPrompt(contactId, sceneContext);
                            if (!scenePrompt) {
                                api.v1.ui.toast("Scene shot prompt is empty.", { type: "warning" });
                                return;
                            }
                            const wrapped = `[ ${scenePrompt} ]`;
                            const sceneMsgId = await insertSystemMessage(contactId, wrapped);
                            if (sceneMsgId) {
                                await upsertImgRequest(sceneMsgId, scenePrompt, 'H', false, false, null, { cfgRescale: 0.5, chatContactId: contactId });
                            }
                            api.v1.ui.toast("Scene shot block created.", { type: "success" });
                        } catch (e) {
                               api.v1.ui.toast(`Scene shot error: ${(e as Error).message || e}`, { type: "error" });
                        } finally {
                            isGeneratingSceneShot = false;
                            await redrawChatIfOpen(contactId);
                        }
                    };
                    const _thisChatViewAtOpen = _chatMenuView;
                    const _cmSummaryOldest = (await getAppCache()).summary_oldest === true;
                    const _tcGo = (view: string) => async () => {
                        try { thoughtModalHandle?.close(); } catch {}
                        _chatMenuView = view;
                        await openContactContextMenuModal(contactId, isTyping);
                    };
                    const _tcRow = (icon: string, title: string, line: string, cb: () => Promise<void>) => api.v1.ui.part.button({
                        text: `${icon}  ${title}  \u203a\n${line}`,
                        style: { width: "100%", padding: "8px 10px", margin: "3px 0", textAlign: "left", whiteSpace: "pre-line", lineHeight: "1.35", fontSize: "0.86em", display: "block" },
                        callback: cb
                    });
                    const _tcJoin = (xs: string[]) => xs.filter(Boolean).join(" \u00b7 ");
                    const _tcSit = String(_cmPcText || "").replace(/\s+/g, " ").trim();
                    const _thisChatLanding: UIPart[] = _chatMenuView !== null ? [] : [
                        _tcRow("\u{1F4CD}", "Situation", _tcSit ? (_tcSit.length > 70 ? _tcSit.slice(0, 68) + "\u2026" : _tcSit) : "no circumstances or premise set", _tcGo("situation")),
                        _tcRow("\u{1F9E0}", "What they know", _tcJoin([`${_cmLorebookAwareness.length} lorebook`, `${_cmChatsAwareness.length} chat${_cmChatsAwareness.length === 1 ? "" : "s"}`]), _tcGo("know")),
                        _tcRow("\u{1F310}", "Language", _cmPcLang ? `${_cmPcLang}${contact.isGroup && _cmOverrideLang ? " (overrides members)" : ""}` : "the default", _tcGo("runs")),
                        ...(contact.isGroup ? [_tcRow("\u{1F4AC}", "How they text", "texting style and rules", _tcGo("texting"))]
                            : [_tcRow("\u{1F4AC}", "How they text", `on ${contact.displayName}'s page`, async () => {
                                try { thoughtModalHandle?.close(); } catch {}
                                await openCharacterSection(contactId, "texting");
                            })]),
                        ...(contact.isGroup && !isEavesdropThread(contact) ? [_tcRow(
                            "\u{1F465}",
                            "Multiple replies",
                            isGroupMultiReplyEnabled(_cmContact, _modalPrefs)
                                ? `On \u2014 1\u20133 members may reply at once${typeof _cmContact.groupMultiReply !== "boolean" ? " (default)" : ""}`
                                : `Off \u2014 one member per turn${typeof _cmContact.groupMultiReply !== "boolean" ? " (default)" : ""}`,
                            async () => {
                                const st = await getChatState();
                                const c = st.contacts.find(x => x.lorebookId === contactId);
                                if (!c) return;
                                const next = !isGroupMultiReplyEnabled(c, await getPrefs());
                                c.groupMultiReply = next;
                                await saveChatState(st);
                                api.v1.ui.toast(next ? "Multiple members can now reply in one turn." : "Back to one member per turn.", { type: "info" });
                                try { thoughtModalHandle?.close(); } catch {}
                                await openContactContextMenuModal(contactId, isTyping);
                            }
                        )] : []),
                        _tcRow("\u{1F3AC}", "Director", "whisper, inserts, photo next, beats, skip ahead, secrets", async () => {
                            try { thoughtModalHandle?.close(); } catch {}
                            await openDirectorHome(contactId);
                        }),
                        _tcRow("\u{1F4D6}", "Story", "transcript, write as prose, hand off, epilogue", async () => {
                            try { thoughtModalHandle?.close(); } catch {}
                            await openStoryHubModal(contact);
                        }),
                        _tcRow("\u{1F50D}", "Under the hood", "time stamps, view the full context", _tcGo("hood")),
                        // 9.1.10: end the conversation (messenger/leaving.ts).
                        ...(contact.isGroup || contactId === LOCATION_CHAT_ID ? [] : [_tcRow("\u{1F6AA}", "End the conversation", "you leave the chat; pick it up later after a time skip", async () => {
                            try { thoughtModalHandle?.close(); } catch {}
                            const _lf = await chatLeftFor(contactId);
                            if (_lf.left) { api.v1.ui.toast("Someone already left this chat. Use the bar above the input.", { type: "info" }); return; }
                            await leaveChatAsYou(contactId);
                            await renderChatWindow(contactId, false);
                        })]),
                        api.v1.ui.part.text({ text: "Images, compact view, swipe controls and Scrollr in chats are in Settings \u203a Chats.", style: { fontSize: "0.68em", opacity: "0.45", margin: "8px 0 4px", textAlign: "center", lineHeight: "1.4" } })
                    ];
                    thoughtModalHandle = await navModalOpen({
                        title: _chatMenuView ? `${contact.displayName} \u00b7 ${THIS_CHAT_TITLES[_chatMenuView] || "This chat"}` : `This chat \u00b7 ${contact.displayName}`,
                        size: "small",
                        content: [
                            ...(_chatMenuView === null ? _thisChatLanding : []),
                            ...(_chatMenuView === "situation" ? [
                            // ── Local Context ──────────────────────────────────────────────
                            api.v1.ui.part.row({
                                style: { alignItems: "center", gap: "8px", margin: "4px 0 0" },
                                content: [
                                    api.v1.ui.part.text({
                                        text: "Define crucial circumstances for this chat",
                                        style: { fontSize: "0.85em", opacity: 0.7, margin: "0", flexGrow: 1 }
                                    }),
                                    api.v1.ui.part.box({
                                        style: _cmCheckboxWrapStyle,
                                        content: [api.v1.ui.part.checkboxInput({
                                            label: "Force",
                                            initialValue: _cmForceLocal,
                                            style: _cmCheckboxStyle,
                                            onChange: async (v) => { _cmForceLocal = v === true; await _cmSavePc(); }
                                        })]
                                    })
                                ]
                            }),
                            api.v1.ui.part.multilineTextInput({
                                initialValue: _cmPcText,
                                placeholder: "Miku is at home wearing a comfy kigurumi, it is raining outside",
                                onChange: async (v) => { _cmPcText = v; await _cmSavePc(); },
                                style: { width: "100%", marginTop: "0", marginBottom: "0", minHeight: "90px", lineHeight: "1.2", resize: "none", wordBreak: "break-word", whiteSpace: "pre-wrap", overflowWrap: "break-word" }
                            }),
                            // Premise cards: a dramatic setup dropped into the box above.
                            api.v1.ui.part.button({
                                text: "\ud83c\udfb2 Shuffle a premise",
                                style: { width: "100%", margin: "4px 0 2px" },
                                callback: async () => {
                                    const pool = DIRECTOR_SCENARIO_CARDS.filter(c => _cmPcText.indexOf(c.text) === -1);
                                    const pick = pool[Math.floor(Math.random() * pool.length)] || DIRECTOR_SCENARIO_CARDS[0];
                                    _cmPcText = applyPremiseCard(_cmPcText, pick.text);
                                    await _cmSavePc();
                                    api.v1.ui.toast(`Premise: ${pick.name}`, { type: "info" });
                                    try { await thoughtModalHandle?.close(); } catch {}
                                    await openContactContextMenuModal(contactId, isTyping);
                                }
                            }),
                            api.v1.ui.part.button({
                                text: "Premise cards\u2026",
                                style: { width: "100%", margin: "0 0 4px" },
                                callback: async () => {
                                    let pickHandle: any = null;
                                    const usePremise = (text: string) => async () => {
                                        _cmPcText = text ? applyPremiseCard(_cmPcText, text) : applyPremiseCard(_cmPcText, "").trim();
                                        await _cmSavePc();
                                        try { await pickHandle?.close(); } catch {}
                                        try { await thoughtModalHandle?.close(); } catch {}
                                        await openContactContextMenuModal(contactId, isTyping);
                                    };
                                    pickHandle = await navModalOpen({
                                        title: "Premise cards",
                                        size: "small",
                                        content: [
                                            api.v1.ui.part.text({ text: "Adds a premise to this chat's circumstances. Picking another replaces it.", style: { fontSize: "0.78em", opacity: "0.7", margin: "0 0 6px" } }),
                                            ...DIRECTOR_SCENARIO_CARDS.map(card => api.v1.ui.part.button({
                                                text: (_cmPcText.indexOf(card.text) !== -1 ? "\u2713 " : "") + card.name,
                                                style: { width: "100%", margin: "1px 0" },
                                                callback: usePremise(card.text)
                                            })),
                                            api.v1.ui.part.button({ text: "Remove premise card", style: { width: "100%", margin: "6px 0 0", opacity: "0.8" }, callback: usePremise("") })
                                        ]
                                    });
                                }
                            }),
                            ] : []),
                            ...(_chatMenuView === "runs" ? [
                            api.v1.ui.part.row({
                                style: { alignItems: "center", justifyContent: "space-between", gap: "8px", margin: "4px 0 0" },
                                content: [
                                    api.v1.ui.part.text({ text: "Preferable Language and manner of speech", style: { fontSize: "0.85em", opacity: 0.7, margin: "0" } }),
                                    ...(contact.isGroup ? [
                                        api.v1.ui.part.box({
                                            style: _cmCheckboxWrapStyle,
                                            content: [api.v1.ui.part.checkboxInput({
                                                label: "Override",
                                                initialValue: _cmOverrideLang,
                                                onChange: async (v) => { _cmOverrideLang = v === true; await _cmSavePc(); },
                                                style: _cmCheckboxStyle
                                            })]
                                        })
                                    ] : [])
                                ]
                            }),
                            api.v1.ui.part.row({
                                style: { alignItems: "center", gap: "0", height: "32px", margin: "0 0 4px", padding: "0" },
                                content: [
                                    api.v1.ui.part.textInput({
                                        initialValue: _cmPcLang,
                                        placeholder: _cmLangPlaceholder,
                                        onChange: async (v) => { _cmPcLang = v; await _cmSavePc(); },
                                        style: PREF_LANG_INPUT_STYLE
                                    }),
                                    api.v1.ui.part.button({
                                        iconId: "x", text: "",
                                        style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                                        callback: async () => {
                                            _cmPcLang = "";
                                            await _cmSavePc();
                                            if (thoughtModalHandle) thoughtModalHandle.close();
                                            await openContactContextMenuModal(contactId, isTyping);
                                        }
                                    })
                                ]
                            }),
                            ] : []),
                            ...(_chatMenuView === "know" ? [
                            api.v1.ui.part.row({
                                style: _cmHalfBtnRowStyle,
                                content: [
                                    api.v1.ui.part.button({
                                        iconId: "book",
                                        text: `Add Lorebook (${_cmLorebookAwareness.length})`,
                                        style: _cmHalfBtnStyle,
                                        callback: async () => { await _openLorebookAwarenessModal(); }
                                    }),
                                    api.v1.ui.part.button({
                                        iconId: "smartphone",
                                        text: `Add Chat (${_cmChatsAwareness.length})`,
                                        style: _cmHalfBtnStyle,
                                        callback: async () => { await _openChatAwarenessModal(); }
                                    })
                                ]
                            }),
                            ] : []),
                            ...(_chatMenuView === "inserts" ? [
                            // ── Separator ──────────────────────────────────────────
                            api.v1.ui.part.box({
                                style: { height: "1px", background: "var(--color-border, #444)", margin: "2px 0" },
                                content: []
                            }),
                            // ── Insert As Context / Instruction ────────────────────
                            api.v1.ui.part.text({ text: "Insert a system block with context or instruction", style: { fontSize: "0.85em", opacity: 0.7, marginBottom: "0", lineHeight: "1.2" } }),
                            api.v1.ui.part.row({
                                style: { alignItems: "center", gap: "0", height: "32px", margin: "0 0 4px", padding: "0" },
                                content: [
                                    api.v1.ui.part.textInput({
                                        initialValue: insertLabel,
                                        placeholder: _cmInsertPlaceholder,
                                        onChange: (val) => { insertLabel = val; },
                                        style: { flexGrow: "1", height: "32px", margin: "0", padding: "6px 24px 6px 8px" }
                                    }),
                                    api.v1.ui.part.button({
                                        iconId: "x", text: "",
                                        style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "24px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                                        callback: async () => {
                                            insertLabel = "";
                                            if (thoughtModalHandle) thoughtModalHandle.close();
                                            await openContactContextMenuModal(contactId, isTyping);
                                        }
                                    })
                                ]
                            }),
                            api.v1.ui.part.row({
                                style: _cmHalfBtnRowStyle,
                                content: [
                                    api.v1.ui.part.button({
                                        text: "✒️ Insert As [Context]",
                                        style: _cmHalfBtnStyle,
                                        callback: async () => {
                                            if (insertLabel.trim()) {
                                                await insertSystemMessage(contactId, `[ ${insertLabel.trim()} ]`);
                                                thoughtModalHandle?.close();
                                            } else {
                                                api.v1.ui.toast("Field cannot be empty.", { type: "warning" });
                                            }
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        text: "📢 Insert As {Instruction}",
                                        style: _cmHalfBtnStyle,
                                        callback: async () => {
                                            if (insertLabel.trim()) {
                                                await insertSystemMessage(contactId, `{ ${insertLabel.trim()} }`);
                                                thoughtModalHandle?.close();
                                            } else {
                                                api.v1.ui.toast("Field cannot be empty.", { type: "warning" });
                                            }
                                        }
                                    })
                                ]
                            }),
                            ] : []),
                            ...(_chatMenuView === "generate" ? [
                            // ── Separator ──────────────────────────────────────────
                            api.v1.ui.part.box({
                                style: { height: "1px", background: "var(--color-border, #444)", margin: "2px 0" },
                                content: []
                            }),
                            api.v1.ui.part.text({ text: "Insert a procedural system block", style: { fontSize: "0.85em", opacity: 0.7, marginBottom: "4px", lineHeight: "1.2" } }),
                            api.v1.ui.part.row({
                                style: _cmHalfBtnRowStyle,
                                content: [
                                    api.v1.ui.part.button({
                                        text: "📸 Visualize Scene",
                                        disabled: isGeneratingChat || isGeneratingSceneShot || isSummarizingChat,
                                        style: { ..._cmHalfBtnStyle, fontSize: "0.85em", opacity: (isGeneratingChat || isGeneratingSceneShot || isSummarizingChat) ? "0.45" : "1" },
                                        callback: _createSceneShot
                                    }),
                                    api.v1.ui.part.button({
                                        text: "📚 Summarize Chat",
                                        disabled: isGeneratingChat || isGeneratingSceneShot || isSummarizingChat,
                                        style: { ..._cmHalfBtnStyle, fontSize: "0.85em", opacity: (isGeneratingChat || isGeneratingSceneShot || isSummarizingChat) ? "0.45" : "1" },
                                        callback: async () => {
                                            if (isGeneratingChat || isGeneratingSceneShot || isSummarizingChat) {
                                                api.v1.ui.toast("Wait until current generation is finished.", { type: "info" });
                                                return;
                                            }
                                            if (thoughtModalHandle) thoughtModalHandle.close();
                                            const summarization_messages_limit = 256;
                                            const summarization_words_limit = 120;
                                            const sumState = await getChatState();
                                            const sumContact = sumState.contacts.find(c => c.lorebookId === contactId);
                                            if (!sumContact) return;
                                            const sumProtagName = await resolveDisplayName(sumState.currentPersonaId);
                                            const sumContactName = await resolveDisplayName(contactId);
                                            const sumThreadId = getThreadId(sumState.currentPersonaId, contactId, !!sumContact.isGroup);
                                            // 9.1.12: from the oldest messages. It starts after the last summary of this kind.
                                            const sumFromOldest = (await getAppCache()).summary_oldest === true;
                                            const sumThread = sumState.threads[sumThreadId] || [];
                                            let sumStart = 0;
                                            if (sumFromOldest) sumThread.forEach((m, i) => { if (m.sumMark) sumStart = i + 1; });
                                            if (sumFromOldest && sumStart > 0 && sumStart >= sumThread.length) {
                                                api.v1.ui.toast("Nothing new after the last summary. Delete that summary to write it again.", { type: "info" });
                                                return;
                                            }
                                            let sumHistory = sumFromOldest
                                                ? sumThread.slice(sumStart, sumStart + summarization_messages_limit)
                                                : sumThread.slice(-summarization_messages_limit);
                                            const sumAllEntries = await api.v1.lorebook.entries();
                                            let loreBlock = "";
                                            if (sumContact.isGroup && sumContact.memberIds) {
                                                for (const mid of sumContact.memberIds) {
                                                    if (mid === PROTAGONIST_ID || mid === sumState.currentPersonaId) continue;
                                                    const e = sumAllEntries.find(x => x.id === mid);
                                                    if (e) loreBlock += e.text + "\n\n";
                                                }
                                            } else {
                                                const e = sumAllEntries.find(x => x.id === contactId);
                                                if (e) loreBlock = e.text + "\n\n";
                                            }
                                            const sumLines: string[] = [];
                                            for (const m of sumHistory) {
                                                if (m.senderId === SYSTEM_ID) { sumLines.push((callContextLine(m) || getActiveMsgText(m)) + "\n"); continue; }
                                                const spk = m.senderNameFallback || await resolveDisplayName(m.senderId);
                                                const t = (sumState.virtualClock.enabled && m.displayTime) ? " (" + m.displayTime + ")" : "";
                                                sumLines.push(spk + t + ": " + getActiveMsgText(m) + "\n");
                                            }
                                            let threadHeader = "[ Private SMS Thread: " + sumProtagName + " & " + sumContactName + " ]";
                                            if (sumContact.isGroup) {
                                                const sumMemberNames = await Promise.all((sumContact.memberIds || []).map(async id => {
                                                    const n = await resolveDisplayName(id);
                                                    return id === sumState.currentPersonaId ? `${n} (user)` : n;
                                                }));
                                                threadHeader = "[ Group SMS Thread: " + sumContact.displayName + " ]\nMembers: " + sumMemberNames.join(", ");
                                            }
                                            const summarizationRules = await getLlmInstructionText("messenger_chat_summarization", undefined, {
                                                SUMMARY_WORD_LIMIT: String(summarization_words_limit)
                                            });
                                            const sysPrompt = `${loreBlock}[ SYSTEM INSTRUCTION ]\n${summarizationRules}`.trim();
                                            // The summary goes where the text ends, so the text must fit in the context as a whole.
                                            if (sumFromOldest) {
                                                const _room = Math.floor((await resolveContextTokenBudget()) * 0.85 * 3.2) - sysPrompt.length - threadHeader.length;
                                                const _fits = countThatFits(sumLines.map(l => l.length), Math.max(6000, _room), true);
                                                sumHistory = sumHistory.slice(0, _fits);
                                                sumLines.length = _fits;
                                            }
                                            const sumLeft = sumFromOldest ? sumThread.length - sumStart - sumHistory.length : 0;
                                            const userPrompt = `${threadHeader}\n\n${sumLines.join("")}`.trim();
                                            api.v1.ui.toast("Generating summary...", { type: "info" });
                                            isSummarizingChat = true;
                                            await renderChatWindow(contactId, false);
                                            try {
                                                const genP = await getEffectiveGenParams();
                                                const sumParams: GenerationParams = { ...genP, max_tokens: Math.max(260, summarization_words_limit * 2) };
                                                const sumResponse = await routedGenerate([{ role: "system", content: sysPrompt }, { role: "user", content: userPrompt }], sumParams);
                                                await appendOutputTokenUsage((sumResponse?.choices?.[0]?.text || ""), sumParams.model, "Chat");
                                                let summaryRaw = formatRawModelReply(
                                                    ((sumResponse && sumResponse.choices && sumResponse.choices[0] && sumResponse.choices[0].text) || "").trim(),
                                                    resolveModelCodeForFormatting(String(sumParams?.model || ""))
                                                );
                                                // Strip reasoning artifacts (closed, truncated, unopened </think>, etc.)
                                                summaryRaw = stripReasoningArtifacts(summaryRaw);
                                                // Strip trailing *** chapter markers (model chapter-end convention)
                                                summaryRaw = summaryRaw.replace(/\*{3,}\s*$/g, "").trim();
                                                // Remove any trailing system instruction echo (starts with [SYSTEM INSTRUCTION] or ----)
                                                const systemEchoIdx = summaryRaw.search(/(?:\n|^)(?:-{3,}|\[\s*SYSTEM INSTRUCTION\s*\])/);
                                                if (systemEchoIdx > 0) summaryRaw = summaryRaw.slice(0, systemEchoIdx).trim();
                                                // Strip leading [Summary: ...] wrapper if model added it anyway
                                                const summaryText = summaryRaw.replace(/^\[?Summary[:\s]+/i, "").replace(/\]$/, "").trim();
                                                if (!summaryText) { api.v1.ui.toast("Summary generation failed.", { type: "error" }); return; }
                                                const _sumNote = "[ \u2757 Summary: " + summaryText + " ]";
                                                if (sumFromOldest && sumHistory.length > 0) {
                                                    await insertSystemMessage(contactId, _sumNote, sumThreadId, sumHistory[sumHistory.length - 1].id, { sumMark: true });
                                                    api.v1.ui.toast(sumLeft > 0
                                                        ? `Summary of ${sumHistory.length} messages inserted after the last of them. ${sumLeft} newer message${sumLeft === 1 ? " is" : "s are"} left. Summarize again to go on from there.`
                                                        : "Summary inserted. It reaches the end of the chat.", { type: "success" });
                                                } else {
                                                    await insertSystemMessage(contactId, _sumNote);
                                                    api.v1.ui.toast("Summary inserted.", { type: "success" });
                                                }
                                            } catch(e) { api.v1.ui.toast("Error generating summary.", { type: "error" }); }
                                            finally {
                                                isSummarizingChat = false;
                                                await redrawChatIfOpen(contactId);
                                            }
                                        }
                                    })
                                ]
                            }),
                            api.v1.ui.part.button({
                                id: "this-chat-summary-start",
                                text: summaryStartLabel(_cmSummaryOldest),
                                style: { ..._cmHalfBtnStyle, width: "100%", maxWidth: "100%", fontSize: "0.85em" },
                                callback: async () => {
                                    const c = await getAppCache();
                                    c.summary_oldest = c.summary_oldest !== true;
                                    await saveAppCache(c);
                                    void api.v1.ui.updateParts([{ id: "this-chat-summary-start", text: summaryStartLabel(c.summary_oldest) } as any]);
                                }
                            }),
                            ] : []),
                            ...(_chatMenuView === "texting" ? [
                            // ── How they text ──────────────────────────────────────
                            // Texting style, per contact. A slider rather than a
                            // switch because the middle settings are the useful
                            // ones — most people are neither immaculate nor
                            // illiterate.
                            api.v1.ui.part.text({
                                text: "How they text",
                                style: { fontSize: "0.85em", opacity: 0.7, margin: "6px 0 4px", lineHeight: "1.2" }
                            }),
                            await (async () => {
                                const _own = typeof contact.textingStyle === "number" ? contact.textingStyle : TEXTING_STYLE_DEFAULT;
                                const _eff = await resolveTextingStyle(contact);
                                const _usingDefault = !(_own >= 0 && _own <= 4);
                                // 8.90.0: the label below follows the slider as you drag.
                                const _tsId = `this-chat-texting-style-${contact.lorebookId}`;
                                return api.v1.ui.part.column({ style: { gap: "0", margin: "0" }, content: [api.v1.ui.part.sliderInput({
                                    label: "",
                                    initialValue: _eff,
                                    min: 0, max: 4, step: 1,
                                    style: { width: "100%", margin: "0 0 2px" },
                                    onChange: (v: number) => {
                                        void api.v1.ui.updateParts([{ id: _tsId, text: TEXTING_STYLE_LABEL[Math.max(0, Math.min(4, Math.round(v)))] } as any]);
                                        void (async () => {
                                            const st = await getChatState();
                                            const c = st.contacts.find(x => x.lorebookId === contact.lorebookId);
                                            if (!c) return;
                                            c.textingStyle = Math.max(0, Math.min(4, Math.round(v)));
                                            await saveChatState(st);
                                        })();
                                    }
                                }), api.v1.ui.part.text({ id: _tsId, text: _usingDefault ? `Default \u00b7 ${TEXTING_STYLE_LABEL[_eff]}` : TEXTING_STYLE_LABEL[_eff], style: { fontSize: "0.75em", opacity: "0.75", margin: "0 0 2px" } })] });
                            })(),
                            // 8.60.0: Snapshot POV moved to the roleplay settings (Texting Habits).
                            api.v1.ui.part.row({
                                style: { gap: "6px", width: "100%", margin: "0 0 6px" },
                                content: [
                                    ...(contact.isGroup ? [] : [api.v1.ui.part.button({
                                        text: contact.soloPhotos ? "Photos: just them" : "Photos: anyone",
                                        style: { ..._cmHalfBtnStyle, flex: "1", fontSize: "0.78em" },
                                        callback: async () => {
                                            const st = await getChatState();
                                            const c = st.contacts.find(x => x.lorebookId === contact.lorebookId);
                                            if (!c) return;
                                            c.soloPhotos = !c.soloPhotos;
                                            await saveChatState(st);
                                            if (thoughtModalHandle) thoughtModalHandle.close();
                                            api.v1.ui.toast(c.soloPhotos ? `${c.displayName} now only sends photos of themselves.` : `${c.displayName} can send photos with other people again.`, { type: "info" });
                                        }
                                    })]),
                                    ...(contact.isGroup ? [] : [api.v1.ui.part.button({
                                        text: "Texting rules\u2026",
                                        style: { ..._cmHalfBtnStyle, flex: "1", fontSize: "0.78em" },
                                        callback: async () => {
                                            if (thoughtModalHandle) thoughtModalHandle.close();
                                            await openTextRulesModal(contact.lorebookId);
                                        }
                                    })]),
                                    api.v1.ui.part.button({
                                        text: "Use the default",
                                        style: { ..._cmHalfBtnStyle, flex: "1", fontSize: "0.78em" },
                                        callback: async () => {
                                            const st = await getChatState();
                                            const c = st.contacts.find(x => x.lorebookId === contact.lorebookId);
                                            if (!c) return;
                                            c.textingStyle = undefined;
                                            await saveChatState(st);
                                            if (thoughtModalHandle) thoughtModalHandle.close();
                                            api.v1.ui.toast("Using the app-wide texting style.", { type: "info" });
                                        }
                                    })
                                ]
                            }),
                            ] : []),

                            ...(_chatMenuView === "story" ? [
                            // ── Chat -> story ──────────────────────────────────────
                            // Beside Summarize on purpose: both turn a
                            // conversation into something else. What differs is
                            // WHERE the output lands, which the caption says.
                            api.v1.ui.part.text({ text: "Write this exchange into the story as prose", style: { fontSize: "0.85em", opacity: 0.7, margin: "6px 0 4px", lineHeight: "1.2" } }),
                            api.v1.ui.part.button({
                                text: "\u270e Stamp To Story",
                                disabled: isGeneratingChat || isGeneratingSceneShot || isSummarizingChat,
                                style: { ..._cmHalfBtnStyle, width: "100%", fontSize: "0.85em", opacity: (isGeneratingChat || isGeneratingSceneShot || isSummarizingChat) ? "0.45" : "1" },
                                callback: async () => {
                                    if (isGeneratingChat || isGeneratingSceneShot || isSummarizingChat) {
                                        api.v1.ui.toast("Wait until current generation is finished.", { type: "info" });
                                        return;
                                    }
                                    if (thoughtModalHandle) thoughtModalHandle.close();
                                    await stampChatToStory(contactId);
                                }
                            }),
                            // ── Separator ──────────────────────────────────────────
                            api.v1.ui.part.box({
                                style: { height: "1px", background: "var(--color-border, #444)", margin: "2px 0" },
                                content: []
                            }),
                            ] : []),
                            ...(_chatMenuView === "hood" ? [
                            // ── Include time stamps + View Full Context ─────────────────
                            api.v1.ui.part.row({
                                style: { alignItems: "center", gap: "4px", margin: "6px 0 6px" },
                                content: [
                                    api.v1.ui.part.checkboxInput({
                                        label: "Include time stamps",
                                        initialValue: headerPrefs.contextDisplayTime === true,
                                        onChange: async (val) => {
                                            const p = await getPrefs();
                                            await savePrefs({ ...p, contextDisplayTime: val === true });
                                        },
                                        style: { flexGrow: "1", maxWidth: "50%", margin: "0", border: "none" }
                                    }),
                                    api.v1.ui.part.button({
                                        text: "🔍 View Full Context",
                                        style: { ..._cmHalfBtnStyle, fontSize: "0.85em", border: "1px solid #555" },
                                        callback: async () => {
                                            if (thoughtModalHandle) thoughtModalHandle.close();
                                            const _previewGuardState = await getChatState();
                                            const _activeThreadId = getThreadId(_previewGuardState.currentPersonaId, contactId, !!((_previewGuardState.contacts.find(c => c.lorebookId === contactId))?.isGroup));
                                            if (!_previewGuardState.threads[_activeThreadId]) {
                                                api.v1.ui.toast("Send first message to generate a context.", { type: "info" });
                                            }
                                            await openContextPreviewModal(contactId);
                                        }
                                    })
                                ]
                            }),
                            ] : []),
                            ...(_chatMenuView === null ? [
                            // ── Separator (thought) ─────────────────────────────────
                            ...(_curThought ? [
                                api.v1.ui.part.box({
                                    style: { height: "1px", background: "var(--color-border, #444)", margin: "2px 0 8px" },
                                    content: []
                                }),
                                // ── Thought section: 💡 + avatar col | thought text ──
                                await (async (): Promise<UIPart> => {
                                    const _tSender = _curThought.sender;
                                    const _tSenderNorm = (_tSender || "").trim().toLowerCase();
                                    const _tSenderCtx = cleanNameForContext(_tSender || "").toLowerCase();
                                    const _personaDisplayName = await resolveDisplayName(s.currentPersonaId);
                                    const _personaNorm = (_personaDisplayName || "").trim().toLowerCase();
                                    const _personaCtx = cleanNameForContext(_personaDisplayName || "").toLowerCase();
                                    let _tContact = _tSender ? s.contacts.find(cx =>
                                        cx.lorebookId === _tSender ||
                                        cx.displayName === _tSender ||
                                        (cx.charId && cx.charId === _tSender) ||
                                        cx.displayName.toLowerCase() === _tSenderNorm ||
                                        cleanNameForContext(cx.displayName || "").toLowerCase() === _tSenderNorm ||
                                        cleanNameForContext(cx.displayName || "").toLowerCase() === _tSenderCtx ||
                                        (cx.fullName || "").trim().toLowerCase() === _tSenderNorm ||
                                        (cx.charId || "").trim().toLowerCase() === _tSenderNorm
                                    ) : null;
                                    if (!_tContact && _tSender && (
                                        _tSenderNorm === _personaNorm ||
                                        _tSenderCtx === _personaCtx ||
                                        _tSenderNorm === cleanNameForContext(s.currentPersonaId).toLowerCase()
                                    )) {
                                        _tContact = s.contacts.find(cx => cx.lorebookId === s.currentPersonaId) || null;
                                    }
                                    const _tLetter = _tContact ? getFirstLetter(_tContact.displayName || "?") : (_tSender ? getFirstLetter(_tSender) : "?");
                                    const _tAvatarColor = _tContact ? await resolveAvatarColor(_tContact) : "#999999";
                                    const _tAvatarSrc = _tContact?.avatar || makeAvatarSvg(_tLetter, 36, _tAvatarColor);
                                    const _capitalizedThought = (_curThought.thought || "").trim() ? (_curThought.thought[0].toUpperCase() + _curThought.thought.slice(1)) : "";
                                    return api.v1.ui.part.row({
                                        style: { gap: "10px", alignItems: "center" },
                                        content: [
                                            api.v1.ui.part.column({
                                                style: { width: "36px", minWidth: "36px", alignItems: "center", justifyContent: "space-between", gap: "0px", flexShrink: 0 },
                                                content: [
                                                    api.v1.ui.part.row({
                                                        style: { alignItems: "center", gap: "3px", marginTop: "0px", marginBottom: "-18px", opacity: "0.8" },
                                                        content: [
                                                            api.v1.ui.part.button({
                                                                iconId: "minus",
                                                                text: "",
                                                                style: { border: "none", background: "transparent", minWidth: "9px", width: "9px", height: "14px", padding: "0", margin: "0", fontSize: "9px", display: "flex", alignItems: "center", justifyContent: "center", opacity: "0.5" },
                                                                callback: async () => {
                                                                    const p = await getPrefs();
                                                                    const cur = typeof p.thoughtWordsLimit === "number" ? p.thoughtWordsLimit : 32;
                                                                    const next = Math.max(12, Math.min(96, cur % 4 === 0 ? cur - 4 : Math.floor(cur / 4) * 4));
                                                                    await savePrefs({ ...p, thoughtWordsLimit: next });
                                                                    if (thoughtModalHandle) thoughtModalHandle.close();
                                                                    await openContactContextMenuModal(contactId, isTyping);
                                                                    await renderChatWindow(contactId, false);
                                                                }
                                                            }),
                                                            api.v1.ui.part.text({ text: String(_thoughtWordsDisplay), style: { fontSize: "12px", lineHeight: "1", margin: "0px", color: "inherit" } }),
                                                            api.v1.ui.part.button({
                                                                iconId: "plus",
                                                                text: "",
                                                                style: { border: "none", background: "transparent", minWidth: "9px", width: "9px", height: "14px", padding: "0", margin: "0", fontSize: "9px", display: "flex", alignItems: "center", justifyContent: "center", opacity: "0.5" },
                                                                callback: async () => {
                                                                    const p = await getPrefs();
                                                                    const cur = typeof p.thoughtWordsLimit === "number" ? p.thoughtWordsLimit : 32;
                                                                    const next = Math.max(12, Math.min(96, cur % 4 === 0 ? cur + 4 : Math.ceil(cur / 4) * 4));
                                                                    await savePrefs({ ...p, thoughtWordsLimit: next });
                                                                    if (thoughtModalHandle) thoughtModalHandle.close();
                                                                    await openContactContextMenuModal(contactId, isTyping);
                                                                    await renderChatWindow(contactId, false);
                                                                }
                                                            })
                                                        ]
                                                    }),
                                                    api.v1.ui.part.text({ text: "💡", style: { fontSize: "24px", lineHeight: "1", margin: "4px 0 -2px 0" } }),
                                                    api.v1.ui.part.image({ src: _tAvatarSrc, style: { width: "36px", height: "36px", borderRadius: "50%", objectFit: "cover", flexShrink: "0" } }),
                                                    api.v1.ui.part.row({
                                                        style: { alignItems: "center", gap: "0", margin: "-2px 0 0 0" },
                                                        content: [
                                                            api.v1.ui.part.button({
                                                                text: "",
                                                                iconId: contact.isGroup ? undefined : (_thoughtFrozen ? "lock" : "unlock"),
                                                                disabled: contact.isGroup,
                                                                style: {
                                                                    width: "12px", minWidth: "12px", height: "12px",
                                                                    padding: "0", margin: "0",
                                                                    border: "none", background: "transparent",
                                                                    display: "flex", alignItems: "center", justifyContent: "center",
                                                                    opacity: "0.5",
                                                                    color: (_thoughtFrozen && _thoughtHas) ? "#38bdf8" : "inherit"
                                                                },
                                                                callback: async () => {
                                                                    if (contact.isGroup) return;
                                                                    const _c = await getAppCache();
                                                                    if (!_c.chat_sim_thought_frozen) _c.chat_sim_thought_frozen = {};
                                                                    _c.chat_sim_thought_frozen[threadId] = !_thoughtFrozen;
                                                                    await saveAppCache(_c);
                                                                    if (thoughtModalHandle) thoughtModalHandle.close();
                                                                    await renderChatWindow(contactId, false);
                                                                    await openContactContextMenuModal(contactId, isTyping);
                                                                }
                                                            }),
                                                            api.v1.ui.part.button({ iconId: "corner-down-right", text: "", disabled: true, style: { width: "21px", minWidth: "21px", height: "16px", padding: "0", margin: "0", border: "none", background: "transparent", opacity: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "lightyellow" }, callback: async () => {} }),
                                                            api.v1.ui.part.button({ text: "", disabled: true, style: { width: "3px", minWidth: "3px", height: "12px", padding: "0", margin: "0", border: "none", background: "transparent" }, callback: async () => {}})
                                                        ]
                                                    })
                                                ]
                                            }),
                                            api.v1.ui.part.text({ text: _capitalizedThought, style: { whiteSpace: "pre-wrap", fontSize: "0.88em", opacity: _thoughtIsStale ? "0.65" : "0.85", flexGrow: 1, fontStyle: "italic", textDecoration: _thoughtIsStale ? "line-through" : "none" } })
                                        ]
                                    });
                                })()
                            ] : [])
                            ] : []),
                        ]
                    }, () => { _chatMenuView = _thisChatViewAtOpen; return openContactContextMenuModal(contactId, isTyping); });
}


// The chat menu opens to a page of rows; each row shows one part of the old
// menu. Settings about the person live on their character page.
let _chatMenuView: string | null = null;
function summaryStartLabel(oldest: boolean): string {
    return `\u21C5 Summarize from  \u00b7  ${oldest ? "Oldest messages" : "Newest messages"}`;
}
const THIS_CHAT_TITLES: Record<string, string> = {
    situation: "Situation", runs: "Language", know: "What they know", inserts: "Insert into the chat",
    generate: "Picture and summary", texting: "How they text", story: "Into the story", hood: "Under the hood"
};
async function openThisChat(contactId: string, view: string | null = null): Promise<void> {
    _chatMenuView = view;
    await openContactContextMenuModal(contactId, false);
}

