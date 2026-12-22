// ── Lustron: post generation ────────────────────────────────────────────────
async function lustronCollectLoreSection(authorId: string, extraText = ""): Promise<string> {
    const allEntries = await loreEntriesForContext();
    const added = new Set<string>();
    let out = "";
    const includeAlwaysOn = await getConfigValue("include_always_on") !== false;

    const authorEntry = allEntries.find(e => e.id === authorId);
    if (authorEntry && (authorEntry.text || "").trim()) {
        out += `--- Character: ${authorEntry.displayName} ---\n${authorEntry.text}\n\n`;
        added.add(authorId);
    }

    const scanText = `${authorEntry?.text || ""}\n${extraText || ""}`;
    forEachKeywordMatchedLorebook(scanText, allEntries, added, (e) => {
        out += `--- Character: ${e.displayName} ---\n${e.text}\n\n`;
    });

    if (includeAlwaysOn) {
        for (const e of allEntries) {
            if (added.has(e.id)) continue;
            const anyE = e as any;
            const isAlwaysOn = anyE.alwaysOn === true || anyE.forceActivation === true || anyE.insertionSettings?.alwaysOn === true;
            if (anyE.enabled !== false && isAlwaysOn && (e.text || "").trim()) {
                out += `[Context: ${e.displayName}]\n${e.text}\n\n`;
                added.add(e.id);
            }
        }
    }
    return out.trim();
}

function parseLustronProfileResponse(text: string): { name: string; description: string; fetishes: string[]; peers: string[]; tiers: string[] } | null {
    // 8.65.0: a stray closing tag (the model answers, then writes </think>) used
    // to end up as the last subscriber tier.
    // 8.90.0: an unclosed <think> (cut off) and **bold** labels are handled too.
    const clean = (text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<think>[\s\S]*$/i, "").replace(/<\/?think>/gi, "")
        .replace(/\*\*/g, "").replace(/^[ \t]*[-*\u2022][ \t]+/gm, "").trim();
    const nameM = clean.match(/^Name:\s*(.+)$/im);
    const descM = clean.match(/^Description:\s*(.+)$/im);
    const fetM = clean.match(/^Fetishes:\s*(.+)$/im);
    const peerM = clean.match(/^Peers:\s*(.+)$/im);
    const tiersM = clean.match(/^Tiers:\s*(.+)$/im);
    if (!nameM || !descM) return null;
    const fetishes = (fetM?.[1] || "").split(/[,;]/).map(s => s.trim()).filter(Boolean);
    const peers = (peerM?.[1] || "").split(/[,;]/).map(s => s.trim()).filter(Boolean);
    const tiers = (tiersM?.[1] || "").split(/[,;]/).map(s => s.trim()).filter(Boolean);
    return {
        name: nameM[1].trim(),
        description: lustronCapitalizeFirst(descM[1].trim()),
        fetishes,
        peers,
        tiers
    };
}

function lustronExtractBracketName(label: string): { bracketName: string; labelWithoutBrackets: string } {
    const m = (label || "").match(/\[([^\]]+)\]/);
    if (!m) return { bracketName: "", labelWithoutBrackets: (label || "").trim() };
    return {
        bracketName: m[1].trim(),
        labelWithoutBrackets: (label || "").replace(/\[[^\]]+\]/g, "").trim()
    };
}

function lustronContactToCreatorId(contact: ChatContact | null | undefined, data: LustronData): string | null {
    if (!contact?.lorebookId) return null;
    return data.creators[contact.lorebookId] ? contact.lorebookId : null;
}

function lustronResolveContactByName(
    namePart: string,
    contacts: ChatContact[],
    loreKeysById: Map<string, string[]>
): ChatContact | null {
    return findContactByAngleName(namePart, contacts, loreKeysById, null);
}

function lustronCreatorIdFromNameCandidate(
    candidate: string,
    data: LustronData,
    contacts: ChatContact[],
    loreKeysById: Map<string, string[]>
): string | null {
    const trimmed = (candidate || "").trim();
    if (!trimmed) return null;
    let id = lustronCreatorNameMatches(data, trimmed);
    if (id) return id;
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length >= 1) {
        id = lustronCreatorNameMatches(data, words[0]);
        if (id) return id;
    }
    if (words.length >= 2) {
        id = lustronCreatorNameMatches(data, words[words.length - 1]);
        if (id) return id;
    }
    let contact = lustronResolveContactByName(trimmed, contacts, loreKeysById);
    id = lustronContactToCreatorId(contact, data);
    if (id) return id;
    if (words.length >= 1) {
        contact = lustronResolveContactByName(words[0], contacts, loreKeysById);
        id = lustronContactToCreatorId(contact, data);
        if (id) return id;
    }
    if (words.length >= 2) {
        contact = lustronResolveContactByName(words[words.length - 1], contacts, loreKeysById);
        id = lustronContactToCreatorId(contact, data);
        if (id) return id;
    }
    return null;
}

function lustronPickUnnamedCollab(gender: "male" | "female" | ""): string {
    const roll = api.v1.random.int(1, 100);
    if (gender === "male") return roll <= 80 ? "unnamed male" : "unnamed female";
    if (gender === "female") return roll <= 66 ? "unnamed male" : "unnamed female";
    return roll <= 50 ? "unnamed male" : "unnamed female";
}

function lustronPeerCharIdDisplayNames(peerCharIds: string[], chatState: ChatStorage, adultSources?: AdultCheckSources): string[] {
    const names: string[] = [];
    const seen = new Set<string>();
    for (const peerCharId of peerCharIds) {
        const norm = (peerCharId || "").trim().toLowerCase();
        if (!norm) continue;
        const contact = chatState.contacts.find(c =>
            !c.isGroup && !isDeletedContact(chatState, c.lorebookId) && (
                (c.charId || "").trim().toLowerCase() === norm ||
                cleanNameForContext(c.displayName || "").trim().toLowerCase() === norm ||
                (c.lorebookId || "").trim().toLowerCase() === norm
            )
        );
        if (!contact || (adultSources && !isContactKnownAdultSync(contact.lorebookId, adultSources))) continue;
        const dn = (contact.displayName || "").trim();
        if (!dn || seen.has(dn.toLowerCase())) continue;
        seen.add(dn.toLowerCase());
        names.push(dn);
    }
    return names;
}

function lustronCollabPollNamePool(
    creatorId: string,
    creator: LustronCreator,
    data: LustronData,
    chatState: ChatStorage,
    adultSources?: AdultCheckSources
): string[] {
    const pool = new Set<string>();
    for (const dn of lustronPeerCharIdDisplayNames(creator.peers || [], chatState, adultSources)) {
        pool.add(dn);
    }
    for (const [id] of Object.entries(data.creators || {})) {
        if (id === creatorId || isDeletedContact(chatState, id)) continue;
        if (adultSources && !isContactKnownAdultSync(id, adultSources)) continue;
        const contact = chatState.contacts.find(c => c.lorebookId === id);
        const realName = (contact?.displayName || "").trim();
        if (realName) pool.add(realName);
    }
    return [...pool];
}

function lustronPickAlternatePollKind(): LustronPollKind {
    return api.v1.random.int(0, 1) === 0 ? "fetish" : "trivia";
}

function lustronLastCollabPollText(creator: LustronCreator): string {
    const posts = creator.posts || [];
    for (let i = posts.length - 1; i >= 0; i--) {
        const p = posts[i];
        if (p.type !== "poll" || p.content?.type !== "collab") continue;
        const text = (p.text || "").trim();
        if (text) return text;
    }
    return "";
}

function lustronBuildCollabPollOptionsBlock(
    creatorId: string,
    creator: LustronCreator,
    data: LustronData,
    chatState: ChatStorage,
    adultSources?: AdultCheckSources
): string {
    const otherPseudonyms = Object.entries(data.creators || {})
        .filter(([id]) => id !== creatorId && !isDeletedContact(chatState, id) && (!adultSources || isContactKnownAdultSync(id, adultSources)))
        .map(([, c]) => (c.name || "").trim())
        .filter(Boolean);
    const acquainted = lustronPeerCharIdDisplayNames(creator.peers || [], chatState, adultSources);
    const lines: string[] = [
        "names, choose from options listed below."
    ];
    if (otherPseudonyms.length) {
        lines.push(`Lustron members: ${otherPseudonyms.join(", ")}.`);
    }
    if (acquainted.length) {
        lines.push(`Acquainted: ${acquainted.join(", ")}.`);
    }
    lines.push(
        "",
        "For lustron members only mention the names, do not prepend or complement them by any text.",
        "For acquainted characters you may add \"My friend Maryibel\" or \"Cute neighbor Usami\" but always duplicate the clear name in square brackets."
    );
    return lines.join("\n");
}

function lustronNameMatchVariants(raw: string): string[] {
    const t = (raw || "").trim();
    if (!t) return [];
    const out = new Set<string>();
    const add = (s: string) => { const x = s.trim().toLowerCase(); if (x) out.add(x); };
    add(t);
    add(t.replace(/([a-z])([A-Z])/g, "$1 $2"));
    add(t.replace(/\s+/g, ""));
    return [...out];
}

function lustronCreatorNameMatches(data: LustronData, candidate: string): string | null {
    const variants = lustronNameMatchVariants(candidate);
    if (!variants.length) return null;
    for (const [id, c] of Object.entries(data.creators)) {
        const nameVars = lustronNameMatchVariants(c.name || "");
        if (variants.some(v => nameVars.includes(v))) return id;
    }
    return null;
}

function lustronResolveCollabPeerId(
    winnerLabel: string,
    data: LustronData,
    chatState: ChatStorage,
    loreKeysById: Map<string, string[]>
): string | null {
    const label = (winnerLabel || "").trim();
    if (!label) return null;
    const contacts = chatState.contacts.filter(c => !c.isGroup && !isDeletedContact(chatState, c.lorebookId));
    const { bracketName, labelWithoutBrackets } = lustronExtractBracketName(label);
    if (bracketName) {
        const fromBracket = lustronCreatorIdFromNameCandidate(bracketName, data, contacts, loreKeysById);
        if (fromBracket) return fromBracket;
    }
    const plain = labelWithoutBrackets || label;
    return lustronCreatorIdFromNameCandidate(plain, data, contacts, loreKeysById);
}

async function lustronResolvePeerCharIds(
    peerNames: string[],
    authorContact: ChatContact | null,
    chatState: ChatStorage
): Promise<string[]> {
    const adultSources = await loadAdultCheckSources();
    const allEntries = await api.v1.lorebook.entries();
    const loreKeysById = buildLoreKeysByIdFromEntries(allEntries);
    const contacts = chatState.contacts.filter(c => !c.isGroup && !isDeletedContact(chatState, c.lorebookId) && isContactKnownAdultSync(c.lorebookId, adultSources));
    const authorCharId = (authorContact?.charId || "").trim().toLowerCase();
    const authorLb = (authorContact?.lorebookId || "").trim().toLowerCase();
    const out: string[] = [];
    const seen = new Set<string>();
    for (const peerName of peerNames) {
        const contact = lustronResolveContactByName(peerName, contacts, loreKeysById);
        if (!contact) continue;
        if ((contact.lorebookId || "").trim().toLowerCase() === authorLb) continue;
        const charId = (contact.charId || cleanNameForContext(contact.displayName) || "").trim();
        if (!charId) continue;
        const charLower = charId.toLowerCase();
        if (charLower === authorCharId) continue;
        if (seen.has(charLower)) continue;
        seen.add(charLower);
        out.push(charId);
    }
    return out;
}

async function lustronBuildChatTranscripts(authorId: string, chatState: ChatStorage, maxMsgs = 20): Promise<string> {
    let out = "";
    const authorGroups = (await withoutDeletedContacts(chatState)).contacts.filter(c => c.isGroup && c.memberIds?.includes(authorId));
    const personalContacts = chatState.contacts.filter(c => !c.isGroup && c.lorebookId !== authorId && c.contextVisible !== false && !isDeletedContact(chatState, c.lorebookId));
    // 8.90.0: their chat with you counts even before you have a contact card.
    if (authorId !== PROTAGONIST_ID && !chatState.contacts.some(c => c.lorebookId === PROTAGONIST_ID)) {
        personalContacts.unshift({ lorebookId: PROTAGONIST_ID, displayName: "", isGroup: false } as any);
    }
    const _lusDir: Record<string, any> = ((await getAppCache()) as any).chat_sim_director || {};
    const _lusLine = async (m: ChatMessage): Promise<string> => {
        if (m.senderId === SYSTEM_ID) {
            // Narration reads as narration; photo prompts and notes stay out.
            return callContextLine(m) || blurbContextLine(m) || "";
        }
        const mTxt = getActiveMsgText(m).trim();
        return mTxt ? `${m.senderNameFallback || await resolveDisplayName(m.senderId)}: ${mTxt}` : "";
    };
    for (const other of personalContacts) {
        const tid = getThreadId(authorId, other.lorebookId, false);
        const msgs = chatState.threads[tid] || [];
        if (!msgs.length) continue;
        const otherName = await resolveDisplayName(other.lorebookId);
        const authorName = await resolveDisplayName(authorId);
        out += `\n[ Private SMS Thread: ${authorName} & ${otherName} ]\n`;
        const slice = msgs.slice(-maxMsgs);
        for (const m of slice) {
            const ln = await _lusLine(m);
            if (ln) out += `${ln}\n`;
        }
    }
    for (const grp of authorGroups) {
        if (grp.contextVisible === false) continue;
        if (isEavesdropThread(grp) && (_lusDir[grp.lorebookId] || {}).noCarry) continue;   // 8.90.0: "stays between them"
        const msgs = chatState.threads[grp.lorebookId] || [];
        if (!msgs.length) continue;
        const memberNames = await Promise.all((grp.memberIds || []).map((id: string) => resolveDisplayName(id)));
        out += `\n[ Group SMS Thread: ${grp.displayName} ]\nMembers: ${memberNames.join(", ")}\n`;
        const slice = msgs.slice(-maxMsgs);
        for (const m of slice) {
            const ln = await _lusLine(m);
            if (ln) out += `${ln}\n`;
        }
    }
    return out.trim();
}

function lustronBuildCreatorsProfilesBlock(data: LustronData, chatState: ChatStorage, adultSources?: AdultCheckSources): string {
    const lines = ["[ 'LUSTRON' ADULT PAID SUBSCRIPTION SERVICE — ALL MEMBERS PROFILES ]"];
    for (const [cid, creator] of Object.entries(data.creators)) {
        if (isDeletedContact(chatState, cid)) continue;
        if (adultSources && !isContactKnownAdultSync(cid, adultSources)) continue;
        const postCount = Array.isArray(creator.posts) ? creator.posts.length : 0;
        const fetList = (creator.fetishes || []).join(", ");
        // 9.1.6: no empty "Featured fetishes:" line when the creator has none.
        lines.push(`[ ${creator.name}'s Profile ]\n${creator.description || ""}\nPosts: ${postCount}${fetList ? ` | Featured fetishes: ${fetList}` : ""}\n`);
    }
    return lines.join("\n");
}

function lustronFormatDebugContext(systemPart: string, instructionPart: string): string {
    const system = (systemPart || "").trim();
    const instruction = (instructionPart || "").trim();
    return [
        system ? `--- context ---\n${system}` : "",
        instruction ? `--- task ---\n${instruction}` : ""
    ].filter(Boolean).join("\n\n");
}


function lustronLooksLikeChatOrRoleplayLine(line: string): boolean {
    const t = (line || "").trim();
    if (!t || t.startsWith("-")) return false;
    if (/^\*[\s\S]*\*\.?$/.test(t)) return true;
    // 8.90.0: a line with *emphasis* in it, or "Word: text", is often a real
    // poll option or story line; only a chat header counts as a leak now.
    if (/^\[\s*(?:Private|Group) SMS Thread/i.test(t)) return true;
    if (/^\[[^\]]{2,}\]\s*:\s*\S/.test(t)) return true;
    if (/^【[^】]+】/.test(t)) return true;
    return false;
}

function lustronFindContextLeakIndex(text: string): number {
    const patterns = [
        /═{5,}/,
        /\n\s*\[\d+\]\s*(?:role|variant)\s*:/i,
        /^\s*\[\d+\]\s*(?:role|variant)\s*:/im,
        /\n\s*\[(?:Private SMS Thread|Group SMS Thread|'LUSTRON'|Instruction)\b/i,
        /\n\s*\[[^\]]+'s Profile\s*\]/i,
        /\n\s*Members\s*:\s*[^\n,]+,[^\n]+\n/i,   // 8.90.0: only a member list, not any "Members:" in a story
        /\n\s*Generate an adult paid subscription/i,
        /\n\s*subscription service post for this character/i
    ];
    let best = -1;
    for (const p of patterns) {
        const m = text.search(p);
        if (m >= 0 && (best < 0 || m < best)) best = m;
    }
    return best;
}

function lustronIsContextLeakLine(line: string): boolean {
    const t = (line || "").trim();
    if (!t) return true;
    if (/^═{5,}$/.test(t) || /^─{5,}$/.test(t)) return true;
    if (/^\[\d+\]\s*(?:role|variant)\s*:/i.test(t)) return true;
    if (/^max_tokens\s*:/i.test(t)) return true;
    if (/^<\/?redacted_thinking>/i.test(t) || /^<\/?think>/i.test(t) || /^<\/think>/i.test(t)) return true;
    if (/^(Generate an adult paid subscription|subscription service post for)/i.test(t)) return true;
    if (/^\[ Instruction \]/i.test(t)) return true;
    if (/^\[(?:Private SMS Thread|Group SMS Thread|'LUSTRON')\b/i.test(t)) return true;
    if (/^\[[^\]]+'s Profile\s*\]/i.test(t)) return true;
    if (/^Members\s*:/i.test(t)) return true;
    if (/^Posts\s*:\s*\d+/i.test(t)) return true;
    if (/^Featured fetishes\s*:/i.test(t)) return true;
    if (lustronLooksLikeChatOrRoleplayLine(t)) return true;
    return false;
}

/** Strip CoT debris and fake multi-turn context echoes from Lustron generation output. */
function lustronSanitizeGenerationText(raw: string): string {
    let t = _stripThoughtBlocksFromReply(raw);
    const leakIdx = lustronFindContextLeakIndex(t);
    if (leakIdx >= 0) t = t.slice(0, leakIdx).trim();
    return t.trim();
}

function lustronParseImagePost(text: string): { text: string; content: string } {
    const raw = (text || "").trim();
    const block = extractFullPromptBlock(raw);
    if (!block) return { text: raw, content: "" };
    let before = raw.slice(0, block.start).trim();
    let content = block.full;
    let after = raw.slice(block.end).trim();
    const lastCharClose = content.lastIndexOf("\u27ED");
    if (!before && !after && lastCharClose >= 0) {
        const tailCaption = content.slice(lastCharClose + 1).trim();
        if (tailCaption) {
            after = tailCaption;
            content = content.slice(0, lastCharClose + 1).trim();
        }
    }
    const caption = before || after;
    return { text: caption, content };
}

function lustronParsePollPost(text: string, pollKind: LustronPollKind): { text: string; content: Record<string, any> } {
    const lines = (text || "").split(/\n/).map(l => l.trim()).filter(Boolean);
    const options: string[] = [];
    const prose: string[] = [];
    let stopProse = false;
    for (const line of lines) {
        const cleaned = line.replace(/<\/?redacted_thinking>/gi, "").replace(/<\/?think>/gi, "").replace(/<\/think>/gi, "").trim();
        if (!cleaned) continue;
        if (lustronIsContextLeakLine(cleaned)) {
            if (prose.length > 0) stopProse = true;
            continue;
        }
        if (cleaned.startsWith("-")) {
            const opt = cleaned.replace(/^-\s*/, "").trim();
            if (!opt || lustronIsContextLeakLine(opt)) continue;
            options.push(opt);
            continue;
        }
        if (stopProse) continue;
        prose.push(cleaned);
    }
    const content: Record<string, any> = { type: pollKind };
    let idx = 1;
    for (const opt of options.slice(0, 5)) {
        if (!opt) continue;
        content[String(idx)] = [opt, null];
        idx++;
    }
    return { text: prose.join("\n"), content };
}

async function lustronGenerateCreatorProfile(contact: ChatContact): Promise<void> {
    const chatState = await getChatState();
    const adultSources = await loadAdultCheckSources();
    const displayName = contact.displayName || contact.lorebookId;
    // 9.1.11: Lustron profiles and peer lists require a known age of 18+.
    if (!isContactKnownAdultSync(contact.lorebookId, adultSources)) {
        await adultBlockedToast("Lustron", contact.lorebookId, displayName, adultSources);
        return;
    }
    const loreSection = await lustronCollectLoreSection(contact.lorebookId);
    const bloomrBlock = await buildBloomrProfileContextBlock(contact);
    const _allContacts = chatState.contacts.filter(c => !c.isGroup && c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== contact.lorebookId && !isDeletedContact(chatState, c.lorebookId) && isContactKnownAdultSync(c.lorebookId, adultSources));
    const _relIds = [contact.lorebookId, ..._allContacts.map(c => c.lorebookId)];
    const _relLines = await buildRelationshipContextLines(_relIds, await getRelationships());
    const _peersHint = _allContacts.length
        ? `[ Known contacts (use exact names for Peers): ${_allContacts.map(c => c.displayName).filter(Boolean).join(", ")} ]`
        : "";
    const instruction = await getLlmInstructionText("lustron_creator_profile", undefined, {
        DISPLAY_NAME: displayName
    });

    const genParams = await getEffectiveGenParams();
    const lustronLanguage = ((await getPrefs()).lustronLanguage || "").trim();
    const lustronLanguageBlock = lustronLanguage ? `\n[ Use following language: ${lustronLanguage} ]` : "";
    const _profSys = [loreSection.trim(), bloomrBlock.trim(), _peersHint, _relLines.join("\n"), lustronLanguageBlock].filter(Boolean).join("\n\n");
    _lustronLastDebugContext = [_profSys, instruction].filter(Boolean).join("\n\n");
    // 8.90.0: a user turn and room to think (thinking models used all 300 tokens).
    const response = await routedGenerate([{ role: "system", content: _profSys || "You write profiles for an app." }, { role: "user", content: String(instruction || "").trim() }], { ...genParams, max_tokens: 800 });
    await appendOutputTokenUsage((response?.choices?.[0]?.text || ""), genParams.model, "Lustron");
    const parsed = parseLustronProfileResponse(response.choices[0].text || "");
    if (!parsed) {
        api.v1.ui.toast("Could not parse Lustron profile.", { type: "warning" });
        return;
    }
    const data = await getLustronData();
    const peerCharIds = await lustronResolvePeerCharIds(parsed.peers, contact, chatState);
    data.creators[contact.lorebookId] = {
        name: parsed.name,
        description: parsed.description,
        fetishes: parsed.fetishes,
        peers: peerCharIds,
        tiers: parsed.tiers,
        spiciness: 3,
        fetish: [],
        collab: [],
        trivia: [],
        income: 0,
        posts: [],
        active: true,
        lastUpdated: Date.now()
    };
    await saveLustronData(data);
    _lustronActiveCreatorId = contact.lorebookId;
    _lustronFeedCycleIdx = -1;
    api.v1.ui.toast(`${parsed.name} joined Lustron.`, { type: "success" });
}


function lustronMaybeConsumeCreatorTag(creator: LustronCreator): void {
    if (api.v1.random.int(1, 100) > 50) return;
    type TagKey = "fetish" | "trivia" | "collab";
    const pools: { key: TagKey; items: string[] }[] = [];
    if ((creator.fetish || []).length) pools.push({ key: "fetish", items: creator.fetish! });
    if ((creator.trivia || []).length) pools.push({ key: "trivia", items: creator.trivia! });
    if ((creator.collab || []).length) pools.push({ key: "collab", items: creator.collab! });
    if (!pools.length) return;
    const pick = pools[api.v1.random.int(0, pools.length - 1)];
    const idx = api.v1.random.int(0, pick.items.length - 1);
    pick.items.splice(idx, 1);
    creator[pick.key] = pick.items;
}

function lustronCreatorIdWithNewestPost(data: LustronData, excludeIds: string[] = []): string | null {
    let bestId: string | null = null;
    let bestTs = "";
    for (const [id, creator] of Object.entries(data.creators || {})) {
        if (excludeIds.includes(id)) continue;
        if (!lustronCreatorIsActive(creator)) continue;   // 8.71.0: not an account you unsubscribed from
        for (const p of creator.posts || []) {
            const ts = String(p.timestamp || "");
            if (ts > bestTs) {
                bestTs = ts;
                bestId = id;
            }
        }
    }
    return bestId;
}

function lustronBuildNameAliasMap(data: LustronData, chatState: ChatStorage): Record<string, string> {
    const map: Record<string, string> = {};
    for (const [cid, c] of Object.entries(data.creators || {})) {
        const pseudo = String(c?.name || "").trim();
        if (!pseudo) continue;
        map[pseudo.toLowerCase()] = cid;
        const contact = chatState.contacts.find(ct => ct.lorebookId === cid);
        const dn = String(contact?.displayName || "").trim();
        if (dn) {
            map[`${dn} (${pseudo})`.toLowerCase()] = cid;
        }
    }
    return map;
}

function lustronRepairImagePromptCharacters(
    content: string,
    creatorId: string,
    realName: string,
    pseudonym: string,
    validCollabIds: string[],
    data: LustronData,
    chatState: ChatStorage
): string {
    const aliasToReal = new Map<string, string>();
    const addAlias = (alias: string, target: string) => {
        const k = (alias || "").trim().toLowerCase();
        const t = (target || "").trim();
        if (k && t) aliasToReal.set(k, t);
    };
    addAlias(pseudonym, realName);
    if (pseudonym && realName) addAlias(`${realName} (${pseudonym})`, realName);
    for (const ph of ["name", "sender", "creator", "author", "character", "self"]) {
        addAlias(ph, realName);
    }
    let firstPartnerReal = "";
    for (const cid of validCollabIds) {
        if (/^unnamed (male|female)$/i.test(cid)) continue;
        const contact = chatState.contacts.find(c => c.lorebookId === cid);
        const partnerReal = String(contact?.displayName || "").trim();
        if (!partnerReal) continue;
        if (!firstPartnerReal) firstPartnerReal = partnerReal;
        const partnerPseudo = String(data.creators[cid]?.name || "").trim();
        addAlias(partnerPseudo, partnerReal);
        if (partnerPseudo) addAlias(`${partnerReal} (${partnerPseudo})`, partnerReal);
    }
    if (firstPartnerReal) addAlias("partner", firstPartnerReal);

    let out = repairImagePromptBrackets((content || "").trim());
    if (!out) return out;
    out = out.replace(/(\u27ec)([\s\S]*?)(\u27ed)/g, (_m, open, inner, close) => {
        if (/\u27e8[\s\S]*?\u27e9/.test(inner)) {
            const fixed = inner.replace(/\u27e8([^\u27e9]*)\u27e9/g, (_am: string, nameText: string) => {
                const hit = aliasToReal.get(nameText.trim().toLowerCase());
                return `\u27e8${hit || nameText.trim()}\u27e9`;
            });
            return open + fixed + close;
        }
        const leadWs = (inner.match(/^\s*/) || [""])[0];
        const body = inner.slice(leadWs.length);
        const commaIdx = body.indexOf(",");
        const firstTag = (commaIdx === -1 ? body : body.slice(0, commaIdx)).trim();
        const hit = aliasToReal.get(firstTag.toLowerCase());
        if (!hit) return open + inner + close;
        const rest = commaIdx === -1 ? "" : body.slice(commaIdx);
        return open + leadWs + `\u27e8${hit}\u27e9` + rest + close;
    });
    const sceneMatch = out.match(/\u2997([\s\S]*?)\u2998/);
    if (sceneMatch && !/\u27ec[\s\S]*?\u27ed/.test(out) && !/\b(?:no humans|background dataset)\b/i.test(sceneMatch[1])) {
        out += `\n\u27ec\u27e8${realName}\u27e9\u27ed`;
    }
    return out;
}

function lustronBakeLocationIntoPrompt(content: string, loc: ResolvedEffectiveLocation): string {
    const sceneMatch = (content || "").match(/\u2997([\s\S]*?)\u2998/);
    if (!sceneMatch) return content;
    const applied = applyLocationToBaseCaption(sceneMatch[1], "", loc);
    const cleaned = trimPromptTagCommas(applied.prompt);
    return content.slice(0, sceneMatch.index!) + `\u2997${cleaned}\u2998` + content.slice(sceneMatch.index! + sceneMatch[0].length);
}

async function lustronGeneratePost(creatorId: string, silent = false): Promise<boolean> {
    let data = await getLustronData();
    let creator = data.creators[creatorId];
    if (!creator) return false;

    const priorPosts = creator.posts || [];
    const lastPost = priorPosts.length ? priorPosts[priorPosts.length - 1] : null;
    if (lastPost && lastPost.type !== "poll") {
        // 8.71.0: tags are used up after the post is made (see below), not before.
    }

    const chatState = await getChatState();
    const adultSources = await loadAdultCheckSources();
    const authorContact = chatState.contacts.find(c => c.lorebookId === creatorId) || null;
    const realName = (authorContact?.displayName || "").trim() || await resolveDisplayName(creatorId);
    // 9.1.11: Lustron posts and collab partners require a known age of 18+.
    if (!isContactKnownAdultSync(creatorId, adultSources)) {
        if (!silent) await adultBlockedToast("Lustron", creatorId, realName, adultSources);
        return false;
    }
    const validCollabIds = (creator.collab || []).filter(id =>
        /^unnamed (male|female)$/i.test(id) || (!isDeletedContact(chatState, id) && isContactKnownAdultSync(id, adultSources))
    );
    let postType = applyLustronMix(lustronSelectPostType(creator.posts || []), await getLustronMix());
    // 8.71.0: with chat images switched off, no image posts.
    if (postType === "image" && await chatImagesBlocked()) postType = "story";
    const spiciness = lustronCalcNextSpiciness(creator, creator.posts || [], postType);
    const _lustronDirGlobal = await getLustronDirection();
    const _lustronDirOwn = String((creator as any).direction || "").trim();
    const _lustronDirLine = (_lustronDirGlobal || _lustronDirOwn)
        ? "\n\nContent direction for this post" + (_lustronDirOwn ? ` (this account): ${_lustronDirOwn}` : "") + (_lustronDirGlobal ? `${_lustronDirOwn ? "; " : ": "}${_lustronDirGlobal}` : "") + ". Follow it unless it conflicts with the character."
        : "";
    const pseudonym = (creator.name || "").trim();
    const authorLabel = pseudonym && pseudonym.toLowerCase() !== realName.toLowerCase()
        ? `${realName} (${pseudonym})`
        : realName;

    let extraMention = "";
    const transcripts = await lustronBuildChatTranscripts(creatorId, chatState, 20);
    extraMention += transcripts;
    // 8.71.0: name the collab partners, so their lorebook entries are read too.
    if (postType === "image" && validCollabIds.length) {
        const _cn = validCollabIds.filter(id => !/^unnamed (male|female)$/i.test(id)).map(id =>
            (chatState.contacts.find(c => c.lorebookId === id)?.displayName || "").trim()).filter(Boolean);
        if (_cn.length) extraMention += "\n" + _cn.join(", ");
    }
    const loreSection = await lustronCollectLoreSection(creatorId, extraMention);
    const imageGenInstr = postType === "image" ? ((await getLlmInstructionText("image_gen_prompt")) || "") : "";
    const bloomrBlock = authorContact ? (await buildBloomrProfileContextBlock(authorContact)) : "";

    let instruction = "";
    const genParams = await getEffectiveGenParams();
    const configuredOutputCap = typeof genParams.max_tokens === "number" && genParams.max_tokens > 0
        ? genParams.max_tokens
        : 1024;
    // 8.74.0: thinking models used up all 300 tokens on <think> and wrote nothing.
    let maxTokens = Math.max(600, Math.min(configuredOutputCap, 900));
    let pollKind: LustronPollKind = "fetish";

    // 9.1.12: resolve Hook D location before building the prompt so imageExample and
    // instruction stay aligned with the active override. Trivia-defined settings win
    // over Mapr so the two locations never mix.
    let _rlLus: ResolvedEffectiveLocation | null = null;
    if (!(postType === "image" && (creator.trivia || []).length > 0)) {
        try {
            const rl = await resolveEffectiveLocation(creatorId, { appId: "lustron", allowLiveQuery: false });
            if (rl && rl.source === "provider") _rlLus = rl;
        } catch {}
    }
    const _lusHookLocOverride = postType === "image" && !!_rlLus && _rlLus.source === "provider" && _rlLus.mode === "override" && buildLocationV5TagList(_rlLus).length > 0;

    if (postType === "image") {
        const openness = lustronSpicinessLabel("image", spiciness);
        const _fetList = (creator.fetish || []).length > 0 ? (creator.fetish || []) : (creator.fetishes || []);
        let fetishPart = (creator.fetish || []).length > 0
            ? `\nIt must be focused on the following fetishes: ${_fetList.join(", ")}.`
            : (_fetList.length > 0 ? `\nIt may demonstrate one of the following fetishes: ${_fetList.join(", ")}.` : "");
        let collabPart = "";
        let collabDisplayNames: string[] = [];
        const hasCollab = validCollabIds.length > 0;
        if (hasCollab) {
            const names = validCollabIds.map(id => {
                const collabCreator = data.creators[id];
                const pseudonym = (collabCreator?.name || "").trim();
                const contact = chatState.contacts.find(c => c.lorebookId === id);
                const partnerRealName = (contact?.displayName || "").trim() || id;
                if (partnerRealName && !/^unnamed /i.test(partnerRealName)) collabDisplayNames.push(partnerRealName);
                return pseudonym && pseudonym.toLowerCase() !== partnerRealName.toLowerCase()
                    ? `${partnerRealName} (${pseudonym})`
                    : partnerRealName;
            });
            const _collabPollCtx = lustronLastCollabPollText(creator).trim();
            collabPart = `\nIt must include ${names.length > 1 ? "these other characters" : "another character"}: ${names.join(", ")}.${_collabPollCtx ? ` Context: ${_collabPollCtx}.` : ""}`;
        }
        let triviaPart = (creator.trivia || []).length > 0
            ? `\nThe following condition is obligatory for this post: ${(creator.trivia || []).join("; ")}.`
            : "";
        // 8.71.0: the example's people tag follows who is actually in the photo.
        const _gs = [await getContactNormalizedGender(creatorId), ...(hasCollab ? await Promise.all(validCollabIds.slice(0, 1).map(id => /^unnamed male$/i.test(id) ? Promise.resolve("male" as const) : /^unnamed female$/i.test(id) ? Promise.resolve("female" as const) : getContactNormalizedGender(id))) : [])];
        const _girls = _gs.filter(g => g !== "male").length, _boys = _gs.filter(g => g === "male").length;
        const exampleGirlCount = [_girls ? `${_girls}girl${_girls > 1 ? "s" : ""}` : "", _boys ? `${_boys}boy${_boys > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ") || "1girl";
        const exampleLocLine = _lusHookLocOverride
            ? `⦗rating:questionable, ${exampleGirlCount}, location, detailed background⦘`
            : `⦗rating:questionable, ${exampleGirlCount}, location, detailed background, indoors, evening, warm lighting⦘`;
        let imageExample = `Caption line matching the creator's voice
${exampleLocLine}
⟬⟨${realName}⟩, ⦇hair colour, eye colour, build⦈, outfit from context, pose, expression, looking at camera⟭`;
        if (hasCollab) {
            imageExample += `\n⟬⟨${collabDisplayNames[0] || "PARTNER"}⟩, ⦇hair colour, eye colour, build⦈, outfit from context, pose, expression⟭`;
        }
        instruction = await getLlmInstructionText("lustron_post_image", undefined, {
            AUTHOR_LABEL: authorLabel,
            OPENNESS: openness,
            FETISH_PART: fetishPart,
            COLLAB_PART: collabPart,
            TRIVIA_PART: triviaPart,
            IMAGE_EXAMPLE: imageExample
        }) + (_lusHookLocOverride
            ? `\nSetting tags are injected automatically from the current location. In ⦗...⦘, write ONLY "location, detailed background" for LOCATION_TAGS and do NOT write room, place, scenery, time of day, or lighting tags.`
            : "") + _lustronDirLine;
    } else if (postType === "story") {
        const openness = lustronSpicinessLabel("story", spiciness);
        instruction = await getLlmInstructionText("lustron_post_story", undefined, {
            AUTHOR_LABEL: authorLabel,
            OPENNESS: openness
        }) + _lustronDirLine;
        maxTokens = Math.max(900, Math.min(configuredOutputCap, 1200));   // 8.74.0: room to think, then write
    } else {
        const roll = api.v1.random.int(1, 100);
        pollKind = roll <= 30 ? "collab" : roll <= 80 ? "fetish" : "trivia";
        if (pollKind === "collab" && lustronCollabPollNamePool(creatorId, creator, data, chatState, adultSources).length < 2) {
            pollKind = lustronPickAlternatePollKind();
        }
        const fetishOpen = lustronSpicinessLabel("fetish", spiciness);
        let pollTypeLine = "";
        let pollSubjectLine = "";
        let example = "";
        if (pollKind === "collab") {
            pollTypeLine = "The poll must define a participant of upcoming collaboration.";
            pollSubjectLine = lustronBuildCollabPollOptionsBlock(creatorId, creator, data, chatState, adultSources);
            example = `My twister mat arrived today! Who do I call over to play with?
- PsychoBunny
- SassyHime
- Eirin (sexy doctor) [Eirin]
- Keine, teacher from the village [Keine]
- Mokou [Mokou]`;
        } else if (pollKind === "fetish") {
            pollTypeLine = `The poll must define a fetish the upcoming content will revolve around. ${fetishOpen}`;
            pollSubjectLine = "fetish or kink names.";
            example = `I've got so many suggestions lately. What don't you pick one for me, sweeties?
- Hiking naked
- Jack'o challenge
- Cooking stream`;
        } else {
            pollTypeLine = "The poll must define either location, conditions or circumstance of the upcoming content.";
            pollSubjectLine = "options.";
            example = `I feel like going for a walk this Friday. Whatcha think?
- Riverside bank
- Woods trail
- Abandoned lab`;
        }
        instruction = await getLlmInstructionText("lustron_post_poll", undefined, {
            AUTHOR_LABEL: authorLabel,
            POLL_TYPE_LINE: pollTypeLine,
            POLL_SUBJECT_LINE: pollSubjectLine,
            EXAMPLE: example
        });
    }

    let section2 = bloomrBlock;
    if (postType === "poll") {
        const relationships = await getRelationships();
        const personaId = chatState.currentPersonaId;
        // 8.71.0: with only one id this always came back empty.
        const _relIds = [creatorId, ...Object.keys(data.creators), ...chatState.contacts.filter(c => !c.isGroup).map(c => c.lorebookId)]
            .filter(id => id && id !== personaId && id !== PROTAGONIST_ID && !isDeletedContact(chatState, id) && isContactKnownAdultSync(id, adultSources));
        const filteredRel = await buildRelationshipContextLines(_relIds, relationships);
        section2 = [filteredRel.join("\n"), lustronBuildCreatorsProfilesBlock(data, chatState, adultSources), bloomrBlock].filter(Boolean).join("\n\n");
    }
    section2 += `\n\n${transcripts}`;

    const imageGenBlock = (imageGenInstr || "").trim();
    const lustronLanguage = ((await getPrefs()).lustronLanguage || "").trim();
    const lustronLanguageBlock = lustronLanguage ? `\n[ Use following language: ${lustronLanguage} ]` : "";
    // 8.90.0: what is going on in the story now: a short excerpt, the phone's
    // date and time, and any hex on the creator. Posts used to ignore all three.
    let _lusWorld = "";
    try {
        const _ex = (await getStoryContextTokens(400, String(genParams.model || ""))).trim();
        const _env = buildPhoneEnvironmentContext(chatState.virtualClock, await getPrefs()).trim();
        const _hx = (await hexInstructionFor(creatorId, realName, false)).trim();
        let _lusLoc = "";
        if (_rlLus && _rlLus.source === "provider") {
            const _sum = formatLocationContextSummary(_rlLus);
            if (_sum) {
                _lusLoc = _lusHookLocOverride
                    ? `[ Setting context for ${realName} (tags injected automatically — do not repeat place, time, or lighting tags in ⦗⦘): ${_sum} ]`
                    : `[ Current location of ${realName}: ${_sum} ]`;
            }
        }
        // 9.1.6: what they wear now (the wardrobe app's outfit), as Messenger already sends.
        let _lusWear = "";
        try {
            const _w = await outfitFor(creatorId, realName, undefined, "lustron");
            if (_w) _lusWear = `[ ${realName} is wearing ${_w} right now. ]`;
        } catch {}
        _lusWorld = [_ex ? `[ Recent story ]\n${_ex}` : "", _env, _lusLoc, _lusWear, _hx].filter(Boolean).join("\n\n");
    } catch {}
    const systemPrompt = [loreSection.trim(), _lusWorld, imageGenBlock, section2.trim(), lustronLanguageBlock].filter(Boolean).join("\n\n");
    _lustronLastDebugContext = lustronFormatDebugContext(systemPrompt, instruction.trim());
    // 8.90.0: the task goes in its own user turn; a lone system message left
    // some models with nothing to answer.
    const response = await routedGenerate([{ role: "system", content: systemPrompt }, { role: "user", content: instruction.trim() }], { ...genParams, max_tokens: maxTokens });
    await appendOutputTokenUsage((response?.choices?.[0]?.text || ""), genParams.model, "Lustron");
    const raw = lustronSanitizeGenerationText(response.choices[0].text || "");
    // 9.1.11: "gen" ended with no word.
    if (!raw) {
        if (!silent) api.v1.ui.toast("The model wrote nothing for that post. Try again.", { type: "warning" });
        return false;
    }

    let postText = raw;
    let postContent: any = "";
    if (postType === "image") {
        let parsed = lustronParseImagePost(raw);
        if (!String(parsed.content || "").trim() && isXialongModelCode(String(genParams.model || ""))) {
            // Xialong writes square-bracket prompts; convert and try again.
            const _xNames = [String(authorContact?.displayName || ""), ...(creator.collab || []).map(id => String(chatState.contacts.find(c => c.lorebookId === id)?.displayName || ""))].filter(Boolean);
            parsed = lustronParseImagePost(normalizeXialongImagePrompt(raw, _xNames));
        }
        postText = parsed.text;
        postContent = parsed.content;
        // 8.71.0: an image post without a picture would be sold as a broken card.
        if (!String(postContent || "").trim()) {
            api.v1.log("[Lustron] image post skipped: the model wrote no picture prompt");
            if (!silent) api.v1.ui.toast("The model did not write a picture for that post. Try again.", { type: "warning" });
            return false;
        }
        postContent = lustronRepairImagePromptCharacters(postContent, creatorId, realName, pseudonym, validCollabIds, data, chatState);
        if (_rlLus && _rlLus.source === "provider") {
            postContent = lustronBakeLocationIntoPrompt(postContent, _rlLus);
        }
    } else if (postType === "poll") {
        const parsed = lustronParsePollPost(raw, pollKind);
        postText = parsed.text;
        postContent = parsed.content;
        const pollOptionCount = Object.keys(postContent).filter(k => k !== "type" && /^\d+$/.test(k)).length;
        if (pollOptionCount < 2) {
            if (!silent) api.v1.ui.toast("The model did not write a poll with two or more options. Try again.", { type: "warning" });
            return false;
        }
    }

    const newViews = api.v1.random.int(1, 30);
    const post: LustronPost = {
        id: lustronNewPostId(),
        type: postType,
        text: postText,
        content: postContent,
        aspect: postType === "image" ? lustronPickAspect() : undefined,
        spiciness: lustronClampSpiciness(spiciness),
        views: newViews,
        viewed: false,
        price: lustronPostPrice(postType, lustronClampSpiciness(spiciness)),
        unlocked: postType === "poll",
        timestamp: lustronNowTimestamp()
    };
    const fresh = await getLustronData();
    const freshCreator = fresh.creators[creatorId];
    if (!freshCreator) return false;
    lustronRecalcViewsOnNewPost(freshCreator, newViews);
    freshCreator.posts = freshCreator.posts || [];
    freshCreator.posts.push(post);
    // 8.71.0: a tag is used up only once a post that uses it has been made:
    // photos draw on all three lists, stories only on interests, polls on none.
    if (lastPost && lastPost.type !== "poll" && postType !== "poll") {
        const _keep = postType === "story" ? { trivia: freshCreator.trivia, collab: freshCreator.collab } : null;
        lustronMaybeConsumeCreatorTag(freshCreator);
        if (_keep) { freshCreator.trivia = _keep.trivia; freshCreator.collab = _keep.collab; }
    }
    freshCreator.lastUpdated = Date.now();
    fresh.creators[creatorId] = freshCreator;
    await saveLustronData(fresh);
    if (!silent) api.v1.ui.toast("New Lustron post.", { type: "success" });
    return true;
}


