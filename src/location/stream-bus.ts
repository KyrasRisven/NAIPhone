// ── Location: stream bus ────────────────────────────────────────────────────
// 9.1.7: LIVE STREAMS IN THE LOCATION CHAT. A stream app (Streamr) pushes a small state of its
// active stream ("naiphone:stream:pushState") on each start, beat, edit and end. The host keeps the
// one active stream here, and checks whether the streamer is at the player's place with the same
// test as the Location Chat (areLocationsCoLocated). When they are together:
// - the Location Chat prompt gets a ## Active Livestream block,
// - Streamr beats show in the Location Chat (RPC syncStreamToLocationChat),
// - Location Chat messages go to Streamr ("naiphone:stream:inRoomEvent").
// Each mirrored message carries syncMeta, so neither side sends it back again.
type ActiveStreamChatLine = { authorName: string; kind: string; amount?: number; text: string };
type ActiveStreamState = {
    appId: string;
    scriptId: string;
    streamId: number;          // the stream's startedAt
    streamerId: string;
    streamerName: string;
    vtuberName: string;
    vtuberMode: "" | "full" | "hybrid";
    kayfabe: boolean;
    guestIds: string[];
    guestNames: string[];
    category: string;
    categoryLabel: string;
    isOneOnOne: boolean;
    title: string;
    viewers: number;
    spiciness: number;
    cameraRig: string;
    phoneCarryMode: string;
    backgroundTags: string;
    currentOutfit: string;
    goal: { label: string; currentCredits: number; targetCredits: number } | null;
    poll: { question: string; options: string[]; isOpen: boolean } | null;
    playerInFrame: "off_camera" | "on_camera";
    unseenBackgroundStart: boolean;
    endedByStreamer: boolean;
    // True when only the player may end the stream (Streamr setting). The ⟪STREAM_END⟫ marker is then off.
    playerEndsStream: boolean;
    // Streamr's "Sync with the Location Chat" setting. Off = no context block and no mirror.
    syncLocationChat: boolean;
    recentChat: ActiveStreamChatLine[];
    latestAction: string;
    latestSpeech: string;
    // 9.1.7: a stream that the player hosts. streamerId is then the persona, and the stream is
    // wherever the player is (see isStreamHereFor). The names are people in the room and on the call.
    isPlayerHost: boolean;
    micMuted: boolean;
    camPaused: boolean;
    onCameraNames: string[];
    offCameraNames: string[];
    remoteGuestNames: string[];
    // 9.1.7: a stranger who walked up to a public IRL stream (Streamr). Not a contact, and gone at the
    // stream end. The people in the room see the stranger too.
    encounter: { name: string; vibe: string; onCamera: boolean } | null;
    // 9.1.7: the streamer's mood (Streamr 1.17.0), 0 to 100. arousal is left out on a stream that is not adult.
    // Low composure means flustered. The block turns the numbers into words the people in the room can see.
    mood: { arousal?: number; composure: number; flags: string[] } | null;
    updatedAt: number;
};
const ACTIVE_STREAM_TEMP_KEY = "naiphone_active_stream_state";
let _activeStreamState: ActiveStreamState | null = null;
let _activeStreamHydrated = false;
// The last presence that the host sent, so a sync sends "naiphone:stream:presence" only on a change.
let _streamPresenceSent: { streamId: number; present: boolean; place: string } | null = null;

function _streamStr(v: any, max: number): string {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
}

function _streamNames(v: any): string[] {
    return (Array.isArray(v) ? v : []).map((x: any) => _streamStr(x, 80)).filter(Boolean).slice(0, 8);
}

function _normalizeActiveStreamState(scriptId: string, d: any): ActiveStreamState | null {
    if (!d || typeof d !== "object") return null;
    const streamerId = _streamStr(d.streamerId, 120);
    if (!streamerId) return null;
    const vt = String(d.vtuberMode || "");
    const goal = d.goal && typeof d.goal === "object"
        ? { label: _streamStr(d.goal.label, 120), currentCredits: Math.max(0, Number(d.goal.currentCredits) || 0), targetCredits: Math.max(0, Number(d.goal.targetCredits) || 0) }
        : null;
    const poll = d.poll && typeof d.poll === "object" && d.poll.question
        ? { question: _streamStr(d.poll.question, 160), options: (Array.isArray(d.poll.options) ? d.poll.options : []).map((o: any) => _streamStr(o, 60)).filter(Boolean).slice(0, 6), isOpen: d.poll.isOpen !== false }
        : null;
    return {
        appId: sanitizeExtAppId(d.appId) || "streamr",
        scriptId: _streamStr(d.scriptId || scriptId, 200),
        streamId: Number(d.streamId) || 0,
        streamerId,
        streamerName: _streamStr(d.streamerName, 80) || streamerId,
        vtuberName: _streamStr(d.vtuberName, 80),
        vtuberMode: vt === "full" || vt === "hybrid" ? vt : "",
        kayfabe: d.kayfabe === true,
        guestIds: (Array.isArray(d.guestIds) ? d.guestIds : []).map((x: any) => _streamStr(x, 120)).filter(Boolean).slice(0, 6),
        guestNames: (Array.isArray(d.guestNames) ? d.guestNames : []).map((x: any) => _streamStr(x, 80)).filter(Boolean).slice(0, 6),
        category: _streamStr(d.category, 40),
        categoryLabel: _streamStr(d.categoryLabel || d.category, 60),
        isOneOnOne: d.isOneOnOne === true,
        title: _streamStr(d.title, 120),
        viewers: Math.max(0, Math.trunc(Number(d.viewers) || 0)),
        spiciness: Math.max(0, Math.trunc(Number(d.spiciness) || 0)),
        cameraRig: d.cameraRig === "phone" ? "phone" : "webcam",
        phoneCarryMode: _streamStr(d.phoneCarryMode, 20),
        backgroundTags: _streamStr(d.backgroundTags, 300),
        currentOutfit: _streamStr(d.currentOutfit, 300),
        goal,
        poll,
        playerInFrame: d.playerInFrame === "on_camera" ? "on_camera" : "off_camera",
        unseenBackgroundStart: d.unseenBackgroundStart === true,
        endedByStreamer: d.endedByStreamer === true,
        playerEndsStream: d.playerEndsStream === true,
        syncLocationChat: d.syncLocationChat !== false,
        recentChat: (Array.isArray(d.recentChat) ? d.recentChat : []).slice(-6).map((c: any) => ({
            authorName: _streamStr(c?.authorName, 60), kind: _streamStr(c?.kind, 20),
            ...(Number(c?.amount) > 0 ? { amount: Math.trunc(Number(c.amount)) } : {}),
            text: _streamStr(c?.text, 220)
        })).filter((c: ActiveStreamChatLine) => c.text),
        latestAction: _streamStr(d.latestAction, 600),
        latestSpeech: _streamStr(d.latestSpeech, 600),
        isPlayerHost: d.isPlayerHost === true,
        micMuted: d.micMuted === true,
        camPaused: d.camPaused === true,
        onCameraNames: _streamNames(d.onCameraNames),
        offCameraNames: _streamNames(d.offCameraNames),
        remoteGuestNames: _streamNames(d.remoteGuestNames),
        encounter: d.encounter && typeof d.encounter === "object" && _streamStr(d.encounter.name, 60)
            ? { name: _streamStr(d.encounter.name, 60), vibe: _streamStr(d.encounter.vibe, 160), onCamera: d.encounter.onCamera === true }
            : null,
        mood: _normalizeStreamMood(d.mood),
        updatedAt: Date.now()
    };
}

function _normalizeStreamMood(m: any): ActiveStreamState["mood"] {
    if (!m || typeof m !== "object") return null;
    const num = (v: any): number | undefined => Number.isFinite(Number(v)) ? Math.max(0, Math.min(100, Math.round(Number(v)))) : undefined;
    const composure = num(m.composure);
    if (composure === undefined) return null;
    const arousal = num(m.arousal);
    const known = ["flustered", "breathless", "holding_back", "edging", "post_climax"];
    const flags = (Array.isArray(m.flags) ? m.flags : []).map((f: any) => _streamStr(f, 24)).filter((f: string) => known.includes(f)).slice(0, 5);
    return { ...(arousal !== undefined ? { arousal } : {}), composure, flags };
}

async function getActiveStreamState(): Promise<ActiveStreamState | null> {
    if (!_activeStreamHydrated) {
        _activeStreamHydrated = true;
        // 9.1.11: temp storage keeps text (tryTempStorageSet), so a reload lost the live stream.
        const saved = _tryParseObjectLikeStorageValue(await tryTempStorageGet(ACTIVE_STREAM_TEMP_KEY));
        if (saved && typeof saved === "object" && saved.streamerId && !_activeStreamState) {
            _activeStreamState = _normalizeActiveStreamState(String(saved.scriptId || ""), saved);
        }
    }
    return _activeStreamState;
}

async function upsertActiveStreamState(fromScriptId: string, data: any): Promise<void> {
    await getActiveStreamState();
    const next = _normalizeActiveStreamState(fromScriptId, data);
    if (!next) return;
    _activeStreamState = next;
    await tryTempStorageSet(ACTIVE_STREAM_TEMP_KEY, next);
    void notifyStreamPresence().catch(() => { });
    // The LIVE pill and the arrival line follow the new state.
    if (_currentScreen === LOCATION_CHAT_ID && !isGeneratingChat) {
        try { await renderChatWindow(LOCATION_CHAT_ID, false); } catch { }
    }
}

async function clearActiveStreamState(fromScriptId: string, data: any): Promise<void> {
    const cur = await getActiveStreamState();
    if (!cur) return;
    const appId = sanitizeExtAppId(data?.appId) || "";
    if (appId && cur.appId !== appId && cur.scriptId !== fromScriptId) return;
    _activeStreamState = null;
    _streamPresenceSent = null;
    await tryTempStorageSet(ACTIVE_STREAM_TEMP_KEY, null);
    if (_currentScreen === LOCATION_CHAT_ID && !isGeneratingChat) {
        try { await renderChatWindow(LOCATION_CHAT_ID, false); } catch { }
    }
}

// True when the streamer has their own place from the location app, and it is the player's place
// (and sub-zone). The same test as Location Chat members.
async function isStreamerCoLocated(streamerId: string, personaId: string): Promise<boolean> {
    if (!streamerId || !personaId || streamerId === personaId || !hasLocationProvider()) return false;
    if (!(await hasOwnLocationSnapshot(streamerId))) return false;
    const me = await resolveEffectiveLocation(personaId, { appId: "messenger", allowLiveQuery: false });
    if (me.source !== "provider" || !me.locationId || me.locationId.indexOf("travel:") === 0) return false;
    const them = await resolveEffectiveLocation(streamerId, { appId: "messenger", allowLiveQuery: false });
    return areLocationsCoLocated(me, them);
}

// 9.1.7: a stream that the player hosts, or a stream that the persona is about to host (the stream
// app asks before it starts). A contact's stream with this id is never one.
async function _isHostedStreamId(streamerId: string, personaId: string): Promise<boolean> {
    const s = await getActiveStreamState();
    return s && s.streamerId === streamerId ? s.isPlayerHost : streamerId === personaId;
}

// 9.1.7: true when the stream is at the player's place. A hosted stream is wherever the persona is
// (any place from the location app), and only while that persona plays.
// 9.1.9: never true when the player turned Hook D off for the stream app. The co-location test reads
// places as "messenger", so without this check the stream app still followed the location app.
async function isStreamHereFor(streamerId: string, personaId: string, appId: string): Promise<boolean> {
    if (await isHookDLocationDisabledForApp(appId)) return false;
    if (await _isHostedStreamId(streamerId, personaId)) return !!streamerId && streamerId === personaId && !!(await locationChatPlace()).id;
    return isStreamerCoLocated(streamerId, personaId);
}

async function getCoLocatedActiveStream(personaId?: string): Promise<ActiveStreamState | null> {
    const s = await getActiveStreamState();
    if (!s || s.endedByStreamer || !s.syncLocationChat) return null;
    const me = personaId || (await getChatState()).currentPersonaId;
    return (await isStreamHereFor(s.streamerId, me, s.appId)) ? s : null;
}

// The presence that the RPC getStreamPresence and the "naiphone:stream:presence" message send.
// 9.1.7: a hosted stream also gets the place id, its image tags and the people in the room, so the
// stream app can follow a move and offer the room as guests.
async function streamPresenceFor(streamerId: string, appId: string): Promise<Record<string, any>> {
    const st = await getChatState();
    const me = st.currentPersonaId;
    const present = await isStreamHereFor(streamerId, me, appId);
    const place = present ? await locationChatPlace() : null;
    const out: Record<string, any> = { present, personaId: me, personaName: await resolveDisplayName(me), placeName: place?.name || "", areaName: place?.area || "" };
    if (present && place && await _isHostedStreamId(streamerId, me)) {
        const g = st.contacts.find(c => c.lorebookId === LOCATION_CHAT_ID);
        const ids = (g?.memberIds || []).filter(id => id && id !== me);
        out.locationId = place.id;
        out.placeTags = String(place.loc?.v5Tags || "").slice(0, 300);
        out.roomMembers = ids.slice(0, 8).map(id => ({ id, name: st.contacts.find(c => c.lorebookId === id)?.displayName || id }));
    }
    return out;
}

async function notifyStreamPresence(force = false): Promise<void> {
    const s = await getActiveStreamState();
    if (!s || !s.scriptId) return;
    const p = s.endedByStreamer ? { present: false } as Record<string, any> : await streamPresenceFor(s.streamerId, s.appId);
    // A hosted stream also learns when people come or go.
    const placeKey = p.present ? `${p.placeName}|${p.areaName}|${p.locationId || ""}|${(p.roomMembers || []).map((m: any) => m.id).join(",")}` : `|${p.personaId || ""}`;
    if (!force && _streamPresenceSent && _streamPresenceSent.streamId === s.streamId
        && _streamPresenceSent.present === p.present && _streamPresenceSent.place === placeKey) return;
    _streamPresenceSent = { streamId: s.streamId, present: p.present, place: placeKey };
    await _sendDirectHookMessage(s.scriptId, { type: "naiphone:stream:presence", appId: s.appId, streamId: s.streamId, streamerId: s.streamerId, ...p });
}

// 9.1.7: one line about the stranger with the stream (a public IRL encounter).
function _streamEncounterLine(e: { name: string; vibe: string; onCamera: boolean }, personaName: string): string {
    return `A stranger, ${e.name}, came up to the stream here${e.vibe ? ` (${e.vibe})` : ""}. ${e.name} is ${e.onCamera ? "in view of the camera" : "off camera"}, and ${personaName} does not know ${e.name}.`;
}

// 9.1.7: what the people in the room can see of the streamer's mood, or "" when the streamer looks calm.
function _streamMoodLine(m: ActiveStreamState["mood"], who: string, isPlayerHost = false): string {
    if (!m) return "";
    const signs: string[] = [];
    const a = m.arousal;
    if (typeof a === "number" && a >= 76) signs.push("deeply flushed", "short of breath", "trembling");
    else if (typeof a === "number" && a >= 51) signs.push("flushed", "a little sweaty");
    else if (typeof a === "number" && a >= 25) signs.push("lightly flushed");
    if (m.composure <= 25) signs.push("badly flustered");
    else if (m.composure <= 50 || m.flags.includes("flustered")) signs.push("flustered");
    if (m.flags.includes("breathless") && !signs.includes("short of breath")) signs.push("breathless");
    if (m.flags.includes("holding_back")) signs.push("holding something back");
    if (m.flags.includes("post_climax")) signs.push("spent and catching their breath");
    if (!signs.length) return "";
    return isPlayerHost
        ? `${who} looks ${signs.join(", ")} right now. React to ${who}'s visible state without overriding or resetting it.`
        : `${who} looks ${signs.join(", ")} right now. Keep this state rather than resetting ${who} to calm.`;
}

// The ## Active Livestream block for a chat in person. About 150 to 250 tokens.
// 9.1.7: the block for a stream that the player hosts. The people in the room know who is on camera
// and whether the mic carries their words.
function buildHostedStreamContextBlock(s: ActiveStreamState, personaName: string): string {
    const avatar = s.vtuberMode && s.vtuberName ? s.vtuberName : "";
    const audience = s.isOneOnOne ? "a private 1-on-1 stream" : `${s.viewers.toLocaleString()} viewers`;
    const lines: string[] = [];
    lines.push(`${personaName} is live-streaming right now${avatar ? ` as the VTuber avatar ${avatar}` : ""}: "${s.title || "Live Stream"}" (${s.categoryLabel || s.category}, ${audience}).`);
    lines.push(s.cameraRig === "phone" ? `${personaName} streams from a phone.` : `A webcam on ${personaName}'s desk streams the setup.`);
    if (s.camPaused) lines.push("The camera is paused. Viewers see a standby screen.");
    else if (s.vtuberMode === "full") lines.push(`Viewers see only the avatar ${avatar || "on the screen"}. They never see the room or the people in it.`);
    else lines.push(`On camera: ${[personaName, ...s.onCameraNames].join(", ")}.`);
    if (s.offCameraNames.length) lines.push(`In the room but off camera: ${s.offCameraNames.join(", ")}. Viewers cannot see them.`);
    if (s.remoteGuestNames.length) lines.push(`On a call with the stream (not in the room): ${s.remoteGuestNames.join(", ")}.`);
    if (s.encounter) lines.push(_streamEncounterLine(s.encounter, personaName));
    const hostMood = _streamMoodLine(s.mood, personaName, true);
    if (hostMood) lines.push(hostMood);
    lines.push(s.micMuted
        ? `${personaName}'s mic is muted. The stream cannot hear anything said in the room.`
        : `${personaName}'s mic is live. Anything said out loud in the room goes out on the stream.`);
    if (avatar && s.kayfabe) lines.push(`${personaName} keeps the avatar's identity secret. Near a live mic, people in the room say "${avatar}", never the real name ${personaName}.`);
    if (s.goal && s.goal.targetCredits > 0) lines.push(`Tip goal: "${s.goal.label}" (${s.goal.currentCredits}/${s.goal.targetCredits} Cr).`);
    const chat = s.recentChat.filter(c => c.kind !== "system").slice(-6);
    if (chat.length) {
        lines.push("Live chat on the screen:");
        for (const c of chat) lines.push(`- ${c.authorName}${c.amount ? ` (Superchat, ${c.amount} Cr)` : ""}: ${c.text}`);
    }
    return `## Active Livestream\n${lines.join("\n")}`;
}

function buildActiveStreamContextBlock(s: ActiveStreamState, personaName: string, allowEndMarker: boolean): string {
    if (s.isPlayerHost) return buildHostedStreamContextBlock(s, personaName);
    const who = s.streamerName;
    const avatar = s.vtuberMode && s.vtuberName ? s.vtuberName : "";
    const guests = s.guestNames.length ? ` with ${s.guestNames.join(", ")} on camera as guest${s.guestNames.length > 1 ? "s" : ""}` : "";
    const audience = s.isOneOnOne ? "a private 1-on-1 stream with no public audience" : `${s.viewers.toLocaleString()} viewers`;
    const lines: string[] = [];
    lines.push(`${who} is live-streaming right now${avatar ? ` as the VTuber avatar ${avatar}` : ""}${guests}: "${s.title || "Live Stream"}" (${s.categoryLabel || s.category}, ${audience}).`);
    lines.push(s.cameraRig === "phone"
        ? (s.phoneCarryMode === "carrying" ? `${who} holds the phone that streams.` : "The phone that streams is set down on a stand.")
        : "A webcam on the desk streams the setup.");
    lines.push(s.playerInFrame === "on_camera"
        ? `${personaName} is in view of the camera, so viewers can see ${personaName}.`
        : `${personaName} is nearby but off camera. Viewers cannot see ${personaName}.`);
    if (s.encounter) lines.push(_streamEncounterLine(s.encounter, personaName));
    const mood = _streamMoodLine(s.mood, who, false);
    if (mood) lines.push(mood);
    if (s.goal && s.goal.targetCredits > 0) lines.push(`Tip goal: "${s.goal.label}" (${s.goal.currentCredits}/${s.goal.targetCredits} Cr).`);
    if (s.poll && s.poll.isOpen) lines.push(`Open poll: "${s.poll.question}" (${s.poll.options.join(" / ")}).`);
    if (s.latestAction) lines.push(`Last moment on stream: ${s.latestAction.slice(0, 260)}`);
    if (s.latestSpeech) lines.push(`${who} last said on the mic: "${s.latestSpeech.slice(0, 220)}"`);
    const chat = s.recentChat.filter(c => c.kind !== "system").slice(-5);
    if (chat.length) {
        lines.push("Live chat on the screen:");
        for (const c of chat) lines.push(`- ${c.authorName}${c.amount ? ` (Superchat, ${c.amount} Cr)` : ""}: ${c.text}`);
    }
    lines.push(`${who} is broadcasting, so ${who} splits attention between the live viewers and the people in the room. The mic is live: anything said out loud near it goes out on the stream. Anything in view of the camera shows on the stream.`);
    if (s.vtuberMode === "full") {
        lines.push(`Viewers see only the avatar ${avatar || "on the screen"} and hear the mic. They cannot see the room or ${personaName}. ${personaName} sees the real ${who} at the setup. A real name said out loud near the live mic can leak on the stream.`);
    }
    if (allowEndMarker) lines.push(`If ${who} ends the stream in this reply, add ⟪STREAM_END⟫ at the very end of the reply.`);
    return `## Active Livestream\n${lines.join("\n")}`;
}

// The stream block for a chat, or "" when none fits. The Location Chat always qualifies. A chat in
// person with the streamer or a guest qualifies too.
async function activeStreamBlockForChat(contactId: string, inPerson: boolean, personaId: string, personaName: string): Promise<string> {
    if (contactId !== LOCATION_CHAT_ID && !inPerson) return "";
    const s = await getCoLocatedActiveStream(personaId);
    if (!s) return "";
    // 9.1.7: with a hosted stream, everyone in person with the player is in the room.
    if (s.isPlayerHost) return buildHostedStreamContextBlock(s, personaName);
    if (contactId !== LOCATION_CHAT_ID && contactId !== s.streamerId && s.guestIds.indexOf(contactId) < 0) return "";
    const allowEnd = !s.playerEndsStream && (contactId === LOCATION_CHAT_ID || contactId === s.streamerId);
    return buildActiveStreamContextBlock(s, personaName, allowEnd);
}

// Sends Location Chat messages to the stream app. Mirrored stream lines (syncMeta) and system lines stay out.
async function emitLocationChatToStreamr(contactId: string, msgs: (ChatMessage | null | undefined)[]): Promise<void> {
    try {
        if (contactId !== LOCATION_CHAT_ID) return;
        const list = msgs.filter((m): m is ChatMessage => !!m && !m.syncMeta && !!String(m.text || "").trim());
        if (!list.length) return;
        const st = await getChatState();
        const s = await getCoLocatedActiveStream(st.currentPersonaId);
        if (!s) return;
        const tid = getThreadId(st.currentPersonaId, LOCATION_CHAT_ID, true);
        const g = st.contacts.find(c => c.lorebookId === LOCATION_CHAT_ID);
        const presentIds = (g?.memberIds || []).filter(id => id !== st.currentPersonaId);
        const personaName = await resolveDisplayName(st.currentPersonaId);
        const nameOf = (id: string) => st.contacts.find(c => c.lorebookId === id)?.displayName || id;
        const events: any[] = [];
        for (const m of list) {
            if (m.senderId === SYSTEM_ID && !m.blurb) continue;
            const src = m.blurb ? String(m.blurb.source || "Narration") : "";
            const isPlayer = m.blurb ? src === personaName || src === nameOf(st.currentPersonaId) : m.senderId === st.currentPersonaId;
            const isStreamer = m.blurb ? src === s.streamerName : m.senderId === s.streamerId;
            const text = stripImagePromptsForNoImages(String(m.text || "")).replace(/\s+/g, " ").trim().slice(0, 600);
            if (!text) continue;
            events.push({
                eventId: m.id,
                threadId: tid,
                senderId: m.blurb ? (isPlayer ? st.currentPersonaId : isStreamer ? s.streamerId : SYSTEM_ID) : m.senderId,
                senderName: m.blurb ? (src === "Narration" ? "Narration" : src) : (m.senderId === st.currentPersonaId ? personaName : (m.senderNameFallback || nameOf(m.senderId))),
                isPlayer,
                isStreamer,
                kind: m.blurb ? "blurb" : "speech",
                text,
                displayTime: m.displayTime || "",
                timestamp: m.timestamp,
                presentIds
            });
        }
        if (!events.length) return;
        await _sendDirectHookMessage(s.scriptId, { type: "naiphone:stream:inRoomEvent", appId: s.appId, streamId: s.streamId, events });
    } catch { }
}

// Messages that left the Location Chat (delete, rewind, retry). The stream app drops them from its feed.
async function emitInRoomRevert(contactId: string, msgIds: string[]): Promise<void> {
    try {
        if (contactId !== LOCATION_CHAT_ID || !msgIds.length) return;
        const s = await getActiveStreamState();
        if (!s) return;
        await _sendDirectHookMessage(s.scriptId, { type: "naiphone:stream:inRoomRevert", appId: s.appId, streamId: s.streamId, msgIds: msgIds.slice(0, 200) });
    } catch { }
}

async function emitInRoomEdit(contactId: string, msgId: string, text: string): Promise<void> {
    try {
        if (contactId !== LOCATION_CHAT_ID || !msgId) return;
        const s = await getActiveStreamState();
        if (!s) return;
        await _sendDirectHookMessage(s.scriptId, { type: "naiphone:stream:inRoomEdit", appId: s.appId, streamId: s.streamId, msgId, text: stripImagePromptsForNoImages(text).replace(/\s+/g, " ").trim().slice(0, 600) });
    } catch { }
}

// The streamer ended the stream in a Location Chat reply (⟪STREAM_END⟫).
async function emitStreamSignOff(senderId: string, text: string): Promise<void> {
    try {
        const s = await getActiveStreamState();
        if (!s || s.endedByStreamer || s.playerEndsStream || senderId !== s.streamerId) return;
        await _sendDirectHookMessage(s.scriptId, { type: "naiphone:stream:signOff", appId: s.appId, streamId: s.streamId, text: stripImagePromptsForNoImages(text).replace(/\s+/g, " ").trim().slice(0, 400) });
    } catch { }
}

// RPC syncStreamToLocationChat: writes one stream beat into the Location Chat. It never starts a
// reply, never queues the outfit sync and never moves the clock: the stream app does those itself.
async function syncStreamToLocationChat(fromScriptId: string, p: any): Promise<{ synced: boolean; reason?: string; added?: number }> {
    // 9.1.9: also with Hook D off for Messenger, where the Location Chat is hidden.
    if (!(await locationChatAvailable())) return { synced: false, reason: "no_location_app" };
    const streamerId = _streamStr(p.streamerId, 120);
    const beatId = _streamStr(p.beatId, 80);
    if (!streamerId || !beatId) return { synced: false, reason: "bad_params" };
    // 9.1.9: the calling app, for its Hook D switch.
    const callerAppId = extAppIdForScript(fromScriptId);
    await syncLocationChat();
    const st0 = await getChatState();
    if (!(await isStreamHereFor(streamerId, st0.currentPersonaId, callerAppId || sanitizeExtAppId(p.appId) || "streamr"))) return { synced: false, reason: "not_colocated" };
    const st = await getChatState();
    if (!st.contacts.some(c => c.lorebookId === LOCATION_CHAT_ID)) return { synced: false, reason: "no_location_chat" };
    const tid = getThreadId(st.currentPersonaId, LOCATION_CHAT_ID, true);
    const hist = st.threads[tid] || [];
    const appId = callerAppId;
    const meta = { origin: appId || sanitizeExtAppId(p.appId) || "streamr", streamId: Number(p.streamId) || 0, beatId };
    const displayTime = st.virtualClock.enabled ? formatClockTime(st.virtualClock) : undefined;
    const out: ChatMessage[] = [];
    const add = (m: Partial<ChatMessage> & { senderId: string; text: string }) => out.push({ id: api.v1.uuid(), timestamp: Date.now(), displayTime, syncMeta: meta, ...m });
    const name = _streamStr(p.vtuberName, 80) && p.kayfabe === true ? _streamStr(p.vtuberName, 80) : (_streamStr(p.streamerName, 80) || streamerId);
    const notice = _streamStr(p.systemNotice, 300);
    const action = _streamStr(p.action, 900);
    // 9.1.10: speech in the room is said out loud, so a stream's emoji do not reach the Location Chat.
    const speech = enforceTextRules(_streamStr(p.speech, 900), { emoji: "never" });
    const highlight = _streamStr(p.chatHighlight, 300);
    const closing = _streamStr(p.closingNotice, 300);
    if (notice) add({ senderId: SYSTEM_ID, text: `[ \u{1F4FA} ${notice} ]` });
    if (action) add({ senderId: SYSTEM_ID, text: action, blurb: { source: `${name} · Live` } });
    if (speech) add({ senderId: streamerId, text: speech });
    // 9.1.7: more narration lines, such as a guest's action or a remote guest on the call. They go before
    // the guests' speech, so a guest acts and then speaks.
    for (const b of (Array.isArray(p.blurbs) ? p.blurbs : []).slice(0, 6)) {
        const bs = _streamStr(b?.source, 80);
        const bt = _streamStr(b?.text, 600);
        if (bs && bt) add({ senderId: SYSTEM_ID, text: bt, blurb: { source: bs } });
    }
    for (const gs of (Array.isArray(p.guestSpeakers) ? p.guestSpeakers : []).slice(0, 4)) {
        const gid = _streamStr(gs?.id, 120);
        const gt = enforceTextRules(_streamStr(gs?.text, 600), { emoji: "never" });
        if (gid && gt && st.contacts.some(c => c.lorebookId === gid)) add({ senderId: gid, text: gt });
    }
    if (highlight) add({ senderId: SYSTEM_ID, text: `[ \u{1F4FA} On stream: ${highlight} ]` });
    if (closing) add({ senderId: SYSTEM_ID, text: `[ \u{1F4FA} ${closing} ]` });
    if (!out.length) return { synced: false, reason: "empty" };
    // The same beat again (a retry) replaces its old lines where they were.
    const at = hist.findIndex(m => !!m.syncMeta && m.syncMeta.beatId === beatId);
    const kept = hist.filter(m => !(m.syncMeta && m.syncMeta.beatId === beatId));
    if (at >= 0) kept.splice(Math.min(at, kept.length), 0, ...out);
    else kept.push(...out);
    st.threads[tid] = kept;
    await saveChatState(st, { fastPath: true });
    const _cache = await getAppCache();
    if (!_cache.chat_sim_force_scroll_bottom) _cache.chat_sim_force_scroll_bottom = {};
    _cache.chat_sim_force_scroll_bottom[LOCATION_CHAT_ID] = true;
    await saveAppCache(_cache);
    if (_currentScreen === LOCATION_CHAT_ID && !isGeneratingChat) {
        try { await renderChatWindow(LOCATION_CHAT_ID, false); } catch { }
    }
    return { synced: true, added: out.length };
}

// RPC removeSyncedThreadMessages: a stream rewind takes its mirrored lines out of the Location Chat.
async function removeSyncedThreadMessages(p: any): Promise<{ removed: number }> {
    const contactId = _streamStr(p.contactId, 120) || LOCATION_CHAT_ID;
    const beatId = _streamStr(p.beatId, 80);
    const streamId = Number(p.streamId) || 0;
    if (!beatId && !streamId) return { removed: 0 };
    const st = await getChatState();
    const c = st.contacts.find(x => x.lorebookId === contactId);
    if (!c) return { removed: 0 };
    const tid = getThreadId(st.currentPersonaId, contactId, !!c.isGroup);
    const hist = st.threads[tid] || [];
    const keep = hist.filter(m => !(m.syncMeta && (beatId ? m.syncMeta.beatId === beatId : m.syncMeta.streamId === streamId)));
    const removed = hist.length - keep.length;
    if (!removed) return { removed: 0 };
    st.threads[tid] = keep;
    await saveChatState(st, { fastPath: true });
    if (_currentScreen === contactId && !isGeneratingChat) {
        try { await renderChatWindow(contactId, false); } catch { }
    }
    return { removed };
}

// The LIVE pill under the Location Chat header. It opens the stream app.
async function buildLocationChatLivePill(personaId: string): Promise<UIPart | null> {
    const s = await getCoLocatedActiveStream(personaId);
    if (!s || !_externalApps.has(s.appId)) return null;
    const shown = s.vtuberMode === "full" && s.vtuberName ? `${s.streamerName} (${s.vtuberName})` : s.streamerName;
    // 9.1.7: the player's own stream.
    const hostText = `\u{1F534} YOU ARE LIVE (${s.viewers.toLocaleString()})${s.micMuted ? " \u00b7 \u{1F507} muted" : ""}${s.camPaused ? " \u00b7 \u23F8 BRB" : ""}${s.title ? ` — ${s.title}` : ""}`;
    return api.v1.ui.part.button({
        id: "chat-sim-live-pill",
        text: s.isPlayerHost ? hostText : `\u{1F534} LIVE: ${shown}${s.title ? ` — ${s.title}` : ""}`,
        style: { width: "100%", margin: "2px 0 0", padding: "3px 8px", fontSize: "0.72em", textAlign: "left", background: "rgba(225,29,72,0.16)", border: "1px solid rgba(225,29,72,0.45)", borderRadius: "8px",
            whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "block", minHeight: "0", lineHeight: "1.5" },
        callback: async () => { await launchExternalPhoneApp(s.appId, "launch"); }
    });
}
