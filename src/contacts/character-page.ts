// ============================================================================
// Contacts: character page
// 9.0 DRAFT (8.68.0): THE CHARACTER PAGE. One place for everything about one
// character, as a short list of sections. Each line says what is set and opens
// that section's screen; the old Edit Contact screen is reused one section at a
// time, so nothing is lost while the layout is tested. Map: "NAIPhone 9.0 —
// Character page map".
// ============================================================================
type CharPageSection = "identity" | "looks" | "texting" | "roleplay" | "know";
const CHAR_PAGE_LABELS: Record<CharPageSection, string> = { identity: "Identity", looks: "Looks and photos", texting: "Texting", roleplay: "Roleplay", know: "What they know" };
let _charPageCtx: { id: string; section: CharPageSection } | null = null;

let _playerPageSection: "identity" | "looks" | null = null;

// The old full screen, for the places that still want it (your own persona).
async function editContactFull(contact: ChatContact): Promise<void> { _charPageCtx = null; await editContact(contact); }
async function openCharacterSection(lorebookId: string, section: CharPageSection): Promise<void> {
    const st = await getChatState();
    const c = st.contacts.find(x => x.lorebookId === lorebookId);
    if (!c) return;
    _charPageCtx = { id: lorebookId, section };
    await editContact(c);
}
async function openCharacterPage(lorebookId: string): Promise<void> {
    _charPageCtx = null;
    const st = await getChatState();
    const c = st.contacts.find(x => x.lorebookId === lorebookId);
    if (!c) return;
    if (c.isGroup) { await editGroupModal(c); return; }
    if (c.lorebookId === PROTAGONIST_ID) { await openPlayerPage(); return; }
    const name = c.displayName;
    let handle: any = null;
    const go = async (fn: () => Promise<void>) => { try { await handle?.close(); } catch {} await fn(); };
    const back = async () => { await openCharacterPage(lorebookId); };
    const join = (xs: string[]) => xs.filter(Boolean).join(" · ");

    // ── one-line summaries ──
    let loreName = "";
    try { const e = ((await api.v1.lorebook.entries()) || []).find((x: any) => x && x.id === lorebookId); loreName = String(e?.displayName || "").trim(); } catch {}
    const sheet = await getCharacterSheet(lorebookId);
    const refs = await getImageReferencesStore();
    const ref = refs[lorebookId];
    const props = ((await getPrefs()).imageProps || []).filter((r: PropRule) => (r.who || "").trim() && propWhoMatches(r.who || "", name));
    const verbLabel = (["Reserved", "Laconic", "Casual", "Chatty", "Verbose"])[(REPLY_VERBOSITY_PRESETS as readonly number[]).indexOf(Number(c.replyVerbosity))] || "";
    const rules = effectiveTextRules(c, "");
    const hx = await getHex(lorebookId);
    const conds = await getConditions(lorebookId);
    const today = (await getDailyOutfits())[lorebookId];
    const isToday = !!today && today.day === await phoneDayKey();
    const rels = (await getRelationships()).filter(r => r.from === lorebookId && String(r.value || "").trim());
    const lustron = (await getLustronData()).creators[lorebookId];
    const bloomr = (await getBloomrData())[lorebookId];
    const pov = await getSnapshotPov(lorebookId);
    const meName = st.contacts.find(x => x.lorebookId === st.currentPersonaId)?.displayName || await resolveDisplayName(st.currentPersonaId);

    const sum: Record<string, string> = {
        identity: join([c.gender || "", loreName ? `lorebook: ${loreName}` : "no lorebook linked", sheetHasContent(sheet) ? "sheet filled in" : ""]),
        looks: join([String(c.fullName || "").trim() ? "tags set" : "no tags", ref && ref.image ? "reference photo" : "", sheet?.dailyOutfit ? "daily outfit" : "", c.soloPhotos ? "photos of just them" : "", props.length ? `${props.length} prop${props.length === 1 ? "" : "s"}` : ""]),
        texting: join([verbLabel, c.enableVoice ? "voice only" : "", textRulesActive(rules) ? "texting rules on" : ""]) || "defaults",
        roleplay: roleplayOn(c) ? join(["on", c.narrateActions ? "actions as blurbs" : "", `snapshots through ${pov === "me" ? meName : name}'s eyes`]) : "off",
        now: join([hexIsActive(hx) ? `hexed: ${await hexReadoutFor(lorebookId, hx)}` : "", conds.length ? conds.map(x => x.name.split(":")[0]).join(", ") : "", isToday ? `wearing ${today.tags}` : ""]) || "nothing special",
        know: join([rels.length ? `${rels.length} relationship${rels.length === 1 ? "" : "s"}` : "no relationships", `${(c.lorebookAwareness || []).length} lorebook${(c.lorebookAwareness || []).length === 1 ? "" : "s"}`, `${(c.chatsAwareness || []).length} chat${(c.chatsAwareness || []).length === 1 ? "" : "s"}`]),
        social: NAIPHONE_LITE ? "not in NAIPhone Lite" : join([lustron ? `Lustron: ${String(lustron.name || "creator")}` : "", bloomr ? "Bloomr profile" : ""]) || "not on any app",
    };
    const row = (icon: string, title: string, summary: string, cb: () => Promise<void>) => api.v1.ui.part.button({
        text: `${icon}  ${title}  ›\n${summary}`,
        style: { width: "100%", padding: "8px 10px", margin: "3px 0", textAlign: "left", whiteSpace: "pre-line", lineHeight: "1.35", fontSize: "0.86em", display: "block" },
        callback: cb
    });
    const sub = (text: string, cb: () => Promise<void>) => api.v1.ui.part.button({
        text, style: { padding: "3px 10px", margin: "0 0 4px 0", fontSize: "0.76em", opacity: "0.85" }, callback: cb
    });
    const avatarSrc = c.avatar || makeAvatarSvg(getFirstLetter(name), 56, c.avatarColor);
    handle = await navModalOpen({
        title: name, size: "small",
        content: [
            api.v1.ui.part.row({ style: { alignItems: "center", gap: "10px", margin: "0 0 8px" }, content: [
                api.v1.ui.part.image({ src: avatarSrc, style: { width: "56px", height: "56px", borderRadius: "50%", objectFit: "cover", flexShrink: "0" } }),
                api.v1.ui.part.column({ style: { gap: "2px", minWidth: "0" }, content: [
                    api.v1.ui.part.text({ text: name, style: { fontWeight: "bold", fontSize: "1.05em", margin: "0" } }),
                    api.v1.ui.part.text({ text: String(c.fullName || "").split(",")[0].trim() || loreName || "", style: { fontSize: "0.75em", opacity: "0.6", margin: "0" } }),
                ] }),
            ] }),
            row("\u{1FAAA}", "Identity", sum.identity, () => go(() => openCharacterSection(lorebookId, "identity"))),
            api.v1.ui.part.row({ style: { gap: "6px", padding: "0 0 0 12px" }, content: [
                sub("Personality and stats \u203a", () => go(() => openCharacterSheetModal(lorebookId, name, back, "who"))),
            ] }),
            row("\u{1F5BC}️", "Looks and photos", sum.looks, () => go(() => openCharacterSection(lorebookId, "looks"))),
            api.v1.ui.part.row({ style: { gap: "6px", padding: "0 0 0 12px", flexWrap: "wrap" }, content: [
                sub("Appearance and clothing \u203a", () => go(() => openCharacterSheetModal(lorebookId, name, back, "looks"))),
                sub("Reference photos \u203a", () => go(() => openPreciseReferenceModal(lorebookId, back))),
                sub(c.soloPhotos ? "Photos: just them" : "Photos: anyone", async () => {
                    const s2 = await getChatState(); const c2 = s2.contacts.find(x => x.lorebookId === lorebookId);
                    if (c2) { c2.soloPhotos = !c2.soloPhotos; await saveChatState(s2); }
                    await go(back);
                }),
            ] }),
            row("\u{1F4AC}", "Texting", sum.texting, () => go(() => openCharacterSection(lorebookId, "texting"))),
            api.v1.ui.part.row({ style: { gap: "6px", padding: "0 0 0 12px" }, content: [
                sub("Texting rules ›", () => go(() => openTextRulesModal(lorebookId))),
            ] }),
            row("\u{1F3AD}", "Roleplay", sum.roleplay, () => go(() => openCharacterSection(lorebookId, "roleplay"))),
            row("✨", "Right now", sum.now, () => go(() => openCharacterRightNow(lorebookId))),
            row("\u{1F9E0}", "What they know", sum.know, () => go(() => openCharacterSection(lorebookId, "know"))),
            row("\u{1F4F1}", "Social apps", sum.social, () => go(() => openCharacterSocial(lorebookId))),
            row("\u{1F5D1}️", "Remove", "clear the chat · delete · delete everything", () => go(() => confirmDeleteContact(lorebookId))),
        ]
    }, () => openCharacterPage(lorebookId));
}
// 8.69.0: the player has a page too. Your own looks and name still live in the
// player settings screen for now; the rest is the same as anyone else's.
async function openPlayerPage(): Promise<void> {
    _charPageCtx = null;
    _playerPageSection = null;
    const st = await getChatState();
    if (st.currentPersonaId !== PROTAGONIST_ID) { await openCharacterPage(st.currentPersonaId); return; }
    const prefs = await getPrefs();
    let me = findPlayerSettingsContact(st, prefs.protagonistName);
    if (!me) { me = ensurePlayerProfileContact(st, prefs.protagonistName); await saveChatState(st); }
    const id = me.lorebookId;
    const name = me.displayName || prefs.protagonistName || "You";
    let handle: any = null;
    const go = async (fn: () => Promise<void>) => { try { await handle?.close(); } catch {} await fn(); };
    const back = async () => { await openPlayerPage(); };
    const join = (xs: string[]) => xs.filter(Boolean).join(" \u00b7 ");
    const sheet = await getCharacterSheet(id);
    const refs = await getImageReferencesStore();
    const hx = await getHex(id);
    const conds = await getConditions(id);
    const bloomrMine = await guardedStoryStorageGet(STORAGE_KEY_BLOOMR_MINE);
    const row = (icon: string, title: string, summary: string, cb: () => Promise<void>) => api.v1.ui.part.button({
        text: `${icon}  ${title}  \u203a\n${summary}`,
        style: { width: "100%", padding: "8px 10px", margin: "3px 0", textAlign: "left", whiteSpace: "pre-line", lineHeight: "1.35", fontSize: "0.86em", display: "block" },
        callback: cb
    });
    const avatarSrc = me.avatar || makeAvatarSvg(getFirstLetter(name), 56, me.avatarColor);
    handle = await navModalOpen({
        title: name, size: "small",
        content: [
            api.v1.ui.part.row({ style: { alignItems: "center", gap: "10px", margin: "0 0 8px" }, content: [
                api.v1.ui.part.image({ src: avatarSrc, style: { width: "56px", height: "56px", borderRadius: "50%", objectFit: "cover", flexShrink: "0" } }),
                api.v1.ui.part.column({ style: { gap: "2px", minWidth: "0" }, content: [
                    api.v1.ui.part.text({ text: name, style: { fontWeight: "bold", fontSize: "1.05em", margin: "0" } }),
                    api.v1.ui.part.text({ text: "You", style: { fontSize: "0.75em", opacity: "0.6", margin: "0" } }),
                ] }),
            ] }),
            row("\u{1FAAA}", "Identity", join([me.gender || "", me.avatar ? "picture set" : "no picture"]) || "name, picture, lorebook", () => go(async () => { _playerPageSection = "identity"; await openUserSettingsModal(); })),
            row("\u{1F5BC}\uFE0F", "Looks and photos", join([String(me.fullName || "").trim() ? "tags set" : "no tags", refs[id]?.image ? "reference photo" : ""]), () => go(async () => { _playerPageSection = "looks"; await openUserSettingsModal(); })),
            row("\u{1F4DD}", "Character sheet", sheetHasContent(sheet) ? "filled in" : "empty", () => go(() => openCharacterSheetModal(id, name, back))),
            row("\u{1F4F7}", "Reference photos", refs[id]?.image ? "set" : "none", () => go(() => openPreciseReferenceModal(id, back))),
            row("\u2728", "Right now", join([hexIsActive(hx) ? `hexed: ${await hexReadoutFor(id, hx)}` : "", conds.length ? conds.map(x => x.name.split(":")[0]).join(", ") : ""]) || "nothing special", () => go(() => openCharacterRightNow(id))),
            ...(NAIPHONE_LITE ? [] : [row("\u{1F4F1}", "Bloomr profile", bloomrMine ? "set up" : "not set up", () => go(() => openBloomrMyProfileModal()))]),
        ]
    }, back);
}

async function openKnowledgePicker(lorebookId: string, kind: "lore" | "chats"): Promise<void> {
    const st = await getChatState();
    const c = st.contacts.find(x => x.lorebookId === lorebookId);
    if (!c) return;
    const after = async () => { await openCharacterSection(lorebookId, "know"); };
    const save = async (patch: (x: ChatContact, s2: ChatStorage) => void) => {
        const s2 = await getChatState();
        const x = s2.contacts.find(y => y.lorebookId === lorebookId);
        if (x) { patch(x, s2); await saveChatState(s2); }
    };
    if (kind === "lore") {
        const members = new Set<string>((c.isGroup ? (c.memberIds || []) : []).filter(Boolean));
        const cands = ((await api.v1.lorebook.entries()) || [])
            .filter((e: any) => e.id !== lorebookId && !members.has(e.id))
            .map((e: any) => ({ id: e.id, label: loreAwarenessLabel(e) }));
        await openAwarenessPicker("Lorebook entries they know", cands, normalizeAwarenessIds(c.lorebookAwareness),
            async (ids) => { await save(x => { x.lorebookAwareness = normalizeAwarenessIds(ids); }); }, "No lorebook entries found.", "Filter lorebook...", after);
    } else {
        const tid = getThreadId(st.currentPersonaId, lorebookId, !!c.isGroup);
        const cands = await buildThreadAwarenessCandidates(st, tid);
        await openAwarenessPicker("Other chats they know", cands, normalizeChatsAwarenessToThreadIds(normalizeAwarenessIds(c.chatsAwareness), st, st.currentPersonaId),
            async (ids) => { await save((x, s2) => { x.chatsAwareness = normalizeChatsAwarenessToThreadIds(ids, s2, s2.currentPersonaId); }); }, "No chats with messages found.", "Filter chats...", after);
    }
}

async function openCharacterRightNow(lorebookId: string): Promise<void> {
    const st = await getChatState();
    const c = st.contacts.find(x => x.lorebookId === lorebookId);
    if (!c) return;
    const name = c.displayName || "You";
    let handle: any = null;
    const go = async (fn: () => Promise<void>) => { try { await handle?.close(); } catch {} await fn(); };
    const back = async () => { await openCharacterRightNow(lorebookId); };
    const hx = await getHex(lorebookId);
    const conds = await getConditions(lorebookId);
    const sheet = await getCharacterSheet(lorebookId);
    const today = (await getDailyOutfits())[lorebookId];
    const isToday = !!today && today.day === await phoneDayKey();
    const line = (t: string) => api.v1.ui.part.text({ text: t, style: { fontSize: "0.78em", opacity: "0.75", margin: "2px 0 6px", lineHeight: "1.4" } });
    const btn = (t: string, cb: () => Promise<void>) => api.v1.ui.part.button({ text: t, style: { width: "100%", padding: "7px 10px", margin: "2px 0", textAlign: "left", fontSize: "0.86em" }, callback: cb });
    handle = await navModalOpen({
        title: `${name} · Right now`, size: "small",
        content: [
            btn("\u{1F52E} Hex  ›", () => go(() => openHexModal(lorebookId))),
            line(hexIsActive(hx) ? await hexReadoutFor(lorebookId, hx) : "Not hexed."),
            btn(`\u{1FA79} Conditions (${conds.length})  ›`, () => go(() => openConditionsModal(lorebookId, name, back))),
            line(conds.length ? conds.map(x => x.name).join("; ") : "None. Drunk, soaked, hurt, exhausted and so on."),
            btn("\u{1F455} Today's outfit", async () => {
                if (!sheet?.dailyOutfit) { api.v1.ui.toast(`Turn on "New outfit every day" in ${name}'s character sheet first.`, { type: "info" }); return; }
                api.v1.ui.toast("Picking an outfit…", { type: "info" });
                const t = await ensureDailyOutfit(lorebookId, name, true, String(sheet?.fields?.clothing || ""));
                if (!t) api.v1.ui.toast("Could not pick one. Describe their style in the character sheet.", { type: "warning" });
                await go(back);
            }),
            line(sheet?.dailyOutfit ? (isToday ? `${today.tags}. Tap for a new one.` : "Picked with their next photo or reply. Tap to pick now.") : "Daily outfits are off (character sheet, under clothing)."),
        ]
    }, back);
}
async function openCharacterSocial(lorebookId: string): Promise<void> {
    const st = await getChatState();
    const c = st.contacts.find(x => x.lorebookId === lorebookId);
    if (!c) return;
    let handle: any = null;
    const lustron = (await getLustronData()).creators[lorebookId];
    const bloomr = (await getBloomrData())[lorebookId];
    const adult = (await getConfigValue("enable_adult_content")) === true;
    const line = (t: string) => api.v1.ui.part.text({ text: t, style: { fontSize: "0.78em", opacity: "0.75", margin: "2px 0 8px", lineHeight: "1.4" } });
    const btn = (t: string, cb: () => Promise<void>) => api.v1.ui.part.button({ text: t, style: { width: "100%", padding: "7px 10px", margin: "2px 0", textAlign: "left", fontSize: "0.86em" }, callback: cb });
    const leave = async (fn: () => Promise<void>) => { try { await handle?.close(); } catch {} await fn(); };
    const content: UIPart[] = [];
    if (NAIPHONE_LITE) {
        content.push(line("Lustron and Bloomr are not in NAIPhone Lite. Their pages are kept and come back with the full NAIPhone."));
    } else if (lustron && adult) {
        content.push(btn(`\u{1F525} Lustron: ${String(lustron.name || "creator")}  \u203a`, () => leave(async () => { _lustronOpenCreatorId = lorebookId; await renderLustronWindow(); })));
        content.push(line(`${(lustron.posts || []).length} posts. Opens their page; switch on Edit mode there to change tags, tiers and spiciness.`));
    } else content.push(line(lustron ? "Has a Lustron page (adult content is switched off)." : "Not a Lustron creator."));
    if (NAIPHONE_LITE) { /* no Bloomr in Lite */ }
    else if (bloomr) {
        content.push(btn("\u{1F338} Bloomr profile  \u203a", () => leave(async () => { await renderBloomrProfileView(lorebookId); })));
        content.push(btn("\u270F\uFE0F Edit Bloomr profile  \u203a", () => leave(async () => { await openBloomrEditProfileModal(lorebookId); })));
    } else content.push(line("No Bloomr profile."));
    handle = await navModalOpen({ title: `${c.displayName} \u00b7 Social apps`, size: "small", content }, () => openCharacterSocial(lorebookId));
}

// 9.1.6: "Lorebook entries they know" lists disabled and Always On entries too.
// They were hidden from the picker and skipped in the prompt, so an entry the
// player turned off for the story also left the phone. The label says why the
// entry is special.
function loreAwarenessLabel(e: any): string {
    const name = e?.displayName || "Unknown";
    if (e?.enabled === false) return `${name} (disabled)`;
    if (e?.alwaysOn === true || e?.forceActivation === true || e?.insertionSettings?.alwaysOn === true) return `${name} (Always On)`;
    return name;
}
