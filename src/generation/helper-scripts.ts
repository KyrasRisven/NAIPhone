// ── Generation: helper scripts ──────────────────────────────────────────────
// NovelAI gives every script 2048 output tokens per 4 minutes — PER SCRIPT.
// Each copy of the companion "NAIPhone Generation Helper" script therefore
// carries its own, separate 2048-token budget.
//
// Every model call in this file goes through routedGenerate() /
// routedGenerateWithStory(). They try THIS script's budget first. Only when that
// fails with an output-limit error is the request handed to a helper (lowest
// helper number first), and the answer is returned to the caller exactly as if
// the call had been made locally. With no helper installed they are a plain
// pass-through, so nothing changes for people who don't use helpers.
//
// Wire protocol (shared with the helper script):
//   main   → helper : PHONE_HELPER_PING                       (broadcast, on boot)
//   helper → main   : PHONE_HELPER_REGISTER {helperNumber, supportsStory, ...}
//   main   → helper : PHONE_GEN_REQUEST  {requestId, kind, messages, params, options, behaviour}
//   helper → main   : PHONE_GEN_RESPONSE {requestId, success, response | error, exhausted, busy}
const PHONE_MSG_REQUEST  = 'PHONE_GEN_REQUEST';
const PHONE_MSG_RESPONSE = 'PHONE_GEN_RESPONSE';
const PHONE_MSG_REGISTER = 'PHONE_HELPER_REGISTER';
const PHONE_MSG_PING     = 'PHONE_HELPER_PING';
const PHONE_MSG_STATE    = 'PHONE_HELPER_STATE'; // optional, from helper v2.1+: needs a tap / refill time

/** After a local output-limit error, skip the local attempt for this long and go straight to helpers. */
const PHONE_LOCAL_EXHAUSTED_COOLDOWN_MS = 20000;
/** A helper that reported "exhausted" (or went silent) is not tried again for this long unless it re-registers sooner. */
const PHONE_HELPER_RETRY_AFTER_MS = 45000;
/** How long to wait for one helper to answer a request. */
const PHONE_HELPER_REQUEST_TIMEOUT_MS = 150000;
/** If every usable helper is busy, keep polling for a free one for this long. */
const PHONE_HELPER_QUEUE_WAIT_MS = 60000;

type PhoneGenKind = 'generate' | 'story';

type PhoneHelper = {
    scriptId: string;
    number: number;
    label: string;
    version: string;
    supportsStory: boolean;
    exhaustedUntil: number;
    busy: boolean;
    served: number;
    lastError: string;
    lastSeen: number;
    /** Helper v2.1+: its 4 minutes are up but NovelAI is waiting for you to touch the helper's own panel. */
    needsTap?: boolean;
    /** Helper v2.1+: roughly how long until NovelAI hands its tokens back. */
    refillMs?: number | null;
};

const _phoneHelpers = new Map<string, PhoneHelper>();
const _phoneHelperPending = new Map<string, { scriptId: string; resolve: (data: any) => void }>();
const _phoneHelperServedTexts: { text: string; ts: number }[] = [];
let _phoneHelperListenerReady = false;
let _phoneLocalExhaustedUntil = 0;

async function isPhoneHelpersEnabled(): Promise<boolean> {
    try { return (await getConfigValue("use_gen_helpers")) !== false; } catch { return true; }
}

function _phoneMessagingAvailable(): boolean {
    const m = (api.v1 as any)?.messaging;
    return !!m && typeof m.send === 'function' && typeof m.broadcast === 'function' && typeof m.onMessage === 'function';
}

async function pingPhoneHelpers(): Promise<void> {
    if (!_phoneMessagingAvailable()) return;
    try {
        await (api.v1 as any).messaging.broadcast({ type: PHONE_MSG_PING, protocol: 2, timestamp: Date.now() });
    } catch (e) {
        api.v1.log("[Helpers] ping failed: " + String((e as any)?.message || e));
    }
}

function _handlePhoneHelperMessage(message: any): void {
    try {
        const data = message?.data;
        const from = String(message?.fromScriptId || data?.scriptId || "");
        if (!data || typeof data.type !== "string" || !from) return;

        if (data.type === PHONE_MSG_REGISTER) {
            const prev = _phoneHelpers.get(from);
            const num = Number(data.helperNumber);
            const fresh = {
                scriptId: from,
                number: Number.isFinite(num) ? num : 999,
                label: String(data.helperLabel || `Helper ${from.slice(0, 6)}`),
                version: String(data.version || "1.0.0"),
                supportsStory: data.supportsStory === true,
                // A (re-)registration means the helper is ready, including right after it recovered its budget.
                exhaustedUntil: 0,
                needsTap: false,
                refillMs: null,
                lastError: "",
                lastSeen: Date.now()
            };
            if (prev) {
                // Update the existing record in place: a request may be in flight holding a reference to it,
                // and swapping in a copy would leave that copy marked busy for good.
                const newVersion = prev.version !== fresh.version;
                Object.assign(prev, fresh);
                if (newVersion) onInstalledVersionsChanged();
            } else {
                _phoneHelpers.set(from, { ...fresh, busy: false, served: 0 });
                onInstalledVersionsChanged();
            }
            return;
        }

        if (data.type === PHONE_MSG_STATE) {
            const h = _phoneHelpers.get(from);
            if (h) {
                h.needsTap = data.exhausted === true && data.needsTap === true;
                h.refillMs = data.exhausted === true && typeof data.refillMs === "number" ? data.refillMs : null;
                h.lastSeen = Date.now();
            }
            return;
        }

        if (data.type === PHONE_MSG_RESPONSE) {
            const id = String(data.requestId || "");
            const pending = _phoneHelperPending.get(id);
            // Only accept an answer from the script the request was actually sent to.
            if (!pending || pending.scriptId !== from) return;
            _phoneHelperPending.delete(id);
            pending.resolve(data);
        }
    } catch {}
}

/** Starts listening for helpers and asks any that are already running to announce themselves. */
function initPhoneHelpers(): void {
    if (_phoneHelperListenerReady || !_phoneMessagingAvailable()) return;
    try {
        (api.v1 as any).messaging.onMessage((message: any) => { _handlePhoneHelperMessage(message); });
        _phoneHelperListenerReady = true;
    } catch (e) {
        api.v1.error("[Helpers] could not start messaging listener", e);
        return;
    }
    void pingPhoneHelpers();
    // Helpers that finish loading after this script announce themselves, but ask once more after boot settles.
    api.v1.timers.setTimeout(() => { void pingPhoneHelpers(); }, 4000);
}

function _phoneHelperCandidates(kind: PhoneGenKind): PhoneHelper[] {
    const now = Date.now();
    return Array.from(_phoneHelpers.values())
        .filter(h => (kind === 'generate' || h.supportsStory) && h.exhaustedUntil <= now)
        .sort((a, b) => a.number - b.number);
}

/** Remember text a helper produced, so the local token counter does not charge it to THIS script's budget. */
function _notePhoneHelperServed(response: any): void {
    const text = String(response?.choices?.[0]?.text || "").trim();
    if (!text) return;
    const now = Date.now();
    while (_phoneHelperServedTexts.length && now - _phoneHelperServedTexts[0].ts > 60000) _phoneHelperServedTexts.shift();
    _phoneHelperServedTexts.push({ text, ts: now });
    if (_phoneHelperServedTexts.length > 30) _phoneHelperServedTexts.shift();
}

/** True (and consumes the entry) when `cleaned` is, or is part of, a reply that a helper generated. */
function _consumePhoneHelperServedText(cleaned: string): boolean {
    if (!_phoneHelperServedTexts.length || !cleaned) return false;
    const now = Date.now();
    while (_phoneHelperServedTexts.length && now - _phoneHelperServedTexts[0].ts > 60000) _phoneHelperServedTexts.shift();
    const idx = _phoneHelperServedTexts.findIndex(e => e.text === cleaned || (cleaned.length >= 12 && e.text.includes(cleaned)));
    if (idx < 0) return false;
    _phoneHelperServedTexts.splice(idx, 1);
    return true;
}

async function _phoneLooksLikeQuotaError(e: any, params: any): Promise<boolean> {
    const msg = String(e?.message ?? e ?? "");
    if (/quota|rate[\s_-]?limit|token[\s_-]?limit|output[\s_-]?token|limit (reached|exceeded)|exceed|throttl|too many|capacity/i.test(msg)) return true;
    // The exact wording of the host's error isn't documented — fall back to our own bookkeeping.
    try {
        const snap = await getOutputTokenBudgetSnapshot();
        const wanted = Math.min(Number(params?.max_tokens) || 64, 64);
        if (snap.remaining < wanted) return true;
    } catch {}
    return false;
}

async function _phoneSendToHelper(h: PhoneHelper, payload: any, timeoutMs: number): Promise<any> {
    const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    let timerId: any = null;
    const reply = new Promise<any>((resolve) => {
        _phoneHelperPending.set(requestId, { scriptId: h.scriptId, resolve });
        timerId = api.v1.timers.setTimeout(() => {
            if (_phoneHelperPending.delete(requestId)) {
                resolve({ success: false, timedOut: true, error: "Helper did not answer in time" });
            }
        }, timeoutMs);
    });
    try {
        await (api.v1 as any).messaging.send(h.scriptId, { ...payload, type: PHONE_MSG_REQUEST, requestId });
    } catch (e) {
        _phoneHelperPending.delete(requestId);
        try { api.v1.timers.clearTimeout(timerId); } catch {}
        return { success: false, unreachable: true, error: String((e as any)?.message || e || "Helper unreachable") };
    }
    const res = await reply;
    try { api.v1.timers.clearTimeout(timerId); } catch {}
    return res;
}

type PhoneDelegation = { ok: true; response: any } | { ok: false; error?: Error };

async function _phoneDelegate(kind: PhoneGenKind, args: any[]): Promise<PhoneDelegation> {
    const behaviour = kind === 'story' ? args[4] : args[3];
    let payload: any;
    try {
        // Messages must be plain serialisable data (no functions / circular refs).
        payload = JSON.parse(JSON.stringify({
            protocol: 2,
            kind,
            messages: args[0] || [],
            params: args[1] || {},
            options: kind === 'story' ? (args[2] || {}) : {},
            behaviour: typeof behaviour === "string" ? behaviour : undefined
        }));
    } catch (e) {
        return { ok: false };
    }

    const giveUpAt = Date.now() + PHONE_HELPER_QUEUE_WAIT_MS;
    let lastGenuineError: Error | undefined;
    while (true) {
        const candidates = _phoneHelperCandidates(kind);
        if (candidates.length === 0) return { ok: false, error: lastGenuineError };
        let sawBusy = false;
        for (const h of candidates) {
            if (h.busy) { sawBusy = true; continue; }
            h.busy = true;
            let res: any;
            try {
                res = await _phoneSendToHelper(h, payload, PHONE_HELPER_REQUEST_TIMEOUT_MS);
            } finally {
                h.busy = false;
            }
            if (res && res.success) {
                h.served++;
                h.lastError = "";
                _notePhoneHelperServed(res.response);
                api.v1.log(`[Helpers] ${h.label} served a ${kind} request.`);
                return { ok: true, response: res.response };
            }
            const err = String(res?.error || "Unknown helper error");
            h.lastError = err;
            if (res?.exhausted) { h.exhaustedUntil = Date.now() + PHONE_HELPER_RETRY_AFTER_MS; continue; }
            if (res?.busy || /busy/i.test(err)) { sawBusy = true; continue; }
            if (res?.timedOut || res?.unreachable) { h.exhaustedUntil = Date.now() + PHONE_HELPER_RETRY_AFTER_MS; continue; }
            // A genuine generation error. Try the next helper anyway (the wording of a limit error isn't
            // guaranteed to be recognised) but remember it so the caller sees the real reason if all fail.
            lastGenuineError = new Error(err);
        }
        if (!sawBusy || Date.now() >= giveUpAt) return { ok: false, error: lastGenuineError };
        await api.v1.timers.sleep(1000);
    }
}

async function _phoneRouteGeneration(kind: PhoneGenKind, args: any[]): Promise<any> {
    // Plain generations go through budgetGenerate, which waits for NovelAI's input-token allowance
    // (and retries once) instead of failing; story generations call the host directly.
    const exec = (): Promise<any> => kind === 'story'
        ? (api.v1 as any).generateWithStory(...args)
        : (budgetGenerate as any)(...args);

    if (!(await isPhoneHelpersEnabled())) return exec();

    const skipLocal = Date.now() < _phoneLocalExhaustedUntil && _phoneHelperCandidates(kind).length > 0;
    let localError: any = null;

    if (!skipLocal) {
        try {
            const out = await exec();
            _phoneLocalExhaustedUntil = 0;
            return out;
        } catch (e) {
            if (!(await _phoneLooksLikeQuotaError(e, args[1]))) throw e;
            _phoneLocalExhaustedUntil = Date.now() + PHONE_LOCAL_EXHAUSTED_COOLDOWN_MS;
            localError = e;
            // No helper known yet? One may have loaded after us — ask again for next time.
            if (_phoneHelpers.size === 0) void pingPhoneHelpers();
        }
    }

    if (_phoneHelperCandidates(kind).length > 0) {
        const out = await _phoneDelegate(kind, args);
        if (out.ok) {
            // A helper can't stream into our callback; give it the finished result in one go.
            const cb = kind === 'story' ? args[3] : args[2];
            if (typeof cb === "function") {
                try { await cb(out.response?.choices ?? [], true); } catch {}
            }
            return out.response;
        }
        // Cast: without strict null checks TypeScript does not narrow the union on `ok`.
        if (!skipLocal && (out as any).error) throw (out as any).error;
    }

    // Everything on helpers is out of budget (or we were skipping local): let local have one more go,
    // which also notices when our own budget has recovered.
    if (skipLocal) {
        const out = await exec();
        _phoneLocalExhaustedUntil = 0;
        return out;
    }
    throw localError;
}

// 9.1.12: for the traffic monitor. The time includes the wait for the input allowance or a free helper.
function _phoneTrackedGeneration(kind: PhoneGenKind, args: any[]): Promise<any> {
    const tracked = trackTraffic("gen", "", `${args[1]?.model || "default model"}${kind === 'story' ? " (with story)" : ""}`, true);
    const out = _phoneRouteGeneration(kind, args);
    if (tracked) out.then(() => endTraffic(tracked, true), () => endTraffic(tracked, false));
    return out;
}

/** Drop-in for routedGenerate(messages, params, callback?, behaviour?, signal?) */
// 9.1.4: generation helpers. Plain and story generation try this script's budget first and fall back to installed NAIPhone Generation Helper scripts on an output-quota error; the original error is rethrown if no helper can serve.
function routedGenerate(...args: any[]): Promise<any> {
    return _phoneTrackedGeneration('generate', args);
}

/** Drop-in for routedGenerateWithStory(messages, params, options?, callback?, behaviour?, signal?) */
function routedGenerateWithStory(...args: any[]): Promise<any> {
    return _phoneTrackedGeneration('story', args);
}

// 9.1.11: a short answer. A model that thinks first spends a small max_tokens on the thinking
// and never answers, so an empty answer is asked again with room for it. The next short
// question to that model then starts with the room.
const THINKING_ROOM_TOKENS = 500;
const _modelsThatThink = new Set<string>();
async function generateShortAnswer(messages: Message[], genParams: any, maxTokens: number, usageLabel: string, behaviour?: string): Promise<string> {
    const model = String(genParams?.model || "");
    const ask = async (max: number): Promise<string> => {
        const response = await routedGenerate(messages, { ...genParams, max_tokens: max }, undefined, behaviour);
        const raw = String(response?.choices?.[0]?.text || "");
        await appendOutputTokenUsage(raw, genParams.model, usageLabel);
        return stripThinkBlocks(raw).trim();
    };
    if (_modelsThatThink.has(model)) return ask(maxTokens + THINKING_ROOM_TOKENS);
    const first = await ask(maxTokens);
    if (first) return first;
    const second = await ask(maxTokens + THINKING_ROOM_TOKENS);
    if (second) _modelsThatThink.add(model);
    return second;
}

/** Status lines for the Output Token modal. */
async function buildPhoneHelperStatusParts(): Promise<UIPart[]> {
    const small = { fontSize: "0.8em", margin: "0", lineHeight: "1.35" } as any;
    if (!(await isPhoneHelpersEnabled())) {
        return [api.v1.ui.part.text({ text: "Generation helpers are turned off in this script's settings.", style: { ...small, opacity: "0.7", marginBottom: "8px" } })];
    }
    const hs = Array.from(_phoneHelpers.values()).sort((a, b) => a.number - b.number);
    if (hs.length === 0) {
        return [api.v1.ui.part.text({
            text: "No generation helpers found. Install NAIPhone Generation Helper (v2.1.1+) as a separate script — every copy adds its own 2048 tokens per 4 minutes. NovelAI only refills a script you have touched, so tap the helper's panel when it runs dry.",
            style: { ...small, opacity: "0.7", marginBottom: "8px" }
        })];
    }
    const now = Date.now();
    const rows = hs.map(h => {
        const recovering = h.exhaustedUntil > now || h.needsTap === true;
        const dot = recovering ? "🟠" : (h.busy ? "🟡" : "🟢");
        const state = h.needsTap ? "out of tokens: tap its panel (the Helper script in NovelAI's script list) to refill"
            : recovering ? (typeof h.refillMs === "number" && h.refillMs > 0 ? `out of tokens, back in ~${Math.max(1, Math.round(h.refillMs / 1000))} s once you have touched its panel` : "recovering")
            : (h.busy ? "busy" : "ready");
        const note = h.supportsStory ? "" : " · outdated, update it";
        return api.v1.ui.part.text({
            text: `${dot} #${h.number} ${state} · ${h.served} served${note}`,
            style: { ...small, margin: "0" }
        });
    });
    return [
        api.v1.ui.part.text({ text: "Generation helpers (used automatically when this script runs out):", style: { ...small, opacity: "0.7", marginTop: "2px" } }),
        api.v1.ui.part.column({ style: { gap: "2px", marginBottom: "8px" }, content: rows })
    ];
}

