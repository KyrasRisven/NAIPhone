// ── Images: chat photo adjustments ──────────────────────────────────────────
// Camera shots hang their adjustments off a CameraAnchor. A texted photo has no
// anchor, so these are keyed by image id instead and live in the same store.
async function getPhotoAdjustAll(): Promise<Record<string, CameraAdjust>> {
    const raw = await guardedStoryStorageGet("photo_adjustments");
    return (raw && typeof raw === "object") ? raw as Record<string, CameraAdjust> : {};
}

async function getPhotoAdjust(imageId: string): Promise<CameraAdjust | undefined> {
    return sanitizeCameraAdjust((await getPhotoAdjustAll())[imageId]);
}

async function setPhotoAdjust(imageId: string, adj: CameraAdjust | undefined): Promise<void> {
    const all = await getPhotoAdjustAll();
    if (!adj) delete all[imageId]; else all[imageId] = adj;
    await guardedStoryStorageSet("photo_adjustments", all);
}

// 9.1.11: the original prompt of a chat photo, with its ⦗⦘ and ⟬⟭ parts. req.prompt is
// the finished scene text: quality, style and place in it, and no characters.
function chatPhotoBasePrompt(req: any, msgText: string): string {
    const source = String(req?.sourcePrompt || "");
    if (source) return source;
    const flexy = String(req?.flexyPrompt || "");
    if (flexy.includes("\u2997")) return flexy;
    // Before 9.1.11, Adjust Photo saved a prompt with no parts. The message still has it.
    return extractFullPromptBlock(msgText)?.full || flexy || String(req?.prompt || "");
}

// Re-runs a chat photo. basePrompt is always the ORIGINAL, so removing a tag
// actually removes it instead of leaving its text baked in forever.
async function regenerateChatPhoto(
    imageId: string,
    basePrompt: string,
    adjust: CameraAdjust | undefined,
    senderContact: ChatContact | null,
    contactId: string
): Promise<void> {
    const reqs = await getImageRequests() || {};
    const aspect = getImageRequestDimensions(reqs[imageId] || {}, lastUsedAspect).aspect;
    const next = await refineImagePrompt(applyCameraAdjustToPrompt(basePrompt, adjust));
    await setPhotoAdjust(imageId, adjust);   // first: upsertImgRequest reads the negatives and the strength
    await upsertImgRequest(imageId, next, aspect, true, false, senderContact, { chatContactId: contactId, sourcePrompt: basePrompt });
    api.v1.ui.toast("Regenerating photo\u2026", { type: "info" });
    if (_currentScreen === contactId) await renderChatWindow(contactId, false);
}

// The Adjust panel for a texted photo. Same controls as the Camera's, pointed at
// an image request instead of a CameraAnchor — add weighted tags, push tags into
// the negative, and weaken the reference photo when it refuses to budge.
async function openSharedPhotoAdjustModal(opts: {
    basePrompt: string;
    initialAdjust: CameraAdjust | undefined;
    hasRef: boolean;
    tagPlaceholder: string;
    negPlaceholder: string;
    showSectionHints?: boolean;
    readoutId: string;
    applyLabel: string;
    onApply: (adjust: CameraAdjust) => Promise<void>;
}): Promise<void> {
    const adjust: CameraAdjust = sanitizeCameraAdjust(opts.initialAdjust) || emptyCameraAdjust();
    const charNames = cameraPromptCharNames(opts.basePrompt);
    const targets = ["", ...charNames];
    let targetIdx = charNames.length > 0 ? 1 : 0;
    let tagDraft = "";
    let weight = 1;
    let negDraft = "";
    let handle: any = null;
    const small = {
        padding: "6px 8px", fontSize: "0.82em", margin: "0",
        background: "rgba(255,255,255,0.06)", color: "white",
        border: "1px solid rgba(255,255,255,0.14)", borderRadius: "6px"
    };

    const open = async (): Promise<void> => {
        const targetName = targets[targetIdx] || "Scene";
        const content: UIPart[] = [
            api.v1.ui.part.text({
                text: "Tags added here sit outside the traits block, so reference priority never weakens them.",
                style: { fontSize: "0.75em", opacity: "0.6", margin: "0 0 10px", lineHeight: "1.4" }
            }),
            api.v1.ui.part.row({
                style: { gap: "6px", width: "100%", margin: "0 0 6px" },
                content: [
                    api.v1.ui.part.button({
                        text: `\u25b8 ${targetName}`,
                        style: { ...small, flex: "1" },
                        callback: async () => { targetIdx = (targetIdx + 1) % targets.length; handle?.close(); await open(); }
                    }),
                    api.v1.ui.part.button({
                        text: `\u00d7${weight.toFixed(2)}`,
                        style: { ...small, width: "72px" },
                        callback: async () => {
                            weight = weight >= 1.5 ? 0.6 : Math.round((weight + 0.1) * 100) / 100;
                            handle?.close(); await open();
                        }
                    })
                ]
            }),
            api.v1.ui.part.textInput({
                initialValue: tagDraft,
                placeholder: opts.tagPlaceholder,
                style: { width: "100%", padding: "6px 8px", marginTop: "0", marginBottom: "6px" },
                onChange: (v: string) => { tagDraft = v; }
            }),
            api.v1.ui.part.button({
                text: "+ Add tag",
                style: { ...small, width: "100%", margin: "0 0 10px" },
                callback: async () => {
                    const t = tagDraft.trim();
                    if (!t) { api.v1.ui.toast("Type a tag first.", { type: "error" }); return; }
                    for (const piece of t.split(",").map(x => x.trim()).filter(Boolean)) {
                        adjust.addTags.push({ target: targets[targetIdx] || "", tag: piece, weight });
                    }
                    tagDraft = "";
                    handle?.close(); await open();
                }
            })
        ];

        if (adjust.addTags.length > 0) {
            if (opts.showSectionHints) {
                content.push(api.v1.ui.part.text({ text: "ADDED", style: { fontSize: "0.65em", opacity: "0.5", margin: "0 0 4px", letterSpacing: "0.06em" } }));
            }
            adjust.addTags.forEach((t, i) => {
                content.push(api.v1.ui.part.row({
                    style: { gap: "6px", width: "100%", margin: "0 0 4px", alignItems: "center" },
                    content: [
                        api.v1.ui.part.text({ text: `${t.target || "Scene"}: ${formatWeightedTag(t)}`, style: { flex: "1", fontSize: "0.78em", opacity: "0.85" } }),
                        api.v1.ui.part.button({ text: "\u2715", style: { ...small, width: "30px" }, callback: async () => { adjust.addTags.splice(i, 1); handle?.close(); await open(); } })
                    ]
                }));
            });
            content.push(api.v1.ui.part.text({ text: "", style: { margin: "0 0 8px", height: "0px" } }));
        }

        if (opts.showSectionHints) {
            content.push(api.v1.ui.part.text({
                text: "Push out what you are replacing \u2014 adding \u201cred hair\u201d without removing \u201cbrown hair\u201d asks for both.",
                style: { fontSize: "0.72em", opacity: "0.55", margin: "0 0 6px", lineHeight: "1.4" }
            }));
        }
        content.push(api.v1.ui.part.textInput({
            initialValue: negDraft,
            placeholder: opts.negPlaceholder,
            style: { width: "100%", padding: "6px 8px", marginTop: "0", marginBottom: "6px" },
            onChange: (v: string) => { negDraft = v; }
        }));
        content.push(api.v1.ui.part.button({
            text: "\u2212 Add negative",
            style: { ...small, width: "100%", margin: "0 0 8px" },
            callback: async () => {
                const t = negDraft.trim();
                if (!t) { api.v1.ui.toast("Type a tag first.", { type: "error" }); return; }
                for (const piece of t.split(",").map(x => x.trim()).filter(Boolean)) adjust.negTags.push(piece);
                negDraft = "";
                handle?.close(); await open();
            }
        }));
        if (adjust.negTags.length > 0) {
            content.push(api.v1.ui.part.row({
                style: { gap: "6px", width: "100%", margin: "0 0 10px", alignItems: "center" },
                content: [
                    api.v1.ui.part.text({ text: adjust.negTags.join(", "), style: { flex: "1", fontSize: "0.78em", opacity: "0.75" } }),
                    api.v1.ui.part.button({ text: "\u2715", style: { ...small, width: "30px" }, callback: async () => { adjust.negTags = []; handle?.close(); await open(); } })
                ]
            }));
        }

        if (opts.hasRef) {
            const fmtRef = (v: number | undefined) => v === undefined ? "stored default" : `${v.toFixed(2)}${v > 1 ? " (4.5 uses 1)" : ""}`;
            content.push(api.v1.ui.part.sliderInput({
                label: "Reference strength",
                initialValue: adjust.refStrength === undefined ? 1 : adjust.refStrength,
                min: 0, max: 5, step: 0.05,
                style: { width: "100%", margin: "0 0 2px" },
                onChange: (v: number) => {
                    adjust.refStrength = Math.max(0, Math.min(5, v));
                    void api.v1.ui.updateParts([{ id: opts.readoutId, text: fmtRef(adjust.refStrength) } as any]);
                }
            }));
            content.push(api.v1.ui.part.text({ id: opts.readoutId, text: fmtRef(adjust.refStrength), style: { fontSize: "0.75em", opacity: "0.75", margin: "0 0 2px" } }));
            content.push(api.v1.ui.part.text({
                text: "Last resort. Lowering this lets your tags beat the photo, but weakens the likeness with them.",
                style: { fontSize: "0.7em", opacity: "0.5", margin: "0 0 10px", lineHeight: "1.4" }
            }));
        }

        content.push(api.v1.ui.part.row({
            style: { gap: "8px", width: "100%", margin: "4px 0 0" },
            content: [
                api.v1.ui.part.button({ text: "Cancel", style: { flex: "1", padding: "8px" }, callback: async () => { handle?.close(); } }),
                api.v1.ui.part.button({
                    text: opts.applyLabel,
                    style: { flex: "1", padding: "8px", fontWeight: "bold" },
                    callback: async () => { handle?.close(); await opts.onApply(adjust); }
                })
            ]
        }));

        handle = await navModalOpen({ title: "Adjust Photo", size: "small", content });
    };
    await open();
}

async function openChatPhotoAdjustModal(imageId: string, contactId: string, msgText: string, senderId: string): Promise<void> {
    const reqs = await getImageRequests() || {};
    const req = reqs[imageId];
    if (!req || !req.prompt) { api.v1.ui.toast("No photo prompt on this message.", { type: "error" }); return; }
    const state = await getChatState();
    const senderContact = state.contacts.find(c => c.lorebookId === senderId) || null;
    const basePrompt = chatPhotoBasePrompt(req, msgText);
    await openSharedPhotoAdjustModal({
        basePrompt,
        initialAdjust: await getPhotoAdjust(imageId),
        hasRef: !!(req.preciseReference && req.preciseReference.images && req.preciseReference.images.length),
        tagPlaceholder: "wet hair, hotel bathrobe, tired",
        negPlaceholder: "Push out what you're replacing, e.g. brown hair",
        readoutId: "cam-adjust-ref-readout",
        applyLabel: "Apply & Regenerate",
        onApply: async (adjust) => { await regenerateChatPhoto(imageId, basePrompt, adjust, senderContact, contactId); }
    });
}

// Reshoot for a texted photo: rewrite the prompt against the story as it stands
// now, then re-run. The Camera's Reshoot replays a stored moment; this one has
// no stored moment, so "now" is the moment.
async function reshootChatPhoto(imageId: string, contactId: string, msgText: string, senderId: string): Promise<void> {
    const reqs = await getImageRequests() || {};
    const req = reqs[imageId];
    if (!req || !req.prompt) { api.v1.ui.toast("No photo prompt on this message.", { type: "error" }); return; }

    const state = await getChatState();
    const senderContact = state.contacts.find(c => c.lorebookId === senderId) || null;
    const senderName = senderContact ? (senderContact.displayName || "they") : "they";

    api.v1.ui.toast("Reshooting against the story\u2026", { type: "info" });
    const rewritten = await rewriteChatPhotoPrompt(chatPhotoBasePrompt(req, msgText), senderName, stripImagePromptsForNoImages(msgText || ""));
    await regenerateChatPhoto(imageId, rewritten, await getPhotoAdjust(imageId), senderContact, contactId);
}

