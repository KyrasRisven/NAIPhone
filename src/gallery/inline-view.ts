// ============================================================================
// Gallery: inline view
// ============================================================================

// Returns the gallery contents as a UIPart[] column suitable for embedding
// inside the main window (renderPhoneHome → Gallery app icon).
//
// The "go-to-chat" buttons close no modal; instead they call renderChatWindow()
// directly since we are already inside the main window.
//
// TM Bridge compatibility: the hidden nai-gallery-meta / nai-gallery-gobtns /
// nai-gallery-grid node IDs are preserved so the Tampermonkey image-injection
// script works identically in both contexts.
async function getGalleryView(): Promise<UIPart[]> {
    const requests: Record<string, any> = await getImageRequests() || {};
    const state = await getChatState();
    const PROMPT_MARKER = '\uFEFF';
    const imgFallback = /\[\s*(?:rating:\w+\s*,\s*)?(?:[-\.:\d]*NSFW[:]*\s*,\s*)?(\dgirl[s]?|\dboy[s]?|no humans).*?(?:\]|$)/is;

    const items: ScrollrGalleryItem[] = [];
    const seenIds = new Set<string>();

    for (const [threadId, msgs] of Object.entries(state.threads || {})) {
        const contactId = resolveGalleryContactIdForThread(threadId, state);
        for (const msg of (msgs as any[])) {
            if (!msg?.text || msg.senderId === SYSTEM_ID) continue;
            const _activeText = getActiveMsgText(msg);
            const hasPrompt = _activeText.includes('\u2997') ||
                _activeText.includes(PROMPT_MARKER + '[') || imgFallback.test(_activeText);
            if (!hasPrompt) continue;
            const _activeCur = msg.current ?? 0;
            const _activeAttempt = _activeCur > 0 && msg.attempts && msg.attempts[_activeCur - 1]
                ? msg.attempts[_activeCur - 1]
                : null;
            const mid = _activeAttempt ? _activeAttempt.id : msg.id;
            if (!mid || seenIds.has(mid)) continue;
            seenIds.add(mid);
            const req = requests[mid] || {};
            if (!req.seed) continue;
            items.push({
                msgId:        mid,
                contactId,
                threadId,
                timestamp:    Number(msg.timestamp) || 0,
                seed:         req.seed,
                prompt:       req.prompt   || "",
                negative:     req.negative || "",
                width:        req.width    || 768,
                height:       req.height   || 1024,
                charCaptions: req.charCaptions || [],
                ...await imageRequestMetaExtras(req),
            });
        }
    }

    // Include externally registered gallery images (visibility: "gallery")
    const extGalleryEntries = await getExternalGalleryEntries();
    for (const extEntry of extGalleryEntries) {
        if (extEntry.visibility === "hidden_thumbnail") continue;
        const mid = extEntry.imageId;
        if (!mid || seenIds.has(mid)) continue;
        const req = requests[mid] || extEntry.promptMeta || {};
        if (!req.seed && !req.prompt) continue;
        seenIds.add(mid);
        items.push({
            msgId:        mid,
            contactId:    extEntry.characterId || "",
            threadId:     "",
            timestamp:    Number(extEntry.createdAt) || 0,
            seed:         req.seed || "",
            prompt:       req.prompt || extEntry.caption || "",
            negative:     req.negative || "",
            width:        req.width || 768,
            height:       req.height || 1024,
            charCaptions: req.charCaptions || [],
            ...await imageRequestMetaExtras(req),
        });
    }

    // Newest first (reverse chronological): top = new, bottom = old.
    items.sort((a, b) => b.timestamp - a.timestamp);

    const metaJson = JSON.stringify(items);
    const galleryUiConfigJson = JSON.stringify({ cornerInset: 2, eyeTop: 0, iconSize: 14 });
    const isEmpty  = items.length === 0;

    // Status bar — Home icon on the right, no padding
    const _galleryLastChatBtn = await buildLastConversationShortcutButton();
    const [statusStrip] = await buildPhoneStatusBar({
        showClock: true,
        showHome:  true,
        extraRight: _galleryLastChatBtn ? [_galleryLastChatBtn] : [],
        onRefresh: () => renderPhoneGallery()
    });

    // ── TM Bridge hidden payloads (must always be present) ───────────────────
    const metaBox = api.v1.ui.part.box({
        id:    "nai-gallery-meta",
        style: { fontSize: "0", lineHeight: "0", height: "0", overflow: "hidden", margin: "0", padding: "0", border: "none" },
        content: [api.v1.ui.part.text({ text: metaJson, style: { fontSize: "0" } })]
    });
    const uiCfgBox = api.v1.ui.part.box({
        id:    "nai-gallery-ui-config",
        style: { fontSize: "0", lineHeight: "0", height: "0", overflow: "hidden", margin: "0", padding: "0", border: "none" },
        content: [api.v1.ui.part.text({ text: galleryUiConfigJson, style: { fontSize: "0" } })]
    });
    const goBtnsBox = api.v1.ui.part.box({
        id: "nai-gallery-gobtns",
        style: { fontSize: "0", height: "0", overflow: "visible", margin: "0", padding: "0", border: "none" },
        content: items.flatMap(item => [
            api.v1.ui.part.button({
                id: `nai-gal-go-${item.msgId}`,
                text: "\u{1F441}",
                style: { width: "1px", height: "1px", padding: "0", margin: "0", fontSize: "0", border: "none", opacity: "0", position: "absolute", overflow: "hidden" },
                callback: async () => {
                    if (!item.contactId) return;
                        // 8.71.0: an older photo is paged into view first, so the jump finds it.
                        try {
                            const _gs = await getChatState();
                            const _gtid = String((item as any).threadId || "");
                            const _glogs = (_gtid && _gs.threads[_gtid]) || [];
                            const _gidx = _glogs.findIndex((m: any) => String(m?.id) === String(item.msgId));
                            if (_gidx >= 0) jumpChatToIndex(_gtid, _glogs, _gidx, clampUiMessageLimit(Number((await getPrefs() as any).uiMessageLimit) || 24));
                        } catch {}
                    await renderChatWindow(item.contactId, false);
                }
            }),
            api.v1.ui.part.button({
                id: `nai-gal-share-${item.msgId}`,
                text: "\u{1F4E4}",
                style: { width: "1px", height: "1px", padding: "0", margin: "0", fontSize: "0", border: "none", opacity: "0", position: "absolute", overflow: "hidden" },
                callback: async () => {
                    const sharedImage = await buildScrollrSharedGalleryImage(item);
                    if (!sharedImage) {
                        api.v1.ui.toast("Image metadata is unavailable.", { type: "warning" });
                        return;
                    }
                    const preservedMessage = _scrollrComposerDraft?.messageText || "";
                    const displayPrompt = sharedImage.flexyPrompt || sharedImage.prompt;
                    _scrollrComposerDraft = { messageText: preservedMessage, imagePrompt: displayPrompt, sharedImage };
                    await renderScrollrWindow();
                    await openScrollrCreatePostModal(preservedMessage, displayPrompt, sharedImage);
                }
            })
        ])
    });

    const topScrollRow = api.v1.ui.part.button({
        id: "nai-gallery-scroll-top",
        text: "⇧ Scroll to the top (older) ⇧",
        disabled: true,
        style: {
            width: "100%",
            minHeight: "24px",
            margin: "0",
            padding: "4px 0",
            color: "#ccc",
            fontSize: "0.85em",
            textAlign: "center",
            lineHeight: "16px",
            justifyContent: "center",
            background: "transparent",
            border: "none",
            outline: "none",
            boxShadow: "none",
            opacity: 0.45
        },
        callback: async () => {}
    });
    const bottomScrollRow = api.v1.ui.part.button({
        id: "nai-gallery-scroll-bottom",
        text: "⇩ Scroll to the bottom (newer) ⇩",
        disabled: true,
        style: {
            width: "100%",
            minHeight: "24px",
            margin: "0",
            padding: "4px 0",
            color: "#ccc",
            fontSize: "0.85em",
            textAlign: "center",
            lineHeight: "16px",
            justifyContent: "center",
            background: "transparent",
            border: "none",
            outline: "none",
            boxShadow: "none",
            opacity: 0.45
        },
        callback: async () => {}
    });

    const thumbsContainer = api.v1.ui.part.box({
        id: "nai-gallery-thumbs-container",
        style: {
            width: "100%",
            flexGrow: "1",
            minHeight: "0",
            margin: "0",
            padding: "4px 4px",
            borderRadius: "0",
            overflowY: "auto",
            overflowX: "hidden",
            background: "rgba(0, 0, 0, 0.3)",
            borderTop: "1px solid rgba(255,255,255,0.12)",
            borderBottom: "1px solid rgba(255,255,255,0.12)",
            borderLeft: "none",
            borderRight: "none"
        },
        content: isEmpty
            ? [api.v1.ui.part.text({ text: "No images found", style: { opacity: "0.6", fontSize: "0.85em", padding: "16px 0", textAlign: "center" } })]
            : [
                api.v1.ui.part.row({
                    style: { gap: "4px", flexWrap: "wrap", padding: "0", alignContent: "flex-start", justifyContent: "flex-start", alignItems: "flex-start", margin: "0", rowGap: "4px" },
                    content: [
                        ...items.map((item) => api.v1.ui.part.box({
                            style: { width: "60px", height: "60px", minWidth: "60px", maxWidth: "60px", flexShrink: "0", flexGrow: "0", position: "relative", background: "#2a2a2e", border: "none", borderRadius: "4px", overflow: "hidden", margin: "0" },
                            content: [
                                api.v1.ui.part.button({
                                    text: "🖼️",
                                    style: { position: "absolute", inset: "0", width: "100%", height: "100%", padding: "0", margin: "0", fontSize: "1.1em", background: "transparent", border: "none", display: "flex", alignItems: "center", justifyContent: "center" },
                                    callback: async () => { await openAttachmentPromptPreviewModal((item.prompt || "").trim()); }
                                }),
                                api.v1.ui.part.button({
                                    iconId: "eye", text: "",
                                    style: { position: "absolute", top: "0", right: "2px", width: "14px", minWidth: "14px", height: "14px", padding: "0", margin: "0", background: "transparent", border: "none", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", opacity: "0.7" },
                                    callback: async () => { if (item.contactId) await renderChatWindow(item.contactId, false); }
                                }),
                                api.v1.ui.part.button({
                                    iconId: "share-2", text: "",
                                    // Shares to Scrollr, which Lite does not have.
                                    style: { position: "absolute", bottom: "2px", left: "2px", width: "14px", minWidth: "14px", height: "14px", padding: "0", margin: "0", background: "transparent", border: "none", display: NAIPHONE_LITE ? "none" : "flex", alignItems: "center", justifyContent: "center", color: "#fff", opacity: "0.7" },
                                    callback: async () => {
                                        const sharedImage = await buildScrollrSharedGalleryImage(item);
                                        if (!sharedImage) {
                                            api.v1.ui.toast("Image metadata is unavailable.", { type: "warning" });
                                            return;
                                        }
                                        const preservedMessage = _scrollrComposerDraft?.messageText || "";
                                        const displayPrompt = sharedImage.flexyPrompt || sharedImage.prompt;
                                        _scrollrComposerDraft = { messageText: preservedMessage, imagePrompt: displayPrompt, sharedImage };
                                        await renderScrollrWindow();
                                        await openScrollrCreatePostModal(preservedMessage, displayPrompt, sharedImage);
                                    }
                                }),
                                api.v1.ui.part.button({
                                    iconId: "download", text: "",
                                    style: { position: "absolute", bottom: "2px", right: "2px", width: "14px", minWidth: "14px", height: "14px", padding: "0", margin: "0", background: "transparent", border: "none", display: "none", alignItems: "center", justifyContent: "center", color: "#fff", opacity: "0.7" },
                                    callback: async () => {}
                                })
                            ]
                        }))
                    ]
                })
            ]
    });

    // ── Gallery grid host for TM Bridge ──────────────────────────────────────
    const gridBox = api.v1.ui.part.box({
        id: "nai-gallery-grid",
        style: { width: "100%", flexGrow: "1", minHeight: "0", overflow: "hidden", display: "flex", flexDirection: "column", margin: "0", padding: "0", borderRadius: "0", border: "none" },
        content: [thumbsContainer]
    });

    return [
        api.v1.ui.part.column({
            style: { height: "100%", minHeight: "0", overflow: "hidden", display: "flex", flexDirection: "column", gap: "0", padding: "0", margin: "0" },
            content: [
                statusStrip,
                metaBox,
                uiCfgBox,
                goBtnsBox,
                api.v1.ui.part.column({
                    style: { flexGrow: "1", minHeight: "0", overflow: "hidden", display: "flex", flexDirection: "column", gap: "0", margin: "0", padding: "0" },
                    content: [
                        topScrollRow,
                        gridBox,
                        bottomScrollRow,
                    ]
                })
            ]
        })
    ];
}

async function renderPhoneGallery(): Promise<void> {
    const content = await getGalleryView();
    _currentScreen = "gallery";
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: "📱 Gallery",
        defaultWidth: 380, defaultHeight: 600, resizable: true,
        content
    });
    currentWindowId = "chat-sim-main-window";
    // Trigger background Scrollr activity with probability factor 3
    triggerBackgroundScrollrActivity(3).catch(e => {});
}

