// ── Clickr: match pickers ───────────────────────────────────────────────────
async function openBloomrMatchesModal(lorebookId: string): Promise<void> {
    const bloomrData = await getBloomrData();
    const profile = bloomrData[lorebookId];
    if (!profile || typeof profile !== "object") return;
    const matches = _normalizeBloomrMatches((profile as any).matches);
    if (matches.length === 0) {
        api.v1.ui.toast("No matches yet.", { type: "info" });
        return;
    }

    let modalHandle: any = null;
    const rows: UIPart[] = matches.map((m) => {
        const agePart = typeof m[1] === "number" && Number.isFinite(m[1]) && m[1] > 0 ? `, ${m[1]}` : "";
        const label = `${m[0]}${agePart} ${_bloomrSexCodeToSymbol(m[2])}`;
        return api.v1.ui.part.row({
            style: { width: "100%", alignItems: "center", justifyContent: "space-between", gap: "8px", margin: "0" },
            content: [
                api.v1.ui.part.text({ text: label, style: { textAlign: "left", flexGrow: "1", margin: "0" } }),
                api.v1.ui.part.button({
                    text: "Search Scrollr",
                    style: { height: "20px", minHeight: "20px", padding: "0 8px", margin: "0", textAlign: "right", justifyContent: "center" },
                    callback: async () => {
                        let removedIndex = -1;
                        let removedEntry: [string, number | null, number] | null = null;
                        const fresh = await getBloomrData();
                        const p = fresh[lorebookId];
                        if (p && typeof p === "object") {
                            const list = _normalizeBloomrMatches((p as any).matches);
                            const idx = list.findIndex(row => row[0] === m[0] && row[1] === m[1] && row[2] === m[2]);
                            if (idx >= 0) {
                                removedIndex = idx;
                                removedEntry = list[idx];
                                list.splice(idx, 1);
                                fresh[lorebookId] = { ...(p as any), matches: list };
                                await saveBloomrData(fresh);
                            }
                        }
                        if (modalHandle) modalHandle.close();
                        await renderScrollrWindow();
                        const ok = await generateScrollrDatePostFromBloomrMatch(lorebookId, m);
                        if (!ok && removedEntry && removedIndex >= 0) {
                            const restoreData = await getBloomrData();
                            const rp = restoreData[lorebookId];
                            if (rp && typeof rp === "object") {
                                const restored = _normalizeBloomrMatches((rp as any).matches);
                                const restoredAlready = restored.some(row => row[0] === removedEntry![0] && row[1] === removedEntry![1] && row[2] === removedEntry![2]);
                                if (!restoredAlready) {
                                    const insertAt = Math.max(0, Math.min(removedIndex, restored.length));
                                    restored.splice(insertAt, 0, removedEntry);
                                    restoreData[lorebookId] = { ...(rp as any), matches: restored };
                                    await saveBloomrData(restoreData);
                                }
                            }
                        }
                    }
                })
            ]
        });
    });

    modalHandle = await navModalOpen({
        title: "Recent Matches",
        size: "small",
        content: [
            api.v1.ui.part.column({ style: { gap: "6px", maxHeight: "240px", overflowY: "auto", marginTop: "10px" }, content: rows }),
            api.v1.ui.part.button({
                iconId: "delete",
                text: "Clear History",
                style: { width: "100%", marginTop: "8px", background: "#b23636", border: "1px solid #8f2424", color: "#fff" },
                callback: async () => {
                    const fresh = await getBloomrData();
                    const p = fresh[lorebookId];
                    if (p && typeof p === "object") {
                        fresh[lorebookId] = { ...(p as any), matches: [] };
                        await saveBloomrData(fresh);
                    }
                    if (modalHandle) modalHandle.close();
                    await renderBloomrProfileView(lorebookId, false);
                }
            })
        ]
    });
}

async function openPeekAMatchTargetSelection(startedOnClickr: boolean): Promise<void> {
    const state = await getChatState();
    const bloomrData = await getBloomrData();
    const contactsById = new Map<string, ChatContact>();
    for (const c of (state.contacts || [])) contactsById.set(c.lorebookId, c);

    const allEntries = await api.v1.lorebook.entries();
    const entryNameById = new Map<string, string>();
    for (const e of allEntries) entryNameById.set(e.id, String(e.displayName || e.id || "").trim());

    const selectable = Object.keys(bloomrData)
        .filter(id => {
            if (!id) return false;
            if (id === state.currentPersonaId || id === PROTAGONIST_ID) return false;
            const profile = bloomrData[id];
            if (!profile || typeof profile !== "object") return false;
            return _normalizeBloomrMatches((profile as any).matches).length === 0;
        })
        .map(id => {
            const fromContact = contactsById.get(id);
            const displayName = String(fromContact?.displayName || entryNameById.get(id) || id).trim() || id;
            return { lorebookId: id, displayName };
        });

    if (selectable.length === 0) {
        api.v1.ui.toast("No eligible Bloomr profiles found.", { type: "warning" });
        return;
    }

    let modalHandle: any = null;
    const buttons = selectable.map(target => api.v1.ui.part.button({
        text: target.displayName || target.lorebookId,
        style: {
            width: "100%",
            border: "1px solid rgba(200, 200, 200, 0.4)",
            borderRadius: "6px",
            margin: "0",
            padding: "0 10px",
            textAlign: "left",
            cursor: "pointer"
        },
        callback: async () => {
            if (_isClickrShopBusy) return;
            _isClickrShopBusy = true;
            modalHandle?.close();
            try {
                const costData = await getClickrData();
                if ((costData.clickrScore || 0) < PEEK_A_MATCH_COST) {
                    api.v1.ui.toast("Not enough Credits.", { type: "warning" });
                    return;
                }
                costData.clickrScore -= PEEK_A_MATCH_COST;
                await saveClickrData(costData);
                if (_currentScreen === "clickr") await renderPhoneClickr();

                await generateBloomrMatchesForProfile(target.lorebookId);
            } catch (e) {
                const refundData = await getClickrData();
                refundData.clickrScore = (refundData.clickrScore || 0) + PEEK_A_MATCH_COST;
                await saveClickrData(refundData);
                if (_currentScreen === "clickr") await renderPhoneClickr();
                api.v1.ui.toast(`Peek A Match failed: ${String(e).slice(0, 140)}`, { type: "error" });
            } finally {
                _isClickrShopBusy = false;
                if (_currentScreen === "clickr" && startedOnClickr) await renderPhoneClickr();
            }
        }
    }));

    modalHandle = await navModalOpen({
        title: "Pick the Target",
        size: "small",
        content: [
            api.v1.ui.part.column({ style: { gap: "4px", height: "200px", overflow: "auto" }, content: buttons })
        ]
    });
}

async function openMatchMakerTargetSelection(startedOnClickr: boolean): Promise<void> {
    const profiles = await _listClickrBloomrProfileTargets();
    if (profiles.length < 2) {
        api.v1.ui.toast("At least two Bloomr profiles are required.", { type: "warning" });
        return;
    }

    let selectedAuthorId: string | null = null;
    let selectedPartnerId: string | null = null;
    let modalHandle: any = null;

    const renderContent = (): UIPart[] => {
        const canConnect = !!(selectedAuthorId && selectedPartnerId && selectedAuthorId !== selectedPartnerId);
        const partnerProfiles = profiles.filter(p => p.lorebookId !== selectedAuthorId);

        const buildColumnCheckboxes = (
            items: Array<{ lorebookId: string; displayName: string }>,
            column: "author" | "partner"
        ): UIPart[] => items.map(target => {
            const isAuthorCol = column === "author";
            const selectedId = isAuthorCol ? selectedAuthorId : selectedPartnerId;
            const isSelected = selectedId === target.lorebookId;
            const isDisabled = !isSelected && selectedId !== null;
            return api.v1.ui.part.box({
                style: {
                    background: "transparent",
                    margin: "0",
                    border: "none",
                    opacity: isDisabled ? "0.35" : "1",
                    pointerEvents: isDisabled ? "none" : "auto"
                },
                content: [
                    api.v1.ui.part.checkboxInput({
                        label: target.displayName || target.lorebookId,
                        initialValue: isSelected,
                        style: { margin: "0", border: "none", background: "transparent" },
                        onChange: async (checked) => {
                            if (isDisabled) return;
                            if (isAuthorCol) {
                                if (checked) {
                                    selectedAuthorId = target.lorebookId;
                                    if (selectedPartnerId === target.lorebookId) selectedPartnerId = null;
                                } else if (selectedAuthorId === target.lorebookId) {
                                    selectedAuthorId = null;
                                }
                            } else if (checked) {
                                selectedPartnerId = target.lorebookId;
                            } else if (selectedPartnerId === target.lorebookId) {
                                selectedPartnerId = null;
                            }
                            if (modalHandle) modalHandle.close();
                            modalHandle = await navModalOpen({
                                title: "Pick the Target",
                                size: "small",
                                content: renderContent()
                            });
                        }
                    })
                ]
            });
        });

        return [
            api.v1.ui.part.row({
                style: { gap: "8px", alignItems: "flex-start", width: "100%" },
                content: [
                    api.v1.ui.part.column({
                        style: { flex: "1", minWidth: "0", gap: "4px" },
                        content: [
                            api.v1.ui.part.text({
                                text: "Post author",
                                style: { fontSize: "0.85em", opacity: "0.7", margin: "0" }
                            }),
                            api.v1.ui.part.column({
                                style: {
                                    maxHeight: "220px",
                                    overflowY: "auto",
                                    border: "1px solid var(--color-border, #444)",
                                    padding: "4px",
                                    gap: "2px"
                                },
                                content: buildColumnCheckboxes(profiles, "author")
                            })
                        ]
                    }),
                    api.v1.ui.part.column({
                        style: { flex: "1", minWidth: "0", gap: "4px" },
                        content: [
                            api.v1.ui.part.text({
                                text: "Date partner",
                                style: { fontSize: "0.85em", opacity: "0.7", margin: "0" }
                            }),
                            api.v1.ui.part.column({
                                style: {
                                    maxHeight: "220px",
                                    overflowY: "auto",
                                    border: "1px solid var(--color-border, #444)",
                                    padding: "4px",
                                    gap: "2px"
                                },
                                content: partnerProfiles.length > 0
                                    ? buildColumnCheckboxes(partnerProfiles, "partner")
                                    : [api.v1.ui.part.text({ text: "Pick post author first.", style: { margin: "0", opacity: "0.6", fontSize: "0.85em" } })]
                            })
                        ]
                    })
                ]
            }),
            api.v1.ui.part.button({
                text: "Connect",
                disabled: !canConnect,
                style: {
                    margin: "8px 0 0",
                    height: "32px",
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: canConnect ? "1" : "0.45",
                    pointerEvents: canConnect ? "auto" : "none"
                },
                callback: async () => {
                    if (!canConnect || !selectedAuthorId || !selectedPartnerId || _isClickrShopBusy) return;
                    _isClickrShopBusy = true;
                    modalHandle?.close();
                    const authorId = selectedAuthorId;
                    const partnerId = selectedPartnerId;
                    try {
                        const costData = await getClickrData();
                        if ((costData.clickrScore || 0) < MATCH_MAKER_COST) {
                            api.v1.ui.toast("Not enough Credits.", { type: "warning" });
                            return;
                        }
                        costData.clickrScore -= MATCH_MAKER_COST;
                        await saveClickrData(costData);
                        if (_currentScreen === "clickr") await renderPhoneClickr();

                        const bloomrData = await getBloomrData();
                        const partnerProfile = bloomrData[partnerId];
                        const allEntries = await api.v1.lorebook.entries();
                        const partnerEntry = allEntries.find(e => e.id === partnerId);
                        const partnerDisplay = String(
                            partnerEntry?.displayName || partnerProfile?.name || partnerId
                        ).trim();
                        const partnerSources = await loadAdultCheckSources();
                        const partnerAges = readContactAges(partnerId, partnerSources);
                        const matchTuple = (await isContactKnownAdult(partnerId, partnerSources))
                            ? _bloomrProfileToMatchTuple(partnerProfile, partnerDisplay, partnerAges.age, partnerAges.adultOverride)
                            : null;
                        if (!matchTuple) {
                            throw new Error("Partner Bloomr profile is incomplete.");
                        }

                        const ok = await generateScrollrDatePostFromBloomrMatch(authorId, matchTuple, partnerId);
                        if (!ok) {
                            throw new Error("Scrollr date post generation failed.");
                        }
                    } catch (e) {
                        const refundData = await getClickrData();
                        refundData.clickrScore = (refundData.clickrScore || 0) + MATCH_MAKER_COST;
                        await saveClickrData(refundData);
                        if (_currentScreen === "clickr") await renderPhoneClickr();
                        api.v1.ui.toast(`Match Maker failed: ${String(e).slice(0, 140)}`, { type: "error" });
                    } finally {
                        _isClickrShopBusy = false;
                        if (_currentScreen === "clickr" && startedOnClickr) await renderPhoneClickr();
                    }
                }
            })
        ];
    };

    modalHandle = await navModalOpen({
        title: "Pick the Target",
        size: "small",
        content: renderContent()
    });
}

