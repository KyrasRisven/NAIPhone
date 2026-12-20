// ============================================================================
// Roleplay: scene card
// 8.66.0: SCENE CARD. What is true right now in a roleplay chat: where you
// are, who is there, what they are wearing, anything else that stays true.
// Pinned under the chat header. The character reads it every reply and, when
// their reply changes something, ends it with a marker line that updates the
// card (no extra generation). Snapshots start from it.
// ============================================================================
// together (8.67.0): true = in person, false = apart and texting, null = not set.
// locKey (9.1.6): the location-app place last copied onto the card ("locationId|area|together").
// locPlace (9.1.6): the place text that copy wrote, so later code can tell it from a place the AI wrote.
type SceneCard = { place: string; present: string; wearing: string; also: string; auto: boolean; at: number; together: boolean | null; locKey?: string; locPlace?: string };
const SCENE_FIELDS: ("place" | "present" | "wearing" | "also")[] = ["place", "present", "wearing", "also"];
function emptySceneCard(): SceneCard { return { place: "", present: "", wearing: "", also: "", auto: true, at: 0, together: null }; }
function sceneCardHasContent(c: SceneCard | null | undefined): boolean {
    return !!c && (SCENE_FIELDS.some(k => String(c[k] || "").trim()) || c.together !== null);
}
async function getSceneCard(threadId: string): Promise<SceneCard> {
    const all = (await getAppCache() as any).scene_cards;
    const r = all && typeof all === "object" ? all[threadId] : null;
    const c = emptySceneCard();
    if (r && typeof r === "object") {
        for (const k of SCENE_FIELDS) c[k] = typeof r[k] === "string" ? r[k].slice(0, 300) : "";
        c.auto = r.auto !== false;
        c.at = Number(r.at) || 0;
        c.together = r.together === true ? true : r.together === false ? false : null;
        if (typeof r.locKey === "string" && r.locKey) c.locKey = r.locKey.slice(0, 300);
        if (typeof r.locPlace === "string") c.locPlace = r.locPlace.slice(0, 300);
    }
    return c;
}
function scenePlaceText(loc: ResolvedEffectiveLocation): string {
    return [loc.locationName, loc.areaName ? `(${loc.areaName})` : ""].filter(Boolean).join(" ").trim();
}
// 9.1.6: an automatic card takes its place (and together / apart) from the location app (Mapr)
// when the app reports a new place. The card only changed from the AI's SCENE lines before,
// so it kept "Mira's Flower Shop" after Mapr moved her, and the prompt said the card overrides
// everything else. Between moves, the AI's own SCENE lines still win. A card set by hand
// (auto off) is never touched.
async function syncSceneCardFromLocation(threadId: string, contactId: string, personaId: string): Promise<SceneCard> {
    const card = await getSceneCard(threadId);
    if (!card.auto) return card;
    try {
        const loc = (await hasOwnLocationSnapshot(contactId))
            ? await resolveEffectiveLocation(contactId, { appId: "messenger", allowLiveQuery: false })
            : null;
        if (!loc || loc.source !== "provider" || !loc.locationId) {
            // 9.1.6: the location app no longer gives a place (Hook D off for Messenger, places
            // cleared, app gone). Before, the card kept the last copy, and "in person" stayed on.
            // Drop what the copy wrote. A place the AI wrote after the copy stays.
            if (card.locKey) {
                if (card.locPlace !== undefined && card.place === card.locPlace) card.place = "";
                // The copy put the player in "present" when together; take them out with it.
                if (card.together === true) {
                    const meName = String(await resolveContextName(personaId) || "").trim().toLowerCase();
                    if (meName) card.present = String(card.present || "").split(",").map(x => x.trim()).filter(x => x && x.toLowerCase() !== meName).join(", ");
                }
                card.together = null;
                delete card.locKey;
                delete card.locPlace;
                await saveSceneCard(threadId, card);
            }
            return card;
        }
        const me = await resolveEffectiveLocation(personaId, { appId: "messenger", allowLiveQuery: false });
        const meKnown = me.source === "provider" && !!me.locationId;
        const traveling = loc.locationId.indexOf("travel:") === 0;
        // 9.1.6: the same sub-zone too (areLocationsCoLocated), not only the same locationId.
        const together: boolean | null = !meKnown ? null : areLocationsCoLocated(me, loc);
        const key = [loc.locationId, loc.areaName || "", together === null ? "" : together ? "1" : "0"].join("|");
        if (key === card.locKey) return card;
        const place = traveling ? String(loc.locationName || "").trim() : scenePlaceText(loc);
        if (!place) return card;
        card.place = place.slice(0, 300);
        if (together !== null) {
            card.together = together;
            // Keep "present" in step: the player leaves the list when apart, and joins it when together.
            const meName = String(await resolveContextName(personaId) || "").trim();
            if (meName) {
                const names = String(card.present || "").split(",").map(x => x.trim()).filter(Boolean);
                if (!names.length && together) { const them = String(await resolveContextName(contactId) || "").trim(); if (them) names.push(them); }
                const has = names.some(x => x.toLowerCase() === meName.toLowerCase());
                const next = together ? (has ? names : names.concat(meName)) : names.filter(x => x.toLowerCase() !== meName.toLowerCase());
                card.present = next.join(", ").slice(0, 300);
            }
        }
        card.locKey = key;
        card.locPlace = card.place;
        await saveSceneCard(threadId, card);
    } catch {}
    return card;
}
async function saveSceneCard(threadId: string, card: SceneCard | null): Promise<void> {
    const cache = await getAppCache() as any;
    const all = cache.scene_cards && typeof cache.scene_cards === "object" ? cache.scene_cards : {};
    const wasTogether = all[threadId]?.together === true, wasAuto = all[threadId]?.auto;
    if (card) all[threadId] = { ...card, at: Date.now() }; else delete all[threadId];
    cache.scene_cards = all;
    await saveAppCache(cache);
    // 9.1.12: ends a voice call when the two meet, and tells the apps (messenger/calls.ts).
    if (wasTogether !== (card?.together === true) || (wasTogether && wasAuto !== card?.auto)) {
        try { await onSceneTogetherChanged(threadId, card); } catch (e) { api.v1.error("[Calls] scene change", e); }
    }
}
function sceneCardInstruction(card: SceneCard, name: string, userName = "the other person", onCall = false): string {
    const lines: string[] = [];
    if (onCall) lines.push(`ON A CALL: ${name} and ${userName} are in different places and talk on the phone. They hear each other. ${name} cannot see ${userName} or ${userName}'s place.`);
    if (card.together === true && !onCall) lines.push(`IN PERSON: ${name} and ${userName} are together, face to face. ${name}'s lines are what they say out loud and do, not text messages: no texting shorthand, no sending photos, no mention of typing or phones unless one is actually picked up. They can see and hear each other.`);
    if (card.together === false && !onCall) lines.push(`APART: ${name} and ${userName} are in different places, texting. ${name} cannot see or hear ${userName}; ${name} only knows what ${userName} texts. Narration about ${userName}'s side is not something ${name} witnessed.`);
    if (card.place.trim()) lines.push(`Place: ${card.place.trim()}`);
    if (card.present.trim()) lines.push(`Present: ${card.present.trim()}`);
    if (card.wearing.trim()) lines.push(`${name} is wearing: ${card.wearing.trim()}`);
    if (card.also.trim()) lines.push(`Also true: ${card.also.trim()}`);
    const head = lines.length
        ? `[ SCENE CARD: what is true right now. Stay consistent with it; it overrides anything said earlier about place or clothes.\n${lines.join("\n")} ]`
        : "";
    if (!card.auto) return head;
    const rule = lines.length
        ? `[ Only if your reply changes the scene (you go somewhere else, someone arrives or leaves, ${name}'s clothing changes, the two of you meet up or part ways, something else lasting changes), end the reply with ONE extra line in exactly this form, listing only the parts that changed:\n⟪SCENE place: ...; present: ...; wearing: ...; also: ...; together: yes or no⟫\nIf nothing changed, do not write that line at all. ]`
        : `[ There is no scene card yet. If the story so far makes it clear where ${name} is right now, end your reply with ONE extra line in exactly this form (leave out any part the story has not said):\n⟪SCENE place: ...; present: ...; wearing: ...; together: yes or no\u27eb\nIf it is not clear, do not write that line. ]`;
    return head ? `${head}\n${rule}` : rule;
}
// Takes the SCENE marker lines out of a reply and returns what they change.
// 9.1.11: all of them. A second line stayed in the chat. The last value wins.
function extractSceneMarker(text: string): { text: string; patch: Partial<SceneCard> | null } {
    let out = text, patch: Partial<SceneCard> | null = null;
    for (let n = 0; n < 10; n++) {
        const one = _takeSceneMarker(out);
        if (one.text === out) break;
        out = one.text;
        if (one.patch) patch = { ...(patch || {}), ...one.patch };
    }
    return { text: out, patch };
}
function _takeSceneMarker(text: string): { text: string; patch: Partial<SceneCard> | null } {
    const re = /(^|\n)[ \t]*[⟪\[(]?[ \t]*SCENE\b[ \t]*:?[ \t]*((?:place|present|wearing|also|together)[ \t]*:[^\n⟫]*)⟫?[ \t]*(?=\n|$)/i;
    const m = text.match(re);
    if (!m) return { text, patch: null };
    const patch: Partial<SceneCard> = {};
    const body = m[2].replace(/[\])]+\s*$/, "");
    const parts = body.split(/;\s*(?=(?:place|present|wearing|also|together)\s*:)/i);
    for (const part of parts) {
        const kv = part.match(/^\s*(place|present|wearing|also|together)\s*:\s*([\s\S]*)$/i);
        if (!kv) continue;
        const v = kv[2].trim().replace(/[;.\s]+$/, "");
        if (kv[1].toLowerCase() === "together") {
            if (/^(yes|true|in person|together)\b/i.test(v)) patch.together = true;
            else if (/^(no|false|apart|texting)\b/i.test(v)) patch.together = false;
            continue;
        }
        if (!v || /^(\.\.\.|…|same|unchanged|n\/?a|none)$/i.test(v)) continue;
        (patch as any)[kv[1].toLowerCase()] = v.slice(0, 300);
    }
    const out = (text.slice(0, m.index) + (m[1] || "") + text.slice((m.index || 0) + m[0].length)).replace(/\n{3,}/g, "\n\n").trim();
    return { text: out, patch: Object.keys(patch).length ? patch : null };
}
async function fillSceneCardFromStory(contactId: string): Promise<Partial<SceneCard> | null> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return null;
    const name = contact.displayName || "They";
    const _me = await resolveDisplayName(state.currentPersonaId);
    const _tid = getThreadId(state.currentPersonaId, contactId, !!contact.isGroup);
    const _hist = (state.threads[_tid] || []).slice(-40);
    const _tx = _hist.map(m => {
        const t = stripImagePromptsForNoImages(String(getActiveMsgText(m) || "")).replace(/\s+/g, " ").trim();
        if (!t) return "";
        if (m.call) return callContextLine(m) || "";
        const who = m.senderId === SYSTEM_ID ? "(note)" : (m.senderNameFallback || state.contacts.find(c => c.lorebookId === m.senderId)?.displayName || _me);
        return `${who}: ${t.slice(0, 400)}`;
    }).filter(Boolean).join("\n").slice(-8000);
    const _gp = await getEffectiveGenParams();
    const _story = await getStoryContextTokens(1800, _gp.model);
    const _sys = [
        "You extract the current scene state from the story and chat transcript below. Do NOT write in character, do NOT include thoughts or narration markers, and do NOT invent details.",
        _story ? `--- Recent story ---\n${_story}` : "",
        _tx ? `--- Recent chat ---\n${_tx}` : ""
    ].filter(Boolean).join("\n\n");
    const _user = `[ TASK. From the story and chat above, say what is true RIGHT NOW, at the latest message. Use only what they say or clearly imply; write "unknown" for anything not stated. A character's job or hobbies are not a location. Answer with exactly these five short lines and nothing else (no markdown bolding or bullets):\nPLACE: where they are\nPRESENT: who is there\nTOGETHER: yes if ${name} and the other person are in the same place face to face, no if they are apart and texting\nWEARING: what ${name} is wearing, as a short comma-separated list with colours\nALSO: anything else lasting that matters (weather, a locked door, an injury), or unknown ]`;
    const params = { ..._gp, max_tokens: 900, temperature: Math.min(Number((_gp as any).temperature ?? 1), 0.4) } as GenerationParams;
    const res = await routedGenerate([{ role: "system", content: _sys }, { role: "user", content: _user }], params);
    try { await appendOutputTokenUsage(String(res?.choices?.[0]?.text || ""), String(params.model || ""), "Scene card"); } catch {}   // 8.71.0
    const raw = stripReasoningArtifacts(formatRawModelReply(String(res?.choices?.[0]?.text || "").trim(), resolveModelCodeForFormatting(String(params.model || ""))));
    const out: Partial<SceneCard> = {};
    for (const [lbl, key] of [["PLACE", "place"], ["PRESENT", "present"], ["WEARING", "wearing"], ["ALSO", "also"]] as [string, string][]) {
        const m = raw.match(new RegExp("^\\s*(?:[-*]\\s*)?(?:\\*\\*)?" + lbl + "(?:\\*\\*)?\\s*[:\\-]\\s*([^\\n]*)", "im"));
        const v = m ? m[1].trim().replace(/^["*\s]+|["*\s.]+$/g, "") : "";
        if (v && !/^(unknown|none|n\/?a|not (said|stated|specified|clear))\b/i.test(v)) (out as any)[key] = v.slice(0, 300);
    }
    const tg = raw.match(/^\s*(?:[-*]\s*)?(?:\*\*)?TOGETHER(?:\*\*)?\s*[:\-]\s*([^\n]*)/im);
    if (tg && /^\W*yes\b/i.test(tg[1])) out.together = true;
    else if (tg && /^\W*no\b/i.test(tg[1])) out.together = false;
    return Object.keys(out).length ? out : null;
}

async function openSceneCardModal(contactId: string, threadId: string): Promise<void> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    const name = contact?.displayName || "They";
    const draft = await getSceneCard(threadId);
    const first: any = { ...draft };   // 9.1.11: to know on Save what the player changed
    let handle: any = null;
    const small = { fontSize: "0.75em", opacity: "0.7", margin: "6px 0 2px" };
    const open = async () => {
        const _pastCount = ((await getSceneArchive())[threadId] || []).length;
        const _condCount = (await getConditions(contactId)).length;
        const field = (label: string, key: "place" | "present" | "wearing" | "also", ph: string) => [
            api.v1.ui.part.text({ text: label, style: small }),
            api.v1.ui.part.textInput({ initialValue: draft[key], placeholder: ph, onChange: (v: string) => { draft[key] = v; }, style: { width: "100%" } }),
        ];
        handle = await navModalOpen({
            title: "Scene", size: "small",
            content: [
                api.v1.ui.part.text({ text: `What is true right now. ${name} reads this before every reply, and snapshots start from it. Leave a line empty if it does not matter.`, style: { fontSize: "0.75em", opacity: "0.7", margin: "0 0 4px" } }),
                api.v1.ui.part.button({
                    text: draft.together === true ? "\u{1F91D} In person: their lines are speech and actions  \u203a" : draft.together === false ? "\u{1F4F1} Apart: texting, they cannot see you  \u203a" : "\u25cb In person or apart: not set  \u203a",
                    style: { width: "100%", padding: "6px 8px", margin: "2px 0 4px", fontSize: "0.82em", textAlign: "left" },
                    callback: async () => { draft.together = draft.together === null ? true : draft.together === true ? false : null; try { await handle?.close(); } catch {} await open(); }
                }),
                ...field("Where you are", "place", "her flat, kitchen, evening"),
                ...field("Who is there", "present", `${name} and you`),
                ...field(`What ${name} is wearing`, "wearing", "white hoodie, olive cargo pants, black sneakers"),
                ...field("Anything else that stays true", "also", "raining outside, the door is locked"),
                api.v1.ui.part.checkboxInput({ label: "Let the story update this as things change", initialValue: draft.auto, style: { background: "transparent", border: "none", margin: "8px 0 0" }, onChange: (v: boolean) => { draft.auto = !!v; } }),
                api.v1.ui.part.row({ style: { gap: "8px", margin: "10px 0 0" }, content: [
                    api.v1.ui.part.button({ text: "Fill in from the story", style: { flex: "1", padding: "6px", fontSize: "0.85em" }, callback: async () => {
                        if (isGeneratingChat || isGeneratingSceneShot || isSummarizingChat) { api.v1.ui.toast("Wait until the current generation is finished.", { type: "info" }); return; }
                        api.v1.ui.toast("Reading the story…", { type: "info" });
                        // 9.1.11: a window that the player closed meanwhile stays closed.
                        let _shut = false;
                        try { handle?.closed?.then?.(() => { _shut = true; }); } catch {}
                        try {
                            const got = await fillSceneCardFromStory(contactId);
                            if (_shut) return;
                            if (!got) { api.v1.ui.toast("The story does not say enough yet to fill this in.", { type: "info" }); return; }
                            for (const k of SCENE_FIELDS) if ((got as any)[k]) draft[k] = (got as any)[k];
                            if (typeof got.together === "boolean") draft.together = got.together;
                            try { await handle?.close(); } catch {}
                            await open();
                        } catch (e) { api.v1.error("[Scene] could not read the story", e); api.v1.ui.toast("Could not read the story. See the console.", { type: "error" }); }
                    } }),
                    api.v1.ui.part.button({ text: "Clear", style: { padding: "6px 12px", fontSize: "0.85em" }, callback: async () => {
                        await saveSceneCard(threadId, null);
                        try { await handle?.close(); } catch {}
                        await renderChatWindow(contactId, false);
                    } }),
                ] }),
                api.v1.ui.part.row({ style: { gap: "8px", margin: "8px 0 0" }, content: [
                    api.v1.ui.part.button({ text: "End scene\u2026", style: { flex: "1", padding: "6px", fontSize: "0.85em" }, callback: async () => { try { await handle?.close(); } catch {} await openEndSceneModal(contactId, threadId); } }),
                    api.v1.ui.part.button({ text: `Past scenes (${_pastCount})`, style: { flex: "1", padding: "6px", fontSize: "0.85em" }, callback: async () => { try { await handle?.close(); } catch {} await openPastScenesModal(contactId, threadId); } }),
                ] }),
                api.v1.ui.part.button({ text: `${name}'s conditions (${_condCount})  \u203a`, style: { width: "100%", padding: "6px", margin: "8px 0 0", fontSize: "0.85em", textAlign: "left" }, callback: async () => {
                    try { await handle?.close(); } catch {}
                    await openConditionsModal(contactId, name, open);   // 9.1.11: with the typed lines
                } }),
                api.v1.ui.part.button({ text: "Save", style: { width: "100%", padding: "8px", fontWeight: "bold", margin: "10px 0 0" }, callback: async () => {
                    for (const k of SCENE_FIELDS) draft[k] = String(draft[k] || "").trim().slice(0, 300);
                    // 9.1.11: a reply can change the card while the window is open. Only the
                    // player's own changes go over it.
                    const _now: any = await getSceneCard(threadId);
                    for (const k of [...SCENE_FIELDS, "together", "auto"] as string[]) if ((draft as any)[k] !== first[k]) _now[k] = (draft as any)[k];
                    await saveSceneCard(threadId, _now);
                    try { await handle?.close(); } catch {}
                    await renderChatWindow(contactId, false);
                } }),
            ]
        });
    };
    await open();
}


// 9.1.8: the top bar's scene switch. In person turns roleplay on for the chat
// if it was off. Either way the card is set by hand (auto off), so the location
// app does not flip it back, and a line in the chat marks the switch.
// 9.1.10: with "Characters can take a chat in person" on, the character may
// switch the chat themselves. They end their reply with a line "MODE: in person"
// or "MODE: texting"; extractModeMarker takes it out and reply-generation.ts
// calls setChatSceneMode once the reply is saved.
function sceneSwitchInstruction(name: string, me: string, inPerson: boolean, onCall = false): string {
    // 9.1.12: the same offer on a voice call, with no word about texts.
    if (onCall) return `[ TAKING IT IN PERSON (optional). ${name} doesn't have to stay on the phone. If ${name} decides to act in person, because of who they are, what they feel or what was just said (they come over, turn up where ${me} is, come to find them), they can end the call and start an in-person scene. Not for plans to meet later, and never just because this note exists; most replies stay on the call. To do it, write their last words on the call, if any (like "open the door"), then add one last line on its own: MODE: in person ]`;
    return inPerson
        ? `[ ENDING THE SCENE (optional). If ${name} leaves or ends this in-person time on their own, because of who they are or what just happened (they walk out, go home, send ${me} away), write that, then add one last line on its own: MODE: texting. Never just because this note exists; most replies stay in person. ]`
        : `[ TAKING IT IN PERSON (optional). ${name} doesn't have to stay on the phone. If ${name} decides to act in person, because of who they are, what they feel or what just happened (they come over, turn up where ${me} is, come to find them), they can take over and start an in-person scene. Not for plans to meet later, and never just because this note exists; most replies stay texts. To do it, send their last text, if any (like "open the door"), then add one last line on its own: MODE: in person ]`;
}
function extractModeMarker(text: string): { text: string; inPerson: boolean | null } {
    const re = /(^|\n)[ \t]*[\u27ea\[(]?[ \t]*MODE[ \t]*:[ \t]*(in[ -]?person|together|texting|text|apart)[ \t]*[\u27eb\])]?[ \t]*\.?[ \t]*(?=\n|$)/i;
    const m = text.match(re);
    if (!m) return { text, inPerson: null };
    return { text: text.replace(re, "$1").replace(/\n{3,}/g, "\n\n").trim(), inPerson: /^(in|together)/i.test(m[2]) };
}

// 9.1.11: byCharacter = the character's own MODE line, with what the SCENE line of the same
// reply already set. While a location app (Mapr) runs, such a switch leaves "auto" alone, so
// the card follows the app again at its next move, and the app hears about it
// (naiphone:scene:switched) and moves the character. Before, the card kept the place the
// character came from, and never followed the app again.
async function setChatSceneMode(contactId: string, inPerson: boolean, byCharacter?: { placeGiven: boolean; presentGiven: boolean }, personaId = ""): Promise<void> {
    const s = await getChatState();
    const c = s.contacts.find(x => x.lorebookId === contactId);
    if (!c || c.isGroup) return;
    const meId = personaId || s.currentPersonaId;   // 9.1.11: the persona who got the reply
    const tid = getThreadId(meId, contactId, false);
    if (inPerson && !roleplayOn(c)) {
        c.allowRoleplay = true;
        await saveChatState(s);
    }
    let card = await getSceneCard(tid);
    const followApp = !!byCharacter && await locationChatAvailable();
    if (followApp) {
        const given = { place: card.place, present: card.present };
        // Copy the app's places first. Without a locKey (roleplay was off until now), the next
        // sync would see a new place and undo this switch.
        card = await syncSceneCardFromLocation(tid, contactId, meId);
        const keepPlace = card.auto && byCharacter!.placeGiven;
        if (keepPlace) card.place = given.place;
        // A place the player typed on a card set by hand stays. The app's own copy does not.
        else if (card.auto || !card.place.trim() || card.place === card.locPlace) {
            let here = "";
            if (inPerson) {
                // They came to the player, so the scene is where the player is.
                const meLoc = await resolveEffectiveLocation(meId, { appId: "messenger", allowLiveQuery: false });
                if (meLoc.source === "provider" && meLoc.locationId) here = scenePlaceText(meLoc);
            }
            // Leaving: empty until the app says where they went.
            card.place = here.slice(0, 300);
            // locPlace stays the old copy on an automatic card: a place that differs from it
            // wins over the app's place in the prompt (generation-context.ts).
            if (!card.auto) card.locPlace = card.place;
        }
        if (card.auto) {
            if (byCharacter!.presentGiven) card.present = given.present;
            else {
                const meName = String(await resolveContextName(meId) || "").trim();
                card.present = (inPerson ? [c.displayName, meName] : [c.displayName]).filter(Boolean).join(", ").slice(0, 300);
            }
        }
    } else card.auto = false;
    card.together = inPerson;
    await saveSceneCard(tid, card);
    const me = await resolveDisplayName(meId);
    await insertBlurbMessage(contactId, inPerson
        ? `${me} and ${c.displayName} are together now, in person.${card.place.trim() ? ` (${card.place.trim()})` : ""}`
        : `${me} and ${c.displayName} go their separate ways. Back to texting.`,
        inPerson ? "Scene" : "Texting", false, false, false, "", "", tid);
    if (followApp) {
        await _broadcastHookMessage({
            type: "naiphone:scene:switched",
            characterId: contactId,
            personaId: meId,
            inPerson,
            updatedAt: Date.now()
        });
    }
    api.v1.ui.toast(inPerson ? `In person with ${c.displayName}` : `Texting ${c.displayName}`, { type: "info" });
}
