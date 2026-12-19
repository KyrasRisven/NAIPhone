// ── Bloomr: storage ─────────────────────────────────────────────────────────

const STORAGE_KEY_BLOOMR = "bloomr_data";
const STORAGE_KEY_BLOOMR_LEGACY = "chat_sim_bloomr_data_v1";

async function getBloomrData(): Promise<Record<string, any>> {
    const data = await readBloomrData();
    _storeBases.set(data, cloneChatStateTree(data));
    return data;
}

async function readBloomrData(): Promise<Record<string, any>> {
    let raw = await guardedStoryStorageGet(STORAGE_KEY_BLOOMR);
    if (raw == null) {
        const legacyRaw = await guardedHistoryStorageGet(STORAGE_KEY_BLOOMR_LEGACY);
        if (legacyRaw != null) {
            await guardedStoryStorageSet(STORAGE_KEY_BLOOMR, legacyRaw);
            raw = legacyRaw;
        }
    }
    const stored = _tryParseObjectLikeStorageValue(raw);
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};

    // New format: { profiles: [ { id, ...profile } ] }
    const profilesRaw = (stored as any).profiles;
    if (Array.isArray(profilesRaw)) {
        const mapped: Record<string, any> = {};
        for (const item of profilesRaw) {
            if (!item || typeof item !== "object" || Array.isArray(item)) continue;
            const id = String((item as any).id || "").trim();
            if (!id) continue;
            const profile = { ...(item as any) };
            delete (profile as any).id;
            mapped[id] = profile;
        }
        return mapped;
    }

    // Compatibility: tolerate { profiles: { id: profile } }
    if (profilesRaw && typeof profilesRaw === "object" && !Array.isArray(profilesRaw)) {
        return profilesRaw as Record<string, any>;
    }

    // Legacy format: { id: profile, ... }
    return stored as Record<string, any>;
}

async function saveBloomrData(data: Record<string, any>): Promise<void> {
    const mine = data && typeof data === "object" && !Array.isArray(data) ? cloneChatStateTree(data) : {};
    // 9.1.11: only the profiles and fields that this caller changed. A like or a
    // delete on another profile during a long generation stays.
    await runInStoreQueue("bloomr", async () => {
        const base = _storeBases.get(data);
        await writeBloomrData(base ? csMergeRecords(base, mine, await readBloomrData(), true) : mine);
        if (base) _storeBases.set(data, mine);
    });
}

async function writeBloomrData(safeData: Record<string, any>): Promise<void> {
    // 9.1.6: profiles store no age (getContactKnownAge reads it). This drops an old one.
    const profiles = Object.entries(safeData).map(([id, profile]) => {
        const rec: any = { id, ...(profile && typeof profile === "object" && !Array.isArray(profile) ? profile : {}) };
        delete rec.age;
        return rec;
    });
    await guardedStoryStorageSet(STORAGE_KEY_BLOOMR, { profiles });
}

// 8.39.0: edit a Bloomr profile by hand (Edit mode). Saved field by field
// onto fresh data, so nothing generated meanwhile is lost.
// 8.51.0: your own Bloomr profile, one per character you play. Kept apart from
// the browsable profiles. Random texts can be prompted by it.
type BloomrMyProfile = { name: string; sex: string; location: string; interests: string[]; bio: string; lookingFor: string };

const STORAGE_KEY_BLOOMR_MINE = "bloomr_my_profiles";

async function getBloomrMyProfiles(): Promise<Record<string, BloomrMyProfile>> {
    try {
        const raw = _tryParseObjectLikeStorageValue(await guardedStoryStorageGet(STORAGE_KEY_BLOOMR_MINE));
        return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as any : {};
    } catch { return {}; }
}

async function getBloomrMyProfile(personaId: string): Promise<BloomrMyProfile | null> {
    const all = await getBloomrMyProfiles();
    const p = all[personaId];
    return p && typeof p === "object" && (String(p.bio || "").trim() || String(p.name || "").trim()) ? p : null;
}

