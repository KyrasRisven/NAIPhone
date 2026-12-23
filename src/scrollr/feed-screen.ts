// ── Scrollr: feed screen ────────────────────────────────────────────────────

// Renders the Scrollr feed inside the main phone window.
// Layout (top → bottom):
//   • buildPhoneStatusBar (showHome: true) — unified status strip.
//   • Feed title + "📢 Create Post" + "✨ Explore" buttons.
//   • Scrollable post cards (PAGE_SIZE = 10 posts per page).
//   • Pagination row (Prev / Page N of M / Next).
//
// Each post card contains:
//   • Author row (avatar + name + timestamp + visibility icon).
//   • Post body (plain text or text + image-prompt block).
//   • Comment list with per-comment delete.
//   • Action rows: AI comment buttons, user comment, export, delete.
async function renderScrollrWindow(): Promise<void> {
    const sState    = await getScrollrState();
    // 9.1.1: opening Scrollr clears its badge. The newest post or comment
    // counts too, in case a clock put it slightly ahead. 9.1.2: only writes when
    // something new was seen, and can never stop Scrollr from opening.
    try {
        const _seen = await getUnreadSeen();
        let _newest = 0;
        for (const _p of sState.posts || []) {
            _newest = Math.max(_newest, Number(_p?.timestamp) || 0);
            for (const _c of _p?.comments || []) _newest = Math.max(_newest, Number(_c?.timestamp) || 0);
        }
        if (!_seen.init || _newest > (_seen.scrollrAt || 0)) {
            _seen.scrollrAt = Math.max(_newest, Date.now());
            if (!_seen.init) baselineUnreadSeen(_seen, await getChatState());
            await saveUnreadSeen(_seen);
        }
    } catch (e) { api.v1.log("[Badges] Scrollr seen skipped:", e); }
    const chatState = await getChatState();
    const prefs = await getPrefs();
    const _socialEdit = (prefs as any).socialEditMode === true;
    const appCache = await getAppCache();
    const _scrollrJustifyText = prefs.scrollrJustifyText !== false;
    const PAGE_SIZE = 10;
    const sorted    = [...sState.posts].sort((a, b) => b.timestamp - a.timestamp);
    const totalPages = Math.ceil(sorted.length / PAGE_SIZE) || 1;
    // 8.71.0: after deleting posts the page could be past the end ("Page 2 of 1").
    const currentPage: number = Math.min(totalPages, Math.max(1, Math.floor(appCache.scrollr_current_page || 1)));
    if (currentPage !== appCache.scrollr_current_page) { appCache.scrollr_current_page = currentPage; await saveAppCache(appCache); }
    const paged     = sorted.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    // ── Status bar ────────────────────────────────────────────────────────────
    const _scrollrWeatherIconId = await getTempestShortcutIconId();
    const _scrollrLastChatBtn = await buildLastConversationShortcutButton();
    const statusBar = await buildPhoneStatusBar({
        showClock: true,
        showHome:  true,
        extraLeft: _scrollrLastChatBtn ? [_scrollrLastChatBtn] : [],
        extraRight: [
            api.v1.ui.part.button({
                iconId: _scrollrWeatherIconId,
                text: "",
                style: { width: "16px", minWidth: "16px", height: "16px", padding: "0", margin: "0", border: "none", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center" },
                callback: async () => { await renderPhoneWeather(); }
            })
        ],
        clockCallback: () => openClockModal(() => renderScrollrWindow()),
        onRefresh: () => renderScrollrWindow()
    });

    // ── Post card builder ─────────────────────────────────────────────────────
    const postParts: UIPart[] = [];
    const buildCommentTextParts = (rawText: string): UIPart[] => {
        return [api.v1.ui.part.text({ text: stripScrollrMentionPrefix(rawText), style: { margin: "0", whiteSpace: "pre-wrap", textAlign: _scrollrJustifyText ? "justify" : "left" } })];
    };

    const _scrollrDefaultImageModel = (await resolveImageModel(null)).model;
    for (const post of paged) {
        const authorName    = await resolveDisplayName(post.authorId);
        const authorContact = chatState.contacts.find(c => c.lorebookId === post.authorId);
        const avatarColor   = authorContact ? await resolveAvatarColor(authorContact) : undefined;
        const avatarSrc     = authorContact?.avatar || makeAvatarSvg(getFirstLetter(authorName), 32, avatarColor);
        const _authorMentionToken = `@${((authorName || "").trim().split(/\s+/)[0] || authorName || "").trim()}`;
        const isPublic      = post.visibility === 'public' || !post.visibility;
        const archOpacity   = post.isArchived ? "0.6" : "1";

        // ── Comment rows ──────────────────────────────────────────────────────
        // Names are resolved async before building parts to avoid showing lorebook IDs.
        const commentParts: UIPart[] = [];
        for (let i = 0; i < post.comments.length; i++) {
            const c = post.comments[i];
            const cIsPublicUser = c.authorId.startsWith("public_user_");
            const _isPlayerComment = c.authorId === chatState.currentPersonaId || _socialEdit;
            // Resolve display name: public fans use stored authorName, known contacts use lorebook
            const cName = cIsPublicUser
                ? (c.authorName || "Public User")
                : await resolveDisplayName(c.authorId);
            const cContact = chatState.contacts.find(ct => ct.lorebookId === c.authorId);
            const cAvatarColor = cContact ? await resolveAvatarColor(cContact) : undefined;
            const cAvatar  = cContact?.avatar || (cContact ? makeAvatarSvg(getFirstLetter(cName), 24, cAvatarColor) : undefined);
            // Random fan: use userImage emoji as avatar placeholder
            const _fanEmoji = cIsPublicUser ? (c.userImage || "👤") : null;

            const _cLiked = !!(c as any).liked;
            // 9.1.11: finds the comment by its id. Its position changes when one above it is deleted.
            const _cPos = (list: ScrollrComment[]): number => c.id ? list.findIndex(x => x.id === c.id) : i;
            commentParts.push(api.v1.ui.part.box({
                style: { margin: "3px 0", padding: "4px 6px", background: "rgba(255,255,255,0.06)", borderRadius: "6px", border: "1px solid rgb(80,120,140)", fontSize: "0.9em" },
                content: [
                    api.v1.ui.part.row({
                        style: { alignItems: "flex-start", gap: "8px" },
                        content: [
                            // Avatar column — 32px circle: SVG image for known contacts, emoji button for random fans
                            api.v1.ui.part.column({
                                style: { width: "32px", minWidth: "32px", alignItems: "center", borderRadius: "16px 0px" },
                                content: _fanEmoji
                                    ? [api.v1.ui.part.button({
                                        text: _fanEmoji,
                                            style: { width: "32px", height: "32px", minWidth: "32px", borderRadius: "16px 0px", padding: "0", margin: "0", border: "none",
                                            background: `hsl(${(c.authorId.charCodeAt(c.authorId.length-1) * 67 + c.authorId.charCodeAt(0) * 31) % 360},40%,35%)`,
                                            fontSize: "20px", display: "flex", alignItems: "center", justifyContent: "center" },
                                        callback: async () => { api.v1.ui.toast(`User name: ${cName}`, { autoClose: 2, type: "info" }); }
                                      })]
                                    : cAvatar
                                        ? [
                                            api.v1.ui.part.box({
                                                style: { position: "relative", width: "32px", height: "32px", minWidth: "32px", margin: "0", padding: "0", border: "none", borderRadius: "16px 0px" },
                                                content: [
                                                    api.v1.ui.part.image({ src: cAvatar, style: { width: "32px", height: "32px", borderRadius: "16px 0px 16px 0px", objectFit: "cover" } }),
                                                    api.v1.ui.part.button({
                                                        text: "",
                                                        style: { position: "absolute", top: "0", left: "0", width: "32px", minWidth: "32px", height: "32px", padding: "0", margin: "0", border: "none", background: "transparent" },
                                                        callback: async () => { api.v1.ui.toast(`User name: ${cName}`, { autoClose: 2, type: "info" }); }
                                                    })
                                                ]
                                            })
                                        ]
                                        : []
                            }),
                            // Text column — grows
                            api.v1.ui.part.column({
                                style: { flexGrow: "1", minWidth: "0" },
                                content: [
                                    // api.v1.ui.part.text({ text: `**${cName}**`, markdown: true, style: { fontSize: "0.78em", color: "#aaa" } }), // hidden per spec
                                    ...buildCommentTextParts(c.text)
                                ]
                            }),
                            // Action column — vertical stack of icon buttons 14x14, no margins
                            api.v1.ui.part.column({
                                style: { alignItems: "center", gap: "2px", flexShrink: "0" },
                                content: [
                                    api.v1.ui.part.button({
                                        iconId: "heart", text: "",
                                        style: { width: "12px", minWidth: "12px", height: "12px", padding: "0", margin: "0", background: "transparent", border: "none", color: _cLiked ? "rgb(200,50,100)" : "#fff", filter: _cLiked ? "drop-shadow(0 0 4px rgba(200,50,100,0.9))" : "none" },
                                        callback: async () => {
                                            const ls = await getScrollrState();
                                            const lp = ls.posts.find(px => px.id === post.id);
                                            const lc = lp?.comments[_cPos(lp.comments)];
                                            if (lc) { (lc as any).liked = !_cLiked; await saveScrollrState(ls); await renderScrollrWindow(); }
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        iconId: _isPlayerComment ? "pen-tool" : (c.authorId.startsWith("public_user_") ? "x" : "mail"), text: "",
                                        style: { width: "12px", minWidth: "12px", height: "12px", padding: "0", margin: "0", background: "transparent", border: "none", color: "#fff", ...(c.authorId.startsWith("public_user_") && !_isPlayerComment ? { pointerEvents: "none", opacity: "0.15" } : {}) },
                                        callback: async () => {
                                            if (c.authorId.startsWith("public_user_") && !_isPlayerComment) return;
                                            if (_isPlayerComment) {
                                                let editedComment = c.text || "";
                                                let editHandle: any = null;
                                                const reopen = async () => {
                                                    editHandle = await navModalOpen({
                                                        title: "Edit Message",
                                                        size: "small",
                                                        content: [
                                                            api.v1.ui.part.row({
                                                                style: { position: "relative", alignItems: "stretch", gap: "0" },
                                                                content: [
                                                                    api.v1.ui.part.multilineTextInput({
                                                                        initialValue: editedComment,
                                                                        onChange: (v) => { editedComment = v; },
                                                                        style: { width: "100%", minHeight: "110px", marginTop: "0", marginBottom: "0", resize: "none", wordBreak: "break-word", whiteSpace: "pre-wrap", overflowWrap: "break-word", paddingRight: "30px" }
                                                                    }),
                                                                    api.v1.ui.part.button({
                                                                        iconId: "smile",
                                                                        text: "",
                                                                        style: { width: "22px", minWidth: "22px", height: "22px", padding: "0", margin: "0", border: "none", background: "transparent", opacity: 0.5, position: "absolute", right: "4px", top: "6px", zIndex: "2" },
                                                                        callback: async () => {
                                                                            await openScrollrEmojiModal((token) => async () => {
                                                                                editedComment = appendEmojiWithLeadingSpace(editedComment, token);
                                                                                if (editHandle) editHandle.close();
                                                                                await reopen();
                                                                            });
                                                                        }
                                                                    })
                                                                ]
                                                            }),
                                                            api.v1.ui.part.row({
                                                                style: { justifyContent: "flex-end", gap: "8px", marginTop: "8px" },
                                                                content: [
                                                                    api.v1.ui.part.button({ text: "❌ Cancel", callback: () => { if (editHandle) editHandle.close(); } }),
                                                                    api.v1.ui.part.button({
                                                                        text: "✔️ Apply",
                                                                        style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                                                                        callback: async () => {
                                                                            const ls = await getScrollrState();
                                                                            const lp = ls.posts.find(px => px.id === post.id);
                                                                            const lc = lp?.comments[_cPos(lp.comments)];
                                                                            if (lc) {
                                                                                lc.text = editedComment.trim();
                                                                                await saveScrollrState(ls);
                                                                            }
                                                                            if (editHandle) editHandle.close();
                                                                            await renderScrollrWindow();
                                                                        }
                                                                    })
                                                                ]
                                                            })
                                                        ]
                                                    });
                                                };
                                                await reopen();
                                                return;
                                            }
                                            await renderChatWindow(c.authorId, false);
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        iconId: "flag", text: "",
                                        style: { width: "12px", minWidth: "12px", height: "12px", padding: "0", margin: "0", background: "transparent", border: "none", color: "#ff4d4d" },
                                        callback: async () => {
                                            const ls = await getScrollrState();
                                            const lp = ls.posts.find(px => px.id === post.id);
                                            const at = lp ? _cPos(lp.comments) : -1;
                                            if (lp && at >= 0) { lp.comments.splice(at, 1); await saveScrollrState(ls); await renderScrollrWindow(); }
                                        }
                                    })
                                ]
                            })
                        ]
                    })
                ]
            }));
        }

        // ── Post body (text ± image card widget) ─────────────────────────────
        // When a post contains a v5 ⦗⦘ image prompt, a gradient placeholder card is rendered
        // using the same nai-card-*/nai-meta-*/nai-btn-* node structure as chat messages.
        // TM Bridge auto-detects these nodes and handles generation/display identically.
        // Stored in STORAGE_KEY_IMAGE keyed by post.id — same format as chat messages.
        const bodyTextParts: UIPart[] = [];
        const bodyNestParts: UIPart[] = [];
        const bodyTrailingParts: UIPart[] = [];
        let bodyNestWidth = "0px";
        let _postShowImage = false;
        const _postTextRaw = post.text || "";
        const _postTextTrimmedEnd = _postTextRaw.replace(/\s+$/u, "");
        // Extract image prompt block first so hashtags before it are still found at the tail
        const _tempBlock = extractFullPromptBlock(_postTextTrimmedEnd);
        const _postTextForTags = _tempBlock
            ? (_postTextTrimmedEnd.slice(0, _tempBlock.start) + _postTextTrimmedEnd.slice(_tempBlock.end)).replace(/\s+$/u, "")
            : _postTextTrimmedEnd;
        const _postHashTailMatch = _postTextForTags.match(/(?:\s+#[^\s#]+)+$/u);
        const _postHashtags: string[] = _postHashTailMatch
            ? ((_postHashTailMatch[0].match(/#[^\s#]+/gu) || []).map((t: string) => t.slice(1)))
            : [];
        const _postTextNoTags = _postHashTailMatch
            ? _postTextForTags.slice(0, _postHashTailMatch.index ?? _postTextForTags.length).replace(/\s+$/u, "")
            : _postTextForTags;
        const _postTextClean = _tempBlock
            ? [_postTextNoTags, _postTextTrimmedEnd.slice(_tempBlock.start, _tempBlock.end)].filter(Boolean).join("\n\n")
            : _postTextNoTags;

        const _scrollrImgReqsAll = await getImageRequests() as Record<string, any> || {};
        const _scrollrReqFromStore = _scrollrImgReqsAll[post.id] || {};
        const _storedFlexyPrompt = (typeof _scrollrReqFromStore.flexyPrompt === "string" ? _scrollrReqFromStore.flexyPrompt : "").trim();
        const _storedPlainPrompt = (typeof _scrollrReqFromStore.prompt === "string" ? _scrollrReqFromStore.prompt : "").trim();
        const _inlineBlock = extractFullPromptBlock(_postTextClean);
        const _storedBlock = extractFullPromptBlock(_storedFlexyPrompt || "");
        const hasPromptFromStore = !!(_storedFlexyPrompt || _storedPlainPrompt);

        if (_inlineBlock || hasPromptFromStore) {
            _postShowImage = true;
            const fullPrompt = _inlineBlock
                ? _inlineBlock.full
                : (_storedBlock ? _storedBlock.full : (_storedFlexyPrompt || _storedPlainPrompt));
            const innerPrompt = _inlineBlock
                ? _inlineBlock.inner
                : (_storedBlock ? _storedBlock.inner : (_storedPlainPrompt || _storedFlexyPrompt));
            const before = _inlineBlock ? _postTextClean.slice(0, _inlineBlock.start).trim() : _postTextClean.trim();
            const after  = _inlineBlock ? _postTextClean.slice(_inlineBlock.end).trim() : "";
            const cleanBefore = stripScrollrMentionPrefix(before).replace(/\n{3,}/g, "\n\n");

            if (cleanBefore) {
                bodyTextParts.push(api.v1.ui.part.text({ text: cleanBefore, style: { margin: "0", whiteSpace: "pre-wrap", textAlign: _scrollrJustifyText ? "justify" : "left", color: post.isArchived ? "#aaa" : "#fff" } }));
            }

            // ── Gradient image card (same structure as chat messages) ─────────
            const _scrollrImgReqs = _scrollrImgReqsAll;
            let _scrollrReq       = _scrollrReqFromStore;
            const _scrollrPrefs   = prefs;
            const _scrollrDimsInfo = getImageRequestDimensions(_scrollrReq, lastUsedAspect);
            const _scrollrWidth   = _scrollrDimsInfo.width;
            const _scrollrHeight  = _scrollrDimsInfo.height;
            const _scrollrAspect: 'V'|'S'|'H' = _scrollrDimsInfo.aspect;
            const _scrollrDims    = { width: _scrollrWidth, height: _scrollrHeight };
            const _scrollrAspLabel = _scrollrAspect === 'V' ? "▯" : _scrollrAspect === 'H' ? "▭" : "◻";
            const _fallbackActive = !!_scrollrReq.fallback && String(_scrollrReq.seed || "") === String(_scrollrReq.fallback?.seed || "");
            const _fallbackSourceReq = _fallbackActive ? (_scrollrImgReqs[_scrollrReq.fallback.id] || null) : null;
            const _fallbackMeta = (_fallbackActive && _fallbackSourceReq && String(_fallbackSourceReq.seed || "") === String(_scrollrReq.fallback.seed || ""))
                ? { id: _scrollrReq.fallback.id, seed: String(_scrollrReq.fallback.seed) }
                : undefined;

            const _hue  = ((post.id.charCodeAt(0) * 37 + post.id.charCodeAt(1) * 19) % 360);
            const _col1 = `hsl(${_hue},22%,20%)`;
            const _col2 = `hsl(${(_hue + 80) % 360},14%,28%)`;
            const _col3 = `hsl(${(_hue + 160) % 360},10%,15%)`;
            const _scrollrGradient = `radial-gradient(ellipse at 15% 15%, ${_col2} 0%, transparent 60%), radial-gradient(ellipse at 85% 85%, ${_col1} 0%, transparent 55%), radial-gradient(ellipse at 50% 50%, ${_col3} 0%, ${_col3} 100%)`;
            const _cardSize = "140px";
            const _dropShadow = "drop-shadow(0 0 2px rgba(0,0,0,1))";
            const _ovBase = { border: "none", background: "transparent", padding: "0", margin: "0", position: "absolute", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "4px", color: "white", filter: _dropShadow };
            const _cornerFn = (topOrAuto: string, side: string, sideVal: string, w: string, h: string, fz = "14px"): Record<string,string> => {
                const b: Record<string,string> = { ..._ovBase, width: w, height: h, fontSize: fz, opacity: "0.5" };
                if (topOrAuto === "auto") { b.top = "auto"; b.bottom = sideVal; } else { b.top = sideVal; }
                (b as any)[side] = "4px";
                return b;
            };

            const _scrollrAspectCycle = async () => {
                const reqs = await getImageRequests() as Record<string, any> || {};
                const curReq = reqs[post.id] || {};
                const curAspect = getImageRequestDimensions(curReq, _scrollrAspect).aspect;
                const lastRect = (curReq.lastRectAspect === 'V' || curReq.lastRectAspect === 'H')
                    ? curReq.lastRectAspect as 'V'|'H'
                    : undefined;
                const cycled = cycleAspectWithSquare(curAspect, lastRect);
                curReq.lastRectAspect = cycled.nextRect;
                curReq.width  = aspectToDimensions(cycled.next).width;
                curReq.height = aspectToDimensions(cycled.next).height;
                reqs[post.id] = curReq;
                await saveImageRequests( reqs);
                await renderScrollrWindow();
            };
            const _scrollrGenCallback = async () => {
                const reqs = await getImageRequests() as Record<string, any> || {};
                const curReq = reqs[post.id] || {};
                const curAspect = getImageRequestDimensions(curReq, _scrollrAspect).aspect;
                const senderForImg = chatState.contacts.find(c => c.lorebookId === post.authorId) || null;
                await upsertImgRequest(post.id, fullPrompt, curAspect, true, false, senderForImg, { sourceApp: "scrollr" });
                await renderScrollrWindow();
            };

            if ((_scrollrPrefs as any).autoViewImage === true && !_scrollrReq.seed) {
                const senderForAV = chatState.contacts.find(c => c.lorebookId === post.authorId) || null;
                _scrollrReq = await upsertImgRequest(post.id, fullPrompt, _scrollrAspect, false, false, senderForAV, { sourceApp: "scrollr" });
            }

            const _scrollrDownloadFlag = _scrollrPrefs.autoDownloadImage === false ? "false" : "true";
            const _scrollrAutoViewFlag = (_scrollrPrefs as any).autoViewImage === true ? "true" : "false";
            bodyNestParts.push(
                api.v1.ui.part.box({
                    id: `nai-dl-cfg-${post.id}`,
                    style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" },
                    content: [api.v1.ui.part.text({ text: `nai-dl-cfg:${_scrollrDownloadFlag}`, style: { fontSize: "0px" } })]
                }),
                api.v1.ui.part.box({
                    id: `nai-auto-view-cfg-${post.id}`,
                    style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" },
                    content: [api.v1.ui.part.text({ text: `nai-auto-view:${_scrollrAutoViewFlag}`, style: { fontSize: "0px" } })]
                })
            );

            const _mdlS = { model: imageRequestModel(_scrollrReq, _scrollrDefaultImageModel), preciseReference: _scrollrReq.preciseReference };
            const _scrollrMetaJson = JSON.stringify({
                msgId:        post.id,
                prompt:       _scrollrReq.prompt || (_scrollrPrefs.imageQualityTags ? _scrollrPrefs.imageQualityTags + ", " + innerPrompt : innerPrompt),
                charCaptions: _scrollrReq.charCaptions || [],
                negative:     _scrollrReq.negative || _scrollrPrefs.imageNegativeTags || "",
                seed:         _scrollrReq.seed || null,
                aspect:       _scrollrAspect,
                width:        _scrollrReq.width  || _scrollrDims.width,
                height:       _scrollrReq.height || _scrollrDims.height,
                status:       _scrollrReq.status || "idle",
                fallback:     _fallbackMeta,
                preciseReference: _mdlS.preciseReference || undefined,
                noReferences: !_mdlS.preciseReference,
                model:        _mdlS.model,
            });
            bodyNestParts.push(buildFlexyMetaHiddenPart(post.id, _scrollrReq));

            if (_scrollrReq.base64) {
                bodyNestWidth = _cardSize;
                bodyNestParts.push(api.v1.ui.part.box({
                    id: `nai-card-${post.id}`,
                    style: { position: "relative", width: _cardSize, height: _cardSize, borderRadius: "8px", overflow: "hidden", margin: "0", flexShrink: "0", border: "none" },
                    content: [
                        api.v1.ui.part.image({ src: `data:image/jpeg;base64,${_scrollrReq.base64}`, style: { width: "100%", height: "100%", objectFit: "contain", display: "block" } }),
                        api.v1.ui.part.button({
                            id: `nai-btn-preview-${post.id}`, text: "",
                            style: { ..._ovBase, top: "0", left: "0", right: "0", bottom: "0", width: "100%", height: "100%", borderRadius: "8px" },
                            callback: async () => {
                                await navModalOpen({ title: "Image", size: "large", content: [
                                    api.v1.ui.part.image({ src: `data:image/jpeg;base64,${_scrollrReq.base64}`, style: { maxWidth: "100%", maxHeight: "70vh", objectFit: "contain", borderRadius: "6px" } })
                                ]});
                            }
                        }),
                        api.v1.ui.part.button({ id: `nai-btn-aspect-${post.id}`, text: _scrollrAspLabel, style: { ..._cornerFn("top", "left", "4px", "20px", "20px", "16px"), top: "0", left: "0", right: "0", width: "28px", height: "28px", alignItems: "flex-start", display: "none" }, callback: _scrollrAspectCycle }),
                        api.v1.ui.part.button({ id: `nai-meta-${post.id}`, iconId: "image", text: _scrollrMetaJson, style: { ..._cornerFn("top", "right", "4px", "20px", "20px"), fontSize: "0px", opacity: "0.1", gap: "0px", display: "none" }, callback: async () => { await renderScrollrWindow(); } }),
                        api.v1.ui.part.button({ id: `nai-btn-gen-${post.id}`, iconId: "refresh", text: "", style: { ..._cornerFn("auto", "left", "4px", "24px", "24px"), fontSize: "14px", opacity: "0.1" }, callback: _scrollrGenCallback }),
                        api.v1.ui.part.button({ id: `nai-btn-dl-${post.id}`, iconId: "download", text: "", style: { ..._cornerFn("auto", "right", "4px", "24px", "24px"), opacity: "0.1" }, callback: async () => {} }),
                        api.v1.ui.part.text({ id: `nai-label-${post.id}`, text: "", style: { position: "absolute", bottom: "8px", left: "0", right: "0", textAlign: "center", fontSize: "0.75em", color: "white", opacity: "0.7", pointerEvents: "none", display: "none" } })
                    ]
                }));
            } else {
                bodyNestWidth = _cardSize;
                bodyNestParts.push(api.v1.ui.part.box({
                    id: `nai-card-${post.id}`,
                    style: { position: "relative", width: _cardSize, height: _cardSize, borderRadius: "8px", overflow: "hidden", margin: "0", flexShrink: "0", background: _scrollrGradient, cursor: "pointer", border: "none" },
                    content: [
                        api.v1.ui.part.button({
                            id: `nai-btn-view-${post.id}`, text: "",
                            style: { ..._ovBase, top: "0", left: "0", right: "0", bottom: "0", width: "100%", height: "100%" },
                            callback: async () => {
                                await navModalOpen({ title: "Image Prompt", size: "small", content: [
                                    api.v1.ui.part.text({ text: fullPrompt, style: { fontFamily: "monospace", fontSize: "0.82em", whiteSpace: "pre-wrap", wordBreak: "break-word", background: "rgba(0,0,0,0.25)", padding: "10px", borderRadius: "6px", lineHeight: "1.5" } }),
                                    api.v1.ui.part.row({ style: { alignItems: "center", justifyContent: "flex-end", marginTop: "8px", gap: "8px" }, content: [
                                        api.v1.ui.part.button({ text: "📋 Copy", callback: async () => { await copyToClipboard(fullPrompt, "Copied.", "Copy failed."); } }),
                                        api.v1.ui.part.button({ text: "📤 Upload", callback: async () => {
                                            const fd = await api.v1.file.prompt({ accept: "image/*", readAs: "dataURL" });
                                            if (!fd) return;
                                            if (fd.length * 0.75 > 500 * 1024) { api.v1.ui.toast("Max 500 KB.", { type: "error" }); return; }
                                            const ls = await getScrollrState(); const lp = ls.posts.find(px => px.id === post.id);
                                            if (lp) { lp.imageData = fd; await saveScrollrState(ls); await renderScrollrWindow(); }
                                        }})
                                    ]})
                                ]});
                            }
                        }),
                        api.v1.ui.part.button({ id: `nai-btn-aspect-${post.id}`, text: _scrollrAspLabel, style: { ..._cornerFn("top", "left", "4px", "20px", "20px", "16px"), top: "0", left: "0", right: "0", width: "28px", height: "28px", alignItems: "flex-start", display: "none" }, callback: _scrollrAspectCycle }),
                        api.v1.ui.part.button({ id: `nai-meta-${post.id}`, iconId: "image", text: _scrollrMetaJson, style: { ..._cornerFn("top", "right", "4px", "20px", "20px"), fontSize: "0px", gap: "0px", display: "none" }, callback: async () => { await renderScrollrWindow(); } }),
                        api.v1.ui.part.column({
                            id: `nai-phase1-overlay-${post.id}`,
                            style: { position: "absolute", top: "0", left: "0", right: "0", bottom: "0", alignItems: "center", justifyContent: "center", pointerEvents: "none", gap: "0px" },
                            content: [
                                api.v1.ui.part.button({ iconId: fullPrompt.trim() ? "eye" : "eye-off", text: "", style: { border: "none", background: "transparent", padding: "0", margin: "0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "24px", opacity: "0.9", pointerEvents: "none", width: "28px", height: "28px", color: "white", filter: _dropShadow }, callback: async () => {} }),
                                api.v1.ui.part.text({ text: fullPrompt.trim() ? "View Image" : "Not Available", style: { marginTop: "8px", fontSize: "12px", color: "white", opacity: "0.85", textAlign: "center" } })
                            ]
                        }),
                        api.v1.ui.part.text({ id: `nai-label-${post.id}`, text: "", style: { position: "absolute", bottom: "8px", left: "0", right: "0", textAlign: "center", fontSize: "0.75em", color: "white", opacity: "0.7", pointerEvents: "none", display: "none" } }),
                        api.v1.ui.part.button({ id: `nai-btn-gen-${post.id}`, iconId: "refresh", text: "", style: { ..._ovBase, display: "none", bottom: "4px", left: "4px", width: "20px", height: "20px" }, callback: _scrollrGenCallback }),
                        api.v1.ui.part.button({ id: `nai-btn-dl-${post.id}`, iconId: "download", text: "", style: { ..._ovBase, display: "none", bottom: "4px", right: "4px", width: "20px", height: "20px" }, callback: async () => {} })
                    ]
                }));
            }

            if (post.imageData) {
                bodyTrailingParts.push(api.v1.ui.part.image({ src: post.imageData, style: { width: "100%", height: "200px", borderRadius: "8px", marginBottom: "5px", objectFit: "contain", border: "1px solid rgba(255,255,255,0.1)", backgroundColor: "#000" } }));
                bodyTrailingParts.push(api.v1.ui.part.button({
                    text: "🗑️ Remove Image", style: { fontSize: "0.8em", padding: "4px 8px", background: "rgba(255,0,0,0.1)", border: "none", color: "#ff4d4d", marginBottom: "6px", width: "100%", opacity: "0.8" },
                    callback: async () => { const ls = await getScrollrState(); const lp = ls.posts.find(px => px.id === post.id); if (lp) { lp.imageData = undefined; await saveScrollrState(ls); await renderScrollrWindow(); } }
                }));
            }

            const cleanAfter = stripScrollrMentionPrefix(after).replace(/\n{3,}/g, "\n\n");
            if (cleanAfter) {
                bodyTextParts.push(api.v1.ui.part.text({ text: cleanAfter, style: { margin: "0", whiteSpace: "pre-wrap", textAlign: _scrollrJustifyText ? "justify" : "left", color: post.isArchived ? "#aaa" : "#fff" } }));
            }
        } else {
            bodyTextParts.push(api.v1.ui.part.text({ text: stripScrollrMentionPrefix(_postTextClean).replace(/\n{3,}/g, "\n\n"), style: { margin: "0", whiteSpace: "pre-wrap", textAlign: _scrollrJustifyText ? "justify" : "left", color: post.isArchived ? "#aaa" : "#fff" } }));
        }

        if (_postHashtags.length > 0) {
            bodyTextParts.push(api.v1.ui.part.text({
                text: _postHashtags.map((t: string) => `#${t}`).join(" "),
                style: { margin: "0", marginTop: "4px", color: "#4aa3df", fontFamily: "monospace", fontSize: "0.75em", lineHeight: "1.2" }
            }));
        }

        const bodyParts: UIPart[] = [
            api.v1.ui.part.row({
                style: { alignItems: "flex-start", gap: _postShowImage ? "8px" : "0", minWidth: "0" },
                content: [
                    api.v1.ui.part.column({
                        id: `scrollr-post-nest-${post.id}`,
                        style: { width: bodyNestWidth, minWidth: bodyNestWidth, margin: "0", padding: "0", flexShrink: "0", overflow: "hidden", gap: "0" },
                        content: bodyNestParts
                    }),
                    api.v1.ui.part.column({
                        style: { flexGrow: "1", minWidth: "0", gap: "4px" },
                        content: bodyTextParts.length > 0
                            ? bodyTextParts
                            : [api.v1.ui.part.text({ text: "", style: { margin: "0" } })]
                    })
                ]
            }),
            ...bodyTrailingParts
        ];

        // ── Interaction bar (between body and comments) ──────────────────────
        // Icon-only buttons: like, comment, share/export, DM, delete.
        // refresh-cw has been moved to the comment input row below.
        // "liked" state is persisted in ScrollrStorage per post.
        const _liked = !!(post as any).liked;
        const _iconBtnBase = {
            width: "20px", minWidth: "20px", height: "20px", padding: "0",
            background: "transparent", border: "none",
            display: "flex", alignItems: "center", justifyContent: "center",
            color: "#fff", flexShrink: "0",
            marginTop: "4px", marginBottom: "2px"
        };

        // Find the DM contact: the post author must exist as a non-group contact
        const _dmContact = chatState.contacts.find(c => c.lorebookId === post.authorId && !c.isGroup);

        const interactionBar = api.v1.ui.part.row({
            style: { justifyContent: "flex-end", alignItems: "center", gap: "4px" },
            content: [
                // 8.71.0: a spacer; this was an invisible button that edited any post.
                api.v1.ui.part.text({ text: "", style: { marginRight: "auto" } }),
                ...(post.authorId === chatState.currentPersonaId || _socialEdit
                    ? [api.v1.ui.part.button({
                        iconId: "pen-tool", text: "",
                        style: { ..._iconBtnBase },
                        callback: async () => { await openScrollrEditPostModal(post.id); }
                    })]
                    : [api.v1.ui.part.button({
                        iconId: "heart", text: "",
                        style: { ..._iconBtnBase, color: _liked ? "rgb(200,50,100)" : "#fff", filter: _liked ? "drop-shadow(0 0 4px rgba(200,50,100,0.9))" : "none" },
                        callback: async () => {
                            const ls = await getScrollrState();
                            const lp = ls.posts.find(px => px.id === post.id) as any;
                            if (!lp) return;
                            const wasLiked = !!lp.liked;
                            lp.liked = !wasLiked;
                            await saveScrollrState(ls);
                            await renderScrollrWindow();

                            // Only activation (off -> on) can trigger an optional DM reaction.
                            if (!wasLiked && !!lp.liked) {
                                await triggerScrollrLikeReactionDM(lp as ScrollrPost);
                            }
                        }
                    })]),
                // 💬 Comment (opens modal for user to type manually)
                api.v1.ui.part.button({
                    iconId: "message-square", text: "",
                    style: { ..._iconBtnBase },
                    callback: async () => { await openScrollrUserCommentModal(post.id); }
                }),
                // 📤 Share / Export to story
                api.v1.ui.part.button({
                    iconId: post.isArchived ? "slash" : "share-2", text: "",
                    style: { ..._iconBtnBase },
                    callback: async () => {
                        if (post.isArchived) {
                            const ls = await getScrollrState();
                            const lp = ls.posts.find(px => px.id === post.id);
                            if (lp) {
                                lp.isArchived = false;
                                await saveScrollrState(ls);
                            }
                            await renderScrollrWindow();
                            return;
                        }
                        await insertScrollrPost(post.id);
                        await renderScrollrWindow();
                    }
                }),
                // ✉️ DM — opens personal chat with the post author
                ...(_dmContact ? [api.v1.ui.part.button({
                    iconId: "mail", text: "",
                    style: { ..._iconBtnBase },
                    callback: async () => { await renderChatWindow(_dmContact.lorebookId, false); }
                })] : []),
                // 🗑️ Delete/report action
                api.v1.ui.part.button({
                    iconId: post.authorId === chatState.currentPersonaId ? "delete" : "flag", text: "",
                    style: { ..._iconBtnBase, color: "#ff4d4d" },
                    callback: async () => {
                        const ls = await getScrollrState();
                        ls.posts = ls.posts.filter(px => px.id !== post.id);
                        await saveScrollrState(ls);
                        await renderScrollrWindow();
                    }
                })
            ]
        });

        // ── Comment input row ────────────────────────────────────────────────
        // Inline comment row: text input (24px) + emoji picker button + send + refresh-cw (AI gen)
        const _submitInlineComment = async () => {
            const commentText = (_commentDraftMap[post.id] || "").trim();
            if (!commentText) return;
            delete _commentDraftMap[post.id];
            const freshSState = await getScrollrState();
            const freshPost   = freshSState.posts.find(p => p.id === post.id);
            const freshState  = await getChatState();
            if (freshPost) {
                const timeInfo = freshState.virtualClock.enabled ? formatClockTime(freshState.virtualClock) : undefined;
                freshPost.comments.push({
                    id: api.v1.uuid(), authorId: freshState.currentPersonaId,
                    text: commentText, timestamp: Date.now(), displayTime: timeInfo
                });
                await saveScrollrState(freshSState);
                await awardClickrPoints(5);

                // 9.1.11: the answer first, then the inbox message. Two generations at once fail.
                let _forcedReply: (() => Promise<void>) | null = null;
                let _inboxDm: (() => Promise<void>) | null = null;

                // If user comments under a character post, give the post author a
                // chance to answer next: 50% normally, 80% when @author is mentioned.
                const _authorContact = freshState.contacts.find(c => c.lorebookId === freshPost.authorId && !c.isGroup && c.inContacts !== false);
                if (_authorContact && freshPost.authorId !== freshState.currentPersonaId) {
                    const _allEntries = await getLorebookEntriesBrief();
                    const _mentions = Array.from(new Set(
                        (commentText.match(/@([^\s,.:;!?()\[\]{}"']+)/g) || [])
                            .map(m => m.slice(1).trim().toLowerCase())
                            .filter(Boolean)
                    ));
                    const _aliases = new Set<string>();
                    const _addAlias = (v?: string) => {
                        const s = (v || '').trim().toLowerCase();
                        if (!s) return;
                        _aliases.add(s);
                        const first = s.split(/\s+/)[0] || '';
                        if (first) _aliases.add(first);
                    };
                    _addAlias(_authorContact.displayName);
                    _addAlias(_authorContact.charId);
                    _addAlias(_authorContact.lorebookId);
                    const _authorEntry = _allEntries.find(e => e.id === _authorContact.lorebookId);
                    if (_authorEntry) {
                        _addAlias(_authorEntry.displayName);
                        (_authorEntry.keys || []).forEach((k: string) => _addAlias(k.replace(/^\/+|\/+$/g, '')));
                    }
                    const _mentionedAuthor = _mentions.some(mt => _aliases.has(mt));
                    const _replyChance = _mentionedAuthor ? SCROLLR_AUTHOR_REPLY_CHANCE_MENTION : SCROLLR_AUTHOR_REPLY_CHANCE_DEFAULT;
                    if (api.v1.random.int(1, 100) <= _replyChance) {
                        _forcedReply = () => generateScrollrComment(freshPost.id, freshPost.authorId);
                    }
                }

                // Inbox DM chance: 40% normally, 80% when comment includes @mention.
                const _iPrefs = await getPrefs();
                if ((_iPrefs as any).scrollrEnableInbox !== false) {
                    const _ac = freshState.contacts.find(c => c.lorebookId === freshPost.authorId && !c.isGroup && c.inContacts !== false && c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== freshState.currentPersonaId);
                    const _hasMentionTag = /(^|\s)@\S+/.test(commentText);
                    const _inboxChance = _hasMentionTag ? 80 : 40;
                    if (_ac && api.v1.random.int(1, 100) <= _inboxChance) {
                        _inboxDm = () => asOtherGeneration(() => triggerScrollrInboxDM(freshPost, commentText, _ac, freshState));
                    }
                }
                void (async () => {
                    // 9.1.12: an author who is frozen in time does not answer.
                    for (const job of canActInTimeHold(freshPost.authorId) ? [_forcedReply, _inboxDm] : []) {
                        if (!job) continue;
                        for (let i = 0; i < 60 && anyGenerationInProgress(); i++) await new Promise<void>(r => api.v1.timers.setTimeout(() => r(), 1000));
                        if (anyGenerationInProgress()) return;
                        try { await job(); } catch (e) { api.v1.error("Scrollr answer to a comment failed:", e); }
                    }
                })();
            }
            await renderScrollrWindow();
        };
        const commentInputRow = api.v1.ui.part.row({
            id: `scrollr-comment-input-row-${post.id}`,
            style: { alignItems: "center", gap: "0", padding: "0", margin: "0" },
            content: [
                api.v1.ui.part.textInput({
                    placeholder: "Add a comment…",
                    initialValue: _commentDraftMap[post.id] || "",
                    onChange: (v) => { _commentDraftMap[post.id] = v; },
                    style: { flexGrow: "1", height: "28px", minHeight: "28px", fontSize: "0.85em", margin: "0", padding: "0px 24px 2px 10px", borderRadius: "14px" },
                    onSubmit: _submitInlineComment
                }),
                // ☺ Emoji picker
                api.v1.ui.part.button({
                    text: "☺",
                    style: { width: "24px", minWidth: "24px", height: "28px", padding: "0 0 4px 0", margin: "0", position: "relative", right: "26px", marginRight: "-20px", background: "transparent", border: "none", fontSize: "1.5em", flexShrink: "0", opacity: "0.7", zIndex: "2" },
                    callback: async () => {
                        await openScrollrEmojiModal((token: string) => async () => {
                            const cur = _commentDraftMap[post.id] || "";
                            _commentDraftMap[post.id] = appendEmojiWithLeadingSpace(cur, token);
                            await renderScrollrWindow();
                        });
                    }
                }),
                // → Send comment
                api.v1.ui.part.button({
                    iconId: "send", text: "",
                    style: { width: "24px", minWidth: "24px", height: "26px", padding: "0", margin: "0", background: "transparent", border: "none", color: "#4da8da", flexShrink: "0" },
                    callback: _submitInlineComment
                }),
                // 🔄 AI Gen comment
                api.v1.ui.part.button({
                    id: `scrollr-refresh-${post.id}`,
                    iconId: "refresh", text: "",
                    style: { width: "16px", minWidth: "16px", height: "26px", padding: "0", margin: "0", background: "transparent", border: "none", color: "#fff", flexShrink: "0", opacity: "0.7" },
                    callback: async () => {
                        const _pickPrefs = await getPrefs();
                        await openCommentSourcePicker({
                            authorId: post.authorId,
                            authorTag: "Author",
                            allowRandom: post.visibility === 'public' || !post.visibility,
                            usersActivity: (_pickPrefs as any).scrollrUsersActivity ?? 70,
                            onPick: async (forced) => { await generateScrollrComment(post.id, forced); }
                });
                    }
                })
            ]
        });

        postParts.push(api.v1.ui.part.box({
            // id: "msg-{post.id}" allows TM Bridge's findBubble() to locate this card
            // for spinner injection and generating-border animation during image generation.
            id: `msg-${post.id}`,
            // New card style: deep navy bg, cyan border, tighter padding
            style: {
                margin: "10px 10px 0 10px",
                padding: "4px 12px",
                background: post.isArchived ? "#101820" : "rgb(20,40,60)",
                borderRadius: "12px",
                border: "1px solid rgb(80,120,140)",
                boxShadow: "0 2px 8px rgba(80,120,140,0.15)",
                opacity: archOpacity
            },
            content: [
                // ── Author header ─────────────────────────────────────────────
                // marginBottom reduced by 6px vs old design (was 8px → 2px)
                api.v1.ui.part.row({
                    style: { justifyContent: "space-between", marginBottom: "2px", alignItems: "center" },
                    content: [
                        api.v1.ui.part.row({
                            style: { alignItems: "center", gap: "4px", borderRadius: "16px 0px" },
                            content: [
                                api.v1.ui.part.image({ src: avatarSrc, style: { width: "32px", height: "32px", borderRadius: "16px 0px 16px 0px", objectFit: "cover" } }),
                                api.v1.ui.part.button({
                                    text: `${authorName}`,
                                    style: {
                                        padding: "0",
                                        margin: "0",
                                        border: "none",
                                        background: "transparent",
                                        color: "#4da8da",
                                        fontSize: "1.05em",
                                        fontWeight: "bold",
                                        textDecoration: "underline",
                                        textUnderlineOffset: "2px",
                                        opacity: "0.95"
                                    },
                                    callback: async () => {
                                        const mentionBase = _authorMentionToken.trim();
                                        if (!mentionBase) return;
                                        const mention = `${mentionBase},`;
                                        const cur = (_commentDraftMap[post.id] || "").trimEnd();
                                        const next = cur
                                            ? (cur.endsWith(" ") ? `${cur}${mention} ` : `${cur} ${mention} `)
                                            : `${mention} `;
                                        _commentDraftMap[post.id] = next;
                                        await renderScrollrWindow();
                                    }
                                })
                            ]
                        }),
                        // Visibility: globe icon button + timestamp
                        api.v1.ui.part.row({
                            style: { alignItems: "center", gap: "4px" },
                            content: [
                                api.v1.ui.part.button({
                                    iconId: isPublic ? "globe" : "lock",
                                    text: "",
                                    style: {
                                        padding: "0",
                                        background: "transparent",
                                        border: "none",
                                        color: "#888",
                                        width: "14px",
                                        minWidth: "14px",
                                        height: "14px",
                                        fontSize: "0.8em"
                                    },
                                    callback: async () => {
                                        const ls = await getScrollrState();
                                        const lp = ls.posts.find(p => p.id === post.id);
                                        if (lp) {
                                            lp.visibility = (lp.visibility === 'private' ? 'public' : 'private');
                                            await saveScrollrState(ls);
                                            await renderScrollrWindow();
                                        }
                                    }
                                }),
                                api.v1.ui.part.text({ text: post.displayTime || "", style: { fontSize: "0.8em", color: "#888" } })
                            ]
                        })
                    ]
                }),
                // ── Post body ─────────────────────────────────────────────────
                ...bodyParts,
                // ── Interaction bar ───────────────────────────────────────────
                interactionBar,
                // ── 2px divider between interaction bar and comments ──────────
                api.v1.ui.part.box({
                    style: { height: "2px", background: "rgb(80,120,140)", margin: "2px 0", flexShrink: "0", border: "none" },
                    content: []
                }),
                // ── Comments section ──────────────────────────────────────────────
                api.v1.ui.part.box({
                    style: { background: "transparent", border: "none" },
                    content: commentParts.length > 0
                        ? commentParts
                        : [api.v1.ui.part.text({ id: `scrollr-no-comments-${post.id}`, text: "No comments yet — press 🗘 to refresh", style: { fontSize: "0.8em", color: "#666", fontStyle: "italic", marginTop: "0", marginBottom: "0" } })]
                }),
                // ── Comment input row (bottom of comments section) ────────────
                commentInputRow
            ]
        }));
    }

    // ── Pagination footer ─────────────────────────────────────────────────────
    const paginationFooter = api.v1.ui.part.row({
        style: { padding: "0 10px", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid #333", background: "transparent", flexShrink: "0", boxSizing: "border-box" },
        content: [
            api.v1.ui.part.button({
                text: "◄ Prev",
                style: { padding: "0px 12px", background: currentPage > 1 ? "rgba(255,255,255,0.1)" : "transparent", opacity: currentPage > 1 ? "1" : "0.3", border: "none", margin: "0" },
                callback: async () => {
                    if (currentPage > 1) {
                        const c = await getAppCache();
                        c.scrollr_current_page = currentPage - 1;
                        await saveAppCache(c);
                        await renderScrollrWindow();
                    }
                }
            }),
            api.v1.ui.part.text({ text: `Page ${currentPage} of ${totalPages}`, style: { fontSize: "0.9em", color: "#888", margin: "0" } }),
            api.v1.ui.part.button({
                text: "Next ►",
                style: { padding: "0px 12px", background: currentPage < totalPages ? "rgba(255,255,255,0.1)" : "transparent", opacity: currentPage < totalPages ? "1" : "0.3", border: "none", margin: "0" },
                callback: async () => {
                    if (currentPage < totalPages) {
                        const c = await getAppCache();
                        c.scrollr_current_page = currentPage + 1;
                        await saveAppCache(c);
                        await renderScrollrWindow();
                    }
                }
            })
        ]
    });

    // ── Assemble window ───────────────────────────────────────────────────────
    _currentScreen = "scrollr";
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: "🌐 Scrollr",
        defaultWidth: 380, defaultHeight: 600, resizable: true,
        content: [
            ...(_isGeneratingScrollrPost ? [api.v1.ui.part.box({ id: "scrollr-gen-post-flag", style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", border: "none" }, content: [api.v1.ui.part.text({ text: "generating", style: { fontSize: "0px" } })] })] : []),
            ...(_isGeneratingScrollrComment && _generatingScrollrCommentPostId ? [api.v1.ui.part.box({ id: `scrollr-gen-comment-flag-${_generatingScrollrCommentPostId}`, style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", border: "none" }, content: [api.v1.ui.part.text({ text: "generating", style: { fontSize: "0px" } })] })] : []),
            api.v1.ui.part.column({
                style: { height: "100%", background: "transparent", display: "flex", flexDirection: "column", padding: "0" },
                content: [
                    // Status bar (bleeds to edges via negative margins in buildPhoneStatusBar)
                    api.v1.ui.part.column({ style: { flexShrink: "0" }, content: statusBar }),
                    // Feed title + create/explore buttons
                    api.v1.ui.part.row({
                        style: { alignItems: "center", padding: "0 10px 0", flexShrink: "0" },
                        content: [
                            api.v1.ui.part.text({ text: "🌐 𝕊𝕔𝕣𝕠𝕝𝕝𝕣 𝐹𝑒𝑒𝒹", style: { fontSize: "1.1em", flexGrow: "1" } }),
                            api.v1.ui.part.button({
                                text: "📢 Create",
                                style: { padding: "6px 10px", background: "rgba(60,180,90,0.2)", border: "1px solid #3fb36a", color: "#7ce3a0" },
                                callback: async () => { await openScrollrCreatePostModal(); }
                            }),
                            api.v1.ui.part.button({
                                id: "scrollr-explore-btn",
                                text: "✨ Explore",
                                style: { padding: "6px 10px", background: "rgba(100,150,255,0.2)", border: "1px solid #4da8da", color: "#4da8da" },
                                callback: async () => { await openScrollrGenPostModal(); }
                            })
                        ]
                    }),
                    // Scrollable post list
                    api.v1.ui.part.column({
                        style: { flexGrow: "1", overflowY: "auto", paddingBottom: "10px", boxSizing: "border-box", justifyContent: "flex-start" },
                        content: postParts.length > 0
                            ? postParts
                            : [api.v1.ui.part.text({ text: "Feed is empty. Check back later!", style: { textAlign: "center", marginTop: "20px", color: "#666" } })]
                    }),
                    // Footer (pagination only)
                    api.v1.ui.part.column({ style: { flexShrink: "0" }, content: [paginationFooter] })
                ]
            })
        ]
    });
    currentWindowId = "chat-sim-main-window";
}


