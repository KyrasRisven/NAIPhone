// ── Location: Hook D providers ──────────────────────────────────────────────

function _normalizeLocationMode(raw: any): ExtLocationMode {
    const s = String(raw || "").trim().toLowerCase();
    if (s === "override" || s === "patch" || s === "default") return s;
    return "override";
}

function _normalizeLocationIndoorOutdoor(raw: any): ExtLocationIndoorOutdoor {
    const s = String(raw || "").trim().toLowerCase();
    if (s === "indoors" || s === "indoor") return "indoors";
    if (s === "outdoors" || s === "outdoor") return "outdoors";
    return "";
}

function _normalizeLocationSnapshot(raw: any): ExtLocationSnapshot | null {
    if (!raw || typeof raw !== "object") return null;
    const characterId = typeof raw.characterId === "string" ? raw.characterId.trim() : "";
    if (!characterId) return null;
    const providerId = typeof raw.providerId === "string" && raw.providerId.trim()
        ? raw.providerId.trim()
        : "external";
    const locationId = typeof raw.locationId === "string" ? raw.locationId.trim() : "";
    const locationName = typeof raw.locationName === "string" ? raw.locationName.trim() : "";
    const areaName = typeof raw.areaName === "string" ? raw.areaName.trim() : "";
    const v5Tags = typeof raw.v5Tags === "string" ? raw.v5Tags.trim() : "";
    const suppressTags = typeof raw.suppressTags === "string" ? raw.suppressTags.trim() : "";
    const proseSummary = typeof raw.proseSummary === "string" ? raw.proseSummary.trim() : "";
    const lightingTags = typeof raw.lightingTags === "string" ? raw.lightingTags.trim() : "";
    const suggestedOutfitCategory = typeof raw.suggestedOutfitCategory === "string" ? raw.suggestedOutfitCategory.trim() : "";
    // 9.1.5: the provider says whether this place is the character's home (Mapr:
    // they live there). Left out when it does not know; wardrobe apps then guess.
    const isHome = typeof raw.isHome === "boolean" ? raw.isHome : undefined;
    const placeCategory = typeof raw.placeCategory === "string" ? raw.placeCategory.trim().slice(0, 40) : "";
    const isPublic = typeof raw.isPublic === "boolean" ? raw.isPublic : undefined;
    const roomName = typeof raw.roomName === "string" ? raw.roomName.trim() : undefined;
    const districtName = typeof raw.districtName === "string" ? raw.districtName.trim() : undefined;
    return {
        providerId,
        characterId,
        mode: _normalizeLocationMode(raw.mode),
        locationId,
        locationName,
        areaName,
        ...(roomName !== undefined ? { roomName } : {}),
        ...(districtName !== undefined ? { districtName } : {}),
        v5Tags,
        suppressTags,
        proseSummary,
        lightingTags,
        indoorOutdoor: _normalizeLocationIndoorOutdoor(raw.indoorOutdoor),
        suggestedOutfitCategory,
        ...(isHome !== undefined ? { isHome } : {}),
        ...(placeCategory ? { placeCategory } : {}),
        ...(isPublic !== undefined ? { isPublic } : {}),
        stickyAcrossApps: raw.stickyAcrossApps !== false,
        updatedAt: typeof raw.updatedAt === "number" && isFinite(raw.updatedAt) ? raw.updatedAt : Date.now()
    };
}

async function _hydrateLocationSnapshotCache(): Promise<void> {
    if (_locationSnapshotCacheHydrated) return;
    _locationSnapshotCacheHydrated = true;
    try {
        const raw = await tryTempStorageGet(STORAGE_KEY_LOCATION_SNAPSHOTS_TEMP);
        const parsed = _tryParseObjectLikeStorageValue(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            for (const key of Object.keys(parsed)) {
                const snap = _normalizeLocationSnapshot((parsed as any)[key]);
                if (snap) _locationSnapshotCache.set(snap.characterId, snap);
            }
        }
    } catch { }
}

let _locationPersistTimer: any = null;
function _schedulePersistLocationSnapshotCache(): void {
    if (_locationPersistTimer !== null) return;
    _locationPersistTimer = api.v1.timers.setTimeout(() => {
        _locationPersistTimer = null;
        void _persistLocationSnapshotCache();
    }, 50);
}

function _locationSnapEquivalent(a: ExtLocationSnapshot | null, b: ExtLocationSnapshot | null): boolean {
    if (!a || !b) return false;
    return a.providerId === b.providerId
        && a.mode === b.mode
        && a.locationId === b.locationId
        && a.locationName === b.locationName
        && a.areaName === b.areaName
        && (a.roomName ?? "") === (b.roomName ?? "")
        && (a.districtName ?? "") === (b.districtName ?? "")
        && a.v5Tags === b.v5Tags
        && a.suppressTags === b.suppressTags
        && a.proseSummary === b.proseSummary
        && a.lightingTags === b.lightingTags
        && a.indoorOutdoor === b.indoorOutdoor
        && (a.suggestedOutfitCategory || "") === (b.suggestedOutfitCategory || "")
        && a.isHome === b.isHome
        && (a.placeCategory || "") === (b.placeCategory || "")
        && a.isPublic === b.isPublic
        && a.stickyAcrossApps === b.stickyAcrossApps;
}

async function _persistLocationSnapshotCache(): Promise<void> {
    try {
        const record: Record<string, ExtLocationSnapshot> = {};
        for (const [cid, snap] of _locationSnapshotCache.entries()) {
            record[cid] = snap;
        }
        await tryTempStorageSet(STORAGE_KEY_LOCATION_SNAPSHOTS_TEMP, record);
    } catch { }
}

/**
 * Registers or refreshes an external location provider using sender script ID.
 * Replies via api.v1.messaging.send(fromScriptId, { type: "naiphone:provider:ack", ... }).
 */
async function registerLocationProvider(fromScriptId: string, payload: any): Promise<ExtLocationProviderRecord | null> {
    try {
        const scriptId = String((payload && payload.scriptId) || fromScriptId || "").trim();
        const providerId = String((payload && payload.providerId) || scriptId || "").trim();
        const capability = "location_provider";
        if (!scriptId || !providerId) return null;
        const priorityRaw = Number(payload && payload.priority);
        const priority = isFinite(priorityRaw) ? priorityRaw : 60;
        const apiVersionRaw = payload && payload.apiVersion != null ? String(payload.apiVersion).trim() : "";
        const apiVersion = apiVersionRaw || EXT_HOOKS_VERSION;
        const record: ExtLocationProviderRecord = {
            scriptId,
            providerId,
            capability,
            priority,
            apiVersion,
            registeredAt: Date.now(),
            // 9.1.6: optional. True when the provider sends places for single characters.
            ...(payload && payload.perCharacter === true ? { perCharacter: true } : {})
        };
        locationProviders.set(providerId, record);
        ensureBusKnownScript(scriptId);
        // 9.1.9: a stream app learns at once that a location app now decides presence.
        void notifyStreamPresence(true).catch(() => { });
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
        api.v1.error(`[ExtHooks] registerLocationProvider failed: ${formatExtHostError(e)}`);
        return null;
    }
}

/**
 * Validates and caches a location snapshot pushed by a registered provider.
 * Writes to memory + api.v1.tempStorage, then broadcasts "naiphone:location:invalidated".
 */
async function upsertLocationSnapshot(fromScriptId: string, payload: any): Promise<ExtLocationSnapshot | null> {
    try {
        await _hydrateLocationSnapshotCache();
        const snap = _normalizeLocationSnapshot(payload);
        if (!snap) return null;
        if (fromScriptId && !locationProviders.has(snap.providerId)) {
            locationProviders.set(snap.providerId, {
                scriptId: fromScriptId,
                providerId: snap.providerId,
                capability: "location_provider",
                priority: 60,
                apiVersion: EXT_HOOKS_VERSION,
                registeredAt: Date.now()
            });
            ensureBusKnownScript(fromScriptId);
        }
        const hasContent = _locationSnapshotHasContent(snap);
        const prevLoc = _locationSnapshotCache.get(snap.characterId) || null;
        // 9.1.6: the cache holds one snapshot per character. A provider with a lower
        // priority does not replace the snapshot of a provider with a higher one.
        if (prevLoc && prevLoc.providerId !== snap.providerId
            && _locationProviderPriority(prevLoc.providerId) > _locationProviderPriority(snap.providerId)) {
            return null;
        }
        // 9.1.6: a snapshot with no place in it is a clear, whatever its mode. Before, an empty
        // push without a mode became an "override" with no place, and that entry hid the "*"
        // fallback and the live query for that character.
        const removed = !hasContent;
        if (removed && !prevLoc) return snap;
        if (!removed && prevLoc && _locationSnapEquivalent(prevLoc, snap)) {
            prevLoc.updatedAt = snap.updatedAt;
            return prevLoc;
        }
        scheduleLocationChatSync();
        if (removed) {
            _locationSnapshotCache.delete(snap.characterId);
        } else {
            _locationSnapshotCache.set(snap.characterId, snap);
            if (snap.characterId !== "*") _perCharLocationProviders.add(snap.providerId);
        }
        _schedulePersistLocationSnapshotCache();
        // 9.1.5: a character who moved somewhere else is no longer in the clothes
        // the story/texts left them in: drop their narrative_sync outfit layer.
        // Only a real move counts (a known place before, a different one now);
        // the same place pushed again, or a cleared location, changes nothing.
        // 9.1.6: a "*" move from a provider that also pushes single characters (Mapr) is the
        // player's move only. The player's own snapshot resets the player's outfit, so the
        // "*" move resets no one. Before, it reset the story outfit of every character.
        if (prevLoc && hasContent && _locationKey(prevLoc) && _locationKey(prevLoc) !== _locationKey(snap)
            && !(snap.characterId === "*" && _providerPushesPerCharacter(snap.providerId))) {
            void resetNarrativeOutfitForMove(snap.characterId, _locationKey(prevLoc), _locationKey(snap));
        }
        await _broadcastHookMessage({
            type: "naiphone:location:invalidated",
            characterId: snap.characterId,
            source: removed ? "base" : "provider",
            providerId: snap.providerId,
            locationId: snap.locationId,
            locationName: snap.locationName,
            suggestedOutfitCategory: snap.suggestedOutfitCategory || "",
            ...(typeof snap.isHome === "boolean" ? { isHome: snap.isHome } : {}),
            updatedAt: snap.updatedAt
        });
        return snap;
    } catch (e) {
        api.v1.error(`[ExtHooks] upsertLocationSnapshot failed: ${formatExtHostError(e)}`);
        return null;
    }
}

async function upsertLocationSnapshotBatch(fromScriptId: string, payload: any): Promise<void> {
    const snaps = Array.isArray(payload && payload.snapshots) ? payload.snapshots : [];
    for (let i = 0; i < snaps.length; i++) {
        await upsertLocationSnapshot(fromScriptId, snaps[i]);
    }
    const clears = Array.isArray(payload && payload.clears) ? payload.clears : [];
    for (let i = 0; i < clears.length; i++) {
        const c = clears[i];
        if (c && typeof c === "object") await clearLocationSnapshot(fromScriptId, c);
    }
    _schedulePersistLocationSnapshotCache();
}

function _locationSnapshotHasContent(snap: ExtLocationSnapshot): boolean {
    return !!(snap.v5Tags || snap.proseSummary || snap.locationName || snap.areaName || snap.lightingTags || snap.indoorOutdoor);
}

function _locationProviderPriority(providerId: string): number {
    const p = locationProviders.get(providerId);
    return p && isFinite(p.priority) ? p.priority : 60;
}

// 9.1.6: providers that ever sent a place for a single character (not "*"). The mark stays, so
// a provider that sends "*" first after a start (before its single characters) still counts.
const _perCharLocationProviders = new Set<string>();

// 9.1.6: true when the provider sends places for single characters (Mapr), so its "*" is the
// player's place. A provider can also say so with perCharacter: true when it registers.
function _providerPushesPerCharacter(providerId: string): boolean {
    if (_perCharLocationProviders.has(providerId)) return true;
    const reg = locationProviders.get(providerId);
    if (reg && reg.perCharacter === true) return true;
    for (const s of _locationSnapshotCache.values()) {
        if (s.characterId !== "*" && s.providerId === providerId) { _perCharLocationProviders.add(providerId); return true; }
    }
    return false;
}

// 9.1.12: the same locationId, in any room.
function isSameProviderPlace(a: ResolvedEffectiveLocation | null | undefined, b: ResolvedEffectiveLocation | null | undefined): boolean {
    if (!a || !b || a.source !== "provider" || b.source !== "provider") return false;
    if (!a.locationId || !b.locationId || a.locationId !== b.locationId) return false;
    return a.locationId.indexOf("travel:") !== 0;
}

// 9.1.6: true when two provider places are the same place: the same locationId and, when both
// name a sub-zone, the same sub-zone. Before, the dining room and the staff changing
// room of one cafe counted as face to face.
// 9.1.12: compares roomName. With areaName, a player with no room ("Maple Ridge", the district)
// was not with the people in the living room. areaName stays for a provider without roomName.
function areLocationsCoLocated(a: ResolvedEffectiveLocation | null | undefined, b: ResolvedEffectiveLocation | null | undefined): boolean {
    if (!a || !b || !isSameProviderPlace(a, b)) return false;
    const rooms = typeof a.roomName === "string" && typeof b.roomName === "string";
    const aa = String((rooms ? a.roomName : a.areaName) || "").trim().toLowerCase();
    const bb = String((rooms ? b.roomName : b.areaName) || "").trim().toLowerCase();
    return !aa || !bb || aa === bb;
}

// 9.1.12: for the age checks: the same room, or one place where the rooms are not known for sure.
// Somebody in another room is not in the scene. Without roomName (an older provider), two
// areaNames can differ in one room, so only the place counts then.
function mayShareRoom(a: ResolvedEffectiveLocation | null | undefined, b: ResolvedEffectiveLocation | null | undefined): boolean {
    if (!a || !b || !isSameProviderPlace(a, b)) return false;
    if (typeof a.roomName !== "string" || typeof b.roomName !== "string") return true;
    return areLocationsCoLocated(a, b);
}

// 9.1.6: a snapshot counts only while its provider is registered. The snapshots come back
// from tempStorage after a reload, but the provider list starts empty. A provider that
// unregistered (or never came back) must not keep its old places in photos and chats.
function _locationSnapshotIsLive(snap: ExtLocationSnapshot | null | undefined): snap is ExtLocationSnapshot {
    if (!snap) return false;
    const p = locationProviders.get(snap.providerId);
    return !!(p && p.capability === "location_provider" && p.scriptId);
}

function _locationKey(snap: ExtLocationSnapshot): string {
    return String(snap.locationId || [snap.locationName, snap.areaName].filter(Boolean).join("|") || "").trim().toLowerCase();
}

async function resetNarrativeOutfitForMove(characterId: string, fromKey: string, toKey: string): Promise<void> {
    try {
        // "*" is a location for everyone (the shared scene), so everyone's story outfit resets.
        const target = characterId === "*" || characterId === "__all__" ? "__all__" : characterId;
        if (target !== "__all__" && !(await _getNarrativeLayer(target))) return;
        const cleared = await clearNarrativeOutfit(target);
        if (cleared.length) api.v1.log(`[NarrativeOutfit] location ${fromKey} \u2192 ${toKey}: reset story outfit for ${cleared.join(", ")}`);
    } catch (e) {
        api.v1.error("[NarrativeOutfit] location reset failed:", e);
    }
}

/**
 * Clears one character's (or all) cached location overrides and broadcasts invalidation.
 */
async function clearLocationSnapshot(fromScriptId: string, payload?: any): Promise<{ ok: boolean; clearedIds: string[] }> {
    try {
        await _hydrateLocationSnapshotCache();
        const cid = typeof (payload && payload.characterId) === "string" ? payload.characterId.trim() : "";
        const providerId = typeof (payload && payload.providerId) === "string" && payload.providerId.trim()
            ? payload.providerId.trim()
            : (fromScriptId || "external");
        const clearedIds: string[] = [];
        if (cid && cid !== "__all__") {
            // 9.1.6: like "__all__", a clear that names a provider removes only that provider's
            // snapshot. Before, one provider could clear the place another provider set.
            const cur = _locationSnapshotCache.get(cid);
            if (cur && (!payload || !payload.providerId || cur.providerId === providerId)) {
                _locationSnapshotCache.delete(cid);
                clearedIds.push(cid);
            }
        } else {
            for (const [k, snap] of Array.from(_locationSnapshotCache.entries())) {
                if (!payload || !payload.providerId || snap.providerId === providerId) {
                    _locationSnapshotCache.delete(k);
                    clearedIds.push(k);
                }
            }
        }
        await _persistLocationSnapshotCache();
        // 9.1.6: Location Chat follows a clear too, not only a push.
        if (clearedIds.length > 0) scheduleLocationChatSync();
        const now = Date.now();
        if (clearedIds.length > 0) {
            for (const id of clearedIds) {
                await _broadcastHookMessage({
                    type: "naiphone:location:invalidated",
                    characterId: id,
                    source: "base",
                    providerId,
                    locationId: "",
                    locationName: "",
                    suggestedOutfitCategory: "",
                    updatedAt: now
                });
            }
        }
        return { ok: true, clearedIds };
    } catch (e) {
        api.v1.error(`[ExtHooks] clearLocationSnapshot failed: ${formatExtHostError(e)}`);
        return { ok: false, clearedIds: [] };
    }
}

function handleLocationQueryResult(fromScriptId: string, payload: any): void {
    try {
        const requestId = String((payload && payload.requestId) || "").trim();
        if (!requestId) return;
        const pending = pendingLocationQueries.get(requestId);
        if (!pending) return;
        pendingLocationQueries.delete(requestId);
        // 9.1.6: the timer id is a Promise, so clearTimeout on it threw and the timer stayed.
        clearPendingTimer(pending.timerId);
        // 9.1.6: fill characterId and providerId from the outer message or the query when the
        // snapshot leaves them out, so a valid answer is not dropped.
        const inner = payload && payload.snapshot && typeof payload.snapshot === "object" ? payload.snapshot : payload;
        const snap = _normalizeLocationSnapshot(inner ? {
            ...inner,
            characterId: inner.characterId || (payload && payload.characterId) || pending.characterId,
            providerId: inner.providerId || (payload && payload.providerId)
        } : null);
        // 9.1.6: cache only an answer with a place in it. An empty answer in the cache hid the
        // "*" fallback and every later query for that character.
        if (snap && fromScriptId && snap.mode !== "default" && _locationSnapshotHasContent(snap)) {
            _locationSnapshotCache.set(snap.characterId, snap);
            void _persistLocationSnapshotCache();
        }
        pending.resolve(snap);
    } catch (e) {
        api.v1.error(`[ExtHooks] handleLocationQueryResult failed: ${formatExtHostError(e)}`);
    }
}

async function _queryLiveLocationProvider(
    characterId: string,
    appId: string,
    baseLocation: string
): Promise<ExtLocationSnapshot | null> {
    const providers = Array.from(locationProviders.values())
        .filter(p => p.capability === "location_provider" && !!p.scriptId)
        .sort((a, b) => b.priority - a.priority);
    if (providers.length === 0) return null;
    const provider = providers[0];
    const requestId = `loc_q_${Date.now()}_${api.v1.random.int(1000, 9999)}`;
    return await new Promise<ExtLocationSnapshot | null>((resolve) => {
        let settled = false;
        const finish = (snap: ExtLocationSnapshot | null) => {
            if (settled) return;
            settled = true;
            const entry = pendingLocationQueries.get(requestId);
            if (entry) {
                pendingLocationQueries.delete(requestId);
                clearPendingTimer(entry.timerId);
            }
            resolve(snap);
        };
        const timerId = api.v1.timers.setTimeout(() => {
            finish(null);
        }, 300);
        pendingLocationQueries.set(requestId, { resolve: finish, timerId, characterId });
        void (async () => {
            try {
                await _sendDirectHookMessage(provider.scriptId, {
                    type: "naiphone:location:query",
                    requestId,
                    characterId,
                    appId,
                    baseLocation
                });
            } catch {
                finish(null);
            }
        })();
    });
}

/**
 * Resolves the active location for a character (or global "*" scene fallback)
 * with cache-first lookup and optional 300ms live query fallback.
 * Returns source: "base" whenever no location provider or active override exists.
 */
const HOOK_D_BUILTIN_APPS: { id: string; label: string }[] = [
    { id: "messenger", label: "Messenger (chats & snapshots)" },
    { id: "camera", label: "Camera" },
    { id: "scrollr", label: "Scrollr" },
    { id: "lustron", label: "Lustron" },
    { id: "bloomr", label: "Bloomr" }
];

function normalizeHookDAppKey(appId: string | undefined): string {
    return String(appId || "core").trim().toLowerCase().replace(/^ext:/, "") || "core";
}

async function isHookDLocationDisabledForApp(appId?: string): Promise<boolean> {
    try {
        const prefs = await getPrefs();
        const map = prefs.hookDDisabledApps;
        if (!map || typeof map !== "object") return false;
        const key = normalizeHookDAppKey(appId);
        if (map[key] === true) return true;
        if (key !== "core" && key !== "external" && !HOOK_D_BUILTIN_APPS.some(a => a.id === key)) {
            if (map["external"] === true) return true;
        }
        return false;
    } catch {
        return false;
    }
}

async function setHookDLocationDisabledForApp(appId: string, disabled: boolean): Promise<void> {
    const key = normalizeHookDAppKey(appId);
    const prefs = await getPrefs();
    const nextMap: Record<string, boolean> = { ...(prefs.hookDDisabledApps || {}) };
    if (disabled) nextMap[key] = true;
    else delete nextMap[key];
    await savePrefs({ ...prefs, hookDDisabledApps: nextMap });
    // 9.1.9: the stream presence follows the switch (see isStreamHereFor).
    void notifyStreamPresence(true).catch(() => { });
}

// 9.1.6: resolveEffectiveLocation falls back to the "*" snapshot, which Mapr fills with the
// player's own place. A comparison of two places must skip that fallback, or a contact with no
// place of its own (a new contact) looks like it is "together" with the player.
async function hasOwnLocationSnapshot(characterId: string): Promise<boolean> {
    try {
        await _hydrateLocationSnapshotCache();
        // 9.1.6: only a live snapshot with a place counts. A "default" entry, or one from a
        // provider that is gone, said "has a place" and turned off the fallbacks.
        const s = _locationSnapshotCache.get(String(characterId || "").trim());
        return _locationSnapshotIsLive(s) && s.mode !== "default" && _locationSnapshotHasContent(s);
    } catch { return false; }
}

async function resolveEffectiveLocation(
    characterId: string,
    opts?: ResolveEffectiveLocationOptions
): Promise<ResolvedEffectiveLocation> {
    const cid = String(characterId || "").trim();
    const appId = opts && typeof opts.appId === "string" && opts.appId.trim() ? opts.appId.trim() : "core";
    const localOverride = opts && typeof opts.localOverride === "string" ? opts.localOverride.trim() : "";
    const ignoreProviders = !!(opts && opts.ignoreProviders === true);
    const allowLiveQuery = !!(opts && opts.allowLiveQuery === true);
    const baseLocation = opts && typeof opts.baseLocation === "string" ? opts.baseLocation.trim() : "";

    const baseResult: ResolvedEffectiveLocation = {
        source: "base",
        mode: "default",
        locationId: "",
        locationName: "",
        areaName: "",
        v5Tags: baseLocation,
        suppressTags: "",
        proseSummary: baseLocation,
        lightingTags: "",
        indoorOutdoor: "",
        suggestedOutfitCategory: "",
        updatedAt: 0
    };

    if (localOverride) {
        return {
            source: "local",
            mode: "override",
            locationId: "",
            locationName: localOverride,
            areaName: "",
            v5Tags: localOverride,
            suppressTags: "",
            proseSummary: localOverride,
            lightingTags: "",
            indoorOutdoor: "",
            suggestedOutfitCategory: "",
            updatedAt: Date.now()
        };
    }

    if (!cid || ignoreProviders) return baseResult;
    if (await isHookDLocationDisabledForApp(appId)) return baseResult;

    try {
        await _hydrateLocationSnapshotCache();
        const _own = _locationSnapshotCache.get(cid);
        let snap: ExtLocationSnapshot | null = _locationSnapshotIsLive(_own) ? _own : null;
        // 9.1.6: from a provider that also pushes single characters, "*" is the player's own place.
        // A photo with no known person (scenery, an unknown face) asked for "*" and got the player's room.
        if (snap && cid === "*" && !(opts && opts.allowPerCharWildcard === true) && _providerPushesPerCharacter(snap.providerId)) {
            return baseResult;
        }
        if (!snap && cid !== "*") {
            const _starRaw = _locationSnapshotCache.get("*");
            const _star = _locationSnapshotIsLive(_starRaw) ? _starRaw : null;
            // 9.1.6: a provider that also pushes places one character at a time (Mapr) means "*" as the
            // player's own place. A character it left out is somewhere it does not know, not with the player,
            // so the "*" fallback put the player's room tags on that character's photos and replies.
            snap = _star && _providerPushesPerCharacter(_star.providerId) ? null : _star;
        }
        if (!snap && allowLiveQuery && locationProviders.size > 0) {
            snap = await _queryLiveLocationProvider(cid, appId, baseLocation);
        }
        if (!snap || snap.mode === "default") return baseResult;
        const hasContent = !!(snap.v5Tags || snap.proseSummary || snap.locationName || snap.areaName || snap.lightingTags || snap.indoorOutdoor);
        if (!hasContent) return baseResult;

        if (!snap.stickyAcrossApps && appId !== "core" && appId !== snap.providerId) {
            return baseResult;
        }

        const labelFallback = [snap.locationName, snap.areaName].filter(Boolean).join(" — ");
        return {
            source: "provider",
            mode: snap.mode,
            locationId: snap.locationId,
            locationName: snap.locationName,
            areaName: snap.areaName,
            ...(typeof snap.roomName === "string" ? { roomName: snap.roomName } : {}),
            ...(typeof snap.districtName === "string" ? { districtName: snap.districtName } : {}),
            v5Tags: snap.v5Tags,
            suppressTags: snap.suppressTags,
            proseSummary: snap.proseSummary || labelFallback || snap.v5Tags,
            lightingTags: snap.lightingTags,
            indoorOutdoor: snap.indoorOutdoor,
            suggestedOutfitCategory: snap.suggestedOutfitCategory || "",
            // A "*" snapshot is everyone's place, so it says nothing about home.
            ...(typeof snap.isHome === "boolean" && snap.characterId === cid ? { isHome: snap.isHome } : {}),
            // 9.1.7: these say what kind of place it is, so a "*" snapshot keeps them.
            ...(snap.placeCategory ? { placeCategory: snap.placeCategory } : {}),
            ...(typeof snap.isPublic === "boolean" ? { isPublic: snap.isPublic } : {}),
            updatedAt: snap.updatedAt
        };
    } catch (e) {
        api.v1.error(`[ExtHooks] resolveEffectiveLocation failed: ${formatExtHostError(e)}`);
        return baseResult;
    }
}

function formatLocationContextSummary(loc: ResolvedEffectiveLocation | null | undefined): string {
    if (!loc || loc.source === "base") return "";
    const parts: string[] = [];
    const header = [loc.locationName, loc.areaName ? `(${loc.areaName})` : ""].filter(Boolean).join(" ").trim();
    if (header) parts.push(header);
    const prose = (loc.proseSummary || "").trim();
    if (prose && prose.toLowerCase() !== header.toLowerCase() && prose.toLowerCase() !== (loc.locationName || "").toLowerCase()) {
        parts.push(prose);
    }
    if (parts.length === 0 && loc.v5Tags) parts.push(loc.v5Tags.trim());
    return parts.join(" — ").trim();
}

function buildLocationV5TagList(loc: ResolvedEffectiveLocation | null | undefined): string[] {
    if (!loc || loc.source === "base") return [];
    const rawPieces = [loc.v5Tags, loc.indoorOutdoor, loc.lightingTags].filter(Boolean).join(", ");
    const out: string[] = [];
    const seen = new Set<string>();
    for (const piece of rawPieces.split(",")) {
        const clean = piece.trim();
        if (!clean) continue;
        const k = clean.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(clean);
    }
    return out;
}

// 9.1.6: the location tags in four groups. In "override" mode a caption loses only the groups that
// the provider sends tags for. Before, one list removed all of them, so a place with no weather tags
// still took "night, rain" out of the photo.
const LOC_KEEP_FRAMING_RE = /\b(?:selfie|mirror\s+shot|reflection|close-up|bust\s+shot|upper\s+body|cowboy\s+shot|full\s+body|from\s+(?:above|below|side|behind)|pov|foreshortening|dutch\s+angle|holding\s+smartphone|smartphone\s+in\s+hand|phone\s+visible)\b/i;
const LOC_PLACE_RE = /\b(?:location|bedroom|boudoir|living\s+room|kitchen|bathroom|shower|bathtub|hallway|balcony|rooftop|office|classroom|library|cafe|coffee\s+shop|restaurant|bar|pub|club|gym|locker\s+room|pool|poolside|beach|ocean|sea|forest|woods|park|street|alley|alleyway|city|cityscape|town|village|train|station|bus|car\s+interior|parking\s+lot|hotel|motel|dorm|apartment|house|home|couch|sofa|bed|bedsheets?|sheets|mattress|pillows?|headboard|desk|school|campus|mall|store|shop|supermarket|hospital|clinic|shrine|temple|church|garden|yard|backyard|patio|porch|terrace|sidewalk|plaza|courtyard|meadow|field|trail|dock|pier|mountains?|river|lake|bridge|dungeon|cave|castle|ruins|(?:photo\s+)?studio|dressing\s+room|changing\s+room|closet|wardrobe|sauna|hot\s+spring|onsen|spa|jacuzzi|warehouse|lab(?:oratory)?|basement|attic|garage|staircase|stairs|corridor|lobby|lounge|penthouse|suite|loft|stage|auditorium|theater|cinema|booth|counter(?:top)?|table|chair|window|curtains?|wall|floor|carpet|rug|tiles?|vanity|bookshelf|shelves|fireplace|lamp|scenery|scenic|landscape|background|detailed\s+background|simple\s+background|white\s+background|blurry\s+background)\b/i;
const LOC_INDOOR_OUTDOOR_RE = /\b(?:indoors?|outdoors?|interior|exterior)\b/i;
const LOC_LIGHTING_RE = /\b(?:dim\s+lighting|warm\s+lighting|neon\s+lights?|neon\s+glow|neon\s+sign|ring\s+light|fairy\s+lights?|string\s+lights?|spotlight|ambient\s+light(?:ing)?|soft\s+light(?:ing)?|natural\s+light(?:ing)?|warm\s+glow|fluorescent\s+lighting|candlelight|backlighting|backlit|rim\s+light(?:ing)?|moonlight|sunlight|daylight|sunbeams?|cinematic\s+lighting|dramatic\s+lighting|studio\s+lighting|mood\s+lighting|low\s+light|bright\s+light|dimly\s+lit|well-lit|glow|lighting)\b/i;
const LOC_TIME_WEATHER_RE = /\b(?:sky|clouds|night|nighttime|day|daytime|morning|afternoon|evening|midday|midnight|golden\s+hour|blue\s+hour|sunset|sunrise|twilight|dusk|dawn|rain|raining|snow|snowing|fog|mist|storm|overcast|cloudy|sunny)\b/i;
// 9.1.6: a segment with a person or an action in it is a sentence about the scene (the scene
// description), not a place tag, so "override" keeps it ("she sits on the bed watching the rain").
const LOC_CLAUSE_RE = /\b(?:she|he|they|we|i|someone|sitting|sits|lying|lies|leaning|leans|standing|stands|walking|walks|running|runs|holding|holds|hugging|hugs|watching|watches|looking|looks|resting|rests|sleeping|sleeps)\b/i;

function _locSegmentIsClause(seg: string): boolean {
    const bare = seg.replace(/^-?[\d.]+::/, "").replace(/::$/, "").trim();
    return bare.split(/\s+/).filter(Boolean).length > 4 || LOC_CLAUSE_RE.test(bare);
}

// 9.1.6: give this the scene tags only, without the quality and style prefix. Before, the
// prefix went in too, and only its first 2 tags were safe from removal.
function applyLocationToBaseCaption(
    baseCaption: string,
    negative: string,
    loc: ResolvedEffectiveLocation | null | undefined
): { prompt: string; negative: string } {
    if (!loc || loc.source !== "provider") return { prompt: baseCaption, negative };
    const wantTags = buildLocationV5TagList(loc);
    if (!wantTags.length && !loc.suppressTags) return { prompt: baseCaption, negative };

    let nextPrompt = baseCaption;
    let nextNeg = negative || "";

    if (wantTags.length) {
        const parts = baseCaption.split(",").map(x => x.trim()).filter(Boolean);
        let kept = parts;
        if (loc.mode === "override") {
            const ioOn = !!loc.indoorOutdoor || wantTags.some(t => LOC_INDOOR_OUTDOOR_RE.test(t));
            const lightOn = !!loc.lightingTags || wantTags.some(t => LOC_LIGHTING_RE.test(t));
            const timeOn = wantTags.some(t => LOC_TIME_WEATHER_RE.test(t) || /\b(?:sunlight|daylight|moonlight)\b/i.test(t));
            // A tag in none of the other groups is a place tag ("flower shop", "wooden tables").
            const placeOn = wantTags.some(t => !LOC_INDOOR_OUTDOOR_RE.test(t) && !LOC_LIGHTING_RE.test(t) && !LOC_TIME_WEATHER_RE.test(t));
            kept = parts.filter((tag, idx) => {
                // Keep rating/quality/style prefix tags, weighted tags, people counts, and framing tags.
                if (idx < 2 && /^(?:NSFW|[\d.]+::|rating:|masterpiece|best quality|very aesthetic|absurdres)/i.test(tag)) {
                    return true;
                }
                if (/^(?:solo|pov|\d+\s*(?:girls?|boys?|others?)|multiple\s+(?:girls|boys))$/i.test(tag)) {
                    return true;
                }
                if (LOC_KEEP_FRAMING_RE.test(tag)) return true;
                if (_locSegmentIsClause(tag)) return true;
                if (placeOn && LOC_PLACE_RE.test(tag)) return false;
                if (ioOn && LOC_INDOOR_OUTDOOR_RE.test(tag)) return false;
                if (lightOn && LOC_LIGHTING_RE.test(tag)) return false;
                if (timeOn && LOC_TIME_WEATHER_RE.test(tag)) return false;
                return true;
            });
        }
        const haveLower = new Set(kept.map(x => x.toLowerCase()));
        for (const t of wantTags) {
            if (!haveLower.has(t.toLowerCase())) {
                kept.push(t);
                haveLower.add(t.toLowerCase());
            }
        }
        nextPrompt = kept.join(", ");
    }

    if (loc.suppressTags) {
        const supParts = loc.suppressTags.split(",").map(t => t.trim()).filter(Boolean);
        const negCur = nextNeg.split(",").map(x => x.trim()).filter(Boolean);
        const posSup: string[] = [];
        for (const st of supParts) {
            if (/^-\d+(?:\.\d+)?::/.test(st)) {
                if (nextPrompt.toLowerCase().indexOf(st.toLowerCase()) === -1) posSup.push(st);
            } else if (!negCur.some(n => n.toLowerCase() === st.toLowerCase())) {
                negCur.push(st);
            }
        }
        if (posSup.length) {
            nextPrompt = `${nextPrompt.replace(/[\s,]+$/, "")}, ${posSup.join(", ")}`;
        }
        nextNeg = negCur.join(", ");
    }

    return { prompt: nextPrompt, negative: nextNeg };
}

function cameraProviderLocationInstruction(loc: ResolvedEffectiveLocation | null | undefined): string {
    if (!loc || loc.source !== "provider") return "";
    const desc = formatLocationContextSummary(loc);
    const tags = buildLocationV5TagList(loc);
    if (!desc && !tags.length) return "";
    const parts = ["\n\nSETTING. An active location override places this scene here, and the shot must be composed for it."];
    if (desc) {
        parts.push(`The place: ${desc}`);
        parts.push("Write the \u2997\u2998 block so it describes THIS place \u2014 pick the tags that render it, and add whatever detail the description implies that the story has not already given you.");
    }
    if (tags.length) {
        parts.push(`Always include these: ${tags.join(", ")}. Put them in the \u2997\u2998 block.`);
    }
    parts.push("Do not contradict the setting with a different location, time of day or light.");
    return parts.join(" ");
}


// 9.1.6: true when a chat sets its own place, so its photos keep that place. The chat
// prompt already skips the provider's place for these; photos did not, and "override"
// swapped the chat's place for the provider's. Two cases count: local context on the
// contact, and a scene card place set by hand in a one-on-one roleplay chat.
async function chatOverridesProviderLocation(contactId: string): Promise<boolean> {
    try {
        const state = await getChatState();
        const contact = state.contacts.find(c => c.lorebookId === contactId);
        if (!contact) return false;
        if (getContactLocalContext(contact).trim()) return true;
        if (!contact.isGroup && roleplayOn(contact)) {
            const card = await getSceneCard(getThreadId(state.currentPersonaId, contactId, false));
            if (card.auto === false && card.place.trim()) return true;
        }
    } catch { }
    return false;
}
