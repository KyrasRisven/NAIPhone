// ── Outfits: story outfit sync ──────────────────────────────────────────────
// 9.1.5: notices clothing changes in the story and in phone RP.
// Stage 1 (free): a regex gate. Stage 2 (one small generation, only when the
// gate passes): a low-temperature extractor that writes flat CHANGE lines.
const NARRATIVE_STRIP_VERB_RE = /\b(?:strip(?:s|ped|ping)?|undress(?:es|ed|ing)?|disrob(?:e|es|ed|ing)|(?:got|gets|getting)\s+naked)\b/i;
const NARRATIVE_CHANGE_VERB_RE = /\b(?:puts?\s+on|putting\s+on|pull(?:s|ed|ing)?\s+(?:on|off|down|up)|took\s+off|takes?\s+off|taking\s+off|slip(?:s|ped|ping)?\s+(?:on|off|into|out\s+of)|chang(?:e|es|ed|ing)\s+(?:into|out\s+of|clothes)|unbutton(?:s|ed|ing)?|unzip(?:s|ped|ping)?|unclasp(?:s|ed|ing)?|unhook(?:s|ed|ing)?|shrug(?:s|ged|ging)?\s+(?:on|off|out\s+of)|kick(?:s|ed|ing)?\s+off|peel(?:s|ed|ing)?\s+off|toss(?:es|ed|ing)?\s+(?:aside|off)|remov(?:e|es|ed|ing)|dress(?:es|ed|ing)?\s+in|(?:now|instead)\s+wearing|don(?:s|ned|ning)|tore\s+off|rip(?:s|ped|ping)?\s+off|threw\s+on|throws?\s+on|throwing\s+on|button(?:s|ed|ing)?\s+up|zip(?:s|ped|ping)?\s+up|(?:got|gets|getting)\s+dressed|fell\s+(?:off|away|to\s+the\s+floor)|falls?\s+(?:off|away|to\s+the\s+floor))\b/i;

// 9.1.5: texting talks about clothes in the first person and present tense
// ("im in my pjs", "just got changed"), which the story verbs above miss.
const NARRATIVE_TEXTING_SELF_RE = /\b(?:i'?m|im|i\s+am|just|now|currently|rn)\s+(?:wearing|in\s+(?:my|a|an|the|nothing|just)|changed|changing|got\s+(?:changed|dressed|undressed|out\s+of))\b/i;

// 9.1.5: the verb and its particle split by the object, up to three words
// apart: "take them off", "slipped the dress off", "put my hoodie back on".
const NARRATIVE_SPLIT_VERB_RE = /\b(?:take|takes|taking|took|pull(?:s|ed|ing)?|put(?:s|ting)?|slip(?:s|ped|ping)?|peel(?:s|ed|ing)?|kick(?:s|ed|ing)?|rip(?:s|ped|ping)?|tear(?:s|ing)?|tore|throw(?:s|ing)?|threw|shrug(?:s|ged|ging)?|get(?:s|ting)?|got)\s+(?:[a-z']+\s+){1,3}?(?:off|on)\b/i;
// The same with a pronoun or "everything" as the object ("take them off",
// "put it on"): the garment was named earlier, so no garment word is needed.
const NARRATIVE_PRONOUN_OBJECT_RE = /\b(?:take|takes|taking|took|pull(?:s|ed|ing)?|put(?:s|ting)?|slip(?:s|ped|ping)?|peel(?:s|ed|ing)?|kick(?:s|ed|ing)?|rip(?:s|ped|ping)?|tear(?:s|ing)?|tore|throw(?:s|ing)?|threw|get(?:s|ting)?|got)\s+(?:it|them|this|that|these|those|everything|all\s+of\s+it|all|em|'em)\s+(?:(?:right|back|all)\s+)?(?:off|on)\b/i;

// 9.1.5: texts answer a request or question in few words ("changed.", "just the
// hoodie and joggers like you said"), with no change verb at all. In texting, a
// garment named after someone asked about clothes counts, and so does a bare
// "changed" / "done" when the clothes were named in the lines before.
const NARRATIVE_TEXTING_ASK_RE = /\b(?:chang(?:e|es|ed|ing)|put(?:ting)?\s+on|wear(?:s|ing)?|wore|get(?:ting)?\s+dressed|dress(?:ed)?|outfit|clothes)\b/i;
const NARRATIVE_TEXTING_DONE_RE = /\b(?:changed|done|dressed|switched|swapped)\b/i;

type NarrativeScanMode = "story" | "rp" | "texting";

function _hasGarmentWord(t: string): boolean {
    if (OUTFIT_COMPOUND_TOP_RE.test(t) || OUTFIT_COMPOUND_BOTTOM_RE.test(t) || OUTFIT_COMPOUND_FULL_BODY_RE.test(t)) return true;
    if (OUTFIT_SINGLE_FULL_BODY_RE.test(t) || OUTFIT_SINGLE_TOP_RE.test(t) || OUTFIT_SINGLE_BOTTOM_RE.test(t) || OUTFIT_FOOTWEAR_ACCESSORY_RE.test(t)) return true;
    return t.toLowerCase().split(/[^a-z\-]+/).some(w => !!w && CLOTHING_WORDS.indexOf(w) !== -1);
}

// context: the few lines before the new text. 9.1.5: a garment named there
// counts, since chats often name it in one message and act on it in the next.
// 9.1.5: a piece gained or lost for good ("bought a new dress", "my shirt got
// ruined"). Still needs a garment word, like the change verbs.
const NARRATIVE_GAIN_LOSS_RE = /\b(?:b(?:uy|uys|ought|uying)|(?:got|gets|getting)\s+(?:a|an|me|her|him|them|you|myself|herself|himself)\b|gift(?:s|ed|ing)?|gave|give[sn]?|giving|receiv(?:e|es|ed|ing)|hand(?:s|ed)?\s+(?:down|over)|ruin(?:s|ed|ing)?|torn|tore|shredded|stain(?:s|ed)|burn(?:s|ed|t)|destroy(?:s|ed|ing)?|lost|los(?:e|es|ing)|threw\s+(?:out|away)|throw(?:s|ing)?\s+(?:out|away)|tossed\s+(?:out|away)|donat(?:e|es|ed|ing)|borrow(?:s|ed|ing)?|lend(?:s|ing)?|lent)\b/i;

function narrativeOutfitGate(text: string, mode: NarrativeScanMode = "story", context: string = ""): boolean {
    // Image prompt blocks are full of clothing tags; they must never trigger a scan.
    const t = stripImagePromptsForNoImages(String(text || ""));
    if (!t.trim()) return false;
    if (OUTFIT_UNDRESSED_FULL_RE.test(t) || OUTFIT_TOPLESS_RE.test(t) || OUTFIT_BOTTOMLESS_RE.test(t) || NARRATIVE_STRIP_VERB_RE.test(t)) return true;
    if (NARRATIVE_PRONOUN_OBJECT_RE.test(t)) return true;
    const changed = NARRATIVE_CHANGE_VERB_RE.test(t) || NARRATIVE_SPLIT_VERB_RE.test(t) || (mode === "texting" && NARRATIVE_TEXTING_SELF_RE.test(t));
    const ctx = stripImagePromptsForNoImages(String(context || "")).slice(-1200);
    if (!changed && mode === "texting") {
        const asked = NARRATIVE_TEXTING_ASK_RE.test(t) || NARRATIVE_TEXTING_ASK_RE.test(ctx);
        if (asked && _hasGarmentWord(t)) return true;
        if (asked && NARRATIVE_TEXTING_DONE_RE.test(t) && !!ctx.trim() && _hasGarmentWord(ctx)) return true;
    }
    // Gaining or losing a piece only counts when the garment is named in the same text.
    if (!changed) return NARRATIVE_GAIN_LOSS_RE.test(t) && _hasGarmentWord(t);
    if (_hasGarmentWord(t)) return true;
    return !!ctx.trim() && _hasGarmentWord(ctx);
}

async function isNarrativeOutfitSyncEnabled(): Promise<boolean> {
    try { return (await getPrefs()).autoNarrativeOutfitSync !== false; } catch { return true; }
}

let _narrativeOutfitQueue: Promise<void> = Promise.resolve();

// 9.1.5: new story text and chat batches go to external apps as
// naiphone:narrative:passage, whatever the outfit sync settings are. Mapr reads
// moves from them ("she went into the kitchen").
// API 1.13: chat batches also include msgIds, contactId, threadId, isGroup,
// memberIds, inPerson, and messages (the batch split by message, without the name
// labels, so an app can tell the player's line from the reply). Story passages omit
// those chat fields.
// 9.1.12: nearbyIds are the contacts in the player's room who are not in memberIds (such as
// an offline one), for a chat in person and for the story. An app with an age check needs them.
type NarrativePassageMeta = {
    msgIds?: string[];
    contactId?: string;
    threadId?: string;
    isGroup?: boolean;
    memberIds?: string[];
    inPerson?: boolean;
    channel?: ChatChannel;   // 9.1.12 (API 1.14): "text", "call" or "in_person"
    callId?: string;
    nearbyIds?: string[];
    messages?: { msgId: string; senderId: string; text: string }[];
};

async function broadcastNarrativePassage(text: string, priorText: string, source: NarrativeScanMode, focusIds: string[], meta?: NarrativePassageMeta): Promise<void> {
    const t = stripImagePromptsForNoImages(String(text || "")).trim().slice(-4000);
    if (!t) return;
    let personaId = "";
    try { personaId = (await getChatState()).currentPersonaId || ""; } catch { }
    await _broadcastHookMessage({
        type: "naiphone:narrative:passage",
        source,
        text: t,
        priorText: stripImagePromptsForNoImages(String(priorText || "")).trim().slice(-1500),
        characterIds: (focusIds || []).slice(0, 12),
        personaId,
        timeHeld: !!_timeHold,
        ...(_timeHold ? { movableIds: [..._timeHold.movableIds] } : {}),
        ...(meta && Array.isArray(meta.msgIds) ? { msgIds: meta.msgIds.slice(0, 40) } : {}),
        ...(meta && typeof meta.contactId === "string" && meta.contactId ? { contactId: meta.contactId } : {}),
        ...(meta && typeof meta.threadId === "string" && meta.threadId ? { threadId: meta.threadId } : {}),
        ...(meta && typeof meta.isGroup === "boolean" ? { isGroup: meta.isGroup } : {}),
        ...(meta && Array.isArray(meta.memberIds) ? { memberIds: meta.memberIds.slice(0, 40) } : {}),
        ...(meta && typeof meta.inPerson === "boolean" ? { inPerson: meta.inPerson } : {}),
        ...(meta && meta.channel ? { channel: meta.channel } : {}),
        ...(meta && meta.callId ? { callId: meta.callId } : {}),
        ...(meta && Array.isArray(meta.nearbyIds) ? { nearbyIds: meta.nearbyIds.slice(0, 200) } : {}),
        ...(meta && Array.isArray(meta.messages) ? {
            messages: meta.messages.slice(0, 40)
                .map(m => ({ ...m, text: stripImagePromptsForNoImages(m.text).trim().slice(-4000) }))
                .filter(m => m.text)
        } : {}),
        updatedAt: Date.now()
    });
}

// Serialized: one extractor call at a time, in the order the text arrived.
function enqueueNarrativeOutfitScan(newText: string, priorText: string, source: NarrativeScanMode, focusIds: string[] = [], scene?: SceneWearing): Promise<void> {
    const run = () => _runNarrativeOutfitScan(newText, priorText, source, focusIds, scene);
    _narrativeOutfitQueue = _narrativeOutfitQueue.then(run, run).catch(e => {
        api.v1.error("[NarrativeOutfit] scan failed:", e);
    });
    return _narrativeOutfitQueue;
}

const NARRATIVE_TITLE_WORD_RE = /^(?:dr|mr|mrs|ms|miss|lady|lord|sir|prof|professor|capt|captain|officer|nurse|doctor|master|sensei)\.?$/i;

function _primaryNameWord(name: string): string {
    const words = String(name || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (const w of words) {
        if (w.length >= 2 && !NARRATIVE_TITLE_WORD_RE.test(w)) return w;
    }
    return words[0] || "";
}

function _nameInText(lowerText: string, name: string): boolean {
    const first = _primaryNameWord(name);
    if (first.length < 2) return false;
    let i = lowerText.indexOf(first);
    while (i !== -1) {
        const before = i > 0 ? lowerText.charAt(i - 1) : " ";
        const after = lowerText.charAt(i + first.length) || " ";
        if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
        i = lowerText.indexOf(first, i + 1);
    }
    return false;
}

function _resolveNarrativeChangeContact(
    rawName: string,
    relevant: ChatContact[],
    allContacts: ChatContact[]
): ChatContact | null {
    const q = String(rawName || "").trim().toLowerCase();
    if (!q) return null;
    const formsOf = (c: ChatContact): string[] => {
        const out: string[] = [];
        const d = String(c.displayName || "").trim().toLowerCase();
        const cl = cleanNameForContext(String(c.displayName || "")).trim().toLowerCase();
        if (d) out.push(d);
        if (cl && cl !== d) out.push(cl);
        return out;
    };
    const exactIn = (pool: ChatContact[]): ChatContact | null => {
        for (const c of pool) {
            if (formsOf(c).indexOf(q) !== -1) return c;
        }
        return null;
    };
    const exactHit = exactIn(relevant) || exactIn(allContacts);
    if (exactHit) return exactHit;

    const uniqueMatch = (pool: ChatContact[], pred: (c: ChatContact) => boolean): ChatContact | null => {
        const hits: ChatContact[] = [];
        for (const c of pool) {
            if (pred(c)) hits.push(c);
        }
        return hits.length === 1 ? hits[0] : null;
    };
    const qWords = q.split(/\s+/).filter(Boolean);
    if (qWords.length === 1) {
        if (q.length < 2 || NARRATIVE_TITLE_WORD_RE.test(q)) return null;
        const pred = (c: ChatContact) => formsOf(c).some(f => _primaryNameWord(f) === q);
        return uniqueMatch(relevant, pred) || uniqueMatch(allContacts, pred);
    }
    const sigQ = qWords.filter(w => w.length >= 2);
    if (!sigQ.length) return null;
    const pred = (c: ChatContact) => formsOf(c).some(f => {
        const fWords = f.split(/\s+/).filter(w => w.length >= 2);
        if (!fWords.length) return false;
        return sigQ.every(w => fWords.indexOf(w) !== -1) || fWords.every(w => sigQ.indexOf(w) !== -1);
    });
    return uniqueMatch(relevant, pred) || uniqueMatch(allContacts, pred);
}

async function _runNarrativeOutfitScan(newText: string, priorText: string, source: NarrativeScanMode, focusIds: string[], scene?: SceneWearing): Promise<void> {
    if (!(await isNarrativeOutfitSyncEnabled())) return;
    const passage = stripImagePromptsForNoImages(newText).trim().slice(-6000);
    if (!passage || !(scene?.changed || narrativeOutfitGate(passage, source, priorText))) return;
    if (source !== "texting") return await _scanNarrativeOutfitPassage(passage, priorText, source, focusIds, scene);
    _narrativeScanDayKey = await phoneDayKey();
    try {
        await _scanNarrativeOutfitPassage(passage, priorText, source, focusIds);
    } finally {
        _narrativeScanDayKey = "";
    }
}

async function _scanNarrativeOutfitPassage(passage: string, priorText: string, source: NarrativeScanMode, focusIds: string[], scene?: SceneWearing): Promise<void> {
    const prior = stripImagePromptsForNoImages(priorText || "").trim().slice(-1800);
    const contacts = await _cameraContacts();
    if (!contacts.length) return;
    const scanLower = `${prior.slice(-800)}\n${passage}`.toLowerCase();
    const relevant: ChatContact[] = [];
    for (const c of contacts) {
        if (relevant.length >= 12) break;
        if (focusIds.indexOf(c.lorebookId) !== -1) relevant.push(c);
    }
    for (const c of contacts) {
        if (relevant.length >= 12) break;
        if (focusIds.indexOf(c.lorebookId) === -1 && _nameInText(scanLower, String(c.displayName || ""))) relevant.push(c);
    }
    if (!relevant.length) return;

    const roster = (await getCameraRoster()).slice(0, 40);
    const outfitLines: string[] = [];
    for (const c of relevant) {
        let cur = "";
        try {
            const eff = await resolveEffectiveOutfit(c.lorebookId, { appId: "core", allowIntimate: true, allowLiveQuery: false });
            if (eff.source === "provider") cur = eff.proseSummary || eff.v5Tags || "";
        } catch { }
        outfitLines.push(`- ${c.displayName}: ${cur || "unknown (their usual clothes)"}`);
    }
    const prompt = [
        source === "texting"
            ? "You track what characters are wearing. The NEW PASSAGE is a text-message chat; each line is \"Sender: message\", and I/me/my means that sender. Report only clothing changes that are happening now or just happened. Something a sender says they are doing right now or this very moment counts (\"taking it off now\", \"i'll take them off right now\"). Ignore later plans (\"gonna change later\"), other days, hypotheticals, what they would wear, and what someone in a photo or picture is wearing."
            : source === "rp"
                ? "You track what characters are wearing. Report only clothing changes that happen in the NEW PASSAGE. Lines formatted \"Sender: message\" use I/me/my for that sender; do not attribute one character's or the player's actions to another character."
                : "You track what characters are wearing. Report only clothing changes that happen in the NEW PASSAGE.",
        `Known characters: ${roster.join(", ")}`,
        "Current outfits:",
        outfitLines.join("\n"),
        prior ? `PRIOR CONTEXT (only to tell who is who and what "it" / "them" means; do not report changes from it):\n"""\n${prior}\n"""` : "",
        `[NEW PASSAGE]\n"""\n${passage}\n"""`,
        // 9.1.12: a help for the read. The line is often short or says the same clothes in other words.
        scene ? `SCENE NOTE after the NEW PASSAGE: ${contacts.find(c => c.lorebookId === scene.contactId)?.displayName || "the character"} is wearing: ${scene.wearing.slice(0, 400)}\nUse it only to understand a change that the NEW PASSAGE shows. It can be short or use other words, so a piece that it leaves out did not come off for that reason alone.` : "",
        "Output rules:",
        "- If no one's clothing changes in the NEW PASSAGE, output exactly: NONE",
        "- Otherwise one line per changed character, exactly:",
        "CHANGE | char: <name from Known characters> | op: <remove|remove_all|patch|override|acquire|lose> | slots: <pieces taken off or lost> | tags: <clothing tags now put on or gained> | suppress: <clothing tags that must not show> | worn: <yes|no>",
        "- remove: some pieces came off (list them in slots). remove_all: fully naked. patch: put on or swapped some pieces (tags = only the new pieces). override: changed into a whole new outfit (tags = the whole outfit). patch and override are for clothes they already had or only borrow for now.",
        "- acquire: they got a new piece to keep (bought, a gift, handed down); tags = the new pieces, worn: yes if they put it on now. lose: a piece is gone for good (ruined, torn apart, lost, thrown out, given away); slots = those pieces.",
        "- Write \"none\" for any unused field. Lower-case danbooru-style clothing tags with colours, comma separated. Only what the passage states. No other text."
    ].filter(Boolean).join("\n");

    const gp = await getEffectiveGenParams();
    const moves = _historyMoves;
    const res = await runSideGeneration(() => routedGenerate([{ role: "user", content: prompt }], { ...gp, temperature: 0.15, max_tokens: 400 }));
    const raw = String(res?.choices?.[0]?.text || "");
    try { await appendOutputTokenUsage(raw, String(gp.model || ""), source === "texting" ? "Narrative outfit sync (texting)" : "Narrative outfit sync"); } catch { }
    const clean = stripReasoningArtifacts(raw);
    if (!clean || /^\s*NONE\b/i.test(clean)) return;
    // 9.1.11: an undo or a retry while the outfit read ran. This text is gone.
    if (moves !== _historyMoves) return;

    for (const line of clean.split("\n")) {
        if (!/^\s*(?:[-*]\s*)?(?:\*\*)?CHANGE(?:\*\*)?\s*\|/i.test(line)) continue;
        const f: Record<string, string> = {};
        for (const part of line.split("|").slice(1)) {
            const m = part.match(/^\s*([a-z_]+)\s*:\s*([\s\S]*)$/i);
            if (m) f[m[1].toLowerCase()] = m[2].trim().replace(/^<|>$/g, "").trim();
        }
        const name = f.char || "";
        if (!name) continue;
        const contact = _resolveNarrativeChangeContact(name, relevant, contacts);
        if (!contact) continue;
        const cid = contact.lorebookId;
        const op = (f.op || "").toLowerCase().replace(/[^a-z_]/g, "");
        const listOf = (s: string) => String(s || "").split(",").map(x => x.trim()).filter(x => !!x && !/^(?:none|n\/a|-)$/i.test(x));
        const tags = listOf(f.tags);
        const suppress = listOf(f.suppress);
        const slots = listOf(f.slots);
        api.v1.log(`[NarrativeOutfit] ${source}: ${contact.displayName} ${op} slots=[${slots.join(", ")}] tags=[${tags.join(", ")}]`);
        const srcLabel = source === "texting" ? "Texting chat" : source === "rp" ? "Roleplay chat" : "Story";
        const wornNow = /^y/i.test(f.worn || "");
        const what = op === "remove_all" ? "undressed"
            : op === "remove" ? `took off ${slots.join(", ")}`
            : op === "patch" ? `put on ${tags.join(", ")}`
            : op === "acquire" ? `got ${tags.join(", ")}${wornNow ? " and put it on" : ""}`
            : op === "lose" ? `lost ${slots.join(", ")} for good`
            : `changed into ${tags.join(", ")}`;
        _narrativeChangeNote = `${srcLabel}: ${what}`;
        try {
            if (op === "remove_all") {
                const r = await requestOutfitItemRemoval({ characterId: cid, removeAll: true, reason: "narrative" }, "");
                const hasKeptLocked = !!(r && Array.isArray(r.keptLocked) && r.keptLocked.length > 0);
                const snapSaysClothed = !!(r && r.snapshot && r.snapshot.mode !== "default" && !/\bnude\b/i.test(String(r.snapshot.v5Tags || "")));
                if (!hasKeptLocked && !snapSaysClothed && !(await _wardrobeOwnsOutfit(cid))) {
                    await pushNarrativeUndressed(cid);
                }
            } else if (op === "remove") {
                const _rmSlots = slots.length ? slots : suppress;
                if (!_rmSlots.length) continue;
                const r = await requestOutfitItemRemoval({ characterId: cid, slots: _rmSlots, itemName: _rmSlots[0], reason: "narrative" }, "");
                if (r.ok && suppress.length) {
                    const layer = await _getNarrativeLayer(cid);
                    if (layer) await pushNarrativeOutfit(cid, { ...layer, suppressTags: [layer.suppressTags, ...suppress].filter(Boolean).join(", ") });
                }
            } else if (op === "acquire") {
                // 9.1.5: a new piece to keep goes to the wardrobe app's closet, one item per tag.
                for (const tag of tags.slice(0, 4)) {
                    await requestOutfitItemChange("add", { characterId: cid, action: wornNow ? "wear_keep" : "keep", item: { name: tag, v5Tags: tag }, reason: "narrative" }, "");
                }
            } else if (op === "lose") {
                for (const piece of slots.slice(0, 4)) {
                    await requestOutfitItemChange("discard", { characterId: cid, itemName: piece, why: "gone", reason: "narrative" }, "");
                }
            } else if (op === "patch" || op === "override") {
                if (!tags.length) continue;
                if (await _wardrobeOwnsOutfit(cid)) {
                    // 9.1.5: the wardrobe app decides, so ask it to put these on for now (not kept).
                    let first = true;
                    for (const tag of tags.slice(0, 6)) {
                        await requestOutfitItemChange("add", { characterId: cid, action: "wear", item: { name: tag, v5Tags: tag }, replaceOutfit: op === "override" && first, reason: "narrative" }, "");
                        first = false;
                    }
                    continue;
                }
                const layer = await _getNarrativeLayer(cid);
                // 9.1.11: pieces that came off before stay off, unless one goes on again now.
                const off = op === "patch" && layer ? _joinTagLists(suppressWithout(layer.suppressTags, tags), suppress.join(", ")) : suppress.join(", ");
                if (op === "patch" && layer && layer.v5Tags && layer.tier !== "intimate") {
                    // Keep earlier story changes and swap only the slots this one touches.
                    await pushNarrativePatchOnLayer(cid, layer, tags, off);
                } else {
                    // Dressing again after an undressed layer: what they put on is all they wear.
                    const mode: ExtOutfitMode = op === "patch" && layer && layer.tier === "intimate" ? "override" : (op as ExtOutfitMode);
                    await pushNarrativeOutfit(cid, { mode, v5Tags: tags.join(", "), suppressTags: off });
                }
            }
        } finally {
            _narrativeChangeNote = "";
        }
    }
}

function suppressWithout(suppressTags: string, nowOn: string[]): string {
    return _tagList(suppressTags).filter(s => !nowOn.some(t => garmentTagMatchesPiece(t, s))).join(", ");
}

// New pieces on a layer that has clothes already. The pieces from the story also go on the story
// layer below a text layer, so they stay after 4 am.
async function pushNarrativePatchOnLayer(cid: string, layer: ExtOutfitSnapshot, tags: string[], off: string): Promise<void> {
    const put = (l: ExtOutfitSnapshot) => mergeOutfitTagsBySlot(_tagList(l.v5Tags), tags).merged.join(", ");
    const day = !_narrativeScanDayKey && layer.dayKey ? layer.dayKey : "";
    const base: any = layer.under || { providerId: NARRATIVE_SYNC_PROVIDER_ID, characterId: cid, mode: "patch", v5Tags: "", suppressTags: "", tier: "everyday" };
    const baseTags = day ? put(base) : "";
    await pushNarrativeOutfit(cid, {
        mode: layer.mode, v5Tags: put(layer), suppressTags: off, tier: layer.tier,
        ...(day ? { dayKey: day, under: _normalizeOutfitSnapshot({ ...base, v5Tags: baseTags, proseSummary: baseTags, suppressTags: suppressWithout(base.suppressTags, tags) }) || undefined } : {})
    });
}

// Main story: a cursor in historyStorage marks how far the story was scanned,
// so undo/rewind brings back the matching cursor and old text is never re-read.
const STORAGE_KEY_NARRATIVE_OUTFIT_CURSOR = "naiphone_narrative_outfit_cursor";
type NarrativeOutfitCursor = { sectionId: number; sectionIndex: number; offset: number; sectionCount: number; generationNodeId?: number };

async function _readNarrativeCursor(): Promise<NarrativeOutfitCursor | null> {
    try {
        const raw = await guardedHistoryStorageGet(STORAGE_KEY_NARRATIVE_OUTFIT_CURSOR);
        const v = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (v && typeof v === "object" && typeof v.sectionId === "number") return v as NarrativeOutfitCursor;
    } catch { }
    return null;
}

async function _storyEndCursor(ids: number[], generationNodeId?: number): Promise<NarrativeOutfitCursor | null> {
    if (!ids.length) return null;
    const lastId = ids[ids.length - 1];
    let lastLen = 0;
    try {
        const s = await api.v1.document.scan(undefined, { from: lastId });
        const last = s && s.length ? s[s.length - 1] : null;
        lastLen = String((last && last.section && last.section.text) || "").length;
    } catch { }
    return { sectionId: lastId, sectionIndex: ids.length - 1, offset: lastLen, sectionCount: ids.length, generationNodeId };
}

async function _writeNarrativeCursor(c: NarrativeOutfitCursor | null): Promise<void> {
    if (!c) return;
    try { await guardedHistoryStorageSet(STORAGE_KEY_NARRATIVE_OUTFIT_CURSOR, c); } catch { }
}

// Called before a user story generation: the first time, start the cursor at
// the current end so an old story is not read back in full.
async function ensureNarrativeStoryCursor(): Promise<void> {
    if (await _readNarrativeCursor()) return;
    await _writeNarrativeCursor(await _storyEndCursor(await api.v1.document.sectionIds()));
}

async function runStoryNarrativeOutfitScan(generationNodeId: number): Promise<void> {
    // 9.1.5: the cursor runs even with outfit sync off, for the passage broadcast.
    const ids: number[] = await api.v1.document.sectionIds();
    if (!ids.length) return;
    const cur = await _readNarrativeCursor();
    const end = await _storyEndCursor(ids, generationNodeId);
    if (!cur || cur.generationNodeId === generationNodeId) {
        await _writeNarrativeCursor(end);
        return;
    }
    const idx = ids.indexOf(cur.sectionId);
    if (idx === -1) {
        // The paragraph the cursor sat on is gone (rewound or deleted): restart at the end.
        await _writeNarrativeCursor(end);
        return;
    }
    const start = Math.max(0, idx - 8);
    let sections: any[] = [];
    try { sections = await api.v1.document.scan(undefined, { from: ids[start] }); } catch { return; }
    // Align from the end so it does not matter whether "from" is inclusive.
    const textAt = (k: number): string => {
        const r = sections[sections.length - (ids.length - k)];
        return String((r && r.section && r.section.text) || "");
    };
    const curText = textAt(idx);
    if (cur.offset > curText.length) {
        // The paragraph was edited shorter: nothing reliable to diff.
        await _writeNarrativeCursor(end);
        return;
    }
    const deltaParts = [curText.slice(cur.offset)];
    for (let k = idx + 1; k < ids.length; k++) deltaParts.push(textAt(k));
    const priorParts: string[] = [];
    for (let k = start; k < idx; k++) priorParts.push(textAt(k));
    priorParts.push(curText.slice(0, cur.offset));
    await _writeNarrativeCursor(end);
    const delta = deltaParts.join("\n").trim();
    if (!delta) return;
    let nearbyIds: string[] = [];
    try { nearbyIds = await contactsInPersonaRoom(); } catch { }
    void broadcastNarrativePassage(delta, priorParts.join("\n"), "story", [], { nearbyIds });
    if (!_timeHold) consumePendingThawFor();
    if (!(await isNarrativeOutfitSyncEnabled())) return;
    await enqueueNarrativeOutfitScan(delta, priorParts.join("\n"), "story");
}

// Phone chats: texts for one chat are collected for a moment (reply, player
// message, blurbs) and scanned together, each labelled with who sent it.
// RP: a SCENE "wearing:" line already set the outfit for free, so that turn
// skips the extractor. 9.1.5: texting-only chats use the "texting" mode.
// 9.1.12: not when a wardrobe app dresses them. That app never got the line, so the
// extractor reads the turn, with the line as a help (SceneWearing).
type SceneWearing = { contactId: string; wearing: string; changed: boolean; at: number };
const _narrativeSceneWearing = new Map<string, SceneWearing>();
const _narrativePhoneBuffers = new Map<string, { texts: { senderId: string; text: string; msgId?: string }[]; mode: NarrativeScanMode; startedAt: number; timerId: any }>();
const _narrativeSceneSyncedAt = new Map<string, number>();

async function isNarrativeTextingSyncEnabled(): Promise<boolean> {
    try {
        const p = await getPrefs();
        return p.autoNarrativeOutfitSync !== false && p.narrativeOutfitTexting !== false;
    } catch { return true; }
}

function queueNarrativeOutfitText(contactId: string, text: string, mode: NarrativeScanMode = "rp", senderId: string = "", msgId: string = ""): void {
    const t = String(text || "").trim();
    if (!t || !contactId) return;
    let b = _narrativePhoneBuffers.get(contactId);
    if (b) {
        clearPendingTimer(b.timerId);
    } else {
        b = { texts: [], mode, startedAt: Date.now(), timerId: null };
        _narrativePhoneBuffers.set(contactId, b);
    }
    b.texts.push({ senderId, text: t, ...(msgId ? { msgId } : {}) });
    b.timerId = api.v1.timers.setTimeout(() => { void flushNarrativePhoneBuffer(contactId); }, 1200);
}

async function flushNarrativePhoneBuffer(contactId: string): Promise<void> {
    const b = _narrativePhoneBuffers.get(contactId);
    if (!b) return;
    _narrativePhoneBuffers.delete(contactId);
    const synced = _narrativeSceneSyncedAt.get(contactId) || 0;
    // 9.1.5: a SCENE "wearing:" line skips only the outfit read, not the broadcast.
    const sceneSynced = !!(synced && synced >= b.startedAt - 5000);
    if (sceneSynced) _narrativeSceneSyncedAt.delete(contactId);
    const sceneLine = _narrativeSceneWearing.get(contactId);
    _narrativeSceneWearing.delete(contactId);
    const scene = sceneLine && sceneLine.at >= b.startedAt - 5000 ? sceneLine : undefined;
    let passage = "";
    let prior = "";
    const focus: string[] = [];
    const msgIds = Array.from(new Set(b.texts.map(x => x.msgId).filter((id): id is string => !!id)));
    const meta: NarrativePassageMeta = {
        msgIds, contactId,
        messages: b.texts.map(x => ({ msgId: x.msgId || "", senderId: x.senderId, text: x.text }))
    };
    try {
        const state = await getChatState();
        const contact = state.contacts.find(c => c.lorebookId === contactId);
        const isGroup = !!contact?.isGroup;
        const threadId = contact ? getThreadId(state.currentPersonaId, contactId, isGroup) : "";
        if (threadId) meta.threadId = threadId;
        meta.isGroup = isGroup;
        if (contactId === LOCATION_CHAT_ID) {
            const liveMembers: string[] = [state.currentPersonaId];
            try {
                if (await locationChatAvailable()) {
                    const place = await locationChatPlace();
                    if (place.id) {
                        for (const c of state.contacts) {
                            const id = c.lorebookId;
                            if (c.isGroup || id === state.currentPersonaId || id === SYSTEM_ID || c.inContacts === false) continue;
                            if (!(await hasOwnLocationSnapshot(id))) continue;
                            if ((await getEffectiveOnlineState(c)).contactOffline) continue;
                            const loc = await resolveEffectiveLocation(id, { appId: "messenger", allowLiveQuery: false });
                            if (areLocationsCoLocated(place.loc, loc) && liveMembers.indexOf(id) === -1) liveMembers.push(id);
                        }
                    }
                }
            } catch {
                for (const id of (contact?.memberIds || [])) {
                    if (id && id !== SYSTEM_ID && liveMembers.indexOf(id) === -1) liveMembers.push(id);
                }
            }
            meta.memberIds = liveMembers.filter(id => id && id !== SYSTEM_ID);
            meta.inPerson = true;
        } else if (isGroup) {
            meta.memberIds = Array.from(new Set((contact?.memberIds || []).filter(id => id && id !== SYSTEM_ID)));
            meta.inPerson = false;
        } else {
            meta.memberIds = Array.from(new Set([contactId, state.currentPersonaId].filter(id => id && id !== SYSTEM_ID)));
            // 9.1.12: what the messages say counts first, because a call can start or end before this runs.
            meta.callId = (state.threads[threadId] || []).find(m => !!m.callId && msgIds.indexOf(m.id) !== -1)?.callId;
            let channel: ChatChannel = "text";
            try { if (threadId) channel = meta.callId ? "call" : await getChatChannel(contactId, threadId); } catch { }
            if (channel === "call" && !meta.callId) {
                // Only narration on a call has no callId. A text from before the call stays a text.
                const inBatch = (state.threads[threadId] || []).filter(m => msgIds.indexOf(m.id) !== -1);
                if (inBatch.length && inBatch.every(m => m.senderId === SYSTEM_ID)) meta.callId = readCall(state.threads[threadId] || [], contactId)?.id;
                else channel = "text";
            }
            meta.channel = channel;
            meta.inPerson = channel === "in_person";
        }
        if (!meta.channel) meta.channel = meta.inPerson ? "in_person" : "text";
        if (meta.channel !== "text") {
            const members = meta.memberIds || [];
            meta.nearbyIds = (await contactsNearChat(contactId, threadId, meta.channel)).filter(id => members.indexOf(id) === -1);
        }
        const meName = state.contacts.find(c => c.lorebookId === state.currentPersonaId)?.displayName || String((await getPrefs()).protagonistName || "Player");
        const nameOf = (id: string): string => {
            if (!id || id === SYSTEM_ID) return "";
            if (id === state.currentPersonaId) return meName;
            return String(state.contacts.find(c => c.lorebookId === id)?.displayName || "");
        };
        const label = (id: string, text: string): string => {
            const n = nameOf(id);
            return n ? `${n}: ${text}` : text;
        };
        passage = b.texts.map(x => label(x.senderId, x.text)).join("\n");
        for (const x of b.texts) {
            if (x.senderId && x.senderId !== SYSTEM_ID && focus.indexOf(x.senderId) === -1) focus.push(x.senderId);
        }
        if (state.currentPersonaId && state.currentPersonaId !== SYSTEM_ID && state.contacts.some(c => c.lorebookId === state.currentPersonaId) && focus.indexOf(state.currentPersonaId) === -1) {
            focus.push(state.currentPersonaId);
        }
        if (contact) {
            if (!contact.isGroup && focus.indexOf(contactId) === -1) focus.push(contactId);
            const thread = state.threads[getThreadId(state.currentPersonaId, contactId, !!contact.isGroup)] || [];
            // 9.1.5: the batch's own messages are saved before the buffer starts, so the
            // time filter alone kept them in PRIOR CONTEXT, and the extractor, told not
            // to report changes from it, answered NONE. Leave them out by text as well.
            const inBatch = new Set(b.texts.map(x => x.text.trim().toLowerCase()));
            prior = thread.filter(m => (m.timestamp || 0) < b.startedAt && !inBatch.has(String(getActiveMsgText(m) || "").trim().toLowerCase())).slice(-8).map(m => label(String(m.senderId || ""), String(getActiveMsgText(m) || ""))).join("\n");
        }
    } catch {
        passage = b.texts.map(x => x.text).join("\n");
        focus.push(contactId);
    }
    void broadcastNarrativePassage(passage, prior, b.mode, focus, meta);
    if (sceneSynced) return;
    if (b.mode === "texting" && !(await isNarrativeTextingSyncEnabled())) return;
    if (!scene?.changed && !narrativeOutfitGate(passage, b.mode, prior)) return;
    await enqueueNarrativeOutfitScan(passage, prior, b.mode, focus, scene);
}

// SCENE fast path: the reply's own "wearing:" line goes straight in, no extra generation.
// before: what the scene card said until now ("" when it said nothing).
async function applySceneWearingToNarrative(contactId: string, wearing: string, before: string = ""): Promise<void> {
    const w = String(wearing || "").trim();
    if (!w || !contactId || !(await isNarrativeOutfitSyncEnabled())) return;
    _narrativeSceneSyncedAt.set(contactId, Date.now());
    const note = `Roleplay scene card: wearing ${w}`;
    // 9.1.11: "nude heels" is a color, and "nothing special" is no outfit at all.
    const cleanedW = _cleanTagForSlotScan(w);
    const hasUndressedPhrase = OUTFIT_UNDRESSED_FULL_RE.test(cleanedW);
    const remainder = hasUndressedPhrase ? cleanedW.replace(new RegExp(OUTFIT_UNDRESSED_FULL_RE.source, "gi"), " ").trim() : "";
    const remCov = remainder ? validateOutfitSlotCoverage(remainder) : null;
    const undressed = (hasUndressedPhrase && (!remCov || (!remCov.hasTop && !remCov.hasBottom && !remCov.hasFullBody)))
        || /^(?:nothing|none)(?:\s+(?:on|at\s+all))?\s*[.!]*$/i.test(w);
    if (!undressed && /^(?:nothing|none|no\s+change|unchanged|same)\b/i.test(w)) return;
    if (await _wardrobeOwnsOutfit(contactId)) {
        // Only "nothing on" can be told to the wardrobe app from this line alone.
        if (!undressed) {
            // 9.1.12: the extractor reads this turn instead (flushNarrativePhoneBuffer). Before, it was
            // skipped here too, so the app never heard that a piece came off. The first line of a card
            // only says what they wear already, so it does not open the gate.
            _narrativeSceneSyncedAt.delete(contactId);
            const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
            _narrativeSceneWearing.set(contactId, { contactId, wearing: w, changed: !!norm(before) && norm(before) !== norm(w), at: Date.now() });
            return;
        }
        const r = await requestOutfitItemRemoval({ characterId: contactId, removeAll: true, reason: "narrative" }, "");
        const hasKeptLocked = !!(r && Array.isArray(r.keptLocked) && r.keptLocked.length > 0);
        const snapSaysClothed = !!(r && r.snapshot && r.snapshot.mode !== "default" && !/\bnude\b/i.test(String(r.snapshot.v5Tags || "")));
        if (hasKeptLocked || snapSaysClothed) return;
    }
    if (undressed) await pushNarrativeOutfit(contactId, { mode: "override", v5Tags: "nude", proseSummary: "naked", tier: "intimate", note });
    else await pushNarrativeOutfit(contactId, { mode: "override", v5Tags: w, proseSummary: w, note });
}

