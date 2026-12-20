// ============================================================================
// Background: off-screen activity
// ============================================================================
//
// V8 has its own background activity, but it fires from inside the app — every
// trigger sits in a UI path, so the world moves while you are looking at it.
//
// This is the other half: activity driven by STORY generation hooks, so
// messages and posts arrive after you write prose, with the phone shut. The two
// are complementary and do not collide; V8 registers onBeforeContextBuild and
// nothing else, and these add the other three.
//
// V8's context budgeting is used in place of DrYesman's — it allocates per
// thread rather than trimming one blob, and running both would mean two systems
// cutting the same context.


type UserStoryGenerationTrack = {
    previousGenerationNodeId?: number;
    sawResponse: boolean;
    sawFinalResponse: boolean;
};

let _backgroundActivityCheckRunning = false;

const _userStoryGenerations = new Map<string, UserStoryGenerationTrack>();

function isPhoneWindowClosed(): boolean {
    if (!_phoneWindowHandle) return true;
    try {
        return _phoneWindowHandle.isClosed();
    } catch {
        return true;
    }
}

// The closed-phone rate lives here. Without it the port would trigger activity
// but always at the open-phone rate, which is the feature's whole point.
function getBackgroundTriggerChance(prefs: UserPrefs, probabilityFactor: number, activityRate: number): number {
    const useClosedRate = isPhoneWindowClosed() && prefs.useClosedPhoneBaseRate === true;
    const baseRate = useClosedRate
        ? normalizeBackgroundBaseRate(prefs.closedPhoneBaseRate)
        : prefs.useCustomBackgroundBaseRate === true
            ? normalizeBackgroundBaseRate(prefs.backgroundBaseRate)
            : 10;
    return Math.min(100, baseRate * (probabilityFactor / 2) * (activityRate / 100));
}

async function maybeRunBackgroundActivity(probabilityFactor: number, historyNodeId?: number): Promise<void> {
    if (_backgroundActivityCheckRunning) return;

    _backgroundActivityCheckRunning = true;
    try {
        // Roll against the rate first, using the closed-phone rate when the
        // window is shut. V8's own triggers do their own probability work for
        // in-app activity; this gate is what makes the OFF-screen path respect
        // the rate the user set for it.
        const _bgPrefs = await getPrefs();
        const _bgAdult = await readAdultContentEnabled();
        // V8 keeps a rate per app rather than one global rate. The off-screen
        // gate uses the highest of the enabled ones: if any app is set to be
        // busy, the phone should still be capable of moving while shut.
        const _activeRates: number[] = [];
        if ((_bgPrefs as any).messengerActivity !== false) _activeRates.push(normalizeActivityRate((_bgPrefs as any).messengerActivityRate));
        if (!NAIPHONE_LITE && (_bgPrefs as any).enableScrollrActivity !== false) _activeRates.push(normalizeActivityRate((_bgPrefs as any).scrollrActivityRate));
        if (!NAIPHONE_LITE && _bgAdult && (_bgPrefs as any).enableLustronActivity !== false) _activeRates.push(normalizeActivityRate((_bgPrefs as any).lustronActivityRate));
        const _extPlayerEligible = await getPlayerActivityEligibleExternalApps(_bgAdult, _bgPrefs);
        for (const item of _extPlayerEligible) _activeRates.push(item.rate);
        if (getBackgroundEligibleExternalApps(_bgAdult).length > 0) _activeRates.push(100);
        if (_activeRates.length === 0) return;
        const _rate = Math.max(..._activeRates);
        const _chance = getBackgroundTriggerChance(_bgPrefs, probabilityFactor, _rate);
        if (Math.random() * 100 >= _chance) return;

        // Myrmex's trigger is kept in place of DrYesman's: it is the more
        // developed of the two and knows about Lustron. It takes only the
        // probability and reports nothing back, so the event-shaped
        // notification DrYesman built cannot be fed from here — V8 surfaces its
        // own activity instead. What this port adds is the TRIGGER: the phone
        // now moves after a story generation, with the window shut.
        // This already picks between Messenger, Scrollr and Lustron; calling
        // Messenger again gave it two rolls per story action (8.71.0).
        await triggerBackgroundScrollrActivity(probabilityFactor);
    } catch (e) {
        if (enableDebug) api.v1.error("Background activity failed:", e);
    } finally {
        _backgroundActivityCheckRunning = false;
    }
}

function normalizeBackgroundBaseRate(raw: unknown): number {
    const n = typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : 10;
    return Math.max(1, Math.min(100, n));
}


async function onGenerationEndBackgroundHook(params: {
    continuityId: string;
}): Promise<void> {
    const tracked = _userStoryGenerations.get(params.continuityId);
    if (!tracked) return;
    _userStoryGenerations.delete(params.continuityId);

    let generationNodeId: number | undefined;
    try {
        generationNodeId = await api.v1.document.history.mostRecentGenerationNodeId();
    } catch {
        void markStoryPlixNoteUsed().catch(() => { });
        return;
    }

    // onGenerationEnd also fires for cancellations. Require a new generation node,
    // and where response hooks are available, require the final response as well.
    if (generationNodeId === undefined || generationNodeId === tracked.previousGenerationNodeId) return;
    if (tracked.sawResponse && !tracked.sawFinalResponse) return;
    try { await markStoryPlixNoteUsed(); } catch { }

    // 9.1.5: story clothing changes → narrative_sync layer. Not awaited, so a
    // slow extractor never holds up background activity.
    void runStoryNarrativeOutfitScan(generationNodeId).catch(e => api.v1.error("[NarrativeOutfit] story scan failed:", e));
    void storyArcAfterStoryGeneration().catch(() => { });
    await maybeRunBackgroundActivity(2, generationNodeId);
}

async function onGenerationRequestedBackgroundHook(params: {
    continuityId: string;
    scriptInitiated: boolean;
}): Promise<void> {
    if (params.scriptInitiated) return;
    try {
        _userStoryGenerations.set(params.continuityId, {
            previousGenerationNodeId: await api.v1.document.history.mostRecentGenerationNodeId(),
            sawResponse: false,
            sawFinalResponse: false
        });
    } catch {}
    try { await ensureNarrativeStoryCursor(); } catch {}
    try { await ensureNarrativeOutfitHistory(); } catch {}
}

function onResponseBackgroundHook(params: {
    continuityId: string;
    final: boolean;
}): void {
    const tracked = _userStoryGenerations.get(params.continuityId);
    if (!tracked) return;
    tracked.sawResponse = true;
    if (params.final) tracked.sawFinalResponse = true;
}

