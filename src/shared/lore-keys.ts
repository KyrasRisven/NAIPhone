// ── Lorebook keys by entry id (shared) ──────────────────────────────────────
// Started in Lustron; images, the Camera and Messenger use it too, so it is in
// the core and stays in NAIPhone Lite.

function buildLoreKeysByIdFromEntries(entries: { id?: string; keys?: string[] }[]): Map<string, string[]> {
    const map = new Map<string, string[]>();
    for (const entry of entries) {
        const eid = (entry.id || "").toLowerCase();
        if (!eid) continue;
        const keys = (Array.isArray(entry.keys) ? entry.keys : [])
            .map(k => (k || "").replace(/^\/+|\/+$/g, "").trim().toLowerCase())
            .filter(Boolean);
        map.set(eid, keys);
    }
    return map;
}
