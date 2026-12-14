// ── Scrollr: modals ─────────────────────────────────────────────────────────

// Opens a small modal so the current persona can manually type a comment.
// On submit, saves to ScrollrStorage and re-renders the feed.
const _scrollrInboxNotifications: { contactId: string; snippet: string }[] = [];

const COMMON_EMOJIS = [
    "🙂","😀","😄","😁","😆","😅","😂","🤣",
    "🙃","😉","😋","😛","😝","😜","🤪","🥴",
    "😐","🤨","😯","😦","😧","😮","😲","😵",
    "😕","🙁","☹️","😣","😖","😩","😫","😤",
    "😑","😓","😥","😰","😨","😱","😬","🤯",
    "😎","🧐","😏","😒","🙄","🤧","🤒","🤕",
    "🤔","🤫","🥱","😴","🤤","😪","😭","🥳",
    "😗","😙","😘","🥰","😍","😊","🤭","🤗",
    "😚","😳","😌","😔","😞","😟","😠","🥺",
    "🤢","🥶","🥵","😡","🤬","😈","🤓","😇",
    "🤮","🤑","🤩","🤐","👀","🌻","💃","💅",
    "👋","👏","✋","🖐️","✌️","👌","☝️","🖕",
    "👍","👎","🤝","🙏","💪","👊","✊","🙌",
    "🤖","☠️","💀","👹","🤡","👻","👽","👾",
    "❤️","💔","🔥","⭐️","🎉","🎊","🏆","💯",
    "💢","💦","💎","💩","💣","🥁","🍆","🍄"
];

async function openScrollrEmojiModal(
    makeInsertCallback: (text: string) => () => Promise<void>,
    idScope: "scrollr" | "chat" = "scrollr",
    afterClose?: () => Promise<void>
): Promise<void> {
    let modalHandle: any = null;
    const bindInsert = (text: string) => async () => {
        await makeInsertCallback(text)();
        if (modalHandle) await modalHandle.close();
        if (afterClose) await afterClose();
    };

    const emojiRows: UIPart[] = [];
    const columns = 8;
    let row: UIPart[] = [];
    COMMON_EMOJIS.forEach((emoji, i) => {
        row.push(api.v1.ui.part.button({
            id: `emoji-${idScope}-${i}`,
            text: emoji,
            style: {
                fontSize: "1.2em", width: "28px", height: "28px", padding: "0", margin: "0",
                background: "transparent", border: "none", minWidth: "unset", borderRadius: "6px"
            },
            callback: bindInsert(emoji)
        }));
        if (row.length === columns) {
            emojiRows.push(api.v1.ui.part.row({ style: { margin: "0", padding: "0", gap: "0" }, content: row }));
            row = [];
        }
    });
    if (row.length > 0) {
        emojiRows.push(api.v1.ui.part.row({ style: { margin: "0", padding: "0", gap: "0" }, content: row }));
    }

    const kaoRows: UIPart[] = SCROLLR_KAOMOJIS.map((kao, i) =>
        api.v1.ui.part.row({
            style: { margin: "0", padding: "0", gap: "0", height: "28px", alignItems: "center" },
            content: [api.v1.ui.part.button({
                id: `kaomoji-${idScope}-${i}`,
                text: kao,
                style: {
                    fontSize: "0.72em", height: "28px", padding: "0 4px", margin: "0",
                    background: "transparent", border: "none", minWidth: "unset",
                    whiteSpace: "nowrap", borderRadius: "6px"
                },
                callback: bindInsert(kao)
            })]
        })
    );

    modalHandle = await navModalOpen({
        title: "Select An Emoji",
        size: "small",
        content: [api.v1.ui.part.row({
            style: { gap: "0", margin: "0", padding: "6px 6px 6px 0", alignItems: "flex-start", overflow: "hidden" },
            content: [
                api.v1.ui.part.box({ style: { paddingTop: "6px", paddingRight: "0", paddingBottom: "0", paddingLeft: "0", border: "none", margin: "0", flexShrink: "0" }, content: emojiRows }),
                api.v1.ui.part.box({ style: { paddingTop: "6px", paddingRight: "0", paddingBottom: "0", paddingLeft: "4px", border: "none", margin: "0", flexShrink: "0" }, content: kaoRows })
            ]
        })]
    });
}

async function openScrollrEditPostModal(postId: string): Promise<void> {
    let modalHandle: any = null;
    let editedText = "";
    let _editDraftReady = false;

    const parseTime = (t: string | undefined): { h: number; m: number } | null => {
        if (!t) return null;
        const match = t.match(/^(\d{1,2}):(\d{2})$/);
        return match ? { h: parseInt(match[1]), m: parseInt(match[2]) } : null;
    };
    const formatTime = (h: number, m: number): string => `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;

    const openModal = async () => {
        const sState = await getScrollrState();
        const post = sState.posts.find(p => p.id === postId);
        if (!post) {
            api.v1.ui.toast("Post not found.", { type: "error" });
            return;
        }

        const reqs = await getImageRequests() as Record<string, any> || {};
        const req = reqs[post.id] || {};
        const authorDisplayName = await resolveDisplayName(post.authorId);

        if (!_editDraftReady) {
            const postText = repairImagePromptBrackets(post.text || "");
            const _editInlineBlock   = extractFullPromptBlock(postText);
            const _editStoredFlexy   = (typeof req.flexyPrompt === "string" ? req.flexyPrompt : "").trim();
            const _editStoredBlock   = extractFullPromptBlock(_editStoredFlexy || "");
            const _editFullPrompt    = _editInlineBlock
                ? _editInlineBlock.full
                : (_editStoredBlock ? _editStoredBlock.full : _editStoredFlexy);
            const _editBody = _editInlineBlock
                ? (postText.slice(0, _editInlineBlock.start) + postText.slice(_editInlineBlock.end)).trim()
                : postText.trim();
            if (_editInlineBlock) {
                editedText = postText;
            } else if (_editFullPrompt) {
                editedText = _editBody ? _editBody + '\n\n' + _editFullPrompt : _editFullPrompt;
            } else {
                editedText = _editBody;
            }
            _editDraftReady = true;
        }

        const currentTime = post.displayTime || "--:--";

        const adjustTime = async (deltaMins: number) => {
            const freshState = await getScrollrState();
            const freshPost = freshState.posts.find(p => p.id === postId);
            if (!freshPost) return;
            if (!freshPost.displayTime) freshPost.displayTime = "12:00";
            const parsed = parseTime(freshPost.displayTime);
            if (!parsed) return;
            let totalMins = parsed.h * 60 + parsed.m + deltaMins;
            totalMins = ((totalMins % 1440) + 1440) % 1440;
            freshPost.displayTime = formatTime(Math.floor(totalMins / 60), totalMins % 60);
            await saveScrollrState(freshState);
            if (modalHandle) await modalHandle.close();
            await openModal();
        };

        const timeBtn = (label: string, delta: number) => buildTimeNudgeButton(label, delta, adjustTime);

        const _reopenScrollrEdit = async () => {
            if (modalHandle) await modalHandle.close();
            await openModal();
        };
        const _scrollrEditInsert = (snippet: string) => {
            editedText = appendImagePromptBracket(editedText, snippet);
            _reopenScrollrEdit();
        };

        modalHandle = await navModalOpen({
            title: "Edit Message",
            size: "small",
            content: [
                api.v1.ui.part.multilineTextInput({
                    initialValue: editedText,
                    onChange: (v) => { editedText = v; },
                    style: { width: "100%", minHeight: "130px", margin: "0", resize: "none", wordBreak: "break-word", whiteSpace: "pre-wrap", overflowWrap: "break-word" }
                }),
                buildImagePromptToolbarRow({
                    onAddBase: async () => { _scrollrEditInsert("\u2997\u2998"); },
                    onAddChar: async () => { _scrollrEditInsert("\u27ec\u27ed"); },
                    onAddName: async () => { editedText = editedText + `\u27e8${authorDisplayName}\u27e9`; await _reopenScrollrEdit(); }
                }),
                api.v1.ui.part.row({
                    style: { gap: "2px", marginBottom: "0", marginTop: "6px", alignItems: "center", justifyContent: "center" },
                    content: [
                        timeBtn("-6hr", -360), timeBtn("-1hr", -60), timeBtn("-20m", -20), timeBtn("-5m", -5), timeBtn("-1m", -1),
                        api.v1.ui.part.text({ text: `sent at ${currentTime}`, style: { fontSize: "12px", opacity: "0.75", textAlign: "center", flexGrow: 1, margin: "0", lineHeight: "1" } }),
                        timeBtn("+1m", 1), timeBtn("+5m", 5), timeBtn("+20m", 20), timeBtn("+1hr", 60), timeBtn("+6hr", 360)
                    ]
                }),
                api.v1.ui.part.row({
                    style: { justifyContent: "space-between", gap: "8px", alignItems: "center", marginTop: "8px" },
                    content: [
                        api.v1.ui.part.button({
                            iconId: "delete",
                            text: "Delete",
                            style: { backgroundColor: "#3d1a1a", borderColor: "#7a2d2d", padding: "8px 12px", margin: "0" },
                            callback: async () => {
                                const freshState = await getScrollrState();
                                freshState.posts = freshState.posts.filter(p => p.id !== postId);
                                await saveScrollrState(freshState);
                                if (modalHandle) await modalHandle.close();
                                await renderScrollrWindow();
                            }
                        }),
                        api.v1.ui.part.row({
                            style: { gap: "8px" },
                            content: [
                                api.v1.ui.part.button({ text: "❌ Cancel", style: { padding: "8px 12px", margin: "0" }, callback: async () => { if (modalHandle) await modalHandle.close(); } }),
                                api.v1.ui.part.button({
                                    text: "✔️ Apply",
                                    style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d", padding: "8px 12px", margin: "0" },
                                    callback: async () => {
                                        const freshState = await getScrollrState();
                                        const freshPost = freshState.posts.find(p => p.id === postId);
                                        if (freshPost) {
                                            const _metaStrip = extractAndStripImportMetaLines(editedText);
                                            editedText = repairImagePromptBrackets(_metaStrip.text);
                                            if (messageTextHasImagePrompt(editedText)) {
                                                stashPendingImportMetaFromStrip(postId, _metaStrip);
                                            }
                                            freshPost.text = messageTextHasImagePrompt(editedText)
                                                ? reassembleScrollrPostWithPrompt(editedText)
                                                : editedText.trim();
                                            const _savedBlock = extractFullPromptBlock(freshPost.text);
                                            const _savedPrompt = _savedBlock ? _savedBlock.full : "";
                                            await saveScrollrState(freshState);
                                            if (_savedPrompt) {
                                                const _chatSt = await getChatState();
                                                const _scrollrSender = _chatSt.contacts.find(c => c.lorebookId === post.authorId) || null;
                                                const _scrollrReqs = await getImageRequests() || {};
                                                const _scrollrAspect = getImageRequestDimensions(_scrollrReqs[postId] || {}, 'H').aspect;
                                                await upsertImgRequest(postId, _savedPrompt, _scrollrAspect, false, false, _scrollrSender, { sourceApp: "scrollr" });
                                            }
                                        }
                                        if (modalHandle) await modalHandle.close();
                                        await renderScrollrWindow();
                                    }
                                })
                            ]
                        })
                    ]
                })
            ]
        });
    };

    await openModal();
}

// Generates a private DM from the post author to the player as a reaction to a player comment.
// Fires asynchronously (fire-and-forget) after openScrollrUserCommentModal saves the comment.
async function triggerScrollrInboxDM(
    post: ScrollrPost,
    playerComment: string,
    authorContact: ChatContact,
    chatState: ChatStorage
): Promise<void> {
    const authorName   = await resolveDisplayName(authorContact.lorebookId);
    const playerName   = await resolveDisplayName(chatState.currentPersonaId);
    const allEntries   = await loreEntriesForContext();
    const authorEntry  = allEntries.find(e => e.id === authorContact.lorebookId);
    const loreText     = authorEntry ? `--- Character: ${authorEntry.displayName} ---\n${authorEntry.text}\n` : "";

    const prefs        = await getPrefs();
    const personaInstrTemplate = (await getLlmInstructionText("online_persona_prompt")) || "";
    const messengerContextLine = await getLlmInstructionText("messenger_context");
    const messengerConstraintLine = await getLlmInstructionText("messenger_sms_constraint");
    const personaInstr = buildMessagingPersonaInstruction(
        personaInstrTemplate,
        messengerContextLine,
        messengerConstraintLine,
        authorContact.emojiType ?? null,
        authorContact.emojiFrequency ?? -1,
        authorContact.replyVerbosity,
        authorContact.allowRoleplay,
        ""
    );
    const imageInstrRaw = (await getLlmInstructionText("image_gen_prompt")) || "";
    const imageInstr   = prefs.enableChatImages !== false ? imageInstrRaw : "";
    const genParams    = await getEffectiveGenParams();
    const maxOut       = Math.min((prefs as any).outputTokenLimit || 300, 200);
    const chatLang     = (authorContact.replyLanguage || "").trim();
    const langInstr    = chatLang ? `\nYou must use the following language: ${chatLang}.` : "";
    const timeCtx      = buildPhoneEnvironmentContext(chatState.virtualClock, prefs);

    const systemBlock = `${loreText}\n${personaInstr}${langInstr}\n${imageInstr}${timeCtx}`;

    const threadId = getThreadId(chatState.currentPersonaId, authorContact.lorebookId, false);
    const thread   = (chatState.threads[threadId] || []).slice(-20);
    let transcript = "";
    for (const m of thread) {
        if (m.senderId === SYSTEM_ID) { transcript += `${getActiveMsgText(m)}\n`; continue; }
        const nm = m.senderNameFallback || await resolveDisplayName(m.senderId);
        transcript += `${nm}: ${getActiveMsgText(m)}\n`;
    }

    const postAuthorName = await resolveDisplayName(post.authorId);
    const postCtxText = await formatScrollrPostForContext(post, postAuthorName);
    let postCtx = `\n[Scrollr Post by ${postAuthorName}]\n${postCtxText}\n`;
    if (post.comments.length > 0) {
        postCtx += "[ Comments ]\n";
        for (const c of post.comments) {
            const cName = c.authorId.startsWith("public_user_") ? (c.authorName || "User") : await resolveDisplayName(c.authorId);
            postCtx += `${cName}: "${c.text}"\n`;
        }
    }

    const instruction = await getLlmInstructionText("scrollr_inbox_dm_reaction", undefined, {
        PLAYER_NAME: playerName,
        AUTHOR_NAME: authorName
    });
    const _dmReactionHistoryGlobalCtx = getStrengthenedGlobalContextBlock(prefs);

    const messages: Message[] = [
        { role: 'system', content: systemBlock },
        { role: 'user',   content: `[ Recent Messages Transcript ]\n${transcript}${postCtx}${_dmReactionHistoryGlobalCtx ? `\n\n${_dmReactionHistoryGlobalCtx}` : ""}\n${instruction}` }
    ];

    const response = await routedGenerate(messages, { ...genParams, max_tokens: maxOut });
    await appendOutputTokenUsage((response?.choices?.[0]?.text || ""), genParams.model, "Scrollr");
    let replyText = (response.choices[0].text || "").trim()
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .replace(/⟅\s*THOUGHT\s*:[\s\S]*?(?:⟆|$)/gi, "")
        .replace(/\[\s*THOUGHT\s*:[\s\S]*?(?:\]|$)/gi, "")
        .trim();
    if (!replyText) return;

    const freshState = await getChatState();
    const dmThreadId = getThreadId(freshState.currentPersonaId, authorContact.lorebookId, false);
    if (!freshState.threads[dmThreadId]) freshState.threads[dmThreadId] = [];
    const aiTime = freshState.virtualClock.enabled ? formatClockTime(freshState.virtualClock) : undefined;
    freshState.threads[dmThreadId].push({
        id: api.v1.uuid(), senderId: authorContact.lorebookId,
        text: replyText, timestamp: Date.now(), displayTime: aiTime
    });
    await saveChatState(freshState);
    await awardClickrPoints(2);

    const snippet = replyText.length > 40 ? replyText.slice(0, 40) + "…" : replyText;
    _scrollrInboxNotifications.push({ contactId: authorContact.lorebookId, snippet });
    if (_scrollrInboxNotifications.length > 5) _scrollrInboxNotifications.shift();
}

async function openScrollrUserCommentModal(postId: string): Promise<void> {
    let modalHandle: any = null;
    const DRAFT_KEY = "scrollr_user_comment_input";
    let _commentDraft = "";   // 8.71.0: what was typed, in case the stored copy is empty

    const submitComment = async (v?: any) => {
        const commentText = String((typeof v === "string" && v) || _commentDraft || (await guardedStorageGet(DRAFT_KEY) as string) || "").trim();
        if (!commentText) return;
        await guardedStorageSet(DRAFT_KEY, "");
        const sState    = await getScrollrState();
        const post      = sState.posts.find(p => p.id === postId);
        const chatState = await getChatState();
        if (post) {
            const timeInfo = chatState.virtualClock.enabled ? formatClockTime(chatState.virtualClock) : undefined;
            post.comments.push({
                id: api.v1.uuid(), authorId: chatState.currentPersonaId,
                text: commentText, timestamp: Date.now(), displayTime: timeInfo
            });
            await saveScrollrState(sState);
            await awardClickrPoints(5);
            // Inbox DM chance: 40% normally, 80% when comment includes @mention.
            const _inboxPrefs = await getPrefs();
            const _inboxEnabled = (_inboxPrefs as any).scrollrEnableInbox !== false;
            const _authorContact = chatState.contacts.find(c =>
                c.lorebookId === post.authorId && c.lorebookId !== PROTAGONIST_ID && !c.isGroup
            );
            const _hasMentionTag = /(^|\s)@\S+/.test(commentText);
            const _inboxChance = _hasMentionTag ? 80 : 40;
            if (_inboxEnabled && _authorContact && api.v1.random.int(1, 100) <= _inboxChance) {
                triggerScrollrInboxDM(post, commentText, _authorContact, chatState)
                    .catch(e => api.v1.error("Scrollr inbox DM error:", e));
            }
        }
        if (modalHandle) { modalHandle.close(); modalHandle = null; }
        await renderScrollrWindow();
    };

    modalHandle = await navModalOpen({
        title: "Write a Comment",
        content: [
            api.v1.ui.part.textInput({ placeholder: "Type your comment…", storageKey: DRAFT_KEY, onChange: (v: string) => { _commentDraft = v; }, onSubmit: submitComment }),
            api.v1.ui.part.row({
                style: { marginTop: "15px", justifyContent: "flex-end", gap: "10px" },
                content: [
                    api.v1.ui.part.button({ text: "Cancel", callback: () => { if (modalHandle) { modalHandle.close(); modalHandle = null; } } }),
                    api.v1.ui.part.button({
                        text: "Post Comment",
                        style: { background: "rgba(100,150,255,0.2)", color: "#1E90FF", border: "1px solid #1E90FF" },
                        callback: submitComment
                    })
                ]
            })
        ]
    });
}

async function triggerScrollrLikeReactionDM(post: ScrollrPost): Promise<void> {
    if (!post || !post.id || !post.authorId) return;

    const state = await getChatState();
    if (post.authorId === state.currentPersonaId) return;
    const authorContact = state.contacts.find(c => c.lorebookId === post.authorId && !c.isGroup);
    if (!authorContact) return;

    // 20% chance to trigger DM reaction on like activation.
    if (api.v1.random.int(1, 100) > 20) return;
    if (anyGenerationInProgress()) return;

    const showTimeInContext = await shouldDisplayTimeInContext();
    const imageReqs = await getImageRequests() as Record<string, any> || {};
    const postBlock = await formatScrollrPostTranscriptBlock(post, showTimeInContext, imageReqs);
    const appendedEntry = `[ Recent Social Media Post ]\n${postBlock}`;

    await generateChatReply(
        post.authorId,
        null,
        false,
        false,
        undefined,
        async (cid) => { await setNewMessageNotice(cid); },
        undefined,
        false,
        false,
        false,
        {
            excludedScrollrPostId: post.id,
            appendTranscriptEntry: appendedEntry,
            reactionOnLikedPost: true
        }
    );
}


