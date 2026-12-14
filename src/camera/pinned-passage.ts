// ── Camera: pinned passage ──────────────────────────────────────────────────
//
// WHY A PIN AND NOT "READ THE SELECTION WHEN YOU PRESS THE SHUTTER". Clicking
// into the phone panel can blur the editor and collapse the selection, so by
// shutter time the highlight may already be gone. Capturing on an explicit
// button makes the passage a stored object instead of a live read, and the
// inline marker shows you exactly what is pinned rather than asking you to
// trust that it took.
//
// THE PASSAGE TEXT IS WHAT DOES THE WORK. `position` alone only truncates the
// context — it says WHERE to stop reading, never WHICH moment to photograph.
// Quoting the passage verbatim into the instruction is the load-bearing part;
// position is set to the passage END as well so a shot of chapter two is not
// framed with knowledge of chapter nine.
const STORAGE_KEY_CAMERA_PIN = "camera_pin";
const CAMERA_PIN_MAX_CHARS   = 4000;   // guards the context budget; see pinCameraSelection

type CameraDocPos = { sectionId: number; offset: number };
type CameraPin = {
    from: CameraDocPos;
    to: CameraDocPos;
    text: string;        // captured verbatim — this is what gets quoted
    truncated: boolean;
    createdAt: number;
};

// Session-only, like the widget handles: a marker handle from a previous page
// load is a dead object and disposing it throws.
let _camPinMarker: any = null;

function sanitizeCameraDocPos(raw: any): CameraDocPos | null {
    if (!raw || typeof raw !== "object") return null;
    const sectionId = typeof raw.sectionId === "number" ? raw.sectionId : NaN;
    if (!Number.isFinite(sectionId)) return null;
    const offset = typeof raw.offset === "number" && Number.isFinite(raw.offset) ? raw.offset : 0;
    return { sectionId, offset };
}

async function getCameraPin(): Promise<CameraPin | null> {
    const raw = await guardedStoryStorageGet(STORAGE_KEY_CAMERA_PIN);
    if (!raw || typeof raw !== "object") return null;
    const from = sanitizeCameraDocPos((raw as any).from);
    const to   = sanitizeCameraDocPos((raw as any).to);
    const text = typeof (raw as any).text === "string" ? (raw as any).text : "";
    if (!from || !to || !text.trim()) return null;
    return {
        from, to, text,
        truncated: (raw as any).truncated === true,
        createdAt: typeof (raw as any).createdAt === "number" ? (raw as any).createdAt : Date.now()
    };
}

function cameraPinSnippet(pin: CameraPin, max: number = 110): string {
    const flat = pin.text.replace(/\s+/g, " ").trim();
    return flat.length <= max ? flat : flat.slice(0, max - 1).trimEnd() + "\u2026";
}

async function drawCameraPinMarker(pin: CameraPin): Promise<void> {
    await clearCameraPinMarker();
    try {
        _camPinMarker = await api.v1.editor.decorations.createMarker({
            type: "inline",
            from: pin.from,
            to: pin.to,
            style: {
                backgroundColor: "rgba(120, 180, 255, 0.20)",
                borderBottom: "1px solid rgba(120, 180, 255, 0.55)"
            }
        });
    } catch (e) {
        // A pin without its highlight still shoots correctly, so this is a
        // degraded state and not a failure — say so instead of throwing away
        // a passage the user just chose.
        api.v1.error("[Camera] pin marker failed", e);
        _camPinMarker = null;
    }
}

async function clearCameraPinMarker(): Promise<void> {
    if (!_camPinMarker) return;
    try { await _camPinMarker.dispose(); } catch (e) { /* already gone */ }
    _camPinMarker = null;
}

async function clearCameraPin(): Promise<void> {
    await clearCameraPinMarker();
    await api.v1.storyStorage.remove(STORAGE_KEY_CAMERA_PIN);
}

// Captures the current editor selection as the passage to photograph.
async function pinCameraSelection(): Promise<boolean> {
    let sel: any = null;
    try { sel = await api.v1.editor.selection.get(); } catch (e) { sel = null; }
    const from = sanitizeCameraDocPos(sel?.from);
    const to   = sanitizeCameraDocPos(sel?.to);
    if (!from || !to) {
        api.v1.ui.toast("Highlight a passage in the story first.", { type: "error" });
        return false;
    }
    // A caret is a selection of zero length. Pinning it would quote nothing and
    // silently behave like Latest, which is worse than refusing.
    if (from.sectionId === to.sectionId && from.offset === to.offset) {
        api.v1.ui.toast("Nothing highlighted \u2014 select some text, then pin.", { type: "error" });
        return false;
    }

    let text = "";
    try {
        text = await api.v1.document.textFromSelection({ from, to });
    } catch (e) {
        api.v1.error("[Camera] textFromSelection failed", e);
        api.v1.ui.toast("Could not read that selection.", { type: "error" });
        return false;
    }
    if (!text.trim()) {
        api.v1.ui.toast("That selection is empty.", { type: "error" });
        return false;
    }

    // The passage is prepended to the generation messages, and
    // generateWithStory shrinks the story context to fit them. An unbounded
    // passage would therefore eat the very context that frames the shot.
    const truncated = text.length > CAMERA_PIN_MAX_CHARS;
    if (truncated) text = text.slice(0, CAMERA_PIN_MAX_CHARS);

    const pin: CameraPin = { from, to, text, truncated, createdAt: Date.now() };
    await guardedStoryStorageSet(STORAGE_KEY_CAMERA_PIN, pin);
    await drawCameraPinMarker(pin);
    if (truncated) {
        api.v1.ui.toast("Passage pinned (trimmed \u2014 that selection was very long).", { type: "info" });
    }
    return true;
}

// Markers die with the page like widgets do. A pin whose paragraphs no longer
// exist is dropped outright rather than kept as text pointing at nothing.
async function rebuildCameraPin(): Promise<void> {
    const pin = await getCameraPin();
    if (!pin) return;
    let live: Set<number>;
    try { live = new Set(await api.v1.document.sectionIds()); }
    catch (e) { return; }
    if (!live.has(pin.from.sectionId) || !live.has(pin.to.sectionId)) {
        await clearCameraPin();
        return;
    }
    await drawCameraPinMarker(pin);
}

