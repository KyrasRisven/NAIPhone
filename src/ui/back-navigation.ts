// ============================================================================
// UI: back navigation
// 8.69.0: BACK ON EVERY WINDOW. Every pop-up screen goes through navModalOpen,
// which keeps a trail of the screens that led to it and puts a "‹ <previous>"
// button at the top. A screen that redraws itself replaces its own place in
// the trail; one opened right after another closes (or on top of it) is its
// child; anything else starts a new trail. A screen can say how to rebuild
// itself (reopen) so going back shows fresh contents instead of a snapshot.
// ============================================================================
type NavEntry = { title: string; opts: any; reopen?: () => Promise<void>; open: boolean; closedAt: number; byUser: boolean };
const _navStack: NavEntry[] = [];
const NAV_CHILD_MS = 1500;
let _navRestoring: NavEntry | null = null;
function navBackLabel(t: string): string {
    const s = String(t || "").replace(/\s+/g, " ").trim();
    return s ? "‹ " + (s.length > 28 ? s.slice(0, 27) + "…" : s) : "‹ Back";
}
async function navModalOpen(opts: any, reopen?: () => Promise<void>): Promise<any> {
    const title = String(opts?.title || "");
    const now = Date.now();
    const top = _navStack.length ? _navStack[_navStack.length - 1] : null;
    const entry: NavEntry = { title, opts, reopen, open: true, closedAt: 0, byUser: false };
    if (_navRestoring && top === _navRestoring) {
        entry.reopen = reopen || top.reopen;
        _navStack[_navStack.length - 1] = entry;
    } else if (top && !top.open && !top.byUser && top.title === title && now - top.closedAt < NAV_CHILD_MS) {
        entry.reopen = reopen || top.reopen;          // the same screen redrawing itself
        _navStack[_navStack.length - 1] = entry;
    } else if (top && (top.open || (!top.byUser && now - top.closedAt < NAV_CHILD_MS))) {
        _navStack.push(entry);                         // opened from the screen before it
        if (_navStack.length > 16) _navStack.splice(0, _navStack.length - 16);
    } else {
        _navStack.length = 0;                          // a fresh start
        _navStack.push(entry);
    }
    _navRestoring = null;
    let wrapped: any = null;
    const withBack = (o: any): any => {
        const i = _navStack.indexOf(entry);
        const parent = i > 0 ? _navStack[i - 1] : null;
        if (!parent || !o || !Array.isArray(o.content)) return o;
        const back = api.v1.ui.part.button({
            text: navBackLabel(parent.title),
            style: { padding: "2px 10px", margin: "0 0 6px", fontSize: "0.78em", opacity: "0.8", alignSelf: "flex-start", minHeight: "0" },
            callback: async () => { await navGoBack(entry, wrapped); }
        });
        return { ...o, content: [back, ...o.content] };
    };
    const h = await api.v1.ui.modal.open(withBack(opts));
    const markClosed = (byUser: boolean) => { if (entry.open) { entry.open = false; entry.closedAt = Date.now(); entry.byUser = byUser; } };
    try { if (h && h.closed && typeof h.closed.then === "function") h.closed.then(() => markClosed(true)); } catch {}
    wrapped = {};
    for (const k in h) { try { wrapped[k] = (h as any)[k]; } catch {} }
    wrapped.close = async (...a: any[]) => { markClosed(false); return (h as any).close(...a); };
    // 9.1.11: closed for good (Save, Close). The next window is not a page of this one,
    // also when it opens right after.
    wrapped.finish = async () => { markClosed(true); return (h as any).close(); };
    wrapped.update = async (o: any) => {
        if (o && Array.isArray(o.content)) entry.opts = { ...entry.opts, ...o };
        return (h as any).update(o && Array.isArray(o.content) ? withBack(o) : o);
    };
    return wrapped;
}
async function navGoBack(entry: NavEntry, handle: any): Promise<void> {
    const i = _navStack.indexOf(entry);
    if (i < 1) { try { await handle?.close(); } catch {} return; }
    const parent = _navStack[i - 1];
    _navStack.length = i;
    try { await handle?.close(); } catch {}
    if (parent.open) return;                           // still showing underneath
    _navRestoring = parent;
    try {
        if (parent.reopen) await parent.reopen();
        else await navModalOpen(parent.opts);
    } finally { _navRestoring = null; }
}

