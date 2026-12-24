// Bundles multiple external apps from apps/apps.json into single minified .naiscript packs
// defined in apps/packs.json so mobile users run 2-3 QuickJS workers instead of 10.
// Usage: node tools/pack-apps.mjs
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function parseHeader(src) {
    const end = src.indexOf("---*/");
    if (end < 0) throw new Error("Missing /*--- ---*/ header");
    const rawHeader = src.slice(5, end);
    const body = src.slice(end + 5);
    const getField = (k) => {
        const m = new RegExp(`^${k}:[ \\t]*(.*?)[ \\t]*\\r?$`, "m").exec(rawHeader);
        return m ? m[1].replace(/^["']|["']$/g, "") : "";
    };
    // Preserve raw YAML config entries (each item starts with "  - name:").
    const configItems = [];
    const cfgIdx = rawHeader.search(/^config:[ \t]*\r?$/m);
    if (cfgIdx !== -1) {
        const lines = rawHeader.slice(cfgIdx).split(/\r?\n/).slice(1);
        let cur = null;
        for (const line of lines) {
            if (!line.trim()) continue;
            if (!/^\s/.test(line)) break;
            if (/^  - name:\s*(\S+)/.test(line)) {
                if (cur) configItems.push(cur);
                const name = line.match(/^  - name:\s*(\S+)/)[1];
                cur = { name, lines: [line] };
            } else if (cur) {
                cur.lines.push(line);
            }
        }
        if (cur) configItems.push(cur);
    }
    return {
        id: getField("id"),
        name: getField("name"),
        version: getField("version"),
        updatedAt: Number(getField("updatedAt")) || 0,
        configItems,
        body
    };
}

function buildPackRuntimeSource() {
    return `
// ── Multi-App Pack Runtime ──────────────────────────────────────────────────
const __PACK_MEMBERS = [];
const __PACK_BY_APP = new Map();
const __PACK_BY_SCRIPT = new Map();
const __PACK_HOOKS = new Map();
const __PACK_REAL_HOOKS = new Set();
const __PACK_PENDING_RPC = new Map();
const __PACK_PENDING_BUS = new Map();
const __PACK_PENDING_READY = new Map();
const __PACK_MSG = api.v1.messaging;
let __PACK_HOST_ID = "";
let __PACK_WIRE_ID = "";

function __packRealScriptId() {
    try {
        const sid = api.v1.script && api.v1.script.id;
        if (typeof sid === "string" && sid.trim()) return sid.trim();
    } catch (e) {}
    return "";
}

function __packHostSend(targetId, payload) {
    if (!__PACK_MSG || typeof __PACK_MSG.send !== "function") return Promise.resolve();
    try {
        const r = __PACK_MSG.send(targetId, payload);
        return r && typeof r.then === "function" ? r.catch(function () {}) : Promise.resolve(r);
    } catch (e) {
        return Promise.resolve();
    }
}

function __packHostBroadcast(payload) {
    if (!__PACK_MSG || typeof __PACK_MSG.broadcast !== "function") return Promise.resolve();
    try {
        const r = __PACK_MSG.broadcast(payload);
        return r && typeof r.then === "function" ? r.catch(function () {}) : Promise.resolve(r);
    } catch (e) {
        return Promise.resolve();
    }
}

function __packTopicMatches(pattern, topic) {
    if (!pattern || !topic) return false;
    if (pattern === "*" || pattern === topic) return true;
    if (pattern.charAt(pattern.length - 1) === "*") {
        return topic.indexOf(pattern.slice(0, -1)) === 0;
    }
    return false;
}

function __packClone(val) {
    if (val === null || val === undefined || typeof val !== "object") return val;
    try { return JSON.parse(JSON.stringify(val)); } catch (e) { return val; }
}

function __packDeliverTo(member, fromScriptId, data, forceTargetSelf) {
    const cbs = member.msgHandlers;
    if (!cbs || !cbs.length) return;
    const cloned = __packClone(data);
    if (cloned && typeof cloned === "object" && cloned.targetScriptId) {
        const selfReal = __packRealScriptId();
        const tid = String(cloned.targetScriptId);
        if (forceTargetSelf || (selfReal && tid === selfReal) || (__PACK_WIRE_ID && tid === __PACK_WIRE_ID)) {
            cloned.targetScriptId = member.scriptId;
        }
    }
    for (let i = 0; i < cbs.length; i++) {
        try {
            const res = cbs[i]({ fromScriptId: fromScriptId, data: cloned, payload: cloned, senderScriptId: fromScriptId });
            if (res && typeof res.catch === "function") res.catch(function () {});
        } catch (e) {
            try { api.v1.error("[Pack:" + member.appId + "] onMessage failed: " + (e && e.message || e)); } catch (_e) {}
        }
    }
}

function __packRegisterRealHook(hookName) {
    if (__PACK_REAL_HOOKS.has(hookName)) return;
    if (!api.v1.hooks || typeof api.v1.hooks.register !== "function") return;
    __PACK_REAL_HOOKS.add(hookName);
    api.v1.hooks.register(hookName, function () {
        const args = Array.prototype.slice.call(arguments);
        const list = __PACK_HOOKS.get(hookName) || [];
        const promises = [];
        let last;
        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            try {
                const res = item.fn.apply(null, args);
                if (res && typeof res.then === "function") {
                    promises.push(res.catch(function (e) {
                        try { api.v1.error("[Pack:" + item.appId + "] async hook " + hookName + " failed: " + (e && e.message || e)); } catch (_e) {}
                    }));
                } else {
                    last = res;
                }
            } catch (e) {
                try { api.v1.error("[Pack:" + item.appId + "] hook " + hookName + " failed: " + (e && e.message || e)); } catch (_e) {}
            }
        }
        if (promises.length) {
            return Promise.all(promises).then(function () { return last; });
        }
        return last;
    });
}

function __packMergeAndSendRoutes(targetId) {
    const subSet = new Set();
    const provMap = new Map();
    let hasSwitched = false;
    for (let i = 0; i < __PACK_MEMBERS.length; i++) {
        const m = __PACK_MEMBERS[i];
        if (!m.hasRoutes) continue;
        hasSwitched = true;
        for (let j = 0; j < m.subscribe.length; j++) {
            if (subSet.size < 64) subSet.add(m.subscribe[j]);
        }
        for (let k = 0; k < m.provides.length; k++) {
            const p = m.provides[k];
            const topic = typeof p === "string" ? p.trim() : String((p && p.topic) || "").trim();
            if (!topic) continue;
            const pr = p && typeof p === "object" && isFinite(Number(p.priority)) ? Number(p.priority) : 60;
            const pid = String((p && typeof p === "object" && p.providerId) || m.appId).trim() || m.appId;
            const rKey = topic + "\\0" + m.scriptId;
            const prev = provMap.get(rKey);
            if (!prev || pr > prev.priority) {
                provMap.set(rKey, { topic: topic, priority: pr, providerId: pid, memberScriptId: m.scriptId, memberAppId: m.appId });
            }
        }
    }
    if (!hasSwitched) return Promise.resolve();
    const payload = {
        protocol: "naiphone-ext/1.0",
        type: "naiphone:bus:routes",
        isPack: true,
        replace: true,
        subscribe: Array.from(subSet),
        provides: Array.from(provMap.values()).slice(0, 32),
        senderScriptId: __packRealScriptId()
    };
    const dest = targetId || __PACK_HOST_ID;
    if (dest && __PACK_MSG && typeof __PACK_MSG.send === "function") {
        return __packHostSend(dest, payload);
    }
    return __packHostBroadcast(payload);
}

function __packUpdateMemberRoutes(member, busData) {
    if (!busData || typeof busData !== "object") return;
    const replace = busData.replace !== false;
    const nextSub = Array.isArray(busData.subscribe) ? busData.subscribe.map(String).filter(Boolean) : [];
    const nextProv = Array.isArray(busData.provides) ? busData.provides : [];
    if (replace || !member.hasRoutes) {
        member.subscribe = nextSub;
        member.provides = nextProv.slice();
    } else {
        const s = new Set(member.subscribe);
        for (let i = 0; i < nextSub.length; i++) s.add(nextSub[i]);
        member.subscribe = Array.from(s);
        const pm = new Map();
        for (let i = 0; i < member.provides.length; i++) {
            const p = member.provides[i];
            const t = typeof p === "string" ? p : String((p && p.topic) || "");
            if (t) pm.set(t, p);
        }
        for (let i = 0; i < nextProv.length; i++) {
            const p = nextProv[i];
            const t = typeof p === "string" ? p : String((p && p.topic) || "");
            if (t) pm.set(t, p);
        }
        member.provides = Array.from(pm.values());
    }
    member.hasRoutes = true;
}

function __packFindLocalService(topic, wantProvider, excludeScriptId) {
    const cands = [];
    for (let i = 0; i < __PACK_MEMBERS.length; i++) {
        const m = __PACK_MEMBERS[i];
        if (excludeScriptId && m.scriptId === excludeScriptId) continue;
        for (let j = 0; j < m.provides.length; j++) {
            const p = m.provides[j];
            const pt = typeof p === "string" ? p.trim() : String((p && p.topic) || "").trim();
            if (!__packTopicMatches(pt, topic)) continue;
            const pr = p && typeof p === "object" && isFinite(Number(p.priority)) ? Number(p.priority) : 60;
            const pid = String((p && typeof p === "object" && p.providerId) || m.appId).trim() || m.appId;
            if (wantProvider && pid !== wantProvider && m.scriptId !== wantProvider) continue;
            cands.push({ member: m, priority: pr });
        }
    }
    cands.sort(function (a, b) { return b.priority - a.priority; });
    return cands.length ? cands[0].member : null;
}

function __packIsBusReplyType(t) {
    return t === "naiphone:bus:noRoute"
        || t === "naiphone:bus:routesAck"
        || /Result$/.test(t)
        || /Response$/.test(t)
        || /:result$/.test(t);
}

function __packWrapStorage(realBucket, appId) {
    if (!realBucket) return realBucket;
    const prefix = appId + "::";
    return {
        get: function (k) { return realBucket.get(prefix + String(k)); },
        set: function (k, v) { return realBucket.set(prefix + String(k), v); },
        remove: function (k) { return realBucket.remove(prefix + String(k)); },
        keys: function () {
            if (typeof realBucket.keys !== "function") return Promise.resolve([]);
            return Promise.resolve(realBucket.keys()).then(function (list) {
                const out = [];
                if (Array.isArray(list)) {
                    for (let i = 0; i < list.length; i++) {
                        const key = String(list[i] || "");
                        if (key.indexOf(prefix) === 0) out.push(key.slice(prefix.length));
                    }
                }
                return out;
            });
        }
    };
}

function __packOutgoingSend(member, targetId, rawData, isBroadcast) {
    const data = __packClone(rawData) || {};
    const t = String(data.type || "");
    const selfReal = __packRealScriptId();
    if (!isBroadcast && targetId) {
        const localTarget = __PACK_BY_SCRIPT.get(targetId);
        if (localTarget) {
            if (__PACK_HOST_ID) {
                const reqId = data.requestId ? String(data.requestId) : "";
                if (reqId && !__packIsBusReplyType(t)) __PACK_PENDING_BUS.set(reqId, member.appId);
                return __packHostSend(__PACK_HOST_ID, {
                    protocol: "naiphone-ext/1.0",
                    type: "naiphone:bus:packet",
                    mode: "direct",
                    topic: t || "direct",
                    requestId: reqId || undefined,
                    targetScriptId: selfReal || __PACK_WIRE_ID || targetId,
                    targetMemberScriptId: localTarget.scriptId,
                    targetMemberAppId: localTarget.appId,
                    packOriginScriptId: member.scriptId,
                    packOriginAppId: member.appId,
                    senderScriptId: selfReal || member.scriptId,
                    payload: Object.assign({}, data, { senderScriptId: member.scriptId })
                });
            }
            __packDeliverTo(localTarget, member.scriptId, Object.assign({}, data, { senderScriptId: member.scriptId }));
            return Promise.resolve();
        }
    }
    if (t === "rpc:request") {
        if (data.requestId) __PACK_PENDING_RPC.set(String(data.requestId), member.appId);
        if (!data.params || typeof data.params !== "object") data.params = {};
        if (!data.params.appId) data.params.appId = member.appId;
        data.appId = member.appId;
        data.packOriginAppId = member.appId;
        data.packOriginScriptId = member.scriptId;
        data.senderScriptId = selfReal || member.scriptId;
        return (!isBroadcast && targetId && __PACK_MSG && typeof __PACK_MSG.send === "function")
            ? __packHostSend(targetId, data)
            : __packHostBroadcast(data);
    }
    if (t === "app:register") {
        const m = data.manifest || data;
        if (m && m.handlesReplyRewrite) member.handlesReplyRewrite = true;
        if (m && m.handlesChannelChange) member.handlesChannelChange = true;
        if (data.bus) {
            __packUpdateMemberRoutes(member, data.bus);
            delete data.bus;
        }
        data.senderScriptId = selfReal || member.scriptId;
        const p = (!isBroadcast && targetId && __PACK_MSG && typeof __PACK_MSG.send === "function")
            ? __packHostSend(targetId, data)
            : __packHostBroadcast(data);
        return Promise.resolve(p).then(function () { return __packMergeAndSendRoutes(targetId); });
    }
    if (t === "naiphone:bus:routes") {
        __packUpdateMemberRoutes(member, data);
        return __packMergeAndSendRoutes(targetId);
    }
    if (t === "naiphone:provider:register") {
        data.scriptId = selfReal || member.scriptId;
        data.packOriginAppId = member.appId;
        data.packOriginScriptId = member.scriptId;
        data.senderScriptId = selfReal || member.scriptId;
        return (!isBroadcast && targetId && __PACK_MSG && typeof __PACK_MSG.send === "function")
            ? __packHostSend(targetId, data)
            : __packHostBroadcast(data);
    }
    if (t === "naiphone:thread:replyRewriteReady" || t === "naiphone:thread:channelChangedReady") {
        const reqId = String(data.requestId || "");
        const pend = reqId ? __PACK_PENDING_READY.get(reqId) : null;
        if (pend) {
            pend.waiting.delete(member.appId);
            if (pend.waiting.size === 0) pend.finish();
            return Promise.resolve();
        }
    }
    if (t === "naiphone:bus:packet") {
        const inner = (data.payload && typeof data.payload === "object") ? data.payload : {};
        const mode = String(data.mode || "event").toLowerCase();
        const reqId = String(data.requestId || inner.requestId || "");
        if (mode === "service" && reqId) {
            __PACK_PENDING_BUS.set(reqId, member.appId);
        }
        data.packOriginScriptId = member.scriptId;
        data.packOriginAppId = member.appId;
        data.senderScriptId = selfReal || member.scriptId;
        const hostDest = (!isBroadcast && targetId) ? targetId : __PACK_HOST_ID;
        if (hostDest && __PACK_MSG && typeof __PACK_MSG.send === "function") {
            return __packHostSend(hostDest, data);
        }
        return __packHostBroadcast(data);
    }
    if (isBroadcast) {
        data.packOriginScriptId = member.scriptId;
        data.packOriginAppId = member.appId;
        data.senderScriptId = selfReal || member.scriptId;
        const isRouterMsg = (data.protocol === "naiphone-ext/1.0" || t.indexOf("naiphone:") === 0 || t.indexOf("dressr:outfit:") === 0)
            && t.indexOf("app:") !== 0 && t.indexOf("rpc:") !== 0 && t !== "naiphone:bus:routes";
        if (__PACK_HOST_ID && __PACK_MEMBERS.length > 1 && isRouterMsg) {
            __packHostSend(__PACK_HOST_ID, {
                protocol: "naiphone-ext/1.0",
                type: "naiphone:bus:packet",
                mode: "pack_siblings",
                topic: t || "broadcast",
                targetScriptId: selfReal || __PACK_WIRE_ID || "",
                packOriginScriptId: member.scriptId,
                packOriginAppId: member.appId,
                senderScriptId: selfReal || member.scriptId,
                payload: Object.assign({}, data, { senderScriptId: member.scriptId })
            });
        }
        return __packHostBroadcast(data);
    }
    const reqId = data.requestId ? String(data.requestId) : "";
    if (reqId && !__packIsBusReplyType(t)) __PACK_PENDING_BUS.set(reqId, member.appId);
    data.packOriginScriptId = member.scriptId;
    data.packOriginAppId = member.appId;
    data.senderScriptId = selfReal || member.scriptId;
    return __packHostSend(targetId, data);
}

function __packHandleIncoming(arg0, arg1) {
    let fromId = "";
    let data = null;
    if (typeof arg0 === "string" && arg1 !== undefined) {
        fromId = arg0;
        data = arg1;
    } else if (arg0 && typeof arg0 === "object") {
        data = arg0.data !== undefined ? arg0.data : (arg0.payload !== undefined ? arg0.payload : arg0);
        fromId = String(arg0.fromScriptId || arg0.senderScriptId || arg0.senderId || (data && data.senderScriptId) || "");
    }
    if (!data || typeof data !== "object") return;
    const selfReal = __packRealScriptId();
    const isCoreRouted = !!(data.routedByHost || (fromId && __PACK_HOST_ID && fromId === __PACK_HOST_ID));
    if (!isCoreRouted && ((selfReal && fromId === selfReal) || (__PACK_WIRE_ID && fromId === __PACK_WIRE_ID))) return;
    const t = String(data.type || "");
    const isHostControl = t === "host:ready" || t === "naiphone:core:ready" || t === "app:registered"
        || t === "app:open" || t === "app:event" || t === "app:leave" || t === "app:open-settings"
        || t === "app:command" || t === "app:background-tick" || t === "rpc:response" || t === "rpc:progress"
        || t === "naiphone:bus:routesAck" || t === "naiphone:provider:ack";
    if (fromId && (t === "host:ready" || t === "naiphone:core:ready" || t === "app:registered" || t === "naiphone:provider:ack")) {
        __PACK_HOST_ID = fromId;
    }
    if (isHostControl && data.targetScriptId && !__PACK_BY_SCRIPT.has(String(data.targetScriptId))) {
        __PACK_WIRE_ID = String(data.targetScriptId);
    }
    if (t.indexOf("app:") === 0 && data.appId) {
        const m = __PACK_BY_APP.get(String(data.appId));
        if (m) __packDeliverTo(m, fromId, data, true);
        return;
    }
    if (t === "rpc:response" || t === "rpc:progress") {
        const reqId = String(data.requestId || "");
        const appId = __PACK_PENDING_RPC.get(reqId);
        if (t === "rpc:response") __PACK_PENDING_RPC.delete(reqId);
        const m = appId ? __PACK_BY_APP.get(appId) : null;
        if (m) __packDeliverTo(m, fromId, data, true);
        return;
    }
    if (t === "naiphone:bus:noRoute") {
        const reqId = String(data.requestId || "");
        const appId = __PACK_PENDING_BUS.get(reqId);
        __PACK_PENDING_BUS.delete(reqId);
        const m = appId ? __PACK_BY_APP.get(appId) : null;
        if (m) __packDeliverTo(m, fromId, data, true);
        return;
    }
    if (t === "naiphone:bus:routesAck") {
        for (let i = 0; i < __PACK_MEMBERS.length; i++) __packDeliverTo(__PACK_MEMBERS[i], fromId, data, true);
        return;
    }
    if (t === "host:ready" || t === "naiphone:core:ready" || t === "naiphone:provider:ack") {
        for (let i = 0; i < __PACK_MEMBERS.length; i++) __packDeliverTo(__PACK_MEMBERS[i], fromId, data, true);
        return;
    }
    if (t === "naiphone:thread:replyRewrite" && data.phase === "start") {
        const reqId = String(data.requestId || "");
        const handlers = __PACK_MEMBERS.filter(function (m) { return m.handlesReplyRewrite; });
        if (handlers.length && reqId) {
            const finish = function () {
                const entry = __PACK_PENDING_READY.get(reqId);
                if (!entry) return;
                __PACK_PENDING_READY.delete(reqId);
                try { api.v1.timers.clearTimeout(entry.timerId); } catch (e) {}
                const dest = fromId || __PACK_HOST_ID;
                const ack = { protocol: "naiphone-ext/1.0", type: "naiphone:thread:replyRewriteReady", requestId: reqId, senderScriptId: selfReal };
                if (dest) __packHostSend(dest, ack);
            };
            const timerId = api.v1.timers.setTimeout(finish, 800);
            __PACK_PENDING_READY.set(reqId, { waiting: new Set(handlers.map(function (h) { return h.appId; })), finish: finish, timerId: timerId });
            for (let i = 0; i < handlers.length; i++) __packDeliverTo(handlers[i], fromId, data, true);
            return;
        }
    }
    if (t === "naiphone:thread:channelChanged" && data.requestId) {
        const reqId = String(data.requestId || "");
        const handlers = __PACK_MEMBERS.filter(function (m) { return m.handlesChannelChange; });
        if (handlers.length && reqId) {
            const finish = function () {
                const entry = __PACK_PENDING_READY.get(reqId);
                if (!entry) return;
                __PACK_PENDING_READY.delete(reqId);
                try { api.v1.timers.clearTimeout(entry.timerId); } catch (e) {}
                const dest = fromId || __PACK_HOST_ID;
                const ack = { protocol: "naiphone-ext/1.0", type: "naiphone:thread:channelChangedReady", requestId: reqId, senderScriptId: selfReal };
                if (dest) __packHostSend(dest, ack);
            };
            const timerId = api.v1.timers.setTimeout(finish, 800);
            __PACK_PENDING_READY.set(reqId, { waiting: new Set(handlers.map(function (h) { return h.appId; })), finish: finish, timerId: timerId });
            for (let i = 0; i < handlers.length; i++) __packDeliverTo(handlers[i], fromId, data, true);
            return;
        }
    }
    if (data.targetMemberScriptId) {
        const tm = __PACK_BY_SCRIPT.get(String(data.targetMemberScriptId));
        if (tm) {
            const replyFrom = String(data.packOriginScriptId || data.senderScriptId || fromId || "");
            __packDeliverTo(tm, replyFrom, data, true);
            return;
        }
    }
    if (data.requestId && __PACK_PENDING_BUS.has(String(data.requestId)) && __packIsBusReplyType(t)) {
        const reqId = String(data.requestId);
        const appId = __PACK_PENDING_BUS.get(reqId);
        __PACK_PENDING_BUS.delete(reqId);
        const m = appId ? __PACK_BY_APP.get(appId) : null;
        if (m) {
            const replyFrom = String(data.packOriginScriptId || fromId || "");
            __packDeliverTo(m, replyFrom, data, true);
            return;
        }
    }
    if (t && !/^host:|^naiphone:(core|clock|narrative|thread|contacts|scene|stream|location:invalidated|outfit:invalidated)/.test(t)) {
        const svcMember = __packFindLocalService(t, String(data.targetProviderId || ""), String(data.packOriginScriptId || ""));
        if (svcMember) {
            const replyTo = String(data.packOriginScriptId || data.senderScriptId || fromId || "");
            __packDeliverTo(svcMember, replyTo, data, true);
            return;
        }
    }
    const originSid = String(data.packOriginScriptId || data.senderScriptId || "");
    const replyFromAll = String(data.packOriginScriptId || fromId || "");
    for (let i = 0; i < __PACK_MEMBERS.length; i++) {
        const m = __PACK_MEMBERS[i];
        if (originSid && m.scriptId === originSid) continue;
        if (!isHostControl && m.hasRoutes && !m.subscribe.some(function (pat) { return __packTopicMatches(pat, t); })) continue;
        __packDeliverTo(m, replyFromAll, data);
    }
}

if (__PACK_MSG && typeof __PACK_MSG.onMessage === "function") {
    __PACK_MSG.onMessage(__packHandleIncoming);
}

function __packCreateVirtualApi(member) {
    const base = api.v1;
    const v1 = Object.assign({}, base, {
        script: Object.assign({}, base.script, { id: member.scriptId }),
        storyStorage: __packWrapStorage(base.storyStorage, member.appId),
        historyStorage: __packWrapStorage(base.historyStorage, member.appId),
        storage: __packWrapStorage(base.storage, member.appId),
        tempStorage: __packWrapStorage(base.tempStorage, member.appId),
        config: base.config ? Object.assign({}, base.config, {
            get: function (key) {
                const mapped = (member.configMap && member.configMap[key]) || key;
                return base.config.get(mapped);
            }
        }) : {
            get: function () { return undefined; }
        },
        hooks: Object.assign({}, base.hooks, {
            register: function (name, fn) {
                const list = __PACK_HOOKS.get(name) || [];
                list.push({ appId: member.appId, fn: fn });
                __PACK_HOOKS.set(name, list);
                __packRegisterRealHook(name);
            }
        }),
        messaging: Object.assign({}, base.messaging, {
            onMessage: function (cb) {
                if (typeof cb === "function") member.msgHandlers.push(cb);
            },
            send: function (targetId, payload) {
                return __packOutgoingSend(member, String(targetId || ""), payload, false);
            },
            broadcast: function (payload) {
                return __packOutgoingSend(member, "", payload, true);
            }
        })
    });
    return Object.assign({}, api, { v1: v1 });
}

function __packMount(meta, factory) {
    const member = {
        appId: meta.appId,
        scriptId: meta.scriptId,
        configMap: meta.configMap || {},
        msgHandlers: [],
        hasRoutes: false,
        subscribe: [],
        provides: [],
        handlesReplyRewrite: false,
        handlesChannelChange: false
    };
    __PACK_MEMBERS.push(member);
    __PACK_BY_APP.set(member.appId, member);
    __PACK_BY_SCRIPT.set(member.scriptId, member);
    const vApi = __packCreateVirtualApi(member);
    try {
        factory(vApi);
    } catch (e) {
        try { api.v1.error("[Pack:" + member.appId + "] init failed: " + (e && e.stack || e && e.message || e)); } catch (_e) {}
    }
}
`;
}

function buildPacks() {
    const coreHeader = fs.readFileSync(path.join(ROOT, "src/core/header.ts"), "utf8");
    const coreVer = (/^version:[ \t]*(\S+)/m.exec(coreHeader) || [])[1] || "1.0.0";
    const coreUpdatedAt = Number((/^updatedAt:[ \t]*(\d+)/m.exec(coreHeader) || [])[1]) || 0;
    const appsCatalog = JSON.parse(fs.readFileSync(path.join(ROOT, "apps/apps.json"), "utf8"));
    const appById = new Map((appsCatalog.apps || []).map((a) => [a.id, a]));
    const packsCatalog = JSON.parse(fs.readFileSync(path.join(ROOT, "apps/packs.json"), "utf8"));

    const outDir = path.join(ROOT, "dist/packs");
    fs.mkdirSync(outDir, { recursive: true });

    const runtimeCode = buildPackRuntimeSource();
    const LIMIT = 2 * 1024 * 1024;
    const summary = [];

    for (const pack of packsCatalog.packs || []) {
        const members = [];
        const mergedConfigLines = [];
        const usedConfigNames = new Set();

        for (const appId of pack.apps || []) {
            const appEntry = appById.get(appId);
            if (!appEntry) throw new Error(`Pack ${pack.id}: unknown app id "${appId}"`);
            const srcPath = path.join(ROOT, appEntry.file);
            const raw = fs.readFileSync(srcPath, "utf8");
            const parsed = parseHeader(raw);
            if (!parsed.id) throw new Error(`App ${appId} has no header id`);

            const configMap = {};
            for (const item of parsed.configItems) {
                let targetName = item.name;
                if (targetName === "app_label" || targetName === "app_emoji" || usedConfigNames.has(targetName)) {
                    targetName = `${appId}_${item.name}`;
                }
                usedConfigNames.add(targetName);
                configMap[item.name] = targetName;
                const rewritten = item.lines.map((l, idx) =>
                    idx === 0 ? `  - name: ${targetName}` : l
                );
                mergedConfigLines.push(...rewritten);
            }

            const safeFn = `__packApp_${appId.replace(/[^a-zA-Z0-9_]/g, "_")}`;
            const wrapped = `function ${safeFn}(api) {\n${parsed.body}\n}`;
            const minified = esbuild.transformSync(wrapped, {
                loader: "ts",
                target: "es2020",
                charset: "utf8",
                legalComments: "none",
                minifyWhitespace: true,
                minifySyntax: true,
                minifyIdentifiers: true
            }).code.trimEnd();

            members.push({
                appId,
                name: appEntry.name || appId,
                version: parsed.version || appEntry.version || "?",
                updatedAt: parsed.updatedAt || 0,
                scriptId: parsed.id,
                safeFn,
                configMap,
                minified
            });
        }

        const packUpdatedAt = Math.max(coreUpdatedAt, ...members.map((m) => m.updatedAt || 0), 1798000000000);
        const desc = `Mobile pack bundling ${members.map((m) => `${m.name} v${m.version}`).join(", ")} into one worker to reduce memory overhead.`;
        const headerLines = [
            "/*---",
            "compatibilityVersion: naiscript-1.0",
            `id: ${pack.scriptId}`,
            `name: ${pack.name}`,
            `createdAt: 1798000000000`,
            `updatedAt: ${packUpdatedAt}`,
            `version: ${coreVer}`,
            "author: Shizuku",
            `description: ${desc}`,
            `memoryLimit: ${pack.memoryLimit || 16}`
        ];
        if (mergedConfigLines.length) {
            headerLines.push("config:", ...mergedConfigLines);
        }
        headerLines.push("---*/");

        const mounts = members.map((m) =>
            `__packMount(${JSON.stringify({ appId: m.appId, scriptId: m.scriptId, configMap: m.configMap })}, ${m.safeFn});`
        ).join("\n");

        const runtimeMin = esbuild.transformSync(runtimeCode, {
            loader: "ts",
            target: "es2020",
            charset: "utf8",
            legalComments: "none",
            minifyWhitespace: true,
            minifySyntax: true,
            minifyIdentifiers: false
        }).code.trimEnd();

        const fullOutput = [
            headerLines.join("\n"),
            runtimeMin,
            ...members.map((m) => m.minified),
            mounts,
            ""
        ].join("\n").replace(/\r\n/g, "\n");

        const outPath = path.join(ROOT, pack.file);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, fullOutput, "utf8");
        const bytes = Buffer.byteLength(fullOutput, "utf8");
        const pct = ((bytes / LIMIT) * 100).toFixed(1);
        console.log(`packed ${pack.file}: ${(bytes / 1024).toFixed(1)} KB (${pct}% of 2 MB) [${members.map((m) => m.appId).join(", ")}]`);
        if (bytes > LIMIT) throw new Error(`Pack ${pack.id} exceeds 2 MB limit (${bytes} bytes)`);
        summary.push({ id: pack.id, file: pack.file, bytes, apps: members.map((m) => m.appId) });
    }
    return summary;
}

buildPacks();
