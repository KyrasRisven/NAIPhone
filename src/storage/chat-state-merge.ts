// ── Storage: chat state merge ───────────────────────────────────────────────
//
// 9.1.11: two actions that overlap used to lose data. Each one loads the whole
// chat state, changes a small part, and saves everything, so the later save put
// back the old value of all the rest (a reply that landed, a second tap, the
// clock). Now each loaded state remembers what it looked like when it was
// loaded (its base). A save compares the state with its base, and applies only
// the differences to what is stored at that moment.
//
// A state with no base (built by hand, for example by a migration) is written
// whole, as before.
var _chatStateBases = new WeakMap<object, ChatStorage>();

function csSame(a: any, b: any): boolean {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a !== a && b !== b;
    const arr = Array.isArray(a);
    if (arr !== Array.isArray(b)) return false;
    if (arr) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!csSame(a[i], b[i])) return false;
        return true;
    }
    // A key that holds undefined counts as missing (JSON drops it).
    for (const k in a) if (!csSame(a[k], b[k])) return false;
    for (const k in b) if (a[k] === undefined && b[k] !== undefined) return false;
    return true;
}

// Keys for a list of contacts or messages, or null when an item has no id.
// A repeated id gets a number, so no item is lost.
function csListKeys(list: any[]): string[] | null {
    const seen: Record<string, number> = Object.create(null);
    const out: string[] = [];
    for (const x of list) {
        const id = x && typeof x === "object" ? (x.lorebookId || x.id) : "";
        if (typeof id !== "string" || !id) return null;
        const n = seen[id] = (seen[id] || 0) + 1;
        out.push(n > 1 ? `${id}\n${n}` : id);
    }
    return out;
}

function csMergeList(base: any[], mine: any[], theirs: any[]): any[] {
    const bk = csListKeys(base), mk = csListKeys(mine), tk = csListKeys(theirs);
    if (!bk || !mk || !tk) return mine;
    const bi = new Map<string, any>(), mi = new Map<string, any>(), ti = new Map<string, any>();
    bk.forEach((k, i) => bi.set(k, base[i]));
    mk.forEach((k, i) => mi.set(k, mine[i]));
    tk.forEach((k, i) => ti.set(k, theirs[i]));
    // 9.1.12: follow mine's order when mine explicitly reordered common items
    // (such as moving contacts up/down), while keeping field merges, deletions
    // on both sides, and items added by theirs.
    const mineCommon = mk.filter(k => bi.has(k) && ti.has(k));
    const baseCommon = bk.filter(k => mi.has(k) && ti.has(k));
    let mineReordered = false;
    for (let i = 0; i < mineCommon.length; i++) {
        if (mineCommon[i] !== baseCommon[i]) { mineReordered = true; break; }
    }
    const outKeys: string[] = [], out: any[] = [];
    if (mineReordered) {
        mk.forEach((k, i) => {
            if (ti.has(k)) { outKeys.push(k); out.push(csMerge(bi.get(k), mine[i], ti.get(k), "")); }
            else if (!bi.has(k)) { outKeys.push(k); out.push(mine[i]); }
            // else: deleted on theirs's side
        });
        let tail = tk.length;
        while (tail > 0 && !bi.has(tk[tail - 1]) && !mi.has(tk[tail - 1])) tail--;
        let at = 0;
        for (let i = 0; i < tk.length; i++) {
            const k = tk[i];
            if (bi.has(k) || mi.has(k)) {
                const p = outKeys.indexOf(k);
                if (p !== -1) at = p + 1;
            } else if (i >= tail) {
                outKeys.push(k); out.push(theirs[i]);
            } else {
                outKeys.splice(at, 0, k); out.splice(at, 0, theirs[i]);
                at++;
            }
        }
        return out;
    }
    tk.forEach((k, i) => {
        if (mi.has(k)) { outKeys.push(k); out.push(csMerge(bi.get(k), mi.get(k), theirs[i], "")); }
        else if (!bi.has(k)) { outKeys.push(k); out.push(theirs[i]); }
        // else: deleted on this side
    });
    // Items that are new on this side. New items at the end stay at the end;
    // the others go after the item they follow. An item that the other side
    // deleted (undo, Delete) stays deleted, also when this side changed it.
    let tail = mk.length;
    while (tail > 0 && !bi.has(mk[tail - 1]) && !ti.has(mk[tail - 1])) tail--;
    let at = 0;
    for (let i = 0; i < mk.length; i++) {
        const k = mk[i];
        if (bi.has(k) || ti.has(k)) {
            const p = outKeys.indexOf(k);
            if (p !== -1) at = p + 1;
        } else if (i >= tail) {
            outKeys.push(k); out.push(mine[i]);
        } else {
            outKeys.splice(at, 0, k); out.splice(at, 0, mine[i]);
            at++;
        }
    }
    return out;
}

// base = the state when it was loaded, mine = the state to save, theirs = what
// is stored now.
function csMerge(base: any, mine: any, theirs: any, key: string): any {
    if (csSame(mine, base)) return theirs;
    if (mine === undefined || csSame(theirs, base)) return mine;
    // Both sides changed it. The parts of a clock time belong together.
    if (key === "virtualClock") return mine;
    if (Array.isArray(mine)) {
        if (theirs !== undefined && !Array.isArray(theirs)) return mine;
        return csMergeList(Array.isArray(base) ? base : [], mine, theirs || []);
    }
    const obj = (x: any) => x !== null && typeof x === "object" && !Array.isArray(x);
    if (!obj(mine) || !obj(theirs)) return mine;
    const b = obj(base) ? base : {};
    const out: any = {};
    for (const k of Object.keys(theirs)) {
        const v = csMerge(b[k], mine[k], theirs[k], k);
        if (v !== undefined) out[k] = v;
    }
    for (const k of Object.keys(mine)) {
        if (Object.prototype.hasOwnProperty.call(theirs, k)) continue;
        const v = csMerge(b[k], mine[k], undefined, k);
        if (v !== undefined) out[k] = v;
    }
    return out;
}

// The state to write for a save of `state`. `contacts` and `messenger` are the
// stored halves, or null when a half is missing or unreadable (then the half of
// `state` is used as it is).
function mergeChatStateForSave(state: ChatStorage, contacts: ContactsStorage | null, messenger: MessengerStorage | null): ChatStorage {
    const base = _chatStateBases.get(state);
    if (!base) return state;
    const split = (s: ChatStorage) => ({
        c: { contacts: s.contacts, virtualClock: s.virtualClock, currentPersonaId: s.currentPersonaId, threadThoughts: s.threadThoughts },
        m: { threads: s.threads, threadRealism: s.threadRealism },
    });
    const b = split(base), m = split(state);
    const c = contacts ? csMerge(b.c, m.c, contacts, "") : m.c;
    const t = messenger ? csMerge(b.m, m.m, messenger, "") : m.m;
    return combineSplitChatState(c, t);
}

// ── The same for the smaller stores (Clickr, Bloomr, image requests) ──
// 9.1.11: the loaders note the base of what they give out, and the savers write
// only the differences, one save after another. Data with no base (a purge, a
// shuffle, an import) is written whole.
var _storeBases = new WeakMap<object, any>();
var _storeQueues: Record<string, Promise<void>> = {};

// Runs jobs with the same key one after another. A job must not queue another
// job with its own key and wait for it.
function runInStoreQueue<T>(key: string, job: () => Promise<T>): Promise<T> {
    const run = (_storeQueues[key] || Promise.resolve()).then(job);
    _storeQueues[key] = run.then(() => {}, () => {});
    return run;
}

// Merges records by id. A record that one side deleted stays deleted. fields:
// merge the fields of a record that both sides changed, else the record of this
// save wins whole.
function csMergeRecords(base: Record<string, any>, mine: Record<string, any>, theirs: Record<string, any>, fields: boolean): Record<string, any> {
    const has = (o: any, k: string) => Object.prototype.hasOwnProperty.call(o, k);
    const out: Record<string, any> = {};
    for (const id of Object.keys(theirs)) {
        if (!has(mine, id)) { if (!has(base, id)) out[id] = theirs[id]; continue; }
        out[id] = fields ? csMerge(base[id], mine[id], theirs[id], "") : csSame(mine[id], base[id]) ? theirs[id] : mine[id];
    }
    for (const id of Object.keys(mine)) if (!has(theirs, id) && !has(base, id)) out[id] = mine[id];
    return out;
}
