// ── Gallery: Hook C index & purge queue ─────────────────────────────────────

async function getExternalGalleryEntries(): Promise<ExternalGalleryEntry[]> {
    try {
        const raw = await guardedStoryStorageGet(STORAGE_KEY_EXT_GALLERY);
        const parsed = _tryParseObjectLikeStorageValue(raw);
        if (!Array.isArray(parsed)) return [];
        const out: ExternalGalleryEntry[] = [];
        for (const item of parsed) {
            if (!item || typeof item !== "object") continue;
            const imageId = typeof (item as any).imageId === "string" ? (item as any).imageId.trim() : "";
            if (!imageId) continue;
            out.push({
                galleryEntryId: typeof (item as any).galleryEntryId === "string" && (item as any).galleryEntryId.trim()
                    ? (item as any).galleryEntryId.trim()
                    : `ext_gal_${imageId}`,
                imageId,
                characterId: typeof (item as any).characterId === "string" ? (item as any).characterId.trim() : "",
                sourceApp: typeof (item as any).sourceApp === "string" && (item as any).sourceApp.trim()
                    ? (item as any).sourceApp.trim()
                    : "external",
                createdAt: typeof (item as any).createdAt === "number" && isFinite((item as any).createdAt)
                    ? (item as any).createdAt
                    : Date.now(),
                category: typeof (item as any).category === "string" ? (item as any).category.trim() : "general",
                caption: typeof (item as any).caption === "string" ? (item as any).caption : "",
                promptMeta: (item as any).promptMeta && typeof (item as any).promptMeta === "object"
                    ? (item as any).promptMeta
                    : null,
                linkedEntityId: typeof (item as any).linkedEntityId === "string" ? (item as any).linkedEntityId.trim() : undefined,
                visibility: (item as any).visibility === "hidden_thumbnail" ? "hidden_thumbnail" : "gallery"
            });
        }
        return out;
    } catch {
        return [];
    }
}

async function saveExternalGalleryEntries(entries: ExternalGalleryEntry[]): Promise<void> {
    try {
        await guardedStoryStorageSet(STORAGE_KEY_EXT_GALLERY, Array.isArray(entries) ? entries : []);
    } catch (e) {
        api.v1.error(`[ExtHooks] saveExternalGalleryEntries failed: ${formatExtHostError(e)}`);
    }
}

async function removeExternalGalleryEntriesByImageIds(imageIds: string[]): Promise<string[]> {
    const targetSet = new Set<string>((imageIds || []).map(x => String(x || "").trim()).filter(Boolean));
    if (targetSet.size === 0) return [];
    return await runInStoreQueue("extGallery", async () => {
    const entries = await getExternalGalleryEntries();
    if (entries.length === 0) return [];
    const kept: ExternalGalleryEntry[] = [];
    const removedIds: string[] = [];
    for (const entry of entries) {
        if (targetSet.has(entry.imageId)) {
            removedIds.push(entry.imageId);
        } else {
            kept.push(entry);
        }
    }
    if (removedIds.length > 0) {
        await saveExternalGalleryEntries(kept);
    }
    return removedIds;
    });
}

let _bridgeImagePurgeGen = Date.now();

// 9.1.11: a list. A second purge before the next screen replaced the first one.
let _pendingBridgeImagePurges: BridgePurgeQueuePayload[] = [];

function queueBridgeImagePurge(imageIds: string[], filterOpts?: BridgeImagePurgeFilter): void {
    const cleanIds = Array.from(new Set((imageIds || []).map(x => String(x || "").trim()).filter(Boolean)));
    if (cleanIds.length === 0) return;
    const payload: BridgePurgeQueuePayload = {
        gen: ++_bridgeImagePurgeGen,
        ids: cleanIds
    };
    if (filterOpts && Array.isArray(filterOpts.includeSources) && filterOpts.includeSources.length > 0) {
        payload.includeSources = filterOpts.includeSources.map(s => String(s || "").trim()).filter(Boolean);
    }
    if (filterOpts && Array.isArray(filterOpts.excludeSources) && filterOpts.excludeSources.length > 0) {
        payload.excludeSources = filterOpts.excludeSources.map(s => String(s || "").trim()).filter(Boolean);
    }
    // The bridge reads one payload for each screen, so purges with the same filter go together.
    const _filterKey = (p: BridgePurgeQueuePayload) => JSON.stringify([p.includeSources || [], p.excludeSources || []]);
    const same = _pendingBridgeImagePurges.find(p => _filterKey(p) === _filterKey(payload));
    if (same) {
        same.gen = payload.gen;
        same.ids = Array.from(new Set([...same.ids, ...payload.ids]));
    } else _pendingBridgeImagePurges.push(payload);
}

function takePendingBridgeImagePurgePart(consume: boolean = false): UIPart | null {
    const payload = _pendingBridgeImagePurges[0];
    if (!payload) return null;
    if (consume) _pendingBridgeImagePurges.shift();
    return api.v1.ui.part.box({
        id: "nai-purge-image-ids",
        style: { display: "none" },
        content: [
            api.v1.ui.part.text({
                id: "nai-purge-image-ids-payload",
                text: JSON.stringify(payload),
                style: { fontSize: "0" }
            })
        ]
    });
}

/**
 * Registers an externally generated image into Core's gallery index.
 * Replies via api.v1.messaging.send(fromScriptId, {
 *   type: "naiphone:gallery:registerAck", requestId, ok, galleryEntryId, error
 * }).
 */
async function registerExternalGalleryEntry(fromScriptId: string, payload: any): Promise<{ ok: boolean; galleryEntryId?: string; error?: string }> {
    const requestId = String((payload && payload.requestId) || "").trim();
    try {
        const imageId = String((payload && payload.imageId) || "").trim();
        const sourceApp = String((payload && payload.sourceApp) || "").trim();
        if (!imageId || !sourceApp) {
            const errMsg = !imageId ? "Missing imageId" : "Missing sourceApp";
            if (fromScriptId) {
                await _sendDirectHookMessage(fromScriptId, {
                    type: "naiphone:gallery:registerAck",
                    requestId,
                    ok: false,
                    galleryEntryId: null,
                    error: errMsg
                });
            }
            return { ok: false, error: errMsg };
        }

        const characterId = String((payload && payload.characterId) || "").trim();
        const createdAtRaw = Number(payload && payload.createdAt);
        const createdAt = isFinite(createdAtRaw) && createdAtRaw > 0 ? createdAtRaw : Date.now();
        const category = String((payload && payload.category) || "general").trim();
        const caption = typeof (payload && payload.caption) === "string" ? payload.caption : "";
        const promptMeta = payload && payload.promptMeta && typeof payload.promptMeta === "object"
            ? payload.promptMeta
            : null;
        const linkedEntityId = typeof (payload && payload.linkedEntityId) === "string" && payload.linkedEntityId.trim()
            ? payload.linkedEntityId.trim()
            : undefined;
        const visibility: "gallery" | "hidden_thumbnail" = payload && payload.visibility === "hidden_thumbnail"
            ? "hidden_thumbnail"
            : "gallery";

        // 9.1.11: one after another. An app can register several photos at the same time.
        const galleryEntryId = await runInStoreQueue("extGallery", async () => {
        const entries = await getExternalGalleryEntries();
        const existingIdx = entries.findIndex(e => e.imageId === imageId);
        const galleryEntryId = existingIdx >= 0 ? entries[existingIdx].galleryEntryId : `ext_gal_${api.v1.uuid()}`;
        const entry: ExternalGalleryEntry = {
            galleryEntryId,
            imageId,
            characterId,
            sourceApp,
            createdAt,
            category,
            caption,
            promptMeta,
            linkedEntityId,
            visibility
        };

        if (existingIdx >= 0) {
            entries[existingIdx] = entry;
        } else {
            entries.push(entry);
        }
        await saveExternalGalleryEntries(entries);
        return galleryEntryId;
        });

        if (promptMeta) {
            const byCat = await getImageRequestsByCategory();
            if (!byCat.various[imageId] && !byCat.messenger[imageId] && !byCat.scrollr[imageId] && !byCat.bloomr[imageId] && !byCat.lustron[imageId]) {
                byCat.various[imageId] = sanitizeImageRequestRecord({
                    ...promptMeta,
                    sourceApp,
                    retentionTag: visibility === "hidden_thumbnail" ? "thumbnail" : "gallery"
                });
                await saveImageRequestsByCategory(byCat);
            }
        }

        if (fromScriptId) {
            await _sendDirectHookMessage(fromScriptId, {
                type: "naiphone:gallery:registerAck",
                requestId,
                ok: true,
                galleryEntryId,
                error: null
            });
        }
        return { ok: true, galleryEntryId };
    } catch (e) {
        const errMsg = formatExtHostError(e);
        api.v1.error(`[ExtHooks] registerExternalGalleryEntry failed: ${errMsg}`);
        if (fromScriptId) {
            await _sendDirectHookMessage(fromScriptId, {
                type: "naiphone:gallery:registerAck",
                requestId,
                ok: false,
                galleryEntryId: null,
                error: errMsg
            });
        }
        return { ok: false, error: errMsg };
    }
}

/**
 * Removes external entries from Core's gallery index and optionally forwards
 * their IDs to the bridge purge queue.
 */
async function unregisterExternalGalleryEntries(fromScriptId: string, payload: any): Promise<{ ok: boolean; removedCount: number; purgedIds: string[] }> {
    const requestId = String((payload && payload.requestId) || "").trim();
    try {
        const rawIds = Array.isArray(payload && payload.imageIds) ? payload.imageIds : [];
        const cleanIds: string[] = Array.from(new Set<string>(rawIds.map((x: any) => String(x || "").trim()).filter(Boolean)));
        const sourceApp = String((payload && payload.sourceApp) || "external").trim();
        const deleteFromBridge = !!(payload && payload.deleteFromBridge === true);

        const removedExtIds = await removeExternalGalleryEntriesByImageIds(cleanIds);
        if (deleteFromBridge && cleanIds.length > 0) {
            const purgeFilter: BridgeImagePurgeFilter = {
                sourceApp,
                scope: cleanIds.length === 1 ? "single" : "scoped_purge",
                deleteFromBridge: true
            };
            if (Array.isArray(payload && payload.includeSources)) {
                purgeFilter.includeSources = payload.includeSources;
            }
            if (Array.isArray(payload && payload.excludeSources)) {
                purgeFilter.excludeSources = payload.excludeSources;
            }
            await purgeImageRequestIds(cleanIds, purgeFilter);
        } else if (removedExtIds.length > 0) {
            await broadcastGalleryPurged(
                removedExtIds,
                removedExtIds.length === 1 ? "single" : "scoped_purge",
                sourceApp
            );
        }

        if (fromScriptId) {
            await _sendDirectHookMessage(fromScriptId, {
                type: "naiphone:gallery:unregisterAck",
                requestId,
                ok: true,
                removedCount: removedExtIds.length,
                purgedIds: removedExtIds
            });
        }
        return { ok: true, removedCount: removedExtIds.length, purgedIds: removedExtIds };
    } catch (e) {
        api.v1.error(`[ExtHooks] unregisterExternalGalleryEntries failed: ${formatExtHostError(e)}`);
        if (fromScriptId) {
            await _sendDirectHookMessage(fromScriptId, {
                type: "naiphone:gallery:unregisterAck",
                requestId,
                ok: false,
                removedCount: 0,
                purgedIds: [],
                error: formatExtHostError(e)
            });
        }
        return { ok: false, removedCount: 0, purgedIds: [] };
    }
}

/**
 * Notifies all sub-apps when gallery images are deleted or purged so they
 * can null out stale productImageId / unboxPhotoId pointers.
 */
async function broadcastGalleryPurged(
    purgedImageIds: string[],
    scope: "single" | "scoped_purge" | "full_purge",
    sourceApp: string
): Promise<void> {
    try {
        const cleanIds = Array.from(new Set((purgedImageIds || []).map(x => String(x || "").trim()).filter(Boolean)));
        if (cleanIds.length === 0) return;
        await _broadcastHookMessage({
            type: "naiphone:gallery:purged",
            purgedImageIds: cleanIds,
            scope: scope || "scoped_purge",
            sourceApp: sourceApp || "core"
        });
    } catch (e) {
        api.v1.error(`[ExtHooks] broadcastGalleryPurged failed: ${formatExtHostError(e)}`);
    }
}

