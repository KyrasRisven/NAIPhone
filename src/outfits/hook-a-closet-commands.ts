// ── Outfits: Hook A closet commands ─────────────────────────────────────────
// 9.1.5: a wardrobe app tells Core what clothes each character owns and where
// they are (naiphone:outfit:pushWardrobe), so replies know what they can reach
// right now and what is back at home. And anyone can tell the wardrobe app
// about a piece the story adds (worn for now, worn and kept, or just kept)
// or takes away for good (destroyed, lost, given away): naiphone:outfit:addItem
// and naiphone:outfit:discardItem, relayed like removeItem, with an ack.
type ExtWardrobeItem = { name: string; slot: string; tier: string; worn: boolean };
type ExtWardrobePlace = { place: string; label: string; reachable: boolean; items: ExtWardrobeItem[] };
type ExtWardrobe = { providerId: string; characterId: string; here: string; places: ExtWardrobePlace[]; updatedAt: number };

const STORAGE_KEY_WARDROBES_TEMP = "naiphone_wardrobes";
const _wardrobeCache = new Map<string, Map<string, ExtWardrobe>>();
let _wardrobeCacheHydrated = false;

function _normalizeWardrobe(raw: any, fallbackProvider: string): ExtWardrobe | null {
    if (!raw || typeof raw !== "object") return null;
    const characterId = String(raw.characterId || "").trim();
    if (!characterId) return null;
    const places: ExtWardrobePlace[] = (Array.isArray(raw.places) ? raw.places : []).slice(0, 8).map((p: any) => ({
        place: String((p && p.place) || "").trim().slice(0, 40) || "home",
        label: String((p && p.label) || (p && p.place) || "").trim().slice(0, 80),
        reachable: !!(p && p.reachable !== false),
        items: (Array.isArray(p && p.items) ? p.items : []).slice(0, 80).map((it: any) => ({
            name: String((it && it.name) || "").trim().slice(0, 80),
            slot: String((it && it.slot) || "").trim().slice(0, 24),
            tier: String((it && it.tier) || "everyday").trim().slice(0, 16),
            worn: !!(it && it.worn === true)
        })).filter((it: ExtWardrobeItem) => !!it.name)
    }));
    return {
        providerId: String(raw.providerId || fallbackProvider || "external").trim(),
        characterId,
        here: String(raw.here || "").trim().slice(0, 80),
        places,
        updatedAt: typeof raw.updatedAt === "number" && isFinite(raw.updatedAt) ? raw.updatedAt : Date.now()
    };
}

async function _hydrateWardrobeCache(): Promise<void> {
    if (_wardrobeCacheHydrated) return;
    _wardrobeCacheHydrated = true;
    try {
        const parsed = _tryParseObjectLikeStorageValue(await tryTempStorageGet(STORAGE_KEY_WARDROBES_TEMP));
        if (!parsed || typeof parsed !== "object") return;
        for (const cid of Object.keys(parsed)) {
            for (const pid of Object.keys((parsed as any)[cid] || {})) {
                const w = _normalizeWardrobe((parsed as any)[cid][pid], pid);
                if (!w) continue;
                if (!_wardrobeCache.has(w.characterId)) _wardrobeCache.set(w.characterId, new Map());
                _wardrobeCache.get(w.characterId)!.set(w.providerId, w);
            }
        }
    } catch { }
}

async function upsertWardrobe(fromScriptId: string, payload: any): Promise<boolean> {
    await _hydrateWardrobeCache();
    const w = _normalizeWardrobe(payload, fromScriptId);
    if (!w) return false;
    const empty = !w.places.some(p => p.items.length);
    if (empty) {
        const m = _wardrobeCache.get(w.characterId);
        if (m) { m.delete(w.providerId); if (!m.size) _wardrobeCache.delete(w.characterId); }
    } else {
        if (!_wardrobeCache.has(w.characterId)) _wardrobeCache.set(w.characterId, new Map());
        _wardrobeCache.get(w.characterId)!.set(w.providerId, w);
    }
    try {
        const rec: Record<string, Record<string, ExtWardrobe>> = {};
        for (const [cid, m] of _wardrobeCache.entries()) {
            rec[cid] = {};
            for (const [pid, x] of m.entries()) rec[cid][pid] = x;
        }
        await tryTempStorageSet(STORAGE_KEY_WARDROBES_TEMP, rec);
    } catch { }
    return true;
}

// The closet of the highest-priority wardrobe app that has one for this character.
async function getWardrobe(characterId: string): Promise<ExtWardrobe | null> {
    await _hydrateWardrobeCache();
    const m = _wardrobeCache.get(characterId);
    if (!m || !m.size) return null;
    const all = Array.from(m.values());
    all.sort((a, b) => _getOutfitProviderPriority(b.providerId) - _getOutfitProviderPriority(a.providerId));
    return all[0];
}

// One line for a reply prompt: what they have on them, and what is elsewhere
// and out of reach right now. Intimate pieces only where allowed.
async function wardrobeContextLine(characterId: string, name: string, allowIntimate: boolean): Promise<string> {
    const w = await getWardrobe(characterId);
    if (!w) return "";
    const list = (items: ExtWardrobeItem[]) => {
        const names = items.filter(it => allowIntimate || it.tier !== "intimate").map(it => it.name);
        return names.length > 14 ? `${names.slice(0, 14).join(", ")} and ${names.length - 14} more` : names.join(", ");
    };
    const parts: string[] = [];
    for (const p of w.places) {
        const spare = list(p.items.filter(it => !it.worn));
        if (!spare) continue;
        const where = p.label || p.place;
        parts.push(p.reachable
            ? `${where} (can get to them now): ${spare}`
            : `${where} (out of reach right now${w.here ? `, they are at ${w.here}` : ""}): ${spare}`);
    }
    return parts.length ? `${name}'s other clothes: ${parts.join("; ")}` : "";
}

// 9.1.5: "wear" / "release" are whole outfits (a uniform from Mapr): the closet
// app makes the named outfit if it has none, swaps the character into it, and on
// release puts back what they wore before. Core has no fallback for these; the
// caller keeps its own layer when no closet app takes it.
type OutfitItemChangeKind = "add" | "discard" | "wear" | "release";
const OUTFIT_ITEM_MSG: Record<OutfitItemChangeKind, { type: string; ack: string }> = {
    add: { type: "naiphone:outfit:addItem", ack: "naiphone:outfit:addItemAck" },
    discard: { type: "naiphone:outfit:discardItem", ack: "naiphone:outfit:discardItemAck" },
    wear: { type: "naiphone:outfit:wearOutfit", ack: "naiphone:outfit:wearOutfitAck" },
    release: { type: "naiphone:outfit:releaseOutfit", ack: "naiphone:outfit:releaseOutfitAck" }
};
// A whole outfit can mean several new closet items, so the closet app gets longer.
const OUTFIT_WEAR_ACK_TIMEOUT_MS = 2500;
const pendingOutfitItemChanges = new Map<string, {
    kind: OutfitItemChangeKind;
    callerScriptId: string;
    payload: any;
    characterId: string;
    providerId: string;
    timerId: any;
    finish: (r: any) => void;
    runFallback: (why: string) => Promise<any>;
}>();

// The piece an addItem names, from payload.item or flat fields.
function _addItemPiece(p: any): { name: string; v5Tags: string; slot: string; tier: string; suppressTags: string; description: string } {
    const it = p && typeof p.item === "object" && p.item ? p.item : (p || {});
    const name = String(it.name || it.itemName || p.itemName || it.v5Tags || "").trim().slice(0, 80);
    return {
        name,
        v5Tags: String(it.v5Tags || it.tags || name).trim(),
        slot: String(it.slot || "").trim(),
        tier: String(it.tier || "").trim(),
        suppressTags: String(it.suppressTags || "").trim(),
        description: String(it.description || it.proseSummary || "").trim().slice(0, 300)
    };
}

function _addItemAction(p: any): "wear" | "wear_keep" | "keep" {
    const a = String((p && p.action) || "").trim().toLowerCase();
    return a === "keep" ? "keep" : a === "wear_keep" || a === "wear_and_keep" ? "wear_keep" : "wear";
}

// Core's own version when no wardrobe app takes it: wearing goes on the story
// layer (it cannot keep a closet), losing a piece takes it off the story layer.
async function _outfitItemChangeFallback(kind: OutfitItemChangeKind, characterId: string, p: any): Promise<{ ok: boolean; error?: string; items: any[] }> {
    if (kind === "wear" || kind === "release") return { ok: false, error: "No wardrobe app took the outfit", items: [] };
    if (kind === "discard") {
        const r = await _applyNarrativeRemovalFallback(characterId, p);
        return { ok: r.removed.length > 0, items: r.removed, ...(r.removed.length ? {} : { error: "Nothing to take away" }) };
    }
    const piece = _addItemPiece(p);
    if (!piece.v5Tags) return { ok: false, error: "Missing item", items: [] };
    if (_addItemAction(p) === "keep") return { ok: false, error: "No wardrobe app to keep it in", items: [] };
    if (await _wardrobeOwnsOutfit(characterId)) return { ok: false, error: "The wardrobe app has the final say", items: [] };
    const tags = piece.v5Tags.split(",").map(t => t.trim()).filter(Boolean);
    const layer = await _getNarrativeLayer(characterId);
    if (layer && layer.v5Tags && layer.tier !== "intimate" && p.replaceOutfit !== true) {
        const merged = mergeOutfitTagsBySlot(layer.v5Tags.split(",").map(t => t.trim()).filter(Boolean), tags);
        await pushNarrativeOutfit(characterId, { mode: layer.mode, v5Tags: merged.merged.join(", "), suppressTags: layer.suppressTags, tier: layer.tier, dayKey: layer.dayKey });
    } else {
        await pushNarrativeOutfit(characterId, { mode: p.replaceOutfit === true || (layer && layer.tier === "intimate") ? "override" : "patch", v5Tags: tags.join(", "), suppressTags: piece.suppressTags });
    }
    return { ok: true, items: [{ name: piece.name, slot: piece.slot, itemId: "" }] };
}

async function requestOutfitItemChange(kind: OutfitItemChangeKind, payload: any, callerScriptId: string): Promise<any> {
    const p = payload && typeof payload === "object" ? payload : {};
    const msg = OUTFIT_ITEM_MSG[kind];
    const callerReqId = String(p.requestId || "").trim();
    const requestId = callerReqId || `outfit_${kind}_${Date.now()}_${api.v1.random.int(1000, 9999)}`;
    const wantsAck = !!callerScriptId && (!!callerReqId || p.expectAck === true);
    const characterId = await _resolveOutfitCharacterId(p);
    const sendCallerAck = async (r: any) => {
        if (wantsAck) await _sendDirectHookMessage(callerScriptId, { ...r, type: msg.ack });
    };
    const runFallback = async (why: string): Promise<any> => {
        const outerNote = _narrativeChangeNote;
        if (!outerNote && (kind === "add" || kind === "discard")) {
            const who = callerScriptId ? resolveHookProviderAppLabel(callerScriptId, callerScriptId) : "an app";
            const piece = kind === "add" ? _addItemPiece(p).name : String(p.itemName || p.slot || "a piece");
            _narrativeChangeNote = `${kind === "add" ? "Put on" : `Lost (${String(p.why || "gone")})`} ${piece}, asked by ${who}`;
        }
        let res: { ok: boolean; error?: string; items: any[] } = { ok: false, error: why, items: [] };
        try { res = await _outfitItemChangeFallback(kind, characterId, p); } catch { }
        if (!outerNote) _narrativeChangeNote = "";
        const r = { ok: res.ok, requestId, characterId, items: res.items, fallback: true, providerId: NARRATIVE_SYNC_PROVIDER_ID, ...(res.ok ? {} : { error: res.error || why }) };
        await sendCallerAck(r);
        return r;
    };
    if (!characterId) {
        const r = { ok: false, requestId, characterId: "", items: [], error: "Missing characterId" };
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

    return await new Promise<any>((resolve) => {
        let settled = false;
        const finish = (r: any) => { if (!settled) { settled = true; resolve(r); } };
        const timerId = api.v1.timers.setTimeout(() => {
            if (!pendingOutfitItemChanges.has(requestId)) return;
            pendingOutfitItemChanges.delete(requestId);
            void runFallback(`${provider.providerId} did not answer`).then(finish, () => finish({ ok: false, requestId, characterId, items: [], error: "Fallback failed" }));
        }, kind === "wear" || kind === "release" ? OUTFIT_WEAR_ACK_TIMEOUT_MS : OUTFIT_REMOVE_ACK_TIMEOUT_MS);
        pendingOutfitItemChanges.set(requestId, { kind, callerScriptId: wantsAck ? callerScriptId : "", payload: p, characterId, providerId: provider.providerId, timerId, finish, runFallback });
        void (async () => {
            try {
                await _sendDirectHookMessage(provider.scriptId, { ...p, type: msg.type, requestId, expectAck: true, characterId, targetProviderId: provider.providerId });
            } catch { }
        })();
    });
}

async function handleOutfitItemChangeAck(fromScriptId: string, data: any): Promise<void> {
    const requestId = String((data && data.requestId) || "").trim();
    const pending = requestId ? pendingOutfitItemChanges.get(requestId) : undefined;
    if (!pending) return;
    pendingOutfitItemChanges.delete(requestId);
    clearPendingTimer(pending.timerId);
    try {
        if (data.ok !== true) {
            pending.finish(await pending.runFallback(String(data.error || "Provider could not do it")));
            return;
        }
        const characterId = String(data.characterId || pending.characterId || "").trim();
        // A piece gone for good also leaves NAIPhone's own layer, like a removal.
        if (pending.kind === "discard") await _reconcileNarrativeAfterRemoval(characterId, pending.payload, { ...data, removed: data.items });
        const r = {
            ok: true, requestId, characterId, items: Array.isArray(data.items) ? data.items : [],
            ...(data.snapshot ? { snapshot: data.snapshot } : {}),
            // wear / release acks also say which outfit and whether it was new or put back.
            ...(data.outfitId ? { outfitId: String(data.outfitId) } : {}),
            ...(data.outfitName ? { outfitName: String(data.outfitName) } : {}),
            ...(typeof data.created === "boolean" ? { created: data.created } : {}),
            ...(typeof data.restored === "boolean" ? { restored: data.restored } : {}),
            providerId: pending.providerId
        };
        if (pending.callerScriptId) await _sendDirectHookMessage(pending.callerScriptId, { ...r, type: OUTFIT_ITEM_MSG[pending.kind].ack });
        pending.finish(r);
    } catch (e) {
        api.v1.error(`[ExtHooks] outfit item ack from ${fromScriptId || "?"} failed: ${formatExtHostError(e)}`);
        pending.finish({ ok: false, requestId, characterId: pending.characterId, items: [], error: "Ack handling failed" });
    }
}

