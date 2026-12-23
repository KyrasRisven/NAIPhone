// ── Bloomr: browse screen ───────────────────────────────────────────────────

// Handles Bloomr heart adoration: checks/creates chat, validates message history, adds system message
// 8.71.0: one way for 💗 and 📩 to make sure the character is a real contact:
// a hidden (deleted) contact comes back, a new one is built in full.
async function ensureContactFromBloomr(state: ChatStorage, contactId: string): Promise<ChatContact | null> {
    let c = state.contacts.find(x => x.lorebookId === contactId) || null;
    if (c) {
        if ((c as any).inContacts === false) (c as any).inContacts = true;
        return c;
    }
    const ent = (await api.v1.lorebook.entries()).find(e => e.id === contactId);
    if (!ent) return null;
    c = buildNewContactFromLorebookEntry(ent as any);
    (c as any).inContacts = true;
    state.contacts.push(c);
    return c;
}

async function handleBloomrHeartAdoration(contactId: string): Promise<void> {
    const state = await getChatState();
    if (contactId === state.currentPersonaId || contactId === PROTAGONIST_ID) return;   // 8.71.0: not yourself
    const _hadContact = state.contacts.find(c => c.lorebookId === contactId);
    const _wasHidden = !!_hadContact && (_hadContact as any).inContacts === false;
    if (_wasHidden) (_hadContact as any).inContacts = true;
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    let adoredCharId = (contact?.charId || "").trim();
    const personaName = await resolveContextName(state.currentPersonaId);
    const threadId = getThreadId(state.currentPersonaId, contactId, false);
    const thread = state.threads[threadId];

    let needsRealismEnable = false;
    if (!contact) {
        const allEnts = await api.v1.lorebook.entries();
        const entry = allEnts.find(e => e.id === contactId);
        if (entry) {
            const _built = await ensureContactFromBloomr(state, contactId);
            adoredCharId = (_built?.charId || "").trim() || cleanNameForContext(entry.displayName || "Unknown") || String(entry.displayName || "Unknown");
            const _trNew = ensureThreadRealismDefaults(state, threadId);
            _trNew.realismEnabled = true;
            needsRealismEnable = false;
        } else {
            return; // entry not found
        }
    } else {
        // Contact exists; check thread and last message
        if (!thread || thread.length === 0) {
            needsRealismEnable = !isThreadRealismEnabled(state, threadId);
        } else {
            // Check if last message starts with 💗 (ignoring brackets and spaces)
            const lastMsg = thread[thread.length - 1];
            const lastText = getActiveMsgText(lastMsg).replace(/[\[\]\s]/g, "");
            if (lastText.startsWith("💗")) {
                if (_wasHidden) await saveChatState(state);   // 9.1.11: the deleted contact comes back
                return; // already adored recently, skip
            }
        }
    }

    if (!adoredCharId) {
        const resolved = await resolveContextName(contactId);
        adoredCharId = cleanNameForContext(resolved) || resolved || contactId;
    }

    // Add system message
    const adorationMsg: ChatMessage = {
        id: api.v1.uuid(),
        senderId: SYSTEM_ID,
        text: `[ 💗 ${personaName} just adored ${adoredCharId}'s Bloomr Dating App profile ]`,
        timestamp: Date.now(),
        displayTime: state.virtualClock.enabled ? formatClockTime(state.virtualClock) : undefined
    };

    if (!state.threads[threadId]) {
        state.threads[threadId] = [];
    }
    state.threads[threadId].push(adorationMsg);

    if (needsRealismEnable) {
        const _tr = ensureThreadRealismDefaults(state, threadId);
        _tr.realismEnabled = true;
    }

    await saveChatState(state);
}

function formatBloomrMyProfile(personaName: string, p: BloomrMyProfile, age: number | null): string {
    const lines = [`[ ${personaName}'s Bloomr Dating App Profile ]`];
    const id = [p.name, age ? String(age) : "", p.sex, p.location].map(x => String(x || "").trim()).filter(Boolean);
    if (id.length) lines.push(id.join(", "));
    if (p.bio.trim()) lines.push(`\u201e${p.bio.trim()}\u201c`);
    if (p.interests.length) lines.push(`Interests: ${p.interests.join(", ")}`);
    if (p.lookingFor.trim()) lines.push(`Looking for: ${p.lookingFor.trim()}`);
    return lines.join("\n");
}
async function openBloomrMyProfileModal(): Promise<void> {
    const state = await getChatState();
    const pid = state.currentPersonaId;
    const pname = await resolveDisplayName(pid);
    const all = await getBloomrMyProfiles();
    const cur: any = all[pid] || {};
    const d: any = {
        name: String(cur.name || pname || ""), sex: String(cur.sex || ""),
        location: String(cur.location || ""), interests: Array.isArray(cur.interests) ? cur.interests.join(", ") : "",
        bio: String(cur.bio || ""), lookingFor: String(cur.lookingFor || "")
    };
    let handle: any = null;
    const field = (label: string, key: string, multi = false) => [
        api.v1.ui.part.text({ text: label, style: { fontSize: "0.75em", opacity: "0.7", margin: "6px 0 2px" } }),
        multi
            ? api.v1.ui.part.multilineTextInput({ initialValue: d[key], onChange: (v: string) => { d[key] = v; }, style: { width: "100%", minHeight: "90px", resize: "none", margin: "0" } })
            : api.v1.ui.part.textInput({ initialValue: d[key], onChange: (v: string) => { d[key] = v; }, style: { width: "100%", margin: "0", padding: "6px 8px" } })
    ];
    handle = await navModalOpen({
        title: `My Bloomr profile (${pname})`, size: "small",
        content: [
            api.v1.ui.part.text({ text: "Characters who text you out of the blue may have seen this, and message you because of it.", style: { fontSize: "0.75em", opacity: "0.7", margin: "0 0 4px" } }),
            ...field("Name", "name"), ...field("Sex", "sex"), ...field("Location", "location"),
            ...field("Interests (comma separated)", "interests"), ...field("Bio", "bio", true), ...field("Looking for", "lookingFor"),
            api.v1.ui.part.row({
                style: { gap: "8px", margin: "12px 0 0" },
                content: [
                    api.v1.ui.part.button({ text: "Delete", style: { flex: "1", padding: "8px" }, callback: async () => {
                        const fresh = await getBloomrMyProfiles(); delete fresh[pid];
                        await guardedStoryStorageSet(STORAGE_KEY_BLOOMR_MINE, fresh); handle?.close();
                    } }),
                    api.v1.ui.part.button({ text: "Save", style: { flex: "2", padding: "8px", fontWeight: "bold" }, callback: async () => {
                        if (!(await isContactKnownAdult(pid))) { await adultBlockedToast("Bloomr", pid, pname); return; }
                        const fresh = await getBloomrMyProfiles();
                        fresh[pid] = {
                            name: d.name.trim(), sex: d.sex.trim(), location: d.location.trim(),
                            interests: d.interests.split(",").map((x: string) => x.trim()).filter(Boolean).slice(0, 20),
                            bio: d.bio.trim().slice(0, 1200), lookingFor: d.lookingFor.trim().slice(0, 300)
                        };
                        await guardedStoryStorageSet(STORAGE_KEY_BLOOMR_MINE, fresh);
                        api.v1.ui.toast("Profile saved.", { type: "success" });
                        handle?.close();
                    } })
                ]
            })
        ]
    });
}

async function openBloomrEditProfileModal(lorebookId: string): Promise<void> {
    const data = await getBloomrData();
    const p: any = data[lorebookId];
    if (!p) { api.v1.ui.toast("Profile not found.", { type: "error" }); return; }
    const draft: any = {
        name: String(p.name || ""),
        sex: String(p.sex || ""),
        location: String(p.location || ""),
        interests: Array.isArray(p.interests) ? p.interests.join(", ") : String(p.interests || ""),
        bio: String(p.bio || ""),
        image: String(p.image || "")
    };
    let handle: any = null;
    const field = (label: string, key: string, multi = false) => [
        api.v1.ui.part.text({ text: label, style: { fontSize: "0.75em", opacity: "0.7", margin: "6px 0 2px" } }),
        multi
            ? api.v1.ui.part.multilineTextInput({ initialValue: draft[key], onChange: (v: string) => { draft[key] = v; }, style: { width: "100%", minHeight: "110px", resize: "none", margin: "0" } })
            : api.v1.ui.part.textInput({ initialValue: draft[key], onChange: (v: string) => { draft[key] = v; }, style: { width: "100%", margin: "0", padding: "6px 8px" } })
    ];
    handle = await navModalOpen({
        title: "Edit profile", size: "small",
        content: [
            ...field("Name", "name"),
            ...field("Sex", "sex"),
            ...field("Location", "location"),
            ...field("Interests (comma separated)", "interests"),
            ...field("Bio", "bio", true),
            // 8.74.0: the photo prompt can be read and changed here. A changed
            // prompt takes a new photo.
            ...field("Photo prompt", "image", true),
            api.v1.ui.part.row({
                style: { gap: "8px", margin: "12px 0 0" },
                content: [
                    api.v1.ui.part.button({ text: "Cancel", style: { flex: "1", padding: "8px" }, callback: async () => { handle?.close(); } }),
                    api.v1.ui.part.button({
                        text: "Save", style: { flex: "2", padding: "8px", fontWeight: "bold" },
                        callback: async () => {
                            const fresh = await getBloomrData();
                            const cur: any = fresh[lorebookId];
                            if (!cur) { handle?.close(); return; }
                            fresh[lorebookId] = {
                                ...cur,
                                name: draft.name.trim() || cur.name,
                                sex: draft.sex.trim() || "n/a",
                                location: draft.location.trim() || "n/a",
                                interests: draft.interests.split(",").map((x: string) => x.trim()).filter(Boolean),
                                bio: draft.bio.trim() || cur.bio
                            };
                            const _newImg = String(draft.image || "").trim();
                            if (_newImg && _newImg !== String(cur.image || "").trim()) {
                                const newImageId = api.v1.uuid();
                                const _cs = await getChatState();
                                const _snd = _cs.contacts.find((c: any) => c.lorebookId === lorebookId) || null;
                                try {
                                    await upsertImgRequest(newImageId, _newImg, 'S', true, false, _snd, { sourceApp: "bloomr", fallbackCharName: fresh[lorebookId].name, preciseReferenceContactIds: [lorebookId] });
                                    fresh[lorebookId].image = _newImg;
                                    fresh[lorebookId].imageId = newImageId;
                                } catch (e) { api.v1.error("[Bloomr] could not update the photo prompt", e); }
                            }
                            await saveBloomrData(fresh);
                            try { await pruneOrphanImageRequests(); } catch {}
                            handle?.close();
                            await renderBloomrProfileView(lorebookId, false);
                        }
                    })
                ]
            })
        ]
    });
}

// 8.71.0: the profile on screen, so a redraw stays on it.
let _bloomrActiveBrowseId: string | null = null;
// 9.1.11: after a generation. Only when Bloomr is still open, and on the profile that the player looks at.
async function redrawBloomrIfOpen(lorebookId: string): Promise<void> {
    if (_currentScreen === "bloomr") await renderBloomrProfileView(lorebookId, false);
    else if (_currentScreen === "bloomr_browse") await renderBloomrProfileView(_bloomrActiveBrowseId || lorebookId, false);
}
let _bloomrLastCountedId: string | null = null;
async function renderBloomrProfileView(lorebookId: string, countView: boolean = true): Promise<void> {
    const bloomrData = await getBloomrData();
    // 8.36.0: the download button regenerates a missing PNG; it needs the model.
    const _bloomrBrowseModel = (await resolveImageModel(null)).model;
    // 8.71.0: never your own profile (you would like and text yourself).
    const _bpPersona = (await getChatState()).currentPersonaId;
    // 9.1.6: hide old profiles of contacts that are not known adults.
    const _bpSources = await loadAdultCheckSources();
    const profileIds: string[] = [];
    for (const id of Object.keys(bloomrData)) {
        if (id !== _bpPersona && id !== PROTAGONIST_ID && await isContactKnownAdult(id, _bpSources)) profileIds.push(id);
    }
    if (profileIds.length === 0) {
        if (Object.keys(bloomrData).some(id => id !== _bpPersona && id !== PROTAGONIST_ID)) {
            api.v1.ui.toast(`No profile to show: each character with a profile is under 18 or has no clear age. Enter the age in their character sheet, or write "Age: N" on its own line in their lorebook entry. For adult characters with an unknown, ageless, or non-standard age, tick "Treat as adult" on their character sheet.`, { type: "warning" });
        }
        _bloomrActiveBrowseId = null; await renderPhoneBloomr(); return;
    }

    let idx = profileIds.indexOf(lorebookId);
    if (idx < 0) idx = 0;
    const currentId = profileIds[idx];
    _bloomrActiveBrowseId = currentId;
    const profile = bloomrData[currentId] || {};
    // 8.71.0: a view counts when you arrive at a profile, not on every redraw
    // (liking, editing or closing a menu used to add views each time).
    if (countView && (_bloomrLastCountedId !== currentId || _currentScreen !== "bloomr_browse")) {
        const basePopularity = Number(profile.popularity) || 0;
        let popularityBoost = 1;
        if (Math.random() < 0.3) popularityBoost += 1 + Math.floor(Math.random() * 3);
        if (Math.random() < 0.3) popularityBoost += 1 + Math.floor(Math.random() * 5);
        bloomrData[currentId] = { ...profile, popularity: basePopularity + popularityBoost };
        await saveBloomrData(bloomrData);
        _bloomrLastCountedId = currentId;
    }
    const liveProfile = bloomrData[currentId] || {};
    const liveAge = await getContactKnownAge(currentId);
    const hasPrev = idx > 0;
    const hasNext = idx < profileIds.length - 1;
    const prevId = hasPrev ? profileIds[idx - 1] : "";
    const nextId = hasNext ? profileIds[idx + 1] : "";

    const chatState = await getChatState();
    const contact = chatState.contacts.find((c: any) => c.lorebookId === currentId);
    const avatarSrc = contact?.avatar || null;

    const imgRequests = await getImageRequests() as Record<string, any> || {};
    // 8.71.0: picture settings and "no references" go to the bridge with each profile.
    const _bloomrMetaExtras: Record<string, Record<string, any>> = {};
    for (const _mid of [currentId, prevId, nextId].filter(Boolean)) {
        const _iid = String((bloomrData as any)[_mid as string]?.imageId || "");
        if (_iid && imgRequests[_iid]) { try { _bloomrMetaExtras[_iid] = await imageRequestMetaExtras(imgRequests[_iid]); } catch {} }
    }
    const imageId: string = liveProfile.imageId || "";
    const imgReqData = imageId ? (imgRequests[imageId] || null) : null;

    const placeholderSrc = avatarSrc || buildBloomrBackgroundImage();

    const _bloomrEdit = await getSocialEditMode();
    const [statusStrip] = await buildPhoneStatusBar({
        showClock: true,
        showHome: true,
        extraRight: [
            ...(_bloomrEdit ? [api.v1.ui.part.button({
                iconId: "pen-tool", text: "",
                style: { width: "20px", minWidth: "20px", height: "20px", padding: "0", border: "none", background: "transparent", opacity: "0.85", display: "flex", alignItems: "center", justifyContent: "center" },
                callback: async () => { await openBloomrEditProfileModal(currentId); }
            })] : []),
            api.v1.ui.part.button({
                iconId: "arrow-left", text: "",
                style: { width: "20px", minWidth: "20px", height: "20px", padding: "0", border: "none", background: "transparent", opacity: "0.75", display: "flex", alignItems: "center", justifyContent: "center" },
                callback: async () => { await renderPhoneBloomr(); }
            })
        ],
        onRefresh: () => renderBloomrProfileView(currentId, false)
    });

    const interests: string[] = Array.isArray(liveProfile.interests)
        ? liveProfile.interests
            .map((s: string) => (s || "").trim())
            .filter(Boolean)
        : (typeof liveProfile.interests === "string" ? liveProfile.interests : "")
            .split(",")
            .map((s: string) => s.trim())
            .filter(Boolean);
    const sexLabel = liveProfile.sex === "male" ? "♂️" : liveProfile.sex === "female" ? "♀️" : "";
    const matchesList = _normalizeBloomrMatches((liveProfile as any).matches);
    const matchesCount = matchesList.length;

    const interestParts: UIPart[] = interests.map((i: string) =>
        api.v1.ui.part.text({
            text: i.length > 0 ? `${i.charAt(0).toUpperCase()}${i.slice(1)}` : i,
            style: {
                background: "#ffe4f0", border: "1px solid #c97fb0", color: "#8b1a5a",
                borderRadius: "12px", padding: "2px 10px", fontSize: "0.75em",
                margin: "0", display: "inline-block", fontWeight: "bold"
            }
        })
    );

    _currentScreen = "bloomr_browse";
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: "📱 Bloomr",
        defaultWidth: 380, defaultHeight: 600, resizable: true,
        content: [
            api.v1.ui.part.column({
                style: { height: "100%", display: "flex", flexDirection: "column", position: "relative", overflow: "hidden" },
                content: [
                    api.v1.ui.part.column({ style: { flexShrink: "0" }, content: [statusStrip] }),
                    // Image area
                    api.v1.ui.part.box({
                        id: `bloomr_browse_view_img_${currentId}`,
                        style: {
                            position: "relative", flexGrow: "1", flexShrink: "1", width: "100%",
                            minHeight: "80px", overflow: "hidden", background: "white",
                            display: "flex", margin: "0", padding: "0", border: "none", borderRadius: "0", zIndex: "10"
                        },
                        content: [
                            api.v1.ui.part.image({
                                src: placeholderSrc,
                                style: {
                                    width: "100%", height: "100%", objectFit: "cover", display: "block", flexShrink: "0",
                                    margin: "0", padding: "0", border: "none", borderRadius: "0"
                                }
                            }),
                            // Prev nav overlay
                            ...(hasPrev ? [api.v1.ui.part.button({
                                id: `bloomr-browse-prev-btn-${currentId}`,
                                iconId: "chevron-left",
                                text: "",
                                style: {
                                    position: "absolute", left: "0", top: "0", bottom: "0",
                                    width: "42px", minWidth: "42px", height: "100%",
                                    background: "transparent", border: "none", color: "white",
                                    fontSize: "1.8em", zIndex: "5", display: "flex", alignItems: "center", justifyContent: "center",
                                    lineHeight: "1", padding: "0", borderRadius: "0", margin: "0"
                                },
                                callback: async () => renderBloomrProfileView(profileIds[idx - 1])
                            })] : []),
                            // Next nav overlay
                            ...(hasNext ? [api.v1.ui.part.button({
                                id: `bloomr-browse-next-btn-${currentId}`,
                                iconId: "chevron-right",
                                text: "",
                                style: {
                                    position: "absolute", right: "0", top: "0", bottom: "0",
                                    width: "42px", minWidth: "42px", height: "100%",
                                    background: "transparent", border: "none", color: "white",
                                    fontSize: "1.8em", zIndex: "5", display: "flex", alignItems: "center", justifyContent: "center",
                                    lineHeight: "1", padding: "0", borderRadius: "0", margin: "0"
                                },
                                callback: async () => renderBloomrProfileView(profileIds[idx + 1])
                            })] : []),
                            api.v1.ui.part.button({
                                id: `bloomr-browse-dl-btn-${currentId}`,
                                iconId: "download",
                                text: "",
                                style: {
                                    position: "absolute", left: "0", right: "0", bottom: "0",
                                    height: "42px", minWidth: "100%",
                                    background: "transparent", border: "none", color: "white",
                                    zIndex: "4", display: "flex", alignItems: "flex-start", justifyContent: "center",
                                    padding: "0", margin: "0", borderRadius: "0", opacity: "0.4"
                                },
                                callback: async () => {
                                    const cleanPrompt = String((imgReqData?.prompt || liveProfile.image || "")).trim();
                                    if (!cleanPrompt) {
                                        api.v1.ui.toast("Prompt unavailable for this image.", { type: "warning" });
                                        return;
                                    }
                                    await openAttachmentPromptPreviewModal(cleanPrompt);
                                }
                            }),
                            api.v1.ui.part.button({
                                iconId: "eye",
                                text: String(liveProfile.popularity ?? "?"),
                                disabled: true,
                                style: {
                                    position: "absolute", bottom: "24px", left: "10px",
                                    background: "rgba(0,0,0,0.42)", color: "white",
                                    borderRadius: "8px", padding: "2px 8px", fontSize: "0.75em",
                                    zIndex: "5", border: "none", opacity: "1"
                                },
                                callback: async () => {}
                            }),
                            ...(matchesCount > 0 ? [api.v1.ui.part.button({
                                iconId: "heart",
                                text: String(matchesCount),
                                style: {
                                    position: "absolute", bottom: "54px", left: "10px",
                                    background: "rgba(0,0,0,0.42)", color: "white",
                                    borderRadius: "8px", padding: "2px 8px", fontSize: "0.75em",
                                    zIndex: "5", border: "none", opacity: "1"
                                },
                                callback: async () => { await openBloomrMatchesModal(currentId); }
                            })] : []),
                            // Counter
                            api.v1.ui.part.text({
                                text: `${idx + 1} / ${profileIds.length}`,
                                style: {
                                    position: "absolute", bottom: "24px", right: "10px",
                                    background: "rgba(0,0,0,0.42)", color: "white",
                                    borderRadius: "8px", padding: "2px 8px", fontSize: "0.75em",
                                    zIndex: "5"
                                }
                            })
                        ]
                    }),
                    ...Array.from(new Set([currentId, prevId, nextId].filter(Boolean))).flatMap((metaId) => {
                        const p = bloomrData[metaId] || {};
                        const pImageId: string = p.imageId || "";
                        if (!pImageId) return [];
                        const pReqData = imgRequests[pImageId] || null;
                        const pExtras = _bloomrMetaExtras[pImageId] || {};
                        return [api.v1.ui.part.box({
                            id: `bloomr_browse_view_data_${metaId}`,
                            style: { width: "0px", height: "0px", overflow: "hidden", position: "absolute", opacity: "0", top: "0", left: "0" },
                            content: [api.v1.ui.part.text({ text: JSON.stringify({ imageId: pImageId, model: _bloomrBrowseModel, ...(pReqData || {}), ...pExtras }), style: { fontSize: "0px" } })]
                        })];
                    }),
                    // White card
                    api.v1.ui.part.box({
                        style: {
                            // 8.74.0: capped, so a long bio scrolls instead of pushing the buttons off screen
                            flexGrow: "0", flexShrink: "0", minHeight: "0", maxHeight: "52%",
                            background: "white", borderRadius: "24px 24px 0 0",
                            marginTop: "-24px", marginBottom: "0", overflow: "hidden", border: "0",
                            boxShadow: "0 -8px 18px rgba(0,0,0,0.14)", zIndex: "40",
                            display: "flex", flexDirection: "column"
                        },
                        content: [
                            // Content
                            api.v1.ui.part.column({
                                style: {
                                    overflow: "auto", flexGrow: "1", minHeight: "0",
                                    padding: "18px 16px 0", gap: "6px", alignItems: "flex-start"
                                },
                                content: [
                                    api.v1.ui.part.text({
                                        text: `${liveProfile.name || ""}${liveAge ? `, ${liveAge}` : ""}${sexLabel ? ` ${sexLabel}` : ""}`,
                                        style: { color: "#111", fontSize: "1.275em", fontWeight: "bold", margin: "0", lineHeight: "0.6" }
                                    }),
                                    api.v1.ui.part.row({
                                        style: { alignItems: "center", gap: "4px", padding: "0", background: "transparent" },
                                        content: [
                                            api.v1.ui.part.button({
                                                iconId: "map-pin", text: "",
                                                disabled: true,
                                                style: { background: "transparent", border: "none", color: "#888", fontSize: "0.95em", padding: "0", width: "16px", minWidth: "16px", height: "16px", cursor: "default", pointerEvents: "none", opacity: "0.7", display: "flex", alignItems: "center", justifyContent: "center" },
                                                callback: async () => {}
                                            }),
                                            api.v1.ui.part.text({ text: String(liveProfile.location || "n/a"), style: { color: "#888", fontSize: "1em", margin: "0" } })
                                        ]
                                    }),
                                    ...(liveProfile.bio ? [api.v1.ui.part.text({
                                        text: liveProfile.bio,
                                        style: { color: "#111", fontSize: "0.9em", margin: "0", whiteSpace: "pre-wrap", lineHeight: "1.45", fontStyle: "italic" }
                                    })] : []),
                                    ...(interests.length > 0 ? [
                                        api.v1.ui.part.text({
                                            text: "Interests",
                                            style: { color: "#111", fontSize: "1em", fontWeight: "bold", margin: "0" }
                                        }),
                                        api.v1.ui.part.row({
                                            style: { flexWrap: "wrap", gap: "6px", background: "transparent", border: "none", padding: "0", justifyContent: "flex-start", alignItems: "flex-start" },
                                            content: interestParts
                                        })
                                    ] : [])
                                ]
                            }),
                            // Bottom action bar
                            api.v1.ui.part.row({
                                style: {
                                    position: "relative", left: "0", right: "0", bottom: "0",
                                    minHeight: "64px", background: "white",
                                    display: "flex", alignItems: "center", justifyContent: "center",
                                    gap: "12px", padding: "0", marginBottom: "0",
                                    border: "0", flexShrink: "0"
                                },
                                content: [
                                    api.v1.ui.part.button({
                                        id: `bloomr-browse-x-btn-${currentId}`,
                                        text: "❌",
                                        style: {
                                            width: "48px", height: "48px", minWidth: "48px", borderRadius: "50%",
                                            background: "white", border: "1px solid #ddd",
                                            fontSize: "1.2em",
                                            padding: "0", display: "flex", alignItems: "center", justifyContent: "center"
                                        },
                                        callback: async () => { await openBloomrProfileActionModal(currentId); }
                                    }),
                                    api.v1.ui.part.button({
                                        id: `bloomr-browse-heart-btn-${currentId}`,
                                        text: "💗",
                                        // 8.74.0: a liked profile shows it (deeper colour, gold ring).
                                        style: {
                                            width: "64px", height: "64px", minWidth: "64px", borderRadius: "50%",
                                            background: liveProfile.liked ? "#d6336c" : "#ff6699",
                                            border: liveProfile.liked ? "3px solid #ffd43b" : "none", fontSize: "2em",
                                            padding: "0", display: "flex", alignItems: "center", justifyContent: "center",
                                            boxShadow: liveProfile.liked ? "0 0 12px rgba(255,212,59,0.6)" : "0 2px 8px rgba(255,102,153,0.38)"
                                        },
                                        callback: async () => {
                                            // Update liked status
                                            const profileState = bloomrData[currentId] || {};
                                            const wasLiked = !!profileState.liked;
                                            bloomrData[currentId] = { ...profileState, liked: !wasLiked };
                                            await saveBloomrData(bloomrData);

                                            // Handle heart adoration logic (chat creation, system message)
                                            if (!wasLiked) {
                                                await handleBloomrHeartAdoration(currentId);
                                            }

                                            if (!wasLiked && canActInTimeHold(currentId) && Math.random() < 0.3) {
                                                await generateChatReply(
                                                    currentId,
                                                    null,
                                                    false,
                                                    false,
                                                    undefined,
                                                    async (cid) => { await setNewMessageNotice(cid); }
                                                );
                                            }

                                            if (_currentScreen === "bloomr_browse") await redrawBloomrIfOpen(currentId);
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        id: `bloomr-browse-mail-btn-${currentId}`,
                                        text: "📩",
                                        style: {
                                            width: "48px", height: "48px", minWidth: "48px", borderRadius: "50%",
                                            background: "white", border: "1px solid #ddd", fontSize: "1.2em",
                                            padding: "0", display: "flex", alignItems: "center", justifyContent: "center"
                                        },
                                        callback: async () => {
                                            // Ensure contact exists before opening chat
                                            const _mailState = await getChatState();
                                            if (currentId === _mailState.currentPersonaId || currentId === PROTAGONIST_ID) {
                                                api.v1.ui.toast("That's you.", { type: "info" });
                                                return;
                                            }
                                            const _mailContact = _mailState.contacts.find(c => c.lorebookId === currentId);
                                            if (_mailContact && (_mailContact as any).inContacts === false) {
                                                (_mailContact as any).inContacts = true;   // 8.71.0: a deleted contact shows again
                                                await saveChatState(_mailState);
                                            }
                                            if (!_mailContact) {
                                                const _allEnts = await api.v1.lorebook.entries();
                                                const _ent = _allEnts.find(e => e.id === currentId);
                                                if (_ent) {
                                                    await ensureContactFromBloomr(_mailState, currentId);
                                                    const _mailTid = getThreadId(_mailState.currentPersonaId, currentId, false);
                                                    const _mailTr = ensureThreadRealismDefaults(_mailState, _mailTid);
                                                    _mailTr.realismEnabled = true;
                                                    await saveChatState(_mailState);
                                                }
                                            }
                                            await renderChatWindow(currentId, false);
                                        }
                                    })
                                ]
                            })
                        ]
                    })
                ]
            })
        ]
    });
    currentWindowId = "chat-sim-main-window";
}

// Renders the Bloomr dating app screen.
async function renderPhoneBloomr(): Promise<void> {
    const bloomrBg = buildBloomrBackgroundImage();
    const bloomrData = await getBloomrData();
    const isEmpty = Object.keys(bloomrData).length === 0;
    const slogan = BLOOMR_SLOGANS[api.v1.random.int(0, BLOOMR_SLOGANS.length - 1)];
    const sloganRotate = `${api.v1.random.int(-5, 5)}deg`;

    const _bloomrLastChatBtn = await buildLastConversationShortcutButton();
    const _bloomrMineBtn = api.v1.ui.part.button({
        iconId: "user", text: "",
        style: { width: "20px", minWidth: "20px", height: "20px", padding: "0", border: "none", background: "transparent", opacity: "0.85", display: "flex", alignItems: "center", justifyContent: "center" },
        callback: async () => { await openBloomrMyProfileModal(); }
    });
    const [statusStrip] = await buildPhoneStatusBar({
        showClock: true,
        showHome: true,
        extraRight: _bloomrLastChatBtn ? [_bloomrMineBtn, _bloomrLastChatBtn] : [_bloomrMineBtn],
        onRefresh: () => renderPhoneBloomr()
    });

    // Progress bar SVG
    const progressFraction = _bloomrGeneratingTotal > 0
        ? Math.min(1, _bloomrGeneratingCurrent / _bloomrGeneratingTotal)
        : 0;
    const progressSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="14" viewBox="0 0 240 14"><rect width="240" height="14" rx="7" fill="rgba(255,255,255,0.25)"/><rect width="${Math.round(240 * progressFraction)}" height="14" rx="7" fill="rgba(255,255,255,0.85)"/></svg>`;
    const progressBarSrc = `data:image/svg+xml,${encodeURIComponent(progressSvg)}`;

    const overlayActive = _bloomrGenerating || _bloomrAwaitFinish;
    const _bloomrOverlayExtras: Record<string, Record<string, any>> = {};
    if (overlayActive) {
        for (const _lid of _bloomrSelectedLorebookIds) {
            const _iid = _bloomrImageByLorebook[_lid];
            if (_iid && _bloomrImageReqById[_iid])
                _bloomrOverlayExtras[_iid] = await imageRequestMetaExtras(_bloomrImageReqById[_iid]);
        }
    }
    const overlayContent: UIPart[] = overlayActive ? [
        api.v1.ui.part.column({
            style: {
                position: "absolute", top: "0", left: "0", width: "100%", height: "100%",
                zIndex: "200",
                background: "transparent",
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                gap: "12px"
            },
            content: [
                api.v1.ui.part.image({
                    src: bloomrBg,
                    style: {
                        position: "absolute", top: "0", left: "0", width: "100%", height: "100%",
                        objectFit: "cover", pointerEvents: "none", zIndex: "0"
                    }
                }),
                api.v1.ui.part.text({
                    text: "Generating profiles, it may take a while.\nPlease, do not interrupt the process.",
                    style: { color: "white", fontSize: "1em", textAlign: "center", lineHeight: "1.5", margin: "0", zIndex: "1" }
                }),
                api.v1.ui.part.image({
                    src: progressBarSrc,
                    style: { width: "240px", height: "14px", zIndex: "1" }
                }),
                api.v1.ui.part.text({
                    id: "bloomr-progress-label",
                    text: `${_bloomrGeneratingCurrent}/${_bloomrGeneratingTotal}`,
                    style: { color: "rgba(255,255,255,0.9)", fontSize: "1.6em", margin: "0", zIndex: "1" }
                }),
                api.v1.ui.part.row({
                    style: { display: "flex", flexWrap: "wrap", gap: "16px", margin: "0 32px", padding: "0", background: "transparent", justifyContent: "center", zIndex: "1" },
                    content: _bloomrSelectedLorebookIds.map((lorebookId) => {
                        const imageId = _bloomrImageByLorebook[lorebookId];
                        const reqMeta = imageId ? (_bloomrImageReqById[imageId] || null) : null;
                        const isReady = _bloomrProfileReadyIds.has(lorebookId);
                        return api.v1.ui.part.box({
                            id: `bloomr_profile_status_${lorebookId}`,
                            style: {
                                width: "16px",
                                height: "16px",
                                minWidth: "16px",
                                minHeight: "16px",
                                margin: "0",
                                padding: "0",
                                border: "none",
                                background: isReady ? "#ffffff" : "#727c90"
                            },
                            content: imageId ? [
                                api.v1.ui.part.box({
                                    id: `bloomr_image_status_${imageId}`,
                                    style: { width: "0px", height: "0px", margin: "0", padding: "0", overflow: "hidden", opacity: "0" },
                                    content: []
                                }),
                                api.v1.ui.part.box({
                                    id: `bloomr_image_meta_${imageId}`,
                                    style: { width: "0px", height: "0px", margin: "0", padding: "0", overflow: "hidden", opacity: "0" },
                                    content: [api.v1.ui.part.text({ text: JSON.stringify({ lorebookId, ...(reqMeta || {}), ...(_bloomrOverlayExtras[imageId] || { }) }), style: { fontSize: "0px" } })]
                                })
                            ] : []
                        });
                    })
                }),
            ]
        })
    ] : [];

    const finishBtnPart = api.v1.ui.part.button({
        id: "bloomr-finish-btn",
        text: "FINISH",
        disabled: !_bloomrAwaitFinish,
        style: {
            position: "absolute", bottom: "24px", left: "50%", transform: "translateX(-50%)",
            width: "180px", height: "38px", borderRadius: "20px",
            background: "#ffffff33", color: "#ffffff",
            border: "1px solid rgba(255,255,255,0.6)",
            fontWeight: "bold", letterSpacing: "0.4px", zIndex: "210",
            display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center"
        },
        callback: async () => {
            if (!_bloomrAwaitFinish) return;
            _bloomrAwaitFinish = false;
            await renderPhoneBloomr();
        }
    });

    const finishMetaPart = api.v1.ui.part.box({
        id: "bloomr_finish_meta",
        style: { width: "0px", height: "0px", margin: "0", padding: "0", overflow: "hidden", opacity: "0" },
        content: [api.v1.ui.part.text({
            text: JSON.stringify({ total: _bloomrGeneratingTotal, current: _bloomrGeneratingCurrent, awaitFinish: _bloomrAwaitFinish, generating: _bloomrGenerating }),
            style: { fontSize: "0px" }
        })]
    });

    // Persistent queue payload for TM Bridge (survives overlay close / page refresh).
    const _bloomrImgReqsForQueue = await getImageRequests() as Record<string, any> || {};
    const _bloomrPendingQueue: Record<string, any>[] = [];
    for (const [lorebookId, profile] of Object.entries(bloomrData)) {
        const imageId = (profile as any)?.imageId;
        if (!imageId) continue;
        const req = _bloomrImgReqsForQueue[imageId];
        if (!req?.seed || !req?.prompt) continue;
        _bloomrPendingQueue.push({
            imageId,
            lorebookId,
            prompt: req.prompt,
            negative: req.negative || "",
            seed: req.seed,
            width: req.width || 512,
            height: req.height || 768,
            charCaptions: Array.isArray(req.charCaptions) ? req.charCaptions : [],
            ...await imageRequestMetaExtras(req),
        });
    }
    const bloomrPendingQueuePart = api.v1.ui.part.box({
        id: "bloomr-pending-queue",
        style: { width: "0px", height: "0px", margin: "0", padding: "0", overflow: "hidden", opacity: "0" },
        content: [api.v1.ui.part.text({
            text: JSON.stringify(_bloomrPendingQueue),
            style: { fontSize: "0px" }
        })]
    });

    _currentScreen = "bloomr";
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: "📱 Bloomr",
        defaultWidth: 380, defaultHeight: 600, resizable: true,
        content: [
            api.v1.ui.part.column({
                style: { height: "100%", display: "flex", flexDirection: "column", position: "relative", overflow: "hidden" },
                content: [
                    api.v1.ui.part.column({ style: { flexShrink: "0" }, content: [statusStrip] }),
                    api.v1.ui.part.column({
                        style: {
                            flexGrow: "1", minHeight: "0", overflow: "hidden",
                            position: "relative", display: "flex", flexDirection: "column",
                            alignItems: "center", justifyContent: "center", padding: "18px 16px"
                        },
                        content: [
                            api.v1.ui.part.image({
                                src: bloomrBg,
                                style: { position: "absolute", top: "0", left: "0", width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none", zIndex: "0" }
                            }),
                            api.v1.ui.part.column({
                                style: { position: "relative", zIndex: "2", alignItems: "center", gap: "16px" },
                                content: [
                                    api.v1.ui.part.text({
                                        text: "🅱🅻🅾🅾🅼🆁",
                                        style: {
                                            color: "#ffffff",
                                            fontSize: "2.2em",
                                            fontWeight: "bold",
                                            letterSpacing: "2px",
                                            lineHeight: "1",
                                            margin: "0",
                                            textShadow: "0 2px 10px rgba(0,0,0,0.35)",
                                            transform: "scale(1)",
                                            animation: "bloomr-heartbeat 1.35s ease-in-out infinite"
                                        }
                                    }),
                                    api.v1.ui.part.text({
                                        text: slogan,
                                        style: {
                                            color: "rgba(255,255,255,0.92)",
                                            fontSize: "0.78em",
                                            textAlign: "center",
                                            lineHeight: "1.25",
                                            maxWidth: "280px",
                                            margin: "0 0 18px",
                                            transform: `rotate(${sloganRotate})`,
                                            animation: "bloomr-sway 3.2s ease-in-out infinite"
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        text: "BROWSE",
                                        disabled: isEmpty || _bloomrGenerating,
                                        style: {
                                            width: "200px", height: "52px",
                                            borderRadius: "26px",
                                            background: "#ffffff33",
                                            backdropFilter: "blur(8px)",
                                            border: "1px solid rgba(255,255,255,0.5)",
                                            color: "white", fontSize: "1.1em", fontWeight: "bold",
                                            letterSpacing: "2px",
                                            opacity: (isEmpty || _bloomrGenerating) ? "0.45" : "1",
                                            margin: "10px 0 0"
                                        },
                                        callback: async () => {
                                            const firstId = Object.keys(bloomrData)[0];
                                            if (firstId) await renderBloomrProfileView(firstId);
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        text: "SHUFFLE",
                                        disabled: Object.keys(bloomrData).length <= 1 || _bloomrGenerating,
                                        style: {
                                            width: "200px", height: "52px",
                                            borderRadius: "26px",
                                            background: "#ffffff33",
                                            backdropFilter: "blur(8px)",
                                            border: "1px solid rgba(255,255,255,0.5)",
                                            color: "white", fontSize: "1.1em", fontWeight: "bold",
                                            letterSpacing: "2px",
                                            opacity: (Object.keys(bloomrData).length <= 1 || _bloomrGenerating) ? "0.45" : "1",
                                            margin: "10px 0 0"
                                        },
                                        callback: async () => {
                                            if (Object.keys(bloomrData).length <= 1 || _bloomrGenerating) return;
                                            const bd = await getBloomrData();
                                            const keys = Object.keys(bd);
                                            for (let i = keys.length - 1; i > 0; i--) {
                                                const j = api.v1.random.int(0, i);
                                                const tmp = keys[i]; keys[i] = keys[j]; keys[j] = tmp;
                                            }
                                            const shuffled: Record<string, any> = {};
                                            for (const k of keys) shuffled[k] = bd[k];
                                            await saveBloomrData(shuffled);
                                            await renderPhoneBloomr();
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        text: "REFRESH",
                                        disabled: _bloomrGenerating,
                                        style: {
                                            width: "200px", height: "52px",
                                            borderRadius: "26px",
                                            background: "#ffffff33",
                                            backdropFilter: "blur(8px)",
                                            border: "1px solid rgba(255,255,255,0.5)",
                                            color: "white", fontSize: "1.1em", fontWeight: "bold",
                                            letterSpacing: "2px",
                                            opacity: _bloomrGenerating ? "0.45" : "1",
                                            margin: "10px 0 0"
                                        },
                                        callback: async () => {
                                            if (_bloomrGenerating) return;
                                            await openBloomrUpdateDatabaseModal();
                                        }
                                    })
                                ]
                            }),
                        ]
                    }),
                    ...overlayContent,
                    bloomrPendingQueuePart,
                    ...((_bloomrGenerating || _bloomrAwaitFinish) ? [finishBtnPart, finishMetaPart] : [])
                ]
            })
        ]
    });
    currentWindowId = "chat-sim-main-window";
    triggerBackgroundScrollrActivity(2).catch(e => {});
}


