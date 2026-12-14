// ── Images: V5 budget ───────────────────────────────────────────────────────
//
// Myrmex asked for an Anlas meter with an automatic drop to 4.5 when V5 runs
// out. There is no balance endpoint available, so this cannot read your actual
// Anlas — it is a LOCAL TALLY, the same shape as the token counter behind the
// battery icon, which is what she suggested modelling it on.
//
// It counts V5 IMAGES rather than Anlas, because image cost varies with size,
// steps and your subscription tier, and a number derived from guesses would be
// worse than an honest count. Set the budget to whatever number of V5 images
// you are willing to spend between resets.
//
// IT WILL DRIFT if you generate outside the app. It is a guard rail, not
// accounting.
const STORAGE_KEY_V5_BUDGET = "v5_image_budget";

type V5BudgetState = { used: number; since: number };

async function getV5Budget(): Promise<V5BudgetState> {
    const raw = await guardedStoryStorageGet(STORAGE_KEY_V5_BUDGET);
    if (!raw || typeof raw !== "object") return { used: 0, since: Date.now() };
    const d = raw as any;
    return {
        used: typeof d.used === "number" && d.used >= 0 ? d.used : 0,
        since: typeof d.since === "number" ? d.since : Date.now()
    };
}

async function v5BudgetLimit(): Promise<number> {
    const v = await getConfigValue("v5_image_budget");
    return (typeof v === "number" && v >= 0) ? v : 0;   // 0 = no limit
}

async function v5BudgetRemaining(): Promise<{ used: number; limit: number; remaining: number; exhausted: boolean }> {
    const limit = await v5BudgetLimit();
    const { used } = await getV5Budget();
    const remaining = limit === 0 ? Infinity : Math.max(0, limit - used);
    return { used, limit, remaining, exhausted: limit > 0 && used >= limit };
}

async function noteV5ImageSpent(): Promise<void> {
    const st = await getV5Budget();
    st.used += 1;
    await guardedStoryStorageSet(STORAGE_KEY_V5_BUDGET, st);
    const { limit } = await v5BudgetRemaining();
    if (limit > 0 && st.used === limit) {
        api.v1.ui.toast("V5 budget used up \u2014 further images will use 4.5.", { type: "info" });
    }
}

async function resetV5Budget(): Promise<void> {
    await guardedStoryStorageSet(STORAGE_KEY_V5_BUDGET, { used: 0, since: Date.now() });
    api.v1.ui.toast("V5 budget reset.", { type: "success" });
}

