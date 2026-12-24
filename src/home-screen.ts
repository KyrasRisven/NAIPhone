// ============================================================================
// Home screen
// ============================================================================

// Renders the smartphone "lock / home" screen inside the main window.
// Serves as the navigation hub: toolbar button now lands here instead of
// jumping directly into the contact list, matching v4.4.1 UX.
//
// Layout (top → bottom):
//   • buildPhoneStatusBar() — unified clock + settings/bars/battery strip.
//   • Large clock display   — virtualClock when enabled, otherwise live system
//     time (same fallback as v4.4.1).
//   • App icon grid         — three icons in one row:
//       💬 Messenger  → renderChatWindow(null, false)
//       🌐 Scrollr    → stub toast (Scrollr not yet ported to v5)
//       🫟 Gallery    → renderPhoneGallery()
//
// The Scrollr icon is intentionally a stub: it shows a toast instead of
// navigating, so the button is discoverable but non-destructive until Scrollr
// is fully ported.

function buildHomeAppDefs(weatherType?: string, adultContentEnabled = true): Record<HomeAppName, { partId: string; emoji: string; label: string; iconBg: string; iconShadow: string; launch: () => void | Promise<void>; disabled?: boolean }> {
    const tempestEmoji = getWeatherEmojiForType(normalizeStoredWeatherType(weatherType));
    return {
        Camera: {
            partId: "chat-sim-home-app-icon-camera", emoji: "📷", label: "Camera",
            iconBg: "linear-gradient(135deg, #434343, #1a1a1a)", iconShadow: "0 4px 10px rgba(0,0,0,0.5)",
            launch: () => renderPhoneCamera()
        },
        Messenger: {
            partId: "chat-sim-home-app-icon-messenger", emoji: "💬", label: "Messenger",
            iconBg: "linear-gradient(135deg, #00c6ff, #0072ff)", iconShadow: "0 4px 10px rgba(0,114,255,0.4)",
            launch: () => renderChatWindow(null, false)
        },
        Scrollr: {
            partId: "chat-sim-home-app-icon-scrollr", emoji: "🌐", label: "Scrollr",
            iconBg: "linear-gradient(135deg, #f12711, #f5af19)", iconShadow: "0 4px 10px rgba(245,175,25,0.4)",
            launch: () => renderScrollrWindow()
        },
        Gallery: {
            partId: "chat-sim-home-app-icon-gallery", emoji: "🌆", label: "Gallery",
            iconBg: "linear-gradient(135deg, #6a11cb, #2575fc)", iconShadow: "0 4px 10px rgba(100,100,255,0.4)",
            launch: () => renderPhoneGallery()
        },
        Tempest: {
            partId: "chat-sim-home-app-icon-weather", emoji: tempestEmoji, label: "Tempest",
            iconBg: "linear-gradient(135deg, #5f7d67, #3f5a47)", iconShadow: "0 4px 10px rgba(95,125,103,0.4)",
            launch: () => renderPhoneWeather()
        },
        Bloomr: {
            partId: "chat-sim-home-app-icon-bloomr", emoji: "💞", label: "Bloomr",
            iconBg: "linear-gradient(135deg, #d81b60, #ff4f87)", iconShadow: "0 4px 12px rgba(216,27,96,0.6)",
            launch: () => renderPhoneBloomr()
        },
        Clickr: {
            partId: "chat-sim-home-app-icon-clickr", emoji: "🛎️", label: "Clickr",
            iconBg: "linear-gradient(135deg, #ffdd00, #b58400)", iconShadow: "0 4px 10px rgba(181,132,0,0.55)",
            launch: () => renderPhoneClickr()
        },
        Lustron: {
            partId: "chat-sim-home-app-icon-lustron",
            emoji: adultContentEnabled ? "🍓" : "🔞",
            label: "Lustron",
            iconBg: adultContentEnabled
                ? "linear-gradient(135deg, #5c0000, #8B0000, #DC143C, #800020)"
                : "linear-gradient(135deg, #666666, #888888)",
            iconShadow: adultContentEnabled
                ? "0 4px 10px rgba(139,0,0,0.55)"
                : "0 4px 10px rgba(0,0,0,0.35)",
            launch: () => renderLustronWindow(),
            disabled: !adultContentEnabled
        },
        Hex: {
            partId: "chat-sim-home-app-icon-hex", emoji: "🔮", label: "Hex",
            iconBg: "linear-gradient(135deg, #2b0a3d, #6a1b9a, #9c27b0)", iconShadow: "0 4px 12px rgba(156,39,176,0.55)",
            launch: async () => { await openHexAppModal(); }
        },
        Plix: {
            partId: "chat-sim-home-app-icon-plix", emoji: "\u{1FAE7}", label: "Plix",
            iconBg: "radial-gradient(circle at 35% 30%, #ffd1f3, #a259ff 60%, #6b2bd9)", iconShadow: "0 4px 12px rgba(162,89,255,0.55)",
            launch: async () => { await openPlix(null); }
        },
        AppStore: {
            partId: "chat-sim-home-app-icon-appstore", emoji: "\u{1F6CD}\uFE0F", label: "App Store",
            iconBg: "linear-gradient(135deg, #0b3d91, #1e88e5, #4fc3f7)", iconShadow: "0 4px 12px rgba(30,136,229,0.5)",
            launch: async () => { await openAppStore(); }
        }
    };
}

// The release note, on demand rather than in the way. It used to sit open on the
// home screen and grew with every release, pushing the app grid down. Dismissing
// writes the current version to prefs AND clears the cache flag, which are the
// two conditions the banner checks — so it stays gone until the next release.
async function dismissUpdateNote(): Promise<void> {
    const c = await getAppCache();
    // Recorded against the version, so the next release brings it back on its
    // own without needing a separate upgrade flag.
    c.update_note_dismissed_for = SCRIPT_VERSION;
    c.show_update_note_banner = false;
    await saveAppCache(c);
    await renderPhoneHome();
}

async function openUpdateNoteModal(): Promise<void> {
    let handle: any = null;
    const lines = updateNote.split("\n").filter(l => l.trim());
    const head = lines.length ? lines[0] : `What\u2019s new in ${SCRIPT_VERSION}`;
    const body = lines.slice(1);

    handle = await navModalOpen({
        title: head.replace(/:$/, ""),
        size: "small",
        content: [
            api.v1.ui.part.column({
                style: { maxHeight: "52vh", overflowY: "auto", width: "100%" },
                content: body.map(l => api.v1.ui.part.text({
                    text: l.replace(/^\u30fb\s*/, "\u2022  "),
                    style: { fontSize: "0.85em", lineHeight: "1.5", margin: "0 0 7px", opacity: "0.88" }
                }))
            }),
            api.v1.ui.part.button({
                text: "Got it",
                style: { width: "100%", padding: "9px", margin: "12px 0 0", fontWeight: "bold" },
                callback: async () => { handle?.close(); await dismissUpdateNote(); }
            })
        ]
    });
}

let _npdAutoChecked = false;
let _npdAuto = true; // mirror of AppCache.npd_auto for the settings checkbox
const DEFAULT_TOUCH_DOCK_APPS = ["Messenger", "ext:mapr", "ext:dressr", "ext:streamr"];

function resolveTouchDockAppKeys(
    prefs: UserPrefs,
    appOrder: string[],
    appDefs: Record<string, { partId: string; emoji: string; label: string; iconBg: string; iconShadow: string; launch: () => void | Promise<void>; disabled?: boolean }>,
    appHide: Set<string>
): string[] {
    const visible = appOrder.filter(name => !appHide.has(name) && !!appDefs[name]);
    const raw = Array.isArray((prefs as any).touchDockApps) && (prefs as any).touchDockApps.length > 0
        ? (prefs as any).touchDockApps.map(String)
        : DEFAULT_TOUCH_DOCK_APPS;
    const out: string[] = [];
    for (const k of raw) {
        if (out.length >= 4) break;
        if (!out.includes(k) && visible.includes(k)) out.push(k);
    }
    for (const k of visible) {
        if (out.length >= 4) break;
        if (!out.includes(k)) out.push(k);
    }
    return out;
}

async function buildTouchQuickSwitcherBar(activeAppKey: string): Promise<UIPart[]> {
    const prefs = await getPrefs();
    if (prefs.quickSwitcherBar !== true) return [];
    const isTouch = prefs.uiDensity === "touch";
    const adultRaw = await getConfigValue("enable_adult_content");
    const adultOn = adultRaw === true;
    const appDefs: Record<string, { partId: string; emoji: string; label: string; iconBg: string; iconShadow: string; launch: () => void | Promise<void>; disabled?: boolean }> = {
        ...buildHomeAppDefs(prefs.currentWeather, adultOn),
        ...buildExternalHomeAppDefs(adultOn)
    };
    const appOrder = mergeRegisteredExtAppOrder(prefs.app_order || DEFAULT_HOME_APP_ORDER);
    const appHide = new Set(prefs.app_hide || []);
    for (const n of Object.keys(appDefs)) if (isLiteMissingHomeApp(n)) appHide.add(n);
    if (shouldHideAdultApps(prefs, adultOn)) {
        for (const n of Object.keys(appDefs)) if (isAdultOnlyHomeApp(n)) appHide.add(n);
    }
    const dockKeys = resolveTouchDockAppKeys(prefs, appOrder, appDefs, appHide);
    const displayShortLabel = (key: string, label: string): string => {
        if (key === "Messenger") return "Chat";
        const s = String(label || key);
        return s.length > 9 ? s.slice(0, 9) : s;
    };
    const makeSwitchBtn = (emoji: string, label: string, active: boolean, cb: () => void): UIPart => api.v1.ui.part.button({
        text: isTouch ? `${emoji}\n${label}` : `${emoji} ${label}`,
        style: {
            flex: "1 1 0",
            minWidth: "0",
            height: isTouch ? "38px" : "30px",
            minHeight: isTouch ? "38px" : "30px",
            padding: isTouch ? "2px 2px" : "0 3px",
            margin: "0",
            borderRadius: isTouch ? "9px" : "7px",
            border: active ? "1px solid rgba(96,165,250,0.65)" : "1px solid rgba(255,255,255,0.08)",
            background: active ? "rgba(59,130,246,0.24)" : "rgba(255,255,255,0.04)",
            color: active ? "#e0f2fe" : "rgba(226,232,240,0.86)",
            fontSize: isTouch ? "10.5px" : "11px",
            fontWeight: active ? "700" : "500",
            textAlign: "center",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            lineHeight: isTouch ? "1.18" : "1",
            whiteSpace: isTouch ? "pre-line" : "nowrap",
            overflow: "hidden",
            boxSizing: "border-box"
        },
        callback: cb
    });
    const items: UIPart[] = dockKeys.map(k => {
        const d = appDefs[k];
        return makeSwitchBtn(d.emoji || "📱", displayShortLabel(k, d.label), k === activeAppKey, () => {
            if (k !== activeAppKey) void d.launch();
        });
    });
    items.push(makeSwitchBtn("⊞", "Home", activeAppKey === "home", () => { void renderPhoneHome(); }));
    return [
        api.v1.ui.part.row({
            id: "chat-sim-touch-switcher",
            style: {
                flexShrink: "0",
                width: "100%",
                height: isTouch ? "46px" : "38px",
                padding: "4px 6px",
                gap: "5px",
                margin: "0",
                background: "rgba(10,14,22,0.94)",
                borderTop: "1px solid rgba(255,255,255,0.14)",
                alignItems: "center",
                flexWrap: "nowrap",
                boxSizing: "border-box"
            },
            content: items
        })
    ];
}
async function renderPhoneHome(): Promise<void> {
    await notifyActiveExternalAppOnLeave("home");
    // 9.1.11: ensure lorebook-backed fields decode before reading chat state; auto-load runs after Home paints.
    if (!_npdAutoChecked && await npdMemIsOn()) {
        try { await npdMemSnap(); }
        catch (e) { api.v1.error("[NAIPhone] lorebook data snapshot failed", e); }
    }
    const [clockState, homeWallpaperRaw, _homePrefs, _homeCache, _lustronAdultEnabledRaw, _bSeen] = await Promise.all([
        getChatState(),
        guardedStorageGet("home_wallpaper"),
        getPrefs(),
        getAppCache(),
        getConfigValue("enable_adult_content"),
        getUnreadSeen().catch(() => null)
    ]);
    const homeWallpaper = (homeWallpaperRaw as string) || "";
    const _lustronAdultEnabled = _lustronAdultEnabledRaw === true;
    let timeStr: string;
    if (clockState.virtualClock.enabled) {
        timeStr = formatClockTime(clockState.virtualClock);
    } else {
        const d = new Date();
        timeStr = `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
    }

    // Status bar — showHome: false because we ARE the Home screen.
    // Full right-side icon set (settings / bars / battery).
    const _homeLastChatBtn = await buildLastConversationShortcutButton(clockState, _homeCache);
    const _povContact = clockState.contacts.find(c => c.lorebookId === clockState.currentPersonaId);
    const currentPersonaName = (_povContact && String(_povContact.displayName || "").trim())
        ? _povContact.displayName
        : await resolveDisplayName(clockState.currentPersonaId);

    // 9.1.0: apps from other .naiscript files sit beside the built-in ones.
    const _homeAppDefs: Record<string, { partId: string; emoji: string; label: string; iconBg: string; iconShadow: string; launch: () => void | Promise<void>; disabled?: boolean }> = {
        ...buildHomeAppDefs(_homePrefs.currentWeather, _lustronAdultEnabled),
        ...buildExternalHomeAppDefs(_lustronAdultEnabled)
    };
    const _homeAppOrder = mergeRegisteredExtAppOrder(_homePrefs.app_order || DEFAULT_HOME_APP_ORDER);
    const _homeAppHide = new Set(_homePrefs.app_hide || []);
    for (const n of Object.keys(_homeAppDefs)) if (isLiteMissingHomeApp(n)) _homeAppHide.add(n);
    if (shouldHideAdultApps(_homePrefs, _lustronAdultEnabled))
        for (const n of Object.keys(_homeAppDefs)) if (isAdultOnlyHomeApp(n)) _homeAppHide.add(n);
    const _visibleApp = (n: string) => !_homeAppHide.has(n) && _homeAppOrder.includes(n as any);
    const _showMessengerBadge = _visibleApp("Messenger");
    const _showScrollrBadge = _visibleApp("Scrollr");
    const _showLustronBadge = _visibleApp("Lustron") && _lustronAdultEnabled;

    const [statusBar, _povColor, _locAvail, _scrollrBadgeState, _lustronBadgeData] = await Promise.all([
        buildPhoneStatusBar({
            showClock: true,
            showHome:  false,
            extraRight: _homeLastChatBtn ? [_homeLastChatBtn] : [],
            state: clockState,
            onRefresh: () => renderPhoneHome()
        }),
        _povContact ? resolveAvatarColor(_povContact) : Promise.resolve(undefined),
        _showMessengerBadge && _homePrefs.hideLocationChat !== true ? locationChatAvailable().catch(() => false) : Promise.resolve(false),
        _showScrollrBadge ? getScrollrState().catch(() => null) : Promise.resolve(null),
        _showLustronBadge ? getLustronData().catch(() => null as LustronData | null) : Promise.resolve(null as LustronData | null)
    ]);
    const _povLetter = getFirstLetter(currentPersonaName);
    const _povAvatarSrc = _povContact?.avatar || makeAvatarSvg(_povLetter, 32, _povColor);

    const homeTopRow = api.v1.ui.part.row({
        style: {
            position: "absolute", top: "4px", left: "4px", right: "4px", zIndex: "3",
            alignItems: "center", gap: "0", padding: "0", background: "transparent"
        },
        content: [
            // Left: POV avatar
            api.v1.ui.part.image({ src: _povAvatarSrc, style: { width: "32px", height: "32px", borderRadius: "50%", objectFit: "cover", flexShrink: "0", border: "none", boxShadow: "0 2px 8px rgba(0,0,0,0.35)" } }),
            // Logout button (switch POV)
            api.v1.ui.part.button({
                iconId: "logout", text: "",
                style: { width: "32px", height: "32px", padding: "0", margin: "0", border: "none", background: "transparent", display: "flex", justifyContent: "center", alignItems: "center", flexShrink: 0 },
                callback: () => switchPersonaModal()
            }),
            // Spacer
            api.v1.ui.part.text({ text: "", style: { flexGrow: "1" } }),
            // Right: menu button (no background)
            api.v1.ui.part.button({
                iconId: "menu", text: "",
                style: { width: "32px", height: "32px", padding: "0", margin: "0", border: "none", background: "transparent", display: "flex", justifyContent: "center", alignItems: "center", flexShrink: 0 },
                callback: async () => {
                    if (clockState.currentPersonaId !== PROTAGONIST_ID) {
                        const povContact = clockState.contacts.find(c => c.lorebookId === clockState.currentPersonaId);
                        if (povContact) { await openCharacterPage(povContact.lorebookId); return; }
                    }
                    await openPlayerPage();
                }
            })
        ]
    });

    // Builds a single app icon cell: rounded button + label below.
    // Styling matches v4.4.1 (gradient background per app, box-shadow glow).
    // iconBg / iconShadow let each app keep its own colour identity.
    const appIcon = (id: string, emoji: string, label: string, iconBg: string, iconShadow: string, cb: () => void, iconSize = 70, disabled = false, badge = 0): UIPart => {
        const isMini = iconSize <= 56;
        const radius = Math.max(12, Math.round(iconSize * 0.257));
        const labelSize = isMini ? "0.72em" : iconSize <= 64 ? "0.78em" : "0.85em";
        // 9.1.1: red unread count on the icon's corner.
        const _badgePart: UIPart[] = badge > 0 && !disabled ? [api.v1.ui.part.text({
            text: unreadBadgeText(badge),
            style: { position: "absolute", top: "-5px", right: "-5px", zIndex: "2", minWidth: "20px", height: "20px", lineHeight: "20px", padding: "0 6px", borderRadius: "10px", background: "#ef4444", color: "#ffffff", fontSize: "0.75em", fontWeight: "bold", textAlign: "center", boxShadow: "0 1px 3px rgba(0,0,0,0.6)", pointerEvents: "none", margin: "0" }
        })] : [];
        return api.v1.ui.part.column({
            style: { alignItems: "center", margin: "0", height: isMini ? "74px" : iconSize <= 64 ? "92px" : "100px", opacity: disabled ? "0.55" : "1" },
            content: [
                api.v1.ui.part.box({
                    style: { position: "relative", margin: "0", padding: "0", border: "none", background: "transparent", overflow: "visible" },
                    content: [
                api.v1.ui.part.button({
                    id,
                    text: emoji,
                    style: {
                        fontSize: isMini ? "1.8em" : iconSize <= 64 ? "2.1em" : "2.5em",
                        width: `${iconSize}px`, height: `${iconSize}px`, borderRadius: `${radius}px`,
                        background: iconBg,
                        border: "1px solid rgba(255,255,255,0.15)",
                        display: "flex", justifyContent: "center", alignItems: "center",
                        textAlign: "center", lineHeight: `${iconSize}px`,
                        padding: "0",
                        margin: "0",
                        boxShadow: iconShadow,
                        pointerEvents: disabled ? "none" : undefined,
                        cursor: disabled ? "default" : undefined
                    },
                    callback: disabled ? () => {} : cb
                }),
                        ..._badgePart
                    ]
                }),
                api.v1.ui.part.text({
                    text: label,
                    style: {
                        color: "white", margin: isMini ? "2px 0 0" : "0", fontWeight: "bold", fontSize: labelSize,
                        textShadow: "0px 1px 2px rgba(0,0,0,0.8)", textAlign: "center",
                        ...(isMini ? { maxWidth: "74px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } : {})
                    }
                })
            ]
        });
    };

    const _isTouchHome = _homePrefs.uiDensity === "touch";
    const _homeColumns = _isTouchHome ? 4 : (_homePrefs.app_columns === 4 ? 4 : 3);
    const _homeColSize = _isTouchHome ? 68 : (_homeColumns === 4 ? 64 : 72);
    const _homeIconSize = _isTouchHome ? 54 : (_homeColSize - 2);
    const _homeGridCols = _isTouchHome ? "repeat(4, 1fr)" : `repeat(${_homeColumns}, ${_homeColSize}px)`;
    // 9.1.1: unread counts for the icons. A failure here only hides the badges.
    const _homeBadges: Record<string, number> = {};
    try {
        if (_bSeen) {
            if (baselineUnreadSeen(_bSeen, clockState)) void saveUnreadSeen(_bSeen);
            if (_showMessengerBadge) _homeBadges.Messenger = countMessengerUnread(clockState, _bSeen, _homePrefs.hideLocationChat === true || !_locAvail);
            if (_showScrollrBadge && _scrollrBadgeState) _homeBadges.Scrollr = countScrollrUnread(_scrollrBadgeState.posts, _bSeen, clockState.currentPersonaId);
            if (_showLustronBadge && _lustronBadgeData) {
                let _ln = 0;
                for (const [cid, cr] of Object.entries(_lustronBadgeData.creators || {})) {
                    if (cid !== clockState.currentPersonaId) _ln += lustronCountUnviewedPosts(cr);
                }
                _homeBadges.Lustron = _ln;
            }
        }
    } catch (e) { api.v1.log("[Badges] skipped:", e); }
    const _visibleHomeNames = _homeAppOrder
        .filter(name => !_homeAppHide.has(name) && !!_homeAppDefs[name]);
    const _makeHomeIcon = (name: string) => {
        const def = _homeAppDefs[name];
        return appIcon(def.partId, def.emoji, def.label, def.iconBg, def.iconShadow, () => { void def.launch(); }, _homeIconSize, def.disabled === true, _homeBadges[name] || 0);
    };
    const _useTouchDock = _isTouchHome && _visibleHomeNames.length > 4;
    const _dockNames = _useTouchDock ? resolveTouchDockAppKeys(_homePrefs, _homeAppOrder, _homeAppDefs, _homeAppHide) : [];
    const _dockSet = new Set(_dockNames);
    const _gridNames = _useTouchDock ? _visibleHomeNames.filter(n => !_dockSet.has(n)) : _visibleHomeNames;
    const _homeAppIcons = _gridNames.map(_makeHomeIcon);
    const _homeDockIcons = _dockNames.map(_makeHomeIcon);
    const _modelWarningViewed = _homePrefs.modelWarningViewed === true;
    const _autoStoryInjection = _homePrefs.autoStoryInjection !== false;
    const _lastVersionAtHome = (_homePrefs.lastVersion || "").trim();
    const _isVersionUpgradeAtHome = compareScriptVersions(SCRIPT_VERSION, _lastVersionAtHome) > 0;
    // Shown unless you have dismissed it for THIS version. The old condition
    // was a boot-time upgrade flag, which meant the notes vanished the moment
    // anything wrote it false and there was no way to get them back. Deciding
    // it here, from a dismissal record, cannot fail that way.
    const _dismissedFor = (_homeCache.update_note_dismissed_for || "").trim();
    const _showUpdateNote = !!updateNote.trim() && _dismissedFor !== SCRIPT_VERSION;

    const content: UIPart[] = [];
    if (!_imageRefsBridgeBulkSyncedThisSession) {
        // 9.1.11: mount a tiny placeholder node now; scheduleDeferredImageRefsBulkSync pushes the payload after first paint.
        content.push(buildImageReferencesBridgeSyncPart({ action: "bulk", gen: 0 } as any));
    } else {
        const pendingSync = takePendingImageReferencesBridgeSyncPart(true);
        if (pendingSync) content.push(pendingSync);
    }

    const _touchCompactHeader = api.v1.ui.part.row({
        style: {
            position: "relative", zIndex: "3", flexShrink: "0", width: "100%", height: "52px",
            background: "rgba(0,0,0,0.28)", borderBottom: "1px solid rgba(255,255,255,0.08)",
            padding: "6px 10px", alignItems: "center", gap: "6px", boxSizing: "border-box"
        },
        content: [
            api.v1.ui.part.image({ src: _povAvatarSrc, style: { width: "34px", height: "34px", borderRadius: "50%", objectFit: "cover", flexShrink: "0", border: "none", boxShadow: "0 2px 6px rgba(0,0,0,0.35)" } }),
            api.v1.ui.part.button({
                iconId: "logout", text: "",
                style: { width: "34px", minWidth: "34px", height: "34px", padding: "0", margin: "0", border: "none", background: "transparent", display: "flex", justifyContent: "center", alignItems: "center", flexShrink: 0 },
                callback: () => switchPersonaModal()
            }),
            api.v1.ui.part.text({
                text: timeStr,
                style: {
                    fontSize: "1.45em", fontWeight: "600", letterSpacing: "1px", color: "#fff",
                    fontFamily: "'Century Gothic', 'Futura', 'Trebuchet MS', 'Gill Sans', sans-serif",
                    textShadow: "0 1px 4px rgba(0,0,0,0.5)", margin: "0"
                }
            }),
            api.v1.ui.part.text({ text: "", style: { flexGrow: "1", minWidth: "4px", margin: "0" } }),
            api.v1.ui.part.button({
                text: _autoStoryInjection ? "Inject: AUTO" : "Inject: MAN",
                iconId: _autoStoryInjection ? "toggle-right" : "toggle-left",
                style: {
                    border: "1px solid rgba(255,255,255,0.22)", background: "rgba(255,255,255,0.08)",
                    color: "#fff", borderRadius: "999px", height: "36px", minHeight: "36px", padding: "0 10px", margin: "0",
                    fontSize: "0.7em", fontFamily: "monospace", display: "flex", alignItems: "center", gap: "4px", flexShrink: 0, whiteSpace: "nowrap"
                },
                callback: async () => {
                    const _p = await getPrefs();
                    await savePrefs({ ..._p, autoStoryInjection: !(_p.autoStoryInjection !== false) });
                    await renderPhoneHome();
                }
            }),
            api.v1.ui.part.button({
                iconId: "menu", text: "",
                style: { width: "36px", minWidth: "36px", height: "36px", padding: "0", margin: "0", border: "none", background: "transparent", display: "flex", justifyContent: "center", alignItems: "center", flexShrink: 0 },
                callback: async () => {
                    if (clockState.currentPersonaId !== PROTAGONIST_ID) {
                        const povContact = clockState.contacts.find(c => c.lorebookId === clockState.currentPersonaId);
                        if (povContact) { await openCharacterPage(povContact.lorebookId); return; }
                    }
                    await openPlayerPage();
                }
            })
        ]
    });

    const _homeBanners: UIPart[] = [
        ...(_modelWarningViewed ? [] : [
            api.v1.ui.part.row({
                style: {
                    position: "relative", zIndex: "4",
                    alignItems: "center", gap: "4px", padding: "4px 4px 4px 8px", margin: _isTouchHome ? "0 0 6px" : "0 20px 10px",
                    background: "rgba(0,0,0,0.42)",
                    backdropFilter: "blur(2px)",
                    borderRadius: "8px", border: "1px solid rgba(255,200,0,0.45)",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.35)", width: _isTouchHome ? "100%" : undefined, boxSizing: "border-box"
                },
                content: [
                    api.v1.ui.part.button({
                        iconId: "alert-triangle", text: "",
                        style: { width: "20px", minWidth: "20px", height: "32px", padding: "0", margin: "0", border: "none", background: "transparent", color: "#f0c040", pointerEvents: "none" },
                        callback: async () => {}
                    }),
                    api.v1.ui.part.text({
                        text: "Xialong is not fully supported, switched to GLM 4.6.\nClick 📶 in status bar to open model settings.",
                        style: { color: "#f0c040", fontSize: "0.72em", flexGrow: "1", lineHeight: "1.3", margin: "0" }
                    }),
                    api.v1.ui.part.button({
                        iconId: "x", text: "",
                        style: { width: "24px", minWidth: "24px", height: "32px", padding: "0", margin: "0", border: "none", background: "transparent", color: "#ff4d4d", flexShrink: "0" },
                        callback: async () => {
                            const _p = await getPrefs();
                            await savePrefs({ ..._p, modelWarningViewed: true });
                            await renderPhoneHome();
                        }
                    })
                ]
            })
        ]),
        ...(_showUpdateNote ? [
            api.v1.ui.part.row({
                style: {
                    position: "relative", zIndex: "4",
                    alignItems: "center", gap: "4px", padding: "4px 8px", margin: _isTouchHome ? "0 0 6px" : "0 20px 10px",
                    background: "rgba(0,0,0,0.42)",
                    backdropFilter: "blur(2px)",
                    borderRadius: "999px", border: "1px solid rgba(96,165,250,0.45)",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.35)", width: _isTouchHome ? "100%" : undefined, boxSizing: "border-box"
                },
                content: [
                    api.v1.ui.part.button({
                        text: `\u2728  What\u2019s new in ${SCRIPT_VERSION}`,
                        style: {
                            flexGrow: "1", textAlign: "left", padding: "3px 0", margin: "0",
                            border: "none", background: "transparent",
                            color: "#ffffff", fontSize: "0.76em", fontWeight: "500"
                        },
                        callback: async () => { await openUpdateNoteModal(); }
                    }),
                    api.v1.ui.part.button({
                        iconId: "x", text: "",
                        style: { width: "24px", minWidth: "24px", height: "26px", padding: "0", margin: "0", border: "none", background: "transparent", color: "#ffffff", flexShrink: "0" },
                        callback: async () => { await dismissUpdateNote(); }
                    })
                ]
            })
        ] : [])
    ];

    content.push(
        api.v1.ui.part.column({
            style: {
                height: "100%", display: "flex", flexDirection: "column", position: "relative",
                background: homeWallpaper ? "transparent" : "linear-gradient(to bottom, #0f2027, #203a43, #2c5364)"
            },
            content: [
                // Status strip — flex-shrink:0 so it doesn't compress
                api.v1.ui.part.column({ style: { flexShrink: "0" }, content: statusBar }),

                ...(homeWallpaper ? [
                    api.v1.ui.part.image({
                        src: homeWallpaper,
                        style: { position: "absolute", top: "0", left: "0", width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none", zIndex: "0" }
                    })
                ] : []),

                ...(_isTouchHome ? [
                    _touchCompactHeader,
                    api.v1.ui.part.column({
                        style: {
                            flexGrow: "1", minHeight: "0", overflowX: "hidden", overflowY: "auto",
                            position: "relative", zIndex: "1", width: "100%",
                            padding: "10px 8px 8px", boxSizing: "border-box",
                            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start"
                        },
                        content: [
                            ..._homeBanners,
                            api.v1.ui.part.row({
                                style: {
                                    position: "relative", display: "grid", gridTemplateColumns: _homeGridCols,
                                    rowGap: "8px", columnGap: "6px",
                                    justifyItems: "center", alignItems: "start", width: "100%", padding: "0", boxSizing: "border-box"
                                },
                                content: _homeAppIcons
                            })
                        ]
                    }),
                    ...(_useTouchDock ? [
                        api.v1.ui.part.row({
                            style: {
                                position: "relative", zIndex: "3", flexShrink: "0", width: "100%",
                                display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px",
                                justifyItems: "center", alignItems: "center",
                                padding: "8px 8px 6px", boxSizing: "border-box",
                                background: "rgba(10,14,22,0.62)", borderTop: "1px solid rgba(255,255,255,0.14)"
                            },
                            content: _homeDockIcons
                        })
                    ] : [])
                ] : [
                    api.v1.ui.part.column({
                        style: {
                            flexGrow: "1", minHeight: "0", overflowX: "hidden", overflowY: "auto",
                            position: "relative", zIndex: "1", padding: "40px 0 10px", boxSizing: "border-box",
                            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "safe center"
                        },
                        content: [
                            homeTopRow,
                            api.v1.ui.part.text({
                                text: timeStr,
                                style: {
                                    position: "relative", zIndex: "2", fontSize: "6em", fontWeight: "normal",
                                    fontFamily: "'Century Gothic', 'Futura', 'Trebuchet MS', 'Gill Sans', sans-serif",
                                    color: "white", lineHeight: "1", textShadow: "0px 2px 8px rgba(0,0,0,0.6)", letterSpacing: "4px"
                                }
                            }),
                            api.v1.ui.part.button({
                                text: _autoStoryInjection ? "Story Context Injection: < AUTO >" : "Story Context Injection: <MANUAL>",
                                iconId: _autoStoryInjection ? "toggle-right" : "toggle-left",
                                style: {
                                    position: "relative", zIndex: "4",
                                    border: "1px solid rgba(255,255,255,0.18)", background: "transparent",
                                    color: "rgba(255,255,255,0.95)", textShadow: "0 1px 2px rgba(0,0,0,0.65)",
                                    borderRadius: "16px", backdropFilter: "blur(2px)",
                                    fontSize: "0.72em", fontFamily: "monospace", padding: "2px 8px", marginBottom: "16px"
                                },
                                callback: async () => {
                                    const _p = await getPrefs();
                                    await savePrefs({ ..._p, autoStoryInjection: !(_p.autoStoryInjection !== false) });
                                    await renderPhoneHome();
                                }
                            }),
                            ..._homeBanners,
                            api.v1.ui.part.row({
                                style: {
                                    position: "relative", display: "grid", gridTemplateColumns: _homeGridCols,
                                    rowGap: "5px", columnGap: _homeColumns === 4 ? "12px" : "20px",
                                    justifyContent: "center", width: "100%", padding: "0"
                                },
                                content: _homeAppIcons
                            })
                        ]
                    })
                ])
            ]
        })
    );

    _currentScreen = "home";
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: "📱 NAIPhone",
        defaultWidth: 380, defaultHeight: 600, resizable: true,
        content
    });
    currentWindowId = "chat-sim-main-window";
    // 9.1.11: run deferred reference bulk sync and lorebook auto-load after Home is already visible.
    scheduleDeferredImageRefsBulkSync(clockState);
    if (!_npdAutoChecked) {
        _npdAutoChecked = true;
        void (async () => {
            try {
                _npdAuto = _homeCache.npd_auto !== false;
                if (_npdAuto && await importNaiphoneLoreData(true)) {
                    if (!isPhoneWindowClosed()) {
                        if (_currentScreen === "home") await renderPhoneHome();
                        else if ((_currentScreen === "contacts" || _currentScreen === LOCATION_CHAT_ID) && !isGeneratingChat) {
                            await renderChatWindow(_currentScreen === "contacts" ? null : LOCATION_CHAT_ID, false);
                        }
                    }
                }
            } catch (e) { api.v1.error("[NAIPhone] lorebook data auto-load failed", e); }
        })();
    }
    // Trigger background Scrollr activity with probability factor 3
    triggerBackgroundScrollrActivity(3).catch(e => {});
}

