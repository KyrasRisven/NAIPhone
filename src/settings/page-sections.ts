// ── Settings: page & sections ───────────────────────────────────────────────
// One page of rows, like the character page. Each row opens just that part of
// the old settings screen, which still holds the controls and saves them.
type SettingsView = "chats" | "memory" | "pictures" | "look" | "alerts"
    | "app_scrollr" | "app_bloomr" | "app_lustron" | "app_tempest" | "app_clickr"
    | "data_contacts" | "data_home" | "data_scrollr" | "data_bloomr" | "data_lustron";
let _settingsView: SettingsView | null = null;
const SETTINGS_VIEW_SCREEN: Record<SettingsView, string> = {
    chats: "contacts", memory: "contacts", pictures: "contacts", look: "home", alerts: "home",
    app_scrollr: "scrollr", app_bloomr: "bloomr", app_lustron: "lustron", app_tempest: "weather", app_clickr: "clickr",
    data_contacts: "contacts", data_home: "home", data_scrollr: "scrollr", data_bloomr: "bloomr", data_lustron: "lustron"
};
const SETTINGS_VIEW_TITLE: Record<SettingsView, string> = {
    chats: "Chats", memory: "Memory and model", pictures: "Pictures", look: "Look", alerts: "Sounds and alerts",
    app_scrollr: "Scrollr", app_bloomr: "Bloomr", app_lustron: "Lustron", app_tempest: "Tempest", app_clickr: "Clickr",
    data_contacts: "Data \u00b7 Contacts and chats", data_home: "Data \u00b7 Home screen", data_scrollr: "Data \u00b7 Scrollr", data_bloomr: "Data \u00b7 Bloomr", data_lustron: "Data \u00b7 Lustron"
};
// 9.1.11: the settings pages use the name _currentScreen for their own page, so this reads the phone's real screen.
async function redrawHomeIfOpen(): Promise<void> {
    if (_currentScreen === "home" && currentWindowId === "chat-sim-main-window") await renderPhoneHome();
}
function _settingsScreenFor(): string { return _settingsView ? SETTINGS_VIEW_SCREEN[_settingsView] : _currentScreen; }
async function openSettingsSection(view: SettingsView, refresh: () => void): Promise<void> {
    _settingsView = view;
    await openSettingsModal(refresh);
}
// 9.0: the switches that used to be icons in the chat header. They apply to
// every chat, so they live here; each saves as soon as it is ticked. (Swipe
// controls already had a box under Messenger Preferences.)
async function _settingsChatScreenPart(): Promise<UIPart> {
    const p: any = await getPrefs();
    const tick = (label: string, value: boolean, save: (v: boolean) => any) => api.v1.ui.part.checkboxInput({
        label, initialValue: value, style: { background: "transparent", border: "none" },
        onChange: async (v) => { const q: any = await getPrefs(); await savePrefs({ ...q, ...save(!!v) }); }
    });
    return api.v1.ui.part.collapsibleSection({
        id: "settings-chat-screen-section", title: "Chat screen", initialCollapsed: false, style: { padding: "0" },
        content: [
            tick("Compact view (smaller bubbles and photos)", p.compactMode === true, v => ({ compactMode: v })),
            ...(NAIPHONE_LITE ? [] : [tick("Characters see Scrollr posts in chats", p.scrollrVisibility !== false, v => ({ scrollrVisibility: v }))]),
            api.v1.ui.part.text({ text: "Images on or off for the whole story is \"Allow contacts to send images\" below. To ask for a photo with the next reply, use the Director.", style: { fontSize: "0.72em", opacity: "0.6", margin: "2px 0 6px", lineHeight: "1.4" } })
        ]
    });
}
// 9.1.11: for NovelAI on a phone. Saves as soon as it is ticked.
async function _settingsPhoneWindowPart(): Promise<UIPart> {
    const p = await getPrefs();
    const adultOn = (await getConfigValue("enable_adult_content")) === true;
    const appDefs: Record<string, { partId: string; emoji: string; label: string; iconBg: string; iconShadow: string; launch: () => void | Promise<void>; disabled?: boolean }> = {
        ...buildHomeAppDefs(p.currentWeather, adultOn),
        ...buildExternalHomeAppDefs(adultOn)
    };
    const appOrder = mergeRegisteredExtAppOrder(p.app_order || DEFAULT_HOME_APP_ORDER);
    const appHide = new Set(p.app_hide || []);
    for (const n of Object.keys(appDefs)) if (isLiteMissingHomeApp(n)) appHide.add(n);
    if (shouldHideAdultApps(p, adultOn)) {
        for (const n of Object.keys(appDefs)) if (isAdultOnlyHomeApp(n)) appHide.add(n);
    }
    const pinned = resolveTouchDockAppKeys(p, appOrder, appDefs, appHide);
    const visibleAll = appOrder.filter(n => !appHide.has(n) && !!appDefs[n]);
    const redrawNow = async () => {
        if (_currentScreen === "home") await renderPhoneHome();
        else if (_currentScreen.startsWith("ext:")) await rerenderExternalPhoneApp(_currentScreen.slice(4));
        else if (_currentScreen === "contacts") await renderChatWindow(null, false);
        else if (_activeChatContactId) await renderChatWindow(_activeChatContactId, false);
    };
    const dockChips: UIPart[] = visibleAll.map(k => {
        const d = appDefs[k];
        const isOn = pinned.includes(k);
        return api.v1.ui.part.button({
            text: `${d.emoji || "📱"} ${d.label}`,
            style: {
                padding: "4px 8px",
                minHeight: "30px",
                margin: "0",
                borderRadius: "999px",
                fontSize: "0.74em",
                fontWeight: isOn ? "700" : "500",
                border: isOn ? "1px solid rgba(96,165,250,0.65)" : "1px solid rgba(255,255,255,0.14)",
                background: isOn ? "rgba(59,130,246,0.24)" : "rgba(255,255,255,0.05)",
                color: isOn ? "#e0f2fe" : "rgba(226,232,240,0.8)"
            },
            callback: async () => {
                const cur = await getPrefs();
                const curPinned = resolveTouchDockAppKeys(cur, appOrder, appDefs, appHide);
                let next: string[];
                if (curPinned.includes(k)) {
                    next = curPinned.filter(x => x !== k);
                    if (next.length === 0) return;
                } else {
                    next = curPinned.length >= 4 ? [...curPinned.slice(1), k] : [...curPinned, k];
                }
                await savePrefs({ ...cur, touchDockApps: next });
                await redrawNow();
                await openSettingsSection("look", redrawNow);
            }
        });
    });
    return api.v1.ui.part.collapsibleSection({
        id: "settings-phone-window-section", title: "Phone window & layout", initialCollapsed: false, style: { padding: "0" },
        content: [
            api.v1.ui.part.checkboxInput({
                label: "Touch mode (larger buttons & compact Home screen)",
                initialValue: p.uiDensity === "touch",
                style: { background: "transparent", border: "none" },
                onChange: async (v) => {
                    await savePrefs({ ...(await getPrefs()), uiDensity: v ? "touch" : "compact" });
                    try { await broadcastNaiphoneHostReady(undefined, true); } catch {}
                    await redrawNow();
                }
            }),
            api.v1.ui.part.checkboxInput({
                label: "Quick app switcher bar (works on Desktop and Touch mode)",
                initialValue: p.quickSwitcherBar === true,
                style: { background: "transparent", border: "none" },
                onChange: async (v) => {
                    await savePrefs({ ...(await getPrefs()), quickSwitcherBar: !!v });
                    await redrawNow();
                }
            }),
            api.v1.ui.part.text({ text: "Pinned apps (4 slots — shared by Touch Home dock & Quick Switcher):", style: { fontSize: "0.74em", opacity: "0.78", margin: "6px 0 4px" } }),
            api.v1.ui.part.row({ style: { gap: "5px", flexWrap: "wrap", margin: "0 0 8px" }, content: dockChips }),
            api.v1.ui.part.checkboxInput({
                label: "Fit the window around the on-screen keyboard",
                initialValue: p.fitWindowToKeyboard === true,
                style: { background: "transparent", border: "none" },
                onChange: async (v) => {
                    await savePrefs({ ...(await getPrefs()), fitWindowToKeyboard: !!v });
                    // The hidden part sits in the phone window behind this page.
                    try { await api.v1.ui.updateParts([{ id: FIT_WINDOW_PART_ID, text: fitWindowPartText(!!v) } as any]); } catch { }
                }
            }),
            api.v1.ui.part.text({ text: "For phones and tablets. The window gets smaller while you type. When the keyboard closes, the window goes back to its old size and place. Needs the bridge 8.4.33 or newer.", style: { fontSize: "0.72em", opacity: "0.6", margin: "2px 0 6px", lineHeight: "1.4" } })
        ]
    });
}
// The roleplay switches that apply to every chat (they used to sit on each
// character's Roleplay screen).
async function _settingsRoleplayDefaultsPart(): Promise<UIPart> {
    return api.v1.ui.part.collapsibleSection({
        id: "settings-roleplay-defaults-section",
        title: "Roleplay (all chats)",
        initialCollapsed: false,
        style: { padding: "0" },
        content: [
            api.v1.ui.part.checkboxInput({
                label: "Move button: one reply where they start something themselves",
                initialValue: await getRpSwitch("rp_their_move"),
                style: { background: "transparent", border: "none" },
                onChange: async (val) => { await setRpSwitch("rp_their_move", !!val); }
            }),
            api.v1.ui.part.checkboxInput({
                label: "Act button: one reply where they do something instead of texting (posted as a story line)",
                initialValue: await getRpSwitch("rp_act_button"),
                style: { background: "transparent", border: "none" },
                onChange: async (val) => { await setRpSwitch("rp_act_button", !!val); }
            }),
            api.v1.ui.part.checkboxInput({
                label: "Characters can hex you (rarely, when it fits them; shown as a pink blurb)",
                initialValue: await getRpSwitch("rp_npc_hex"),
                style: { background: "transparent", border: "none" },
                onChange: async (val) => { await setRpSwitch("rp_npc_hex", !!val); }
            }),
            api.v1.ui.part.checkboxInput({
                label: "Characters can take a chat in person or back to texting (they turn up, or they leave)",
                initialValue: await getRpSwitch("rp_npc_scene"),
                style: { background: "transparent", border: "none" },
                onChange: async (val) => { await setRpSwitch("rp_npc_scene", !!val); }
            }),
            api.v1.ui.part.checkboxInput({
                label: "Characters can end a conversation (\u201cleft the chat\u201d; pick it up later from the bar above the input)",
                initialValue: await getRpSwitch("rp_npc_leave"),
                style: { background: "transparent", border: "none" },
                onChange: async (val) => { await setRpSwitch("rp_npc_leave", !!val); }
            }),
            api.v1.ui.part.checkboxInput({
                label: "Snapshots: add a sentence saying what they are doing (off = tags only)",
                initialValue: await getSnapshotSentence(),
                style: { background: "transparent", border: "none" },
                onChange: async (val) => { await setSnapshotSentence(!!val); }
            }),
            api.v1.ui.part.text({
                text: "Roleplay itself, actions as blurbs and the snapshot point of view are set per character, on their page.",
                style: { fontSize: "0.72em", opacity: "0.6", margin: "2px 0 6px", lineHeight: "1.4" }
            }),
            await _settingsDoRollsPart()
        ]
    });
}
// 9.1.12: everything about the roll of a Do action (src/roleplay/switches.ts).
const DO_ROLL_ODDS_PART_ID = "settings-do-roll-odds";
async function _settingsDoRollsPart(): Promise<UIPart> {
    let base = await getBaseDifficulty(), aiRates = await getRpSwitch("rp_ai_difficulty");
    const showOdds = async () => { try { await api.v1.ui.updateParts([{ id: DO_ROLL_ODDS_PART_ID, text: doRollOddsText(base, aiRates) } as any]); } catch { } };
    const small = { fontSize: "0.72em", opacity: "0.6", margin: "2px 0 6px", lineHeight: "1.4" } as any;
    return api.v1.ui.part.collapsibleSection({
        id: "settings-do-rolls-section",
        title: "\u{1F3B2} Do rolls",
        initialCollapsed: false,
        style: { padding: "0" },
        content: [
            api.v1.ui.part.checkboxInput({
                label: "Do actions can fail or only partly work",
                initialValue: await getRpSwitch("rp_uncertain"),
                style: { background: "transparent", border: "none" },
                onChange: async (val) => { await setRpSwitch("rp_uncertain", !!val); }
            }),
            api.v1.ui.part.text({ text: "The options below need this one.", style: small }),
            api.v1.ui.part.checkboxInput({
                label: "The AI rates how hard the action is, and that sets the odds",
                initialValue: aiRates,
                style: { background: "transparent", border: "none" },
                onChange: async (val) => { aiRates = !!val; await setRpSwitch("rp_ai_difficulty", aiRates); await showOdds(); }
            }),
            api.v1.ui.part.text({ text: "Each Do action then uses one more short generation. An action that cannot fail, such as a smile, has no roll. \"Good at\" and \"Bad at\" on your character sheet make an action one step easier or harder.", style: small }),
            api.v1.ui.part.sliderInput({
                label: "Base difficulty",
                initialValue: base,
                min: -2, max: 2, step: 1,
                style: { width: "100%", margin: "6px 0 0" },
                onChange: async (v: number) => { base = cleanBaseDifficulty(v); void showOdds(); await setRpSwitch("rp_base_difficulty", base); }
            }),
            api.v1.ui.part.text({ id: DO_ROLL_ODDS_PART_ID, text: doRollOddsText(base, aiRates), style: { fontSize: "0.75em", opacity: "0.8", margin: "0 0 2px", lineHeight: "1.5", whiteSpace: "pre-line" } }),
            api.v1.ui.part.text({ text: "Makes every roll easier or harder, for a light story or a harsh one.", style: small })
        ]
    });
}
function _settingsRowButton(icon: string, title: string, summary: string, cb: () => Promise<void>): UIPart {
    return api.v1.ui.part.button({
        text: `${icon}  ${title}  \u203a\n${summary}`,
        style: { width: "100%", padding: "8px 10px", margin: "3px 0", textAlign: "left", whiteSpace: "pre-line", lineHeight: "1.35", fontSize: "0.86em", display: "block" },
        callback: cb
    });
}
const SETTINGS_APP_SCREENS: Record<string, SettingsView> = {
    scrollr: "app_scrollr", bloomr: "app_bloomr", bloomr_browse: "app_bloomr", lustron: "app_lustron", weather: "app_tempest", clickr: "app_clickr"
};
async function openSettingsHome(refresh: () => void = () => {}): Promise<void> {
    _settingsView = null;
    const p: any = await getPrefs();
    const st = await getChatState();
    let handle: any = null;
    const go = async (fn: () => Promise<void>) => { try { await handle?.close(); } catch {} await fn(); };
    const join = (xs: string[]) => xs.filter(Boolean).join(" \u00b7 ");
    const csNow = typeof p.contextSize === "number" ? p.contextSize : 0;
    const cs = CONTEXT_SIZE_CHOICES.find(c => c.tokens === csNow) || CONTEXT_SIZE_CHOICES[0];
    const mb = MEMORY_BALANCE_CHOICES[typeof p.memoryBalance === "number" ? p.memoryBalance : 0] || MEMORY_BALANCE_CHOICES[0];
    const wallpaper = !!(await guardedStorageGet("home_wallpaper"));
    const meName = st.contacts.find(x => x.lorebookId === st.currentPersonaId)?.displayName || String(p.protagonistName || "Player");
    const appHere = SETTINGS_APP_SCREENS[_currentScreen];
    const rows: UIPart[] = [];
    const extHere = getExternalAppForScreen(_currentScreen);
    if (appHere) rows.push(_settingsRowButton("\u{1F4CD}", `This app: ${SETTINGS_VIEW_TITLE[appHere]}`, "the settings for the app you are in", () => go(() => openSettingsSection(appHere, refresh))));
    else if (extHere && extHere.hasSettings) rows.push(_settingsRowButton(extHere.emoji || "\u{1F4CD}", `This app: ${extHere.label}`, extHere.settingsSummary || "the settings for the app you are in", () => go(() => requestExternalAppSettings(extHere.appId, "status_bar"))));
    rows.push(
        _settingsRowButton("\u{1F464}", "You", join([meName, st.currentPersonaId !== PROTAGONIST_ID ? "playing as a character" : ""]), () => go(() => openPlayerPage())),
        _settingsRowButton("\u{1F4AC}", "Chats", join([`${p.chatFontSize || 14}px text`, `${p.uiMessageLimit || 24} messages shown`, (p as any).chatNewestAtTop === true ? "newest at top" : "", String(p.messengerLanguage || "").trim() || "no default language"]), () => go(() => openSettingsSection("chats", refresh))),
        _settingsRowButton("\u{1F9E0}", "Memory and model", join([`context: ${cs.label}`, mb.label]), () => go(() => openSettingsSection("memory", refresh))),
        _settingsRowButton("\u{1F5BC}\uFE0F", "Pictures", join([`${(p.imageProps || []).length} props`, p.autoViewImage === true ? "photos open by themselves" : "tap to view photos"]), () => go(() => openSettingsSection("pictures", refresh))),
        _settingsRowButton("\u{1F3A8}", "Look", join([`${p.app_columns === 4 ? 4 : 3} columns`, wallpaper ? "your wallpaper" : "default wallpaper"]), () => go(() => openSettingsSection("look", refresh))),
        _settingsRowButton("\u{1F4F1}", "Apps", join([NAIPHONE_LITE ? "App Store, Tempest, add-ons" : "Scrollr, Bloomr, Lustron, Card games, Tempest, Clickr", p.socialEditMode === true ? "Edit mode on" : ""]), () => go(() => openSettingsApps(refresh))),
        _settingsRowButton("\u{1F514}", "Sounds and alerts", "background activity per app", () => go(() => openSettingsSection("alerts", refresh))),
        _settingsRowButton("\u{1F4BE}", "Data", "backups, restore, clean up, delete", () => go(() => openSettingsData(refresh))),
        _settingsRowButton("\u{1F504}", "Updates", "where the bridge gets the newest scripts", () => go(() => openSettingsUpdates(refresh))),
        _settingsRowButton("\u{1F41E}", "Debug info", "versions, contacts and hooks to copy into a bug report", () => go(() => openDebugInfoPage(refresh))),
    );
    handle = await navModalOpen({ title: "\u2699\uFE0F Settings", size: "small", content: rows }, () => openSettingsHome(refresh));
}
// 9.1.9: Settings › Debug info. One text box to copy into a bug report, with only
// the facts a bug report needs most. The bridge (8.4.25+) finds the text box
// by its part id and writes its own version over the "Bridge:" line, because the
// script cannot see the bridge. Only Hook A and Hook D have providers with priorities.
// NAIPhone itself sends Hook B (clock) and the story passages to all apps. Hook C
// lists the apps that put images in the gallery, and the live stream bus the app live now.
const DEBUG_BRIDGE_LINE = "Bridge: not found (not installed, or older than 8.4.25)";
async function buildDebugInfoText(): Promise<string> {
    const st = await getChatState();
    let adult = false;
    try { adult = (await getConfigValue("enable_adult_content")) === true; } catch { }
    const people = st.contacts.filter(c => c && !c.isGroup && c.lorebookId !== PROTAGONIST_ID);
    const hidden = people.filter(c => c.inContacts === false || c.contactVisible === false).length;
    const groups = st.contacts.filter(c => c && c.isGroup).length;
    const lines: string[] = [
        `NAIPhone ${SCRIPT_VERSION} (external app API ${NAIPHONE_EXT_API_VERSION}, hooks ${EXT_HOOKS_VERSION})`,
        DEBUG_BRIDGE_LINE,
        `Adult content: ${adult ? "on" : "off"}`,
        `Contacts: ${people.length}${hidden ? ` (${hidden} hidden)` : ""}, group chats: ${groups}`
    ];
    const apps = Array.from(_externalApps.values());
    lines.push("", `External apps: ${apps.length || "none"}`);
    for (const m of apps) lines.push(`- ${m.label} (${m.appId}) ${m.version || "version unknown"}`);
    const providers = (name: string, recs: { providerId: string; scriptId: string; priority: number; apiVersion: string }[], flag: (r: any) => string) => {
        const list = recs.slice().sort((x, y) => y.priority - x.priority)
            .map(r => `${resolveHookProviderAppLabel(r.providerId, r.scriptId)} (priority ${r.priority}${flag(r)}${r.apiVersion ? `, API ${r.apiVersion}` : ""})`);
        lines.push(`- ${name}: ${list.length ? list.join(", ") : "no provider"}`);
    };
    lines.push("", `Hooks (${EXT_HOOKS_VERSION}):`);
    providers("Hook A, clothing", Array.from(outfitProviders.values()).filter(p => p.capability === "outfit_provider" && !!p.scriptId),
        r => r.handlesItems ? ", closet items" : "");
    lines.push("- Hook B, clock: NAIPhone sends it to all apps (no priority)");
    const bySource = new Map<string, number>();
    for (const e of await getExternalGalleryEntries()) bySource.set(e.sourceApp || "?", (bySource.get(e.sourceApp || "?") || 0) + 1);
    const sources = Array.from(bySource.entries()).map(([s, n]) => `${resolveHookProviderAppLabel(s)} ${n}`);
    lines.push(`- Hook C, gallery: NAIPhone keeps the list (no priority). Images from apps: ${sources.length ? sources.join(", ") : "none"}`);
    providers("Hook D, location", Array.from(locationProviders.values()).filter(p => p.capability === "location_provider" && !!p.scriptId),
        r => r.perCharacter ? ", per character" : "");
    const stream = await getActiveStreamState();
    lines.push(`- Live stream: ${stream ? `${resolveHookProviderAppLabel(stream.appId, stream.scriptId)} is live (one app at a time, no priority)` : "no live stream"}`);
    lines.push("- Story passages: NAIPhone sends them to all apps (no priority)");
    lines.push(...getBusRoutesDebugLines());
    return lines.join("\n");
}
async function openDebugInfoPage(refresh: () => void): Promise<void> {
    const text = await buildDebugInfoText();
    let handle: any = null;
    handle = await navModalOpen({ title: "\u{1F41E} Debug info", size: "medium", content: [
        api.v1.ui.part.text({ text: "Select all the text and copy it into a bug report.", style: { fontSize: "0.8em", opacity: 0.7, margin: "0 0 6px 0" } }),
        api.v1.ui.part.multilineTextInput({ id: "nai-debug-info", initialValue: text, onChange: () => {}, style: { width: "100%", minHeight: "320px", fontFamily: "monospace", fontSize: "11px" } }),
        api.v1.ui.part.button({ text: "\u{1F504} Refresh", style: { width: "100%", marginTop: "6px" }, callback: async () => {
            try { await handle?.close(); } catch {}
            await openDebugInfoPage(refresh);
        } }),
        api.v1.ui.part.button({ text: "\u{1F4CA} Traffic monitor", style: { width: "100%", marginTop: "6px" }, callback: async () => {
            try { await handle?.close(); } catch {}
            await openTrafficMonitorPage();
        } })
    ] }, () => openDebugInfoPage(refresh));
}
async function openSettingsApps(refresh: () => void): Promise<void> {
    const p: any = await getPrefs();
    let handle: any = null;
    const go = async (fn: () => Promise<void>) => { try { await handle?.close(); } catch {} await fn(); };
    const app = (icon: string, view: SettingsView, line: string) => _settingsRowButton(icon, SETTINGS_VIEW_TITLE[view], line, () => go(() => openSettingsSection(view, refresh)));
    handle = await navModalOpen({ title: "\u{1F4F1} Apps", size: "small", content: [
        _settingsRowButton("\u{1F6CD}\uFE0F", "App Store", "add-on apps: what's in this story, updates, where to get the rest", () => go(() => openAppStore())),
        ...(NAIPHONE_LITE ? [] : [
            app("\u{1F4F0}", "app_scrollr", "inbox, server, activity, filters, language"),
            app("\u{1F497}", "app_bloomr", "language"),
            app("\u{1F525}", "app_lustron", "language and accounts")
        ]),
        app("\u26C5", "app_tempest", "story context"),
        ...(NAIPHONE_LITE ? [] : [app("\u{1F5B1}\uFE0F", "app_clickr", "hardcore mode for chats Clickr starts")]),
        ...buildExternalAppsSettingsRows(go),
        _settingsRowButton("\u{1F457}", "Clothing providers (Hook A)", (() => {
            const disabledCount = Object.values((p.hookADisabledApps || {}) as Record<string, boolean>).filter(Boolean).length;
            return disabledCount > 0 ? `${disabledCount} app${disabledCount === 1 ? "" : "s"} disabled` : "enabled for all apps";
        })(), () => go(() => openHookAOutfitSettingsModal(refresh))),
        _settingsRowButton("\u{1F4CD}", "Location providers (Hook D)", (() => {
            const disabledCount = Object.values((p.hookDDisabledApps || {}) as Record<string, boolean>).filter(Boolean).length;
            return disabledCount > 0 ? `${disabledCount} app${disabledCount === 1 ? "" : "s"} disabled` : "enabled for all apps";
        })(), () => go(() => openHookDLocationSettingsModal(refresh))),
        _settingsRowButton("\u270F\uFE0F", `Edit mode: ${p.socialEditMode === true ? "on" : "off"}`, NAIPHONE_LITE ? "edit OurSpace profiles" : "edit any Scrollr, Bloomr or Lustron post or profile, and OurSpace profiles", async () => {
            const q = await getPrefs();
            await savePrefs({ ...q, socialEditMode: !((q as any).socialEditMode === true) } as any);
            await go(() => openSettingsApps(refresh));
        })
    ] }, () => openSettingsApps(refresh));
}

function resolveHookProviderAppLabel(providerId: string, scriptId?: string): string {
    const pid = String(providerId || "").trim();
    const sid = String(scriptId || "").trim();
    const pidLower = pid.toLowerCase();
    if (pid === NARRATIVE_SYNC_PROVIDER_ID) return "\u{1F4D6} Story (narrative sync)";

    let match = _externalApps.get(pid);
    if (!match) {
        for (const m of _externalApps.values()) {
            if (
                m.appId.toLowerCase() === pidLower ||
                (sid && m.ownerScriptId === sid) ||
                m.ownerScriptId === pid
            ) {
                match = m;
                break;
            }
        }
    }
    if (match) {
        return `${match.emoji ? `${match.emoji} ` : ""}${match.label}`;
    }
    return pid || sid || "Unknown app";
}

