// ── Outfits: Hook A provider registry ───────────────────────────────────────
function _normalizeOutfitMode(raw: unknown): ExtOutfitMode {
    if (raw === "override" || raw === "patch") return raw;
    return "default";
}

function _normalizeOutfitTier(raw: unknown): ExtOutfitTier {
    if (raw === "dressy" || raw === "cosplay" || raw === "intimate") return raw;
    return "everyday";
}

function _getOutfitProviderPriority(providerId: string, snap?: ExtOutfitSnapshot | null): number {
    // 9.1.5: Core's story layer is never registered, so its priority is fixed here.
    if (providerId === NARRATIVE_SYNC_PROVIDER_ID) return _narrativeOverridesProvider ? NARRATIVE_SYNC_PRIORITY : NARRATIVE_SYNC_PRIORITY_BELOW;
    const reg = outfitProviders.get(providerId);
    if (reg && typeof reg.priority === "number" && isFinite(reg.priority)) {
        return reg.priority;
    }
    if (snap && typeof snap.priority === "number" && isFinite(snap.priority)) {
        return snap.priority;
    }
    return 60;
}

function _setCachedOutfitSnapshot(snap: ExtOutfitSnapshot): void {
    let charMap = _outfitSnapshotCache.get(snap.characterId);
    if (!charMap) {
        charMap = new Map<string, ExtOutfitSnapshot>();
        _outfitSnapshotCache.set(snap.characterId, charMap);
    }
    charMap.set(snap.providerId, snap);
}

function _deleteCachedOutfitSnapshot(characterId: string, providerId: string): boolean {
    const charMap = _outfitSnapshotCache.get(characterId);
    if (!charMap) return false;
    const deleted = charMap.delete(providerId);
    if (charMap.size === 0) {
        _outfitSnapshotCache.delete(characterId);
    }
    return deleted;
}

function _normalizeOutfitSlotDetails(raw: unknown): ExtOutfitSlotDetail[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const out: ExtOutfitSlotDetail[] = [];
    for (const entry of raw.slice(0, 16)) {
        if (!entry || typeof entry !== "object") continue;
        const label = typeof (entry as any).label === "string" ? (entry as any).label.trim().slice(0, 40) : "";
        const text = typeof (entry as any).text === "string" ? (entry as any).text.trim().slice(0, 240) : "";
        if (!label || !text) continue;
        out.push((entry as any).intimate === true ? { label, text, intimate: true } : { label, text });
    }
    return out.length > 0 ? out : undefined;
}

function _slotDetailsKey(list?: ExtOutfitSlotDetail[]): string {
    return (list || []).map(d => `${d.label}:${d.text}:${d.intimate ? 1 : 0}`).join("|");
}

function _normalizeOutfitSnapshot(raw: any): ExtOutfitSnapshot | null {
    if (!raw || typeof raw !== "object") return null;
    const characterId = typeof raw.characterId === "string" ? raw.characterId.trim() : "";
    if (!characterId) return null;
    const providerId = typeof raw.providerId === "string" && raw.providerId.trim()
        ? raw.providerId.trim()
        : "external";
    const activeItemIds = Array.isArray(raw.activeItemIds)
        ? raw.activeItemIds.map((x: any) => String(x || "").trim()).filter(Boolean)
        : [];
    const priorityRaw = Number(raw.priority);
    const priority = (raw.priority !== undefined && raw.priority !== null && raw.priority !== "" && isFinite(priorityRaw))
        ? priorityRaw
        : undefined;
    const reason = typeof raw.reason === "string" ? raw.reason.trim() : "";
    const slotDetails = _normalizeOutfitSlotDetails(raw.slotDetails);
    return {
        providerId,
        characterId,
        mode: _normalizeOutfitMode(raw.mode),
        v5Tags: typeof raw.v5Tags === "string" ? raw.v5Tags.trim() : "",
        suppressTags: typeof raw.suppressTags === "string" ? raw.suppressTags.trim() : "",
        proseSummary: typeof raw.proseSummary === "string" ? raw.proseSummary.trim() : "",
        tier: _normalizeOutfitTier(raw.tier),
        activeItemIds,
        stickyAcrossApps: raw.stickyAcrossApps !== false,
        updatedAt: typeof raw.updatedAt === "number" && isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
        priority,
        reason,
        ...(slotDetails ? { slotDetails } : {}),
        ...(typeof raw.dayKey === "string" && raw.dayKey ? { dayKey: raw.dayKey } : {}),
        ...(raw.under && typeof raw.under === "object" && !raw.under.under ? { under: _normalizeOutfitSnapshot(raw.under) || undefined } : {}),
        ...(typeof raw.note === "string" && raw.note ? { note: raw.note.slice(0, 200) } : {})
    };
}

async function _hydrateOutfitSnapshotCache(): Promise<void> {
    if (_outfitSnapshotCacheHydrated) return;
    _outfitSnapshotCacheHydrated = true;
    try {
        const raw = await tryTempStorageGet(STORAGE_KEY_OUTFIT_SNAPSHOTS_TEMP);
        const parsed = _tryParseObjectLikeStorageValue(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            for (const key of Object.keys(parsed)) {
                const entry = (parsed as any)[key];
                if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
                // Legacy flat format: Record<characterId, ExtOutfitSnapshot>
                if (typeof entry.characterId === "string" && entry.characterId.trim()) {
                    const snap = _normalizeOutfitSnapshot(entry);
                    if (snap) _setCachedOutfitSnapshot(snap);
                    continue;
                }
                // Layered format (Hook A v1.5): Record<characterId, Record<providerId, ExtOutfitSnapshot>>
                for (const pid of Object.keys(entry)) {
                    const snap = _normalizeOutfitSnapshot(entry[pid]);
                    if (snap) _setCachedOutfitSnapshot(snap);
                }
            }
        }
    } catch { }
}

let _outfitPersistTimer: any = null;
function _schedulePersistOutfitSnapshotCache(): void {
    if (_outfitPersistTimer !== null) return;
    _outfitPersistTimer = api.v1.timers.setTimeout(() => {
        _outfitPersistTimer = null;
        void _persistOutfitSnapshotCache();
    }, 50);
}

function _outfitSnapEquivalent(a: ExtOutfitSnapshot | null, b: ExtOutfitSnapshot | null): boolean {
    if (!a || !b) return false;
    return a.providerId === b.providerId
        && a.mode === b.mode
        && a.v5Tags === b.v5Tags
        && a.suppressTags === b.suppressTags
        && a.proseSummary === b.proseSummary
        && a.tier === b.tier
        && a.stickyAcrossApps === b.stickyAcrossApps
        && (a.priority ?? 60) === (b.priority ?? 60)
        && (a.activeItemIds || []).join("|") === (b.activeItemIds || []).join("|")
        && _slotDetailsKey(a.slotDetails) === _slotDetailsKey(b.slotDetails);
}

async function _persistOutfitSnapshotCache(): Promise<void> {
    try {
        const record: Record<string, Record<string, ExtOutfitSnapshot>> = {};
        for (const [cid, charMap] of _outfitSnapshotCache.entries()) {
            if (!charMap || charMap.size === 0) continue;
            const inner: Record<string, ExtOutfitSnapshot> = {};
            for (const [pid, snap] of charMap.entries()) {
                inner[pid] = snap;
            }
            record[cid] = inner;
        }
        await tryTempStorageSet(STORAGE_KEY_OUTFIT_SNAPSHOTS_TEMP, record);
    } catch { }
    await recordNarrativeOutfitHistory();
}

// 9.1.11: NAIPhone's own outfit layers follow undo, redo and retry, like the clock does (see
// recordClockHistory). The layers are in temp storage, which does not. So each change also goes to
// history storage, and after an undo the layers of that history node come back.
const STORAGE_KEY_NARRATIVE_OUTFIT_HISTORY = "naiphone_narrative_outfits";
let _narrativeOutfitHistoryKey = "";
let _historyMoves = 0;   // counts undo, redo and retry, so an outfit read from before it is not used

function _narrativeLayers(): Record<string, ExtOutfitSnapshot> {
    const out: Record<string, ExtOutfitSnapshot> = {};
    for (const [cid, m] of _outfitSnapshotCache.entries()) {
        const l = m && m.get(NARRATIVE_SYNC_PROVIDER_ID);
        if (l) out[cid] = l;
    }
    return out;
}

async function recordNarrativeOutfitHistory(): Promise<void> {
    const layers = _narrativeLayers();
    const key = JSON.stringify(layers);
    if (key === _narrativeOutfitHistoryKey) return;
    try {
        await guardedHistoryStorageSet(STORAGE_KEY_NARRATIVE_OUTFIT_HISTORY, { layers });
        _narrativeOutfitHistoryKey = key;
    } catch { }
}

// Before a story generation: the layers at that point, for the undo of this generation.
async function ensureNarrativeOutfitHistory(): Promise<void> {
    await _hydrateOutfitSnapshotCache();
    let v: any = null;
    try { v = await guardedHistoryStorageGet(STORAGE_KEY_NARRATIVE_OUTFIT_HISTORY); } catch { return; }
    if (v && typeof v === "object" && v.layers) return;
    _narrativeOutfitHistoryKey = "";
    await recordNarrativeOutfitHistory();
}

async function restoreNarrativeOutfitsFromHistory(): Promise<void> {
    let v: any = null;
    _narrativeOutfitHistoryKey = "";
    try { v = await guardedHistoryStorageGet(STORAGE_KEY_NARRATIVE_OUTFIT_HISTORY); } catch { return; }
    if (!v || typeof v !== "object" || !v.layers || typeof v.layers !== "object") return;   // from before 9.1.11
    await _hydrateOutfitSnapshotCache();
    const now = _narrativeLayers();
    const changed: string[] = [];
    for (const cid of Array.from(new Set([...Object.keys(now), ...Object.keys(v.layers)]))) {
        if (JSON.stringify(now[cid] || null) === JSON.stringify(v.layers[cid] || null)) continue;
        const snap = v.layers[cid] ? _normalizeOutfitSnapshot(v.layers[cid]) : null;
        if (snap) _setCachedOutfitSnapshot({ ...snap, slotCoverage: validateOutfitSlotCoverage(snap.v5Tags || snap.proseSummary) });
        else _deleteCachedOutfitSnapshot(cid, NARRATIVE_SYNC_PROVIDER_ID);
        changed.push(cid);
    }
    _narrativeOutfitHistoryKey = JSON.stringify(_narrativeLayers());
    if (!changed.length) return;
    await _persistOutfitSnapshotCache();
    for (const cid of changed) await _broadcastOutfitInvalidated(cid, NARRATIVE_SYNC_PROVIDER_ID, "undo", Date.now());
}

async function _isContactAdultEligibleForIntimate(characterId: string): Promise<boolean> {
    try {
        const adultEnabled = (await getConfigValue("enable_adult_content")) === true;
        if (!adultEnabled) return false;
        return await isContactKnownAdult(characterId);
    } catch {
        return false;
    }
}

// 9.1.12: the members of a chat whose intimate outfit may go into the chat prompt: adult content on,
// known adult (age 18+ or "Treat as adult" on their character sheet), and nobody in the chat,
// the player included, is under 18.
async function chatMembersWithIntimateOutfitLine(memberIds: string[], personaId: string): Promise<Set<string>> {
    const none = new Set<string>();
    try {
        if ((await getConfigValue("enable_adult_content")) !== true) return none;
        const src = await loadAdultCheckSources();
        const everyone = Array.from(new Set([...memberIds, personaId])).filter(Boolean);
        if (everyone.some(id => readContactAges(id, src).under18)) return none;
        return new Set(memberIds.filter(id => isContactKnownAdultSync(id, src)));
    } catch {
        return none;
    }
}

async function _sendDirectHookMessage(targetScriptId: string, payload: Record<string, any>): Promise<void> {
    const msgApi = (api.v1 as any).messaging;
    if (!msgApi) return;
    const envelope = {
        ...payload,
        protocol: NAIPHONE_EXT_PROTOCOL,
        apiVersion: NAIPHONE_EXT_API_VERSION,
        extHooksVersion: EXT_HOOKS_VERSION,
        senderScriptId: getNaiphoneHostScriptId(),
        targetScriptId: targetScriptId || undefined
    };
    try {
        if (targetScriptId && typeof msgApi.send === "function") {
            await msgApi.send(targetScriptId, envelope);
            trackTraffic("out", targetScriptId, payload?.type);
            return;
        }
    } catch (e) {
        api.v1.error(`[ExtHooks] messaging.send failed (${String(payload && payload.type ? payload.type : "unknown")}): ${formatExtHostError(e)}`);
    }
    await sendToExternalScript(targetScriptId, envelope);
}

async function _broadcastHookMessage(payload: Record<string, any>): Promise<void> {
    const msgApi = (api.v1 as any).messaging;
    if (!msgApi) return;
    const topic = String(payload && payload.type ? payload.type : "");
    const envelope = {
        ...payload,
        protocol: NAIPHONE_EXT_PROTOCOL,
        apiVersion: NAIPHONE_EXT_API_VERSION,
        extHooksVersion: EXT_HOOKS_VERSION,
        senderScriptId: getNaiphoneHostScriptId()
    };
    if (topic === "naiphone:core:ready") {
        if (typeof msgApi.broadcast !== "function") return;
        try {
            await msgApi.broadcast(envelope);
            trackTraffic("out", TRAFFIC_ALL_APPS, topic);
        } catch (e) {
            api.v1.error(`[ExtHooks] messaging.broadcast failed (${topic}): ${formatExtHostError(e)}`);
        }
        return;
    }
    await dispatchBusEvent(topic, envelope, getNaiphoneHostScriptId(), true);
}

/**
 * Registers or refreshes an external outfit provider using sender script ID.
 * Replies via api.v1.messaging.send(fromScriptId, { type: "naiphone:provider:ack", ... }).
 */
async function registerOutfitProvider(fromScriptId: string, payload: any): Promise<ExtOutfitProviderRecord | null> {
    try {
        const scriptId = String((payload && payload.scriptId) || fromScriptId || "").trim();
        const providerId = String((payload && payload.providerId) || scriptId || "").trim();
        const capability = String((payload && payload.capability) || "outfit_provider").trim();
        if (!scriptId || !providerId) return null;
        const priorityRaw = Number(payload && payload.priority);
        const priority = isFinite(priorityRaw) ? priorityRaw : 60;
        const apiVersionRaw = payload && payload.apiVersion != null ? String(payload.apiVersion).trim() : "";
        const apiVersion = apiVersionRaw || EXT_HOOKS_VERSION;
        const record: ExtOutfitProviderRecord = {
            scriptId,
            providerId,
            capability,
            priority,
            apiVersion,
            registeredAt: Date.now(),
            handlesItems: !!(payload && payload.handlesItems === true)
        };
        outfitProviders.set(providerId, record);
        ensureBusKnownScript(scriptId);
        // Sync updated priority onto any cached snapshots owned by this provider
        for (const charMap of _outfitSnapshotCache.values()) {
            const existing = charMap.get(providerId);
            if (existing) existing.priority = priority;
        }
        await _sendDirectHookMessage(scriptId, {
            type: "naiphone:provider:ack",
            ok: true,
            coreScriptId: getNaiphoneHostScriptId(),
            extHooksVersion: EXT_HOOKS_VERSION,
            providerId,
            capability,
            priority
        });
        return record;
    } catch (e) {
        api.v1.error(`[ExtHooks] registerOutfitProvider failed: ${formatExtHostError(e)}`);
        return null;
    }
}

// 9.1.11: an app that leaves stops being an outfit provider, and its outfits go with it.
async function removeOutfitProvidersOfApp(appId: string, scriptId: string): Promise<void> {
    await _hydrateOutfitSnapshotCache();
    const ids = Array.from(outfitProviders.values())
        .filter(p => p.providerId === appId || (!!scriptId && p.scriptId === scriptId))
        .map(p => p.providerId);
    const changed: { characterId: string; providerId: string }[] = [];
    for (const providerId of ids) {
        outfitProviders.delete(providerId);
        for (const characterId of Array.from(_outfitSnapshotCache.keys())) {
            if (_deleteCachedOutfitSnapshot(characterId, providerId)) changed.push({ characterId, providerId });
        }
    }
    if (!changed.length) return;
    await _persistOutfitSnapshotCache();
    for (const c of changed) await _broadcastOutfitInvalidated(c.characterId, c.providerId, "unregister", Date.now());
}

async function _broadcastOutfitInvalidated(
    characterId: string,
    changedProviderId: string,
    reason: string,
    updatedAt: number
): Promise<void> {
    const effective = await resolveEffectiveOutfit(characterId, {
        appId: "core",
        allowIntimate: true,
        allowLiveQuery: false
    });
    await _broadcastHookMessage({
        type: "naiphone:outfit:invalidated",
        characterId,
        source: effective.source,
        providerId: changedProviderId,
        changedProviderId,
        reason: reason || "sync",
        effectiveProviderId: effective.providerId || "",
        effectiveMode: effective.mode,
        effectiveProse: effective.proseSummary || "",
        effectiveV5Tags: effective.v5Tags || "",
        appliedProviders: effective.appliedProviders || [],
        updatedAt
    });
}

/**
 * Validates and caches an outfit snapshot pushed by a registered provider
 * inside the layered (characterId -> providerId) registry.
 * Writes to memory + api.v1.tempStorage, then broadcasts enriched "naiphone:outfit:invalidated".
 */
async function upsertOutfitSnapshot(
    fromScriptId: string,
    payload: any,
    opts?: { deferPersist?: boolean; suppressBroadcast?: boolean }
): Promise<ExtOutfitSnapshot | null> {
    try {
        await _hydrateOutfitSnapshotCache();
        const snap = _normalizeOutfitSnapshot(payload);
        if (!snap) return null;
        if (fromScriptId && !outfitProviders.has(snap.providerId)) {
            outfitProviders.set(snap.providerId, {
                scriptId: fromScriptId,
                providerId: snap.providerId,
                capability: "outfit_provider",
                priority: typeof snap.priority === "number" && isFinite(snap.priority) ? snap.priority : 60,
                apiVersion: EXT_HOOKS_VERSION,
                registeredAt: Date.now()
            });
            ensureBusKnownScript(fromScriptId);
        }
        snap.priority = _getOutfitProviderPriority(snap.providerId, snap);
        const charMap = _outfitSnapshotCache.get(snap.characterId);
        const prevSnap = charMap ? (charMap.get(snap.providerId) || null) : null;
        const isClear = snap.mode === "default" && !snap.v5Tags && !snap.proseSummary;
        const clearsNarrative = snap.providerId !== NARRATIVE_SYNC_PROVIDER_ID && _isOverrideClearingReason(payload)
            && !!(charMap && charMap.has(NARRATIVE_SYNC_PROVIDER_ID));
        if (isClear && !prevSnap && !clearsNarrative) return snap;
        if (!isClear && prevSnap && _outfitSnapEquivalent(prevSnap, snap) && !clearsNarrative) {
            prevSnap.updatedAt = snap.updatedAt;
            return prevSnap;
        }
        snap.slotCoverage = validateOutfitSlotCoverage(snap.v5Tags || snap.proseSummary);
        if (isClear) {
            _deleteCachedOutfitSnapshot(snap.characterId, snap.providerId);
        } else {
            _setCachedOutfitSnapshot(snap);
        }
        // 9.1.5: a manual equip/reset in a wardrobe app beats the story's layer.
        if (snap.providerId !== NARRATIVE_SYNC_PROVIDER_ID && _isOverrideClearingReason(payload)) {
            _deleteCachedOutfitSnapshot(snap.characterId, NARRATIVE_SYNC_PROVIDER_ID);
        }
        _schedulePersistOutfitSnapshotCache();
        if (!opts || !opts.suppressBroadcast) {
            await _broadcastOutfitInvalidated(snap.characterId, snap.providerId, snap.reason || "sync", snap.updatedAt);
        }
        return snap;
    } catch (e) {
        api.v1.error(`[ExtHooks] upsertOutfitSnapshot failed: ${formatExtHostError(e)}`);
        return null;
    }
}

async function upsertOutfitSnapshotBatch(fromScriptId: string, payload: any): Promise<void> {
    const list = Array.isArray(payload && payload.snapshots) ? payload.snapshots : [];
    for (let i = 0; i < list.length; i++) {
        await upsertOutfitSnapshot(fromScriptId, list[i], { deferPersist: true });
    }
    _schedulePersistOutfitSnapshotCache();
}

/**
 * Clears one character's (or all) cached outfit layers owned by a specific provider
 * without disturbing lower or higher priority providers, then broadcasts invalidation.
 */
async function clearOutfitSnapshot(fromScriptId: string, payload?: any): Promise<{ ok: boolean; clearedIds: string[] }> {
    try {
        await _hydrateOutfitSnapshotCache();
        const cid = typeof (payload && payload.characterId) === "string" ? payload.characterId.trim() : "";
        const providerId = typeof (payload && payload.providerId) === "string" && payload.providerId.trim()
            ? payload.providerId.trim()
            : (fromScriptId || "external");
        const reason = typeof (payload && payload.reason) === "string" && payload.reason.trim()
            ? payload.reason.trim()
            : "clear";
        const clearedIds: string[] = [];
        // 9.1.5: a wardrobe reset by the user also drops the story's layer for those characters.
        const dropNarrative = providerId !== NARRATIVE_SYNC_PROVIDER_ID && _isOverrideClearingReason(payload);
        if (cid && cid !== "__all__") {
            const a = _deleteCachedOutfitSnapshot(cid, providerId);
            const b = dropNarrative && _deleteCachedOutfitSnapshot(cid, NARRATIVE_SYNC_PROVIDER_ID);
            if (a || b) {
                clearedIds.push(cid);
            }
        } else {
            for (const [k, charMap] of Array.from(_outfitSnapshotCache.entries())) {
                if (charMap && charMap.has(providerId)) {
                    if (_deleteCachedOutfitSnapshot(k, providerId)) {
                        if (dropNarrative) _deleteCachedOutfitSnapshot(k, NARRATIVE_SYNC_PROVIDER_ID);
                        clearedIds.push(k);
                    }
                }
            }
        }
        await _persistOutfitSnapshotCache();
        const now = Date.now();
        if (clearedIds.length > 0) {
            for (const id of clearedIds) {
                await _broadcastOutfitInvalidated(id, providerId, reason, now);
            }
        }
        return { ok: true, clearedIds };
    } catch (e) {
        api.v1.error(`[ExtHooks] clearOutfitSnapshot failed: ${formatExtHostError(e)}`);
        return { ok: false, clearedIds: [] };
    }
}

