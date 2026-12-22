// ── UI: phone window ────────────────────────────────────────────────────────

type PhoneWindowHandle = Awaited<ReturnType<typeof api.v1.ui.window.open>>;

let _phoneWindowHandle: PhoneWindowHandle | null = null;

let _phoneWindowHandleVersion = 0;

// 8.44.0: NovelAI refuses a whole window if one piece of it is malformed
// ("options has unexpected keys: 0, 1, 2 ..."). That is what a bare string looks
// like when it ends up where a UI part belongs: its letters become keys 0..N.
// One chat had such a piece and could never open. Before opening, every part
// is checked: stray text becomes a text part, empty slots are dropped, and an
// object with letter-keys has them removed. Each fix is logged with its path
// so the source can be found.
function sanitizeUiParts(parts: any[], path: string, fixes: string[]): any[] {
    const out: any[] = [];
    for (let i = 0; i < (parts || []).length; i++) {
        const p = parts[i];
        const here = `${path}[${i}]`;
        if (p === null || p === undefined || p === false || p === true) { fixes.push(`${here}: empty slot dropped`); continue; }
        if (typeof p === "string" || typeof p === "number") {
            fixes.push(`${here}: text "${String(p).slice(0, 40)}" wrapped`);
            out.push(api.v1.ui.part.text({ text: String(p) }));
            continue;
        }
        if (Array.isArray(p)) { out.push(...sanitizeUiParts(p, here, fixes)); fixes.push(`${here}: nested list flattened`); continue; }
        if (typeof p !== "object") { fixes.push(`${here}: ${typeof p} dropped`); continue; }
        sanitizeUiObject(p, here, fixes);
        out.push(p);
    }
    return out;
}
function sanitizeUiObject(o: any, path: string, fixes: string[]): void {
    const numericKeys = Object.keys(o).filter(k => /^\d+$/.test(k));
    if (numericKeys.length) {
        const spelled = numericKeys.sort((a, b) => +a - +b).map(k => String(o[k])).join("").slice(0, 40);
        fixes.push(`${path}: letter-keys removed ("${spelled}")`);
        for (const k of numericKeys) delete o[k];
    }
    for (const k of Object.keys(o)) {
        let v = o[k];
        // 8.44.2: text-like fields that hold a list of letters or a String object,
        // and a content that is a bare string, are turned back into what NovelAI expects.
        if (["text", "id", "title", "iconId", "placeholder", "src", "label", "alt"].indexOf(k) !== -1 && v !== null && v !== undefined && typeof v === "object") {
            o[k] = Array.isArray(v) ? v.map((x: any) => String(x)).join("") : String(v);
            fixes.push(`${path}.${k}: ${Array.isArray(v) ? "list" : "object"} turned into text "${String(o[k]).slice(0, 40)}"`);
            continue;
        }
        if (k === "content" && v !== undefined && v !== null && !Array.isArray(v)) {
            o[k] = typeof v === "object" ? [v] : [api.v1.ui.part.text({ text: String(v) })];
            fixes.push(`${path}.content: ${typeof v} wrapped into a list`);
            v = o[k];
        }
        if (k === "style" && v && typeof v === "object") {
            const nk = Object.keys(v).filter(x => /^\d+$/.test(x));
            if (nk.length) { fixes.push(`${path}.style: letter-keys removed`); for (const x of nk) delete v[x]; }
            continue;
        }
        if (Array.isArray(v) && (k === "content" || v.some((x: any) => x && typeof x === "object" && typeof x.type === "string") || v.some((x: any) => Array.isArray(x)))) {
            o[k] = sanitizeUiParts(v, `${path}.${k}`, fixes);
        } else if (v && typeof v === "object" && !Array.isArray(v) && typeof (v as any).type === "string") {
            sanitizeUiObject(v, `${path}.${k}`, fixes);
        }
    }
}

// 8.45.0: when NovelAI refuses a window and nothing looks wrong, find the
// piece by trial: open the window with half the pieces removed, keep the half
// that still fails, and go down until one piece is left. That piece becomes a
// placeholder, its contents go to the console, and the window opens without it.
// Only runs after a refusal; at most ~40 test opens.
async function isolateRefusedPart(options: any): Promise<boolean> {
    let tries = 0;
    const tryOpen = async (): Promise<boolean> => {
        if (++tries > 48) throw new Error("too many tries");
        try {
            const _h = await api.v1.ui.window.open(options);
            if (options && options.id === "chat-sim-main-window") registerPhoneWindowHandle(_h, options.id);
            return true;
        } catch { return false; }
    };
    const describe = (p: any): string => {
        try {
            return JSON.stringify(p, (k, v) => typeof v === "function" ? "[fn]" : (typeof v === "string" && v.length > 120 ? v.slice(0, 120) + "…" : v)).slice(0, 1500);
        } catch (e) { return String(e); }
    };
    // Narrow within one list; returns the index of the failing element, or -1.
    const findInList = async (list: any[]): Promise<number> => {
        let lo = 0, hi = list.length;            // culprit somewhere in [lo, hi)
        const original = list.slice();
        const setVisible = (a: number, b: number) => {
            list.length = 0;
            original.forEach((x, i) => { if (i < a || i >= b) list.push(x); });
        };
        // First: does removing the whole list make it open?
        setVisible(0, original.length);
        const okWithout = await tryOpen();
        list.length = 0; original.forEach(x => list.push(x));
        if (!okWithout) return -1;
        while (hi - lo > 1) {
            const mid = Math.floor((lo + hi) / 2);
            setVisible(lo, mid);                  // remove the first half
            const ok = await tryOpen();
            list.length = 0; original.forEach(x => list.push(x));
            if (ok) hi = mid; else lo = mid;
        }
        return lo;
    };
    try {
        let list: any[] = options.content;
        let path = "window";
        for (let depth = 0; depth < 30 && Array.isArray(list) && list.length; depth++) {
            const idx = await findInList(list);
            if (idx < 0) break;
            const el = list[idx];
            path += `.content[${idx}]`;
            if (el && typeof el === "object" && Array.isArray(el.content) && el.content.length) {
                // Is it the piece itself, or something inside it?
                const inner = el.content.slice();
                el.content.length = 0;
                const okEmpty = await tryOpen();
                inner.forEach((x: any) => el.content.push(x));
                if (okEmpty) { list = el.content; continue; }
            }
            let _dupNote = "";
            try {
                if (el && typeof el.id === "string") {
                    const _n = (JSON.stringify(options.content, (k, v) => typeof v === "function" ? undefined : v).split(JSON.stringify(el.id)).length - 1);
                    if (_n > 1) _dupNote = ` (its id appears ${_n} times)`;
                }
            } catch {}
            api.v1.error(`[UI] found the piece NovelAI refuses at ${path}${_dupNote}:`, describe(el));
            // 8.48.0: is it this piece, or is the window simply too big? Put it
            // back and take out a different one instead.
            if (list.length > 1) {
                const _other = idx > 0 ? idx - 1 : idx + 1;
                const _saved = list.slice();
                list.splice(_other, 1);
                const _okOther = await tryOpen();
                list.length = 0; _saved.forEach(x => list.push(x));
                if (_okOther) {
                    api.v1.error(`[UI] removing a different piece also lets it open: the window is too big for NovelAI, not broken. ${uiWindowStats(options)}`);
                    return false;
                }
            }
            // 8.47.0: try to keep the piece working instead of hiding it.
            const _variants: Array<[string, () => any]> = [
                ["without its id", () => { const c = { ...el }; delete c.id; return c; }],
                ["without its style", () => { const c = { ...el }; delete c.style; return c; }],
                ["without its id and style", () => { const c = { ...el }; delete c.id; delete c.style; return c; }],
            ];
            for (const [_label, _mk] of _variants) {
                if (_label.indexOf("id") !== -1 && !(el && el.id)) continue;
                if (_label.indexOf("style") !== -1 && !(el && el.style)) continue;
                list[idx] = _mk();
                if (await tryOpen()) {
                    api.v1.error(`[UI] that piece opens ${_label}.`);
                    if (_label.indexOf("id") !== -1 && el && typeof el.id === "string") await rememberUiStripId(el.id);
                    return true;
                }
            }
            list[idx] = api.v1.ui.part.text({ text: "\u26A0 Part of this chat could not be shown (details in the console).", style: { fontSize: "0.75em", opacity: "0.7", margin: "4px 0" } });
            return await tryOpen();
        }
    } catch (e) { api.v1.error("[UI] isolate failed", e); }
    return false;
}

function uiWindowStats(options: any): string {
    let nodes = 0, fns = 0;
    const seen = new Set<any>();
    const walk = (v: any, d: number) => {
        if (!v || typeof v !== "object" || d > 200 || seen.has(v)) return;
        seen.add(v);
        if (Array.isArray(v)) { v.forEach(x => walk(x, d + 1)); return; }
        if (typeof v.type === "string") nodes++;
        for (const k of Object.keys(v)) { if (typeof v[k] === "function") fns++; else if (k !== "style") walk(v[k], d + 1); }
    };
    walk(options, 0);
    let bytes = 0;
    try { bytes = JSON.stringify(options, (k, v) => typeof v === "function" ? undefined : v).length; } catch {}
    return `(${nodes} pieces, ${fns} buttons/handlers, ${Math.round(bytes / 1024)} KB)`;
}

// 8.44.1: when NovelAI still refuses a window, list the places that could be
// the culprit: anything N letters long where it says "keys 0..N-1", any object
// with letter-keys, and any list inside a list. Logged so it can be fixed at source.
function diagnoseUiRefusal(options: any, err: any): void {
    try {
        const msg = String((err && (err.message || err)) || "");
        const m = msg.match(/unexpected keys:\s*([\d,\s]+)/);
        const n = m ? m[1].split(",").filter(x => x.trim()).length : 0;
        const hits: string[] = [];
        const seen = new Set<any>();
        const STRING_KEYS = new Set(["text", "id", "title", "iconId", "placeholder", "src", "label", "initialValue", "alt"]);
        const walk = (v: any, path: string, key: string, depth: number) => {
            if (hits.length >= 40 || depth > 60) return;
            if (v === null || v === undefined || typeof v === "function") return;
            if (typeof v !== "object") return;
            if (seen.has(v)) return;
            seen.add(v);
            if (key === "style") {
                for (const sk of Object.keys(v)) {
                    const sv = v[sk];
                    if (sv !== null && typeof sv === "object") hits.push(`${path}.${sk}: style value is ${Array.isArray(sv) ? "a list" : "an object"}`);
                }
                return;
            }
            if (v instanceof String) { hits.push(`${path}: String object "${String(v).slice(0, 40)}"`); return; }
            if (Array.isArray(v)) {
                if (STRING_KEYS.has(key)) hits.push(`${path}: list where text belongs (${v.length}) "${v.slice(0, 20).join("")}"`);
                else if (key !== "content" && key !== "" && v.length === n) hits.push(`${path}: list of ${n} under "${key}"`);
                v.forEach((x, i) => {
                    if (Array.isArray(x)) hits.push(`${path}[${i}]: list inside a list (${x.length})`);
                    else if (key === "content" && (typeof x !== "object" || x === null)) hits.push(`${path}[${i}]: ${typeof x} in content "${String(x).slice(0, 30)}"`);
                    walk(x, `${path}[${i}]`, "", depth + 1);
                });
                return;
            }
            if (STRING_KEYS.has(key)) hits.push(`${path}: object where text belongs`);
            const keys = Object.keys(v);
            if (keys.some(k => /^\d+$/.test(k))) hits.push(`${path}: has letter-keys (${keys.length})`);
            for (const k of keys) {
                const kv = v[k];
                if (STRING_KEYS.has(k) && kv !== null && kv !== undefined && typeof kv !== "string" && typeof kv !== "number" && typeof kv !== "boolean") hits.push(`${path}.${k}: ${Array.isArray(kv) ? "list" : typeof kv} where text belongs`);
                if (k === "content" && kv !== undefined && !Array.isArray(kv)) hits.push(`${path}.content is ${typeof kv}${typeof kv === "string" ? ` "${String(kv).slice(0, 30)}"` : ""}, not a list`);
                walk(kv, `${path}.${k}`, k, depth + 1);
            }
        };
        walk(options, "window", "", 0);
        api.v1.error(`[UI] window refused (${n || "?"} keys). Suspects:`, hits.length ? hits.join(" | ") : "none found");
    } catch (e) { api.v1.error("[UI] diagnose failed", e); }
}
// 8.46.0: NovelAI refuses a whole window when two pieces in it share an id
// (it reports this as "options has unexpected keys: 0, 1, 2..."). A chat with
// the same message saved twice did exactly that once Load Older reached the
// second copy. Later copies get a unique id; a piece object used twice is copied.
function cloneUiPart(v: any, depth: number = 0): any {
    if (depth > 80 || v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(x => cloneUiPart(x, depth + 1));
    const o: any = {};
    for (const k of Object.keys(v)) o[k] = (k === "style") ? { ...v[k] } : cloneUiPart(v[k], depth + 1);
    return o;
}
// 8.47.0: ids NovelAI has refused in this story. A piece with one of these
// ids is shown without its id (it works the same; the id only names it).
const _uiStripIds = new Set<string>();
let _uiStripIdsLoaded = false;
async function loadUiStripIds(): Promise<void> {
    if (_uiStripIdsLoaded) return;
    _uiStripIdsLoaded = true;
    try {
        // Forgotten on every new script version: a refusal last version says
        // nothing about this one, and old entries could hide bridge hooks.
        const ver = await guardedStoryStorageGet("ui_strip_ids_ver");
        if (ver !== SCRIPT_VERSION) {
            await guardedStoryStorageSet("ui_strip_ids", []);
            await guardedStoryStorageSet("ui_strip_ids_ver", SCRIPT_VERSION);
        } else {
            const v = await guardedStoryStorageGet("ui_strip_ids");
            if (Array.isArray(v)) v.forEach((x: any) => { if (typeof x === "string" && !UI_BRIDGE_ID_RE.test(x)) _uiStripIds.add(x); });
        }
    } catch {}
}
// Ids the bridge finds things by. Removing or renaming one breaks that feature
// for good, so they are never remembered as "refused" (8.71.0).
const UI_BRIDGE_ID_RE = /^(chat-sim-|chat-scroll-area|chat-force|nai-|msg-|scrollr|bloomr|lustron|discard|streamr|cards-|card-image-|instr-|clock-|settings-|edit-contact-|ext-)/;
async function rememberUiStripId(id: string): Promise<void> {
    if (UI_BRIDGE_ID_RE.test(id)) return;
    _uiStripIds.add(id);
    try { await guardedStoryStorageSet("ui_strip_ids", Array.from(_uiStripIds).slice(-200)); } catch {}
}
function dedupeUiIds(root: any, fixes: string[]): void {
    const seen = new Map<string, number>();
    const visited = new Set<any>();
    const walk = (v: any, path: string, depth: number) => {
        if (!v || typeof v !== "object" || depth > 80) return;
        if (Array.isArray(v)) {
            for (let i = 0; i < v.length; i++) {
                const x = v[i];
                if (x && typeof x === "object" && visited.has(x)) {
                    v[i] = cloneUiPart(x);
                    fixes.push(`${path}[${i}]: same piece used twice`);
                }
                walk(v[i], `${path}[${i}]`, depth + 1);
            }
            return;
        }
        if (visited.has(v)) return;
        visited.add(v);
        if (typeof v.type === "string" && typeof v.id === "string" && v.id && _uiStripIds.has(v.id)) {
            delete v.id;
        }
        if (typeof v.type === "string" && typeof v.id === "string" && v.id) {
            const n = (seen.get(v.id) || 0) + 1;
            seen.set(v.id, n);
            if (n > 1 && /^nai-/.test(v.id)) {
                // A renamed bridge hook ("…~2") points at a message that does not
                // exist; without an id the copy is just inert.
                fixes.push(`${path}: duplicate bridge id "${v.id}" dropped`);
                delete v.id;
            } else if (n > 1) {
                fixes.push(`${path}: duplicate id "${v.id}"`);
                let nid = `${v.id}~${n}`;
                while (seen.has(nid)) nid += "x";
                seen.set(nid, 1);
                v.id = nid;
            }
        }
        if (Array.isArray(v.content)) walk(v.content, path + ".content", depth + 1);
    };
    walk(root && root.content, "window.content", 0);
}

function sanitizeWindowOptions(options: any, label: string): any {
    try {
        const fixes: string[] = [];
        sanitizeUiObject(options, label, fixes);
        dedupeUiIds(options, fixes);
        if (fixes.length) api.v1.error(`[UI] ${label}: fixed ${fixes.length} malformed piece(s) before opening:`, fixes.slice(0, 20).join(" | "));
    } catch (e) { api.v1.error("[UI] sanitize failed", e); }
    return options;
}

// 8.71.0: every way the phone window is opened is tracked the same way, so
// closing it from Messenger is noticed too (it used to pop back open).
function registerPhoneWindowHandle(handle: any, id: string): void {
    if (!handle) return;
    const version = ++_phoneWindowHandleVersion;
    _phoneWindowHandle = handle;
    currentWindowId = id || "chat-sim-main-window";
    // 9.1.11: every screen comes through here, so an app always learns that the player left it.
    void notifyActiveExternalAppOnLeave(_currentScreen);
    if (_currentScreen.startsWith("ext:")) _openExternalAppId = _currentScreen.slice(4);
    try {
        handle.closed.then(() => {
            if (_phoneWindowHandle === handle && _phoneWindowHandleVersion === version) {
                _phoneWindowHandle = null;
                currentWindowId = null;
                _extLaunchWaiting = "";
                void notifyActiveExternalAppOnLeave("");
            }
        }).catch(() => {});
    } catch {}
}
async function openMainPhoneWindow(options: WindowOptions): Promise<PhoneWindowHandle> {
    // 8.71.0: every screen carries the bridge's helpers (PNG settings, sounds,
    // version check), not only Messenger.
    try {
        const _c: any[] = Array.isArray((options as any).content) ? (options as any).content : null as any;
        if (_c) {
            const _hasIn = (list: any[], id: string): boolean => {
                for (let i = 0; i < list.length; i++) {
                    const p = list[i];
                    if (!p) continue;
                    if (p.id === id) return true;
                    if (Array.isArray(p.content) && _hasIn(p.content, id)) return true;
                }
                return false;
            };
            const _has = (id: string) => _hasIn(_c, id);
            const _add: any[] = [];
            if (!_has("nai-flexy-adopt")) _add.push(buildFlexyAdoptDoor());
            _add.push(...phoneCuePart());
            if (!_has("nai-required-bridge")) _add.push(requiredBridgePart());
            const _needKeepPng = !_has("nai-bridge-keep-png");
            const _needFitWin = !_has(FIT_WINDOW_PART_ID);
            const _needUpdateRepos = !_has(UPDATE_REPOS_PART_ID);
            const _needVersions = !_has(PHONE_VERSIONS_PART_ID);
            if (_needKeepPng || _needFitWin || _needUpdateRepos || _needVersions) {
                const [_keepPngP, _fitWinP, _updateReposP, _versionsP] = await Promise.all([
                    _needKeepPng ? bridgeKeepPngPart() : Promise.resolve(null),
                    _needFitWin ? bridgeFitWindowPart() : Promise.resolve(null),
                    _needUpdateRepos ? bridgeUpdateReposPart() : Promise.resolve(null),
                    _needVersions ? bridgePhoneVersionsPart() : Promise.resolve(null)
                ]);
                if (_keepPngP) _add.push(_keepPngP);
                if (_fitWinP) _add.push(_fitWinP);
                if (_updateReposP) _add.push(_updateReposP);
                if (_versionsP) _add.push(_versionsP);
            }
            if (!_has(TTS_CUE_PART_ID)) _add.push(ttsCuePart());
            if (!_has("nai-purge-image-ids")) {
                const _purgeNode = takePendingBridgeImagePurgePart(true);
                if (_purgeNode) _add.push(_purgeNode);
            }
            if (_add.length) (options as any).content = [..._c, ..._add];
        }
    } catch {}
    const handle = await api.v1.ui.window.open(sanitizeWindowOptions(options, String(options.id || "window")));
    registerPhoneWindowHandle(handle, String(options.id || "chat-sim-main-window"));
    return handle;
}

