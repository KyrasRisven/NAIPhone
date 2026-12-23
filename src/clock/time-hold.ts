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
    _timeHold = { appId, label: app.label, movableIds, narrateInPerson, startedAt: _timeHold ? _timeHold.startedAt : Date.now() };
    await announceTimeHold(appId, "app");
    return "";
}

// appId "" releases any hold (the player's button in Clock Settings).
async function releaseTimeHold(appId: string, reason: "app" | "player" | "app_left" = "app"): Promise<boolean> {
    if (!_timeHold || (appId && _timeHold.appId !== appId)) return false;
    const was = _timeHold.appId;
    _timeHold = null;
    await announceTimeHold(was, reason);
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
