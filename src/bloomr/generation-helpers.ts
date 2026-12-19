// ── Bloomr: generation helpers ──────────────────────────────────────────────

// 8.38.0: much more forgiving. It needed every field in exact "LABEL: value"
// form at the start of a line, so a thought block, **bold** labels, a bullet,
// or one missing field threw the whole profile away. Only the bio is required;
// the rest falls back to sensible values (the caller supplies the name and the
// image falls back to a plain profile photo of the character).
function _tryParseBloomrProfileResponse(text: string, fallbackName: string = ""): any {
    const clean = _stripThoughtBlocksFromReply(stripThinkBlocks(String(text || "")))
        .replace(/\*\*|__/g, "")
        .replace(/^[ \t]*[-*>#]+[ \t]*/gm, "");
    const getField = (label: string) => {
        const m = clean.match(new RegExp(`^[ \\t]*${label}[ \\t]*[:\\uFF1A\\-][ \\t]*(.*)$`, "im"));
        return m ? m[1].trim() : "";
    };
    const nameVal = getField("NAME") || fallbackName;
    const sexRaw = (getField("SEX") || getField("GENDER")).trim().toLowerCase();
    const sexVal = parseGenderToken(sexRaw) || sexRaw || "n/a";
    const locationVal = getField("LOCATION") || "n/a";
    const interestsRaw = getField("INTERESTS");
    const interestsVal = interestsRaw.split(",").map((s: string) => s.trim()).filter(Boolean);
    let bioVal = getField("BIO");
    {
        // 8.71.0: a bio that starts on the BIO line and goes on over more lines
        // keeps all of them (only the first line used to survive).
        const mm = clean.match(/^[ \t]*BIO[ \t]*[:\uFF1A\-][ \t]*([^\n]*(?:\n(?![ \t]*(?:NAME|AGE|SEX|GENDER|LOCATION|INTERESTS|POPULARITY)[ \t]*:)(?![ \t]*[\u2997\u27ec])[^\n]*)*)/im);
        if (mm && mm[1].trim().length > bioVal.length) bioVal = mm[1].trim();
    }
    if (!bioVal) {
        // A bio written on the lines after "BIO:" rather than beside it.
        const m = clean.match(/^[ \t]*BIO[ \t]*:[ \t]*\n([\s\S]*?)(?:\n[ \t]*[A-Z]{3,}[ \t]*:|\u2997|$)/m);
        if (m) bioVal = m[1].trim();
    }
    const popNum = parseFloat((getField("POPULARITY").match(/[\d.]+/) || [""])[0]);
    // 8.71.0: 1 to 10 (a "85 out of 100" answer is read as 8.5, not cubed into the hundreds of thousands).
    const popRaw = popNum > 0 ? Math.max(1, Math.min(10, popNum > 10 ? popNum / 10 : popNum)) : 5;
    const imgBlock = extractFullPromptBlock(clean);
    if (!nameVal || !bioVal) return null;
    return {
        nameVal, sexVal, locationVal, interestsVal, bioVal, popRaw,
        // A prompt with only a character block gets a scene block, so it is read
        // in the new format and its brackets are not sent to the image model.
        imageRaw: imgBlock ? (imgBlock.full.indexOf("\u2997") === -1 ? "\u2997portrait, dating app profile photo, looking at viewer\u2998\n" + imgBlock.full : imgBlock.full) : "\u2997portrait, dating app profile photo, looking at viewer\u2998"
    };
}

async function bloomrAllowedSpiciness(n: number): Promise<number> {
    // 8.71.0: with adult content off, Bloomr stays at the mildest level.
    return (await getConfigValue("enable_adult_content")) === true ? n : 1;
}
async function _buildBloomrProfileSystemPrompt(charName: string, entryText: string, relatedLore: string, spiciness: number, preferredLanguage: string = ""): Promise<{ system: string; user: string }> {
    const spicinessAdj: Record<number, string> = {
        1: "",
        2: "candid",
        3: "daring",
        4: "inappropriate",
        5: "lewd"
    };
    const adjective = spicinessAdj[Math.max(1, Math.min(5, Math.trunc(spiciness || 1)))] || "";
    const spiciness2to3 = spiciness >= 2 && spiciness <= 3
        ? `- Character may have a daring pose or outfit, e.g. "lingerie, hip swing" or "loose skirt, covering self".\n`
        : "";
    const spiciness4to5 = spiciness >= 4 && spiciness <= 5
        ? "- Character may have an inappropriate appearance and provocative pose as well as scene and circumstance.\n"
        : "";
    const imageProtocol = await getLlmInstructionText("bloomr_image_protocol", undefined, { CHAR_NAME: charName });
    const profileProtocol = await getLlmInstructionText("bloomr_profile_protocol", undefined, {
        CHAR_NAME: charName,
        ADJECTIVE: adjective || "consistent",
        SPICINESS_2_3: spiciness2to3,
        SPICINESS_4_5: spiciness4to5,
        PREFERRED_LANGUAGE: preferredLanguage ? `; write in ${preferredLanguage}` : "",
        KINKS_PREFIX: spiciness >= 4 ? "kinks and " : ""
    });
    return {
        system: `--- Character: ${charName} ---\n${entryText}\n\n${relatedLore}${imageProtocol}`.trim(),
        user: profileProtocol.trim()
    };
}

let _bloomrSingleRegenInProgress = false;

async function _regenBloomrSingleProfile(lorebookId: string, mode: 'bio' | 'image' | 'all', spicinessOverride?: number): Promise<boolean> {
    return await asOtherGeneration(() => _regenBloomrSingleProfileNow(lorebookId, mode, spicinessOverride));
}
async function _regenBloomrSingleProfileNow(lorebookId: string, mode: 'bio' | 'image' | 'all', spicinessOverride?: number): Promise<boolean> {
    if (_bloomrSingleRegenInProgress) {
        api.v1.ui.toast("Generation already in progress.", { type: "warning" });
        return false;
    }
    _bloomrSingleRegenInProgress = true;
    try {
        const bloomrData = await getBloomrData();
        const existingProfile = bloomrData[lorebookId] || {};
        const spiciness = Math.max(1, Math.min(5, Math.trunc(spicinessOverride ?? ((existingProfile.spiciness as number) || 1))));

        const allEnts = await api.v1.lorebook.entries();
        const entry = allEnts.find((e: any) => e.id === lorebookId);
        if (!entry) return false;

        const charName = (entry as any).displayName || "Unknown";
        const authorText = (entry as any).text || "";
        if (!(await isContactKnownAdult(lorebookId))) { await adultBlockedToast("Bloomr", lorebookId, charName); return false; }

        let relatedLore = "";
        forEachKeywordMatchedLorebook(authorText, allEnts, new Set([lorebookId, PROTAGONIST_ID]), (re) => {
            relatedLore += `--- Character: ${re.displayName} ---\n${re.text}\n\n`;
        });

        const nsfwPrefix: Record<number, string> = { 1: "", 2: "0.1::NSFW::, ", 3: "0.2::NSFW::, ", 4: "0.5::NSFW::, ", 5: "NSFW, " };
        const genParams = await getEffectiveGenParams();
        const bloomrLanguage = ((await getPrefs()).bloomrLanguage || "").trim();
        const promptParts = await _buildBloomrProfileSystemPrompt(charName, authorText, relatedLore, spiciness, bloomrLanguage);
        const systemPrompt = `${promptParts.system}\n\n${promptParts.user}`;

        let parsed: any = null;
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                const response = await routedGenerate(
                    [{ role: "system", content: promptParts.system }, { role: "user", content: promptParts.user }],
                    { ...genParams, max_tokens: [700, 1000, 1300][attempt - 1] }
                );
                const text = (response?.choices?.[0]?.text || "").trim();
                await appendOutputTokenUsage(text, genParams.model, "Bloomr");
                if (enableDebug) {
                    await openBloomrProfileGenerationContextModal(systemPrompt, text);
                }
                parsed = _tryParseBloomrProfileResponse(text, charName);
                if (parsed) break;
                api.v1.error(`[Bloomr] ${charName}: could not read attempt ${attempt}:`, text.slice(0, 800));
            } catch (_e) { api.v1.error(`[Bloomr] ${charName}: attempt ${attempt} failed`, _e); }
        }
        if (!parsed) return false;

        let imageVal = parsed.imageRaw;
        if (imageVal && nsfwPrefix[spiciness] && !/^⦗\s*(?:[\d.]+::)?(?:nsfw|rating:)/i.test(imageVal)) {
            imageVal = imageVal.replace(/^⦗/, `⦗${nsfwPrefix[spiciness]}`);
        }
        const popVal = Math.round(parsed.popRaw * parsed.popRaw * parsed.popRaw * (0.8 + Math.random() * 0.4)) + (1 + Math.floor(Math.random() * 10));

        if (mode === 'bio') {
            bloomrData[lorebookId] = {
                ...existingProfile,
                name: parsed.nameVal || charName,
                sex: parsed.sexVal,
                location: parsed.locationVal,
                interests: parsed.interestsVal,
                bio: parsed.bioVal,
                popularity: popVal,
                spiciness
            };
        } else if (mode === 'image') {
            const newImageId = api.v1.uuid();
            const csForBloomr = await getChatState();
            const senderForBloomr = csForBloomr.contacts.find((c: any) => c.lorebookId === lorebookId) || null;
            await upsertImgRequest(newImageId, imageVal, 'S', true, false, senderForBloomr, { sourceApp: "bloomr", fallbackCharName: charName, preciseReferenceContactIds: [lorebookId] });
            bloomrData[lorebookId] = { ...existingProfile, image: imageVal, imageId: newImageId, spiciness };
        } else {
            const newImageId = api.v1.uuid();
            const csForBloomr = await getChatState();
            const senderForBloomr = csForBloomr.contacts.find((c: any) => c.lorebookId === lorebookId) || null;
            await upsertImgRequest(newImageId, imageVal, 'S', true, false, senderForBloomr, { sourceApp: "bloomr", fallbackCharName: charName, preciseReferenceContactIds: [lorebookId] });
            bloomrData[lorebookId] = {
                ...existingProfile,   // 9.1.11: the like and the matches stay
                name: parsed.nameVal || charName,
                sex: parsed.sexVal,
                location: parsed.locationVal,
                interests: parsed.interestsVal,
                bio: parsed.bioVal,
                popularity: popVal,
                image: imageVal,
                imageId: newImageId,
                spiciness
            };
        }
        await saveBloomrData(bloomrData);
        try { await pruneOrphanImageRequests(); } catch {}   // 8.71.0: the replaced photo's record
        return true;
    } finally {
        _bloomrSingleRegenInProgress = false;
    }
}


async function openBloomrProfileActionModal(lorebookId: string): Promise<void> {
    const bloomrData = await getBloomrData();
    const profile = bloomrData[lorebookId];
    if (!profile) return;

    let modalH: any = null;
    let spiciness = Math.max(1, Math.min(5, Math.trunc((profile.spiciness as number) || 1)));
    let randomSpiciness = false;

    const pickWeightedRandomSpiciness = (): number => {
        const r = Math.random();
        if (r < 0.30) return 1;
        if (r < 0.55) return 2;
        if (r < 0.75) return 3;
        if (r < 0.90) return 4;
        return 5;
    };

    const buildSpicinessButtons = () => [1, 2, 3, 4, 5].map(n =>
        api.v1.ui.part.button({
            text: randomSpiciness ? "🎲" : "🌶️",
            style: {
                width: "24px", minWidth: "24px", height: "24px", fontSize: "1.1em",
                padding: "0", margin: "0", border: "none", background: "transparent",
                opacity: randomSpiciness ? "0.25" : (n <= spiciness ? "1" : "0.25")
            },
            callback: async () => {
                spiciness = n;
                randomSpiciness = false;
                if (modalH) modalH.close();
                modalH = await navModalOpen({ title: "Profile Options", size: "small", content: renderModalContent() });
            }
        })
    );

    const renderModalContent = () => [
        api.v1.ui.part.column({
            style: { gap: "8px" },
            content: [
                api.v1.ui.part.row({
                    style: { alignItems: "center", justifyContent: "center", gap: "2px", margin: "0" },
                    content: [
                        ...buildSpicinessButtons(),
                        api.v1.ui.part.checkboxInput({
                            label: "Random",
                            initialValue: randomSpiciness,
                            style: { border: "none", background: "transparent", marginLeft: "8px" },
                            onChange: async (val) => {
                                randomSpiciness = val === true;
                                if (modalH) modalH.close();
                                modalH = await navModalOpen({ title: "Profile Options", size: "small", content: renderModalContent() });
                            }
                        })
                    ]
                }),
                api.v1.ui.part.button({
                    text: "Update Bio",
                    disabled: _bloomrSingleRegenInProgress,
                    style: { width: "100%", opacity: _bloomrSingleRegenInProgress ? "0.45" : "1" },
                    callback: async () => {
                        if (_bloomrSingleRegenInProgress) return;
                        if (modalH) modalH.close();
                        const effectiveSpiciness = await bloomrAllowedSpiciness(randomSpiciness ? pickWeightedRandomSpiciness() : spiciness);
                        const ok = await _regenBloomrSingleProfile(lorebookId, 'bio', effectiveSpiciness);
                        if (ok) api.v1.ui.toast("Bio updated!", { type: "success" });
                        else api.v1.ui.toast("Generation failed.", { type: "error" });
                        await redrawBloomrIfOpen(lorebookId);
                    }
                }),
                api.v1.ui.part.button({
                    text: "Update Image",
                    disabled: _bloomrSingleRegenInProgress,
                    style: { width: "100%", opacity: _bloomrSingleRegenInProgress ? "0.45" : "1" },
                    callback: async () => {
                        if (_bloomrSingleRegenInProgress) return;
                        if (modalH) modalH.close();
                        const effectiveSpiciness = await bloomrAllowedSpiciness(randomSpiciness ? pickWeightedRandomSpiciness() : spiciness);
                        const ok = await _regenBloomrSingleProfile(lorebookId, 'image', effectiveSpiciness);
                        if (ok) api.v1.ui.toast("Image request queued.", { type: "success" });
                        else api.v1.ui.toast("Generation failed.", { type: "error" });
                        await redrawBloomrIfOpen(lorebookId);
                    }
                }),
                api.v1.ui.part.button({
                    text: "Update ALL",
                    disabled: _bloomrSingleRegenInProgress,
                    style: { width: "100%", opacity: _bloomrSingleRegenInProgress ? "0.45" : "1" },
                    callback: async () => {
                        if (_bloomrSingleRegenInProgress) return;
                        if (modalH) modalH.close();
                        const effectiveSpiciness = await bloomrAllowedSpiciness(randomSpiciness ? pickWeightedRandomSpiciness() : spiciness);
                        const ok = await _regenBloomrSingleProfile(lorebookId, 'all', effectiveSpiciness);
                        if (ok) api.v1.ui.toast("Profile fully updated!", { type: "success" });
                        else api.v1.ui.toast("Generation failed.", { type: "error" });
                        await redrawBloomrIfOpen(lorebookId);
                    }
                }),
                api.v1.ui.part.button({
                    text: "Delete Profile",
                    style: {
                        width: "100%",
                        marginTop: "8px",
                        background: "#b23636",
                        border: "1px solid #8f2424",
                        color: "#fff"
                    },
                    callback: async () => {
                        const data = await getBloomrData();
                        const ids = Object.keys(data);
                        const idx = ids.indexOf(lorebookId);
                        if (idx < 0) return;

                        delete data[lorebookId];
                        await saveBloomrData(data);
                        await pruneOrphanImageRequests();   // 8.71.0
                        if (modalH) modalH.close();

                        const remaining = Object.keys(data);
                        if (remaining.length === 0) {
                            await renderPhoneBloomr();
                            return;
                        }
                        const nextIdx = Math.min(idx, remaining.length - 1);
                        await renderBloomrProfileView(remaining[nextIdx]);
                    }
                })
            ]
        })
    ];

    modalH = await navModalOpen({ title: "Profile Options", size: "small", content: renderModalContent() });
}

async function openBloomrProfileGenerationContextModal(instruction: string, rawResponse: string): Promise<void> {
    await navModalOpen({
        title: "Bloomr Profile Generation Context",
        size: "large",
        content: [
            api.v1.ui.part.text({ text: "Instruction", style: { fontWeight: "bold", margin: "0 0 6px 0" } }),
            api.v1.ui.part.multilineTextInput({
                initialValue: instruction,
                onChange: async () => {},
                style: {
                    width: "100%",
                    minHeight: "180px",
                    marginTop: "0",
                    marginBottom: "8px",
                    background: "#00000033",
                    border: "1px solid rgba(255,255,255,0.2)",
                    borderRadius: "8px",
                    color: "#FFFFFF",
                    fontFamily: "monospace",
                    boxSizing: "border-box"
                }
            }),
            api.v1.ui.part.text({ text: "Raw model response (before parsing)", style: { fontWeight: "bold", margin: "0 0 6px 0" } }),
            api.v1.ui.part.multilineTextInput({
                initialValue: rawResponse,
                onChange: async () => {},
                style: {
                    width: "100%",
                    minHeight: "180px",
                    marginTop: "0",
                    background: "#00000033",
                    border: "1px solid rgba(255,255,255,0.2)",
                    borderRadius: "8px",
                    color: "#FFFFFF",
                    fontFamily: "monospace",
                    boxSizing: "border-box"
                }
            })
        ]
    });
}

