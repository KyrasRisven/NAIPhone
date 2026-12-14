// ── Camera: looks, wardrobe & coverage ──────────────────────────────────────
// How freely the prompt writer words a shot. It ran at 0.7; lower is steadier.
const CAMERA_VARIETY: { label: string; temp: number }[] = [
    { label: "Steady", temp: 0.35 },
    { label: "Balanced", temp: 0.55 },
    { label: "Loose", temp: 0.8 }
];
async function getCameraVarietyIdx(): Promise<number> {
    const v = (await getAppCache() as any).camera_variety;
    return typeof v === "number" && v >= 0 && v < CAMERA_VARIETY.length ? v : 0;
}
async function getCameraPromptTemp(): Promise<number> {
    return CAMERA_VARIETY[await getCameraVarietyIdx()].temp;
}
// Keep seed: an edited or corrected shot keeps the old seed, so only what you
// changed changes. A plain retake with the same prompt still rolls a new one.
async function getCameraKeepSeed(): Promise<boolean> {
    return (await getAppCache() as any).camera_keep_seed === true;
}
// Preview: see and edit the prompt before the photo is taken.
async function getCameraPreview(): Promise<boolean> {
    return (await getAppCache() as any).camera_preview === true;
}

function openCameraPreviewModal(prompt: string): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
        let draft = prompt;
        let done = false;
        const finish = (v: string | null) => { if (!done) { done = true; resolve(v); } };
        void (async () => {
            const handle: any = await navModalOpen({
                title: "Check the prompt", size: "small",
                content: [
                    api.v1.ui.part.text({
                        text: "This is what will be sent. Edit anything, then take the photo.",
                        style: { fontSize: "0.78em", opacity: "0.7", margin: "0 0 6px" }
                    }),
                    api.v1.ui.part.multilineTextInput({
                        initialValue: draft,
                        onChange: (v: string) => { draft = v; },
                        style: { width: "100%", minHeight: "170px", resize: "none", fontFamily: "monospace", fontSize: "0.86em", margin: "0" }
                    }),
                    api.v1.ui.part.row({
                        style: { gap: "8px", margin: "10px 0 0", width: "100%" },
                        content: [
                            api.v1.ui.part.button({ text: "Cancel", style: { flex: "1", padding: "8px" },
                                callback: async () => { handle?.close(); finish(null); } }),
                            api.v1.ui.part.button({ text: "Take photo", style: { flex: "2", padding: "8px", fontWeight: "bold" },
                                callback: async () => { handle?.close(); finish(draft); } })
                        ]
                    })
                ]
            });
            try { handle?.closed?.then(() => finish(null)).catch(() => finish(null)); } catch {}
        })();
    });
}

async function openCameraCastModal(): Promise<void> {
    let handle: any = null;
    const open = async (): Promise<void> => {
        const cast = await getCameraCast();
        const roster = await getCameraRoster();
        const inCast = roster.filter(nm => cast[nm.toLowerCase()] !== undefined);
        const notIn = roster.filter(nm => cast[nm.toLowerCase()] === undefined).slice(0, 40);
        const field = (name: string, key: keyof CameraCastEntry, ph: string) => api.v1.ui.part.textInput({
            initialValue: (cast[name.toLowerCase()] && cast[name.toLowerCase()][key]) || "",
            placeholder: ph,
            onChange: (v: string) => { void saveCameraCastEntry(name, { [key]: v } as any); },
            style: { width: "100%", margin: "0 0 4px", padding: "6px 8px", fontSize: "0.82em" }
        });
        const content: UIPart[] = [
            api.v1.ui.part.text({
                text: "Lock how a character looks. Look replaces whatever the prompt writer would say about their face and body. Outfit replaces the clothes it picks (unless the shot has them undressed). Always tags are added to them; Never tags go in the negative. Saved as you type.",
                style: { fontSize: "0.76em", opacity: "0.72", margin: "0 0 10px", lineHeight: "1.45" }
            })
        ];
        const _everywhere = await getCastEverywhere();
        content.push(api.v1.ui.part.button({
            text: _everywhere ? "Applies to: every photo (texts, Lustron, Bloomr, story)  \u203a" : "Applies to: Camera shots only  \u203a",
            style: { width: "100%", margin: "0 0 8px", fontSize: "0.82em" },
            callback: async () => {
                const c = await getAppCache();
                (c as any).camera_cast_everywhere = !_everywhere;
                await saveAppCache(c);
                handle?.close(); await open();
            }
        }));
        for (const nm of inCast) {
            content.push(api.v1.ui.part.row({
                style: { alignItems: "center", gap: "6px", margin: "8px 0 4px" },
                content: [
                    api.v1.ui.part.text({ text: nm, style: { fontWeight: "bold", fontSize: "0.88em", flex: "1", margin: "0" } }),
                    api.v1.ui.part.button({ text: "Remove", style: { padding: "3px 8px", fontSize: "0.72em", margin: "0" },
                        callback: async () => { await removeCameraCastEntry(nm); handle?.close(); await open(); } })
                ]
            }));
            content.push(field(nm, "look", "Look, e.g. long black hair, green eyes, freckles, slim"));
            content.push(field(nm, "outfit", "Outfit, e.g. black tank top, black skirt (replaces clothing the writer picks)"));
            content.push(field(nm, "always", "Always, e.g. hair clip, mole under left eye"));
            content.push(field(nm, "never", "Never, e.g. glasses, short hair"));
        }
        if (notIn.length) {
            content.push(api.v1.ui.part.text({ text: inCast.length ? "Add someone else" : "Add a character", style: { fontSize: "0.78em", opacity: "0.7", margin: "12px 0 4px" } }));
            content.push(api.v1.ui.part.row({
                style: { gap: "4px", flexWrap: "wrap", margin: "0" },
                content: notIn.map(nm => api.v1.ui.part.button({
                    text: "+ " + nm, style: { padding: "4px 8px", fontSize: "0.76em", margin: "0" },
                    callback: async () => { await saveCameraCastEntry(nm, {}); handle?.close(); await open(); }
                }))
            }));
        }
        content.push(api.v1.ui.part.button({ text: "Done", style: { width: "100%", padding: "8px", margin: "12px 0 0", fontWeight: "bold" },
            callback: async () => { handle?.close(); if (_currentScreen === "camera") await renderPhoneCamera(); } }));
        handle = await navModalOpen({ title: "Cast", size: "medium", content });
    };
    await open();
}

// Outfit lock: free text, e.g. "Mia: red raincoat, jeans".
async function getCameraWardrobe(): Promise<string> {
    const v = (await getAppCache() as any).camera_wardrobe;
    return typeof v === "string" ? v.trim() : "";
}
async function persistCameraWardrobe(v: string): Promise<void> {
    const c = await getAppCache();
    (c as any).camera_wardrobe = String(v || "").slice(0, 400);
    await saveAppCache(c);
}

// Saved looks: a named snapshot of the camera's settings.
const CAMERA_LOOK_KEYS = ["camera_mood", "camera_model", "camera_expression", "camera_expression_custom",
    "camera_angle", "camera_shot", "camera_style", "camera_eyes", "camera_type", "camera_aspect",
    "camera_ref_priority", "camera_continuity"];
interface CameraLook { name: string; values: Record<string, any>; }

async function getCameraLooks(): Promise<CameraLook[]> {
    const v = (await getAppCache() as any).camera_looks;
    return Array.isArray(v) ? v.filter((x: any) => x && typeof x.name === "string" && x.values) : [];
}

async function openCameraLooksModal(): Promise<void> {
    const looks = await getCameraLooks();
    let nameDraft = "";
    let handle: any = null;
    const reopen = async () => { try { await handle?.close(); } catch {} await openCameraLooksModal(); };
    const content: any[] = [
        api.v1.ui.part.text({ text: "A look saves the current mood, style, camera, angle, shot, model, expression, eyes, shape and reference priority.", style: { fontSize: "0.78em", opacity: "0.7", margin: "0 0 6px" } }),
        api.v1.ui.part.textInput({
            initialValue: "", placeholder: "Name this look, e.g. Noir",
            style: { width: "100%", margin: "0 0 4px" },
            onChange: (v: string) => { nameDraft = v; }
        }),
        api.v1.ui.part.button({
            text: "Save current settings as a look", style: { width: "100%", margin: "0 0 10px" },
            callback: async () => {
                const name = nameDraft.trim().slice(0, 40);
                if (!name) { api.v1.ui.toast("Give the look a name first.", { type: "info" }); return; }
                const c = await getAppCache();
                const values: Record<string, any> = {};
                for (const k of CAMERA_LOOK_KEYS) if ((c as any)[k] !== undefined) values[k] = (c as any)[k];
                const list = (await getCameraLooks()).filter(l => l.name.toLowerCase() !== name.toLowerCase());
                list.push({ name, values });
                (c as any).camera_looks = list.slice(-30);
                await saveAppCache(c);
                api.v1.ui.toast(`Saved look: ${name}`, { type: "info" });
                await reopen();
            }
        })
    ];
    if (!looks.length) content.push(api.v1.ui.part.text({ text: "No saved looks yet.", style: { fontSize: "0.8em", opacity: "0.6" } }));
    for (const look of looks) {
        content.push(api.v1.ui.part.row({
            style: { gap: "6px", width: "100%", margin: "2px 0" },
            content: [
                api.v1.ui.part.button({
                    text: look.name, style: { flex: "1" },
                    callback: async () => {
                        const c = await getAppCache();
                        // Settings the look did not record go back to default, so a
                        // look always gives the same result.
                        for (const k of CAMERA_LOOK_KEYS) {
                            if (look.values[k] !== undefined) (c as any)[k] = look.values[k];
                            else delete (c as any)[k];
                        }
                        await saveAppCache(c);
                        try { await handle?.close(); } catch {}
                        api.v1.ui.toast(`Look applied: ${look.name}`, { type: "info" });
                        await renderPhoneCamera();
                    }
                }),
                api.v1.ui.part.button({
                    text: "\u2715", style: { width: "36px", minWidth: "36px", padding: "0" },
                    callback: async () => {
                        const c = await getAppCache();
                        (c as any).camera_looks = (await getCameraLooks()).filter(l => l.name !== look.name);
                        await saveAppCache(c);
                        await reopen();
                    }
                })
            ]
        }));
    }
    handle = await navModalOpen({ title: "Looks", size: "small", content });
}

// Coverage: the same moment at three distances, one after another.
var _cameraCoverageRunning = false;
async function runCameraCoverage(aspect: 'V' | 'S' | 'H', userNote: string): Promise<void> {
    if (_cameraCoverageRunning) return;
    _cameraCoverageRunning = true;
    const before = (await getAppCache() as any).camera_shot;
    const waitClear = async (): Promise<boolean> => {
        for (let i = 0; i < 100; i++) {
            if (!(await getCameraAnchors()).some(a => a.status === "pending")) return true;
            await new Promise<void>(r => api.v1.timers.setTimeout(() => r(), 1500));
        }
        return false;
    };
    try {
        const sizes: CameraShot[] = ["wide", "cowboy", "close"];
        for (let i = 0; i < sizes.length; i++) {
            if (!(await waitClear())) { api.v1.ui.toast("Coverage stopped: a photo never finished developing.", { type: "warning" }); break; }
            const c = await getAppCache();
            (c as any).camera_shot = sizes[i];
            await saveAppCache(c);
            api.v1.ui.toast(`Coverage ${i + 1} of ${sizes.length}`, { type: "info" });
            await captureStorySnapshot(aspect, userNote);
        }
        await waitClear();
    } finally {
        const c = await getAppCache();
        if (before === undefined) delete (c as any).camera_shot; else (c as any).camera_shot = before;
        await saveAppCache(c);
        _cameraCoverageRunning = false;
        try { if (_currentScreen === "camera") await renderPhoneCamera(); } catch {}
    }
}

async function cameraDirectionInstruction(): Promise<string> {
    const parts: string[] = [];
    const camType = await getCameraType();
    if (camType !== "auto") parts.push(`camera: ${CAMERA_TYPE_NOTE[camType]}`);
    const wardrobe = await getCameraWardrobe();
    if (wardrobe) parts.push(`wardrobe (locked; use exactly this clothing and ignore any other clothing in the passage): ${wardrobe}`);
    const angle = await getCameraAngle();
    if (angle === "pov") parts.push("angle: the focal character's own point of view (first person; at most their hands in frame)");
    else if (angle !== "auto") parts.push(`angle: ${CAMERA_ANGLE_TAGS[angle]}`);
    const shot = await getCameraShot();
    if (shot !== "auto") parts.push(`framing: ${CAMERA_SHOT_TAGS[shot]}` + (CAMERA_SHOT_NOTE[shot] ? ` (${CAMERA_SHOT_NOTE[shot]})` : ""));
    const mood = await getCameraMood();
    if (mood !== "auto") parts.push(`mood: ${CAMERA_MOOD_RULE[mood]}`);
    const expr = await getCameraExpression();
    if (expr) parts.push(`the focal character's expression: ${expr}`);
    const _cast = await getCameraCast();
    const _locked = Object.keys(_cast).filter(k => (_cast[k].look || "").trim());
    if (_locked.length) parts.push(`appearance is locked for ${_locked.join(", ")}: their constant look is supplied, so do not describe their hair, eyes, face or body anywhere in the prompt (write clothing, expression and activity as usual)`);
    if (!parts.length) return "";
    return "\n\nDIRECTION. The photographer has set these. Compose the whole shot to suit them; do not contradict them anywhere in the prompt:\n- " + parts.join("\n- ");
}

