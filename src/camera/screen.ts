// ── Camera: screen ──────────────────────────────────────────────────────────

// Builds a set from a shot you already like, rather than asking you to type
// tags. Location and lighting tags are pre-ticked by matching CAMERA_SET_VOCAB;
// pose, framing and character tags come through unticked, because those are
// exactly what should NOT persist between shots.
// A set for somewhere you have not been yet.
//
// The builder harvests tags off an existing shot, which cannot help the first
// time you go anywhere. Here you just describe the place. The description goes
// to the prompt writer as prose, so it composes FOR the room rather than
// appending nouns to whatever it was already going to draw.
async function openCameraSetFromDescription(): Promise<void> {
    let name = "";
    let desc = "";
    let handle: any = null;

    handle = await navModalOpen({
        title: "Describe a set",
        size: "small",
        content: [
            api.v1.ui.part.text({
                text: "For a place with no shot yet. Say what it is and the Camera will compose for it.",
                style: { fontSize: "0.78em", opacity: "0.7", lineHeight: "1.45", margin: "0 0 10px" }
            }),
            api.v1.ui.part.textInput({
                initialValue: "",
                placeholder: "Name it \u2014 the flat, the back office",
                style: { width: "100%", padding: "7px 9px", marginTop: "0", marginBottom: "8px" },
                onChange: (v: string) => { name = v; }
            }),
            api.v1.ui.part.multilineTextInput({
                initialValue: "",
                placeholder: "A narrow kitchen at night. One bulb over the sink, everything else dark. "
                           + "Damp on the ceiling, dishes stacked, a window with no curtain.",
                style: { width: "100%", minHeight: "96px", resize: "none", marginTop: "0", marginBottom: "4px" },
                onChange: (v: string) => { desc = v; }
            }),
            api.v1.ui.part.text({
                text: "Written prose, not tags. V5 in particular reads a described room far better than a list of nouns.",
                style: { fontSize: "0.71em", opacity: "0.55", lineHeight: "1.4", margin: "0 0 10px" }
            }),
            api.v1.ui.part.row({
                style: { gap: "8px", width: "100%" },
                content: [
                    api.v1.ui.part.button({
                        text: "Cancel", style: { flex: "1", padding: "9px" },
                        callback: async () => { handle?.close(); }
                    }),
                    api.v1.ui.part.button({
                        text: "Create", style: { flex: "2", padding: "9px", fontWeight: "bold" },
                        callback: async () => {
                            if (!desc.trim()) { api.v1.ui.toast("Describe the place first.", { type: "error" }); return; }
                            const sets = await getCameraSets();
                            const set: CameraSet = {
                                id: `set_${api.v1.uuid().replace(/-/g, "").slice(0, 8)}`,
                                name: name.trim() || desc.trim().split(/[.,]/)[0].slice(0, 28) || "Untitled set",
                                tags: [],
                                description: desc.trim(),
                                createdAt: Date.now()
                            };
                            sets.push(set);
                            await saveCameraSets(sets);
                            const c = await getAppCache();
                            c.camera_set_id = set.id;
                            await saveAppCache(c);
                            handle?.close();
                            api.v1.ui.toast(`Set "${set.name}" created and switched on.`, { type: "success" });
                            await renderPhoneCamera();
                        }
                    })
                ]
            })
        ]
    });
}

async function openCameraSetBuilder(anchorId: string): Promise<void> {
    const a = await getCameraAnchor(anchorId);
    if (!a) { api.v1.ui.toast("That photo is no longer pinned.", { type: "error" }); return; }

    const m = a.prompt.match(/\u2997([\s\S]*?)\u2998/);
    const tags = (m ? m[1] : "").split(",").map(x => x.trim()).filter(Boolean);
    if (tags.length === 0) {
        api.v1.ui.toast("That shot has no scene tags to build from.", { type: "error" });
        return;
    }

    const picked: Record<string, boolean> = {};
    for (const t of tags) picked[t] = looksLikeSceneTag(t);
    let name = "";
    let handle: any = null;

    const open = async (): Promise<void> => {
        const chosen = tags.filter(t => picked[t]);
        const content: UIPart[] = [
            api.v1.ui.part.text({
                text: "Tick the tags that describe WHERE and in what light. Leave out poses, framing and anything about a character \u2014 those should change from shot to shot.",
                style: { fontSize: "0.78em", opacity: "0.7", lineHeight: "1.45", margin: "0 0 10px" }
            }),
            api.v1.ui.part.column({
                style: { maxHeight: "34vh", overflowY: "auto", width: "100%", margin: "0 0 10px" },
                content: tags.map(t => api.v1.ui.part.checkboxInput({
                    label: t,
                    initialValue: !!picked[t],
                    onChange: (v: boolean) => { picked[t] = v; }
                }))
            }),
            api.v1.ui.part.textInput({
                initialValue: name,
                placeholder: "Name this set \u2014 e.g. Rooftop, night",
                style: { width: "100%", padding: "7px 9px", marginTop: "0", marginBottom: "8px" },
                onChange: (v: string) => { name = v; }
            }),
            api.v1.ui.part.text({
                text: chosen.length ? `Will pin: ${chosen.join(", ")}` : "Nothing ticked yet.",
                style: { fontSize: "0.72em", opacity: "0.55", lineHeight: "1.45", margin: "0 0 10px" }
            }),
            api.v1.ui.part.row({
                style: { gap: "8px", width: "100%" },
                content: [
                    api.v1.ui.part.button({
                        text: "Cancel", style: { flex: "1", padding: "8px" },
                        callback: async () => { handle?.close(); }
                    }),
                    api.v1.ui.part.button({
                        text: "Refresh preview", style: { flex: "1", padding: "8px" },
                        callback: async () => { handle?.close(); await open(); }
                    }),
                    api.v1.ui.part.button({
                        text: "Save set",
                        style: { flex: "1", padding: "8px", fontWeight: "bold" },
                        callback: async () => {
                            const finalTags = tags.filter(t => picked[t]);
                            if (finalTags.length === 0) { api.v1.ui.toast("Tick at least one tag.", { type: "error" }); return; }
                            const finalName = name.trim() || finalTags.slice(0, 3).join(", ");
                            const set: CameraSet = {
                                id: `set_${api.v1.uuid().replace(/-/g, "").slice(0, 8)}`,
                                name: finalName, tags: finalTags, createdAt: Date.now()
                            };
                            const list = await getCameraSets();
                            list.push(set);
                            await saveCameraSets(list);
                            const c = await getAppCache();
                            c.camera_set_id = set.id;      // saving one is choosing it
                            await saveAppCache(c);
                            handle?.close();
                            await renderPhoneCamera();
                        }
                    })
                ]
            })
        ];
        handle = await navModalOpen({ title: "New set from this shot", size: "small", content });
    };
    await open();
}

// The glossary. Every control on the Camera screen, in the order it appears,
// said in one or two plain sentences. Written here rather than as hint text on
// the screen itself because most of these only need reading once.
async function openCameraHelpModal(): Promise<void> {
    let handle: any = null;

    const H = (t: string) => api.v1.ui.part.text({
        text: t,
        style: { fontSize: "0.72em", fontWeight: "bold", letterSpacing: "0.1em",
                 opacity: "0.55", margin: "14px 0 6px" }
    });
    const E = (term: string, body: string) => api.v1.ui.part.column({
        style: { margin: "0 0 9px", width: "100%" },
        content: [
            api.v1.ui.part.text({ text: term, style: { fontSize: "0.85em", fontWeight: "bold", margin: "0 0 2px" } }),
            api.v1.ui.part.text({ text: body, style: { fontSize: "0.78em", opacity: "0.72", lineHeight: "1.45", margin: "0" } })
        ]
    });

    const content: UIPart[] = [
        api.v1.ui.part.column({
            style: { maxHeight: "58vh", overflowY: "auto", width: "100%", paddingRight: "4px" },
            content: [
                api.v1.ui.part.text({
                    text: "The Camera writes an image prompt from your story, generates it, and pins the picture into the editor under the paragraph it belongs to.",
                    style: { fontSize: "0.8em", opacity: "0.8", lineHeight: "1.5", margin: "0 0 4px" }
                }),

                H("SUBJECT"),
                E("Shooting", "Which moment gets photographed. Latest moment reads the end of the story. At cursor reads the paragraph your cursor sits in. Pinned passage photographs the exact text you pinned, wherever it is."),
                E("Pin selection", "Highlight text in the story, then press this. The passage is stored and highlighted in blue, and the shot is built from those words specifically. Pinning survives closing the app; a plain cursor with nothing selected is refused."),
                E("Focus / In shot", "Two jobs, depending on the situation. With reference photos in play it chooses whose photo is used, because NovelAI blends several into one hybrid face \u2014 and it lists only characters who have one. Without references (with No references set, or nobody in shot has a photo), it becomes a framing control instead: it lists everyone and picks who is in the picture, leaving the others out. Off and Both together never remove anyone. NovelAI cannot tell two reference photos apart \u2014 it blends them into one hybrid face \u2014 so the Camera sends only the focal character's photo and leaves the others out of the shot entirely. Both together sends them all and accepts the blend. No references sends none at all \u2014 nobody matches their stored photo."),

                E("Model", "Diffusion V5 or 4.5, chosen per shot. Both use reference photos. V5 has stronger environments, handles long description better, and its reference strength goes up to 5 (set per character); 4.5 stops at 1."),

                E("Style", "What the picture is made of. Anime is split into modern, 90s cel, shoujo, seinen and chibi, because one generic anime tag averages thirty years of the medium \u2014 and on V5 the style tag does much of the work in deciding a character\u2019s face shape, eye size and proportions. Also manga (mono or colour), western and indie comic, cartoon, painterly, watercolour, sketch, flat colour, 3D, photoreal, film still and retro. Sent as a per-shot style, so it overrides your global Style Prompt for that photo only and leaves your settings alone. Auto sends nothing, which on V5 tends to produce photorealism."),

                E("Through", "Whose eyes the photograph is taken through. Different from Angle\u2019s POV setting: this names a character, and that character is NOT in the picture \u2014 only their hands or a shoulder might be. Their reference photo is left out too, which is the point: NovelAI blends several reference photos into one hybrid face, so a two-character scene comes out wrong. Shot through one of them, the other keeps their likeness and the scene still reads as both of them."),

                H("COMPOSITION"),
                E("Angle", "Where the camera stands: their POV, over the shoulder, from behind, above, below, or side-on. Auto lets the moment decide."),
                E("Shot", "How much of the subject fits in frame, from a wide establishing shot down to a face. Angle and Shot combine freely."),
                E("Expression", "Forces the focal character's expression. The presets are tags the image model knows well; Other takes anything you type, which reaches further but lands less reliably. Auto lets the story decide."),
                E("Frame", "The picture's shape: landscape, portrait or square."),

                H("SETTING"),
                E("Set", "A named bundle of scene tags \u2014 location, time of day, lighting \u2014 pinned onto every shot until you switch it off. Build one from a shot you already like rather than typing tags: the builder pre-ticks the location and lighting tags and leaves poses and framing out. A set guarantees consistency, but it will keep insisting on that place until you change it."),
                E("Match last shot", "Shows the model the previous shot's scene description and asks it to keep the same place and light, unless the story has clearly moved on. Needs no managing and follows scene changes, but can drift. Ignored while a set is active."),

                H("SHOT"),
                E("What should be in frame?", "A free-text nudge for this shot \u2014 an object, a detail, a bit of staging you want included. Left empty, the story decides."),
                E("Shutter", "Writes the prompt, generates, and pins the photo. Keep the screen open until it lands."),

                H("RECENT SHOTS"),
                E("Retake", "Same prompt, new roll of the dice. Use when the description was right and the picture was not. It cannot pick up settings you changed since \u2014 those were baked into the prompt when the photo was taken."),
                E("Reshoot", "Rebuilds the prompt from the same moment using the settings as they stand now. Use after changing Angle, Shot, Expression or Focus."),
                E("Adjust", "Add tags to the scene or a character, with a weight; push unwanted tags into the negative; and as a last resort weaken the reference photo. Tags added here sit outside the traits block, so Reference priority never weakens them. Adjustments stick across later retakes."),
                E("Prompt", "Edit the generated prompt by hand. What you type is used as written."),
                E("Rewrite", "Describe what is wrong in plain English and the prompt is rewritten to fix it, re-reading the story as it goes. Your last few notes are carried along so a fix does not undo the one before it."),

                H("ADVANCED"),
                E("Reference priority", "How far a stored reference photo outranks written physical description. At high settings the character's written appearance is dropped and the photo decides. Clothing, expression and anything the story changed are never affected."),

                H("ON THE PHOTO ITSELF"),
                E("\u2913 / \u27f3 / \u2715", "Download the full-resolution PNG, re-roll the shot, or remove it from the story. Removing needs this app open \u2014 only the script can take a widget out of the editor."),
                E("Rebuild", "Appears when a photo was generated on a different computer. Pictures are cached per-browser, but the seed and prompt travel with the story, so this regenerates the same image here.")
            ]
        }),
        api.v1.ui.part.button({
            text: "Close",
            style: { width: "100%", padding: "9px", margin: "12px 0 0", fontWeight: "bold" },
            callback: async () => { handle?.close(); }
        })
    ];
    handle = await navModalOpen({ title: "Camera \u2014 what each control does", size: "medium", content });
}

async function renderPhoneCamera(): Promise<void> {
    await reapStaleCameraAnchors();

    const anchors  = await getCameraAnchors();
    const pending  = anchors.filter(a => a.status === "pending");
    const cache    = await getAppCache();
    const aspect: 'V'|'S'|'H' =
        (cache.camera_aspect === 'V' || cache.camera_aspect === 'S') ? cache.camera_aspect : 'H';
    const note     = typeof cache.camera_note === "string" ? cache.camera_note : "";
    const shotMode = await getCameraShotMode();
    const _camTypeSel = await getCameraType();
    const _camLooksCount = (await getCameraLooks()).length;
    const _camWardrobe = await getCameraWardrobe();
    const _camCast = await getCameraCast();
    const _camVariety = await getCameraVarietyIdx();
    const _camKeepSeed = await getCameraKeepSeed();
    const _camPreview = await getCameraPreview();
    const pin      = await getCameraPin();
    const angle    = await getCameraAngle();
    const shot     = await getCameraShot();
    const mood     = await getCameraMood();
    const eyesSel  = await getCameraEyes();
    const styleSel = await getCameraStyle();
    const model    = await getCameraModel();
    // Whether references will actually be SENT, which is what decides the model.
    // The earlier version asked whether any contact anywhere had a reference
    // photo, which is true for almost everyone and made V5 look permanently
    // unavailable. What matters is this shot: are there referenced characters on
    // the roster, and has Focus been set to send none of them.
    // _withRefs is computed above and is exactly "referenced characters on the
    // roster", so nothing needs re-fetching here.
        const exprCustom = await getCameraExpressionCustom();
    const sets       = await getCameraSets();
    const activeSet  = await getActiveCameraSet();
    const continuity = await getCameraContinuity();
    // "Last shot" for set-building purposes is the newest anchor, selected or not.
    const newestShot = anchors.slice().sort((x, y) => y.createdAt - x.createdAt)[0];
    const focus    = await getCameraFocus();
    const refPriority = await getCameraRefPriority();

    // Focus used to appear only with two or more photo-locked characters, since
    // choosing between them was its only job. "No references" made it meaningful
    // with one as well — and it is the only way to reach V5 in a scene that has
    // a referenced character in it.
    const _refNameSet  = await getCameraReferencedNames();
    const _withRefs    = (await getCameraRoster()).filter(nm => _refNameSet.has(nm.toLowerCase()));
    // Who Focus can choose between depends on what it is FOR right now. With
    // references live it picks whose photo gets used, so only referenced
    // characters qualify. Without them it picks who is in the picture, so
    // everyone on the roster does.
    const _refsLiveNow  = await cameraReferencesWillBeSent();
    const _focusRoster  = await getCameraRoster();
    const _focusPeople  = _refsLiveNow ? _withRefs : _focusRoster;
    const focusRelevant = _focusPeople.length >= 1;
    const focusOptions  = _refsLiveNow && _withRefs.length >= 2
        ? [CAMERA_FOCUS_AUTO, ..._focusPeople, CAMERA_FOCUS_BLEND, CAMERA_FOCUS_NONE]
        : [CAMERA_FOCUS_AUTO, ..._focusPeople, CAMERA_FOCUS_NONE];
    const focusIdx      = Math.max(0, focusOptions.indexOf(focus));
    const focusCurrent  = focusOptions[focusIdx];
    const focusLabel    = focusCurrent === CAMERA_FOCUS_BLEND
        ? (_withRefs.length > 2 ? "All together" : "Both together")
        : focusCurrent === CAMERA_FOCUS_NONE ? "No references"
        : focusCurrent === CAMERA_FOCUS_AUTO ? "Off"
        : focusCurrent;

    // Same value, kept under the old name for the UI below. Derived from the
    // stored focus, not the resolved one, which would be circular.
    const _refsWillBeSent = _refsLiveNow;
    // A pending confirm must not survive leaving the screen, and must not point
    // at a shot that no longer exists — either would put the screen in a state
    // where one tap deletes something the user did not just ask about.
    if (_currentScreen !== "camera") _camConfirmDelete = null;
    if (_camConfirmDelete && !anchors.some(a => a.id === _camConfirmDelete)) _camConfirmDelete = null;

    const _v5b = await v5BudgetRemaining();
    const _globalModel = await getGlobalImageModel();
    const advanced = await getCameraAdvanced();
    // What this shot will actually use, once "Follow settings" is resolved.
    const _effModel: CameraModel = model === "auto" ? _globalModel : model;
    const exprKey  = await getCameraExpressionKey();

    const statusBar = await buildPhoneStatusBar({
        showClock: true,
        showHome:  true,
        onRefresh: () => renderPhoneCamera()
    });

    // Shared tokens, so the Camera reads as part of the phone rather than as a
    // screen with its own opinions. TOGGLE stays a style object because a few
    // controls below spread and override it.
    const TOGGLE = {
        width: "100%", margin: "0 0 6px", padding: "10px 12px",
        fontFamily: UI.font, fontSize: "0.83em", fontWeight: "500",
        textAlign: "left", color: UI.text,
        background: UI.bgElevated, borderRadius: UI.rMd,
        border: `1px solid ${UI.hairlineSoft}`
    };

    const section = (t: string) => uiSectionHeader(t);
    const hint    = (t: string) => uiHint(t);
    // Icon carries the category, the value carries the state. UIPartButton has
    // no room for a second column, so the format does the aligning instead.
    const toggle  = (icon: string, label: string, value: string, cb: () => void) =>
        uiRow(icon, label, value, cb);

    const cycle = async (key: keyof AppCache, list: any[], current: any) => {
        const c = await getAppCache();
        (c as any)[key] = list[(list.indexOf(current) + 1) % list.length];
        await saveAppCache(c);
        await renderPhoneCamera();
    };

    const body: UIPart[] = [
        api.v1.ui.part.text({
            text: "Camera",
            style: {
                color: UI.text, fontFamily: UI.font, fontWeight: "700",
                fontSize: "1.5em", letterSpacing: "-0.02em",
                margin: "2px 0 1px", textAlign: "left"
            }
        }),
        api.v1.ui.part.text({
            text: "A photograph of this moment, pinned into the story.",
            style: {
                color: UI.textDim, fontFamily: UI.font, fontSize: "0.74em",
                margin: "0 0 8px", textAlign: "left"
            }
        }),
        // Stacked, not side by side. Putting these in a flex row collapsed the
        // help button to one character per line, and a pill radius on the
        // resulting tall box became a giant ellipse. uiQuietButton is built to
        // be full width; fighting that is not worth two buttons on one line.
        uiQuietButton("?   What each control does",
            () => { void openCameraHelpModal(); },
            { borderRadius: UI.rPill, fontSize: "0.72em" }),
        uiQuietButton(advanced ? "\u2699   Advanced \u00b7 tap for basic" : "\u2699   Basic \u00b7 tap for advanced",
            () => { void (async () => { await setCameraAdvanced(!advanced); await renderPhoneCamera(); })(); },
            { borderRadius: UI.rPill, fontSize: "0.72em",
              color: advanced ? UI.accent : UI.textFaint }),

        // ── SUBJECT ────────────────────────────────────────────────────────
        section("SUBJECT"),
        toggle("\u{1F3AF}", "Shooting",
            shotMode === "pinned" ? "pinned passage" : shotMode === "cursor" ? "at cursor" : "latest moment",
            async () => {
                const c = await getAppCache();
                const havePin = !!(await getCameraPin());
                c.camera_mode = shotMode === "latest" ? "cursor"
                              : shotMode === "cursor" ? (havePin ? "pinned" : "latest")
                              : "latest";
                await saveAppCache(c);
                await renderPhoneCamera();
            }),
        api.v1.ui.part.row({
            style: { gap: "6px", width: "100%", margin: "0 0 6px" },
            content: [
                api.v1.ui.part.button({
                    text: pin ? "\u{1F4CC}   Re-pin selection" : "\u{1F4CC}   Pin selection",
                    style: { ...TOGGLE, flex: pin ? "2" : "1", margin: "0",
                             background: UI.accentSoft, color: UI.accent,
                             border: "1px solid rgba(10,132,255,0.30)" },
                    callback: async () => {
                        if (!await pinCameraSelection()) return;
                        const c = await getAppCache();
                        c.camera_mode = "pinned";
                        await saveAppCache(c);
                        await renderPhoneCamera();
                    }
                }),
                ...(pin ? [api.v1.ui.part.button({
                    text: "Clear",
                    style: { ...TOGGLE, flex: "1", margin: "0", textAlign: "center",
                             background: "transparent", color: "rgba(255,255,255,0.55)" },
                    callback: async () => {
                        await clearCameraPin();
                        const c = await getAppCache();
                        if (c.camera_mode === "pinned") c.camera_mode = "latest";
                        await saveAppCache(c);
                        await renderPhoneCamera();
                    }
                })] : [])
            ]
        }),
        ...(pin ? [api.v1.ui.part.text({
            text: `\u201c${cameraPinSnippet(pin)}\u201d${pin.truncated ? "  (trimmed)" : ""}`,
            style: {
                color: "rgba(160,200,255,0.7)", fontSize: "0.7em", fontStyle: "italic",
                margin: "0 0 6px", lineHeight: "1.45",
                borderLeft: "2px solid rgba(120,180,255,0.35)", paddingLeft: "8px"
            }
        })] : []),
        ...(focusRelevant ? [
            toggle("\u{1F464}", _refsWillBeSent ? "Focus" : "In shot", focusLabel,
                () => { void cycle("camera_focus", focusOptions, focusCurrent); }),
            hint(!_refsWillBeSent
                ? (focusCurrent === CAMERA_FOCUS_AUTO || focusCurrent === CAMERA_FOCUS_NONE
                    ? "Everyone the prompt names stays in frame. Pick a character to shoot only them."
                    : `Only ${focusCurrent} is in the picture. The others are left out of the shot.`)
                : focusCurrent === CAMERA_FOCUS_AUTO
                ? "No focusing. Whoever the prompt names first gets their reference photo."
                : focusCurrent === CAMERA_FOCUS_BLEND
                ? "Sends every reference photo. NovelAI merges them into one hybrid face."
                : focusCurrent === CAMERA_FOCUS_NONE
                ? "No reference photos are sent at all. Nobody will look like their stored picture."
                : `Only ${focusCurrent} is in frame. The others are left out of the shot entirely.`)
        ] : []),

        // ── LOOK ───────────────────────────────────────────────────────────
        // What changes shot to shot: what it feels like, what their face is
        // doing, what shape it is. These stay on the basic screen because you
        // touch them constantly.
        section("LOOK"),
        toggle("\u{1F4BE}", "Looks", _camLooksCount ? `${_camLooksCount} saved` : "Save this setup",
            () => { void openCameraLooksModal(); }),
        toggle("\u{1F4F8}", "Camera", CAMERA_TYPE_LABEL[_camTypeSel],
            () => { void cycle("camera_type" as any, CAMERA_TYPE_ORDER, _camTypeSel); }),
        toggle("\u{1F3AD}", "Mood", CAMERA_MOOD_LABEL[mood],
            () => { void cycle("camera_mood", CAMERA_MOOD_ORDER, mood); }),
        toggle("\u{1F9EA}", "Model",
            model === "auto"
                ? `Follow settings \u00b7 ${_globalModel === "v5" ? "V5" : "4.5"}`
                : CAMERA_MODEL_LABEL[model],
            () => { void cycle("camera_model", CAMERA_MODEL_ORDER, model); }),
        ...(_effModel === "v5" && _v5b.limit > 0 ? [
            hint(_v5b.exhausted
                ? `V5 budget used up (${_v5b.used}/${_v5b.limit}). Shots are using 4.5 until you reset it.`
                : `V5 budget: ${_v5b.used} of ${_v5b.limit} used, ${_v5b.remaining} left.`),
            uiQuietButton("\u21bb Reset V5 budget", () => {
                void (async () => { await resetV5Budget(); await renderPhoneCamera(); })();
            }, { padding: "6px", fontSize: "0.72em", margin: "0 0 6px" })
        ] : []),
        ...(_effModel === "v5" ? [hint(_refsWillBeSent
            ? "V5 uses the reference photos too. If a likeness is weak, raise that character's V5 strength (up to 5) in their reference settings."
            : "Nobody in this shot has a reference photo, so nothing is lost. V5 gives stronger environments and handles long description better.")] : []),
        ...(cameraMoodIsPlain(mood) ? [hint("Plain framing: no theatrical lighting or staged composition, and those tags go into the negative.")] : []),
        toggle("\u{1F642}", "Expression", CAMERA_EXPRESSION_LABEL[exprKey],
            () => { void cycle("camera_expression", CAMERA_EXPRESSION_ORDER, exprKey); }),
        ...(exprKey === "other" ? [
            api.v1.ui.part.textInput({
                id: "camera-expression-custom",
                initialValue: exprCustom,
                placeholder: "one eyebrow raised, unimpressed",
                style: { width: "100%", minHeight: "32px", padding: "7px 9px", marginTop: "0", marginBottom: "4px" },
                onChange: (v: string) => { void persistCameraExpressionCustom(v); }
            }),
            hint(exprCustom
                ? "Sent as written. Comma-separate several tags."
                : "Type an expression. The presets are tags the model knows well; this one is on you.")
        ] : []),
        toggle("\u25AD", "Frame",
            aspect === 'V' ? "Portrait" : aspect === 'H' ? "Landscape" : "Square",
            () => { void cycle("camera_aspect", ['H', 'V', 'S'], aspect); }),

        // ── COMPOSITION ────────────────────────────────────────────────────
        // Decisions you make once for a sequence and then leave alone.
        ...(advanced ? [
        section("COMPOSITION"),
            toggle("\u{1F4D0}", "Angle", CAMERA_ANGLE_LABEL[angle],
                () => { void cycle("camera_angle", CAMERA_ANGLE_ORDER, angle); }),
            toggle("\u{1F5BC}", "Shot", CAMERA_SHOT_LABEL[shot],
                () => { void cycle("camera_shot", CAMERA_SHOT_ORDER, shot); }),
            toggle("\u{1F58C}", "Style", CAMERA_STYLE_LABEL[styleSel],
                () => { void cycle("camera_style", CAMERA_STYLE_ORDER, styleSel); }),
            ...(styleSel === "auto" ? [hint("No style guidance sent. On V5 that tends to come out photorealistic \u2014 pick one if you want something else.")] : []),
            toggle("\u{1F441}", "Through", eyesSel ? `${eyesSel}\u2019s eyes` : "nobody\u2019s eyes",
                () => {
                    void (async () => {
                        const opts = [CAMERA_EYES_NONE, ...(await getCameraRoster())];
                        const at = opts.indexOf(eyesSel);
                        const c = await getAppCache();
                        c.camera_eyes = opts[(at < 0 ? 0 : at + 1) % opts.length];
                        await saveAppCache(c);
                        await renderPhoneCamera();
                    })();
                }),
            ...(eyesSel ? [hint(`The camera is ${eyesSel}\u2019s eyes, so they are not in the picture \u2014 only their hands or shoulder might be. Their reference photo is not sent either, which is what lets the other character keep their likeness.`)] : []),
        ] : []),

        // ── SETTING ─────────────────────────────────────────────────────────
        // A Set is a place you return to, so it belongs with the decisions you
        // make once rather than the ones you make every shot.
        ...(advanced ? [
        section("CONSISTENCY"),
        toggle("\u{1F465}", "Cast", (() => { const n = Object.keys(_camCast).filter(k => cameraCastActive(_camCast[k])).length; return n ? `${n} locked` : "none"; })(),
            () => { void openCameraCastModal(); }),
        toggle("\u{1F3B2}", "Wording", CAMERA_VARIETY[_camVariety].label,
            () => {
                void (async () => {
                    const c = await getAppCache();
                    (c as any).camera_variety = (_camVariety + 1) % CAMERA_VARIETY.length;
                    await saveAppCache(c);
                    await renderPhoneCamera();
                })();
            }),
        toggle("\u{1F512}", "Keep seed", _camKeepSeed ? "on" : "off",
            () => {
                void (async () => {
                    const c = await getAppCache();
                    (c as any).camera_keep_seed = !_camKeepSeed;
                    await saveAppCache(c);
                    await renderPhoneCamera();
                })();
            }),
        ...(_camKeepSeed ? [hint("Edits, notes and one-tap fixes keep the photo's seed, so only what you changed changes. A plain retake still rolls a new one.")] : []),
        toggle("\u{1F50D}", "Check prompt first", _camPreview ? "on" : "off",
            () => {
                void (async () => {
                    const c = await getAppCache();
                    (c as any).camera_preview = !_camPreview;
                    await saveAppCache(c);
                    await renderPhoneCamera();
                })();
            }),
        section("SETTING"),
        api.v1.ui.part.textInput({
            id: "camera-wardrobe-input",
            initialValue: _camWardrobe,
            placeholder: "Outfit lock, e.g. Mia: red raincoat, jeans",
            style: { width: "100%", minHeight: "32px", padding: "7px 9px", marginTop: "0", marginBottom: "6px" },
            onChange: (v: string) => { void persistCameraWardrobe(v); }
        }),
        toggle("\u{1F3D9}", "Set", activeSet ? activeSet.name : "off",
            () => {
                void (async () => {
                    const opts: (string | null)[] = [null, ...sets.map(x => x.id)];
                    const at = opts.indexOf(activeSet ? activeSet.id : null);
                    const next = opts[(at < 0 ? 0 : at + 1) % opts.length];
                    const c = await getAppCache();
                    c.camera_set_id = next === null ? "" : next;
                    await saveAppCache(c);
                    await renderPhoneCamera();
                })();
            }),
        ...(activeSet && (activeSet.description || "").trim()
            ? [hint(`Described: ${(activeSet.description || "").trim()}`)] : []),
        api.v1.ui.part.row({
            style: { gap: "6px", width: "100%", margin: "0 0 4px" },
            content: [
                api.v1.ui.part.button({
                    text: "\uff0b  From last shot",
                    style: {
                        flex: "2", padding: "7px", fontSize: "0.76em", margin: "0",
                        background: "rgba(255,255,255,0.05)", color: "white",
                        border: "1px solid rgba(255,255,255,0.10)", borderRadius: "8px"
                    },
                    callback: async () => {
                        if (!newestShot) { api.v1.ui.toast("Take a shot first.", { type: "error" }); return; }
                        await openCameraSetBuilder(newestShot.id);
                    }
                }),
                api.v1.ui.part.button({
                    text: "\uff0b  Describe",
                    style: {
                        flex: "1", padding: "7px", fontSize: "0.76em", margin: "0",
                        background: "rgba(255,255,255,0.05)", color: "white",
                        border: "1px solid rgba(255,255,255,0.10)", borderRadius: "8px"
                    },
                    callback: async () => { await openCameraSetFromDescription(); }
                }),
                ...(activeSet ? [api.v1.ui.part.button({
                    text: "Delete",
                    style: {
                        flex: "1", padding: "7px", fontSize: "0.76em", margin: "0",
                        background: "transparent", color: "rgba(255,120,120,0.85)",
                        border: "1px solid rgba(255,120,120,0.22)", borderRadius: "8px"
                    },
                    callback: async () => {
                        await saveCameraSets((await getCameraSets()).filter(x => x.id !== activeSet.id));
                        const c = await getAppCache();
                        c.camera_set_id = "";
                        await saveAppCache(c);
                        await renderPhoneCamera();
                    }
                })] : [])
            ]
        }),
        ...(activeSet ? [hint(`Pinned on every shot: ${activeSet.tags.join(", ")}`)] : []),
        toggle("\u{1F517}", "Match last shot",
            activeSet ? "off \u2014 set is active" : (continuity ? "on" : "off"),
            () => {
                void (async () => {
                    if (activeSet) {
                        api.v1.ui.toast("Turn the set off first \u2014 a set already pins the setting.", { type: "info" });
                        return;
                    }
                    const c = await getAppCache();
                    c.camera_continuity = !continuity;
                    await saveAppCache(c);
                    await renderPhoneCamera();
                })();
            }),
        hint(activeSet
            ? "A set is pinning the setting, so this is ignored."
            : "Keeps the location, time of day and light the same as the last shot, unless the story has clearly moved.")
        ] : []),

        // ── SHUTTER ────────────────────────────────────────────────────────
        section("SHOT"),
        api.v1.ui.part.textInput({
            id: "camera-note-input",
            initialValue: note,
            placeholder: "Optional: what should be in frame?",
            style: { width: "100%", minHeight: "32px", padding: "7px 9px", marginTop: "0", marginBottom: "8px" },
            onChange: (v: string) => { void persistCameraNote(v); }
        }),
        uiPrimaryButton(
            pending.length > 0 ? "\u23F3   Developing\u2026" : "\u25C9   Shutter",
            () => {
                void (async () => {
                    if (pending.length > 0) { api.v1.ui.toast("A snapshot is still developing.", { type: "info" }); return; }
                    const c = await getAppCache();
                    await captureStorySnapshot(aspect, typeof c.camera_note === "string" ? c.camera_note : "");
                })();
            },
            pending.length > 0
                ? { background: "rgba(255,255,255,0.10)", boxShadow: "none", color: UI.textDim }
                : {}
        ),
        api.v1.ui.part.text({
            text: pending.length > 0
                ? "Keep this screen open until the photo lands."
                : `${anchors.length} photo${anchors.length === 1 ? "" : "s"} pinned in this story.`,
            style: { color: "rgba(255,255,255,0.45)", fontSize: "0.7em", textAlign: "center", margin: "0" }
        }),
        uiQuietButton(_cameraCoverageRunning ? "Coverage running\u2026" : "Coverage: wide, medium, close", () => {
            void (async () => {
                if (_cameraCoverageRunning || pending.length > 0) { api.v1.ui.toast("A snapshot is still developing.", { type: "info" }); return; }
                const c = await getAppCache();
                await runCameraCoverage(aspect, typeof c.camera_note === "string" ? c.camera_note : "");
            })();
        }, { padding: "6px", fontSize: "0.74em", margin: "8px 0 0" })
    ];

    // ── RECENT ─────────────────────────────────────────────────────────────
    const btn = (label: string, cb: () => void) => api.v1.ui.part.button({
        text: label,
        style: {
            flex: "1", padding: "7px 0", margin: "0",
            fontFamily: UI.font, fontSize: "0.74em", fontWeight: "500",
            background: UI.bgElevated2, color: UI.text,
            border: "none", borderRadius: UI.rSm
        },
        callback: cb
    });

    // The short id is the whole point of this row's header: it is printed on the
    // photo in the story too, so a picture in the editor can be matched to the
    // controls that drive it.
    let _selRefLine = "";
    try {
        const _selA = _cameraSelectedId ? anchors.find(x => x.id === _cameraSelectedId) : undefined;
        if (_selA) _selRefLine = await describeCameraShotReferences(_selA);
    } catch (e) { _selRefLine = ""; }
    const shotRow = (a: CameraAnchor, selected: boolean) => {
        const age   = Math.max(0, Math.round((Date.now() - a.createdAt) / 60000));
        const shape = a.aspect === 'V' ? "portrait" : a.aspect === 'H' ? "landscape" : "square";
        const state = a.status === "pending" ? "developing" : `${age}m ago`;
        const notes = (a.critiques || []).length;
        const where = a.mode === "pinned" ? "pinned" : a.mode === "cursor" ? "at cursor" : "latest";
        // Which model took it. Shots taken before the model was recorded say so
        // rather than showing nothing — an empty gap is indistinguishable from
        // the tag being broken, which is exactly how it read the first time.
        const modelTag = a.model === CAMERA_MODEL_API.v5 ? "V5 \u00b7 "
                       : a.model === CAMERA_MODEL_API.v45 ? "4.5 \u00b7 "
                       : "model not recorded \u00b7 ";
        return uiCard([
                api.v1.ui.part.text({
                    text: `#${cameraShortId(a.id)}  \u00b7  ${modelTag}${shape} \u00b7 ${where} \u00b7 ${state}${notes ? ` \u00b7 ${notes} note${notes === 1 ? "" : "s"}` : ""}`,
                    style: {
                        color: selected ? "rgba(160,200,255,0.9)" : "rgba(255,255,255,0.5)",
                        fontSize: "0.68em", margin: "0 0 6px", fontFamily: "monospace"
                    }
                }),
                ...(selected && _selRefLine ? [api.v1.ui.part.text({
                    text: _selRefLine,
                    style: { color: "rgba(255,255,255,0.72)", fontSize: "0.7em", lineHeight: "1.35", margin: "0 0 6px" }
                })] : []),
                api.v1.ui.part.row({
                    style: { gap: "5px", width: "100%", margin: "0 0 5px" },
                    content: [
                        btn("\u27f3 Retake",  () => { void retakeSnapshot(a.id, a.prompt); }),
                        btn("\u27f2 Reshoot", () => { void reshootSnapshot(a.id); })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { gap: "5px", width: "100%", margin: "0 0 5px" },
                    content: [
                        btn("\u2699 Adjust",  () => { void openCameraAdjustModal(a.id); }),
                        btn("\u270e Prompt",  () => { void openCameraPromptEditor(a.id); }),
                        btn("\u2709 Rewrite", () => { void openCameraNotesModal(a.id); })
                    ]
                }),
                // One-tap fixes, on the selected shot only so the other rows stay short.
                ...(selected && a.status !== "pending" ? [0, 4].map(start => api.v1.ui.part.row({
                    style: { gap: "5px", width: "100%", margin: "0 0 5px" },
                    content: CAMERA_QUICK_FIXES.slice(start, start + 4).map(f =>
                        btn(f.label, () => { void quickFixCameraShot(a.id, f.critique); }))
                })) : []),
                // Confirmed, and on its own row away from Retake. Every other
                // button here is reversible; this one throws away the photo and
                // its seed, so a mis-tap next to Retake would be unrecoverable.
                api.v1.ui.part.button({
                    text: _camConfirmDelete === a.id
                        ? "\u2715  Delete this photo? Tap again"
                        : "\u2715  Delete",
                    style: {
                        width: "100%", padding: "7px 0", margin: "0",
                        fontFamily: UI.font, fontSize: "0.74em", fontWeight: "500",
                        background: _camConfirmDelete === a.id ? "rgba(255,69,58,0.18)" : "transparent",
                        color: _camConfirmDelete === a.id ? UI.red : UI.textFaint,
                        border: _camConfirmDelete === a.id
                            ? "1px solid rgba(255,69,58,0.45)"
                            : `1px solid ${UI.hairlineSoft}`,
                        borderRadius: UI.rSm
                    },
                    callback: async () => {
                        if (_camConfirmDelete !== a.id) {
                            _camConfirmDelete = a.id;
                            await renderPhoneCamera();
                            return;
                        }
                        _camConfirmDelete = null;
                        await removeCameraPhoto(a.id);
                    }
                })
            ],
            selected
                ? { background: UI.accentSoft, border: "1px solid rgba(10,132,255,0.35)" }
                : {});
    };

    // A shot opened from the story gets its own section, because it is very
    // often NOT one of the three most recent — that is the whole reason for
    // reaching for it from the editor rather than scrolling this list.
    const selected = _cameraSelectedId ? anchors.find(a => a.id === _cameraSelectedId) : undefined;
    if (selected) {
        body.push(section("SELECTED SHOT"));
        body.push(shotRow(selected, true));
        body.push(uiQuietButton("Clear selection",
            () => { void (async () => { _cameraSelectedId = null; await renderPhoneCamera(); })(); },
            { padding: "6px", fontSize: "0.7em", margin: "0 0 2px" }));
    }

    const recent = anchors.slice()
        .filter(a => a.id !== _cameraSelectedId)
        .sort((x, y) => y.createdAt - x.createdAt)
        .slice(0, 3);
    if (recent.length > 0) {
        body.push(section("RECENT SHOTS"));
        body.push(hint("Retake re-rolls the same prompt. Reshoot rebuilds it from the same moment using the settings above. The # matches the tag on the photo in the story."));
        for (const a of recent) body.push(shotRow(a, false));
    }

    // ── ADVANCED ───────────────────────────────────────────────────────────
    // Set once and forgotten, so it lives past everything used every shot.
    body.push(section("ADVANCED"));
    // The slider must NOT re-render the camera screen. Rebuilding mid-drag
    // reset it under the pointer, so it landed on a stale step and its label
    // (from the saved value) disagreed with its own number. The readout below
    // is patched in place instead.
    body.push(api.v1.ui.part.sliderInput({
        label: "Reference priority",
        initialValue: refPriority,
        min: 0, max: 100, step: 10,
        style: { width: "100%", margin: "0 0 2px" },
        onChange: async (v: number) => {
            const n = Math.max(0, Math.min(100, Math.round(Number(v) / 10) * 10));
            const c = await getAppCache();
            c.camera_ref_priority = n;
            await saveAppCache(c);
            try {
                await api.v1.ui.updateParts([{ id: "camera-ref-priority-readout", text: cameraRefPriorityReadout(n) } as any]);
            } catch {}
        }
    }));
    body.push(api.v1.ui.part.text({
        id: "camera-ref-priority-readout",
        text: cameraRefPriorityReadout(refPriority),
        style: { fontFamily: UI.font, fontSize: "0.74em", fontWeight: "600", margin: "0 0 2px", opacity: "0.9" }
    }));
    body.push(hint("How far a stored reference photo outranks written physical description. Outfits, expressions and anything the story changed are never affected."));

    if (anchors.length > 0) {
        body.push(api.v1.ui.part.button({
            text: "Clear all photos from the story",
            style: {
                width: "100%", padding: "9px", margin: "2px 0 0",
                fontFamily: UI.font, fontSize: "0.76em", fontWeight: "500",
                background: "transparent", color: UI.red,
                border: "1px solid rgba(255,69,58,0.28)", borderRadius: UI.rMd
            },
            callback: async () => { await clearAllCameraWidgets(); await renderPhoneCamera(); }
        }));
    }

    // Before content is built from body — pushing afterwards would append to an
    // array nobody reads again, and the camera would be the one silent screen.
    body.push(...phoneCuePart());

    const bridgeParts = await buildCameraBridgeParts(anchors);

    const content: UIPart[] = [
        api.v1.ui.part.column({
            style: { height: "100%", display: "flex", flexDirection: "column" },
            content: [
                api.v1.ui.part.column({ style: { flexShrink: "0" }, content: statusBar }),
                api.v1.ui.part.column({
                    style: { flexGrow: "1", overflowY: "auto", padding: "4px 16px 16px" },
                    content: body
                }),
                api.v1.ui.part.column({ style: { height: "0px", overflow: "hidden" }, content: bridgeParts })
            ]
        })
    ];

    _currentScreen = "camera";
    // Opens the same way every other V8 screen does. When the window-lifecycle
    // tracking is ported across, this and the other screens switch together —
    // half-tracked windows are worse than untracked ones.
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: "📱 NAIPhone",
        defaultWidth: 380, defaultHeight: 600, resizable: true,
        content
    });
    currentWindowId = "chat-sim-main-window";
}


