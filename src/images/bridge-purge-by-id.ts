// ── Images: bridge purge by ID ──────────────────────────────────────────────
type BridgeImagePurgeFilter = {
    includeSources?: string[];
    excludeSources?: string[];
    sourceApp?: string;
    scope?: "single" | "scoped_purge" | "full_purge";
    deleteFromBridge?: boolean;
};

async function purgeImageRequestIds(ids: string[], opts?: BridgeImagePurgeFilter): Promise<number> {
    try {
        const cleanIds = Array.from(new Set((ids || []).map(x => String(x || "").trim()).filter(Boolean)));
        if (!cleanIds.length)
            return 0;
        const current = await getImageRequestsByCategory();
        let removed = 0;
        const removedIds: string[] = [];
        for (const id of cleanIds) {
            let hit = false;
            for (const cat of IMAGE_REQUEST_CATEGORIES) {
                if (current[cat] && Object.prototype.hasOwnProperty.call(current[cat], id)) {
                    delete current[cat][id];
                    removed++;
                    hit = true;
                }
            }
            if (hit) removedIds.push(id);
            delete _imageRequestCategoryIndex[id];
        }
        if (removed > 0) {
            await saveImageRequestsByCategory(current);
        }
        const extRemovedIds = await removeExternalGalleryEntriesByImageIds(cleanIds);
        const allPurgedIds = Array.from(new Set([...removedIds, ...extRemovedIds]));
        const shouldBridgePurge = opts && opts.deleteFromBridge === true;
        if (shouldBridgePurge && cleanIds.length > 0) {
            queueBridgeImagePurge(cleanIds, opts);
        }
        if (allPurgedIds.length > 0) {
            const purgeScope = (opts && opts.scope)
                ? opts.scope
                : (allPurgedIds.length === 1 ? "single" : "scoped_purge");
            const purgeSource = (opts && typeof opts.sourceApp === "string" && opts.sourceApp.trim())
                ? opts.sourceApp.trim()
                : "core";
            await broadcastGalleryPurged(allPurgedIds, purgeScope, purgeSource);
        }
        return removed;
    }
    catch {
        return 0;
    }
}

