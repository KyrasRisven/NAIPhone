// ============================================================================
// Core: initialization
// ============================================================================

const enableDebug = false;

(async () => {
    try { await healContactsStorageIfNeeded(); } catch (e) { api.v1.error("[Storage] Boot heal check failed:", e); }
    const _migrationAllowed = await runStorageDataMigrationIfNeeded();
    if (!_migrationAllowed) return;
    await pruneTokenCounter();
    startTokenCounterMaintenanceLoop();
    try { await purgeImageRequestBase64FromStorageOnce(); } catch {}
    try {
        let _prefsAtBoot = await getPrefs();
        await ensureLlmInstructions();
        if (_prefsAtBoot.modelName === "Llama 3 Erato") {
            _prefsAtBoot = {
                ..._prefsAtBoot,
                modelName: "GLM 4.6"
            };
            await savePrefs(_prefsAtBoot);
        }
        if (_prefsAtBoot.modelTemperatureOverride === undefined && (_prefsAtBoot as any).modelOverride === true) {
            _prefsAtBoot = { ..._prefsAtBoot, modelTemperatureOverride: true };
            await savePrefs(_prefsAtBoot);
        }
        allowContactMessageEdit = _prefsAtBoot.enableEdit === true;
        const _knownWeatherValues = new Set<string>([
            "sunny", "fair", "cloudy", "overcast", "rain", "rain_cloudy",
            "showers", "showers_cloudy", "thunderstorm", "lightning", "snow"
        ]);
        const _normalizedBootWeather = normalizeStoredWeatherType(_prefsAtBoot.currentWeather);
        if (!_knownWeatherValues.has(_normalizedBootWeather)) {
            _prefsAtBoot = { ..._prefsAtBoot, currentWeather: "cloudy" };
            await savePrefs(_prefsAtBoot);
        }

        const _lastVersionAtBoot = (_prefsAtBoot.lastVersion || "").trim();
        const _isVersionUpgrade = compareScriptVersions(SCRIPT_VERSION, _lastVersionAtBoot) > 0;
        const showUpdateNoteBanner = _isVersionUpgrade && !!updateNote.trim();
        const _cacheAtBoot = await getAppCache();
        _cacheAtBoot.show_update_note_banner = showUpdateNoteBanner;
        await saveAppCache(_cacheAtBoot);
        if (_isVersionUpgrade) {
            await savePrefs({ ..._prefsAtBoot, lastVersion: SCRIPT_VERSION });
        }
    } catch {}
    const _permReasons: Record<string, string> = {
        fileInput: "Required to upload image files.",
        fileDownload: "Required to download generated files.",
        storyEdit: "Required to insert generated content into the story.",
        documentEdit: "Required to edit the current document.",
        editorDecorations: "Required to pin Camera photos into the story."
    };
    for (const _perm of ["fileInput", "fileDownload", "storyEdit", "documentEdit", "editorDecorations"]) {
        try {
            const _has = await api.v1.permissions.has(_perm as any);
            if (!_has) await api.v1.permissions.request(_perm as any, _permReasons[_perm]);
        } catch (e) {}
    }
    initPhoneHelpers();
    api.v1.hooks.register('onBeforeContextBuild', onBeforeContextBuildHook);
    // The off-screen half: these three are what let the phone move while it is
    // closed. V8 registers only the first.
    api.v1.hooks.register('onGenerationRequested', onGenerationRequestedBackgroundHook);
    api.v1.hooks.register('onResponse', onResponseBackgroundHook);
    api.v1.hooks.register('onGenerationEnd', onGenerationEndBackgroundHook);
    // 9.1.6: undo, redo and retry move the phone clock with the story.
    api.v1.hooks.register('onHistoryNavigated' as any, onHistoryNavigatedHook);
    // 9.1.11: timed Save to Lorebook (storage/lorebook-data.ts).
    startNpdAutoSaveTimer();
    // ⚠️ Toolbar callback changed: now opens the Home screen (renderPhoneHome)
    // instead of jumping directly to the contact list, matching the v4.4.1 navigation model.
    await api.v1.ui.register([{ type: "toolbarButton", id: "chat-sim-open-btn", text: "Phone", iconId: "smartphone", callback: () => renderPhoneHome() }]);
    // Decoration widgets and markers do not survive a reload, so both are rebuilt
    // from story storage. Failures are non-fatal — the photos are still cached
    // and the pin is still recorded.
    rebuildCameraWidgets().catch(e => api.v1.error("[Camera] rebuild failed", e));
    rebuildCameraPin().catch(e => api.v1.error("[Camera] pin rebuild failed", e));

    await broadcastNaiphoneHostReady();
    api.v1.log(`NAIPhone v${SCRIPT_VERSION} (external app host v${NAIPHONE_EXT_API_VERSION}) booted successfully.`);
    // 9.1.11: warm up state and lorebook snapshot in the background so the first Phone tap opens fast.
    api.v1.timers.setTimeout(() => {
        void (async () => {
            try {
                if (await npdMemIsOn()) await npdMemSnap();
                await Promise.all([getChatState(), getPrefs(), getAppCache(), getUnreadSeen()]);
            } catch {}
            // 9.1.12: a voice call can be open from before the reload.
            try { await rememberChannels(); await settleOpenCalls(); } catch (e) { api.v1.error("[Calls] load", e); }
        })();
    }, 200);
})();


