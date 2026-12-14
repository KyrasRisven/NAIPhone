// ── Settings: user settings & help ──────────────────────────────────────────
// Opened by the ☰ button in the contact list header.
// Contains: Names + Colour picker, Image Generation, Profile Picture
// All applied to the Protagonist contact record.
// 8.70.0: the player page opens this screen one part at a time.
async function openUserSettingsModal(): Promise<void> {
    const _upView = _playerPageSection;
    const _upShow = (k: "identity" | "looks"): boolean => !_upView || _upView === k;
    const state  = await getChatState();
    const prefs  = await getPrefs();
    let proto = findPlayerSettingsContact(state, prefs.protagonistName);
    if (!proto) {
        proto = ensurePlayerProfileContact(state, prefs.protagonistName);
        await saveChatState(state);
    }

    const _lbEntriesUs = await getLorebookEntriesBrief();
    const _lbNameMapUs: Record<string, string> = {};
    for (const _e of _lbEntriesUs) { if (_e.id) _lbNameMapUs[_e.id] = _e.displayName || _e.id; }

    // POV character (when playing as someone other than the protagonist)
    const _isPOV = state.currentPersonaId !== PROTAGONIST_ID;
    const _povContact = _isPOV ? state.contacts.find(c => c.lorebookId === state.currentPersonaId) : null;
    let _povVerbosity: number | undefined = _povContact?.replyVerbosity;
    let _povEmojiType: null | 'western' | 'eastern' | 'unicode' | 'simple' = _povContact?.emojiType ?? null;
    let _povEmojiFreq: number = _povContact?.emojiFrequency ?? -1;
    let _povAllowRoleplay: boolean = roleplayOn(_povContact);
    let _povEnableVoice: boolean = _povContact?.enableVoice === true;

    let newName         = proto.displayName;
    let newCharId       = proto.charId || cleanNameForContext(proto.displayName) || proto.displayName;
    let newFullName     = proto.fullName || "";
    let newGender: "" | "male" | "female" = normalizeContactGender(proto.gender);
    let newNegativeTags = proto.imageNegativeTags || "";
    let newAvatarColor: string | undefined = await resolveAvatarColor(proto);
    let newAppendLore   = proto.appendLoreTraits !== false;
    let tempAvatarDecryption = proto.avatarDecryption || "";

    const _playerLbId = proto.lorebookId;
    const _avatarSdLiveUs = buildAvatarSdStrings(newFullName, newNegativeTags, prefs);
    const sdPrompt = _avatarSdLiveUs.prompt;
    const sdNegative = _avatarSdLiveUs.negative;
    const sdCharPrompt = _avatarSdLiveUs.charPrompt;
    const sdCharNegative = _avatarSdLiveUs.charNegative;
    const _touchLiveAvatarSdUs = () => { void setLiveAvatarSdDraft(_playerLbId, newFullName, newNegativeTags, prefs); };
    void _touchLiveAvatarSdUs();

    let modalHandle: any = null;

    const saveProto = async () => {
        const s = await getChatState();
        const _playerLbId = proto!.lorebookId;
        let c = s.contacts.find(x => x.lorebookId === _playerLbId);
        if (!c) { c = { lorebookId: _playerLbId, displayName: newName || "Player", isGroup: false }; s.contacts.push(c); }
        c.displayName       = newName.trim() || "Player";
        c.charId            = newCharId.trim() || cleanNameForContext(newName) || newName;
        c.fullName          = newFullName.trim();
        c.avatarColor       = newAvatarColor;
        c.appendLoreTraits  = newAppendLore;
        c.imageNegativeTags = newNegativeTags.trim() || undefined;
        c.avatarDecryption  = tempAvatarDecryption.trim() || undefined;
        if (newGender) c.gender = newGender;
        else delete c.gender;
        await savePrefs({ ...await getPrefs(), protagonistName: newName.trim() || "Player" });
        await saveChatState(s);
    };

    const reopen = async () => { await saveProto(); if (modalHandle) modalHandle.close(); await openUserSettingsModal(); };

    const colourPicker = buildContactColorPickerGrid(newAvatarColor, async (clr) => { newAvatarColor = clr; await reopen(); });

    const clearBtn = (cb: () => Promise<void>): UIPart => api.v1.ui.part.button({ iconId: "x", text: "", style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "24px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" }, callback: cb });

    const _usAppendLorePreciseRow = await buildAppendLorePreciseReferenceRow(
        _playerLbId,
        newAppendLore,
        async (val) => {
            newAppendLore = val;
            _touchLiveAvatarSdUs();
            const s = await getChatState();
            const c = s.contacts.find(x => x.lorebookId === _playerLbId);
            if (c) { c.appendLoreTraits = val; await saveChatState(s); }
            else await saveProto();
        },
        reopen
    );
    const _usAvatarPreciseRef = buildPreciseReferencePayload(
        [_playerLbId],
        await getImageReferencesStore()
    );

    modalHandle = await navModalOpen({
        title: _upView === "identity" ? "Your identity" : _upView === "looks" ? "Your looks and photos" : "User Settings", size: "small",
        content: [
            // ── Names + Colour picker ─────────────────────────────────────────
            ...(_upShow("identity") ? [
            api.v1.ui.part.box({ style: { padding: "4px 6px" }, content: [
                api.v1.ui.part.row({ style: { alignItems: "stretch", gap: "6px" }, content: [
                    api.v1.ui.part.column({ style: { gap: "4px", flexGrow: 1, minWidth: 0 }, content: [
                        api.v1.ui.part.row({ style: { alignItems: "center", gap: "6px" }, content: [
                            api.v1.ui.part.text({ text: "Display Name", style: CONTACT_FIELD_LABEL_STYLE }),
                            api.v1.ui.part.textInput({ initialValue: newName, onChange: (v) => { newName = v; }, style: CONTACT_NAME_INPUT_STYLE })
                        ]}),
                        api.v1.ui.part.row({ style: { alignItems: "center", gap: "6px" }, content: [
                            api.v1.ui.part.text({ text: "Contact ID", style: CONTACT_FIELD_LABEL_STYLE }),
                            api.v1.ui.part.textInput({ initialValue: newCharId, placeholder: "First Name", onChange: (v) => { newCharId = v; }, style: CONTACT_NAME_INPUT_STYLE })
                            ]}),
                        buildContactGenderToggleRow(newGender, async (g) => {
                            newGender = g;
                            await saveProto();
                            await reopen();
                        }),

                        ]}),
                        colourPicker
                    ]})
                ]}),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "0", margin: "6px 0 2px" },
                    content: [
                        api.v1.ui.part.button({
                            iconId: "book", text: "Link Lorebook",
                            style: { height: "28px", margin: "0", padding: "0 8px", flexShrink: 0, gap: "4px" },
                            callback: async () => {
                                await saveProto();
                                if (modalHandle) modalHandle.close();
                                await openLinkLorebookModal(proto!, async () => {
                                    if (_currentScreen === "contacts") {
                                        await renderChatWindow(null, false);
                                    }
                                    await openUserSettingsModal();
                                });
                            }
                        }),
                        api.v1.ui.part.text({
                            text: (() => {
                                const _id = (proto!.lorebookId === PROTAGONIST_ID ? "" : proto!.lorebookId);
                                return _id ? (_lbNameMapUs[_id] || _id) : "- nothing -";
                            })(),
                            style: { flexGrow: 1, fontSize: "0.85em", opacity: (proto!.lorebookId !== PROTAGONIST_ID ? proto!.lorebookId : "") ? 1 : 0.55, lineHeight: "28px", textAlign: "center", margin: "0", background: "#00000033", borderRadius: "4px" }
                        }),
                        api.v1.ui.part.button({
                            iconId: "x", text: "Unlink",
                            style: { height: "28px", margin: "0", padding: "0 8px", flexShrink: 0, gap: "4px", ...(proto!.lorebookId !== PROTAGONIST_ID ? {} : { opacity: 0.4, pointerEvents: "none" }) },
                            disabled: proto!.lorebookId === PROTAGONIST_ID,
                            callback: async () => {
                                if (proto!.lorebookId === PROTAGONIST_ID) return;
                                const _oldLinkId = proto!.lorebookId;
                                const _s = await getChatState();
                                const _p = _s.contacts.find(x => x.lorebookId === _oldLinkId);
                                if (!_p) return;
                                _p.lorebookId = PROTAGONIST_ID;
                                if (_s.currentPersonaId === _oldLinkId) _s.currentPersonaId = PROTAGONIST_ID;
                                await saveChatState(_s);
                                await migrateLorebookId(_oldLinkId, PROTAGONIST_ID);
                                if (modalHandle) modalHandle.close();
                                await openUserSettingsModal();
                            }
                        })
                    ]
                }),
            ] : []),
                // ── Image Generation ──────────────────────────────────────────────
            ...(_upShow("looks") ? [
                api.v1.ui.part.box({ style: { padding: "4px 6px" }, content: [
                    api.v1.ui.part.text({ text: "Image Generation", style: { fontSize: "0.85em", opacity: 0.7, marginBottom: "4px", textAlign: "center", display: "block" } }),
                api.v1.ui.part.text({ text: "Activation Tags", style: { fontSize: "0.8em", opacity: 0.7, margin: "0", lineHeight: "1.2" } }),
                api.v1.ui.part.row({ style: IMAGE_GEN_FIELD_ROW_STYLE, content: [
                    api.v1.ui.part.textInput({ initialValue: newFullName, placeholder: (() => {
                    const _hairCol = ["black","brown","gray","blonde"][api.v1.random.int(0,3)];
                    const _hairSt  = ["short","messy","spiky"][api.v1.random.int(0,2)];
                    const _eyeCol  = ["green","brown","blue","gray"][api.v1.random.int(0,3)];
                    const _extras  = ["glasses","beard","mustaches"][api.v1.random.int(0,2)];
                    return `male, ${_hairCol} ${_hairSt} hair, ${_eyeCol} eyes, ${_extras}`;
                })(), onChange: (v) => { newFullName = v; _touchLiveAvatarSdUs(); }, style: IMAGE_GEN_INPUT_STYLE }),
                    clearBtn(async () => { newFullName = ""; await reopen(); })
                ]}),
                api.v1.ui.part.text({ text: "Negative Prompt", style: { fontSize: "0.8em", opacity: 0.7, margin: "4px 0 0", lineHeight: "1.2" } }),
                api.v1.ui.part.row({ style: IMAGE_GEN_FIELD_ROW_STYLE, content: [
                    api.v1.ui.part.textInput({ initialValue: newNegativeTags, placeholder: "", onChange: (v) => { newNegativeTags = v; _touchLiveAvatarSdUs(); }, style: IMAGE_GEN_INPUT_STYLE }),
                    clearBtn(async () => { newNegativeTags = ""; await reopen(); })
                ]}),
                _usAppendLorePreciseRow,
            ]}),
            ] : []),
            // ── Profile Picture ───────────────────────────────────────────────
            ...(_upShow("identity") ? [
            api.v1.ui.part.box({ style: { padding: "4px 6px" }, content: [
                api.v1.ui.part.text({ text: "Profile Picture", style: { fontSize: "0.85em", opacity: 0.7, marginBottom: "4px", textAlign: "center", display: "block" } }),
                api.v1.ui.part.row({ style: { gap: "4px", alignItems: "center" }, content: [
                    api.v1.ui.part.image({
                        src: proto.avatar || makeAvatarSvg(getFirstLetter(newName.trim() || proto.displayName || "?"), 36, newAvatarColor),
                        style: { width: "36px", height: "36px", marginBottom: "8px", borderRadius: "50%", objectFit: "cover", flexShrink: "0" }
                    }),
                    api.v1.ui.part.button({ text: "📤 Upload", style: { flexGrow: 1, marginTop: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            const fd = await api.v1.file.prompt({ accept: "image/*", readAs: "dataURL" });
                            if (!fd) return;
                            if (fd.length * 0.75 > 300 * 1024) { api.v1.ui.toast("Max 300 KB.", { type: "error" }); return; }
                            const s = await getChatState();
                            let c = s.contacts.find(x => x.lorebookId === _playerLbId);
                            if (!c) { c = { lorebookId: _playerLbId, displayName: newName || "Player", isGroup: false }; s.contacts.push(c); }
                            c.avatar = fd;
                            await saveChatState(s);
                            await renderChatWindow(null, false);
                            api.v1.ui.toast("Profile picture updated.", { type: "success" });
                            if (modalHandle) modalHandle.close();
                        }
                    }),
                    api.v1.ui.part.box({ id: `nai-avatar-sd-prompt-${_playerLbId}`, style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" }, content: [api.v1.ui.part.text({ id: `nai-avatar-sd-prompt-text-${_playerLbId}`, text: sdPrompt, style: { fontSize: "0px" } })] }),
                    api.v1.ui.part.box({ id: `nai-avatar-sd-charprompt-${_playerLbId}`, style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" }, content: [api.v1.ui.part.text({ id: `nai-avatar-sd-charprompt-text-${_playerLbId}`, text: sdCharPrompt, style: { fontSize: "0px" } })] }),
                    api.v1.ui.part.button({ id: `nai-avatar-gen-btn-${_playerLbId}`, text: "🎨 Generate", disabled: true, style: { flexGrow: 1, marginTop: "0", padding: "8px", opacity: 0.4, textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            if (!newFullName.trim()) { api.v1.ui.toast("Fill in Activation Tags first.", { type: "warning" }); return; }
                            if (!tempAvatarDecryption.trim()) { tempAvatarDecryption = newFullName.trim(); }
                            await setLiveAvatarSdDraft(_playerLbId, newFullName, newNegativeTags, prefs);
                            api.v1.ui.toast("Avatar saved to download folder.", { type: "info" });
                        }
                    }),
                    api.v1.ui.part.box({ id: `nai-avatar-sd-negative-${_playerLbId}`, style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" }, content: [api.v1.ui.part.text({ id: `nai-avatar-sd-negative-text-${_playerLbId}`, text: sdNegative, style: { fontSize: "0px" } })] }),
                    api.v1.ui.part.box({ id: `nai-avatar-sd-charnegative-${_playerLbId}`, style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" }, content: [api.v1.ui.part.text({ id: `nai-avatar-sd-charnegative-text-${_playerLbId}`, text: sdCharNegative, style: { fontSize: "0px" } })] }),
                    api.v1.ui.part.box({ id: `nai-avatar-precise-ref-${_playerLbId}`, style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "-2px", padding: "0", lineHeight: "0", border: "none" }, content: [api.v1.ui.part.text({ text: _usAvatarPreciseRef ? JSON.stringify(_usAvatarPreciseRef) : "", style: { fontSize: "0px" } })] }),
                    api.v1.ui.part.button({ text: "♻️ Reset", style: { flexGrow: 1, marginTop: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                        callback: async () => {
                            const s = await getChatState();
                            const c = s.contacts.find(x => x.lorebookId === _playerLbId);
                            if (c) { c.avatar = undefined; await saveChatState(s); }
                            if (modalHandle) modalHandle.close();
                        }
                    })
                ]}),
                // api.v1.ui.part.text({ text: "Uploaded image must be 300KB or less", style: { fontSize: "0.78em", opacity: 0.5, marginTop: "-4px" } }),
                api.v1.ui.part.text({ text: "Describe what other characters will see on your profile picture", style: { fontSize: "0.8em", opacity: 0.7, margin: "2px 0 0" } }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "0", marginBottom: "0" },
                    content: [
                        api.v1.ui.part.textInput({
                            initialValue: tempAvatarDecryption,
                            placeholder: "Describe your profile picture",
                            onChange: (v) => { tempAvatarDecryption = v; },
                            style: { flexGrow: "1", marginTop: "0", marginBottom: "0", padding: "6px 24px 6px 8px" }
                        }),
                        api.v1.ui.part.button({
                            iconId: "x", text: "",
                            style: {
                                border: "none", background: "transparent", opacity: 0.45,
                                width: "24px", minWidth: "24px", height: "24px",
                                padding: "0", display: "flex", alignItems: "center",
                                justifyContent: "center", marginLeft: "-24px",
                                flexShrink: "0", zIndex: "2"
                            },
                            callback: async () => { tempAvatarDecryption = ""; }
                        })
                    ]
                })
            ]}),
            // ── Texting Habits (shown when POV is a character) ────────────────
            ...(_isPOV && _povContact ? [api.v1.ui.part.box({
                style: { padding: "4px 6px 4px 6px" },
                content: [
                    api.v1.ui.part.text({ text: `Texting Habits — ${_povContact.displayName}`, style: { fontSize: "0.85em", opacity: 0.7, marginTop: "0", marginBottom: "4px", textAlign: "center", display: "block" } }),
                    api.v1.ui.part.row({
                        style: { gap: "4px" },
                        content: (["Reserved", "Laconic", "Casual", "Chatty", "Verbose"] as string[]).map((lbl, i) => {
                            const val = REPLY_VERBOSITY_PRESETS[i];
                            const isActive = _povVerbosity === val;
                            return api.v1.ui.part.button({
                                text: lbl,
                                style: { flexGrow: 1, flexBasis: "0", padding: "0", height: "30px", fontSize: "0.7em", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center", marginTop: "0",
                                    backgroundColor: isActive ? "var(--loader-color, #6366f1)" : "", color: isActive ? "var(--background-color, #111)" : "", borderColor: isActive ? "var(--loader-color, #6366f1)" : "" },
                                callback: async () => {
                                    const s = await getChatState();
                                    const cx = s.contacts.find(x => x.lorebookId === _povContact!.lorebookId);
                                    if (cx) { cx.replyVerbosity = val; await saveChatState(s); }
                                    if (modalHandle) modalHandle.close(); await openUserSettingsModal();
                                }
                            });
                        })
                    }),
                    api.v1.ui.part.row({
                        style: { gap: "4px", marginBottom: "0" },
                        content: (["AUTO", "Nails ))", "Antique :Ь", "Weeb (^ω^)", "Emoji 😅"] as string[]).map((lbl, i) => {
                            const val: null | 'simple' | 'western' | 'eastern' | 'unicode' = [null, 'simple', 'western', 'eastern', 'unicode'][i] as any;
                            const isActive = _povEmojiType === val;
                            return api.v1.ui.part.button({
                                text: lbl,
                                style: { flexGrow: 1, flexBasis: "0", padding: "0", height: "30px", fontSize: "0.72em", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center", marginTop: "0",
                                    backgroundColor: isActive ? "var(--loader-color, #6366f1)" : "", color: isActive ? "var(--background-color, #111)" : "", borderColor: isActive ? "var(--loader-color, #6366f1)" : "" },
                                callback: async () => {
                                    const s = await getChatState();
                                    const cx = s.contacts.find(x => x.lorebookId === _povContact!.lorebookId);
                                    if (cx) { cx.emojiType = val === null ? undefined : val; await saveChatState(s); }
                                    if (modalHandle) modalHandle.close(); await openUserSettingsModal();
                                }
                            });
                        })
                    }),
                    api.v1.ui.part.row({
                        style: { gap: "4px", marginTop: "0" },
                        content: (["AUTO", "Never", "Rare", "Normal", "Often"] as string[]).map((lbl, i) => {
                            const fval = i - 1;
                            const isActive = _povEmojiFreq === fval;
                            return api.v1.ui.part.button({
                                text: lbl,
                                style: { flexGrow: 1, flexBasis: "0", padding: "0", height: "30px", fontSize: "0.6em", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center", marginTop: "0",
                                    backgroundColor: isActive ? "var(--loader-color, #6366f1)" : "", color: isActive ? "var(--background-color, #111)" : "", borderColor: isActive ? "var(--loader-color, #6366f1)" : "" },
                                callback: async () => {
                                    const s = await getChatState();
                                    const cx = s.contacts.find(x => x.lorebookId === _povContact!.lorebookId);
                                    if (cx) { cx.emojiFrequency = fval; await saveChatState(s); }
                                    if (modalHandle) modalHandle.close(); await openUserSettingsModal();
                                }
                            });
                        })
                    }),
                    api.v1.ui.part.checkboxInput({
                        label: "Allow Roleplay",
                        initialValue: _povAllowRoleplay,
                        onChange: async (val) => {
                            _povAllowRoleplay = val;
                            const s = await getChatState();
                            const cx = s.contacts.find(x => x.lorebookId === _povContact!.lorebookId);
                            if (cx) { cx.allowRoleplay = val; await saveChatState(s); }
                        }
                    }),
                    api.v1.ui.part.checkboxInput({
                        label: "Voice Messages Only",
                        initialValue: _povEnableVoice,
                        onChange: async (val) => {
                            _povEnableVoice = val;
                            const s = await getChatState();
                            const cx = s.contacts.find(x => x.lorebookId === _povContact!.lorebookId);
                            if (cx) { cx.enableVoice = val; await saveChatState(s); }
                        }
                    })
                ]
            })] : []),
            ] : []),
            // ── Save / Cancel ─────────────────────────────────────────────────
            api.v1.ui.part.row({ style: { marginTop: "8px", justifyContent: "flex-end", gap: "8px" }, content: [
                api.v1.ui.part.button({ text: "❌ Cancel", callback: async () => { if (modalHandle) modalHandle.close(); if (_upView) await openPlayerPage(); } }),
                api.v1.ui.part.button({ text: "✔️ Save", style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                    callback: async () => { await saveProto(); await renderChatWindow(null, false); if (modalHandle) modalHandle.close(); if (_upView) await openPlayerPage(); }
                })
            ]})
        ]
    });
}

async function openHelpModal(): Promise<void> {
    let helpHandle: any = null;
    const _miniBtnStyle = { width: "18px", minWidth: "18px", height: "18px", padding: "0", background: "transparent", border: "none", color: "#fff", marginTop: "0", marginBottom: "0" };
    const _labelStyle = { flexGrow: "1", marginTop: "0", marginBottom: "0" };
    helpHandle = await navModalOpen({
        title: "Help",
        size: "small",
        content: [
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "cloud", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "cloud-off", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Weather options and global context", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "unlock", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "lock", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Ban specific words and image generation tags", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "wifi", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "wifi-off", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Toggle Scrollr posts visibility in context", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "film", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Director: whisper, secret agenda, something happens, listen in, play as", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "feather", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "camera", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "camera-off", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Images: normal / force a photo / off (no images in this story)", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "zap", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "zap-off", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Toggle reasoning (↑coherency↑, ↓randomness↓)", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "maximize-2", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "minimize-2", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Toggle compact mode for chat bubbles", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "terminal", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "code", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Toggle swipe controls for alternate replies", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "volume-x", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "volume-2", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Toggle voice mail mode (NovelAI TTS)", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "eye", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.button({ iconId: "eye-off", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Toggle chat log visibility in context", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ text: "🟢", style: { ..._miniBtnStyle, fontSize: "0.825em" }, callback: async () => {} }),
                    api.v1.ui.part.button({ text: "🔴", style: { ..._miniBtnStyle, fontSize: "0.825em" }, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Toggle auto-reply by character or group", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "message-circle", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Restore the last opened conversation", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "bar-chart", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Script-specific model options", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "mail", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Open a personal chat with character", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "play-circle", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Generate response from selected character", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "external-link", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Insert chat log into main story as plain text", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "bookmark", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Manage memory, context and conditions", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "8px", marginTop: "0", marginBottom: "6px" },
                content: [
                    api.v1.ui.part.button({ iconId: "cpu", text: "", style: _miniBtnStyle, callback: async () => {} }),
                    api.v1.ui.part.text({ text: "Simulate current persona chat message", style: _labelStyle })
                ]
            }),
            api.v1.ui.part.text({
                text: "Send 'me:' in chat to simulate a message as yourself\nSend 're:' in chat to reroll most recent simulated message\nEnclose the message in [] or {} to send it as a system block\nAdd '\\n' in your message if you want to type from a new line",
                style: { display: "block", marginTop: "0", marginBottom: "0", fontSize: "0.9em", opacity: "0.9", whiteSpace: "pre-wrap", lineHeight: "1.45" }
            }),
            api.v1.ui.part.button({ text: "✖ Close", style: { width: "100%" }, callback: () => { if (helpHandle) helpHandle.close(); } })
        ]
    });
}

