// ── Storage: guarded wrappers ───────────────────────────────────────────────
// Host may intermittently coerce object payloads to literal "[object Object]".
// We normalize object writes to JSON strings and parse object-like reads back.
const _rawStorageGet = api.v1.storage.get.bind(api.v1.storage);
const _rawStorageSet = api.v1.storage.set.bind(api.v1.storage);
const _rawStoryStorageGet = api.v1.storyStorage.get.bind(api.v1.storyStorage);
const _rawStoryStorageSet = api.v1.storyStorage.set.bind(api.v1.storyStorage);
const _rawHistoryStorageGet = api.v1.historyStorage.get.bind(api.v1.historyStorage);
const _rawHistoryStorageSet = api.v1.historyStorage.set.bind(api.v1.historyStorage);
const _corruptStorageWarnedKeys = new Set<string>();
const _corruptStoryStorageWarnedKeys = new Set<string>();
const _corruptHistoryStorageWarnedKeys = new Set<string>();

// Self-healingkeys (such as contacts_data) attempt silent recovery first; only toast if unrecoverable.
const _selfHealingStoryStorageKeys = new Set<string>([STORAGE_KEY_CONTACTS]);

function _serializeStorageValue(value: any, key = ""): any {
    if (value !== null && value !== undefined && typeof value === "object") {
        let json: string;
        try {
            json = JSON.stringify(value);
        } catch (err) {
            // Never fall back to returning the raw object — the host coerces objects to literal "[object Object]".
            const seen = new WeakSet<object>();
            json = JSON.stringify(value, (_k, v) => {
                if (typeof v === "bigint") return v.toString();
                if (v !== null && typeof v === "object") {
                    if (seen.has(v)) return undefined;
                    seen.add(v);
                }
                return v;
            });
        }
        if (typeof json !== "string" || json === "[object Object]") {
            throw new Error(`[Storage] Refused to write non-serialized object to key "${key || "unknown"}".`);
        }
        return json;
    }
    if (value === "[object Object]") {
        throw new Error(`[Storage] Refused to write literal "[object Object]" to key "${key || "unknown"}".`);
    }
    return value;
}

function _tryParseObjectLikeStorageValue(raw: any): any {
    if (raw === "[object Object]") return null;
    if (typeof raw !== "string") return raw;
    const trimmed = raw.trim();
    const looksLikeObject = trimmed.startsWith("{") && trimmed.endsWith("}");
    const looksLikeArray = trimmed.startsWith("[") && trimmed.endsWith("]");
    if (!looksLikeObject && !looksLikeArray) return raw;
    try {
        const once = JSON.parse(trimmed);
        // Unwrap double-encoded JSON strings if encountered
        if (typeof once === "string") {
            const inner = once.trim();
            if ((inner.startsWith("{") && inner.endsWith("}")) || (inner.startsWith("[") && inner.endsWith("]"))) {
                try { return JSON.parse(inner); } catch { return once; }
            }
        }
        return once;
    } catch {
        return raw;
    }
}

function _makeGuardedGetter(
    rawGet: (k: string) => Promise<any>,
    warned: Set<string>,
    label: string,
    suppressToastKeys?: Set<string>
) {
    return async function <T = any>(key: string): Promise<T | null> {
        const raw = await rawGet(key);
        const parsed = _tryParseObjectLikeStorageValue(raw);
        if (raw === "[object Object]") {
            if (!(suppressToastKeys && suppressToastKeys.has(key)) && !warned.has(key)) {
                warned.add(key);
                api.v1.ui.toast(`DATA CORRUPTION DETECTED IN ${label} KEY: ${key}.`, { type: "error" });
            }
            return null;
        }
        return parsed as T;
    };
}
// 9.1.2: only the contact list (and its backup) is written as text. 9.1.1 wrote
// every key as text, which changed the format of all saved data at once; after
// that players saw Scrollr stall and messages vanish. Everything else goes back
// to being written as an object, as in 9.1.0. Reads accept either form, so data
// saved by 9.1.1 still loads. A literal "[object Object]" is still refused.
const _textStorageKeys = new Set<string>([STORAGE_KEY_CONTACTS, STORAGE_KEY_CONTACTS_BACKUP]);
function _makeGuardedSetter(rawSet: (k: string, v: any) => Promise<void>) {
    return async (key: string, value: any): Promise<void> => {
        if (_textStorageKeys.has(key)) {
            await rawSet(key, _serializeStorageValue(value, key));
            return;
        }
        if (value === "[object Object]") {
            throw new Error(`[Storage] Refused to write literal "[object Object]" to key "${key || "unknown"}".`);
        }
        await rawSet(key, value);
    };
}

const guardedStorageGet = _makeGuardedGetter(_rawStorageGet, _corruptStorageWarnedKeys, "STORAGE");
const guardedStorageSet = _makeGuardedSetter(_rawStorageSet);
async function guardedStorageGetOrDefault<T = any>(key: string, defaultValue: T): Promise<T> {
    const value = await guardedStorageGet<T>(key);
    return value === null || value === undefined ? defaultValue : value;
}
const _guardedStoryStorageGetInner = _makeGuardedGetter(_rawStoryStorageGet, _corruptStoryStorageWarnedKeys, "STORY STORAGE", _selfHealingStoryStorageKeys);
const _guardedStoryStorageSetInner = _makeGuardedSetter(_rawStoryStorageSet);
// 9.1.11: lorebook data in memory (storage/lorebook-data.ts). Reads of the
// contact list, character sheets, Bloomr and Lustron fill in values from the
// <<<NAIPHONE_DATA>>> blocks, and writes leave out values equal to the blocks.
async function guardedStoryStorageGet<T = any>(key: string): Promise<T | null> {
    return npdMemDecode(key, await _guardedStoryStorageGetInner<T>(key));
}
async function guardedStoryStorageSet(key: string, value: any): Promise<void> {
    await _guardedStoryStorageSetInner(key, await npdMemEncode(key, value));
}
const guardedHistoryStorageGet = _makeGuardedGetter(_rawHistoryStorageGet, _corruptHistoryStorageWarnedKeys, "HISTORY STORAGE");
const guardedHistoryStorageSet = _makeGuardedSetter(_rawHistoryStorageSet);

// 9.1.2: 9.1.1 replaced NovelAI's own storage functions with these wrappers for
// every caller. That is removed; the script's own code already calls the
// guarded functions directly.

