// ── Story: epilogue snapshot ────────────────────────────────────────────────
// After the epilogue is written in, one camera shot of ONE character as they
// are in it, pinned right there in the story. It is an ordinary Camera shot,
// so it shows in the story the way every Camera photo does, and it stays in
// the Camera's recent shots with Retake and Rewrite.
//
// The Camera is pointed for this one shot: at the end of the story (where the
// epilogue now is) and with Focus on the character, so their reference photo
// is the one sent. Both settings are put back once the photo has developed;
// putting them back sooner would change which reference it develops with.
var _epiSnapRunning = false;
async function takeEpilogueSnapshot(lorebookId: string, when: string): Promise<void> {
    if (_epiSnapRunning) return;
    const state = await getChatState();
    const who = state.contacts.find(c => c.lorebookId === lorebookId);
    if (!who) { api.v1.ui.toast("The snapshot's character is no longer in your contacts.", { type: "warning" }); return; }
    _epiSnapRunning = true;
    const before = await getAppCache();
    const prevMode = (before as any).camera_mode;
    const prevFocus = (before as any).camera_focus;
    const restore = async () => {
        const c = await getAppCache();
        if (prevMode === undefined) delete (c as any).camera_mode; else (c as any).camera_mode = prevMode;
        if (prevFocus === undefined) delete (c as any).camera_focus; else (c as any).camera_focus = prevFocus;
        await saveAppCache(c);
        _epiSnapRunning = false;
    };
    try {
        const c = await getAppCache();
        (c as any).camera_mode = "latest";
        (c as any).camera_focus = who.displayName;
        await saveAppCache(c);
        // Let the story register the text just appended before reading it.
        await new Promise<void>(r => api.v1.timers.setTimeout(() => r(), 600));
        api.v1.ui.toast(`Taking the epilogue snapshot of ${who.displayName}\u2026`, { type: "info" });
        const note = `An epilogue portrait of ${who.displayName} alone, as they are ${when ? when + " " : ""}in the epilogue that has just been written: how they look now, what they wear, where they are and what they are doing in the life they have now. Show how time has changed them. Nobody else in frame.`;
        const already = new Set((await getCameraAnchors()).map(a => a.id));
        await captureStorySnapshot("V", note);
        const mine = (await getCameraAnchors()).find(a => !already.has(a.id));
        if (!mine) { await restore(); return; }
        // Put the camera back once this photo has developed (or after ~3 min).
        void (async () => {
            try {
                for (let i = 0; i < 120; i++) {
                    const a = (await getCameraAnchors()).find(x => x.id === mine.id);
                    if (!a || a.status !== "pending") break;
                    await new Promise<void>(r => api.v1.timers.setTimeout(() => r(), 1500));
                }
            } finally { await restore(); }
        })();
    } catch (e) {
        api.v1.error("[Epilogue] snapshot failed", e);
        api.v1.ui.toast("The epilogue was written, but the snapshot could not be taken.", { type: "warning" });
        await restore();
    }
}

async function saveEpilogueSettings(patch: Record<string, any>): Promise<void> {
    const c = await getAppCache();
    Object.assign(c, patch);
    await saveAppCache(c);
}

