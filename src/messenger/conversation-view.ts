// ── Messenger: conversation view ────────────────────────────────────────────

let _chatActionPendingContactId: string | null = null;

const IDLE_MAX     = 20;

// Toggles auto-reply idle mode for a contact. When active, fires AI replies every 2–8 s.
// Uses module-level _idleActive/_idleContactId/_idleCount flags; stops after IDLE_MAX replies.
var _idleLastToggleAt = 0;

async function idleMode(contactId: string) {
    // A second tap landing right after the first (double tap, or a tap queued
    // while the page was busy) used to turn auto-chat off and straight back on,
    // and turning it on sends a message at once. Ignore taps inside 1.2s.
    const _now = Date.now();
    if (_now - _idleLastToggleAt < 1200) return;
    _idleLastToggleAt = _now;
    // Toggle off if already running for this contact
    if (_idleActive && _idleContactId === contactId) {
        _idleActive    = false;
        _idleContactId = null;
        _idleCount     = 0;
        _idleRunToken++;
        api.v1.ui.toast("Auto-chat off", { type: "info" });
        return;
    }
    // Start / switch contact
    _idleActive    = true;
    _idleContactId = contactId;
    _idleCount     = 0;
    _idleRunToken++;
    const runToken = _idleRunToken;
    api.v1.ui.toast("Auto-chat on: they keep talking until you tap it again", { type: "info" });

    // Recursive async tick — cancellation via _idleActive flag check at each step
    // firstTick=true skips the initial delay so the first reply fires immediately.
    let _fails = 0;
    const tick = async (cid: string, firstTick: boolean = false, token: number = runToken) => {
        // Wait 1–7 s before each reply (skipped for the very first message)
        if (!firstTick) {
            const delay = 1000 + Math.round(Math.random() * 6000);
            await new Promise<void>(r => api.v1.timers.setTimeout(() => r(), delay));
        }

        if (!_idleActive || _idleContactId !== cid || _idleRunToken !== token) return;  // cancelled

        if (_idleCount >= IDLE_MAX) {
            _idleActive    = false;
            _idleContactId = null;
            _idleCount     = 0;
            api.v1.ui.toast("Idle mode stopped (message limit reached).", { type: "info" });
            if (_activeChatContactId === cid) await renderChatWindow(cid, false);
            return;
        }

        // Wait if generation is already in progress
        while (isGeneratingChat) {
            await new Promise<void>(r => api.v1.timers.setTimeout(() => r(), 500));
            if (!_idleActive || _idleContactId !== cid || _idleRunToken !== token) return;
        }

        _idleCount++;
        let _sent = false;
        try { _sent = (await generateChatReply(cid, null, false, false, token)) === true; } catch {}
        // 9.1.11: stops when the chat is gone, or after two tries in a row without a message.
        _fails = _sent ? 0 : _fails + 1;
        if (_idleActive && _idleContactId === cid && _idleRunToken === token
            && (_fails >= 2 || !(await getChatState()).contacts.some(c => c.lorebookId === cid && c.inContacts !== false))) {
            _idleActive    = false;
            _idleContactId = null;
            _idleCount     = 0;
            api.v1.ui.toast("Auto-chat stopped: no new message came.", { type: "info" });
            await redrawChatIfOpen(cid);
            return;
        }

        if (_idleActive && _idleContactId === cid && _idleRunToken === token) tick(cid, false, token);  // schedule next (not awaited — fire and forget)
    };

    tick(contactId, true, runToken);  // fire-and-forget; first tick is immediate, rest are delayed
}

// 8.43.0: if showing more history breaks the window (too much for NovelAI to
// draw, or one bad message), go back to how many were showing before.
var _lastOlderLoad: { threadId: string; prev: number; contactId: string; shiftAnchorId?: string; latestId?: string } | null = null;

// 8.48.0: chats shown in pages. A chat lands here once Load Older made its window
// too big for NovelAI; after that, Load Older moves back a page instead of adding
// to what is on screen. viewEnds pins the newest message shown while paging back.
const _pagingThreads = new Set<string>();

const viewEnds: Record<string, { anchorId: string; latestId: string }> = {};

// 8.61.0: a message found by search, outlined for one redraw.
let _highlightMsgId: string | null = null;

// Show the page of a chat that has message `idx` near its bottom.
function jumpChatToIndex(threadId: string, logs: ChatMessage[], idx: number, pageSize: number): void {
    const latestId = logs.length ? String((logs[logs.length - 1] as any)?.id || "") : "";
    const end = Math.min(logs.length, Math.max(idx + 5, pageSize));
    viewLimits[threadId] = pageSize;
    _pagingThreads.add(threadId);
    if (end >= logs.length) delete viewEnds[threadId];
    else viewEnds[threadId] = { anchorId: String((logs[end - 1] as any)?.id || ""), latestId };
}

async function openChatSearchModal(contactId: string, threadId: string, pageSize: number): Promise<void> {
    let query = "";
    let handle: any = null;
    const run = async (): Promise<UIPart[]> => {
        const st = await getChatState();
        const logs = st.threads[threadId] || [];
        const q = query.trim().toLowerCase();
        if (q.length < 2) return [api.v1.ui.part.text({ text: `${logs.length} messages in this chat. Type at least two letters.`, style: { fontSize: "0.78em", opacity: "0.6", margin: "6px 0 0" } })];
        const hits: UIPart[] = [];
        const nameMemo = new Map<string, string>();
        let count = 0;
        for (let i = logs.length - 1; i >= 0 && hits.length < 60; i--) {
            const m = logs[i];
            const t = String((m.senderId === SYSTEM_ID ? m.text : getActiveMsgText(m)) || "").replace(/\u2997[\s\S]*?\u2998|\u27ec[\s\S]*?\u27ed/g, "[photo]");
            // 8.71.0: "[photo]" is only for showing; searching "photo" no longer matches every picture.
            const at = t.replace(/\[photo\]/g, "\u0000\u0000\u0000\u0000\u0000\u0000\u0000").toLowerCase().indexOf(q);
            if (at < 0) continue;
            count++;
            let who = "";
            if (m.senderId === SYSTEM_ID) who = m.blurb ? (m.blurb.source || "Narration") : "Note";
            else { if (!nameMemo.has(m.senderId)) nameMemo.set(m.senderId, m.senderNameFallback || await resolveDisplayName(m.senderId)); who = nameMemo.get(m.senderId) as string; }
            const from = Math.max(0, at - 40), to = Math.min(t.length, at + q.length + 60);
            const snip = (from > 0 ? "\u2026" : "") + t.slice(from, to).replace(/\s+/g, " ") + (to < t.length ? "\u2026" : "");
            const idx = i;
            hits.push(api.v1.ui.part.button({
                text: `${who}${m.displayTime ? ` \u00b7 ${m.displayTime}` : ""}  \u2014  #${idx + 1}\n${snip}`,
                style: { width: "100%", margin: "2px 0", padding: "6px 8px", textAlign: "left", whiteSpace: "pre-wrap", fontSize: "0.8em", lineHeight: "1.35" },
                callback: async () => {
                    const fresh = (await getChatState()).threads[threadId] || [];
                    const real = fresh.findIndex(x => x.id === m.id);
                    jumpChatToIndex(threadId, fresh, real >= 0 ? real : idx, pageSize);
                    _highlightMsgId = m.id;
                    try { await handle?.close(); } catch {}
                    await renderChatWindow(contactId, false);
                }
            }));
        }
        if (!hits.length) return [api.v1.ui.part.text({ text: "No messages found.", style: { fontSize: "0.8em", opacity: "0.6", margin: "6px 0 0" } })];
        return [api.v1.ui.part.text({ text: `${count}${hits.length >= 60 ? "+" : ""} found, newest first. Tap one to go there.`, style: { fontSize: "0.75em", opacity: "0.6", margin: "6px 0 2px" } }), ...hits];
    };
    const build = async (): Promise<UIPart[]> => [
        api.v1.ui.part.row({ style: { gap: "6px", alignItems: "center" }, content: [
            api.v1.ui.part.textInput({ initialValue: query, placeholder: "Search this chat", onChange: (v: string) => { query = String(v || ""); }, onSubmit: async (v: string) => { query = String(v ?? query); try { await handle?.update({ content: await build() }); } catch {} }, style: { flex: "1", margin: "0", padding: "6px 8px" } }),
            api.v1.ui.part.button({ text: "Search", style: { padding: "6px 12px", margin: "0" }, callback: async () => { try { await handle?.update({ content: await build() }); } catch { try { await handle?.close(); } catch {} await openAgain(); } } })
        ] }),
        api.v1.ui.part.column({ style: { maxHeight: "60vh", overflowY: "auto", gap: "0", margin: "4px 0 0" }, content: await run() })
    ];
    const openAgain = async () => { handle = await navModalOpen({ title: "Search chat", size: "medium", content: await build() }); };
    await openAgain();
}

var _stepBackReset = false;

async function stepBackOlderLoad(contactId: string | null): Promise<boolean> {
    const l = _lastOlderLoad;
    _lastOlderLoad = null;
    if (!contactId) return false;
    if (!l || l.contactId !== contactId) {
        // Not from a Load Older press this time (e.g. reopening the chat with a
        // long history showing). Reset every expanded chat once and retry.
        if (_stepBackReset || !Object.keys(viewLimits).length) return false;
        _stepBackReset = true;
        for (const k of Object.keys(viewLimits)) delete viewLimits[k];
        try { await renderChatWindow(contactId, false); } finally { _stepBackReset = false; }
        return true;
    }
    viewLimits[l.threadId] = l.prev;
    if (l.shiftAnchorId && l.latestId) {
        // Show the older page at the size that worked, instead of giving up on it.
        _pagingThreads.add(l.threadId);
        viewEnds[l.threadId] = { anchorId: l.shiftAnchorId, latestId: l.latestId };
        api.v1.ui.toast("This chat is too long to show more at once, so older messages now open a page at a time. Use \u2B07 Newer at the bottom to come back.", { type: "info" });
    } else {
        api.v1.ui.toast("Those older messages could not be shown (details in the console). Showing the newer ones again.", { type: "warning" });
    }
    await renderChatWindow(contactId, false);
    return true;
}

// Builds the full chat conversation view: message bubbles (system/user/contact),
// image attachment widgets with TM Bridge hidden nodes, header grid, and footer input row.
async function getConversationView(contactId: string, isTyping: boolean): Promise<UIPart[]> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return [api.v1.ui.part.text({ text: "Error: Contact not found." })];
    const threadId = getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
    // 9.1.1: opening a chat marks it read.
    try { await markThreadSeen(threadId, state.threads[threadId]); } catch { }
    if (!isThreadRealismEnabled(state, threadId) && clearThreadRealismIfEmpty(state, threadId)) {
        await saveChatState(state);
    }

    // ── charId validation (before context assembly) ───────────────────────────
    // Ensure charId is populated for this contact and all group members.
    let _charIdDirty = false;
    const _ensureCharId = (c: ChatContact) => {
        if (!c.charId) {
            c.charId = cleanNameForContext(c.displayName) || c.displayName;
            _charIdDirty = true;
        }
    };
    _ensureCharId(contact);
    if (contact.isGroup && contact.memberIds) {
        for (const _mid of contact.memberIds) {
            const _mc = state.contacts.find(c => c.lorebookId === _mid);
            if (_mc) _ensureCharId(_mc);
        }
    }
    if (_charIdDirty) await saveChatState(state);

    const renderPrefs = await getPrefs();
    const _convDefaultImageModel = (await resolveImageModel(null)).model;
    const _compactMode = renderPrefs.compactMode === true;
    const COMPACT_CHAT_LAYOUT = {
        // old: 0 12 4 12; new compact: role/group-specific paddings below
        defaultPaddingMe: "0px 8px 4px 12px",
        defaultPaddingOther: "0px 12px 4px 8px",
        groupOtherPadding: "0px 12px 4px 28px",
        bubbleMarginBottom: "4px", // old: 8px
        lineHeight: "1.2" // old: 1.5
    };
    const _chatJustifyText = (renderPrefs as any).chatJustifyText === true;
    const _chatFontSizePx = `${Math.max(8, Math.min(20, Math.round(typeof (renderPrefs as any).chatFontSize === "number" ? (renderPrefs as any).chatFontSize : 14)))}px`;
    const _chatTheme = (renderPrefs.colorTheme || DEFAULT_THEME);
    const _chatCustomBgRaw = ((renderPrefs as any).customBackground || "").trim();
    // Parse custom background using unified parser.
    // If parsing succeeds, render it even when the explicit "verified" flag is false.
    const _parsedBgCandidate = _chatCustomBgRaw
        ? parseBackgroundInput(_chatCustomBgRaw, _chatTheme.background, _chatTheme.border)
        : { bgColor: _chatTheme.background, fgColor: "", pattern: "", error: undefined };
    const _chatCustomBgOk = !!_chatCustomBgRaw && !_parsedBgCandidate.error;
    const _parsedBg = _chatCustomBgOk
        ? _parsedBgCandidate
        : { bgColor: _chatTheme.background, fgColor: "", pattern: "", error: undefined };

    const _chatBgColor = _parsedBg.bgColor || _chatTheme.background;
    const _chatBgAccent = _parsedBg.fgColor || _chatTheme.border;
    const _chatBgPattern = _parsedBg.pattern || "";
    const _chatBgImageSrc = _chatBgPattern ? buildRepeatedSvgBackgroundImage(_chatBgPattern, _chatBgColor, _chatBgAccent) : "";
    const _chatBgImageFit = "cover";
    const _chatHasCustomBg = _chatCustomBgOk && !!_chatCustomBgRaw;
    const _chatFgText = _chatHasCustomBg ? getContrastTextColor(_chatBgColor, _chatTheme.textColor) : _chatTheme.textColor;
    const _chatMutedText = _chatHasCustomBg ? withAlpha(_chatFgText, 0.62) : _chatTheme.textColor;
    const _chatPlaceholderText = _chatHasCustomBg ? withAlpha(_chatFgText, 0.46) : withAlpha(_chatTheme.textColor, 0.58);

    // 8.46.0: the same message saved twice (same id) made NovelAI refuse the
    // whole chat once both copies were on screen. Exact copies are dropped; a
    // different message that happens to share the id gets a new one.
    {
        const _thr = state.threads[threadId];
        if (Array.isArray(_thr)) {
            const _seenMsg = new Map<string, any>();
            const _out: ChatMessage[] = [];
            let _dropped = 0, _renamed = 0;
            for (const _m of _thr) {
                const _mid = _m && typeof (_m as any).id === "string" ? (_m as any).id : "";
                if (_mid && _seenMsg.has(_mid)) {
                    const _prev = _seenMsg.get(_mid);
                    if (_prev.text === _m.text && _prev.senderId === _m.senderId) { _dropped++; continue; }
                    (_m as any).id = `${_mid}-${Math.random().toString(36).slice(2, 8)}`;
                    _renamed++;
                }
                if (_m && typeof (_m as any).id === "string") _seenMsg.set((_m as any).id, _m);
                _out.push(_m);
            }
            if (_dropped || _renamed) {
                state.threads[threadId] = _out;
                await saveChatState(state);
                api.v1.log(`[Chat] repaired thread ${threadId}: removed ${_dropped} duplicated message(s), re-labelled ${_renamed}`);
            }
        }
    }
    // 9.1.11: during a redo the old message is still stored, but the player asked to replace it.
    const logs = _redoMsgId ? (state.threads[threadId] || []).filter(m => !isPartOfReply(m, _redoMsgId as string)) : (state.threads[threadId] || []);
    const _threadRealismEntry = getThreadRealismEntry(state, threadId);
    const _hardcoreEnabled = _threadRealismEntry?.realismEnabled === true;
    const _threadRealism = _hardcoreEnabled
        ? ensureThreadRealismDefaults(state, threadId)
        : (_threadRealismEntry || {});

    const _uiPrefs = await getPrefs();
    // 9.1.9: New Messages at Top. The chat shows the newest message first, and
    // Load Older sits at the bottom. The order flips after the parts are built.
    const _newTop = (_uiPrefs as any).chatNewestAtTop === true;
    let uiLimit = typeof (_uiPrefs as any).uiMessageLimit === "number" ? (_uiPrefs as any).uiMessageLimit : 24;
    if (!uiLimit || uiLimit <= 0) uiLimit = 24;

    if (!viewLimits[threadId]) viewLimits[threadId] = uiLimit; 
    const currentLimit = viewLimits[threadId];
    
    // 8.48.0: paging. _end is one past the newest message shown.
    let _end = logs.length;
    const _latestId = logs.length ? String((logs[logs.length - 1] as any)?.id || "") : "";
    {
        const _vw = viewEnds[threadId];
        if (_vw) {
            const _ai = logs.findIndex(m => m && m.id === _vw.anchorId);
            if (_vw.latestId !== _latestId || _ai < 0) delete viewEnds[threadId];   // something new arrived: back to the latest
            else _end = _ai + 1;
        }
    }
    const startIndex = Math.max(0, _end - currentLimit);
    const visibleLogs = logs.slice(startIndex, _end);
    const hasMoreHistory = startIndex > 0;
    const _hiddenNewer = logs.length - _end;
    // Where the window ends after moving back one page (same number of messages).
    const _shiftedEndAnchor = (): string => {
        const ne = Math.max(Math.min(currentLimit, logs.length), _end - uiLimit);
        return String((logs[ne - 1] as any)?.id || "");
    };

    const _visibleImageRequestIds = new Set<string>();
    for (const _visMsg of visibleLogs) {
        _visibleImageRequestIds.add(messengerMessageIdForImageRequest(_visMsg));
        if (_visMsg.senderId === SYSTEM_ID && extractSceneShotPromptBlock(_visMsg.text || "")) {
            _visibleImageRequestIds.add(_visMsg.id);
        }
    }
    const _visibleImageRequests = await getMessengerImageRequestsForMessageIds(_visibleImageRequestIds);

    const messageParts: UIPart[] = [];
    // 8.61.0: jump to the start, and search, next to Load Older.
    const _navBtnStyle = { marginBottom: "10px", opacity: 0.7, fontSize: "0.9em", padding: "4px 10px", flexShrink: 0 };
    const _startBtn = api.v1.ui.part.button({ text: "\u23ee Start", style: _navBtnStyle, callback: () => {
        jumpChatToIndex(threadId, logs, 0, uiLimit);
        renderChatWindow(contactId, isTyping);
    } });
    const _searchBtn = api.v1.ui.part.button({ iconId: "search", text: "", style: { ..._navBtnStyle, width: "32px", minWidth: "32px", padding: "4px" }, callback: async () => {
        await openChatSearchModal(contactId, threadId, uiLimit);
    } });
    if (!hasMoreHistory && logs.length > 12) {
        messageParts.push(api.v1.ui.part.row({ style: { gap: "6px", justifyContent: "flex-end", width: "100%" }, content: [_searchBtn] }));
    }
    if (hasMoreHistory) {
        messageParts.push(api.v1.ui.part.row({ style: { gap: "6px", width: "100%", alignItems: "flex-start" }, content: [_startBtn, api.v1.ui.part.button({
            id: "nai-btn-load-older",
            text: _newTop ? "⬇ Load Older Messages" : "⬆ Load Older Messages", style: { marginBottom: "10px", flex: "1", opacity: 0.7, fontSize: "0.9em" },
            callback: () => {
                // 8.43.0: remembered so a render that fails can step back to this.
                if (_pagingThreads.has(threadId)) {
                    const _a = _shiftedEndAnchor();
                    if (_a) viewEnds[threadId] = { anchorId: _a, latestId: _latestId };
                    renderChatWindow(contactId, isTyping);
                    return;
                }
                _lastOlderLoad = { threadId, prev: currentLimit, contactId, shiftAnchorId: _shiftedEndAnchor(), latestId: _latestId };
                viewLimits[threadId] = currentLimit + uiLimit;
                renderChatWindow(contactId, isTyping);
            }  // nai-no-scroll
        }), _searchBtn] }));
    }
    const _hlId = _highlightMsgId;
    _highlightMsgId = null;

    // Per-render memo. Both lookups depend only on the sender, but each one
    // reloaded the whole chat history (name) or the whole lorebook (colour), once
    // per visible message, on every redraw. That is what made big stories lag.
    const _nameMemo = new Map<string, string>();
    const _colorMemo = new Map<string, string | undefined>();
    const _memoName = async (id: string): Promise<string> => {
        if (!_nameMemo.has(id)) _nameMemo.set(id, await resolveDisplayName(id));
        return _nameMemo.get(id) as string;
    };
    const _memoColor = async (c: ChatContact): Promise<string | undefined> => {
        const k = c.lorebookId;
        if (!_colorMemo.has(k)) _colorMemo.set(k, await resolveAvatarColor(c));
        return _colorMemo.get(k);
    };
    // 9.1.9: where each message's parts start, so New Messages at Top can flip
    // whole messages and keep the parts of one message in their order.
    const _headerEnd = messageParts.length;
    const _msgStarts: number[] = [];
    for (const _rawMsg of visibleLogs) {
      // 8.43.0: one broken old message used to take the whole Messenger down
      // when it scrolled into view. Now it shows as a placeholder you can delete.
      const _partsBefore = messageParts.length;
      _msgStarts.push(_partsBefore);
      try {
        const msg: ChatMessage = typeof _rawMsg?.text === "string" ? _rawMsg : { ...(_rawMsg as any), text: String((_rawMsg as any)?.text ?? "") };
        if (msg.senderId === SYSTEM_ID) {
            const delMsgId = msg.id;
            const _scenePrompt = extractSceneShotPromptBlock(msg.text || "");
            const _sysDisplayText = _scenePrompt ? "[ Scene Visualization ]" : (msg.text || "").replace(/(\[\s*)❗\s*/, "$1").trim();
            const _sysTextColor = _chatHasCustomBg ? _chatMutedText : undefined;
            const sysBtnStyle = { background: "transparent", border: "none", padding: "0", margin: "0", minWidth: "14px", width: "14px", height: "14px",
                color: _sysTextColor, fontSize: "0.85em", opacity: _chatHasCustomBg ? "0.85" : "0.4", lineHeight: "1", cursor: "pointer", flexShrink: "0",
                display: "flex", alignItems: "center", justifyContent: "center" };
            const sysPenBtnStyle = { ...sysBtnStyle, fontSize: "12px" };
            const _isAlertSystemBlock = /^\s*(?:\[\s*)?❗/.test((msg.text || "").trim());
            const _sysGroupParts: UIPart[] = [];
            const _pushSystemPart = (part: UIPart) => {
                if (_isAlertSystemBlock) _sysGroupParts.push(part);
                else messageParts.push(part);
            };
            // 8.56.0: narration shown as a blurb card.
            const _blurb = (!_isAlertSystemBlock && !_scenePrompt) ? blurbInfoFor(msg) : null;
            if (_blurb) {
                const _bLong = _blurb.text.length > BLURB_COLLAPSE_CHARS;
                const _bOpen = _blurbExpanded.has(msg.id);
                const _cut = (t: string) => { const c = t.slice(0, BLURB_COLLAPSE_CHARS); const sp = c.lastIndexOf(" "); return (sp > BLURB_COLLAPSE_CHARS * 0.6 ? c.slice(0, sp) : c).replace(/[\s,.;:]+$/, "") + "\u2026"; };
                const _bText = _bLong && !_bOpen ? _cut(_blurb.text) : _blurb.text;
                const _bFg = _sysTextColor;
                // 8.57.1: slate blue-grey, between the blue (sent) and grey (received)
                // bubbles but clearly neither, with a faint edge so it reads as a card.
                const _bHex = !!(msg.blurb && (msg.blurb as any).hex);
                const _bBg = _bHex ? (_chatHasCustomBg ? "rgba(74,28,82,0.80)" : "rgba(196,92,210,0.22)")
                    : _chatHasCustomBg ? "rgba(36,44,70,0.74)" : "rgba(96,112,160,0.24)";
                // 8.71.0: a search hit on a blurb gets the same yellow outline as a message.
                const _bEdge = msg.id === _hlId ? "2px solid #f5c542" : _bHex ? "1px solid rgba(225,120,235,0.55)" : _chatHasCustomBg ? "1px solid rgba(150,170,230,0.35)" : "1px solid rgba(120,140,200,0.38)";
                const _bIcon = { ...sysBtnStyle, opacity: "0.55" };
                messageParts.push(api.v1.ui.part.column({
                    id: `msg-${msg.id}`,
                    style: { width: "calc(100% - 24px)", margin: "6px 12px", padding: "8px 10px 9px", borderRadius: "10px", background: _bBg, border: _bEdge, gap: "4px", boxSizing: "border-box" as const, alignSelf: "center" },
                    content: [
                        api.v1.ui.part.row({
                            style: { alignItems: "center", gap: "6px", margin: "0" },
                            content: [
                                ...(_bHex ? [api.v1.ui.part.button({ text: "\ud83d\udd2e", style: { ..._bIcon, opacity: "0.9" }, callback: async () => { await openHexModal((await getChatState()).currentPersonaId); } })] : []),
                                api.v1.ui.part.text({ text: `${_bHex ? "Hex" : "\u2726"} ${_blurb.label}${msg.displayTime ? `  \u00b7  ${msg.displayTime}` : ""}`, style: { fontSize: "0.68em", letterSpacing: "0.04em", color: _bFg, opacity: _chatHasCustomBg ? 0.8 : 0.55, flexGrow: "1", margin: "0", textTransform: "uppercase" } }),
                                // 8.59.1: snapshot this moment, from a blurb too.
                                ...((!contact.isGroup && roleplayOn(contact)) ? [api.v1.ui.part.button({ iconId: "camera", text: "", style: { ..._bIcon, opacity: isGeneratingSceneShot ? "0.2" : "0.55" }, callback: async () => { await takeSnapshot(contactId, msg.id); } })] : []),
                                api.v1.ui.part.button({ iconId: "pen-tool", text: "", style: _bIcon, callback: async () => {
                                    let _ed = String(msg.text || "");
                                    let _h: any = null;
                                    _h = await navModalOpen({ title: "Edit blurb", size: "small", content: [
                                        api.v1.ui.part.multilineTextInput({ initialValue: _ed, onChange: (v: string) => { _ed = v; }, style: { width: "100%", minHeight: "150px", resize: "none", margin: "0 0 8px" } }),
                                        api.v1.ui.part.button({ text: "Save", style: { width: "100%", padding: "8px", fontWeight: "bold" }, callback: async () => {
                                            const s2 = await getChatState();
                                            const tid2 = getThreadId(s2.currentPersonaId, contactId, !!contact.isGroup);
                                            const m2 = (s2.threads[tid2] || []).find(x => x.id === delMsgId);
                                            if (m2 && _ed.trim()) { m2.text = _ed.trim(); await saveChatState(s2); }
                                            try { await _h?.close(); } catch {}
                                            await renderChatWindow(contactId, false);
                                        } })
                                    ] });
                                } }),
                                api.v1.ui.part.button({ iconId: "x", text: "", style: _bIcon, callback: async () => {
                                    const s2 = await getChatState();
                                    const tid2 = getThreadId(s2.currentPersonaId, contactId, !!contact.isGroup);
                                    if (s2.threads[tid2]) {
                                        const th = s2.threads[tid2];
                                        const isLast = th[th.length - 1]?.id === delMsgId;
                                        s2.threads[tid2] = th.filter(m => m.id !== delMsgId);
                                        if (isLast) await rollbackClockToMessage(s2.threads[tid2][s2.threads[tid2].length - 1]?.displayTime, s2, th[th.length - 1].timestamp);
                                        await saveChatState(s2);
                                        await renderChatWindow(contactId, false);
                                    }
                                } })
                            ]
                        }),
                        api.v1.ui.part.text({ id: `blurb-text-${msg.id}`, text: _bText, style: { fontSize: "0.86em", lineHeight: "1.45", color: _bFg, opacity: _chatHasCustomBg ? 1 : 0.85, whiteSpace: "pre-wrap", textAlign: "left", margin: "0" } }),
                        ...(_bLong ? [api.v1.ui.part.button({
                            id: `blurb-more-${msg.id}`,
                            text: _bOpen ? "less" : "more",
                            style: { alignSelf: "flex-start", background: "transparent", border: "none", padding: "0", margin: "0", fontSize: "0.72em", color: _bFg, opacity: "0.7", textDecoration: "underline", cursor: "pointer", height: "auto", minHeight: "0" },
                            callback: async () => {
                                const nowOpen = !_blurbExpanded.has(msg.id);
                                if (nowOpen) _blurbExpanded.add(msg.id); else _blurbExpanded.delete(msg.id);
                                try {
                                    await api.v1.ui.updateParts([
                                        { id: `blurb-text-${msg.id}`, text: nowOpen ? _blurb.text : _cut(_blurb.text) },
                                        { id: `blurb-more-${msg.id}`, text: nowOpen ? "less" : "more" }
                                    ] as any);
                                } catch { await renderChatWindow(contactId, false); }
                            }
                        })] : [])
                    ]
                }));
            } else
            _pushSystemPart(api.v1.ui.part.row({
                id: `msg-${msg.id}`,
                style: { alignSelf: "center", margin: _isAlertSystemBlock ? "0" : "4px 24px", alignItems: "center", gap: "4px" },
                content: [
                    // Edit button — left of text
                    api.v1.ui.part.button({
                        iconId: "pen-tool",
                        text: "",
                        style: sysPenBtnStyle,
                        callback: async () => {
                            let editedText = msg.text;
                            let sysEditHandle: any = null;
                            sysEditHandle = await navModalOpen({
                                title: "Edit Message",
                                size: "small",
                                content: [
                                    api.v1.ui.part.multilineTextInput({
                                        initialValue: editedText,
                                        onChange: (v) => { editedText = v; },
                                        style: { width: "100%", minHeight: "130px", marginTop: "0", marginBottom: "8px", resize: "none", wordBreak: "break-word", whiteSpace: "pre-wrap", overflowWrap: "break-word" }
                                    }),
                                    (() => {
                                        const _senderName = msg.senderId === state.currentPersonaId
                                            ? (state.contacts.find(cx => cx.lorebookId === state.currentPersonaId)?.displayName || "Player")
                                            : (state.contacts.find(cx => cx.lorebookId === msg.senderId)?.displayName || "Character");
                                        return buildImagePromptToolbarRow({
                                            onAddBase: () => { editedText += "\u2997 \u2998"; },
                                            onAddChar: () => { editedText += "\u27ec \u27ed"; },
                                            onAddName: () => { editedText += "\u27e8" + _senderName + "\u27e9"; }
                                        });
                                    })(),
                                    api.v1.ui.part.row({
                                        style: { justifyContent: "flex-end", gap: "8px" },
                                        content: [
                                            api.v1.ui.part.button({ text: "❌ Cancel", callback: () => { if (sysEditHandle) sysEditHandle.close(); } }),
                                            api.v1.ui.part.button({
                                                text: "✔️ Apply",
                                                style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                                                callback: async () => {
                                                    const _metaStrip = extractAndStripImportMetaLines(editedText);
                                                    editedText = _metaStrip.text;
                                                    if (messageTextHasImagePrompt(editedText)) {
                                                        stashPendingImportMetaFromStrip(delMsgId, _metaStrip);
                                                    }
                                                    const s = await getChatState();
                                                    const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
                                                    const thread = s.threads[tid];
                                                    if (thread) {
                                                        const m = thread.find(x => x.id === delMsgId);
                                                        if (m) { m.text = editedText.trim(); await saveChatState(s); }
                                                    }
                                                    if (sysEditHandle) sysEditHandle.close();
                                                    await renderChatWindow(contactId, false);
                                                }
                                            })
                                        ]
                                    })
                                ]
                            });
                        }
                    }),
                    api.v1.ui.part.text({ text: _sysDisplayText, style: { fontSize: "0.8em", color: _sysTextColor, opacity: _chatHasCustomBg ? 1 : 0.6, fontWeight: "bold", textAlign: "justify", lineHeight: "1.2", flexGrow: "1", margin: "0" } }),
                    // Delete button — right of text
                    api.v1.ui.part.button({
                        iconId: "x",
                        text: "",
                        style: sysBtnStyle,
                        callback: async () => {
                            const s = await getChatState();
                            const c = s.contacts.find(x => x.lorebookId === contactId);
                            if (!c) return;
                            const tid = getThreadId(s.currentPersonaId, contactId, !!c.isGroup);
                            if (s.threads[tid]) {
                                const thread = s.threads[tid];
                                const isLast = thread[thread.length - 1]?.id === delMsgId;
                                const _gone = withoutCallPartner(thread.filter(m => m.id !== delMsgId), thread.find(m => m.id === delMsgId));
                                s.threads[tid] = _gone.thread;
                                void broadcastThreadMessagesRemoved(contactId, tid, _gone.ids, "delete");
                                if (isLast) {
                                    const newLast = s.threads[tid][s.threads[tid].length - 1];
                                    await rollbackClockToMessage(newLast?.displayTime, s, thread[thread.length - 1].timestamp);
                                }
                                await saveChatState(s);
                                void noteChannelChange(contactId, tid);
                                await pruneStaleMessengerImageRequests(s);
                                await renderChatWindow(contactId, false);
                            }
                        }
                    })
                ]
            }));

            if (_scenePrompt) {
                const req = _visibleImageRequests[msg.id] || {};
                const currentAspect: 'V'|'S'|'H' = getImageRequestDimensions(req, 'H').aspect;
                const _lockedAspect = ((req.previewAspectLocked === 'V' || req.previewAspectLocked === 'S' || req.previewAspectLocked === 'H'))
                    ? req.previewAspectLocked as 'V'|'S'|'H'
                    : currentAspect;
                const dims = getImageRequestDimensions(req, currentAspect);
                const cardW = _compactMode ? 90 : (_lockedAspect === 'V' ? 140 : (_lockedAspect === 'H' ? 190 : 200));
                const cardH = _compactMode ? 90 : (_lockedAspect === 'H' ? 130 : 200);
                const _dropShadow = "drop-shadow(0 0 2px rgba(0,0,0,1))";
                const _ov = { border: "none", background: "transparent", padding: "0", margin: "0", position: "absolute", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "4px", color: "white", filter: _dropShadow };
                const _hue = ((msg.id.charCodeAt(0) * 37 + msg.id.charCodeAt(1) * 19) % 360);
                const _col1 = `hsl(${_hue},22%,20%)`;
                const _col2 = `hsl(${(_hue + 80) % 360},14%,28%)`;
                const _col3 = `hsl(${(_hue + 160) % 360},10%,15%)`;
                const _gradient = `radial-gradient(ellipse at 15% 15%, ${_col2} 0%, transparent 60%), radial-gradient(ellipse at 85% 85%, ${_col1} 0%, transparent 55%), radial-gradient(ellipse at 50% 50%, ${_col3} 0%, ${_col3} 100%)`;
                const _genCallback = async () => {
                    const _reqs = await getImageRequests() || {};
                    const _r = _reqs[msg.id] || {};
                    const _asp = getImageRequestDimensions(_r, currentAspect).aspect;
                    stashPendingImportMetaFromStrip(msg.id, extractAndStripImportMetaLines(msg.text || ""));
                    if (_r.seed) {
                        await retryImageGeneration(msg.id, _scenePrompt, _asp, contactId, null);
                    } else {
                        await requestImageGeneration(msg.id, _scenePrompt, _asp, contactId, null);
                    }
                };
                const _aspectCycleCallback = async () => {
                    const _reqs = await getImageRequests() || {};
                    const _curReq = _reqs[msg.id] || {};
                    const _curAspect = getImageRequestDimensions(_curReq, currentAspect).aspect;
                    const _lastRect = (_curReq.lastRectAspect === 'V' || _curReq.lastRectAspect === 'H')
                        ? _curReq.lastRectAspect as 'V'|'H'
                        : undefined;
                    const _cycled = cycleAspectWithSquare(_curAspect, _lastRect);
                    _curReq.lastRectAspect = _cycled.nextRect;
                    _reqs[msg.id] = _curReq;
                    await saveImageRequests( _reqs);
                    await changeAspect(msg.id, _scenePrompt, _cycled.next, contactId);
                };
                const _aspectLabel = currentAspect === 'V' ? "▯" : currentAspect === 'H' ? "▭" : "◻";
                const _mdl = { model: imageRequestModel(req, _convDefaultImageModel), preciseReference: req.preciseReference };
                const _metaJson = JSON.stringify({
                    msgId: msg.id,
                    prompt: req.prompt || _scenePrompt,
                    charCaptions: req.charCaptions || [],
                    negative: req.negative || renderPrefs.imageNegativeTags || "",
                    cfgRescale: typeof req.cfgRescale === 'number' ? req.cfgRescale : undefined,
                    seed: req.seed || null,
                    aspect: currentAspect,
                    width: dims.width,
                    height: dims.height,
                    status: req.status || "idle",
                    preciseReference: _mdl.preciseReference || undefined,
                    noReferences: !_mdl.preciseReference,
                    model: _mdl.model,
                });

                _pushSystemPart(api.v1.ui.part.box({
                    id: `nai-dl-cfg-${msg.id}`,
                    style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" },
                    content: [api.v1.ui.part.text({ text: `nai-dl-cfg:${renderPrefs.autoDownloadImage === false ? "false" : "true"}`, style: { fontSize: "0px" } })]
                }));
                _pushSystemPart(api.v1.ui.part.box({
                    id: `nai-auto-view-cfg-${msg.id}`,
                    style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" },
                    content: [api.v1.ui.part.text({ text: `nai-auto-view:${(renderPrefs as any).autoViewImage === true ? "true" : "false"}`, style: { fontSize: "0px" } })]
                }));
                _pushSystemPart(buildFlexyMetaHiddenPart(msg.id, req));

                _pushSystemPart(api.v1.ui.part.box({
                    style: { alignSelf: "center", width: `${cardW}px`, minWidth: `${cardW}px`, height: `${cardH}px`, minHeight: `${cardH}px`, position: "relative", borderRadius: "8px", overflow: "hidden", margin: "0 0 8px", background: _gradient, border: "none", flexShrink: "0", boxShadow: "0 6px 14px rgba(0,0,0,0.35)" },
                    id: `nai-card-${msg.id}`,
                    content: [
                        api.v1.ui.part.button({ id: `nai-btn-view-${msg.id}`, text: "", style: { ..._ov, top: "0", left: "0", right: "0", bottom: "0", width: "100%", height: "100%" }, callback: _genCallback }),
                        api.v1.ui.part.button({ id: `nai-btn-aspect-${msg.id}`, text: _aspectLabel, style: { ..._ov, top: "0", left: "0", right: "0", width: "28px", height: "28px", alignItems: "flex-start", fontSize: "16px", display: "none" }, callback: _aspectCycleCallback }),
                        api.v1.ui.part.button({ id: `nai-meta-${msg.id}`, iconId: "image", text: _metaJson, style: { ..._ov, top: "4px", right: "4px", width: "16px", height: "16px", fontSize: "0px", gap: "0px", display: "none" }, callback: async () => { await renderPhoneGallery(); } }),
                        api.v1.ui.part.column({ id: `nai-phase1-overlay-${msg.id}`, style: { position: "absolute", top: "0", left: "0", right: "0", bottom: "0", alignItems: "center", justifyContent: "center", pointerEvents: "none", gap: "0px" }, content: [
                            api.v1.ui.part.button({ iconId: "eye", text: "", style: { border: "none", background: "transparent", padding: "0", margin: "0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "24px", opacity: "0.9", pointerEvents: "none", width: "28px", height: "28px", color: "white", filter: _dropShadow }, callback: async () => {} }),
                            api.v1.ui.part.text({ text: imageRequestHasStoredPreview(req) ? "Loading preview…" : "View Image", style: { marginTop: "8px", fontSize: "12px", color: "white", opacity: "0.85", textAlign: "center" } })
                        ] }),
                        api.v1.ui.part.text({ id: `nai-label-${msg.id}`, text: "", style: { position: "absolute", bottom: "8px", left: "0", right: "0", textAlign: "center", fontSize: "0.75em", color: "white", opacity: "0.7", pointerEvents: "none", display: "none" } }),
                        api.v1.ui.part.button({ id: `nai-btn-gen-${msg.id}`, iconId: "refresh", text: "", style: { ..._ov, display: "none", bottom: "4px", left: "4px", width: "20px", height: "20px" }, callback: _genCallback }),
                        api.v1.ui.part.button({ id: `nai-btn-dl-${msg.id}`, iconId: "download", text: "", style: { ..._ov, display: "none", bottom: "4px", right: "4px", width: "20px", height: "20px" }, callback: async () => {} })
                    ]
                }));
            }
            if (_isAlertSystemBlock && _sysGroupParts.length > 0) {
                messageParts.push(api.v1.ui.part.row({
                    style: { alignSelf: "center", margin: "2px 24px", width: "calc(100% - 48px)", justifyContent: "center" },
                    content: [
                        api.v1.ui.part.collapsibleSection({
                            id: `msg-${msg.id}-alert-section`,
                            title: "SPOILER",
                            initialCollapsed: true,
                            style: { padding: "0", margin: "-6px 0 0 0", width: "100%", lineHeight: "4px", minHeight: "10px", border: "0" },
                            content: [
                                api.v1.ui.part.column({
                                    style: { alignItems: "center", gap: "4px", margin: "0", padding: "0" },
                                    content: _sysGroupParts
                                })
                            ]
                        })
                    ]
                }));
            }
            continue;
        }

        const isMe = msg.senderId === state.currentPersonaId;
        const msgContent: UIPart[] = [];
        let _compactSenderRow: UIPart | null = null;   // 8.90.0

        if (contact.isGroup && !isMe) {
            let displayName = msg.senderNameFallback || await _memoName(msg.senderId);
            const senderContact = state.contacts.find(c => c.lorebookId === msg.senderId);
            const senderColor = senderContact ? await _memoColor(senderContact) : undefined;
            const avatarLetter = getFirstLetter(displayName);
            const miniAvatarSrc = senderContact?.avatar || makeAvatarSvg(avatarLetter, 20, senderColor);
            const nameColor = senderColor || "#aaaaaa";
            const _senderLorebookId = msg.senderId;
            const _avatarCallback = async () => {
                const s = await getChatState();
                const sc = s.contacts.find(c => c.lorebookId === _senderLorebookId);
                if (sc) await openCharacterPage(sc.lorebookId);
            };
            msgContent.push(_compactSenderRow = api.v1.ui.part.row({
                style: _compactMode
                    ? { position: "absolute", top: "4px", left: "4px", alignItems: "center", gap: "0", margin: "0", padding: "0", justifyContent: "flex-start", zIndex: "2" }
                    : { alignItems: "center", gap: "3px", margin: "0 0 -6px 0", padding: "0", justifyContent: "flex-start" },
                content: [
                    // Avatar image with transparent overlay button for click (same pattern as header)
                    api.v1.ui.part.image({ src: miniAvatarSrc, style: { width: "20px", height: "20px", borderRadius: "50%", objectFit: "cover", flexShrink: "0" } }),
                    api.v1.ui.part.button({
                        text: "",
                        style: {
                            width: "20px", minWidth: "20px", height: "20px", padding: "0", margin: "0",
                            marginLeft: "-23px", borderRadius: "50%", border: "none",
                            background: "transparent", cursor: "pointer", flexShrink: "0",
                            position: "relative", zIndex: "2"
                        },
                        callback: _avatarCallback
                    }),
                    ...(_compactMode ? [] : [api.v1.ui.part.text({ text: displayName, style: { fontSize: "0.91em", fontWeight: "bold", color: nameColor, textAlign: "left", margin: "0", padding: "0", lineHeight: "1" } })]),
                    // Tiny edit button — opens Edit Contact for this sender
                    ...((!_compactMode && senderContact && (renderPrefs as any).enableProfileShortcut !== false) ? [api.v1.ui.part.button({
                        iconId: "mail", text: "",
                        style: { width: "12px", minWidth: "12px", height: "20px", margin: "0", padding: "0", border: "none", background: "transparent", opacity: 0.3, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, borderRadius: "2px" },
                        callback: async () => {
                            const s = await getChatState();
                            const sc = s.contacts.find(c => c.lorebookId === _senderLorebookId);
                            if (sc && sc.inContacts === false) {
                                sc.inContacts = true;
                                await saveChatState(s);
                            }
                            await renderChatWindow(_senderLorebookId, false);
                        }
                    })] : []),
                ...(!_compactMode && senderContact && contact.isGroup && (renderPrefs as any).enableGenShortcut === true ? [api.v1.ui.part.button({
                    iconId: "play-circle", text: "",
                    style: { width: "12px", minWidth: "12px", height: "20px", margin: "0", padding: "0", border: "none", background: "transparent", opacity: 0.3, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, borderRadius: "2px" },
                    callback: async () => {
                        _forcedGenSenderId = _senderLorebookId;
                        await generateChatReply(contactId, null);
                    }
                })] : [])
                ]
            }));
        }

        // Determine voice mode once — used in both image and plain-text branches below.
        const _freshContactForVoice = state.contacts.find(c => c.lorebookId === contact.lorebookId) || contact;
        const _senderContactForVoice = contact.isGroup
            ? state.contacts.find(c => c.lorebookId === msg.senderId)
            : _freshContactForVoice;
        const _groupVoiceOverride = contact.isGroup ? !!_groupVoiceOverrides[contactId] : false;
        const _timeLabel = `${msg.callId ? CALL_MARK + " " : ""}${msg.displayTime || ""}`.trim();
        const _useVoice = !isMe && (
            _groupVoiceOverride ||
            (contact.isGroup ? !!_senderContactForVoice?.enableVoice : !!_freshContactForVoice.enableVoice)
        );

        // Match image prompts: new format ⦗⦘ (U+2997/U+2998) or legacy \uFEFF[ marker.
        // Also handle malformed outputs: "[rating:..." treated as new-format with missing ⦗,
        // and "rating:..." at the very start of message text (⦗ was stripped by model).
        const PROMPT_MARKER = '\uFEFF';
        // Determine early if this message is currently being alt-generated (for bubble suppression)
        const _isAltGenMsg = !isMe && _altGenMsgId === msg.id;
        const _altCurEarly = msg.current ?? 0;
        const _altAttemptEarly = _altCurEarly > 0 && msg.attempts && msg.attempts[_altCurEarly - 1]
            ? msg.attempts[_altCurEarly - 1] : null;
        const _isGeneratingMsg = _isAltGenMsg && !!_altAttemptEarly && !_altAttemptEarly.text;
        // Use active text (original or current attempt) for image prompt detection
        const _activeMsgTextRaw = getActiveMsgText(msg);
        let _msgText = _activeMsgTextRaw;
        // While an alt attempt is still empty, keep rendering the original message body
        // so image cards (incl. auto-view loading placeholders) remain visible.
        if (_isGeneratingMsg && !_activeMsgTextRaw.trim()) {
            _msgText = msg.text || "";
        }
        // Normalise: strip emoticon-like chars (;, :, =, 8, etc.) immediately before [rating: to prevent
        // them from being consumed as part of the emoticon (e.g. ";[rating:safe,..." → "⦗rating:safe,...")
        _msgText = _msgText.replace(/[;:=8](\[rating:)/gi, '\u2997$1'.slice(1));  // drop the stray char, keep [rating:
        // Normalise: if a line starts with [rating: convert to ⦗...⦘ new format
        _msgText = _msgText.replace(/(^|\n)\[rating:(safe|general|sensitive|questionable|explicit)([^\]]*)\]?/gi,
            (m, pre, lvl, rest) => pre + '\u2997rating:' + lvl + rest + (m.endsWith(']') ? '\u2998' : ''));
        // Normalise: if ⦗ is missing but "rating:..." appears at start of line (⦗ was truncated by model)
        _msgText = _msgText.replace(/(^|\n)(rating:(?:safe|general|sensitive|questionable|explicit))/gi,
            (m, pre, tag) => pre + '\u2997' + tag);

        const newFormatIdx  = _msgText.indexOf('\u2997'); // ⦗
        const markerIdx     = _msgText.indexOf(PROMPT_MARKER + '[');
        let imageMatch: { 0: string; index: number } | null = null;
        let matchStartIdx   = -1;
        let innerPrompt     = "";
        let rawPromptForGen = "";

        if (newFormatIdx !== -1) {
            const blockEnd = (() => {
                let endPos = newFormatIdx;
                let pos    = newFormatIdx;
                while (pos < _msgText.length) {
                    const n27ed = _msgText.indexOf('\u27ed', pos);
                    const n2998 = _msgText.indexOf('\u2998', pos);
                    if (n27ed === -1 && n2998 === -1) break;
                    if (n2998 !== -1 && (n27ed === -1 || n2998 < n27ed)) { endPos = n2998 + 1; pos = endPos; }
                    else                                                   { endPos = n27ed  + 1; pos = endPos; }
                }
                return endPos > newFormatIdx ? endPos : _msgText.length;
            })();
            const block = _msgText.slice(newFormatIdx, blockEnd);
            const sceneMatch = block.match(/\u2997([^\u2998]*)\u2998/);
            innerPrompt     = sceneMatch ? sceneMatch[1].trim() : block;
            rawPromptForGen = block;
            imageMatch      = { 0: block, index: newFormatIdx };
            matchStartIdx   = newFormatIdx;
        } else if (markerIdx !== -1) {
            const openIdx  = markerIdx + PROMPT_MARKER.length;
            const closeIdx = _msgText.indexOf(']', openIdx);
            const promptSlice = closeIdx !== -1
                ? _msgText.slice(openIdx, closeIdx + 1)
                : _msgText.slice(openIdx);
            innerPrompt     = promptSlice.replace(/^\[|\]$/g, '').trim();
            rawPromptForGen = innerPrompt;
            imageMatch      = { 0: promptSlice, index: openIdx };
            matchStartIdx   = markerIdx;
        } else {
            // Fallback for old messages without any marker
            const fallbackRegex = /\[\s*(?:rating:\w+\s*,\s*)?(?:[-\.:\d]*NSFW[:]*\s*,\s*)?(\dgirl[s]?|\dboy[s]?|no humans).*?(?:\]|$)/is;
            const m = _msgText.match(fallbackRegex);
            if (m) {
                innerPrompt     = m[0].replace(/^\[|\]$/g, '').trim();
                rawPromptForGen = innerPrompt;
                imageMatch      = { 0: m[0], index: m.index ?? 0 };
                matchStartIdx   = imageMatch.index;
            }
        }

        // Extra fallback for attempts where the prompt is plain text like "rating:safe, ..."
        // (missing markers due to model formatting drift).
        if (!imageMatch) {
            // 9.1.11: only with a real rating word. "Rating: 9/10" is a message.
            const ratingIdx = _msgText.search(/(^|\n)\s*\[?\s*rating\s*:\s*(?:safe|general|sensitive|questionable|explicit)\b/i);
            if (ratingIdx !== -1) {
                const block = _msgText.slice(ratingIdx).trim();
                innerPrompt = block
                    .replace(/^\[\s*/g, '')
                    .replace(/\]\s*$/g, '')
                    .replace(/^\u2997\s*/g, '')
                    .replace(/\u2998\s*$/g, '')
                    .trim();
                rawPromptForGen = `\u2997${innerPrompt}\u2998`;
                imageMatch = { 0: block, index: ratingIdx };
                matchStartIdx = ratingIdx;
            }
        }

        // Fallback for char-only blocks: model may emit ⟬...⟭ without a base ⦗...⦘ section.
        if (!imageMatch) {
            const charBlockIdx = _msgText.indexOf('\u27ec'); // ⟬
            if (charBlockIdx !== -1) {
                const charBlockEnd = (() => {
                    let endPos = charBlockIdx;
                    let pos = charBlockIdx;
                    while (pos < _msgText.length) {
                        const n27ed = _msgText.indexOf('\u27ed', pos); // ⟭
                        if (n27ed === -1) break;
                        endPos = n27ed + 1;
                        pos = endPos;
                    }
                    return endPos > charBlockIdx ? endPos : _msgText.length;
                })();
                const charOnlyBlock = _msgText.slice(charBlockIdx, charBlockEnd).trim();
                innerPrompt = charOnlyBlock;
                rawPromptForGen = `\u2997\u2998\n${charOnlyBlock}`;
                imageMatch = { 0: charOnlyBlock, index: charBlockIdx };
                matchStartIdx = charBlockIdx;
            }
        }

        if (imageMatch) {
            const fullPrompt   = imageMatch[0];
            const consumeStart = matchStartIdx;
            const consumeEnd   = imageMatch.index + fullPrompt.length;
            const textBefore   = _msgText.slice(0, consumeStart);
            const textAfter    = _msgText.slice(consumeEnd);
            const _compactImageText = _compactMode;
            const _compactCombinedText = [textBefore.trim(), textAfter.trim()].filter(Boolean).join(' ').trim();
            const _msgTextMargin = _compactMode ? "0" : "6px 0";

            if (textBefore.trim() && !_compactImageText) {
                if (_useVoice) {
                    // Voice mode: defer — will render combined voice bubble after image widgets
                } else {
                    msgContent.push(api.v1.ui.part.text({ text: textBefore.trim(), style: { margin: _msgTextMargin, fontSize: _chatFontSizePx, textAlign: _chatJustifyText ? "justify" : "left", lineHeight: _compactMode ? COMPACT_CHAT_LAYOUT.lineHeight : "1.5" } }));
                }
            }

            // In compact mode keep card flush; in normal mode keep a top offset when card is first.
            const _cardTopMargin = _compactMode ? "0" : ((!textBefore.trim()) ? "12px" : "0");
            // Use attempt's own id as storage key when an attempt is active
            const _activeCurImg = msg.current ?? 0;
            const _activeAttemptImg = _activeCurImg > 0 && msg.attempts && msg.attempts[_activeCurImg - 1]
                ? msg.attempts[_activeCurImg - 1] : null;
            const _imgKey = _activeAttemptImg ? _activeAttemptImg.id : msg.id;
            let req = _visibleImageRequests[_imgKey] || {};
            const negative      = renderPrefs.imageNegativeTags || "";
            const currentAspect: 'V'|'S'|'H' = getImageRequestDimensions(req, lastUsedAspect).aspect;

            // autoViewImage: create request if missing so TM auto-generates
            // 9.1.11: not while its prompt still goes through the story pass (reply-generation.ts).
            if ((renderPrefs as any).autoViewImage === true && !req.seed && !photoPromptIsInWork(_imgKey)) {
                const senderForAV = state.contacts.find((c: any) => c.lorebookId === msg.senderId) || null;
                req = await upsertImgRequest(_imgKey, rawPromptForGen, currentAspect, false, false, senderForAV, { chatContactId: contactId });
            }

            const dims = getImageRequestDimensions(req, currentAspect);
            const aspectIcon = ASPECT_ICONS[currentAspect] || currentAspect;

            const downloadFlag  = renderPrefs.autoDownloadImage === false ? "false" : "true";
            const autoViewFlag  = (renderPrefs as any).autoViewImage === true ? "true" : "false";

            // Hidden config nodes (zero-size, always emitted)
            msgContent.push(api.v1.ui.part.box({
                id: `nai-dl-cfg-${_imgKey}`,
                style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" },
                content: [api.v1.ui.part.text({ text: `nai-dl-cfg:${downloadFlag}`, style: { fontSize: "0px" } })]
            }));
            msgContent.push(api.v1.ui.part.box({
                id: `nai-auto-view-cfg-${_imgKey}`,
                style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" },
                content: [api.v1.ui.part.text({ text: `nai-auto-view:${autoViewFlag}`, style: { fontSize: "0px" } })]
            }));
            msgContent.push(buildFlexyMetaHiddenPart(_imgKey, req));

            // ── Image card widget ───────────────────────────────────────────────
            const _hue  = ((_imgKey.charCodeAt(0) * 37 + _imgKey.charCodeAt(1) * 19) % 360);
            const _col1 = `hsl(${_hue},22%,20%)`;
            const _col2 = `hsl(${(_hue + 80) % 360},14%,28%)`;
            const _col3 = `hsl(${(_hue + 160) % 360},10%,15%)`;
            // Three-point radial gradient: top-left, bottom-right, center fallback
            const _gradient = `radial-gradient(ellipse at 15% 15%, ${_col2} 0%, transparent 60%), radial-gradient(ellipse at 85% 85%, ${_col1} 0%, transparent 55%), radial-gradient(ellipse at 50% 50%, ${_col3} 0%, ${_col3} 100%)`;
            const _thumbBase = (typeof req.thumbSize === "number" && req.thumbSize >= 90)
                ? Math.round(req.thumbSize)
                : 200;
            let _cardWNum = _thumbBase;
            let _cardHNum = _thumbBase;
            const _lockedAspect = ((req.previewAspectLocked === 'V' || req.previewAspectLocked === 'S' || req.previewAspectLocked === 'H'))
                ? req.previewAspectLocked as 'V'|'S'|'H'
                : currentAspect;
            if (!_compactImageText) {
                if (_lockedAspect === 'H') {
                    _cardWNum = 190;
                    _cardHNum = 130;
                } else if (_lockedAspect === 'V') {
                    _cardWNum = 130;
                    _cardHNum = 190;
                }
            }
            const _cardW = _compactImageText ? "90px" : `${_cardWNum}px`;
            const _cardH = _compactImageText ? "90px" : `${_cardHNum}px`;
            const _cardMargin = _compactImageText ? "0" : `${_cardTopMargin} 0 4px 0`;

            // Corner-button base: no bg, no border, absolute, no margin
            const _dropShadow = "drop-shadow(0 0 2px rgba(0,0,0,1))";
            const _ov = { border: "none", background: "transparent", padding: "0", margin: "0", position: "absolute", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "4px", color: "white", filter: _dropShadow };
            const _corner = (topOrAuto: string, side: string, sideVal: string, w: string, h: string, fz: string = "14px"): Record<string,string> => {
                const base: Record<string,string> = { ..._ov, width: w, height: h, fontSize: fz, opacity: "0.5" };
                if (topOrAuto === "auto") { base.top = "auto"; base.bottom = sideVal; } else { base.top = sideVal; }
                (base as any)[side] = sideVal;
                return base;
            };

            const _aspectLabel = currentAspect === 'V' ? "▯" : currentAspect === 'H' ? "▭" : "◻";
            const _aspectCycleCallback = async () => {
                const reqs = await getImageRequests() || {};
                const curReq = reqs[_imgKey] || {};
                const curAspect = getImageRequestDimensions(curReq, currentAspect).aspect;
                const lastRect = (curReq.lastRectAspect === 'V' || curReq.lastRectAspect === 'H')
                    ? curReq.lastRectAspect as 'V'|'H'
                    : undefined;
                const cycled = cycleAspectWithSquare(curAspect, lastRect);
                curReq.lastRectAspect = cycled.nextRect;
                reqs[_imgKey] = curReq;
                await saveImageRequests( reqs);
                lastUsedAspect = cycled.next;
                await changeAspect(_imgKey, rawPromptForGen, cycled.next, contactId);
            };

            const _genCallback = async () => {
                const reqs = await getImageRequests() || {};
                const r    = reqs[_imgKey] || {};
                const senderC  = state.contacts.find((c: any) => c.lorebookId === msg.senderId) || null;
                const freshAsp = getImageRequestDimensions(r, currentAspect).aspect;
                stashPendingImportMetaFromStrip(_imgKey, extractAndStripImportMetaLines(msg.text || ""));
                if (r.seed) {
                    await retryImageGeneration(_imgKey, rawPromptForGen, freshAsp, contactId, senderC);
                } else {
                    await requestImageGeneration(_imgKey, rawPromptForGen, freshAsp, contactId, senderC);
                }
            };

            // Metadata JSON embedded as text inside the image-icon button (always present in card)
            const _mdl2 = { model: imageRequestModel(req, _convDefaultImageModel), preciseReference: req.preciseReference };
            const metaJson = JSON.stringify({
                msgId:        _imgKey,
                prompt:       req.prompt || innerPrompt,
                charCaptions: req.charCaptions || [],
                negative:     req.negative || renderPrefs.imageNegativeTags || "",
                seed:         req.seed || null,
                aspect:       currentAspect,
                width:        dims.width,
                height:       dims.height,
                status:       req.status || "idle",
                preciseReference: _mdl2.preciseReference || undefined,
                noReferences: !_mdl2.preciseReference,
                model:        _mdl2.model,
            });

            // Previews are injected by TM Bridge from IDB — never embed base64 in the UI tree.
            let _imageCardPart: UIPart;
            {
                // ── Phase 1 & 2: placeholder until Bridge restores cached preview ──
                _imageCardPart = api.v1.ui.part.box({
                    id: `nai-card-${_imgKey}`,
                    style: { position: "relative", width: _cardW, height: _cardH, minWidth: _cardW, minHeight: _cardH, borderRadius: "8px", overflow: "hidden", margin: _cardMargin, flexShrink: "0", background: _gradient, cursor: "pointer", border: "none" },
                    content: [
                        // Full-card click button — TM intercepts to start gen; NAI fallback opens modal
                        api.v1.ui.part.button({
                            id: `nai-btn-view-${_imgKey}`,
                            text: "",
                            style: { ..._ov, top: "0", left: "0", right: "0", bottom: "0", width: "100%", height: "100%" },
                            callback: async () => { await openAttachmentPromptPreviewModal(rawPromptForGen.trim()); }
                        }),
                        // Top-left: aspect
                        api.v1.ui.part.button({ id: `nai-btn-aspect-${_imgKey}`, text: _aspectLabel, style: { ..._corner("top", "left", "4px", "16px", "16px", "16px"), top: "0", left: "0", right: "0", width: "28px", height: "28px", alignItems: "flex-start", display: "none" }, callback: _aspectCycleCallback }),
                        // Top-right: image icon with meta + gallery
                        api.v1.ui.part.button({ id: `nai-meta-${_imgKey}`, iconId: "image", text: metaJson, style: { ..._corner("top", "right", "4px", "16px", "16px"), fontSize: "0px", gap: "0px", display: "none" }, callback: async () => { await renderPhoneGallery(); } }),
                        // Center: eye icon + label — hidden by TM in phase 2
                        // Empty prompt (⦗⦘ with no content): show eye-off + "Not Available"
                        api.v1.ui.part.column({
                            id: `nai-phase1-overlay-${_imgKey}`,
                            style: { position: "absolute", top: "0", left: "0", right: "0", bottom: "0", alignItems: "center", justifyContent: "center", pointerEvents: "none", gap: "0px" },
                            content: [
                                api.v1.ui.part.button({ iconId: innerPrompt.trim() ? "eye" : "eye-off", text: "", style: { border: "none", background: "transparent", padding: "0", margin: "0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "24px", opacity: "0.9", pointerEvents: "none", width: "28px", height: "28px", color: "white", filter: _dropShadow }, callback: async () => {} }),
                                api.v1.ui.part.text({ text: innerPrompt.trim() ? "View Image" : "Not Available", style: { marginTop: "8px", fontSize: "12px", color: "white", opacity: "0.85", textAlign: "center" } })
                            ]
                        }),
                        // Status label — shown by TM during generation
                        api.v1.ui.part.text({ id: `nai-label-${_imgKey}`, text: "", style: { position: "absolute", bottom: "8px", left: "0", right: "0", textAlign: "center", fontSize: "0.75em", color: "white", opacity: "0.7", pointerEvents: "none", display: "none" } }),
                        // Gen button — hidden in phase 1, TM uses its data-partid to trigger generation
                        api.v1.ui.part.button({ id: `nai-btn-gen-${_imgKey}`, iconId: "refresh", text: "", style: { ..._ov, display: "none", bottom: "4px", left: "4px", width: "20px", height: "20px" }, callback: _genCallback }),
                        // DL stub — hidden, required by TM
                        api.v1.ui.part.button({ id: `nai-btn-dl-${_imgKey}`, iconId: "download", text: "", style: { ..._ov, display: "none", bottom: "4px", right: "4px", width: "20px", height: "20px" }, callback: async () => {} })
                    ]
                });
            }

            if (_compactImageText) {
                if (_useVoice) {
                    const _combinedRaw = [textBefore.trim(), textAfter.trim()].filter(Boolean).join(' ');
                    const _voicePlayCombined = async () => {
                        try {
                                await speakVoiceText(_combinedRaw, _senderContactForVoice);
                            } catch(e) { api.v1.ui.toast("TTS unavailable.", { type: "warning" }); }
                    };
                    const _voiceParts = _combinedRaw
                        ? buildVoiceBubbleParts(_combinedRaw, _voicePlayCombined)
                        : [];
                    msgContent.push(api.v1.ui.part.row({
                        id: `nai-compact-row-${_imgKey}`,
                        style: { alignItems: "flex-start", gap: "8px", marginTop: _cardTopMargin, width: "100%" },
                        content: [
                            _imageCardPart,
                            api.v1.ui.part.column({
                                style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0" },
                                content: _voiceParts
                            })
                        ]
                    }));
                } else {
                    const _compactTextPart = api.v1.ui.part.text({
                        text: _compactCombinedText,
                        style: {
                            flexGrow: 1,
                            whiteSpace: "pre-wrap",
                            margin: _msgTextMargin,
                            fontSize: _chatFontSizePx,
                            textAlign: _chatJustifyText ? "justify" : "left",
                            lineHeight: COMPACT_CHAT_LAYOUT.lineHeight
                        }
                    });
                    msgContent.push(api.v1.ui.part.row({
                        id: `nai-compact-row-${_imgKey}`,
                        style: { alignItems: "flex-start", gap: "8px", marginTop: _cardTopMargin, width: "100%" },
                        content: isMe
                            ? [_compactTextPart, _imageCardPart]
                            : [_imageCardPart, _compactTextPart]
                    }));
                }
            } else {
                msgContent.push(_imageCardPart);
            }

            if (_useVoice && !_compactImageText) {
                // Combine textBefore + textAfter into a single voice bubble (one waveform)
                const _combinedRaw = [textBefore.trim(), textAfter.trim()].filter(Boolean).join(' ');
                if (_combinedRaw) {
                        const _voicePlayCombined = async () => {
                            try {
                                await speakVoiceText(_combinedRaw, _senderContactForVoice);
                            }
                            catch (e) {
                                api.v1.ui.toast("TTS unavailable.", { type: "warning" }); }
                    };
                    for (const _vp of buildVoiceBubbleParts(_combinedRaw, _voicePlayCombined)) {
                        msgContent.push(_vp);
                    }
                }
            } else if (textAfter.trim() && !_compactImageText) {
                // Strip trailing AI noise — only show short single-line continuations
                const trailing = textAfter.trim();
                if (trailing.length <= 120 && !trailing.includes('\n')) {
                    msgContent.push(api.v1.ui.part.text({ text: trailing, style: { margin: _msgTextMargin, fontSize: _chatFontSizePx, textAlign: _chatJustifyText ? "justify" : "left", lineHeight: _compactMode ? COMPACT_CHAT_LAYOUT.lineHeight : "1.5" } }));
                }
            }
        } else {
            // ── Document block 【content】 ─────────────────────────────────
            const _msgTextMargin = _compactMode ? "0" : "6px 0";
                // New "attached" format (no 【】): label then newline then content
                const _attWCRx = /^([\s\S]*?)\[\s*((🖼️|📄)\s[^\]]*?(?:attached an image with content described below|attached a document with content described below))\s*\]\n([\s\S]*)$/;
                const _attShortRx = /^([\s\S]*?)\[\s*((🖼️|📄)\s[^\]]*?(?:attached a photo|attached a document))\s*\]$/;
                const _newAttWC   = _attWCRx.exec(_msgText);
                const _newAttS    = !_newAttWC && _attShortRx.exec(_msgText);
                // Legacy: 【content】 wrapper (backward compat for old messages)
                const _docMatch   = !_newAttWC && !_newAttS && /^([\s\S]*?)\u3010([\s\S]*?)\u3011([\s\S]*)$/.exec(_msgText);
                if (_newAttWC || _newAttS || _docMatch) {
                    let _attBefore = "", _attEmoji = "📄", _attBody = "", _attHasContent = false, _attAfter = "";
                    if (_newAttWC) {
                        _attBefore = _newAttWC[1];
                        _attEmoji  = _newAttWC[3];
                        _attBody   = (_newAttWC[4] || "").trim();
                        _attHasContent = !!_attBody;
                    } else if (_newAttS) {
                        _attBefore = _newAttS[1];
                        _attEmoji  = _newAttS[3];
                    } else if (_docMatch) {
                        const _db = _docMatch[1].trim();
                        const _isLegImg = /^\[🖼️\s[^\]]*?sends an image with content described below\]$/i.test(_db);
                        const _isLegDoc = /^\[📄\s[^\]]*?sends a document with content described below\]$/i.test(_db);
                        _attEmoji  = _isLegImg ? "🖼️" : "📄";
                        _attBefore = (_isLegImg || _isLegDoc) ? "" : _db;
                        _attBody   = _docMatch[2].trim();
                        _attHasContent = !!_attBody;
                        _attAfter  = _docMatch[3].trim();
                    }
                    const _attTitle = _attEmoji === "🖼️" ? "Image Description" : "Document Content";
                    if (_attBefore.trim()) {
                        msgContent.push(api.v1.ui.part.text({ text: _attBefore.trim(), style: { margin: _msgTextMargin, fontSize: _chatFontSizePx, textAlign: _chatJustifyText ? "justify" : "left", lineHeight: _compactMode ? COMPACT_CHAT_LAYOUT.lineHeight : "1.5" } }));
                    }
                    msgContent.push(api.v1.ui.part.button({
                        text: _attEmoji,
                        style: { width: "64px", height: "64px", minWidth: "64px", fontSize: "48px", padding: "6px",
                            background: "transparent", border: "none", display: "flex",
                            alignItems: "center", justifyContent: "center",
                            cursor: "pointer",
                            pointerEvents: "auto",
                            opacity: "0.75", margin: "4px 0" },
                        callback: async () => {
                            await navModalOpen({
                                title: _attTitle,
                                size: "small",
                                content: [
                                    api.v1.ui.part.text({ text: _attBody || "(empty)", style: { fontFamily: "monospace", fontSize: "0.85em", whiteSpace: "pre-wrap", wordBreak: "break-word", background: "rgba(0,0,0,0.25)", padding: "10px", borderRadius: "6px", lineHeight: "1.5" } }),
                                    api.v1.ui.part.row({
                                        style: { justifyContent: "flex-end", marginTop: "8px" },
                                        content: [api.v1.ui.part.button({ text: "📋 Copy", callback: async () => { await copyToClipboard(_attBody, "Copied.", "Copy failed."); } })]
                                    })
                                ]
                            });
                        }
                    }));
                    if (_attAfter) msgContent.push(api.v1.ui.part.text({ text: _attAfter, style: { margin: _msgTextMargin, fontSize: _chatFontSizePx, textAlign: _chatJustifyText ? "justify" : "left", lineHeight: _compactMode ? COMPACT_CHAT_LAYOUT.lineHeight : "1.5" } }));
                } else {
            // ── Plain text message — voice bubble or raw text ─────────────
            // 9.1.12: on a call, the words stay in view above the play button, because sound can be off.
            if (_useVoice && msg.callId) msgContent.push(api.v1.ui.part.text({ text: _msgText, style: { margin: _msgTextMargin, fontSize: _chatFontSizePx, whiteSpace: "pre-wrap" } }));
            if (_useVoice) {
                const _voicePlaySimple = async () => {
                    try {
                                await speakVoiceText(_msgText, _senderContactForVoice);
                            } catch(e) { api.v1.ui.toast("TTS unavailable.", { type: "warning" }); }
                };
                for (const _vp of buildVoiceBubbleParts(_msgText, _voicePlaySimple, !msg.callId)) {
                    msgContent.push(_vp);
                }
            } else {
                msgContent.push(api.v1.ui.part.text({ text: _msgText, style: { margin: _msgTextMargin, fontSize: _chatFontSizePx, textAlign: _chatJustifyText ? "justify" : "left", lineHeight: _compactMode ? COMPACT_CHAT_LAYOUT.lineHeight : "1.5" } }));
            }
            } // end document else block
        }
        
        // 8.59.0: a camera on each message in roleplay chats: a snapshot of that moment.
        const _snapBtn: UIPart | null = (!contact.isGroup && roleplayOn(contact) && !_compactMode)
            ? api.v1.ui.part.button({
                iconId: "camera", text: "",
                style: { border: "none", background: "transparent", opacity: isGeneratingSceneShot ? 0.15 : 0.35, width: "12px", minWidth: "12px", height: "12px", padding: "0", fontSize: "0.7em", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 },
                callback: async () => { await takeSnapshot(contactId, msg.id); }
            })
            : null;
        let _editPenBtn: UIPart | null = null;
        // 9.1.11: hardcore has no message editing, so your own messages have no pen there either.
        if (!isThreadRealismEnabled(state, threadId) && (isMe || allowContactMessageEdit)) {
            // Edit button + optional timestamp in a unified row
            _editPenBtn = api.v1.ui.part.button({
                iconId: "pen-tool",
                text: "",
                style: { border: "none", background: "transparent", opacity: 0.4, width: "12px", minWidth: "12px", height: "12px", padding: "0", fontSize: "0.7em", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 },
                callback: async () => {
                    // Determine active message: original or current attempt
                    const _activeCur = msg.current ?? 0;
                    const _activeAttempt = _activeCur > 0 && msg.attempts && msg.attempts[_activeCur - 1]
                        ? msg.attempts[_activeCur - 1] : null;
                    const _editTargetId = _activeAttempt ? _activeAttempt.id : msg.id;
                    let editedText = getActiveMsgText(msg) || (_activeAttempt ? _activeAttempt.text : msg.text);
                    let editModalHandle: any = null;
                    const openEditModal = async () => {
                    // Read fresh displayTime from state each time modal opens
                    const _freshState = await getChatState();
                    const _freshTid = getThreadId(_freshState.currentPersonaId, contactId, !!contact.isGroup);
                    const _threadForTail = _freshState.threads[_freshTid] || [];
                    const _idxForTail = _threadForTail.findIndex(x => x.id === msg.id);
                    const _tailCount = _idxForTail >= 0 ? Math.max(0, _threadForTail.length - _idxForTail - 1) : 0;
                    const _canTrimTail = _tailCount > 0;
                    editModalHandle = await navModalOpen({
                        title: "Edit Message",
                        size: "small",
                        content: [
                            ...(((await getImageRequests() || {})[_editTargetId]?.prompt) ? [
                                api.v1.ui.part.text({
                                    text: "This message has a photo",
                                    style: { fontSize: "0.72em", opacity: "0.55", margin: "0 0 4px", letterSpacing: "0.06em" }
                                }),
                                api.v1.ui.part.row({
                                    style: { gap: "6px", width: "100%", margin: "0 0 10px" },
                                    content: [
                                        api.v1.ui.part.button({
                                            text: "\u2699 Adjust Photo",
                                            style: { flex: "1", padding: "7px", fontSize: "0.82em", margin: "0" },
                                            callback: async () => {
                                                if (editModalHandle) editModalHandle.close();
                                                await openChatPhotoAdjustModal(_editTargetId, contactId, editedText, msg.senderId);
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "\u27f2 Reshoot",
                                            style: { flex: "1", padding: "7px", fontSize: "0.82em", margin: "0" },
                                            callback: async () => {
                                                if (editModalHandle) editModalHandle.close();
                                                await reshootChatPhoto(_editTargetId, contactId, editedText, msg.senderId);
                                            }
                                        })
                                    ]
                                })
                            ] : []),
                            api.v1.ui.part.row({
                                style: { position: "relative", alignItems: "stretch", gap: "0" },
                                content: [
                                    api.v1.ui.part.multilineTextInput({
                                        initialValue: editedText,
                                        onChange: (v) => { editedText = v; },
                                        style: { width: "100%", minHeight: "130px", margin: "0", resize: "none", wordBreak: "break-word", whiteSpace: "pre-wrap", overflowWrap: "break-word", paddingRight: "30px" }
                                    }),
                                    api.v1.ui.part.button({
                                        iconId: "smile",
                                        text: "",
                                        style: { width: "22px", minWidth: "22px", height: "22px", padding: "0", margin: "0", border: "none", background: "transparent", opacity: 0.5, position: "absolute", right: "4px", top: "6px", zIndex: "2" },
                                        callback: async () => {
                                            await openScrollrEmojiModal((token) => async () => {
                                                editedText = appendEmojiWithLeadingSpace(editedText, token);
                                                if (editModalHandle) editModalHandle.close();
                                                await openEditModal();
                                            });
                                        }
                                    })
                                ]
                            }),
                            (() => {
                                const _senderName = msg.senderId === state.currentPersonaId
                                    ? (state.contacts.find(cx => cx.lorebookId === state.currentPersonaId)?.displayName || "Player")
                                    : (state.contacts.find(cx => cx.lorebookId === msg.senderId)?.displayName || "Character");
                                const _ins = async (bracket: string) => {
                                    if (editModalHandle) editModalHandle.close();
                                    editedText = appendImagePromptBracket(editedText, bracket);
                                    await openEditModal();
                                };
                                return buildImagePromptToolbarRow({
                                    onAddBase: () => _ins("\u2997\u2998"),
                                    onAddChar: () => _ins("\u27ec\u27ed"),
                                    onAddName: () => _ins("\u27e8" + _senderName + "\u27e9")
                                });
                            })(),
                            api.v1.ui.part.row({
                                style: { gap: "8px", alignItems: "stretch", width: "100%", margin: "8px 0px 0px" },
                                content: [
                                    api.v1.ui.part.button({
                                        iconId: "delete",
                                        text: "Delete",
                                        style: { backgroundColor: "#3d1a1a", borderColor: "#7a2d2d", padding: "8px 10px", flexGrow: 1, minWidth: "0" },
                                        callback: async () => {
                                            const s = await getChatState();
                                            const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
                                            if (s.threads[tid]) {
                                                const thread = s.threads[tid];
                                                const isLast = thread[thread.length - 1]?.id === msg.id;
                                                s.threads[tid] = thread.filter(x => x.id !== msg.id);
                                                void emitInRoomRevert(contactId, [msg.id]);
                                                void broadcastThreadMessagesRemoved(contactId, tid, [msg.id], "delete");
                                                if (isLast) {
                                                    const newLast = s.threads[tid][s.threads[tid].length - 1];
                                                    await rollbackClockToMessage(newLast?.displayTime, s, thread[thread.length - 1].timestamp);
                                                }
                                                await saveChatState(s);
                                                void noteChannelChange(contactId, tid);
                                                await pruneStaleMessengerImageRequests(s);
                                            }
                                            if (editModalHandle) editModalHandle.close();
                                            await renderChatWindow(contactId, false);
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        iconId: "rewind",
                                        text: "Rewind",
                                        style: { backgroundColor: "#3d1a1a", borderColor: "#7a2d2d", padding: "8px 10px", flexGrow: 1, minWidth: "0" },
                                        callback: async () => {
                                            if (!_canTrimTail) {
                                                api.v1.ui.toast("No messages below this one.", { type: "info" });
                                                return;
                                            }
                                            let _confirmHandle: any = null;
                                            _confirmHandle = await navModalOpen({
                                                title: "Clear Chat Log",
                                                size: "small",
                                                content: [
                                                    api.v1.ui.part.text({ text: `Are you sure you want to rewind to this point?\nYou will keep this message and chat log above but all the messages below will be removed.\nThis will permanently wipe ${_tailCount} messages.`, style: { whiteSpace: "pre-wrap", margin: "0" } }),
                                                    api.v1.ui.part.row({
                                                        style: { justifyContent: "center", gap: "8px", marginTop: "8px" },
                                                        content: [
                                                            api.v1.ui.part.button({
                                                                text: "Rewind",
                                                                style: { backgroundColor: "#5a0f0f", borderColor: "#aa2323" },
                                                                callback: async () => {
                                                                    const s = await getChatState();
                                                                    const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
                                                                    const thread = s.threads[tid];
                                                                    if (thread) {
                                                                        const idx = thread.findIndex(x => x.id === msg.id);
                                                                        if (idx !== -1) {
                                                                            const _rewoundIds = thread.slice(idx + 1).map(x => x.id);
                                                                            void emitInRoomRevert(contactId, _rewoundIds);
                                                                            void broadcastThreadMessagesRemoved(contactId, tid, _rewoundIds, "rewind");
                                                                            s.threads[tid] = thread.slice(0, idx + 1);
                                                                            const newLast = s.threads[tid][s.threads[tid].length - 1];
                                                                            await rollbackClockToMessage(newLast?.displayTime, s, thread[thread.length - 1].timestamp);
                                                                            await saveChatState(s);
                                                                            void noteChannelChange(contactId, tid);   // 9.1.12: a call can be open again
                                                                            await pruneStaleMessengerImageRequests(s);
                                                                        }
                                                                    }
                                                                    if (_confirmHandle) _confirmHandle.close();
                                                                    if (editModalHandle) editModalHandle.close();
                                                                    await renderChatWindow(contactId, false);
                                                                }
                                                            }),
                                                            api.v1.ui.part.button({ text: "Nevermind", callback: () => { if (_confirmHandle) _confirmHandle.close(); } })
                                                        ]
                                                    })
                                                ]
                                            });
                                        }
                                    }),
                                    api.v1.ui.part.button({ text: "❌ Cancel", style: { padding: "8px 10px", flexGrow: 1, minWidth: "0" }, callback: () => { if (editModalHandle) editModalHandle.close(); } }),
                                    api.v1.ui.part.button({
                                        text: "✔️ Apply",
                                        style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d", padding: "8px 10px", flexGrow: 1, minWidth: "0" },
                                        callback: async () => {
                                            const _metaStrip = extractAndStripImportMetaLines(editedText);
                                            editedText = _metaStrip.text;
                                            // 9.1.11: an empty bubble had only a time on it.
                                            if (!editedText.trim()) { api.v1.ui.toast("The message is empty. Use Delete to remove it.", { type: "warning" }); return; }
                                            if (messageTextHasImagePrompt(editedText)) {
                                                stashPendingImportMetaFromStrip(_editTargetId, _metaStrip);
                                            }
                                            const s = await getChatState();
                                            const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
                                            const thread = s.threads[tid];
                                            if (thread) {
                                                const m = thread.find(x => x.id === msg.id);
                                                if (m) {
                                                    if (_activeAttempt && m.attempts) {
                                                        const _a = m.attempts.find(a => a.id === _editTargetId);
                                                        if (_a) _a.text = editedText.trim();
                                                    } else {
                                                        m.text = editedText.trim();
                                                        void emitInRoomEdit(contactId, m.id, m.text);
                                                    }
                                                    await saveChatState(s);
                                                    await pruneStaleMessengerImageRequests(s);
                                                }
                                            }
                                            if (messageTextHasImagePrompt(editedText)) {
                                                const _editPromptBlock = extractFullPromptBlock(editedText);
                                                if (_editPromptBlock?.full) {
                                                    const _senderForEdit = s.contacts.find(c => c.lorebookId === msg.senderId) || null;
                                                    const _editAspect = getImageRequestDimensions((await getImageRequests() || {})[_editTargetId] || {}, lastUsedAspect).aspect;
                                                    await upsertImgRequest(_editTargetId, _editPromptBlock.full, _editAspect, false, false, _senderForEdit, { chatContactId: contactId });
                                                }
                                            }
                                            if (editModalHandle) editModalHandle.close();
                                            await renderChatWindow(contactId, false);
                                        }
                                    })
                                ]
                            })
                        ]
                    });
                    }; // end openEditModal
                    await openEditModal();
                }
            });
        }
        const _parseTimeValue = (t: string | undefined): { h: number, m: number } | null => {
            if (!t) return null;
            const match = t.match(/^(\d{1,2}):(\d{2})$/);
            return match ? { h: parseInt(match[1]), m: parseInt(match[2]) } : null;
        };
        const _fmtTimeValue = (h: number, m: number): string => `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
        const _pickClockStep = (): number => {
            const _pool = Array.isArray(CLOCK_ADVANCE_POOL) && CLOCK_ADVANCE_POOL.length > 0 ? CLOCK_ADVANCE_POOL : [1, 2, 3];
            const _raw = _pool[api.v1.random.int(0, _pool.length - 1)];
            return Math.max(0, Math.trunc(Number(_raw) || 0));
        };
        const _openManageTimeModal = async (_seedTime?: string) => {
            const _initialState = await getChatState();
            const _initialTid = getThreadId(_initialState.currentPersonaId, contactId, !!contact.isGroup);
            const _initialThread = _initialState.threads[_initialTid] || [];
            const _initialMsg = _initialThread.find(x => x.id === msg.id);
            let _draftTime = _seedTime || _initialMsg?.displayTime || msg.displayTime || (_initialState.virtualClock.enabled ? formatClockTime(_initialState.virtualClock) : "12:00");
            if (!_parseTimeValue(_draftTime)) _draftTime = "12:00";
            let _manageHandle: any = null;

            const _adjustDraft = async (deltaMins: number) => {
                const _parsed = _parseTimeValue(_draftTime);
                if (!_parsed) return;
                let _total = _parsed.h * 60 + _parsed.m + deltaMins;
                _total = ((_total % 1440) + 1440) % 1440;
                _draftTime = _fmtTimeValue(Math.floor(_total / 60), _total % 60);
                if (_manageHandle) _manageHandle.close();
                await _openManageTimeModal(_draftTime);
            };
            const _timeBtn = (label: string, delta: number) => buildTimeNudgeButton(label, delta, _adjustDraft);
            const _modeBtn = (iconId: IconId, label: string, callback: () => Promise<void>) => api.v1.ui.part.row({
                style: { alignItems: "center", justifyContent: "flex-start", gap: "8px", margin: "0", width: "100%" },
                content: [
                    api.v1.ui.part.button({ iconId, text: "", style: { width: "24px", minWidth: "24px", height: "24px", padding: "0", margin: "0", display: "flex", alignItems: "center", justifyContent: "center" }, callback }),
                    api.v1.ui.part.text({ text: label, style: { fontSize: "0.92em", lineHeight: "1.2", margin: "0", textAlign: "left" } })
                ]
            });

            const _isWithinOneHour = (a: string | undefined, b: string | undefined): boolean => {
                const pa = _parseTimeValue(a);
                const pb = _parseTimeValue(b);
                if (!pa || !pb) return false;
                const am = pa.h * 60 + pa.m;
                const bm = pb.h * 60 + pb.m;
                const diff = Math.abs(am - bm);
                const cycDiff = Math.min(diff, 1440 - diff);
                return cycDiff <= 60;
            };

            const _saveAndClose = async (mutate: (s: ChatStorage, thread: ChatMessage[], idx: number) => void) => {
                const s = await getChatState();
                const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
                const thread = s.threads[tid] || [];
                const idx = thread.findIndex(x => x.id === msg.id);
                if (idx === -1) {
                    if (_manageHandle) _manageHandle.close();
                    return;
                }
                mutate(s, thread, idx);
                await saveChatState(s);
                if (_manageHandle) _manageHandle.close();
                await renderChatWindow(contactId, false);
            };

            const _applyAndClose = async () => {
                const _parsed = _parseTimeValue(_draftTime);
                if (!_parsed) {
                    api.v1.ui.toast("Invalid time format.", { type: "warning" });
                    return;
                }
                await _saveAndClose((_s, thread, idx) => {
                    thread[idx].displayTime = _draftTime;
                });
            };

            _manageHandle = await navModalOpen({
                title: "Manage Time",
                size: "small",
                content: [
                    api.v1.ui.part.row({
                        style: { gap: "2px", marginBottom: "8px", marginTop: "8px", alignItems: "center", justifyContent: "center" },
                        content: [
                            _timeBtn("-6hr", -360), _timeBtn("-1hr", -60), _timeBtn("-20m", -20), _timeBtn("-5m", -5), _timeBtn("-1m", -1),
                            api.v1.ui.part.button({ text: `${_draftTime}`, style: { fontSize: "1em", opacity: "0.9", textAlign: "center", justifyContent: "center", flexGrow: 1, margin: "0", lineHeight: "0", whiteSpace: "pre-wrap", padding: "0", minWidth: "0", border: "none", background: "transparent" }, callback: async () => {} }),
                            _timeBtn("+1m", 1), _timeBtn("+5m", 5), _timeBtn("+20m", 20), _timeBtn("+1hr", 60), _timeBtn("+6hr", 360)
                        ]
                    }),
                    api.v1.ui.part.column({
                        style: { gap: "4px", padding: "0", margin: "8px 0 0" },
                        content: [
                            api.v1.ui.part.button({
                                iconId: "check-circle",
                                text: `Set phone clock to ${_draftTime}`,
                                style: { justifyContent: "flex-start", textAlign: "left", width: "100%", margin: "0", opacity: "0.95", padding: "2px 4px", gap: "12px" },
                                callback: async () => {
                                    const _parsed = _parseTimeValue(_draftTime);
                                    if (!_parsed) {
                                        api.v1.ui.toast("Invalid time format.", { type: "warning" });
                                        return;
                                    }
                                    const _mcStateBefore = await getChatState();
                                    const _mcPrefs = await getPrefs();
                                    const _mcPrevTs = computeWorldTimestampMinutes(_mcStateBefore.virtualClock, _mcPrefs);
                                    let _mcDays = 0;
                                    await _saveAndClose((s, thread, idx) => {
                                        thread[idx].displayTime = _draftTime;
                                        // 9.1.5: evening to morning counts as the next day.
                                        _mcDays = setVirtualClockTime(s.virtualClock, _parsed.h, _parsed.m);
                                    });
                                    await shiftTrackedDateForClock(_mcDays);
                                    const _mcPrefsAfter = _mcDays ? await getPrefs() : _mcPrefs;
                                    const _mcNextClock = (await getChatState()).virtualClock;
                                    const _mcCurrTs = computeWorldTimestampMinutes(_mcNextClock, _mcPrefsAfter);
                                    await emitClockTick(_mcPrevTs, _mcCurrTs, "manual_advance", _mcNextClock, _mcPrefsAfter);
                                }
                            }),
                            _modeBtn("disc", `Set all messages above to ${_draftTime}`, async () => {
                                await _saveAndClose((_s, thread, idx) => {
                                    const _originalTimes = thread.map(m => m.displayTime);
                                    thread[idx].displayTime = _draftTime;
                                    let _prev = idx;
                                    for (let i = idx - 1; i >= 0; i--) {
                                        if (!_isWithinOneHour(_originalTimes[_prev], _originalTimes[i])) break;
                                        thread[i].displayTime = _draftTime;
                                        _prev = i;
                                    }
                                });
                            }),
                            _modeBtn("arrow-up-circle", "Simulate all messages above", async () => {
                                const _parsed = _parseTimeValue(_draftTime);
                                if (!_parsed) {
                                    api.v1.ui.toast("Invalid time format.", { type: "warning" });
                                    return;
                                }
                                await _saveAndClose((s, thread, idx) => {
                                    thread[idx].displayTime = _draftTime;
                                    let t = _parsed.h * 60 + _parsed.m;
                                    for (let i = idx - 1; i >= 0; i--) {
                                        if (thread[i].senderId !== s.currentPersonaId) {
                                            t = ((t - _pickClockStep()) % 1440 + 1440) % 1440;
                                        }
                                        thread[i].displayTime = _fmtTimeValue(Math.floor(t / 60), t % 60);
                                    }
                                });
                            }),
                            _modeBtn("arrow-down-circle", "Simulate all messages below", async () => {
                                const _parsed = _parseTimeValue(_draftTime);
                                if (!_parsed) {
                                    api.v1.ui.toast("Invalid time format.", { type: "warning" });
                                    return;
                                }
                                await _saveAndClose((s, thread, idx) => {
                                    thread[idx].displayTime = _draftTime;
                                    let t = _parsed.h * 60 + _parsed.m;
                                    for (let i = idx + 1; i < thread.length; i++) {
                                        if (thread[i].senderId !== s.currentPersonaId) {
                                            t = (t + _pickClockStep()) % 1440;
                                        }
                                        thread[i].displayTime = _fmtTimeValue(Math.floor(t / 60), t % 60);
                                    }
                                });
                            }),
                            _modeBtn("stop-circle", `Set all messages below to ${_draftTime}`, async () => {
                                await _saveAndClose((_s, thread, idx) => {
                                    thread[idx].displayTime = _draftTime;
                                    for (let i = idx + 1; i < thread.length; i++) thread[i].displayTime = _draftTime;
                                });
                            })
                        ]
                    }),
                    api.v1.ui.part.row({
                        style: { justifyContent: "flex-end", gap: "8px", marginTop: "8px" },
                        content: [
                            api.v1.ui.part.button({ text: "❌ Cancel", callback: () => { if (_manageHandle) _manageHandle.close(); } }),
                            api.v1.ui.part.button({ text: "✔️ Apply", style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" }, callback: async () => { await _applyAndClose(); } })
                        ]
                    })
                ]
            });
        };
        // ── Alt-generation bar + timestamp row ────────────────────────────────
        // This renders for ALL non-me messages (regardless of allowContactMessageEdit)
        let _compactSwipeBar: UIPart[] | null = null;
        if (!isMe && _enableSwipe) {
            const _attempts   = msg.attempts || [];
            const _current    = msg.current ?? 0;
            const _isAltGen   = _altGenMsgId === msg.id;
                // Total count: original + attempts
                const _totalCount = 1 + _attempts.length;
                // Display index: 1-based (1=original, 2=attempts[0], ...)
                const _displayIdx = _current + 1;
                // Determine active text
                const _activeText = _current > 0 && _attempts[_current - 1]
                    ? _attempts[_current - 1].text
                    : msg.text;
                const _hasEmpty   = _current > 0 && _attempts[_current - 1] && !_attempts[_current - 1].text;
                const _isGenerating = _isGeneratingMsg;

                // If active attempt is generating: clear bubble and show typing indicator inside it
                // Keep fully-rendered image/text bubble visible while alt generation is in progress.
                // Only fall back to typing placeholder when there is no recognizable media payload.
                const _preserveImageBubble = _isGenerating && !!imageMatch;
                if (_isGenerating && !_preserveImageBubble) {
                    msgContent.length = 0;
                    msgContent.push(api.v1.ui.part.text({
                        text: "typing...",
                        style: { color: "#888", fontSize: "0.9em", fontStyle: "italic", padding: "4px 0" }
                    }));
                }
                // Active attempt text is handled by the image-prompt detection pipeline above
                // (getActiveMsgText feeds _msgText, so ⦗...⦘ in attempts render as cards normally)

                const _btnBase = { border: "none", background: "transparent", padding: "0", height: "16px", minWidth: "16px", fontSize: "12px", display: "flex", alignItems: "center", justifyContent: "center", opacity: "0.25" };
                const _btn2Disabled = _isAltGen;
                const _btn4Disabled = _isAltGen || _hasEmpty;

                // Build alt bar — always in timestamp row on the left
                const _altBar: UIPart[] = [];

                if (_attempts.length === 0 && !_isAltGen) {
                    // New message: only [+] button (plus-circle, dimmer)
                    _altBar.push(api.v1.ui.part.button({
                        iconId: "plus-circle", text: "",
                        style: { ..._btnBase, opacity: "0.10" },
                        callback: async () => { await generateAltReply(contactId, msg.id); }
                    }));
                } else {
                    // Has attempts (or generating): show full bar
                    // [1] ← prev (always shown; disabled at current=0)
                    _altBar.push(api.v1.ui.part.button({
                        iconId: "chevron-left", text: "",
                        style: { ..._btnBase, opacity: _current === 0 ? "0.1" : "0.25" },
                        callback: async () => {
                            if (_current === 0) return;
                            const s = await getChatState();
                            const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
                            const m = (s.threads[tid] || []).find(x => x.id === msg.id);
                            if (m && m.current !== undefined && m.current > 0) { m.current--; await saveChatState(s); await renderChatWindow(contactId, false); }
                        }
                    }));
                    // Label: displayIdx / totalCount
                    _altBar.push(api.v1.ui.part.text({
                        text: `${_displayIdx}/${_totalCount}`,
                        style: { fontSize: "10px", opacity: "0.4", margin: "0 1px", minWidth: "10px", textAlign: "center" }
                    }));
                    // [2] → (chevron-right always — navigate or gen)
                    _altBar.push(api.v1.ui.part.button({
                        iconId: "chevron-right", text: "",
                        style: { ..._btnBase, opacity: _btn2Disabled ? "0.1" : "0.25" },
                        callback: async () => {
                            if (_btn2Disabled) return;
                            const s = await getChatState();
                            const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
                            const m = (s.threads[tid] || []).find(x => x.id === msg.id);
                            if (!m) return;
                            if (!m.attempts) m.attempts = [];
                            if ((m.current ?? 0) < m.attempts.length) {
                                m.current = (m.current ?? 0) + 1;
                                await saveChatState(s);
                                await renderChatWindow(contactId, false);
                            } else {
                                await saveChatState(s);
                                await generateAltReply(contactId, msg.id);
                            }
                        }
                    }));
                    // [3] ✕ — at current=0: promote attempts[0] to original and drop it from attempts
                    //         at current>0: delete that attempt entry
                    _altBar.push(api.v1.ui.part.button({
                        iconId: "x", text: "",
                        style: { ..._btnBase },
                        callback: async () => {
                            const s = await getChatState();
                            const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
                            const m = (s.threads[tid] || []).find(x => x.id === msg.id);
                            if (!m || !m.attempts || m.attempts.length === 0) return;
                            if ((m.current ?? 0) === 0) {
                                // Promote attempts[0] into the canonical slot, then remove it
                                const promoted = m.attempts[0];
                                const _droppedId = m.id;
                                m.text = promoted.text;
                                m.id   = promoted.id;
                                m.attempts.splice(0, 1);
                                if (m.attempts.length === 0) { delete m.attempts; delete m.current; }
                                else { m.current = 0; }
                                void broadcastThreadMessagesRemoved(contactId, tid, [_droppedId], "swipe");
                            } else {
                                m.attempts.splice((m.current ?? 1) - 1, 1);
                                if (m.attempts.length === 0) { delete m.attempts; delete m.current; }
                                else { m.current = Math.max(0, (m.current ?? 1) - 1); }
                            }
                            await saveChatState(s);
                            await pruneStaleMessengerImageRequests(s);
                            await renderChatWindow(contactId, false);
                        }
                    }));
                    // [4] ✓ commit (always shown; disabled during gen or empty)
                    _altBar.push(api.v1.ui.part.button({
                        iconId: "check", text: "",
                        style: { ..._btnBase, opacity: _btn4Disabled ? "0.1" : "0.25" },
                        callback: async () => {
                            if (_btn4Disabled) return;
                            const s = await getChatState();
                            const tid = getThreadId(s.currentPersonaId, contactId, !!contact.isGroup);
                            const m = (s.threads[tid] || []).find(x => x.id === msg.id);
                            if (!m) return;
                            if ((m.current ?? 0) > 0 && m.attempts && m.attempts[(m.current ?? 1) - 1]) {
                                const chosen = m.attempts[(m.current ?? 1) - 1];
                                const _replacedId = m.id;
                                m.text = chosen.text;
                                m.id = chosen.id;
                                void broadcastThreadMessagesRemoved(contactId, tid, [_replacedId], "swipe");
                            }
                            delete m.attempts; delete m.current;
                            await saveChatState(s);
                            await pruneStaleMessengerImageRequests(s);
                            await renderChatWindow(contactId, false);
                        }
                    }));
                }

                if (_compactMode) {
                    _compactSwipeBar = _altBar;
                } else {
                    // Merge alt bar into the timestamp row (left side) instead of separate row
                    const _timeText2 = _timeLabel
                        ? api.v1.ui.part.button({
                            text: _timeLabel,
                            style: {
                                fontSize: "0.7em",
                                opacity: 0.5,
                                textAlign: "right",
                                marginTop: "0",
                                marginBottom: "0",
                                padding: "0",
                                border: "none",
                                background: "transparent",
                                cursor: "pointer"
                            },
                            callback: async () => { await _openManageTimeModal(); }
                        })
                        : null;
                    const _tsMarginTop2 = imageMatch ? "-6px" : "-8px";
                    // When there are no attempts (only plus-circle), use a slightly smaller negative
                    // margin so the button doesn't clip too far into the bubble padding.
                    const _leftMargin = _attempts.length === 0 ? "-8px" : "-12px";
                    const _leftContent: UIPart[] = [..._altBar];
                    const _rightContent: UIPart[] = [
                        ...(_snapBtn ? [_snapBtn] : []),
                        ...(_editPenBtn ? [_editPenBtn] : []),
                        ...(_timeText2 ? [_timeText2] : [])
                    ];
                    msgContent.push(api.v1.ui.part.row({
                        style: { justifyContent: "space-between", alignItems: "center", gap: "2px", marginTop: _tsMarginTop2, marginBottom: "-6px", height: "24px" },
                        content: [
                            api.v1.ui.part.row({ style: { alignItems: "center", gap: "0", flexShrink: 0, marginLeft: _leftMargin }, content: _leftContent }),
                            api.v1.ui.part.row({ style: { alignItems: "center", gap: "2px", flexShrink: 0 }, content: _rightContent })
                        ]
                    }));
                }
        } else {
            // No swipe bar — normal timestamp row (isMe, or swipe disabled)
            if (!_compactMode) {
                const _timeTextN = _timeLabel
                    ? api.v1.ui.part.button({
                        text: _timeLabel,
                        style: {
                            fontSize: "0.7em",
                            opacity: 0.5,
                            textAlign: "right",
                            marginTop: "0",
                            marginBottom: "0",
                            padding: "0",
                            border: "none",
                            background: "transparent",
                            cursor: "pointer"
                        },
                        callback: async () => { await _openManageTimeModal(); }
                    })
                    : null;
                const _tsMarginTopN = imageMatch ? "-6px" : "-8px";
                if (_editPenBtn || _timeTextN || _snapBtn) {
                    const _rowContent: UIPart[] = [
                        ...(_snapBtn ? [_snapBtn] : []),
                        ...(_editPenBtn ? [_editPenBtn] : []),
                        ...(_timeTextN ? [_timeTextN] : [])
                    ];
                    msgContent.push(api.v1.ui.part.row({
                        style: { justifyContent: "flex-end", alignItems: "center", gap: "2px", marginTop: _tsMarginTopN, marginBottom: "-6px", height: "24px" },
                        content: _rowContent
                    }));
                }
            }
        }

        const _hasEditPenVisible = !!_editPenBtn;
        // 8.90.0: in compact view a photo's top corners hold its own buttons,
        // so the sender's picture and the pen move to the bottom corners.
        if (_compactMode && imageMatch && _compactSenderRow && (_compactSenderRow as any).style) {
            (_compactSenderRow as any).style = { ...(_compactSenderRow as any).style, top: "auto", bottom: "4px" };
        }
        if (_compactMode && _editPenBtn) {
            const _compactEditStyle: Record<string, string | number> = {
                ...(_editPenBtn as any).style,
                position: "absolute",
                ...(imageMatch ? { top: "auto", bottom: "6px" } : { top: "7px" }),
                margin: "0",
                zIndex: "2",
                opacity: 0.28
            };
            _compactEditStyle.right = "4px";
            msgContent.push(api.v1.ui.part.button({
                iconId: "pen-tool",
                text: "",
                style: _compactEditStyle,
                callback: (_editPenBtn as any).callback
            }));
            _editPenBtn = null;
        }

        const _penPad = _hasEditPenVisible ? "20px" : "8px";
        const _bubblePadding = _compactMode
            ? (isMe
                ? `4px ${_penPad} 4px 8px`
                : (contact.isGroup ? `4px ${_penPad} 4px 28px` : `4px ${_penPad} 4px 8px`))
            : "4px 12px 4px 12px";
        const _bubblePart = api.v1.ui.part.box({
            style: {
                alignSelf: isMe ? "flex-end" : "flex-start", backgroundColor: isMe ? "#007acc" : "#2d2d30",
            color: "#ffffff", padding: _bubblePadding, borderRadius: "15px", maxWidth: (_compactMode && !isMe) ? "100%" : "80%",
                borderBottomRightRadius: isMe ? "0px" : "15px", borderBottomLeftRadius: isMe ? "15px" : "0px",
                borderTopRightRadius: "15px", borderTopLeftRadius: "15px",
                border: "none",
                margin: _compactMode ? `0 6px ${COMPACT_CHAT_LAYOUT.bubbleMarginBottom} 6px` : "0 6px 8px 6px",
            boxShadow: msg.id === _hlId ? "0 0 0 2px #f5c542, 0 2px 8px rgba(0,0,0,0.4)" : "0 2px 8px rgba(0,0,0,0.4)",
            flexShrink: 0,
            flexGrow: 0,
            minWidth: "0",
                fontSize: _compactMode ? "0.9em" : "1em",
                lineHeight: _compactMode ? COMPACT_CHAT_LAYOUT.lineHeight : "1.5",
                position: _compactMode ? "relative" : "static"
            },
            id: "msg-" + msg.id,
            content: msgContent
        });

        if (_compactMode && !isMe && _enableSwipe && _compactSwipeBar && _compactSwipeBar.length > 0) {
            messageParts.push(api.v1.ui.part.box({
                style: {
                    display: "grid",
                    gridTemplateColumns: "1fr auto",
                    alignSelf: "flex-start",
                    width: "100%",
                    gap: "2px",
                    alignItems: "start",
                    background: "transparent",
                    border: "none",
                    margin: "0",
                    padding: "0"
                },
                content: [
                    _bubblePart,
                    api.v1.ui.part.row({
                        style: { alignItems: "center", gap: "0", flexShrink: 0, margin: "0", opacity: "0.9", alignSelf: "center" },
                        content: _compactSwipeBar
                    })
                ]
            }));
        } else {
            messageParts.push(_bubblePart);
        }
      } catch (_msgErr) {
        api.v1.error(`[Messenger] could not show message ${(_rawMsg as any)?.id}:`, _msgErr);
        messageParts.length = _partsBefore;
        const _badId = String((_rawMsg as any)?.id || "");
        messageParts.push(api.v1.ui.part.row({
            id: `msg-broken-${_badId}`,
            style: { alignSelf: "center", gap: "6px", alignItems: "center", margin: "4px 0", opacity: "0.75" },
            content: [
                api.v1.ui.part.text({ text: "\u26A0 This message could not be shown.", style: { fontSize: "0.78em", margin: "0" } }),
                api.v1.ui.part.button({
                    text: "Delete it", style: { fontSize: "0.72em", padding: "2px 8px", margin: "0" },
                    callback: async () => {
                        const st = await getChatState();
                        if (Array.isArray(st.threads[threadId])) {
                            const _gone = withoutCallPartner(st.threads[threadId].filter(m => m && m.id !== _badId), st.threads[threadId].find(m => m && m.id === _badId));
                            st.threads[threadId] = _gone.thread;
                            if (_badId) void broadcastThreadMessagesRemoved(contactId, threadId, _gone.ids, "delete");
                            await saveChatState(st);
                            void noteChannelChange(contactId, threadId);
                        }
                        await renderChatWindow(contactId, false);
                    }
                })
            ]
        }));
      }
    }

    const _msgEnd = messageParts.length;
    const _isEmptyThread = visibleLogs.length === 0 && !hasMoreHistory && !isTyping;
    if (_hiddenNewer > 0) {
        messageParts.push(api.v1.ui.part.row({
            id: "nai-older-page-nav",
            style: { gap: "6px", width: "100%", margin: "6px 0 10px" },
            content: [
                api.v1.ui.part.button({
                    text: `${_newTop ? "\u2B06" : "\u2B07"} Newer (${_hiddenNewer})`,
                    style: { flex: "1", opacity: 0.8, fontSize: "0.9em" },
                    callback: () => {
                        const ne = _end + uiLimit;
                        // 8.71.0: back at the end means normal Load Older again.
                        if (ne >= logs.length) { delete viewEnds[threadId]; _pagingThreads.delete(threadId); }
                        else viewEnds[threadId] = { anchorId: String((logs[ne - 1] as any)?.id || ""), latestId: _latestId };
                        renderChatWindow(contactId, false);
                    }
                }),
                api.v1.ui.part.button({
                    text: _newTop ? "\u23EB Latest" : "\u23EC Latest",
                    style: { flex: "1", opacity: 0.8, fontSize: "0.9em" },
                    callback: () => { delete viewEnds[threadId]; viewLimits[threadId] = uiLimit; _pagingThreads.delete(threadId); renderChatWindow(contactId, false); }
                })
            ]
        }));
    }

    if (isTyping) {
        const _typingCache = await getAppCache();
        const _typingAsPersona = _typingCache.chat_sim_typing_as_persona === contactId;
        messageParts.push(api.v1.ui.part.text({
            id: "chat-sim-typing-indicator",
            text: `...`,
            style: {
                fontSize: "1.2em",
                fontWeight: "bold",
                opacity: 0.7,
                flexShrink: 0,
                alignSelf: _typingAsPersona ? "flex-end" : "flex-start",
                marginLeft: _typingAsPersona ? "0" : "10px",
                marginRight: _typingAsPersona ? "10px" : "0"
            }
        }));
    }
    if (_newTop) {
        // The typing dots and the Newer row go first, then the messages from
        // newest to oldest, then Start, search and Load Older.
        const _head = messageParts.slice(0, _headerEnd);
        const _tail = messageParts.slice(_msgEnd).reverse();
        const _groups = _msgStarts.map((s, i) => messageParts.slice(s, i + 1 < _msgStarts.length ? _msgStarts[i + 1] : _msgEnd)).reverse();
        messageParts.length = 0;
        messageParts.push(..._tail);
        for (const g of _groups) messageParts.push(...g);
        messageParts.push(..._head);
    }

    // ── Header ──────────────────────────────────────────────────────────────
    // ── Top strip: delegated to buildPhoneStatusBar (showHome: true) ──────────
    // Chat-specific toggles (image/CoT/voice) are passed as extraLeft so they
    // appear between the clock and the auto-spacer, exactly as before.
    const headerPrefs = await getPrefs();
    const cotActive   = headerPrefs.enableCoT;
    const _forceImageAppCache = await getAppCache();
    const _forceImageActive = (_forceImageAppCache.chat_sim_force_image || {})[contactId] === true;
    const _imagesBlocked = await chatImagesBlocked();
    const _dirHdr = contactId ? await getDirectorData(contactId) : null;
    const _hexHdr = contactId ? await getHex(contactId) : null;
    const _directorActive = !!(_dirHdr && (_dirHdr.scenario || _dirHdr.secret.trim() || _dirHdr.whisper || (_dirHdr as any).pacing))
        || !!(_hexHdr && hexIsActive(_hexHdr));
    const _currentThought = ((await getChatState()).threadThoughts || {})[threadId]?.thought || null;
    const _headerThoughtHas = !!((_currentThought || "").trim());
    const _headerThoughtFrozen = !!((_forceImageAppCache.chat_sim_thought_frozen || {})[threadId]);
    const _headerThoughtFrozenActive = _headerThoughtFrozen && _headerThoughtHas;
    const _lastReadThought = (_forceImageAppCache.chat_sim_thoughts_read || {})[threadId] ?? null;
    const _thoughtBadge = cotActive && _currentThought !== null && _currentThought !== _lastReadThought;
    // 9.1.10: the 💭 on the avatar opens the last thought under the header, and
    // closes it again, without going through the chat menu.
    const _thoughtPeekOpen = !!(_forceImageAppCache.chat_sim_thought_peek || {})[threadId];
    const _thoughtPeekShown = cotActive || _headerThoughtHas;
    const _toggleThoughtPeek = async () => {
        const _pc = await getAppCache();
        if (!_pc.chat_sim_thought_peek) _pc.chat_sim_thought_peek = {};
        _pc.chat_sim_thought_peek[threadId] = !_thoughtPeekOpen;
        // Opening it counts as reading it, so the red dot on the menu button goes.
        if (!_thoughtPeekOpen) {
            if (!_pc.chat_sim_thoughts_read) _pc.chat_sim_thoughts_read = {};
            _pc.chat_sim_thoughts_read[threadId] = _currentThought;
        }
        await saveAppCache(_pc);
        await renderChatWindow(contactId, isTyping);
    };
    // 9.1.10: 🔮 on the avatar's top corner while they are hexed; opens the quick panel.
    let _hexBadge: HexState | null = null;
    try { if (contactId && !contact.isGroup) { const _hb = await getHex(contactId); if (hexIsActive(_hb)) _hexBadge = _hb; } } catch { }
    let _thoughtStrip: UIPart | null = null;
    if (_thoughtPeekOpen && _thoughtPeekShown) {
        const _tObj = ((await getChatState()).threadThoughts || {})[threadId];
        const _tLog = (state.threads[threadId] || []).filter(m => m && m.senderId !== SYSTEM_ID);
        const _tLast = _tLog[_tLog.length - 1];
        const _tStale = !!_tObj && !!_tLast && ((_tObj.msgId && _tObj.msgId !== _tLast.id) || _tLast.senderId === state.currentPersonaId);
        const _tText = (_currentThought || "").trim();
        _thoughtStrip = api.v1.ui.part.row({
            style: { gap: "8px", alignItems: "flex-start", margin: "6px 10px 0", padding: "6px 10px", borderRadius: "14px",
                background: "rgba(56,189,248,0.08)", border: "1px solid rgba(56,189,248,0.25)" },
            content: [
                api.v1.ui.part.text({ text: "\u{1F4AD}", style: { fontSize: "1.1em", lineHeight: "1.3", flexShrink: "0" } }),
                api.v1.ui.part.text({
                    text: _tText
                        ? (contact.isGroup && _tObj?.sender ? `${_tObj.sender}: ` : "") + _tText[0].toUpperCase() + _tText.slice(1) + (_tStale ? "\n(from before your last message)" : "")
                        : (cotActive ? "No thought yet. They think before their next reply." : "Thoughts are off. Turn them on with \u26a1."),
                    style: { flex: "1", minWidth: "0", whiteSpace: "pre-wrap", fontSize: "0.84em", fontStyle: "italic", lineHeight: "1.4", opacity: _tStale || !_tText ? "0.6" : "0.9", margin: "0" }
                }),
                ...(!contact.isGroup && _tText ? [api.v1.ui.part.button({
                    iconId: _headerThoughtFrozen ? "lock" : "unlock", text: "",
                    style: { width: "22px", minWidth: "22px", height: "22px", padding: "0", border: "none", background: "transparent", opacity: "0.7", color: _headerThoughtFrozen ? "#38bdf8" : "inherit" },
                    callback: async () => {
                        const _fc = await getAppCache();
                        if (!_fc.chat_sim_thought_frozen) _fc.chat_sim_thought_frozen = {};
                        _fc.chat_sim_thought_frozen[threadId] = !_headerThoughtFrozen;
                        await saveAppCache(_fc);
                        api.v1.ui.toast(_headerThoughtFrozen ? "Thought unlocked: they think afresh each reply." : "Thought locked: they keep this thought until you unlock it.", { type: "info" });
                        await renderChatWindow(contactId, isTyping);
                    }
                })] : []),
                api.v1.ui.part.button({
                    iconId: "x", text: "",
                    style: { width: "22px", minWidth: "22px", height: "22px", padding: "0", border: "none", background: "transparent", opacity: "0.6" },
                    callback: _toggleThoughtPeek
                })
            ]
        });
    }
    const _stripFreshContact = state.contacts.find(c => c.lorebookId === contactId) || contact;
    const _banWords = (_stripFreshContact.banWords || "").trim();
    const _banTags = (_stripFreshContact.banTags || "").trim();
    const _forceTags = (_stripFreshContact.forceTags || "").trim();
    const _hasFilters = !!(_banWords || _banTags || _forceTags);
    const _scrollrVisibleInContext = headerPrefs.scrollrVisibility !== false;
    const _compactHeaderOn = headerPrefs.compactMode === true;
    const _swipeHeaderOn = (headerPrefs as any).enableSwipe !== false;
    const _stripVoiceOn = contact.isGroup ? !!_groupVoiceOverrides[contactId] : !!_stripFreshContact.enableVoice;
    const _stripIconBtn = { padding: "0", border: "none", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: "0", marginTop: "0", marginBottom: "0", width: "16px", minWidth: "16px", height: "16px", margin: "0", borderRadius: "4px" };

    const openChatFiltersModal = async () => {
        let modalHandle: any = null;
        let nextBanWords  = (_stripFreshContact.banWords  || "").trim();
        let nextBanTags   = (_stripFreshContact.banTags   || "").trim();
        let nextForceTags = (_stripFreshContact.forceTags || "").trim();

        // Shared styles
        const _fieldRow = (
            icon: IconId,
            borderColor: string,
            value: string,
            placeholder: string,
            onChangeVal: (v: string) => void,
            onClear: () => Promise<void>
        ): UIPart =>
            api.v1.ui.part.row({
                style: { alignItems: "stretch", gap: "4px", marginTop: "0", marginBottom: "0" },
                content: [
                    api.v1.ui.part.button({
                        iconId: icon, text: "",
                        style: {
                            width: "24px", minWidth: "24px", height: "auto", padding: "0",
                            border: "none", background: "transparent",
                            color: borderColor, opacity: 1, flexShrink: "0",
                            alignSelf: "center"
                        },
                        callback: async () => {}
                    }),
                    api.v1.ui.part.row({
                        style: { position: "relative", flexGrow: "1", alignItems: "center", gap: "0" },
                        content: [
                            api.v1.ui.part.textInput({
                                initialValue: value,
                                placeholder,
                                onChange: onChangeVal,
                                style: {
                                    width: "100%", marginTop: "0", marginBottom: "0",
                                    paddingRight: "24px", fontFamily: "monospace",
                                    border: `1px solid ${borderColor}`,
                                    outline: `1px solid ${borderColor}44`,
                                    borderRadius: "4px"
                                }
                            }),
                            api.v1.ui.part.button({
                                iconId: "x", text: "",
                                style: {
                                    border: "none", background: "transparent", opacity: 0.45,
                                    width: "24px", minWidth: "24px", height: "100%",
                                    padding: "0", position: "absolute", right: "0",
                                    flexShrink: "0", zIndex: "2",
                                    display: "flex", alignItems: "center", justifyContent: "center"
                                },
                                callback: onClear
                            })
                        ]
                    })
                ]
            });

        const _sectionLabel = (text: string): UIPart =>
            api.v1.ui.part.text({ text, style: { fontSize: "0.78em", fontWeight: "600", opacity: 0.65, marginBottom: "4px", marginTop: "0" } });

        const renderModal = async () => {
            modalHandle = await navModalOpen({
                title: "Filter Settings",
                size: "small",
                content: [
                    // ── Container 1: words ────────────────────────────────────
                    api.v1.ui.part.box({
                        style: { padding: "6px 8px", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.08)", marginBottom: "8px" },
                        content: [
                            _sectionLabel("Exclude words in messages"),
                            _fieldRow(
                                "minus-square",
                                "#c0392b",
                                nextBanWords,
                                "word1, word2, ...",
                                (v) => { nextBanWords = v; },
                                async () => { nextBanWords = ""; if (modalHandle) await modalHandle.close(); await renderModal(); }
                            )
                        ]
                    }),
                    // ── Container 2: image tags ───────────────────────────────
                    api.v1.ui.part.box({
                        style: { padding: "6px 8px", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.08)", marginBottom: "8px" },
                        content: [
                            _sectionLabel("Remove/Insert tags in image prompts"),
                            // Force-add tags (green, plus-square)
                            _fieldRow(
                                "plus-square",
                                "#27ae60",
                                nextForceTags,
                                "tag1, tag2, ...",
                                (v) => { nextForceTags = v; },
                                async () => { nextForceTags = ""; if (modalHandle) await modalHandle.close(); await renderModal(); }
                            ),
                            api.v1.ui.part.box({ style: { height: "10px", margin: "0", border: "none" }, content: [] }),
                            // Ban tags (red, minus-square)
                            _fieldRow(
                                "minus-square",
                                "#c0392b",
                                nextBanTags,
                                "tag1, tag2, ...",
                                (v) => { nextBanTags = v; },
                                async () => { nextBanTags = ""; if (modalHandle) await modalHandle.close(); await renderModal(); }
                            )
                        ]
                    }),
                    api.v1.ui.part.button({
                        text: "✔️ Apply",
                        style: { width: "100%", backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                        callback: async () => {
                            const s = await getChatState();
                            const c = s.contacts.find(x => x.lorebookId === contactId);
                            if (c) {
                                c.banWords  = (nextBanWords  || "").trim();
                                c.banTags   = (nextBanTags   || "").trim();
                                c.forceTags = (nextForceTags || "").trim();
                                await saveChatState(s);
                            }
                            if (modalHandle) await modalHandle.close();
                            await renderChatWindow(contactId, isTyping);
                        }
                    })
                ]
            });
        };

        await renderModal();
    };
    // buildPhoneStatusBar now returns a single-element array (separator removed).
    const _chatWeatherIconId = await getTempestShortcutIconId();
    const _extBtnMembers = contact.isGroup ? (contact.memberIds || []) : [contactId];
    const _extChatButtons = await buildExternalChatStatusButtons(contactId, threadId, !!contact.isGroup, _extBtnMembers, state.currentPersonaId, _stripIconBtn);
    const [topStrip] = await buildPhoneStatusBar({
        showClock:     true,
        showHome:      true,
        clockCallback: () => openClockModal(() => renderChatWindow(contactId, isTyping), contactId),
        onRefresh:     () => renderChatWindow(contactId, false),
        // Chat-specific left extras: back to contacts, help, toggles, inbox bell
        extraLeft: [
            api.v1.ui.part.button({
                iconId: "chevron-left",
                text: "",
                style: { ..._stripIconBtn, opacity: "1" },
                callback: () => renderChatWindow(null, false)
            }),
            api.v1.ui.part.button({
                iconId: "help-circle",
                text: "",
                style: { ..._stripIconBtn, opacity: "1" },
                callback: async () => { await openHelpModal(); }
            }),
            api.v1.ui.part.button({
                iconId: _chatWeatherIconId,
                text: "",
                style: { ..._stripIconBtn, opacity: "1" },
                callback: async () => { await renderPhoneWeather(); }
            }),
            api.v1.ui.part.button({
                iconId: _hasFilters ? "lock" : "unlock",
                text: "",
                style: { ..._stripIconBtn, opacity: "1" },
                callback: async () => { await openChatFiltersModal(); }
            }),
            // 9.0: Scrollr in context moved to Settings \u203a Chats.
            api.v1.ui.part.button({
                iconId: "film",
                text: "",
                style: { ..._stripIconBtn, opacity: _directorActive ? "1" : "0.6" },
                callback: async () => { if (contactId) await openDirectorHome(contactId); }
            }),
            // 9.0: images on/off is in Settings \u203a Chats; "a photo with the next
            // reply" is in the Director.
            api.v1.ui.part.button({
                iconId: cotActive ? "zap" : "zap-off",
                text: "",
                style: { ..._stripIconBtn },
                callback: async () => {
                    const p = await getPrefs();
                    await savePrefs({ ...p, enableCoT: !p.enableCoT });
                    await renderChatWindow(contactId, isTyping);
                }
            }),
            ..._extChatButtons,
            // 9.0: compact view and swipe controls are in Settings \u203a Chats.
            // Scrollr inbox bell: dismissable notification when a DM arrived
            ...(() => {
                const _notif = _scrollrInboxNotifications.find(n => n.contactId === contactId);
                if (!_notif) return [];
                return [api.v1.ui.part.button({
                    iconId: "bell",
                    text: `— ${_notif.snippet}`,
                    style: {
                        padding: "0 4px", border: "none", background: "transparent",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: "0", marginTop: "0", marginBottom: "0",
                        height: "16px", fontSize: "11px", color: "#f5af19",
                        maxWidth: "120px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap"
                    },
                    callback: () => {
                        const _idx = _scrollrInboxNotifications.findIndex(n => n.contactId === contactId);
                        if (_idx >= 0) _scrollrInboxNotifications.splice(_idx, 1);
                        renderChatWindow(contactId, false);
                    }
                })];
            })()
        ],
        // Chat-specific right extra: voice toggle (leftmost before Home)
        extraRight: [
            api.v1.ui.part.button({
                iconId: _stripVoiceOn ? "volume-2" : "volume-x",
                text: "",
                style: { ..._stripIconBtn },
                callback: async () => {
                    const s = await getChatState();
                    const c = s.contacts.find(x => x.lorebookId === contactId);
                    if (contact.isGroup) {
                        _groupVoiceOverrides[contactId] = !_stripVoiceOn;
                    } else {
                        if (c) { c.enableVoice = !_stripVoiceOn; await saveChatState(s); }
                    }
                    await renderChatWindow(contactId, false);
                }
            })
        ]
    });

    const gridBtnStyle = { width: "32px", height: "32px", minWidth: "32px", fontSize: "1em", padding: "0", margin: "0", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "4px" };
    const _clickrHud = await getClickrData();
    const _hardcoreAttemptsCount = Math.max(0, Math.trunc(_threadRealism.realismAttempts || 0));
    const _hardcoreGemCount = Math.max(0, Math.trunc(_clickrHud.hardcoreGems || 0));
    const _hardcoreDotBtnStyle = (color: string): Record<string, string> => ({
        minWidth: "0", height: "14px", padding: "0", margin: "0", border: "none", background: "transparent",
        color, textAlign: "center", justifyContent: "center", fontSize: "13px", lineHeight: "0.4"
    });
    const _hardcoreDisableCallback = async () => {
        const _s = await getChatState();
        const _c = _s.contacts.find(x => x.lorebookId === contactId);
        if (!_c) return;
        const _tid = getThreadId(_s.currentPersonaId, contactId, !!_c.isGroup);
        const _t = _s.threads[_tid] || [];
        const _otherCount = _t.filter(m => m.senderId !== SYSTEM_ID && m.senderId !== _s.currentPersonaId).length;
        const _totalCount = _t.filter(m => m.senderId !== SYSTEM_ID).length;
        let _disableHandle: any = null;
        _disableHandle = await navModalOpen({
            title: "Disable Hardcore",
            size: "small",
            content: [
                api.v1.ui.part.text({ text: `You've lasted ${_otherCount} (${_totalCount}) messages so far.\nDo you want to make this conversation regular?`, style: { whiteSpace: "pre-wrap", textAlign: "center" } }),
                api.v1.ui.part.row({
                    style: { justifyContent: "center", gap: "8px", marginTop: "12px" },
                    content: [
                        api.v1.ui.part.button({
                            text: "😩 Yes",
                            style: { textAlign: "center", justifyContent: "center" },
                            callback: async () => {
                                const _s2 = await getChatState();
                                const _c2 = _s2.contacts.find(x => x.lorebookId === contactId);
                                if (_c2) {
                                    resetThreadRealismDefaults(_s2, getThreadId(_s2.currentPersonaId, contactId, !!_c2.isGroup));
                                    await saveChatState(_s2);
                                }
                                if (_disableHandle) _disableHandle.close();
                                await renderChatWindow(contactId, false);
                            }
                        }),
                        api.v1.ui.part.button({
                            text: "🤓 No",
                            style: { textAlign: "center", justifyContent: "center" },
                            callback: async () => { if (_disableHandle) _disableHandle.close(); }
                        })
                    ]
                })
            ]
        });
    };
    const _hardcoreIndicatorParts: any[] = [];
    if (_hardcoreGemCount > 0) {
        _hardcoreIndicatorParts.push(api.v1.ui.part.button({
            text: "⬩".repeat(_hardcoreGemCount),
            style: _hardcoreDotBtnStyle("#22d3ee"),
            callback: _hardcoreDisableCallback
        }));
    }
    if (_hardcoreAttemptsCount > 0) {
        _hardcoreIndicatorParts.push(api.v1.ui.part.button({
            text: "⬩".repeat(_hardcoreAttemptsCount),
            style: _hardcoreDotBtnStyle("#f5af19"),
            callback: _hardcoreDisableCallback
        }));
    }
    if (_hardcoreGemCount === 0 && _hardcoreAttemptsCount === 0) {
        _hardcoreIndicatorParts.push(api.v1.ui.part.button({
            text: "⬩",
            style: _hardcoreDotBtnStyle("#99999999"),
            callback: _hardcoreDisableCallback
        }));
    }

    // Right side: Context Menu only (CoT moved to top strip)
    // 9.1.8: quick switches in the top bar.
    // Scene: in person (a roleplay scene, face to face) or texting. It sets the
    // chat's scene card by hand, so the location app cannot flip it back, and
    // posts a line in the chat so the switch is visible (to the model too).
    const _canScene = !contact.isGroup && !isEavesdropThread(contact) && contactId !== LOCATION_CHAT_ID;
    let _sceneInPerson = false;
    if (_canScene) { try { const _sc = await getSceneCard(threadId); _sceneInPerson = roleplayOn(contact) && _sc.together === true; } catch { } }
    const _sceneBtn: UIPart[] = _canScene ? [api.v1.ui.part.button({
        iconId: _sceneInPerson ? "users" : "message-square", text: "",
        style: { ...gridBtnStyle, color: _sceneInPerson ? "#f59e0b" : "inherit" },
        callback: async () => {
            if (anyGenerationInProgress() || _chatActionPendingContactId === contactId) { api.v1.ui.toast("Wait for the current message to finish.", { type: "info" }); return; }
            await setChatSceneMode(contactId, !_sceneInPerson);
            await renderChatWindow(contactId, isTyping);
        }
    })] : [];
    // 9.1.12: a voice call (messenger/calls.ts). Gray in person, green on a call.
    const _openCall = _canScene ? readCall(state.threads[threadId] || [], contactId) : null;
    const _callBtn: UIPart[] = _canScene && contactId !== state.currentPersonaId ? [api.v1.ui.part.button({
        id: "chat-sim-call-btn", iconId: "phone", text: "",
        style: { ...gridBtnStyle, color: _openCall ? "#2ea043" : "inherit", opacity: _sceneInPerson ? "0.4" : "1" },
        callback: async () => { await startCall(contactId); }
    })] : [];
    // Photos: feather = normal, camera = a photo with the next reply (this
    // chat), camera-off = no photos in this story. As before 9.0.
    // (_imagesBlocked and _forceImageActive are worked out further up.)
    const _photoBtn = api.v1.ui.part.button({
        iconId: _imagesBlocked ? "camera-off" : (_forceImageActive ? "camera" : "feather"), text: "",
        style: { ...gridBtnStyle, opacity: _imagesBlocked ? "0.6" : "1" },
        callback: async () => {
            const _appC = await getAppCache();
            if (!_appC.chat_sim_force_image) _appC.chat_sim_force_image = {};
            const p = await getPrefs();
            if (_imagesBlocked) {
                await savePrefs({ ...p, enableChatImages: true });
                _appC.chat_sim_force_image[contactId] = false;
                api.v1.ui.toast("Photos on", { type: "info" });
            } else if (_forceImageActive) {
                await savePrefs({ ...p, enableChatImages: false });
                _appC.chat_sim_force_image[contactId] = false;
                api.v1.ui.toast("Photos off: no one sends photos in this story", { type: "info" });
            } else {
                _appC.chat_sim_force_image[contactId] = true;
                api.v1.ui.toast("The next reply will include a photo", { type: "info" });
            }
            await saveAppCache(_appC);
            await renderChatWindow(contactId, isTyping);
        }
    });
    // 9.1.12: the width fits the 32px buttons and the 6px gaps. "flex-start" is necessary: the
    // badge has a negative margin, and the default layout then moves the bookmark past the edge.
    const _photoBtns: UIPart[] = _openCall ? [] : [_photoBtn];
    const _quickW = 32 + 38 * (_photoBtns.length + _sceneBtn.length + _callBtn.length);
    const rightGrid = api.v1.ui.part.row({
        style: { position: "relative", alignItems: "center", justifyContent: "flex-start", flexShrink: 0, width: `${_quickW}px`, minWidth: `${_quickW}px`, margin: "0", gap: "6px" },
        content: [
                    ..._callBtn,
                    ..._sceneBtn,
                    ..._photoBtns,
                    ...(_hardcoreEnabled ? [api.v1.ui.part.row({
                        style: {
                            position: "absolute", right: "0", top: "-12px",
                            alignItems: "center", justifyContent: "flex-end", gap: "1px",
                            margin: "0", padding: "0", border: "none", background: "transparent"
                        },
                        content: _hardcoreIndicatorParts
                    })] : []),
                    api.v1.ui.part.button({ iconId: "bookmark", text: "", style: { ...gridBtnStyle, color: _headerThoughtFrozenActive ? "#38bdf8" : "inherit" }, callback: async () => {
                    // Mark thought as read
                    const _rc = await getAppCache();
                    if (!_rc.chat_sim_thoughts_read) _rc.chat_sim_thoughts_read = {};
                    const _s2 = await getChatState();
                    const _ct = (_s2.threadThoughts || {})[threadId];
                    _rc.chat_sim_thoughts_read[threadId] = _ct?.thought || null;
                    await saveAppCache(_rc);
                    // Re-render to hide badge immediately (fire-and-forget, modal opens in parallel)
                    renderChatWindow(contactId, isTyping);
                    _chatMenuView = null;   // 9.0: the header button opens the landing page
                    await openContactContextMenuModal(contactId, isTyping);
                }}),
                    // Thought badge — red dot overlaid on top-right of archive button
                    api.v1.ui.part.text({
                        text: "⬤",
                        style: { fontSize: "8px", color: "#ef4444", opacity: _thoughtBadge ? "1" : "0",
                            pointerEvents: "none", lineHeight: "1", marginLeft: "-27px",
                            marginBottom: "20px", marginTop: "6px", alignSelf: "flex-start", zIndex: "2",
                            width: "8px", minWidth: "8px", flexShrink: "0" }
                    })
                ]
    });

    // Retry callback — used in footer button
    const _retryCallback = async () => {
        if (_chatActionPendingContactId === contactId) return;
        // 9.1.11: checked now. A background reply starts without a redraw of this chat.
        if (anyGenerationInProgress()) { api.v1.ui.toast("Wait for the current message to finish.", { type: "info" }); return; }
        _chatActionPendingContactId = contactId;
        try {
            const s = await getChatState();
            const _rc = s.contacts.find(c => c.lorebookId === contactId);
            if (!_rc) {
                _chatActionPendingContactId = null;
                return;
            }
            const _rtId = getThreadId(s.currentPersonaId, contactId, !!_rc.isGroup);
            const _rt = s.threads[_rtId] || [];
            const _last = redoTargetOf(_rt, s.currentPersonaId);
            if (!_last) {
                const _end = _rt[_rt.length - 1];
                api.v1.ui.toast(_end && _end.senderId === SYSTEM_ID
                    ? "Nothing to retry: the last line is not a character's message. Remove that line first."
                    : "Nothing to retry — last message is yours.", { type: "warning" });
                _chatActionPendingContactId = null;
                return;
            }
            _chatActionPendingContactId = null;
            if (anyGenerationInProgress()) return;
            // Redo means the same character tries again. Left to the model, a
            // retry in a group could come back from someone else, or as self-talk.
            if (_rc.isGroup && (_rc.memberIds || []).indexOf(_last.senderId) !== -1) _forcedGenSenderId = _last.senderId;
            // 9.1.11: the old message is removed when the new one is saved, not before.
            await generateChatReply(contactId, null, false, true, undefined, undefined, undefined, false, false, false, { replaceMsgId: _last.msgId });
            await pruneStaleMessengerImageRequests(await getChatState());
        } finally {
            if (_chatActionPendingContactId === contactId) {
                _chatActionPendingContactId = null;
            }
        }
    };

    // Resolve avatar color outside of any IIFE — await is only valid at async function top level
    const headerAvatarColor = await resolveAvatarColor(contact);

    const _headerUseVoice = !!(contact.isGroup ? _groupVoiceOverrides[contactId] : contact.enableVoice);
    const _effectiveOnlineState = await getEffectiveOnlineState(contact);
    const _effectiveContactOffline = _effectiveOnlineState.contactOffline;
    const _effectiveGroupOfflineStates = _effectiveOnlineState.memberOffline;
    const _voiceHeaderTight = (!_compactMode && _headerUseVoice);
    const headerParts: UIPart[] = [
        api.v1.ui.part.row({
            id: "chat-sim-header-row",
            // overflow:hidden on the outer row prevents rightGrid from being pushed off-screen
            style: { alignItems: "center", width: "100%", overflow: "hidden", height: contact.isGroup ? "60px" : "72px", marginBottom: "-6px" },
            content: [
                // Back chevron navigates to contact list; Home (→ renderPhoneHome) is in the top strip.
                api.v1.ui.part.button({
                    id: "chat-sim-back-btn",
                    iconId: "chevron-left", text: "",
                    callback: () => renderChatWindow(null, false),
                    style: { width: "32px", minWidth: "32px", height: "32px", fontSize: "1em", padding: "0", margin: "0", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }
                }),
                // Centre: avatar + name + edit — shrinks and clips when window is narrow
                api.v1.ui.part.row({
                    style: { flex: "1 1 0", alignItems: "center", justifyContent: "center", minWidth: 0, overflow: "hidden" },
                    content: [
                        api.v1.ui.part.row({
                            style: { alignItems: "center", gap: "0px", minWidth: 0, overflow: "hidden", padding: "0px 12px" },
                            content: (() => {
                                const initial = getFirstLetter(contact.displayName || "?");
                                const isOffline = _effectiveContactOffline;
                                const chatAvatarBorder = isOffline ? "#CC3333" : "#32CD32";
                                const _avatarSize = contact.isGroup ? 48 : 60;
                                const placeholderSvg = contact.avatar ? "" : makeAvatarSvg(initial, _avatarSize, headerAvatarColor);
                                const avatarSrc = contact.avatar ? contact.avatar : placeholderSvg;
                                const avatarStyle = {
                                    width: `${_avatarSize}px`, height: `${_avatarSize}px`, borderRadius: "50%",
                                    objectFit: "cover", border: `2px solid ${chatAvatarBorder}`,
                                    flexShrink: "0", opacity: isOffline ? "0.65" : "1"
                                };
                                const toggleOnlineOffline = async () => {
                                    await toggleContactOfflineInCache(contact);
                                    await renderChatWindow(contactId, false);
                                };
                                return [
                                    // Avatar image — TM targets this for animation (60px, borderRadius 50%)
                                    api.v1.ui.part.image({ src: avatarSrc, style: avatarStyle }),
                                    // Transparent overlay button — click opens Edit Contact or Group Settings
                                    api.v1.ui.part.button({
                                        text: "",
                                        style: {
                                            width: `${_avatarSize}px`, minWidth: `${_avatarSize}px`, height: `${_avatarSize}px`,
                                            marginLeft: `-${_avatarSize}px`, flexShrink: "0",
                                            borderRadius: "50%", padding: "0", border: "none",
                                            background: "transparent", cursor: "pointer",
                                            position: "relative", zIndex: "2"
                                        },
                                        callback: async () => {
                                            if (contact.isGroup) await editGroupModal(contact);
                                            else await openCharacterPage(contact.lorebookId);
                                        }
                                    }),
                                    ...(_hexBadge ? [api.v1.ui.part.button({
                                        text: "\u{1F52E}",
                                        style: {
                                            width: "24px", minWidth: "24px", height: "24px", flexShrink: "0",
                                            marginLeft: "-20px", marginRight: "-4px", alignSelf: "flex-start", marginTop: "2px",
                                            padding: "0", borderRadius: "50%", fontSize: "13px", lineHeight: "1",
                                            display: "flex", alignItems: "center", justifyContent: "center",
                                            background: "rgba(20,20,28,0.9)",
                                            // amber while it is still arriving (creeping or a gradual change)
                                            border: `1.5px solid ${(_hexBadge.creepIdx && _hexBadge.creepStep < HEX_CREEP_STEPS) || _hexBadge.pending ? "#f5b342" : "#a855f7"}`,
                                            position: "relative", zIndex: "3", cursor: "pointer"
                                        },
                                        callback: async () => { await openHexQuickPanel(contactId); }
                                    })] : []),
                                    // 9.1.10: 💭 on the avatar's corner: open or close their last thought.
                                    ...(_thoughtPeekShown ? [api.v1.ui.part.button({
                                        text: "\u{1F4AD}",
                                        style: {
                                            width: "24px", minWidth: "24px", height: "24px", flexShrink: "0",
                                            marginLeft: "-20px", marginRight: "-4px", alignSelf: "flex-end", marginBottom: contact.isGroup ? "2px" : "4px",
                                            padding: "0", borderRadius: "50%", fontSize: "13px", lineHeight: "1",
                                            display: "flex", alignItems: "center", justifyContent: "center",
                                            background: "rgba(20,20,28,0.9)",
                                            border: `1.5px solid ${_thoughtPeekOpen ? "#38bdf8" : _thoughtBadge ? "#ef4444" : "rgba(255,255,255,0.25)"}`,
                                            opacity: _headerThoughtHas || _thoughtPeekOpen ? "1" : "0.55",
                                            position: "relative", zIndex: "3", cursor: "pointer"
                                        },
                                        callback: _toggleThoughtPeek
                                    })] : []),
                                    api.v1.ui.part.column({
                                        style: { minWidth: 0, overflow: "hidden", alignItems: "flex-start" },
                                        content: [
                                            // Name + pencil row — vertically centered
                                            api.v1.ui.part.row({
                                                style: { alignItems: "center", gap: "4px", minWidth: 0, overflow: "hidden" },
                                                content: [
                                                    api.v1.ui.part.text({ text: contact.displayName, style: { fontWeight: "bold", fontSize: "1.1em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, padding: "0 0 0 8px", marginTop: contact.isGroup ? ("10px") : (_voiceHeaderTight ? "0px" : "16px"), marginBottom: "0px" } })
                                                ]
                                            }),
                                            // Online/offline status + toggle
                                            // 8.90.0: a listen-in thread has no online switch (it was ignored).
                                            api.v1.ui.part.button({
                                                text: isEavesdropThread(contact) ? "\u{1F442} listening in" : (isOffline ? "🔴 offline" : "🟢 online"),
                                                style: { fontSize: "0.72em", padding: "0px 0px 0px 6px", marginTop: "-4px", marginBottom: contact.isGroup ? "6px" : "12px", justifyContent: "left", height: "18px", border: "none", background: "transparent", opacity: 1, color: isOffline ? "rgb(180,150,150)" : "rgb(150,180,150)", cursor: "pointer" },
                                                callback: isEavesdropThread(contact) ? (async () => {}) : toggleOnlineOffline
                                            })
                                        ]
                                    })
                                ];
                            })()
                        })
                    ]
                }),
                rightGrid
            ]
        })
    ];

    const footerRowContent: UIPart[] = [];
    const _isEaves = isEavesdropThread(contact);
    const _cm: ComposeMode = _composeMode.get(contactId) || "say";
    const _inputPlaceholder = _isEaves
        ? "Direct the next message, or write a line and tap a name\u2026"
        : _cm === "do"
            ? "Do an action (e.g. waves hello)..."
            : _cm === "narrate"
                ? "Write a story line word for word..."
                : _openCall
                    ? "Say something\u2026"
                    : "Type a message...";
    // Scene bar: a listen-in thread is run from here. The player is not in it.
    const _eavesBar: UIPart[] = [];
    // 9.1.10: someone left this chat: who, and how to pick it up later.
    let _leftBar: UIPart | null = null;
    try { if (contactId) _leftBar = _openCall ? await buildCallBar(contactId) : await buildChatLeftBar(contactId, isTyping); } catch { }
    if (_isEaves) {
        const _evState = await getChatState();
        const _evBtn = (text: string, cb: () => Promise<void>) => api.v1.ui.part.button({
            text, style: { flex: "1 1 0", minWidth: "0", padding: "6px 2px", fontSize: "0.72em", margin: "0", overflow: "hidden", whiteSpace: "nowrap" },
            callback: async () => {
                if (anyGenerationInProgress() || _chatActionPendingContactId === contactId) { api.v1.ui.toast("Wait for the current message to finish.", { type: "info" }); return; }
                await cb();
            }
        });
        _eavesBar.push(_evBtn("\u25b6 Next", async () => { await eavesdropAdvance(contactId, 1); await redrawChatIfOpen(contactId); }));
        _eavesBar.push(_evBtn("\u25b6\u25b6 \u00d73", async () => { await eavesdropAdvance(contactId, 3); await redrawChatIfOpen(contactId); }));
        for (const _mid of (((contact as any).memberIds || []) as string[]).slice(0, 2)) {
            const _mc = _evState.contacts.find(c => c.lorebookId === _mid);
            const _first = String((_mc && _mc.displayName) || "?").trim().split(/\s+/)[0].slice(0, 9);
            _eavesBar.push(_evBtn(`As ${_first}`, async () => {
                const c = await getAppCache();
                const text = String(c.chat_sim_draft_msg[contactId] || "");
                if (!text.trim()) { api.v1.ui.toast(`Type the line first, then tap As ${_first}.`, { type: "info" }); return; }
                c.chat_sim_draft_msg[contactId] = "";
                await saveAppCache(c);
                await insertMessageAs(contactId, _mid, expandChatMessageEscapes(text));
            }));
        }
    }
    const cache = await getAppCache();
    const draftText = cache.chat_sim_draft_msg[contactId] || "";
    const _forceBottomScrollRequested = !!((cache.chat_sim_force_scroll_bottom || {})[contactId]);

    const inputGradientColor = _chatHasCustomBg && _chatBgColor && _chatBgAccent
        ? getInterpolatedColor(_chatBgColor, _chatBgAccent, 0.5)
        : _chatBgColor;
    const _isTouch = renderPrefs.uiDensity === "touch";
    const _ctlSize = _isTouch ? 44 : 38;
    const _btnW = _isTouch ? 36 : 32;
    const _btnH = _isTouch ? 42 : 34;
    const _btnMinW = _isTouch ? 36 : 30;
    const inputBackground = _chatHasCustomBg && _chatBgColor && _chatBgAccent
        ? `linear-gradient(160deg, ${inputGradientColor} 0%, ${_chatBgColor} 100%)`
        : _chatBgColor;
    const inputStyle = { flexGrow: 1, minWidth: "0", width: "100%", fontSize: "16px", minHeight: `${_ctlSize}px`, padding: _isTouch ? "10px 12px" : "8px 10px", boxSizing: "border-box", marginLeft: "0", marginRight: "0", marginTop: "2px", marginBottom: "2px", background: inputBackground, border: `2px solid ${_chatBgAccent}`, borderRadius: "14px", color: _chatFgText, caretColor: _chatFgText, placeholderColor: _chatPlaceholderText };
    const onChangeHandler = async (text: string) => {
        const c = await getAppCache();
        c.chat_sim_draft_msg[contactId] = text;
        await saveAppCache(c);
    };
    const _isProceduralBusy = isGeneratingSceneShot || isSummarizingChat || _isSkippingTime;
    const onSubmitHandler = async (text: string) => {
        if (!text.trim() || isGeneratingChat || _isProceduralBusy) return;
        if (_chatActionPendingContactId === contactId) return;
        _chatActionPendingContactId = contactId;
        try {
            const c = await getAppCache();
            if (await tryConsumeChatClickrCheat(text)) {
                c.chat_sim_draft_msg[contactId] = "";
                await saveAppCache(c);
                await renderChatWindow(contactId, false);
                return;
            }
            c.chat_sim_draft_msg[contactId] = "";
            await saveAppCache(c);
            _chatActionPendingContactId = null;
            if (isEavesdropThread(contact)) await eavesdropDirectTyped(contactId, text);
            else await generateChatReply(contactId, expandChatMessageEscapes(text));
        } finally {
            if (_chatActionPendingContactId === contactId) {
                _chatActionPendingContactId = null;
            }
        }
    };
    // Inline emoji and paperclip buttons (no cramped negative-margin overlays)
    const _inlineIconStyle = { border: "1px solid rgba(255,255,255,0.14)", background: "rgba(255,255,255,0.06)", opacity: 0.92, color: _chatHasCustomBg ? _chatFgText : undefined, width: `${_btnW}px`, minWidth: `${_btnMinW}px`, height: `${_btnH}px`, flex: `0 1 ${_btnW}px`, padding: "0", margin: "0", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: _isTouch ? "10px" : "8px", boxSizing: "border-box" };
    const emojiOverlayBtn = api.v1.ui.part.button({
        iconId: "smile", text: "",
        style: _inlineIconStyle,
        callback: async () => { await showEmojiPicker(contactId); }
    });
    const paperclipBtn = api.v1.ui.part.button({
        iconId: "paperclip", text: "",
        style: _inlineIconStyle,
        callback: async () => { await showMediaPicker(contactId); }
    });
    const _composerInputPart = renderPrefs.useMultilineInput
        ? api.v1.ui.part.multilineTextInput({ initialValue: draftText, placeholder: _inputPlaceholder, onChange: onChangeHandler, style: { ...inputStyle, boxShadow: "inset 0 0 6px rgba(0,0,0,0.6)", minHeight: `${_ctlSize}px`, resize: "none" }, onSubmit: onSubmitHandler })
        : api.v1.ui.part.textInput({ initialValue: draftText, placeholder: _inputPlaceholder, onChange: onChangeHandler, style: { ...inputStyle, boxShadow: "inset 0 0 6px rgba(0,0,0,0.6)" }, onSubmit: onSubmitHandler });

    // ↩️ / 🔄 / ▶️ — round action buttons
    const _actionBtnStyle = { width: `${_btnW}px`, height: `${_btnH}px`, minWidth: `${_btnMinW}px`, flex: `0 1 ${_btnW}px`, padding: "0", margin: "0", borderRadius: _isTouch ? "10px" : "50%", border: "1px solid rgba(255,255,255,0.15)", display: "flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box" };
    const _hardcoreAttempts = Math.max(0, Math.trunc(_threadRealism.realismAttempts || 0));
    const _hardcoreGemBudget = Math.max(0, Math.trunc(_clickrHud.hardcoreGems || 0));
    const _hardcoreBudget = _hardcoreAttempts + _hardcoreGemBudget;
    const _lastLogMsg = logs.length > 0 ? logs[logs.length - 1] : null;
    const _genBusy = anyGenerationInProgress() || _isProceduralBusy || isTyping;
    const _rewindBlockedByHardcore = _hardcoreEnabled && _hardcoreBudget === 0;
    const _retryBlockedByHardcore = _hardcoreEnabled && _hardcoreBudget === 0;
    const _actionPendingHere = _chatActionPendingContactId === contactId;
    const _rewindDisabled = !!_altGenMsgId || _rewindBlockedByHardcore || _actionPendingHere || _genBusy;
    const _retryBlockedByLastPersonaMsg = !!_lastLogMsg && _lastLogMsg.senderId === state.currentPersonaId;
    const _retrySendDisabled = !!_altGenMsgId || _genBusy || _retryBlockedByLastPersonaMsg || _retryBlockedByHardcore || _actionPendingHere;
    const _hardcoreFooterActionColor = _hardcoreEnabled
        ? (_hardcoreAttempts > 0 ? "#f5af19" : (_hardcoreGemBudget > 0 ? "#22d3ee" : "#99999999"))
        : undefined;
    const _hardcoreFooterBtnStyle = (disabled: boolean) => ({
        ..._actionBtnStyle,
        opacity: disabled ? "0.3" : "1",
        ...(_hardcoreEnabled && _hardcoreFooterActionColor ? { color: _hardcoreFooterActionColor } : {})
    });
    const _draftHasText = !!draftText.trim();
    const _groupMemberIds = contact.isGroup ? (contact.memberIds || []).filter(id => id !== state.currentPersonaId && !isDeletedContact(state, id)) : [];
    const _groupOfflineStates = _effectiveGroupOfflineStates;
    const _allGroupMembersOffline = contact.isGroup && _groupMemberIds.length > 0 && _groupMemberIds.every(id => {
        return _groupOfflineStates[id] === true;
    });
    const _chatOffline = !_openCall && (_effectiveContactOffline || _allGroupMembersOffline);
    const _sendDisabled = !!_altGenMsgId || anyGenerationInProgress() || _isProceduralBusy || (_chatOffline && !_draftHasText) || _actionPendingHere;
    footerRowContent.push(api.v1.ui.part.button({
        iconId: "rewind", text: "",
        id: "chat-sim-rewind-btn",
        style: _hardcoreFooterBtnStyle(_rewindDisabled),
        callback: async () => {
            if (_rewindDisabled || _chatActionPendingContactId === contactId) return;
            _chatActionPendingContactId = contactId;
            try {
                await deleteLastMessage(contactId);
            } finally {
                _chatActionPendingContactId = null;
                if (!anyGenerationInProgress()) await renderChatWindow(contactId, false);
            }
        }
    }));
    const _showSimButton = renderPrefs.showSimButton === true && !_hardcoreEnabled;
    const _simBtnDisabled = !!_altGenMsgId || _genBusy || _actionPendingHere;
    let _canResimPersona = false;
    if (lastPersonaMessageId(logs, state.currentPersonaId)) _canResimPersona = true;
    const _resimDisabled = _simBtnDisabled || !_canResimPersona;
    const _actionBtnWrapStyle = {
        position: "relative",
        width: "36px",
        height: "36px",
        minWidth: "36px",
        flexShrink: 0,
        margin: "0",
        padding: "0",
        border: "none",
        background: "transparent",
        overflow: "visible"
    };
    const _personaOverlayBtnStyle = (disabled: boolean) => ({
        position: "absolute",
        top: "-3px",
        right: "-3px",
        width: "18px",
        height: "18px",
        minWidth: "18px",
        maxWidth: "18px",
        minHeight: "18px",
        maxHeight: "18px",
        padding: "1px",
        margin: "0",
        borderRadius: "50%",
        border: "1px solid rgba(255,255,255,0.25)",
        background: "rgba(30,30,36,0.92)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        zIndex: "2",
        opacity: disabled ? "0.35" : "0.95",
        pointerEvents: disabled ? "none" : "auto",
        boxShadow: "0 1px 4px rgba(0,0,0,0.35)",
        overflow: "hidden"
    });
    const _runPersonaSim = async (regen: boolean) => {
        if (_simBtnDisabled || _chatActionPendingContactId === contactId) return;
        if (regen && _resimDisabled) return;
        if (anyGenerationInProgress()) { api.v1.ui.toast("Wait for the current message to finish.", { type: "info" }); return; }
        _chatActionPendingContactId = contactId;
        try {
            let _replaceId = "";
            if (regen) {
                const regenState = await getChatState();
                const tid = getThreadId(regenState.currentPersonaId, contactId, !!contact.isGroup);
                _replaceId = lastPersonaMessageId(regenState.threads[tid] || [], regenState.currentPersonaId);
                if (!_replaceId) {
                    api.v1.ui.toast("Nothing to write again: your last message already has an answer, or there is none.", { type: "warning" });
                    return;
                }
            }
            const c = await getAppCache();
            const hint = (c.chat_sim_draft_msg[contactId] || "").trim();
            if (hint) {
                c.chat_sim_draft_msg[contactId] = "";
                await saveAppCache(c);
            }
            _chatActionPendingContactId = null;
            await generateChatReply(
                contactId,
                null,
                false,
                false,
                undefined,
                undefined,
                hint ? `[ Persona direction: ${hint} ]` : undefined,
                false,
                false,
                false,
                { replyAsPersona: true, ...(_replaceId ? { replaceMsgId: _replaceId } : {}) }
            );
        } finally {
            if (_chatActionPendingContactId === contactId) {
                _chatActionPendingContactId = null;
            }
        }
    };
    const retryBtn = api.v1.ui.part.button({
        iconId: "repeat", text: "",
        id: "chat-sim-retry-btn",
        style: _hardcoreFooterBtnStyle(_retrySendDisabled),
        callback: () => { if (_retrySendDisabled) return; _retryCallback(); }
    });
    if (_showSimButton) {
        footerRowContent.push(api.v1.ui.part.box({
            id: "chat-sim-retry-wrap",
            style: _actionBtnWrapStyle,
            content: [
                retryBtn,
                api.v1.ui.part.button({
                    iconId: "cpu",
                    text: "",
                    id: "chat-sim-resim-btn",
                    style: _personaOverlayBtnStyle(_resimDisabled),
                    callback: async () => { await _runPersonaSim(true); }
                })
            ]
        }));
    } else {
        footerRowContent.push(retryBtn);
    }
    // 8.56.0: narrate toggle. While on, what you send is posted as a blurb.
    // 8.59.0: the snapshot camera now sits on each message instead (see _snapBtn).
    // 8.57.0: Say / Do / Narrate. Tap to cycle.
    // 8.66.0: the scene card, pinned under the header in one-to-one roleplay chats.
    let _sceneStrip: UIPart | null = null;
    if (!contact.isGroup && roleplayOn(contact) && contact.lorebookId !== PROTAGONIST_ID && !isEavesdropThread(contact)) {
        const _stid = getThreadId(state.currentPersonaId, contactId, false);
        const _sc = await syncSceneCardFromLocation(_stid, contactId, state.currentPersonaId);
        const _bits = [
            _sc.together === true ? "\u{1F91D}" : _sc.together === false ? "\u{1F4F1}" : "",
            _sc.place.trim() ? "\u{1F4CD} " + _sc.place.trim() : "",
            _sc.present.trim() ? "\u{1F465} " + _sc.present.trim() : "",
            _sc.wearing.trim() ? "\u{1F455} " + _sc.wearing.trim() : "",
            _sc.also.trim() ? "\u2022 " + _sc.also.trim() : ""
        ].filter(Boolean);
        _sceneStrip = api.v1.ui.part.button({
            id: "chat-sim-scene-strip",
            text: _bits.length ? _bits.join("   ") : "\u{1F4CD} Scene: tap to set where you are",
            style: { width: "100%", margin: "2px 0 0", padding: "3px 8px", fontSize: "0.72em", textAlign: "left", background: "rgba(96,112,160,0.16)", border: "1px solid rgba(96,112,160,0.35)", borderRadius: "8px",
                opacity: _bits.length ? "0.95" : "0.55", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "block", minHeight: "0", lineHeight: "1.5" },
            callback: async () => { await openSceneCardModal(contactId, _stid); }
        });
    } else if (contactId === LOCATION_CHAT_ID) {
        // 9.1.7: a live stream in the room shows as a pill that opens the stream app.
        try { _sceneStrip = await buildLocationChatLivePill(state.currentPersonaId); } catch { }
    }
    const _modeChipContent: UIPart[] = [];
    const _chipStyle = {
        height: `${_btnH}px`,
        minHeight: `${_btnH}px`,
        minWidth: "36px",
        flex: "0 0 auto",
        padding: _isTouch ? "0 8px" : "0 7px",
        margin: "0",
        borderRadius: _isTouch ? "10px" : "8px",
        border: "1px solid rgba(255,255,255,0.16)",
        background: "rgba(255,255,255,0.06)",
        fontSize: _isTouch ? "12.5px" : "12px",
        fontWeight: "600",
        whiteSpace: "nowrap",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box"
    };
    if (!isEavesdropThread(contact)) _modeChipContent.push(api.v1.ui.part.button({
        text: _cm === "say" ? "Say" : _cm === "do" ? "Do" : "\u2726",
        id: "chat-sim-narrate-btn",
        style: {
            ..._chipStyle,
            background: _cm === "say" ? "rgba(255,255,255,0.06)" : "rgba(150,150,150,0.45)",
            opacity: _cm === "say" ? "0.9" : "1"
        },
        callback: async () => {
            const next: ComposeMode = _cm === "say" ? "do" : _cm === "do" ? "narrate" : "say";
            if (next === "say") _composeMode.delete(contactId); else _composeMode.set(contactId, next);
            api.v1.ui.toast(next === "do" ? "Do: type what you do (\"runs away\") and it becomes a line of story." : next === "narrate" ? "Narrate: what you send becomes a story blurb, word for word." : _openCall ? "Say: back to talking." : "Say: back to texting.", { type: "info" });
            await renderChatWindow(contactId, false);
        }
    }));
    // 9.0.1: "Act": one reply where the character does something instead of texting.
    if (!contact.isGroup && !_openCall && roleplayOn(contact) && contact.lorebookId !== PROTAGONIST_ID && !isEavesdropThread(contact) && await getRpSwitch("rp_act_button")) {
        _modeChipContent.push(api.v1.ui.part.button({
            text: "Act",
            id: "chat-sim-act-only-btn",
            style: { ..._chipStyle, opacity: "0.9" },
            callback: async () => {
                if (!!_altGenMsgId || anyGenerationInProgress() || _isProceduralBusy) return;
                if (_chatActionPendingContactId === contactId) return;
                _actOnlyFor = contactId;
                try { await generateChatReply(contactId, null); }
                finally { _actOnlyFor = null; }
            }
        }));
    }
    // 8.67.0: "Their move": one reply where the character starts something.
    if (!contact.isGroup && roleplayOn(contact) && contact.lorebookId !== PROTAGONIST_ID && !isEavesdropThread(contact) && await getRpSwitch("rp_their_move")) {
        _modeChipContent.push(api.v1.ui.part.button({
            text: "Move",
            id: "chat-sim-their-move-btn",
            style: { ..._chipStyle, opacity: _sendDisabled ? "0.3" : "0.9" },
            callback: async () => {
                if (!!_altGenMsgId || anyGenerationInProgress() || _isProceduralBusy) return;
                if (_chatActionPendingContactId === contactId) return;
                _initiativeFor = contactId;
                try { await generateChatReply(contactId, null); }
                finally { _initiativeFor = null; }
            }
        }));
    }
    const sendBtn = api.v1.ui.part.button({
        iconId: "play", text: "",
        id: "chat-sim-send-btn",
        style: { ..._actionBtnStyle, opacity: _sendDisabled ? "0.3" : "1" },
        callback: async () => {
            if (!!_altGenMsgId || anyGenerationInProgress() || _isProceduralBusy) return;
            if (_chatActionPendingContactId === contactId) return;
            _chatActionPendingContactId = contactId;
            try {
                const c = await getAppCache();
                const text = c.chat_sim_draft_msg[contactId] || "";
                const _liveOfflineBlocked = _chatOffline && !text.trim();
                if (_liveOfflineBlocked) {
                    return;
                }
                if (!text.trim()) {
                    _chatActionPendingContactId = null;
                    await generateChatReply(contactId, null);
                } else if (await tryConsumeChatClickrCheat(text)) {
                    c.chat_sim_draft_msg[contactId] = "";
                    await saveAppCache(c);
                    await renderChatWindow(contactId, false);
                } else {
                    c.chat_sim_draft_msg[contactId] = "";
                    await saveAppCache(c);
                    _chatActionPendingContactId = null;
                    if (isEavesdropThread(contact)) await eavesdropDirectTyped(contactId, text);
                    else await generateChatReply(contactId, expandChatMessageEscapes(text));
                }
            } finally {
                if (_chatActionPendingContactId === contactId) {
                    _chatActionPendingContactId = null;
                }
            }
        }
    });
    if (_showSimButton) {
        footerRowContent.push(api.v1.ui.part.box({
            id: "chat-sim-send-wrap",
            style: _actionBtnWrapStyle,
            content: [
                sendBtn,
                api.v1.ui.part.button({
                    iconId: "cpu",
                    text: "",
                    id: "chat-sim-sim-btn",
                    style: _personaOverlayBtnStyle(_simBtnDisabled),
                    callback: async () => { await _runPersonaSim(false); }
                })
            ]
        }));
    } else {
        footerRowContent.push(sendBtn);
    }

    return [
        api.v1.ui.part.column({
            style: { height: "100%", justifyContent: "space-between", display: "flex", flexDirection: "column" },
            content: [
                api.v1.ui.part.column({ style: { flexShrink: "0", padding: "0", marginBottom: "6px" }, content: [topStrip, ...headerParts, ...(_thoughtStrip ? [_thoughtStrip] : []), ...(_sceneStrip ? [_sceneStrip] : [])] }),
                // ── Group member status bar (group chats only) ─────────────────
                ...(contact.isGroup && contact.memberIds ? [
        await (async (): Promise<UIPart> => {
            const nonProtagIds = (contact.memberIds || []).filter(id => id !== state.currentPersonaId && !isDeletedContact(state, id));
            const groupForceOffline = _effectiveContactOffline;
            const memberBtns: UIPart[] = [];
                        for (const mid of nonProtagIds) {
                            const mc = state.contacts.find(c => c.lorebookId === mid);
                            if (!mc) continue;
                            const ctxName = await resolveContextName(mid);
                            const isShownOffline = groupForceOffline || _groupOfflineStates[mid] === true;
                            const label = (isShownOffline ? "🔴 " : "🟢 ") + (ctxName || mc.displayName);
                            memberBtns.push(api.v1.ui.part.button({
                                text: label,
                                style: { border: "none", background: "transparent", padding: "0", fontSize: "0.72em", height: "18px", margin: "0", flexShrink: 1, flexGrow: 0, minWidth: 0, maxWidth: "82px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left", justifyContent: "flex-start" },
                                callback: async () => {
                                    if (isEavesdropThread(contact)) return;   // 8.90.0: ignored there anyway
                                    await toggleGroupMemberOfflineInCache(contact, mid);
                                    await renderChatWindow(contactId, false);
                                }
                            }));
                        }
                        return api.v1.ui.part.row({
                            id: "nai-group-member-status-strip",
                            style: { alignItems: "center", flexWrap: "nowrap", overflow: "hidden", paddingLeft: "16px", paddingRight: "16px", flexShrink: 0, border: "none", borderRadius: "0", gap: "8px" },
                            content: [
                                api.v1.ui.part.box({
                                    id: "nai-group-member-status-list",
                                    style: { flex: "1 1 0", minWidth: "0", overflow: "hidden", margin: "0", padding: "0", border: "none" },
                                    content: [api.v1.ui.part.row({
                                        style: { alignItems: "center", justifyContent: "flex-start", flexWrap: "nowrap", overflow: "hidden", gap: "8px", minWidth: 0 },
                                        content: memberBtns
                                    })]
                                }),
                                api.v1.ui.part.button({
                                    text: "", iconId: "message-circle",
                                    style: { padding: "0", fontSize: "0.75em", width: "18px", minWidth: "18px", height: "18px", margin: "0", flexShrink: 0, border: "none", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "transparent", color: _queuedGroupSpeaker[contactId] ? "orange" : "#fff", borderRadius: "3px" },
                                    callback: async () => { await openGroupNextSpeakerModal(contactId); }
                                }),
                                // 8.74.0: not in listen-in threads, which have Next and \u00d73 and must
                                // keep their two speakers taking turns.
                                ...(isEavesdropThread(contact) ? [] : [api.v1.ui.part.button({
                                    text: "", iconId: "coffee",
                                    style: { padding: "0", fontSize: "0.75em", width: "18px", minWidth: "18px", height: "18px", margin: "0", flexShrink: 0, border: "none", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "transparent", color: _idleActive && _idleContactId === contactId ? "orange" : "#fff", borderRadius: "3px" },
                                    callback: async () => { await idleMode(contactId); await renderChatWindow(contactId, false); }
                                })])
                            ]
                        });
                    })()
                ] : []),
                api.v1.ui.part.box({
                    id: "chat-sim-chat-log-container",
                    style: {
                        flexGrow: 1,
                        minHeight: 0,
                        position: "relative",
                        display: "flex",
                        flexDirection: "column",
                        background: _chatHasCustomBg ? `linear-gradient(160deg, ${getInterpolatedColor(_chatBgColor, _chatBgAccent, 0.5)} 0%, ${_chatBgColor} 100%)` : _chatBgColor,
                        borderRadius: "16px",
                        border: `2px solid ${_chatBgAccent}`,
                        boxShadow: "inset 0 0 12px rgba(0,0,0,0.6)",
                        marginLeft: "0",
                        marginRight: "0",
                        marginTop: "0",
                        marginBottom: "0",
                        overflow: "hidden"
                    },
                    content: (() => {
                        if (isSummarizingChat) messageParts.unshift(api.v1.ui.part.box({ id: "chat-summarizing-flag", style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", border: "none" }, content: [api.v1.ui.part.text({ text: "summarizing", style: { fontSize: "0px" } })] }));
                        const _emptyThreadParts: UIPart[] = [
                            api.v1.ui.part.text({ text: "No messages in this thread yet", style: { textAlign: "center", color: _chatHasCustomBg ? _chatMutedText : undefined, opacity: _chatHasCustomBg ? 1 : 0.5, margin: "0", fontStyle: "italic" } }),
                            api.v1.ui.part.row({
                                id: "chat-empty-hardcore-row",
                                style: { justifyContent: "center", alignItems: "center", gap: "8px", margin: "0", pointerEvents: "auto" },
                                content: [
                                    api.v1.ui.part.button({
                                        id: "chat-empty-hardcore-btn",
                                        iconId: _hardcoreEnabled ? "toggle-right" : "toggle-left",
                                        text: "Enable hardcore mode",
                                        style: { margin: "0", padding: "6px 10px", minHeight: "32px", background: "transparent", color: _hardcoreEnabled ? "#f59e0b" : "#9ca3af", textAlign: "center", justifyContent: "center", pointerEvents: "auto", cursor: "pointer" },
                                        callback: async () => {
                                            const _s = await getChatState();
                                            const _c = _s.contacts.find(x => x.lorebookId === contactId);
                                            if (!_c) return;
                                            const _tid = getThreadId(_s.currentPersonaId, contactId, !!_c.isGroup);
                                            const _tr = ensureThreadRealismDefaults(_s, _tid);
                                            if (_tr.realismEnabled === true) {
                                                resetThreadRealismDefaults(_s, _tid);
                                            } else {
                                                _tr.realismEnabled = true;
                                            }
                                            await saveChatState(_s);
                                            await renderChatWindow(contactId, false);
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        iconId: "help-circle",
                                        text: "",
                                        style: { margin: "0", padding: "0", background: "transparent", pointerEvents: "auto" },
                                        callback: async () => {
                                            let _rulesHandle: any = null;
                                            _rulesHandle = await navModalOpen({
                                                title: "Hardcore Rules",
                                                size: "small",
                                                content: [
                                                    api.v1.ui.part.text({ text: "Make the conversation feel real! You only have limited amount of rerolls restoring at a slow pace, but you will be rewarded the further you go.\nMessage editing is disabled.", style: { whiteSpace: "pre-wrap" } }),
                                                    api.v1.ui.part.button({
                                                        text: "Understood",
                                                        style: { width: "100%", textAlign: "center", justifyContent: "center", marginTop: "8px" },
                                                        callback: async () => { if (_rulesHandle) _rulesHandle.close(); }
                                                    })
                                                ]
                                            });
                                        }
                                    })
                                ]
                            })
                        ];
                        const _scrollContentParts = [...messageParts];
                        // 9.1.9: tells the bridge to scroll to the top, where the newest message is.
                        if (_newTop) _scrollContentParts.unshift(api.v1.ui.part.box({ id: "chat-newest-at-top-flag", style: { fontSize: "0px", lineHeight: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", border: "none" }, content: [api.v1.ui.part.text({ text: "1", style: { fontSize: "0px" } })] }));
                        if (_forceBottomScrollRequested) {
                            _scrollContentParts.unshift(api.v1.ui.part.box({
                                id: "chat-force-scroll-bottom-flag",
                                style: { fontSize: "0px", lineHeight: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", border: "none" },
                                content: [api.v1.ui.part.text({ text: "1", style: { fontSize: "0px" } })]
                            }));
                        }
                        const _bgLayer = _chatBgImageSrc
                            ? [api.v1.ui.part.image({
                                src: _chatBgImageSrc,
                                style: {
                                    position: "absolute",
                                    top: "0",
                                    left: "0",
                                    width: "100%",
                                    height: "100%",
                                    minHeight: "100%",
                                    objectFit: _chatBgImageFit,
                                    pointerEvents: "none",
                                    opacity: 1
                                }
                            })]
                            : [];
                        const _logChildren: UIPart[] = [..._bgLayer];
                        if (_isEmptyThread) {
                            _logChildren.push(api.v1.ui.part.box({
                                id: "chat-empty-overlay",
                                style: {
                                    position: "absolute",
                                    top: "0",
                                    left: "0",
                                    right: "0",
                                    bottom: "0",
                                    zIndex: "10",
                                    display: "flex",
                                    flexDirection: "column",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    gap: "6px",
                                    margin: "0",
                                    padding: "0",
                                    border: "none",
                                    background: "transparent",
                                    pointerEvents: "auto"
                                },
                                content: _emptyThreadParts
                            }));
                        }
                        _logChildren.push(api.v1.ui.part.column({
                            id: "chat-scroll-area",
                            style: {
                                position: "relative",
                                zIndex: "1",
                                flexGrow: 1,
                                height: "100%",
                                maxHeight: "100%",
                                overflowY: _isEmptyThread ? "hidden" : "auto",
                                display: "flex",
                                flexDirection: "column",
                                justifyContent: "flex-start",
                                minHeight: "0",
                                padding: "10px 0",
                                background: "transparent",
                                pointerEvents: _isEmptyThread ? "none" : "auto"
                            },
                            content: _isEmptyThread ? [] : _scrollContentParts
                        }));
                        return _logChildren;
                    })()
                }),
                api.v1.ui.part.column({ style: { flexShrink: 0 }, content: [
                    ...(_eavesBar.length ? [api.v1.ui.part.row({ style: { gap: "5px", padding: "6px 0 0", margin: "0", width: "100%" }, content: _eavesBar })] : []),
                    ...(_leftBar ? [_leftBar] : []),
                    api.v1.ui.part.column({
                        id: "chat-sim-input-dock",
                        style: { width: "100%", paddingTop: "6px", gap: _isTouch ? "8px" : "6px", boxSizing: "border-box" },
                        content: [
                            _composerInputPart,
                            api.v1.ui.part.row({
                                id: "chat-sim-input-row",
                                style: { width: "100%", alignItems: "center", gap: "4px", flexWrap: "nowrap", margin: "0", boxSizing: "border-box" },
                                content: [
                                    emojiOverlayBtn,
                                    ...(!_openCall ? [paperclipBtn] : []),
                                    ..._modeChipContent,
                                    api.v1.ui.part.text({ text: "", style: { flexGrow: "1", minWidth: "2px", margin: "0" } }),
                                    ...footerRowContent
                                ]
                            })
                        ]
                    })
                ]}),
                ...(await buildTouchQuickSwitcherBar("Messenger"))
            ]
        })
    ];
}

// Entry point for all UI redraws: runs migration, resolves typing state,
// then opens the main window with either the contact list or conversation view.
// 9.1.11: redraws can overlap (two fast taps), and the earlier one can finish last.
// It then showed old data over the new. So a redraw that started before the one on
// the screen does not open its window.
let _chatRenderStarted = 0;
let _chatRenderShown = 0;
async function renderChatWindow(contactId: string | null, isTyping: boolean = false) {
    const _renderNo = ++_chatRenderStarted;
    if (!_altRecoveryChecked) await recoverInterruptedAltReply();
    await notifyActiveExternalAppOnLeave(contactId || "contacts");
    const _prevChatContactId = _activeChatContactId;
    await prepareChatRealismOnNavigation(_prevChatContactId, contactId);
    if (contactId === LOCATION_CHAT_ID) await syncLocationChat();
    // 9.1.11: the contact or group is gone: back to the list, not a screen with no buttons.
    if (contactId && !(await getChatState()).contacts.some(c => c.lorebookId === contactId)) {
        api.v1.ui.toast("This chat does not exist anymore.", { type: "info" });
        await renderChatWindow(null, false);
        return;
    }
    const _nextScreen = contactId ? contactId : "contacts";
    const _isScreenNavigation = _currentScreen !== _nextScreen;
    // 9.1.11: a redraw of the open screen is dropped when the player goes to another
    // screen while it is built. Going to a chat is never dropped.
    const _playerLeft = () => !_isScreenNavigation && _currentScreen !== _nextScreen;
    if (contactId !== null) {
        _activeChatContactId = contactId;
        if (_isScreenNavigation) {
            await clearNewMessageNoticeIfMatching(contactId);
        }
        const _cache = await getAppCache();
        if (_cache.lastConversation !== contactId) {
            _cache.lastConversation = contactId;
            await saveAppCache(_cache);
        }
    } else {
        _activeChatContactId = null;
    }
    await ensureLegacyMigrationCheckedOnce();
    // Sync runtime flag from persisted prefs
    const _rwPrefs = await getPrefs();
    allowContactMessageEdit = (_rwPrefs as any).enableEdit === true;
    _enableSwipe = (_rwPrefs as any).enableSwipe !== false; // default true
    // If not explicitly typing, check persistent flag so rerenders during generation show the indicator
    // 9.1.11: only while a reply is made. The flag survives a page reload, and then the dots never went away.
    if (!isTyping && contactId && isGeneratingChat) {
        const typingFor = ((await getAppCache()).chat_sim_typing_for) as string | null;
        if (typingFor === contactId) isTyping = true;
    }
    let windowContent: UIPart[];
    try {
        const view = contactId ? await getConversationView(contactId, isTyping) : await getContactListView();
        windowContent = Array.isArray(view) ? view : [view];
    } catch(e) {
        api.v1.error("renderChatWindow: view build failed:", e);
        if (await stepBackOlderLoad(contactId)) return;
        windowContent = [api.v1.ui.part.text({ text: "⚠️ Error loading view. Please try again.", style: { color: "#ff6b6b", padding: "20px", textAlign: "center" } })];
    }
    const _bridgeParts = [await bridgeKeepPngPart(), await bridgeFitWindowPart(), await bridgeUpdateReposPart(), await bridgePhoneVersionsPart()];
    await loadUiStripIds();
    // Before the "take" calls: they hand out their parts only once.
    if (_renderNo < _chatRenderShown || _playerLeft()) return;
    _chatRenderShown = _renderNo;
    const _pendingRefSync = takePendingImageReferencesBridgeSyncPart(true);
    if (_pendingRefSync) windowContent = [_pendingRefSync, ...windowContent];
    const _pendingPurgePart = takePendingBridgeImagePurgePart(true);
    if (_pendingPurgePart) windowContent = [_pendingPurgePart, ...windowContent];
    // The adopt door lives on the messenger window, which is where images are
    // dropped in — it has to exist in the DOM before the bridge can write to it.
    windowContent = [...windowContent, buildFlexyAdoptDoor(), ...phoneCuePart(), requiredBridgePart(), ..._bridgeParts, ttsCuePart()];
    _currentScreen = contactId ? contactId : "contacts";
    const _messengerWindowOpts = {
        id: "chat-sim-main-window",
        title: "📱 Messenger",
        defaultWidth: 380,
        defaultHeight: 600,
        resizable: true,
        content: windowContent
    };
    try {
        registerPhoneWindowHandle(await api.v1.ui.window.open(sanitizeWindowOptions(_messengerWindowOpts, "messenger")), "chat-sim-main-window");
    } catch (e) {
        api.v1.error("renderChatWindow: window.open failed:", e, uiWindowStats(_messengerWindowOpts));
        diagnoseUiRefusal(_messengerWindowOpts, e);
        if (await isolateRefusedPart(_messengerWindowOpts)) { currentWindowId = "chat-sim-main-window"; _lastOlderLoad = null; return; }
        if (await stepBackOlderLoad(contactId)) return;
        await openMainPhoneWindow({
            id: "chat-sim-main-window",
            title: "📱 Messenger",
            defaultWidth: 380,
            defaultHeight: 600,
            resizable: true,
            content: [api.v1.ui.part.text({
                text: "⚠️ Messenger UI failed to load. Use Home, then reopen Messenger.",
                style: { color: "#ff6b6b", padding: "20px", textAlign: "center" }
            })]
        });
    }
    currentWindowId = "chat-sim-main-window";
    _lastOlderLoad = null;

    // One-shot flag reset: marker is emitted in this render and consumed by TM Bridge scan.
    if (contactId) {
        const _cache = await getAppCache();
        if (_cache.chat_sim_force_scroll_bottom && _cache.chat_sim_force_scroll_bottom[contactId]) {
            _cache.chat_sim_force_scroll_bottom[contactId] = false;
            await saveAppCache(_cache);
        }
    }
    // Trigger background Scrollr activity when viewing contacts list
    if (!contactId) {
        triggerBackgroundScrollrActivity(2).catch(e => {});
    }
}


