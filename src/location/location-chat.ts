// ── Location: Location Chat ─────────────────────────────────────────────────
// 9.1.6: LOCATION CHAT. One group chat whose members are the characters in the player's
// place, as the location app (Mapr) reports it. syncLocationChat() adds a character who is in
// the same place and removes one who left, with a system line for each. It runs when the chat
// opens, before each reply in it, and shortly after the app sends new places.
const LOCATION_CHAT_ID = "location-chat";
async function locationChatPlace(): Promise<{ id: string; name: string; area: string; loc: ResolvedEffectiveLocation | null }> {
    const st = await getChatState();
    const me = await resolveEffectiveLocation(st.currentPersonaId, { appId: "messenger", allowLiveQuery: false });
    if (me.source !== "provider" || !me.locationId || me.locationId.indexOf("travel:") === 0) return { id: "", name: "", area: "", loc: null };
    return { id: me.locationId, name: String(me.locationName || "").trim(), area: String(me.areaName || "").trim(), loc: me };
}
// 9.1.9: the Location Chat works only while a location app runs and Hook D is on for Messenger.
// With Hook D off for Messenger, the chat got no place and so no members, but its button still showed.
async function locationChatAvailable(): Promise<boolean> {
    return hasLocationProvider() && !(await isHookDLocationDisabledForApp("messenger"));
}
// 9.1.12: every contact in the player's room, also offline (mayShareRoom). The Location Chat
// leaves out an offline contact, so an age check on its members alone missed a minor in the room.
// 9.1.12: of = another person, for the far end of a voice call.
async function contactsInPersonaRoom(of = ""): Promise<string[]> {
    if (!hasLocationProvider()) return [];
    const place = of ? await placeOfContact(of) : await locationChatPlace();
    if (!place.id) return [];
    const st = await getChatState();
    const out: string[] = [];
    for (const c of st.contacts) {
        const id = c.lorebookId;
        if (c.isGroup || id === st.currentPersonaId || id === SYSTEM_ID || id === of || isDeletedContact(st, id)) continue;
        if (!(await hasOwnLocationSnapshot(id))) continue;
        const loc = await resolveEffectiveLocation(id, { appId: "messenger", allowLiveQuery: false });
        if (mayShareRoom(place.loc, loc)) out.push(id);
    }
    return out;
}
// 9.1.12: the same list for one chat. Empty for a chat by text, where the place does not matter.
async function contactsNearChat(contactId: string, threadId: string, channel?: ChatChannel): Promise<string[]> {
    let inPerson = contactId === LOCATION_CHAT_ID;
    if (!inPerson) {
        const c = (await getChatState()).contacts.find(x => x.lorebookId === contactId);
        if (c && !c.isGroup && roleplayOn(c) && threadId) inPerson = (await getSceneCard(threadId)).together === true;
    }
    if (inPerson) return contactsInPersonaRoom();
    // 9.1.12: on a voice call, the people on both ends can overhear.
    if (!threadId || (channel || await getChatChannel(contactId, threadId)) !== "call") return [];
    return Array.from(new Set([...await contactsInPersonaRoom(), ...await contactsInPersonaRoom(contactId)]));
}
async function placeOfContact(id: string): Promise<{ id: string; loc: ResolvedEffectiveLocation | null }> {
    if (!(await hasOwnLocationSnapshot(id))) return { id: "", loc: null };
    const loc = await resolveEffectiveLocation(id, { appId: "messenger", allowLiveQuery: false });
    return loc.source === "provider" && loc.locationId && loc.locationId.indexOf("travel:") !== 0 ? { id: loc.locationId, loc } : { id: "", loc: null };
}
let _locChatSyncing = false;
// 9.1.6: set when new places arrive or a sync was asked for while one ran. The running sync then
// runs once more at its end. Before, those changes were lost until the next push.
let _locChatDirty = false;
let _locChatSyncPromise: Promise<boolean> | null = null;
async function syncLocationChat(): Promise<boolean> {
    if (!(await locationChatAvailable())) return false;
    if (_locChatSyncPromise) {
        _locChatDirty = true;
        await _locChatSyncPromise;
        if (!_locChatDirty) return false;
        return syncLocationChat();
    }
    let changedAny = false;
    const job = (async (): Promise<boolean> => {
        _locChatSyncing = true;
        try {
            do {
                _locChatDirty = false;
                if (await _syncLocationChatOnce()) changedAny = true;
            } while (_locChatDirty && await locationChatAvailable());
            return changedAny;
        } finally {
            _locChatSyncing = false;
            _locChatSyncPromise = null;
            // 9.1.7: tell a stream app whether the player is now with its streamer.
            void notifyStreamPresence().catch(() => { });
        }
    })();
    _locChatSyncPromise = job;
    return job;
}
async function _syncLocationChatOnce(): Promise<boolean> {
    try {
        const place = await locationChatPlace();
        const here: string[] = [];
        const st0 = await getChatState();
        const me = st0.currentPersonaId;
        if (place.id) {
            for (const c of st0.contacts) {
                const id = c.lorebookId;
                // 9.1.6: the main character can join when you play as someone else (only "me" is left
                // out). Deleted contacts stay out. Offline is read from the cache, where it is kept:
                // the isOffline field is cleared on load.
                if (c.isGroup || id === me || id === SYSTEM_ID || c.inContacts === false) continue;
                if (!(await hasOwnLocationSnapshot(id))) continue;
                if ((await getEffectiveOnlineState(c)).contactOffline) continue;
                const loc = await resolveEffectiveLocation(id, { appId: "messenger", allowLiveQuery: false });
                // 9.1.6: the same sub-zone too, not only the same place.
                if (areLocationsCoLocated(place.loc, loc)) here.push(id);
            }
        }
        const st = await getChatState();
        // 9.1.6: the location chat is permanent: it exists whenever a location app runs.
        let g = st.contacts.find(c => c.lorebookId === LOCATION_CHAT_ID);
        if (!g) {
            g = { lorebookId: LOCATION_CHAT_ID, displayName: "", isGroup: true, memberIds: [me], groupMemberOfflineStates: {}, avatarPrompt: "", banWords: "", banTags: "", forceTags: "" };
            st.contacts.push(g);
        }
        const prev = (g.memberIds || []).filter(id => id !== me);
        const added = here.filter(id => prev.indexOf(id) < 0);
        const removed = prev.filter(id => here.indexOf(id) < 0);
        const name = `\u{1F4CD} ${place.name || "Location Chat"}`;
        // 9.1.6: the place the chat was last synced for. A move with the same people (or between
        // empty places) wrote no line, so the chat never learned that the scene changed.
        const _cache = await getAppCache() as any;
        const prevKey = typeof _cache.location_chat_place_key === "string" ? _cache.location_chat_place_key : "";
        const nextKey = place.id ? `${place.id}|${place.area.toLowerCase()}` : "";
        const moved = prevKey !== nextKey;
        if (!added.length && !removed.length && g.displayName === name && !moved) return false;
        const prevName = String(g.displayName || "").replace(/^\uD83D\uDCCD\s*/, "").trim();
        g.memberIds = here.concat(me);
        syncGroupMemberOfflineStates(g);
        g.displayName = name;
        g.charId = cleanNameForContext(name);
        // Written here, not with insertSystemMessage: that one redraws the chat, and this runs inside a redraw.
        const tid = getThreadId(me, LOCATION_CHAT_ID, true);
        const hist = st.threads[tid] || [];
        const nm = (id: string) => st.contacts.find(c => c.lorebookId === id)?.displayName || id;
        const label = [place.name, place.area ? `(${place.area})` : ""].filter(Boolean).join(" ");
        const at = label ? ` at ${label}` : "";
        const line = (text: string) => hist.push({ id: api.v1.uuid(), senderId: SYSTEM_ID, text, timestamp: Date.now() });
        if (moved && prevKey) {
            // 9.1.6: the player moved. Say so, and list who is at the new place. The people left
            // behind did not leave, so they get no "left" line.
            const meName = nm(me) === me ? await resolveDisplayName(me) : nm(me);
            line(nextKey ? `[ ${meName} moved to ${label || "a new place"} ]` : `[ ${meName} left ${prevName || "the place"} ]`);
            for (const id of here) line(`[ ${nm(id)} is here${at} ]`);
        } else {
            if (moved && nextKey) line(`[ Now at ${label || "a new place"} ]`);
            for (const id of added) line(`[ ${nm(id)} is here${at} ]`);
            for (const id of removed) line(`[ ${nm(id)} left ]`);
        }
        // 9.1.7: a streamer who is live here (stream-bus.ts) gets one line when the player meets them.
        const _live = await getActiveStreamState();
        if (_live && !_live.endedByStreamer && _live.syncLocationChat && here.indexOf(_live.streamerId) >= 0
            && (added.indexOf(_live.streamerId) >= 0 || (moved && !!nextKey))) {
            hist.push({ id: api.v1.uuid(), senderId: SYSTEM_ID, text: `[ \u{1F4FA} ${nm(_live.streamerId)} is live-streaming here${_live.title ? ` ("${_live.title}")` : ""} ]`, timestamp: Date.now(),
                syncMeta: { origin: _live.appId, streamId: _live.streamId, beatId: `${_live.streamId}:here:${nextKey}` } });
        }
        st.threads[tid] = hist;
        await saveChatState(st);
        if (moved) {
            const _c2 = await getAppCache() as any;
            _c2.location_chat_place_key = nextKey;
            await saveAppCache(_c2);
        }
        return true;
    } catch (e) {
        api.v1.error("[LocationChat] sync failed", e);
        return false;
    }
}
async function locationChatHasOthers(): Promise<boolean> {
    const st = await getChatState();
    const g = st.contacts.find(c => c.lorebookId === LOCATION_CHAT_ID);
    return (g?.memberIds || []).some(id => id !== st.currentPersonaId);
}
async function confirmHideLocationChat(): Promise<void> {
    let h: any = null;
    h = await navModalOpen({ title: "\u{1F4CD} Hide Location Chat", size: "small", content: [
        api.v1.ui.part.text({
            text: "Hide the Location Chat button from the contact list? The chat and its messages stay saved. To clear the messages and keep the chat, press **Wipe Conversation** instead.\n\nTo show it again, open **Settings \u203a Apps \u203a Location providers (Hook D)** and turn on **Show the Location Chat button in Messenger**.",
            markdown: true, style: { marginBottom: "12px" }
        }),
        api.v1.ui.part.row({ style: { justifyContent: "flex-end", gap: "8px" }, content: [
            api.v1.ui.part.button({ text: "Cancel", callback: () => h?.close() }),
            // Same as Wipe Conversation for any other chat.
            api.v1.ui.part.button({ text: "Wipe Conversation", iconId: "wind", style: { backgroundColor: "#374151", borderColor: "#4b5563" }, callback: async () => {
                const st = await getChatState();
                const tid = getThreadId(st.currentPersonaId, LOCATION_CHAT_ID, true);
                const _wipedIds = (st.threads[tid] || []).map(m => m.id);
                delete st.threads[tid];
                if (_wipedIds.length) void broadcastThreadMessagesRemoved(LOCATION_CHAT_ID, tid, _wipedIds, "wipe");
                if (st.threadThoughts && st.threadThoughts[tid]) delete st.threadThoughts[tid];
                resetThreadRealismDefaults(st, tid);
                await saveChatState(st);
                await dropSceneArchive(tid);
                await pruneStaleMessengerImageRequests(st);
                try { await h?.close(); } catch {}
                await renderChatWindow(null, false);
                api.v1.ui.toast("Conversation wiped.", { type: "info" });
            } }),
            api.v1.ui.part.button({ text: "Hide", iconId: "eye-off", callback: async () => {
                const fresh = await getPrefs();
                await savePrefs({ ...fresh, hideLocationChat: true });
                try { await h?.close(); } catch {}
                await renderChatWindow(null, false);
            } })
        ] })
    ] });
}
async function openLocationChat(): Promise<void> {
    await renderChatWindow(LOCATION_CHAT_ID, false);
}
// Many places arrive at once (one per character), so wait for them to settle.
let _locChatTimer: any = null;
function scheduleLocationChatSync(): void {
    // 9.1.6: mark the change first. A timer that already waits, or a sync that runs now, picks it up.
    _locChatDirty = true;
    if (_locChatTimer !== null) return;
    _locChatTimer = api.v1.timers.setTimeout(async () => {
        _locChatTimer = null;
        try {
            if (!(await syncLocationChat()) || isGeneratingChat) return;
            // The contact list button shows the place and who is there, so redraw it too.
            if (_currentScreen === LOCATION_CHAT_ID || _currentScreen === "contacts") await renderChatWindow(_currentScreen === "contacts" ? null : LOCATION_CHAT_ID, false);
        } catch {}
    }, 1500);
}

/**
 * Applies a resolved Hook D provider location to a V5 base scene caption and negative prompt.
 * Never mutates anything unless loc.source === "provider".
 */

