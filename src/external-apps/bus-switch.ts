// ── External apps: bus switch ───────────────────────────────────────────────
// 9.1.12 (API 1.18, hooks 1.9): in-memory packet switch on top of messaging.send.
// Scripts declare subscribe patterns (1-to-many events) and provides entries
// (1-to-1 priority-routed services). Scripts that register without routes are
// marked legacy and still receive all switched events.

type BusServiceRoute = {
    topic: string;
    priority: number;
    providerId: string;
    memberScriptId?: string;
    memberAppId?: string;
};

type BusScriptRoutes = {
    scriptId: string;
    subscribe: string[];
    provides: BusServiceRoute[];
    legacy: boolean;
    isPack?: boolean;
    updatedAt: number;
};

const _busRoutes = new Map<string, BusScriptRoutes>();

function busTopicMatches(pattern: string, topic: string): boolean {
    if (!pattern || !topic) return false;
    if (pattern === "*" || pattern === topic) return true;
    if (pattern.charAt(pattern.length - 1) === "*") {
        return topic.indexOf(pattern.slice(0, -1)) === 0;
    }
    return false;
}

function ensureBusKnownScript(scriptId: string): void {
    const id = String(scriptId || "").trim();
    if (!id || _busRoutes.has(id)) return;
    _busRoutes.set(id, {
        scriptId: id,
        subscribe: [],
        provides: [],
        legacy: true,
        updatedAt: Date.now()
    });
}

function _sanitizeBusSubscribe(raw: any): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = 0; i < raw.length && out.length < 64; i++) {
        const s = String(raw[i] || "").trim();
        if (!s || seen.has(s)) continue;
        seen.add(s);
        out.push(s);
    }
    return out;
}

function _sanitizeBusProvides(raw: any, fallbackProviderId: string): BusServiceRoute[] {
    if (!Array.isArray(raw)) return [];
    const out: BusServiceRoute[] = [];
    const byTopic = new Map<string, BusServiceRoute>();
    for (let i = 0; i < raw.length && byTopic.size < 32; i++) {
        const entry = raw[i];
        const topic = typeof entry === "string"
            ? entry.trim()
            : String((entry && entry.topic) || "").trim();
        if (!topic) continue;
        const pRaw = entry && typeof entry === "object" ? Number(entry.priority) : NaN;
        const priority = isFinite(pRaw) ? pRaw : 60;
        const providerId = String((entry && typeof entry === "object" && entry.providerId) || fallbackProviderId).trim() || fallbackProviderId;
        const memberScriptId = String((entry && typeof entry === "object" && entry.memberScriptId) || "").trim();
        const memberAppId = String((entry && typeof entry === "object" && entry.memberAppId) || "").trim();
        const route: BusServiceRoute = {
            topic,
            priority,
            providerId,
            ...(memberScriptId ? { memberScriptId } : {}),
            ...(memberAppId ? { memberAppId } : {})
        };
        const routeKey = `${topic}\0${memberScriptId}`;
        byTopic.set(routeKey, route);
    }
    for (const r of byTopic.values()) out.push(r);
    return out;
}

async function registerBusRoutes(fromScriptId: string, data: any, sendAck = true): Promise<void> {
    const scriptId = String(fromScriptId || "").trim();
    if (!scriptId) return;
    const prev = _busRoutes.get(scriptId);
    const replace = !(data && data.replace === false);
    const nextSub = _sanitizeBusSubscribe(data && data.subscribe);
    const nextProv = _sanitizeBusProvides(data && data.provides, scriptId);
    let subscribe: string[];
    let provides: BusServiceRoute[];
    if (!replace && prev && !prev.legacy) {
        const subSet = new Set<string>(prev.subscribe);
        for (const p of nextSub) if (subSet.size < 64) subSet.add(p);
        subscribe = Array.from(subSet);
        const provMap = new Map<string, BusServiceRoute>();
        for (const s of prev.provides) provMap.set(s.topic, s);
        for (const s of nextProv) if (provMap.size < 32 || provMap.has(s.topic)) provMap.set(s.topic, s);
        provides = Array.from(provMap.values());
    } else {
        subscribe = nextSub;
        provides = nextProv;
    }
    const rec: BusScriptRoutes = {
        scriptId,
        subscribe,
        provides,
        legacy: false,
        ...(data && data.isPack === true ? { isPack: true } : {}),
        updatedAt: Date.now()
    };
    _busRoutes.set(scriptId, rec);
    if (sendAck) {
        await sendToExternalScript(scriptId, {
            type: "naiphone:bus:routesAck",
            ok: true,
            coreScriptId: getNaiphoneHostScriptId(),
            busVersion: 1,
            subscribeCount: rec.subscribe.length,
            serviceCount: rec.provides.length
        });
    }
}

function unregisterBusScript(scriptId: string): void {
    const id = String(scriptId || "").trim();
    if (id) _busRoutes.delete(id);
}

async function _sendBusEnvelopeDirect(targetScriptId: string, envelope: Record<string, any>, trafficApp?: string): Promise<void> {
    const msgApi = (api.v1 as any).messaging;
    if (!msgApi) return;
    const msg = { ...envelope, targetScriptId };
    try {
        if (typeof msgApi.send === "function") {
            await msgApi.send(targetScriptId, msg);
            trackTraffic("out", trafficApp || targetScriptId, envelope.type);
            return;
        }
    } catch (e) {
        api.v1.error(`[BusSwitch] messaging.send failed (${String(envelope.type || "unknown")} -> ${targetScriptId}): ${formatExtHostError(e)}`);
    }
    await sendToExternalScript(targetScriptId, msg);
}

async function dispatchBusEvent(
    topic: string,
    envelope: Record<string, any>,
    originScriptId = "",
    excludeSelf = true,
    packOriginScriptId = ""
): Promise<void> {
    const msgApi = (api.v1 as any).messaging;
    if (!msgApi) return;
    const hostId = getNaiphoneHostScriptId();
    const routedEnvelope = envelope.routedByHost ? envelope : { ...envelope, routedByHost: hostId };
    if (_busRoutes.size === 0) {
        if (typeof msgApi.broadcast === "function") {
            try { await msgApi.broadcast(routedEnvelope); trackTraffic("out", TRAFFIC_ALL_APPS, topic); }
            catch (e) {
                api.v1.error(`[BusSwitch] fallback broadcast failed (${topic}): ${formatExtHostError(e)}`);
            }
        }
        return;
    }
    const targets: string[] = [];
    for (const rec of _busRoutes.values()) {
        if (excludeSelf && originScriptId && rec.scriptId === originScriptId && !(rec.isPack && packOriginScriptId)) continue;
        if (rec.legacy || rec.subscribe.some(p => busTopicMatches(p, topic))) {
            targets.push(rec.scriptId);
        }
    }
    for (let i = 0; i < targets.length; i++) {
        await _sendBusEnvelopeDirect(targets[i], routedEnvelope);
    }
}

async function routeBusPacket(fromScriptId: string, data: any): Promise<void> {
    const sender = String(fromScriptId || "").trim();
    const payload = (data && data.payload && typeof data.payload === "object") ? data.payload : null;
    const topic = String((data && data.topic) || (payload && payload.type) || "").trim();
    if (!sender || !topic || !payload) return;
    const mode = String((data && data.mode) || "event").trim().toLowerCase();
    const requestId = String((data && data.requestId) || payload.requestId || "").trim();
    const packOriginScriptId = String((data && data.packOriginScriptId) || "").trim();
    const packOriginAppId = String((data && data.packOriginAppId) || "").trim();
    const hostId = getNaiphoneHostScriptId();
    const forwarded: Record<string, any> = {
        ...payload,
        type: String(payload.type || topic),
        protocol: String(payload.protocol || NAIPHONE_EXT_PROTOCOL),
        apiVersion: NAIPHONE_EXT_API_VERSION,
        extHooksVersion: EXT_HOOKS_VERSION,
        senderScriptId: packOriginScriptId || sender,
        routedByHost: hostId,
        ...(packOriginScriptId ? { packOriginScriptId } : {}),
        ...(packOriginAppId ? { packOriginAppId } : {})
    };
    if (mode === "direct") {
        const targetScript = String((data && data.targetScriptId) || sender).trim();
        const targetMemberScriptId = String((data && data.targetMemberScriptId) || "").trim();
        const targetMemberAppId = String((data && data.targetMemberAppId) || "").trim();
        if (targetMemberScriptId) forwarded.targetMemberScriptId = targetMemberScriptId;
        if (targetMemberAppId) forwarded.targetMemberAppId = targetMemberAppId;
        await _sendBusEnvelopeDirect(targetScript, forwarded, targetMemberAppId || targetScript);
        return;
    }
    if (mode === "pack_siblings") {
        const targetScript = String((data && data.targetScriptId) || sender).trim();
        await _sendBusEnvelopeDirect(targetScript, forwarded, targetScript);
        return;
    }
    if (mode === "service") {
        const wantProvider = String((data && data.targetProviderId) || "").trim();
        let candidates: { rec: BusScriptRoutes; svc: BusServiceRoute }[] = [];
        for (const rec of _busRoutes.values()) {
            for (const svc of rec.provides) {
                if (rec.scriptId === sender && (!rec.isPack || !packOriginScriptId || svc.memberScriptId === packOriginScriptId)) continue;
                if (busTopicMatches(svc.topic, topic)) candidates.push({ rec, svc });
            }
        }
        if (wantProvider) {
            candidates = candidates.filter(c =>
                c.svc.providerId === wantProvider ||
                c.rec.scriptId === wantProvider ||
                c.svc.memberScriptId === wantProvider ||
                c.svc.memberAppId === wantProvider
            );
        }
        candidates.sort((a, b) => (b.svc.priority - a.svc.priority) || (b.rec.updatedAt - a.rec.updatedAt));
        if (!candidates.length) {
            if (requestId) {
                await sendToExternalScript(sender, {
                    type: "naiphone:bus:noRoute",
                    requestId,
                    topic,
                    ok: false,
                    error: "no_route"
                });
            }
            return;
        }
        const best = candidates[0];
        if (best.svc.memberScriptId) forwarded.targetMemberScriptId = best.svc.memberScriptId;
        if (best.svc.memberAppId) forwarded.targetMemberAppId = best.svc.memberAppId;
        await _sendBusEnvelopeDirect(best.rec.scriptId, forwarded, best.svc.memberAppId || best.rec.scriptId);
        return;
    }
    await dispatchBusEvent(topic, forwarded, sender, data.excludeSelf !== false, packOriginScriptId);
}

function getBusRoutesDebugLines(): string[] {
    if (_busRoutes.size === 0) return ["- Bus switch: no scripts registered"];
    let switched = 0;
    let legacy = 0;
    const details: string[] = [];
    for (const rec of _busRoutes.values()) {
        if (rec.legacy) {
            legacy++;
            details.push(`  - ${rec.scriptId}: legacy (*)`);
        } else {
            switched++;
            const tag = rec.isPack ? " [pack]" : "";
            const sub = rec.subscribe.length ? rec.subscribe.join(", ") : "none";
            const prov = rec.provides.length ? rec.provides.map(p => `${p.topic}@${p.priority}${p.memberAppId ? `(${p.memberAppId})` : ""}`).join(", ") : "none";
            details.push(`  - ${rec.scriptId}${tag}: sub=[${sub}] prov=[${prov}]`);
        }
    }
    return [`- Bus switch: ${switched} switched, ${legacy} legacy`, ...details];
}
