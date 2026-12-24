// ── Settings: load & save ───────────────────────────────────────────────────
var _prefsSnap: { at: number; data: UserPrefs } | null = null;
var _prefsSnapEpoch = 0;
var _prefsLoadInFlight: { epoch: number; promise: Promise<UserPrefs> } | null = null;
const PREFS_SNAP_TTL_MS = 5000;
function invalidatePrefsSnap(): void {
    _prefsSnap = null;
    _prefsLoadInFlight = null;
    _prefsSnapEpoch++;
}

async function getPrefs(): Promise<UserPrefs> {
    if (_prefsSnap && Date.now() - _prefsSnap.at < PREFS_SNAP_TTL_MS) {
        return cloneChatStateTree(_prefsSnap.data);
    }
    const _epoch = _prefsSnapEpoch;
    if (_prefsLoadInFlight && _prefsLoadInFlight.epoch === _epoch) {
        return cloneChatStateTree(await _prefsLoadInFlight.promise);
    }
    const _p = (async (): Promise<UserPrefs> => {
        let stored = await guardedStorageGet(STORAGE_KEY_PREFS) as Partial<UserPrefs> | null;
        // If script storage has no settings (the script was deleted and added again),
        // fall back to the copy kept in the story.
        if (!stored || typeof stored !== "object") {
            try {
                const _backup = await guardedStoryStorageGet(STORAGE_KEY_PREFS_BACKUP);
                if (_backup && typeof _backup === "object") {
                    stored = _backup as Partial<UserPrefs>;
                    await guardedStorageSet(STORAGE_KEY_PREFS, stored);
                    api.v1.log("[Settings] restored phone settings from the copy in this story.");
                }
            } catch { }
        }
        const merged = { ...DEFAULT_PREFS, ...(stored || {}) } as UserPrefs;
        _genSettingsCache = normalizeGenSettings((merged as any).imageGen);
        merged.imageQualityPresets = {
            ...(DEFAULT_PREFS.imageQualityPresets || { "1": DEFAULT_PREFS.imageQualityTags }),
            ...((stored?.imageQualityPresets) || {})
        };
        merged.imageNegativePresets = {
            ...(DEFAULT_PREFS.imageNegativePresets || { "1": DEFAULT_PREFS.imageNegativeTags }),
            ...((stored?.imageNegativePresets) || {})
        };
        merged.modelColors = normalizeModelColors(stored?.modelColors);
        const rawThoughtWords = typeof merged.thoughtWordsLimit === "number" ? merged.thoughtWordsLimit : 32;
        const roundedThoughtWords = Math.round(rawThoughtWords / 4) * 4;
        merged.thoughtWordsLimit = Math.max(12, Math.min(96, roundedThoughtWords));
        const rawChatFontSize = typeof merged.chatFontSize === "number" ? merged.chatFontSize : 14;
        merged.chatFontSize = Math.max(8, Math.min(20, Math.round(rawChatFontSize)));
        merged.scrollrVisibility = merged.scrollrVisibility === true;
        merged.uiDensity = (merged as any).uiDensity === "touch" ? "touch" : "compact";
        merged.quickSwitcherBar = (merged as any).quickSwitcherBar === true;
        const storedAny = stored as Record<string, unknown> | null;
        if (merged.modelTemperatureOverride === undefined && typeof storedAny?.modelOverride === "boolean") {
            merged.modelTemperatureOverride = storedAny.modelOverride;
        }
        const modelCode = mapModelDisplayNameToCode(merged.modelName || "GLM 4.6") || "glm-4-6";
        const result = normalizeLlmInstructionFiltersPrefs(normalizeHomeAppPrefs(merged), modelCode);
        if (_prefsSnapEpoch === _epoch) {
            _prefsSnap = { at: Date.now(), data: cloneChatStateTree(result) };
        }
        return result;
    })();
    _prefsLoadInFlight = { epoch: _epoch, promise: _p };
    try {
        return cloneChatStateTree(await _p);
    } finally {
        if (_prefsLoadInFlight && _prefsLoadInFlight.epoch === _epoch) {
            _prefsLoadInFlight = null;
        }
    }
}

// Writes user preferences to api.v1.storage.
var _llmInstructionsSynced = false;

async function savePrefs(prefs: UserPrefs): Promise<void> {
    invalidatePrefsSnap();
    _genSettingsCache = normalizeGenSettings((prefs as any).imageGen);
    _llmInstructionsSynced = false;
    try {
        await guardedStorageSet(STORAGE_KEY_PREFS, prefs);
        // A copy in the story, in case the script is deleted and added again.
        try { await guardedStoryStorageSet(STORAGE_KEY_PREFS_BACKUP, prefs); } catch { }
    } finally {
        invalidatePrefsSnap();
    }
}

function mapModelDisplayNameToCode(modelName: string | undefined): string {
    if (modelName === "Llama 3 Erato") return "llama-3-erato-v1";
    if (modelName === "GLM 4.6") return "glm-4-6";
    if (modelName === "Xialong") return "xialong-v1";
    return modelName || "";
}

// Script model is always used; story temperature is kept unless modelTemperatureOverride is on.
async function getEffectiveGenParams(): Promise<any> {
    const base = await api.v1.generationParameters.get() as any;
    const prefs = await getPrefs();
    const overrides: any = {};
    if (prefs.modelName) overrides.model = mapModelDisplayNameToCode(prefs.modelName);
    if (prefs.modelTemperatureOverride === true && typeof prefs.modelTemperature === "number") {
        overrides.temperature = prefs.modelTemperature;
    }
    return { ...base, ...overrides };
}

function mapModelCodeToDisplayName(modelCode: string): string {
    if (modelCode === "glm-4-6") return "GLM 4.6";
    if (modelCode === "xialong-v1") return "Xialong";
    return modelCode;
}

