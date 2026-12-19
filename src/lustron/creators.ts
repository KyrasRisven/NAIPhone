// ── Lustron: creators ───────────────────────────────────────────────────────
async function openLustronCreatorsManageModal(): Promise<void> {
    const data = await getLustronData();
    const ids = lustronSortCreatorIds(data);
    if (!ids.length) {
        api.v1.ui.toast("No Lustron creators.", { type: "info" });
        return;
    }
    let modal: any = null;
    const refreshModal = async () => {
        modal?.close();
        await openLustronCreatorsManageModal();
    };
    const rows: UIPart[] = ids.map(cid => {
        const creator = data.creators[cid];
        const name = creator?.name || cid;
        const subscribed = lustronCreatorIsActive(creator);
        const postCount = (creator?.posts || []).length;
        const subBtnStyle = {
            width: "90px", minWidth: "90px", maxWidth: "90px", flexShrink: "0",
            padding: "4px 8px", margin: "0", fontSize: "0.8em",
            textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center",
            color: "#ffffff",
            background: subscribed ? "rgba(20,40,100,0.55)" : "rgba(60,60,60,0.55)",
            border: subscribed ? "1px solid #3b5bdb" : "1px solid #888"
        };
        return api.v1.ui.part.row({
            id: `lustron-manage-row-${cid}`,
            style: { alignItems: "center", gap: "8px", margin: "0", padding: "4px 0" },
            content: [
                api.v1.ui.part.text({
                    text: name,
                    style: {
                        flexGrow: "1", margin: "0", textAlign: "left", minWidth: "0",
                        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap"
                    }
                }),
                api.v1.ui.part.button({
                    id: `lustron-manage-sub-${cid}`,
                    text: subscribed ? "unsubscribe" : "subscribe",
                    style: subBtnStyle,
                    callback: async () => {
                        await lustronSetCreatorActive(cid, !subscribed);
                        if (_currentScreen === "lustron") await renderLustronWindow();
                        await refreshModal();
                    }
                }),
                api.v1.ui.part.button({
                    id: `lustron-manage-clear-${cid}`,
                    text: "clear",
                    disabled: postCount === 0,
                    style: {
                        minWidth: "0", flexShrink: "0",
                        padding: "4px 8px", margin: "0", fontSize: "0.8em",
                        textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center",
                        color: "#ffffff",
                        background: "rgba(200,40,40,0.2)", border: "1px solid #c44",
                        opacity: postCount === 0 ? "0.45" : "1"
                    },
                    callback: async () => {
                        if (postCount === 0) return;
                        // 9.1.11: ask first, as "delete" does.
                        let confirmModal: any = null;
                        confirmModal = await navModalOpen({
                            title: "Clear Posts",
                            size: "small",
                            content: [
                                api.v1.ui.part.text({
                                    text: `Delete all ${postCount} posts of ${name}?`,
                                    style: { margin: "0 0 12px 0", textAlign: "center" }
                                }),
                                api.v1.ui.part.row({
                                    style: { justifyContent: "center", gap: "8px", margin: "0" },
                                    content: [
                                        api.v1.ui.part.button({
                                            text: "Cancel",
                                            style: { padding: "6px 14px", margin: "0" },
                                            callback: async () => { confirmModal?.close(); }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Clear",
                                            style: { padding: "6px 14px", margin: "0", background: "rgba(200,40,40,0.25)", border: "1px solid #c44" },
                                            callback: async () => {
                                                confirmModal?.close();
                                                await lustronClearCreatorPosts(cid);
                                                if (_currentScreen === "lustron") await renderLustronWindow();
                                                await refreshModal();
                                                api.v1.ui.toast(`Posts cleared for ${name}.`, { type: "success" });
                                            }
                                        })
                                    ]
                                })
                            ]
                        });
                    }
                }),
                api.v1.ui.part.button({
                    id: `lustron-manage-delete-${cid}`,
                    text: "delete",
                    style: { padding: "4px 10px", margin: "0", fontSize: "0.8em", background: "rgba(200,40,40,0.2)", border: "2px solid #c44" },
                    callback: async () => {
                        let confirmModal: any = null;
                        confirmModal = await navModalOpen({
                            title: "Delete Creator",
                            size: "small",
                            content: [
                                api.v1.ui.part.text({
                                    text: `Remove ${name} from Lustron?`,
                                    style: { margin: "0 0 12px 0", textAlign: "center" }
                                }),
                                api.v1.ui.part.row({
                                    style: { justifyContent: "center", gap: "8px", margin: "0" },
                                    content: [
                                        api.v1.ui.part.button({
                                            text: "Cancel",
                                            style: { padding: "6px 14px", margin: "0" },
                                            callback: async () => { confirmModal?.close(); }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Delete",
                                            style: { padding: "6px 14px", margin: "0", background: "rgba(200,40,40,0.25)", border: "1px solid #c44" },
                                            callback: async () => {
                                                confirmModal?.close();
                                                await lustronDeleteCreator(cid);
                                                modal?.close();
                                                if (_currentScreen === "lustron") await renderLustronWindow();
                                                api.v1.ui.toast(`${name} removed from Lustron.`, { type: "success" });
                                            }
                                        })
                                    ]
                                })
                            ]
                        });
                    }
                })
            ]
        });
    });
    modal = await navModalOpen({
        title: "Manage Lustron Creators",
        size: "small",
        content: [api.v1.ui.part.column({ id: "lustron-manage-list", style: { gap: "2px", maxHeight: "280px", overflowY: "auto" }, content: rows })]
    });
}

async function openLustronDebugModal(): Promise<void> {
    const ctx = (_lustronLastDebugContext || "").trim() || "(No generation context stored yet.)";
    await navModalOpen({
        title: "Lustron Debug Context",
        size: "medium",
        content: [
            api.v1.ui.part.text({
                text: ctx,
                style: {
                    fontFamily: "monospace",
                    fontSize: "0.8em",
                    whiteSpace: "pre-wrap",
                    lineHeight: "1.35",
                    maxHeight: "55vh",
                    overflowY: "auto",
                    border: "1px solid #333",
                    borderRadius: "6px",
                    padding: "10px",
                    margin: "0"
                }
            })
        ]
    });
}

async function openLustronSearchProfileModal(): Promise<void> {
    if (anyGenerationInProgress() || _lustronPendingCreatorId) return;
    const selectState = await getChatState();
    const lustronData = await getLustronData();
    const allEntries = await loreEntriesForContext();
    const characterSheets = await getCharacterSheets();
    const selectableContacts = selectState.contacts.filter(c =>
        !c.isGroup &&
        c.lorebookId !== selectState.currentPersonaId &&
        c.lorebookId !== PROTAGONIST_ID &&
        c.inContacts !== false &&
        !lustronData.creators[c.lorebookId]
    );
    if (!selectableContacts.length) {
        api.v1.ui.toast("No eligible contacts found.", { type: "warning" });
        return;
    }
    let selModal: any = null;
    const buttons: UIPart[] = selectableContacts.map(targetContact => api.v1.ui.part.button({
        id: `lustron-search-target-${targetContact.lorebookId}`,
        text: targetContact.displayName || targetContact.lorebookId,
        style: { width: "100%", border: "1px solid rgba(200,200,200,0.4)", borderRadius: "6px", margin: "0", padding: "4px 10px", textAlign: "left" },
        callback: async () => {
            if (anyGenerationInProgress()) return;
            // 9.1.6: the list shows everyone. The pick checks the age and says why it fails.
            const _luSources: AdultCheckSources = { sheets: characterSheets || {}, entries: allEntries || [] };
            if (!(await isContactKnownAdult(targetContact.lorebookId, _luSources))) {
                await adultBlockedToast("Lustron", targetContact.lorebookId, targetContact.displayName || targetContact.lorebookId, _luSources);
                return;
            }
            _isLustronBusy = true;
            _lustronPendingCreatorId = targetContact.lorebookId;
            selModal?.close();
            if (_currentScreen === "lustron") await renderLustronWindow();
            try {
                await lustronGenerateCreatorProfile(targetContact);
            } catch (e) {
                api.v1.ui.toast(`Search failed: ${String(e).slice(0, 120)}`, { type: "error" });
            } finally {
                _lustronPendingCreatorId = null;
                _isLustronBusy = false;
                if (_currentScreen === "lustron") await renderLustronWindow();
            }
        }
    }));
    selModal = await navModalOpen({
        title: "Search Profile",
        size: "small",
        content: [api.v1.ui.part.column({ id: "lustron-search-list", style: { gap: "4px", maxHeight: "240px", overflowY: "auto" }, content: buttons })]
    });
}

async function lustronClearCreatorPosts(creatorId: string): Promise<void> {
    const data = await getLustronData();
    const creator = data.creators[creatorId];
    if (!creator) return;
    const postIds = (creator.posts || []).map(p => p.id).filter(Boolean);
    creator.posts = [];
    data.creators[creatorId] = creator;
    await saveLustronData(data);
    if (postIds.length) {
        const storage = await getImageRequestsByCategory();
        let dirty = false;
        for (const pid of postIds) {
            if (storage.lustron?.[pid]) {
                delete storage.lustron[pid];
                dirty = true;
            }
            if (_imageRequestCategoryIndex[pid] === "lustron") delete _imageRequestCategoryIndex[pid];
        }
        if (dirty) await saveImageRequestsByCategory(storage);
    }
}

async function lustronDeleteCreator(creatorId: string): Promise<void> {
    const data = await getLustronData();
    const creator = data.creators[creatorId];
    if (!creator) return;
    const postIds = (creator.posts || []).map(p => p.id).filter(Boolean);
    delete data.creators[creatorId];
    await saveLustronData(data);

    const storage = await getImageRequestsByCategory();
    let dirty = false;
    for (const pid of postIds) {
        if (storage.lustron?.[pid]) {
            delete storage.lustron[pid];
            dirty = true;
        }
        if (_imageRequestCategoryIndex[pid] === "lustron") delete _imageRequestCategoryIndex[pid];
    }
    if (dirty) await saveImageRequestsByCategory(storage);

    if (_lustronActiveCreatorId === creatorId) {
        _lustronActiveCreatorId = lustronSortCreatorIds(data)[0] || null;
    }
}

async function lustronSetCreatorActive(creatorId: string, active: boolean): Promise<void> {
    const data = await getLustronData();
    const creator = data.creators[creatorId];
    if (!creator) return;
    creator.active = active;
    data.creators[creatorId] = creator;
    await saveLustronData(data);
}

