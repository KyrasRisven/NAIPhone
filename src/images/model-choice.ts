// ── Images: model choice ────────────────────────────────────────────────────
//
// One setting for every app except the Camera, which keeps its own per-shot
// toggle and overrides this.
//
// V5 CANNOT USE PRECISE REFERENCE. NovelAI has not shipped it for that model, so
// a request carrying one is ignored or refused. Every path that chooses V5
// therefore drops the reference and lets the character block carry the likeness
// from activation tags and written description instead. That is a real loss and
// it is why 4.5 remains the default.
async function getGlobalImageModel(): Promise<CameraModel> {
    const v = String((await getConfigValue("image_model")) || "v5").trim();
    return v === "v45" ? "v45" : "v5";
}

// 9.1.11: the model that a request was counted with. The screens use this one. The budget
// can be at its limit since then, and the last paid V5 image went out as 4.5.
function imageRequestModel(req: any, fallback: string): string {
    const m = req && req.imageModel;
    return m === CAMERA_MODEL_API.v5 || m === CAMERA_MODEL_API.v45 ? m : fallback;
}

// Everything a generation needs to know about the model, resolved once.
// Passing preciseReference through here is what guarantees no path can send a
// reference to V5 by forgetting to strip it.
// `spend` must be true ONLY where a new generation is actually being requested.
// It was previously implicit, which meant buildCameraBridgeParts — called on
// every re-render of the Camera screen — burned a unit of V5 budget each time
// the screen merely redrew.
async function resolveImageModel(
    preciseReference: any,
    override?: CameraModel,
    spend: boolean = false
): Promise<{ model: string; preciseReference: any; droppedRefs: boolean }> {
    // "auto" is not a model — it means defer. Treating it as an override is
    // what let the Camera silently pin itself to one model.
    const choice = (override && override !== "auto") ? override : await getGlobalImageModel();
    const hasRefs = !!(preciseReference
        && Array.isArray(preciseReference.images)
        && preciseReference.images.length);
    if (choice !== "v5") {
        return { model: CAMERA_MODEL_API.v45, preciseReference, droppedRefs: false };
    }

    // The automatic fallback. Enforced here rather than at each call site, so
    // no image path can spend past the budget by forgetting to check.
    if ((await v5BudgetRemaining()).exhausted) {
        return { model: CAMERA_MODEL_API.v45, preciseReference, droppedRefs: false };
    }
    if (spend) await noteV5ImageSpent();
    // V5 has Precise Reference since 24 Nov 2026 (8.35.0): references go with it.
    void hasRefs;
    return { model: CAMERA_MODEL_API.v5, preciseReference, droppedRefs: false };
}

