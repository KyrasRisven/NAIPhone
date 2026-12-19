// ── Roleplay: switches ──────────────────────────────────────────────────────
let _initiativeFor: string | null = null;
// 9.0.1: "Act": one reply that is only something they do, posted as a story blurb.
let _actOnlyFor: string | null = null;
// rp_npc_scene (9.1.10): characters can switch a chat between texting and in person.
// rp_npc_leave (9.1.10): characters can end a conversation (on by default).
// rp_ai_difficulty (9.1.12): the AI rates how hard a Do action is, before the roll. Only with rp_uncertain.
type RpSwitchKey = "rp_their_move" | "rp_uncertain" | "rp_ai_difficulty" | "rp_act_button" | "rp_npc_hex" | "rp_npc_scene" | "rp_npc_leave";
async function getRpSwitch(key: RpSwitchKey): Promise<boolean> {
    const v = (await getAppCache() as any)[key];
    return key === "rp_uncertain" || key === "rp_ai_difficulty" || key === "rp_npc_hex" || key === "rp_npc_scene" ? v === true : v !== false;
}
// 9.1.12: one at a time. Two boxes ticked quickly both read the old cache, and the first tick was lost.
let _rpSwitchQueue: Promise<void> = Promise.resolve();
function setRpSwitch(key: RpSwitchKey, on: boolean): Promise<void> {
    const run = async () => { const c = await getAppCache() as any; c[key] = on; await saveAppCache(c); };
    const p = _rpSwitchQueue.then(run);
    _rpSwitchQueue = p.catch(() => { });
    return p;
}
// Uncertain actions: a Do action can fail. The model is told the roll and
// ignores it for things that cannot reasonably fail.
// 9.1.12: the odds come from the difficulty. The AI only names it (rateActionDifficulty).
// Each number is the last roll (1 to 100) of that result. Above "works" it goes better than hoped.
// "normal" is also the roll without the AI rating. "trivial" is not rolled.
type ActionDifficulty = "trivial" | "easy" | "normal" | "hard" | "very hard" | "impossible";
const ACTION_DIFFICULTY_ROLLS: Record<ActionDifficulty, { fails: number; partly: number; works: number }> = {
    "trivial": { fails: 0, partly: 0, works: 100 },
    "easy": { fails: 5, partly: 20, works: 93 },
    "normal": { fails: 15, partly: 40, works: 95 },
    "hard": { fails: 35, partly: 65, works: 97 },
    "very hard": { fails: 60, partly: 85, works: 99 },
    "impossible": { fails: 95, partly: 100, works: 100 }
};
function rollActionOutcome(difficulty: ActionDifficulty = "normal"): { label: string; note: string } {
    const r = api.v1.random.int(1, 100), at = ACTION_DIFFICULTY_ROLLS[difficulty];
    if (r <= at.fails) return { label: "Fails", note: " OUTCOME: the attempt FAILS. Write them trying and it not working, and what goes wrong." };
    if (r <= at.partly) return { label: "Partly works", note: " OUTCOME: it only PARTLY works, or works at a cost. Write the attempt and the snag." };
    if (r <= at.works) return { label: "Works", note: " OUTCOME: it works as intended." };
    return { label: "Works better than hoped", note: " OUTCOME: it works even better than they hoped. Write that." };
}
// The first difficulty that the answer names. "VERY HARD" comes before "HARD" in the pattern.
function parseActionDifficulty(answer: string): ActionDifficulty | null {
    const m = stripReasoningArtifacts(answer).match(/\b(trivial|easy|normal|very[ _-]*hard|hard|impossible)\b/i);
    if (!m) return null;
    const w = m[1].toLowerCase();
    return (w.indexOf("very") === 0 ? "very hard" : w) as ActionDifficulty;
}
// 9.1.12: one short question to the AI: how hard is this action for this character, here and now?
// null when there is no usable answer. The roll then uses the "normal" odds.
async function rateActionDifficulty(state: ChatStorage, threadId: string, personaId: string, personaName: string, action: string): Promise<ActionDifficulty | null> {
    try {
        const nameOf = (id: string) => id === personaId ? personaName : state.contacts.find(c => c.lorebookId === id)?.displayName || "Someone";
        const about: string[] = [];
        const entry = findLoreEntryForContact(await loreEntriesForContext(), personaId, personaName, new Set(state.contacts.map(c => c.lorebookId)));
        if (String(entry?.text || "").trim()) about.push(String(entry.text).trim().slice(0, 1500));
        // A sheet that does not stand in for the entry still says what they can do.
        const abilities = String((await getCharacterSheet(personaId))?.fields?.abilities || "").trim();
        if (abilities && !about.some(t => t.indexOf(abilities) !== -1)) about.push(`Abilities: ${abilities.slice(0, 500)}`);
        const conditions = (await liveConditions(personaId, null)).map(c => c.name.trim());
        if (conditions.length) about.push(`Condition right now: ${conditions.join("; ")}`);
        const card = await getSceneCard(threadId);
        const scene = [card.place.trim() && `Place: ${card.place.trim()}`, card.present.trim() && `Present: ${card.present.trim()}`, card.also.trim() && `Also true: ${card.also.trim()}`].filter(Boolean);
        const recent = (state.threads[threadId] || []).slice(-6).map(m => sceneLineForSummary(m, nameOf)).filter(Boolean);
        const prompt = [
            `Rate how hard an action is for ${personaName} in this roleplay scene.`,
            about.length ? `[ ABOUT ${personaName} ]\n${about.join("\n")}` : "",
            scene.length ? `[ SCENE ]\n${scene.join("\n")}` : "",
            recent.length ? `[ WHAT JUST HAPPENED ]\n${recent.join("\n")}` : "",
            `[ ACTION ]\n${personaName}: ${action.trim().slice(0, 600)}`,
            `[ TASK ]\nPick the ONE difficulty that fits, for ${personaName}'s own abilities and what stands in the way here:\n`
            + `TRIVIAL: cannot reasonably fail (smiling, sitting down, speaking)\n`
            + `EASY: usually works\n`
            + `NORMAL: a real chance of failure\n`
            + `HARD: needs skill, strength or luck, or someone resists it\n`
            + `VERY HARD: an expert would often fail\n`
            + `IMPOSSIBLE: cannot work in this world\n`
            + `Do not write the action or its result. Answer with the difficulty only.`
        ].filter(Boolean).join("\n\n");
        const gp = await getEffectiveGenParams();
        const answer = await generateShortAnswer([{ role: "user", content: prompt }], { ...gp, temperature: 0.2 }, 60, "Action difficulty");
        const d = parseActionDifficulty(answer);
        api.v1.log(d ? `[Do] difficulty: ${d}` : `[Do] no difficulty in the answer, so the normal odds: ${answer.slice(0, 200)}`);
        return d;
    } catch (e) { api.v1.log(`[Do] the difficulty question failed, so the normal odds: ${String((e as any)?.message || e)}`); return null; }
}

function roleplayOn(c: { allowRoleplay?: boolean } | null | undefined): boolean {
    return !!c && (c.allowRoleplay === true || (c.allowRoleplay === undefined && hasLocationProvider()));
}

