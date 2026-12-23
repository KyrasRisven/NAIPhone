// ── Clock: time hold ────────────────────────────────────────────────────────
// 9.1.12 (API 1.19): an app can stop time on the phone (holdTime, releaseTime). ZWRD uses it.
// While time is held:
//   - advanceClock does nothing, so no clock tick goes out and apps that follow the clock wait too.
//     The player can still set the clock by hand in Clock Settings.
//   - no background activity rolls
//   - a character who is not in movableIds writes nothing. The player's messages to them stay in
//     the chat without a reply.
// The hold is only in memory. The app keeps its own state and asks for the hold again after
// app:registered. So a hold cannot outlive the app that made it: a reload without the app ends it.
type TimeHold = { appId: string; label: string; movableIds: string[]; narrateInPerson: boolean; startedAt: number };
let _timeHold: TimeHold | null = null;

type ThawReportEntry = { characterId: string; summary: string; severity?: number; climaxCount?: number };
type PendingThawState = { summaries: string[]; atMs: number; remainingTurns: number; maxClimaxCount: number };
const _thawCollectBuffers = new Map<string, ThawReportEntry[]>();
const _pendingThawByChar = new Map<string, PendingThawState>();
const _heldContactsDuringStop = new Set<string>();

function recordThawReport(fromScriptId: string, data: any): void {
    const reqId = String(data?.requestId || "");
    const buf = _thawCollectBuffers.get(reqId);
    if (!buf || !Array.isArray(data?.entries)) return;
    for (const raw of (data.entries as any[]).slice(0, 60)) {
        const cid = String(raw?.characterId || "").trim();
        const summary = String(raw?.summary || "").trim().slice(0, 400);
        if (!cid || !summary) continue;
        const severity = typeof raw?.severity === "number" && isFinite(raw.severity) ? raw.severity : 1;
        const climaxCount = typeof raw?.climaxCount === "number" && isFinite(raw.climaxCount) ? Math.max(0, Math.trunc(raw.climaxCount)) : 0;
        buf.push({ characterId: cid, summary, severity, climaxCount });
    }
}

async function getPendingThawContextBlock(characterIds?: string[]): Promise<string> {
    const now = Date.now();
    for (const [k, v] of _pendingThawByChar.entries()) {
        if (now - v.atMs > 15 * 60 * 1000 || v.remainingTurns <= 0) _pendingThawByChar.delete(k);
    }
    if (_pendingThawByChar.size === 0) return "";
    const filter = characterIds && characterIds.length ? new Set(characterIds) : null;
    const sections: string[] = [];
    for (const [cid, v] of _pendingThawByChar.entries()) {
        if (filter && !filter.has(cid)) continue;
        if (!v.summaries.length) continue;
        const displayName = (await resolveDisplayName(cid)) || cid;
        sections.push(`- ${displayName}: ${v.summaries.join(" ")}`);
    }
    if (!sections.length) return "";
    return `[ SUDDEN CHANGES ON TIME RESUME ]\n${sections.join("\n")}\nAll of these changes hit each affected character simultaneously in a single instant as time resumes.`;
}

function consumePendingThawFor(characterIds?: string[]): void {
    const ids = characterIds ? characterIds : Array.from(_pendingThawByChar.keys());
    for (const cid of ids) {
        const cur = _pendingThawByChar.get(cid);
        if (!cur) continue;
        cur.remainingTurns -= 1;
        if (cur.remainingTurns <= 0) _pendingThawByChar.delete(cid);
    }
}

async function collectAndTriggerThawReaction(prevHold: TimeHold): Promise<void> {
    const scripts = await _scriptsThatHandle("handlesTimeThaw");
    if (scripts.length > 0) {
        const requestId = `thaw_${Date.now()}_${api.v1.random.int(1000, 9999)}`;
        _thawCollectBuffers.set(requestId, []);
        await askScriptsAndWait(scripts, requestId, () => {
            for (const s of scripts) {
                void _sendDirectHookMessage(s, { type: "naiphone:time:thawCollect", requestId, prevHold, updatedAt: Date.now() });
            }
        }, 1500);
        const collected = _thawCollectBuffers.get(requestId) || [];
        _thawCollectBuffers.delete(requestId);
        const now = Date.now();
        for (const e of collected) {
            let cur = _pendingThawByChar.get(e.characterId);
            if (!cur) {
                cur = { summaries: [], atMs: now, remainingTurns: 2, maxClimaxCount: 0 };
                _pendingThawByChar.set(e.characterId, cur);
            }
            cur.atMs = now;
            cur.remainingTurns = 2;
            if (cur.summaries.indexOf(e.summary) === -1) cur.summaries.push(e.summary);
            if ((e.climaxCount || 0) > cur.maxClimaxCount) cur.maxClimaxCount = e.climaxCount || 0;
        }
    }

    const state = await getChatState();
    const me = state.currentPersonaId;
    const movableSet = new Set(prevHold.movableIds || []);
    const affectedIds = Array.from(new Set([..._pendingThawByChar.keys(), ..._heldContactsDuringStop]))
        .filter(id => id && id !== me && !movableSet.has(id));
    _heldContactsDuringStop.clear();

    if (affectedIds.length > 0) {
        const byCharacterId: Record<string, string[]> = {};
        for (const id of affectedIds) {
            const p = _pendingThawByChar.get(id);
            byCharacterId[id] = p ? [...p.summaries] : [];
        }
        await _broadcastHookMessage({ type: "naiphone:time:thawSummary", byCharacterId, updatedAt: Date.now() });
    }
    if (affectedIds.length === 0 || anyGenerationInProgress()) return;

    // Priority 1: Live Streamr stream with an affected streamer or guest.
    try {
        const stream = await getActiveStreamState();
        if (stream && !stream.isPlayerHost && !stream.endedByStreamer) {
            const streamChars = [stream.streamerId, ...(stream.guestIds || [])].filter(id => affectedIds.indexOf(id) !== -1);
            if (streamChars.length > 0) {
                const charId = streamChars[0];
                const summary = _pendingThawByChar.get(charId)?.summaries.join(" ") || "Everything that happened during stopped time hits all at once.";
                await _broadcastHookMessage({
                    type: "naiphone:time:thawReaction",
                    targetType: "stream",
                    streamId: stream.streamId,
                    characterId: charId,
                    summary,
                    visibleToPlayer: true,
                    updatedAt: Date.now()
                });
                consumePendingThawFor(streamChars);
                await _broadcastHookMessage({ type: "naiphone:time:thawReacted", contactIds: streamChars, updatedAt: Date.now() });
                return;
            }
        }
    } catch { }

    // Priority 2: Visible / active Messenger chat.
    const visibleIds = new Set<string>();
    try {
        if (state.contacts.some(c => c.lorebookId === LOCATION_CHAT_ID)) {
            await syncLocationChat();
            const locMembers = (await getChatState()).contacts.find(c => c.lorebookId === LOCATION_CHAT_ID)?.memberIds || [];
            for (const id of affectedIds) {
                if (locMembers.indexOf(id) !== -1) visibleIds.add(id);
            }
        }
    } catch { }
    for (const id of affectedIds) {
        if (visibleIds.has(id)) continue;
        try {
            if (await getChatChannel(id, getThreadId(me, id, false)) === "in_person") visibleIds.add(id);
        } catch { }
    }

    let targetContactId = "";
    if (_currentScreen && affectedIds.indexOf(_currentScreen) !== -1) {
        targetContactId = _currentScreen;
    } else if (_currentScreen === LOCATION_CHAT_ID && visibleIds.size > 0) {
        targetContactId = LOCATION_CHAT_ID;
    } else if (visibleIds.size > 1 && state.contacts.some(c => c.lorebookId === LOCATION_CHAT_ID)) {
        targetContactId = LOCATION_CHAT_ID;
    } else if (visibleIds.size > 0) {
        const ranked = Array.from(visibleIds).sort((a, b) => (_pendingThawByChar.get(b)?.maxClimaxCount || 0) - (_pendingThawByChar.get(a)?.maxClimaxCount || 0));
        const pick = ranked[0];
        try {
            targetContactId = (await getChatChannel(pick, getThreadId(me, pick, false)) === "in_person") ? pick
                : (state.contacts.some(c => c.lorebookId === LOCATION_CHAT_ID) ? LOCATION_CHAT_ID : pick);
        } catch {
            targetContactId = pick;
        }
    }
    if (!targetContactId) return;

    const canSee = targetContactId === LOCATION_CHAT_ID || visibleIds.has(targetContactId);
    const targetAffectedIds = targetContactId === LOCATION_CHAT_ID ? Array.from(visibleIds) : [targetContactId];
    await insertBlurbMessage(targetContactId, "Time moves again. Everything that happened during the stop hits all at once in a single instant.", "Time", true, false, false);
    const directive = canSee
        ? "[ React immediately to ALL sudden changes hitting you at once in this single instant (physical sensations, clothing changes, and location changes). Express your reaction BOTH in spoken voice/dialogue AND with vivid third-person physical action narration inside \u27ea \u27eb (posture, stumbling or collapsing, expression, checking missing or changed clothes, trembling, looking around), because the other person can see you right now. ]"
        : "[ React immediately to ALL sudden changes hitting you at once in this single instant (physical sensations, clothing changes, and location changes). ]";
    void generateChatReply(
        targetContactId,
        null,
        false,
        false,
        undefined,
        async () => {
            consumePendingThawFor(targetAffectedIds);
            await _broadcastHookMessage({ type: "naiphone:time:thawReacted", contactIds: Array.from(new Set([targetContactId, ...targetAffectedIds])), updatedAt: Date.now() });
        },
        directive
    );
}

function canActInTimeHold(characterId: string): boolean {
    return !_timeHold || _timeHold.movableIds.indexOf(characterId) !== -1;
}

function timeHoldInfo(): Record<string, any> | null {
    return _timeHold ? { ..._timeHold, movableIds: [..._timeHold.movableIds] } : null;
}

// For the buttons that skip time. True (with a message) when time is held.
function timeHoldBlocksSkip(): boolean {
    if (!_timeHold) return false;
    api.v1.ui.toast(`Time is stopped (${_timeHold.label}). Let it move again first.`, { type: "info" });
    return true;
}

async function announceTimeHold(appId: string, reason: "app" | "player" | "app_left"): Promise<void> {
    await _broadcastHookMessage({ type: "naiphone:time:holdChanged", held: !!_timeHold, appId, hold: timeHoldInfo(), reason, updatedAt: Date.now() });
    // 9.1.12: emit a Hook B sync tick so clock_bus subscribers see clock.held and timeHold automatically.
    try {
        const st = await getChatState();
        const prefs = await getPrefs();
        const ts = computeWorldTimestampMinutes(st.virtualClock, prefs);
        await emitClockTick(ts, ts, "sync", st.virtualClock, prefs);
    } catch { }
    // The clock in the status bar shows the hold. The app draws its own screen itself.
    if (currentWindowId === "chat-sim-main-window" && !_currentScreen.startsWith("ext:") && !anyGenerationInProgress()) await rerenderCurrentPhoneScreen();
}

// Returns an error text, or "".
async function holdTime(appId: string, movable: any, narrateInPerson: boolean = true): Promise<string> {
    const app = _externalApps.get(appId);
    if (!app) return "Only a registered app can hold time";
    if (_timeHold && _timeHold.appId !== appId) return `Time is already held by ${_timeHold.label}`;
    const movableIds = Array.from(new Set((Array.isArray(movable) ? movable : []).map(x => String(x || "").trim()).filter(Boolean))).slice(0, 200);
    if (_timeHold && _timeHold.movableIds.join("\n") === movableIds.join("\n") && _timeHold.narrateInPerson === narrateInPerson) return "";
    if (!_timeHold) {
        _heldContactsDuringStop.clear();
        _pendingThawByChar.clear();
    }
    _timeHold = { appId, label: app.label, movableIds, narrateInPerson, startedAt: _timeHold ? _timeHold.startedAt : Date.now() };
    await announceTimeHold(appId, "app");
    return "";
}

// appId "" releases any hold (the player's button in Clock Settings).
async function releaseTimeHold(appId: string, reason: "app" | "player" | "app_left" = "app"): Promise<boolean> {
    if (!_timeHold || (appId && _timeHold.appId !== appId)) return false;
    const prev = _timeHold;
    const was = prev.appId;
    _timeHold = null;
    await announceTimeHold(was, reason);
    if (reason !== "app_left") {
        try { await collectAndTriggerThawReaction(prev); } catch (e) { api.v1.error("[TimeHold] thaw coordinator failed:", e); }
    }
    return true;
}

// What generateChatReply does while time is held:
//   "go" = as normal, "quiet" = save the player's message with no reply, "narrate" = narrate the frozen scene, "stop" = nothing.
async function timeHoldGate(contactId: string, userMessage: string | null, quietCall: boolean, kind: "text" | "do" | "narrate" = "text"): Promise<"go" | "quiet" | "narrate" | "stop"> {
    if (!_timeHold) return "go";
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return "go";
    const me = state.currentPersonaId;
    // A speaker that somebody chose must be able to move. Else one member of the group is enough.
    const speakers = !contact.isGroup ? [contactId]
        : _forcedGenSenderId ? [_forcedGenSenderId] : (contact.memberIds || []).filter(id => id !== me);
    const frozenSpeakers = speakers.filter(id => !canActInTimeHold(id));
    if (!speakers.length || speakers.some(canActInTimeHold)) {
        if (userMessage !== null && frozenSpeakers.length > 0 && !(userMessageRequestsPersonaRegen(userMessage) || userMessageRequestsPersonaReply(userMessage))) {
            for (const fid of frozenSpeakers) _heldContactsDuringStop.add(fid);
            await _broadcastHookMessage({
                type: "naiphone:time:messageHeld",
                contactId,
                threadId: getThreadId(me, contactId, !!contact.isGroup),
                displayName: contact.displayName,
                isGroup: !!contact.isGroup,
                personaId: me,
                presentIds: frozenSpeakers,
                kind,
                partial: true,
                emitsPassage: true,
                updatedAt: Date.now()
            });
        }
        return "go";
    }
    // "me:" and "re:" write the player's own line, so no frozen character speaks.
    if (userMessage && (userMessageRequestsPersonaRegen(userMessage) || userMessageRequestsPersonaReply(userMessage))) return "go";
    if (userMessage === null) {
        if (!quietCall) api.v1.ui.toast(`${contact.isGroup ? "Everyone here" : contact.displayName} is frozen in time.`, { type: "info" });
        return "stop";
    }
    const threadId = getThreadId(me, contactId, !!contact.isGroup);
    const isInPerson = contactId === LOCATION_CHAT_ID || (!contact.isGroup && (await getChatChannel(contactId, threadId)) === "in_person");
    const shouldNarrate = _timeHold.narrateInPerson !== false && isInPerson;
    const emitsPassage = shouldNarrate || (kind !== "text" && roleplayOn(contact));
    for (const fid of frozenSpeakers) _heldContactsDuringStop.add(fid);
    await _broadcastHookMessage({
        type: "naiphone:time:messageHeld",
        contactId,
        threadId,
        displayName: contact.displayName,
        isGroup: !!contact.isGroup,
        personaId: me,
        presentIds: frozenSpeakers,
        kind,
        partial: false,
        emitsPassage,
        updatedAt: Date.now()
    });
    return shouldNarrate ? "narrate" : "quiet";
}
