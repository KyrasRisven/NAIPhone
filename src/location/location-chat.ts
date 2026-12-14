// ── Location: Location Chat ─────────────────────────────────────────────────
// 9.1.6: LOCATION CHAT. One group chat whose members are the characters in the player's
// place, as the location app (Mapr) reports it. syncLocationChat() adds a character who is in
// the same place and removes one who left, with a system line for each. It runs when the chat
// opens, before each reply in it, and shortly after the app sends new places.
const LOCATION_CHAT_ID = "location-chat";
async function locationChatPlace(): Promise<{ id: string; name: string; loc: ResolvedEffectiveLocation | null }> {
    const st = await getChatState();
    const me = await resolveEffectiveLocation(st.currentPersonaId, { appId: "messenger", allowLiveQuery: false });
    if (me.source !== "provider" || !me.locationId || me.locationId.indexOf("travel:") === 0) return { id: "", name: "", loc: null };
    return { id: me.locationId, name: String(me.locationName || "").trim(), loc: me };
}
let _locChatSyncing = false;
async function syncLocationChat(): Promise<boolean> {
    if (_locChatSyncing || !hasLocationProvider()) return false;
    _locChatSyncing = true;
    try {
        const place = await locationChatPlace();
        const here: string[] = [];
        const st0 = await getChatState();
        const me = st0.currentPersonaId;
        if (place.id) {
            for (const c of st0.contacts) {
                const id = c.lorebookId;
                if (c.isGroup || id === me || id === PROTAGONIST_ID || id === SYSTEM_ID || c.isOffline === true) continue;
                if (!(await hasOwnLocationSnapshot(id))) continue;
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
        const prev = (g.memberIds || []).filter(id => id !== me && id !== PROTAGONIST_ID);
        const added = here.filter(id => prev.indexOf(id) < 0);
        const removed = prev.filter(id => here.indexOf(id) < 0);
        const name = `\u{1F4CD} ${place.name || "Location Chat"}`;
        if (!added.length && !removed.length && g.displayName === name) return false;
        g.memberIds = here.concat(me);
        syncGroupMemberOfflineStates(g);
        g.displayName = name;
        // Written here, not with insertSystemMessage: that one redraws the chat, and this runs inside a redraw.
        const tid = getThreadId(me, LOCATION_CHAT_ID, true);
        const hist = st.threads[tid] || [];
        const nm = (id: string) => st.contacts.find(c => c.lorebookId === id)?.displayName || id;
        const at = place.name ? ` at ${place.name}` : "";
        for (const id of added) hist.push({ id: api.v1.uuid(), senderId: SYSTEM_ID, text: `[ ${nm(id)} is here${at} ]`, timestamp: Date.now() });
        for (const id of removed) hist.push({ id: api.v1.uuid(), senderId: SYSTEM_ID, text: `[ ${nm(id)} left ]`, timestamp: Date.now() });
        st.threads[tid] = hist;
        await saveChatState(st);
        return true;
    } catch { return false; } finally { _locChatSyncing = false; }
}
async function locationChatHasOthers(): Promise<boolean> {
    const st = await getChatState();
    const g = st.contacts.find(c => c.lorebookId === LOCATION_CHAT_ID);
    return (g?.memberIds || []).some(id => id !== st.currentPersonaId && id !== PROTAGONIST_ID);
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
                delete st.threads[tid];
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

