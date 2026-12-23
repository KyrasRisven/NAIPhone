// ── Settings: traffic monitor ───────────────────────────────────────────────
// 9.1.12: Settings › Debug info › Traffic monitor. It counts the requests that pass
// through NAIPhone: messages from apps ("in"), messages to apps ("out") and AI
// generations ("gen"). Everything here is a plain variable. Never write any of it to a
// storage: the monitor must not cost a write per message, and a restart must clear it.
// It keeps names, times and results, never the text of a message or a prompt.
// The values at the top level must exist before the first message, so this part comes
// before generation/helper-scripts.ts in order.txt.
type TrafficKind = "in" | "out" | "gen";
type TrafficItem = { seq: number; at: number; kind: TrafficKind; app: string; name: string; state: "" | "run" | "ok" | "fail"; ms: number };
type TrafficCount = { kind: TrafficKind; app: string; name: string; n: number };

const TRAFFIC_ALL_APPS = "*";                                  // a broadcast
const TRAFFIC_STEP_MS = 10000;
const TRAFFIC_PERIODS_MIN = [1, 5, 10];
const TRAFFIC_STEPS_KEPT = 60;                                 // 10 minutes
const TRAFFIC_NAMES_PER_STEP = 200;                            // app messages choose their own names, so there is a limit
const TRAFFIC_LAST = 10;
const TRAFFIC_REDRAW_MS = 2000;

let _trafficSteps: { step: number; counts: Map<string, TrafficCount> }[] = [];
let _trafficLast: Record<TrafficKind, TrafficItem[]> = { in: [], out: [], gen: [] };   // 10 of each kind, newest first
let _trafficSeq = 0;
let _trafficPausedAt = 0;
let _trafficPeriodMin = 5;
let _trafficFilter: TrafficKind | "all" = "all";
let _trafficPageRun = 0;

// app is the script id of the app, or TRAFFIC_ALL_APPS. With timed, the result comes later by endTraffic.
// An error in here must never stop a request.
function trackTraffic(kind: TrafficKind, app: string, rawName: any, timed: boolean = false): TrafficItem | null {
    if (_trafficPausedAt) return null;
    try {
        const at = Date.now();
        const name = String(rawName || "unknown").replace(/\s+/g, " ").slice(0, 80);
        const step = Math.floor(at / TRAFFIC_STEP_MS);
        let cur = _trafficSteps[_trafficSteps.length - 1];
        if (!cur || cur.step !== step) {
            cur = { step, counts: new Map() };
            _trafficSteps = _trafficSteps.filter(s => s.step > step - TRAFFIC_STEPS_KEPT && s.step < step);
            _trafficSteps.push(cur);
        }
        const key = `${kind}|${app}|${name}`;
        const hit = cur.counts.get(key);
        if (hit) hit.n++;
        else if (cur.counts.size < TRAFFIC_NAMES_PER_STEP) cur.counts.set(key, { kind, app, name, n: 1 });
        else {
            const other = cur.counts.get(`${kind}|other`);
            if (other) other.n++;
            else cur.counts.set(`${kind}|other`, { kind, app: "", name: "other", n: 1 });
        }
        const item: TrafficItem = { seq: ++_trafficSeq, at, kind, app, name, state: timed ? "run" : "", ms: 0 };
        const last = _trafficLast[kind];
        last.unshift(item);
        if (last.length > TRAFFIC_LAST) last.length = TRAFFIC_LAST;
        return item;
    } catch { return null; }
}

function endTraffic(item: TrafficItem | null, ok: boolean): void {
    if (!item || item.state !== "run") return;
    item.state = ok ? "ok" : "fail";
    item.ms = Date.now() - item.at;
}

function clearTraffic(): void {
    _trafficSteps = [];
    _trafficLast = { in: [], out: [], gen: [] };
    if (_trafficPausedAt) _trafficPausedAt = Date.now();
}

// Pause also stops the clock of the page, so the lists stay as they are.
function trafficNow(): number { return _trafficPausedAt || Date.now(); }

function trafficTop(): TrafficCount[] {
    const from = Math.floor(trafficNow() / TRAFFIC_STEP_MS) - _trafficPeriodMin * 60000 / TRAFFIC_STEP_MS;
    const sum = new Map<string, TrafficCount>();
    for (const s of _trafficSteps) {
        if (s.step <= from) continue;
        for (const [key, c] of s.counts) {
            if (_trafficFilter !== "all" && c.kind !== _trafficFilter) continue;
            const hit = sum.get(key);
            if (hit) hit.n += c.n;
            else sum.set(key, { ...c });
        }
    }
    return Array.from(sum.values()).sort((a, b) => b.n - a.n);
}

function trafficLastItems(): TrafficItem[] {
    const list = _trafficFilter === "all" ? [..._trafficLast.in, ..._trafficLast.out, ..._trafficLast.gen] : _trafficLast[_trafficFilter].slice();
    return list.sort((a, b) => b.seq - a.seq).slice(0, TRAFFIC_LAST);
}

function trafficRowName(c: { kind: TrafficKind; app: string; name: string }): string {
    if (c.kind === "gen") return `AI generation: ${c.name}`;
    const name = c.name.replace("naiphone:", "");   // almost all names have it, and a row must fit on a phone
    // The app name comes at drawing time, because the first messages of an app come before it registers.
    const app = c.app === TRAFFIC_ALL_APPS ? "all apps" : c.app ? resolveHookProviderAppLabel("", c.app) : "";
    if (!app) return `${c.kind === "in" ? "from apps" : "to apps"}: ${name}`;
    return c.kind === "in" ? `${app} → ${name}` : `NAIPhone → ${app}: ${name}`;
}

function trafficDuration(ms: number): string {
    return ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.floor(ms / 1000) % 60} s`;
}

function trafficTopText(): string {
    const all = trafficTop();
    if (!all.length) return "No requests in this period.";
    const total = all.reduce((n, c) => n + c.n, 0);
    const width = String(all[0].n).length;
    return [...all.slice(0, 10).map(c => `${String(c.n).padStart(width)}×  ${trafficRowName(c)}`),
        `Total: ${total} request${total === 1 ? "" : "s"}, ${all.length} different`].join("\n");
}

function trafficLastText(): string {
    const items = trafficLastItems();
    if (!items.length) return "No requests yet.";
    const now = trafficNow();
    return items.map(i => {
        const age = Math.max(0, Math.floor((now - i.at) / 1000));
        const when = age < 60 ? `${age} s ago` : age < 3600 ? `${Math.floor(age / 60)} min ago` : `${Math.floor(age / 3600)} h ago`;
        const result = i.state === "run" ? ` · running for ${trafficDuration(Math.max(0, now - i.at))}`
            : i.state ? ` · ${i.state === "ok" ? "ok" : "failed"} in ${trafficDuration(i.ms)}` : "";
        return `${when.padStart(10)}  ${trafficRowName(i)}${result}`;
    }).join("\n");
}

async function openTrafficMonitorPage(): Promise<void> {
    const run = ++_trafficPageRun;
    let handle: any = null;
    const kinds: [TrafficKind | "all", string][] = [["all", "All"], ["in", "From apps"], ["out", "To apps"], ["gen", "Generations"]];
    const choice = (text: string, on: boolean, pick: () => void): UIPart => api.v1.ui.part.button({
        text, style: { flex: "1", padding: "5px 6px", margin: "0", minHeight: "0", fontSize: "0.8em", fontWeight: on ? "bold" : "normal", opacity: on ? "1" : "0.55" },
        callback: async () => { pick(); await redraw(); }
    });
    const row = (parts: UIPart[]): UIPart => api.v1.ui.part.row({ style: { gap: "4px", margin: "0 0 6px", flexWrap: "wrap" }, content: parts });
    const head = (text: string): UIPart => api.v1.ui.part.text({ text, style: { fontSize: "0.85em", fontWeight: "bold", margin: "8px 0 4px" } });
    const list = (id: string, text: string): UIPart => api.v1.ui.part.text({ id, text, style: { fontFamily: "monospace", fontSize: "11px", lineHeight: "1.5", whiteSpace: "pre-wrap", wordBreak: "break-word", margin: "0" } });
    const topHead = () => `Most common in the last ${_trafficPeriodMin} minute${_trafficPeriodMin === 1 ? "" : "s"}`;
    const content = (): UIPart[] => [
        api.v1.ui.part.text({ text: "Requests between NAIPhone and your apps, and AI generations. The list is only in memory. It is empty again after a restart of the script.", style: { fontSize: "0.8em", opacity: 0.7, margin: "0 0 8px 0" } }),
        row(TRAFFIC_PERIODS_MIN.map(m => choice(`${m} min`, _trafficPeriodMin === m, () => { _trafficPeriodMin = m; }))),
        row(kinds.map(([k, label]) => choice(label, _trafficFilter === k, () => { _trafficFilter = k; }))),
        head(topHead()),
        list("nai-traffic-top", trafficTopText()),
        head(`Last ${TRAFFIC_LAST}`),
        list("nai-traffic-last", trafficLastText()),
        api.v1.ui.part.row({ style: { gap: "4px", margin: "10px 0 0" }, content: [
            api.v1.ui.part.button({ text: _trafficPausedAt ? "▶ Resume" : "⏸ Pause", style: { flex: "1" }, callback: async () => {
                _trafficPausedAt = _trafficPausedAt ? 0 : Date.now();
                await redraw();
            } }),
            api.v1.ui.part.button({ text: "Clear", style: { flex: "1" }, callback: async () => { clearTraffic(); await redraw(); } }),
            api.v1.ui.part.button({ text: "Copy as text", style: { flex: "1" }, callback: async () => {
                const kind = kinds.find(k => k[0] === _trafficFilter)?.[1] || "All";
                await copyToClipboard(`NAIPhone ${SCRIPT_VERSION} traffic (${kind})\n\n${topHead()}\n${trafficTopText()}\n\nLast ${TRAFFIC_LAST}\n${trafficLastText()}`, "Copied to clipboard.", "Copy failed.");
            } })
        ] })
    ];
    let shown = "";
    const redraw = async () => {
        shown = "";
        try { await handle?.update({ content: content() }); } catch { }
    };
    handle = await navModalOpen({ title: "📊 Traffic monitor", size: "medium", content: content() }, () => openTrafficMonitorPage());
    let closed = false;
    try { handle?.closed?.then?.(() => { closed = true; }); } catch { }
    // Only the two lists change by themselves, so a tap on a button never hits a redraw.
    const tick = async () => {
        if (closed || run !== _trafficPageRun) return;
        const top = trafficTopText(), last = trafficLastText();
        if (top + last !== shown) {
            shown = top + last;
            try { await api.v1.ui.updateParts([{ id: "nai-traffic-top", text: top }, { id: "nai-traffic-last", text: last }] as any); } catch { }
        }
        api.v1.timers.setTimeout(() => { void tick(); }, TRAFFIC_REDRAW_MS);
    };
    api.v1.timers.setTimeout(() => { void tick(); }, TRAFFIC_REDRAW_MS);
}
