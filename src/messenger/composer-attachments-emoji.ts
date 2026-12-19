// ── Messenger: composer attachments & emoji ─────────────────────────────────
// Opens a modal for attaching media (image, video, document, money transfer) to the next message.
// Injects a formatted annotation into the draft text; media type selection rebuilds the modal in-place.
async function showMediaPicker(contactId: string) {
    const state = await getChatState();
    const prefs = await getPrefs();
    const userName = state.contacts.find(c => c.lorebookId === state.currentPersonaId)?.displayName || (prefs.protagonistName || "Player");
    type MediaCategory = 'image' | 'document' | 'money' | null;
    let selectedCategory: MediaCategory = 'image'; // default to image on open
    let mediaText = "";
    let moneySymbol = "";
    let mediaModalHandle: any = null;
    const _attachmentMediaLive = { text: "" };

    const CURRENCY_SYMBOLS = ["$", "€", "₽", "¥", "₿", "¢"];

    let _sharedMessageText = "";

    const _persistAttachmentMediaBody = async (body: string) => {
        _attachmentMediaLive.text = body;
        mediaText = body;
        const c = await getAppCache();
        if (!c.chat_sim_attachment_media_body) c.chat_sim_attachment_media_body = {};
        c.chat_sim_attachment_media_body[contactId] = body;
        await saveAppCache(c);
    };

    const _resolveAttachmentMediaBody = async (): Promise<string> => {
        const live = (_attachmentMediaLive.text || mediaText || "").trim();
        if (live) return live;
        const c = await getAppCache();
        return (c.chat_sim_attachment_media_body?.[contactId] || "").trim();
    };

    const buildContainer = (): UIPart[] => {
        if (!selectedCategory) {
            return [api.v1.ui.part.box({ style: { minHeight: "100px" }, content: [] })];
        }
        if (selectedCategory === 'image') {
            return [api.v1.ui.part.multilineTextInput({
                initialValue: mediaText,
                placeholder: "Describe the image, or paste a \u2997\u2998 prompt, or leave empty",
                onChange: (v) => { void _persistAttachmentMediaBody(v); },
                style: { width: "100%", minHeight: "100px", resize: "none", marginTop: "0", marginBottom: "0", border: "1px solid var(--loader-color, #6366f1)" }
            })];
        }

        if (selectedCategory === 'document') {
            return [api.v1.ui.part.multilineTextInput({
                initialValue: mediaText,
                placeholder: "[Optional] Describe the document content",
                onChange: (v) => { void _persistAttachmentMediaBody(v); },
                style: { width: "100%", minHeight: "100px", resize: "none", marginTop: "0", marginBottom: "0", border: "1px solid var(--loader-color, #6366f1)" }
            })];
        }
        if (selectedCategory === 'money') {
            return [api.v1.ui.part.row({
                style: { gap: "4px", alignItems: "center", marginTop: "0", paddingTop: "0" },
                content: [
                    api.v1.ui.part.textInput({
                        initialValue: mediaText,
                        placeholder: "Enter the amount",
                        onChange: (v) => { void _persistAttachmentMediaBody(v); },
                        style: { flexGrow: 1, height: "28px", minHeight: "28px", marginTop: "0", marginBottom: "0", border: "1px solid var(--loader-color, #6366f1)" }
                    }),
                    ...CURRENCY_SYMBOLS.map(sym => {
                        const isActive = moneySymbol === sym;
                        return api.v1.ui.part.button({
                            text: sym,
                            style: {
                                width: "20px", minWidth: "20px", height: "28px", minHeight: "28px", padding: "0",
                                fontSize: "1.125em", fontWeight: "normal", display: "flex", alignItems: "center", justifyContent: "center",
                                flexShrink: 0, margin: "0",
                                backgroundColor: isActive ? "var(--loader-color, #6366f1)" : "",
                                color: isActive ? "var(--background-color, #111)" : "",
                                borderColor: isActive ? "var(--loader-color, #6366f1)" : ""
                            },
                            callback: async () => {
                                moneySymbol = isActive ? "" : sym;
                                const c2 = await getAppCache(); c2.chat_sim_draft_msg[contactId] = _sharedMessageText; await saveAppCache(c2);
                                if (mediaModalHandle) mediaModalHandle.close();
                                await showMediaPicker_reopen();
                            }
                        });
                    })
                ]
            })];
        }
        return [api.v1.ui.part.box({ style: { minHeight: "100px" }, content: [] })];
    };

    const catBtnStyle = (cat: MediaCategory) => ({
        flexGrow: 1, flexBasis: "0", height: "34px", padding: "0",
        display: "flex", alignItems: "center", justifyContent: "center", marginTop: "0",
        backgroundColor: selectedCategory === cat ? "var(--loader-color, #6366f1)" : "",
        color: selectedCategory === cat ? "var(--background-color, #111)" : "",
        borderColor: selectedCategory === cat ? "var(--loader-color, #6366f1)" : ""
    });

    const showMediaPicker_reopen = async () => {
        const cache = await getAppCache();
        const currentDraft = cache.chat_sim_draft_msg[contactId] || "";
        let messageText = currentDraft;
        _sharedMessageText = messageText;
        const _cachedAttachMedia = cache.chat_sim_attachment_media_body?.[contactId] || "";
        if (_cachedAttachMedia) {
            mediaText = _cachedAttachMedia;
            _attachmentMediaLive.text = _cachedAttachMedia;
        }
        mediaModalHandle = await navModalOpen({
            title: "Attachment",
            size: "small",
            content: [
                api.v1.ui.part.row({
                    style: { position: "relative", marginBottom: "4px", alignItems: "stretch", gap: "0" },
                    content: [
                        api.v1.ui.part.multilineTextInput({
                            initialValue: messageText,
                            placeholder: "Type a message...",
                            onChange: async (val) => {
                                messageText = val;
                                _sharedMessageText = val;
                                const c = await getAppCache();
                                c.chat_sim_draft_msg[contactId] = val;
                                await saveAppCache(c);
                            },
                            style: { width: "100%", minHeight: "100px", resize: "none", marginTop: "0", marginBottom: "0", paddingRight: "44px" }
                        }),
                        api.v1.ui.part.row({
                            style: { position: "absolute", right: "2px", top: "4px", gap: "0", zIndex: "2", alignItems: "center" },
                            content: [
                                api.v1.ui.part.button({
                                    iconId: "smile",
                                    text: "",
                                    style: { width: "20px", minWidth: "20px", height: "20px", padding: "0", margin: "0", border: "none", background: "transparent", opacity: "0.55" },
                                    callback: async () => {
                                        const c = await getAppCache();
                                        c.chat_sim_draft_msg[contactId] = _sharedMessageText || messageText;
                                        await saveAppCache(c);
                                        await openScrollrEmojiModal((token) => async () => {
                                            const cache = await getAppCache();
                                            const cur = cache.chat_sim_draft_msg[contactId] || _sharedMessageText || messageText;
                                            const next = appendEmojiWithLeadingSpace(cur, token);
                                            cache.chat_sim_draft_msg[contactId] = next;
                                            await saveAppCache(cache);
                                            messageText = next;
                                            _sharedMessageText = next;
                                            if (mediaModalHandle) mediaModalHandle.close();
                                            await showMediaPicker_reopen();
                                        });
                                    }
                                }),
                                api.v1.ui.part.button({
                                    iconId: "x",
                                    text: "",
                                    style: { width: "20px", minWidth: "20px", height: "20px", padding: "0", margin: "0", border: "none", background: "transparent", opacity: "0.55" },
                                    callback: async () => {
                                        messageText = "";
                                        _sharedMessageText = "";
                                        // 8.71.0: clear the saved draft too, or reopening brought the text back.
                                        try { const _dc = await getAppCache(); if (_dc.chat_sim_draft_msg) { _dc.chat_sim_draft_msg[contactId] = ""; await saveAppCache(_dc); } } catch {}
                                        if (mediaModalHandle) mediaModalHandle.close();
                                        await showMediaPicker_reopen();
                                    }
                                })
                            ]
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { gap: "4px", margin: "8px 0 4px" },
                    content: [
                        // Image category button with inline aspect toggles (▯ / ◻ / ▭)
                        api.v1.ui.part.row({
                            style: { alignItems: "stretch", flexGrow: 1, flexBasis: "0", position: "relative" },
                            content: [
                                api.v1.ui.part.button({
                                    text: "🖼️ Image",
                                    style: {
                                        ...catBtnStyle('image'),
                                        margin: "0",
                                        flexGrow: 1.8, minWidth: "150px", justifyContent: "flex-start",
                                        paddingLeft: "10px", paddingRight: "5em"
                                    },
                                    callback: async () => { selectedCategory = selectedCategory === 'image' ? null : 'image'; mediaText = ""; _attachmentMediaLive.text = ""; const c2 = await getAppCache(); c2.chat_sim_draft_msg[contactId] = messageText; if (c2.chat_sim_attachment_media_body) delete c2.chat_sim_attachment_media_body[contactId]; await saveAppCache(c2); if (mediaModalHandle) mediaModalHandle.close(); await showMediaPicker_reopen(); }
                                }),
                                // Aspect toggle buttons — right-aligned, overlapping the image button.
                                // zIndex ensures clicks land here, not on the image button underneath.
                                api.v1.ui.part.row({
                                    style: { position: "absolute", right: "4px", top: "0", bottom: "0", height: "36px", zIndex: "3", alignItems: "center", gap: "2px", pointerEvents: "auto", opacity: selectedCategory === 'image' ? "1" : "0.8" },
                                    content: (["V","S","H"] as ('V'|'S'|'H')[]).map((asp) => {
                                        const _aspLabel = asp === 'V' ? "▯" : asp === 'S' ? "◻" : "▭";
                                        const _isAspActive = _attachAspect === asp;
                                        return api.v1.ui.part.button({
                                            text: _aspLabel,
                                            style: {
                                                width: "20px", minWidth: "20px", height: "20px",
                                                padding: "0", fontSize: "0.95em", lineHeight: "1",
                                                border: _isAspActive ? "1px solid #2d7a2d" : "1px solid var(--color-border, #444)",
                                                borderRadius: "3px",
                                                backgroundColor: _isAspActive ? "#1a3d1a" : "var(--background-color, #111)",
                                                color: _isAspActive ? "#ffffff" : "var(--text-color, #ffffff)", display: "flex", alignItems: "center", justifyContent: "center",
                                                fontWeight: _isAspActive ? "700" : "600"
                                            },
                                            callback: async () => {
                                                selectedCategory = 'image';
                                                _attachAspect = asp;
                                                if (mediaModalHandle) mediaModalHandle.close();
                                                await showMediaPicker_reopen();
                                            }
                                        });
                                    })
                                })
                            ]
                        }),

                        api.v1.ui.part.button({
                            text: "📄 Document", style: { ...catBtnStyle('document'), margin: "0", flexGrow: 1.1 },
                            callback: async () => { selectedCategory = selectedCategory === 'document' ? null : 'document'; mediaText = ""; _attachmentMediaLive.text = ""; const c2 = await getAppCache(); c2.chat_sim_draft_msg[contactId] = messageText; if (c2.chat_sim_attachment_media_body) delete c2.chat_sim_attachment_media_body[contactId]; await saveAppCache(c2); if (mediaModalHandle) mediaModalHandle.close(); await showMediaPicker_reopen(); }
                        }),
                        api.v1.ui.part.button({
                            text: "💸 Money", style: { ...catBtnStyle('money'), margin: "0", flexGrow: 0.8 },
                            callback: async () => { selectedCategory = selectedCategory === 'money' ? null : 'money'; mediaText = ""; _attachmentMediaLive.text = ""; moneySymbol = ""; const c2 = await getAppCache(); c2.chat_sim_draft_msg[contactId] = messageText; if (c2.chat_sim_attachment_media_body) delete c2.chat_sim_attachment_media_body[contactId]; await saveAppCache(c2); if (mediaModalHandle) mediaModalHandle.close(); await showMediaPicker_reopen(); }
                        }),
                    ]
                }),
                api.v1.ui.part.box({
                    style: { minHeight: "100px", marginBottom: "0", marginTop: "0", padding: "0", border: "none" },
                    content: buildContainer()
                }),
                ...(selectedCategory === 'image' ? [
                    buildImagePromptToolbarRow({
                        onAddBase: async () => { mediaText = appendImagePromptBracket(mediaText, "\u2997\u2998"); await _persistAttachmentMediaBody(mediaText); if (mediaModalHandle) mediaModalHandle.close(); await showMediaPicker_reopen(); },
                        onAddChar: async () => { mediaText = appendImagePromptBracket(mediaText, "\u27ec\u27ed"); await _persistAttachmentMediaBody(mediaText); if (mediaModalHandle) mediaModalHandle.close(); await showMediaPicker_reopen(); },
                        onAddName: async () => {
                            const _attachState = await getChatState();
                            const _personaName = (await resolveDisplayName(_attachState.currentPersonaId)).trim();
                            const _chevrons = `\u27e8${_personaName}\u27e9`;
                            const _match = mediaText.match(/\u27ec(?!\s*\u27e8)/);
                            if (_match && _match.index !== undefined) {
                                const _insertAt = _match.index + 1;
                                const _after = mediaText.slice(_insertAt);
                                const _needComma = _after.trim().length > 0 && !_after.trim().startsWith('\u27ed');
                                mediaText = mediaText.slice(0, _insertAt) + _chevrons + (_needComma ? ", " : "") + _after;
                            } else {
                                mediaText += _chevrons;
                            }
                            await _persistAttachmentMediaBody(mediaText);
                            if (mediaModalHandle) mediaModalHandle.close();
                            await showMediaPicker_reopen();
                        }
                    })
                ] : []),
                api.v1.ui.part.row({
                    style: { justifyContent: "flex-end", gap: "8px", alignItems: "center", marginTop: "8px" },
                    content: [
                        api.v1.ui.part.button({ text: "❌ Cancel", style: { height: "36px", margin: "0", display: "flex", alignItems: "center", justifyContent: "center" }, callback: async () => { const c2 = await getAppCache(); c2.chat_sim_draft_msg[contactId] = messageText; if (c2.chat_sim_attachment_media_body) delete c2.chat_sim_attachment_media_body[contactId]; await saveAppCache(c2); if (mediaModalHandle) mediaModalHandle.close(); } }),
                        api.v1.ui.part.button({
                            text: "📨 Send",
                            style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d", height: "36px", margin: "0", display: "flex", alignItems: "center", justifyContent: "center" },
                            callback: async () => {
                                if (!selectedCategory) return;
                                let payload = "";
                                let _selectedImageIsPrompt = false;
                                const body = await _resolveAttachmentMediaBody();
                                if (selectedCategory === 'image') {
                                    // Treat as image prompt only when the description starts with
                                    // one of: [, ⦗, ⟬, ⟨ . Otherwise store as described attachment.
                                    const _startsWithPromptBracket = /^[\[\u2997\u27ec\u27e8]/.test(body);
                                    if (!body) {
                                        payload = `[ 🖼️ ${userName} attached a photo ]`;
                                    } else if (_startsWithPromptBracket) {
                                        payload = body;
                                        _selectedImageIsPrompt = true;
                                    } else {
                                        payload = `[ 🖼️ ${userName} attached an image with content described below ]\n⟦${body}⟧`;
                                    }
                                }
                                if (selectedCategory === 'document') {
                                     payload = body
                                        ? `[ 📄 ${userName} attached a document with content described below ]\n⟦${body}⟧`
                                        : `[ 📄 ${userName} attached a document ]`;
                                }
                                if (selectedCategory === 'money') {
                                    if (!body) { api.v1.ui.toast("Please enter an amount.", { type: "warning" }); return; }
                                    payload = `[ ${userName} completed a transfer of ${moneySymbol}${body} ]`;
                                }
                                if (!payload) return;
                                // 9.1.11: nobody answers an attachment that goes in during another reply.
                                if (anyGenerationInProgress()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
                                if (mediaModalHandle) mediaModalHandle.close();
                                const attachState2 = await getChatState();
                                const attachContact2 = attachState2.contacts.find(cx => cx.lorebookId === contactId);
                                if (!attachContact2) return;
                                // 9.1.11: an attachment brings you back to a chat that you left, as a message does.
                                const _left2 = await chatLeftFor(contactId);
                                if (_left2.left?.by === "you") await setChatLeft(_left2.threadId, null);
                                const attachThreadId2 = getThreadId(attachState2.currentPersonaId, contactId, !!attachContact2.isGroup);
                                const attachThread2 = attachState2.threads[attachThreadId2] || [];
                                const attachPersonaName2 = attachState2.contacts.find(cx2 => cx2.lorebookId === attachState2.currentPersonaId)?.displayName || undefined;
                                const _sendDraft = ((await getAppCache()).chat_sim_draft_msg[contactId] || _sharedMessageText || messageText).trim();
                                const trimmedMsg2 = _sendDraft;
                                const _attachMsgId = api.v1.uuid();
                                // For image/document: embed payload directly into user message
                                let finalUserText = "";
                                if (selectedCategory === 'image' || selectedCategory === 'document') {
                                        finalUserText = trimmedMsg2
                                            ? trimmedMsg2 + "\n" + payload
                                            : payload;
                                } else {
                                    // video/money: send as separate system block (legacy)
                                    if (trimmedMsg2) {
                                        attachThread2.push({ id: api.v1.uuid(), senderId: attachState2.currentPersonaId, senderNameFallback: attachPersonaName2, text: expandChatMessageEscapes(trimmedMsg2), timestamp: Date.now() });
                                        attachState2.threads[attachThreadId2] = attachThread2;
                                        await saveChatState(attachState2);
                                        await awardClickrPoints(1);
                                    }
                                    await insertSystemMessage(contactId, payload);
                                    const c2 = await getAppCache();
                                    c2.chat_sim_draft_msg[contactId] = "";
                                    // 9.1.11: the amount came back as the description of the next picture.
                                    if (c2.chat_sim_attachment_media_body) delete c2.chat_sim_attachment_media_body[contactId];
                                    await saveAppCache(c2);
                                    await generateChatReply(contactId, null);
                                    return;
                                }
                                // Attach timestamp if virtual clock is enabled
                                const _attachTime = attachState2.virtualClock.enabled
                                    ? formatClockTime(attachState2.virtualClock)
                                    : undefined;
                                const _isImgPrompt = selectedCategory === 'image' && _selectedImageIsPrompt;
                                if (_isImgPrompt) {
                                    const _metaFromPayload = extractAndStripImportMetaLines(payload);
                                    const _metaFromMsg = extractAndStripImportMetaLines(trimmedMsg2);
                                    payload = _metaFromPayload.text;
                                    const _importSeed = _metaFromPayload.seed !== null ? _metaFromPayload.seed : _metaFromMsg.seed;
                                    const _importMeta: Partial<PendingImportMeta> = {};
                                    if (_importSeed !== null) _importMeta.seed = _importSeed;
                                    if (_metaFromPayload.importWidth && _metaFromPayload.importHeight) {
                                        _importMeta.width = _metaFromPayload.importWidth;
                                        _importMeta.height = _metaFromPayload.importHeight;
                                    } else if (_metaFromPayload.importAspect) {
                                        _importMeta.aspect = _metaFromPayload.importAspect;
                                    } else if (_metaFromMsg.importWidth && _metaFromMsg.importHeight) {
                                        _importMeta.width = _metaFromMsg.importWidth;
                                        _importMeta.height = _metaFromMsg.importHeight;
                                    } else if (_metaFromMsg.importAspect) {
                                        _importMeta.aspect = _metaFromMsg.importAspect;
                                    }
                                    stashPendingImportMeta(_attachMsgId, _importMeta);
                                    finalUserText = trimmedMsg2.trim()
                                        ? (_metaFromMsg.text ? _metaFromMsg.text + "\n" + payload : payload)
                                        : payload;
                                }
                                attachThread2.push({ id: _attachMsgId, senderId: attachState2.currentPersonaId, senderNameFallback: attachPersonaName2, text: expandChatMessageEscapes(finalUserText), timestamp: Date.now(), displayTime: _attachTime });
                                attachState2.threads[attachThreadId2] = attachThread2;
                                await saveChatState(attachState2);
                                await awardClickrPoints(1);
                                const c2b = await getAppCache();
                                c2b.chat_sim_draft_msg[contactId] = "";
                                if (c2b.chat_sim_attachment_media_body) delete c2b.chat_sim_attachment_media_body[contactId];
                                await saveAppCache(c2b);
                                _attachmentMediaLive.text = "";
                                // For image-prompt attachments: skip AI reply (acts like offline message)
                                if (selectedCategory === 'image' && _isImgPrompt) {
                                    lastUsedAspect = _attachAspect;
                                    const _senderForAttach = attachState2.contacts.find(cx => cx.lorebookId === attachState2.currentPersonaId) || null;
                                    await upsertImgRequest(_attachMsgId, payload, _attachAspect, false, false, _senderForAttach, { chatContactId: contactId });
                                }
                                await generateChatReply(contactId, null, _isImgPrompt);
                                await redrawChatIfOpen(contactId);   // in a chat that they left, no reply draws it
                            }
                        })
                    ]
                })
            ]
        });
    };

    await showMediaPicker_reopen();
}

// Opens a modal to insert a custom context block [ ] or instruction { } into the thread,
// and provides quick-access buttons to advance the virtual clock by a preset duration.
// Opens an 8-column emoji picker grid; clicking an emoji appends it to the current draft.
// Uses borderRadius:"6px" as a marker so TM can add hover animation to these buttons.
async function showEmojiPicker(contactId: string) {
    await openScrollrEmojiModal((token) => async () => {
        const cache = await getAppCache();
        cache.chat_sim_draft_msg[contactId] = appendEmojiWithLeadingSpace(cache.chat_sim_draft_msg[contactId] || "", token);
        await saveAppCache(cache);
    }, "chat", async () => { await renderChatWindow(contactId, false); });
}


