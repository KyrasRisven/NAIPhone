// ============================================================================
// UI: status bar
// ============================================================================

// Builds the thin status strip shown at the top of every phone screen.
// Mirrors the existing per-screen strips (contactListTopStrip / topStrip in
// getConversationView) but is extracted into a single reusable builder so all
// screens stay visually consistent and future screens can opt-in trivially.
//
// Configuration via PhoneStatusBarConfig:
//   showClock    — left-aligned time label that opens Clock Settings on click.
//   clockCallback — override the default clock-modal refresh callback.
//   extraLeft    — additional UIPart[] inserted between the clock and the
//                  auto-spacer (rare; used by chat strip for image/CoT toggles).
//   extraRight   — UIPart[] inserted before the fixed settings/bars/battery
//                  icons on the right (e.g., voice toggle in chat view).
//   showSettings — whether to render the ⚙️ settings icon (default true).
//   showBars     — whether to render the 📶 bars icon   (default true).
//   showBattery  — whether to render the 🔋 icon        (default true).
//   onRefresh    — callback used for settings modal and clock modal refresh.
//
// The strip is always 20 px tall with transparent background, consistent with
// the existing inline strips in v5.3.32.
type PhoneStatusBarConfig = {
    showClock?:     boolean;
    clockCallback?: () => void;
    afterClock?:    UIPart[];  // items placed right of clock (left group), before the flex spacer
    extraLeft?:     UIPart[];
    extraRight?:    UIPart[];
    showHome?:      boolean;  // show Home icon as leftmost of the right icon group (default: false for Home screen, true for all other screens)
    homeCallback?:  () => void; // override for Home navigation; defaults to renderPhoneHome()
    showSettings?:  boolean;
    showBars?:      boolean;
    showBattery?:   boolean;
    state?:         ChatStorage; // 9.1.11: optional preloaded state to avoid redundant getChatState() calls
    onRefresh:      () => void;
};

async function getTempestShortcutIconId(): Promise<IconId> {
    const prefs = await getPrefs();
    if (prefs.enableWeather !== true) return "cloud-off";
    const weather = normalizeStoredWeatherType(prefs.currentWeather);
    if (weather === "snow") return "cloud-snow";
    if (weather === "rain" || weather === "rain_cloudy") return "cloud-rain";
    if (weather === "showers" || weather === "showers_cloudy") return "cloud-drizzle";
    if (weather === "thunderstorm" || weather === "lightning") return "cloud-lightning";
    return "cloud";
}

async function buildLastConversationShortcutButton(preloadedState?: ChatStorage, preloadedCache?: AppCache): Promise<UIPart | null> {
    const cache = preloadedCache || await getAppCache();
    const lastConversationId = (cache.lastConversation || "").trim();
    if (!lastConversationId) return null;
    const state = preloadedState || await getChatState();
    const targetContact = state.contacts.find(c => c.lorebookId === lastConversationId);
    if (!targetContact) return null;
    if (!targetContact.isGroup && targetContact.inContacts === false) return null;
    return api.v1.ui.part.button({
        iconId: "message-circle",
        text: "",
        style: {
            width: "16px",
            minWidth: "16px",
            height: "16px",
            padding: "0",
            margin: "0",
            border: "none",
            background: "transparent",
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
        },
        callback: async () => {
            const nextCache = await getAppCache();
            if (!nextCache.chat_sim_force_scroll_bottom) nextCache.chat_sim_force_scroll_bottom = {};
            nextCache.chat_sim_force_scroll_bottom[lastConversationId] = true;
            await saveAppCache(nextCache);
            await renderChatWindow(lastConversationId, false);
        }
    });
}

async function buildPhoneStatusBar(cfg: PhoneStatusBarConfig): Promise<UIPart[]> {
    const [state, _autoNotice, outputBudget] = await Promise.all([
        cfg.state ? Promise.resolve(cfg.state) : getChatState(),
        takeNewMessageNoticeForRender(),
        getOutputTokenBudgetSnapshot()
    ]);
    // 9.1.12: "⏸" while an app holds time.
    const timeLabel  = (_timeHold ? "⏸" : "") + (state.virtualClock.enabled ? formatClockTime(state.virtualClock) : "⏰");
    const _afterClockParts: UIPart[] = [
        ...(cfg.afterClock || []),
        ...(_autoNotice ? [buildNewMessageNoticeButton(_autoNotice.contactId, _autoNotice.label)] : [])
    ];
    const outputLabel = `${outputBudget.percent}%`;
    const outputColor = outputBudget.percent < 10
        ? "#ef4444"
        : outputBudget.percent < 20
            ? "#f97316"
            : outputBudget.percent < 30
                ? "#facc15"
                : "inherit";
    const showClock    = cfg.showClock    !== false;
    const showHome     = cfg.showHome     === true;  // opt-in; Home screen passes false
    const showSettings = cfg.showSettings !== false;
    const showBars     = cfg.showBars     !== false;
    const showBattery  = cfg.showBattery  !== false;

    // Base styles — identical to the existing _stripBtnBase / _stripIconBtn pattern.
    // border-radius omitted per design spec (status bar icons have no rounded corners).
    const _sbPrefs = await getPrefs();
    const _isTouch = _sbPrefs.uiDensity === "touch";
    const _btnSize = _isTouch ? 40 : 30;
    const _base    = { padding: "0 4px", border: "none", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: "0", marginTop: "0", marginBottom: "0", minHeight: `${_btnSize}px` };
    const _iconBtn = { ..._base, width: `${_btnSize}px`, minWidth: `${_btnSize}px`, height: `${_btnSize}px`, padding: "0", margin: "0" };

    const _clamp01 = (n: number): number => Math.max(0, Math.min(1, n));
    const _batteryDataUri = (percentRaw: number): string => {
        const percent = Math.max(0, Math.min(100, Math.floor(percentRaw)));
        const hue = 120 * _clamp01(percent / 100); // red(0) -> yellow(60) -> green(120)
        const fill = `hsl(${hue}, 90%, 45%)`;
        const fillHi = `hsl(${hue}, 95%, 62%)`;
        const fillHeight = Math.max(2, Math.min(12, 12 - Math.floor((100 - percent) / 10)));
        const fillTop = 14 - fillHeight; // rows 3-14 are y=2..13

        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="16" viewBox="0 0 8 16" shape-rendering="crispEdges">`
            + `<defs>`
            + `<linearGradient id="b1" x1="0" y1="0" x2="8" y2="0" gradientUnits="userSpaceOnUse">`
            + `<stop offset="0" stop-color="#666"/><stop offset="0.5" stop-color="#b8b8b8"/><stop offset="1" stop-color="#666"/>`
            + `</linearGradient>`
            + `<linearGradient id="b2" x1="0" y1="0" x2="8" y2="0" gradientUnits="userSpaceOnUse">`
            + `<stop offset="0" stop-color="#5e5e5e"/><stop offset="0.5" stop-color="#bdbdbd"/><stop offset="1" stop-color="#5e5e5e"/>`
            + `</linearGradient>`
            + `<linearGradient id="bfillbg" x1="0" y1="0" x2="8" y2="0" gradientUnits="userSpaceOnUse">`
            + `<stop offset="0" stop-color="#d0d0d0"/><stop offset="0.5" stop-color="#7a7a7a"/><stop offset="1" stop-color="#d0d0d0"/>`
            + `</linearGradient>`
            + `</defs>`
            + `<rect x="3" y="0" width="2" height="1" fill="#8f8f8f"/>`
            + `<rect x="0" y="1" width="8" height="1" fill="url(#b1)"/>`
            + `<rect x="0" y="2" width="8" height="12" fill="url(#bfillbg)" opacity="0.25"/>`
            + `<rect x="0" y="${fillTop}" width="8" height="${fillHeight}" fill="${fill}"/>`
            + `<rect x="1" y="${fillTop}" width="1" height="${fillHeight}" fill="${fillHi}"/>`
            + `<rect x="0" y="14" width="8" height="1" fill="url(#b2)"/>`
            + `</svg>`;

        return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    };

    const statusBarItems: UIPart[] = [];

    // ── Left: clock ──────────────────────────────────────────────────────────
    if (showClock) {
        const clockCb = cfg.clockCallback ?? (() => openClockModal(cfg.onRefresh));
        const hasAfterClock = _afterClockParts.length > 0;
        statusBarItems.push(api.v1.ui.part.button({
            text: timeLabel,
            // When afterClock items follow, we use an explicit spacer instead of marginRight:auto
            style: { ..._base, fontWeight: "bold", fontSize: "14px" },
            callback: clockCb
        }));
        for (const part of _afterClockParts) statusBarItems.push(part);
    }

    // ── Left extras (e.g., the chat's own icons) ─────────────────────────────
    if (cfg.extraLeft && cfg.extraLeft.length > 0) {
        for (const part of cfg.extraLeft) statusBarItems.push(part);
    }

    // 8.74.0: one spacer between the left group and the right group. The
    // clock's marginRight:auto used to push the chat's own icons to the right.
    statusBarItems.push(api.v1.ui.part.text({ text: "", style: { flexGrow: "1", minWidth: "2px", margin: "0" } }));

    // ── Right extras (e.g., voice toggle) ────────────────────────────────────
    if (cfg.extraRight && cfg.extraRight.length > 0) {
        for (const part of cfg.extraRight) statusBarItems.push(part);
    }

    // ── Right fixed: outfit (opt-in) / home / settings / bars / battery ──────
    // 9.1.5: 👕 opens the current outfits (Settings › Apps › Clothing providers).
    if ((await getPrefs()).headerOutfitButton === true) {
        statusBarItems.push(api.v1.ui.part.button({
            text: "\u{1F455}",
            style: { ..._base, fontSize: "12px", width: "18px", minWidth: "18px", height: "20px" },
            callback: () => { void openCurrentOutfitModal(cfg.onRefresh); }
        }));
    }
    // showHome is true for every screen except the Home screen itself.
    if (showHome) {
        const homeCb = cfg.homeCallback ?? (() => renderPhoneHome());
        statusBarItems.push(api.v1.ui.part.button({
            iconId: "home", text: "",
            style: { ..._iconBtn },
            callback: homeCb
        }));
    }
    if (showSettings) {
        statusBarItems.push(api.v1.ui.part.button({
            iconId: "settings", text: "",
            style: { ..._iconBtn },
            callback: () => openSettingsHome(cfg.onRefresh)
        }));
    }
    if (showBars) {
        statusBarItems.push(api.v1.ui.part.button({
            iconId: "bar-chart", text: "",
            style: { ..._iconBtn, margin: "0 -3px" },
            callback: async () => { await openModelSettingsModal(cfg.onRefresh); }
        }));
    }
    statusBarItems.push(api.v1.ui.part.button({
        text: outputLabel,
        style: { ..._base, fontWeight: "bold", fontSize: "12px", color: outputColor, marginRight: "-2px" },
        callback: async () => { await openOutputTokenInfoModal(); }
    }));
    if (showBattery) {
        statusBarItems.push(api.v1.ui.part.image({
            src: _batteryDataUri(outputBudget.percent),
            id: "nai-info-buffer",
            style: { width: "8px", minWidth: "8px", height: "16px", margin: "0", objectFit: "contain", flexShrink: "0" }
        }));
    }

    // Black status bar strip: 0 padding, no border, no border-radius, no container needed.
    // Returns a single row directly — no box wrapper required since the row has no image children.
    return [
        api.v1.ui.part.row({
            style: {
                alignItems: "center", width: "100%", height: _isTouch ? "44px" : "34px",
                background: "#000", gap: _isTouch ? "4px" : "2px", overflow: "hidden",
                padding: _isTouch ? "2px 6px" : "2px 4px", margin: "0", flexShrink: "0",
                boxSizing: "border-box"
            },
            content: statusBarItems
        })
    ];
}


