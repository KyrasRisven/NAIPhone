// ── Camera: bridge back-channel ─────────────────────────────────────────────
// The NAIPhone bridge has no message transport back to the script; it talks by
// clicking hidden buttons the script rendered (the same trick the go-to-chat
// button uses). These two are the camera's inbound doors. They only exist while
// the Camera screen is mounted, which is fine: the shutter is pressed there.

async function completeCameraAnchor(id: string): Promise<void> {
    const a = await getCameraAnchor(id);
    if (!a || a.status === "done") return;
    a.status = "done";
    await upsertCameraAnchor(a);
    // buildCameraBridgeParts only emits meta for PENDING anchors, so this
    // re-render is what actually unmounts the nai-meta-* node. Without it the
    // node keeps advertising status:"pending" with a live seed and the bridge's
    // scanner is entitled to generate the same shot again.
    if (_currentScreen === "camera") await renderPhoneCamera();
}

// User-initiated removal, via the ✕ on the photo in the story. Distinct from
// failCameraAnchor because that one reports a generation that DIED — same
// teardown, wrong words, and it would tell you a photo you just deleted had
// failed to generate.
async function removeCameraPhoto(id: string): Promise<void> {
    const a = await getCameraAnchor(id);
    if (!a) return;
    await dropCameraAnchor(id, true);
    api.v1.ui.toast("Photo removed from the story.", { type: "info" });
    if (_currentScreen === "camera") await renderPhoneCamera();
}

// Re-generates a photo whose bytes are not on THIS machine.
//
// The image cache is IndexedDB, which is per-browser. The anchors and the image
// requests are storyStorage, which travels with the story. So a second computer
// has everything needed to rebuild the picture and none of the picture.
//
// Rebuilding is exact rather than approximate: the stored request keeps the
// original seed, prompt, char captions and reference ids, so the same request
// re-run produces the same image. Flipping the anchor back to pending is all it
// takes — buildCameraBridgeParts then re-mounts the meta node and the bridge
// treats it as a fresh job.
// Opens the Camera app focused on one photo. renderPhoneCamera opens the window
// itself, so this works from a closed phone as well as a backgrounded one.
async function openCameraForAnchor(id: string): Promise<void> {
    const a = await getCameraAnchor(id);
    if (!a) { api.v1.ui.toast("That photo is no longer pinned.", { type: "error" }); return; }
    _cameraSelectedId = id;
    await renderPhoneCamera();
}

async function restoreCameraPhoto(id: string): Promise<void> {
    const a = await getCameraAnchor(id);
    if (!a) return;
    const req = (await getImageRequests() || {})[id];
    if (!req || !req.seed) {
        // Without the seed we could only make a DIFFERENT picture, which is not
        // a restore. Say so rather than quietly rerolling.
        api.v1.ui.toast("That photo can't be rebuilt \u2014 its settings are gone. Retake it instead.", { type: "error" });
        return;
    }
    a.status = "pending";
    a.createdAt = Date.now();          // restart the staleness clock
    await upsertCameraAnchor(a);
    api.v1.ui.toast("Rebuilding photo on this device\u2026", { type: "info" });
    if (_currentScreen === "camera") await renderPhoneCamera();
}

async function failCameraAnchor(id: string): Promise<void> {
    const a = await getCameraAnchor(id);
    if (!a) return;
    await dropCameraAnchor(id, true);
    api.v1.ui.toast("Snapshot failed — widget removed.", { type: "error" });
    if (_currentScreen === "camera") await renderPhoneCamera();
}

const _camHidden = {
    fontSize: "0px", lineHeight: "0", height: "0px", width: "0px",
    overflow: "hidden", margin: "0", padding: "0", border: "none",
    background: "transparent", opacity: "0"
};

// The hidden parts the bridge reads and clicks, one set per pending anchor.
// nai-meta-* / nai-flexy-* / nai-dl-cfg-* are the SAME names the messenger and
// Scrollr cards emit, so the bridge's existing scanAndProcess() picks a camera
// request up with no changes to its scanner at all.
async function buildCameraBridgeParts(anchors: CameraAnchor[]): Promise<UIPart[]> {
    const out: UIPart[] = [];
    const requests = await getImageRequests() || {};
    const prefs = await getPrefs();
    const _mood = await getCameraMood();
    const _styleForNeg = await getCameraStyle();
    const _eyesForNeg = !!(await getCameraEyes());
    const _model = await getCameraModel();
    const _focus = await getCameraFocus();
    const _focusLbId = await resolveCameraFocusLorebookId(_focus);
    const _castForNeg = await getCameraCast();

    // THE REFERENCE STORE IS NOT OPTIONAL. sanitizePreciseReferenceForPersistence
    // strips the actual image bytes out of a stored request and leaves a slot
    // reference behind, so the bridge re-reads the bytes from this hidden part.
    // Without it resolvePreciseReferenceImageSource hands the normalizer a
    // lorebook id where base64 belongs, the Image fails to load, and the whole
    // precise reference is dropped with "Precise Reference image invalid".
    //
    // Every other image-producing screen mounts this — Bloomr twice, the
    // messenger, Scrollr. Camera was the one that did not.
    const _prIds = new Set<string>();
    for (const a of anchors) {
        if (a.status !== "pending" || cameraAnchorIsStale(a)) continue;
        const req = requests[a.id];
        if (!req) continue;
        for (const id of collectLorebookIdsFromPreciseReference(req.preciseReference)) {
            _prIds.add(id);
        }
    }
    out.push(await imageReferencesBridgeHiddenPart(_prIds));
    out.push(requiredBridgePart());

    for (const a of anchors) {
        // A finished photo still needs its retake door: the painter's ⟳ corner
        // button clicks it. No meta node for these — a done anchor advertising
        // a live seed is exactly what would get it generated a second time.
        // 9.1.11: the same for an old pending one, plus the "done" door, for a photo
        // that landed while the Camera was closed (see reapStaleCameraAnchors).
        if (a.status !== "pending" || cameraAnchorIsStale(a)) {
            if (a.status === "pending") out.push(api.v1.ui.part.button({
                id: `nai-cam-done-${a.id}`, text: "", style: _camHidden,
                callback: async () => { await completeCameraAnchor(a.id); }
            }));
            out.push(api.v1.ui.part.button({
                id: `nai-cam-retake-${a.id}`, text: "", style: _camHidden,
                callback: async () => { await retakeSnapshot(a.id, a.prompt); }
            }));
            // A finished photo is the ONLY kind the ✕ button is ever shown on,
            // so this door has to exist for done anchors or the ✕ knocks on
            // nothing, reports success, and leaves the widget standing.
            out.push(api.v1.ui.part.button({
                id: `nai-cam-remove-${a.id}`, text: "", style: _camHidden,
                callback: async () => { await removeCameraPhoto(a.id); }
            }));
            out.push(api.v1.ui.part.button({
                id: `nai-cam-restore-${a.id}`, text: "", style: _camHidden,
                callback: async () => { await restoreCameraPhoto(a.id); }
            }));
            out.push(api.v1.ui.part.button({
                id: `nai-cam-edit-${a.id}`, text: "", style: _camHidden,
                callback: async () => { await openCameraForAnchor(a.id); }
            }));
            continue;
        }
        const req = requests[a.id];
        if (!req) continue;

        const dims = aspectToDimensions(a.aspect);
        // Applied here rather than inside upsertImgRequest so the adjustment
        // layer stays additive: the stored request keeps whatever negatives the
        // contact and prefs actually specify, and this shot adds to them.
        const _adj = a.adjust;
        // NovelAI's own "heavy" UC preset carries "multiple views"; the bridge
        // sends its own negative instead, so nothing has been suppressing split
        // panels. Appended rather than replacing, so your negative stays yours.
        const _negative = [
            req.negative || prefs.imageNegativeTags || "",
            ...((_adj?.negTags) || []),
            ...cameraCastNegatives(a.prompt || req.prompt || "", _castForNeg),
            ...(SPLIT_PANEL_NEGATIVES),
            // A flat light has to argue with the quality tags, which are on
            // every image and pull hard toward the cinematic.
            ...(cameraMoodIsPlain(_mood) ? CAMERA_MOOD_NEGATIVES : []),

            // Eye contact, unless the shot actually wants it. V5 returns to
            // "looking at viewer" on its own whenever nothing forbids it, which
            // is why everyone stares down the lens. Not applied when the camera
            // IS someone (Through) or when the passage has someone taking a
            // photo, since both are cases where meeting the lens is correct.
            // A selfie looks at the lens by definition (prompt carries the "selfie" tag).
            ...((!_eyesForNeg && !cameraMomentAllowsSelfie(a.passage || "", "") && !/(^|[,\u2997]\s*)selfie\s*(,|\u2998)/i.test(String(a.prompt || ""))) ? CAMERA_EYE_CONTACT_NEGATIVES : []),

            // What a drawn style drifts toward as a scene gets busier.
            ...(cameraStyleIsDrawn(_styleForNeg) ? CAMERA_REALISM_NEGATIVES : []),
            // Serious moods also have to say "not funny" outright. A grim scene
            // rendered as a caricature is the failure this exists to prevent.
            ...(cameraMoodIsSerious(_mood) ? CAMERA_WHIMSY_NEGATIVES : [])
        ].map(x => String(x || "").trim()).filter(Boolean).join(", ");
        // The Camera's per-shot choice overrides the app-wide setting. The
        // resolver is what drops the references on V5 — every image path in the
        // app now goes through it, so no path can send a reference to V5 by
        // forgetting to strip it.
        let _focused = applyCameraFocusToPayload(
            applyCameraRefStrength(req.preciseReference, _adj?.refStrength),
            _focus, _focusLbId
        );

        // The viewer is not in frame, so their reference photo has no subject to
        // attach to — and sending it is exactly the blending that shooting
        // through their eyes is meant to avoid.
        const _eyesNow = await getCameraEyes();
        if (_eyesNow && _focused && Array.isArray(_focused.lorebookIds)) {
            const _eyesId = await cameraLorebookIdForName(_eyesNow);
            const k = _eyesId ? _focused.lorebookIds.indexOf(_eyesId) : -1;
            if (k >= 0) {
                const drop = (a: any) => Array.isArray(a) ? a.filter((_x: any, i: number) => i !== k) : a;
                _focused = {
                    ..._focused,
                    descriptions:      drop(_focused.descriptions),
                    images:            drop(_focused.images),
                    extracted:         drop(_focused.extracted),
                    secondaryStrength: drop(_focused.secondaryStrength),
                    strength:          drop(_focused.strength),
                    strengthV5:        drop(_focused.strengthV5),
                    lorebookIds:       drop(_focused.lorebookIds),
                    cacheSig:          drop(_focused.cacheSig)
                };
                if (!_focused.images || _focused.images.length === 0) _focused = null;
            }
        }
        // No spend here: this runs on every redraw. The model was decided when
        // the shutter was pressed; this only re-applies its consequences.
        const _camMdl = await resolveImageModel(
            _focused,
            a.model === CAMERA_MODEL_API.v5 ? "v5" : "v45",
            false
        );
        const _pr = _camMdl.preciseReference;
        const metaJson = JSON.stringify({
            msgId: a.id,
            prompt: req.prompt || a.prompt,
            charCaptions: req.charCaptions || [],
            negative: _negative,
            cfgRescale: typeof req.cfgRescale === 'number' ? req.cfgRescale : undefined,
            seed: req.seed || null,
            aspect: a.aspect,
            width: dims.width,
            height: dims.height,
            status: req.status || "pending",
            preciseReference: _pr || undefined,
            // Absence is not enough: the bridge rebuilds references from its own
            // cache when the meta has none. This says the omission was deliberate.
            noReferences: !_pr,
            model: _camMdl.model
        });

        out.push(api.v1.ui.part.box({
            id: `nai-dl-cfg-${a.id}`,
            style: _camHidden,
            content: [api.v1.ui.part.text({
                text: `nai-dl-cfg:${prefs.autoDownloadImage === false ? "false" : "true"}`,
                style: { fontSize: "0px" }
            })]
        }));
        out.push(buildFlexyMetaHiddenPart(a.id, req));
        // The msg-<id> wrapper is NOT decorative. The bridge's insertPreview()
        // guards with `if (!bubble && !card) return;` and then dereferences
        // `bubble` unguarded on the next line — so a card with no bubble passes
        // the guard and throws. That throw skips markRecentDone(), which is the
        // cooldown that stops scanAndProcess from re-firing a still-pending
        // request. findBubble() looks for exactly this partid, so giving the
        // camera one costs a hidden box and closes both holes.
        // The card must stay INSIDE it: findMetaAnchor climbs from the meta node
        // until it hits the bubble, and returns null if it never does.
        out.push(api.v1.ui.part.box({
            id: `msg-${a.id}`,
            style: _camHidden,
            content: [
                api.v1.ui.part.box({
                    id: `nai-card-${a.id}`,
                    style: _camHidden,
                    content: [
                        api.v1.ui.part.button({
                            id: `nai-meta-${a.id}`, iconId: "image", text: metaJson,
                            style: _camHidden, callback: async () => {}
                        }),
                        api.v1.ui.part.text({ id: `nai-label-${a.id}`, text: "", style: _camHidden })
                    ]
                })
            ]
        }));
        // Inbound doors.
        out.push(api.v1.ui.part.button({
            id: `nai-cam-done-${a.id}`, text: "", style: _camHidden,
            callback: async () => { await completeCameraAnchor(a.id); }
        }));
        out.push(api.v1.ui.part.button({
            id: `nai-cam-fail-${a.id}`, text: "", style: _camHidden,
            callback: async () => { await failCameraAnchor(a.id); }
        }));
        out.push(api.v1.ui.part.button({
            id: `nai-cam-retake-${a.id}`, text: "", style: _camHidden,
            callback: async () => { await retakeSnapshot(a.id, a.prompt); }
        }));
        out.push(api.v1.ui.part.button({
            id: `nai-cam-remove-${a.id}`, text: "", style: _camHidden,
            callback: async () => { await removeCameraPhoto(a.id); }
        }));
        out.push(api.v1.ui.part.button({
            id: `nai-cam-edit-${a.id}`, text: "", style: _camHidden,
            callback: async () => { await openCameraForAnchor(a.id); }
        }));
    }
    return out;
}

