// ── External apps: incoming messages ────────────────────────────────────────
function unwrapExternalScriptEnvelope(arg0: any, arg1?: any): {
    fromScriptId: string;
    data: any;
} | null {
    if (typeof arg0 === "string" && arg1 && typeof arg1 === "object") {
        return { fromScriptId: arg0, data: arg1 };
    }
    if (arg0 && typeof arg0 === "object") {
        const payload = (arg0.data !== undefined && typeof arg0.data === "object") ? arg0.data : ((arg0.payload !== undefined && typeof arg0.payload === "object") ? arg0.payload : arg0);
        const from = String(arg0.fromScriptId || arg0.senderScriptId || arg0.senderId || payload?.senderScriptId || "");
        return { fromScriptId: from, data: payload };
    }
    return null;
}

async function handleIncomingExternalMessage(arg0: any, arg1?: any): Promise<void> {
    const env = unwrapExternalScriptEnvelope(arg0, arg1);
    if (!env || !env.data)
        return;
    const data = env.data;
    const t = String(data.type || "");
    // 9.1.5: Dressr's own aliases for removeItem/unequip are hook messages too.
    const isNaiphoneHookMsg = t.startsWith("naiphone:") || t.startsWith("dressr:outfit:");
    if (data.protocol !== NAIPHONE_EXT_PROTOCOL && !isNaiphoneHookMsg)
        return;
    const selfId = getNaiphoneHostScriptId();
    const fromId = String(env.fromScriptId || data.senderScriptId || "").trim();
    if (fromId === selfId && data.type !== "loopback")
        return;
    if (typeof data.targetScriptId === "string" && data.targetScriptId && data.targetScriptId !== selfId)
        return;
    if (t === "naiphone:provider:register") {
        const cap = String(data.capability || "").trim().toLowerCase();
        if (cap === "location_provider" || cap === "location") {
            await registerLocationProvider(fromId, data);
        } else {
            await registerOutfitProvider(fromId, data);
        }
        return;
    }
    // 9.1.7: the live stream bus (stream-bus.ts).
    if (t === "naiphone:stream:pushState") {
        await upsertActiveStreamState(fromId, data);
        return;
    }
    if (t === "naiphone:stream:clear") {
        await clearActiveStreamState(fromId, data);
        return;
    }
    if (t === "naiphone:outfit:pushSnapshot") {
        await upsertOutfitSnapshot(fromId, data);
        return;
    }
    if (t === "naiphone:outfit:clear") {
        await clearOutfitSnapshot(fromId, data);
        return;
    }
    if (t === "naiphone:outfit:result") {
        handleOutfitQueryResult(fromId, data);
        return;
    }
    if (OUTFIT_REMOVE_MSG_TYPES.indexOf(t) !== -1) {
        // 9.1.5: relay only when the command is addressed to Core. A plain
        // broadcast already reaches every provider; relaying it too would
        // remove the piece twice.
        if (data.targetScriptId === selfId) await requestOutfitItemRemoval(data, fromId);
        return;
    }
    if (t === "naiphone:outfit:removeItemAck") {
        await handleOutfitRemoveAck(fromId, data);
        return;
    }
    // 9.1.5: closets, and pieces added or lost for good (see requestOutfitItemChange).
    if (t === "naiphone:outfit:pushWardrobe") {
        await upsertWardrobe(fromId, data);
        return;
    }
    if (t === "naiphone:outfit:addItem" || t === "naiphone:outfit:discardItem" || t === "naiphone:outfit:wearOutfit" || t === "naiphone:outfit:releaseOutfit") {
        const kind: OutfitItemChangeKind = t === "naiphone:outfit:addItem" ? "add" : t === "naiphone:outfit:discardItem" ? "discard" : t === "naiphone:outfit:wearOutfit" ? "wear" : "release";
        if (data.targetScriptId === selfId) await requestOutfitItemChange(kind, data, fromId);
        return;
    }
    if (t === "naiphone:outfit:addItemAck" || t === "naiphone:outfit:discardItemAck" || t === "naiphone:outfit:wearOutfitAck" || t === "naiphone:outfit:releaseOutfitAck") {
        await handleOutfitItemChangeAck(fromId, data);
        return;
    }
    if (t === "naiphone:location:pushSnapshot") {
        await upsertLocationSnapshot(fromId, data);
        return;
    }
    if (t === "naiphone:location:clear") {
        await clearLocationSnapshot(fromId, data);
        return;
    }
    if (t === "naiphone:location:result") {
        handleLocationQueryResult(fromId, data);
        return;
    }
    if (t === "naiphone:clock:getState") {
        await handleClockGetState(fromId, data);
        return;
    }
    if (t === "naiphone:gallery:register") {
        await registerExternalGalleryEntry(fromId, data);
        return;
    }
    if (t === "naiphone:gallery:unregister") {
        await unregisterExternalGalleryEntries(fromId, data);
        return;
    }
    if (t === "host:discover") {
        await broadcastNaiphoneHostReady(fromId || undefined);
        return;
    }
    if (t === "app:register") {
        const mf = data.manifest || {};
        const appId = sanitizeExtAppId(mf.appId);
        if (!appId || !fromId)
            return;
        const entry: ExternalAppManifest = {
            appId,
            ownerScriptId: fromId,
            label: String(mf.label || appId).slice(0, 28),
            emoji: String(mf.emoji || "🧩").slice(0, 8),
            iconBg: String(mf.iconBg || "linear-gradient(135deg, #0f766e, #14b8a6)"),
            iconShadow: String(mf.iconShadow || "0 4px 10px rgba(20,184,166,0.45)"),
            homePartId: typeof mf.homePartId === "string" && mf.homePartId.trim() ? mf.homePartId.trim() : undefined,
            adultOnly: mf.adultOnly === true,
            hasSettings: mf.hasSettings === true,
            settingsSummary: typeof mf.settingsSummary === "string" ? mf.settingsSummary.slice(0, 90) : undefined,
            hasBackgroundActivity: mf.hasBackgroundActivity === true,
            backgroundWeight: typeof mf.backgroundWeight === "number" ? mf.backgroundWeight : 20,
            skipCachedLaunchRender: mf.skipCachedLaunchRender === true,
            supportsHexHitNow: mf.supportsHexHitNow === true,
            version: typeof mf.version === "string" && mf.version.trim() ? mf.version.trim().slice(0, 24) : undefined,
            registeredAt: Date.now()
        };
        const isNew = !_externalApps.has(appId);
        const _oldVersion = _externalApps.get(appId)?.version;
        _externalApps.set(appId, entry);
        if (isNew || _oldVersion !== entry.version) onInstalledVersionsChanged();
        const ackKey = `${appId}:${fromId}`;
        const now = Date.now();
        const isDuplicateAck = !isNew && (now - (_lastExtAppAckAt.get(ackKey) || 0) < 600);
        if (!isDuplicateAck) {
            _lastExtAppAckAt.set(ackKey, now);
            await sendToExternalScript(fromId, {
                type: "app:registered",
                appId,
                hostScriptId: selfId,
                hostVersion: SCRIPT_VERSION,
                apiVersion: NAIPHONE_EXT_API_VERSION
            });
            if (currentWindowId === "chat-sim-main-window" && (_currentScreen === "home" || (_currentScreen === `ext:${appId}` && isNew))) {
                await rerenderCurrentPhoneScreen();
            }
        }
        return;
    }
    if (t === "app:unregister") {
        const appId = sanitizeExtAppId(data.appId);
        if (!appId)
            return;
        // 9.1.11: only the script that registered the app can remove it.
        const _known = _externalApps.get(appId);
        if (_known && _known.ownerScriptId !== fromId)
            return;
        _externalApps.delete(appId);
        _externalRenderCache.delete(appId);
        _externalContextBlocks.delete(appId);
        // 9.1.7: its live stream ends too.
        await clearActiveStreamState(fromId, { appId });
        // 9.1.6: an app that leaves stops being a location provider, and its places go with it.
        for (const p of Array.from(locationProviders.values())) {
            if (p.providerId === appId || (fromId && p.scriptId === fromId)) {
                locationProviders.delete(p.providerId);
                await clearLocationSnapshot(fromId, { characterId: "__all__", providerId: p.providerId });
            }
        }
        // 9.1.11: the same for its clothes.
        await removeOutfitProvidersOfApp(appId, fromId);
        if (currentWindowId === "chat-sim-main-window" && (_currentScreen === "home" || _currentScreen === `ext:${appId}`)) {
            await renderPhoneHome();
        }
        return;
    }
    if (t === "app:render") {
        const appId = sanitizeExtAppId(data.appId);
        if (!appId || !_externalApps.has(appId) || (!data.root && !Array.isArray(data.roots)))
            return;
        if (data.initialDrafts && typeof data.initialDrafts === "object") {
            const dm = ensureExternalDraftMap(appId);
            for (const [k, v] of Object.entries(data.initialDrafts)) {
                dm[k] = v;
            }
        }
        if (data.resetDrafts === true) {
            _externalFieldInits.delete(appId);
            _externalDrafts.set(appId, (data.initialDrafts && typeof data.initialDrafts === "object") ? { ...data.initialDrafts } : {});
        }
        _externalRenderCache.set(appId, {
            appId,
            windowTitle: typeof data.windowTitle === "string" ? data.windowTitle : undefined,
            containerStyle: (data.containerStyle && typeof data.containerStyle === "object") ? data.containerStyle : undefined,
            bodyStyle: (data.bodyStyle && typeof data.bodyStyle === "object") ? data.bodyStyle : undefined,
            imageReferenceContactIds: Array.isArray(data.imageReferenceContactIds) ? data.imageReferenceContactIds : undefined,
            statusBar: (data.statusBar && typeof data.statusBar === "object") ? data.statusBar : undefined,
            root: data.root,
            roots: Array.isArray(data.roots) ? data.roots : undefined
        });
        // 9.1.11: an app that draws again does not open a phone that the player closed.
        if (data.forceOpen === true || (_currentScreen === `ext:${appId}`
            && (currentWindowId === "chat-sim-main-window" || _extLaunchWaiting === appId))) {
            await renderCachedExternalAppScreen(appId);
        }
        return;
    }
    if (t === "app:update-parts") {
        const appId = sanitizeExtAppId(data.appId);
        if (!appId || !Array.isArray(data.parts))
            return;
        if (data.draftPatch && typeof data.draftPatch === "object") {
            const dm = ensureExternalDraftMap(appId);
            Object.assign(dm, data.draftPatch);
        }
        try {
            await api.v1.ui.updateParts(data.parts as any);
        }
        catch (e) {
            api.v1.error(`[ExtHost] updateParts failed: ${formatExtHostError(e)}`);
        }
        return;
    }
    if (t === "app:open-modal") {
        const appId = sanitizeExtAppId(data.appId);
        if (!appId || !_externalApps.has(appId))
            return;
        const modalId = String(data.modalId || "default");
        if (data.initialDrafts && typeof data.initialDrafts === "object") {
            const dm = ensureExternalDraftMap(appId);
            Object.assign(dm, data.initialDrafts);
        }
        const rawNodes: ExternalUiDescriptor[] = Array.isArray(data.content) ? data.content : (data.root ? [data.root] : []);
        const buildHydrated = (): UIPart[] => {
            const parts: UIPart[] = [];
            for (const n of rawNodes) {
                const h = hydrateExternalUiNode(appId, n, modalId, 0);
                if (h)
                    parts.push(h);
            }
            return parts.length ? parts : [api.v1.ui.part.text({ text: "(Empty modal)" })];
        };
        const modalKey = `${appId}:${modalId}`;
        const prev = _externalModals.get(modalKey);
        if (prev && data.replaceExisting === true) {
            _externalModals.delete(modalKey);
            try {
                await prev.close();
            }
            catch { }
        }
        const reopenFn = data.reopenActionId
            ? async () => { await dispatchExternalUiEvent(appId, String(data.reopenActionId), "click", undefined, undefined, modalId); }
            : async () => {
                const handle2 = await navModalOpen({
                    title: String(data.title || _externalApps.get(appId)?.label || "App"),
                    size: (data.size === "medium" || data.size === "large") ? data.size : "small",
                    content: buildHydrated()
                });
                _externalModals.set(modalKey, handle2);
            };
        const handle = await navModalOpen({
            title: String(data.title || _externalApps.get(appId)?.label || "App"),
            size: (data.size === "medium" || data.size === "large") ? data.size : "small",
            content: buildHydrated()
        }, reopenFn);
        _externalModals.set(modalKey, handle);
        return;
    }
    if (t === "app:update-modal") {
        const appId = sanitizeExtAppId(data.appId);
        const modalId = String(data.modalId || "default");
        const modalKey = `${appId}:${modalId}`;
        const mh = _externalModals.get(modalKey);
        if (!appId || !mh)
            return;
        if (data.initialDrafts && typeof data.initialDrafts === "object") {
            const dm = ensureExternalDraftMap(appId);
            Object.assign(dm, data.initialDrafts);
        }
        const rawNodes: ExternalUiDescriptor[] = Array.isArray(data.content) ? data.content : (data.root ? [data.root] : []);
        const parts: UIPart[] = [];
        for (const n of rawNodes) {
            const h = hydrateExternalUiNode(appId, n, modalId, 0);
            if (h)
                parts.push(h);
        }
        try {
            await mh.update({
                ...(typeof data.title === "string" ? { title: data.title } : {}),
                content: parts.length ? parts : [api.v1.ui.part.text({ text: "(Empty modal)" })]
            });
        }
        catch (e) {
            api.v1.error(`[ExtHost] updateModal failed: ${formatExtHostError(e)}`);
        }
        return;
    }
    if (t === "app:close-modal") {
        const appId = sanitizeExtAppId(data.appId);
        const modalId = String(data.modalId || "default");
        const modalKey = `${appId}:${modalId}`;
        const mh = _externalModals.get(modalKey);
        if (mh) {
            _externalModals.delete(modalKey);
            try {
                await mh.close();
            }
            catch { }
        }
        return;
    }
    if (t === "app:navigate") {
        const target = String(data.target || "home");
        if (target === "home") {
            await renderPhoneHome();
            return;
        }
        if (target === "contacts") {
            await renderChatWindow(null, false);
            return;
        }
        if (target === "camera") {
            await renderPhoneCamera();
            return;
        }
        if (target === "gallery") {
            await renderPhoneGallery();
            return;
        }
        if (target === "scrollr") {
            await renderScrollrWindow();
            return;
        }
        if (target === "clickr") {
            await renderPhoneClickr();
            return;
        }
        if (target === "weather") {
            await renderPhoneWeather();
            return;
        }
        if (target === "bloomr") {
            if (_externalApps.has("bloomr")) {
                await launchExternalPhoneApp("bloomr", "launch");
            } else {
                await renderPhoneBloomr();
            }
            return;
        }
        if (target === "lustron") {
            await renderLustronWindow();
            return;
        }
        if (target.startsWith("ext:")) {
            await launchExternalPhoneApp(target.slice(4), "launch");
            return;
        }
        const st = await getChatState();
        if (st.contacts.some(c => c.lorebookId === target)) {
            await renderChatWindow(target, false);
            return;
        }
        await renderPhoneHome();
        return;
    }
    if (t === "app:set-context") {
        const appId = sanitizeExtAppId(data.appId);
        if (!appId)
            return;
        // 9.1.11 (API 1.9): with sections, body is the fallback for an older
        // host, and sharedBody is the text that always goes in.
        const sections = Array.isArray(data.sections)
            ? (data.sections as any[]).slice(0, 200)
                .map(s => ({ characterId: String(s?.characterId || "").trim(), body: String(s?.body || "").trim() }))
                .filter(s => s.characterId && s.body)
            : null;
        const body = String((sections ? data.sharedBody : data.body) || "").trim();
        const enabled = data.enabled !== false && (!!body || !!sections?.length);
        if (!enabled) {
            _externalContextBlocks.delete(appId);
            return;
        }
        _externalContextBlocks.set(appId, {
            header: String(data.header || `[ 📱 ${_externalApps.get(appId)?.label || appId} ]`),
            body,
            enabled: true,
            priority: typeof data.priority === "number" ? data.priority : 50,
            ...(sections ? { sections } : {})
        });
        return;
    }
    if (t === "rpc:request") {
        if (fromId)
            await handleExternalRpcRequest(fromId, data);
        return;
    }
}

function initExternalPluginHostMessaging(): void {
    if (_extMessagingInitialized)
        return;
    _extMessagingInitialized = true;
    try {
        const msgApi = (api.v1 as any).messaging;
        if (msgApi && typeof msgApi.onMessage === "function") {
            msgApi.onMessage((a: any, b?: any) => {
                handleIncomingExternalMessage(a, b).catch((e) => {
                    api.v1.error(`[ExtHost] handleIncomingExternalMessage failed: ${formatExtHostError(e)}`);
                });
            });
        }
    }
    catch (e) {
        api.v1.error(`[ExtHost] messaging.onMessage registration failed: ${formatExtHostError(e)}`);
    }
    try {
        api.v1.hooks.register("onScriptsLoaded" as any, async () => {
            await broadcastNaiphoneHostReady();
        });
    }
    catch { }
}

// Start listening for external apps.
initExternalPluginHostMessaging();


(async () => {
    // Put settings back from the previous version before anything reads them.
    try { await restoreConfigAfterUpdate(); } catch (e) { api.v1.log("[Settings] restore skipped:", e); }
    try { await getPrefs(); } catch { }
    try {
        const _savedPrefs = await guardedStorageGet("user_preferences") as any;
        const _savedPool = _savedPrefs?.timeIntervals;
        if (Array.isArray(_savedPool) && _savedPool.length > 0) {
            CLOCK_ADVANCE_POOL.length = 0;
            _savedPool.forEach((v: number) => CLOCK_ADVANCE_POOL.push(v));
        }
    } catch(e) {}
})();

