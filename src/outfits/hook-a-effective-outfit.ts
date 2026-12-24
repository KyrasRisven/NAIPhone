// ── Outfits: Hook A effective outfit ────────────────────────────────────────
function handleOutfitQueryResult(fromScriptId: string, payload: any): void {
    try {
        const requestId = String((payload && payload.requestId) || "").trim();
        if (!requestId) return;
        const pending = pendingOutfitQueries.get(requestId);
        if (!pending) return;
        pendingOutfitQueries.delete(requestId);
        clearPendingTimer(pending.timerId);
        const snap = _normalizeOutfitSnapshot(payload && payload.snapshot ? payload.snapshot : payload);
        if (snap && fromScriptId) {
            snap.priority = _getOutfitProviderPriority(snap.providerId, snap);
            if (snap.mode === "default" && !snap.v5Tags && !snap.proseSummary) {
                _deleteCachedOutfitSnapshot(snap.characterId, snap.providerId);
            } else {
                _setCachedOutfitSnapshot(snap);
            }
            void _persistOutfitSnapshotCache();
        }
        pending.resolve(snap);
    } catch (e) {
        api.v1.error(`[ExtHooks] handleOutfitQueryResult failed: ${formatExtHostError(e)}`);
    }
}

async function _querySingleOutfitProvider(
    provider: ExtOutfitProviderRecord,
    characterId: string,
    appId: string,
    allowIntimate: boolean,
    baseSheetOutfit: string
): Promise<ExtOutfitSnapshot | null> {
    const requestId = `outfit_q_${Date.now()}_${api.v1.random.int(1000, 9999)}`;
    return await new Promise<ExtOutfitSnapshot | null>((resolve) => {
        let settled = false;
        const finish = (snap: ExtOutfitSnapshot | null) => {
            if (settled) return;
            settled = true;
            const entry = pendingOutfitQueries.get(requestId);
            if (entry) {
                pendingOutfitQueries.delete(requestId);
                try { api.v1.timers.clearTimeout(entry.timerId); } catch { }
            }
            resolve(snap);
        };
        const timerId = api.v1.timers.setTimeout(() => {
            finish(null);
        }, 300);
        pendingOutfitQueries.set(requestId, { resolve: finish, timerId });
        void (async () => {
            try {
                await _sendDirectHookMessage(provider.scriptId, {
                    type: "naiphone:outfit:query",
                    requestId,
                    characterId,
                    appId,
                    allowIntimate,
                    baseSheetOutfit
                });
            } catch {
                finish(null);
            }
        })();
    });
}

async function _queryLiveOutfitProvider(
    characterId: string,
    appId: string,
    allowIntimate: boolean,
    baseSheetOutfit: string,
    skipProviderIds?: Set<string>
): Promise<ExtOutfitSnapshot | null> {
    const providers = Array.from(outfitProviders.values())
        .filter(p => p.capability === "outfit_provider" && !!p.scriptId && (!skipProviderIds || !skipProviderIds.has(p.providerId)))
        .sort((a, b) => b.priority - a.priority);
    if (providers.length === 0) return null;
    let firstActive: ExtOutfitSnapshot | null = null;
    for (const provider of providers) {
        const snap = await _querySingleOutfitProvider(provider, characterId, appId, allowIntimate, baseSheetOutfit);
        if (snap && snap.mode !== "default" && (snap.v5Tags || snap.proseSummary)) {
            if (!firstActive) firstActive = snap;
            // If we hit a full override, no lower provider is needed for composition
            if (snap.mode === "override") break;
        }
    }
    return firstActive;
}

/**
 * Resolves the active outfit for a character with cache-first lookup,
 * optional 300ms live query fallback, and age/tier gating.
 */
async function isHookAOutfitDisabledForApp(appId?: string): Promise<boolean> {
    try {
        const prefs = await getPrefs();
        const map = prefs.hookADisabledApps;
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

async function setHookAOutfitDisabledForApp(appId: string, disabled: boolean): Promise<void> {
    const key = normalizeHookDAppKey(appId);
    const prefs = await getPrefs();
    const nextMap: Record<string, boolean> = { ...(prefs.hookADisabledApps || {}) };
    if (disabled) nextMap[key] = true;
    else delete nextMap[key];
    await savePrefs({ ...prefs, hookADisabledApps: nextMap });
}

async function resolveEffectiveOutfit(
    characterId: string,
    opts?: ResolveEffectiveOutfitOptions
): Promise<ResolvedEffectiveOutfit> {
    const cid = String(characterId || "").trim();
    const appId = opts && typeof opts.appId === "string" && opts.appId.trim() ? opts.appId.trim() : "core";
    const allowIntimate = !!(opts && opts.allowIntimate === true);
    const localOverride = opts && typeof opts.localOverride === "string" ? opts.localOverride.trim() : "";
    const ignoreProviders = !!(opts && opts.ignoreProviders === true);
    const allowLiveQuery = !!(opts && opts.allowLiveQuery === true);
    const baseSheetOutfit = opts && typeof opts.baseSheetOutfit === "string" ? opts.baseSheetOutfit.trim() : "";

    const ensureFullCoverage = !!(opts && opts.ensureFullCoverage === true);
    const finalizeResolved = async (res: ResolvedEffectiveOutfit): Promise<ResolvedEffectiveOutfit> => {
        const cov = validateOutfitSlotCoverage(res.v5Tags || res.proseSummary);
        res.slotCoverage = cov;
        if (ensureFullCoverage && !cov.valid && !cov.isUndressed && cid) {
            const filled = await fillMissingOutfitSlots(res.v5Tags || res.proseSummary, {
                characterId: cid,
                styleHint: baseSheetOutfit,
                logSource: "Outfit resolve"
            });
            if (filled.filled) {
                res.v5Tags = filled.tags;
                res.proseSummary = res.proseSummary
                    ? `${res.proseSummary}, ${filled.addedTags.join(", ")}`
                    : filled.tags;
                res.slotCoverage = filled.coverage;
                delete res.slotDetails;
            }
        }
        return res;
    };

    const baseResult: ResolvedEffectiveOutfit = {
        source: "base",
        mode: "default",
        v5Tags: baseSheetOutfit,
        suppressTags: "",
        proseSummary: baseSheetOutfit,
        tier: "everyday",
        activeItemIds: [],
        updatedAt: 0
    };

    if (localOverride) {
        return await finalizeResolved({
            source: "local",
            mode: "override",
            v5Tags: localOverride,
            suppressTags: "",
            proseSummary: localOverride,
            tier: "everyday",
            activeItemIds: [],
            updatedAt: Date.now()
        });
    }

    if (!cid || ignoreProviders) return await finalizeResolved(baseResult);
    if (await isHookAOutfitDisabledForApp(appId)) return await finalizeResolved(baseResult);

    const splitCleanTags = (raw: string | undefined): string[] => {
        if (!raw || typeof raw !== "string") return [];
        return raw.split(",").map(t => t.trim()).filter(Boolean);
    };
    const joinUniqueTags = (lists: string[][]): string => {
        const out: string[] = [];
        const seen = new Set<string>();
        for (const list of lists) {
            for (const tag of list) {
                const k = tag.toLowerCase();
                if (!k || seen.has(k)) continue;
                seen.add(k);
                out.push(tag);
            }
        }
        return out.join(", ");
    };
    const combinePatchProse = (lowerProse: string, upperProse: string): string => {
        const lp = (lowerProse || "").trim();
        const up = (upperProse || "").trim();
        if (!lp) return up;
        if (!up) return lp;
        const strippedUpper = up.replace(/^wearing\s+/i, "").trim();
        if (!strippedUpper) return lp;
        if (lp.toLowerCase().includes(strippedUpper.toLowerCase())) return lp;
        return `${lp} with ${strippedUpper}`;
    };

    try {
        await _hydrateOutfitSnapshotCache();
        await _refreshNarrativeOverridesProvider();
        let charMap = _outfitSnapshotCache.get(cid);
        if (allowLiveQuery && outfitProviders.size > 0) {
            const cachedPids = new Set<string>(charMap ? Array.from(charMap.keys()) : []);
            const hasFullOverride = charMap
                ? Array.from(charMap.values()).some(s => s.mode === "override" && !!(s.v5Tags || s.proseSummary))
                : false;
            if (!charMap || charMap.size === 0 || !hasFullOverride) {
                await _queryLiveOutfitProvider(cid, appId, allowIntimate, baseSheetOutfit, cachedPids);
                charMap = _outfitSnapshotCache.get(cid);
            }
        }
        if (!charMap || charMap.size === 0) return await finalizeResolved(baseResult);

        const sortedLayers = Array.from(charMap.values())
            .sort((a, b) => {
                const pa = _getOutfitProviderPriority(a.providerId, a);
                const pb = _getOutfitProviderPriority(b.providerId, b);
                if (pb !== pa) return pb - pa;
                return (b.updatedAt || 0) - (a.updatedAt || 0);
            });

        let adultEligibleChecked = false;
        let adultEligible = false;
        const eligible: ExtOutfitSnapshot[] = [];
        let todayKey: string | null = null;

        for (const layer of sortedLayers) {
            if (!layer) continue;
            let snap: ExtOutfitSnapshot = layer;
            // 9.1.11: a text change on top of a story outfit ends at 4 am, and the story outfit stays.
            if (snap.dayKey && snap.under) {
                if (todayKey === null) todayKey = await phoneDayKey();
                if (snap.dayKey !== todayKey) snap = snap.under;
            }
            if (snap.mode === "default") continue;
            if (!snap.v5Tags && !snap.proseSummary) continue;
            // 9.1.5: what a character said in a text ("changed into my pjs") lasts
            // until the phone's day turns over at 4 am.
            if (snap.dayKey) {
                if (todayKey === null) todayKey = await phoneDayKey();
                if (snap.dayKey !== todayKey) continue;
            }
            if (!snap.stickyAcrossApps && appId !== "core" && appId !== snap.providerId) continue;
            if (snap.tier === "intimate") {
                if (!allowIntimate) continue;
                if (!adultEligibleChecked) {
                    adultEligibleChecked = true;
                    adultEligible = await _isContactAdultEligibleForIntimate(cid);
                }
                if (!adultEligible) continue;
            }
            eligible.push(snap);
        }

        if (eligible.length === 0) return await finalizeResolved(baseResult);

        // Build composition chain from top eligible layer downward until an "override" anchors the stack
        const chain: ExtOutfitSnapshot[] = [eligible[0]];
        if (eligible[0].mode === "patch") {
            for (let i = 1; i < eligible.length; i++) {
                chain.push(eligible[i]);
                if (eligible[i].mode === "override") break;
            }
        }

        const anchor = chain[chain.length - 1];
        let accMode: ExtOutfitMode = anchor.mode;
        let accV5 = anchor.v5Tags || "";
        let accSuppress = anchor.suppressTags || "";
        let accProse = anchor.proseSummary || anchor.v5Tags || "";
        let accTier: ExtOutfitTier = anchor.tier;
        let accItemIds: string[] = anchor.activeItemIds.slice();
        let accUpdatedAt = anchor.updatedAt || 0;

        for (let i = chain.length - 2; i >= 0; i--) {
            const upper = chain[i];
            // 9.1.5: what an upper layer takes off (suppressTags) leaves the lower layers' tags too.
            const lowerKept = removeSuppressedOutfitTags(accV5, upper.suppressTags);
            const merged = mergeOutfitTagsBySlot(splitCleanTags(lowerKept), splitCleanTags(upper.v5Tags));
            accV5 = merged.merged.join(", ");
            accSuppress = joinUniqueTags([
                splitCleanTags(accSuppress),
                splitCleanTags(upper.suppressTags),
                merged.suppressedBase
            ]);
            accProse = combinePatchProse(accProse, upper.proseSummary || upper.v5Tags);
            const itemSet = new Set<string>(accItemIds);
            for (const itemId of upper.activeItemIds) {
                if (itemId && !itemSet.has(itemId)) {
                    itemSet.add(itemId);
                    accItemIds.push(itemId);
                }
            }
            if (upper.tier === "intimate" || upper.tier === "cosplay" || (upper.tier === "dressy" && accTier === "everyday")) {
                accTier = upper.tier;
            }
            accUpdatedAt = Math.max(accUpdatedAt, upper.updatedAt || 0);
        }

        let filteredSlotDetails: ExtOutfitSlotDetail[] | undefined;
        if (chain.length === 1 && Array.isArray(anchor.slotDetails) && anchor.slotDetails.length > 0) {
            const hasIntimateDetail = anchor.slotDetails.some(d => d.intimate === true);
            if (hasIntimateDetail) {
                if (!allowIntimate) {
                    filteredSlotDetails = anchor.slotDetails.filter(d => d.intimate !== true);
                } else {
                    if (!adultEligibleChecked) {
                        adultEligibleChecked = true;
                        adultEligible = await _isContactAdultEligibleForIntimate(cid);
                    }
                    filteredSlotDetails = adultEligible
                        ? anchor.slotDetails
                        : anchor.slotDetails.filter(d => d.intimate !== true);
                }
            } else {
                filteredSlotDetails = anchor.slotDetails;
            }
        }

        return await finalizeResolved({
            source: "provider",
            providerId: chain[0].providerId,
            appliedProviders: chain.map(c => c.providerId),
            mode: accMode,
            v5Tags: accV5,
            suppressTags: accSuppress,
            proseSummary: accProse || accV5,
            tier: accTier,
            activeItemIds: accItemIds,
            updatedAt: accUpdatedAt,
            ...(filteredSlotDetails && filteredSlotDetails.length ? { slotDetails: filteredSlotDetails } : {})
        });
    } catch (e) {
        api.v1.error(`[ExtHooks] resolveEffectiveOutfit failed: ${formatExtHostError(e)}`);
        return await finalizeResolved(baseResult);
    }
}

async function getOutfitStack(
    characterId: string,
    opts?: ResolveEffectiveOutfitOptions
): Promise<{
    characterId: string;
    effective: ResolvedEffectiveOutfit;
    layers: Array<{
        providerId: string;
        priority: number;
        mode: ExtOutfitMode;
        v5Tags: string;
        suppressTags: string;
        proseSummary: string;
        tier: ExtOutfitTier;
        stickyAcrossApps: boolean;
        updatedAt: number;
        reason: string;
        note?: string;
        dayKey?: string;
    }>;
}> {
    const cid = String(characterId || "").trim();
    await _hydrateOutfitSnapshotCache();
    const effective = await resolveEffectiveOutfit(cid, opts);
    const charMap = _outfitSnapshotCache.get(cid);
    const layers = charMap
        ? Array.from(charMap.values())
            .filter(s => s && s.mode !== "default" && !!(s.v5Tags || s.proseSummary))
            .sort((a, b) => {
                const pa = _getOutfitProviderPriority(a.providerId, a);
                const pb = _getOutfitProviderPriority(b.providerId, b);
                if (pb !== pa) return pb - pa;
                return (b.updatedAt || 0) - (a.updatedAt || 0);
            })
            .map(s => ({
                providerId: s.providerId,
                priority: _getOutfitProviderPriority(s.providerId, s),
                mode: s.mode,
                v5Tags: s.v5Tags,
                suppressTags: s.suppressTags,
                proseSummary: s.proseSummary,
                tier: s.tier,
                stickyAcrossApps: s.stickyAcrossApps,
                updatedAt: s.updatedAt,
                reason: s.reason || "",
                ...(s.note ? { note: s.note } : {}),
                ...(s.dayKey ? { dayKey: s.dayKey } : {})
            }))
        : [];
    return { characterId: cid, effective, layers };
}

/**
 * Merges appearance layers in strict priority order:
 * 1. Base Identity (immutable) -> 2. Hex Modifiers (40)
 * -> 3. Provider Wardrobe (60) -> 4. App-Local Override (100)
 */
function assembleLayeredCharacterTags(layers: LayeredCharacterTagsInput): {
    positiveTags: string;
    negativeSuppressTags: string;
    outfitProse: string;
    slotCoverage: OutfitSlotCoverageResult;
} {
    const safe = layers && typeof layers === "object" ? layers : {};
    const splitClean = (raw: string | undefined): string[] => {
        if (!raw || typeof raw !== "string") return [];
        return raw.split(",").map(t => t.trim()).filter(Boolean);
    };

    const baseIdentity = splitClean(safe.baseIdentityTags);
    const baseOutfit = splitClean(safe.baseOutfitTags);
    const hexMods = splitClean(safe.hexModifierTags);
    const resolved = safe.resolvedOutfit || null;
    const localTags = splitClean(safe.localOutfitTags);

    let outfitTags: string[] = baseOutfit.slice();
    let outfitProse = baseOutfit.join(", ");
    const negativeSuppress: string[] = [];
    const weightedSuppress: string[] = [];

    if (localTags.length > 0) {
        const mergedLocal = mergeOutfitTagsBySlot(baseOutfit, localTags);
        outfitTags = mergedLocal.merged;
        for (const s of mergedLocal.suppressedBase) negativeSuppress.push(s);
        outfitProse = outfitTags.join(", ");
    } else if (resolved && resolved.source === "provider") {
        const providerTags = splitClean(resolved.v5Tags);
        if (resolved.mode === "override") {
            outfitTags = providerTags;
        } else if (resolved.mode === "patch") {
            const patchedSlots = mergeOutfitTagsBySlot(baseOutfit, providerTags);
            outfitTags = patchedSlots.merged;
            for (const s of patchedSlots.suppressedBase) negativeSuppress.push(s);
        }
        outfitProse = (resolved.proseSummary || outfitTags.join(", ")).trim();
        for (const st of splitClean(resolved.suppressTags)) {
            if (/^-\d+(?:\.\d+)?::/.test(st)) {
                weightedSuppress.push(st);
            } else {
                negativeSuppress.push(st);
            }
        }
    } else if (resolved && resolved.source === "local") {
        outfitTags = splitClean(resolved.v5Tags);
        outfitProse = (resolved.proseSummary || outfitTags.join(", ")).trim();
    }

    const combined: string[] = [];
    const seen = new Set<string>();
    const pushUnique = (list: string[]) => {
        for (const tag of list) {
            const k = tag.toLowerCase();
            if (!k || seen.has(k)) continue;
            seen.add(k);
            combined.push(tag);
        }
    };

    pushUnique(baseIdentity);
    pushUnique(hexMods);
    pushUnique(outfitTags);
    pushUnique(weightedSuppress);

    return {
        positiveTags: combined.join(", "),
        negativeSuppressTags: Array.from(new Set(negativeSuppress)).join(", "),
        outfitProse,
        slotCoverage: validateOutfitSlotCoverage(outfitTags)
    };
}

// 8.52.0: a new outfit every day, picked within the character's own style.
// Randomness comes from a palette and a mood drawn by the script; the model
// may only use them if they fit the style, and never repeats a recent outfit.
// A hand-written Outfit always wins over the daily one.
const DAILY_PALETTES = ["all black", "black and white", "navy and cream", "charcoal and grey", "earth tones", "olive and tan", "burgundy accents", "deep jewel tones", "soft pastels", "muted blues", "warm neutrals", "camel and white", "forest green accents", "one bold red piece", "denim tones", "rust and mustard", "monochrome beige", "cool greys with silver", "plum and black", "bright summer colours"];

const DAILY_MOODS = ["relaxed", "sharp and polished", "understated", "a little bolder than usual", "comfortable", "put-together", "layered", "minimal", "playful", "their favourite go-to look", "one statement piece", "practical"];

type DailyOutfitRec = { day: string; tags: string; recent: string[] };

async function getDailyOutfits(): Promise<Record<string, DailyOutfitRec>> {
    const v = (await getAppCache() as any).daily_outfits;
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}

async function fashionSenseFor(lorebookId: string, override?: string): Promise<string> {
    if (override && override.trim()) return override.trim();
    try {
        const sh = await getCharacterSheet(lorebookId);
        const cl = String((sh?.fields as any)?.clothing || "").trim();
        if (cl) return cl;
        const ents = await getLorebookEntriesBrief();
        const le = (ents || []).find((x: any) => x && x.id === lorebookId);
        const t = String(le?.text || "").trim();
        if (t) return `(work it out from their lorebook entry)\n${t.slice(0, 2500)}`;
    } catch {}
    return "";
}

const _dailyOutfitBusy = new Map<string, Promise<string>>();

// Today's outfit for a character whose sheet has "New outfit every day" ticked
// (or any character, when reroll is asked for from the sheet).
async function ensureDailyOutfit(lorebookId: string, name: string, reroll = false, styleOverride?: string): Promise<string> {
    if (!lorebookId) return "";
    const key = lorebookId;
    const day = await phoneDayKey();
    const all = await getDailyOutfits();
    const rec = all[key];
    if (!reroll && rec && rec.day === day && rec.tags) return rec.tags;
    if (_dailyOutfitBusy.has(key)) return await (_dailyOutfitBusy.get(key) as Promise<string>);
    const job = (async (): Promise<string> => {
        const fashion = await fashionSenseFor(lorebookId, styleOverride);
        if (!fashion) return rec?.tags || "";
        const palette = DAILY_PALETTES[api.v1.random.int(0, DAILY_PALETTES.length - 1)];
        const mood = DAILY_MOODS[api.v1.random.int(0, DAILY_MOODS.length - 1)];
        const recent = (rec?.recent || []).slice(-6);
        let genderHint = "";
        try {
            const _sh = await getCharacterSheet(lorebookId);
            genderHint = String(_sh?.fields?.gender || "").trim();
            if (!genderHint) {
                const _c = (await getChatState()).contacts.find(x => x.lorebookId === lorebookId);
                genderHint = String(_c?.gender || "").trim();
            }
        } catch {}
        const prompt = `Pick today's outfit for ${name}${genderHint ? ` (${genderHint})` : ""}.\n\nTHEIR STYLE (the outfit MUST fit this; never dress them out of character):\n${fashion}\n\nFor variety, lean toward: colours "${palette}", mood "${mood}". Use these only if they suit their style; otherwise choose the nearest thing that does.\n${recent.length ? `Do not repeat any of these recent outfits:\n${recent.map(r => "- " + r).join("\n")}\n` : ""}\nInclude a complete outfit covering BOTH top and bottom (or a full-body garment) plus shoes and optional accessories.\nAnswer with ONE line of 4 to 8 comma-separated image tags describing only the clothes, shoes and accessories, each with its colour, e.g. "dark jacket, white tee, tailored trousers, leather sneakers, silver watch". No hair, body or pose. Nothing else.`;
        try {
            const gp = await getEffectiveGenParams();
            const res = await routedGenerate([{ role: "user", content: prompt }], { ...gp, max_tokens: 280, temperature: 1 });
            try { await appendOutputTokenUsage(String(res?.choices?.[0]?.text || ""), String(gp.model || ""), "Daily outfit"); } catch {}   // 8.71.0
            const _cleanLines = stripReasoningArtifacts(String(res?.choices?.[0]?.text || "")).split("\n").map(x => x.trim()).filter(Boolean);
            let line = _cleanLines.find(x => x.includes(",") && !/:\s*$/.test(x)) || _cleanLines[0] || "";
            line = line.replace(/^\s*(today'?s\s+)?outfit\s*:\s*/i, "").replace(/^["'\-\s]+|["'\s.]+$/g, "");
            let tags = line.split(",").map(x => x.trim()).filter(x => x && x.length < 60).slice(0, 8).join(", ");
            if (!tags) return rec?.tags || "";
            const _dailyCov = validateOutfitSlotCoverage(tags);
            if (!_dailyCov.valid && !_dailyCov.isUndressed) {
                const _dailyFilled = await fillMissingOutfitSlots(tags, {
                    characterId: lorebookId,
                    characterName: name,
                    styleHint: fashion,
                    maxTags: 10,
                    logSource: "Daily outfit"
                });
                if (_dailyFilled.filled && _dailyFilled.tags) tags = _dailyFilled.tags;
            }
            const fresh = await getAppCache();
            const map: Record<string, DailyOutfitRec> = ((fresh as any).daily_outfits && typeof (fresh as any).daily_outfits === "object") ? (fresh as any).daily_outfits : {};
            map[key] = { day, tags, recent: [...recent, tags].slice(-6) };
            (fresh as any).daily_outfits = map;
            await saveAppCache(fresh);
            api.v1.log(`[Outfit] ${name} today: ${tags}`);
            return tags;
        } catch (err) {
            api.v1.error("[Outfit] could not pick today's outfit", err);
            return rec?.tags || "";
        }
    })();
    _dailyOutfitBusy.set(key, job);
    try { return await job; } finally { _dailyOutfitBusy.delete(key); }
}

// What a character wears in photos and chat context: a Cast Outfit if one is set,
// else an active external outfit provider snapshot, else today's daily outfit.
async function outfitFor(lorebookId: string | undefined, name: string, castE: CameraCastEntry | undefined, appId: string = "core", allowIntimate: boolean = false): Promise<string> {
    if (castE && (castE.outfit || "").trim()) return (castE.outfit as string).trim();
    if (!lorebookId) return "";
    let suppress = "";
    try {
        const resolved = await resolveEffectiveOutfit(lorebookId, {
            appId,
            allowIntimate,
            allowLiveQuery: false
        });
        if (resolved && resolved.source === "provider") {
            // 9.1.5: a layer that only takes pieces off ("not wearing jacket", tags in
            // suppressTags) has prose but no clothes; that prose is not an outfit.
            const fromProvider = (resolved.v5Tags || (resolved.suppressTags ? "" : resolved.proseSummary) || "").trim();
            suppress = resolved.suppressTags || "";
            // 9.1.11: a layer that only adds pieces ("put on a hat") goes on top of today's outfit.
            if (fromProvider && resolved.mode === "patch" && resolved.v5Tags) {
                const daily = await dailyOutfitWithout(lorebookId, name, suppress);
                return daily ? mergeOutfitTagsBySlot(_tagList(daily), _tagList(resolved.v5Tags)).merged.join(", ") : fromProvider;
            }
            if (fromProvider) return fromProvider;
        }
    } catch {}
    return await dailyOutfitWithout(lorebookId, name, suppress);
}

function formatOutfitSlotDetails(details: ExtOutfitSlotDetail[]): string[] {
    const merged: [string, string[]][] = [];
    const indexByLabel = new Map<string, number>();
    for (const d of details) {
        if (!d || !d.label || !d.text) continue;
        const text = d.text.trim();
        if (!text) continue;
        const existingIdx = indexByLabel.get(d.label);
        if (existingIdx !== undefined) {
            merged[existingIdx][1].push(text);
        } else {
            indexByLabel.set(d.label, merged.length);
            merged.push([d.label, [text]]);
        }
    }
    return merged.map(([label, parts]) => `- ${label}: ${parts.join(", ")}`);
}

async function outfitContextEntryFor(
    lorebookId: string | undefined,
    name: string,
    castE: CameraCastEntry | undefined,
    appId: string = "core",
    allowIntimate: boolean = false
): Promise<string> {
    if (castE && (castE.outfit || "").trim()) return `### ${name}\n- Wearing: ${(castE.outfit as string).trim()}`;
    if (!lorebookId) return "";
    let suppress = "";
    try {
        const resolved = await resolveEffectiveOutfit(lorebookId, {
            appId,
            allowIntimate,
            allowLiveQuery: false
        });
        if (resolved && resolved.source === "provider") {
            suppress = resolved.suppressTags || "";
            if (resolved.mode === "patch") {
                const daily = await dailyOutfitWithout(lorebookId, name, suppress);
                if (daily && resolved.v5Tags) {
                    const merged = mergeOutfitTagsBySlot(_tagList(daily), _tagList(resolved.v5Tags)).merged.join(", ");
                    return `### ${name}\n- Wearing: ${merged}`;
                }
            }
            if (resolved.slotDetails && resolved.slotDetails.length > 0) {
                const lines = formatOutfitSlotDetails(resolved.slotDetails);
                if (lines.length) return `### ${name}\n${lines.join("\n")}`;
            }
            const fromProvider = (resolved.v5Tags || (resolved.suppressTags ? "" : resolved.proseSummary) || "").trim();
            if (fromProvider) return `### ${name}\n- Wearing: ${fromProvider}`;
        }
    } catch {}
    const daily = await dailyOutfitWithout(lorebookId, name, suppress);
    return daily ? `### ${name}\n- Wearing: ${daily}` : "";
}

// Today's outfit of a character who has "New outfit every day", or "".
// 9.1.5: pieces taken off since (story, chat) come off today's outfit too.
async function dailyOutfitWithout(lorebookId: string, name: string, suppress: string): Promise<string> {
    try {
        const sh = await getCharacterSheet(lorebookId);
        if (sh && sh.dailyOutfit) return removeSuppressedOutfitTags(await ensureDailyOutfit(lorebookId, name), suppress);
    } catch {}
    return "";
}

function _tagList(tags: string): string[] {
    return String(tags || "").split(",").map(t => t.trim()).filter(Boolean);
}

