// ── Camera: retake ──────────────────────────────────────────────────────────
//
// ONE PRIMITIVE, THREE DOORS. Retake, Edit prompt and Notes all end here; they
// differ only in what prompt they hand over. Anything that wants a different
// picture in the same place is this function with a different string.
//
// WHY A NEW ID INSTEAD OF REUSING THE OLD ONE. Reusing it would mean telling the
// painter to forget an id it has already marked done — and the painter is a
// separate userscript with no inbound channel. A new id sidesteps that entirely:
// a fresh sentinel is unpainted by definition, so the existing machinery does
// the work with nothing added to either side.
//
// The NEW widget is created BEFORE the old one is disposed. If creation fails —
// the section was deleted, the permission was revoked — the old photo is still
// hanging there, which is strictly better than destroying it on the way to a
// replacement that never arrived.
// 9.1.6: loc is the place to apply (from a reshoot). Without it, a retake applies no place:
// the stored prompt already holds the place tags the shot was composed with, and a new lookup
// could replace them (a move since, an earlier moment, or an edit by the player).
async function retakeSnapshot(oldId: string, prompt: string, critique?: string, adjust?: CameraAdjust, loc?: ResolvedEffectiveLocation | null): Promise<void> {
    const old = await getCameraAnchor(oldId);
    if (!old) { api.v1.ui.toast("That photo is no longer pinned.", { type: "error" }); return; }
    if (!prompt) prompt = old.prompt;   // 9.1.11: an old photo in the list has no prompt (see saveCameraAnchors)
    if (!prompt || !prompt.includes("\u2997")) {
        api.v1.ui.toast("No usable prompt to retake with.", { type: "error" });
        return;
    }

    // 9.1.11: the paragraph can be gone. The new photo then goes to the last one.
    const { sectionId } = await cameraAnchorSection(old);
    if (sectionId === null) { api.v1.ui.toast("The story is empty.", { type: "error" }); return; }

    const newId = `cam_${api.v1.uuid().replace(/-/g, "").slice(0, 8)}`;
    // Adjustments persist across retakes unless replaced. A tag you added is a
    // standing correction, not a one-shot \u2014 losing it on the next reroll
    // would make every reroll a fresh argument with the same picture.
    const nextAdjust = sanitizeCameraAdjust(adjust !== undefined ? adjust : old.adjust);
    const critiques = (old.critiques || []).slice();
    if (critique && critique.trim()) critiques.push(critique.trim());

    await upsertImgRequest(newId, prompt, old.aspect, true, false, null, {
        sourceApp: "various",
        ...(old.mode !== "latest" ? { skipLiveVisualTags: true } : {}),
        ...(loc ? { resolvedLocation: loc } : { skipLocation: true })
    });
    // Keep seed (8.37.0): only when something changed, or a retake would be the same picture.
    const _changed = prompt !== old.prompt || JSON.stringify(nextAdjust || null) !== JSON.stringify(sanitizeCameraAdjust(old.adjust) || null);
    if (_changed && await getCameraKeepSeed()) {
        try {
            const rq = await getImageRequests() || {};
            const oldSeed = rq[oldId] && rq[oldId].seed;
            if (oldSeed && rq[newId]) { rq[newId].seed = oldSeed; await saveImageRequests(rq); }
        } catch (e) { api.v1.error("[Camera] keep seed failed", e); }
    }

    // 9.1.11: a retake is a new image, so it counts in the V5 budget.
    const _retakeModel = await resolveImageModel(null, old.model === CAMERA_MODEL_API.v5 ? "v5" : "v45", true);
    const next: CameraAnchor = {
        id: newId,
        sectionId,
        status: "pending",
        aspect: old.aspect,
        prompt,
        mode: old.mode,
        offset: old.offset,
        model: _retakeModel.model,
        passage: old.passage,
        adjust: nextAdjust,
        critiques: critiques.slice(-CAMERA_MAX_CRITIQUES),
        createdAt: Date.now()
    };

    if (!await anchorCameraWidget(next)) {
        api.v1.ui.toast("Could not place the retake — the original is untouched.", { type: "error" });
        return;
    }
    await upsertCameraAnchor(next);
    await dropCameraAnchor(oldId);
    // Focus follows the shot: a retake mints a new id, and leaving the cursor on
    // the old one would show an empty selection after every reroll.
    if (_cameraSelectedId === oldId) _cameraSelectedId = newId;
    await renderPhoneCamera();
}

// RETAKE vs RESHOOT.
//
// Retake re-rolls the stored prompt string. Every setting was already baked
// into that string when the photo was taken, so a retake cannot pick up an
// angle, shot size, expression or focus you changed afterwards — it is a new
// seed and nothing else, which is exactly right when you liked the description
// and disliked the dice.
//
// Reshoot goes back further: it re-runs prompt generation against the SAME
// moment with whatever the controls say now. The anchor stores how the moment
// was chosen and the pinned text if there was any, so the shot is rebuilt from
// the same passage rather than drifting to wherever the story has since got to.
async function reshootSnapshot(oldId: string): Promise<void> {
    const a = await getCameraAnchor(oldId);
    if (!a) { api.v1.ui.toast("That photo is no longer pinned.", { type: "error" }); return; }

    const target = await cameraAnchorMoment(a);
    if (!target) { api.v1.ui.toast("The story is empty.", { type: "error" }); return; }

    api.v1.ui.toast("Reshooting with current settings\u2026", { type: "info" });

    const cache = await getAppCache();
    let prompt = "";
    const _locOut: { loc?: ResolvedEffectiveLocation | null } = {};
    try {
        prompt = await buildCameraPrompt(target, typeof cache.camera_note === "string" ? cache.camera_note : "", a, _locOut);
    } catch (e) {
        api.v1.error("[Camera] reshoot prompt failed", e);
        api.v1.ui.toast("Could not read the scene. Try again.", { type: "error" });
        return;
    }
    if (!prompt.includes("\u2997")) {
        api.v1.ui.toast("The model did not return a usable prompt. Try again.", { type: "error" });
        return;
    }

    // Standing corrections outlive the prompt they were first applied to —
    // otherwise a reshoot would quietly undo every tag in the Adjust panel.
    await retakeSnapshot(oldId, applyCameraAdjustToPrompt(prompt, a.adjust), undefined, a.adjust, target.mode === "latest" ? (_locOut.loc || null) : null);
}

// 9.1.11: the paragraph of a photo, or the last one when that paragraph is gone.
// isLast says that the story ends there.
async function cameraAnchorSection(a: CameraAnchor): Promise<{ sectionId: number | null; isLast: boolean }> {
    try {
        const ids: number[] = await api.v1.document.sectionIds();
        const last = ids.length > 0 ? ids[ids.length - 1] : null;
        if (!ids.includes(a.sectionId)) return { sectionId: last, isLast: true };
        return { sectionId: a.sectionId, isLast: a.sectionId === last };
    } catch (e) { return { sectionId: a.sectionId, isLast: true }; }   // keep the stored one and hope
}

// 9.1.11: the story moment of a photo that exists. A "latest" photo has no stored
// place in the text. When the story went on after it, its moment is the end of its own
// paragraph, not the end of the story.
async function cameraAnchorMoment(a: CameraAnchor): Promise<CameraTarget | null> {
    const { sectionId, isLast } = await cameraAnchorSection(a);
    if (sectionId === null) return null;
    const passage = a.passage || "";
    const latest: CameraTarget = { mode: "latest", sectionId, offset: 0, passage, truncated: false };
    if (sectionId !== a.sectionId) return latest;
    if (a.mode === "cursor" || a.mode === "pinned") return { mode: a.mode, sectionId, offset: a.offset || 0, passage, truncated: false };
    if (isLast) return latest;
    const end = await cameraSectionLength(sectionId);
    return end === null ? latest : { mode: "cursor", sectionId, offset: end, passage, truncated: false };
}

async function cameraSectionLength(sectionId: number): Promise<number | null> {
    try {
        const found = await api.v1.document.scan(undefined, { from: sectionId, to: sectionId } as any);
        const hit: any = (found || []).find((s: any) => s && s.sectionId === sectionId) || (found || [])[0];
        const text = hit && hit.section && hit.section.text;
        return typeof text === "string" ? text.length : null;
    } catch (e) { return null; }
}

// Rewrites a prompt from a plain-English complaint. Deliberately goes back
// through generateWithStory at the SAME section rather than editing the string
// in isolation: half of what goes wrong with a shot ("wrong room", "she isn't
// even there") is fixed by re-reading the prose, not by tag surgery.
//
// PRIOR NOTES ARE SENT TOO. "Still too dark" is meaningless without the note it
// is still about, and a reviser that only sees the latest complaint happily
// undoes the fix it made last round.
async function reviseCameraPrompt(anchor: CameraAnchor, critique: string): Promise<string> {
    const instruction = (await getConfigValue("camera_revise_v1")) || CAMERA_REVISE_FALLBACK;
    const history = (anchor.critiques || []).length
        ? `\n\nEarlier corrections already applied (do not undo these):\n- ${(anchor.critiques || []).join("\n- ")}`
        : "";
    const _revPriority = await getCameraRefPriority();
    const _revRefNames = await getCameraReferencedNames();
    const _revRoster = await getCameraRoster();
    const _revWithRefs = _revRoster.filter(nm => _revRefNames.has(nm.toLowerCase()));
    const _revRefsWillBeSent = await cameraReferencesWillBeSent();
    const _revRefLine = _revRefsWillBeSent ? cameraRefPriorityInstruction(_revPriority, _revWithRefs) : "";
    const _revRosterLine = _revRoster.length
        ? `\n\nKnown characters (keep exact spelling inside chevrons):\n- ${_revRoster.join("\n- ")}`
        : "";
    const _revPassageLine = (anchor.passage || "").trim()
        ? `\n\nThe photographed moment:\n"""\n${anchor.passage!.trim()}\n"""`
        : "";
    const _revSet = await getActiveCameraSet();
    const _revFocus = await getCameraFocus();
    const _revEyes = await getCameraEyes();
    const _revFocusMatchesEyes = _revFocus && _revEyes && _revFocus.trim().toLowerCase() === _revEyes.trim().toLowerCase();
    const _revMultiLine = (_revFocusMatchesEyes ? "" : cameraFocusInstruction(_revFocus, _revWithRefs))
        + await cameraDirectionInstruction()
        + cameraEyesInstruction(_revEyes)
        + cameraNoReferenceInstruction(_revRefsWillBeSent, _revWithRefs)
        + (_revSet
            ? cameraSetInstruction(_revSet)
            :  "");
    const body = [
        instruction,
        _revRosterLine,
        _revRefLine,
        _revMultiLine,
        _revPassageLine,
        `\nCurrent prompt:\n${anchor.prompt}`,
        `\nWhat is wrong with the photo: ${critique.trim()}`,
        history
    ].join("\n");
    // 9.1.11: offset 0 stopped the story at the start of the photo's own paragraph.
    const _revMoment = await cameraAnchorMoment(anchor);
    const _revOpts: any = { suppressScriptHooks: 'self' };
    if (_revMoment && _revMoment.mode !== "latest") _revOpts.position = { sectionId: _revMoment.sectionId, offset: _revMoment.offset };

    const res = await routedGenerateWithStory(
        [{ role: "user", content: body }],
        { model: "glm-4-6", max_tokens: CAMERA_PROMPT_MAX_TOKENS, temperature: 0.6 },
        _revOpts,
        undefined,
        'background'
    );
    try { await appendOutputTokenUsage(String(res?.choices?.[0]?.text || ""), "glm-4-6", "Camera"); } catch {}   // 8.71.0
    const text = (res && res.choices && res.choices[0] && res.choices[0].text) || "";
    return await finishCameraPrompt(text, cameraMomentAllowsSelfie(anchor.passage || "", critique));
}


const CAMERA_REVISE_FALLBACK = [
    "[ CAMERA RETAKE PROTOCOL ]",
    "You are correcting an image prompt for a photograph of the current story moment. Below is the prompt that produced an unsatisfactory photo, and the photographer's complaint about it.",
    "",
    "Rewrite the prompt so it fixes the complaint. Keep everything the complaint does not touch. Consult the surrounding story prose for anything the complaint implies you got wrong about the scene.",
    "",
    "Output ONLY the corrected prompt in the same format — one ⦗⦘ block, then one ⟬⟭ block per character visibly present. No explanation, no preamble, no square brackets.",
    "",
    "Keep every known character's name inside chevrons exactly as it appears in the current prompt: \u27ec\u27e8Elena Marsh\u27e9, ...\u27ed. Stripping the chevrons silently discards that character's stored appearance."
].join("\n");

// The Adjust panel. Everything here is a standing correction on one shot:
// change it, retake, and the change is still there on the next reroll.
async function openCameraAdjustModal(id: string): Promise<void> {
    const anchor = await getCameraAnchor(id);
    if (!anchor) { api.v1.ui.toast("That photo is no longer pinned.", { type: "error" }); return; }
    const requests = await getImageRequests() || {};
    // 9.1.11: anchor.prompt has the tags of the last Adjust in it already.
    const basePrompt = removeCameraAdjustFromPrompt(anchor.prompt, anchor.adjust);
    await openSharedPhotoAdjustModal({
        basePrompt,
        initialAdjust: anchor.adjust,
        hasRef: !!(requests[id]?.preciseReference?.images?.length),
        tagPlaceholder: "red hair, torn jacket, soaked",
        negPlaceholder: "brown hair",
        showSectionHints: true,
        readoutId: "chat-photo-ref-readout",
        applyLabel: "Apply & Retake",
        onApply: async (adjust) => {
            await retakeSnapshot(id, applyCameraAdjustToPrompt(basePrompt, adjust), undefined, adjust);
        }
    });
}

// Edit the prompt by hand. Reuses the same bracket toolbar and format guide the
// messenger's prompt editor uses, so the two surfaces cannot drift apart.
// Re-opens rather than patches on every toolbar insert — that is this file's
// established modal-refresh pattern, not a shortcut.
async function openCameraPromptEditor(id: string): Promise<void> {
    const anchor = await getCameraAnchor(id);
    if (!anchor) { api.v1.ui.toast("That photo is no longer pinned.", { type: "error" }); return; }

    let draft = anchor.prompt;
    let handle: any = null;

    const open = async (): Promise<void> => {
        const content: UIPart[] = [
            api.v1.ui.part.multilineTextInput({
                initialValue: draft,
                placeholder: "\u2997RATING, SCENE, ANGLE, LOCATION\u2998",
                onChange: (v: string) => { draft = v; },
                style: {
                    width: "100%", minHeight: "160px", resize: "none",
                    fontFamily: "monospace", fontSize: "0.9em",
                    marginTop: "0", marginBottom: "0",
                    border: "1px solid var(--loader-color, #6366f1)"
                }
            }),
            buildImagePromptToolbarRow({
                onAddBase: async () => { draft = appendImagePromptBracket(draft, "\u2997\u2998"); handle?.close(); await open(); },
                onAddChar: async () => { draft = appendImagePromptBracket(draft, "\u27ec\u27ed"); handle?.close(); await open(); },
                onAddName: async () => { draft = appendImagePromptBracket(draft, "\u27e8\u27e9"); handle?.close(); await open(); }
            }),
            api.v1.ui.part.row({
                style: { gap: "8px", margin: "12px 0 0", width: "100%" },
                content: [
                    api.v1.ui.part.button({
                        text: "Cancel",
                        style: { flex: "1", padding: "8px" },
                        callback: async () => { handle?.close(); }
                    }),
                    api.v1.ui.part.button({
                        text: "Save & Retake",
                        style: { flex: "1", padding: "8px", fontWeight: "bold" },
                        callback: async () => {
                            const finalDraft = normalizeCharNameChevrons(draft, await getCameraNameAliases());
                            handle?.close();
                            await retakeSnapshot(id, finalDraft);
                        }
                    })
                ]
            })
        ];
        handle = await navModalOpen({ title: "Edit Prompt", size: "small", content });
    };
    await open();
}

// The notes box. Plain English in, corrected prompt out, retake fired.
async function openCameraNotesModal(id: string): Promise<void> {
    const anchor = await getCameraAnchor(id);
    if (!anchor) { api.v1.ui.toast("That photo is no longer pinned.", { type: "error" }); return; }

    let note = "";
    let handle: any = null;

    const prior = (anchor.critiques || []).length
        ? [api.v1.ui.part.text({
            text: "Already asked for:\n\u2022 " + (anchor.critiques || []).join("\n\u2022 "),
            style: { fontSize: "0.78em", opacity: "0.65", whiteSpace: "pre-wrap", margin: "0 0 8px", lineHeight: "1.4" }
        })]
        : [];

    const content: UIPart[] = [
        ...prior,
        api.v1.ui.part.text({
            text: "What's wrong with the photo? Plain English is fine.",
            style: { fontSize: "0.85em", margin: "0 0 6px", opacity: "0.8" }
        }),
        api.v1.ui.part.multilineTextInput({
            initialValue: "",
            placeholder: "too dark, and she should be sitting, not standing",
            onChange: (v: string) => { note = v; },
            style: {
                width: "100%", minHeight: "90px", resize: "none",
                marginTop: "0", marginBottom: "0",
                border: "1px solid var(--loader-color, #6366f1)"
            }
        }),
        api.v1.ui.part.row({
            style: { gap: "8px", margin: "12px 0 0", width: "100%" },
            content: [
                api.v1.ui.part.button({
                    text: "Cancel",
                    style: { flex: "1", padding: "8px" },
                    callback: async () => { handle?.close(); }
                }),
                api.v1.ui.part.button({
                    text: "Retake",
                    style: { flex: "1", padding: "8px", fontWeight: "bold" },
                    callback: async () => {
                        const critique = note.trim();
                        if (!critique) { api.v1.ui.toast("Say what to change first.", { type: "error" }); return; }
                        handle?.close();
                        api.v1.ui.toast("Reworking the shot\u2026", { type: "info" });
                        let revised = "";
                        try {
                            revised = await reviseCameraPrompt(anchor, critique);
                        } catch (e) {
                            api.v1.error("[Camera] revision failed", e);
                            api.v1.ui.toast("Could not rework the prompt.", { type: "error" });
                            return;
                        }
                        if (!revised.includes("\u2997")) {
                            api.v1.ui.toast("The model did not return a usable prompt.", { type: "error" });
                            return;
                        }
                        await retakeSnapshot(id, revised, critique);
                    }
                })
            ]
        })
    ];
    handle = await navModalOpen({ title: "Rewrite Prompt", size: "small", content });
}

// One-tap fixes: a canned critique through the same path as Rewrite Prompt.
const CAMERA_QUICK_FIXES: { label: string; critique: string }[] = [
    { label: "Wrong person", critique: "The wrong character is shown. Show the character this moment is actually about, with their correct appearance." },
    { label: "Wrong outfit", critique: "The clothing is wrong. Use what they are wearing in the story at this moment." },
    { label: "Wrong place", critique: "The location is wrong. Use where this moment actually takes place." },
    { label: "Eyes on camera", critique: "Nobody should look at the camera. Eyes on each other or on what they are doing." },
    { label: "Too close", critique: "Pull the camera back. Show more of the body and the surroundings." },
    { label: "Too far", critique: "Move the camera in. The subject should fill much more of the frame." },
    { label: "Too dark", critique: "Brighter, clearer lighting. The subject must be easy to see." },
    { label: "Too posed", critique: "Less posed. Catch them mid-action, natural and unaware of the camera." }
];

async function quickFixCameraShot(id: string, critique: string): Promise<void> {
    const anchor = await getCameraAnchor(id);
    if (!anchor) return;
    if ((await getCameraAnchors()).some(a => a.status === "pending")) { api.v1.ui.toast("A snapshot is still developing.", { type: "info" }); return; }
    api.v1.ui.toast("Reworking the shot\u2026", { type: "info" });
    let revised = "";
    try {
        revised = await reviseCameraPrompt(anchor, critique);
    } catch (e) {
        api.v1.error("[Camera] quick fix failed", e);
        api.v1.ui.toast("Could not rework the prompt.", { type: "error" });
        return;
    }
    if (!revised.includes("\u2997")) { api.v1.ui.toast("The model did not return a usable prompt.", { type: "error" }); return; }
    await retakeSnapshot(id, revised, critique);
}

