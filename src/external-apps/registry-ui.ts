// ── External apps: registry & UI ────────────────────────────────────────────
// 9.1.0: EXTERNAL APP HOST (naiphone-ext/1.0), by Kyras.
// Other .naiscript files can add an app to the phone: a home-screen icon, their
// own screens and pop-ups drawn inside the phone window, settings under
// Settings > Apps, background activity, story context, and calls back into
// NAIPhone (contacts, clock, generation, photos, Bloomr) over script messaging.
// Card games (Discard) moved out to NAIPhone-ExtApp-Discard.naiscript.
const _externalInstructionCategoryFilters = new Map<string, {
    id: string;
    emoji: string;
}>();

const _externalLlmInstructionDefaults: Record<string, LlmInstructionEntry> = {};

const _externalLlmInstructionXialongOverrides: Record<string, string> = {};

function getAllInstructionCategoryFilters(): {
    id: string;
    emoji: string;
}[] {
    const base: {
        id: string;
        emoji: string;
    }[] = INSTRUCTION_CATEGORY_FILTERS.map(f => ({ id: f.id, emoji: f.emoji }));
    const seen = new Set(base.map(f => f.id));
    for (const f of _externalInstructionCategoryFilters.values()) {
        if (!seen.has(f.id)) {
            seen.add(f.id);
            base.push(f);
        }
    }
    return base;
}

function isValidExtHomeAppKey(n: unknown): n is string {
    return typeof n === "string" && /^ext:[a-z0-9_-]{1,48}$/i.test(n);
}

function getCombinedLlmInstructionCatalog(): Record<string, LlmInstructionEntry> {
    return { ...LLM_INSTRUCTION_DEFAULTS, ..._externalLlmInstructionDefaults };
}

const NAIPHONE_EXT_PROTOCOL = "naiphone-ext/1.0";

const NAIPHONE_EXT_API_VERSION = "1.19";  // 9.1.12: 1.19 adds holdTime, releaseTime, naiphone:time:holdChanged, naiphone:time:messageHeld and timeHold in the host snapshot. 1.18 adds the bus switch (naiphone:bus:routes, naiphone:bus:packet, naiphone:bus:noRoute), includeAvatars on getContacts, and includePictures on getLorebookEntries. 1.17 adds locationChat to appendThreadMessages. 1.16 adds triggerReply and replyNote to appendThreadMessages. 1.15 adds playerActivity, app:player-activity-tick, host:player-activity-changed, and app:set-player-activity for direct player-directed outreach. 1.14 adds voice calls: naiphone:thread:channelChanged, handlesChannelChange, getChatChannel, and channel/callId in chat passages. 1.13 adds slot/target/chatPlacement/threadSections to app:set-context, app:set-chat-button, app:set-character-visual-tags, host:adult-changed, dials on getHexState, getTtsVoices, enriched naiphone:narrative:passage, and naiphone:thread:messagesRemoved. 9.1.11: 1.9 adds sections to app:set-context, 1.10 adds rpc:progress for budgetGenerate, 1.11 adds lorebookDataInMemory to the host snapshot, and 1.12 adds keepTyped to text inputs. 9.1.7: 1.5 adds syncStreamToLocationChat, removeSyncedThreadMessages, getStreamPresence, and 1.6 adds blurbs and the hosted-stream presence. 9.1.9: 1.7 adds socialEditMode to the host snapshot, and 1.8 adds locationProvider to getHostInfo, the category fields to getLorebookEntries and the manifest version

type ExternalPlayerActivityConfig = {
    enabled: boolean;
    weight: number;
    label?: string;
    filterTitle?: string;
    filterSubtitle?: string;
    defaultCharactersIncluded: boolean;
    adultContactsOnly: boolean;
};

type ExternalAppManifest = {
    appId: string;
    ownerScriptId: string;
    label: string;
    emoji: string;
    iconBg: string;
    iconShadow: string;
    homePartId?: string;
    adultOnly?: boolean;
    hasSettings?: boolean;
    settingsSummary?: string;
    hasBackgroundActivity?: boolean;
    backgroundWeight?: number;
    playerActivity?: ExternalPlayerActivityConfig;
    skipCachedLaunchRender?: boolean;
    supportsHexHitNow?: boolean;
    handlesReplyRewrite?: boolean;  // 9.1.12 (API 1.13): see announceReplyRewrite
    handlesChannelChange?: boolean;  // 9.1.12 (API 1.14): see noteChannelChange (messenger/calls.ts)
    handlesTimeThaw?: boolean;  // 9.1.12 (API 1.19): see collectAndTriggerThawReaction (clock/time-hold.ts)
    version?: string;  // 9.1.9 (API 1.8): the app's own version, for Settings › Debug info
    registeredAt: number;
};

type ExternalUiDescriptor = {
    kind: string;
    id?: string;
    text?: string;
    title?: string;
    label?: string;
    src?: string;
    alt?: string;
    iconId?: string;
    placeholder?: string;
    initialValue?: any;
    initialCollapsed?: boolean;
    disabled?: boolean;
    min?: number;
    max?: number;
    step?: number;
    style?: Record<string, any>;
    actionId?: string;
    submitActionId?: string;
    changeActionId?: string;
    fieldKey?: string;
    /** 9.1.11 (API 1.12): typed text stays across redraws until the app sends another initialValue */
    keepTyped?: boolean;
    immediate?: boolean;
    closeModalId?: string;
    payload?: any;
    content?: ExternalUiDescriptor[];
};

type ExternalAppRenderCache = {
    appId: string;
    windowTitle?: string;
    containerStyle?: Record<string, any>;
    bodyStyle?: Record<string, any>;
    imageReferenceContactIds?: string[];
    statusBar?: {
        showClock?: boolean;
        showHome?: boolean;
        showSettings?: boolean;
        showBars?: boolean;
        showBattery?: boolean;
        showLastChat?: boolean;
        extraLeft?: ExternalUiDescriptor[];
        extraRight?: ExternalUiDescriptor[];
    };
    root?: ExternalUiDescriptor;
    roots?: ExternalUiDescriptor[];
};

const _externalApps = new Map<string, ExternalAppManifest>();

const _externalRenderCache = new Map<string, ExternalAppRenderCache>();

const _externalDrafts = new Map<string, Record<string, any>>();

// 9.1.11: the last initialValue of each keepTyped field, by app. Without it, each redraw of an app
// put initialValue back in place of text that the player did not save yet.
const _externalFieldInits = new Map<string, Record<string, string>>();

const _externalModals = new Map<string, any>();

// 9.1.11 (API 1.9): sections, when set, are the parts of the block about one
// character each. The story context gets a section only while that character
// is in the scene (see sceneCharacterIdsFor). body then goes in with them as
// shared text. A block without sections goes in whole, as before.
// API 1.13: blocks are keyed by `${appId}:${slot}` and can target story, chat, or both.
type ExternalContextTarget = "story" | "chat" | "both";
type ExternalContextChatPlacement = "system" | "reply_note";
type ExternalContextBlock = {
    appId: string;
    slot: string;
    header: string;
    body: string;
    enabled: boolean;
    priority: number;
    target: ExternalContextTarget;
    chatPlacement: ExternalContextChatPlacement;
    adultOnly?: boolean;
    alwaysInject?: boolean;
    sections?: { characterId: string; body: string }[];
    threadSections?: { threadId: string; body: string }[];
};
const _externalContextBlocks = new Map<string, ExternalContextBlock>();

type ExternalChatButtonConfig = {
    appId: string;
    enabled: boolean;
    iconId?: string;
    emoji?: string;
    label?: string;
    active?: boolean;
    openMode: "modal" | "app";
    adultOnly?: boolean;
};
const _externalChatButtons = new Map<string, ExternalChatButtonConfig>();

type ExternalVisualTagsEntry = {
    appId: string;
    adultOnly: boolean;
    tagsByCharacterId: Record<string, { tags: string; updatedAt: number }>;
};
const _externalVisualTags = new Map<string, ExternalVisualTagsEntry>();

// 9.1.12 (Hook F): Memory provider registry & snapshots (Recallr).
const _memoryProviders = new Map<string, { providerId: string; scriptId: string; priority: number }>();
const _memorySnapshots = new Map<string, { from: string; to: string; baseType: string; stage: string; block: string; updatedAt: number }>();
function getActiveMemoryProvider() {
    let best: { providerId: string; scriptId: string; priority: number } | null = null;
    for (const p of _memoryProviders.values()) {
        if (!best || p.priority > best.priority) best = p;
    }
    return best;
}
function registerMemoryProvider(fromId: string, data: any): void {
    const providerId = sanitizeExtAppId(data.providerId || data.appId) || fromId;
    if (!providerId || !fromId) return;
    const priority = typeof data.priority === "number" ? data.priority : 50;
    _memoryProviders.set(providerId, { providerId, scriptId: fromId, priority });
}
function upsertMemorySnapshots(fromId: string, data: any): void {
    const active = getActiveMemoryProvider();
    if (active && active.scriptId !== fromId) return;
    const pairs = Array.isArray(data.pairs) ? data.pairs : [];
    const now = Date.now();
    for (const p of pairs) {
        if (!p || !p.from || !p.to) continue;
        const from = String(p.from).trim();
        const to = String(p.to).trim();
        if (!from || !to) continue;
        _memorySnapshots.set(`${from}|${to}`, {
            from,
            to,
            baseType: String(p.baseType || "").slice(0, 48),
            stage: String(p.stage || "").slice(0, 120),
            block: String(p.block || "").slice(0, 2000),
            updatedAt: now
        });
    }
}
function clearMemoryProvider(appId: string, fromId: string): void {
    for (const [k, p] of Array.from(_memoryProviders.entries())) {
        if (p.providerId === appId || (fromId && p.scriptId === fromId)) _memoryProviders.delete(k);
    }
    if (_memoryProviders.size === 0) _memorySnapshots.clear();
}
function isPairCoveredByMemoryProvider(a: string, b: string): boolean {
    if (_memoryProviders.size === 0) return false;
    return _memorySnapshots.has(`${a}|${b}`) || _memorySnapshots.has(`${b}|${a}`);
}
function collectMemoryBlocksForParticipants(participantIds: string[]): string[] {
    if (_memoryProviders.size === 0) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < participantIds.length; i++) {
        for (let j = 0; j < participantIds.length; j++) {
            if (i === j) continue;
            const k = `${participantIds[i]}|${participantIds[j]}`;
            if (seen.has(k)) continue;
            const snap = _memorySnapshots.get(k);
            if (snap && snap.block) {
                seen.add(k);
                out.push(snap.block);
            }
        }
    }
    return out;
}
async function broadcastMemoryBaseChanged(from: string, to: string, value: string | null): Promise<void> {
    const active = getActiveMemoryProvider();
    if (!active) return;
    await sendToExternalScript(active.scriptId, {
        type: "naiphone:memory:baseChanged",
        from,
        to,
        value: value || ""
    });
}

let _extMessagingInitialized = false;
let _lastHostReadyBroadcastAt = 0;
const _lastHostReadyUnicastAt = new Map<string, number>();
const _lastExtAppAckAt = new Map<string, number>();
let _lastKnownAdultContentEnabled: boolean | null = null;

function sanitizeExtSlot(raw: unknown): string {
    const s = String(raw || "default").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
    return s || "default";
}

async function broadcastHostAdultChanged(adultContentEnabled: boolean): Promise<void> {
    const msgApi = (api.v1 as any).messaging;
    if (!msgApi || typeof msgApi.broadcast !== "function") return;
    try {
        await msgApi.broadcast({
            protocol: NAIPHONE_EXT_PROTOCOL,
            apiVersion: NAIPHONE_EXT_API_VERSION,
            senderScriptId: getNaiphoneHostScriptId(),
            type: "host:adult-changed",
            adultContentEnabled,
            updatedAt: Date.now()
        });
        trackTraffic("out", TRAFFIC_ALL_APPS, "host:adult-changed");
    } catch (e) {
        api.v1.error(`[ExtHost] broadcast host:adult-changed failed: ${formatExtHostError(e)}`);
    }
}

async function readAdultContentEnabled(): Promise<boolean> {
    let enabled = false;
    try {
        enabled = (await getConfigValue("enable_adult_content")) === true;
    } catch { }
    if (_lastKnownAdultContentEnabled !== null && _lastKnownAdultContentEnabled !== enabled) {
        _lastKnownAdultContentEnabled = enabled;
        void broadcastHostAdultChanged(enabled);
    } else if (_lastKnownAdultContentEnabled === null) {
        _lastKnownAdultContentEnabled = enabled;
    }
    return enabled;
}

type ThreadMessagesRemovedReason = "delete" | "rewind" | "redo" | "swipe" | "wipe";

async function broadcastThreadMessagesRemoved(
    contactId: string,
    threadId: string,
    msgIds: string[],
    reason: ThreadMessagesRemovedReason
): Promise<void> {
    const cleanIds = Array.from(new Set((msgIds || []).map(x => String(x || "").trim()).filter(Boolean))).slice(0, 200);
    if (!contactId || !threadId || !cleanIds.length) return;
    let personaId = "";
    try { personaId = (await getChatState()).currentPersonaId || ""; } catch { }
    await _broadcastHookMessage({
        type: "naiphone:thread:messagesRemoved",
        contactId,
        threadId,
        personaId,
        msgIds: cleanIds,
        reason,
        updatedAt: Date.now()
    });
}

// 9.1.12 (API 1.13): Redo and Swipe remove the old reply only once the new one exists,
// so an app's chat context still counted the old reply in the prompt. Apps that register
// with handlesReplyRewrite hear of it first, push the context without that reply, and
// answer. The message itself is still in the chat: "end" comes also when the reply fails.
const REPLY_REWRITE_WAIT_MS = 1000;
const _pendingAppAnswers = new Map<string, { waiting: Set<string>; finish: () => void }>();

async function _scriptsThatHandle(what: "handlesReplyRewrite" | "handlesChannelChange" | "handlesTimeThaw"): Promise<string[]> {
    const apps = Array.from(_externalApps.values()).filter(a => a[what] === true && !!a.ownerScriptId);
    if (!apps.length) return [];
    const adult = await readAdultContentEnabled();
    return Array.from(new Set(apps.filter(a => !a.adultOnly || adult).map(a => a.ownerScriptId)));
}

// Calls send(), then waits until each of these scripts answers with this requestId, waitMs at most.
async function askScriptsAndWait(scripts: string[], requestId: string, send: () => void, waitMs: number = REPLY_REWRITE_WAIT_MS): Promise<void> {
    if (!scripts.length) { send(); return; }
    await new Promise<void>((resolve) => {
        const finish = () => {
            const entry = _pendingAppAnswers.get(requestId);
            if (!entry) return;
            _pendingAppAnswers.delete(requestId);
            clearPendingTimer(timerId);
            resolve();
        };
        const timerId = api.v1.timers.setTimeout(finish, waitMs);
        _pendingAppAnswers.set(requestId, { waiting: new Set(scripts), finish });
        send();
    });
}

// Returns the request to close with endReplyRewrite, or null when no app listens.
async function announceReplyRewrite(contactId: string, threadId: string, msgIds: string[], reason: "redo" | "swipe"): Promise<Record<string, any> | null> {
    const ids = Array.from(new Set((msgIds || []).filter(Boolean))).slice(0, 200);
    if (!contactId || !threadId || !ids.length) return null;
    const scripts = await _scriptsThatHandle("handlesReplyRewrite");
    if (!scripts.length) return null;
    const requestId = `rewrite_${Date.now()}_${api.v1.random.int(1000, 9999)}`;
    const request = { type: "naiphone:thread:replyRewrite", requestId, contactId, threadId, msgIds: ids, reason };
    await askScriptsAndWait(scripts, requestId, () => {
        for (const s of scripts) void _sendDirectHookMessage(s, { ...request, phase: "start", updatedAt: Date.now() });
    });
    return request;
}

// The answer of an app: naiphone:thread:replyRewriteReady or naiphone:thread:channelChangedReady.
function handleAppReady(fromScriptId: string, data: any): void {
    const entry = _pendingAppAnswers.get(String(data?.requestId || ""));
    if (!entry) return;
    entry.waiting.delete(fromScriptId);
    if (!entry.waiting.size) entry.finish();
}

async function endReplyRewrite(request: Record<string, any>): Promise<void> {
    for (const s of await _scriptsThatHandle("handlesReplyRewrite")) await _sendDirectHookMessage(s, { ...request, phase: "end", updatedAt: Date.now() });
}

function formatExtHostError(err: unknown): string {
    if (err instanceof Error) {
        return err.message || err.name || "Error";
    }
    if (err && typeof err === "object") {
        const msg = (err as any).message;
        if (typeof msg === "string" && msg.trim())
            return msg.trim();
        try {
            const json = JSON.stringify(err);
            if (json && json !== "{}")
                return json;
        }
        catch { }
    }
    return String(err ?? "Unknown error");
}

function getNaiphoneHostScriptId(): string {
    try {
        const sid = (api.v1 as any).script?.id;
        if (typeof sid === "string" && sid.trim())
            return sid.trim();
    }
    catch { }
    return "chat-simulator-v3";
}

function sanitizeExtAppId(raw: unknown): string {
    const s = String(raw || "").trim().replace(/^ext:/i, "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
    return s;
}

function getRegisteredExtHomeKeys(): string[] {
    return Array.from(_externalApps.keys()).map(id => `ext:${id}`);
}


function mergeRegisteredExtAppOrder(baseOrder: readonly string[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of (baseOrder || [])) {
        const migrated = item === "Discard" ? "ext:discard" : item;   // 9.1.0: Bloomr is still built in
        if (typeof migrated === "string" && !seen.has(migrated)) {
            seen.add(migrated);
            out.push(migrated);
        }
    }
    for (const key of getRegisteredExtHomeKeys()) {
        if (!seen.has(key)) {
            seen.add(key);
            out.push(key);
        }
    }
    return out;
}

function resolveHomeAppSettingsLabel(appName: string): string {
    if (appName.startsWith("ext:")) {
        const id = appName.slice(4);
        const m = _externalApps.get(id);
        return m ? `${m.emoji} ${m.label} (ext)` : `${id} (unloaded ext)`;
    }
    return appName === "AppStore" ? "App Store" : appName;
}

function getExternalAppForScreen(screenId: string): ExternalAppManifest | null {
    if (!screenId || !screenId.startsWith("ext:"))
        return null;
    return _externalApps.get(screenId.slice(4)) || null;
}

function buildExternalAppsSettingsRows(go: (fn: () => Promise<void>) => Promise<void>): UIPart[] {
    const rows: UIPart[] = [];
    for (const m of _externalApps.values()) {
        if (!m.hasSettings)
            continue;
        rows.push(_settingsRowButton(m.emoji || "🧩", m.label, m.settingsSummary || "external app settings", () => go(() => requestExternalAppSettings(m.appId, "settings_apps"))));
    }
    return rows;
}

function buildExternalHomeAppDefs(adultContentEnabled: boolean): Record<string, {
    partId: string;
    emoji: string;
    label: string;
    iconBg: string;
    iconShadow: string;
    launch: () => void | Promise<void>;
    disabled?: boolean;
}> {
    const out: Record<string, any> = {};
    for (const m of _externalApps.values()) {
        const blocked = m.adultOnly === true && !adultContentEnabled;
        out[`ext:${m.appId}`] = {
            partId: m.homePartId || `chat-sim-home-app-icon-ext-${m.appId}`,
            emoji: blocked ? "🔞" : (m.emoji || "🧩"),
            label: m.label || m.appId,
            iconBg: blocked ? "linear-gradient(135deg, #666666, #888888)" : (m.iconBg || "linear-gradient(135deg, #0f766e, #14b8a6)"),
            iconShadow: blocked ? "0 4px 10px rgba(0,0,0,0.35)" : (m.iconShadow || "0 4px 10px rgba(20,184,166,0.45)"),
            disabled: blocked,
            launch: async () => { await launchExternalPhoneApp(m.appId, "launch"); }
        };
    }
    return out;
}

async function storyHasNonAdultInScene(sources: AdultCheckSources, tail: string, entries: any[]): Promise<boolean> {
    const st = await getChatState();
    const me = st.currentPersonaId;
    if (!isContactKnownAdultSync(me, sources)) return true;
    const nonAdultContacts = st.contacts.filter(c =>
        !c.isGroup &&
        c.lorebookId !== SYSTEM_ID &&
        c.lorebookId !== me &&
        !isDeletedContact(st, c.lorebookId) &&
        !isContactKnownAdultSync(c.lorebookId, sources)
    );
    if (!nonAdultContacts.length) return false;
    for (const c of nonAdultContacts) {
        const e = entries.find(x => x && x.id === c.lorebookId);
        let keys = normalizeLorebookActivationKeys(e?.keys);
        let wholeWord = false;
        if (!keys.length) {
            const name = String(c.displayName || e?.displayName || "").trim().toLowerCase();
            keys = name ? [name.split(/\s+/)[0]] : [];
            wholeWord = true;
        }
        if (keys.length && lorebookEntryKeysMentionedInText(tail, keys, wholeWord)) return true;
    }
    const here = await contactsInPersonaRoom();
    return nonAdultContacts.some(c => here.indexOf(c.lorebookId) >= 0);
}

// 9.1.12: the age check of adultOnly apps for one chat: the members, the persona, and for a chat
// in person everybody in the room. An error counts as "no".
async function isExternalChatAllAdult(contactId: string, threadId: string, memberIds: string[], personaId: string): Promise<boolean> {
    try {
        const near = await contactsNearChat(contactId, threadId);
        const everyone = Array.from(new Set([...memberIds, personaId, ...near])).filter(id => id && id !== SYSTEM_ID);
        if (!everyone.length) return false;
        const sources = await loadAdultCheckSources();
        return everyone.every(id => isContactKnownAdultSync(id, sources));
    } catch { return false; }
}

// 9.1.12: may this app write lines of a character into the Location Chat? The chat must show in
// Messenger, and the character must be in it after a sync. An adultOnly app also needs only adults
// there (isExternalChatAllAdult counts the offline people in the room too).
async function canAppUseLocationChat(fromScriptId: string, params: any, characterId: string): Promise<boolean> {
    try {
        if (!(await locationChatAvailable()) || (await getPrefs()).hideLocationChat === true) return false;
        await syncLocationChat();
        const st = await getChatState();
        const members = st.contacts.find(c => c.lorebookId === LOCATION_CHAT_ID)?.memberIds || [];
        if (members.indexOf(characterId) < 0) return false;
        const appId = sanitizeExtAppId(params.appId) || extAppIdForScript(fromScriptId);
        if ((appId ? _externalApps.get(appId) : null)?.adultOnly !== true) return true;
        const threadId = getThreadId(st.currentPersonaId, LOCATION_CHAT_ID, true);
        return (await readAdultContentEnabled()) && (await isExternalChatAllAdult(LOCATION_CHAT_ID, threadId, members, st.currentPersonaId));
    } catch { return false; }
}

// phoneText: the phone history that goes into the same story context. 9.1.12: the age check reads
// its end too. Before, a character under 18 in a recent chat did not count when the story text had no mention.
async function getActiveExternalContextBlocks(phoneText: string = "", onlyAlwaysInject: boolean = false): Promise<string[]> {
    const adultOn = await readAdultContentEnabled();
    let list = Array.from(_externalContextBlocks.values())
        .filter(entry => entry.enabled && (!onlyAlwaysInject || entry.alwaysInject === true) && (entry.target === "story" || entry.target === "both") && (!!entry.body.trim() || !!entry.sections?.length) && _externalApps.has(entry.appId))
        .sort((a, b) => a.priority - b.priority);
    if (!adultOn) {
        list = list.filter(entry => !(entry.adultOnly === true || _externalApps.get(entry.appId)?.adultOnly === true));
    }
    if (!list.length) return [];
    const needScene = list.some(e => !!e.sections);
    const hasAdultBlock = adultOn && list.some(e => e.adultOnly === true || _externalApps.get(e.appId)?.adultOnly === true);
    let adultSources: AdultCheckSources | null = null;
    let skipAdult = false;
    if (hasAdultBlock) {
        adultSources = await loadAdultCheckSources();
        const tail = await getStoryTailText(SCENE_SCAN_CHARS);
        let entries: any[] = [];
        try { entries = (await api.v1.lorebook.entries()) || []; } catch { }
        skipAdult = await storyHasNonAdultInScene(adultSources, `${phoneText.slice(-SCENE_SCAN_CHARS)}\n${tail}`, entries);
    }
    const scene = needScene ? await sceneCharacterIds() : null;
    const out: string[] = [];
    for (const entry of list) {
        const isAdultOnly = entry.adultOnly === true || _externalApps.get(entry.appId)?.adultOnly === true;
        if (isAdultOnly && skipAdult) continue;
        let body = entry.body.trim();
        if (entry.sections && scene) {
            const kept = await sceneCharacterIdsFor(entry.appId, scene);
            const secLines = entry.sections
                .filter(s => kept.has(s.characterId) && (!isAdultOnly || !adultSources || isContactKnownAdultSync(s.characterId, adultSources)))
                .map(s => s.body);
            const sep = secLines.some(s => s.indexOf("\n") >= 0) ? "\n\n" : "\n";
            body = [body, ...secLines].filter(Boolean).join(sep);
        }
        if (!body) continue;
        const hdr = entry.header.trim() || "## External App Context";
        out.push(`${hdr}\n${body}`);
    }
    return out;
}

async function getActiveExternalChatContextBlocks(
    contactId: string,
    threadId: string,
    placement: ExternalContextChatPlacement,
    memberIds: string[],
    personaId: string
): Promise<string[]> {
    const adultOn = await readAdultContentEnabled();
    const list = Array.from(_externalContextBlocks.values())
        .filter(entry => entry.enabled && (entry.target === "chat" || entry.target === "both") && entry.chatPlacement === placement && _externalApps.has(entry.appId))
        .sort((a, b) => a.priority - b.priority);
    if (!list.length) return [];
    const hasAdultBlock = list.some(e => e.adultOnly === true || _externalApps.get(e.appId)?.adultOnly === true);
    const chatAllAdult = hasAdultBlock && adultOn && await isExternalChatAllAdult(contactId, threadId, memberIds, personaId);
    const memberSet = new Set([...memberIds, personaId].filter(Boolean));
    const out: string[] = [];
    for (const entry of list) {
        const isAdultOnly = entry.adultOnly === true || _externalApps.get(entry.appId)?.adultOnly === true;
        if (isAdultOnly && !chatAllAdult) continue;
        let body = entry.body.trim();
        if (entry.threadSections) {
            body = [body, ...entry.threadSections.filter(s => s.threadId === threadId).map(s => s.body)].filter(Boolean).join("\n");
        } else if (entry.sections) {
            const secLines = entry.sections.filter(s => memberSet.has(s.characterId)).map(s => s.body);
            const sep = secLines.some(s => s.indexOf("\n") >= 0) ? "\n\n" : "\n";
            body = [body, ...secLines].filter(Boolean).join(sep);
        }
        if (!body) continue;
        const hdr = entry.header.trim() || "## External App Context";
        out.push(`${hdr}\n${body}`);
    }
    return out;
}

async function buildExternalChatStatusButtons(
    contactId: string,
    threadId: string,
    isGroup: boolean,
    memberIds: string[],
    personaId: string,
    iconBtnStyle: Record<string, string>
): Promise<UIPart[]> {
    const adultOn = await readAdultContentEnabled();
    const btns = Array.from(_externalChatButtons.values()).filter(b => b.enabled && _externalApps.has(b.appId));
    if (!btns.length) return [];
    const cleanMembers = Array.from(new Set([...memberIds, personaId])).filter(id => id && id !== SYSTEM_ID);
    const hasAdultBtn = btns.some(b => b.adultOnly === true || _externalApps.get(b.appId)?.adultOnly === true);
    const chatAllAdult = hasAdultBtn && adultOn && await isExternalChatAllAdult(contactId, threadId, cleanMembers, personaId);
    const out: UIPart[] = [];
    for (const btn of btns) {
        const manifest = _externalApps.get(btn.appId);
        if (!manifest) continue;
        const isAdultOnly = btn.adultOnly === true || manifest.adultOnly === true;
        if (isAdultOnly && !chatAllAdult) continue;
        const btnParams = { contactId, threadId, isGroup, memberIds: cleanMembers };
        const style: Record<string, string> = {
            ...iconBtnStyle,
            ...(btn.label ? { width: "auto", minWidth: "16px", padding: "0 3px", fontSize: "11px" } : { fontSize: "12px", lineHeight: "1" }),
            opacity: btn.active ? "1" : "0.65"
        };
        const labelSuffix = btn.label ? ` ${btn.label}` : "";
        out.push(api.v1.ui.part.button({
            ...(btn.iconId ? { iconId: btn.iconId as any, text: labelSuffix } : { text: `${btn.emoji || manifest.emoji || "🧩"}${labelSuffix}` }),
            style,
            callback: async () => {
                // 9.1.12: somebody can arrive after the chat was drawn. The redraw then hides the button.
                if (isAdultOnly && !((await readAdultContentEnabled()) && await isExternalChatAllAdult(contactId, threadId, cleanMembers, personaId))) {
                    await renderChatWindow(contactId, false);
                    return;
                }
                if (btn.openMode === "app") {
                    await launchExternalPhoneApp(btn.appId, "deep_link", btnParams);
                } else {
                    await sendExternalAppCommand(btn.appId, "chat_status_bar", btnParams);
                }
            }
        }));
    }
    return out;
}

async function getExternalCharacterVisualTags(
    characterId: string,
    adultContentEnabled: boolean,
    adultSources?: AdultCheckSources
): Promise<string> {
    if (!characterId || _externalVisualTags.size === 0) return "";
    const parts: string[] = [];
    for (const entry of _externalVisualTags.values()) {
        if (!_externalApps.has(entry.appId)) continue;
        const rec = entry.tagsByCharacterId[characterId];
        if (!rec || !rec.tags) continue;
        const isAdultOnly = entry.adultOnly === true || _externalApps.get(entry.appId)?.adultOnly === true;
        if (isAdultOnly) {
            if (!adultContentEnabled) continue;
            const ok = adultSources ? isContactKnownAdultSync(characterId, adultSources) : await isContactKnownAdult(characterId);
            if (!ok) continue;
        }
        parts.push(rec.tags);
    }
    return parts.join(", ");
}

// 9.1.11: how much of the story end the name scan reads. NovelAI reads about
// 1000 characters for a lorebook key by default. 3000 also keeps a character
// who spoke a few paragraphs back.
const SCENE_SCAN_CHARS = 3000;

// 9.1.11: who is in the scene for the app context sections, once for each
// context build:
// - named: the persona, and each character whose lorebook keys (or name, when
//   the entry has no keys) appear in the end of the story.
// - placed: the characters at the persona's place, from the location app.
//   sceneCharacterIdsFor adds them only for an app with Hook D on.
async function sceneCharacterIds(): Promise<{ named: Set<string>; placed: Set<string> }> {
    const named = new Set<string>();
    const placed = new Set<string>();
    const st = await getChatState();
    const me = st.currentPersonaId;
    if (me) named.add(me);
    const ids = new Set<string>();
    for (const e of _externalContextBlocks.values()) for (const s of e.sections || []) ids.add(s.characterId);
    ids.delete(me);
    // 9.1.11: no section of a deleted contact, also when the app has an old contact list.
    for (const id of Array.from(ids)) if (isDeletedContact(st, id)) ids.delete(id);
    if (!ids.size) return { named, placed };
    const tail = await getStoryTailText(SCENE_SCAN_CHARS);
    let entries: any[] = [];
    try { entries = (await api.v1.lorebook.entries()) || []; } catch { }
    for (const id of ids) {
        const e = entries.find(x => x && x.id === id);
        let keys = normalizeLorebookActivationKeys(e?.keys);
        let wholeWord = false;
        if (!keys.length) {
            // No keys: the first name of the contact, as a whole word.
            const name = String(st.contacts.find(c => c.lorebookId === id)?.displayName || e?.displayName || "").trim().toLowerCase();
            keys = name ? [name.split(/\s+/)[0]] : [];
            wholeWord = true;
        }
        if (keys.length && lorebookEntryKeysMentionedInText(tail, keys, wholeWord)) named.add(id);
    }
    if (hasLocationProvider()) {
        const place = await locationChatPlace();
        if (place.id) {
            for (const id of ids) {
                if (named.has(id) || !(await hasOwnLocationSnapshot(id))) continue;
                const loc = await resolveEffectiveLocation(id, { appId: "messenger", allowLiveQuery: false });
                if (areLocationsCoLocated(place.loc, loc)) placed.add(id);
            }
        }
    }
    return { named, placed };
}

async function sceneCharacterIdsFor(appId: string, scene: { named: Set<string>; placed: Set<string> }): Promise<Set<string>> {
    if (!scene.placed.size || await isHookDLocationDisabledForApp(appId)) return scene.named;
    return new Set([...scene.named, ...scene.placed]);
}

function getBackgroundEligibleExternalApps(adultContentEnabled: boolean): {
    appId: string;
    weight: number;
}[] {
    const out: {
        appId: string;
        weight: number;
    }[] = [];
    for (const m of _externalApps.values()) {
        if (!m.hasBackgroundActivity)
            continue;
        if (m.adultOnly && !adultContentEnabled)
            continue;
        const w = Math.max(1, Math.min(100, Math.round(Number(m.backgroundWeight) || 20)));
        out.push({ appId: m.appId, weight: w });
    }
    return out;
}

function sanitizeExternalPlayerActivityConfig(raw: any, adultOnly: boolean): ExternalPlayerActivityConfig | undefined {
    if (raw !== true && (!raw || typeof raw !== "object" || Array.isArray(raw)))
        return undefined;
    const cfg = raw === true ? {} : raw;
    return {
        enabled: cfg.enabled !== false,
        weight: typeof cfg.weight === "number" && Number.isFinite(cfg.weight)
            ? Math.max(1, Math.min(100, Math.round(cfg.weight)))
            : 20,
        ...(typeof cfg.label === "string" && cfg.label.trim() ? { label: cfg.label.trim().slice(0, 28) } : {}),
        ...(typeof cfg.filterTitle === "string" && cfg.filterTitle.trim() ? { filterTitle: cfg.filterTitle.trim().slice(0, 48) } : {}),
        ...(typeof cfg.filterSubtitle === "string" && cfg.filterSubtitle.trim() ? { filterSubtitle: cfg.filterSubtitle.trim().slice(0, 140) } : {}),
        defaultCharactersIncluded: cfg.defaultCharactersIncluded !== false,
        adultContactsOnly: typeof cfg.adultContactsOnly === "boolean" ? cfg.adultContactsOnly : adultOnly === true
    };
}

function resolveExternalPlayerActivity(m: ExternalAppManifest, prefs: UserPrefs): {
    enabled: boolean;
    rate: number;
    configured: boolean;
    effectiveWeight: number;
    contactFilter: Record<string, boolean>;
} {
    const pa = m.playerActivity!;
    const saved = prefs.externalPlayerActivity?.[m.appId];
    const configured = !!saved && (
        typeof saved.enabled === "boolean" ||
        typeof saved.rate === "number" ||
        (!!saved.contactFilter && typeof saved.contactFilter === "object" && !Array.isArray(saved.contactFilter))
    );
    const enabled = typeof saved?.enabled === "boolean" ? saved.enabled : pa.enabled;
    const rate = normalizeActivityRate(saved?.rate);
    const contactFilter: Record<string, boolean> = {};
    if (saved?.contactFilter && typeof saved.contactFilter === "object" && !Array.isArray(saved.contactFilter)) {
        for (const [k, v] of Object.entries(saved.contactFilter)) {
            if (typeof v === "boolean") contactFilter[k] = v;
        }
    }
    const effectiveWeight = Math.min(400, Math.max(1, Math.round(pa.weight * (rate / 100))));
    return { enabled, rate, configured, effectiveWeight, contactFilter };
}

async function getEligibleContactsForExternalPlayerActivity(
    m: ExternalAppManifest,
    prefs: UserPrefs,
    adultContentEnabled: boolean,
    state?: ChatStorage,
    adultSources?: AdultCheckSources
): Promise<string[]> {
    if (!m.playerActivity) return [];
    if (m.adultOnly && !adultContentEnabled) return [];
    const st = state || await getChatState();
    const pa = m.playerActivity;
    const resolved = resolveExternalPlayerActivity(m, prefs);
    let sources = adultSources;
    if (pa.adultContactsOnly) {
        if (!sources) sources = await loadAdultCheckSources();
        if (!isContactKnownAdultSync(st.currentPersonaId, sources)) return [];
    }
    const out: string[] = [];
    for (const c of st.contacts) {
        if (c.isGroup || c.lorebookId === PROTAGONIST_ID || c.lorebookId === SYSTEM_ID || c.lorebookId === st.currentPersonaId || c.inContacts === false)
            continue;
        const ov = resolved.contactFilter[c.lorebookId];
        const included = typeof ov === "boolean" ? ov : pa.defaultCharactersIncluded;
        if (!included) continue;
        if (pa.adultContactsOnly && sources && !isContactKnownAdultSync(c.lorebookId, sources))
            continue;
        out.push(c.lorebookId);
    }
    return out;
}

async function buildExternalPlayerActivityState(
    m: ExternalAppManifest,
    prefs?: UserPrefs,
    adultContentEnabled?: boolean,
    state?: ChatStorage
): Promise<{
    enabled: boolean;
    rate: number;
    configured: boolean;
    contactFilter: Record<string, boolean>;
    eligibleContactIds: string[];
}> {
    const p = prefs || await getPrefs();
    const adult = typeof adultContentEnabled === "boolean" ? adultContentEnabled : await readAdultContentEnabled();
    const st = state || await getChatState();
    const resolved = resolveExternalPlayerActivity(m, p);
    const eligibleContactIds = await getEligibleContactsForExternalPlayerActivity(m, p, adult, st);
    return {
        enabled: resolved.enabled,
        rate: resolved.rate,
        configured: resolved.configured,
        contactFilter: resolved.contactFilter,
        eligibleContactIds
    };
}

async function setExternalPlayerActivity(
    appId: string,
    patch: { enabled?: boolean; rate?: number; contactFilter?: Record<string, boolean> },
    notifyApp: boolean = true,
    reason: "user_action" | "sync" = "user_action"
): Promise<boolean> {
    const m = _externalApps.get(appId);
    if (!m || !m.playerActivity) return false;
    const prefs = await getPrefs();
    const map = { ...(prefs.externalPlayerActivity || {}) };
    const existing = map[appId];
    if (
        reason === "sync" &&
        existing && (
            typeof existing.enabled === "boolean" ||
            typeof existing.rate === "number" ||
            (!!existing.contactFilter && Object.keys(existing.contactFilter).length > 0)
        )
    ) {
        return false;
    }
    const next: ExternalPlayerActivityPref = { ...(existing || {}) };
    if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
    if (typeof patch.rate === "number" && Number.isFinite(patch.rate)) next.rate = normalizeActivityRate(patch.rate);
    if (patch.contactFilter && typeof patch.contactFilter === "object" && !Array.isArray(patch.contactFilter)) {
        const merged: Record<string, boolean> = { ...(next.contactFilter || {}) };
        for (const [rawId, val] of Object.entries(patch.contactFilter)) {
            const cid = String(rawId || "").trim();
            if (!cid || typeof val !== "boolean") continue;
            merged[cid] = val;
        }
        const cleaned: Record<string, boolean> = {};
        let count = 0;
        const defaultIncluded = m.playerActivity.defaultCharactersIncluded;
        for (const [cid, val] of Object.entries(merged)) {
            if (val === defaultIncluded) continue;
            if (count >= 500) break;
            cleaned[cid] = val;
            count++;
        }
        if (count > 0) next.contactFilter = cleaned;
        else delete next.contactFilter;
    }
    map[appId] = next;
    const nextPrefs = { ...prefs, externalPlayerActivity: map };
    await savePrefs(nextPrefs);
    if (notifyApp) {
        const adult = await readAdultContentEnabled();
        const st = await getChatState();
        const resolved = resolveExternalPlayerActivity(m, nextPrefs);
        const eligibleContactIds = await getEligibleContactsForExternalPlayerActivity(m, nextPrefs, adult, st);
        await sendToExternalScript(m.ownerScriptId, {
            type: "host:player-activity-changed",
            appId,
            enabled: resolved.enabled,
            rate: resolved.rate,
            effectiveWeight: resolved.effectiveWeight,
            contactFilter: resolved.contactFilter,
            eligibleContactIds,
            updatedAt: Date.now()
        });
    }
    return true;
}

async function getPlayerActivityEligibleExternalApps(
    adultContentEnabled: boolean,
    prefs: UserPrefs
): Promise<{
    appId: string;
    weight: number;
    rate: number;
    eligibleContactIds: string[];
}[]> {
    const out: {
        appId: string;
        weight: number;
        rate: number;
        eligibleContactIds: string[];
    }[] = [];
    let state: ChatStorage | undefined = undefined;
    let adultSources: AdultCheckSources | undefined = undefined;
    for (const m of _externalApps.values()) {
        if (!m.playerActivity) continue;
        if (m.adultOnly && !adultContentEnabled) continue;
        const resolved = resolveExternalPlayerActivity(m, prefs);
        if (!resolved.enabled) continue;
        if (!state) state = await getChatState();
        if (m.playerActivity.adultContactsOnly && !adultSources) {
            adultSources = await loadAdultCheckSources();
        }
        const eligibleContactIds = await getEligibleContactsForExternalPlayerActivity(m, prefs, adultContentEnabled, state, adultSources);
        if (eligibleContactIds.length === 0) continue;
        out.push({
            appId: m.appId,
            weight: resolved.effectiveWeight,
            rate: resolved.rate,
            eligibleContactIds
        });
    }
    return out;
}

// 9.1.11: the answer says if the message left.
async function sendToExternalScript(targetScriptId: string, payload: Record<string, any>): Promise<boolean> {
    const msgApi = (api.v1 as any).messaging;
    if (!msgApi)
        return false;
    const envelope = {
        ...payload,
        protocol: NAIPHONE_EXT_PROTOCOL,
        apiVersion: NAIPHONE_EXT_API_VERSION,
        senderScriptId: getNaiphoneHostScriptId(),
        targetScriptId: targetScriptId || undefined
    };
    // 9.1.12: the traffic monitor shows an answer as the result of its request, not as a second line.
    const isAnswer = payload?.type === "rpc:response" || payload?.type === "rpc:progress";
    try {
        if (targetScriptId && typeof msgApi.send === "function") {
            await msgApi.send(targetScriptId, envelope);
            if (!isAnswer) trackTraffic("out", targetScriptId, payload?.type);
            return true;
        }
    }
    catch (e) {
        api.v1.error(`[ExtHost] Failed sending external message (${String(payload?.type || "unknown")}): ${formatExtHostError(e)}`);
    }
    try {
        if (typeof msgApi.broadcast === "function") {
            await msgApi.broadcast(envelope);
            if (!isAnswer) trackTraffic("out", TRAFFIC_ALL_APPS, payload?.type);
            return true;
        }
    }
    catch (e) {
        api.v1.error(`[ExtHost] Failed broadcasting external message (${String(payload?.type || "unknown")}): ${formatExtHostError(e)}`);
    }
    return false;
}

async function broadcastNaiphoneHostReady(targetScriptId?: string, force: boolean = false): Promise<void> {
    const msgApi = (api.v1 as any).messaging;
    if (!msgApi)
        return;
    const now = Date.now();
    const target = typeof targetScriptId === "string" ? targetScriptId.trim() : "";
    if (target) {
        if (!force && now - (_lastHostReadyUnicastAt.get(target) || 0) < 500)
            return;
        _lastHostReadyUnicastAt.set(target, now);
    }
    else {
        if (typeof msgApi.broadcast !== "function")
            return;
        if (!force && now - _lastHostReadyBroadcastAt < 500)
            return;
        _lastHostReadyBroadcastAt = now;
    }
    const adult = await readAdultContentEnabled();
    const uiDensity = (await getPrefs()).uiDensity === "touch" ? "touch" : "compact";
    const readyPayload = {
        type: "host:ready",
        hostScriptId: getNaiphoneHostScriptId(),
        hostVersion: SCRIPT_VERSION,
        extHooksVersion: EXT_HOOKS_VERSION,
        adultContentEnabled: adult,
        uiDensity,
        currentScreen: _currentScreen
    };
    const coreReadyPayload = {
        type: "naiphone:core:ready",
        coreScriptId: getNaiphoneHostScriptId(),
        hostVersion: SCRIPT_VERSION,
        extHooksVersion: EXT_HOOKS_VERSION,
        uiDensity,
        capabilities: ["outfit_provider", "clock_bus", "gallery_bus", "location_provider", "bus_switch", "time_hold"]
    };
    if (target) {
        await sendToExternalScript(target, readyPayload);
        await _sendDirectHookMessage(target, coreReadyPayload);
        return;
    }
    try {
        await msgApi.broadcast({
            protocol: NAIPHONE_EXT_PROTOCOL,
            apiVersion: NAIPHONE_EXT_API_VERSION,
            senderScriptId: getNaiphoneHostScriptId(),
            ...readyPayload
        });
        trackTraffic("out", TRAFFIC_ALL_APPS, readyPayload.type);
        await msgApi.broadcast({
            protocol: NAIPHONE_EXT_PROTOCOL,
            apiVersion: NAIPHONE_EXT_API_VERSION,
            extHooksVersion: EXT_HOOKS_VERSION,
            senderScriptId: getNaiphoneHostScriptId(),
            ...coreReadyPayload
        });
        trackTraffic("out", TRAFFIC_ALL_APPS, coreReadyPayload.type);
    }
    catch (e) {
        api.v1.error(`[ExtHost] broadcast host:ready failed: ${formatExtHostError(e)}`);
    }
}

// 9.1.9: the app id of a script, or "" when the script has no registered app.
function extAppIdForScript(scriptId: string): string {
    for (const m of _externalApps.values()) if (m.ownerScriptId === scriptId) return m.appId;
    return "";
}

// 9.1.9: callerAppId is set only for a getHostInfo reply. A broadcast snapshot has no calling app.
async function buildExternalHostSnapshot(callerAppId?: string): Promise<Record<string, any>> {
    const state = await getChatState();
    const prefs = await getPrefs();
    const adult = await readAdultContentEnabled();
    const personaName = await resolveDisplayName(state.currentPersonaId);
    const callerManifest = callerAppId ? _externalApps.get(callerAppId) : undefined;
    const callerPlayerActivity = callerManifest?.playerActivity
        ? await buildExternalPlayerActivityState(callerManifest, prefs, adult, state)
        : undefined;
    return {
        hostVersion: SCRIPT_VERSION,
        apiVersion: NAIPHONE_EXT_API_VERSION,
        extHooksVersion: EXT_HOOKS_VERSION,
        capabilities: ["outfit_provider", "clock_bus", "gallery_bus", "location_provider", "bus_switch", "time_hold"],
        ...(callerPlayerActivity ? { playerActivity: callerPlayerActivity } : {}),
        // 9.1.9 (API 1.8): the Hook D status. "capabilities" says only that the host supports Hook D.
        // running: a location app (such as Mapr) is registered now. enabledForApp: the player did not
        // turn Hook D off for the calling app. With both true, a "base" answer from getEffectiveLocation
        // means "no place for this character", not "no location app".
        locationProvider: {
            running: hasLocationProvider(),
            ...(callerAppId ? { enabledForApp: !(await isHookDLocationDisabledForApp(callerAppId)) } : {})
        },
        currentScreen: _currentScreen,
        timeHold: timeHoldInfo(),   // 9.1.12 (API 1.19): null while time moves
        adultContentEnabled: adult,
        storyInjectionAuto: prefs.autoStoryInjection !== false,
        // 9.1.11 (API 1.11): Settings › Data › "Keep lorebook data out of the story file". True: the story
        // storage holds only the phone data that differs from the <<<NAIPHONE_DATA>>> blocks.
        lorebookDataInMemory: await npdMemIsOn(),
        // 9.1.11 (API 1.11): minutes between timed Saves to the lorebook (real time), 0 = off.
        lorebookDataAutoSaveMinutes: await npdAutoSaveMinutes(),
        uiDensity: prefs.uiDensity === "touch" ? "touch" : "compact",
        // 9.1.9: the Settings edit mode, so apps such as OurSpace can allow hand edits of any profile.
        socialEditMode: (prefs as any).socialEditMode === true,
        persona: {
            personaId: state.currentPersonaId,
            displayName: personaName,
            isProtagonist: state.currentPersonaId === PROTAGONIST_ID
        },
        clock: {
            enabled: state.virtualClock.enabled,
            hour: state.virtualClock.hour,
            minute: state.virtualClock.minute,
            formatted: state.virtualClock.enabled ? formatClockTime(state.virtualClock) : "",
            enableDate: prefs.enableDate === true,
            month: prefs.currentMonth ?? 5,
            day: prefs.currentDay ?? 9,
            weather: normalizeStoredWeatherType(prefs.currentWeather)
        },
        theme: prefs.colorTheme || DEFAULT_THEME
    };
}

async function broadcastPersonaChanged(prevPersonaId: string, state: ChatStorage): Promise<void> {
    if (!prevPersonaId || prevPersonaId === state.currentPersonaId) return;
    try {
        await _broadcastHookMessage({
            type: "naiphone:persona:changed",
            prevPersonaId,
            personaId: state.currentPersonaId,
            displayName: await resolveDisplayName(state.currentPersonaId),
            isProtagonist: state.currentPersonaId === PROTAGONIST_ID,
            updatedAt: Date.now()
        });
    } catch { }
}

// 9.1.11: the app on the screen now, or "". Set when the app's window opens. Before,
// each caller gave _currentScreen as the next screen, so app:leave almost never went out.
let _openExternalAppId = "";

// Sends app:leave once when another screen comes next ("" = the phone closed).
// registerPhoneWindowHandle calls this for every screen. A screen with a slow start
// (home, a chat) also calls it first, so that the app stops its redraws early.
async function notifyActiveExternalAppOnLeave(nextScreen: string): Promise<void> {
    const prevAppId = _openExternalAppId;
    if (!prevAppId || nextScreen === `ext:${prevAppId}`)
        return;
    _openExternalAppId = "";
    const m = _externalApps.get(prevAppId);
    if (!m)
        return;
    try {
        const snapshot = await buildExternalHostSnapshot();
        await sendToExternalScript(m.ownerScriptId, {
            type: "app:leave",
            appId: prevAppId,
            nextScreen,
            context: snapshot
        });
    }
    catch { }
}

function ensureExternalDraftMap(appId: string): Record<string, any> {
    let map = _externalDrafts.get(appId);
    if (!map) {
        map = {};
        _externalDrafts.set(appId, map);
    }
    return map;
}

async function dispatchExternalUiEvent(appId: string, actionId: string, eventKind: "click" | "submit" | "change", value?: any, payload?: any, modalId?: string): Promise<void> {
    const m = _externalApps.get(appId);
    if (!m)
        return;
    const drafts = { ...ensureExternalDraftMap(appId) };
    await sendToExternalScript(m.ownerScriptId, {
        type: "app:event",
        appId,
        actionId,
        eventKind,
        value,
        payload,
        drafts,
        modalId: modalId || undefined
    });
}

function hydrateExternalUiNode(appId: string, node: ExternalUiDescriptor | null | undefined, modalId?: string, depth: number = 0): UIPart | null {
    if (!node || typeof node !== "object" || depth > 80)
        return null;
    const drafts = ensureExternalDraftMap(appId);
    const kind = String(node.kind || "text");
    const id = (typeof node.id === "string" && node.id.trim()) ? node.id.trim() : undefined;
    const style = (node.style && typeof node.style === "object" && !Array.isArray(node.style)) ? { ...node.style } : undefined;
    const hydrateChildren = (): UIPart[] => {
        if (!Array.isArray(node.content))
            return [];
        const out: UIPart[] = [];
        for (const c of node.content) {
            const h = hydrateExternalUiNode(appId, c, modalId, depth + 1);
            if (h)
                out.push(h);
        }
        return out;
    };
    if (kind === "column")
        return api.v1.ui.part.column({ ...(id ? { id } : {}), ...(style ? { style } : {}), content: hydrateChildren() });
    if (kind === "row")
        return api.v1.ui.part.row({ ...(id ? { id } : {}), ...(style ? { style } : {}), content: hydrateChildren() });
    if (kind === "box")
        return api.v1.ui.part.box({ ...(id ? { id } : {}), ...(style ? { style } : {}), content: hydrateChildren() });
    if (kind === "collapsibleSection") {
        return api.v1.ui.part.collapsibleSection({
            ...(id ? { id } : {}),
            title: String(node.title || ""),
            initialCollapsed: node.initialCollapsed === true,
            ...(style ? { style } : {}),
            content: hydrateChildren()
        });
    }
    if (kind === "text") {
        return api.v1.ui.part.text({
            ...(id ? { id } : {}),
            text: String(node.text ?? ""),
            ...(style ? { style } : {})
        });
    }
    if (kind === "image") {
        return api.v1.ui.part.image({
            ...(id ? { id } : {}),
            src: String(node.src || ""),
            ...(typeof node.alt === "string" ? { alt: node.alt } : {}),
            ...(style ? { style } : {})
        } as any);
    }
    if (kind === "button") {
        const actionId = String(node.actionId || "noop");
        const closeMid = typeof node.closeModalId === "string" ? node.closeModalId : "";
        return api.v1.ui.part.button({
            ...(id ? { id } : {}),
            text: String(node.text ?? ""),
            ...(typeof node.iconId === "string" && node.iconId ? { iconId: node.iconId as any } : {}),
            ...(node.disabled === true ? { disabled: true } : {}),
            ...(style ? { style } : {}),
            callback: async () => {
                if (closeMid) {
                    const mh = _externalModals.get(`${appId}:${closeMid}`);
                    if (mh) {
                        _externalModals.delete(`${appId}:${closeMid}`);
                        try {
                            await mh.close();
                        }
                        catch { }
                    }
                }
                await dispatchExternalUiEvent(appId, actionId, "click", undefined, node.payload, modalId);
            }
        });
    }
    if (kind === "textInput" || kind === "multilineTextInput") {
        const fk = typeof node.fieldKey === "string" && node.fieldKey ? node.fieldKey : "";
        let initVal = node.initialValue !== undefined ? String(node.initialValue) : (fk && drafts[fk] !== undefined ? String(drafts[fk]) : "");
        let typedKept = false;
        if (fk && node.keepTyped === true && node.initialValue !== undefined) {
            const inits = _externalFieldInits.get(appId) || {};
            typedKept = inits[fk] === initVal && typeof drafts[fk] === "string";
            inits[fk] = initVal;
            _externalFieldInits.set(appId, inits);
            if (typedKept) initVal = drafts[fk];
        }
        if (fk && !typedKept && (node.initialValue !== undefined || drafts[fk] === undefined))
            drafts[fk] = initVal;
        const opts: any = {
            ...(id ? { id } : {}),
            initialValue: initVal,
            ...(typeof node.placeholder === "string" ? { placeholder: node.placeholder } : {}),
            ...(node.disabled === true ? { disabled: true } : {}),
            ...(style ? { style } : {}),
            onChange: async (v: string) => {
                if (fk)
                    drafts[fk] = v;
                if (node.immediate === true && node.changeActionId)
                    await dispatchExternalUiEvent(appId, String(node.changeActionId), "change", v, node.payload, modalId);
            }
        };
        if (node.submitActionId) {
            opts.onSubmit = async (v: string) => {
                if (fk)
                    drafts[fk] = v;
                await dispatchExternalUiEvent(appId, String(node.submitActionId), "submit", v, node.payload, modalId);
            };
        }
        return kind === "multilineTextInput" ? api.v1.ui.part.multilineTextInput(opts) : api.v1.ui.part.textInput(opts);
    }
    if (kind === "numberInput" || kind === "sliderInput") {
        const fk = typeof node.fieldKey === "string" && node.fieldKey ? node.fieldKey : "";
        const initNum = typeof node.initialValue === "number" ? node.initialValue : (fk && typeof drafts[fk] === "number" ? drafts[fk] : 0);
        if (fk && (typeof node.initialValue === "number" || drafts[fk] === undefined))
            drafts[fk] = initNum;
        const opts: any = {
            ...(id ? { id } : {}),
            initialValue: initNum,
            ...(typeof node.label === "string" ? { label: node.label } : {}),
            ...(typeof node.min === "number" ? { min: node.min } : {}),
            ...(typeof node.max === "number" ? { max: node.max } : {}),
            ...(typeof node.step === "number" ? { step: node.step } : {}),
            ...(node.disabled === true ? { disabled: true } : {}),
            ...(style ? { style } : {}),
            onChange: async (v: number) => {
                const num = typeof v === "number" ? v : Number(v) || 0;
                if (fk)
                    drafts[fk] = num;
                if (node.immediate === true && node.changeActionId)
                    await dispatchExternalUiEvent(appId, String(node.changeActionId), "change", num, node.payload, modalId);
            }
        };
        return kind === "sliderInput" ? api.v1.ui.part.sliderInput(opts) : api.v1.ui.part.numberInput(opts);
    }
    if (kind === "checkboxInput") {
        const fk = typeof node.fieldKey === "string" && node.fieldKey ? node.fieldKey : "";
        const initBool = typeof node.initialValue === "boolean" ? node.initialValue : (fk ? !!drafts[fk] : false);
        if (fk && (typeof node.initialValue === "boolean" || drafts[fk] === undefined))
            drafts[fk] = initBool;
        const fireImmediate = node.immediate !== false && !!node.changeActionId;
        return api.v1.ui.part.checkboxInput({
            ...(id ? { id } : {}),
            label: String(node.label || node.text || ""),
            initialValue: initBool,
            ...(node.disabled === true ? { disabled: true } : {}),
            ...(style ? { style } : {}),
            onChange: async (v: boolean) => {
                const b = !!v;
                if (fk)
                    drafts[fk] = b;
                if (fireImmediate)
                    await dispatchExternalUiEvent(appId, String(node.changeActionId), "change", b, node.payload, modalId);
            }
        });
    }
    return api.v1.ui.part.text({ text: String(node.text || "") });
}

// 9.1.11: the app that was opened and has not drawn yet. It can open the phone window.
let _extLaunchWaiting = "";
async function renderCachedExternalAppScreen(appId: string): Promise<void> {
    const m = _externalApps.get(appId);
    const cached = _externalRenderCache.get(appId);
    if (!m || !cached)
        return;
    const _redraw = _currentScreen === `ext:${appId}`;
    const sbCfg = cached.statusBar || {};
    const extraLeftParts: UIPart[] = [];
    if (Array.isArray(sbCfg.extraLeft)) {
        for (const n of sbCfg.extraLeft) {
            const h = hydrateExternalUiNode(appId, n);
            if (h)
                extraLeftParts.push(h);
        }
    }
    const extraRightParts: UIPart[] = [];
    if (Array.isArray(sbCfg.extraRight)) {
        for (const n of sbCfg.extraRight) {
            const h = hydrateExternalUiNode(appId, n);
            if (h)
                extraRightParts.push(h);
        }
    }
    if (sbCfg.showLastChat === true) {
        const lastBtn = await buildLastConversationShortcutButton();
        if (lastBtn)
            extraRightParts.push(lastBtn);
    }
    const statusBar = await buildPhoneStatusBar({
        showClock: sbCfg.showClock !== false,
        showHome: sbCfg.showHome !== false,
        showSettings: sbCfg.showSettings !== false,
        showBars: sbCfg.showBars !== false,
        showBattery: sbCfg.showBattery !== false,
        ...(extraLeftParts.length ? { extraLeft: extraLeftParts } : {}),
        ...(extraRightParts.length ? { extraRight: extraRightParts } : {}),
        onRefresh: () => rerenderCurrentPhoneScreen()
    });
    const bodyParts: UIPart[] = [];
    if (Array.isArray(cached.roots) && cached.roots.length > 0) {
        for (const r of cached.roots) {
            const h = hydrateExternalUiNode(appId, r);
            if (h)
                bodyParts.push(h);
        }
    }
    else if (cached.root) {
        const h = hydrateExternalUiNode(appId, cached.root);
        if (h)
            bodyParts.push(h);
    }
    if (bodyParts.length === 0) {
        bodyParts.push(api.v1.ui.part.text({ text: "(Empty external view)" }));
    }
    const content: UIPart[] = [];
    if (Array.isArray(cached.imageReferenceContactIds) && cached.imageReferenceContactIds.length > 0) {
        const refIds = new Set<string>(cached.imageReferenceContactIds.map(id => String(id || "").trim()).filter(Boolean));
        if (refIds.size > 0) {
            const refsPart = await imageReferencesBridgeHiddenPart(refIds);
            if (refsPart)
                content.push(refsPart);
        }
    }
    const pendingSync = takePendingImageReferencesBridgeSyncPart(false);
    if (pendingSync)
        content.push(pendingSync);
    const outerStyle: Record<string, any> = {
        height: "100%",
        width: "100%",
        minWidth: "0",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        ...(cached.containerStyle && typeof cached.containerStyle === "object" ? cached.containerStyle : {})
    };
    const innerBodyStyle: Record<string, any> = (cached.bodyStyle && typeof cached.bodyStyle === "object")
        ? { width: "100%", minWidth: "0", boxSizing: "border-box", ...cached.bodyStyle }
        : { flexGrow: "1", overflowY: "auto", overflowX: "hidden", display: "flex", flexDirection: "column", width: "100%", minWidth: "0", boxSizing: "border-box" };
    const touchSwitcherBar = await buildTouchQuickSwitcherBar(`ext:${appId}`);
    content.push(api.v1.ui.part.column({
        style: outerStyle,
        content: [
            api.v1.ui.part.column({ style: { flexShrink: "0" }, content: statusBar }),
            api.v1.ui.part.column({
                style: innerBodyStyle,
                content: bodyParts
            }),
            ...touchSwitcherBar
        ]
    }));
    // 9.1.11: the player went to another screen while this one was built.
    if (_redraw && _currentScreen !== `ext:${appId}`)
        return;
    _currentScreen = `ext:${appId}`;
    if (_extLaunchWaiting === appId)
        _extLaunchWaiting = "";
    await openMainPhoneWindow({
        id: "chat-sim-main-window",
        title: cached.windowTitle || `${m.emoji || "📱"} ${m.label}`,
        defaultWidth: 380,
        defaultHeight: 600,
        resizable: true,
        content
    });
    currentWindowId = "chat-sim-main-window";
}

async function launchExternalPhoneApp(appId: string, reason: "launch" | "rerender" | "back" | "deep_link" = "launch", openParams?: Record<string, any>): Promise<void> {
    const m = _externalApps.get(appId);
    if (!m) {
        api.v1.ui.toast(`External app "${appId}" is not loaded.`, { type: "warning" });
        await renderPhoneHome();
        return;
    }
    const adultOn = await readAdultContentEnabled();
    if (m.adultOnly === true && !adultOn) {
        api.v1.ui.toast("Adult content is disabled.", { type: "warning" });
        if (_currentScreen === `ext:${appId}`) await renderPhoneHome();
        return;
    }
    await notifyActiveExternalAppOnLeave(`ext:${appId}`);
    _currentScreen = `ext:${appId}`;
    _openExternalAppId = appId;
    _extLaunchWaiting = appId;
    if (_externalRenderCache.has(appId) && reason === "launch" && !m.skipCachedLaunchRender && !openParams) {
        await renderCachedExternalAppScreen(appId);
    }
    const snapshot = await buildExternalHostSnapshot();
    await sendToExternalScript(m.ownerScriptId, {
        type: "app:open",
        appId,
        reason,
        ...(openParams ? { params: openParams } : {}),
        context: snapshot
    });
}

async function sendExternalAppCommand(appId: string, command: string, params: Record<string, any> = {}): Promise<void> {
    const m = _externalApps.get(appId);
    if (!m) {
        api.v1.ui.toast(`External app "${appId}" is not loaded.`, { type: "warning" });
        return;
    }
    const adultOn = await readAdultContentEnabled();
    if (m.adultOnly === true && !adultOn) {
        api.v1.ui.toast("Adult content is disabled.", { type: "warning" });
        return;
    }
    const snapshot = await buildExternalHostSnapshot();
    await sendToExternalScript(m.ownerScriptId, {
        type: "app:command",
        appId,
        command,
        params,
        context: snapshot
    });
}

async function rerenderExternalPhoneApp(appId: string): Promise<void> {
    const m = _externalApps.get(appId);
    if (!m) {
        await renderPhoneHome();
        return;
    }
    const adultOn = await readAdultContentEnabled();
    if (m.adultOnly === true && !adultOn) {
        await renderPhoneHome();
        return;
    }
    if (_externalRenderCache.has(appId) && !m.skipCachedLaunchRender) {
        await renderCachedExternalAppScreen(appId);
    }
    const snapshot = await buildExternalHostSnapshot();
    await sendToExternalScript(m.ownerScriptId, {
        type: "app:open",
        appId,
        reason: "rerender",
        context: snapshot
    });
}

async function requestExternalAppSettings(appId: string, source: "status_bar" | "settings_apps"): Promise<void> {
    const m = _externalApps.get(appId);
    if (!m)
        return;
    const adultOn = await readAdultContentEnabled();
    if (m.adultOnly === true && !adultOn) {
        api.v1.ui.toast("Adult content is disabled.", { type: "warning" });
        return;
    }
    const snapshot = await buildExternalHostSnapshot();
    await sendToExternalScript(m.ownerScriptId, {
        type: "app:open-settings",
        appId,
        source,
        context: snapshot
    });
}

async function dispatchExternalAppBackgroundTick(appId: string, probabilityFactor: number, adultContentEnabled: boolean): Promise<void> {
    const m = _externalApps.get(appId);
    if (!m)
        return;
    const snapshot = await buildExternalHostSnapshot();
    await sendToExternalScript(m.ownerScriptId, {
        type: "app:background-tick",
        appId,
        probabilityFactor,
        adultContentEnabled,
        context: snapshot
    });
}

async function dispatchExternalAppPlayerActivityTick(
    appId: string,
    probabilityFactor: number,
    rate: number,
    eligibleContactIds: string[],
    adultContentEnabled: boolean
): Promise<void> {
    const m = _externalApps.get(appId);
    if (!m || !m.playerActivity)
        return;
    const state = await getChatState();
    const snapshot = await buildExternalHostSnapshot(appId);
    const activeChatContactId = isPhoneWindowClosed() ? null : getActiveChatScreenContactId();
    await sendToExternalScript(m.ownerScriptId, {
        type: "app:player-activity-tick",
        appId,
        probabilityFactor: probabilityFactor * (rate / 100),
        baseProbabilityFactor: probabilityFactor,
        activityRate: rate,
        adultContentEnabled,
        personaId: state.currentPersonaId,
        activeChatContactId,
        eligibleContactIds,
        context: snapshot
    });
}

async function collectExternalRoleplayLoreContext(participantIds: string[]): Promise<string> {
    const blocks: string[] = [];
    const added = new Set<string>();
    try {
        const mem = await api.v1.memory.get();
        if (mem?.trim())
            blocks.push(mem.trim());
    }
    catch { }
    try {
        const an = await api.v1.an.get();
        if (an?.trim())
            blocks.push(an.trim());
    }
    catch { }
    const includeAlwaysOn = await getConfigValue("include_always_on") !== false;
    const entries = await loreEntriesForContext();
    if (includeAlwaysOn) {
        for (const e of entries) {
            if (e.enabled === false)
                continue;
            const anyE = e as any;
            const isAlwaysOn = anyE.alwaysOn === true || anyE.forceActivation === true || anyE.insertionSettings?.alwaysOn === true;
            if (!isAlwaysOn || !e.id || added.has(e.id))
                continue;
            const text = (e.text || "").trim();
            if (!text)
                continue;
            blocks.push(`--- Context: ${e.displayName || e.id} ---\n${text}`);
            added.add(e.id);
        }
    }
    const state = await getChatState();
    const humanId = state.currentPersonaId;
    const ids = [...new Set([humanId, ...participantIds])];
    for (const id of ids) {
        if (!id || added.has(id))
            continue;
        const entry = entries.find(e => e.id === id);
        if (!entry)
            continue;
        const text = (entry.text || "").trim();
        if (!text)
            continue;
        blocks.push(`--- Character: ${entry.displayName || id} ---\n${text}`);
        added.add(id);
    }
    return blocks.join("\n\n");
}

