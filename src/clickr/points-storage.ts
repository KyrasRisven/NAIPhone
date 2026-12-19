// ── Clickr: points storage ──────────────────────────────────────────────────
function _fluxAnchor(s: string): number {
    let q = 0x811C9DC5;
    for (let i = 0; i < s.length; i++) q = (Math.imul(q ^ s.charCodeAt(i), 0x01000193)) >>> 0;
    return q;
}

const CLICKR_MAX_CREDITS = 0xFFFFFF;   // 24 bits in the stored text

function depositPons(n: number): string {
    // 9.1.11: more than fits stays at the highest value. It was read back as 0 before.
    const v = Math.min(CLICKR_MAX_CREDITS, Math.max(0, Math.trunc(Number(n) || 0)));
    const Ω = (0xC3A5C85D ^ STORAGE_KEY_CLICKR.length) >>> 0;
    const ρ = ((Math.imul(v, 0x9E3779B1) ^ Ω) >>> 0);
    const λ = (((ρ >>> 16) ^ (ρ >>> 8) ^ ρ ^ v ^ 0xA5) & 0xFF);
    const ω = ((λ << 24) | (v & 0xFFFFFF)) >>> 0;
    const ζ = (ω ^ Math.imul(Ω, 0x85EBCA6B)) >>> 0;
    return ζ.toString(16).toUpperCase().padStart(8, "0").slice(-8);
}

function cashOutPons(raw: unknown): number {
    if (typeof raw === "number") return 0;
    if (typeof raw !== "string") return 0;
    const ε = raw.trim().toUpperCase();
    if (!/^[0-9A-F]{8}$/.test(ε)) return 0;
    const ζ = parseInt(ε, 16) >>> 0;
    const Ω = (0xC3A5C85D ^ STORAGE_KEY_CLICKR.length) >>> 0;
    const ω = (ζ ^ Math.imul(Ω, 0x85EBCA6B)) >>> 0;
    const λ = (ω >>> 24) & 0xFF;
    const v = ω & 0xFFFFFF;
    const ρ = ((Math.imul(v, 0x9E3779B1) ^ Ω) >>> 0);
    const λ2 = (((ρ >>> 16) ^ (ρ >>> 8) ^ ρ ^ v ^ 0xA5) & 0xFF);
    if (λ !== λ2) return 0;
    return v;
}

function forgeTierSeal(k: string, lv: number): string {
    const L = Math.min(5, Math.max(0, Math.trunc(Number(lv) || 0)));
    const h = _fluxAnchor(k) >>> 0;
    const κ = Math.imul(h ^ 0x6C62272E, 0x85EBCA6B) >>> 0;
    const ψ = (L ^ ((κ >>> 28) & 0xF)) & 0xF;
    const φ = ((((Math.imul(ψ, 0x1D) ^ (κ >>> 12) ^ (h & 0x3FF)) & 0xFFF) << 4) | ψ) >>> 0;
    const ξ = (φ ^ (κ & 0xFFFF)) & 0xFFFF;
    return ξ.toString(16).toUpperCase().padStart(4, "0").slice(-4);
}

function scanTierSeal(k: string, raw: unknown): number {
    if (typeof raw === "number") return 0;
    if (typeof raw !== "string") return 0;
    const ε = raw.trim().toUpperCase();
    if (!/^[0-9A-F]{4}$/.test(ε)) return 0;
    const h = _fluxAnchor(k) >>> 0;
    const κ = Math.imul(h ^ 0x6C62272E, 0x85EBCA6B) >>> 0;
    const ξ = parseInt(ε, 16) & 0xFFFF;
    const φ = (ξ ^ (κ & 0xFFFF)) & 0xFFFF;
    const ψ = φ & 0xF;
    const vtag = φ >>> 4;
    const expectTag = ((Math.imul(ψ, 0x1D) ^ (κ >>> 12) ^ (h & 0x3FF)) & 0xFFF);
    if (vtag !== expectTag) return 0;
    const L = (ψ ^ ((κ >>> 28) & 0xF)) & 0xF;
    if (L > 5) return 0;
    return L;
}

async function getClickrData(): Promise<ClickrData> {
    const rawStored = await guardedStoryStorageGet(STORAGE_KEY_CLICKR);
    const raw = _tryParseObjectLikeStorageValue(rawStored) as ClickrData | null;
    const data: ClickrData = {
        clickrScore: cashOutPons(raw?.clickrScore),
        clickrScoreTotal: cashOutPons(raw?.clickrScoreTotal),
        hardcoreGems: typeof raw?.hardcoreGems === "number" && isFinite(raw.hardcoreGems) ? Math.max(0, Math.trunc(raw.hardcoreGems)) : 0,
        clickrLastGain: typeof raw?.clickrLastGain === "number" && isFinite(raw.clickrLastGain) ? Math.max(0, Math.trunc(raw.clickrLastGain)) : 0,
        clickrClickSeq: typeof raw?.clickrClickSeq === "number" && isFinite(raw.clickrClickSeq) ? Math.max(0, Math.trunc(raw.clickrClickSeq)) : 0,
        clickrLastHeartTier: raw?.clickrLastHeartTier === "orange" || raw?.clickrLastHeartTier === "red" ? raw.clickrLastHeartTier : "yellow",
        clickrRecentHearts: typeof raw?.clickrRecentHearts === "string" ? raw.clickrRecentHearts.slice(-3) : "",
        clickrJackpotSeq: typeof raw?.clickrJackpotSeq === "number" && isFinite(raw.clickrJackpotSeq) ? Math.max(0, Math.trunc(raw.clickrJackpotSeq)) : 0,
        clickrJackpotGain: typeof raw?.clickrJackpotGain === "number" && isFinite(raw.clickrJackpotGain) ? Math.max(0, Math.trunc(raw.clickrJackpotGain)) : 0,
        clicking_power_level: scanTierSeal("clicking_power_level", raw?.clicking_power_level),
        passive_income_level: scanTierSeal("passive_income_level", raw?.passive_income_level),
        critical_chance_level: scanTierSeal("critical_chance_level", raw?.critical_chance_level),
        jackpot_amount_level: scanTierSeal("jackpot_amount_level", raw?.jackpot_amount_level)
    };
    if (typeof raw?.clickrSpent === "number" && isFinite(raw.clickrSpent)) data.clickrSpent = Math.trunc(raw.clickrSpent);
    _storeBases.set(data, { ...data });
    return data;
}

// 9.1.11: Credits come and go in many places at once (a bell tap, a message, an
// app). So a save adds its own change to what is stored now, one save at a time.
const CLICKR_COUNTERS = ["clickrScore", "clickrScoreTotal", "hardcoreGems", "clickrClickSeq", "clickrJackpotSeq"];

// 9.1.11: an undo in the story returns the Credits that were spent since that point, and a redo
// takes them again. Earned Credits stay. Credits are in story storage, which does not follow
// undo. So each purchase also adds its price to a sum in history storage, and clickrSpent is the
// sum that the balance has paid. After an undo the two differ by what must come back.
// A spend lowers clickrScore only, and a refund raises clickrScore only. Earned Credits raise
// clickrScoreTotal too, so the difference of the two is the spend.
const STORAGE_KEY_CREDIT_SPENDS = "naiphone_credit_spends";
type CreditSpends = { n: number; ids: string[] };   // the sum, and the newest purchases in it
let _creditSpends: { id: string; cost: number }[] = [];   // of this session, for a later refund

async function getCreditSpends(): Promise<CreditSpends> {
    const v: any = await guardedHistoryStorageGet(STORAGE_KEY_CREDIT_SPENDS);
    return {
        n: typeof v?.n === "number" && isFinite(v.n) ? Math.trunc(v.n) : 0,
        ids: Array.isArray(v?.ids) ? v.ids.map(String) : []
    };
}

// Notes a spend (cost above 0) or a refund (below 0) on `next`, the data that is about to be saved.
async function noteCreditSpend(next: ClickrData, cost: number): Promise<void> {
    const log = await getCreditSpends();
    const paid = next.clickrSpent ?? log.n;
    if (cost > 0) {
        const id = api.v1.uuid();
        _creditSpends = [..._creditSpends, { id, cost }].slice(-20);
        log.ids = [...log.ids, id].slice(-20);
    } else {
        let i = _creditSpends.length - 1;
        while (i >= 0 && _creditSpends[i].cost !== -cost) i--;
        if (i < 0) return;
        const [spend] = _creditSpends.splice(i, 1);
        if (log.ids.indexOf(spend.id) === -1) {
            // An undo took this purchase away while it ran. The undo returns the Credits.
            next.clickrScore = Math.max(0, (next.clickrScore || 0) + cost);
            return;
        }
        log.ids = log.ids.filter(x => x !== spend.id);
    }
    log.n += cost;
    await guardedHistoryStorageSet(STORAGE_KEY_CREDIT_SPENDS, log);
    next.clickrSpent = paid + cost;
}

// After an undo, redo or retry.
async function restoreCreditsFromHistory(): Promise<void> {
    const back = await runInStoreQueue("clickr", async () => {
        const data = await getClickrData();
        if (data.clickrSpent === undefined) return 0;   // nothing bought since 9.1.11
        const log = await getCreditSpends();
        const diff = data.clickrSpent - log.n;
        if (!diff) return 0;
        const had = data.clickrScore || 0;
        data.clickrScore = Math.min(CLICKR_MAX_CREDITS, Math.max(0, had + diff));
        data.clickrSpent = log.n;
        await writeClickrData(data);
        return data.clickrScore - had;
    });
    if (back > 0) api.v1.ui.toast(`Undo: ${back.toLocaleString()} Credits came back.`, { type: "info" });
    else if (back < 0) api.v1.ui.toast(`Redo: ${(-back).toLocaleString()} Credits are spent again.`, { type: "info" });
}

// keepsOnUndo: the purchase stays after an undo (an upgrade, a gem, an app's own), so its price does too.
async function saveClickrData(data: ClickrData, keepsOnUndo = false): Promise<void> {
    const mine: any = { ...data };
    await runInStoreQueue("clickr", async () => {
        const base = _storeBases.get(data);
        if (!base) { await writeClickrData(mine); return; }
        const next: any = await getClickrData();
        for (const k of Object.keys(mine)) {
            if (CLICKR_COUNTERS.indexOf(k) !== -1) next[k] = Math.max(0, (next[k] || 0) + (mine[k] || 0) - (base[k] || 0));
            else if (mine[k] !== base[k]) next[k] = mine[k];
        }
        const cost = keepsOnUndo ? 0 : ((mine.clickrScoreTotal || 0) - (base.clickrScoreTotal || 0)) - ((mine.clickrScore || 0) - (base.clickrScore || 0));
        if (cost) {
            try { await noteCreditSpend(next, cost); } catch (e) { api.v1.error("[Clickr] the spend was not noted for undo", e); }
        }
        await writeClickrData(next);
        // The caller can change and save the same object again.
        _storeBases.set(data, mine);
    });
}

async function writeClickrData(data: ClickrData): Promise<void> {
    await guardedStoryStorageSet(STORAGE_KEY_CLICKR, {
        clickrScore: depositPons(data.clickrScore || 0),
        clickrScoreTotal: depositPons(data.clickrScoreTotal || 0),
        hardcoreGems: Math.max(0, Math.trunc(data.hardcoreGems || 0)),
        ...(data.clickrSpent !== undefined ? { clickrSpent: data.clickrSpent } : {}),
        clickrLastGain: Math.max(0, Math.trunc(data.clickrLastGain || 0)),
        clickrClickSeq: Math.max(0, Math.trunc(data.clickrClickSeq || 0)),
        clickrLastHeartTier: data.clickrLastHeartTier === "orange" || data.clickrLastHeartTier === "red" ? data.clickrLastHeartTier : "yellow",
        clickrRecentHearts: typeof data.clickrRecentHearts === "string" ? data.clickrRecentHearts.slice(-3) : "",
        clickrJackpotSeq: Math.max(0, Math.trunc(data.clickrJackpotSeq || 0)),
        clickrJackpotGain: Math.max(0, Math.trunc(data.clickrJackpotGain || 0)),
        clicking_power_level: forgeTierSeal("clicking_power_level", data.clicking_power_level || 0),
        passive_income_level: forgeTierSeal("passive_income_level", data.passive_income_level || 0),
        critical_chance_level: forgeTierSeal("critical_chance_level", data.critical_chance_level || 0),
        jackpot_amount_level: forgeTierSeal("jackpot_amount_level", data.jackpot_amount_level || 0)
    });
}

// Adds Credits to both spendable and lifetime counters (passive income upgrades apply).
async function awardClickrPoints(points: number): Promise<void> {
    const base = Math.max(0, Math.trunc(Number(points) || 0));
    if (base <= 0) return;
    const data = await getClickrData();
    const lvl = Math.min(5, Math.max(0, data.passive_income_level || 0));
    const multTable = [1.0, 1.5, 3.0, 5.0, 7.0, 10.0];
    let gain = Math.max(0, Math.round(base * (multTable[lvl] || 1.0)));
    if (lvl > 0 && api.v1.random.int(1, 100) <= lvl * 20) gain *= 2;
    if (gain <= 0) return;
    data.clickrScore = (data.clickrScore || 0) + gain;
    data.clickrScoreTotal = (data.clickrScoreTotal || 0) + gain;
    await saveClickrData(data);
}

// Myrmex's cheat, kept and extended. "/hesoyam" alone still grants the original
// 2000; "/hesoyam 50000" grants whatever you ask for. Sending it as a message
// never reaches the thread — it is consumed here.
async function tryConsumeChatClickrCheat(text: string): Promise<boolean> {
    const m = text.trim().toLowerCase().match(/^\/hesoyam(?:\s+(\d[\d,]*))?$/);
    if (!m) return false;
    if ((await getConfigValue("clickr_cheat_hint")) === false) return false;
    const data = await getClickrData();
    const asked = m[1] ? parseInt(m[1].replace(/,/g, ""), 10) : 2000;
    const have = data.clickrScore || 0;
    const gain = Math.max(0, Math.min(CLICKR_MAX_CREDITS - have, Math.max(1, Number.isFinite(asked) ? asked : 2000)));
    data.clickrScore = have + gain;
    data.clickrScoreTotal = Math.min(CLICKR_MAX_CREDITS, (data.clickrScoreTotal || 0) + gain);
    await saveClickrData(data);
    api.v1.ui.toast(`+${gain.toLocaleString()} Credits.`, { type: "success" });
    return true;
}

