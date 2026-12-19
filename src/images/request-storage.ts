// ── Images: request storage ─────────────────────────────────────────────────
type ImageRequestCategory = "messenger" | "scrollr" | "bloomr" | "lustron" | "various";
type ImageRequestsStorage = Record<ImageRequestCategory, Record<string, any>>;

const IMAGE_REQUEST_CATEGORIES: ImageRequestCategory[] = ["messenger", "scrollr", "bloomr", "lustron", "various"];
let _imageRequestCategoryIndex: Record<string, ImageRequestCategory> = {};
let _imageRequestCategoryIndexReady = false;

function createEmptyImageRequestsStorage(): ImageRequestsStorage {
    return { messenger: {}, scrollr: {}, bloomr: {}, lustron: {}, various: {} };
}

function isLikelyReferenceBase64Payload(value: string): boolean {
    const t = String(value || "").trim();
    if (!t) return false;
    if (t.startsWith("data:image")) return true;
    return t.length > 180;
}

function sanitizePreciseReferenceForPersistence(pr: any): any {
    if (!pr || typeof pr !== "object" || !Array.isArray(pr.images)) return pr;
    const loreIds: string[] = Array.isArray(pr.lorebookIds) ? pr.lorebookIds.map(String) : [];
    const images: string[] = pr.images.map((img: any, i: number) => {
        const id = loreIds[i] || "";
        if (id && (img === id || !isLikelyReferenceBase64Payload(String(img || "")))) return id;
        if (id) return id;
        return String(img || "");
    });
    return { ...pr, images, lorebookIds: loreIds.length ? loreIds : images };
}

function sanitizeImageRequestRecord(req: any): any {
    if (!req || typeof req !== "object" || Array.isArray(req)) return req;
    const out = { ...req };
    if (out.preciseReference) {
        out.preciseReference = sanitizePreciseReferenceForPersistence(out.preciseReference);
    }
    // JPEG previews live in Bridge IDB — keep base64 out of the UI/storage working set.
    if (typeof out.base64 === "string") delete out.base64;
    return out;
}

function imageRequestHasStoredPreview(req: any): boolean {
    if (!req || typeof req !== "object") return false;
    if (req.seed) return true;
    return typeof req.base64 === "string" && req.base64.length > 0;
}

async function getMessengerImageRequestsForMessageIds(messageIds: Set<string>): Promise<Record<string, any>> {
    if (messageIds.size === 0) return {};
    const categorized = await getImageRequestsByCategory();
    const out: Record<string, any> = {};
    for (const id of messageIds) {
        const raw = categorized.messenger[id];
        if (raw) out[id] = sanitizeImageRequestRecord(raw);
    }
    return out;
}

async function purgeImageRequestBase64FromStorageOnce(): Promise<void> {
    const cache = await getAppCache();
    if (cache._imageBase64PurgedOnLoad === true) return;
    const categorized = await getImageRequestsByCategory();
    let dirty = false;
    for (const cat of IMAGE_REQUEST_CATEGORIES) {
        for (const req of Object.values(categorized[cat] || {})) {
            if (req && typeof req === "object" && typeof (req as any).base64 === "string") {
                delete (req as any).base64;
                dirty = true;
            }
        }
    }
    if (dirty) await saveImageRequestsByCategory(categorized);
    cache._imageBase64PurgedOnLoad = true;
    await saveAppCache(cache);
}

function sanitizeImageRequestBucket(raw: any): Record<string, any> {
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const bucket = raw as Record<string, any>;
        const out: Record<string, any> = {};
        for (const [id, req] of Object.entries(bucket)) {
            out[id] = sanitizeImageRequestRecord(req);
        }
        return out;
    }
    if (!Array.isArray(raw)) return {};
    const out: Record<string, any> = {};
    for (const item of raw) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const id = typeof (item as any).id === "string" ? (item as any).id : "";
        if (!id) continue;
        out[id] = item;
    }
    return out;
}

function normalizeImageRequestsStorage(raw: any): { storage: ImageRequestsStorage; isLegacyFlatFormat: boolean } {
    const parsed = _tryParseObjectLikeStorageValue(raw);
    const empty = createEmptyImageRequestsStorage();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { storage: empty, isLegacyFlatFormat: false };
    }

    const source = parsed as Record<string, any>;
    const hasCategorizedKey = IMAGE_REQUEST_CATEGORIES.some((k) => Object.prototype.hasOwnProperty.call(source, k));
    if (hasCategorizedKey) {
        return {
            storage: {
                messenger: sanitizeImageRequestBucket(source.messenger),
                scrollr: sanitizeImageRequestBucket(source.scrollr),
                bloomr: sanitizeImageRequestBucket(source.bloomr),
                lustron: sanitizeImageRequestBucket(source.lustron),
                various: sanitizeImageRequestBucket(source.various)
            },
            isLegacyFlatFormat: false
        };
    }

    return {
        storage: { messenger: {}, scrollr: {}, bloomr: {}, lustron: {}, various: source },
        isLegacyFlatFormat: true
    };
}

function flattenImageRequestsStorage(storage: ImageRequestsStorage): Record<string, any> {
    const flat: Record<string, any> = {};
    for (const cat of IMAGE_REQUEST_CATEGORIES) {
        const bucket = storage[cat] || {};
        for (const [id, req] of Object.entries(bucket)) {
            flat[id] = req;
        }
    }
    return flat;
}

function rebuildImageRequestCategoryIndex(storage: ImageRequestsStorage): void {
    _imageRequestCategoryIndex = {};
    for (const cat of IMAGE_REQUEST_CATEGORIES) {
        const bucket = storage[cat] || {};
        for (const id of Object.keys(bucket)) {
            _imageRequestCategoryIndex[id] = cat;
        }
    }
    _imageRequestCategoryIndexReady = true;
}

function mergeImageRequestsStorage(base: ImageRequestsStorage, patch: ImageRequestsStorage): ImageRequestsStorage {
    return {
        messenger: { ...(base.messenger || {}), ...(patch.messenger || {}) },
        scrollr: { ...(base.scrollr || {}), ...(patch.scrollr || {}) },
        bloomr: { ...(base.bloomr || {}), ...(patch.bloomr || {}) },
        lustron: { ...(base.lustron || {}), ...(patch.lustron || {}) },
        various: { ...(base.various || {}), ...(patch.various || {}) }
    };
}

function hasAnyImageRequests(storage: ImageRequestsStorage): boolean {
    return IMAGE_REQUEST_CATEGORIES.some((cat) => Object.keys(storage[cat] || {}).length > 0);
}

async function getImageRequestsByCategory(): Promise<ImageRequestsStorage> {
    let raw = await guardedStoryStorageGet(STORAGE_KEY_IMAGE);
    if (!raw) {
        raw = await guardedStoryStorageGet("nai_img_requests");
    }
    if (!raw) {
        raw = await guardedStorageGet("nai_img_requests");
    }
    const { storage: normalized, isLegacyFlatFormat } = normalizeImageRequestsStorage(raw);
    rebuildImageRequestCategoryIndex(normalized);
    // 9.1.11: the base for the next save (storage/chat-state-merge.ts). The records
    // in normalized are copies, so the stored value itself can be the base. In the
    // old flat format they are the same objects, so there is no base.
    const _rawStore = _tryParseObjectLikeStorageValue(raw);
    if (!isLegacyFlatFormat && _rawStore && !IMAGE_REQUEST_CATEGORIES.some(c => Array.isArray((_rawStore as any)[c]))) _storeBases.set(normalized, _rawStore);
    return normalized;
}

// 9.1.11: writes only the records that this caller changed, one save after another.
// Before, two photos that started together both saved the whole list, and one was lost.
async function saveImageRequestsByCategory(storage: ImageRequestsStorage): Promise<void> {
    const mine = { ...storage };
    for (const c of IMAGE_REQUEST_CATEGORIES) mine[c] = { ...(storage?.[c] || {}) };
    await runInStoreQueue("images", async () => {
        const base = _storeBases.get(storage);
        if (!base) { await writeImageRequestsByCategory(mine); return; }
        const theirs = await getImageRequestsByCategory();
        const next = createEmptyImageRequestsStorage();
        for (const c of IMAGE_REQUEST_CATEGORIES) next[c] = csMergeRecords(sanitizeImageRequestBucket(base[c]), sanitizeImageRequestBucket(mine[c]), theirs[c], false);
        await writeImageRequestsByCategory(next);
    });
}

async function writeImageRequestsByCategory(storage: ImageRequestsStorage): Promise<void> {
    const safe = {
        messenger: sanitizeImageRequestBucket(storage?.messenger),
        scrollr: sanitizeImageRequestBucket(storage?.scrollr),
        bloomr: sanitizeImageRequestBucket(storage?.bloomr),
        lustron: sanitizeImageRequestBucket(storage?.lustron),
        various: sanitizeImageRequestBucket(storage?.various)
    };
    await guardedStoryStorageSet(STORAGE_KEY_IMAGE, safe);
    rebuildImageRequestCategoryIndex(safe);
}

async function getImageRequests(): Promise<Record<string, any>> {
    const categorized = await getImageRequestsByCategory();
    const flat = flattenImageRequestsStorage(categorized);
    const _base = _storeBases.get(categorized);
    if (_base) _storeBases.set(flat, _base);
    return flat;
}

async function saveImageRequests(data: Record<string, any>): Promise<void> {
    const safeFlat = data && typeof data === "object" && !Array.isArray(data) ? data : {};
    // 9.0.2: reading storage below rebuilds the category index from what is
    // already saved, which forgot the app of a photo being saved for the first
    // time (new Lustron and Scrollr photos ended up under "various").
    const _priorIndex = { ..._imageRequestCategoryIndex };
    const mine = { ...safeFlat };
    await runInStoreQueue("images", async () => {
    const current = await getImageRequestsByCategory();
    const _base = _storeBases.get(data);
    const merged = _base ? csMergeRecords(flattenImageRequestsStorage({
        messenger: sanitizeImageRequestBucket(_base.messenger), scrollr: sanitizeImageRequestBucket(_base.scrollr), bloomr: sanitizeImageRequestBucket(_base.bloomr),
        lustron: sanitizeImageRequestBucket(_base.lustron), various: sanitizeImageRequestBucket(_base.various)
    }), sanitizeImageRequestBucket(mine), flattenImageRequestsStorage(current), false) : mine;
    const next = createEmptyImageRequestsStorage();
    let liveSourceIds: { messenger: Set<string>; scrollr: Set<string>; bloomr: Set<string>; lustron: Set<string> } | null = null;
    for (const [id, req] of Object.entries(merged)) {
        let cat = _priorIndex[id] || _imageRequestCategoryIndex[id]
            || ((id in (current.messenger || {})) ? "messenger" : undefined)
            || ((id in (current.scrollr || {})) ? "scrollr" : undefined)
            || ((id in (current.bloomr || {})) ? "bloomr" : undefined)
            || ((id in (current.lustron || {})) ? "lustron" : undefined)
            || ((id in (current.various || {})) ? "various" : undefined)
            ;
        if (!cat) {
            if (!liveSourceIds) {
                liveSourceIds = await collectLiveImageSourceIds();
            }
            cat = detectImageRequestCategoryById(id, liveSourceIds) || "various";
        }
        const resolvedCat: ImageRequestCategory = cat || "various";
        next[resolvedCat][id] = req;
    }
    await writeImageRequestsByCategory(next);
    });
}

function collectMessengerMessageIdsFromStorage(rawMessenger: any): Set<string> {
    const out = new Set<string>();
    const parsed = tryParseMessengerStorage(rawMessenger);
    if (!parsed) return out;
    for (const arr of Object.values(parsed.threads || {})) {
        if (!Array.isArray(arr)) continue;
        for (const msg of arr) {
            if (!msg || typeof msg !== "object") continue;
            for (const id of allImageIdsForMessage(msg)) out.add(id);
        }
    }
    return out;
}

// 8.71.0: every photo a message owns: the message itself and every swipe. Only
// the shown swipe used to count, so a purge or edit deleted the other swipes' photos.
function allImageIdsForMessage(msg: any): string[] {
    const out: string[] = [];
    if (!msg || typeof msg !== "object") return out;
    if (typeof msg.id === "string" && msg.id) out.push(msg.id);
    if (Array.isArray(msg.attempts)) for (const a of msg.attempts) { if (a && typeof a.id === "string" && a.id) out.push(a.id); }
    try { out.push(messengerMessageIdForImageRequest(msg as ChatMessage)); } catch {}
    return out;
}
/** Image-request keys that still map to a visible messenger message (active attempt id). */
function collectActiveMessengerImageRequestIds(state: ChatStorage): Set<string> {
    const out = new Set<string>();
    for (const arr of Object.values(state.threads || {})) {
        if (!Array.isArray(arr)) continue;
        for (const msg of arr as ChatMessage[]) {
            if (!msg?.id) continue;
            for (const id of allImageIdsForMessage(msg)) out.add(id);
        }
    }
    return out;
}

// 9.1.11: undo can bring back a deleted message, but photo records do not follow undo. So
// a record without a message stays for a day (at most 40 of them). Returns the ids that
// are to go now. `changed` says that a mark changed, so the records need a save.
const GONE_PHOTO_KEEP_MS = 24 * 60 * 60 * 1000;
const GONE_PHOTO_KEEP_MAX = 40;
function agedOutPhotoIds(bucket: Record<string, any>, isLive: (id: string) => boolean): { ids: string[]; changed: boolean } {
    const now = Date.now();
    const gone: { id: string; at: number }[] = [];
    let changed = false;
    for (const [id, req] of Object.entries(bucket || {})) {
        if (!req || typeof req !== "object") { if (!isLive(id)) gone.push({ id, at: 0 }); continue; }
        if (isLive(id)) { if (req.goneAt) { delete req.goneAt; changed = true; } continue; }
        if (!req.goneAt) { req.goneAt = now; changed = true; }
        gone.push({ id, at: req.goneAt });
    }
    gone.sort((a, b) => b.at - a.at);
    return { ids: gone.filter((g, i) => i >= GONE_PHOTO_KEEP_MAX || now - g.at > GONE_PHOTO_KEEP_MS).map(g => g.id), changed };
}

/** Drops messenger image-generation records that no longer belong to any live message. */
async function pruneStaleMessengerImageRequests(state?: ChatStorage): Promise<void> {
    const chatState = state || await getChatState();
    const activeIds = collectActiveMessengerImageRequestIds(chatState);
    for (const _aid of await archivedSceneImageIds()) activeIds.add(_aid);   // 8.67.0: photos in ended scenes
    const current = await getImageRequestsByCategory();
    const _aged = agedOutPhotoIds(current.messenger, id => activeIds.has(id));
    const dirty = _aged.changed || _aged.ids.length > 0;
    for (const id of _aged.ids) {
        delete current.messenger[id];
        if (_imageRequestCategoryIndex[id] === "messenger") delete _imageRequestCategoryIndex[id];
    }
    if (dirty) {
        _imageRequestCategoryIndexReady = false;
        await saveImageRequestsByCategory(current);
    }
}

async function collectLiveImageSourceIds(): Promise<{ messenger: Set<string>; scrollr: Set<string>; bloomr: Set<string>; lustron: Set<string> }> {
    const messengerIds = new Set<string>();
    const scrollrIds = new Set<string>();
    const bloomrIds = new Set<string>();
    const lustronIds = new Set<string>();

    const messengerRaw = await guardedHistoryStorageGet(STORAGE_KEY_DATA);
    for (const id of collectMessengerMessageIdsFromStorage(messengerRaw)) {
        messengerIds.add(id);
    }
    for (const id of await archivedSceneImageIds()) messengerIds.add(id);   // 8.67.0

    const scrollrRaw = await guardedHistoryStorageGet(STORAGE_KEY_SCROLLR);
    if (scrollrRaw && typeof scrollrRaw === "object" && !Array.isArray(scrollrRaw)) {
        const posts = Array.isArray((scrollrRaw as any).posts) ? (scrollrRaw as any).posts : [];
        for (const post of posts) {
            const id = post && typeof (post as any).id === "string" ? (post as any).id : "";
            if (id) scrollrIds.add(id);
        }
    }

    const bloomrData = await getBloomrData();
    for (const [profileId, profile] of Object.entries(bloomrData || {})) {
        if (profileId) bloomrIds.add(profileId);
        const imageId = profile && typeof (profile as any).imageId === "string" ? (profile as any).imageId : "";
        if (imageId) bloomrIds.add(imageId);
    }

    const lustronRaw = await guardedStoryStorageGet("lustron_data");
    const lustronParsed = _tryParseObjectLikeStorageValue(lustronRaw);
    if (lustronParsed && typeof lustronParsed === "object" && !Array.isArray(lustronParsed)) {
        const creators = (lustronParsed as any).creators;
        if (creators && typeof creators === "object") {
            for (const creator of Object.values(creators)) {
                const posts = Array.isArray((creator as any)?.posts) ? (creator as any).posts : [];
                for (const post of posts) {
                    const pid = post && typeof (post as any).id === "string" ? (post as any).id : "";
                    if (pid) lustronIds.add(pid);
                }
            }
        }
    }

    return { messenger: messengerIds, scrollr: scrollrIds, bloomr: bloomrIds, lustron: lustronIds };
}

function detectImageRequestCategoryById(id: string, sourceIds: { messenger: Set<string>; scrollr: Set<string>; bloomr: Set<string>; lustron: Set<string> }): ImageRequestCategory | undefined {
    if (!id) return undefined;
    if (sourceIds.messenger.has(id)) return "messenger";
    if (sourceIds.scrollr.has(id)) return "scrollr";
    if (sourceIds.bloomr.has(id)) return "bloomr";
    if (sourceIds.lustron.has(id)) return "lustron";
    return undefined;
}


// 8.65.0: photo records whose message, post or profile no longer exists. Run
// after every purge, so emptied apps stop leaving their image data behind.
// Camera and other standalone photos ("various") are never touched.
// 9.1.11: atOnce is for the purge buttons. The other callers keep the records for a
// time (see agedOutPhotoIds).
async function pruneOrphanImageRequests(atOnce: boolean = false): Promise<number> {
    try {
        const current = await getImageRequestsByCategory();
        const live = await collectLiveImageSourceIds();
        let cleared = 0;
        let marked = false;
        const clearedIds: string[] = [];
        for (const cat of ["messenger", "scrollr", "bloomr", "lustron"] as ImageRequestCategory[]) {
            const isLive = (id: string) => !!detectImageRequestCategoryById(id, live);
            let ids = Object.keys(current[cat] || {}).filter(id => !isLive(id));
            if (!atOnce) {
                const aged = agedOutPhotoIds(current[cat], isLive);
                ids = aged.ids;
                if (aged.changed) marked = true;
            }
            for (const id of ids) {
                delete current[cat][id];
                delete _imageRequestCategoryIndex[id];
                cleared++;
                clearedIds.push(id);
            }
        }
        if (cleared || marked) {
            if (cleared) _imageRequestCategoryIndexReady = false;
            await saveImageRequestsByCategory(current);
        }
        if (cleared) {
            await broadcastGalleryPurged(clearedIds, "scoped_purge", "core");
            api.v1.log(`[Storage] cleared ${cleared} leftover photo record${cleared === 1 ? "" : "s"}`);
        }
        return cleared;
    } catch { return 0; }
}

async function getImageRequestsSubsetForMessageIds(messageIds: Set<string>): Promise<ImageRequestsStorage> {
    const all = await getImageRequestsByCategory();
    const subset = createEmptyImageRequestsStorage();
    if (messageIds.size === 0) return subset;
    for (const cat of IMAGE_REQUEST_CATEGORIES) {
        for (const [id, req] of Object.entries(all[cat] || {})) {
            if (messageIds.has(id)) subset[cat][id] = req;
        }
    }
    return subset;
}

