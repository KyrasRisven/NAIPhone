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
            // anchor. Our storage record has to go with it or rebuild will
            // re-create a widget on a section that no longer wants one.
            onChange: (ev: any) => {
                if (ev && ev.type === "dispose") {
                    _camWidgets.delete(anchor.id);
                    dropCameraAnchor(anchor.id, false).catch(() => {});
                }
            }
        });
        _camWidgets.set(anchor.id, handle);
        return true;
    } catch (e) {
        api.v1.error("[Camera] anchor failed for", anchor.id, e);
        return false;
    }
}

// Removes the widget. `alsoStorage=false` is for the dispose callback above,
// where NAI has already torn the decoration out and disposing again throws.
async function dropCameraAnchor(id: string, alsoDispose: boolean = true): Promise<void> {
    if (alsoDispose) {
        const handle = _camWidgets.get(id);
        if (handle) {
            try { await handle.dispose(); } catch (e) { /* already gone */ }
        }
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
// a fresh decoration. Anchors whose section is gone are dropped, and anchors
// that were mid-generation when the page died are reaped rather than left to
// spin forever against a bridge that has forgotten the request.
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

    const now = Date.now();
    const kept: CameraAnchor[] = [];
    for (const a of list) {
        if (!liveSections.has(a.sectionId)) continue;               // paragraph gone
        if (a.status === "pending" && (now - a.createdAt) > CAMERA_PENDING_TIMEOUT_MS) {
            continue;                                                // stale in-flight
        }
        if (await anchorCameraWidget(a)) kept.push(a);
    }
    await saveCameraAnchors(kept);
}

// Reaps pending anchors that have outlived the timeout. Cheap enough to call on
// every Camera screen render; that is the only place it is wired.
async function reapStaleCameraAnchors(): Promise<number> {
    const list = await getCameraAnchors();
    const now = Date.now();
    const stale = list.filter(a => a.status === "pending" && (now - a.createdAt) > CAMERA_PENDING_TIMEOUT_MS);
    for (const a of stale) await dropCameraAnchor(a.id, true);
    return stale.length;
}

