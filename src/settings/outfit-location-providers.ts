// ── Settings: outfit & location providers ───────────────────────────────────
function buildHookOverrideStatusBanner(
    activeCountsByProvider: Map<string, number>,
    registeredProviders: Array<{ providerId: string; scriptId: string }>
): UIPart {
    const scriptIdByProvider = new Map<string, string>();
    for (const rec of registeredProviders) {
        scriptIdByProvider.set(rec.providerId, rec.scriptId);
    }

    const hasActive = activeCountsByProvider.size > 0;
    let statusText = "Currently running overrides: None";

    if (hasActive) {
        const parts: string[] = [];
        for (const [pid, count] of activeCountsByProvider.entries()) {
            const label = resolveHookProviderAppLabel(pid, scriptIdByProvider.get(pid));
            parts.push(`${label} (${count} active)`);
        }
        statusText = `Currently running overrides: ${parts.join(", ")}`;
    } else if (registeredProviders.length > 0) {
        const regLabels = registeredProviders.map(rec =>
            resolveHookProviderAppLabel(rec.providerId, rec.scriptId)
        );
        statusText = `Currently running overrides: None (registered: ${regLabels.join(", ")})`;
    }

    return api.v1.ui.part.box({
        style: {
            width: "100%",
            padding: "6px 8px",
            margin: "0 0 8px",
            borderRadius: "6px",
            background: hasActive ? "rgba(48, 209, 88, 0.12)" : "rgba(255, 255, 255, 0.05)",
            border: hasActive ? "1px solid rgba(48, 209, 88, 0.4)" : "1px solid rgba(255, 255, 255, 0.12)",
            boxSizing: "border-box"
        },
        content: [
            api.v1.ui.part.text({
                text: statusText,
                style: {
                    fontSize: "0.8em",
                    fontWeight: hasActive ? "600" : "400",
                    margin: "0",
                    lineHeight: "1.35",
                    color: hasActive ? "#86efac" : "rgba(255, 255, 255, 0.78)"
                }
            })
        ]
    });
}

// 9.1.5: the header 👕 button. What each person in front of you is wearing,
// as the app you are in sees it (Hook A per-app switches, intimate rules),
// which outfit app it comes from, and what NAIPhone itself changed: its
// narrative_sync layer from the story, roleplay and texting chats.
function _currentOutfitApp(): { appId: string; label: string; allowIntimate: boolean } {
    const scr = String(_currentScreen || "");
    if (scr.startsWith("ext:")) {
        const id = scr.slice(4);
        return { appId: id, label: resolveHookProviderAppLabel(id), allowIntimate: false };
    }
    const named: Record<string, [string, string]> = {
        lustron: ["lustron", "Lustron"], scrollr: ["scrollr", "Scrollr"], bloomr: ["bloomr", "Bloomr"], bloomr_browse: ["bloomr", "Bloomr"],
        camera: ["camera", "Camera"], contacts: ["messenger", "Messenger"],
        home: ["core", "Home screen"], gallery: ["core", "Gallery"], clickr: ["core", "Clickr"], weather: ["core", "Weather"]
    };
    const hit = named[scr];
    if (hit) return { appId: hit[0], label: hit[1], allowIntimate: hit[0] === "lustron" || hit[0] === "messenger" };
    // Any other screen id is an open chat.
    return { appId: "messenger", label: "Messenger", allowIntimate: true };
}

function _agoText(ts: number): string {
    const min = Math.max(0, Math.round((Date.now() - (ts || 0)) / 60000));
    if (!ts) return "";
    if (min < 1) return "just now";
    if (min < 60) return `${min} min ago`;
    const h = Math.round(min / 60);
    return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

async function openCurrentOutfitModal(refresh: () => void, showAll = false): Promise<void> {
    const app = _currentOutfitApp();
    const state = await getChatState();
    const contacts = await _cameraContacts();
    await _hydrateOutfitSnapshotCache();
    const here = state.contacts.find(c => c.lorebookId === _currentScreen) || null;
    let ids: string[] = [];
    if (!showAll && here) ids = here.isGroup ? (here.memberIds || []).slice() : [here.lorebookId];
    if (!ids.length) ids = contacts.filter(c => _outfitSnapshotCache.has(c.lorebookId)).map(c => c.lorebookId);
    ids = ids.filter(id => id !== state.currentPersonaId).slice(0, 12);

    const small = { fontSize: "0.78em", margin: "0", lineHeight: "1.4" } as any;
    const dim = { ...small, opacity: "0.65" };
    const today = await phoneDayKey();
    const hookOff = await isHookAOutfitDisabledForApp(app.appId);
    const castOn = await getCastEverywhere();
    const cast = castOn ? await getCameraCast() : {};
    const daily = await getDailyOutfits();
    let handle: any = null;
    const reopen = async (all = showAll) => {
        try { await handle?.close(); } catch { }
        await openCurrentOutfitModal(refresh, all);
    };

    const rows: UIPart[] = [
        api.v1.ui.part.text({ text: `As seen by ${app.label}${hookOff ? " (outfit apps are switched off for this app in Clothing providers)" : ""}`, style: { ...dim, marginBottom: "6px" } })
    ];
    if (!ids.length) {
        rows.push(api.v1.ui.part.text({ text: "No one here has an outfit from an outfit app or from NAIPhone yet. They wear their usual or daily clothes.", style: small }));
    }
    for (const id of ids) {
        const c = state.contacts.find(x => x.lorebookId === id);
        const name = String(c?.displayName || id);
        const stack = await getOutfitStack(id, { appId: app.appId, allowIntimate: app.allowIntimate, allowLiveQuery: false });
        const eff = stack.effective;
        const castOutfit = String((cast[name.toLowerCase()] || {} as CameraCastEntry).outfit || "").trim();
        const rec = daily[id];
        const dailyNow = rec && rec.day === today ? rec.tags : "";
        let nowText = "";
        let fromText = "";
        if (castOutfit) {
            nowText = castOutfit;
            fromText = "Camera Cast outfit (photos use it before anything else)";
        } else if (eff.source === "provider" && eff.v5Tags) {
            nowText = eff.v5Tags;
            const labels = (eff.appliedProviders || [eff.providerId || ""]).filter(Boolean).map(pid => resolveHookProviderAppLabel(pid));
            fromText = `${labels.join(" over ")} (${eff.mode === "patch" ? "added on top of their usual clothes" : "whole outfit"})`;
        } else if (eff.source === "provider" && eff.suppressTags) {
            // Only pieces taken off: their daily/usual clothes minus those pieces (what photos use).
            const left = dailyNow ? removeSuppressedOutfitTags(dailyNow, eff.suppressTags) : "";
            nowText = left ? left : `their usual clothes, without ${eff.suppressTags}`;
            fromText = dailyNow ? "today's daily outfit, with pieces taken off" : "lorebook clothes, with pieces taken off";
        } else {
            nowText = dailyNow || "their usual clothes from the lorebook";
            fromText = dailyNow ? "today's daily outfit" : "no outfit app or change";
        }
        const block: UIPart[] = [
            api.v1.ui.part.text({ text: name, style: { fontWeight: "600", fontSize: "0.9em", margin: "0" } }),
            api.v1.ui.part.text({ text: `Wearing: ${nowText}`, style: small }),
            api.v1.ui.part.text({ text: `From: ${fromText}`, style: dim })
        ];
        if (eff.suppressTags) block.push(api.v1.ui.part.text({ text: `Kept out of photos: ${eff.suppressTags}`, style: dim }));
        if (eff.tier === "intimate" && eff.source === "provider") block.push(api.v1.ui.part.text({ text: "Intimate outfit: only shown where adult content is allowed.", style: dim }));

        const mine = stack.layers.find(l => l.providerId === NARRATIVE_SYNC_PROVIDER_ID) || null;
        if (mine) {
            const stale = !!mine.dayKey && mine.dayKey !== today;
            const inEffect = !stale && !hookOff && (eff.appliedProviders || []).indexOf(NARRATIVE_SYNC_PROVIDER_ID) !== -1;
            block.push(api.v1.ui.part.box({
                style: { margin: "4px 0 0", padding: "4px 6px", borderRadius: "4px", background: "rgba(96, 165, 250, 0.12)", border: "1px solid rgba(96, 165, 250, 0.35)" },
                content: [
                    api.v1.ui.part.text({ text: `\u{1F4D6} Changed by NAIPhone${mine.note ? `: ${mine.note}` : ""}`, style: { ...small, fontWeight: "600" } }),
                    api.v1.ui.part.text({ text: `${mine.mode === "patch" ? "Adds" : "Sets"}: ${mine.v5Tags || mine.proseSummary}${mine.suppressTags ? ` \u00b7 without: ${mine.suppressTags}` : ""}`, style: small }),
                    api.v1.ui.part.text({
                        text: [
                            _agoText(mine.updatedAt),
                            stale ? "expired at 4 am (from a texting chat)" : mine.dayKey ? "lasts until 4 am (from a texting chat)" : "lasts until changed, cleared, or they move somewhere else",
                            !stale && !inEffect ? (_narrativeOverridesProvider ? "not used here" : "not used: the wardrobe app has the final say") : ""
                        ].filter(Boolean).join(" \u00b7 "),
                        style: dim
                    }),
                    api.v1.ui.part.button({
                        text: "Undo NAIPhone's change",
                        style: { padding: "3px 6px", fontSize: "0.75em", margin: "4px 0 0" },
                        callback: async () => {
                            await clearNarrativeOutfit(id);
                            await reopen();
                        }
                    })
                ]
            }));
        }
        const others = stack.layers.filter(l => l.providerId !== NARRATIVE_SYNC_PROVIDER_ID);
        for (const l of others) {
            block.push(api.v1.ui.part.text({
                text: `${resolveHookProviderAppLabel(l.providerId)}: ${l.v5Tags || l.proseSummary} (${l.mode}, ${_agoText(l.updatedAt)})`,
                style: dim
            }));
        }
        rows.push(api.v1.ui.part.column({
            style: { gap: "1px", padding: "6px 0", borderBottom: "1px solid rgba(255, 255, 255, 0.08)" },
            content: block
        }));
    }
    rows.push(api.v1.ui.part.row({
        style: { gap: "6px", margin: "8px 0 0", width: "100%" },
        content: [
            ...(here ? [api.v1.ui.part.button({   // 9.1.11: without an open chat the list is always everyone
                text: showAll ? "Only this chat" : "Everyone with an outfit",
                style: { flex: "1", padding: "6px", fontSize: "0.8em" },
                callback: async () => { await reopen(!showAll); }
            })] : []),
            api.v1.ui.part.button({
                text: "Clothing providers",
                style: { flex: "1", padding: "6px", fontSize: "0.8em" },
                callback: async () => {
                    try { await handle?.close(); } catch { }
                    await openHookAOutfitSettingsModal(refresh);
                }
            })
        ]
    }));
    handle = await navModalOpen(
        { title: "\u{1F455} Current outfits", size: "small", content: rows },
        () => openCurrentOutfitModal(refresh, showAll)
    );
}

async function openHookAOutfitSettingsModal(refresh: () => void): Promise<void> {
    let handle: any = null;
    const reopen = async () => {
        try { await handle?.close(); } catch {}
        await openHookAOutfitSettingsModal(refresh);
    };

    await _hydrateOutfitSnapshotCache();
    const activeOutfitProviders = new Map<string, number>();
    for (const charMap of _outfitSnapshotCache.values()) {
        if (!charMap) continue;
        for (const snap of charMap.values()) {
            if (snap.mode === "default" || (!snap.v5Tags && !snap.proseSummary)) continue;
            activeOutfitProviders.set(snap.providerId, (activeOutfitProviders.get(snap.providerId) || 0) + 1);
        }
    }
    const registeredOutfitProviders = Array.from(outfitProviders.values())
        .sort((a, b) => b.priority - a.priority);

    const p = await getPrefs();
    const disabledMap: Record<string, boolean> = { ...(p.hookADisabledApps || {}) };
    const extApps = Array.from(_externalApps.values()).map(m => ({
        id: m.appId,
        label: `${m.emoji || "\u{1F9E9}"} ${m.label} (ext)`
    }));
    const allTargets = [
        ...HOOK_D_BUILTIN_APPS,
        ...extApps,
        { id: "external", label: "Other external apps" }
    ];
    const rows: UIPart[] = [
        buildHookOverrideStatusBanner(activeOutfitProviders, registeredOutfitProviders),
        api.v1.ui.part.text({
            text: "Choose which apps can use clothing overrides from an external wardrobe/outfit app (Hook A). Turning an app off makes it ignore external outfit snapshots even while an outfit app is active.",
            style: { fontSize: "0.78em", opacity: "0.75", margin: "0 0 8px", lineHeight: "1.4" }
        }),
        ...allTargets.map(item => api.v1.ui.part.checkboxInput({
            label: item.label,
            initialValue: disabledMap[item.id] !== true,
            style: { background: "transparent", border: "none", margin: "2px 0" },
            onChange: async (val) => {
                await setHookAOutfitDisabledForApp(item.id, !val);
            }
        })),
        // 9.1.5: story / phone RP clothing changes (the narrative_sync layer).
        api.v1.ui.part.checkboxInput({
            label: "\u{1F4D6} Follow clothing changes in the story and RP chats",
            initialValue: p.autoNarrativeOutfitSync !== false,
            style: { background: "transparent", border: "none", margin: "8px 0 2px" },
            onChange: async (val) => {
                const fresh = await getPrefs();
                await savePrefs({ ...fresh, autoNarrativeOutfitSync: !!val });
            }
        }),
        api.v1.ui.part.checkboxInput({
            label: "\u{1F4AC} Also follow clothing mentioned in texting chats",
            initialValue: p.narrativeOutfitTexting !== false,
            style: { background: "transparent", border: "none", margin: "2px 0" },
            onChange: async (val) => {
                const fresh = await getPrefs();
                await savePrefs({ ...fresh, narrativeOutfitTexting: !!val });
            }
        }),
        api.v1.ui.part.text({
            text: "Costs one small generation only when new text mentions clothes coming off or going on. Clothes from texting chats last until 4 am on the phone's clock (the daily outfit changes then too); story outfits reset when a character changes location.",
            style: { fontSize: "0.74em", opacity: "0.65", margin: "0 0 4px", lineHeight: "1.35" }
        }),
        api.v1.ui.part.checkboxInput({
            label: "\u{1F4D6} Story changes can override the wardrobe app",
            initialValue: p.narrativeOverridesProvider === true,
            style: { background: "transparent", border: "none", margin: "2px 0" },
            onChange: async (val) => {
                const fresh = await getPrefs();
                await savePrefs({ ...fresh, narrativeOverridesProvider: !!val });
                await _refreshNarrativeOverridesProvider();
            }
        }),
        api.v1.ui.part.text({
            text: "Off: the wardrobe app (e.g. Dressr) decides what its characters wear; story and chat changes are sent to it as removals. On: what the story says wins until you change the outfit in the wardrobe app.",
            style: { fontSize: "0.74em", opacity: "0.65", margin: "0 0 4px", lineHeight: "1.35" }
        }),
        api.v1.ui.part.checkboxInput({
            label: "\u{1F455} Outfit button in the phone's top bar",
            initialValue: p.headerOutfitButton === true,
            style: { background: "transparent", border: "none", margin: "2px 0" },
            onChange: async (val) => {
                const fresh = await getPrefs();
                await savePrefs({ ...fresh, headerOutfitButton: !!val });
                refresh();
            }
        }),
        api.v1.ui.part.button({
            text: "Clear narrative outfit overrides",
            style: { width: "100%", padding: "6px", fontSize: "0.82em", margin: "4px 0 0" },
            callback: async () => {
                const cleared = await clearNarrativeOutfit("__all__");
                api.v1.ui.toast(cleared.length ? `Cleared story outfits for ${cleared.length} character${cleared.length === 1 ? "" : "s"}` : "No story outfits to clear", { type: "info" });
                await reopen();
            }
        }),
        api.v1.ui.part.row({
            style: { gap: "6px", margin: "10px 0 0", width: "100%" },
            content: [
                api.v1.ui.part.button({
                    text: "Enable all",
                    style: { flex: "1", padding: "6px", fontSize: "0.82em" },
                    callback: async () => {
                        const fresh = await getPrefs();
                        await savePrefs({ ...fresh, hookADisabledApps: {} });
                        await reopen();
                    }
                }),
                api.v1.ui.part.button({
                    text: "Disable all",
                    style: { flex: "1", padding: "6px", fontSize: "0.82em" },
                    callback: async () => {
                        const fresh = await getPrefs();
                        const allOff: Record<string, boolean> = {};
                        for (const t of allTargets) allOff[t.id] = true;
                        await savePrefs({ ...fresh, hookADisabledApps: allOff });
                        await reopen();
                    }
                })
            ]
        })
    ];
    handle = await navModalOpen(
        { title: "\u{1F457} Clothing providers (Hook A)", size: "small", content: rows },
        () => openHookAOutfitSettingsModal(refresh)
    );
}

async function openHookDLocationSettingsModal(refresh: () => void): Promise<void> {
    let handle: any = null;
    const reopen = async () => {
        try { await handle?.close(); } catch {}
        await openHookDLocationSettingsModal(refresh);
    };

    await _hydrateLocationSnapshotCache();
    const activeLocationProviders = new Map<string, number>();
    for (const snap of _locationSnapshotCache.values()) {
        const hasContent = !!(
            snap.v5Tags ||
            snap.proseSummary ||
            snap.locationName ||
            snap.areaName ||
            snap.lightingTags ||
            snap.indoorOutdoor
        );
        if (snap.mode === "default" || !hasContent) continue;
        activeLocationProviders.set(snap.providerId, (activeLocationProviders.get(snap.providerId) || 0) + 1);
    }
    const registeredLocationProviders = Array.from(locationProviders.values())
        .sort((a, b) => b.priority - a.priority);

    const p = await getPrefs();
    const disabledMap: Record<string, boolean> = { ...(p.hookDDisabledApps || {}) };
    const extApps = Array.from(_externalApps.values()).map(m => ({
        id: m.appId,
        label: `${m.emoji || "\u{1F9E9}"} ${m.label} (ext)`
    }));
    const allTargets = [
        ...HOOK_D_BUILTIN_APPS,
        ...extApps,
        { id: "external", label: "Other external apps" }
    ];
    const rows: UIPart[] = [
        buildHookOverrideStatusBanner(activeLocationProviders, registeredLocationProviders),
        api.v1.ui.part.text({
            text: "Choose which apps can use location overrides from an external locations app (Hook D). Turning an app off makes it ignore external location snapshots even while a locations app is active.",
            style: { fontSize: "0.78em", opacity: "0.75", margin: "0 0 8px", lineHeight: "1.4" }
        }),
        ...allTargets.map(item => api.v1.ui.part.checkboxInput({
            label: item.label,
            initialValue: disabledMap[item.id] !== true,
            style: { background: "transparent", border: "none", margin: "2px 0" },
            onChange: async (val) => {
                await setHookDLocationDisabledForApp(item.id, !val);
                // 9.1.9: the Location Chat button follows the Messenger switch.
                if (item.id === "messenger" && _currentScreen === "contacts") await renderChatWindow(null, false);
            }
        })),
        // 9.1.6: the Location Chat button in Messenger. Its trash button hides it; this shows it again.
        api.v1.ui.part.checkboxInput({
            label: "\u{1F4CD} Show the Location Chat button in Messenger",
            initialValue: p.hideLocationChat !== true,
            style: { background: "transparent", border: "none", margin: "8px 0 2px" },
            onChange: async (val) => {
                const fresh = await getPrefs();
                await savePrefs({ ...fresh, hideLocationChat: !val });
                if (_currentScreen === "contacts") await renderChatWindow(null, false);
            }
        }),
        api.v1.ui.part.row({
            style: { gap: "6px", margin: "10px 0 0", width: "100%" },
            content: [
                api.v1.ui.part.button({
                    text: "Enable all",
                    style: { flex: "1", padding: "6px", fontSize: "0.82em" },
                    callback: async () => {
                        const fresh = await getPrefs();
                        await savePrefs({ ...fresh, hookDDisabledApps: {} });
                        await reopen();
                    }
                }),
                api.v1.ui.part.button({
                    text: "Disable all",
                    style: { flex: "1", padding: "6px", fontSize: "0.82em" },
                    callback: async () => {
                        const fresh = await getPrefs();
                        const allOff: Record<string, boolean> = {};
                        for (const t of allTargets) allOff[t.id] = true;
                        await savePrefs({ ...fresh, hookDDisabledApps: allOff });
                        await reopen();
                    }
                })
            ]
        })
    ];
    handle = await navModalOpen(
        { title: "\u{1F4CD} Location providers (Hook D)", size: "small", content: rows },
        () => openHookDLocationSettingsModal(refresh)
    );
}
async function openSettingsData(refresh: () => void): Promise<void> {
    let handle: any = null;
    const go = async (fn: () => Promise<void>) => { try { await handle?.close(); } catch {} await fn(); };
    const d = (icon: string, view: SettingsView, line: string) => _settingsRowButton(icon, SETTINGS_VIEW_TITLE[view].replace(/^Data \u00b7 /, ""), line, () => go(() => openSettingsSection(view, refresh)));
    handle = await navModalOpen({ title: "\u{1F4BE} Data", size: "small", content: [
        d("\u{1F4AC}", "data_contacts", "back up, restore or purge contacts and chats; clean up"),
        d("\u{1F3E0}", "data_home", "back up or restore the home screen"),
        d("\u{1F4F0}", "data_scrollr", "back up, restore or purge posts"),
        d("\u{1F497}", "data_bloomr", "back up, restore or purge profiles"),
        d("\u{1F525}", "data_lustron", "back up, restore or purge creators and posts")
    ] }, () => openSettingsData(refresh));
}

async function openModelSettingsModal(onRefresh?: () => void): Promise<void> {
    const MODEL_OPTIONS = ["GLM 4.6", "Xialong"];
    let prefs = await getPrefs();
    let modalHandle: any = null;

    const reopen = async () => {
        if (modalHandle) modalHandle.close();
        prefs = await getPrefs();
        modalHandle = await navModalOpen({ title: "Model Settings", size: "small", content: buildContent() }, () => openModelSettingsModal(onRefresh));
    };

    const buildContent = (): UIPart[] => {
        const displayModelName = prefs.modelName || "GLM 4.6";
        const labelText = `Using ${displayModelName} model (does NOT affect story model)`;
        const labelBorder = "#ffffff";
        const labelColor  = "#ffffff";

        const modelSelectorBtns = MODEL_OPTIONS.map(name => {
            const isActive = (prefs.modelName || "GLM 4.6") === name;
            const modelColor = getModelColor(prefs, name);
            return api.v1.ui.part.button({
                text: name,
                style: {
                    flex: "1",
                    padding: "4px 6px",
                    margin: "0",
                    fontSize: "0.8em",
                    textAlign: "center",
                    background: isActive ? `${modelColor}33` : "transparent",
                    border: isActive ? `1px solid ${modelColor}` : "1px solid rgba(255,255,255,0.15)",
                    color: isActive ? modelColor : "inherit",
                    fontWeight: isActive ? "bold" : "normal"
                },
                callback: async () => {
                    await savePrefs({ ...await getPrefs(), modelName: name });
                    await reopen();
                }
            });
        });

        const temp = typeof prefs.modelTemperature === "number" ? prefs.modelTemperature : 1.0;
        const clamp = (v: number) => Math.max(0.1, Math.min(2.5, Math.round(v * 100) / 100));
        const tempOverride = prefs.modelTemperatureOverride === true;
        const shiftTemp = async (delta: number) => {
            const latest = await getPrefs();
            const latestTemp = typeof latest.modelTemperature === "number" ? latest.modelTemperature : 1.0;
            await savePrefs({ ...latest, modelTemperature: clamp(latestTemp + delta), modelTemperatureOverride: true });
            await reopen();
        };
        const setTemp = async (value: number) => {
            const latest = await getPrefs();
            await savePrefs({ ...latest, modelTemperature: clamp(value), modelTemperatureOverride: true });
            await reopen();
        };

        return [
            // ── Status label ─────────────────────────────────────────────────
            api.v1.ui.part.box({
                style: {
                    border: `1px solid ${labelBorder}`,
                    borderRadius: "5px",
                    padding: "6px 10px",
                    marginBottom: "10px",
                    textAlign: "center"
                },
                content: [
                    api.v1.ui.part.text({ text: labelText, style: { color: labelColor, fontSize: "0.85em", margin: "0" } })
                ]
            }),
            // ── Model selector ────────────────────────────────────────────────
            api.v1.ui.part.row({
                style: { gap: "4px", margin: "0 0 10px" },
                content: modelSelectorBtns
            }),
            api.v1.ui.part.box({
                style: {
                    margin: "0",
                    padding: "4px",
                    border: tempOverride ? "1px solid rgba(255, 255, 255, 1)" : "1px solid rgba(255, 255, 255, 0.35)",
                    borderRadius: "6px",
                    boxSizing: "border-box"
                },
                content: [
                    api.v1.ui.part.checkboxInput({
                        label: "Ignore story temperature and use exclusive value below",
                        initialValue: tempOverride,
                        onChange: async (v) => {
                            await savePrefs({ ...await getPrefs(), modelTemperatureOverride: v });
                            await reopen();
                        }
                    }),
                    api.v1.ui.part.text({ text: "Randomness", style: { fontSize: "0.8em", opacity: 0.7, margin: "0 0 2px" } }),
                    api.v1.ui.part.row({
                        style: { alignItems: "flex-end", gap: "4px", height: "36px", margin: "0" },
                        content: [
                            api.v1.ui.part.button({
                                text: "-0.2",
                                style: { fontSize: "0.75em", padding: "0 2px", height: "26px", minWidth: "0", width: "auto", flexShrink: 0, color: "#fca5a5", margin: "0 0 8px 0", alignSelf: "flex-end", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => { await shiftTemp(-0.2); }
                            }),
                            api.v1.ui.part.button({
                                text: "-0.05",
                                style: { fontSize: "0.75em", padding: "0 2px", height: "26px", minWidth: "0", width: "auto", flexShrink: 0, color: "#fca5a5", margin: "0 0 8px 0", alignSelf: "flex-end", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => { await shiftTemp(-0.05); }
                            }),
                            api.v1.ui.part.button({
                                text: "-0.01",
                                style: { fontSize: "0.75em", padding: "0 2px", height: "26px", minWidth: "0", width: "auto", flexShrink: 0, color: "#fca5a5", margin: "0 0 8px 0", alignSelf: "flex-end", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => { await shiftTemp(-0.01); }
                            }),
                            api.v1.ui.part.column({
                                style: { flexGrow: "1", minWidth: "0", margin: "0" },
                                content: [
                                    api.v1.ui.part.sliderInput({
                                        label: "",
                                        initialValue: temp,
                                        min: 0.1, max: 2.5, step: 0.01,
                                        style: { marginTop: "0", marginBottom: "0" },
                                        onChange: async (v) => { await savePrefs({ ...await getPrefs(), modelTemperature: clamp(v), modelTemperatureOverride: true }); }
                                    })
                                ]
                            }),
                            api.v1.ui.part.button({
                                text: "+0.01",
                                style: { fontSize: "0.75em", padding: "0 2px", height: "26px", minWidth: "0", width: "auto", flexShrink: 0, color: "#86efac", margin: "0 0 8px 0", alignSelf: "flex-end", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => { await shiftTemp(+0.01); }
                            }),
                            api.v1.ui.part.button({
                                text: "+0.05",
                                style: { fontSize: "0.75em", padding: "0 2px", height: "26px", minWidth: "0", width: "auto", flexShrink: 0, color: "#86efac", margin: "0 0 8px 0", alignSelf: "flex-end", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => { await shiftTemp(+0.05); }
                            }),
                            api.v1.ui.part.button({
                                text: "+0.2",
                                style: { fontSize: "0.75em", padding: "0 2px", height: "26px", minWidth: "0", width: "auto", flexShrink: 0, color: "#86efac", margin: "0 0 8px 0", alignSelf: "flex-end", textAlign: "center", justifyContent: "center", display: "flex", alignItems: "center" },
                                callback: async () => { await shiftTemp(+0.2); }
                            })
                        ]
                    }),
                    api.v1.ui.part.row({
                        style: { alignItems: "center", width: "100%", margin: "0", gap: "8px" },
                        content: [
                            api.v1.ui.part.text({ text: "Set to:", style: { fontSize: "0.8em", opacity: 0.75, margin: "0", flexShrink: "0", textAlign: "center" } }),
                            api.v1.ui.part.row({
                                style: {
                                    flex: "1",
                                    minWidth: "0",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: "8px",
                                    margin: "0",
                                    padding: "0 6px"
                                },
                                content: [0.6, 0.75, 0.9, 1.0, 1.2, 1.5, 2.0].map(v => api.v1.ui.part.button({
                                    text: v.toFixed(v === 1.0 ? 1 : 2).replace(/\.00$/, ".0"),
                                    style: {
                                        flex: "1",
                                        minWidth: "0",
                                        padding: "2px 4px",
                                        height: "24px",
                                        fontSize: "0.76em",
                                        margin: "0",
                                        textAlign: "center",
                                        justifyContent: "center",
                                        display: "flex",
                                        alignItems: "center"
                                    },
                                    callback: async () => { await setTemp(v); }
                                }))
                            })
                        ]
                    })
                ]
            }),
            api.v1.ui.part.button({
                text: "View and Edit Model Instructions",
                style: {
                    width: "100%",
                    marginTop: "14px",
                    padding: "10px 8px",
                    fontSize: "1.1em",
                    textAlign: "center",
                    justifyContent: "center"
                },
                callback: async () => {
                    if (modalHandle) modalHandle.close();
                    await openInstructionsManagerModal();   // its Back button returns to Model Settings
                }
            })
        ];
    };

    modalHandle = await navModalOpen({ title: "Model Settings", size: "small", content: buildContent() }, () => openModelSettingsModal(onRefresh));
}


