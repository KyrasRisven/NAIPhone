// ── Tokens: counter & output budget ─────────────────────────────────────────

function _sanitizeTokenCounterEntry(entry: any): TokenCounterEntry | null {
    if (!entry || typeof entry !== "object") return null;
    const tokens = Number(entry.tokens);
    const createdAt = Number(entry.createdAt);
    if (!isFinite(tokens) || !isFinite(createdAt)) return null;
    if (tokens <= 0) return null;
    const source = typeof entry.source === "string" ? entry.source : undefined;
    return { tokens: Math.max(0, Math.floor(tokens)), createdAt: Math.floor(createdAt), ...(source ? { source } : {}) };
}

async function getTokenCounter(): Promise<TokenCounterStorage> {
    const cache = await getAppCache();
    const input = Array.isArray(cache.tokensInputUsage)
        ? cache.tokensInputUsage.map(_sanitizeTokenCounterEntry).filter(Boolean) as TokenCounterEntry[]
        : [];
    const output = Array.isArray(cache.tokensOutputUsage)
        ? cache.tokensOutputUsage.map(_sanitizeTokenCounterEntry).filter(Boolean) as TokenCounterEntry[]
        : [];
    return { input, output };
}

async function saveTokenCounter(counter: TokenCounterStorage): Promise<void> {
    const cache = await getAppCache();
    cache.tokensInputUsage = Array.isArray(counter.input) ? counter.input : [];
    cache.tokensOutputUsage = Array.isArray(counter.output) ? counter.output : [];
    await saveAppCache(cache);
}

function _pruneTokenCounterList(list: TokenCounterEntry[], nowMs: number): TokenCounterEntry[] {
    const minTs = nowMs - 240000;
    return list.filter(e => e.createdAt >= minTs);
}

async function pruneTokenCounter(): Promise<TokenCounterStorage> {
    const nowMs = Date.now();
    const counter = await getTokenCounter();
    const next: TokenCounterStorage = {
        input: _pruneTokenCounterList(counter.input || [], nowMs),
        output: _pruneTokenCounterList(counter.output || [], nowMs)
    };
    const changed = next.input.length !== (counter.input || []).length || next.output.length !== (counter.output || []).length;
    if (changed) await saveTokenCounter(next);
    return next;
}

async function appendOutputTokenUsage(rawText: string, model: string, source: string = "Other"): Promise<void> {
    const cleaned = (rawText || "").trim();
    if (!cleaned) return;
    if (_consumePhoneHelperServedText(cleaned))
        return;
    let modelName = model;
    if (!modelName) {
        try { modelName = ((await api.v1.generationParameters.get()) as any)?.model || ""; } catch {}
    }
    const tokens = await countTokens(cleaned, mapModelDisplayNameToCode(modelName));
    if (!tokens || tokens <= 0) return;
    const counter = await pruneTokenCounter();
    counter.output.push({ tokens, createdAt: Date.now(), source });
    await saveTokenCounter(counter);
}


async function getOutputTokenBudgetSnapshot(): Promise<{ used: number; remaining: number; percent: number; output: TokenCounterEntry[] }> {
    const counter = await pruneTokenCounter();
    const used = (counter.output || []).reduce((sum, e) => sum + Math.max(0, Math.floor(e.tokens || 0)), 0);
    const remaining = Math.max(0, 2048 - used);
    const percent = Math.max(0, Math.min(100, Math.round((remaining / 2048) * 100)));
    return { used, remaining, percent, output: counter.output || [] };
}

let _tokenCounterTimerArmed = false;

function startTokenCounterMaintenanceLoop() {
    if (_tokenCounterTimerArmed) return;
    _tokenCounterTimerArmed = true;
    const _tick = async () => {
        try { await pruneTokenCounter(); } catch {}
        api.v1.timers.setTimeout(_tick, 10000);
    };
    api.v1.timers.setTimeout(_tick, 10000);
}

