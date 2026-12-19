// ── Background: messenger helpers ───────────────────────────────────────────
async function clearRecentChatsOnPersonaChange(): Promise<void> {
    const cache = await getAppCache();
    cache.recentChats = [];
    await saveAppCache(cache);
}

async function recordRecentChatContact(contactId: string): Promise<void> {
    const state = await getChatState();
    if (!contactId || contactId === SYSTEM_ID || contactId === PROTAGONIST_ID) return;
    if (contactId === state.currentPersonaId) return;
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || contact.isGroup || contact.inContacts === false) return;
    const cache = await getAppCache();
    const prev = Array.isArray(cache.recentChats) ? cache.recentChats.filter(id => id && id !== contactId) : [];
    cache.recentChats = [contactId, ...prev].slice(0, 3);
    await saveAppCache(cache);
}

function isMessengerInboxEligible(contact: ChatContact): boolean {
    return contact.messengerInboxActivity !== false;
}

// 9.1.11: the relative weight of a contact in the background Messenger pick (character sheet).
function messengerInboxRateOf(contact: ChatContact): number {
    return normalizeActivityRate(contact.messengerInboxRate);
}

function buildMessengerIdleTranscriptAppend(state: ChatStorage, threadId: string, personaName: string): string {
    if (!state.virtualClock?.enabled) return "";
    const thread = state.threads[threadId] || [];
    if (!thread.length) return "";
    const last = thread[thread.length - 1];
    const lastClock = parseDisplayClock(last.displayTime);
    if (!lastClock) return "";
    const mins = minutesElapsedOnVirtualClock(
        lastClock.h, lastClock.m,
        state.virtualClock.hour, state.virtualClock.minute
    );
    // 9.1.11: almost a full day: the clock was moved back a little.
    if (mins <= 15 || mins >= 1380) return "";
    if (mins > 120) {
        const hours = Math.max(1, Math.round(mins / 60));
        return `[ ${hours} hours have passed since the last message ]`;
    }
    // 9.1.11: the player wrote last, so nobody waits for the player.
    const _lastSpoken = [...thread].reverse().find(m => m.senderId && m.senderId !== SYSTEM_ID && m.senderId !== "system");
    if (_lastSpoken && _lastSpoken.senderId === state.currentPersonaId) return `[ ${mins} minutes have passed since the last message ]`;
    const name = (personaName || "Player").trim();
    if (mins < 30) return `[ ${name} hasn't responded in ${mins} minutes already ]`;
    if (mins < 60) return `[ ${name} hasn't responded for over half an hour already ]`;
    if (mins < 90) return `[ ${name} hasn't responded for over an hour already ]`;
    return `[ ${name} hasn't responded for almost two hours already ]`;
}

function getActiveChatScreenContactId(): string | null {
    const screen = _currentScreen;
    if (!screen) return null;
    if (screen === "contacts" || screen === "home" || screen === "scrollr" || screen === "lustron" || screen === "clickr" ||
        screen === "gallery" || screen === "weather" || screen === "bloomr" || screen === "bloomr_browse" ||
        screen === "camera" || screen.startsWith("ext:")) {
        return null;
    }
    return screen;
}

function hasRelationshipWithPersona(contactId: string, personaId: string, relationships: Relationship[]): boolean {
    const ab = findRelationship(personaId, contactId, relationships);
    const ba = findRelationship(contactId, personaId, relationships);
    return !!((ab?.value || "").trim() || (ba?.value || "").trim());
}

// 8.38.0: Show All / Hide All called modalHandle.updateContent, which does not
// exist, so they threw. Bumping this remounts the checkboxes with new values.
var _acctGen = 0;

// Saves only the named flag onto a FRESH copy of the state. These modals used
// to save the copy they read when they opened, overwriting anything that
// changed meanwhile (a reply arriving, a new contact): a contact-loss path.
async function saveContactFlagFresh(edited: ChatContact[], field: string): Promise<void> {
    const byId = new Map(edited.map(c => [c.lorebookId, c] as [string, ChatContact]));
    const fresh = await getChatState();
    for (const c of fresh.contacts) {
        const e = byId.get(c.lorebookId);
        if (!e) continue;
        if (Object.prototype.hasOwnProperty.call(e, field)) (c as any)[field] = (e as any)[field];
        else delete (c as any)[field];
    }
    await saveChatState(fresh);
}

async function openScrollrFeedAccountsModal(onDone?: () => void | Promise<void>): Promise<void> {
    await openContactBooleanFlagModal({
        title: "Scrollr Feed Accounts",
        subtitle: "Select character eligible for background Scrollr activity",
        field: "scrollrActivity",
        allOnLabel: "Show All",
        allOffLabel: "Hide All",
        onDone
    });
}

function isScrollrBackgroundActivityEligible(contact: ChatContact): boolean {
    return contact.scrollrActivity !== false && contact.inContacts !== false;   // 9.1.11: no deleted contacts
}

function isLustronBackgroundActivityEligible(contact: ChatContact): boolean {
    return contact.lustronActivity !== false && contact.inContacts !== false;
}

async function openLustronFeedAccountsModal(onDone?: () => void | Promise<void>): Promise<void> {
    await openContactBooleanFlagModal({
        title: "Lustron Background Activity",
        subtitle: "Select character eligible for background Lustron activity",
        field: "lustronActivity",
        allOnLabel: "Include All",
        allOffLabel: "Exclude All",
        onDone
    });
}

async function openMessengerInboxFilterModal(onDone?: () => void | Promise<void>): Promise<void> {
    await openContactBooleanFlagModal({
        title: "Messenger Inbox Filter",
        subtitle: "Uncheck contacts to exclude them from background messenger inbox activity",
        field: "messengerInboxActivity",
        allOnLabel: "Include All",
        allOffLabel: "Exclude All",
        onDone
    });
}

