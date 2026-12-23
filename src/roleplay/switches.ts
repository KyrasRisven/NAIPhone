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
function setRpSwitch(key: RpSwitchKey | "rp_base_difficulty", on: boolean | number): Promise<void> {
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
// 9.1.12: the base difficulty (rp_base_difficulty, -2 to 2, 0 = standard) makes every roll easier or
// harder. It multiplies the odds of each breakpoint, so 0 and 100 stay: a trivial action never fails,
// an impossible one never fully works, and an easy one can still fail on the easiest step.
const BASE_DIFFICULTIES: { label: string; odds: number }[] = [
    { label: "Much easier", odds: 0.4 }, { label: "Easier", odds: 0.65 }, { label: "Standard", odds: 1 },
    { label: "Harder", odds: 1.6 }, { label: "Much harder", odds: 2.5 }
];
function cleanBaseDifficulty(v: any): number {
    const n = Math.round(Number(v));
    return n >= -2 && n <= 2 ? n : 0;
}
async function getBaseDifficulty(): Promise<number> { return cleanBaseDifficulty((await getAppCache() as any).rp_base_difficulty); }
function actionRollsFor(difficulty: ActionDifficulty, base: number): { fails: number; partly: number; works: number } {
    const k = BASE_DIFFICULTIES[cleanBaseDifficulty(base) + 2].odds, at = ACTION_DIFFICULTY_ROLLS[difficulty];
    const move = (p: number) => p <= 0 || p >= 100 ? p : Math.max(1, Math.min(99, Math.round(100 * p * k / (100 - p + p * k))));
    return { fails: move(at.fails), partly: move(at.partly), works: move(at.works) };
}
// The line under the slider: the odds as they are now.
function doRollOddsText(base: number, aiRates: boolean): string {
    const row = (d: ActionDifficulty) => {
        const at = actionRollsFor(d, base);
        return `${d[0].toUpperCase()}${d.slice(1)}: fails ${at.fails}%, partly ${at.partly - at.fails}%, works ${at.works - at.partly}%, better ${100 - at.works}%`;
    };
    const list: ActionDifficulty[] = aiRates ? ["easy", "normal", "hard", "very hard", "impossible"] : ["normal"];
    return `${BASE_DIFFICULTIES[cleanBaseDifficulty(base) + 2].label}\n${list.map(row).join("\n")}`;
}
function rollActionOutcome(difficulty: ActionDifficulty = "normal", base = 0): { label: string; note: string } {
    const r = api.v1.random.int(1, 100), at = actionRollsFor(difficulty, base);
    if (r <= at.fails) return { label: "Fails", note: " OUTCOME: the attempt FAILS. Write them trying and it not working, and what goes wrong." };
    if (r <= at.partly) return { label: "Partly works", note: " OUTCOME: it only PARTLY works, or works at a cost. Write the attempt and the snag." };
    if (r <= at.works) return { label: "Works", note: " OUTCOME: the attempt succeeds. Write them doing it." };
    return { label: "Works better than hoped", note: " OUTCOME: it works even better than they hoped. Write that." };
}
// The first difficulty that the answer names. "VERY HARD" comes before "HARD" in the pattern.
function parseActionDifficulty(answer: string): ActionDifficulty | null {
    const m = stripReasoningArtifacts(answer).match(/\b(trivial|easy|normal|very[ _-]*hard|hard|impossible)\b/i);
    if (!m) return null;
    const w = m[1].toLowerCase();
    return (w.indexOf("very") === 0 ? "very hard" : w) as ActionDifficulty;
}
// 9.1.12: "Good at" and "Bad at" on the character sheet. The AI only says which list fits the action.
// The script moves the difficulty one step, so the effect is the same each time. It stays between easy
// and very hard: a strength does not remove the roll, and a weakness does not make an action impossible.
type ActionFit = "good" | "bad" | null;
const ACTION_DIFFICULTY_STEPS: ActionDifficulty[] = ["easy", "normal", "hard", "very hard"];
function difficultyForFit(difficulty: ActionDifficulty, fit: ActionFit): ActionDifficulty {
    const i = ACTION_DIFFICULTY_STEPS.indexOf(difficulty);
    if (i === -1 || !fit) return difficulty;
    return ACTION_DIFFICULTY_STEPS[Math.max(0, Math.min(ACTION_DIFFICULTY_STEPS.length - 1, i + (fit === "good" ? -1 : 1)))];
}
// An answer that names an empty list does not count.
function parseActionFit(answer: string, hasGood: boolean, hasBad: boolean): ActionFit {
    const m = stripReasoningArtifacts(answer).match(/\b(good|bad|neither)\b/i);
    const w = m ? m[1].toLowerCase() : "";
    return w === "good" && hasGood ? "good" : w === "bad" && hasBad ? "bad" : null;
}
// 9.1.12: what the prompts of a Do action know: who acts, the other characters of the chat, and the scene.
// goodAt and badAt are the lists of the one who acts.
type DoContext = { people: string; scene: string; recent: string; extContext: string; goodAt: string; badAt: string };
async function doContext(state: ChatStorage, threadId: string, contactId: string, personaId: string, personaName: string, action: string): Promise<DoContext> {
    const nameOf = (id: string) => id === personaId ? personaName : state.contacts.find(c => c.lorebookId === id)?.displayName || "Someone";
    const contact = state.contacts.find(c => c.lorebookId === contactId);
    // A big group has room for 8: first the members that the action names.
    const others = (contact?.isGroup ? contact.memberIds || [] : [contactId])
        .filter(id => id !== personaId && state.contacts.some(c => c.lorebookId === id) && !isDeletedContact(state, id))
        .map((id, i) => ({ id, rank: nameIndexIn(action, nameOf(id)) === -1 ? 100 + i : i }))
        .sort((a, b) => a.rank - b.rank).slice(0, 8).map(x => x.id);
    const room = others.length > 1 ? Math.max(500, Math.floor(3600 / others.length)) : 1500;
    const entries = await loreEntriesForContext();
    const taken = new Set(state.contacts.map(c => c.lorebookId));
    const about = async (id: string, max: number): Promise<string> => {
        const out: string[] = [];
        const c = state.contacts.find(x => x.lorebookId === id);
        // Without the tag lines for apps ("## mapr: ...").
        const text = String(findLoreEntryForContact(entries, id, nameOf(id), taken)?.text || "").replace(/^[ \t]*##[ \t]*[\w-]+[ \t]*:.*$/gm, "").replace(/\n{2,}/g, "\n").trim().slice(0, max);
        if ((c?.gender === "male" || c?.gender === "female") && !/\bgender[ \t]*:/i.test(text)) out.push(`Gender: ${c.gender}`);
        if (text) out.push(text);
        // A sheet that does not stand in for the entry still says what they can do.
        const fields: Record<string, string> = (await getCharacterSheet(id))?.fields || {};
        const abilities = String(fields.abilities || "").trim().slice(0, 500);
        if (abilities && text.indexOf(abilities) === -1) out.push(`Abilities: ${abilities}`);
        // The lists of the one who acts go into the difficulty question by themselves.
        if (id !== personaId) for (const [label, key] of [["Good at", "goodAt"], ["Bad at", "badAt"]]) {
            const line = `${label}: ${String(fields[key] || "").trim().slice(0, 500)}`;
            if (line.length > label.length + 2 && text.indexOf(line) === -1) out.push(line);
        }
        const now = (await liveConditions(id, null)).map(x => x.name.trim());
        const hex = await getHex(id);
        if (hexIsActive(hex)) now.push(...hexFactLines(hex));
        if (now.length) out.push(`Right now: ${now.join("; ").slice(0, 500)}`);
        return out.join("\n");
    };
    const people: string[] = [];
    const me = await about(personaId, 1500);
    if (me) people.push(`[ ABOUT ${personaName}, WHO ACTS ]\n${me}`);
    for (const id of others) people.push(`[ OTHER CHARACTER IN THIS CHAT: ${nameOf(id)} ]\n${await about(id, room)}`.trim());
    const card = contact?.isGroup ? emptySceneCard() : await getSceneCard(threadId);
    const place = contactId === LOCATION_CHAT_ID ? scenePlaceText(await resolveEffectiveLocation(personaId, { appId: "messenger", allowLiveQuery: false })) : card.place.trim();
    const _onCall = !contact?.isGroup && await getChatChannel(contactId, threadId) === "call";   // 9.1.12
    const together = _onCall ? "They are on a voice call: they hear each other, but do not see each other." : contactId === LOCATION_CHAT_ID || card.together === true ? "They are all together in person." : card.together === false ? "They are in different places and only text each other." : "";
    const scene = [place && `Place: ${place}`, card.present.trim() && `Present: ${card.present.trim()}`, card.also.trim() && `Also true: ${card.also.trim()}`, together].filter(Boolean);
    const mine: Record<string, string> = (await getCharacterSheet(personaId))?.fields || {};
    const recent = (state.threads[threadId] || []).slice(-6).map(m => sceneLineForSummary(m, nameOf)).filter(Boolean);
    let extBlocks: string[] = [];
    try { extBlocks = await getActiveExternalChatContextBlocks(contactId, threadId, "system", [personaId, ...others], personaId); } catch { extBlocks = []; }
    return {
        people: people.join("\n\n"),
        scene: scene.length ? `[ SCENE ]\n${scene.join("\n")}` : "",
        recent: recent.length ? `[ WHAT JUST HAPPENED ]\n${recent.join("\n")}` : "",
        extContext: extBlocks.join("\n\n"),
        goodAt: String(mine.goodAt || "").trim().slice(0, 500),
        badAt: String(mine.badAt || "").trim().slice(0, 500)
    };
}
// 9.1.12: one short question to the AI: how hard is this action for this character, here and now?
// null when there is no usable answer. The roll then uses the "normal" odds.
// With a "Good at" or "Bad at" list, the same question also asks which list fits. The difficulty that
// comes back already has the step for it.
async function rateActionDifficulty(ctx: DoContext | null, personaName: string, action: string): Promise<{ difficulty: ActionDifficulty; fit: ActionFit } | null> {
    try {
        const good = ctx?.goodAt || "", bad = ctx?.badAt || "", lists = !!(good || bad);
        const prompt = [
            `Rate how hard an action is for ${personaName} in this roleplay scene.`,
            ctx?.people || "", ctx?.scene || "", ctx?.extContext || "", ctx?.recent || "",
            lists ? `[ SKILLS OF ${personaName} ]\n${[good && `Good at: ${good}`, bad && `Bad at: ${bad}`].filter(Boolean).join("\n")}` : "",
            `[ ACTION ]\n${personaName}: ${action.trim().slice(0, 600)}`,
            `[ TASK ]\nPick the ONE difficulty that fits, for ${personaName}'s own abilities, the other characters, and what stands in the way here:\n`
            + `TRIVIAL: cannot reasonably fail (smiling, sitting down, speaking)\n`
            + `EASY: usually works\n`
            + `NORMAL: a real chance of failure\n`
            + `HARD: needs skill, strength or luck, or someone resists it\n`
            + `VERY HARD: an expert would often fail\n`
            + `IMPOSSIBLE: cannot work in this world\n`
            + (lists
                ? `Leave the SKILLS block out of the difficulty. The game adds its effect later.\n`
                + `Then say if the action clearly uses something from the SKILLS block: GOOD (from "Good at"), BAD (from "Bad at"), or NEITHER (nothing fits, or both fit).\n`
                + `Do not write the action or its result. Answer with the difficulty and this word only, for example: NORMAL, NEITHER`
                : `Do not write the action or its result. Answer with the difficulty only.`)
        ].filter(Boolean).join("\n\n");
        const gp = await getEffectiveGenParams();
        const answer = await generateShortAnswer([{ role: "user", content: prompt }], { ...gp, temperature: 0.2 }, 60, "Action difficulty");
        const d = parseActionDifficulty(answer);
        const fit = lists ? parseActionFit(answer, !!good, !!bad) : null;
        api.v1.log(d ? `[Do] difficulty: ${d}${fit ? `, ${fit} at this: ${difficultyForFit(d, fit)}` : ""}` : `[Do] no difficulty in the answer, so the normal odds: ${answer.slice(0, 200)}`);
        return d ? { difficulty: difficultyForFit(d, fit), fit } : null;
    } catch (e) { api.v1.log(`[Do] the difficulty question failed, so the normal odds: ${String((e as any)?.message || e)}`); return null; }
}

function roleplayOn(c: { allowRoleplay?: boolean } | null | undefined): boolean {
    return !!c && (c.allowRoleplay === true || (c.allowRoleplay === undefined && hasLocationProvider()));
}

