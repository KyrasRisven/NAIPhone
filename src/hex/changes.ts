// ── Hex: changing a running hex, ending it, and the 🔮 quick panel ─────────
//
// 9.1.10.
//   - applyHexChange: every change to the traits or crushes goes through here.
//     On a running hex it keeps the timer, notes what changed for the next
//     reply ("Confidence: 8 → 10"), or, with a gradual pace, sets targets that
//     the hex moves toward a step per reply (hexPendingStep).
//   - hexEndPatch / endHex: the hex ends (worn off, lifted, broken) and leaves
//     an aftermath for a few replies.
//   - openHexQuickPanel: the 🔮 on the chat header. − / + for what is active,
//     pace, extend, lift, and the full Hex screen.
// Everything is worded show-don't-tell: the reply shows the change in how they
// act; they don't keep saying they feel different.

// The duration a hex keeps while running; a new hex starts its own.
function hexTimerFor(cur: HexState, next: HexState): number | null {
    if (hexIsActive(cur)) return cur.left;
    return hexIsActive(next) ? HEX_DURATIONS[cur.durIdx].replies : null;
}

// 9.1.11: a hex that becomes active again starts its creep again. Before, only "end hex",
// presets and the creep buttons did that, so a hex cleared by hand came back at 100%.
function hexFreshCreep(cur: HexState, next: HexState): Partial<HexState> {
    return !hexIsActive(cur) && hexIsActive(next) ? { creepStep: cur.creepIdx ? 1 : 0, creepCount: 0 } : {};
}
// 9.1.11: adds "Confidence: 8 \u2192 10" lines, one for each trait, from the first value to the
// last. Each typed key is a change, so "10" gave "5 \u2192 1" and "1 \u2192 10".
function hexAddChanges(old: string[], add: string[]): string[] {
    const re = /^(.*): (-?\d+) \u2192 (-?\d+)(.*)$/;
    const out = old.slice();
    for (const line of add) {
        const m = line.match(re);
        const i = m ? out.findIndex(x => { const q = x.match(re); return !!q && q[1] === m[1]; }) : -1;
        if (!m || i < 0) { out.push(line); continue; }
        const from = (out[i].match(re) as RegExpMatchArray)[2];
        out.splice(i, 1);
        if (from !== m[3] || m[4]) out.push(`${m[1]}: ${from} \u2192 ${m[3]}${m[4]}`);
    }
    return out.slice(-12);
}

function _hexStepToward(cur: number, target: number, steps: number): number {
    const d = target - cur;
    if (!d) return cur;
    const m = Math.max(1, Math.round(Math.abs(d) / Math.max(1, steps)));
    return cur + Math.sign(d) * Math.min(Math.abs(d), m);
}
function _hexSheetBase(sh: CharacterSheet | null | undefined, id: string): number | null {
    const v = sh && sh.stats ? (sh.stats as any)[id] : undefined;
    return typeof v === "number" ? v : null;
}
// A dial as the player sees it: 0-11 for traits, 0-10 for arousal and drunk.
function hexDialShown(id: string, offset: number, sh: CharacterSheet | null | undefined): number {
    const d = HEX_DIALS.find(x => x.id === id);
    if (!d || d.min === 0) return offset || 0;
    return hexStatShown(_hexSheetBase(sh, id), offset || 0);
}
function _hexCrushNow(h: HexState, usual: Record<string, number>, id: string): number {
    return id in (h.crushes || {}) ? h.crushes[id] : (usual[id] || 0);
}

// One step of a gradual change. Returns the patch and lines for "Just changed".
async function hexPendingStep(h: HexState, sh: CharacterSheet | null | undefined): Promise<{ patch: Partial<HexState>; lines: string[] }> {
    const p = h.pending;
    if (!p) return { patch: {}, lines: [] };
    const usual = cleanCrushes(sh?.crushes);
    const dials = { ...h.dials };
    const crushes = { ...h.crushes };
    const lines: string[] = [];
    let done = true;
    const last = p.steps <= 1;
    for (const id of Object.keys(p.dials)) {
        const d = HEX_DIALS.find(x => x.id === id);
        if (!d) continue;
        // Step in the numbers the player sees (1-10), not the stored shift,
        // which can be past the end of the scale and look like no change.
        const cur = dials[id] || 0, tgt = p.dials[id] || 0;
        const curS = hexDialShown(id, cur, sh), tgtS = hexDialShown(id, tgt, sh);
        const nS = last ? tgtS : _hexStepToward(curS, tgtS, p.steps);
        const nv = nS === tgtS ? tgt : d.min < 0 ? hexOffsetFromShown(_hexSheetBase(sh, id), nS) : nS;
        if (nv) dials[id] = nv; else delete dials[id];
        if (nS !== tgtS) done = false;
        if (nS !== curS) lines.push(`${d.label}: ${curS} \u2192 ${nS}${nS !== tgtS ? " (still shifting)" : ""}`);
    }
    for (const id of Object.keys(p.crushes)) {
        const cur = _hexCrushNow(h, usual, id), tgt = p.crushes[id];
        const nv = last ? tgt : _hexStepToward(cur, tgt, p.steps);
        if (nv === (usual[id] || 0)) delete crushes[id]; else crushes[id] = nv;
        if (nv !== tgt) done = false;
        if (nv !== cur) lines.push(`Crush on ${await resolveDisplayName(id)}: ${cur} \u2192 ${nv}${nv !== tgt ? " (still shifting)" : ""}`);
    }
    return { patch: { dials, crushes, pending: done ? null : { ...p, steps: p.steps - 1 } }, lines };
}

// Change traits and crushes. dials: offsets (0 = back to normal). crushes: a
// level, or null = back to their sheet's.
// win (9.1.11): the hex as the Hex screen opened. An emptied box that gets a new number there
// is an edit of the running hex, and the keys of a new hex are not changes to hear about.
async function applyHexChange(contactId: string, change: { dials?: Record<string, number>; crushes?: Record<string, number | null> }, win?: { from: HexState }): Promise<void> {
    const cur = await getHex(contactId);
    let sh: CharacterSheet | null = null;
    try { sh = await getCharacterSheet(contactId); } catch {}
    const usual = cleanCrushes(sh?.crushes);
    const active = hexIsActive(cur);
    const edit = !active && !!win && hexIsActive(win.from) && !cur.aftermath && !cur.wornOff
        && (Object.keys(change.dials || {}).some(id => !!win.from.dials[id]) || Object.keys(change.crushes || {}).some(id => id in (win.from.crushes || {})));
    if (win && !active && !edit) win.from = cur;
    const running = win ? hexIsActive(win.from) && (active || edit) : active;
    // Where things are headed: the hex now, plus anything still arriving.
    const tDials: Record<string, number> = { ...cur.dials, ...(cur.pending ? cur.pending.dials : {}) };
    const tCrush: Record<string, number> = {};
    for (const id of Object.keys(usual)) tCrush[id] = usual[id];
    for (const id of Object.keys(cur.crushes || {})) tCrush[id] = cur.crushes[id];
    if (cur.pending) for (const id of Object.keys(cur.pending.crushes)) tCrush[id] = cur.pending.crushes[id];
    for (const id of Object.keys(change.dials || {})) tDials[id] = change.dials![id] || 0;
    for (const id of Object.keys(change.crushes || {})) { const v = change.crushes![id]; tCrush[id] = v === null ? (usual[id] || 0) : v; }

    if (running && active && cur.pace > 0) {
        // Gradual: record where to go; hexPendingStep gets there a reply at a time.
        const pd: Record<string, number> = { ...(cur.pending ? cur.pending.dials : {}) };
        const pc: Record<string, number> = { ...(cur.pending ? cur.pending.crushes : {}) };
        for (const id of Object.keys(change.dials || {})) pd[id] = tDials[id];
        for (const id of Object.keys(change.crushes || {})) pc[id] = tCrush[id];
        await setHex(contactId, { pending: { dials: pd, crushes: pc, steps: HEX_PACE[cur.pace].replies } });
        return;
    }
    const dials: Record<string, number> = {};
    for (const id of Object.keys(tDials)) if (tDials[id]) dials[id] = tDials[id];
    const crushes: Record<string, number> = {};
    for (const id of Object.keys(tCrush)) if (tCrush[id] !== (usual[id] || 0)) crushes[id] = tCrush[id];
    const next: HexState = { ...cur, dials, crushes };
    // On a running hex, the next reply hears what changed.
    const lines: string[] = [];
    if (running) {
        for (const id of Object.keys(change.dials || {})) {
            const d = HEX_DIALS.find(x => x.id === id);
            const a = hexDialShown(id, cur.dials[id] || 0, sh), b = hexDialShown(id, dials[id] || 0, sh);
            if (d && a !== b) lines.push(`${d.label}: ${a} \u2192 ${b}`);
        }
        for (const id of Object.keys(change.crushes || {})) {
            const a = _hexCrushNow(cur, usual, id), b = _hexCrushNow(next, usual, id);
            if (a !== b) lines.push(`Crush on ${await resolveDisplayName(id)}: ${a} \u2192 ${b}`);
        }
    }
    await setHex(contactId, {
        dials, crushes, pending: null, changed: running ? hexAddChanges(cur.changed, lines) : [],
        ...(edit ? {} : hexFreshCreep(cur, next)),
        wornOff: false, aftermath: hexIsActive(next) ? null : cur.aftermath,
        left: edit ? cur.left : hexTimerFor(cur, next)
    });
}

// What ending a hex clears, plus the aftermath it leaves.
async function hexEndPatch(contactId: string, h: HexState, how: string): Promise<Partial<HexState>> {
    let what = "";
    try { what = await hexReadoutFor(contactId, h); } catch { what = hexReadout(h); }
    const crushIds = Object.keys(h.crushes || {});
    if (crushIds.length) {
        const names: string[] = [];
        for (const id of crushIds) names.push(`crush on ${await resolveDisplayName(id)} ${h.crushes[id]}`);
        what = what.replace(/\s*·?\s*\d+ crush(es)?/, "") + (what ? " · " : "") + names.join(" · ");
    }
    const me = await resolveDisplayName(h.casterId || (await getChatState()).currentPersonaId);
    return {
        dials: {}, facts: "", rules: "", vices: [], looks: "", looksNoRef: false, crushes: {},
        left: null, wornOff: false, creepStep: 0, creepCount: 0, pending: null, changed: [],
        breakWhen: "", breakKnown: false,
        aftermath: { what: what.slice(0, 400), how: how.replace(/\{me\}/gi, me), left: HEX_AFTERMATH_REPLIES, total: HEX_AFTERMATH_REPLIES }
    };
}
async function endHex(contactId: string, how: string): Promise<void> {
    const h = await getHex(contactId);
    if (!hexIsActive(h)) return;
    await setHex(contactId, await hexEndPatch(contactId, h, how));
}
// "HEX BROKEN" on a line of its own: the break condition happened.
function extractHexBrokenMarker(text: string): { text: string; broken: boolean } {
    const re = /(^|\n)[ \t]*[\u27ea\[(]?[ \t]*HEX[ \t]+BROKEN[ \t]*[\u27eb\])]?[ \t]*[.!]?[ \t]*(?=\n|$)/gi;
    if (!re.test(text)) return { text, broken: false };
    return { text: text.replace(re, "$1").replace(/\n{3,}/g, "\n\n").trim(), broken: true };
}

// 9.1.11: the 🔮 on the chat header is drawn with the chat, so draw the chat again when a Hex
// window closes and the hex started or ended in it.
function hexBadgeAfterClose(handle: any, contactId: string, wasActive: boolean, saved?: () => Promise<any>): void {
    try {
        handle?.closed?.then?.(async () => {
            try { await saved?.(); } catch { }
            if (hexIsActive(await getHex(contactId)) !== wasActive) await redrawChatIfOpen(contactId);
        })?.catch?.(() => { });
    } catch { }
}

// ── The 🔮 quick panel ──
async function openHexQuickPanel(contactId: string): Promise<void> {
    const state = await getChatState();
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    if (!contact) return;
    const h = await getHex(contactId);
    let sh: CharacterSheet | null = null;
    try { sh = await getCharacterSheet(contactId); } catch {}
    const usual = cleanCrushes(sh?.crushes);
    let handle: any = null;
    const reopen = async () => { try { await handle?.close(); } catch {} await openHexQuickPanel(contactId); };
    const small = (t: string) => api.v1.ui.part.text({ text: t, style: { fontSize: "0.74em", opacity: "0.7", margin: "2px 0" } });
    const stepBtn = (t: string, cb: () => Promise<void>) => api.v1.ui.part.button({
        text: t, callback: async () => { await cb(); await reopen(); },
        style: { width: "30px", minWidth: "30px", height: "26px", padding: "0", fontWeight: "bold" }
    });
    const row = (label: string, value: string, minus: () => Promise<void>, plus: () => Promise<void>, note = "") => api.v1.ui.part.row({
        style: { alignItems: "center", gap: "6px", margin: "2px 0" },
        content: [
            api.v1.ui.part.column({ style: { flex: "1", minWidth: "0", gap: "0" }, content: [
                api.v1.ui.part.text({ text: label, style: { fontSize: "0.86em", margin: "0" } }),
                ...(note ? [api.v1.ui.part.text({ text: note, style: { fontSize: "0.66em", opacity: "0.6", margin: "0" } })] : [])
            ] }),
            stepBtn("\u2212", minus),
            api.v1.ui.part.text({ text: value, style: { width: "30px", textAlign: "center", fontWeight: "bold", margin: "0" } }),
            stepBtn("+", plus)
        ]
    });
    const content: UIPart[] = [];
    const bits: string[] = [];
    bits.push(h.left !== null ? `wears off in ${h.left} repl${h.left === 1 ? "y" : "ies"}` : "lasts until you change it");
    if (h.creepIdx && h.creepStep < HEX_CREEP_STEPS) bits.push(`creeping in, ${Math.round(hexCreepFraction(h) * 100)}% there`);
    if (h.pending) bits.push(`a change is arriving (${h.pending.steps} more)`);
    content.push(small(bits.join(" \u00b7 ")));
    if (h.breakWhen.trim()) content.push(small(`Breaks if: ${h.breakWhen.trim()}${h.breakKnown ? " (they know)" : ""}`));

    // Traits: what the hex touches, shown where it is headed.
    const target: Record<string, number> = { ...h.dials, ...(h.pending ? h.pending.dials : {}) };
    for (const d of HEX_DIALS) {
        if (!(d.id in target) || !target[d.id]) continue;
        const off = target[d.id];
        const trait = d.min < 0;
        const base = _hexSheetBase(sh, d.id);
        const shown = hexDialShown(d.id, off, sh);
        const setShown = async (v: number) => applyHexChange(contactId, { dials: { [d.id]: trait ? hexOffsetFromShown(base, v) : v } });
        const now = hexDialShown(d.id, h.dials[d.id] || 0, sh);
        content.push(row(d.label, String(shown),
            async () => { await setShown(Math.max(trait ? 0 : 0, shown - 1)); },
            async () => { await setShown(Math.min(trait ? 11 : 10, shown + 1)); },
            (trait ? (base !== null ? `normally ${base}` : "") : "") + (now !== shown ? `${trait && base !== null ? " \u00b7 " : ""}now ${now}, getting there` : "")));
    }
    // Crushes the hex changes.
    const tC: Record<string, number> = { ...(h.crushes || {}), ...(h.pending ? h.pending.crushes : {}) };
    for (const id of Object.keys(tC)) {
        if (!state.contacts.some(c => c.lorebookId === id)) continue;
        const v = tC[id];
        content.push(row(`Crush on ${await resolveDisplayName(id)}`, String(v),
            async () => { await applyHexChange(contactId, { crushes: { [id]: Math.max(0, v - 1) } }); },
            async () => { await applyHexChange(contactId, { crushes: { [id]: Math.min(11, v + 1) } }); },
            usual[id] ? `normally ${usual[id]}` : "no crush normally"));
    }
    if (!Object.keys(target).length && !Object.keys(tC).length) content.push(small("No traits or crushes changed. Use the full Hex screen for those."));

    const wide = (t: string, cb: () => Promise<void>) => api.v1.ui.part.button({ text: t, callback: cb, style: { width: "100%", margin: "3px 0 0", padding: "6px" } });
    content.push(wide(HEX_PACE[h.pace].label + "  (tap to change)", async () => { await setHex(contactId, { pace: (h.pace + 1) % HEX_PACE.length }); await reopen(); }));
    const dur = HEX_DURATIONS[h.durIdx].replies;
    if (h.left !== null && dur) content.push(wide(`Make it last ${dur} more replies`, async () => {
        const cur = await getHex(contactId);
        await setHex(contactId, { left: (cur.left || 0) + dur });
        api.v1.ui.toast(`It now wears off in ${(cur.left || 0) + dur} replies.`, { type: "info" });
        await reopen();
    }));
    content.push(api.v1.ui.part.row({
        style: { gap: "6px", margin: "4px 0 0" },
        content: [
            api.v1.ui.part.button({ text: "Full Hex screen \u203a", style: { flex: "1" }, callback: async () => { try { await handle?.close(); } catch {} await openHexModal(contactId); } }),
            api.v1.ui.part.button({ text: "Lift it", style: { flex: "1" }, callback: async () => {
                await endHex(contactId, "lifted by " + await resolveDisplayName(h.casterId || state.currentPersonaId));
                try { await handle?.close(); } catch {}
                api.v1.ui.toast(`The hex on ${contact.displayName} is lifted. They'll be dealing with it for a few replies.`, { type: "info" });
                await renderChatWindow(contactId, false);
            } })
        ]
    }));
    handle = await navModalOpen({ title: `\u{1F52E} ${contact.displayName}`, size: "small", content }, () => openHexQuickPanel(contactId));
    hexBadgeAfterClose(handle, contactId, hexIsActive(h));
}
