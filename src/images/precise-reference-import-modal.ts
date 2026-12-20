// ── Images: Precise Reference import & modal ────────────────────────────────
function parseImageReferencesImportPayload(raw: any): Record<string, ImageReferenceEntry> {
    const parsed = _tryParseObjectLikeStorageValue(raw) as { references?: Record<string, ImageReferenceEntry> } | null;
    const refs = parsed?.references;
    if (!refs || typeof refs !== "object" || Array.isArray(refs)) return {};
    const out: Record<string, ImageReferenceEntry> = {};
    for (const [id, entry] of Object.entries(refs)) {
        const normalized = sanitizeReferenceImport(entry);
        if (normalized) out[id] = normalized;
    }
    return out;
}

async function exportImageReferencesSubset(ids: string[]): Promise<Record<string, ImageReferenceEntry>> {
    const store = await getImageReferencesStore();
    const out: Record<string, ImageReferenceEntry> = {};
    for (const id of ids) {
        if (!id || id === PROTAGONIST_ID || id === SYSTEM_ID) continue;
        const entry = store[id];
        if (referenceEntryHasPhoto(entry)) out[id] = normalizeReferenceForExport(entry!);
    }
    return out;
}

function collectImageReferenceIdsForChatExport(contact: ChatContact): string[] {
    const ids = new Set<string>();
    if (contact.isGroup) {
        for (const mid of (contact.memberIds || [])) {
            if (mid && mid !== PROTAGONIST_ID && mid !== SYSTEM_ID) ids.add(mid);
        }
    } else if (contact.lorebookId && contact.lorebookId !== PROTAGONIST_ID && contact.lorebookId !== SYSTEM_ID) {
        ids.add(contact.lorebookId);
    }
    return [...ids];
}

async function mergeImageReferencesFromBackup(incoming: Record<string, ImageReferenceEntry>): Promise<void> {
    if (!incoming || typeof incoming !== "object") return;
    const all = await getImageReferencesStore();
    let dirty = false;
    for (const [id, entry] of Object.entries(incoming)) {
        const normalized = sanitizeReferenceImport(entry) || (referenceEntryHasPhoto(entry as ImageReferenceEntry) ? normalizeReferenceForExport(entry as ImageReferenceEntry) : null);
        if (!normalized) continue;
        all[id] = normalized;
        dirty = true;
    }
    if (dirty) {
        await saveImageReferencesStore(all);
        invalidateImageRefsBridgeBulkSync();
    }
}

async function applyImportedImageReferences(
    incoming: Record<string, ImageReferenceEntry>,
    refReplace: Record<string, boolean>
): Promise<void> {
    const all = await getImageReferencesStore();
    let dirty = false;
    for (const [id, entry] of Object.entries(incoming)) {
        const normalized = sanitizeReferenceImport(entry);
        if (!normalized) continue;
        if (refReplace[id] === false) continue;
        all[id] = normalized;
        dirty = true;
    }
    if (dirty) {
        await saveImageReferencesStore(all);
        invalidateImageRefsBridgeBulkSync();
    }
}

// V5's reference strength runs 0..5 (4.5's stops at 1). Unset follows the
// 4.5 strength, so existing characters behave the same until changed.
function clampRefStrengthV5(v: unknown, fallback: number): number {
    const n = typeof v === "number" && isFinite(v) ? v : fallback;
    return Math.max(0, Math.min(5, Math.round(n * 100) / 100));
}
function refStrengthV5Of(entry: ImageReferenceEntry | null | undefined): number {
    const e = entry || {};
    return clampRefStrengthV5(e.strengthV5, clampRefFloat(e.strength, 1));
}

function clampRefFloat(v: unknown, fallback: number): number {
    const n = typeof v === "number" && isFinite(v) ? v : fallback;
    return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

function stripDataUrlToRawBase64(dataUrl: string): string {
    const m = String(dataUrl || "").match(/^data:image\/[a-z0-9+.-]+;base64,(.+)$/i);
    return m ? m[1] : String(dataUrl || "").trim();
}

function referenceCaptionToken(character: boolean, style: boolean): string | null {
    if (character && style) return "character&style";
    if (character) return "character";
    if (style) return "style";
    return null;
}

// 9.1.5: an outfit photo stands on its own. It needs its own checkbox and a photo,
// not a character photo.
function referenceEntryHasOutfit(ref: ImageReferenceEntry | null | undefined): boolean {
    return !!(ref && typeof ref.outfitImage === "string" && ref.outfitImage.trim());
}

function referenceEntryOutfitApplies(ref: ImageReferenceEntry | null | undefined): boolean {
    return !!(ref && ref.outfitEnabled === true && referenceEntryHasOutfit(ref) && stripDataUrlToRawBase64(ref.outfitImage!));
}

function outfitReferenceCacheSig(lorebookId: string, entry: ImageReferenceEntry): string {
    const img = entry.outfitImage || "";
    const sig = `${lorebookId}#outfit|${img.length}|${entry.outfitEnabled}|${entry.outfitStrength}|${img.slice(0, 80)}|${img.slice(-80)}`;
    let h = 0;
    for (let i = 0; i < sig.length; i++) h = ((h << 5) - h + sig.charCodeAt(i)) | 0;
    return (h >>> 0).toString(16);
}

function referenceEntryAppliesToGeneration(ref: ImageReferenceEntry | null | undefined): boolean {
    if (!ref || ref.enabled === false || !referenceEntryHasImage(ref)) return false;
    return !!referenceCaptionToken(ref.character !== false, ref.style !== false);
}

function preciseReferenceCacheSig(lorebookId: string, entry: ImageReferenceEntry): string {
    const img = entry.image || "";
    const sig = `${lorebookId}|${img.length}|${entry.enabled}|${entry.character}|${entry.style}|${entry.strength}|${entry.fidelity}|${entry.styleOverride}|${img.slice(0, 80)}|${img.slice(-80)}`;
    let h = 0;
    for (let i = 0; i < sig.length; i++) h = ((h << 5) - h + sig.charCodeAt(i)) | 0;
    return (h >>> 0).toString(16);
}

function collectPreciseReferenceContactIds(
    promptForParse: string,
    allContacts: ChatContact[],
    loreKeysById: Map<string, string[]>,
    senderContact?: ChatContact | null,
    nameAliases?: Record<string, string>
): string[] {
    if (!promptForParse.includes("\u2997") && !promptForParse.includes("\u27ec")) return [];
    const ordered: string[] = [];
    const seen = new Set<string>();
    const pushId = (namePart: string, fallback?: ChatContact | null) => {
        const c = findContactByAngleName(namePart, allContacts, loreKeysById, fallback, nameAliases);
        if (!c?.lorebookId || seen.has(c.lorebookId)) return;
        seen.add(c.lorebookId);
        ordered.push(c.lorebookId);
    };
    const sceneMatch = promptForParse.match(/\u2997([\s\S]*?)\u2998/);
    if (sceneMatch) {
        const baseNameMatch = sceneMatch[1].match(/\u27e8([^\u27e9]*)\u27e9/);
        if (baseNameMatch) pushId(baseNameMatch[1].trim(), senderContact || null);
    }
    const charRegex = /\u27ec([\s\S]*?)\u27ed/g;
    let cm: RegExpExecArray | null;
    while ((cm = charRegex.exec(promptForParse)) !== null) {
        const block = cm[1];
        const nameMatch = block.match(/\u27e8([^\u27e9]*)\u27e9/);
        pushId(nameMatch ? nameMatch[1].trim() : "", senderContact || null);
    }
    return ordered;
}

function buildPreciseReferencePayload(
    contactIds: string[],
    refs: Record<string, ImageReferenceEntry>
): PreciseReferencePayload | undefined {
    const descriptions: PreciseReferencePayload["descriptions"] = [];
    const images: string[] = [];
    const extracted: number[] = [];
    const secondaryStrength: number[] = [];
    const strength: number[] = [];
    const strengthV5: number[] = [];
    const lorebookIds: string[] = [];
    const cacheSig: string[] = [];

    for (const id of contactIds) {
        const r = refs[id];
        if (!referenceEntryAppliesToGeneration(r)) {
            // 9.1.5: no usable character photo, but an outfit photo goes on its own
            // as a costume-only reference (V5; the bridge leaves it out on 4.5).
            if (r && referenceEntryOutfitApplies(r)) {
                const outfitStrength = clampRefStrengthV5(r.outfitStrength, 1);
                descriptions.push({ caption: { base_caption: "costume", char_captions: [] }, legacy_uc: false });
                images.push(id);
                lorebookIds.push(id);
                cacheSig.push(outfitReferenceCacheSig(id, r));
                extracted.push(1);
                secondaryStrength.push(0);
                strength.push(Math.min(1, outfitStrength));
                strengthV5.push(outfitStrength);
            }
            continue;
        }
        const character = r!.character !== false;
        const style = r!.style !== false;
        const base_caption = referenceCaptionToken(character, style);
        if (!base_caption) continue;
        const rawB64 = stripDataUrlToRawBase64(r!.image!);
        if (!rawB64) continue;
        descriptions.push({ caption: { base_caption, char_captions: [] }, legacy_uc: false });
        images.push(id);
        lorebookIds.push(id);
        cacheSig.push(preciseReferenceCacheSig(id, r!));
        extracted.push(1);
        // NAI API: director_reference_secondary_strength_values = 1 - fidelity
        secondaryStrength.push(clampRefFloat(1 - clampRefFloat(r!.fidelity, 1), 1));
        strength.push(clampRefFloat(r!.strength, 1));
        strengthV5.push(refStrengthV5Of(r));
    }
    if (images.length === 0) return undefined;
    return { descriptions, images, extracted, secondaryStrength, strength, strengthV5, lorebookIds, cacheSig };
}

// 9.1.4: carries the image model, noReferences and generation settings with the request so Bloomr/Lustron overlay images use the chosen model (V5).
// Shared by Bloomr, Lustron, Discard and the gallery queue. Making it async so
// it can resolve the model is what got those apps onto V5 at all — they were
// building their meta without one, so the bridge fell back to 4.5 whatever the
// Image Model setting said. Reported by a user, and confirmed: only four of the
// image paths were ever wired.
async function imageRequestMetaExtras(req: Record<string, any> | null | undefined): Promise<Record<string, any>> {
    const r = req || {};
    const out: Record<string, any> = { ...metaFlexyFromReq(r) };
    const pr = r.preciseReference;
    const hasPr = !!(pr && typeof pr === "object" && Array.isArray(pr.images) && pr.images.length > 0);

    const resolved = await resolveImageModel(hasPr ? pr : null);
    out.model = imageRequestModel(r, resolved.model);
    if (resolved.preciseReference) out.preciseReference = resolved.preciseReference;
    // Says the omission was deliberate, so the bridge does not rebuild the
    // references from its own cache — the leak fixed in bridge 8.4.0.
    out.noReferences = !resolved.preciseReference;
    return out;
}

function referenceEntryHasImage(ref: ImageReferenceEntry | null | undefined): boolean {
    return !!(ref && typeof ref.image === "string" && ref.image.trim());
}

// 9.1.11: an outfit photo without a character photo is an entry too.
function referenceEntryHasPhoto(ref: ImageReferenceEntry | null | undefined): boolean {
    return referenceEntryHasImage(ref) || referenceEntryHasOutfit(ref);
}

function normalizeReferenceForExport(ref: ImageReferenceEntry): ImageReferenceEntry {
    return {
        enabled: ref.enabled !== false,
        character: ref.character !== false,
        style: ref.style !== false,
        strength: clampRefFloat(ref.strength, 1),
        fidelity: clampRefFloat(ref.fidelity, 1),
        styleOverride: ref.styleOverride === true,
        image: ref.image || "",
        // 9.1.11: the V5 strength and the outfit photo were lost in exports and backups.
        ...(typeof ref.strengthV5 === "number" ? { strengthV5: clampRefStrengthV5(ref.strengthV5, 1) } : {}),
        ...(referenceEntryHasOutfit(ref) ? {
            outfitImage: ref.outfitImage,
            outfitEnabled: ref.outfitEnabled === true,
            ...(typeof ref.outfitStrength === "number" ? { outfitStrength: clampRefStrengthV5(ref.outfitStrength, 1) } : {})
        } : {})
    };
}

function sanitizeReferenceImport(raw: any): ImageReferenceEntry | null {
    if (!raw || typeof raw !== "object") return null;
    const image = typeof raw.image === "string" ? raw.image.trim() : "";
    const outfitImage = typeof raw.outfitImage === "string" ? raw.outfitImage.trim() : "";
    if (!image && !outfitImage) return null;
    return normalizeReferenceForExport({
        enabled: raw.enabled,
        character: raw.character,
        style: raw.style,
        strength: raw.strength,
        fidelity: raw.fidelity,
        styleOverride: raw.styleOverride,
        strengthV5: raw.strengthV5,
        outfitImage,
        outfitEnabled: raw.outfitEnabled,
        outfitStrength: raw.outfitStrength,
        image
    });
}

function referencesMismatch(fileRef: any, localRef: ImageReferenceEntry | undefined): boolean {
    const imported = sanitizeReferenceImport(fileRef);
    if (!imported) return false;
    if (!referenceEntryHasPhoto(localRef)) return false;
    const a = JSON.stringify(normalizeReferenceForCompare(imported));
    const b = JSON.stringify(normalizeReferenceForCompare(localRef!));
    return a !== b;
}

function normalizeReferenceForCompare(ref: ImageReferenceEntry): ImageReferenceEntry {
    return normalizeReferenceForExport(ref);
}


function attachReferenceToExportContact(serialized: Record<string, any>, ref?: ImageReferenceEntry): Record<string, any> {
    if (!ref || !referenceEntryHasPhoto(ref)) return serialized;
    return { ...serialized, reference: { ...ref } };
}

function contactWithoutReference(fc: any): any {
    if (!fc || typeof fc !== "object") return fc;
    const { reference: _ref, ...rest } = fc;
    return rest;
}

async function restoreImageReferencesFromContacts(contacts: any[]): Promise<void> {
    if (!Array.isArray(contacts) || contacts.length === 0) return;
    const all = await getImageReferencesStore();
    let dirty = false;
    for (const c of contacts) {
        const lorebookId = String(c?.lorebookId || "").trim();
        if (!lorebookId || lorebookId === SYSTEM_ID) continue;
        const imported = sanitizeReferenceImport(c?.reference);
        if (!imported) continue;
        all[lorebookId] = imported;
        dirty = true;
    }
    if (dirty) {
        await saveImageReferencesStore(all);
        invalidateImageRefsBridgeBulkSync();
    }
}

async function applyImportedContactReferences(
    fileCharacters: any[],
    refReplace: Record<string, boolean>
): Promise<void> {
    const all = await getImageReferencesStore();
    let dirty = false;
    for (const fc of fileCharacters) {
        const lorebookId = String(fc?.lorebookId || "").trim();
        if (!lorebookId) continue;
        const imported = sanitizeReferenceImport(fc?.reference);
        if (!imported) continue;
        if (refReplace[lorebookId] === false) continue;
        all[lorebookId] = imported;
        dirty = true;
    }
    if (dirty) {
        await saveImageReferencesStore(all);
        invalidateImageRefsBridgeBulkSync();
    }
}

// Pick, validate, return data URL for storyStorage (any image/* — Bridge prepares for NovelAI at generation time).
async function uploadPreciseReferenceImage(): Promise<string | null> {
    const fileData = await api.v1.file.prompt({ accept: "image/*", readAs: "dataURL" }) as string | null;
    if (!fileData) return null;
    if (!/^data:image\/[a-z0-9+.-]+;base64,/i.test(fileData)) {
        api.v1.ui.toast("Invalid image file.", { type: "error" });
        return null;
    }
    if (fileData.length * 0.75 > 300 * 1024) {
        api.v1.ui.toast("Image too large. Maximum size is 300 KB.", { type: "error" });
        return null;
    }
    return fileData;
}

function preciseReferenceButtonBorder(ref: ImageReferenceEntry | undefined): string | undefined {
    // 9.1.5: an outfit photo alone counts; its border follows the outfit checkbox.
    if (ref && !referenceEntryHasImage(ref) && referenceEntryHasOutfit(ref)) {
        return ref.outfitEnabled === true ? "1px solid #22c55e" : "1px solid #ef4444";
    }
    if (!ref || !referenceEntryHasImage(ref)) return undefined;
    return ref.enabled !== false ? "1px solid #22c55e" : "1px solid #ef4444";
}

async function openPreciseReferenceModal(characterId: string, parentReopen?: () => Promise<void>): Promise<void> {
    const refs = await getImageReferencesStore();
    const existing = refs[characterId];
    let entry: ImageReferenceEntry = {
        enabled: existing?.enabled !== false,
        character: existing?.character !== false,
        style: existing?.style !== false,
        strength: clampRefFloat(existing?.strength, 1),
        ...(typeof existing?.strengthV5 === "number" ? { strengthV5: clampRefStrengthV5(existing.strengthV5, 1) } : {}),
        fidelity: clampRefFloat(existing?.fidelity, 1),
        styleOverride: existing?.styleOverride === true,
        image: typeof existing?.image === "string" ? existing.image : "",
        outfitImage: typeof existing?.outfitImage === "string" ? existing.outfitImage : "",
        outfitEnabled: existing?.outfitEnabled === true,
        outfitStrength: clampRefStrengthV5(existing?.outfitStrength, 1)
    };

    const persist = async (syncImage = true) => {
        const all = await getImageReferencesStore();
        // 9.1.5: the entry only goes when it has neither photo.
        if (!entry.image && !entry.outfitImage) {
            delete all[characterId];
            pushImageReferenceBridgeDelete(characterId);
        } else {
            all[characterId] = { ...entry };
            if (syncImage) pushImageReferenceBridgeUpsert(characterId, all[characterId]);
            else pushImageReferenceBridgeMetaPatch(characterId, all[characterId]);
        }
        await saveImageReferencesStore(all);
    };

    let modalHandle: any = null;
    const reopen = async () => {
        if (modalHandle) modalHandle.close();
        if (parentReopen) await parentReopen();
        await openPreciseReferenceModal(characterId, parentReopen);
    };

    const imagePreviewSrc = entry.image || makeAvatarSvg("?", 140, "#4b5563");
    const sliderColStyle = { flexGrow: "1", minWidth: "0", gap: "6px", margin: "0", padding: "0" };

    modalHandle = await navModalOpen({
        title: "Precise Reference",
        size: "small",
        content: [
            api.v1.ui.part.column({
                style: { gap: "6px", margin: "0", padding: "0" },
                content: [
                    api.v1.ui.part.row({
                        style: { alignItems: "center", gap: "6px", margin: "0", width: "100%" },
                        content: [
                            api.v1.ui.part.button({
                                iconId: "delete", text: "",
                                style: {
                                    background: "#7f1d1d", border: "1px solid #991b1b", color: "#fff",
                                    width: "32px", minWidth: "32px", height: "28px", padding: "0", margin: "0",
                                    display: "flex", alignItems: "center", justifyContent: "center"
                                },
                                callback: async () => {
                                    entry.image = "";
                                    const all = await getImageReferencesStore();
                                    if (entry.outfitImage) {
                                        // 9.1.5: removing the character photo keeps the outfit photo.
                                        all[characterId] = { ...entry };
                                        pushImageReferenceBridgeUpsert(characterId, all[characterId]);
                                    } else {
                                        delete all[characterId];
                                        pushImageReferenceBridgeDelete(characterId);
                                    }
                                    await saveImageReferencesStore(all);
                                    if (modalHandle) modalHandle.close();
                                    if (parentReopen) await parentReopen();
                                }
                            }),
                            api.v1.ui.part.checkboxInput({
                                label: "Enabled",
                                initialValue: entry.enabled !== false,
                                style: { background: "transparent", border: "none", flexGrow: "1", margin: "0" },
                                onChange: async (val) => {
                                    entry.enabled = val;
                                    await persist();
                                    await reopen();
                                }
                            }),
                            api.v1.ui.part.checkboxInput({
                                label: "Character",
                                initialValue: entry.character !== false,
                                style: { background: "transparent", border: "none", flexGrow: "1", margin: "0" },
                                onChange: async (val) => { entry.character = val; await persist(); await reopen(); }
                            }),
                            api.v1.ui.part.checkboxInput({
                                label: "Style",
                                initialValue: entry.style !== false,
                                style: { background: "transparent", border: "none", flexGrow: "1", margin: "0" },
                                onChange: async (val) => { entry.style = val; await persist(); await reopen(); }
                            })
                        ]
                    }),
                    api.v1.ui.part.row({
                        style: { alignItems: "stretch", gap: "8px", margin: "0", width: "100%" },
                        content: [
                            api.v1.ui.part.box({
                                style: {
                                    position: "relative", width: "140px", height: "140px", minWidth: "140px",
                                    flexShrink: "0", margin: "0", padding: "0", gap: "0", border: "none",
                                    overflow: "hidden", background: "#111827", borderRadius: "4px"
                                },
                                content: [
                                    api.v1.ui.part.image({
                                        src: imagePreviewSrc,
                                        style: {
                                            width: "140px", height: "140px", objectFit: "contain",
                                            margin: "0", padding: "0", borderRadius: "4px", display: "block",
                                            background: "#111827", imageRendering: "auto"
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        text: "",
                                        style: {
                                            position: "absolute", top: "0", left: "0", width: "140px", height: "140px",
                                            margin: "0", padding: "0", border: "none", background: "transparent", opacity: "0.01"
                                        },
                                        callback: async () => {
                                            const uploaded = await uploadPreciseReferenceImage();
                                            if (!uploaded) return;
                                            entry.image = uploaded;
                                            await persist();
                                            await reopen();
                                        }
                                    })
                                ]
                            }),
                            api.v1.ui.part.column({
                                style: sliderColStyle,
                                content: [
                                    api.v1.ui.part.sliderInput({
                                        label: "Strength on V5 (up to 5)",
                                        initialValue: refStrengthV5Of(entry),
                                        min: 0, max: 5, step: 0.1,
                                        style: { margin: "0" },
                                        onChange: async (v) => { entry.strengthV5 = clampRefStrengthV5(v, 1); await persist(false); await flushImageRefsBridgeSyncNow(); }
                                    }),
                                    api.v1.ui.part.sliderInput({
                                        label: "Strength on 4.5",
                                        initialValue: entry.strength ?? 1,
                                        min: 0, max: 1, step: 0.05,
                                        style: { margin: "0" },
                                        onChange: async (v) => { entry.strength = clampRefFloat(v, 1); await persist(false); await flushImageRefsBridgeSyncNow(); }
                                    }),
                                    api.v1.ui.part.sliderInput({
                                        label: "Fidelity (4.5 only)",
                                        initialValue: entry.fidelity ?? 1,
                                        min: 0, max: 1, step: 0.05,
                                        style: { margin: "0" },
                                        onChange: async (v) => { entry.fidelity = clampRefFloat(v, 1); await persist(false); await flushImageRefsBridgeSyncNow(); }
                                    })
                                ]
                            })
                        ]
                    }),
                    api.v1.ui.part.checkboxInput({
                        label: "Ignore global Style Prompt setting for this character",
                        initialValue: entry.styleOverride === true,
                        style: { background: "transparent", border: "none", margin: "4px 0 0", width: "100%" },
                        onChange: async (val) => {
                            entry.styleOverride = val;
                            await persist(false);
                            await flushImageRefsBridgeSyncNow();
                        }
                    }),
                    // ── Outfit reference (V5 only) ─────────────────────────
                    api.v1.ui.part.text({
                        text: "OUTFIT (V5 only)",
                        style: { fontSize: "0.7em", fontWeight: "700", letterSpacing: "0.06em", opacity: "0.75", margin: "10px 0 2px" }
                    }),
                    // 9.1.5: no character photo needed. It works alone or with one.
                    ...([
                        api.v1.ui.part.text({
                            text: "Works on its own, or together with their character photo.",
                            style: { fontSize: "0.76em", opacity: "0.7", margin: "0" }
                        }),
                        api.v1.ui.part.row({
                            style: { alignItems: "center", gap: "8px", margin: "0", width: "100%" },
                            content: [
                                api.v1.ui.part.image({
                                    src: entry.outfitImage || makeAvatarSvg("+", 64, "#4b5563"),
                                    style: { width: "64px", height: "64px", objectFit: "cover", borderRadius: "6px", flexShrink: "0" }
                                } as any),
                                api.v1.ui.part.column({
                                    style: { gap: "4px", flex: "1", minWidth: "0", margin: "0", padding: "0" },
                                    content: [
                                        api.v1.ui.part.button({
                                            text: entry.outfitImage ? "Replace outfit photo" : "Add outfit photo",
                                            style: { width: "100%" },
                                            callback: async () => {
                                                const up = await uploadPreciseReferenceImage();
                                                if (!up) return;
                                                entry.outfitImage = up;
                                                entry.outfitEnabled = true;
                                                await persist(true);
                                                await flushImageRefsBridgeSyncNow();
                                                await reopen();
                                            }
                                        }),
                                        ...(entry.outfitImage ? [api.v1.ui.part.button({
                                            text: "Remove outfit photo",
                                            style: { width: "100%", opacity: "0.85" },
                                            callback: async () => {
                                                entry.outfitImage = "";
                                                entry.outfitEnabled = false;
                                                await persist(true);
                                                await flushImageRefsBridgeSyncNow();
                                                await reopen();
                                            }
                                        })] : [])
                                    ]
                                })
                            ]
                        }),
                        ...(entry.outfitImage ? [
                            api.v1.ui.part.checkboxInput({
                                label: "Dress them in this outfit on V5",
                                initialValue: entry.outfitEnabled === true,
                                style: { background: "transparent", border: "none", margin: "4px 0 0", width: "100%" },
                                onChange: async (val) => {
                                    entry.outfitEnabled = val;
                                    await persist(false);
                                    await flushImageRefsBridgeSyncNow();
                                }
                            }),
                            api.v1.ui.part.sliderInput({
                                label: "Outfit strength (up to 5)",
                                initialValue: clampRefStrengthV5(entry.outfitStrength, 1),
                                min: 0, max: 5, step: 0.1,
                                style: { margin: "0" },
                                onChange: async (v) => { entry.outfitStrength = clampRefStrengthV5(v, 1); await persist(false); await flushImageRefsBridgeSyncNow(); }
                            })
                        ] : [])
                    ]),
                    api.v1.ui.part.text({
                        text: "⚠️ Each image generation with Precise Reference enabled would cost an additional fee of 5 Anlas\n⚠️ Images generated with Precise Reference can only be recreated using the same exact reference",
                        style: {
                            color: "#ef4444", fontSize: "11px", lineHeight: "1.35",
                            whiteSpace: "pre-wrap", margin: "4px 0 0", padding: "0", display: "block"
                        }
                    }),
                    // Always present, so slider changes have a part to patch.
                    // gen 0 is ignored by the bridge.
                    takePendingImageReferencesBridgeSyncPart()
                        || buildImageReferencesBridgeSyncPart({ action: "upsert", gen: 0 } as ImageRefsBridgeSyncPayload)
                ]
            })
        ]
    });
}

