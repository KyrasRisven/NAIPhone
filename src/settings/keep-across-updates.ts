// ── Settings: keep across updates ───────────────────────────────────────────
// NovelAI resets a script's settings panel (Display Adult Content, Phone Sounds,
// the token limits and so on) to their defaults when a new version of the script
// is uploaded, and scripts cannot change the panel themselves. So every panel
// value is remembered here, and when a new version starts with a panel value
// that changed since the last version, the previous choice is used instead.
// Changing that setting in the panel afterwards always wins.
//
// Per setting, the memory holds: value (what the script last used), panel (what
// the panel last showed), version (the script version that saw it), and
// overridePanel (the panel value at the moment the previous choice was kept;
// set only while that override is active).
//
// 9.1.11: std is a short hash of the standard value (the default in the header) of that
// version. A value that equals it is not a choice of the player, so when a new version has
// another standard value, the setting follows it. tools/join.js puts the standard values of
// core/header.ts where the marker below is.
//
// The memory is saved in script storage and copied into the story, so it also
// survives the script being deleted and added again.
type ConfigMemoryEntry = { value: any; panel: any; version: string; overridePanel?: any; std?: string };
const CONFIG_STANDARDS: Record<string, any> = /*@config-standards*/{};
function _configHash(v: any): string { return npdHash(String(v).replace(/\s+/g, " ").trim()); }
type ConfigMemory = { keys: Record<string, ConfigMemoryEntry> };
const STORAGE_KEY_CONFIG_MEMORY = "config_memory";
let _configMemory: ConfigMemory | null = null;
let _configMemoryLoading: Promise<ConfigMemory> | null = null;
let _configMemorySaveTimer = false;
const _configRestoredThisRun: Record<string, any> = {};

function _sameConfigValue(a: any, b: any): boolean {
    if (a === b) return true;
    try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}

function _readConfigMemory(raw: any): ConfigMemory | null {
    if (!raw || typeof raw !== "object" || !raw.keys || typeof raw.keys !== "object") return null;
    return { keys: { ...raw.keys } };
}

async function _loadConfigMemory(): Promise<ConfigMemory> {
    if (_configMemory) return _configMemory;
    if (!_configMemoryLoading) {
        _configMemoryLoading = (async () => {
            let mem: ConfigMemory | null = null;
            try { mem = _readConfigMemory(await guardedStorageGet(STORAGE_KEY_CONFIG_MEMORY)); } catch { }
            if (!mem) {
                try { mem = _readConfigMemory(await guardedStoryStorageGet(STORAGE_KEY_CONFIG_MEMORY)); } catch { }
            }
            _configMemory = mem || { keys: {} };
            return _configMemory;
        })();
    }
    return _configMemoryLoading;
}

function _scheduleConfigMemorySave(): void {
    if (_configMemorySaveTimer) return;
    _configMemorySaveTimer = true;
    // Batch the writes from one render into a single save.
    Promise.resolve().then(async () => {
        _configMemorySaveTimer = false;
        const mem = _configMemory;
        if (!mem) return;
        try { await guardedStorageSet(STORAGE_KEY_CONFIG_MEMORY, mem); } catch { }
        try { await guardedStoryStorageSet(STORAGE_KEY_CONFIG_MEMORY, mem); } catch { }
    });
}

// Use in place of api.v1.config.get(key).
async function getConfigValue(key: string): Promise<any> {
    const panel = await api.v1.config.get(key);
    let mem: ConfigMemory;
    try { mem = await _loadConfigMemory(); } catch { return panel; }
    const e = mem.keys[key];
    const std = key in CONFIG_STANDARDS ? _configHash(CONFIG_STANDARDS[key]) : undefined;
    if (!e) {
        mem.keys[key] = { value: panel, panel, version: SCRIPT_VERSION, ...(std ? { std } : {}) };
        _scheduleConfigMemorySave();
        return panel;
    }
    let value: any;
    let changed = false;
    if (e.overridePanel !== undefined && _sameConfigValue(panel, e.overridePanel)) {
        // Still keeping the previous choice; the panel has not been touched.
        value = e.value;
    } else if (e.version !== SCRIPT_VERSION && !_sameConfigValue(panel, e.panel) && !_sameConfigValue(panel, e.value)
        && !(e.std && e.std !== std && _configHash(e.value) === e.std)) {
        // New version, and the panel no longer shows what it showed before: reset.
        e.overridePanel = panel;
        value = e.value;
        _configRestoredThisRun[key] = e.value;
        changed = true;
    } else {
        // The panel is the player's choice.
        value = panel;
        if (!_sameConfigValue(e.value, panel) || e.overridePanel !== undefined) changed = true;
        e.value = panel;
        delete e.overridePanel;
    }
    if (!_sameConfigValue(e.panel, panel) || e.version !== SCRIPT_VERSION || e.std !== std) changed = true;
    if (std) e.std = std; else delete e.std;
    e.panel = panel;
    e.version = SCRIPT_VERSION;
    if (changed) _scheduleConfigMemorySave();
    return value;
}

// Settings currently kept from a previous version while the panel shows otherwise.
async function getKeptConfigOverrides(): Promise<Record<string, any>> {
    const out: Record<string, any> = {};
    try {
        const mem = await _loadConfigMemory();
        for (const [k, e] of Object.entries(mem.keys)) if (e && e.overridePanel !== undefined) out[k] = e.value;
    } catch { }
    return out;
}

// Reads every panel setting once at start-up, so the previous choices are back
// in place before anything uses them, and says which ones were kept.
async function restoreConfigAfterUpdate(): Promise<void> {
    const keys = ["include_always_on", "opus_available", "use_gen_helpers", "enable_adult_content", "speed_over_safety", "extraction_token_limit", "injection_token_limit", "lustron_debug", "traffic_to_story", "sound_effects", "v5_image_budget", "texting_style", "clickr_cheat_hint", "image_model", "camera_prompt_v1", "camera_revise_v1", "chat_photo_story_pass", "chat_photo_two_step"];
    for (const k of keys) { try { await getConfigValue(k); } catch { } }
    const kept = Object.keys(_configRestoredThisRun);
    if (kept.length) {
        const names = kept.map(k => CONFIG_PRETTY_NAMES[k] || k).join(", ");
        api.v1.log(`[Settings] kept from the previous version: ${kept.join(", ")}`);
        try { api.v1.ui.toast(`Kept your settings from the last version: ${names}. Change them in the script's settings to override.`, { type: "info" }); } catch { }
    }
}

const CONFIG_PRETTY_NAMES: Record<string, string> = {
    include_always_on: "Include Always On Lore", opus_available: "Opus Mode", enable_adult_content: "Display Adult Content",
    speed_over_safety: "Speed Over Safety", extraction_token_limit: "Extraction Limit", injection_token_limit: "Injection Limit",
    lustron_debug: "Lustron Debug Panel", traffic_to_story: "Save Traffic Monitor In Story", use_gen_helpers: "Use Generation Helpers", sound_effects: "Phone Sounds", v5_image_budget: "V5 Image Budget",
    texting_style: "How Characters Text", clickr_cheat_hint: "Clickr: Grant Points", image_model: "Image Model",
    camera_prompt_v1: "Camera Snapshot Instruction", camera_revise_v1: "Camera Revise Instruction", chat_photo_story_pass: "Chat Photo Story Pass", chat_photo_two_step: "Texted Photos In Two Steps"
};

