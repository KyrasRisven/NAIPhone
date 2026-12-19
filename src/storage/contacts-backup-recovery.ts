// ── Storage: contacts backup & recovery ─────────────────────────────────────
let _contactsBackupAt = 0;
let _contactsBackupPending = false;
let _contactsUnreadableLogged = false;
let _contactsRestoredWarned = false;
function countRealContacts(cd: ContactsStorage | null | undefined): number {
    return ((cd && cd.contacts) || []).filter((c: any) => c && c.lorebookId !== PROTAGONIST_ID && c.lorebookId !== SYSTEM_ID).length;
}
async function maybeBackupContacts(cd: ContactsStorage | null | undefined, force = false): Promise<void> {
    if (!force && _contactsBackupPending) return;
    _contactsBackupPending = true;
    try {
        if (!cd || countRealContacts(cd) < 1) return;
        if (!force && Date.now() - _contactsBackupAt < 5 * 60 * 1000) return;
        if (!force) {
            // A list that suddenly lost more than half of a healthy backup is
            // more likely damaged than edited: keep the backup (8.71.0).
            const prev = tryParseContactsStorage(await guardedStoryStorageGet(STORAGE_KEY_CONTACTS_BACKUP));
            const had = countRealContacts(prev), now = countRealContacts(cd);
            if (had >= 3 && now < had * 0.5) {
                api.v1.log(`[Storage] contact backup kept: the list went from ${had} to ${now} contacts`);
                _contactsBackupAt = Date.now();
                return;
            }
        }
        _contactsBackupAt = Date.now();
        await guardedStoryStorageSet(STORAGE_KEY_CONTACTS_BACKUP, cd);
    } catch {}
    finally {
        _contactsBackupPending = false;
    }
}
function describeUnreadableStorage(raw: any): string {
    const t = typeof raw;
    if (t !== "string") return `type=${Array.isArray(raw) ? "array" : t}` + (raw && t === "object" ? ` keys=${Object.keys(raw).slice(0, 8).join(",")}` : "");
    return `type=string length=${raw.length} starts="${raw.slice(0, 40)}" ends="${raw.slice(-40)}"`;
}

// Reconstructs a lost contacts_data roster from surviving story/history keys when both
// contacts_data and contacts_data_backup are corrupted or missing.
async function reconstructContactsFromSurvivingSources(
    messenger: MessengerStorage | null
): Promise<ContactsStorage | null> {
    try {
        const entries = await api.v1.lorebook.entries();
        const entryById = new Map<string, any>();
        for (const e of entries || []) {
            const id = String((e as any)?.id || "").trim();
            if (id) entryById.set(id, e);
        }

        const candidateIds = new Set<string>();
        const fallbackNameById = new Map<string, string>();
        const groupThreads = new Map<string, { name: string; members: Set<string> }>();

        const addId = (rawId: unknown, fallbackName?: unknown) => {
            const id = typeof rawId === "string" ? rawId.trim() : "";
            if (!id || id === PROTAGONIST_ID || id === SYSTEM_ID || id === "system" || id === "unknown" || id.startsWith("public_user_")) return;
            candidateIds.add(id);
            const fn = typeof fallbackName === "string" ? fallbackName.trim() : "";
            if (fn && !fallbackNameById.has(id)) fallbackNameById.set(id, fn);
        };

        // 1. Messenger threads: senderIds, fallback names, DM thread keys, and group join/leave system logs
        const threads = (messenger && messenger.threads && typeof messenger.threads === "object") ? messenger.threads : {};
        for (const [tid, msgs] of Object.entries(threads)) {
            if (!Array.isArray(msgs)) continue;
            // Parse DM key "__PROTAGONIST___<id>" or "<idA>_<idB>" against known lorebook IDs
            if (tid.startsWith(`${PROTAGONIST_ID}_`)) {
                addId(tid.slice(PROTAGONIST_ID.length + 1));
            } else if (tid.endsWith(`_${PROTAGONIST_ID}`)) {
                addId(tid.slice(0, tid.length - PROTAGONIST_ID.length - 1));
            } else {
                for (const eid of entryById.keys()) {
                    if (tid.startsWith(`${eid}_`)) {
                        const rest = tid.slice(eid.length + 1);
                        if (rest === PROTAGONIST_ID || entryById.has(rest)) {
                            addId(eid);
                            addId(rest);
                        }
                    }
                }
            }

            const nonSystemSenders = new Set<string>();
            let inferredGroupName = "";
            for (const m of msgs) {
                if (!m || typeof m !== "object") continue;
                const sid = typeof m.senderId === "string" ? m.senderId.trim() : "";
                if (sid && sid !== SYSTEM_ID && sid !== "system") {
                    nonSystemSenders.add(sid);
                    addId(sid, m.senderNameFallback);
                } else if (typeof m.text === "string") {
                    const gm = m.text.match(/«([^»]{1,60})»/);
                    if (gm && gm[1]) inferredGroupName = gm[1].trim();
                }
            }

            // Detect group thread: threadId is not a 2-party sorted pair (or has >2 senders / «GroupName» log)
            const isLikelyDmKey = tid.includes("_") && (
                tid.includes(PROTAGONIST_ID) ||
                Array.from(nonSystemSenders).some(s => tid.startsWith(`${s}_`) || tid.endsWith(`_${s}`))
            );
            if (!isLikelyDmKey && (inferredGroupName || nonSystemSenders.size > 2 || (!entryById.has(tid) && msgs.length > 0 && !tid.includes("_")))) {
                const members = new Set<string>([PROTAGONIST_ID]);
                for (const s of nonSystemSenders) members.add(s);
                groupThreads.set(tid, { name: inferredGroupName || "Recovered Group", members });
            }
        }

        // 2. Relationships
        const rawRel = await guardedStoryStorageGet<any>(STORAGE_KEY_RELATIONSHIPS);
        if (rawRel && Array.isArray(rawRel.relationships)) {
            for (const r of rawRel.relationships) {
                addId(r?.from);
                addId(r?.to);
            }
        }

        // 3. Character Sheets
        const rawSheets = await guardedStoryStorageGet<any>(STORAGE_KEY_SHEETS);
        if (rawSheets && typeof rawSheets === "object" && !Array.isArray(rawSheets)) {
            for (const [id, sh] of Object.entries(rawSheets)) {
                addId(id, (sh as any)?.fields?.fullName);
            }
        }

        // 4. Precise References
        const rawRefs = await guardedStoryStorageGet<any>(STORAGE_KEY_IMAGE_REFERENCES);
        const refsObj = rawRefs && typeof rawRefs === "object" ? (rawRefs.references || rawRefs) : null;
        if (refsObj && typeof refsObj === "object" && !Array.isArray(refsObj)) {
            for (const id of Object.keys(refsObj)) {
                if (id !== "__style__") addId(id);
            }
        }

        // 5. Bloomr profiles
        const bloomr = await getBloomrData();
        const bloomrSexById = new Map<string, "male" | "female" | "">();
        for (const [id, prof] of Object.entries(bloomr || {})) {
            addId(id, (prof as any)?.name);
            const g = bloomrSexToGender((prof as any)?.sex);
            if (g) bloomrSexById.set(id, g);
        }

        // 6. Lustron creators
        const rawLus = await guardedStoryStorageGet<any>("lustron_data");
        if (rawLus && typeof rawLus === "object" && rawLus.creators && typeof rawLus.creators === "object") {
            for (const [id, cr] of Object.entries(rawLus.creators)) {
                addId(id, (cr as any)?.name);
            }
        }

        // 7. Scrollr posts & comments
        const rawScrollr = await guardedHistoryStorageGet<any>(STORAGE_KEY_SCROLLR);
        if (rawScrollr && Array.isArray(rawScrollr.posts)) {
            for (const p of rawScrollr.posts) {
                addId(p?.authorId);
                if (Array.isArray(p?.comments)) {
                    for (const c of p.comments) addId(c?.authorId, c?.authorName);
                }
            }
        }

        const contacts: ChatContact[] = [];
        const prefs = await getPrefs();
        const protagName = (prefs.protagonistName || "Player").trim() || "Player";
        contacts.push({
            lorebookId: PROTAGONIST_ID,
            displayName: protagName,
            charId: cleanNameForContext(protagName),
            isGroup: false,
            avatarPrompt: "",
            banWords: "",
            banTags: "",
            forceTags: ""
        });

        for (const id of candidateIds) {
            if (groupThreads.has(id)) continue;
            const entry = entryById.get(id);
            let built: ChatContact;
            if (entry) {
                built = buildNewContactFromLorebookEntry(entry);
            } else {
                const dName = fallbackNameById.get(id) || id;
                built = {
                    lorebookId: id,
                    displayName: dName,
                    charId: cleanNameForContext(dName),
                    isGroup: false,
                    inContacts: true,
                    emojiFrequency: -1,
                    replyVerbosity: 32,
                    banWords: "",
                    banTags: "",
                    forceTags: ""
                };
            }
            if (!built.gender && bloomrSexById.get(id)) {
                built.gender = bloomrSexById.get(id);
            }
            contacts.push(built);
        }

        for (const [gid, ginfo] of groupThreads.entries()) {
            const memberIds = Array.from(ginfo.members);
            contacts.push({
                lorebookId: gid,
                displayName: ginfo.name,
                isGroup: true,
                memberIds,
                groupMemberOfflineStates: Object.fromEntries(memberIds.filter(m => m !== PROTAGONIST_ID).map(m => [m, false])),
                avatarPrompt: "",
                banWords: "",
                banTags: "",
                forceTags: ""
            });
        }

        if (countRealContacts({ contacts, virtualClock: { hour: 9, minute: 0, enabled: true }, currentPersonaId: PROTAGONIST_ID }) < 1) {
            return null;
        }

        return {
            contacts: contacts.map(orderContactRecordForStorage),
            virtualClock: { hour: 9, minute: 0, enabled: true },
            currentPersonaId: PROTAGONIST_ID
        };
    } catch (e) {
        api.v1.error("[Storage] Emergency contact reconstruction failed:", e);
        return null;
    }
}

// Repairs a corrupted contacts_data key (e.g. "[object Object]" or truncated JSON) in-place
// using contacts_data_backup -> tempStorage last_good -> emergency reconstruction.
async function healContactsStorageIfNeeded(): Promise<ContactsStorage | null> {
    const rawUnguarded = await _rawStoryStorageGet(STORAGE_KEY_CONTACTS);
    const isPresent = rawUnguarded !== null && rawUnguarded !== undefined && rawUnguarded !== "";
    if (!isPresent) return null;

    const parsed = tryParseContactsStorage(rawUnguarded);
    if (parsed) return parsed;

    if (!_contactsUnreadableLogged) {
        _contactsUnreadableLogged = true;
        api.v1.error(`[Storage] contacts_data unreadable: ${describeUnreadableStorage(rawUnguarded)}`);
    }

    // Tier 1: contacts_data_backup in storyStorage
    let recovered: ContactsStorage | null = null;
    let sourceLabel = "";
    const bk = tryParseContactsStorage(await guardedStoryStorageGet(STORAGE_KEY_CONTACTS_BACKUP));
    if (bk && countRealContacts(bk) > 0) {
        recovered = bk;
        sourceLabel = "automatic backup";
    }

    // Tier 2: tempStorage last-good snapshot
    if (!recovered) {
        const tempGood = await readLastGoodChatStateFromTemp();
        if (tempGood && hasRealChatStateData(tempGood)) {
            const split = splitChatState(tempGood);
            if (countRealContacts(split.contactsData) > 0) {
                recovered = split.contactsData;
                sourceLabel = "session snapshot";
            }
        }
    }

    // Tier 3: reconstruct from surviving messenger_data threads, lorebook, relationships, sheets, refs, Bloomr & Lustron
    if (!recovered) {
        const rawMessenger = await guardedHistoryStorageGet(STORAGE_KEY_DATA);
        const splitMessenger = tryParseMessengerStorage(rawMessenger);
        const rebuilt = await reconstructContactsFromSurvivingSources(splitMessenger);
        if (rebuilt && countRealContacts(rebuilt) > 0) {
            recovered = rebuilt;
            sourceLabel = "chat history & lorebook";
        }
    }

    if (recovered) {
        try {
            invalidateChatStateSnap();
            await guardedStoryStorageSet(STORAGE_KEY_CONTACTS, recovered);
            await guardedStoryStorageSet(STORAGE_KEY_CONTACTS_BACKUP, recovered);
            _corruptStoryStorageWarnedKeys.delete(STORAGE_KEY_CONTACTS);
        } catch (e) {
            api.v1.error("[Storage] Failed writing healed contacts_data:", e);
        }
        if (!_contactsRestoredWarned) {
            _contactsRestoredWarned = true;
            api.v1.ui.toast(
                `Repaired corrupted contacts_data (${countRealContacts(recovered)} contacts restored from ${sourceLabel}).`,
                { type: "warning" }
            );
        }
        return recovered;
    }

    // Unrecoverable and no surviving data anywhere: reset the corrupted "[object Object]" marker
    // to a clean minimal ContactsStorage so future saves aren't deadlocked, and notify once.
    // 9.1.1: keep the unreadable value before resetting, in case the parser
    // rejected something that was not actually garbage.
    try {
        if (rawUnguarded !== "[object Object]") {
            await _rawStoryStorageSet("contacts_data_quarantine", typeof rawUnguarded === "string" ? rawUnguarded : JSON.stringify(rawUnguarded));
        }
    } catch { }
    const cleanFallback: ContactsStorage = {
        contacts: [],
        virtualClock: { hour: 9, minute: 0, enabled: true },
        currentPersonaId: PROTAGONIST_ID
    };
    try {
        invalidateChatStateSnap();
        await guardedStoryStorageSet(STORAGE_KEY_CONTACTS, cleanFallback);
    } catch {}
    if (!_corruptStoryStorageWarnedKeys.has(STORAGE_KEY_CONTACTS)) {
        _corruptStoryStorageWarnedKeys.add(STORAGE_KEY_CONTACTS);
        api.v1.ui.toast(
            "contacts_data was corrupted and no backup was found. Reset to a clean contact list (restore a backup in Settings > Data if you have one).",
            { type: "error" }
        );
    }
    return cleanFallback;
}

