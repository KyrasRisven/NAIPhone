// ── Settings: modal ─────────────────────────────────────────────────────────
async function openSettingsModal(
    refreshCallback: () => void,
    _forcedActivePreset?: string,
    _customBgError?: string,
    _customBgOverride?: string,
    _customBgVerifiedOverride?: boolean,
    _showQualityNegativePrompts?: boolean
) {
    // 9.0 draft: opened from a row of the settings page, it shows that part as
    // if you were on the matching screen; opened otherwise, as before.
    const _currentScreen = _settingsScreenFor();
    const _viewAtOpen = _settingsView; // 9.1.11: "back" opens the same page again
    const cur = await getPrefs();
    const tempHomeWallpaper = _currentScreen === "home"
        ? (((await guardedStorageGet("home_wallpaper")) as string) || "")
        : "";
    let tempAppColumns = cur.app_columns === 4 ? 4 : 3;
    let tempAppOrder = mergeRegisteredExtAppOrder(cur.app_order || DEFAULT_HOME_APP_ORDER);
    let tempAppHide = [...(cur.app_hide || [])].filter(n => n !== "Messenger");

    let tempName              = cur.protagonistName;
    let tempQuality           = cur.imageQualityTags;
    let tempStyle             = cur.imageStyleTags;
    let tempNegative          = cur.imageNegativeTags;
    let tempAutoDownload      = cur.autoDownloadImage;
    let tempAutoView           = (cur as any).autoViewImage ?? false;
    let tempKeepPng            = (cur as any).keepPngImages === true;
    let tempTtsBrowser         = (cur as any).ttsBrowser === true;
    let tempTtsVoice = String((cur as any).ttsBrowserVoice || "");
    let tempTtsRate = clampTtsNum((cur as any).ttsRate ?? 1);
    let tempTtsPitch = clampTtsNum((cur as any).ttsPitch ?? 1);
    let tempMultiline = cur.useMultilineInput;
    let tempAllowEdit         = cur.enableEdit === true;
    allowContactMessageEdit = tempAllowEdit;
    let tempEnableSwipe       = (cur as any).enableSwipe !== false; // default true
    let tempShowSimButton     = (cur as any).showSimButton === true;
    let tempProfileShortcut   = (cur as any).enableProfileShortcut !== false;
    let tempEnableGenShortcut = (cur as any).enableGenShortcut === true;
    let tempEnableChatImages  = (cur as any).enableChatImages !== false;
    let tempFilterSameEmos    = (cur as any).filterSameEmos !== false;
    let tempGroupTwoStepSpeaker = (cur as any).groupTwoStepSpeaker === true;
    let tempGroupMultiReply = (cur as any).groupMultiReply === true;
    let tempTheme             = cur.colorTheme || DEFAULT_THEME;
    let tempCustomBg          = _customBgOverride !== undefined ? _customBgOverride : (cur.customBackground || "");
    let tempCustomBgVerified  = _customBgVerifiedOverride !== undefined ? _customBgVerifiedOverride : (cur.customBackgroundVerified === true);
    let tempCustomBgError     = (_customBgError || "").trim();
    let tempChatJustifyText   = cur.chatJustifyText === true;
    let tempChatNewestAtTop   = (cur as any).chatNewestAtTop === true;
    const clampChatFontSize = (value: number) => Math.max(8, Math.min(20, Math.trunc(value)));
    let tempChatFontSize     = clampChatFontSize(typeof (cur as any).chatFontSize === "number" ? (cur as any).chatFontSize : 14);
    let tempUiMessageLimit    = clampUiMessageLimit(typeof (cur as any).uiMessageLimit === "number" ? (cur as any).uiMessageLimit : 24);
    let tempUiMessageLimitInput = String(tempUiMessageLimit);
    let tempScrollrLanguage = (typeof cur.scrollrLanguage === "string" ? cur.scrollrLanguage : "").trim();
    let tempBloomrLanguage = (typeof cur.bloomrLanguage === "string" ? cur.bloomrLanguage : "").trim();
    let tempLustronLanguage = (typeof cur.lustronLanguage === "string" ? cur.lustronLanguage : "").trim();
    let tempMessengerLanguage = (typeof cur.messengerLanguage === "string" ? cur.messengerLanguage : "").trim();
    let tempMessengerActivity = (cur as any).messengerActivity !== false;
    let tempMessengerActivityRate = normalizeActivityRate((cur as any).messengerActivityRate);
    let tempScrollrActivity = cur.enableScrollrActivity !== false;
    let tempScrollrActivityRate = normalizeActivityRate(cur.scrollrActivityRate);
    let tempLustronActivity = (cur as any).enableLustronActivity !== false;
    let tempLustronActivityRate = normalizeActivityRate((cur as any).lustronActivityRate);
    const _settingsAdultContentEnabled = (await getConfigValue("enable_adult_content")) === true;
    // avatarDecryption is stored on the PROTAGONIST contact record
    const _settingsState = await getChatState();
    const _protoContact = findPlayerSettingsContact(_settingsState, cur.protagonistName);
    let tempAvatarDecryption: string = _protoContact?.avatarDecryption || "";

    // ── Image Presets ─────────────────────────────────────────────────────────
    // Bootstrap: if preset dicts are absent, create default slot values.
    let tempStylePresets: Record<string, string> = cur.imageStylePresets
        ? { ...cur.imageStylePresets }
        : { "1": cur.imageStyleTags, "2": "", "3": "", "4": "", "5": "" };
    let tempQualityPresets: Record<string, string> = cur.imageQualityPresets
        ? { ...cur.imageQualityPresets }
        : { "1": cur.imageQualityTags };
    let tempNegativePresets: Record<string, string> = cur.imageNegativePresets
        ? { ...cur.imageNegativePresets }
        : { "1": cur.imageNegativeTags };
    if (!cur.imageStylePresets || !cur.imageQualityPresets || !cur.imageNegativePresets) {
        const _bootstrapped = {
            ...cur,
            imageStylePresets: tempStylePresets,
            imageQualityPresets: tempQualityPresets,
            imageNegativePresets: tempNegativePresets
        };
        await savePrefs(_bootstrapped as any);
    }
    // Track active preset slots. _forcedActivePreset is "kind:key" (e.g. style:2, quality:1).
    const _forcedParts = (_forcedActivePreset || "").split(":");
    const _forcedKind = _forcedParts[0] || "";
    const _forcedKey = _forcedParts[1] || "";
    const _findActivePresetOnce = (presets: Record<string, string>, value: string): string => {
        return Object.entries(presets).find(([, v]) => v === value)?.[0] || "";
    };
    // 9.1.11: the slot that was used last, when it still holds the shown text. Two slots can hold the same text.
    const _lastStyleSlot = String((cur as any).imageStyleSlot || "");
    let tempActiveStylePreset: string = _forcedKind === "style" && _forcedKey
        ? _forcedKey
        : _lastStyleSlot && tempStylePresets[_lastStyleSlot] === tempStyle
            ? _lastStyleSlot
            : _findActivePresetOnce(tempStylePresets, tempStyle);
    let tempActiveQualityPreset: string = _forcedKind === "quality"
        ? _forcedKey
        : _findActivePresetOnce(tempQualityPresets, tempQuality);
    let tempActiveNegativePreset: string = _forcedKind === "negative"
        ? _forcedKey
        : _findActivePresetOnce(tempNegativePresets, tempNegative);

    let tempShowQualityNegativeBlock = _showQualityNegativePrompts === true;

    let modalHandle: any = null;

    const _refreshChatSettingsInlineIcons = async () => {
        await api.v1.ui.updateParts([
            { id: "settings-chat-justify-icon", iconId: tempChatJustifyText ? "align-justify" : "align-left" } as any,
            { id: "settings-chat-swipe-icon", iconId: tempEnableSwipe ? "code" : "terminal" } as any,
            { id: "settings-chat-sim-btn-icon", iconId: "cpu" } as any
        ]);
    };

    const tagField = (
        label: string,
        initVal: string,
        placeholder: string,
        onChange: (v: string) => void | Promise<void>,
        presetKind?: "style" | "quality" | "negative"
    ): UIPart[] => {
        const inputPart = api.v1.ui.part.textInput({
            initialValue: initVal,
            placeholder,
            style: {
                width: "100%",
                height: "30px",
                minHeight: "30px",
                padding: "4px 8px",
                marginTop: "0",
                marginBottom: "4px",
                wordBreak: "break-all",
                whiteSpace: "pre-wrap",
                overflowWrap: "break-word",
                overflowY: "auto",
                alignItems: "flex-start",
                alignContent: "flex-start",
            },
            onChange,
        });

        if (!presetKind) {
            return [
                api.v1.ui.part.text({ text: label, style: { fontSize: "0.85em", color: "#ffffff", marginTop: "0", marginBottom: "0" } }),
                inputPart
            ];
        }

        const presetMap = presetKind === "style"
            ? tempStylePresets
            : (presetKind === "quality" ? tempQualityPresets : tempNegativePresets);
        const keys = presetKind === "style" ? ["1", "2", "3", "4", "5"] : ["1"];
        const activeKey = presetKind === "style"
            ? tempActiveStylePreset
            : (presetKind === "quality" ? tempActiveQualityPreset : tempActiveNegativePreset);

        const presetBtns = keys.map(key => {
            const isActive = activeKey === key;
            return api.v1.ui.part.button({
                text: key,
                style: {
                    width: "16px", minWidth: "16px", height: "16px",
                    padding: "0", fontSize: "9px", flexShrink: 0,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    borderRadius: "3px",
                    ...(isActive ? {
                        background: "rgba(99,102,241,0.8)",
                        border: "1px solid #818cf8",
                        color: "#ffffff",
                    } : {
                        border: "none",
                        color: "rgba(255,255,255,0.55)",
                    }),
                    margin: "0"
                },
                callback: async () => {
                    if (presetKind === "style") {
                        if (tempActiveStylePreset) tempStylePresets[tempActiveStylePreset] = tempStyle;
                        tempActiveStylePreset = key;
                        tempStyle = presetMap[key] || "";
                    } else if (presetKind === "quality") {
                        if (tempActiveQualityPreset) tempQualityPresets[tempActiveQualityPreset] = tempQuality;
                        tempActiveQualityPreset = key;
                        tempQuality = presetMap[key] || "";
                    } else {
                        if (tempActiveNegativePreset) tempNegativePresets[tempActiveNegativePreset] = tempNegative;
                        tempActiveNegativePreset = key;
                        tempNegative = presetMap[key] || "";
                    }
                    // Persist & reopen so the textInput reflects the loaded value.
                    // 9.1.11: everything that is typed or ticked, also the boxes.
                    await _persistDraft();
                    if (modalHandle) modalHandle.close();
                    await openSettingsModal(refreshCallback, `${presetKind}:${key}`, undefined, undefined, undefined, tempShowQualityNegativeBlock);
                }
            });
        });

        const extraBtns: UIPart[] = presetKind === "style" ? [api.v1.ui.part.button({
            text: "furry?",
            style: {
                padding: "0 4px",
                fontSize: "9px",
                minWidth: "unset",
                height: "16px",
                border: "none",
                color: "rgba(255,255,255,0.7)",
                margin: "0"
            },
            callback: async () => {
                tempStyle = tempStyle.trim() ? `fur dataset, ${tempStyle}` : "fur dataset";
                await _persistDraft();
                if (modalHandle) modalHandle.close();
                await openSettingsModal(refreshCallback, `style:${tempActiveStylePreset}`, undefined, undefined, undefined, tempShowQualityNegativeBlock);
            }
        })] : [];

        const labelRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "3px", marginBottom: "0" },
            content: [
                api.v1.ui.part.text({ text: label, style: { fontSize: "0.85em", color: "#ffffff", marginTop: "0", marginBottom: "0", flexGrow: "1" } }),
                ...extraBtns,
                ...presetBtns
            ]
        });

        return [labelRow, inputPart];
    };

    const sectionHeader = (title: string): UIPart =>
        api.v1.ui.part.text({ text: title, style: { fontSize: "0.85em", opacity: 0.7, marginTop: "0", marginBottom: "4px", textAlign: "center", display: "block" } });

    const collapsibleSection = (
        id: string,
        title: string,
        content: UIPart[],
        initialCollapsed: boolean = false
    ): UIPart => api.v1.ui.part.collapsibleSection({
        id,
        title,
        initialCollapsed,
        style: { padding: "0" },
        content
    });

    const _homeScreenArrowBtnStyle = {
        width: "20px", minWidth: "20px", height: "20px", padding: "0", margin: "0",
        border: "none", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" as const
    };
    const _homeScreenPrefsSection = _currentScreen === "home"
        ? collapsibleSection("settings-home-screen-preferences-section", "Home Screen Preferences", (() => {
            const _hsSave = async (patch: Partial<UserPrefs>) => {
                await savePrefs(normalizeHomeAppPrefs({ ...(await getPrefs()), ...patch }));
                await redrawHomeIfOpen();
            };
            const _reopenHomeSettings = async () => {
                if (modalHandle) modalHandle.close();
                await _persistDraft(); await openSettingsModal(refreshCallback);
            };
            const _setColumns = async (cols: 3 | 4) => {
                tempAppColumns = cols;
                await _hsSave({ app_columns: cols });
                await _reopenHomeSettings();
            };
            const _colBtnStyle = (active: boolean): Record<string, string> => ({
                flex: "1 1 0", height: "30px", margin: "0", padding: "0 8px", fontSize: "0.8em",
                textAlign: "center", display: "flex", justifyContent: "center", alignItems: "center",
                border: "none",
                background: active ? "rgba(34,197,94,0.35)" : "rgba(255,255,255,0.08)",
                color: active ? "#dcfce7" : "inherit"
            });
            // Lite: apps it leaves out are not listed, and moving an app steps over them.
            const _shownAppOrder = tempAppOrder.filter(n => !isLiteMissingHomeApp(n));
            const _moveShown = (appName: string, dir: "up" | "down") => {
                for (let guard = 0; guard < tempAppOrder.length; guard++) {
                    const before = tempAppOrder.indexOf(appName);
                    tempAppOrder = moveHomeAppInOrder(tempAppOrder, appName, dir);
                    const passed = tempAppOrder[before];
                    if (before === tempAppOrder.indexOf(appName) || !isLiteMissingHomeApp(passed)) break;
                }
            };
            const appRows: UIPart[] = _shownAppOrder.map((appName, idx) => {
                const isMessenger = appName === "Messenger";
                const isVisible = isMessenger || !tempAppHide.includes(appName);
                const canUp = idx > 0;
                const canDown = idx < _shownAppOrder.length - 1;
                return api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "2px 0", width: "100%" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: "1", minWidth: 0, margin: "0", padding: "0", border: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: resolveHomeAppSettingsLabel(appName),
                                initialValue: isVisible,
                                style: { margin: "0", padding: "0", border: "none", background: "transparent", outline: "none", boxShadow: "none", opacity: isMessenger ? "0.65" : "1" },
                                onChange: async (val) => {
                                    if (isMessenger) return;
                                    if (val) tempAppHide = tempAppHide.filter(n => n !== appName);
                                    else if (!tempAppHide.includes(appName)) tempAppHide.push(appName);
                                    await _hsSave({ app_hide: [...tempAppHide] });
                                    await _reopenHomeSettings();
                                }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "arrow-up", text: "",
                            disabled: !canUp,
                            style: { ..._homeScreenArrowBtnStyle, opacity: canUp ? "1" : "0.25" },
                            callback: async () => {
                                if (!canUp) return;
                                _moveShown(appName, "up");
                                await _hsSave({ app_order: [...tempAppOrder] });
                                await _reopenHomeSettings();
                            }
                        }),
                        api.v1.ui.part.button({
                            iconId: "arrow-down", text: "",
                            disabled: !canDown,
                            style: { ..._homeScreenArrowBtnStyle, opacity: canDown ? "1" : "0.25" },
                            callback: async () => {
                                if (!canDown) return;
                                _moveShown(appName, "down");
                                await _hsSave({ app_order: [...tempAppOrder] });
                                await _reopenHomeSettings();
                            }
                        })
                    ]
                });
            });
            return [
                api.v1.ui.part.checkboxInput({
                    label: "Hide adult-only apps while adult content is off",
                    initialValue: cur.hideAdultApps !== false,
                    style: { margin: "0 0 8px 0", fontSize: "0.85em" },
                    onChange: async (val: boolean) => {
                        await _hsSave({ hideAdultApps: val === true });
                        onInstalledVersionsChanged();   // 9.1.12: the bridge follows this switch too
                        await _reopenHomeSettings();
                    }
                }),
                api.v1.ui.part.row({
                    style: { gap: "6px", margin: "0 0 8px 0", width: "100%" },
                    content: [
                        api.v1.ui.part.button({
                            text: "3 columns",
                            style: _colBtnStyle(tempAppColumns === 3),
                            callback: async () => { await _setColumns(3); }
                        }),
                        api.v1.ui.part.button({
                            text: "4 columns",
                            style: _colBtnStyle(tempAppColumns === 4),
                            callback: async () => { await _setColumns(4); }
                        })
                    ]
                }),
                api.v1.ui.part.box({
                    style: { margin: "0", padding: "0", border: "none", background: "transparent" },
                    content: appRows
                })
            ];
        })())
        : null;

    // ── Home Wallpaper section (only in Settings on Home screen) ────────────────
    const _homeWallpaperSection = api.v1.ui.part.box({
        style: { padding: "4px 6px" },
        content: [
            api.v1.ui.part.text({ text: "Wallpaper", style: { fontSize: "0.85em", opacity: 0.7, marginTop: "0", marginBottom: "4px", textAlign: "center", display: "block" } }),
            api.v1.ui.part.row({ style: { gap: "4px", alignItems: "center" }, content: [
                api.v1.ui.part.image({
                    src: tempHomeWallpaper || `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="36" height="60" viewBox="0 0 36 60"><rect width="36" height="60" rx="4" ry="4" fill="#2a2a2a"/><path d="M6 42 L14 30 L21 36 L27 28 L30 32 L30 52 L6 52 Z" fill="#5a5a5a"/><circle cx="12" cy="16" r="4" fill="#787878"/></svg>`)}`,
                    style: { width: "36px", height: "60px", marginTop: "-24px", marginBottom: "0", objectFit: "cover", flexShrink: "0" }
                }),
                api.v1.ui.part.button({ text: "📤 Upload", style: { flexGrow: 1, marginTop: "0", marginBottom: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                    callback: async () => {
                        const fd = await api.v1.file.prompt({ accept: "image/*", readAs: "dataURL" });
                        if (!fd) return;
                        if (fd.length * 0.75 > 1024 * 1024) { api.v1.ui.toast("Max 1 MB.", { type: "error" }); return; }
                        await guardedStorageSet("home_wallpaper", fd);
                        await redrawHomeIfOpen();
                        api.v1.ui.toast("Wallpaper set!", { type: "success" });
                    }
                }),
                api.v1.ui.part.button({ id: "nai-wallpaper-open-gen-btn", text: "🎨 Generate", style: { flexGrow: 1, marginTop: "0", marginBottom: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                    callback: async () => {
                        let _wHandle: any = null;
                        const _wNegative = (await getPrefs()).imageNegativeTags || "";
                        const _openWallpaperModal = async (draftPrompt: string) => {
                            let _wPrompt = draftPrompt;
                            _wHandle = await navModalOpen({ title: "Generate Wallpaper", size: "small", content: [
                                api.v1.ui.part.multilineTextInput({ placeholder: "Describe your wallpaper...", initialValue: _wPrompt, onChange: (v) => { _wPrompt = v; }, style: { width: "100%", minHeight: "116px", marginBottom: "8px" } }),
                                // Hidden negative node for TM Bridge to read at click time
                                api.v1.ui.part.box({ id: "nai-wallpaper-sd-negative", style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", lineHeight: "0", border: "none" }, content: [api.v1.ui.part.text({ text: _wNegative, style: { fontSize: "0px" } })] }),
                                api.v1.ui.part.row({ style: { justifyContent: "space-between", gap: "8px", alignItems: "center" }, content: [
                                    api.v1.ui.part.row({ style: { gap: "4px", alignItems: "center", margin: "0" }, content: [
                                        api.v1.ui.part.button({ text: "+⦗ ⦘", style: { padding: "0 4px", fontSize: "1.2em", fontWeight: "normal", height: "28px", minWidth: "unset", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }, callback: async () => { if (_wHandle) _wHandle.close(); await _openWallpaperModal((_wPrompt || "") + "⦗⦘"); } }),
                                        api.v1.ui.part.button({ text: "+⟬ ⟭", style: { padding: "0 4px", fontSize: "1.2em", fontWeight: "normal", height: "28px", minWidth: "unset", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }, callback: async () => { if (_wHandle) _wHandle.close(); await _openWallpaperModal((_wPrompt || "") + "⟬⟭"); } }),
                                        api.v1.ui.part.button({ text: "+⟨ ⟩", style: { padding: "0 4px", fontSize: "1.2em", fontWeight: "normal", height: "28px", minWidth: "unset", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }, callback: async () => { if (_wHandle) _wHandle.close(); await _openWallpaperModal((_wPrompt || "") + "⟨⟩"); } }),
                                        api.v1.ui.part.button({ iconId: "help-circle", text: "", style: { width: "28px", height: "28px", minWidth: "28px", padding: "0", fontWeight: "normal", fontSize: "1.2em", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center" }, callback: openImagePromptFormatGuideModal })
                                    ]}),
                                    api.v1.ui.part.row({ style: { justifyContent: "flex-end", gap: "8px", alignItems: "center", margin: "0" }, content: [
                                        api.v1.ui.part.button({ text: "❌ Cancel", callback: () => { if (_wHandle) _wHandle.close(); } }),
                                        // id: "nai-wallpaper-gen-btn" — TM Bridge intercepts this click.
                                        api.v1.ui.part.button({ id: "nai-wallpaper-gen-btn", text: "🖌️ Create", disabled: true, style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d", opacity: 0.4, textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                            callback: async () => { if (_wHandle) _wHandle.close(); }
                                        })
                                    ]})
                                ]})
                            ]});
                        };
                        await _openWallpaperModal("");
                    }
                }),
                api.v1.ui.part.button({ text: "♻️ Reset", style: { flexGrow: 1, marginTop: "0", marginBottom: "0", padding: "8px", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                    callback: async () => { await guardedStorageSet("home_wallpaper", null); await redrawHomeIfOpen(); api.v1.ui.toast("Wallpaper removed.", { type: "success" }); }
                })
            ]})
        ]
    });

    // 8.39.0: one style reference for every V5 image in this story. V5 has no
    // Vibe Transfer, but it takes a "style" reference next to character and
    // outfit references. Stored in the reference store as __style__.
    const _styleRefStore = await getImageReferencesStore();
    const _styleRef: ImageReferenceEntry | undefined = _styleRefStore[STYLE_REFERENCE_ID];
    const styleRefRows = (): UIPart[] => {
        const has = !!(_styleRef && _styleRef.image);
        const saveStyle = async (patch: Partial<ImageReferenceEntry> | null, withImage: boolean) => {
            const all = await getImageReferencesStore();
            if (patch === null) {
                delete all[STYLE_REFERENCE_ID];
                pushImageReferenceBridgeDelete(STYLE_REFERENCE_ID);
            } else {
                all[STYLE_REFERENCE_ID] = { enabled: true, strengthV5: 1, strength: 1, ...(all[STYLE_REFERENCE_ID] || {}), ...patch };
                if (withImage) pushImageReferenceBridgeUpsert(STYLE_REFERENCE_ID, all[STYLE_REFERENCE_ID]);
                else pushImageReferenceBridgeMetaPatch(STYLE_REFERENCE_ID, all[STYLE_REFERENCE_ID]);
            }
            await saveImageReferencesStore(all);
            // 8.65.0: tell the bridge now. This screen had no channel to it, so a
            // replaced, removed or switched-off style image kept being sent (and
            // paid for) until the home screen was next drawn.
            await flushImageRefsBridgeSyncNow();
        };
        const out: UIPart[] = [
            takePendingImageReferencesBridgeSyncPart()
                || buildImageReferencesBridgeSyncPart({ action: "upsert", gen: 0 } as ImageRefsBridgeSyncPayload),
            api.v1.ui.part.text({ text: "Style reference (V5)", style: { fontSize: "0.8em", fontWeight: "bold", margin: "10px 0 2px" } }),
            api.v1.ui.part.text({
                text: "One image whose look every V5 photo in this story follows: art style, line, colour. Characters still come from their own references. Adds one reference to each V5 image (Anlas cost per NovelAI's pricing). Not used on 4.5.",
                style: { fontSize: "0.72em", opacity: "0.6", margin: "0 0 6px", lineHeight: "1.4" }
            })
        ];
        if (has) {
            out.push(api.v1.ui.part.image({ src: String(_styleRef!.image), style: { maxWidth: "120px", maxHeight: "120px", borderRadius: "6px", margin: "0 0 6px", display: "block" } }));
            out.push(api.v1.ui.part.checkboxInput({
                label: "Use on every V5 image",
                initialValue: _styleRef!.enabled !== false,
                onChange: (v: boolean) => { void saveStyle({ enabled: v }, false); }
            }));
            out.push(api.v1.ui.part.row({
                style: { alignItems: "center", gap: "6px", margin: "4px 0" },
                content: [
                    api.v1.ui.part.text({ text: "Strength (0 to 5)", style: { fontSize: "0.8em", flex: "1", margin: "0" } }),
                    api.v1.ui.part.numberInput({
                        initialValue: typeof _styleRef!.strengthV5 === "number" ? _styleRef!.strengthV5 : 1,
                        onChange: (val: any) => {
                            const n = typeof val === "number" ? val : parseFloat(String(val));
                            if (!isFinite(n)) return;
                            const v = Math.round(Math.max(0, Math.min(5, n)) * 100) / 100;
                            void saveStyle({ strengthV5: v, strength: Math.min(1, v) }, false);
                        },
                        style: { width: "80px", margin: "0", padding: "4px 6px" }
                    })
                ]
            }));
        }
        out.push(api.v1.ui.part.row({
            style: { gap: "6px", margin: "4px 0 8px" },
            content: [
                api.v1.ui.part.button({
                    text: has ? "Replace style image" : "Add style image",
                    style: { flex: "1", padding: "6px", fontSize: "0.82em", margin: "0" },
                    callback: async () => {
                        const img = await uploadPreciseReferenceImage();
                        if (!img) return;
                        await saveStyle({ image: img, cacheSig: undefined } as any, true);
                        api.v1.ui.toast("Style reference set. It applies to V5 images from now on.", { type: "success" });
                        if (modalHandle) modalHandle.close();
                        await _persistDraft(); await openSettingsModal(refreshCallback);
                    }
                }),
                ...(has ? [api.v1.ui.part.button({
                    text: "Remove",
                    style: { padding: "6px 10px", fontSize: "0.82em", margin: "0" },
                    callback: async () => {
                        await saveStyle(null, false);
                        if (modalHandle) modalHandle.close();
                        await _persistDraft(); await openSettingsModal(refreshCallback);
                    }
                })] : [])
            ]
        }));
        return out;
    };

    // 8.38.0: context size and memory balance, saved as they change.
    const memorySettingsRows = (): UIPart[] => {
        const csNow = typeof (cur as any).contextSize === "number" ? (cur as any).contextSize : 0;
        const csIdx = Math.max(0, CONTEXT_SIZE_CHOICES.findIndex(c => c.tokens === csNow));
        const mbIdx = typeof (cur as any).memoryBalance === "number" ? (cur as any).memoryBalance : 0;
        const rowBtn = (label: string, value: string, cb: () => Promise<void>) => api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "0 0 4px", padding: "0" },
            content: [
                api.v1.ui.part.text({ text: label, style: { flex: "1", fontSize: "0.85em", margin: "0" } }),
                api.v1.ui.part.button({ text: value, style: { padding: "4px 10px", fontSize: "0.82em", margin: "0" }, callback: cb })
            ]
        });
        return [
            rowBtn("Context size", CONTEXT_SIZE_CHOICES[csIdx].label, async () => {
                const p = await getPrefs();
                await savePrefs({ ...p, contextSize: CONTEXT_SIZE_CHOICES[(csIdx + 1) % CONTEXT_SIZE_CHOICES.length].tokens } as any);
                (cur as any).contextSize = CONTEXT_SIZE_CHOICES[(csIdx + 1) % CONTEXT_SIZE_CHOICES.length].tokens;
                if (modalHandle) modalHandle.close();
                await _persistDraft(); await openSettingsModal(refreshCallback);
            }),
            rowBtn("Edit mode (Bloomr, Scrollr, Lustron, OurSpace)", (cur as any).socialEditMode === true ? "on" : "off", async () => {
                const p = await getPrefs();
                await savePrefs({ ...p, socialEditMode: !((p as any).socialEditMode === true) } as any);
                if (modalHandle) modalHandle.close();
                await _persistDraft(); await openSettingsModal(refreshCallback);
            }),
            // 9.1.11: the phone-clock time (and date) in the story context.
            rowBtn("Phone time in the story", (cur as any).storyContextTime === true ? "on" : "off", async () => {
                const p = await getPrefs();
                await savePrefs({ ...p, storyContextTime: !(p.storyContextTime === true) });
                if (modalHandle) modalHandle.close();
                await _persistDraft(); await openSettingsModal(refreshCallback);
            }),
            rowBtn("Memory balance", (MEMORY_BALANCE_CHOICES[mbIdx] || MEMORY_BALANCE_CHOICES[0]).label, async () => {
                const p = await getPrefs();
                await savePrefs({ ...p, memoryBalance: (mbIdx + 1) % MEMORY_BALANCE_CHOICES.length } as any);
                if (modalHandle) modalHandle.close();
                await _persistDraft(); await openSettingsModal(refreshCallback);
            }),
            api.v1.ui.part.text({
                text: (MEMORY_BALANCE_CHOICES[mbIdx] || MEMORY_BALANCE_CHOICES[0]).hint + " Bigger context sizes remember more but use more of your plan's limits; 28k needs Opus.",
                style: { fontSize: "0.72em", opacity: "0.6", margin: "0 0 8px", lineHeight: "1.4" }
            })
        ];
    };

    // 8.36.0: steps / guidance / rescale per model.
    const _genNow = normalizeGenSettings((cur as any).imageGen);
    const genSettingsRows = (): UIPart[] => {
        const field = (model: "v5" | "v45", key: keyof GenModelSettings, label: string) => api.v1.ui.part.column({
            style: { flex: "1", minWidth: "0", gap: "2px", margin: "0" },
            content: [
                api.v1.ui.part.text({ text: label, style: { fontSize: "0.72em", opacity: "0.65", margin: "0" } }),
                api.v1.ui.part.numberInput({
                    initialValue: _genNow[model][key],
                    onChange: async (val: any) => {
                        const n = typeof val === "number" ? val : parseFloat(String(val));
                        if (!isFinite(n)) return;
                        const p = await getPrefs();
                        const g = normalizeGenSettings((p as any).imageGen);
                        (g[model] as any)[key] = n;
                        await savePrefs({ ...p, imageGen: normalizeGenSettings(g) } as any);
                    },
                    style: { width: "100%", margin: "0", padding: "4px 6px" }
                })
            ]
        });
        const block = (model: "v5" | "v45", title: string) => [
            api.v1.ui.part.text({ text: title, style: { fontSize: "0.8em", fontWeight: "bold", margin: "8px 0 2px" } }),
            api.v1.ui.part.row({
                style: { gap: "6px", margin: "0", padding: "0", alignItems: "flex-end" },
                content: [field(model, "steps", "Steps"), field(model, "scale", "Prompt guidance"), field(model, "rescale", "Guidance rescale")]
            })
        ];
        return [
            ...block("v5", "V5 settings"),
            ...block("v45", "4.5 settings"),
            api.v1.ui.part.text({
                text: "NovelAI's own page may use different values (one V5 request we saw used guidance 7). Match yours for similar results. Over 28 steps costs Anlas. NovelAI's Undesired Content preset is not added here; paste it into Negative Prompt if you use it.",
                style: { fontSize: "0.72em", opacity: "0.6", margin: "4px 0 6px", lineHeight: "1.4" }
            })
        ];
    };

    // ── Context-aware Settings sections ─────────────────────────────────────
    const _imgGenSection = // ── Image Generation ─────────────────────────────────────────────
        collapsibleSection("settings-image-generation-section", "Image Generation", [
                    ...tagField("Style Prompt", tempStyle, "anime style, cinematic lighting...", async (v) => {
                        tempStyle = v;
                        // 9.1.11: the slot gets the text at once, so it is not lost when the window closes without Save.
                        if (tempActiveStylePreset) tempStylePresets[tempActiveStylePreset] = v;
                        await savePrefs({ ...await getPrefs(), imageStyleTags: v, imageStylePresets: { ...tempStylePresets }, imageStyleSlot: tempActiveStylePreset } as any);
                    }, "style"),
                    api.v1.ui.part.button({ text: "\u{1F9F0} Props: fixed tags for objects (a guitar, a car, a weapon...)", style: { width: "100%", margin: "4px 0 8px", fontSize: "0.84em" }, callback: async () => { await openPropsModal(); } }),
                    ...(tempShowQualityNegativeBlock
                        ? [
                            ...tagField("Quality Prompt", tempQuality, "masterpiece, best quality...", async (v) => { tempQuality = v; await savePrefs({ ...await getPrefs(), imageQualityTags: v }); }, "quality"),
                            ...tagField("Negative Prompt", tempNegative, "lowres, bad anatomy...", async (v) => { tempNegative = v; await savePrefs({ ...await getPrefs(), imageNegativeTags: v }); }, "negative"),
                            ...genSettingsRows(),
                            ...styleRefRows(),
                        ]
                        : [
                            api.v1.ui.part.button({
                                iconId: "chevron-down",
                                text: "Show Quality and Negative Prompts",
                                style: {
                                    border: "none",
                                    margin: "0",
                                    padding: "0",
                                    gap: "10px",
                                    fontSize: "0.85em",
                                    fontWeight: "normal",
                                    color: "rgba(255,255,255,0.5)",
                                    minWidth: "unset",
                                    height: "auto",
                                    background: "transparent",
                                    flexShrink: "0",
                                    display: "flex",
                                    alignItems: "center"
                                },
                                callback: async () => {
                                    tempShowQualityNegativeBlock = true;
                                    await _persistDraft();
                                    if (modalHandle) modalHandle.close();
                                    await openSettingsModal(refreshCallback, _forcedActivePreset, undefined, undefined, undefined, true);
                                }
                            })
                        ]),
                    api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "View attached images automatically",
                                initialValue: tempAutoView,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempAutoView = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "loader",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                    }),
                    // 9.1.6: the bridge keeps new photos as PNG (bridge 8.4.21+).
                    api.v1.ui.part.checkboxInput({
                        label: "Keep photos as PNG",
                        initialValue: tempKeepPng,
                        style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                        onChange: (val) => { tempKeepPng = val; }
                    }),
                    api.v1.ui.part.text({
                        text: "The bridge normally saves photos as JPEG to save space. PNG keeps full quality and see-through backgrounds, but each photo takes about 10 times the space. Counts for new photos, from the next screen. Needs bridge 8.4.21.",
                        style: { fontSize: "0.72em", opacity: "0.6", margin: "0 0 6px", lineHeight: "1.4" }
                    }),
                    api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Download viewed images automatically",
                                initialValue: tempAutoDownload,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempAutoDownload = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "download",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                    }),
        ]);
    // 8.90.0: Messenger Preferences in parts, so Settings \u203a Chats can show them
    // as Display, Controls, Defaults and Colours. Elsewhere it is one list, as before.
    const _msgLook: UIPart[] = [
                // ── Custom Background ─────────────────────────────────────────────
                (() => {
                    const _decodeSingleSvgDataUri = (dataUri: string): string => {
                        const s = (dataUri || "").trim();
                        if (!/^data:image\/svg\+xml/i.test(s)) return dataUri;
                        if (/;base64,/i.test(s)) return dataUri;
                        const decoded = decodeSvgDataUri(s);
                        if (!decoded) return dataUri;
                        return `data:image/svg+xml,${decoded}`;
                    };

                    const _makeSvgDataUriReadable = (source: string): string => {
                        const s = source || "";
                        if (/^data:image\/svg\+xml/i.test(s.trim())) {
                            return _decodeSingleSvgDataUri(s.trim());
                        }
                        // Also decode SVG payloads nested inside CSS like background-image: url("data:image/svg+xml,...")
                        return s.replace(/data:image\/svg\+xml(?:;base64)?,[^"')\s]*/gi, (uri) => _decodeSingleSvgDataUri(uri));
                    };

                    const _encodeSingleSvgDataUriIfNeeded = (dataUri: string): string => {
                        const s = (dataUri || "").trim();
                        if (!/^data:image\/svg\+xml/i.test(s)) return dataUri;
                        const comma = s.indexOf(",");
                        if (comma === -1) return dataUri;
                        if (/;base64,/i.test(s)) return dataUri;

                        const prefix = s.slice(0, comma + 1);
                        const payload = s.slice(comma + 1);
                        const decoded = decodeSvgDataUri(s);
                        if (!decoded) return dataUri;

                        // Encode only when payload has URL-unsafe characters or malformed percent escapes.
                        const hasUnsafeChars = /[\s<>"'`{}|\\^#]/.test(payload);
                        const hasMalformedPercent = /%(?![0-9a-fA-F]{2})/.test(payload);
                        return (hasUnsafeChars || hasMalformedPercent)
                            ? `${prefix}${encodeURIComponent(decoded)}`
                            : dataUri;
                    };

                    const _encodeSvgDataUriIfNeeded = (source: string): string => {
                        const s = source || "";
                        if (/^data:image\/svg\+xml/i.test(s.trim())) {
                            return _encodeSingleSvgDataUriIfNeeded(s.trim());
                        }
                        return s.replace(/data:image\/svg\+xml(?:;base64)?,[^"')\s]*/gi, (uri) => _encodeSingleSvgDataUriIfNeeded(uri));
                    };

                    const _scaleSvgDimensions = (source: string, factor: number): string => {
                        if (!source) return source;
                        return source.replace(/(\b(?:width|height)\b\s*[:=]\s*["']?)(\d+(?:\.\d+)?)(\s*px)?(["']?)/gi,
                            (_m, p1, p2, p3, p4) => {
                                const n = Number(p2);
                                if (!Number.isFinite(n)) return _m;
                                const next = Math.max(1, Math.round(n * factor));
                                return `${p1}${next}${p3 || ""}${p4 || ""}`;
                            });
                    };
                    const _scaleSvgDimensionsByDelta = (source: string, delta: number): string => {
                        if (!source) return source;
                        return source.replace(/(\b(?:width|height)\b\s*[:=]\s*["']?)(\d+(?:\.\d+)?)(\s*px)?(["']?)/gi,
                            (_m, p1, p2, p3, p4) => {
                                const n = Number(p2);
                                if (!Number.isFinite(n)) return _m;
                                const next = Math.max(1, Math.round(n + delta));
                                return `${p1}${next}${p3 || ""}${p4 || ""}`;
                            });
                    };

                    const _syncCustomBgPreview = async (updateValue: boolean = false) => {
                        const _isLarge = (tempCustomBg || "").trim().length >= 24;
                        const _invalid = !!tempCustomBgError;
                        const _inputPatch: any = {
                            id: "custom-bg-preview-input",
                            style: {
                                flexGrow: 1,
                                height: "100%",
                                marginTop: "0",
                                marginBottom: "0",
                                margin: "0",
                                padding: "0",
                                paddingRight: "0",
                                textAlign: "left",
                                background: "transparent",
                                border: "none",
                                outline: "none",
                                boxShadow: "none",
                                pointerEvents: _isLarge ? "none" : "auto",
                                opacity: _isLarge ? "0.75" : "1"
                            }
                        };
                        if (updateValue) _inputPatch.initialValue = tempCustomBg;

                        await api.v1.ui.updateParts([
                            {
                                id: "custom-bg-preview-wrap",
                                style: {
                                    position: "relative",
                                    flexGrow: 1,
                                    height: "30px",
                                    marginTop: "0",
                                    marginBottom: "0",
                                    margin: "0",
                                    padding: "0",
                                    overflow: "hidden",
                                    background: "rgba(0,0,0,0.28)",
                                    border: _invalid ? "1px solid #e74c3c" : "1px solid rgba(255,255,255,0.22)",
                                    borderRadius: "6px"
                                }
                            } as any,
                            _inputPatch,
                            {
                                id: "custom-bg-customize-btn",
                                style: {
                                    position: "absolute",
                                    left: "50%",
                                    top: "50%",
                                    transform: "translate(-50%, -50%)",
                                    height: "24px",
                                    minWidth: "unset",
                                    padding: "0 10px",
                                    margin: "0",
                                    fontSize: "0.75em",
                                    zIndex: 2,
                                    opacity: _isLarge ? "1" : "0",
                                    pointerEvents: _isLarge ? "auto" : "none",
                                    boxShadow: "0 0 8px rgba(0,0,0,0.45)"
                                }
                            } as any
                        ]);
                    };

                    const _openCustomBgEditor = async () => {
                        let editorHandle: any = null;
                        let bgDraft = _makeSvgDataUriReadable(tempCustomBg || "");
                        const restoreState = bgDraft;

                        const _replaceColorToken = (source: string, fromColor: string, toColor: string): string => {
                            if (!source || !fromColor || fromColor === toColor) return source;
                            return source.replace(new RegExp(escapeRegExp(fromColor), "gi"), toColor);
                        };
                        const _recolorSvgDataUri = (dataUri: string, transform: (hex: string) => string): string => {
                            const decoded = decodeSvgDataUri(dataUri);
                            if (!decoded) return dataUri;
                            const recolored = decoded.replace(
                                /(fill|stroke|stop-color)=(["'])(#(?:[0-9a-f]{3}|[0-9a-f]{6}))\2/gi,
                                (_m, attr, quote, hex) => `${attr}=${quote}${transform(hex)}${quote}`
                            );
                            // Keep editor text readable; storage encoding is handled only on save.
                            return `data:image/svg+xml,${recolored}`;
                        };
                        const _replacePatternColors = (source: string, pattern: string | undefined, transform: (hex: string) => string): string => {
                            if (!source || !pattern || !/^data:image\/svg\+xml/i.test(pattern)) return source;
                            const recoloredPattern = _recolorSvgDataUri(pattern, transform);
                            return source.replace(pattern, recoloredPattern);
                        };
                        const _hexToRgb = hexToRgb;
                        const _rgbToHex = (r: number, g: number, b: number): string => rgbToHex(r, g, b, true);
                        const _rgbToHsl = rgbToHsl01;
                        const _hslToRgb = hsl01ToRgb;
                        const _adjustHexBrightness = (hex: string, factor: number): string => {
                            if (!hex) return hex;
                            const rgb = _hexToRgb(hex);
                            if (!rgb) return hex;
                            const hsl = _rgbToHsl(rgb.r, rgb.g, rgb.b);
                            const nextL = Math.max(0, Math.min(1, hsl.l * factor));
                            const nextRgb = _hslToRgb(hsl.h, hsl.s, nextL);
                            return _rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
                        };
                        const _adjustDraftBrightness = (source: string, factor: number): string => {
                            if (!source) return source;
                            const parsed = parseBackgroundInput(source, tempTheme.background, tempTheme.border);
                            let next = source;
                            if (parsed.bgColor) {
                                const nextBg = _adjustHexBrightness(parsed.bgColor, factor);
                                next = _replaceColorToken(next, parsed.bgColor, nextBg);
                            }
                            if (parsed.fgColor) {
                                const nextFg = _adjustHexBrightness(parsed.fgColor, factor);
                                next = _replaceColorToken(next, parsed.fgColor, nextFg);
                                next = _replacePatternColors(next, parsed.pattern, (hex) => {
                                    if (hex.toLowerCase() !== parsed.fgColor!.toLowerCase()) return hex;
                                    return nextFg;
                                });
                            }
                            return next;
                        };
                        const _adjustDraftHue = (source: string, hueDelta: number): string => {
                            if (!source) return source;
                            const _shiftHue = (hex: string): string => {
                                const rgb = _hexToRgb(hex);
                                if (!rgb) return hex;
                                const hsl = _rgbToHsl(rgb.r, rgb.g, rgb.b);
                                const nextS = hsl.s < 0.05 ? 0.35 : hsl.s;
                                const nextH = ((hsl.h + hueDelta) % 360 + 360) % 360;
                                const nextRgb = _hslToRgb(nextH, nextS, hsl.l);
                                return _rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
                            };
                            const parsed = parseBackgroundInput(source, tempTheme.background, tempTheme.border);
                            let next = source;
                            if (parsed.bgColor) {
                                const nextBg = _shiftHue(parsed.bgColor);
                                next = _replaceColorToken(next, parsed.bgColor, nextBg);
                            }
                            if (parsed.fgColor) {
                                const nextFg = _shiftHue(parsed.fgColor);
                                next = _replaceColorToken(next, parsed.fgColor, nextFg);
                                next = _replacePatternColors(next, parsed.pattern, (hex) => {
                                    if (hex.toLowerCase() !== parsed.fgColor!.toLowerCase()) return hex;
                                    return nextFg;
                                });
                            }
                            return next;
                        };
                        const _adjustDraftSaturation = (source: string, satDelta: number): string => {
                            if (!source) return source;
                            const _shiftSaturation = (hex: string): string => {
                                const rgb = _hexToRgb(hex);
                                if (!rgb) return hex;
                                const hsl = _rgbToHsl(rgb.r, rgb.g, rgb.b);
                                const nextS = Math.max(0, Math.min(1, hsl.s + satDelta));
                                const nextRgb = _hslToRgb(hsl.h, nextS, hsl.l);
                                return _rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
                            };
                            const parsed = parseBackgroundInput(source, tempTheme.background, tempTheme.border);
                            let next = source;
                            if (parsed.bgColor) {
                                const nextBg = _shiftSaturation(parsed.bgColor);
                                next = _replaceColorToken(next, parsed.bgColor, nextBg);
                            }
                            if (parsed.fgColor) {
                                const nextFg = _shiftSaturation(parsed.fgColor);
                                next = _replaceColorToken(next, parsed.fgColor, nextFg);
                                next = _replacePatternColors(next, parsed.pattern, (hex) => {
                                    if (hex.toLowerCase() !== parsed.fgColor!.toLowerCase()) return hex;
                                    return nextFg;
                                });
                            }
                            return next;
                        };

                        const _buildEditorContent = (): UIPart[] => {
                            const _parsed = parseBackgroundInput(bgDraft, tempTheme.background, tempTheme.border);
                            const _bgSwatch = _parsed.bgColor || "transparent";
                            const _hasPattern = !!_parsed.pattern;
                            const _patternSwatch = _hasPattern ? (_parsed.fgColor || "transparent") : "transparent";
                            const _previewAccent = _parsed.fgColor || tempTheme.border;
                            const _previewBase = _parsed.bgColor || tempTheme.background;
                            const _bgPreviewSrc = _hasPattern
                                ? buildRepeatedSvgBackgroundImage(_parsed.pattern, _previewBase, _previewAccent)
                                : "";
                            const _bgPreviewFill = _hasPattern
                                ? `linear-gradient(160deg, ${getInterpolatedColor(_previewBase, _previewAccent, 0.5)} 0%, ${_previewBase} 100%)`
                                : _previewBase;

                            return [
                                api.v1.ui.part.box({
                                    style: {
                                        display: "flex",
                                        flexDirection: "column",
                                        flexGrow: 1,
                                        minHeight: 0,
                                        marginTop: "0",
                                        marginBottom: "8px",
                                        padding: "0",
                                        border: "none"
                                    },
                                    content: [
                                        api.v1.ui.part.multilineTextInput({
                                            initialValue: bgDraft,
                                            placeholder: "#RRGGBB or SVG CSS",
                                            onChange: (v) => { bgDraft = v; },
                                            style: {
                                                width: "100%",
                                                height: "100%",
                                                minHeight: "320px",
                                                marginTop: "0",
                                                marginBottom: "0",
                                                lineHeight: "1.4",
                                                resize: "none",
                                                overflowY: "auto",
                                                whiteSpace: "pre-wrap",
                                                overflowWrap: "break-word"
                                            }
                                        })
                                    ]
                                }),
                                api.v1.ui.part.box({
                                    style: {
                                        display: "grid",
                                        gridTemplateColumns: "16px 16px 90px 1fr 1fr 1fr 1fr",
                                        gridTemplateRows: "auto auto auto",
                                        gap: "4px",
                                        alignItems: "stretch",
                                        border: "none",
                                        padding: "0"
                                    },
                                    content: [
                                        api.v1.ui.part.box({
                                            style: {
                                                gridColumn: "1", gridRow: "1 / span 3",
                                                width: "16px", minWidth: "16px",
                                                margin: "0",
                                                borderRadius: "4px",
                                                border: "none",
                                                background: _bgSwatch
                                            },
                                            content: []
                                        }),
                                        api.v1.ui.part.box({
                                            style: {
                                                gridColumn: "2", gridRow: "1 / span 3",
                                                width: "16px", minWidth: "16px",
                                                margin: "0",
                                                borderRadius: "4px",
                                                border: "none",
                                                background: _hasPattern ? _patternSwatch : "transparent"
                                            },
                                            content: []
                                        }),
                                        api.v1.ui.part.box({
                                            style: {
                                                gridColumn: "3", gridRow: "1 / span 3",
                                                width: "90px", height: "90px", minHeight: "90px", minWidth: "90px",
                                                margin: "0",
                                                borderRadius: "16px",
                                                border: `2px solid ${_previewAccent}`,
                                                boxShadow: "inset 0 0 12px rgba(0,0,0,0.6)",
                                                background: _bgPreviewFill,
                                                overflow: "hidden",
                                                position: "relative"
                                            },
                                            content: _bgPreviewSrc ? [
                                                api.v1.ui.part.image({
                                                    src: _bgPreviewSrc,
                                                    style: {
                                                        position: "absolute",
                                                        top: "-200%", left: "-200%",
                                                        width: "500%", height: "500%",
                                                        objectFit: "cover",
                                                        pointerEvents: "none",
                                                        opacity: "1"
                                                    }
                                                })
                                            ] : []
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Scale ÷2",
                                            style: { gridColumn: "4", gridRow: "1", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _scaleSvgDimensions(bgDraft, 0.5);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Scale ×2",
                                            style: { gridColumn: "5", gridRow: "1", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _scaleSvgDimensions(bgDraft, 2);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Scale -10",
                                            style: { gridColumn: "6", gridRow: "1", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _scaleSvgDimensionsByDelta(bgDraft, -10);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Scale +10",
                                            style: { gridColumn: "7", gridRow: "1", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _scaleSvgDimensionsByDelta(bgDraft, 10);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Lighter",
                                            style: { gridColumn: "4", gridRow: "2", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _adjustDraftBrightness(bgDraft, 1.1);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Darker",
                                            style: { gridColumn: "5", gridRow: "2", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _adjustDraftBrightness(bgDraft, 1 / 1.1);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Hue +",
                                            style: { gridColumn: "6", gridRow: "2", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _adjustDraftHue(bgDraft, 5);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Hue -",
                                            style: { gridColumn: "7", gridRow: "2", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _adjustDraftHue(bgDraft, -5);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Saturate",
                                            style: { gridColumn: "4", gridRow: "3", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _adjustDraftSaturation(bgDraft, 0.025);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "Desaturate",
                                            style: { gridColumn: "5", gridRow: "3", height: "28px", padding: "0 8px", margin: "0", width: "100%" },
                                            callback: async () => {
                                                bgDraft = _adjustDraftSaturation(bgDraft, -0.025);
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            iconId: "refresh", text: "Update",
                                            style: { gridColumn: "6", gridRow: "3", height: "28px", padding: "0 8px", margin: "0", width: "100%", textAlign: "left", justifyContent: "flex-start", gap: "6px" },
                                            callback: async () => {
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        }),
                                        api.v1.ui.part.button({
                                            iconId: "rotate-ccw", text: "Restore",
                                            style: { gridColumn: "7", gridRow: "3", height: "28px", padding: "0 8px", margin: "0", width: "100%", textAlign: "left", justifyContent: "flex-start", gap: "6px" },
                                            callback: async () => {
                                                bgDraft = restoreState;
                                                if (editorHandle) await editorHandle.update({ content: _buildEditorContent() });
                                            }
                                        })
                                    ]
                                }),
                                api.v1.ui.part.row({
                                    style: { justifyContent: "flex-end", gap: "8px", marginTop: "8px", marginBottom: "0" },
                                    content: [
                                        api.v1.ui.part.button({
                                            text: "❌ Cancel",
                                            style: { margin: "0", padding: "10px" },
                                            callback: async () => { if (editorHandle) editorHandle.close(); }
                                        }),
                                        api.v1.ui.part.button({
                                            text: "✔️ Accept",
                                            style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d", margin: "0", padding: "10px" },
                                            callback: async () => {
                                                tempCustomBg = _encodeSvgDataUriIfNeeded((bgDraft || "").trim());
                                                tempCustomBgVerified = false;
                                                tempCustomBgError = "";
                                                await _persistDraft();
                                                await savePrefs({ ...await getPrefs(), customBackground: tempCustomBg, customBackgroundVerified: false } as any);
                                                await rerenderCurrentPhoneScreen();
                                                if (editorHandle) editorHandle.close();
                                                if (modalHandle) modalHandle.close();
                                                await openSettingsModal(refreshCallback, _forcedActivePreset, undefined, tempCustomBg, tempCustomBgVerified, tempShowQualityNegativeBlock);
                                            }
                                        })
                                    ]
                                })
                            ];
                        };

                        editorHandle = await navModalOpen({
                            title: "Customize Background",
                            size: "medium",
                            content: _buildEditorContent()
                        });
                    };

                    return api.v1.ui.part.column({
                        style: { gap: "4px", marginBottom: "8px" },
                        content: [
                            api.v1.ui.part.row({
                                style: { alignItems: "center", gap: "6px", marginTop: "0", marginBottom: "0" },
                                content: [
                                    api.v1.ui.part.text({ text: "Custom Background", style: { fontSize: "0.82em", opacity: 0.75, flexGrow: 1, margin: "0" } }),
                                    api.v1.ui.part.button({
                                        text: "Create your own", iconId: "search",
                                        style: { fontSize: "0.75em", height: "22px", padding: "0px 27px 0 20px", marginTop: "0", marginBottom: "0" },
                                        callback: async () => {
                                            await navModalOpen({
                                                title: "Information",
                                                size: "small",
                                                content: [
                                                    api.v1.ui.part.column({
                                                        style: { gap: "10px" },
                                                        content: [
                                                            api.v1.ui.part.text({ text: "Specify a Hex color in a \"#RGB\" or \"#RRGGBB\" format. Use this site for better reference:", style: { margin: "0", lineHeight: "1.4" } }),
                                                            api.v1.ui.part.row({
                                                                style: { alignItems: "center", gap: "4px", justifyContent: "flex-start" },
                                                                content: [
                                                                    api.v1.ui.part.text({ text: "https://htmlcolorcodes.com", style: { margin: "0", opacity: 0.8, textDecoration: "underline" } }),
                                                                    api.v1.ui.part.button({ text: "", iconId: "clipboard", style: { padding: "0 6px", height: "26px", flexShrink: 0 }, callback: async () => { await copyToClipboard("https://htmlcolorcodes.com", "Link stored in clipboard", "Failed to copy link."); } })
                                                                ]
                                                            }),
                                                            api.v1.ui.part.text({ text: "Also you can find and paste a CSS code with a repeatable SVG pattern. Search the web for collections like this:", style: { margin: "0", lineHeight: "1.4" } }),
                                                            api.v1.ui.part.row({
                                                                style: { alignItems: "center", gap: "4px", justifyContent: "flex-start" },
                                                                content: [
                                                                    api.v1.ui.part.text({ text: "https://heropatterns.com", style: { margin: "0", opacity: 0.8, textDecoration: "underline" } }),
                                                                    api.v1.ui.part.button({ text: "", iconId: "clipboard", style: { padding: "0 6px", height: "26px", flexShrink: 0 }, callback: async () => { await copyToClipboard("https://heropatterns.com", "Link stored in clipboard", "Failed to copy link."); } })
                                                                ]
                                                            }),
                                                            api.v1.ui.part.text({ text: "You can manually set the values in the code to customize the scale and colors of the pattern.", style: { margin: "0", lineHeight: "1.4" } })
                                                        ]
                                                    })
                                                ]
                                            });
                                        }
                                    })
                                ]
                            }),
                            api.v1.ui.part.row({
                                style: { alignItems: "center", gap: "6px", marginTop: "0", marginBottom: "0" },
                                content: [
                                    api.v1.ui.part.box({
                                        id: "custom-bg-preview-wrap",
                                        style: {
                                            position: "relative",
                                            flexGrow: 1,
                                            height: "30px",
                                            marginTop: "0",
                                            marginBottom: "0",
                                            margin: "0",
                                            padding: "0",
                                            overflow: "hidden",
                                            background: "rgba(0,0,0,0.28)",
                                            border: tempCustomBgError ? "1px solid #e74c3c" : "1px solid rgba(255,255,255,0.22)",
                                            borderRadius: "6px"
                                        },
                                        content: [
                                            api.v1.ui.part.textInput({
                                                id: "custom-bg-preview-input",
                                                initialValue: tempCustomBg,
                                                placeholder: "#RRGGBB or SVG CSS",
                                                onChange: async (v) => {
                                                    tempCustomBg = (v || "").trim();
                                                    tempCustomBgVerified = false;
                                                    tempCustomBgError = "";
                                                    await _syncCustomBgPreview(false);
                                                },
                                                style: {
                                                    flexGrow: 1,
                                                    height: "100%",
                                                    marginTop: "0",
                                                    marginBottom: "0",
                                                    margin: "0",
                                                    padding: "0 4px",
                                                    paddingRight: "0",
                                                    textAlign: "left",
                                                    background: "transparent",
                                                    border: "none",
                                                    outline: "none",
                                                    boxShadow: "none",
                                                    pointerEvents: (tempCustomBg || "").trim().length >= 24 ? "none" : "auto",
                                                    opacity: (tempCustomBg || "").trim().length >= 24 ? "0.75" : "1"
                                                }
                                            }),
                                            api.v1.ui.part.button({
                                                id: "custom-bg-customize-btn",
                                                text: "Customize",
                                                style: {
                                                    position: "absolute",
                                                    left: "50%",
                                                    top: "50%",
                                                    transform: "translate(-50%, -50%)",
                                                    height: "24px",
                                                    minWidth: "unset",
                                                    padding: "0 10px",
                                                    margin: "0",
                                                    fontSize: "0.75em",
                                                    zIndex: 2,
                                                    opacity: (tempCustomBg || "").trim().length >= 24 ? "1" : "0",
                                                    pointerEvents: (tempCustomBg || "").trim().length >= 24 ? "auto" : "none",
                                                    boxShadow: "0 0 8px rgba(0,0,0,0.45)"
                                                },
                                                callback: async () => { await _openCustomBgEditor(); }
                                            })
                                        ]
                                    }),
                                    api.v1.ui.part.button({
                                        text: "Verify", iconId: "check",
                                        style: { height: "30px", padding: "0 8px", marginTop: "0", marginBottom: "0", flexShrink: 0, opacity: "1" },
                                        callback: async () => {
                                            const curTheme = (await getPrefs()).colorTheme || DEFAULT_THEME;
                                            const _storageValue = _encodeSvgDataUriIfNeeded(tempCustomBg.trim());
                                            const _parsed = parseBackgroundInput(_storageValue, curTheme.background, curTheme.border);
                                            const _err = _parsed.error || "";
                                            await _persistDraft();
                                            await savePrefs({ ...await getPrefs(), customBackground: _storageValue, customBackgroundVerified: !_err } as any);
                                            tempCustomBg = _makeSvgDataUriReadable(_storageValue);
                                            tempCustomBgVerified = !_err;
                                            tempCustomBgError = _err;
                                            if (modalHandle) modalHandle.close();
                                            await openSettingsModal(refreshCallback, _forcedActivePreset, _err || undefined, undefined, undefined, tempShowQualityNegativeBlock);
                                            refreshCallback();
                                        }
                                    }),
                                    api.v1.ui.part.button({
                                        text: "Reset", iconId: "refresh-cw",
                                        style: { height: "30px", padding: "0 8px", marginTop: "0", marginBottom: "0", flexShrink: 0 },
                                        callback: async () => {
                                            tempCustomBg = "";
                                            tempCustomBgVerified = false;
                                            tempCustomBgError = "";
                                            await _persistDraft();
                                            await savePrefs({ ...await getPrefs(), customBackground: "", customBackgroundVerified: false } as any);
                                            if (modalHandle) modalHandle.close();
                                            await openSettingsModal(refreshCallback, _forcedActivePreset, undefined, undefined, undefined, tempShowQualityNegativeBlock);
                                            refreshCallback();
                                        }
                                    })
                                ]
                            }),
                            ...(tempCustomBgError
                                ? [api.v1.ui.part.text({ text: tempCustomBgError, style: { fontSize: "0.78em", color: "#e74c3c", marginTop: "2px", marginBottom: "0", whiteSpace: "pre-wrap" } })]
                                : [])
                        ]
                    });
                })(),
                (() => {
                    // Theme indices for 2nd row (main palette), in display order: 8,3,2,4,7,6,5,9,1,18
                    const ORDER = [7, 2, 1, 3, 6, 5, 4, 8, 0, 17];

                    // Muted grey tints matching each theme's hue (row 1)
                    // First button uses CSS variable background/border so it always matches the current UI theme
                    const GREY_TINTS: ColorTheme[] = [
                        { background: "var(--background)",  border: "var(--background-color)",     textColor: "#cccccc" }, // current theme bg
                        { background: "linear-gradient(160deg, #1e1919 0%, #301e1e 100%)", border: "rgba(200,60,60,0.09)",    textColor: "#e0c8c8" }, // crimson tint
                        { background: "linear-gradient(160deg, #181d18 0%, #1e2e1e 100%)", border: "rgba(60,180,80,0.09)",    textColor: "#c8e0c8" }, // forest tint
                        { background: "linear-gradient(160deg, #18191e 0%, #1e2330 100%)", border: "rgba(40,140,220,0.09)",   textColor: "#c8d0e0" }, // ocean tint
                        { background: "linear-gradient(160deg, #181e1e 0%, #1e2e2e 100%)", border: "rgba(40,180,180,0.09)",   textColor: "#c8dcdc" }, // teal tint
                        { background: "linear-gradient(160deg, #1a181e 0%, #261e30 100%)", border: "rgba(180,60,200,0.09)",   textColor: "#d8c8e0" }, // violet tint
                        { background: "linear-gradient(160deg, #1e1b18 0%, #2e2a1e 100%)", border: "rgba(200,160,40,0.09)",   textColor: "#e0dac8" }, // amber tint
                        { background: "linear-gradient(160deg, #1e1a18 0%, #2e231e 100%)", border: "rgba(220,100,40,0.09)",   textColor: "#e0d0c8" }, // copper tint
                        { background: "linear-gradient(160deg, #1a181e 0%, #231e2e 100%)", border: "rgba(100,100,255,0.09)",  textColor: "#ccc8e0" }, // purple tint
                        { background: "linear-gradient(160deg, #1e1818 0%, #2e1e22 100%)", border: "rgba(240,100,160,0.09)",  textColor: "#e0c8cc" }, // rose tint
                    ];

                    // Dark (50% brightness) versions of main themes (row 3)
                    const DARK_THEMES: ColorTheme[] = [
                        { background: "linear-gradient(160deg, #0d0d0d 0%, #171717 100%)", border: "rgba(160,160,160,0.2)",  textColor: "#aaaaaa" }, // mono dark
                        { background: "linear-gradient(160deg, #0d0606 0%, #1d0808 100%)", border: "rgba(200,60,60,0.25)",   textColor: "#cc9898" }, // crimson dark
                        { background: "linear-gradient(160deg, #060f06 0%, #051d0d 100%)", border: "rgba(60,180,80,0.25)",   textColor: "#88bb98" }, // forest dark
                        { background: "linear-gradient(160deg, #060d17 0%, #051524 100%)", border: "rgba(40,140,220,0.28)",  textColor: "#8899bb" }, // ocean dark
                        { background: "linear-gradient(160deg, #060f0f 0%, #051a1a 100%)", border: "rgba(40,180,180,0.28)",  textColor: "#88aaaa" }, // teal dark
                        { background: "linear-gradient(160deg, #0d060f 0%, #1a051d 100%)", border: "rgba(180,60,200,0.25)",  textColor: "#aa88bb" }, // violet dark
                        { background: "linear-gradient(160deg, #0f0d06 0%, #1d1605 100%)", border: "rgba(200,160,40,0.28)",  textColor: "#bbaa88" }, // amber dark
                        { background: "linear-gradient(160deg, #0d0806 0%, #1d1005 100%)", border: "rgba(220,100,40,0.28)",  textColor: "#bb9988" }, // copper dark
                        { background: "linear-gradient(160deg, #0d0d17 0%, #160d23 100%)", border: "rgba(100,100,255,0.22)", textColor: "#9999cc" }, // purple dark
                        { background: "linear-gradient(160deg, #09040c 0%, #0f0514 100%)", border: "rgba(240,100,160,0.25)", textColor: "#bb8898" }, // rose dark
                    ];

                    // Light versions of main themes (row 4)
                    const LIGHT_THEMES: ColorTheme[] = [
                        { background: "linear-gradient(160deg, #e8e8e8 0%, #d8d8d8 100%)", border: "rgba(80,80,80,0.3)",     textColor: "#222222" }, // mono light
                        { background: "linear-gradient(160deg, #ede0e0 0%, #d8bebe 100%)", border: "rgba(160,40,40,0.35)",   textColor: "#2a0808" }, // crimson light
                        { background: "linear-gradient(160deg, #e0ede0 0%, #bed8be 100%)", border: "rgba(40,140,60,0.35)",   textColor: "#082a08" }, // forest light
                        { background: "linear-gradient(160deg, #e0e8f0 0%, #bed0e8 100%)", border: "rgba(40,100,180,0.35)",  textColor: "#08102a" }, // ocean light
                        { background: "linear-gradient(160deg, #e0eded 0%, #bed8d8 100%)", border: "rgba(40,140,140,0.35)",  textColor: "#082020" }, // teal light
                        { background: "linear-gradient(160deg, #ece0f0 0%, #d4bee8 100%)", border: "rgba(120,40,160,0.35)",  textColor: "#1a0828" }, // violet light
                        { background: "linear-gradient(160deg, #f0ece0 0%, #e8d8b0 100%)", border: "rgba(160,120,20,0.4)",   textColor: "#281a00" }, // amber light
                        { background: "linear-gradient(160deg, #f0e8e0 0%, #e8cebc 100%)", border: "rgba(160,80,20,0.4)",    textColor: "#281008" }, // copper light
                        { background: "linear-gradient(160deg, #e8e8f8 0%, #d4cce8 100%)", border: "rgba(60,60,180,0.3)",    textColor: "#0a0820" }, // purple light
                        { background: "linear-gradient(160deg, #f0e0e8 0%, #e8c8d4 100%)", border: "rgba(180,60,100,0.35)",  textColor: "#280818" }, // rose light
                    ];

                    // Mid-tone versions — between main palette and light (row between 3 and 4)
                    const MID_THEMES: ColorTheme[] = [
                        { background: "linear-gradient(160deg, #484848 0%, #585858 100%)", border: "rgba(120,120,120,0.3)",  textColor: "#e0e0e0" }, // mono mid
                        { background: "linear-gradient(160deg, #5a2020 0%, #7a2828 100%)", border: "rgba(200,60,60,0.35)",   textColor: "#f0c8c8" }, // crimson mid
                        { background: "linear-gradient(160deg, #1a4a1a 0%, #1e5c2a 100%)", border: "rgba(60,180,80,0.35)",   textColor: "#c0e8c8" }, // forest mid
                        { background: "linear-gradient(160deg, #1a2e52 0%, #1a3a6a 100%)", border: "rgba(40,140,220,0.4)",   textColor: "#b8d8f8" }, // ocean mid
                        { background: "linear-gradient(160deg, #1a4040 0%, #1a5050 100%)", border: "rgba(40,180,180,0.4)",   textColor: "#b0e8e8" }, // teal mid
                        { background: "linear-gradient(160deg, #3a1a4a 0%, #4a1a5c 100%)", border: "rgba(180,60,200,0.38)",  textColor: "#e8c0f8" }, // violet mid
                        { background: "linear-gradient(160deg, #4a3a10 0%, #5c4a10 100%)", border: "rgba(200,160,40,0.4)",   textColor: "#f8e8b0" }, // amber mid
                        { background: "linear-gradient(160deg, #4a2a10 0%, #5c3214 100%)", border: "rgba(220,100,40,0.4)",   textColor: "#f8d0b0" }, // copper mid
                        { background: "linear-gradient(160deg, #282858 0%, #30286a 100%)", border: "rgba(100,100,255,0.35)", textColor: "#d0d0f8" }, // purple mid
                        { background: "linear-gradient(160deg, #4a1a2a 0%, #5c1e32 100%)", border: "rgba(240,100,160,0.38)", textColor: "#f8c0d8" }, // rose mid
                    ];

                    const makeBtn = (theme: ColorTheme) => {
                        const isActive = tempTheme.background === theme.background;
                        return api.v1.ui.part.button({
                            text: "",
                            style: {
                                width: "30px", minWidth: "30px", height: "15px", padding: "0",
                                borderRadius: "4px",
                                background: theme.background,
                                border: `2px solid ${isActive ? theme.textColor : theme.border}`,
                                boxShadow: isActive ? `0 0 0 2px ${theme.textColor}` : "none",
                                flexShrink: 0,
                                marginTop: "0", marginBottom: "0"
                            },
                            callback: async () => {
                                // 9.1.11: onto the settings of now, with the boxes that the player ticked.
                                tempTheme = theme;
                                tempCustomBg = "";
                                tempCustomBgVerified = false;
                                await _persistDraft();
                                if (modalHandle) modalHandle.close();
                                refreshCallback();
                            }
                        });
                    };

                    const makeRow = (themes: ColorTheme[], marginBottom?: string) => api.v1.ui.part.row({
                        style: { gap: "4px", flexWrap: "nowrap", paddingTop: "4px", marginBottom: marginBottom || "0" },
                        content: themes.map(makeBtn)
                    });

                    return api.v1.ui.part.column({
                        style: { gap: "0" },
                        content: [
                            makeRow(GREY_TINTS),
                            makeRow(DARK_THEMES),
                            makeRow(ORDER.map(i => THEMES[i])),
                            makeRow(MID_THEMES),
                            makeRow(LIGHT_THEMES, "8px"),
                        ]
                    });
                })(),
    ];
    const _msgDisplayA: UIPart[] = [
                api.v1.ui.part.checkboxInput({
                    label: "Use multiline input field (send with Ctrl+Enter)",
                    initialValue: tempMultiline,
                    style: { border: "none", background: "transparent" },
                    onChange: (val) => { tempMultiline = val; }
                }),
                // 9.1.9: newest message first, so a new message shows without a scroll.
                api.v1.ui.part.checkboxInput({
                    label: "New Messages at Top",
                    initialValue: tempChatNewestAtTop,
                    style: { border: "none", background: "transparent" },
                    onChange: (val) => { tempChatNewestAtTop = val; }
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Stretch the text to message box constraints",
                                initialValue: tempChatJustifyText,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: async (val) => { tempChatJustifyText = val; await _refreshChatSettingsInlineIcons(); }
                            })]
                        }),
                        api.v1.ui.part.button({
                            id: "settings-chat-justify-icon",
                            iconId: tempChatJustifyText ? "align-justify" : "align-left",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
    ];
    const _msgControls: UIPart[] = [
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Show direct message shortcut in group chats",
                                initialValue: tempProfileShortcut,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempProfileShortcut = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "mail",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Show generate button next to group members",
                                initialValue: tempEnableGenShortcut,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempEnableGenShortcut = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "play-circle",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Show swipe controls in character messages",
                                initialValue: tempEnableSwipe,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: async (val) => { tempEnableSwipe = val; await _refreshChatSettingsInlineIcons(); }
                            })]
                        }),
                        api.v1.ui.part.button({
                            id: "settings-chat-swipe-icon",
                            iconId: tempEnableSwipe ? "code" : "terminal",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Show persona's simulated send button",
                                initialValue: tempShowSimButton,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempShowSimButton = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            id: "settings-chat-sim-btn-icon",
                            iconId: "cpu",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Allow message editing for other characters",
                                initialValue: tempAllowEdit,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempAllowEdit = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "pen-tool",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
    ];
    const _msgDefaultsA: UIPart[] = [
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Allow contacts to send images (off = no images at all)",
                                initialValue: tempEnableChatImages,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempEnableChatImages = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "image",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Reduce the likelihood of recurring emoticons",
                                initialValue: tempFilterSameEmos,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempFilterSameEmos = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "smile",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Pick group speaker in two steps (+1 short AI call)",
                                initialValue: tempGroupTwoStepSpeaker,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempGroupTwoStepSpeaker = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "users",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
                api.v1.ui.part.text({
                    text: "When nobody is named in a group chat, a short first AI call picks who replies next, then the reply runs as that character alone. Skipped when the speaker is already known.",
                    style: { fontSize: "0.72em", opacity: "0.6", margin: "0 0 4px", lineHeight: "1.35" }
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "6px", margin: "0", padding: "0", flexWrap: "nowrap" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: 1, minWidth: 0, margin: "0", padding: "0", border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Allow multiple group members to reply at once (default)",
                                initialValue: tempGroupMultiReply,
                                style: { border: "none", outline: "none", boxShadow: "none", background: "transparent" },
                                onChange: (val) => { tempGroupMultiReply = val; }
                            })]
                        }),
                        api.v1.ui.part.button({
                            iconId: "message-circle",
                            text: "",
                            style: { width: "18px", minWidth: "18px", height: "18px", padding: "0", margin: "0", marginLeft: "auto", border: "none", background: "transparent", opacity: "0.7", pointerEvents: "none" },
                            callback: async () => {}
                        })
                    ]
                }),
                api.v1.ui.part.text({
                    text: "In group and location chats, 1 to 3 available members may respond in the same turn. Can also be toggled per chat in Who talks next? or This chat.",
                    style: { fontSize: "0.72em", opacity: "0.6", margin: "0 0 4px", lineHeight: "1.35" }
                }),
    ];
    const _msgDisplayB: UIPart[] = [
                (() => {
                    const _refreshUiLimitField = async () => {
                        await api.v1.ui.updateParts([
                            {
                                id: "settings-ui-limit-display",
                                text: String(tempUiMessageLimit),
                            } as any
                        ]);
                    };
                    const _setUiMessageLimit = async (nextValue: number) => {
                        tempUiMessageLimit = clampUiMessageLimit(nextValue);
                        tempUiMessageLimitInput = String(tempUiMessageLimit);
                        await _refreshUiLimitField();
                    };
                    const _handleUiMessageLimitInput = async (raw: string) => {
                        const digitsOnly = (raw || "").replace(/\D+/g, "");
                        if (!digitsOnly) {
                            tempUiMessageLimitInput = "";
                            await _refreshUiLimitField();
                            return;
                        }
                        await _setUiMessageLimit(parseInt(digitsOnly, 10));
                    };
                    const _stepBtn = (label: string, delta: number): UIPart => api.v1.ui.part.button({
                        text: label,
                        style: {
                            minWidth: "24px",
                            width: "24px",
                            height: "24px",
                            padding: "0",
                            margin: "0",
                            fontSize: "0.78em",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            flexShrink: 0,
                            color: delta < 0 ? "#f0c8c8" : "#c8f0c8"
                        },
                        callback: async () => { await _setUiMessageLimit(tempUiMessageLimit + delta); }
                    });
                    return api.v1.ui.part.row({
                        style: { alignItems: "center", gap: "6px", marginTop: "4px", marginBottom: "0", flexWrap: "nowrap" },
                        content: [
                            api.v1.ui.part.text({ text: "Displayed messages", style: { fontSize: "0.85em", flexGrow: 1, margin: "0" } }),
                            _stepBtn("-12", -12),
                            _stepBtn("-4", -4),
                            api.v1.ui.part.text({
                                id: "settings-ui-limit-display",
                                text: String(tempUiMessageLimit),
                                style: { width: "36px", minWidth: "36px", textAlign: "center", flexShrink: 0, fontSize: "0.9em", fontWeight: "bold", margin: "0" }
                            } as any),
                            _stepBtn("+4", 4),
                            _stepBtn("+12", 12)
                        ]
                    });
                })(),
                (() => {
                    const _refreshChatFontSizeField = async () => {
                        await api.v1.ui.updateParts([
                            {
                                id: "settings-chat-font-size-display",
                                text: `Font size is ${tempChatFontSize}px`,
                                style: { fontSize: `${tempChatFontSize}px`, margin: "0", lineHeight: "1.2", textAlign: "center", flexGrow: 1 }
                            } as any
                        ]);
                    };
                    const _setChatFontSize = async (nextValue: number) => {
                        tempChatFontSize = clampChatFontSize(nextValue);
                        await _refreshChatFontSizeField();
                    };
                    const _sizeBtn = (delta: number): UIPart => api.v1.ui.part.button({
                        text: "",
                        iconId: delta < 0 ? "minus" : "plus",
                        style: {
                            minWidth: "24px",
                            width: "24px",
                            height: "24px",
                            padding: "0",
                            margin: "0",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            flexShrink: 0
                        },
                        callback: async () => { await _setChatFontSize(tempChatFontSize + delta); }
                    });
                    return api.v1.ui.part.row({
                        style: { alignItems: "center", gap: "6px", marginTop: "4px", marginBottom: "0", flexWrap: "nowrap" },
                        content: [
                            api.v1.ui.part.text({ text: "Messages font size", style: { fontSize: "0.85em", margin: "0", flexShrink: 0 } }),
                            _sizeBtn(-1),
                            api.v1.ui.part.text({
                                id: "settings-chat-font-size-display",
                                text: `Font size is ${tempChatFontSize}px`,
                                style: { fontSize: `${tempChatFontSize}px`, margin: "0", lineHeight: "1.2", textAlign: "center", flexGrow: 1 }
                            } as any),
                            _sizeBtn(1)
                        ]
                    });
                    })(),
    ];
    const _msgLanguage: UIPart[] = [
                api.v1.ui.part.text({ text: "Preferable Language and manner of speech", style: { fontSize: "0.8em", opacity: 0.7, margin: "4px 0 0 0" } }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "0", height: "32px", margin: "0", paddingRight: "4px" },
                    content: [
                        api.v1.ui.part.textInput({
                            initialValue: tempMessengerLanguage,
                            placeholder: "e.g. Russian pre-revolutionary",
                            onChange: async (val) => { tempMessengerLanguage = val; },
                            style: PREF_LANG_INPUT_STYLE
                        }),
                        api.v1.ui.part.button({
                            iconId: "x", text: "",
                            style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                            callback: async () => {
                                tempMessengerLanguage = "";
                                await savePrefs({ ...(await getPrefs()), messengerLanguage: "" });
                                if (modalHandle) modalHandle.close();
                                await _persistDraft(); await openSettingsModal(refreshCallback);
                            }
                        })
                    ]
                }),
    ];
    const _messengerSection =         // ── Messenger Interface ──────────────────────────────────────────
        collapsibleSection("settings-messenger-preferences-section", "Messenger Preferences", [
                ...(_settingsView === "chats" ? [] : memorySettingsRows()),
                ..._msgLook, ..._msgDisplayA, ..._msgControls, ..._msgDefaultsA, ..._msgDisplayB, ..._msgLanguage
        ]);
    const _chatsSplitSections: UIPart[] = [
        collapsibleSection("settings-chats-display-section", "Display", [..._msgDisplayA, ..._msgDisplayB]),
        collapsibleSection("settings-chats-controls-section", "Controls", _msgControls),
        collapsibleSection("settings-chats-defaults-section", "Defaults for every chat", [..._msgDefaultsA, ..._msgLanguage]),
        collapsibleSection("settings-chats-colours-section", "Colours and background", _msgLook, true)
    ];
    const _backgroundActivitySection =
        collapsibleSection("settings-background-activity-section", "Background Activity", (() => {
            const _bgSave = async (patch: Partial<UserPrefs>) => {
                await savePrefs({ ...await getPrefs(), ...patch });
            };
            const _reopenBgSettings = async () => {
                if (modalHandle) modalHandle.close();
                await _persistDraft(); await openSettingsModal(refreshCallback);
            };
            return [
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "4px", margin: "0 0 6px 0", padding: "0" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: "1", minWidth: 0, background: "transparent", border: "none", outline: "none", boxShadow: "none", margin: "0", padding: "0" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Messenger",
                                initialValue: tempMessengerActivity,
                                style: { margin: "0", marginLeft: "0", padding: "0", paddingLeft: "0", border: "none", background: "transparent", outline: "none", boxShadow: "none" },
                                onChange: async (v) => {
                                    tempMessengerActivity = v;
                                    await _bgSave({ messengerActivity: v });
                                }
                            })]
                        }),
                        ...buildBackgroundActivityRateControls({
                            rate: tempMessengerActivityRate,
                            rateFirst: "minus",
                            onRateChange: async (next) => {
                                tempMessengerActivityRate = next;
                                await _bgSave({ messengerActivityRate: next });
                                await _reopenBgSettings();
                            }
                        }),
                        api.v1.ui.part.button({
                            iconId: "filter",
                            text: "",
                            style: {
                                width: "20px",
                                minWidth: "20px",
                                height: "20px",
                                padding: "0",
                                margin: "0",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                textAlign: "center"
                            },
                            callback: async () => {
                                if (modalHandle) modalHandle.close();
                                await openMessengerInboxFilterModal(async () => { await _persistDraft(); await openSettingsModal(refreshCallback); });
                            }
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "4px", margin: "0px 0px 6px", padding: "0" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: "1", minWidth: 0, background: "transparent", border: "none", outline: "none", boxShadow: "none", margin: "0", padding: "0" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Scrollr",
                                initialValue: tempScrollrActivity,
                                style: { margin: "0", marginLeft: "0", padding: "0", paddingLeft: "0", border: "none", background: "transparent", outline: "none", boxShadow: "none" },
                                onChange: async (v) => {
                                    tempScrollrActivity = v;
                                    await _bgSave({ enableScrollrActivity: v });
                                }
                            })]
                        }),
                        ...buildBackgroundActivityRateControls({
                            rate: tempScrollrActivityRate,
                            rateFirst: "minus",
                            onRateChange: async (next) => {
                                tempScrollrActivityRate = next;
                                await _bgSave({ scrollrActivityRate: next });
                                await _reopenBgSettings();
                            }
                        }),
                        api.v1.ui.part.button({
                            iconId: "filter",
                            text: "",
                            style: {
                                width: "20px",
                                minWidth: "20px",
                                height: "20px",
                                padding: "0",
                                margin: "0",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                textAlign: "center"
                            },
                            callback: async () => {
                                if (modalHandle) modalHandle.close();
                                await openScrollrFeedAccountsModal(async () => { await _persistDraft(); await openSettingsModal(refreshCallback); });
                            }
                        })
                    ]
                }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "4px", margin: "0", padding: "0", opacity: _settingsAdultContentEnabled ? "1" : "0.45" },
                    content: [
                        api.v1.ui.part.box({
                            style: { flexGrow: "1", minWidth: 0, background: "transparent", border: "none", outline: "none", boxShadow: "none", margin: "0", padding: "0" },
                            content: [api.v1.ui.part.checkboxInput({
                                label: "Lustron",
                                initialValue: tempLustronActivity,
                                disabled: !_settingsAdultContentEnabled,
                                style: { margin: "0", marginLeft: "0", padding: "0", paddingLeft: "0", border: "none", background: "transparent", outline: "none", boxShadow: "none" },
                                onChange: async (v) => {
                                    if (!_settingsAdultContentEnabled) return;
                                    tempLustronActivity = v;
                                    await _bgSave({ enableLustronActivity: v });
                                }
                            })]
                        }),
                        ...buildBackgroundActivityRateControls({
                            rate: tempLustronActivityRate,
                            rateFirst: "minus",
                            disabled: !_settingsAdultContentEnabled,
                            onRateChange: async (next) => {
                                if (!_settingsAdultContentEnabled) return;
                                tempLustronActivityRate = next;
                                await _bgSave({ lustronActivityRate: next });
                                await _reopenBgSettings();
                            }
                        }),
                        api.v1.ui.part.button({
                            iconId: "filter",
                            text: "",
                            disabled: !_settingsAdultContentEnabled,
                            style: {
                                width: "20px",
                                minWidth: "20px",
                                height: "20px",
                                padding: "0",
                                margin: "0",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                textAlign: "center",
                                opacity: _settingsAdultContentEnabled ? "1" : "0.45"
                            },
                            callback: async () => {
                                if (!_settingsAdultContentEnabled) return;
                                if (modalHandle) modalHandle.close();
                                await openLustronFeedAccountsModal(async () => { await _persistDraft(); await openSettingsModal(refreshCallback); });
                            }
                        })
                    ]
                }),
                ...(() => {
                    const extAppsWithPlayerAct = Array.from(_externalApps.values())
                        .filter(m => !!m.playerActivity)
                        .sort((a, b) => (a.playerActivity?.label || a.label).toLowerCase().localeCompare((b.playerActivity?.label || b.label).toLowerCase()));
                    const extRows: UIPart[] = [];
                    for (const m of extAppsWithPlayerAct) {
                        if (m.adultOnly === true && shouldHideAdultApps(cur, _settingsAdultContentEnabled))
                            continue;
                        const isAdultBlocked = m.adultOnly === true && !_settingsAdultContentEnabled;
                        const resolved = resolveExternalPlayerActivity(m, cur);
                        const rowLabel = m.playerActivity!.label || `${m.emoji ? `${m.emoji} ` : ""}${m.label}`;
                        extRows.push(api.v1.ui.part.row({
                            style: { alignItems: "center", gap: "4px", margin: "0 0 6px 0", padding: "0", opacity: isAdultBlocked ? "0.45" : "1" },
                            content: [
                                api.v1.ui.part.box({
                                    style: { flexGrow: "1", minWidth: 0, background: "transparent", border: "none", outline: "none", boxShadow: "none", margin: "0", padding: "0" },
                                    content: [api.v1.ui.part.checkboxInput({
                                        label: rowLabel,
                                        initialValue: resolved.enabled,
                                        disabled: isAdultBlocked,
                                        style: { margin: "0", marginLeft: "0", padding: "0", paddingLeft: "0", border: "none", background: "transparent", outline: "none", boxShadow: "none" },
                                        onChange: async (v) => {
                                            if (isAdultBlocked) return;
                                            await setExternalPlayerActivity(m.appId, { enabled: !!v }, true);
                                        }
                                    })]
                                }),
                                ...buildBackgroundActivityRateControls({
                                    rate: resolved.rate,
                                    rateFirst: "minus",
                                    disabled: isAdultBlocked,
                                    onRateChange: async (next) => {
                                        if (isAdultBlocked) return;
                                        await setExternalPlayerActivity(m.appId, { rate: next }, true);
                                        await _reopenBgSettings();
                                    }
                                }),
                                api.v1.ui.part.button({
                                    iconId: "filter",
                                    text: "",
                                    disabled: isAdultBlocked,
                                    style: {
                                        width: "20px",
                                        minWidth: "20px",
                                        height: "20px",
                                        padding: "0",
                                        margin: "0",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        textAlign: "center",
                                        opacity: isAdultBlocked ? "0.45" : "1"
                                    },
                                    callback: async () => {
                                        if (isAdultBlocked) return;
                                        if (modalHandle) modalHandle.close();
                                        await openExternalPlayerActivityFilterModal(m.appId, async () => {
                                            await _persistDraft();
                                            await openSettingsModal(refreshCallback);
                                        });
                                    }
                                })
                            ]
                        }));
                    }
                    if (!extRows.length) return [];
                    return [
                        api.v1.ui.part.text({
                            text: "External apps",
                            style: { fontSize: "0.75em", opacity: "0.65", margin: "8px 0 4px 0" }
                        }),
                        ...extRows
                    ];
                })()
            ];
        })());
    const _scrollrSection =         // ── Scrollr Preferences ──────────────────────────────────────────
        collapsibleSection("settings-scrollr-preferences-section", "Scrollr Preferences", (() => {
                const _sp = cur as any;
                let _sInbox        = _sp.scrollrEnableInbox       !== false;
                let _sActivity     = typeof _sp.scrollrUsersActivity    === "number" ? _sp.scrollrUsersActivity    : 70;
                let _sIntl         = _sp.scrollrUsersInternational !== false;
                let _sFilterAds    = typeof _sp.scrollrFilterAds    === "number" ? _sp.scrollrFilterAds    : 10;
                let _sFilterSex    = typeof _sp.scrollrFilterSexual === "number" ? _sp.scrollrFilterSexual : 2;
                let _sFilterPerv   = typeof _sp.scrollrFilterPerverted === "number" ? _sp.scrollrFilterPerverted : 0;
                let _sFilterTox    = typeof _sp.scrollrFilterToxic  === "number" ? _sp.scrollrFilterToxic  : 5;
                let _sFilterHate   = typeof _sp.scrollrFilterHateful === "number" ? _sp.scrollrFilterHateful : 0;
                let _sFilterCreepy = typeof _sp.scrollrFilterCreepy  === "number" ? _sp.scrollrFilterCreepy  : 2;
                let _sLanguage     = tempScrollrLanguage;

                const _sSave = async (patch: Partial<UserPrefs>) => {
                    await savePrefs({ ...await getPrefs(), ...patch });
                };
                // Filter levels: Low=10, Medium=5, Strong=2, MAX=0
                const FILTER_LEVELS: [string, number][] = [["Low",10],["Medium",5],["Strong",2],["MAX",0]];
                const FILTER_BORDER: Record<string, string> = {
                    Low: "rgba(163, 230, 169, 0.65)",
                    Medium: "rgba(254, 240, 138, 0.68)",
                    Strong: "rgba(253, 186, 116, 0.68)",
                    MAX: "rgba(252, 165, 165, 0.70)"
                };

                const ACTIVITY_VALS: number[] = [0, 10, 30, 50, 70, 90, 100];

                const _activeBtnStyle = (isActive: boolean): Record<string, string> => (
                    isActive
                        ? {
                            backgroundColor: "var(--loader-color, #6366f1)",
                            color: "var(--background-color, #111)",
                            borderColor: "var(--loader-color, #6366f1)"
                        }
                        : {}
                );

                const _makeFilterRow = (
                    label: string,
                    currentVal: number,
                    prefKey: keyof UserPrefs,
                    setLocal: (v: number) => void
                ): UIPart => api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "4px", margin: "0 0 4px 0" },
                    content: [
                        api.v1.ui.part.text({
                            text: label,
                            style: { fontSize: "0.78em", width: "68px", minWidth: "68px", margin: "0", opacity: "0.85" }
                        }),
                        ...FILTER_LEVELS.map(([lvlLabel, lvlVal]) => {
                            const isActive = currentVal === lvlVal;
                            const borderCol = FILTER_BORDER[lvlLabel] || "rgba(255,255,255,0.25)";
                            return api.v1.ui.part.button({
                                text: lvlLabel,
                                style: {
                                    flexGrow: 1,
                                    height: "22px",
                                    padding: "0",
                                    margin: "0",
                                    fontSize: "0.74em",
                                    textAlign: "center",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    ...(isActive
                                        ? {
                                            backgroundColor: borderCol,
                                            color: "#111111",
                                            borderColor: borderCol,
                                            fontWeight: "bold"
                                        }
                                        : {
                                            borderColor: borderCol
                                        })
                                },
                                callback: async () => {
                                    setLocal(lvlVal);
                                    await _sSave({ [prefKey]: lvlVal } as Partial<UserPrefs>);
                                    if (modalHandle) modalHandle.close();
                                    await _persistDraft();
                                    await openSettingsModal(refreshCallback);
                                }
                            });
                        })
                    ]
                });

                return [
                    api.v1.ui.part.row({
                        style: { alignItems: "center", gap: "10px", margin: "0 0 4px 0" },
                        content: [
                            api.v1.ui.part.box({
                                style: { flexGrow: "1", background: "transparent", border: "none", outline: "none", boxShadow: "none", margin: "0" },
                                content: [api.v1.ui.part.checkboxInput({
                                    label: "Enable Inbox",
                                    initialValue: _sInbox,
                                    style: { margin: "0", border: "none", background: "transparent", outline: "none", boxShadow: "none" },
                                    onChange: async (v) => { _sInbox = v; await _sSave({ scrollrEnableInbox: v }); }
                                })]
                            }),
                            api.v1.ui.part.box({
                                style: { flexGrow: "1", background: "transparent", border: "none", outline: "none", boxShadow: "none", margin: "0" },
                                content: [api.v1.ui.part.checkboxInput({
                                    label: "International Server",
                                    initialValue: _sIntl,
                                    style: { margin: "0", border: "none", background: "transparent", outline: "none", boxShadow: "none" },
                                    onChange: async (v) => { _sIntl = v; await _sSave({ scrollrUsersInternational: v }); }
                                })]
                            })
                        ]
                    }),
                    api.v1.ui.part.text({ text: "Users Activity (non-character comments rate)", style: { fontSize: "0.8em", opacity: 0.8, margin: "4px 0 2px 0" } }),
                    api.v1.ui.part.row({
                        style: { gap: "4px", margin: "0px 0px 8px" },
                        content: ACTIVITY_VALS.map(v => {
                            const isActive = _sActivity === v;
                            return api.v1.ui.part.button({
                                text: `${v}%`,
                                style: { flexGrow: 1, height: "22px", padding: "0", margin: "0", fontSize: "0.75em", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", ..._activeBtnStyle(isActive) },
                                callback: async () => {
                                    _sActivity = v;
                                    await _sSave({ scrollrUsersActivity: v });
                                    if (modalHandle) modalHandle.close();
                                    await _persistDraft(); await openSettingsModal(refreshCallback);
                                }
                            });
                        })
                    }),
                    api.v1.ui.part.text({ text: "Sensitive Content Filters (MAX = prohibited)", style: { fontSize: "0.8em", opacity: 0.8, margin: "4px 0 2px 0" } }),
                    _makeFilterRow("Ads",       _sFilterAds,    "scrollrFilterAds",        (v) => { _sFilterAds    = v; }),
                    _makeFilterRow("Sexual",    _sFilterSex,    "scrollrFilterSexual",     (v) => { _sFilterSex    = v; }),
                    _makeFilterRow("Perverted", _sFilterPerv,   "scrollrFilterPerverted",  (v) => { _sFilterPerv   = v; }),
                    _makeFilterRow("Toxic",     _sFilterTox,    "scrollrFilterToxic",      (v) => { _sFilterTox    = v; }),
                    _makeFilterRow("Hateful",   _sFilterHate,   "scrollrFilterHateful",    (v) => { _sFilterHate   = v; }),
                    _makeFilterRow("Creepy",    _sFilterCreepy, "scrollrFilterCreepy",     (v) => { _sFilterCreepy = v; }),
                    api.v1.ui.part.text({ text: "Preferable Language and manner of speech", style: { fontSize: "0.8em", opacity: 0.7, margin: "4px 0 0 0" } }),
                    api.v1.ui.part.row({
                        style: { alignItems: "center", gap: "0", height: "32px", margin: "0", paddingRight: "4px" },
                        content: [
                            api.v1.ui.part.textInput({
                                initialValue: _sLanguage,
                                placeholder: "e.g. Russian pre-revolutionary",
                                onChange: async (val) => {
                                    _sLanguage = val;
                                    tempScrollrLanguage = val;
                                    await _sSave({ scrollrLanguage: val.trim() });
                                },
                                style: PREF_LANG_INPUT_STYLE
                            }),
                            api.v1.ui.part.button({
                                iconId: "x", text: "",
                                style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                                callback: async () => {
                                    _sLanguage = "";
                                    tempScrollrLanguage = "";
                                    await _sSave({ scrollrLanguage: "" });
                                    if (modalHandle) modalHandle.close();
                                    await _persistDraft(); await openSettingsModal(refreshCallback);
                                }
                            })
                        ]
                    })
                ];
            })());
    const _bloomrSection =
        collapsibleSection("settings-bloomr-preferences-section", "Bloomr Preferences", (() => {
            let _bLanguage = tempBloomrLanguage;
            const _bSave = async (patch: Partial<UserPrefs>) => {
                await savePrefs({ ...await getPrefs(), ...patch });
            };
            return [
                api.v1.ui.part.text({ text: "Preferable Language and manner of speech", style: { fontSize: "0.8em", opacity: 0.7, margin: "4px 0 0 0" } }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "0", height: "32px", margin: "0", paddingRight: "4px" },
                    content: [
                        api.v1.ui.part.textInput({
                            initialValue: _bLanguage,
                            placeholder: "e.g. Russian pre-revolutionary",
                            onChange: async (val) => {
                                _bLanguage = val;
                                tempBloomrLanguage = val;
                                await _bSave({ bloomrLanguage: val.trim() });
                            },
                            style: PREF_LANG_INPUT_STYLE
                        }),
                        api.v1.ui.part.button({
                            iconId: "x", text: "",
                            style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                            callback: async () => {
                                _bLanguage = "";
                                tempBloomrLanguage = "";
                                await _bSave({ bloomrLanguage: "" });
                                if (modalHandle) modalHandle.close();
                                await _persistDraft(); await openSettingsModal(refreshCallback);
                            }
                        })
                    ]
                })
            ];
        })());
    const _lustronSection =
        collapsibleSection("settings-lustron-preferences-section", "Lustron Preferences", (() => {
        const _lp = cur as any;
        const _LD = LUSTRON_COMMENT_PREF_DEFAULTS;
        const _num = (v: any, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
            let _lIntl = _lp.lustronUsersInternational !== false;
        let _lActivity = _num(_lp.lustronUsersActivity, _LD.usersActivity);
        let _lFilterAds = _num(_lp.lustronFilterAds, _LD.ads);
        let _lFilterExpl = _num(_lp.lustronFilterExplicit, _LD.explicit);
        let _lFilterTox = _num(_lp.lustronFilterToxic, _LD.toxic);
        let _lFilterHate = _num(_lp.lustronFilterHateful, _LD.hateful);
        let _lFilterCreep = _num(_lp.lustronFilterCreepy, _LD.creepy);
        let _lLanguage = tempLustronLanguage;
            const _lSave = async (patch: Partial<UserPrefs>) => {
                await savePrefs({ ...await getPrefs(), ...patch });
            };
        const FILTER_LEVELS: [
            string,
            number
        ][] = [["Low", 10], ["Medium", 5], ["Strong", 2], ["MAX", 0]];
        const FILTER_BORDER: Record<string, string> = {
            Low: "rgba(163, 230, 169, 0.65)",
            Medium: "rgba(254, 240, 138, 0.68)",
            Strong: "rgba(253, 186, 116, 0.68)",
            MAX: "rgba(252, 165, 165, 0.70)"
        };
        const ACTIVITY_VALS = [0, 15, 30, 50, 70, 85, 100];
        const _activeBtnStyle = (active: boolean): Record<string, string> => active
            ? { backgroundColor: "var(--loader-color, #6366f1)", color: "var(--background-color, #111)", borderColor: "var(--loader-color, #6366f1)" }
            : {};
        const _makeFilterRow = (label: string, current: number, key: string, setter: (v: number) => void): UIPart => api.v1.ui.part.row({
            style: { alignItems: "center", gap: "4px", margin: "0" },
            content: [
                api.v1.ui.part.text({ text: label, style: { fontSize: "0.8em", opacity: 0.8, minWidth: "60px", flexShrink: 0, margin: "0" } }),
                ...FILTER_LEVELS.map(([lbl, val]) => {
                    const isActive = current === val;
                    const _filterBorderStyle = { border: `1px solid ${(FILTER_BORDER[lbl] || "rgba(255,255,255,0.35)")}` };
            return api.v1.ui.part.button({
                        text: lbl,
                        style: { flexGrow: 1, height: "22px", padding: "0", fontSize: "0.75em", marginTop: "4px", marginBottom: "4px", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", ..._filterBorderStyle, ..._activeBtnStyle(isActive) },
                        callback: async () => {
                            setter(val);
                            await _lSave({ [key]: val } as any);
                            if (modalHandle)
                                modalHandle.close();
                            await _persistDraft();
                            await openSettingsModal(refreshCallback);
                        }
                    });
                })
            ]
        });
        return [
                api.v1.ui.part.row({
                style: { alignItems: "center", gap: "10px", margin: "0 0 4px 0" },
                content: [
                    api.v1.ui.part.box({
                        style: { flexGrow: "1", background: "transparent", border: "none", outline: "none", boxShadow: "none", margin: "0" },
                        content: [api.v1.ui.part.checkboxInput({
                                label: "International Server",
                                initialValue: _lIntl,
                                style: { margin: "0", border: "none", background: "transparent", outline: "none", boxShadow: "none" },
                                onChange: async (v) => { _lIntl = v; await _lSave({ lustronUsersInternational: v }); }
                            })]
                    })
                ]
            }),
            api.v1.ui.part.text({ text: "Users Activity (non-character comments rate)", style: { fontSize: "0.8em", opacity: 0.8, margin: "4px 0 2px 0" } }),
            api.v1.ui.part.row({
                style: { gap: "4px", margin: "0px 0px 8px" },
                content: ACTIVITY_VALS.map(v => api.v1.ui.part.button({
                    text: `${v}%`,
                    style: { flexGrow: 1, height: "22px", padding: "0", margin: "0", fontSize: "0.75em", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", ..._activeBtnStyle(_lActivity === v) },
                    callback: async () => {
                        _lActivity = v;
                        await _lSave({ lustronUsersActivity: v });
                        if (modalHandle)
                            modalHandle.close();
                        await _persistDraft();
                        await openSettingsModal(refreshCallback);
                    }
                }))
            }),
            api.v1.ui.part.text({ text: "Comment Content Filters (MAX = prohibited)", style: { fontSize: "0.8em", opacity: 0.8, margin: "4px 0 2px 0" } }),
            _makeFilterRow("Ads", _lFilterAds, "lustronFilterAds", (v) => { _lFilterAds = v; }),
            _makeFilterRow("Explicit", _lFilterExpl, "lustronFilterExplicit", (v) => { _lFilterExpl = v; }),
            _makeFilterRow("Toxic", _lFilterTox, "lustronFilterToxic", (v) => { _lFilterTox = v; }),
            _makeFilterRow("Hateful", _lFilterHate, "lustronFilterHateful", (v) => { _lFilterHate = v; }),
            _makeFilterRow("Creepy", _lFilterCreep, "lustronFilterCreepy", (v) => { _lFilterCreep = v; }),
            api.v1.ui.part.text({ text: "Preferable Language and manner of speech", style: { fontSize: "0.8em", opacity: 0.7, margin: "4px 0 0 0" } }),
                api.v1.ui.part.row({
                    style: { alignItems: "center", gap: "0", height: "32px", margin: "0", paddingRight: "4px" },
                    content: [
                        api.v1.ui.part.textInput({
                            initialValue: _lLanguage,
                            placeholder: "e.g. Russian pre-revolutionary",
                            onChange: async (val) => {
                                _lLanguage = val;
                                tempLustronLanguage = val;
                                await _lSave({ lustronLanguage: val.trim() });
                            },
                            style: PREF_LANG_INPUT_STYLE
                        }),
                        api.v1.ui.part.button({
                            iconId: "x", text: "",
                            style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", flexShrink: "0", zIndex: "2" },
                            callback: async () => {
                                _lLanguage = "";
                                tempLustronLanguage = "";
                                await _lSave({ lustronLanguage: "" });
                                if (modalHandle) modalHandle.close();
                                await _persistDraft(); await openSettingsModal(refreshCallback);
                            }
                        })
                    ]
                })
            ];
        })());
    // 9.1.0: card games are their own .naiscript app now, with their own settings.
    const _tempestSection =
        collapsibleSection("settings-tempest-preferences-section", "Tempest Preferences", (() => {
            let tempStrengthenGlobalContext = cur.strengthenGlobalContext === true;
            const _tSave = async (patch: Partial<UserPrefs>) => {
                await savePrefs({ ...await getPrefs(), ...patch });
            };
            return [
                api.v1.ui.part.checkboxInput({
                    label: "Strengthen global context",
                    initialValue: tempStrengthenGlobalContext,
                    style: { border: "none", outline: "none", boxShadow: "none", background: "transparent", margin: "0" },
                    onChange: async (val) => {
                        tempStrengthenGlobalContext = val;
                        await _tSave({ strengthenGlobalContext: val === true });
                    }
                })
            ];
        })());
    const _clickrSection =
        collapsibleSection("settings-clickr-preferences-section", "Clickr Preferences", (() => {
            let tempAutoRealismRP = cur.autoRealismRP !== false;
            let tempAutoRealismLM = cur.autoRealismLM !== false;
            let tempAutoRealismHS = cur.autoRealismHS !== false;
            let tempAutoRealismGH = cur.autoRealismGH !== false;
            const _cSave = async (patch: Partial<UserPrefs>) => {
                await savePrefs({ ...await getPrefs(), ...patch });
            };
            const _realismCheckbox = (label: string, initial: boolean, onToggle: (val: boolean) => void): UIPart =>
                api.v1.ui.part.checkboxInput({
                    label,
                    initialValue: initial,
                    style: { border: "none", outline: "none", boxShadow: "none", background: "transparent", marginBottom: "2px" },
                    onChange: (val) => { onToggle(val); }
                });
            return [
                api.v1.ui.part.text({
                    text: "Set new conversations to hardcore mode for:",
                    style: { fontSize: "0.85em", opacity: 0.85, margin: "0 0 6px 0", display: "block" }
                }),
                _realismCheckbox("Random Ping", tempAutoRealismRP, async (val) => {
                    tempAutoRealismRP = val;
                    await _cSave({ autoRealismRP: val });
                }),
                _realismCheckbox("Lucky Mistake", tempAutoRealismLM, async (val) => {
                    tempAutoRealismLM = val;
                    await _cSave({ autoRealismLM: val });
                }),
                _realismCheckbox("Handpicker Slip", tempAutoRealismHS, async (val) => {
                    tempAutoRealismHS = val;
                    await _cSave({ autoRealismHS: val });
                }),
                _realismCheckbox("Give A Hand", tempAutoRealismGH, async (val) => {
                    tempAutoRealismGH = val;
                    await _cSave({ autoRealismGH: val });
                })
            ];
        })());

    let _avatarWebp = (await getAppCache()).avatar_webp === true;
    let _npdMem = await npdMemIsOn();
    let _npdAutoSave = await npdAutoSaveMinutes();
    const _buildDataManagementSection = (): UIPart | null => {
        const _isHome = _currentScreen === "home";
        const _isScrollr = _currentScreen === "scrollr";
        const _isBloomr = _currentScreen === "bloomr" || _currentScreen === "bloomr_browse";
        const _isChatLike = _currentScreen === "contacts" || (_activeChatContactId !== null && _currentScreen === _activeChatContactId);
        const _isLustron = _currentScreen === "lustron";
        if (!_isHome && !_isScrollr && !_isBloomr && !_isChatLike && !_isLustron) return null;

        const _saveJson = async (fileNamePrefix: string, payload: any) => {
            const stamp = new Date().toISOString().replace(/[:.]/g, "-");
            const fileName = `${fileNamePrefix}-${stamp}.json`;
            await api.v1.file.save(fileName, JSON.stringify(payload ?? {}, null, 2));
            api.v1.ui.toast(`Backup saved: ${fileName}`, { type: "success" });
        };

        const _readJsonFromFile = async (): Promise<any | null> => {
            const raw = await api.v1.file.prompt({ accept: ".json,application/json", readAs: "text", encoding: "utf-8" }) as string | null;
            if (!raw) return null;
            try {
                const clean = raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
                const parsed = JSON.parse(clean);
                return (typeof parsed === "string") ? JSON.parse(parsed) : parsed;
            } catch {
                api.v1.ui.toast("Restore failed: invalid JSON file.", { type: "error" });
                return null;
            }
        };

        const _serializeLorebookForBackup = (entry: any, fallbackId: string): any => {
            if (!entry || typeof entry !== "object") return null;
            const out: any = { id: String(entry.id || fallbackId || "").trim() || String(fallbackId || "").trim() };
            if (typeof entry.displayName === "string") out.displayName = entry.displayName;
            if (typeof entry.category === "string") out.category = entry.category;
            if (typeof entry.text === "string") out.text = entry.text;
            if (Array.isArray(entry.keys)) out.keys = entry.keys.slice();
            if (typeof entry.hidden === "boolean") out.hidden = entry.hidden;
            if (typeof entry.enabled === "boolean") out.enabled = entry.enabled;
            if (Array.isArray((entry as any).advancedConditions)) out.advancedConditions = (entry as any).advancedConditions;
            if (typeof (entry as any).forceActivation === "boolean") out.forceActivation = (entry as any).forceActivation;
            return out;
        };

        const _injectLorebooksIntoContactsData = async (src: any): Promise<any> => {
            const out = { ...(src || {}) };
            const contactsArr: any[] = Array.isArray(out.contacts) ? out.contacts : [];
            if (contactsArr.length === 0) return out;

            const entries = await api.v1.lorebook.entries();
            const byId: Record<string, any> = {};
            for (const e of entries || []) {
                const id = String((e as any)?.id || "").trim();
                if (id) byId[id] = e;
            }

            const refs = await getImageReferencesStore();
            out.contacts = contactsArr.map((c: any) => {
                const cc = { ...(c || {}) };
                const lbId = String(cc.lorebookId || "").trim();
                if (!lbId || lbId === PROTAGONIST_ID || lbId === SYSTEM_ID) return orderContactRecordForStorage(cc as ChatContact);
                const entry = byId[lbId];
                if (entry) cc.lorebook = _serializeLorebookForBackup(entry, lbId);
                const refEntry = refs[lbId];
                if (referenceEntryHasPhoto(refEntry)) {
                    cc.reference = normalizeReferenceForExport(refEntry!);
                }
                return orderContactRecordForStorage(cc as ChatContact);
            });
            return out;
        };

        const _restoreMissingLorebooksForContacts = async (contacts: any[]): Promise<void> => {
            if (!Array.isArray(contacts) || contacts.length === 0) return;
            const existingEntries = await api.v1.lorebook.entries();
            const existingIds = new Set((existingEntries || []).map((e: any) => String(e?.id || "").trim()).filter(Boolean));

            for (const c of contacts) {
                const lorebookId = String(c?.lorebookId || "").trim();
                if (!lorebookId || lorebookId === PROTAGONIST_ID || lorebookId === SYSTEM_ID) continue;
                if (existingIds.has(lorebookId)) continue;
                const src = (c && typeof c.lorebook === "object" && c.lorebook) ? c.lorebook : null;
                if (!src) continue;

                const entry: any = { id: lorebookId };
                if (typeof src.displayName === "string") entry.displayName = src.displayName;
                if (typeof src.category === "string") entry.category = src.category;
                if (typeof src.text === "string") entry.text = src.text;
                if (Array.isArray(src.keys)) entry.keys = src.keys.slice();
                if (typeof src.hidden === "boolean") entry.hidden = src.hidden;
                if (typeof src.enabled === "boolean") entry.enabled = src.enabled;
                if (Array.isArray(src.advancedConditions)) entry.advancedConditions = src.advancedConditions;
                if (typeof src.forceActivation === "boolean") entry.forceActivation = src.forceActivation;

                try {
                    await api.v1.lorebook.createEntry(entry);
                    _lorebookBriefCache = null;
                    existingIds.add(lorebookId);
                } catch (_) {}
            }
        };

        const _buildChatBackupPayload = async (): Promise<Record<string, any>> => {
            const rawContacts = await guardedStoryStorageGet(STORAGE_KEY_CONTACTS);
            const rawMessenger = await guardedHistoryStorageGet(STORAGE_KEY_DATA);
            const rawRelationships = await guardedStoryStorageGet(STORAGE_KEY_RELATIONSHIPS);
            const stateFallback = await getChatState();
            const splitFallback = splitChatState(stateFallback);

            const contacts_data = tryParseContactsStorage(rawContacts) || splitFallback.contactsData;
            const messenger_data = tryParseMessengerStorage(rawMessenger) || splitFallback.messengerData;
            const relationships = (rawRelationships && typeof rawRelationships === "object" && !Array.isArray(rawRelationships))
                ? rawRelationships
                : { relationships: await getRelationships() };

            const contacts_data_export = await _injectLorebooksIntoContactsData(contacts_data);
            delete (contacts_data_export as any).virtualClock;
            delete (contacts_data_export as any).currentPersonaId;
            delete (contacts_data_export as any).threadThoughts;

            const payload: Record<string, any> = { contacts_data: contacts_data_export, relationships, messenger_data };
            // 8.65.0: Hex spells travel with the contacts they are on.
            const _hexAll = ((await getAppCache()) as any).chat_sim_hex;
            if (_hexAll && typeof _hexAll === "object" && Object.keys(_hexAll).length) payload.hex = _hexAll;
            // 8.67.0: ended scenes are part of the chat.
            const _sa = await getSceneArchive();
            if (Object.keys(_sa).length) payload.scene_archive = _sa;
            // 9.1.11: the character sheets too.
            const _sheetsAll = await getCharacterSheets();
            if (Object.keys(_sheetsAll).length) payload.sheets = _sheetsAll;

            const messageIds = collectMessengerMessageIdsFromStorage(messenger_data);
            if (messageIds.size > 0) {
                const subset = await getImageRequestsSubsetForMessageIds(messageIds);
                if (hasAnyImageRequests(subset)) {
                    payload.image_requests = subset;
                }
            }

            const refs = await getImageReferencesStore();
            if (Object.keys(refs).length > 0) {
                payload.image_references = { references: refs };
            }
            return payload;
        };

        const _buildUnifiedBackupPayload = async (): Promise<Record<string, any>> => {
            const rawContacts = await guardedStoryStorageGet(STORAGE_KEY_CONTACTS);
            const rawMessenger = await guardedHistoryStorageGet(STORAGE_KEY_DATA);
            const rawRelationships = await guardedStoryStorageGet(STORAGE_KEY_RELATIONSHIPS);
            const rawLegacyCombined = await guardedHistoryStorageGet("chat_sim_data_v3");
            const legacyCombined = tryParseChatState(rawLegacyCombined);
            const stateFallback = await getChatState();
            const splitFallback = splitChatState(stateFallback);

            const contacts_data = tryParseContactsStorage(rawContacts) || (legacyCombined ? splitChatState(legacyCombined).contactsData : splitFallback.contactsData);
            const messenger_data = tryParseMessengerStorage(rawMessenger) || (legacyCombined ? splitChatState(legacyCombined).messengerData : splitFallback.messengerData);
            const relationships = (rawRelationships && typeof rawRelationships === "object" && !Array.isArray(rawRelationships))
                ? rawRelationships
                : { relationships: await getRelationships() };

            const contacts_data_export = await _injectLorebooksIntoContactsData(contacts_data);
            delete (contacts_data_export as any).virtualClock;
            delete (contacts_data_export as any).currentPersonaId;
            delete (contacts_data_export as any).threadThoughts;

            const payload: Record<string, any> = { contacts_data: contacts_data_export, relationships };
            const _hexAll2 = ((await getAppCache()) as any).chat_sim_hex;
            if (_hexAll2 && typeof _hexAll2 === "object" && Object.keys(_hexAll2).length) payload.hex = _hexAll2;
            const _sheetsAll2 = await getCharacterSheets();
            if (Object.keys(_sheetsAll2).length) payload.sheets = _sheetsAll2;
            const refs = await getImageReferencesStore();
            if (Object.keys(refs).length > 0) {
                payload.image_references = { references: refs };
            }
            return payload;
        };

        const _doPurge = async () => {
            if (_isScrollr) {
                await guardedHistoryStorageSet(STORAGE_KEY_SCROLLR, { posts: [] });
                await pruneOrphanImageRequests(true);
                api.v1.ui.toast("Scrollr posts purged.", { type: "success" });
                refreshCallback();
                return;
            }
            if (_isBloomr) {
                await saveBloomrData({});
                await pruneOrphanImageRequests(true);
                api.v1.ui.toast("Bloomr profiles purged.", { type: "success" });
                refreshCallback();
                return;
            }
            if (_isChatLike) {
                const st = await getChatState();
                st.threads = {};
                st.threadThoughts = {};
                st.threadRealism = {};
                await saveChatState(st);
                try { await saveSceneArchive({}); } catch {}
                try { const _pc = await getAppCache() as any; for (const k of CACHE_KEYS_BY_CHAT) _pc[k] = {}; await saveAppCache(_pc); } catch {}
                await pruneOrphanImageRequests(true);
                api.v1.ui.toast("Chat logs purged.", { type: "success" });
                refreshCallback();
            }
        };

        const _purge = async () => {
            const _purgeDesc = _isScrollr
                ? "This action will clear Scrollr data which includes:\n  \u30fbAll posts and comments\n\nOther applications data will not be affected."
                : _isBloomr
                ? "This action will clear Bloomr data which includes:\n  \u30fbAll character profiles\n\nOther applications data will not be affected."
                : "This action will clear Messenger data which includes:\n  \u30fbAll chat logs\n\nContacts, their avatars and settings will persist.\nOther applications data will not be affected.";
            let _confirmHandle: any = null;
            _confirmHandle = await navModalOpen({
                title: "Confirm Data Deletion",
                size: "small",
                content: [
                    api.v1.ui.part.text({ text: _purgeDesc, style: { whiteSpace: "pre-wrap" } }),
                    api.v1.ui.part.row({
                        style: { justifyContent: "flex-end", gap: "8px", marginTop: "12px" },
                        content: [
                            api.v1.ui.part.button({
                                iconId: "check",
                                text: "Yes",
                                style: { backgroundColor: "#7f1d1d", borderColor: "#991b1b", color: "#ffffff" },
                                callback: async () => {
                                    if (_confirmHandle) _confirmHandle.close();
                                    await _doPurge();
                                }
                            }),
                            api.v1.ui.part.button({
                                iconId: "x",
                                text: "No",
                                callback: async () => { if (_confirmHandle) _confirmHandle.close(); }
                            })
                        ]
                    })
                ]
            });
        };

        const _purgeContacts = async () => {
            const _desc = "This action will clear Contacts data which includes:\n  \u30fbContacts list\n  \u30fbRelationships\n  \u30fbAll chat logs\n  \u30fbHex spells and automatic character sheets\n  \u30fbPhoto records of the deleted chats\n\nOther applications data will not be affected.";
            let _confirmHandle: any = null;
            _confirmHandle = await navModalOpen({
                title: "Confirm Data Deletion",
                size: "small",
                content: [
                    api.v1.ui.part.text({ text: _desc, style: { whiteSpace: "pre-wrap" } }),
                    api.v1.ui.part.row({
                        style: { justifyContent: "flex-end", gap: "8px", marginTop: "12px" },
                        content: [
                            api.v1.ui.part.button({
                                iconId: "check",
                                text: "Yes",
                                style: { backgroundColor: "#7f1d1d", borderColor: "#991b1b", color: "#ffffff" },
                                callback: async () => {
                                    if (_confirmHandle) _confirmHandle.close();
                                    const st = await getChatState();
                                    // 9.1.11: the player's own profile has the id of a lorebook entry when it is linked to one.
                                    const _me = findPlayerSettingsContact(st, (await getPrefs()).protagonistName);
                                    const keptContacts = (st.contacts || []).filter(c => c.lorebookId === PROTAGONIST_ID || c.lorebookId === SYSTEM_ID || c === _me);
                                    const contactsPayload: ContactsStorage = {
                                        contacts: keptContacts,
                                        virtualClock: st.virtualClock,
                                        currentPersonaId: _me ? _me.lorebookId : PROTAGONIST_ID,
                                        threadThoughts: {}
                                    };
                                    invalidateChatStateSnap(); await guardedStoryStorageSet(STORAGE_KEY_CONTACTS, contactsPayload); invalidateChatStateSnap();
                                    await saveRelationships([]);
                                    invalidateChatStateSnap(); await guardedHistoryStorageSet(STORAGE_KEY_DATA, { threads: {} }); invalidateChatStateSnap();
                                    // 8.65.0: purged means gone, including what used to come back
                                    // when the same lorebook entry was added again.
                                    try { await guardedStoryStorageSet(STORAGE_KEY_CONTACTS_BACKUP, ""); _contactsBackupAt = 0; } catch {}
                                    try { await saveSceneArchive({}); } catch {}
                                    try { await tryTempStorageSet(STORAGE_KEY_DATA_TEMP_LAST_GOOD, ""); } catch {}
                                    try {
                                        const _pc = await getAppCache() as any;
                                        for (const k of CACHE_KEYS_BY_CHAT) _pc[k] = {};
                                        _pc.chat_sim_hex = {}; _pc.snapshot_pov = {}; _pc.rp_conditions = {}; _pc.chat_sim_director = {}; _pc.daily_outfits = {};
                                        await saveAppCache(_pc);
                                        const _sheets = await getCharacterSheets();
                                        for (const k of Object.keys(_sheets)) { if (_sheets[k] && _sheets[k].auto === true) delete _sheets[k]; }
                                        await guardedStoryStorageSet(STORAGE_KEY_SHEETS, _sheets);
                                    } catch {}
                                    try { await clearNarrativeOutfit("__all__"); } catch {}
                                    await pruneOrphanImageRequests(true);
                                    api.v1.ui.toast("Contacts and chat logs purged.", { type: "success" });
                                    refreshCallback();
                                }
                            }),
                            api.v1.ui.part.button({
                                iconId: "x",
                                text: "No",
                                callback: async () => { if (_confirmHandle) _confirmHandle.close(); }
                            })
                        ]
                    })
                ]
            });
        };

        const _backup = async () => {
            if (_isScrollr) {
                const raw = await guardedHistoryStorageGet(STORAGE_KEY_SCROLLR);
                // 9.1.11: the photo records go with the posts, as in the Lustron backup.
                const _posts = _tryParseObjectLikeStorageValue(raw) || { posts: [] };
                await _saveJson("scrollr-backup", { ..._posts, image_requests: { scrollr: (await getImageRequestsByCategory()).scrollr || {} } });
                return;
            }
            if (_isBloomr) {
                const raw = await guardedStoryStorageGet(STORAGE_KEY_BLOOMR);
                const _profiles = _tryParseObjectLikeStorageValue(raw) || { profiles: [] };
                await _saveJson("bloomr-backup", { ..._profiles, image_requests: { bloomr: (await getImageRequestsByCategory()).bloomr || {} } });
                return;
            }
            if (_isChatLike) {
                await _saveJson("chat-backup", await _buildChatBackupPayload());
            }
        };

        const _backupContactsOnly = async () => {
            if (!_isChatLike) return;
            await _saveJson("contacts-backup", await _buildUnifiedBackupPayload());
        };

        // Unified restore: handles scrollr/bloomr screens as well as chat backups.
        // For chat: contacts_data + relationships are required; messenger_data and
        // image_requests are imported when present (regardless of which Backup created the file).
        const _restore = async () => {
            const parsed = await _readJsonFromFile();
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;

            // 9.1.11: only entries that are real records with an id. A damaged file made a screen unusable.
            let _left = 0;
            const _goodItems = (list: any, idKey: string): any[] => (Array.isArray(list) ? list : []).filter(x => {
                const ok = !!x && typeof x === "object" && !Array.isArray(x) && typeof x[idKey] === "string" && !!x[idKey];
                if (!ok) _left++;
                return ok;
            });
            const _done = (what: string) => api.v1.ui.toast(_left
                ? `${what} Damaged entries in the file that were left out: ${_left}.` : what, { type: _left ? "warning" : "success" });
            const _restoreImageRecords = async () => {
                const incoming = normalizeImageRequestsStorage((parsed as any).image_requests).storage;
                if (hasAnyImageRequests(incoming)) await saveImageRequestsByCategory(mergeImageRequestsStorage(await getImageRequestsByCategory(), incoming));
            };

            if (_isScrollr) {
                if (!Array.isArray((parsed as any).posts)) {
                    api.v1.ui.toast("Restore failed: JSON must contain a list \"posts\".", { type: "error" });
                    return;
                }
                const { image_requests: _sImg, ..._sRest } = parsed as any;
                _sRest.posts = _goodItems(_sRest.posts, "id").map(p => ({ ...p, text: String(p.text ?? ""), comments: _goodItems(p.comments, "id") }));
                await guardedHistoryStorageSet(STORAGE_KEY_SCROLLR, _sRest);
                if (_sImg) await _restoreImageRecords();
                _done("Scrollr data restored.");
                refreshCallback();
                return;
            }
            if (_isBloomr) {
                if (!(parsed as any).profiles || typeof (parsed as any).profiles !== "object") {
                    api.v1.ui.toast("Restore failed: JSON must contain key \"profiles\".", { type: "error" });
                    return;
                }
                const { image_requests: _bImg, ..._bRest } = parsed as any;
                // An older file can hold the profiles by id instead of a list.
                if (Array.isArray(_bRest.profiles)) _bRest.profiles = _goodItems(_bRest.profiles, "id");
                else _bRest.profiles = _goodItems(Object.entries(_bRest.profiles).map(([id, p]) => p && typeof p === "object" ? { id, ...(p as any) } : null), "id");
                await guardedStoryStorageSet(STORAGE_KEY_BLOOMR, _bRest);
                if (_bImg) await _restoreImageRecords();
                _done("Bloomr data restored.");
                refreshCallback();
                return;
            }
            if (_isChatLike) {
                const _contacts = tryParseContactsStorage((parsed as any).contacts_data);
                const _relationships = (parsed as any).relationships;
                if (!_contacts || !_relationships || !Array.isArray(_relationships.relationships)) {
                    api.v1.ui.toast("Restore failed: expected keys contacts_data and relationships.", { type: "error" });
                    return;
                }

                const _existingContacts = tryParseContactsStorage(await guardedStoryStorageGet(STORAGE_KEY_CONTACTS));
                if (!(_contacts as any).currentPersonaId && _existingContacts?.currentPersonaId) {
                    (_contacts as any).currentPersonaId = _existingContacts.currentPersonaId;
                }
                // 9.1.11: the clock and the thoughts are not in a backup either, so they stay as they are.
                for (const k of ["virtualClock", "threadThoughts"] as const) {
                    if (!(_contacts as any)[k] && _existingContacts?.[k]) (_contacts as any)[k] = _existingContacts[k];
                }

                const _contactList = _goodItems((_contacts as any).contacts, "lorebookId");
                for (const _cc of _contactList) if (typeof _cc.displayName !== "string" || !_cc.displayName.trim()) _cc.displayName = String(_cc.lorebook?.displayName || _cc.fullName || "Unnamed");
                _relationships.relationships = _relationships.relationships.filter((r: any) => {
                    const ok = !!r && typeof r === "object" && typeof r.from === "string" && typeof r.to === "string";
                    if (!ok) _left++;
                    return ok;
                });
                await _restoreMissingLorebooksForContacts(_contactList);
                await restoreImageReferencesFromContacts(_contactList);
                if (Object.prototype.hasOwnProperty.call(parsed as any, "image_references")) {
                    await mergeImageReferencesFromBackup(parseImageReferencesImportPayload((parsed as any).image_references));
                }
                (_contacts as any).contacts = _contactList.map(contactWithoutReference);
                invalidateChatStateSnap(); await guardedStoryStorageSet(STORAGE_KEY_CONTACTS, _contacts); invalidateChatStateSnap();
                await guardedStoryStorageSet(STORAGE_KEY_RELATIONSHIPS, _relationships);
                try { await maybeBackupContacts(tryParseContactsStorage(_contacts), true); } catch {}
                if ((parsed as any).hex && typeof (parsed as any).hex === "object" && !Array.isArray((parsed as any).hex)) {
                    const _hc = await getAppCache() as any;
                    _hc.chat_sim_hex = { ...(_hc.chat_sim_hex || {}), ...(parsed as any).hex };
                    await saveAppCache(_hc);
                }

                const _sheetsIn = (parsed as any).sheets;
                if (_sheetsIn && typeof _sheetsIn === "object" && !Array.isArray(_sheetsIn)) {
                    const _sheetsNow = { ...(await getCharacterSheets()) };
                    for (const [id, sh] of Object.entries(_sheetsIn)) { if (sh && typeof sh === "object" && !Array.isArray(sh)) _sheetsNow[id] = sh as CharacterSheet; else _left++; }
                    await guardedStoryStorageSet(STORAGE_KEY_SHEETS, _sheetsNow);
                }

                if ((parsed as any).scene_archive && typeof (parsed as any).scene_archive === "object" && !Array.isArray((parsed as any).scene_archive)) {
                    await saveSceneArchive({ ...(await getSceneArchive()), ...(parsed as any).scene_archive });
                }
                if (Object.prototype.hasOwnProperty.call(parsed as any, "messenger_data")) {
                    const _messenger = tryParseMessengerStorage((parsed as any).messenger_data);
                    if (_messenger) {
                        for (const [tid, list] of Object.entries(_messenger.threads)) _messenger.threads[tid] = _goodItems(list, "id").map(m => ({ ...m, text: String(m.text ?? "") }));
                        invalidateChatStateSnap(); await guardedHistoryStorageSet(STORAGE_KEY_DATA, _messenger); invalidateChatStateSnap();
                        await markImportedThreadsSeen(_messenger.threads);
                    } else _left++;
                }

                if (Object.prototype.hasOwnProperty.call(parsed as any, "image_requests")) await _restoreImageRecords();

                _done("Backup restored.");
                refreshCallback();
            }
        };

        const _buildHomeScreenBackupPayload = async (): Promise<Record<string, unknown>> => {
            const prefs = normalizeHomeAppPrefs(await getPrefs());
            const wallpaper = (await guardedStorageGet("home_wallpaper")) as string | null;
            return {
                home_screen: {
                    app_order: prefs.app_order,
                    app_hide: prefs.app_hide,
                    app_columns: prefs.app_columns,
                    hideAdultApps: prefs.hideAdultApps !== false,
                    home_wallpaper: wallpaper || null
                }
            };
        };

        const _backupHomeScreen = async () => {
            await _saveJson("home-screen-backup", await _buildHomeScreenBackupPayload());
        };

        const _restoreHomeScreen = async () => {
            const parsed = await _readJsonFromFile();
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
            const hs = (parsed as Record<string, unknown>).home_screen ?? parsed;
            if (!hs || typeof hs !== "object" || Array.isArray(hs)) {
                api.v1.ui.toast("Restore failed: expected home_screen data.", { type: "error" });
                return;
            }
            const src = hs as Record<string, unknown>;
            const patch: Partial<UserPrefs> = {};
            if (Array.isArray(src.app_order)) patch.app_order = src.app_order.map(String);
            if (Array.isArray(src.app_hide)) patch.app_hide = src.app_hide.map(String);
            if (src.app_columns === 3 || src.app_columns === 4) patch.app_columns = src.app_columns;
            if (typeof src.hideAdultApps === "boolean") patch.hideAdultApps = src.hideAdultApps;
            await savePrefs(normalizeHomeAppPrefs({ ...(await getPrefs()), ...patch }));
            if (typeof src.home_wallpaper === "string" && src.home_wallpaper) {
                await guardedStorageSet("home_wallpaper", src.home_wallpaper);
            } else if (src.home_wallpaper === null) {
                await guardedStorageSet("home_wallpaper", null);
            }
            api.v1.ui.toast("Home screen restored.", { type: "success" });
            refreshCallback();
            await redrawHomeIfOpen();
            // 9.1.11: this window still holds the layout from before, and Save would put it back.
            await _persistDraft();
            if (modalHandle) modalHandle.close();
            await openSettingsModal(refreshCallback);
        };


        const _confirmDataDeletion = async (desc: string, onYes: () => Promise<void>) => {
            let _confirmHandle: { close: () => void } | null = null;
            _confirmHandle = await navModalOpen({
                title: "Confirm Data Deletion",
                size: "small",
                content: [
                    api.v1.ui.part.text({ text: desc, style: { whiteSpace: "pre-wrap" } }),
                    api.v1.ui.part.row({
                        style: { justifyContent: "flex-end", gap: "8px", marginTop: "12px" },
                        content: [
                            api.v1.ui.part.button({
                                iconId: "check",
                                text: "Yes",
                                style: { backgroundColor: "#7f1d1d", borderColor: "#991b1b", color: "#ffffff" },
                                callback: async () => {
                                    if (_confirmHandle) _confirmHandle.close();
                                    await onYes();
                                }
                            }),
                            api.v1.ui.part.button({
                                iconId: "x",
                                text: "No",
                                callback: async () => { if (_confirmHandle) _confirmHandle.close(); }
                            })
                        ]
                    })
                ]
            });
        };

        const _purgeLustronPosts = async () => {
            const _desc = "This action will clear the following Lustron data:\n  \u30fbLustron Posts\n\nOther applications data will not be affected.";
            await _confirmDataDeletion(_desc, async () => {
                const data = await getLustronData();
                for (const creator of Object.values(data.creators)) creator.posts = [];
                await saveLustronData(data);
                await pruneOrphanImageRequests(true);
                api.v1.ui.toast("Lustron posts purged.", { type: "success" });
                refreshCallback();
            });
        };

        const _purgeLustronCreators = async () => {
            const _desc = "This action will clear the following Lustron data:\n  \u30fbLustron Creators\n  \u30fbLustron Posts\n\nOther applications data will not be affected.";
            await _confirmDataDeletion(_desc, async () => {
                await saveLustronData({ creators: {} });
                await pruneOrphanImageRequests(true);
                api.v1.ui.toast("Lustron creators purged.", { type: "success" });
                refreshCallback();
            });
        };

        const _buildLustronPostsBackupPayload = async (): Promise<Record<string, unknown>> => {
            const data = await getLustronData();
            const lustron_posts: Record<string, LustronPost[]> = {};
            for (const [id, creator] of Object.entries(data.creators)) {
                if (creator.posts?.length) lustron_posts[id] = creator.posts;
            }
            // 8.90.0: the photo records go with the posts, so bought photos come back.
            const lustron_image_requests = (await getImageRequestsByCategory()).lustron || {};
            return { lustron_posts, lustron_image_requests };
        };

        const _backupLustronPosts = async () => {
            await _saveJson("lustron-posts-backup", await _buildLustronPostsBackupPayload());
        };

        const _backupLustronCreators = async () => {
            const data = await getLustronData();
            await _saveJson("lustron-creators-backup", { creators: data.creators });
        };

        const _restoreLustronPosts = async () => {
            const parsed = await _readJsonFromFile();
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
            const posts = (parsed as Record<string, unknown>).lustron_posts;
            if (!posts || typeof posts !== "object" || Array.isArray(posts)) {
                api.v1.ui.toast("Restore failed: JSON must contain key \"lustron_posts\".", { type: "error" });
                return;
            }
            const data = await getLustronData();
            let _matched = 0, _skipped = 0;
            for (const [id, list] of Object.entries(posts as Record<string, unknown>)) {
                if (!data.creators[id] || !Array.isArray(list)) { _skipped++; continue; }
                data.creators[id].posts = list as LustronPost[];
                _matched++;
            }
            if (!_matched) {
                api.v1.ui.toast("Nothing restored: none of these posts belong to an account in this story. Restore the creators first.", { type: "warning" });
                return;
            }
            await saveLustronData(data);
            const _lir = (parsed as Record<string, unknown>).lustron_image_requests;
            if (_lir && typeof _lir === "object" && !Array.isArray(_lir)) {
                const _cat = await getImageRequestsByCategory();
                _cat.lustron = { ...(_cat.lustron || {}), ...(_lir as Record<string, any>) };
                await saveImageRequestsByCategory(_cat);
            }
            api.v1.ui.toast(_skipped ? `Lustron posts restored for ${_matched} account${_matched === 1 ? "" : "s"}; ${_skipped} had no account here.` : "Lustron posts restored.", { type: "success" });
            refreshCallback();
        };

        const _restoreLustronCreators = async () => {
            const parsed = await _readJsonFromFile();
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
            const creators = (parsed as Record<string, unknown>).creators;
            if (!creators || typeof creators !== "object" || Array.isArray(creators)) {
                api.v1.ui.toast("Restore failed: JSON must contain key \"creators\".", { type: "error" });
                return;
            }
            // 8.90.0: checked and filled in like any other account.
            const _norm: Record<string, LustronCreator> = {};
            for (const [cid, cr] of Object.entries(creators as Record<string, unknown>)) _norm[cid] = lustronNormalizeCreator(cr);
            await saveLustronData({ creators: _norm });
            api.v1.ui.toast("Lustron creators restored.", { type: "success" });
            refreshCallback();
        };

        const _leftAlignedBtn = {
            textAlign: "left",
            justifyContent: "flex-start",
            display: "flex",
            alignItems: "center",
            padding: "0 8px"
        } as const;

        const _dangerBtn = {
            backgroundColor: "#7f1d1d",
            borderColor: "#991b1b",
            color: "#ffffff"
        } as const;

        const _lustronPostsRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "4px 0 0 0" },
            content: [
                api.v1.ui.part.button({
                    iconId: "database",
                    text: "Purge Posts Only",
                    style: { flexGrow: 1, height: "24px", ..._dangerBtn, ..._leftAlignedBtn, margin: "0", padding: _leftAlignedBtn.padding },
                    callback: async () => { await _purgeLustronPosts(); }
                }),
                api.v1.ui.part.button({
                    iconId: "save",
                    text: "Backup",
                    style: { minWidth: "86px", height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _backupLustronPosts(); }
                }),
                api.v1.ui.part.button({
                    iconId: "folder",
                    text: "Restore",
                    style: { minWidth: "86px", height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _restoreLustronPosts(); }
                })
            ]
        });

        const _lustronCreatorsRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "4px 0 0 0" },
            content: [
                api.v1.ui.part.button({
                    iconId: "database",
                    text: "Purge Creators",
                    style: { flexGrow: 1, height: "24px", ..._dangerBtn, ..._leftAlignedBtn, margin: "0", padding: _leftAlignedBtn.padding },
                    callback: async () => { await _purgeLustronCreators(); }
                }),
                api.v1.ui.part.button({
                    iconId: "save",
                    text: "Backup",
                    style: { minWidth: "86px", height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _backupLustronCreators(); }
                }),
                api.v1.ui.part.button({
                    iconId: "folder",
                    text: "Restore",
                    style: { minWidth: "86px", height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _restoreLustronCreators(); }
                })
            ]
        });

        const _purgeText = _isScrollr
            ? "Purge Posts"
            : (_isBloomr ? "Purge Profiles" : "Purge Chats Only");

        const _homeScreenDataRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "0", width: "100%" },
            content: [
                api.v1.ui.part.button({
                    iconId: "save",
                    text: "Backup Home Screen",
                    style: { flexGrow: 1, height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _backupHomeScreen(); }
                }),
                api.v1.ui.part.button({
                    iconId: "folder",
                    text: "Restore Home Screen",
                    style: { flexGrow: 1, height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _restoreHomeScreen(); }
                })
            ]
        });

        const _mainRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "0" },
            content: [
                api.v1.ui.part.button({
                    iconId: "database",
                    text: _purgeText,
                    style: {
                        flexGrow: 1,
                        height: "24px",
                        ..._dangerBtn,
                        ..._leftAlignedBtn,
                        margin: "0",
                        padding: _leftAlignedBtn.padding
                    },
                    callback: async () => { await _purge(); }
                }),
                api.v1.ui.part.button({
                    iconId: "save",
                    text: "Backup",
                    style: { minWidth: "86px", height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _backup(); }
                }),
                api.v1.ui.part.button({
                    iconId: "folder",
                    text: "Restore",
                    style: { minWidth: "86px", height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _restore(); }
                })
            ]
        });

        const _contactsRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "4px 0 0 0" },
            content: [
                api.v1.ui.part.button({
                    iconId: "database",
                    text: "Purge Contacts",
                    style: {
                        flexGrow: 1,
                        height: "24px",
                        ..._dangerBtn,
                        ..._leftAlignedBtn,
                        margin: "0",
                        padding: _leftAlignedBtn.padding
                    },
                    callback: async () => { await _purgeContacts(); }
                }),
                api.v1.ui.part.button({
                    iconId: "save",
                    text: "Backup",
                    style: { minWidth: "86px", height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _backupContactsOnly(); }
                }),
                api.v1.ui.part.button({
                    iconId: "folder",
                    text: "Restore",
                    style: { minWidth: "86px", height: "24px", margin: "0", ..._leftAlignedBtn },
                    callback: async () => { await _restore(); }
                })
            ]
        });

        // const _flushRow = api.v1.ui.part.row({
        //     style: { alignItems: "center", gap: "6px", margin: _isHome ? "0" : "4px 0 0 0" },
        //     content: [
        //         api.v1.ui.part.button({
        //             iconId: "database",
        //             text: "Flush Unused Image Generation Data",
        //             style: {
        //                 flexGrow: 1,
        //                 height: "24px",
        //                 margin: "0",
        //                 ..._dangerBtn,
        //                 ..._leftAlignedBtn
        //             },
        //             callback: async () => { await _flushUnusedImageData(); }
        //         })
        //     ]
        // });

        const _resetContextDepsRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "4px 0 0 0", width: "100%" },
            content: [
                api.v1.ui.part.button({
                    iconId: "refresh-cw",
                    text: "Reset Context Dependancies For All Contacts",
                    style: {
                        width: "100%",
                        height: "24px",
                        margin: "0",
                        padding: "0 8px",
                        backgroundColor: "#1d4ed8",
                        borderColor: "#2563eb",
                        color: "#ffffff",
                        textAlign: "left",
                        justifyContent: "flex-start",
                        display: "flex",
                        alignItems: "center"
                    },
                    callback: async () => {
                        const s = await getChatState();
                        let dirty = false;
                        for (const c of s.contacts) {
                            if (c.lorebookAwareness !== undefined) {
                                delete c.lorebookAwareness;
                                dirty = true;
                            }
                            if (c.chatsAwareness !== undefined) {
                                delete c.chatsAwareness;
                                dirty = true;
                            }
                        }
                        if (dirty) {
                            await saveChatState(s);
                            api.v1.ui.toast("Context dependencies reset for all contacts.", { type: "success" });
                        } else {
                            api.v1.ui.toast("No context dependencies to reset.", { type: "info" });
                        }
                        refreshCallback();
                    }
                })
            ]
        });

        const _manageLocalContextRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "4px 0 0 0", width: "100%" },
            content: [
                api.v1.ui.part.button({
                    iconId: "file-text",
                    text: "Manage Local Context Fields",
                    style: {
                        width: "100%",
                        height: "24px",
                        margin: "0",
                        padding: "0 8px",
                        backgroundColor: "#1d4ed8",
                        borderColor: "#2563eb",
                        color: "#ffffff",
                        textAlign: "left",
                        justifyContent: "flex-start",
                        display: "flex",
                        alignItems: "center"
                    },
                    callback: async () => {
                        await openManageContactFieldsModal("localContext", refreshCallback);
                    }
                })
            ]
        });

        const _manageLanguagePrefsRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "4px 0 0 0", width: "100%" },
            content: [
                api.v1.ui.part.button({
                    iconId: "globe",
                    text: "Manage Language Preferences",
                    style: {
                        width: "100%",
                        height: "24px",
                        margin: "0",
                        padding: "0 8px",
                        backgroundColor: "#1d4ed8",
                        borderColor: "#2563eb",
                        color: "#ffffff",
                        textAlign: "left",
                        justifyContent: "flex-start",
                        display: "flex",
                        alignItems: "center"
                    },
                    callback: async () => {
                        await openManageContactFieldsModal("replyLanguage", refreshCallback);
                    }
                })
            ]
        });

        const _redefineGendersRow = api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", margin: "4px 0 0 0", width: "100%" },
            content: [
                api.v1.ui.part.button({
                    iconId: "users",
                    text: "Redefine Genders Of The Characters",
                    style: {
                        width: "100%",
                        height: "24px",
                        margin: "0",
                        padding: "0 8px",
                        backgroundColor: "#1d4ed8",
                        borderColor: "#2563eb",
                        color: "#ffffff",
                        textAlign: "left",
                        justifyContent: "flex-start",
                        display: "flex",
                        alignItems: "center"
                    },
                    callback: async () => {
                        const failed = await redefineAllContactGenders();
                        refreshCallback();
                        if (failed.length) {
                            await navModalOpen({
                                title: "Gender Query Results",
                                size: "small",
                                content: [
                                    api.v1.ui.part.text({
                                        text: "The lorebook does not say the gender of these characters. Their setting stays as it was:",
                                        style: { margin: "0 0 8px", fontSize: "0.9em", color: "#ffffff" }
                                    }),
                                    ...failed.map(name => api.v1.ui.part.text({
                                        text: `・${name}`,
                                        style: { margin: "0", fontSize: "0.9em", color: "#ffffff", lineHeight: "1.4" }
                                    }))
                                ]
                            });
                        } else {
                            api.v1.ui.toast("Genders updated for all contacts.", { type: "success" });
                        }
                    }
                })
            ]
        });

        // 9.1.5: contacts, Bloomr and Lustron profiles as text in a lorebook entry.
        const _loreDataRows: UIPart[] = [
            api.v1.ui.part.text({ text: "Lorebook data: contacts (with character sheets), Bloomr profiles and Lustron creators in a disabled \"NAIPhone Data\" entry, to move them to another story or let another AI write them.", style: { fontSize: "0.8em", opacity: 0.7, margin: "8px 0 2px", lineHeight: "1.3" } }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "6px", margin: "0", width: "100%" },
                content: [
                    api.v1.ui.part.button({ iconId: "save", text: "Save to Lorebook", style: { flexGrow: 1, height: "24px", margin: "0", ..._leftAlignedBtn }, callback: async () => { await exportNaiphoneLoreData(); } }),
                    api.v1.ui.part.button({ iconId: "folder", text: "Load from Lorebook", style: { flexGrow: 1, height: "24px", margin: "0", ..._leftAlignedBtn }, callback: async () => {
                        try { await importNaiphoneLoreData(false); } catch (e) { api.v1.error("[NAIPhone] lorebook data load failed", e); api.v1.ui.toast("Could not load the lorebook data. Details are in the console.", { type: "error" }); }
                        refreshCallback();
                    } })
                ]
            }),
            api.v1.ui.part.checkboxInput({
                label: "Load changed lorebook data when the phone opens",
                initialValue: _npdAuto,
                onChange: async (v: boolean) => { _npdAuto = v; const ac = await getAppCache(); ac.npd_auto = v; await saveAppCache(ac); }
            }),
            // 9.1.11: see "lorebook data in memory" in storage/lorebook-data.ts.
            api.v1.ui.part.checkboxInput({
                label: "Keep lorebook data out of the story file",
                initialValue: _npdMem,
                onChange: async (v: boolean) => {
                    _npdMem = v;
                    try { await npdMemRebase(v); }
                    catch (e) { api.v1.error("[NAIPhone] lorebook data switch failed", e); api.v1.ui.toast("Could not rewrite the phone data. Details are in the console.", { type: "error" }); return; }
                    if (!v) api.v1.ui.toast("The phone data is back in the story file.", { type: "success" });
                    else if (!(await npdReadLorebook()).recs.length) api.v1.ui.toast("There is no lorebook data yet. Press Save to Lorebook, and that data leaves the story file.", { type: "warning" });
                    else api.v1.ui.toast("Data that matches the lorebook entry now stays out of the story file.", { type: "success" });
                }
            }),
            api.v1.ui.part.text({ text: "Each session, the phone reads contacts, character sheets, Bloomr and Lustron profiles and profile pictures from the lorebook data, and the story file keeps only what differs. A change that you make in the phone stays in the story file until you press Save to Lorebook. Do not delete the \"NAIPhone Data\" entries while this is on.", style: { fontSize: "0.8em", opacity: 0.7, margin: "0 0 2px", lineHeight: "1.3" } }),
            // 9.1.11: timed Save to Lorebook (npdAutoSaveTick in storage/lorebook-data.ts).
            api.v1.ui.part.sliderInput({
                label: "Auto-save to Lorebook (minutes)",
                initialValue: _npdAutoSave,
                min: 0, max: NPD_AUTOSAVE_MAX, step: NPD_AUTOSAVE_STEP,
                style: { width: "100%", margin: "6px 0 0" },
                onChange: async (v: number) => {
                    _npdAutoSave = npdAutoSaveClean(v);
                    void api.v1.ui.updateParts([{ id: "npd-autosave-readout", text: npdAutoSaveLabel(_npdAutoSave) } as any]);
                    await npdSetAutoSaveMinutes(_npdAutoSave);
                }
            }),
            api.v1.ui.part.text({ id: "npd-autosave-readout", text: npdAutoSaveLabel(_npdAutoSave), style: { fontSize: "0.75em", opacity: "0.75", margin: "0 0 2px" } }),
            api.v1.ui.part.text({ text: "Saves to the lorebook by itself after this many real minutes, only when the phone data changed. It waits while a generation runs. It needs the lorebook permission from one Save by hand. If the lorebook data changed outside the phone, it waits until you Load or Save by hand.", style: { fontSize: "0.8em", opacity: 0.7, margin: "0 0 2px", lineHeight: "1.3" } })
        ];

        // 9.1.11: the bridge turns uploaded contact pictures into WebP (see avatarUploadAccept).
        const _avatarWebpRows: UIPart[] = [
            api.v1.ui.part.checkboxInput({
                label: "Convert uploaded contact pictures to WebP",
                initialValue: _avatarWebp,
                onChange: async (v: boolean) => { _avatarWebp = v; const ac = await getAppCache(); ac.avatar_webp = v; await saveAppCache(ac); }
            }),
            api.v1.ui.part.text({ text: "WebP files are smaller, so more pictures fit under the 300 KB limit. Needs the bridge 8.4.27 or newer. Safari cannot make WebP, so there the picture stays as it is.", style: { fontSize: "0.8em", opacity: 0.7, margin: "0 0 2px", lineHeight: "1.3" } }),
            api.v1.ui.part.row({
                style: { alignItems: "center", gap: "6px", margin: "4px 0 0 0", width: "100%" },
                content: [
                    api.v1.ui.part.button({
                        iconId: "image",
                        text: "Convert Existing Contact Pictures to WebP",
                        style: { flexGrow: 1, height: "24px", margin: "0", ..._leftAlignedBtn },
                        callback: async () => { await convertAllContactAvatarsToWebp(refreshCallback); }
                    })
                ]
            }),
            api.v1.ui.part.text({ text: "Turns existing PNG and JPEG contact pictures into smaller WebP files. Needs the bridge 8.4.43 or newer.", style: { fontSize: "0.8em", opacity: 0.7, margin: "2px 0 2px", lineHeight: "1.3" } })
        ];

        return collapsibleSection(
            "settings-data-management-section",
            "Data Management",
            [
                ...(_isHome
                ? [_homeScreenDataRow]
                : _isLustron
                ? [_lustronPostsRow, _lustronCreatorsRow]
                : [
                    _mainRow,
                    ...(_isChatLike ? [_contactsRow] : []),
                    ...(_currentScreen === "contacts" ? [_resetContextDepsRow, _manageLocalContextRow, _manageLanguagePrefsRow, _redefineGendersRow] : [])
                ]),
                ..._avatarWebpRows,
                ..._loreDataRows
            ],
            true
        );
    };
    const _dataManagementSection = _buildDataManagementSection();

    const _myNameRows = [
        // ── Your name / Profile Picture ─────────────────────────────────────
        api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", marginTop: "0", marginBottom: "0" },
            content: [
                api.v1.ui.part.text({ text: "My Name", style: { whiteSpace: "nowrap", color: "#ffffff", fontSize: "0.9em", minWidth: "60px" } }),
                api.v1.ui.part.textInput({
                    initialValue: tempName,
                    placeholder: "Player",
                    style: { flexGrow: "1", marginTop: "0", marginBottom: "0" },
                    onChange: (val) => { tempName = val; }
                }),
                api.v1.ui.part.column({
                    style: { gap: "0", flexShrink: 0, alignItems: "center" },
                    content: [
                        api.v1.ui.part.text({ text: "Must be 300KB or less", style: { fontSize: "10px", opacity: 0.5, textAlign: "center", margin: "0" } }),
                        api.v1.ui.part.button({
                            text: "📤 Upload",
                            style: { fontSize: "0.78em", padding: "8px", height: "24px", whiteSpace: "nowrap", margin: "0" },
                            callback: async () => {
                                const fileData = await api.v1.file.prompt({ accept: await avatarUploadAccept(), readAs: "dataURL" });
                                if (!fileData) return;
                                if (fileData.length * 0.75 > 300 * 1024) {
                                    api.v1.ui.toast("Image too large! Maximum size is 300KB.", { type: "error" }); return;
                                }
                                const s = await getChatState();
                                const proto = ensurePlayerProfileContact(s, tempName.trim() || cur.protagonistName);
                                proto.avatar = fileData;
                                await saveChatState(s);
                                await renderChatWindow(null, false);
                                api.v1.ui.toast("Profile picture updated.", { type: "success" });
                            }
                        })
                    ]
                })
            ]
        }),
        api.v1.ui.part.row({
            style: { alignItems: "center", gap: "6px", marginTop: "4px", marginBottom: "6px" },
            content: [
                api.v1.ui.part.text({ text: "Describe what other characters see on your profile picture", style: { whiteSpace: "nowrap", color: "#ffffff", fontSize: "0.9em", flexShrink: 0 } }),
                api.v1.ui.part.textInput({
                    initialValue: tempAvatarDecryption,
                    placeholder: "Describe your public profile picture",
                    onChange: (val) => { tempAvatarDecryption = val; },
                    style: { flexGrow: "1", marginTop: "0", marginBottom: "0", paddingRight: "24px" }
                }),
                api.v1.ui.part.button({
                    text: "✕",
                    style: { border: "none", background: "transparent", opacity: 0.45, width: "24px", minWidth: "24px", height: "28px", padding: "0", fontSize: "0.8em", display: "flex", alignItems: "center", justifyContent: "center", marginLeft: "-24px", marginBottom: "0", flexShrink: "0", zIndex: "2" },
                    callback: async () => {
                        tempAvatarDecryption = "";
                        if (modalHandle) modalHandle.close();
                        await _persistDraft(); await openSettingsModal(refreshCallback);
                    }
                })
            ]
        })
    ];

    // 8.74.0: what is typed or ticked is kept when another button redraws this
    // screen (it used to be thrown away). The home-screen layout saves itself.
    const _persistDraft = async () => {
                        if (tempActiveStylePreset) tempStylePresets[tempActiveStylePreset] = tempStyle;
                        if (tempActiveQualityPreset) tempQualityPresets[tempActiveQualityPreset] = tempQuality;
                        if (tempActiveNegativePreset) tempNegativePresets[tempActiveNegativePreset] = tempNegative;
                        await savePrefs({
                            ...(await getPrefs()),
                            protagonistName:    tempName.trim() || "Player",
                            scrollrLanguage:    tempScrollrLanguage.trim(),
                            bloomrLanguage:     tempBloomrLanguage.trim(),
                            lustronLanguage:    tempLustronLanguage.trim(),
                            messengerLanguage:  tempMessengerLanguage.trim(),
                            imageQualityTags:   tempQuality,
                            imageStyleTags:     tempStyle,
                            imageNegativeTags:  tempNegative,
                            autoDownloadImage:  tempAutoDownload,
                            autoViewImage:      tempAutoView,
                            keepPngImages:      tempKeepPng,
                            ttsBrowser: tempTtsBrowser,
            ttsBrowserVoice: tempTtsVoice.trim(),
            ttsRate: tempTtsRate,
            ttsPitch: tempTtsPitch,
            useMultilineInput: tempMultiline,
            colorTheme: tempTheme,
                            imageStylePresets:  tempStylePresets,
                            imageStyleSlot:     tempActiveStylePreset,
                            imageQualityPresets: tempQualityPresets,
                            imageNegativePresets: tempNegativePresets,
                            enableEdit:         tempAllowEdit,
                            enableSwipe:        tempEnableSwipe,
                            showSimButton:      tempShowSimButton,
                            enableProfileShortcut: tempProfileShortcut,
                            enableGenShortcut:  tempEnableGenShortcut,
                            enableChatImages:   tempEnableChatImages,
                            filterSameEmos:     tempFilterSameEmos,
                            groupTwoStepSpeaker: tempGroupTwoStepSpeaker,
                            groupMultiReply: tempGroupMultiReply,
                            chatJustifyText:    tempChatJustifyText,
                            chatNewestAtTop:    tempChatNewestAtTop,
                            chatFontSize:       tempChatFontSize,
                            uiMessageLimit:     tempUiMessageLimit,
                            customBackground:   tempCustomBg,
                            customBackgroundVerified: tempCustomBgVerified
                        } as any);
                        allowContactMessageEdit = tempAllowEdit;
                        // Save avatarDecryption to PROTAGONIST contact record
                        const _saveState = await getChatState();
                        const _proto = ensurePlayerProfileContact(_saveState, tempName.trim() || cur.protagonistName);
                        // 9.1.11: only after a change here. A restore can bring another text while this window is open.
                        if (tempAvatarDecryption !== (_protoContact?.avatarDecryption || "")) _proto.avatarDecryption = tempAvatarDecryption.trim() || undefined;
                        await saveChatState(_saveState);
    };
    let content: UIPart[];
    if (_settingsView) {
        const _v = _settingsView;
        const _orNone = (x: UIPart | null | undefined): UIPart[] => x ? [x] : [];
        if (_v === "chats") {
            content = [await _settingsChatScreenPart(), ..._chatsSplitSections, await _settingsRoleplayDefaultsPart()];
        } else if (_v === "memory") {
            content = [
                ...memorySettingsRows(),
                api.v1.ui.part.button({
                    text: "Model, randomness and instructions \u203a",
                    style: { width: "100%", margin: "4px 0", textAlign: "left" },
                    callback: async () => { if (modalHandle) modalHandle.close(); await openModelSettingsModal(refreshCallback); }
                }),
                api.v1.ui.part.text({
                    text: "Always On lore, Opus mode and the token limits are in NovelAI's own script settings for this script. Those settings are kept when you install a new version, even though the panel shows the defaults again; changing one in the panel always wins.",
                    style: { fontSize: "0.72em", opacity: "0.6", margin: "6px 0 0", lineHeight: "1.4" }
                })
            ];
        } else if (_v === "pictures") {
            content = [_imgGenSection];
        } else if (_v === "look") {
            content = [..._orNone(_homeScreenPrefsSection), await _settingsPhoneWindowPart(), _homeWallpaperSection,
                api.v1.ui.part.text({ text: "The chat background is under Chats.", style: { fontSize: "0.72em", opacity: "0.6", margin: "6px 0 0" } })];
        } else if (_v === "alerts") {
            content = [_backgroundActivitySection,
                // 9.1.6: which voice reads voice messages.
                api.v1.ui.part.checkboxInput({
                    label: "Read voice messages with the browser's voice",
                    initialValue: tempTtsBrowser,
                    style: { border: "none", outline: "none", boxShadow: "none", background: "transparent", marginTop: "8px" },
                    onChange: (val) => { tempTtsBrowser = val; }
                }),
                await ttsLanguageDropdown({
                    idBase: "nai-tts-global-lang",
                    label: "Voice language",
                    current: tempTtsVoice,
                    forCharacter: false,
                    onPick: async (v) => {
                        tempTtsVoice = v;
                        await savePrefs({ ...(await getPrefs()), ttsBrowserVoice: v } as any);
                    }
                }),
                ...ttsRatePitchParts({
                    rate: tempTtsRate,
                    pitch: tempTtsPitch,
                    onRate: async (v) => { tempTtsRate = v; await savePrefs({ ...(await getPrefs()), ttsRate: v } as any); },
                    onPitch: async (v) => { tempTtsPitch = v; await savePrefs({ ...(await getPrefs()), ttsPitch: v } as any); }
                }),
                ttsTestRow("nai-tts-global", async (phrase) => {
                    const text = prepareTtsText(phrase);
                    if (!text)
                        return;
                    if (tempTtsBrowser)
                        await sendBrowserTtsCue(tempTtsVoice, text, tempTtsRate, tempTtsPitch);
                    else
                        await (api.v1 as any).tts.speak(text);
                }),
                api.v1.ui.part.text({
                    text: "Off: NovelAI's voice reads voice messages. On: your browser or device reads them, in any language it has a voice for. Needs the TTS version of bridge 8.4.22. Voice language: pick the language your device should speak in. The list shows the languages installed on this device (or common languages if the bridge hasn't sent them yet). Speed and pitch work for device voices only; NovelAI's voice uses NovelAI's own TTS settings. Each character can have their own language, speed and pitch too (character settings, under Voice Messages Only).",
                    style: { fontSize: "0.72em", opacity: "0.6", margin: "4px 0 0", lineHeight: "1.4" }
                }),
                api.v1.ui.part.text({ text: "Phone sounds are switched on and off in NovelAI's own script settings for this script.", style: { fontSize: "0.72em", opacity: "0.6", margin: "6px 0 0", lineHeight: "1.4" } })];
        } else if (_v === "app_scrollr") content = [_scrollrSection];
        else if (_v === "app_bloomr") content = [_bloomrSection];
        else if (_v === "app_lustron") content = [_lustronSection];
        else if (_v === "app_tempest") content = [_tempestSection];
        else if (_v === "app_clickr") content = [_clickrSection];
        else content = _orNone(_dataManagementSection);
        if (!content.length) content = [api.v1.ui.part.text({ text: "Nothing to set here yet.", style: { opacity: "0.6" } })];
    } else if (_currentScreen === "gallery") {
        content = [_imgGenSection];
    } else if (_currentScreen === "clickr") {
        content = [_clickrSection];
    } else if (_currentScreen === "home") {
        content = [
            _imgGenSection,
            ...(_homeScreenPrefsSection ? [_homeScreenPrefsSection] : []),
            await _settingsPhoneWindowPart(),
            _homeWallpaperSection,
            _backgroundActivitySection,
            ...(_dataManagementSection ? [_dataManagementSection] : [])
        ];
    } else if (_currentScreen === "scrollr") {
        content = [_imgGenSection, _scrollrSection, _backgroundActivitySection, ...(_dataManagementSection ? [_dataManagementSection] : [])];
    } else if (_currentScreen === "weather") {
        content = [_imgGenSection, _tempestSection];
    } else if (_currentScreen === "bloomr" || _currentScreen === "bloomr_browse") {
        content = [_imgGenSection, _bloomrSection, ...(_dataManagementSection ? [_dataManagementSection] : [])];
    } else if (_currentScreen === "lustron") {
        content = [_imgGenSection, _lustronSection, _backgroundActivitySection, ...(_dataManagementSection ? [_dataManagementSection] : [])];
    } else {
        content = [_imgGenSection, _messengerSection, _backgroundActivitySection, ...(_currentScreen === "contacts" && _dataManagementSection ? [_dataManagementSection] : [])];
    }
    content.push(        api.v1.ui.part.row({
            style: { marginTop: "8px", marginBottom: "0", justifyContent: "flex-end", gap: "8px" },
            content: [
                api.v1.ui.part.button({
                    text: "❌ Close",
                    callback: () => { if (modalHandle) modalHandle.finish(); }
                }),
                api.v1.ui.part.button({
                    text: "✔️ Save Changes",
                    style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                    callback: async () => {
                        await _persistDraft();
                        if (_currentScreen === "home") {
                            await savePrefs({ ...(await getPrefs()),
                                app_order: [...tempAppOrder],
                                app_columns: tempAppColumns === 4 ? 4 : 3,
                                app_hide: [...tempAppHide].filter(n => n !== "Messenger")
                            } as any);
                        }
                        if (modalHandle) modalHandle.finish();
                        refreshCallback();
                        api.v1.ui.toast("Settings saved.", { type: "success" });
                    }
                })
            ]
        }));


    modalHandle = await navModalOpen({ title: _settingsView ? `\u2699\uFE0F ${SETTINGS_VIEW_TITLE[_settingsView]}` : "⚙️ Settings", size: "small", content },
        async () => { _settingsView = _viewAtOpen; await openSettingsModal(refreshCallback); });
}


