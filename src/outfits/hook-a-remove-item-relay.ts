// ── Outfits: Hook A remove-item relay ───────────────────────────────────────
// 9.1.5: Core keeps its own outfit layer, "narrative_sync", fed by what the
// story and phone RP say. Priority 75 sits above Dressr's default 60 so a
// story change is not hidden under an older wardrobe snapshot. Any other
// provider that pushes or clears with reason "user_action" (or
// clearExternalOverride: true) drops it again: a manual equip/reset wins.
// It has no script, so it is never live-queried and never sent commands.
const NARRATIVE_SYNC_PROVIDER_ID = "narrative_sync";
// 9.1.5: by default the wardrobe app (Dressr, priority 60) has the final say:
// the story layer sits below it (40) and only shows for characters the
// wardrobe has no outfit for, and story changes the wardrobe cannot express
// are not stored for its characters. "Story changes can override the wardrobe
// app" (prefs.narrativeOverridesProvider) puts it above (75), as first planned.
const NARRATIVE_SYNC_PRIORITY = 75;
const NARRATIVE_SYNC_PRIORITY_BELOW = 40;
let _narrativeOverridesProvider = false;

async function _refreshNarrativeOverridesProvider(): Promise<boolean> {
    try { _narrativeOverridesProvider = (await getPrefs()).narrativeOverridesProvider === true; } catch { }
    return _narrativeOverridesProvider;
}

// True when a wardrobe app has an outfit for this character and has the final say.
async function _wardrobeOwnsOutfit(characterId: string): Promise<boolean> {
    if (await _refreshNarrativeOverridesProvider()) return false;
    await _hydrateOutfitSnapshotCache();
    const m = _outfitSnapshotCache.get(characterId);
    if (!m) return false;
    for (const snap of m.values()) {
        // 9.1.5: only closet apps (handlesItems) count; a uniform layer such as Mapr's does not.
        if (snap.providerId !== NARRATIVE_SYNC_PROVIDER_ID && snap.mode !== "default" && !!(snap.v5Tags || snap.proseSummary) && outfitProviders.get(snap.providerId)?.handlesItems === true) return true;
    }
    return false;
}
const OUTFIT_REMOVE_ACK_TIMEOUT_MS = 450;
const OUTFIT_REMOVE_MSG_TYPES = ["naiphone:outfit:removeItem", "naiphone:outfit:unequip", "dressr:outfit:removeItem", "dressr:outfit:unequip"];

type OutfitRemovalResult = {
    ok: boolean;
    requestId: string;
    characterId: string;
    removed: any[];
    // 9.1.10: pieces the provider kept on because they are locked (Dressr 1.5.0+).
    keptLocked?: any[];
    snapshot?: any;
    error?: string;
    fallback?: boolean;
    providerId?: string;
};

const pendingOutfitRemovals = new Map<string, {
    callerScriptId: string;
    payload: any;
    characterId: string;
    providerId: string;
    timerId: any;
    finish: (r: OutfitRemovalResult) => void;
    runFallback: (why: string) => Promise<OutfitRemovalResult>;
}>();

function _isOverrideClearingReason(payload: any): boolean {
    const reason = typeof (payload && payload.reason) === "string" ? payload.reason.trim() : "";
    return reason === "user_action" || !!(payload && payload.clearExternalOverride === true);
}

function _isRemoveAllPayload(p: any): boolean {
    return !!p && (p.removeAll === true || String(p.slot || "").trim().toLowerCase() === "all");
}

async function _resolveOutfitCharacterId(payload: any): Promise<string> {
    const raw = String((payload && (payload.characterId || payload.contactId || payload.characterName)) || "").trim();
    if (!raw) return "";
    try {
        const contacts = await _cameraContacts();
        if (contacts.some(c => c.lorebookId === raw)) return raw;
        const hit = bestContactForImageName(raw, contacts);
        if (hit && hit.lorebookId) return hit.lorebookId;
    } catch { }
    return raw;
}

// Set while a texting-chat scan runs (scans run one at a time), so every layer
// that scan writes, removal fallbacks included, expires with the phone day.
let _narrativeScanDayKey = "";
// What the change in progress is, in words ("Texting chat: took off stockings").
// Set per CHANGE line, so removal fallbacks that run inside it get it too.
let _narrativeChangeNote = "";

async function _getNarrativeLayer(characterId: string): Promise<ExtOutfitSnapshot | null> {
    await _hydrateOutfitSnapshotCache();
    const m = _outfitSnapshotCache.get(characterId);
    const layer = (m && m.get(NARRATIVE_SYNC_PROVIDER_ID)) || null;
    // A texting layer from an earlier day is no longer in effect: do not build on it.
    // The story layer below it is (9.1.11).
    if (layer && layer.dayKey && layer.dayKey !== await phoneDayKey()) return layer.under || null;
    return layer;
}

async function pushNarrativeOutfit(
    characterId: string,
    snap: { mode: ExtOutfitMode; v5Tags?: string; suppressTags?: string; proseSummary?: string; tier?: ExtOutfitTier; dayKey?: string; note?: string; under?: ExtOutfitSnapshot }
): Promise<void> {
    if (!characterId) return;
    // 9.1.11: a change from a text ends at 4 am, so the story's own layer stays below it. Before,
    // the end date went on the story outfit too, and that was gone the next day.
    const prior = await _getNarrativeLayer(characterId);
    let under = prior && prior.dayKey ? prior.under : (prior || undefined);
    if (!_narrativeScanDayKey) under = snap.dayKey ? (snap.under || (under && {
        ...under,
        // A story change on top of a text change: what came off comes off the story outfit too.
        v5Tags: removeSuppressedOutfitTags(under.v5Tags, snap.suppressTags || ""),
        suppressTags: _joinTagLists(under.suppressTags, snap.suppressTags || "")
    })) : undefined;
    const dayKey = _narrativeScanDayKey || snap.dayKey || "";
    const note = _narrativeChangeNote || snap.note || "";
    await upsertOutfitSnapshot("", {
        ...(dayKey ? { dayKey, ...(under ? { under } : {}) } : {}),
        ...(note ? { note } : {}),
        providerId: NARRATIVE_SYNC_PROVIDER_ID,
        characterId,
        mode: snap.mode,
        v5Tags: snap.v5Tags || "",
        suppressTags: snap.suppressTags || "",
        proseSummary: snap.proseSummary || snap.v5Tags || "",
        tier: snap.tier || "everyday",
        stickyAcrossApps: true,
        priority: _narrativeOverridesProvider ? NARRATIVE_SYNC_PRIORITY : NARRATIVE_SYNC_PRIORITY_BELOW,
        reason: "narrative"
    });
}

// An explicit "nothing on" layer, so image prompts do not fall back to the
// lorebook clothes once a wardrobe app has emptied its snapshot.
async function pushNarrativeUndressed(characterId: string): Promise<void> {
    await pushNarrativeOutfit(characterId, { mode: "override", v5Tags: "nude", proseSummary: "naked", tier: "intimate" });
}

async function clearNarrativeOutfit(characterId: string): Promise<string[]> {
    const res = await clearOutfitSnapshot("", {
        providerId: NARRATIVE_SYNC_PROVIDER_ID,
        characterId: characterId || "__all__",
        reason: "narrative_clear"
    });
    return res.clearedIds;
}

// 9.1.5: does an outfit tag ("black thighhighs") name the piece someone took
// off ("stockings")? The words rarely match exactly, so pieces that are the
// same kind of thing count as the same: legwear, underwear, bra, shirts and
// other tops, jackets, bottoms, shoes, dresses. A tag matches only when it
// names the same kind, so taking off socks never takes the shoes with it.
// 9.1.11: only full words count ("bra" is not in "bracelet"), tops worn over a shirt are their own
// group, and the two halves of a set ("bikini top", "pajama pants") are told apart by their slot.
const GARMENT_GROUPS: string[][] = [
    ["stocking", "thighhigh", "thigh-high", "thigh high", "pantyhose", "tights", "kneehigh", "knee-high", "knee high", "sock", "fishnet", "legwear", "garter"],
    ["panties", "panty", "underwear", "brief", "boxer", "thong", "g-string", "knickers", "underpants", "bloomer"],
    ["bra", "bralette", "bandeau", "sarashi", "chest wrap"],
    ["shirt", "t-shirt", "tshirt", "tee", "blouse", "top", "tank", "tanktop", "croptop", "camisole", "cami", "polo", "turtleneck", "jersey", "tunic", "corset", "bustier", "vest"],
    ["sweater", "hoodie", "sweatshirt", "jumper", "pullover"],
    ["jacket", "coat", "blazer", "parka", "cardigan", "windbreaker", "overcoat", "trenchcoat", "raincoat", "peacoat", "anorak", "outerwear", "cape", "capelet", "cloak"],
    ["pants", "jeans", "trousers", "slacks", "shorts", "skirt", "miniskirt", "microskirt", "leggings", "sweatpants", "joggers", "chinos", "khakis", "bottoms", "culottes", "capris", "hotpants"],
    ["shoe", "sneaker", "boot", "heel", "sandal", "loafer", "flats", "slipper", "pump", "oxford", "clog", "flip-flop", "footwear"],
    ["dress", "gown", "sundress", "jumpsuit", "romper", "overalls", "kimono", "yukata", "uniform"],
    ["swimsuit", "swimwear", "bikini", "bodysuit", "leotard"],
    ["pajama", "pyjama", "pjs", "onesie", "nightgown", "sleepwear"],
    ["robe", "bathrobe"],
    ["glasses", "sunglasses", "spectacles"],
    ["hat", "cap", "beanie", "beret", "helmet"],
    ["glove", "mitten"],
    ["scarf", "scarves"]
];
// A tag in one of these groups is in no other: "bikini top" is swimwear, not a shirt.
const GARMENT_SET_WORDS = ["bikini", "pajama", "boxer"];

function _garmentStem(s: string): string {
    return String(s || "").toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ")
        .replace(/\bdress (?=(?:shoe|boot|sock|shirt|pant|trouser|slack|short)s?\b)/g, "")
        .replace(/\b(?:thigh|knee)[- ]?high (?=(?:boot|heel)s?\b)/g, "").trim();
}

function _hasWholeWord(text: string, word: string): boolean {
    return new RegExp("(?:^|[^a-z])" + escapeRegExp(word) + "(?:s|es)?(?![a-z])").test(text);
}

function _garmentGroupsOf(s: string): number[] {
    const t = _garmentStem(s);
    const out: number[] = [];
    GARMENT_GROUPS.forEach((g, i) => { if (g.some(w => _hasWholeWord(t, w))) out.push(i); });
    const set = out.filter(i => GARMENT_SET_WORDS.some(w => GARMENT_GROUPS[i].indexOf(w) !== -1));
    return set.length ? set : out;
}

function garmentTagMatchesPiece(tag: string, piece: string): boolean {
    const t = _garmentStem(tag), p = _garmentStem(piece).replace(/^(?:my|her|his|their|the|a|an)\s+/, "");
    if (!t || !p || p.length < 3) return false;
    const direct = t === p || _hasWholeWord(t, p.replace(/s$/, ""));
    const ts = classifyOutfitTagSlot(t), ps = classifyOutfitTagSlot(p);
    if (ts !== ps && ts !== "other" && ps !== "other") {
        // "pajamas" takes both halves of them. "pajama top" leaves the pants on.
        return direct && ps === "full_body" && ts !== "footwear";
    }
    if (direct) return true;
    const pg = _garmentGroupsOf(p);
    if (!pg.length) return false;
    const tg = _garmentGroupsOf(t);
    return tg.some(i => pg.indexOf(i) !== -1);
}

// Drops tags that a suppress list takes off. Weighted negatives ("-2::hat::")
// are prompt tricks, not pieces, and are left to the negative prompt.
function removeSuppressedOutfitTags(tags: string, suppress: string): string {
    const sup = String(suppress || "").split(",").map(x => x.trim()).filter(x => !!x && !/^-\d/.test(x));
    if (!sup.length) return tags;
    return String(tags || "").split(",").map(x => x.trim()).filter(x => !!x && !sup.some(s => garmentTagMatchesPiece(x, s))).join(", ");
}

function _joinTagLists(...lists: string[]): string {
    const out: string[] = [];
    for (const l of lists) for (const t of String(l || "").split(",").map(x => x.trim()).filter(Boolean)) {
        if (!out.some(o => o.toLowerCase() === t.toLowerCase())) out.push(t);
    }
    return out.join(", ");
}

// The pieces a removeItem payload names, lower-case, without duplicates.
function _removalPieces(p: any): string[] {
    const wanted: string[] = [];
    for (const v of [p && p.slot, ...(p && Array.isArray(p.slots) ? p.slots : []), p && p.itemName, p && p.piece, p && p.query, p && p.tag]) {
        const s = String(v || "").trim().toLowerCase();
        if (s && s !== "all" && wanted.indexOf(s) === -1) wanted.push(s);
    }
    return wanted;
}

// Core-side removal when no wardrobe provider answers: take the pieces off the
// character's current effective outfit and store the rest as a narrative layer.
async function _applyNarrativeRemovalFallback(characterId: string, p: any): Promise<{ removed: any[] }> {
    // 9.1.5: the wardrobe app has the final say for its characters; what it could
    // not remove (it does not have that piece) stays as the wardrobe shows it.
    if (await _wardrobeOwnsOutfit(characterId)) return { removed: [] };
    if (_isRemoveAllPayload(p)) {
        await pushNarrativeUndressed(characterId);
        return { removed: [{ slot: "all", itemId: "", name: "all clothing" }] };
    }
    const wanted = _removalPieces(p);
    if (!wanted.length) return { removed: [] };
    // 9.1.5: what NAIPhone took off before stays off; each removal adds to the list.
    const prior = await _getNarrativeLayer(characterId);
    const priorSup = prior ? prior.suppressTags : "";
    const priorDay = prior ? prior.dayKey : undefined;
    const slotNames: Record<string, OutfitSlotKind> = { top: "top", tops: "top", upper: "top", outerwear: "top", bottom: "bottom", bottoms: "bottom", lower: "bottom", full_body: "full_body", "full body": "full_body", footwear: "footwear", shoes: "footwear" };
    const kinds = new Set<OutfitSlotKind>();
    const words: string[] = [];
    for (const w of wanted) {
        if (slotNames[w]) kinds.add(slotNames[w]);
        else words.push(w);
    }
    let current = "", patch = "", daily = "", isPatch = false;
    try {
        const eff = await resolveEffectiveOutfit(characterId, { appId: "core", allowIntimate: true, allowLiveQuery: false });
        current = eff.source === "provider" ? (eff.v5Tags || "") : "";
        // 9.1.11: a "patch" layer holds only the pieces that went on ("red scarf"). The rest of the
        // clothes are today's outfit, or only in the lorebook.
        isPatch = !!current && eff.mode === "patch";
        const c = (await _cameraContacts()).find(x => x.lorebookId === characterId);
        const name = c ? String(c.displayName || "") : "";
        if (isPatch) {
            patch = current;
            daily = await dailyOutfitWithout(characterId, name, eff.suppressTags);
            if (daily) current = mergeOutfitTagsBySlot(_tagList(daily), _tagList(patch)).merged.join(", ");
        } else if (!current) current = await outfitFor(characterId, name, undefined, "core");
    } catch { }
    const tags = _tagList(current);
    const isHit = (tag: string): boolean => kinds.has(classifyOutfitTagSlot(tag)) || words.some(w => garmentTagMatchesPiece(tag, w));
    let hits = tags.filter(isHit);
    // No tag names the piece ("shirt" for a sweater). The only piece in the same slot is the one that is meant.
    if (!hits.length) for (const w of words) {
        const slot = classifyOutfitTagSlot(w);
        const same = slot === "top" || slot === "bottom" || slot === "full_body" ? tags.filter(t => classifyOutfitTagSlot(t) === slot && isOuterwearTag(t) === isOuterwearTag(w)) : [];
        if (same.length === 1 && hits.indexOf(same[0]) === -1) hits.push(same[0]);
    }
    const kept = tags.filter(t => hits.indexOf(t) === -1);
    const removed: any[] = hits.map(t => ({ slot: classifyOutfitTagSlot(t), itemId: "", name: t }));
    const sup = _joinTagLists(priorSup, removed.map(r => r.name).join(", "));
    // With an unknown rest of the clothes, nothing left in the list does not mean naked.
    if (removed.length && (!isPatch || daily) && !kept.some(t => isClothingTag(t))) {
        await pushNarrativeUndressed(characterId);
        return { removed };
    }
    if (removed.length) {
        const left = isPatch ? _tagList(patch).filter(t => hits.indexOf(t) === -1).join(", ") : kept.join(", ");
        await pushNarrativeOutfit(characterId, { mode: isPatch ? "patch" : "override", v5Tags: left, suppressTags: sup, proseSummary: left || `not wearing ${sup}`, dayKey: priorDay });
        return { removed };
    }
    // The current tags are unknown (lorebook prose only): just keep the pieces out of the picture.
    const more = wanted.filter(w => !slotNames[w]);
    if (!more.length) return { removed: [] };
    const allSup = _joinTagLists(priorSup, more.join(", "));
    // 9.1.11: what the layer puts on stays. It was lost when a piece came off that it does not have.
    const keep = prior && prior.v5Tags ? prior : null;
    await pushNarrativeOutfit(characterId, keep
        ? { mode: keep.mode, v5Tags: keep.v5Tags, suppressTags: allSup, proseSummary: keep.proseSummary, tier: keep.tier, dayKey: priorDay }
        : { mode: "patch", v5Tags: "", suppressTags: allSup, proseSummary: `not wearing ${allSup}`, dayKey: priorDay });
    return { removed: more.map(s => ({ slot: "", itemId: "", name: s })) };
}

async function _reconcileNarrativeAfterRemoval(characterId: string, payload: any, ack: any): Promise<void> {
    if (!characterId) return;
    const snap = ack && ack.snapshot ? _normalizeOutfitSnapshot({ characterId, ...ack.snapshot }) : null;
    if (_isRemoveAllPayload(payload) && (!snap || (snap.mode === "default" && !snap.v5Tags && !snap.proseSummary))) {
        await pushNarrativeOutfit(characterId, { mode: "override", v5Tags: "nude", proseSummary: "naked", tier: "intimate", note: "Wardrobe app removed everything" });
        return;
    }
    // 9.1.5: the wardrobe app took this piece off; NAIPhone's own layer may still
    // hold pieces it took off earlier (ones the wardrobe never had). Clearing the
    // layer put those back on, so instead take this piece off the layer too.
    const layer = await _getNarrativeLayer(characterId);
    if (!layer) return;
    // 9.1.10: a locked piece stays on. The asked-for names may name it, so use
    // only what the provider says came off, and nothing when that is empty.
    const keptLocked = !!(ack && Array.isArray(ack.keptLocked) && ack.keptLocked.length);
    const removedNames = ack && Array.isArray(ack.removed) ? ack.removed.map((r: any) => String((r && r.name) || "").trim()) : [];
    if (keptLocked && !removedNames.some(Boolean)) return;
    const names = [
        ...removedNames,
        ...(keptLocked ? [] : _removalPieces(payload))
    ].filter(Boolean).join(", ");
    const sup = _joinTagLists(layer.suppressTags, names);
    const keptTags = removeSuppressedOutfitTags(layer.v5Tags, names);
    if (layer.mode === "override" && layer.v5Tags && keptTags !== layer.v5Tags && !keptTags.split(",").some(t => isClothingTag(t.trim()))) {
        await pushNarrativeOutfit(characterId, { mode: "override", v5Tags: "nude", proseSummary: "naked", tier: "intimate", note: layer.note, dayKey: layer.dayKey });
        return;
    }
    await pushNarrativeOutfit(characterId, {
        mode: layer.mode,
        v5Tags: keptTags,
        suppressTags: sup,
        proseSummary: keptTags === layer.v5Tags && layer.proseSummary ? layer.proseSummary : (keptTags || `not wearing ${sup}`),
        tier: layer.tier,
        note: layer.note,
        dayKey: layer.dayKey
    });
}

/**
 * 9.1.5: Forwards a removeItem command to the matching (targetProviderId) or
 * highest-priority outfit provider, waits ~450 ms for its removeItemAck, and
 * falls back to the narrative_sync layer when nobody answers.
 * callerScriptId: the app that asked (gets the ack relayed), or "" for Core/RPC.
 */
async function requestOutfitItemRemoval(payload: any, callerScriptId: string): Promise<OutfitRemovalResult> {
    const p = payload && typeof payload === "object" ? payload : {};
    const callerReqId = String(p.requestId || "").trim();
    const requestId = callerReqId || `outfit_rm_${Date.now()}_${api.v1.random.int(1000, 9999)}`;
    const wantsAck = !!callerScriptId && (!!callerReqId || p.expectAck === true);
    const characterId = await _resolveOutfitCharacterId(p);
    const sendCallerAck = async (r: OutfitRemovalResult): Promise<void> => {
        if (!wantsAck) return;
        await _sendDirectHookMessage(callerScriptId, { ...r, type: "naiphone:outfit:removeItemAck" });
    };
    const runFallback = async (why: string): Promise<OutfitRemovalResult> => {
        let removed: any[] = [];
        const outerNote = _narrativeChangeNote;
        if (!outerNote) {
            const who = callerScriptId ? resolveHookProviderAppLabel(callerScriptId, callerScriptId) : "an app";
            _narrativeChangeNote = `Removal asked by ${who} (${why})`;
        }
        try { removed = (await _applyNarrativeRemovalFallback(characterId, p)).removed; } catch { }
        if (!outerNote) _narrativeChangeNote = "";
        const r: OutfitRemovalResult = {
            ok: removed.length > 0,
            requestId,
            characterId,
            removed,
            fallback: true,
            providerId: NARRATIVE_SYNC_PROVIDER_ID,
            ...(removed.length ? {} : { error: why })
        };
        await sendCallerAck(r);
        return r;
    };
    if (!characterId) {
        const r: OutfitRemovalResult = { ok: false, requestId, characterId: "", removed: [], error: "Missing characterId" };
        await sendCallerAck(r);
        return r;
    }
    const selfId = getNaiphoneHostScriptId();
    const targetPid = String(p.targetProviderId || "").trim();
    const candidates = Array.from(outfitProviders.values())
        .filter(x => x.capability === "outfit_provider" && !!x.scriptId && x.scriptId !== selfId && x.providerId !== NARRATIVE_SYNC_PROVIDER_ID)
        .sort((a, b) => b.priority - a.priority);
    const provider = targetPid ? (candidates.find(x => x.providerId === targetPid) || null) : (candidates.find(x => x.handlesItems === true) || null);
    if (!provider) return await runFallback(targetPid ? `Outfit provider ${targetPid} is not registered` : "No outfit provider registered");

    return await new Promise<OutfitRemovalResult>((resolve) => {
        let settled = false;
        const finish = (r: OutfitRemovalResult) => {
            if (settled) return;
            settled = true;
            resolve(r);
        };
        const timerId = api.v1.timers.setTimeout(() => {
            if (!pendingOutfitRemovals.has(requestId)) return;
            pendingOutfitRemovals.delete(requestId);
            void runFallback(`${provider.providerId} did not answer`).then(finish, () => finish({ ok: false, requestId, characterId, removed: [], error: "Fallback failed" }));
        }, OUTFIT_REMOVE_ACK_TIMEOUT_MS);
        pendingOutfitRemovals.set(requestId, { callerScriptId: wantsAck ? callerScriptId : "", payload: p, characterId, providerId: provider.providerId, timerId, finish, runFallback });
        void (async () => {
            try {
                await _sendDirectHookMessage(provider.scriptId, {
                    ...p,
                    type: "naiphone:outfit:removeItem",
                    requestId,
                    expectAck: true,
                    characterId,
                    targetProviderId: provider.providerId
                });
            } catch { }
        })();
    });
}

async function handleOutfitRemoveAck(fromScriptId: string, data: any): Promise<void> {
    const requestId = String((data && data.requestId) || "").trim();
    const pending = requestId ? pendingOutfitRemovals.get(requestId) : undefined;
    if (!pending) return;
    pendingOutfitRemovals.delete(requestId);
    clearPendingTimer(pending.timerId);
    try {
        if (data.ok !== true) {
            // The wardrobe had no such piece (lorebook clothes, say): Core takes it off instead.
            pending.finish(await pending.runFallback(String(data.error || "Provider could not remove it")));
            return;
        }
        const characterId = String(data.characterId || pending.characterId || "").trim();
        await _reconcileNarrativeAfterRemoval(characterId, pending.payload, data);
        const r: OutfitRemovalResult = {
            ok: true,
            requestId,
            characterId,
            removed: Array.isArray(data.removed) ? data.removed : [],
            ...(Array.isArray(data.keptLocked) && data.keptLocked.length ? { keptLocked: data.keptLocked } : {}),
            ...(data.snapshot ? { snapshot: data.snapshot } : {}),
            providerId: pending.providerId
        };
        if (pending.callerScriptId) {
            await _sendDirectHookMessage(pending.callerScriptId, { ...r, type: "naiphone:outfit:removeItemAck" });
        }
        pending.finish(r);
    } catch (e) {
        api.v1.error(`[ExtHooks] removeItemAck from ${fromScriptId || "?"} failed: ${formatExtHostError(e)}`);
        pending.finish({ ok: false, requestId, characterId: pending.characterId, removed: [], error: "Ack handling failed" });
    }
}

