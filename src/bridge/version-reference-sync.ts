// ── Bridge: version & reference sync ────────────────────────────────────────
type BridgeImageReferenceSyncEntry = {
    image?: string;
    enabled: boolean;
    character: boolean;
    style: boolean;
    strength: number;
    strengthV5: number;
    outfitImage?: string;
    outfitEnabled: boolean;
    outfitStrength: number;
    fidelity: number;
    styleOverride: boolean;
    cacheSig: string;
};

type BridgeContactRosterEntry = {
    lorebookId: string;
    displayName: string;
    charId: string;
    fullName: string;
};

type ImageRefsBridgeSyncPayload = {
    action: "bulk" | "upsert" | "delete";
    gen: number;
    references?: Record<string, BridgeImageReferenceSyncEntry>;
    ids?: string[];
    contacts?: BridgeContactRosterEntry[];
};

// Seeded from the clock, not 0. The bridge lives as long as the page and
// ignores any gen it has already passed; a script reload restarting at 1 meant
// every reference change was silently ignored until the counter caught up.
let _imageRefsBridgeSyncGen = Date.now();
let _imageRefsBridgeBulkSyncedThisSession = false;
let _imageRefsBridgeBulkSyncInFlight = false;
let _pendingImageRefsBridgeSync: ImageRefsBridgeSyncPayload | null = null;

function invalidateImageRefsBridgeBulkSync(): void {
    _imageRefsBridgeBulkSyncedThisSession = false;
    _imageRefsBridgeBulkSyncInFlight = false;
}

// 9.1.11: push the multi-MB precise reference bulk sync after Home paints instead of blocking window.open.
function scheduleDeferredImageRefsBulkSync(state?: ChatStorage): void {
    if (_imageRefsBridgeBulkSyncedThisSession || _imageRefsBridgeBulkSyncInFlight) return;
    _imageRefsBridgeBulkSyncInFlight = true;
    api.v1.timers.setTimeout(() => {
        void (async () => {
            try {
                if (_imageRefsBridgeBulkSyncedThisSession) return;
                const refs = await getImageReferencesStore();
                const roster: BridgeContactRosterEntry[] = state
                    ? (state.contacts || []).map(c => ({
                        lorebookId: String(c.lorebookId || ""),
                        displayName: typeof c.displayName === "string" ? c.displayName : "",
                        charId: typeof c.charId === "string" ? c.charId : "",
                        fullName: typeof c.fullName === "string" ? c.fullName : ""
                    })).filter(c => !!c.lorebookId)
                    : await buildBridgeContactsRoster();
                const payload: ImageRefsBridgeSyncPayload = {
                    action: "bulk",
                    gen: ++_imageRefsBridgeSyncGen,
                    references: serializeImageReferencesForBridgeSync(refs),
                    contacts: roster
                };
                _imageRefsBridgeBulkSyncedThisSession = true;
                if (_currentScreen === "home" && !isPhoneWindowClosed()) {
                    try {
                        await api.v1.ui.updateParts([
                            { id: "nai-image-references-sync-payload", text: JSON.stringify(payload) } as any
                        ]);
                        return;
                    } catch {}
                }
                _pendingImageRefsBridgeSync = payload;
            } catch (e) {
                api.v1.error("[Bridge] deferred reference bulk sync failed", e);
            } finally {
                _imageRefsBridgeBulkSyncInFlight = false;
            }
        })();
    }, 50);
}

function imageReferenceEntryForBridgeSync(id: string, entry: ImageReferenceEntry): BridgeImageReferenceSyncEntry {
    return {
        image: String(entry.image || ""),
        enabled: entry.enabled !== false,
        character: entry.character !== false,
        style: entry.style !== false,
        strength: clampRefFloat(entry.strength, 1),
        strengthV5: refStrengthV5Of(entry),
        outfitImage: typeof entry.outfitImage === "string" ? entry.outfitImage : "",
        outfitEnabled: entry.outfitEnabled === true && typeof entry.outfitImage === "string" && !!entry.outfitImage.trim(),
        outfitStrength: clampRefStrengthV5(entry.outfitStrength, 1),
        fidelity: clampRefFloat(entry.fidelity, 1),
        styleOverride: entry.styleOverride === true,
        cacheSig: preciseReferenceCacheSig(id, entry)
    };
}

function serializeImageReferencesForBridgeSync(
    refs: Record<string, ImageReferenceEntry>
): Record<string, BridgeImageReferenceSyncEntry> {
    const out: Record<string, BridgeImageReferenceSyncEntry> = {};
    for (const [id, entry] of Object.entries(refs)) {
        // 9.1.5: an outfit photo alone is a reference too.
        if (!referenceEntryHasImage(entry) && !referenceEntryHasOutfit(entry)) continue;
        out[id] = imageReferenceEntryForBridgeSync(id, entry!);
    }
    return out;
}

async function buildBridgeContactsRoster(): Promise<BridgeContactRosterEntry[]> {
    const state = await getChatState();
    return (state.contacts || []).map(c => ({
        lorebookId: String(c.lorebookId || ""),
        displayName: typeof c.displayName === "string" ? c.displayName : "",
        charId: typeof c.charId === "string" ? c.charId : "",
        fullName: typeof c.fullName === "string" ? c.fullName : ""
    })).filter(c => !!c.lorebookId);
}

function pushImageReferenceBridgeSync(
    action: ImageRefsBridgeSyncPayload["action"],
    data: { references?: Record<string, BridgeImageReferenceSyncEntry>; ids?: string[]; contacts?: BridgeContactRosterEntry[] }
): void {
    _pendingImageRefsBridgeSync = {
        action,
        gen: ++_imageRefsBridgeSyncGen,
        references: data.references,
        ids: data.ids,
        contacts: data.contacts
    };
}

function pushImageReferenceBridgeUpsert(characterId: string, entry: ImageReferenceEntry): void {
    pushImageReferenceBridgeSync("upsert", {
        references: { [characterId]: imageReferenceEntryForBridgeSync(characterId, entry) }
    });
}

function pushImageReferenceBridgeMetaPatch(characterId: string, entry: ImageReferenceEntry): void {
    const full = imageReferenceEntryForBridgeSync(characterId, entry);
    // Settings only: neither photo is resent, the bridge keeps what it has.
    const { image: _img, outfitImage: _oimg, ...metaOnly } = full;
    pushImageReferenceBridgeSync("upsert", {
        references: { [characterId]: metaOnly }
    });
}

function pushImageReferenceBridgeDelete(characterId: string): void {
    pushImageReferenceBridgeSync("delete", { ids: [characterId] });
}

function buildImageReferencesBridgeSyncPart(payload: ImageRefsBridgeSyncPayload): UIPart {
    return api.v1.ui.part.box({
        id: "nai-image-references-sync",
        // display:none, not zero-size: these carry every reference photo as text
        // (megabytes), and a zero-size box is still laid out on every reflow.
        // The bridge reads textContent, which works either way.
        style: { display: "none" },
        content: [
            api.v1.ui.part.text({
                id: "nai-image-references-sync-payload",
                text: JSON.stringify(payload),
                style: { fontSize: "0" }
            })
        ]
    });
}

// Delivers the latest pending reference change to the bridge NOW, by patching
// the hidden part already on screen. Sliders do not rebuild their modal, so
// without this a Strength/Fidelity change only reached the bridge the next
// time something re-rendered, and images used whatever values it last had.
async function flushImageRefsBridgeSyncNow(): Promise<void> {
    if (!_pendingImageRefsBridgeSync) return;
    try {
        await api.v1.ui.updateParts([
            { id: "nai-image-references-sync-payload", text: JSON.stringify(_pendingImageRefsBridgeSync) } as any
        ]);
    } catch {}
}

// consume = true for the main phone window: once it has been on screen the
// bridge has it, and carrying it (up to a few hundred KB) on every later redraw
// only pushed the window toward NovelAI's size limit (8.71.0).
function takePendingImageReferencesBridgeSyncPart(consume = false): UIPart | null {
    const payload = _pendingImageRefsBridgeSync;
    if (!payload) return null;
    if (consume) _pendingImageRefsBridgeSync = null;
    return buildImageReferencesBridgeSyncPart(payload);
}

function collectLorebookIdsFromPreciseReference(pr: unknown): string[] {
    if (!pr || typeof pr !== "object") return [];
    const payload = pr as PreciseReferencePayload;
    if (Array.isArray(payload.lorebookIds) && payload.lorebookIds.length > 0) {
        return payload.lorebookIds.map(id => String(id || "").trim()).filter(Boolean);
    }
    if (!Array.isArray(payload.images)) return [];
    return payload.images
        .map(slot => String(slot || "").trim())
        .filter(id => id && !id.startsWith("data:") && id.length < 120);
}

function collectPreciseReferenceLorebookIdsFromRequests(
    requests: Record<string, any>,
    messageIds: Iterable<string>
): Set<string> {
    const ids = new Set<string>();
    for (const mid of messageIds) {
        const req = requests[mid];
        if (!req) continue;
        for (const id of collectLorebookIdsFromPreciseReference(req.preciseReference)) {
            ids.add(id);
        }
    }
    return ids;
}

function messengerMessageIdForImageRequest(msg: ChatMessage): string {
    const activeCur = msg.current ?? 0;
    const activeAttempt = activeCur > 0 && msg.attempts && msg.attempts[activeCur - 1]
        ? msg.attempts[activeCur - 1]
        : null;
    return activeAttempt ? activeAttempt.id : msg.id;
}


async function imageReferencesBridgeHiddenPart(onlyLorebookIds?: Set<string>): Promise<UIPart> {
    if (!onlyLorebookIds || onlyLorebookIds.size === 0) {
        return buildImageReferencesBridgeHiddenPart({});
    }
    const store = await getImageReferencesStore();
    const subset: Record<string, ImageReferenceEntry> = {};
    for (const id of onlyLorebookIds) {
        const entry = store[id];
        if (entry) subset[id] = entry;
    }
    return buildImageReferencesBridgeHiddenPart(subset);
}

// 8.37.0: tells the bridge which version this script needs; an older bridge
// says so on screen instead of quietly missing features.
const REQUIRED_BRIDGE_VERSION = "8.4.34";

// 9.1.6: tells the bridge (8.4.21+) to keep new photos as PNG ("Keep photos as PNG"
// under Settings › Pictures). The bridge remembers the last value it saw.
async function bridgeKeepPngPart(): Promise<UIPart> {
    const on = ((await getPrefs()) as any).keepPngImages === true;
    return api.v1.ui.part.text({
        id: "nai-bridge-keep-png",
        text: on ? "png:on" : "png:off",
        style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", opacity: "0" }
    });
}

// 9.1.11: tells the bridge (8.4.33+) to fit the phone window around the on-screen keyboard
// (Settings › Look). The script cannot see the keyboard or the window's size.
const FIT_WINDOW_PART_ID = "nai-bridge-fit-window";
function fitWindowPartText(on: boolean): string { return on ? "fit:on" : "fit:off"; }
async function bridgeFitWindowPart(): Promise<UIPart> {
    return api.v1.ui.part.text({
        id: FIT_WINDOW_PART_ID,
        text: fitWindowPartText((await getPrefs()).fitWindowToKeyboard === true),
        style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", opacity: "0" }
    });
}

function requiredBridgePart(): UIPart {
    return api.v1.ui.part.text({
        id: "nai-required-bridge",
        text: REQUIRED_BRIDGE_VERSION,
        style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", opacity: "0" }
    });
}

