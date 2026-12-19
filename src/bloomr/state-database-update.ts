// ── Bloomr: state & database update ─────────────────────────────────────────
let _bloomrGenerating = false;
let _bloomrGeneratingTotal = 0;
let _bloomrGeneratingCurrent = 0;
let _bloomrAwaitFinish = false;
let _bloomrSelectedLorebookIds: string[] = [];
let _bloomrProfileReadyIds = new Set<string>();
let _bloomrImageByLorebook: Record<string, string> = {};
let _bloomrImageReqById: Record<string, any> = {};

const BLOOMR_SLOGANS = [
    "Turning 'single' into 'slightly less single'.",
    "Because touching grass wasn't enough.",
    "Where your standards go to die.",
    "Making your ex look like a good idea.",
    "From lonely to \"it's complicated\" in one swipe.",
    "Matching you with your future therapy topics.",
    "I'm not like other girls... said every girl here."
];


// Opens the "Update Database" modal for Bloomr profile generation.
async function openBloomrUpdateDatabaseModal(): Promise<void> {
    const allEntries = await loreEntriesForContext();
    // 8.71.0: characters only: not you, not switched-off or always-on (world and
    // rules) entries, unless that entry is already one of your contacts.
    const _udState = await getChatState();
    const _udContactIds = new Set(_udState.contacts.filter(c => !c.isGroup).map(c => c.lorebookId));
    const candidates = allEntries.filter(e => {
        const a: any = e;
        if (e.id === PROTAGONIST_ID || e.id === _udState.currentPersonaId) return false;
        if (a.enabled === false) return false;
        const alwaysOn = a.alwaysOn === true || a.forceActivation === true || a.insertionSettings?.alwaysOn === true;
        return !alwaysOn || _udContactIds.has(e.id);
    });
    const existingBloomrData = await getBloomrData();
    const adultSources: AdultCheckSources = { sheets: (await getCharacterSheets()) || {}, entries: allEntries };

    let selectedIds: string[] = [];
    let searchText = "";
    let spiciness = 1;
    let randomSpiciness = false;
    let modalHandle: any = null;
    let debounceTimer: any = null;
    const pickWeightedRandomSpiciness = (): number => {
        const r = Math.random();
        if (r < 0.33) return 1;
        if (r < 0.58) return 2;
        if (r < 0.76) return 3;
        if (r < 0.90) return 4;
        return 5;
    };

    const renderContent = () => {
        const query = searchText.trim().toLowerCase();
        const visible = query
            ? candidates.filter(e => {
                const dn = (e.displayName || "").toLowerCase();
                const keys = Array.isArray(e.keys) ? e.keys : [];
                return dn.includes(query) || keys.some(k => (k || "").toLowerCase().includes(query));
            })
            : candidates;

        const checkboxes = visible.map(e =>
            api.v1.ui.part.box({
                style: {
                    background: existingBloomrData[e.id] ? "rgba(255, 125, 170, 0.28)" : "transparent",
                    borderRadius: "6px",
                    padding: "0 4px",
                    margin: "0"
                },
                content: [api.v1.ui.part.checkboxInput({
                    label: e.displayName || "Unknown",
                    initialValue: selectedIds.includes(e.id),
                    style: { margin: "0" },
                    onChange: async (checked) => {
                        if (checked) {
                            if (!(await isContactKnownAdult(e.id, adultSources))) {
                                selectedIds = selectedIds.filter(id => id !== e.id);
                                await adultBlockedToast("Bloomr", e.id, e.displayName || "Unknown", adultSources);
                                if (modalHandle) modalHandle.close();
                                modalHandle = await navModalOpen({ title: "Update Database", size: "small", content: renderContent() });
                                return;
                            }
                            if (!selectedIds.includes(e.id)) selectedIds.push(e.id);
                        } else {
                            selectedIds = selectedIds.filter(id => id !== e.id);
                        }
                    }
                })]
            })
        );

        const spicinessButtons = [1, 2, 3, 4, 5].map(n =>
            api.v1.ui.part.button({
                text: randomSpiciness ? "🎲" : "🌶️",
                style: {
                    border: "none", background: "transparent",
                    fontSize: "16px", padding: "0", margin: "0",
                    width: "16px", minWidth: "16px", height: "24px",
                    opacity: randomSpiciness ? "0.25" : (n <= spiciness ? "1" : "0.25")
                },
                callback: async () => {
                    spiciness = n;
                    if (modalHandle) modalHandle.close();
                    modalHandle = await navModalOpen({ title: "Update Database", size: "small", content: renderContent() });
                }
            })
        );

        return [
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "0", marginBottom: "8px", paddingRight: "4px" },
                content: [
                    api.v1.ui.part.button({
                        iconId: "search", text: "",
                        style: { width: "28px", minWidth: "28px", height: "28px", padding: "0", border: "none", background: "transparent", opacity: 0.55, cursor: "default", pointerEvents: "none", marginRight: "2px", display: "flex", alignItems: "center", justifyContent: "center" },
                        callback: async () => {}
                    }),
                    api.v1.ui.part.textInput({
                        initialValue: searchText,
                        placeholder: "Filter lorebook...",
                        onChange: async (val) => {
                            searchText = val;
                            if (debounceTimer) api.v1.timers.clearTimeout(debounceTimer);
                            debounceTimer = api.v1.timers.setTimeout(async () => {
                                if (modalHandle) modalHandle.close();
                                modalHandle = await navModalOpen({ title: "Update Database", size: "small", content: renderContent() });
                            }, 300);
                        },
                        style: { flexGrow: "1", marginTop: "0", marginBottom: "0", paddingRight: "24px" }
                    }),
                    api.v1.ui.part.button({
                        iconId: "x", text: "",
                        style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                        callback: async () => {
                            if (!searchText) return;
                            searchText = "";
                            if (modalHandle) modalHandle.close();
                            modalHandle = await navModalOpen({ title: "Update Database", size: "small", content: renderContent() });
                        }
                    })
                ]
            }),
            api.v1.ui.part.column({
                style: { maxHeight: "240px", overflowY: "auto", border: "1px solid var(--color-border, #444)", padding: "8px", borderRadius: "5px" },
                content: checkboxes.length > 0 ? checkboxes : [api.v1.ui.part.text({ text: "No lorebook entries found." })]
            }),
            api.v1.ui.part.row({
                style: { gap: "6px", marginTop: "6px" },
                content: [
                    api.v1.ui.part.button({
                        text: "Select ALL",
                        style: { height: "24px", fontSize: "0.78em", flexGrow: 1, padding: "0", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            const eligible: any[] = [];
                            for (const e of visible) if (await isContactKnownAdult(e.id, adultSources)) eligible.push(e);
                            const skipped = visible.length - eligible.length;
                            selectedIds = eligible.map(e => e.id);
                            if (skipped > 0) {
                                api.v1.ui.toast(`Skipped ${skipped} ${skipped === 1 ? "character" : "characters"} under 18 or with no clear age. Enter the age in their character sheet, or write "Age: N" on its own line in their lorebook entry. For adult characters with an unknown, ageless, or non-standard age, tick "Treat as adult" on their character sheet.`, { type: "warning" });
                            }
                            if (modalHandle) modalHandle.close();
                            modalHandle = await navModalOpen({ title: "Update Database", size: "small", content: renderContent() });
                        }
                    }),
                    api.v1.ui.part.button({
                        text: "Select Missing",
                        style: { height: "24px", fontSize: "0.78em", flexGrow: 1, padding: "0", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            const missing = visible.filter(e => !existingBloomrData[e.id]);
                            const eligible: any[] = [];
                            for (const e of missing) if (await isContactKnownAdult(e.id, adultSources)) eligible.push(e);
                            const skipped = missing.length - eligible.length;
                            selectedIds = eligible.map(e => e.id);
                            if (skipped > 0) {
                                api.v1.ui.toast(`Skipped ${skipped} ${skipped === 1 ? "character" : "characters"} under 18 or with no clear age. Enter the age in their character sheet, or write "Age: N" on its own line in their lorebook entry. For adult characters with an unknown, ageless, or non-standard age, tick "Treat as adult" on their character sheet.`, { type: "warning" });
                            }
                            if (modalHandle) modalHandle.close();
                            modalHandle = await navModalOpen({ title: "Update Database", size: "small", content: renderContent() });
                        }
                    }),
                    api.v1.ui.part.button({
                        text: "Reset Selection",
                        style: { height: "24px", fontSize: "0.78em", flexGrow: 1, padding: "0", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            selectedIds = [];
                            if (modalHandle) modalHandle.close();
                            modalHandle = await navModalOpen({ title: "Update Database", size: "small", content: renderContent() });
                        }
                    }),
                ]
            }),
            // Spiciness row
            api.v1.ui.part.row({
                style: { alignItems: "center", justifyContent: "center", gap: "2px", marginTop: "8px" },
                content: [
                    ...spicinessButtons,
                    api.v1.ui.part.checkboxInput({
                        label: "Random",
                        initialValue: randomSpiciness,
                        style: { border: "none", background: "transparent", marginLeft: "8px" },
                        onChange: async (val) => {
                            randomSpiciness = val === true;
                            if (modalHandle) modalHandle.close();
                            modalHandle = await navModalOpen({ title: "Update Database", size: "small", content: renderContent() });
                        }
                    })
                ]
            }),
            api.v1.ui.part.button({
                text: "💋 Update Profiles",
                style: { marginTop: "10px", height: "32px", width: "100%", display: "flex", alignItems: "center", justifyContent: "center" },
                callback: async () => {
                    if (selectedIds.length === 0) {
                        api.v1.ui.toast("Select at least one entry.", { type: "warning" });
                        return;
                    }
                    if (modalHandle) modalHandle.close();

                    _bloomrGenerating = true;
                    _bloomrAwaitFinish = false;
                    _bloomrGeneratingTotal = selectedIds.length;
                    _bloomrGeneratingCurrent = 0;
                    _bloomrSelectedLorebookIds = [...selectedIds];
                    _bloomrProfileReadyIds = new Set<string>();
                    _bloomrImageByLorebook = {};
                    _bloomrImageReqById = {};
                    // 9.1.11: an error in here used to leave the screen on "Generating profiles" until a reload.
                    const selectedNameById: Record<string, string> = {};
                    for (const e of allEntries) selectedNameById[e.id] = String(e.displayName || "");
                    await asOtherGeneration(async () => {
                    try {
                    await renderPhoneBloomr();

                    const genParams = await getEffectiveGenParams();
                    const bloomrLanguage = ((await getPrefs()).bloomrLanguage || "").trim();
                    const allEnts = await loreEntriesForContext();
                    const nsfwPrefix: Record<number, string> = { 1: "", 2: "0.1::NSFW::, ", 3: "0.2::NSFW::, ", 4: "0.5::NSFW::, ", 5: "NSFW, " };

                    const bloomrData = await getBloomrData();
                    const _bloomrGoneNames: string[] = [];
                    const _bloomrFailedNames: string[] = [];

                    for (const eid of selectedIds) {
                        const entry = allEnts.find(e => e.id === eid);
                        if (!entry) {
                            // 9.1.11: it was deleted after the tap. The others go on.
                            _bloomrGoneNames.push(String(bloomrData[eid]?.name || selectedNameById[eid] || "Unknown"));
                            _bloomrGeneratingCurrent++;
                            continue;
                        }

                        const effectiveSpiciness = await bloomrAllowedSpiciness(randomSpiciness
                            ? pickWeightedRandomSpiciness()
                            : spiciness);

                        // Build related lore
                        const authorText = entry.text || "";
                        let relatedLore = "";
                        forEachKeywordMatchedLorebook(authorText, allEnts, new Set([eid, PROTAGONIST_ID]), (re) => {
                            relatedLore += `--- Character: ${re.displayName} ---\n${re.text}\n\n`;
                        });

                        const charName = entry.displayName || "Unknown";

                        const promptParts = await _buildBloomrProfileSystemPrompt(charName, entry.text || "", relatedLore, effectiveSpiciness, bloomrLanguage);
                        const systemPrompt = `${promptParts.system}\n\n${promptParts.user}`;

                        let parsed: any = null;
                        let _lastBloomrRaw = "";
                        for (let attempt = 1; attempt <= 3; attempt++) {
                            try {
                                // 8.38.0: more room on each retry; a thinking model could
                                // spend all 600 tokens thinking and return nothing.
                                const response = await routedGenerate(
                                    [{ role: "system", content: promptParts.system }, { role: "user", content: promptParts.user }],
                                    { ...genParams, max_tokens: [700, 1000, 1300][attempt - 1] }
                                );
                                const text = (response?.choices?.[0]?.text || "").trim();
                                _lastBloomrRaw = text;
                                await appendOutputTokenUsage(text, genParams.model, "Bloomr");
                                if (enableDebug) {
                                    await openBloomrProfileGenerationContextModal(systemPrompt, text);
                                }
                                parsed = _tryParseBloomrProfileResponse(text, charName);
                                if (parsed) break;
                            } catch (_e) {
                                api.v1.error(`[Bloomr] ${charName}: attempt ${attempt} failed`, _e);
                            }
                        }

                        if (!parsed) {
                            // 8.38.0: skip this one and carry on with the rest.
                            api.v1.error(`[Bloomr] could not read a profile for ${charName}. Last output:`, _lastBloomrRaw.slice(0, 800));
                            _bloomrFailedNames.push(charName);
                            _bloomrGeneratingCurrent++;
                            continue;
                        }

                        let imageVal = parsed.imageRaw;
                        if (imageVal && nsfwPrefix[effectiveSpiciness] && !/^⦗\s*(?:[\d.]+::)?(?:nsfw|rating:)/i.test(imageVal)) {
                            imageVal = imageVal.replace(/^⦗/, `⦗${nsfwPrefix[effectiveSpiciness]}`);
                        }

                        const existingRecord = bloomrData[eid] || {};
                        // 8.71.0: a new photo gets a new id; the old id kept showing the old cached picture.
                        const imageId = api.v1.uuid();
                        const popVal = Math.round(parsed.popRaw * parsed.popRaw * parsed.popRaw * (0.8 + Math.random() * 0.4)) + (1 + Math.floor(Math.random() * 10));

                        // Reuse existing image request method and persist request for TM bridge processing.
                        const csForBloomr = await getChatState();
                        const senderForBloomr = csForBloomr.contacts.find((c: any) => c.lorebookId === eid) || null;
                        const imgReq = await upsertImgRequest(imageId, imageVal, 'S', true, false, senderForBloomr, { sourceApp: "bloomr", fallbackCharName: charName, preciseReferenceContactIds: [eid] });

                        bloomrData[eid] = {
                            ...existingRecord,   // 9.1.11: the like and the matches stay
                            name: parsed.nameVal || charName,
                            sex: parsed.sexVal,
                            location: parsed.locationVal,
                            interests: parsed.interestsVal,
                            bio: parsed.bioVal,
                            popularity: popVal,
                            image: imageVal,
                            imageId,
                            spiciness: effectiveSpiciness
                        };
                        await saveBloomrData(bloomrData);

                        _bloomrImageByLorebook[eid] = imageId;
                        // 8.38.0: this is what the bridge reads first while the profiles are
                        // generating. It had no model, so those images ran on 4.5.
                        _bloomrImageReqById[imageId] = { ...imgReq, ...await imageRequestMetaExtras(imgReq) };
                        _bloomrProfileReadyIds.add(eid);
                        _bloomrGeneratingCurrent++;
                        if (_currentScreen === "bloomr") await renderPhoneBloomr();
                    }

                    _bloomrGenerating = false;
                    const _bloomrDone = _bloomrGeneratingCurrent - _bloomrFailedNames.length - _bloomrGoneNames.length;
                    await saveBloomrData(bloomrData);
                    const persistedBloomrData = await getBloomrData();
                    const persistedCount = selectedIds.filter((id: string) => !!persistedBloomrData[id]).length;
                    if (persistedCount < _bloomrDone) {
                        api.v1.ui.toast(`Bloomr save warning: persisted ${persistedCount}/${_bloomrDone}.`, { type: "warning" });
                    }
                    if (_bloomrGoneNames.length) {
                        api.v1.ui.toast(`Skipped, because the lorebook entry is gone: ${_bloomrGoneNames.join(", ")}.`, { type: "warning" });
                    }
                    if (_bloomrFailedNames.length) {
                        api.v1.ui.toast(`Bloomr could not write a profile for ${_bloomrFailedNames.join(", ")}. The others are done; try those again on their own. Details are in the console.`, { type: "warning" });
                    }

                    _bloomrAwaitFinish = true;
                    _bloomrGenerating = false;
                    if (_currentScreen === "bloomr") await renderPhoneBloomr();
                    api.v1.ui.toast(`Profiles updated: ${_bloomrDone}/${_bloomrGeneratingTotal}.`, { type: "success" });
                    } catch (e) {
                        api.v1.error("[Bloomr] profile update failed:", e);
                        api.v1.ui.toast("The profile update stopped because of an error. The profiles that were done are saved.", { type: "error" });
                        _bloomrAwaitFinish = _bloomrProfileReadyIds.size > 0;
                    } finally {
                        if (_bloomrGenerating) {
                            _bloomrGenerating = false;
                            if (_currentScreen === "bloomr") await renderPhoneBloomr();
                        }
                    }
                    });
                }
            })
        ];
    };

    modalHandle = await navModalOpen({ title: "Update Database", size: "small", content: renderContent() });
}


