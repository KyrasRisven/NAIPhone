// ── Camera: shot references ─────────────────────────────────────────────────
//
// Reference priority used to decide "has a reference" from one rule (a stored
// photo, exact name) while the image request decided it from another (loose
// name match, photo switched on, Focus, Through). Wherever the two disagreed
// the picture suffered:
//   - "Ash" in the prompt, "Ashleigh" on the contact: the photo was sent but
//     the invented written description stayed at full strength and fought it.
//   - Two referenced people in frame with Focus on Auto: one photo is sent, but
//     BOTH had their description stripped, leaving the second with nothing.
//   - A reference switched off still had its description stripped.
// This resolves each character block exactly as the request will.
async function cameraLoreKeyMap(): Promise<Map<string, string[]>> {
    return buildLoreKeysByIdFromEntries(await getLorebookEntriesBrief());
}

async function resolveCameraShotReferences(prompt: string, focus: string, eyesName: string):
    Promise<{ sent: { name: string; id: string }[]; held: { name: string; id: string; why: string }[]; unmatched: string[] }> {
    const out = { sent: [] as { name: string; id: string }[], held: [] as { name: string; id: string; why: string }[], unmatched: [] as string[] };
    const contacts = (await getChatState()).contacts || [];
    const keys = await cameraLoreKeyMap();
    let store: Record<string, ImageReferenceEntry> = {};
    try { store = await getImageReferencesStore(); } catch (e) { return out; }
    const seen = new Set<string>();
    const live: { name: string; id: string }[] = [];
    for (const name of cameraPromptCharNames(prompt)) {
        const ids = collectPreciseReferenceContactIds(`\u2997x\u2998\n\u27ec\u27e8${name}\u27e9\u27ed`, contacts, keys, null);
        const id = ids[0] || "";
        if (!id) { out.unmatched.push(name); continue; }
        if (seen.has(id)) continue;
        seen.add(id);
        const entry = store[id];
        if (!entry || !referenceEntryHasImage(entry)) { out.held.push({ name, id, why: "no reference photo" }); continue; }
        if (!referenceEntryAppliesToGeneration(entry)) { out.held.push({ name, id, why: "reference switched off" }); continue; }
        live.push({ name, id });
    }
    if (focus === CAMERA_FOCUS_NONE) {
        for (const l of live) out.held.push({ ...l, why: "Focus is set to No references" });
        return out;
    }
    let pool = live;
    const eyesId = eyesName ? await cameraLorebookIdForName(eyesName) : null;
    if (eyesId) {
        for (const l of pool) if (l.id === eyesId) out.held.push({ ...l, why: "they are the camera (Through)" });
        pool = pool.filter(l => l.id !== eyesId);
    }
    if (focus !== CAMERA_FOCUS_BLEND && pool.length > 1) {
        const focusId = await resolveCameraFocusLorebookId(focus);
        const pick = pool.find(l => l.id === focusId) || pool[0];
        for (const l of pool) if (l !== pick) out.held.push({ ...l, why: "Focus sends one photo; set Focus to Both to send all" });
        pool = [pick];
    }
    out.sent = pool;
    return out;
}

// One line for the selected shot: what was sent, and why anything was not.
async function describeCameraShotReferences(a: CameraAnchor): Promise<string> {
    const r = await resolveCameraShotReferences(a.prompt || "", await getCameraFocus(), (await getCameraEyes()) || "");
    const req = ((await getImageRequests()) || {})[a.id];
    const stored = req && req.preciseReference && Array.isArray(req.preciseReference.lorebookIds) ? req.preciseReference.lorebookIds.length : 0;
    const parts: string[] = [];
    if (r.sent.length && stored) parts.push("Reference sent: " + r.sent.map(x => x.name).join(", "));
    else if (r.sent.length && !stored) parts.push("Reference NOT attached to this shot, though " + r.sent.map(x => x.name).join(", ") + " should have one. Retake it; if this repeats, tell me");
    else parts.push("Reference: none sent");
    for (const h of r.held) parts.push(`${h.name}: ${h.why}`);
    if (r.unmatched.length) parts.push(`no contact matches ${r.unmatched.map(n => "\u201c" + n + "\u201d").join(", ")}`);
    if (!cameraPromptCharNames(a.prompt || "").length) parts.push("the prompt names no character");
    return parts.join(". ") + ".";
}

async function finishCameraPrompt(text: string, allowSelfie: boolean): Promise<string> {
    const _set = await getActiveCameraSet();
    const _priority = await getCameraRefPriority();
    const _refNames = await getCameraReferencedNames();
    const chevroned = normalizeCharNameChevrons(stripCameraThinkBlocks(text), await getCameraNameAliases());
    // Focus still chooses who is in the picture when no reference is involved —
    // it is a framing decision as much as a reference one. What changes is the
    // pool it can remove from: with references live, only referenced characters
    // (blending is the problem); without them, anyone on the roster.
    //
    // Auto and Both together never remove anyone, in either case.
    const _focusNow = await getCameraFocus();
    const _focusLive = await cameraReferencesWillBeSent();
    const _focusPool = _focusLive
        ? _refNames
        : new Set((await getCameraRoster()).map(nm => nm.toLowerCase()));
    const single = (_focusNow === CAMERA_FOCUS_BLEND || _focusNow === CAMERA_FOCUS_AUTO || _focusNow === CAMERA_FOCUS_NONE)
        ? chevroned
        : enforceSingleReferencedCharBlock(chevroned, _focusNow, _focusPool);
    const expressed = applyCameraExpression(single, await getCameraExpression(), _focusNow);
    const staged = applyCameraSetToPrompt(expressed, _set);
    const _camType = await getCameraType();
    if (_camType === "selfie") allowSelfie = true;
    const framed = applyCameraType(applyCameraFraming(staged, await getCameraAngle(), await getCameraShot()), _camType);
    const lit = applyCameraMood(framed, await getCameraMood());
    const observed = stripCameraSelfieFraming(lit, allowSelfie, !!(await getCameraEyes()));
    // Last, so nothing downstream puts the viewer back in their own shot.
    const eyed = applyCameraEyes(applyCameraStyle(observed, await getCameraStyle()), await getCameraEyes());
    // Cast last-but-one: after everything that edits blocks, before reference
    // priority, which weights ⦇⦈ down only when a photo carries the likeness.
    const styled = applyCameraCast(eyed, await castWithSheetLooks(eyed, await getCameraCast()));

    // Reference priority exists to stop WRITTEN description competing with a
    // reference PHOTO. With no photo in the shot there is nothing to compete
    // with, and weighting the description down — or dropping it outright at
    // priority 100 — would leave the character with nothing but their name.
    //
    // So it only applies to characters whose reference is actually being sent.
    // On V5, or with Focus set to "No references", that is nobody.
    const _refsLive = await cameraReferencesWillBeSent();
    if (!_refsLive) return styled;
    // Exactly the characters whose photo this shot will carry: no more (their
    // description is all they have) and no fewer (it would fight the photo).
    const _shotRefs = await resolveCameraShotReferences(styled, _focusNow, (await getCameraEyes()) || "");
    const _sentNames = new Set(_shotRefs.sent.map(x => x.name.trim().toLowerCase()));
    try {
        api.v1.log(`[Camera] references for this shot: ${_shotRefs.sent.map(x => x.name).join(", ") || "none"}`
            + (_shotRefs.held.length ? ` | not sent: ${_shotRefs.held.map(h => `${h.name} (${h.why})`).join("; ")}` : "")
            + (_shotRefs.unmatched.length ? ` | no contact for: ${_shotRefs.unmatched.join(", ")}` : ""));
    } catch (e) {}
    return applyCameraRefPriority(styled, _priority, _sentNames);
}

const CAMERA_PROMPT_FALLBACK = [
    "[ CAMERA SNAPSHOT PROTOCOL ]",
    "Output a single Stable Diffusion prompt describing THIS EXACT MOMENT in the story as a photograph would capture it. Do not advance the plot. Do not narrate. Output ONLY the prompt.",
    "",
    "Format:",
    "⦗RATING, SUBJECT_TAGS, SCENE_DESC, ANGLE, LOCATION_TAGS⦘",
    "⟬⟨NAME⟩, ⦇PHYSICAL_DESC⦈, CLOTHES, EXPRESSION, ACTIVITY⟭",
    "",
    "Rules:",
    "- One ⦗⦘ block, then one ⟬⟭ block per character visibly present. Omit ⟬⟭ entirely if the shot has no people.",
    "- NAME: If the character is one of the known characters listed below, you MUST enclose their name in chevrons: \u27ec\u27e8Elena Marsh\u27e9, ...\u27ed. Write the name EXACTLY as listed, including any surname. BOTH chevrons are required \u2014 \u27e8 and \u27e9. They are what bind the character to their stored appearance, and an unclosed \u27e8 is ignored exactly like a missing one. If a person in frame has no known name, omit the \u27e8\u27e9 entirely and use a neutral descriptor instead.",
    "- THE CAMERA IS AN INVISIBLE OBSERVER. Nobody in the shot is holding a camera or a phone, nobody poses, and nobody looks at the lens unless the passage says they are taking a picture. NEVER write \"selfie\", \"mirror selfie\", \"looking at viewer\" or \"holding smartphone\" unless the story explicitly has a character taking a photo of themselves.",
    "- ONE IMAGE, ONE FRAME. No split screens, no panels, no before-and-after, no picture-in-picture, no inset.",
    "- Never use the word \"portrait\" as a framing tag, and never describe a screen, monitor or phone that shows a person. Both make the image split in two.",
    "- PHYSICAL_DESC: the character's CONSTANT appearance \u2014 what is true of them in every scene. It MUST sit inside \u2987\u2988, and may use ONLY what the story or their lorebook already establishes. DO NOT invent appearance. If nothing is established, omit \u2987\u2988 entirely.",
    "- CLOTHES, EXPRESSION, ACTIVITY: what is true RIGHT NOW \u2014 outfit, injuries, dirt, mood, posture, what they are doing. These go OUTSIDE \u2987\u2988, after it. Anything the story has CHANGED about how they look belongs here, never inside \u2987\u2988.",
    "- Every descriptor comma-separated. Never separate tags with spaces alone.",
    "- Default to rating:safe unless the scene clearly warrants otherwise.",
    "- Draw setting, lighting, time of day, weather and posture from the surrounding prose.",
    "- No text like *takes a photo*, no explanations, no square brackets.",
    "",
    "Example:",
    "\u2997rating:safe, 1girl, she leans on the railing watching the rain, from side, location, detailed background, outdoors, night, wet pavement\u2998",
    "\u27ec\u27e8Elena Marsh\u27e9, \u2987dark hair, brown eyes\u2988, grey coat, tired, resting chin on hand\u27ed"
].join("\n");

// The button. Everything above exists so this can be short.
// 9.1.11: the photo is stored only after its prompt is written, so "pending" is
// empty for some seconds. This flag stops a second photo in that time.
let _cameraShotBusy = false;
async function captureStorySnapshot(aspect: 'V' | 'S' | 'H', userNote: string): Promise<void> {
    if (_cameraShotBusy) { api.v1.ui.toast("A snapshot is still developing.", { type: "info" }); return; }
    _cameraShotBusy = true;
    try { await captureStorySnapshotNow(aspect, userNote); } finally { _cameraShotBusy = false; }
}
async function captureStorySnapshotNow(aspect: 'V' | 'S' | 'H', userNote: string): Promise<void> {
    const target = await resolveCameraTarget();
    if (!target) {
        api.v1.ui.toast("Nothing to photograph — the story is empty.", { type: "error" });
        return;
    }
    const sectionId = target.sectionId;

    const id = `cam_${api.v1.uuid().replace(/-/g, "").slice(0, 8)}`;
    phoneCue("shutter");
    api.v1.ui.toast("Composing the shot\u2026", { type: "info" });

    let prompt = "";
    const _locOut: { loc?: ResolvedEffectiveLocation | null } = {};
    try {
        prompt = await buildCameraPrompt(target, userNote, undefined, _locOut);
    } catch (e) {
        api.v1.error("[Camera] prompt generation failed", e);
        api.v1.ui.toast("Could not read the scene. Try again.", { type: "error" });
        return;
    }
    if (!prompt.includes("\u2997")) {
        api.v1.ui.toast("The model did not return a usable prompt. Try again.", { type: "error" });
        return;
    }
    if (await getCameraPreview()) {
        const edited = await openCameraPreviewModal(prompt);
        if (edited === null) { api.v1.ui.toast("Photo cancelled.", { type: "info" }); return; }
        const _beforeEdit = prompt;
        prompt = normalizeCharNameChevrons(edited, await getCameraNameAliases());
        // 9.1.6: the player's own edit wins over the location app's place.
        if (prompt !== _beforeEdit) _locOut.loc = null;
        if (!prompt.includes("\u2997")) { api.v1.ui.toast("The prompt needs its \u2997\u2998 scene block.", { type: "error" }); return; }
    }

    // Everything downstream — contacts, lorebook traits, precise references,
    // char_captions, per-contact negatives — is upsertImgRequest's job already.
    // 9.1.6: the place the prompt was built for, or none for an earlier moment or a camera set.
    await upsertImgRequest(id, prompt, aspect, true, false, null, {
        sourceApp: "various",
        ...(target.mode !== "latest" ? { skipLiveVisualTags: true } : {}),
        ...(target.mode !== "latest" || !_locOut.loc ? { skipLocation: true } : { resolvedLocation: _locOut.loc })
    });

    // 9.1.11: after the prompt, so a cancelled or failed shot does not count in the budget.
    const _shotModel = await resolveImageModel(null, await getCameraModel(), true);
    const anchor: CameraAnchor = {
        id, sectionId, status: "pending", aspect, prompt,
        mode: target.mode, offset: target.offset, passage: target.passage,
        // Resolved and charged HERE, at the one moment a new image is actually
        // being asked for. Stored so the render path can report what ran without
        // re-deciding — and without paying again.
        model: _shotModel.model,
        createdAt: Date.now()
    };

    // Anchor BEFORE the bridge can finish, so the widget is the generating
    // indicator. The bridge paints a spinner into an unresolvable id and swaps
    // it for the picture when the bytes land.
    if (!await anchorCameraWidget(anchor)) {
        api.v1.ui.toast("Could not place the photo in the story.", { type: "error" });
        return;
    }
    await upsertCameraAnchor(anchor);

    // Re-render so the hidden nai-meta-* part mounts. That mount is what the
    // bridge's MutationObserver is waiting for; without it nothing generates.
    await renderPhoneCamera();
}

// The instruction asks; this makes sure.
//
// upsertImgRequest rewrites any bare "selfie" to 1.33::selfie::, so a single
// stray tag from the model does not stay a suggestion — it becomes a weighted
// instruction to frame a phone-held self-portrait. In a Camera shot that is
// almost never what was wanted, and combined with a scene the model reads as
// having two viewpoints (a video call, a mirror) it produces split-panel images.
//
// Left alone when the moment really is someone taking a picture, which the
// passage or the framing note will say.
function stripCameraSelfieFraming(prompt: string, allowSelfie: boolean, povShot: boolean = false): string {
    if (!prompt || allowSelfie) return prompt;
    // A through-the-eyes shot is the one case where the camera is a person and
    // the subject SHOULD meet it. The invisible-observer rule strips exactly the
    // tag that sells that, so it steps aside here.
    if (povShot) {
        return prompt
            .replace(/[\d.]+::\s*(mirror\s+)?selfie\s*::/gi, "")
            .replace(/(?<![:\w])(mirror\s+)?selfie(?![:\w])/gi, "")
            .replace(/,\s*,/g, ",")
            .replace(/([\u2997\u27ec\u2987])\s*,\s*/g, "$1")
            .replace(/\s*,\s*([\u2998\u27ed\u2988])/g, "$1")
            .replace(/[ \t]{2,}/g, " ");
    }
    let out = prompt
        .replace(/[\d.]+::\s*(mirror\s+)?selfie\s*::/gi, "")
        .replace(/(?<![:\w])(mirror\s+)?selfie(?![:\w])/gi, "")
        .replace(/[\d.]+::\s*looking at viewer\s*::/gi, "")
        .replace(/(?<![:\w])looking at viewer(?![:\w])/gi, "");
    // Two adjacent removals leave ", ," which one pass cannot collapse, so run
    // the comma cleanup to a fixed point before trimming the block edges.
    let prev = "";
    while (prev !== out) { prev = out; out = out.replace(/,\s*,/g, ","); }
    return out
        .replace(/([\u2997\u27ec\u2987])\s*,\s*/g, "$1")
        .replace(/\s*,\s*([\u2998\u27ed\u2988])/g, "$1")
        .replace(/[ \t]{2,}/g, " ")
        .replace(/\s+,/g, ",");
}

function cameraMomentAllowsSelfie(passage: string, note: string): boolean {
    return /\bselfie|\btaking a (photo|picture|selfie)|\bphotograph(s|ing) (herself|himself|themsel)|\bmirror\b/i
        .test((passage || "") + " " + (note || ""));
}

// When no reference photo is in play, the ⦇⦈ block is the ONLY thing carrying
// what the character looks like. The default instruction tells the model to use
// only what the story already establishes, which is right when a photo is doing
// the work and far too thin when nothing is. This asks for the full picture,
// and points it at the lorebook where that detail lives.
function cameraNoReferenceInstruction(refsLive: boolean, names: string[]): string {
    if (refsLive) return "";
    const who = names.length ? names.join(", ") : "the characters in frame";
    return "\n\nNO REFERENCE PHOTO. Nothing in this shot carries a character's appearance except what you write. "
        + `For ${who}, fill the \u2987\u2988 block with their FULL constant appearance \u2014 hair colour and style, eye colour, `
        + "build, age, skin, and any permanent distinguishing feature \u2014 drawn from their lorebook entry and the story. "
        + "Be specific and complete rather than brief. Still put nothing there that the story or their lorebook does not establish, "
        + "and still keep clothing, expression and anything the story has changed OUTSIDE the \u2987\u2988 block.";
}

// Whether this shot will actually carry reference photos. Two things can stop
// it: V5 has no Precise Reference at all, and Focus can be set to send none.
// Several decisions downstream depend on the answer, so it is asked once here
// rather than re-derived at each of them.
async function cameraReferencesWillBeSent(): Promise<boolean> {
    if (await getCameraFocus() === CAMERA_FOCUS_NONE) return false;
    return (await getCameraReferencedNames()).size > 0;
}

// The lorebook id behind a roster name, for the paths that work in ids.
async function cameraLorebookIdForName(name: string): Promise<string | null> {
    const lc = (name || "").trim().toLowerCase();
    if (!lc) return null;
    for (const c of await _cameraContacts()) {
        for (const nm of [c.displayName, c.fullName]) {
            const t = (typeof nm === "string" ? nm : "").trim().toLowerCase();
            if (t && t === lc) return c.lorebookId;
        }
    }
    return null;
}

