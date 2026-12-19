// ── Roleplay: switches ──────────────────────────────────────────────────────
let _initiativeFor: string | null = null;
// 9.0.1: "Act": one reply that is only something they do, posted as a story blurb.
let _actOnlyFor: string | null = null;
// rp_npc_scene (9.1.10): characters can switch a chat between texting and in person.
// rp_npc_leave (9.1.10): characters can end a conversation (on by default).
type RpSwitchKey = "rp_their_move" | "rp_uncertain" | "rp_act_button" | "rp_npc_hex" | "rp_npc_scene" | "rp_npc_leave";
async function getRpSwitch(key: RpSwitchKey): Promise<boolean> {
    const v = (await getAppCache() as any)[key];
    return key === "rp_uncertain" || key === "rp_npc_hex" || key === "rp_npc_scene" ? v === true : v !== false;
}
async function setRpSwitch(key: RpSwitchKey, on: boolean): Promise<void> {
    const c = await getAppCache() as any; c[key] = on; await saveAppCache(c);
}
// Uncertain actions: a Do action can fail. The model is told the roll and
// ignores it for things that cannot reasonably fail.
function rollActionOutcome(): { label: string; note: string } {
    const r = api.v1.random.int(1, 100);
    if (r <= 15) return { label: "Fails", note: " OUTCOME: the attempt FAILS. Write them trying and it not working, and what goes wrong." };
    if (r <= 40) return { label: "Partly works", note: " OUTCOME: it only PARTLY works, or works at a cost. Write the attempt and the snag." };
    if (r <= 95) return { label: "Works", note: " OUTCOME: it works as intended." };
    return { label: "Works better than hoped", note: " OUTCOME: it works even better than they hoped. Write that." };
}

function roleplayOn(c: { allowRoleplay?: boolean } | null | undefined): boolean {
    return !!c && (c.allowRoleplay === true || (c.allowRoleplay === undefined && hasLocationProvider()));
}

