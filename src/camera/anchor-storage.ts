// ── Camera: anchor storage ──────────────────────────────────────────────────

function sanitizeCameraAnchor(raw: any): CameraAnchor | null {
    if (!raw || typeof raw !== "object") return null;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!/^cam_[0-9a-z]{8}$/.test(id)) return null;
    const sectionId = typeof raw.sectionId === "number" ? raw.sectionId : NaN;
    if (!Number.isFinite(sectionId)) return null;
    const status: CameraAnchorStatus =
        raw.status === "done" || raw.status === "failed" ? raw.status : "pending";
    const aspect = (raw.aspect === 'V' || raw.aspect === 'S') ? raw.aspect : 'H';
    return {
        id,
        sectionId,
        status,
        aspect,
        prompt: typeof raw.prompt === "string" ? raw.prompt : "",
        mode: (raw.mode === "cursor" || raw.mode === "pinned") ? raw.mode : "latest",
        offset: typeof raw.offset === "number" && Number.isFinite(raw.offset) ? raw.offset : 0,
        passage: typeof raw.passage === "string" ? raw.passage : "",
        // This function rebuilds the anchor field by field, so anything not
        // named here is silently dropped on the next save — which is exactly
        // what happened to the model tag. Any new CameraAnchor field has to be
        // added here as well as to the type.
        model: typeof raw.model === "string" ? raw.model : undefined,
        adjust: sanitizeCameraAdjust(raw.adjust),
        critiques: Array.isArray(raw.critiques)
            ? raw.critiques.filter((c: any) => typeof c === "string" && c.trim()).slice(-CAMERA_MAX_CRITIQUES)
            : [],
        createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now()
    };
}

async function getCameraAnchors(): Promise<CameraAnchor[]> {
    const raw = await guardedStoryStorageGet(STORAGE_KEY_CAMERA);
    if (!Array.isArray(raw)) return [];
    const out: CameraAnchor[] = [];
    for (const r of raw) {
        const a = sanitizeCameraAnchor(r);
        if (a) out.push(a);
    }
    return out;
}

async function saveCameraAnchors(list: CameraAnchor[]): Promise<void> {
    // Oldest COMPLETED anchors first — a pending one is still doing work
    // and a failed one is still showing the user something they need to dismiss.
    // 9.1.11: an old anchor used to go away with no message, and its photo left the story
    // at the next reload. Now it keeps a small record. Its prompt is also in its image
    // request, and getCameraAnchor reads it from there.
    let next = list.slice();
    if (next.length > CAMERA_MAX_ANCHORS) {
        const done = next.filter(a => a.status === "done").sort((x, y) => x.createdAt - y.createdAt);
        const drop = new Set(done.slice(0, Math.max(0, next.length - CAMERA_MAX_SMALL_ANCHORS)).map(a => a.id));
        const old = new Set(done.slice(0, next.length - CAMERA_MAX_ANCHORS).filter(a => a.prompt || a.passage).map(a => a.id));
        const requests = old.size ? (await getImageRequests() || {}) : {};
        next = next.filter(a => !drop.has(a.id)).map(a => !old.has(a.id) ? a : {
            ...a, passage: "", critiques: [],
            prompt: String(requests[a.id]?.flexyPrompt || "").includes("\u2997") ? "" : a.prompt
        });
    }
    await guardedStoryStorageSet(STORAGE_KEY_CAMERA, next);
}

async function upsertCameraAnchor(anchor: CameraAnchor): Promise<void> {
    const list = await getCameraAnchors();
    const i = list.findIndex(a => a.id === anchor.id);
    if (i >= 0) list[i] = anchor; else list.push(anchor);
    await saveCameraAnchors(list);
}

async function getCameraAnchor(id: string): Promise<CameraAnchor | null> {
    const found = (await getCameraAnchors()).find(a => a.id === id) || null;
    if (found && !found.prompt) {
        const req = (await getImageRequests() || {})[id];
        found.prompt = String(req?.flexyPrompt || "");
    }
    return found;
}

