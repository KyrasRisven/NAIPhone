// ── Storage: lorebook data (<<<NAIPHONE_DATA>>>) ────────────────────────────
// 9.1.5: contacts (with character sheets), Bloomr profiles and Lustron creators
// as plain text in a disabled lorebook entry, like Mapr's <<<MAPR_DATA>>> and
// Dressr's <<<DRESSR_DATA>>>. No AI. docs/naiphone-lorebook-data.md describes
// the format: change the two together.
const NPD_START = "<<<NAIPHONE_DATA>>>";
const NPD_END = "<<<END_NAIPHONE_DATA>>>";
const NPD_ENTRY = "NAIPhone Data";
const NPD_PICS = "NAIPhone Data (pictures)"; // profile pictures, kept apart so the main entry stays easy to read
type NpdField = { d: string; k: string; t: string };
type NpdRec = { kind: string; head: string; f: Record<string, string> };
const npdNorm = (k: string): string => String(k || "").toLowerCase().replace(/[\s_-]/g, "");
// "t:a,b=c;...": t is s text, b true/false, n number, l list, j JSON. "b=c" is
// written as b and stored as c. Old keys (c) are read as well.
function npdSpec(def: string): NpdField[] {
    const out: NpdField[] = [];
    for (const part of def.split(";")) {
        const [t, keys] = part.split(":");
        for (const x of keys.split(",")) { const [d, k] = x.split("="); out.push({ d, k: k || d, t }); }
    }
    return out;
}
const NPD_CONTACT = npdSpec("s:name=displayName,activation_tags=fullName,gender,avatarPrompt,avatarColor,avatarDecryption,imageNegativeTags,styleOverride,forceTags,banTags,banWords,replyLanguage,localContext,emojiType,ttsVoice;n:emojiFrequency,replyVerbosity,textingStyle,ttsRate,ttsPitch,messengerInboxRate;b:inContacts,contactVisible,contextVisible,isOffline,allowRoleplay,narrateActions,enableVoice,soloPhotos,appendLoreTraits,strengthenLocalContext,scrollrActivity,lustronActivity,messengerInboxActivity;l:lorebookAwareness,chatsAwareness;j:textRules");
const NPD_BLOOMR = npdSpec("s:name,sex,location,bio,image;n:popularity,spiciness;l:interests");
const NPD_LUSTRON = npdSpec("s:name,description,direction;n:spiciness,income;b:active,freeAccess;l:fetishes,fetish,peers,tiers,collab,trivia");
const NPD_BLOCK_RX = /<<<NAIPHONE_DATA>>>([\s\S]*?)(?:<<<END_NAIPHONE_DATA>>>|$)/gi;

// A value with line breaks goes on the lines after "key:", indented 2 spaces.
// A list is "a, b, c", or one item per line when an item has a comma.
function npdPut(L: string[], key: string, v: any, t: string): void {
    if (v === undefined || v === null || v === "") return;
    let s: string;
    if (t === "l") {
        const a = (Array.isArray(v) ? v : []).map((x: any) => String(x).replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
        if (!a.length) return;
        s = a.some((x: string) => x.indexOf(",") >= 0) ? "\n" + a.join("\n") : a.join(", ");
    } else if (t === "j") {
        if (typeof v !== "object" || !Object.keys(v).length) return;
        s = JSON.stringify(v);
    } else s = t === "p" ? npdPicOut(v) : String(v).trim();
    if (!s) return;
    if (s.indexOf("\n") < 0) { L.push(`${key}: ${s}`); return; }
    L.push(`${key}:`);
    for (const ln of s.replace(/^\n/, "").split("\n")) L.push("  " + ln);
}
function npdGet(raw: string, t: string): any {
    const s = String(raw ?? "").trim();
    // 9.1.11: one item per line starts with a line break. The trim removed it, so a list with
    // one item that has a comma became several items.
    if (t === "l" && /^\s*\n/.test(String(raw ?? ""))) return s ? s.split("\n").map(x => x.trim()).filter(Boolean) : [];
    if (t === "b") return /^(true|yes|y|on|1)$/i.test(s) ? true : (/^(false|no|n|off|0)$/i.test(s) ? false : undefined);
    if (t === "n") { const n = Number(s); return s && isFinite(n) ? n : undefined; }
    if (t === "l") return s ? s.split(s.indexOf("\n") >= 0 ? "\n" : ",").map(x => x.trim()).filter(Boolean) : [];
    if (t === "j") { try { const o = JSON.parse(s); return o && typeof o === "object" && !Array.isArray(o) ? o : undefined; } catch { return undefined; } }
    if (t === "p") return npdPicIn(s);
    return s;
}
function npdApply(target: any, f: Record<string, string>, spec: NpdField[]): void {
    for (const x of spec) {
        const raw = f[npdNorm(x.d)] ?? f[npdNorm(x.k)];
        if (raw === undefined) continue;
        const v = npdGet(raw, x.t);
        // An empty name never wipes the name that is there.
        if (v === undefined || (!v && (x.k === "name" || x.k === "displayName"))) continue;
        target[x.k] = v;
    }
}
function npdWrite(L: string[], src: any, spec: NpdField[]): void {
    for (const x of spec) npdPut(L, x.d, src ? src[x.k] : undefined, x.t);
}
function npdHash(s: string): string {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16);
}
// Pictures. A base64 data URL is written as a "type byte-count" line, then its
// bytes in Z85 (5 characters for 4 bytes, where base64 needs 5.33), 1000 to a
// line. Load turns them back into the same data URL. A data: or http URL that
// someone wrote by hand is kept as it is. Strings are built from arrays:
// QuickJS copies the whole string on each +=.
const NPD_Z85 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#";
const NPD_B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function npdTable(a: string): Int16Array {
    const t = new Int16Array(128).fill(-1);
    for (let i = 0; i < a.length; i++) t[a.charCodeAt(i)] = i;
    return t;
}
function npdPicOut(url: string): string {
    const m = /^data:([^;,]+);base64,([\s\S]*)$/.exec(String(url || "").trim());
    if (!m) return String(url || "").trim();
    const t = npdTable(NPD_B64), b = m[2].replace(/[^A-Za-z0-9+\/]/g, "");
    const n = Math.floor(b.length * 3 / 4), bytes = new Uint8Array(n + 3);
    for (let i = 0, j = 0, acc = 0, bits = 0; i < b.length; i++) {
        acc = ((acc << 6) | t[b.charCodeAt(i)]) & 0xffffff;
        bits += 6;
        if (bits >= 8) { bits -= 8; if (j < n) bytes[j++] = (acc >> bits) & 255; }
    }
    const lines: string[] = [];
    let line: string[] = [];
    for (let i = 0; i < n; i += 4) {
        let v = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
        const q: string[] = [];
        for (let k = 0; k < 5; k++) { q.unshift(NPD_Z85.charAt(v % 85)); v = Math.floor(v / 85); }
        line.push(q.join(""));
        if (line.length >= 200) { lines.push(line.join("")); line = []; }
    }
    if (line.length) lines.push(line.join(""));
    return `${m[1]} ${n}\n${lines.join("\n")}`;
}
function npdPicIn(s: string): string {
    const m = /^([\w.+-]+\/[\w.+-]+)\s+(\d+)\s+([\s\S]+)$/.exec(String(s || "").trim());
    if (!m) return String(s || "").replace(/\s+/g, "");
    const t = npdTable(NPD_Z85), z = m[3].replace(/\s+/g, ""), n = Number(m[2]);
    const size = Math.ceil(n / 4) * 4;
    if (z.length < size / 4 * 5) return ""; // cut short: no picture beats a broken one
    const bytes = new Uint8Array(size);
    for (let i = 0, j = 0; j < size; i += 5, j += 4) {
        let v = 0;
        for (let k = 0; k < 5; k++) {
            const d = t[z.charCodeAt(i + k) & 127];
            if (d < 0) return "";
            v = v * 85 + d;
        }
        bytes[j] = v >>> 24; bytes[j + 1] = (v >>> 16) & 255; bytes[j + 2] = (v >>> 8) & 255; bytes[j + 3] = v & 255;
    }
    const out: string[] = [];
    for (let i = 0; i < n; i += 3) {
        const v = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
        out.push(NPD_B64.charAt((v >> 18) & 63) + NPD_B64.charAt((v >> 12) & 63)
            + (i + 1 < n ? NPD_B64.charAt((v >> 6) & 63) : "=") + (i + 2 < n ? NPD_B64.charAt(v & 63) : "="));
    }
    return `data:${m[1]};base64,${out.join("")}`;
}

function npdParse(text: string): { recs: NpdRec[]; raw: string } {
    const recs: NpdRec[] = [];
    let raw = "";
    const rx = new RegExp(NPD_BLOCK_RX.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = rx.exec(String(text || ""))) !== null) {
        raw += m[1];
        let cur: NpdRec | null = null, key = "", val: string[] = [];
        const flush = () => { if (cur && key) cur.f[key] = val.join("\n"); key = ""; val = []; };
        for (const line of m[1].split(/\r?\n/)) {
            const tr = line.trim();
            // Indented lines and empty lines continue the value of the last key.
            if (cur && key && (/^\s/.test(line) || !tr)) { val.push(line.replace(/^( {1,2}|\t)/, "")); continue; }
            if (!tr || tr.charAt(0) === "#" || tr.indexOf("//") === 0) continue;
            const h = tr.match(/^\[\s*(CONTACT|BLOOMR|LUSTRON)\s*(?::\s*([^\]]*))?\]$/i);
            if (h) { flush(); cur = { kind: h[1].toLowerCase(), head: (h[2] || "").trim(), f: {} }; recs.push(cur); continue; }
            const kv = tr.match(/^([A-Za-z][\w .-]*?)\s*:\s*(.*)$/);
            if (cur && kv) { flush(); key = npdNorm(kv[1]); val = [kv[2]]; continue; }
            if (cur && key) val.push(tr);
        }
        flush();
        if (rx.lastIndex === m.index) rx.lastIndex++;
    }
    return { recs, raw };
}
let _npdReadCache: { at: number; data: { ents: any[]; recs: NpdRec[]; hash: string } } | null = null;
function invalidateNpdReadCache(): void { _npdReadCache = null; }
async function npdReadLorebook(useCache = false): Promise<{ ents: any[]; recs: NpdRec[]; hash: string }> {
    if (useCache && _npdReadCache && Date.now() - _npdReadCache.at < 5000) {
        return _npdReadCache.data;
    }
    // The pictures entry goes last, so the contacts it names exist by then.
    const last = (e: any) => (e?.displayName === NPD_PICS ? 1 : 0);
    const sourceEnts = useCache ? await getLorebookEntriesBrief() : await api.v1.lorebook.entries();
    const ents: any[] = (sourceEnts || []).slice().sort((a: any, b: any) => last(a) - last(b) || String(a?.id || "").localeCompare(String(b?.id || "")));
    const recs: NpdRec[] = [];
    let raw = "";
    for (const e of ents) {
        if (!/<<<NAIPHONE_DATA>>>/i.test(String(e?.text || ""))) continue;
        const p = npdParse(e.text);
        raw += p.raw;
        recs.push(...p.recs);
    }
    const data = { ents, recs, hash: raw ? npdHash(raw) : "" };
    _npdReadCache = { at: Date.now(), data };
    return data;
}

// NovelAI refuses createEntry/updateEntry without this permission.
async function npdLorebookEdit(): Promise<boolean> {
    try {
        return (await api.v1.permissions.has("lorebookEdit" as any)) || !!(await api.v1.permissions.request("lorebookEdit" as any, "Required to save phone data to the lorebook."));
    } catch { return false; }
}

async function buildNaiphoneLoreData(): Promise<{ text: string; pics: string | null; counts: number[] }> {
    const s = await getChatState();
    const sheets = await getCharacterSheets();
    const byId: Record<string, any> = {};
    for (const e of (await api.v1.lorebook.entries()) || []) if (e?.id) byId[e.id] = e;
    const L: string[] = ["## APP IGNORE", NPD_START, "# Keep this entry disabled, with no keys. NAIPhone reads it with no AI: Settings > Data > Lorebook data.", ""];
    const P: string[] = ["## APP IGNORE", NPD_START, `# Profile pictures for the "${NPD_ENTRY}" entry. Each one is a "type byte-count" line, then the bytes in Z85.`, ""];
    const head = (kind: string, name: string, id: string, to = L) => {
        to.push(`[${kind}: ${String(name || id).replace(/[\[\]\r\n]/g, " ").trim()}]`, `lorebook_id: ${id}`);
    };
    const counts = [0, 0, 0, 0];
    for (const c of s.contacts) {
        if (!c || c.isGroup || c.lorebookId === SYSTEM_ID) continue;
        if (c.avatar) { head("CONTACT", c.displayName, c.lorebookId, P); npdPut(P, "avatar", c.avatar, "p"); P.push(""); counts[3]++; }
        // Your own profile: only what others see of it. Its picture is in P.
        if (c.lorebookId === PROTAGONIST_ID) {
            if (c.avatarDecryption) { head("CONTACT", c.displayName, c.lorebookId); npdPut(L, "avatarDecryption", c.avatarDecryption, "s"); L.push(""); }
            continue;
        }
        head("CONTACT", c.displayName, c.lorebookId);
        npdWrite(L, { ...c, localContext: getContactLocalContext(c) }, NPD_CONTACT);
        const sh = sheets[c.lorebookId];
        if (sh && sh.auto !== true && sheetHasContent(sh)) {
            if (sh.replace) L.push("sheet.replace: true");
            if (sh.dailyOutfit) L.push("sheet.daily_outfit: true");
            if (sh.adultOverride) L.push("sheet.adult_override: true");
            for (const k in sh.fields || {}) npdPut(L, "sheet." + k, sh.fields[k], "s");
            for (const k in sh.stats || {}) npdPut(L, "stat." + k, (sh.stats as any)[k], "n");
            // 9.1.10: one JSON line, since keys here lose their case and dashes and lorebook ids would not survive.
            npdPut(L, "sheet.crushes", sh.crushes || {}, "j");
        }
        // The entry text and keys let Load make the entry in a story without it.
        const e = byId[c.lorebookId];
        if (e) {
            npdPut(L, "keys", e.keys, "l");
            npdPut(L, "lore", String(e.text || "").replace(new RegExp(NPD_BLOCK_RX.source, "gi"), ""), "s");
        }
        L.push("");
        counts[0]++;
    }
    const bl = await getBloomrData();
    for (const id in bl) { head("BLOOMR", bl[id]?.name, id); npdWrite(L, bl[id], NPD_BLOOMR); L.push(""); counts[1]++; }
    const lu = (await getLustronData()).creators;
    for (const id in lu) { head("LUSTRON", lu[id].name, id); npdWrite(L, lu[id], NPD_LUSTRON); L.push(""); counts[2]++; }
    L.push(NPD_END);
    P.push(NPD_END);
    return { text: L.join("\n"), pics: counts[3] ? P.join("\n") : null, counts };
}

// Writes or replaces one of our entries. text null removes it.
async function npdWriteEntry(ents: any[], name: string, text: string | null): Promise<void> {
    const lb: any = api.v1.lorebook;
    const old = ents.find((e: any) => e && e.displayName === name);
    if (text === null) { if (old) await lb.removeEntry(old.id); return; }
    if (old && typeof lb.updateEntry === "function") { await lb.updateEntry(old.id, { text }); return; }
    if (old) await lb.removeEntry(old.id);
    await lb.createEntry({ id: old?.id || api.v1.uuid(), displayName: name, text, keys: [], enabled: false, forceActivation: false });
}

// 9.1.11: auto is the timed save (npdAutoSaveTick): no toast, and no write when
// the entries already hold the same text.
async function exportNaiphoneLoreData(auto = false): Promise<void> {
    if (_npdBusy) { if (!auto) api.v1.ui.toast("A save or load of the lorebook data is still running.", { type: "info" }); return; }
    _npdBusy = true;
    try {
        if (!(await npdLorebookEdit())) { api.v1.ui.toast("NAIPhone needs the lorebook permission to save there.", { type: "error" }); return; }
        const { text, pics, counts } = await buildNaiphoneLoreData();
        const ents = (await api.v1.lorebook.entries()) || [];
        if (auto) {
            const now = (name: string) => { const e = ents.find((x: any) => x && x.displayName === name); return e ? String(e.text || "") : null; };
            if (now(NPD_ENTRY) === text && now(NPD_PICS) === pics) return;
        }
        await npdWriteEntry(ents, NPD_ENTRY, text);
        // No pictures now: drop the old entry, or Load would bring them back.
        await npdWriteEntry(ents, NPD_PICS, pics);
        invalidateLorebookBriefCache();
        // Remember what is there now, so auto-load does not read our own save back.
        const ac = await getAppCache();
        ac.npd_hash = (await npdReadLorebook()).hash;
        await saveAppCache(ac);
        // 9.1.11: the entry now holds the phone's data, so that data can leave the story storage.
        if (await npdMemIsOn()) await npdMemRebase(true);
        const msg = `Saved to the "${NPD_ENTRY}" lorebook entry: ${counts[0]} contacts, ${counts[1]} Bloomr profiles, ${counts[2]} Lustron creators, ${counts[3]} profile pictures.`;
        if (auto) api.v1.log("[NAIPhone] auto-save: " + msg); else api.v1.ui.toast(msg, { type: "success" });
    } catch (e) {
        api.v1.error("[NAIPhone] lorebook data save failed", e);
        // The timed save shows one note per session at most.
        if (!auto || !_npdAutoSaveFailNoted) api.v1.ui.toast(auto ? "Auto-save to the lorebook failed. Details are in the console." : "Could not write the lorebook entry. Details are in the console.", { type: "error" });
        if (auto) _npdAutoSaveFailNoted = true;
    } finally {
        _npdBusy = false;
    }
}

// Merges every <<<NAIPHONE_DATA>>> block into the phone. A record matches by
// lorebook_id, else by name. Fields the block leaves out are kept.
// auto: from the phone opening; runs only when the blocks changed.
async function importNaiphoneLoreData(auto = false): Promise<boolean> {
    if (_npdBusy) { if (!auto) api.v1.ui.toast("A save or load of the lorebook data is still running.", { type: "info" }); return false; }
    _npdBusy = true;
    try { return await npdImport(auto); } finally { _npdBusy = false; }
}
async function npdImport(auto: boolean): Promise<boolean> {
    // 9.1.11: auto-load reuses the recent lorebook read from npdMemSnap() instead of reading twice.
    const { ents, recs, hash } = await npdReadLorebook(auto);
    const ac = await getAppCache();
    if (!recs.length) { if (!auto) api.v1.ui.toast("No <<<NAIPHONE_DATA>>> block found in the lorebook.", { type: "warning" }); return false; }
    if (auto && ac.npd_hash === hash) return false;
    const s = await getChatState();
    const sheets = await getCharacterSheets();
    const bl = await getBloomrData();
    const lu = await getLustronData();
    const byId: Record<string, any> = {};
    for (const e of ents) if (e?.id) byId[e.id] = e;
    const lc = (x: any) => String(x || "").trim().toLowerCase();
    const sheetKey: Record<string, string> = {};
    for (const sec of SHEET_SECTIONS) for (const x of sec.fields) sheetKey[npdNorm(x.key)] = x.key;
    const cnt = [new Set<string>(), new Set<string>(), new Set<string>()]; // ids, so two blocks for one character count once
    const skipped: string[] = [];
    let sheetsDirty = false;
    const gone = new Set<string>(Array.isArray(ac.npd_gone) ? ac.npd_gone : []);
    const resolve = (r: NpdRec): { id: string; name: string } => {
        const id = npdGet(r.f.lorebookid ?? r.f.id, "s");
        const name = npdGet(r.f.name ?? r.head, "s");
        if (id && (byId[id] || bl[id] || lu.creators[id] || s.contacts.some(c => c.lorebookId === id))) return { id, name };
        const c = name ? s.contacts.find(x => !x.isGroup && lc(x.displayName) === lc(name)) : null;
        if (c) return { id: c.lorebookId, name };
        const e = name ? ents.find(x => lc(x?.displayName) === lc(name)) : null;
        return { id: e ? e.id : "", name };
    };
    let meDirty = false;
    for (const r of recs) {
        const pic = r.f.avatar !== undefined ? npdGet(r.f.avatar, "p") : "";
        // Your own profile: only its picture and what others see of it.
        if (r.kind === "contact" && npdGet(r.f.lorebookid, "s") === PROTAGONIST_ID) {
            const me = ensurePlayerProfileContact(s, (await getPrefs()).protagonistName);
            if (pic) me.avatar = pic;
            if (r.f.avatardecryption !== undefined) me.avatarDecryption = npdGet(r.f.avatardecryption, "s");
            meDirty = true;
            continue;
        }
        let { id, name } = resolve(r);
        // 9.1.11: an automatic Load does not bring back a contact that the player
        // removed with "Delete everything". The Load button in Settings still does.
        const recId = id || npdGet(r.f.lorebookid ?? r.f.id, "s");
        if (auto && gone.has(recId) && !s.contacts.some(c => c.lorebookId === recId)) continue;
        if (r.kind === "contact") {
            if (!id) {
                // Not in this story: make the entry from lore and keys, like the JSON restore.
                const lore = npdGet(r.f.lore, "s");
                if (!lore || !name || !(await npdLorebookEdit())) { skipped.push(name || "?"); continue; }
                const want = npdGet(r.f.lorebookid, "s");
                id = want && !byId[want] ? want : api.v1.uuid();
                const keys = npdGet(r.f.keys, "l");
                await api.v1.lorebook.createEntry({ id, displayName: name, text: lore, keys: keys.length ? keys : [name] });
                byId[id] = { id, displayName: name, text: lore };
                invalidateLorebookBriefCache();
            }
            let c = s.contacts.find(x => x.lorebookId === id);
            if (!c) { c = buildNewContactFromLorebookEntry(byId[id] || { id, displayName: name }); s.contacts.push(c); }
            // 9.1.11: the block can be older than a Delete. An automatic Load keeps the contact deleted.
            const stayDeleted = auto && c.inContacts === false;
            npdApply(c, r.f, NPD_CONTACT);
            if (stayDeleted) c.inContacts = false;
            if (pic) c.avatar = pic;
            if (c.emojiType && ["eastern", "unicode", "western", "simple"].indexOf(c.emojiType) < 0) delete c.emojiType;
            if (c.gender) c.gender = parseGenderToken(c.gender);
            c.charId = cleanNameForContext(c.displayName);
            const sk = Object.keys(r.f).filter(k => /^(sheet|stat)\./.test(k));
            if (sk.length) {
                const old = sheets[id];
                const sh: CharacterSheet = old && old.auto !== true ? old : { fields: {}, stats: {} };
                delete sh.auto;
                for (const k of sk) {
                    const v = npdGet(r.f[k], "s"), sub = k.slice(k.indexOf(".") + 1);
                    if (sub === "crushes") {
                        sh.crushes = cleanCrushes(npdGet(r.f[k], "j"));
                    } else if (k.indexOf("stat.") === 0) {
                        const st = SHEET_STAT_IDS.find(x => x === sub), n = parseInt(v, 10);
                        if (st && n >= 1 && n <= 10) sh.stats[st] = n;
                    } else if (sub === "replace") sh.replace = npdGet(v, "b") === true;
                    else if (sub === "dailyoutfit") sh.dailyOutfit = npdGet(v, "b") === true;
                    else if (sub === "adultoverride") sh.adultOverride = npdGet(v, "b") === true;
                    else if (sheetKey[sub]) sh.fields[sheetKey[sub]] = v;
                }
                sheets[id] = sh;
                sheetsDirty = true;
            }
            cnt[0].add(id);
            continue;
        }
        if (r.kind === "lustron" && !id) id = Object.keys(lu.creators).find(k => lc(lu.creators[k].name) === lc(name)) || "";
        if (!id) { skipped.push(name || "?"); continue; }
        if (r.kind === "bloomr") {
            const p: any = { ...(bl[id] || {}) };
            npdApply(p, r.f, NPD_BLOOMR);
            if (!p.name) p.name = name;
            delete p.age;
            if (!(await isContactKnownAdult(id, { sheets, entries: Object.values(byId) }))) { skipped.push(`${p.name} (under 18 or no known age)`); continue; }
            // A new photo prompt takes a new photo, as in Edit profile.
            if (p.image && p.image !== String(bl[id]?.image || "")) {
                try {
                    const imageId = api.v1.uuid();
                    await upsertImgRequest(imageId, p.image, 'S', true, false, s.contacts.find(c => c.lorebookId === id) || null, { sourceApp: "bloomr", fallbackCharName: p.name, preciseReferenceContactIds: [id] });
                    p.imageId = imageId;
                } catch (e) { api.v1.error("[Bloomr] lorebook data photo failed", e); }
            }
            bl[id] = p;
            cnt[1].add(id);
        } else if (r.kind === "lustron") {
            if (!(await isContactKnownAdult(id, { sheets, entries: Object.values(byId) }))) { skipped.push(`${name} (under 18 or no known age)`); continue; }
            const cr: any = lu.creators[id] || lustronNormalizeCreator({ name });
            npdApply(cr, r.f, NPD_LUSTRON);
            lu.creators[id] = lustronNormalizeCreator(cr);
            cnt[2].add(id);
        }
    }
    if (cnt[0].size || meDirty) await saveChatState(s);
    if (sheetsDirty) await guardedStoryStorageSet(STORAGE_KEY_SHEETS, sheets);
    if (cnt[1].size) await saveBloomrData(bl);
    if (cnt[2].size) await saveLustronData(lu);
    // 9.1.12: re-read app_cache so concurrent writes during import (such as location_chat_place_key) stay.
    const acFresh = await getAppCache();
    acFresh.npd_hash = hash;
    await saveAppCache(acFresh);
    api.v1.ui.toast(`Loaded from the lorebook: ${cnt[0].size} contacts, ${cnt[1].size} Bloomr profiles, ${cnt[2].size} Lustron creators.` + (skipped.length ? ` Skipped (no lorebook entry or under 18): ${skipped.join(", ")}.` : ""), { type: skipped.length ? "warning" : "success" });
    // 9.1.11: the blocks changed, so read them again and write the data against them.
    invalidateNpdReadCache();
    if (await npdMemIsOn()) await npdMemRebase(true);
    if ((cnt[0].size > 0 || meDirty) && await locationChatAvailable()) {
        try { await syncLocationChat(); } catch {}
    }
    return cnt[0].size > 0 || meDirty || sheetsDirty || cnt[1].size > 0 || cnt[2].size > 0;
}

// ── 9.1.11: lorebook data in memory (AppCache.npd_mem) ──
// With the option on, a value that equals the value in the <<<NAIPHONE_DATA>>>
// blocks is not written to the story storage. The record keeps the key in
// "npdLb", and each read fills the key again from the blocks. NAIPhone reads
// the blocks once per session into memory (_npdSnapP). A value that the player
// changed in the phone differs from the block, so the story storage keeps it:
// nothing is lost, and Save to Lorebook makes the value leave the storage.
// The code runs inside guardedStoryStorageGet/Set (storage/guarded-wrappers.ts),
// so every read and write of the four keys below goes through it. A read fills
// "npdLb" keys even with the option off, so stored data never needs the option.
// A key that the blocks no longer hold stays in "npdLb", and a later read fills
// it when the block comes back.
type NpdSnap = { contacts: Record<string, any>; sheets: Record<string, any>; bloomr: Record<string, any>; lustron: Record<string, any> };
let _npdMemOn: boolean | null = null; // null: not read from the app cache yet
let _npdSnapP: Promise<NpdSnap | null> | null = null;
let _npdMissWarned = false;
// Only text, lists, JSON and pictures: the names stay, since the storage checks
// and the contact repair need them. Bloomr "image" stays, since Load compares it
// with the old prompt to take a new photo.
const NPD_MEM_FIELDS: Record<string, string[]> = {
    contacts: NPD_CONTACT.filter(x => "slj".indexOf(x.t) >= 0 && x.k !== "displayName").map(x => x.k).concat("avatar"),
    sheets: ["fields", "crushes"],
    bloomr: NPD_BLOOMR.filter(x => "sl".indexOf(x.t) >= 0 && x.k !== "name" && x.k !== "image").map(x => x.k),
    lustron: NPD_LUSTRON.filter(x => "sl".indexOf(x.t) >= 0 && x.k !== "name").map(x => x.k)
};

async function npdMemIsOn(): Promise<boolean> {
    if (_npdMemOn === null) {
        try { _npdMemOn = (await getAppCache()).npd_mem === true; } catch { return false; }
    }
    return _npdMemOn === true;
}

// The values that Load would give each record, by lorebook id. Only records
// with a lorebook_id count (Save writes one for each record).
async function npdBuildSnap(): Promise<NpdSnap> {
    const snap: NpdSnap = { contacts: {}, sheets: {}, bloomr: {}, lustron: {} };
    const sheetKey: Record<string, string> = {};
    for (const sec of SHEET_SECTIONS) for (const x of sec.fields) sheetKey[npdNorm(x.key)] = x.key;
    for (const r of (await npdReadLorebook(true)).recs) {
        const id = npdGet(r.f.lorebookid ?? r.f.id, "s");
        if (!id) continue;
        if (r.kind === "contact") {
            const c = snap.contacts[id] || (snap.contacts[id] = {});
            if (id === PROTAGONIST_ID) {
                if (r.f.avatardecryption !== undefined) c.avatarDecryption = npdGet(r.f.avatardecryption, "s");
            } else npdApply(c, r.f, NPD_CONTACT);
            const pic = r.f.avatar !== undefined ? npdGet(r.f.avatar, "p") : "";
            if (pic) c.avatar = pic;
            if (c.gender) c.gender = parseGenderToken(c.gender);
            for (const k of Object.keys(r.f)) {
                if (!/^sheet\./.test(k)) continue;
                const sh = snap.sheets[id] || (snap.sheets[id] = { fields: {} });
                const sub = k.slice(6);
                if (sub === "crushes") sh.crushes = cleanCrushes(npdGet(r.f[k], "j"));
                else if (sheetKey[sub]) sh.fields[sheetKey[sub]] = npdGet(r.f[k], "s");
            }
        } else if (r.kind === "bloomr") {
            npdApply(snap.bloomr[id] || (snap.bloomr[id] = {}), r.f, NPD_BLOOMR);
        } else if (r.kind === "lustron") {
            const cr: any = {};
            npdApply(cr, r.f, NPD_LUSTRON);
            // Load stores the creator normalized: keep the normalized form of the keys the block has.
            const norm: any = lustronNormalizeCreator({ ...cr });
            const out = snap.lustron[id] || (snap.lustron[id] = {});
            for (const k of Object.keys(cr)) out[k] = norm[k];
        }
    }
    return snap;
}
function npdMemSnap(): Promise<NpdSnap | null> {
    if (!_npdSnapP) {
        _npdSnapP = npdBuildSnap().catch(e => {
            api.v1.error("[NAIPhone] lorebook data read failed", e);
            _npdSnapP = null; // try again on the next read
            return null;
        });
    }
    return _npdSnapP;
}

// Same value? Key order and empty text inside objects do not count.
function npdMemJson(v: any): string {
    return JSON.stringify(v, (_k, x) => {
        if (!x || typeof x !== "object" || Array.isArray(x)) return x;
        const o: any = {};
        for (const k of Object.keys(x).sort()) if (x[k] !== "" && x[k] !== undefined) o[k] = x[k];
        return o;
    });
}
// For a write: a copy without the values that equal the block.
function npdMemStrip(rec: any, snap: any, keys: string[]): any {
    const old: string[] = Array.isArray(rec.npdLb) ? rec.npdLb : [];
    const marks = old.filter(k => rec[k] === undefined); // still waiting for the block
    let out: any = null;
    if (snap) for (const k of keys) {
        if (rec[k] === undefined || snap[k] === undefined || npdMemJson(rec[k]) !== npdMemJson(snap[k])) continue;
        if (!out) out = { ...rec };
        delete out[k];
        if (marks.indexOf(k) < 0) marks.push(k);
    }
    if (!out && marks.length === old.length) return rec;
    out = out || { ...rec };
    if (marks.length) out.npdLb = marks; else delete out.npdLb;
    return out;
}
// For a read: a copy with the "npdLb" values from the block.
function npdMemFill(rec: any, snap: any): any {
    if (!Array.isArray(rec.npdLb)) return rec;
    const out: any = { ...rec }, left: string[] = [];
    for (const k of rec.npdLb) {
        if (out[k] !== undefined) continue;
        if (snap && snap[k] !== undefined) out[k] = typeof snap[k] === "object" ? JSON.parse(JSON.stringify(snap[k])) : snap[k];
        else left.push(k);
    }
    if (left.length) out.npdLb = left; else delete out.npdLb;
    return out;
}

function npdMemKind(key: string): string {
    if (key === STORAGE_KEY_CONTACTS || key === STORAGE_KEY_CONTACTS_BACKUP) return "contacts";
    if (key === STORAGE_KEY_SHEETS) return "sheets";
    if (key === STORAGE_KEY_BLOOMR) return "bloomr";
    if (key === STORAGE_KEY_LUSTRON) return "lustron";
    return "";
}
// Runs fn on each record of a stored value. Returns the value itself when no
// record changed, else a copy: the value can be the host's own object.
function npdMemMap(kind: string, v: any, snap: NpdSnap | null, fn: (rec: any, snap: any, keys: string[]) => any): any {
    if (!v || typeof v !== "object" || Array.isArray(v)) return v;
    const part: Record<string, any> | null = snap ? (snap as any)[kind] : null, keys = NPD_MEM_FIELDS[kind];
    const each = (list: any, idKey: string): any => {
        if (!list || typeof list !== "object") return list;
        let changed = false;
        const out: any = Array.isArray(list) ? [] : {};
        for (const k of Object.keys(list)) {
            const r = list[k];
            const id = idKey ? String((r && r[idKey]) || "") : k;
            const n = r && typeof r === "object" && !Array.isArray(r) ? fn(r, part ? part[id] : null, keys) : r;
            if (n !== r) changed = true;
            out[k] = n;
        }
        return changed ? out : list;
    };
    const inner = (prop: string, idKey: string) => {
        const n = each(v[prop], idKey);
        return n === v[prop] ? v : { ...v, [prop]: n };
    };
    if (kind === "contacts") return inner("contacts", "lorebookId");
    if (kind === "bloomr") return inner("profiles", "id");
    if (kind === "lustron") return inner("creators", "");
    return each(v, "");
}

async function npdMemDecode(key: string, v: any): Promise<any> {
    const kind = npdMemKind(key);
    if (!kind || !v || typeof v !== "object") return v;
    let marked = false;
    npdMemMap(kind, v, null, r => { if (Array.isArray(r.npdLb)) marked = true; return r; });
    if (!marked) return v;
    const snap = await npdMemSnap();
    let missing = 0;
    const out = npdMemMap(kind, v, snap, (r, s) => { const n = npdMemFill(r, s); if (n.npdLb) missing++; return n; });
    if (missing && snap && !_npdMissWarned) {
        _npdMissWarned = true;
        api.v1.ui.toast("Some phone data was not found in the lorebook. Restore the \"NAIPhone Data\" entry to get it back.", { type: "warning" });
    }
    return out;
}
async function npdMemEncode(key: string, v: any): Promise<any> {
    // A write can start while the script still loads, before the keys below
    // exist. The script finishes loading before any await resumes.
    await null;
    const kind = npdMemKind(key);
    if (!kind || !v || typeof v !== "object") return v;
    const snap = (await npdMemIsOn()) ? await npdMemSnap() : null;
    return npdMemMap(kind, v, snap, npdMemStrip);
}

// Reads all four stores with the old blocks, then writes them with the new
// blocks (on) or in full (off). For the switch, and after Save and Load.
async function npdMemRebase(on: boolean): Promise<void> {
    const s = await getChatState();
    const sheets = await getCharacterSheets();
    const bl = await getBloomrData();
    const lu = await getLustronData();
    const ac = await getAppCache();
    ac.npd_mem = on;
    await saveAppCache(ac);
    _npdMemOn = on;
    _npdSnapP = null;
    invalidateNpdReadCache();
    _npdMissWarned = false;
    await saveChatState(s);
    await maybeBackupContacts(splitChatState(s).contactsData, true);
    await guardedStoryStorageSet(STORAGE_KEY_SHEETS, sheets);
    await saveBloomrData(bl);
    await saveLustronData(lu);
}

// ── 9.1.11: auto-save to the lorebook (AppCache.npd_autosave) ──
// Every few real minutes, Save to Lorebook runs by itself. It works with "Keep
// lorebook data out of the story file" on or off. A tick each real minute
// checks the time, so a new interval needs no new timer.
// Real minutes, 0 = off. The slider holds the minutes themselves, because NovelAI
// shows the raw slider value beside the label.
const NPD_AUTOSAVE_STEP = 5, NPD_AUTOSAVE_MAX = 60;
let _npdBusy = false; // a Save or Load runs
let _npdAutoSaveMin: number | null = null; // null: not read from the app cache yet
let _npdAutoSaveAt = Date.now();
let _npdAutoSaveFailNoted = false;
let _npdAutoSaveSkipLogged = false;

// The nearest allowed number of minutes. The number box also takes typed values.
function npdAutoSaveClean(v: any): number {
    const n = Number(v) || 0;
    if (n <= 0) return 0;
    return Math.max(NPD_AUTOSAVE_STEP, Math.min(NPD_AUTOSAVE_MAX, Math.round(n / NPD_AUTOSAVE_STEP) * NPD_AUTOSAVE_STEP));
}
async function npdAutoSaveMinutes(): Promise<number> {
    if (_npdAutoSaveMin === null) {
        try {
            _npdAutoSaveMin = npdAutoSaveClean((await getAppCache()).npd_autosave);
        } catch { return 0; }
    }
    return _npdAutoSaveMin;
}
async function npdSetAutoSaveMinutes(m: number): Promise<void> {
    const ac = await getAppCache();
    ac.npd_autosave = m;
    await saveAppCache(ac);
    _npdAutoSaveMin = m;
    _npdAutoSaveAt = Date.now(); // the first save comes one interval from now
}
function npdAutoSaveLabel(m: number): string {
    return m ? `Every ${m} minutes (real time)` : "Off";
}
async function npdAutoSaveTick(): Promise<void> {
    const m = await npdAutoSaveMinutes();
    if (!m || Date.now() - _npdAutoSaveAt < m * 60000) return;
    // Busy: try again at the next tick.
    if (_npdBusy || anyGenerationInProgress()) return;
    _npdAutoSaveAt = Date.now();
    // No permission request from a timer: the player grants it with a manual Save.
    if (!(await api.v1.permissions.has("lorebookEdit" as any))) return;
    // The blocks changed outside the phone (a hand edit, or another AI) since the
    // last Save or Load. A save now would overwrite that text, so wait for a Load.
    if ((await npdReadLorebook()).hash !== ((await getAppCache()).npd_hash || "")) {
        if (!_npdAutoSaveSkipLogged) api.v1.log("[NAIPhone] auto-save skipped: the lorebook data changed outside the phone. Load it, or Save by hand.");
        _npdAutoSaveSkipLogged = true;
        return;
    }
    _npdAutoSaveSkipLogged = false;
    await exportNaiphoneLoreData(true);
}
function startNpdAutoSaveTimer(): void {
    api.v1.timers.setTimeout(async () => {
        try { await npdAutoSaveTick(); } catch (e) { api.v1.error("[NAIPhone] auto-save tick failed", e); }
        startNpdAutoSaveTimer();
    }, 60000);
}

/** Bump feed views on fresh storage so concurrent unlocks are not overwritten. */

