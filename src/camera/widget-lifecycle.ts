// ── Camera: widget lifecycle ────────────────────────────────────────────────

// The whole visible payload is a container holding ONE transparent text node.
// The bridge climbs from that text node to whichever bounded ancestor is "ours"
// and appends its own frame there. Keep this content minimal: every extra text
// node in here is another thing the bridge's climb heuristic has to survive.
function buildCameraWidgetContent(id: string): UIPart[] {
    return [
        api.v1.ui.part.box({
            style: {
                width: "100%", margin: "0", padding: "0", border: "none",
                display: "block", minHeight: "0"
            },
            content: [
                api.v1.ui.part.text({
                    text: `${CAM_SENTINEL}${id}`,
                    style: {
                        fontSize: "0px", lineHeight: "0", height: "0",
                        color: "transparent", margin: "0", padding: "0",
                        overflow: "hidden", userSelect: "none"
                    }
                })
            ]
        })
    ];
}

// Creates the decoration and records its handle. Returns false if the section
// is gone (a deleted paragraph, a story rolled back) — the caller must then
// drop the anchor rather than leave a record pointing at nothing.
async function anchorCameraWidget(anchor: CameraAnchor): Promise<boolean> {
    if (_camWidgets.has(anchor.id)) return true;
    try {
        const handle = await api.v1.editor.decorations.createWidget({
            type: "node",
            sectionId: anchor.sectionId,
            side: "after",
            content: buildCameraWidgetContent(anchor.id),
            // NAI fires this when the document edit collapses or deletes the
            // anchor. 9.1.11: the storage record stays, because undo can bring the
            // paragraph back (see replaceLostCameraWidgets). rebuildCameraWidgets
            // removes it at the next load when the paragraph is still gone.
            onChange: (ev: any) => {
                if (ev && ev.type === "dispose") _camWidgets.delete(anchor.id);
            }
        });
        _camWidgets.set(anchor.id, handle);
        return true;
    } catch (e) {
        api.v1.error("[Camera] anchor failed for", anchor.id, e);
        return false;
    }
}

// 9.1.11: photos whose paragraph left the story and returned (undo, then redo). Runs
// after each undo or redo.
async function replaceLostCameraWidgets(): Promise<void> {
    const lost = (await getCameraAnchors()).filter(a => !_camWidgets.has(a.id));
    if (lost.length === 0) return;
    const live = new Set<number>(await api.v1.document.sectionIds());
    for (const a of lost) if (live.has(a.sectionId)) await anchorCameraWidget(a);
}

// Removes the widget and the record.
async function dropCameraAnchor(id: string): Promise<void> {
    const handle = _camWidgets.get(id);
    if (handle) {
        try { await handle.dispose(); } catch (e) { /* already gone */ }
    }
    _camWidgets.delete(id);
    if (_cameraSelectedId === id) _cameraSelectedId = null;
    if (_camConfirmDelete === id) _camConfirmDelete = null;
    const list = await getCameraAnchors();
    await saveCameraAnchors(list.filter(a => a.id !== id));
}

// The nuke. Mirrors CE's "Clear images from the story" — the one honest answer
// to a spinner left standing by a generation that died out of reach.
async function clearAllCameraWidgets(): Promise<void> {
    for (const [id, handle] of _camWidgets) {
        try { await handle.dispose(); } catch (e) { /* already gone */ }
    }
    _camWidgets.clear();
    try { api.v1.editor.decorations.clearWidgets(); } catch (e) {}
    await guardedStoryStorageSet(STORAGE_KEY_CAMERA, []);
    api.v1.ui.toast("Camera widgets cleared from the story.", { type: "info" });
}

// Called at init. Widgets do not survive a reload, so every stored anchor needs
// a fresh decoration. Anchors whose section is gone are dropped.
// 9.1.11: an old pending anchor stays here. Its photo can be finished: the bridge
// tells the script only while the Camera is open. reapStaleCameraAnchors decides.
async function rebuildCameraWidgets(): Promise<void> {
    const list = await getCameraAnchors();
    if (list.length === 0) return;

    let liveSections: Set<number>;
    try {
        liveSections = new Set(await api.v1.document.sectionIds());
    } catch (e) {
        api.v1.error("[Camera] rebuild: cannot read sections", e);
        return;
    }

    const kept: CameraAnchor[] = [];
    for (const a of list) {
        if (!liveSections.has(a.sectionId)) continue;               // paragraph gone
        if (await anchorCameraWidget(a)) kept.push(a);
    }
    await saveCameraAnchors(kept);
}

// Pending anchors that have outlived the timeout, and when the Camera first showed them.
const _camStaleSeen = new Map<string, number>();
const CAMERA_STALE_WAIT_MS = 15000;
let _camStaleTimer = false;
function cameraAnchorIsStale(a: CameraAnchor): boolean {
    return a.status === "pending" && (Date.now() - a.createdAt) > CAMERA_PENDING_TIMEOUT_MS;
}

// Reaps pending anchors that have outlived the timeout. Cheap enough to call on
// every Camera screen render; that is the only place it is wired.
// 9.1.11: not at once. A photo that landed while the Camera was closed is still
// "pending" here, and the bridge (8.4.34+) reports it when the Camera opens. Only
// an anchor with no such report after CAMERA_STALE_WAIT_MS goes.
async function reapStaleCameraAnchors(): Promise<number> {
    const list = await getCameraAnchors();
    const now = Date.now();
    const stale = list.filter(cameraAnchorIsStale);
    for (const id of Array.from(_camStaleSeen.keys())) if (!stale.some(a => a.id === id)) _camStaleSeen.delete(id);
    let dropped = 0;
    for (const a of stale) {
        const seen = _camStaleSeen.get(a.id);
        if (seen === undefined) { _camStaleSeen.set(a.id, now); continue; }
        if (now - seen < CAMERA_STALE_WAIT_MS) continue;
        _camStaleSeen.delete(a.id);
        await dropCameraAnchor(a.id);
        dropped++;
    }
    if (_camStaleSeen.size > 0 && !_camStaleTimer) {
        _camStaleTimer = true;
        void api.v1.timers.setTimeout(async () => {
            _camStaleTimer = false;
            // The Camera closed during the wait: the next open starts a new wait.
            if (_currentScreen !== "camera" || !currentWindowId) { _camStaleSeen.clear(); return; }
            if ((await getCameraAnchors()).some(cameraAnchorIsStale)) await renderPhoneCamera();
        }, CAMERA_STALE_WAIT_MS + 500);
    }
    return dropped;
}

