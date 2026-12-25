// ── Messenger: group turn-taking ────────────────────────────────────────────
//
// The model used to be asked "choose one of these members", and it liked to
// choose whoever had just spoken, so a character answered themselves. Now the
// script decides when the last message came from a group member:
//   - never the member who just spoke (if anyone else is available)
//   - whoever that message names, if it names someone
//   - otherwise someone who has been quiet, weighted over recent speakers
// After the player speaks the model still chooses, unless a member is named.
// 9.1.11: the members that can speak now: online, with a contact, and not the player.
async function groupMembersWhoCanReply(state: ChatStorage, group: ChatContact): Promise<string[]> {
    const online = await getEffectiveOnlineState(group);
    if (online.contactOffline) return [];
    return (group.memberIds || []).filter(id => id !== state.currentPersonaId && online.memberOffline[id] !== true
        && state.contacts.some(c => c.lorebookId === id) && !isDeletedContact(state, id)
        && canActInTimeHold(id));   // 9.1.12: and not frozen in time
}

async function pickGroupSpeakerId(contactId: string, userMessage: string | null): Promise<string | null> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || !contact.isGroup) return null;
    const me = state.currentPersonaId;
    const members = await groupMembersWhoCanReply(state, contact);
    // 9.1.12: while time is held the model must not choose, or it could pick somebody frozen.
    if (members.length < 2) return _timeHold ? members[0] || null : null;

    const log = (state.threads[getThreadId(me, contactId, true)] || [])
        .filter(m => m.senderId !== SYSTEM_ID && m.senderId !== "system");
    const last = log.length ? log[log.length - 1] : null;
    const lastIsMember = !userMessage && !!last && members.indexOf(last.senderId) !== -1;
    const lastText = userMessage || (last ? String(getActiveMsgText(last) || "") : "");

    const candidates = lastIsMember ? members.filter(id => id !== (last as ChatMessage).senderId) : members;
    if (!candidates.length) return null;

    // Named in the last message?
    // 9.1.11: the cleaned name too, so that "The" names nobody and "🌸 Lily" is found.
    const plain = stripImagePromptsForNoImages(lastText);
    let named: string | null = null, namedAt = Infinity;
    for (const id of candidates) {
        const c = state.contacts.find(x => x.lorebookId === id);
        const at = nameIndexIn(plain, String((c && c.displayName) || ""));
        if (at !== -1 && at < namedAt) { named = id; namedAt = at; }
    }
    if (named) return named;
    if (!lastIsMember && _timeHold) return candidates[api.v1.random.int(0, candidates.length - 1)];
    if (!lastIsMember) return null;             // player spoke: let the model read the room
    if (candidates.length === 1) return candidates[0];

    const recent = log.slice(-4).map(m => m.senderId);
    const weighted: string[] = [];
    for (const id of candidates) {
        const w = recent.indexOf(id) === -1 ? 3 : 1;
        for (let i = 0; i < w; i++) weighted.push(id);
    }
    return weighted[api.v1.random.int(0, weighted.length - 1)];
}

// 9.1.12: optional two-step safe mode (Settings › Chats › Defaults › groupTwoStepSpeaker).
// Makes one short AI call to pick the next group speaker on open-speaker turns, then falls
// back to the weighted picker if the answer is empty, invalid, or names the player.
async function pickGroupSpeakerWithAI(contactId: string): Promise<string | null> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || !contact.isGroup) return null;
    const me = state.currentPersonaId;
    const members = await groupMembersWhoCanReply(state, contact);
    if (members.length === 0) return null;
    if (members.length === 1) return members[0];

    const log = (state.threads[getThreadId(me, contactId, true)] || [])
        .filter(m => m && m.senderId !== SYSTEM_ID && m.senderId !== "system");
    const recentIds = log.slice(-4).map(m => m.senderId);
    const pickWeightedFallback = (): string => {
        const weighted: string[] = [];
        for (const id of members) {
            const w = recentIds.indexOf(id) === -1 ? 3 : 1;
            for (let i = 0; i < w; i++) weighted.push(id);
        }
        return weighted[api.v1.random.int(0, weighted.length - 1)];
    };

    const nameOf = (id: string): string => {
        const c = state.contacts.find(x => x.lorebookId === id);
        return String((c && c.displayName) || id).trim();
    };
    const personaName = (await resolveDisplayName(me) || "Player").trim();
    let loreEntries: any[] = [];
    try { loreEntries = await getLorebookEntriesBrief(); } catch { }

    const candidates = members.map(id => {
        const name = nameOf(id);
        const shortName = (cleanNameForContext(name) || name).trim();
        const entry = loreEntries.find((e: any) => e && e.id === id);
        const rawBio = String((entry && entry.text) || "").replace(/\s+/g, " ").trim();
        const bio = rawBio.length > 120 ? `${rawBio.slice(0, 117).trim()}...` : rawBio;
        return { id, name, shortName, bio };
    });

    const transcriptLines: string[] = [];
    const tail = (state.threads[getThreadId(me, contactId, true)] || []).slice(-10);
    for (const m of tail) {
        if (!m) continue;
        const body = stripImagePromptsForNoImages(String(getActiveMsgText(m) || m.text || "")).replace(/\s+/g, " ").trim();
        if (!body) continue;
        if (m.senderId === SYSTEM_ID || m.senderId === "system") {
            transcriptLines.push(`[${body.slice(0, 180)}]`);
        } else {
            const spk = m.senderId === me ? personaName : nameOf(m.senderId);
            transcriptLines.push(`${spk}: ${body.slice(0, 180)}`);
        }
    }

    const prompt = [
        `Group chat: "${contact.displayName || "Group"}"`,
        `[ AVAILABLE MEMBERS ]\n${candidates.map(c => c.bio ? `- ${c.name}: ${c.bio}` : `- ${c.name}`).join("\n")}`,
        transcriptLines.length ? `[ RECENT MESSAGES ]\n${transcriptLines.join("\n")}` : "",
        `[ TASK ]\nPick the ONE character from the list above who is most likely to reply next in "${contact.displayName || "Group"}". Never pick ${personaName}. Output ONLY that character's exact name, nothing else.`
    ].filter(Boolean).join("\n\n");

    try {
        const gp = await getEffectiveGenParams();
        const rawAnswer = await generateShortAnswer(
            [{ role: "user", content: prompt }],
            { ...gp, temperature: 0.3 },
            40,
            "Group speaker"
        );
        const firstLine = String(rawAnswer || "")
            .split(/\r?\n/)
            .map(l => l.trim())
            .find(Boolean) || "";
        const cleaned = firstLine
            .replace(/^[\s【\["'*]+/, "")
            .replace(/[\s】\]"'*:：.]+$/, "")
            .trim();
        const cleanedLower = cleaned.toLowerCase();
        const personaLower = personaName.toLowerCase();
        const personaShort = (cleanNameForContext(personaName) || personaName).trim().toLowerCase();

        if (!cleaned || cleanedLower === "player" || cleanedLower === personaLower || cleanedLower === personaShort) {
            const fbId = pickWeightedFallback();
            api.v1.log(`[Group] two-step speaker fell back to ${nameOf(fbId)} (raw: "${firstLine.slice(0, 80)}")`);
            return fbId;
        }

        // 1. Exact case-insensitive match on full or cleaned name
        let matched = candidates.find(c =>
            c.name.toLowerCase() === cleanedLower || c.shortName.toLowerCase() === cleanedLower
        ) || null;

        // 2. Unambiguous single first-word match on cleaned name
        if (!matched) {
            const firstWord = (cleanedLower.split(/\s+/)[0] || "").trim();
            if (firstWord.length >= 2) {
                const hits = candidates.filter(c => {
                    const cf = (c.shortName.toLowerCase().split(/\s+/)[0] || "").trim();
                    return cf && cf === firstWord;
                });
                if (hits.length === 1) matched = hits[0];
            }
        }

        // 3. Earliest nameIndexIn match across the answer text
        if (!matched) {
            let bestAt = Infinity;
            for (const c of candidates) {
                const at = nameIndexIn(cleaned, c.name);
                if (at !== -1 && at < bestAt) {
                    bestAt = at;
                    matched = c;
                }
            }
        }

        if (matched) {
            api.v1.log(`[Group] two-step speaker: ${matched.name}`);
            return matched.id;
        }
        const fbId = pickWeightedFallback();
        api.v1.log(`[Group] two-step speaker fell back to ${nameOf(fbId)} (raw: "${firstLine.slice(0, 80)}")`);
        return fbId;
    } catch (e) {
        const fbId = pickWeightedFallback();
        api.v1.log(`[Group] two-step speaker failed, fell back to ${nameOf(fbId)}: ${String((e as any)?.message || e)}`);
        return fbId;
    }
}

// 9.1.11: where a text names this character, or -1. A letter next to the name, in any alphabet,
// means that the name is only a part of another word. A name of two letters needs its capital.
function nameIndexIn(text: string, displayName: string): number {
    const clean = cleanNameForContext(displayName) || "";
    const words = clean.split(/\s+/);
    const names = [displayName.trim(), clean, ...(words.length > 1 && NAME_LEAD_RE.test(words[0].replace(/\.$/, "")) ? [words[1]] : [])];
    const isLetter = (ch: string) => !!ch && (/[0-9\u0590-\u0E7F]/.test(ch) || ch.toLowerCase() !== ch.toUpperCase());
    let best = -1;
    for (const n of names) {
        if (n.length < 2) continue;
        const hay = n.length < 3 ? text : text.toLowerCase(), needle = n.length < 3 ? n : n.toLowerCase();
        for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
            if (isLetter(hay[i - 1] || "") || isLetter(hay[i + needle.length] || "")) continue;
            if (best === -1 || i < best) best = i;
            break;
        }
    }
    return best;
}

// 8.49.0: a member picked to answer the next message you send (per group).
const _queuedGroupSpeaker: Record<string, string> = {};

// "Who talks next?" for group chats: pick a member and they reply now, or
// (8.49.0) have them be the one who answers your next message.
async function openGroupNextSpeakerModal(contactId: string): Promise<void> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact || !contact.isGroup) return;
    const online = await getEffectiveOnlineState(contact);
    // Online members only: an offline member cannot be made to speak. Tap their
    // name in the strip to bring them back first.
    const members = (contact.memberIds || []).filter(id => id !== state.currentPersonaId
        && online.memberOffline[id] !== true
        && state.contacts.some(c => c.lorebookId === id) && !isDeletedContact(state, id));
    let handle: any = null;
    const speak = (id: string | null) => async () => {
        if (anyGenerationInProgress()) { api.v1.ui.toast("Wait for the current generation to finish.", { type: "warning" }); return; }
        try { await handle?.close(); } catch {}
        if (id) _forcedGenSenderId = id;
        await generateChatReply(contactId, null);
    };
    const queueFor = (id: string | null) => async () => {
        try { await handle?.close(); } catch {}
        if (id) {
            _queuedGroupSpeaker[contactId] = id;
            const n = state.contacts.find(x => x.lorebookId === id)?.displayName || "They";
            api.v1.ui.toast(`${n} will answer your next message.`, { type: "info" });
        } else {
            delete _queuedGroupSpeaker[contactId];
            api.v1.ui.toast("Next reply: anyone.", { type: "info" });
        }
        await renderChatWindow(contactId, false);
    };
    const _queued = _queuedGroupSpeaker[contactId];
    const _queuedName = _queued ? (state.contacts.find(x => x.lorebookId === _queued)?.displayName || "") : "";
    const _multiEnabled = isGroupMultiReplyEnabled(contact, await getPrefs());
    const content: any[] = [
        ...(!isEavesdropThread(contact) ? [api.v1.ui.part.box({
            style: { margin: "0 0 6px", padding: "0", border: "none", background: "transparent" },
            content: [api.v1.ui.part.checkboxInput({
                label: "Multiple members can reply at once",
                initialValue: _multiEnabled,
                style: { margin: "0", border: "none", background: "transparent" },
                onChange: async (v: boolean) => {
                    const st = await getChatState();
                    const c = st.contacts.find(x => x.lorebookId === contactId);
                    if (!c) return;
                    c.groupMultiReply = v === true;
                    await saveChatState(st);
                    api.v1.ui.toast(c.groupMultiReply ? "Multiple members can now reply in one turn." : "Back to one member per turn.", { type: "info" });
                    await renderChatWindow(contactId, false);
                }
            })]
        })] : []),
        api.v1.ui.part.text({ text: "Now: they reply right away. Next: they answer the next message you send. A Director whisper, if set, applies.", style: { fontSize: "0.78em", opacity: "0.7", margin: "0 0 6px" } })
    ];
    if (_queuedName) content.push(api.v1.ui.part.text({ text: `Answering your next message: ${_queuedName}`, style: { fontSize: "0.8em", color: "orange", margin: "0 0 6px" } }));
    for (const id of members) {
        const c = state.contacts.find(x => x.lorebookId === id) as ChatContact;
        content.push(api.v1.ui.part.row({
            style: { gap: "4px", width: "100%", margin: "1px 0", alignItems: "center" },
            content: [
                api.v1.ui.part.text({ text: (id === _queued ? "\u25B6 " : "") + c.displayName, style: { flex: "1", fontSize: "0.9em", margin: "0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }),
                api.v1.ui.part.button({ text: "Now", style: { margin: "0", padding: "4px 10px" }, callback: speak(id) }),
                api.v1.ui.part.button({ text: "Next", style: { margin: "0", padding: "4px 10px" }, callback: queueFor(id) })
            ]
        }));
    }
    if (!members.length) content.push(api.v1.ui.part.text({ text: "Everyone is offline. Tap a name in the strip to bring them back.", style: { fontSize: "0.8em", opacity: "0.8" } }));
    content.push(api.v1.ui.part.row({
        style: { gap: "4px", width: "100%", margin: "6px 0 0" },
        content: [
            api.v1.ui.part.button({ text: "Anyone, now", style: { flex: "1", margin: "0", opacity: "0.85" }, callback: speak(null) }),
            ...(_queued ? [api.v1.ui.part.button({ text: "Clear Next", style: { flex: "1", margin: "0", opacity: "0.85" }, callback: queueFor(null) })] : [])
        ]
    }));
    handle = await navModalOpen({ title: "Who talks next?", size: "small", content });
}

