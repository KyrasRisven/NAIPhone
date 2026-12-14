// ── Storage: legacy data migration ──────────────────────────────────────────

let _legacyMigrationChecked = false;

let _legacyMigrationInFlight: Promise<void> | null = null;

// One-time migration from v2 "chat_sim_data" format to v3 thread-keyed format.
// Runs at most once; sets "chat_sim_data_migrated" flag after completion.
async function checkAndMigrateLegacyData() {
    const alreadyMigrated = await guardedHistoryStorageGet("chat_sim_data_migrated");
    if (alreadyMigrated) return;

    const legacyData = await guardedHistoryStorageGet("chat_sim_data");
    if (!legacyData) return;

    let parsedLegacy: any = legacyData;
    if (typeof legacyData === 'string') {
        try { parsedLegacy = JSON.parse(legacyData); } catch(e) { return; }
    }

    if (!parsedLegacy || !parsedLegacy.logs) return;

    const currentState = await getChatState();
    let migratedCount = 0;

    if (parsedLegacy.contacts) {
        for (const oldContact of parsedLegacy.contacts) {
            if (!currentState.contacts.some(c => c.lorebookId === oldContact.lorebookId)) {
                currentState.contacts.push({
                    lorebookId: oldContact.lorebookId,
                    displayName: oldContact.displayName,
                    avatar: oldContact.avatar,
                    isGroup: oldContact.isGroup,
                    memberIds: oldContact.memberIds,
                    banWords: "",
                    banTags: "",
                    forceTags: ""
                });
            }
        }
    }

    for (const [contactId, logs] of Object.entries(parsedLegacy.logs) as [string, any[]][]) {
        const contact = parsedLegacy.contacts?.find((c: any) => c.lorebookId === contactId);
        const isGroup = contact?.isGroup || false;
        const threadId = getThreadId(PROTAGONIST_ID, contactId, isGroup);

        if (!currentState.threads[threadId]) {
            currentState.threads[threadId] = [];
        }

        const existingMsgIds = new Set(currentState.threads[threadId].map(m => m.id));

        for (const oldMsg of logs) {
            if (existingMsgIds.has(oldMsg.id)) continue;

            let senderId = contactId;

            if (oldMsg.sender === 'user') {
                senderId = PROTAGONIST_ID;
            } else if (oldMsg.sender === 'system') {
                senderId = SYSTEM_ID;
            } else if (oldMsg.sender === 'char') {
                senderId = oldMsg.senderLorebookId || contactId;
            }

            currentState.threads[threadId].push({
                id: oldMsg.id || api.v1.uuid(),
                senderId: senderId,
                senderNameFallback: oldMsg.senderNameFallback,
                text: oldMsg.text || "",
                timestamp: oldMsg.timestamp || Date.now(),
                displayTime: oldMsg.displayTime
            });
            migratedCount++;
        }

        currentState.threads[threadId].sort((a, b) => a.timestamp - b.timestamp);
    }

    if (migratedCount > 0) {
        await saveChatState(currentState);
        api.v1.ui.toast(`Migrated ${migratedCount} legacy messages to v3 format!`, { type: 'success' });
    }
    await guardedHistoryStorageSet("chat_sim_data_migrated", true);
}

async function promptStorageMigrationApproval(): Promise<boolean> {
    return await new Promise<boolean>(async (resolve) => {
        let modalHandle: any = null;
        let _settled = false;
        const _done = (result: boolean) => {
            if (_settled) return;
            _settled = true;
            try { if (modalHandle) modalHandle.close(); } catch {}
            resolve(result);
        };

        modalHandle = await navModalOpen({
            title: "Storage Data Migration",
            size: "small",
            content: [
                api.v1.ui.part.text({
                    text: "Storage format has been changed!",
                    style: { textAlign: "center", fontWeight: "bold", fontSize: "0.92em", margin: "0 0 12px 0" }
                }),
                api.v1.ui.part.text({
                    text: "Chats, Contacts and Images data will be restructured in order to function with this and newer versions of the script.\nIt won't be accessible on legacy versions afterwards.",
                    style: { whiteSpace: "pre-wrap", color: "#ff9a9a", lineHeight: "1.35", margin: "0", textAlign: "center" }
                }),
                api.v1.ui.part.column({
                    style: { gap: "8px", marginTop: "12px", marginBottom: "0" },
                    content: [
                        api.v1.ui.part.button({
                            text: "✋ Stop, I'll go make a backup",
                            style: { backgroundColor: "#7f1d1d", borderColor: "#991b1b", color: "#ffffff", width: "100%" },
                            callback: async () => _done(false)
                        }),
                        api.v1.ui.part.button({
                            text: "👍 Okay, just do your thing",
                            style: { backgroundColor: "#1d4ed8", borderColor: "#1e40af", color: "#ffffff", width: "100%" },
                            callback: async () => _done(true)
                        })
                    ]
                })
            ]
        });
        // Closed without choosing: treat it as "stop" (nothing is migrated).
        try { modalHandle?.closed?.then(() => _done(false)).catch(() => _done(false)); } catch {}
    });
}

async function smartCategorizeImageRequests(legacyFlat: Record<string, any>, messengerData: MessengerStorage | null, scrollrState: ScrollrStorage | null, bloomrData: Record<string, any>): Promise<ImageRequestsStorage> {
    const result = createEmptyImageRequestsStorage();
    if (!legacyFlat || typeof legacyFlat !== "object") return result;

    const threadIds = new Set<string>();
    const scrollrPostIds = new Set<string>();
    const bloomrImageIds = new Set<string>();
    if (messengerData && messengerData.threads) {
        for (const thread of Object.values(messengerData.threads)) {
            if (Array.isArray(thread)) {
                for (const msg of thread) {
                    threadIds.add((msg as any).id);
                }
            }
        }
    }
    if (scrollrState && Array.isArray(scrollrState.posts)) {
        for (const post of scrollrState.posts) {
            scrollrPostIds.add((post as any).id);
            if (Array.isArray((post as any).comments)) {
                for (const c of (post as any).comments) {
                    threadIds.add((c as any).id);
                }
            }
        }
    }
    if (bloomrData && typeof bloomrData === "object") {
        for (const profile of Object.values(bloomrData)) {
            if (profile && typeof profile === "object") {
                bloomrImageIds.add((profile as any).imageId);
            }
        }
    }

    for (const [id, req] of Object.entries(legacyFlat)) {
        if (threadIds.has(id)) {
            result.messenger[id] = req;
        } else if (scrollrPostIds.has(id)) {
            result.scrollr[id] = req;
        } else if (bloomrImageIds.has(id)) {
            result.bloomr[id] = req;
        } else {
            result.various[id] = req;
        }
    }
    return result;
}

async function runStorageDataMigrationIfNeeded(): Promise<boolean> {
    const contactsExists = await guardedStoryStorageGet(STORAGE_KEY_CONTACTS);
    const messengerExists = await guardedHistoryStorageGet(STORAGE_KEY_DATA);
    const imageExists = await guardedStoryStorageGet(STORAGE_KEY_IMAGE);
    const hasNewFormat = !!contactsExists || !!messengerExists || !!imageExists;
    if (hasNewFormat) return true;

    const legacyCombinedRaw = await guardedHistoryStorageGet("chat_sim_data_v3");
    const legacyCombined = tryParseChatState(legacyCombinedRaw);

    const legacyImageStoryRaw = await guardedStoryStorageGet("nai_img_requests");
    const legacyImageStorageRaw = await guardedStorageGet("nai_img_requests");
    const legacyImageFlat: Record<string, any> = {};
    if (legacyImageStoryRaw) {
        const parsed = _tryParseObjectLikeStorageValue(legacyImageStoryRaw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            Object.assign(legacyImageFlat, parsed);
        }
    }
    if (legacyImageStorageRaw) {
        const parsed = _tryParseObjectLikeStorageValue(legacyImageStorageRaw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            Object.assign(legacyImageFlat, parsed);
        }
    }

    const needsChatMigration = !!legacyCombined;
    const needsImageMigration = Object.keys(legacyImageFlat).length > 0;
    if (!needsChatMigration && !needsImageMigration) {
        return true;
    }

    const approved = await promptStorageMigrationApproval();
    if (!approved) {
        api.v1.ui.toast("Storage migration cancelled. Create a backup and reload when ready.", { type: "warning" });
        return false;
    }

    try {
        if (legacyCombined) {
            const split = splitChatState(legacyCombined);
            invalidateChatStateSnap(); await guardedStoryStorageSet(STORAGE_KEY_CONTACTS, split.contactsData); invalidateChatStateSnap();
            invalidateChatStateSnap(); await guardedHistoryStorageSet(STORAGE_KEY_DATA, split.messengerData); invalidateChatStateSnap();
            try { await guardedHistoryStorageSet("chat_sim_data_v3", "[DELETE]"); } catch {}
        }

        if (Object.keys(legacyImageFlat).length > 0) {
            const scrollrRaw = await guardedHistoryStorageGet(STORAGE_KEY_SCROLLR);
            const scrollrState = (scrollrRaw && typeof scrollrRaw === "object" && !Array.isArray(scrollrRaw)) ? (scrollrRaw as ScrollrStorage) : null;
            const bloomrRaw = await guardedStoryStorageGet(STORAGE_KEY_BLOOMR);
            const bloomrData = (bloomrRaw && typeof bloomrRaw === "object" && !Array.isArray(bloomrRaw)) ? (bloomrRaw as Record<string, any>) : {};
            const messengerRaw = legacyCombined ? legacyCombined : (await guardedHistoryStorageGet(STORAGE_KEY_DATA));
            const messengerData = messengerRaw ? tryParseMessengerStorage(messengerRaw) : null;

            const smartCategorized = await smartCategorizeImageRequests(legacyImageFlat, messengerData, scrollrState, bloomrData);
            if (hasAnyImageRequests(smartCategorized)) {
                await saveImageRequestsByCategory(smartCategorized);
            }
        }
        try { await guardedStoryStorageSet("nai_img_requests", "[DELETE]"); } catch {}
        try { await guardedStorageSet("nai_img_requests", "[DELETE]"); } catch {}

        api.v1.ui.toast("Storage migration completed.", { type: "success" });
        return true;
    } catch (e) {
        api.v1.error("Storage migration failed:", e);
        api.v1.ui.toast("Storage migration failed. Please backup and retry.", { type: "error" });
        return false;
    }
}

async function ensureLegacyMigrationCheckedOnce() {
    if (_legacyMigrationChecked) return;
    if (!_legacyMigrationInFlight) {
        _legacyMigrationInFlight = (async () => {
            await checkAndMigrateLegacyData();
            _legacyMigrationChecked = true;
        })().finally(() => {
            _legacyMigrationInFlight = null;
        });
    }
    await _legacyMigrationInFlight;
}

