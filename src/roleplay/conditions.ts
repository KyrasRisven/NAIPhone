// ── Roleplay: conditions ────────────────────────────────────────────────────
// ankle). Shown on their sheet. They shape replies and photos until removed
// or until they wear off after a number of that character's replies.
// used (9.1.11): replies since it was set. Before, "start" held the number of messages in the
// current chat, so with two chats a condition ended much too early.
type Condition = { name: string; tags: string; n: number | null; used: number };
const CONDITION_PRESETS: { name: string; tags: string; n: number | null }[] = [
    { name: "Tipsy: a few drinks in, looser and louder", tags: "blush, drunk", n: 15 },
    { name: "Drunk: slurring, unsteady, no filter", tags: "drunk, blush, half-closed eyes", n: 20 },
    { name: "Soaked from the rain", tags: "wet, wet hair, wet clothes", n: 10 },
    { name: "Exhausted: slow, yawning, short answers", tags: "tired, bags under eyes", n: 15 },
    { name: "Twisted ankle: limping, in pain when moving", tags: "", n: null },
    { name: "Has a cold: stuffy nose, sneezing, hoarse", tags: "red nose, tired", n: null },
    { name: "Just woke up: groggy, messy", tags: "messy hair, sleepy", n: 6 }
];
async function getConditions(lorebookId: string): Promise<Condition[]> {
    const all = (await getAppCache() as any).rp_conditions;
    const list = all && typeof all === "object" ? all[lorebookId] : null;
    return Array.isArray(list) ? list.filter((x: any) => x && typeof x.name === "string" && x.name.trim()).map((x: any) => ({
        name: String(x.name).slice(0, 200), tags: String(x.tags || "").slice(0, 200),
        n: typeof x.n === "number" && x.n > 0 ? x.n : null, used: typeof x.used === "number" && x.used > 0 ? x.used : 0 })) : [];
}
async function saveConditions(lorebookId: string, list: Condition[]): Promise<void> {
    const c = await getAppCache() as any;
    const all = c.rp_conditions && typeof c.rp_conditions === "object" ? c.rp_conditions : {};
    if (list.length) all[lorebookId] = list; else delete all[lorebookId];
    c.rp_conditions = all;
    await saveAppCache(c);
}
// The conditions still in effect. The reply counts once it is saved (commits), in any chat.
// Without commits (a redo, a swipe) it does not count again.
async function liveConditions(lorebookId: string, commits: ReplyCommits | null): Promise<Condition[]> {
    const list = await getConditions(lorebookId);
    const kept = list.filter(c => c.n === null || c.used < c.n);
    if (kept.length < list.length) {
        api.v1.log(`[Conditions] wore off: ${list.filter(c => kept.indexOf(c) < 0).map(c => c.name).join(", ")}`);
        await saveConditions(lorebookId, kept);
    }
    if (commits && kept.some(c => c.n !== null)) commits.push(async () => {
        const now = await getConditions(lorebookId);
        for (const c of now) if (c.n !== null && kept.some(k => k.name === c.name && k.n === c.n)) c.used++;
        await saveConditions(lorebookId, now);
    });
    return kept;
}
// 9.1.12: where: what the other one gets of them. Nobody sees a move over text or on a call.
function conditionsInstruction(name: string, list: Condition[], where: "text" | "call" | "person" = "person"): string {
    if (!list.length) return "";
    const how = where === "call" ? `how ${name} sounds and talks` : where === "text" ? `what ${name} writes and does` : `how ${name} talks, moves and acts`;
    return `[ ${name}'s condition right now: ${list.map(c => c.name.trim()).join("; ")}. It shows in ${how} in every reply until it changes. Do not announce it; just let it show. ]`;
}
async function openConditionsModal(lorebookId: string, name: string, onClose?: () => Promise<void>): Promise<void> {
    const draft = await getConditions(lorebookId);
    let handle: any = null;
    const small = { fontSize: "0.75em", opacity: "0.7", margin: "6px 0 2px" };
    const durLabel = (n: number | null) => n === null ? "Until removed" : `Wears off after ${n} replies`;
    const nextDur = (n: number | null): number | null => n === null ? 5 : n === 5 ? 10 : n === 10 ? 20 : n === 20 ? 40 : null;
    const open = async () => {
        const reopen = async () => { try { await handle?.close(); } catch {} await open(); };
        const blocks: UIPart[] = [];
        draft.forEach((c, i) => {
            blocks.push(api.v1.ui.part.column({ style: { border: "1px solid rgba(128,128,128,0.35)", borderRadius: "8px", padding: "8px", margin: "6px 0" }, content: [
                api.v1.ui.part.text({ text: "Condition (what it is and how it shows)", style: small }),
                api.v1.ui.part.textInput({ initialValue: c.name, placeholder: "Tipsy: a few drinks in, looser and louder", onChange: (v: string) => { c.name = v; }, style: { width: "100%" } }),
                api.v1.ui.part.text({ text: "In photos (image tags, optional)", style: small }),
                api.v1.ui.part.textInput({ initialValue: c.tags, placeholder: "blush, drunk", onChange: (v: string) => { c.tags = v; }, style: { width: "100%" } }),
                api.v1.ui.part.row({ style: { gap: "6px", margin: "6px 0 0" }, content: [
                    api.v1.ui.part.button({ text: durLabel(c.n) + "  ›", style: { flex: "1", padding: "4px 8px", fontSize: "0.8em", textAlign: "left" }, callback: async () => { c.n = nextDur(c.n); c.used = 0; await reopen(); } }),
                    api.v1.ui.part.button({ text: "Remove", style: { padding: "4px 10px", fontSize: "0.8em" }, callback: async () => { draft.splice(i, 1); await reopen(); } }),
                ] }),
            ] }));
        });
        handle = await navModalOpen({
            title: `${name}: conditions`, size: "small",
            content: [
                api.v1.ui.part.text({ text: `States that last: drunk, soaked, hurt, exhausted. ${name} acts them out in every reply and they show in photos, until you remove them or they wear off.`, style: { fontSize: "0.75em", opacity: "0.7", margin: "0 0 4px" } }),
                ...blocks,
                api.v1.ui.part.button({ text: "+ Add a condition", style: { width: "100%", padding: "6px", margin: "6px 0 0" }, callback: async () => { draft.push({ name: "", tags: "", n: null, used: 0 }); await reopen(); } }),
                api.v1.ui.part.text({ text: "Quick add", style: small }),
                api.v1.ui.part.row({ style: { gap: "4px", flexWrap: "wrap" }, content: CONDITION_PRESETS.map(pz => api.v1.ui.part.button({
                    text: pz.name.split(":")[0], style: { padding: "3px 8px", fontSize: "0.74em", margin: "0" },
                    callback: async () => { draft.push({ name: pz.name, tags: pz.tags, n: pz.n, used: 0 }); await reopen(); }
                })) }),
                api.v1.ui.part.button({ text: "Save", style: { width: "100%", padding: "8px", fontWeight: "bold", margin: "10px 0 0" }, callback: async () => {
                    await saveConditions(lorebookId, draft.map(c => ({ ...c, name: c.name.trim(), tags: c.tags.trim() })).filter(c => c.name));
                    try { await handle?.close(); } catch {}
                    if (onClose) await onClose();
                } }),
            ]
        });
    };
    await open();
}

