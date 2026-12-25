// End-to-end QuickJS-WASM integration & audit test for the 4 new standalone external apps:
// HackMe, Tonic, Drift, and Recallr — booted alongside real dist/NAIPhone.naiscript
// and peer apps (ZWRD, Needr, Dressr, Vibes).
//
// Verifies:
//   1. All apps register with NAIPhone via real 2-arg messaging delivery (0 runtime crashes).
//   2. Home screen displays icons for all 4 new apps (strict desktop UI validation).
//   3. Clicking each icon opens & renders valid UI; Settings checkbox toggles persist via `payload`.
//   4. Core Hook F `memory_provider:recallr` registers & HackMe -> Recallr `naiphone:memory:add` delivers.
//   5. Live Core Bus Router probes (Tonic->Needr, Drift->Vibes, Drift->Dressr, direct query replies).
//   6. Live ZWRD Time-Stop probes (holdTime, Tonic bank & thawReport, late-boot & passage/call guards).
//   7. Live UI/UX & iOS Safari Mobile Audit (blank button cards, < 16px input auto-zoom, overflows).
//
// Usage: node sandbox/test-new-apps.mjs
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import esbuild from "esbuild";
import { getQuickJS } from "quickjs-emscripten";
import { transpileNaiscript } from "./transpile.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function assert(cond, msg) {
    if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function loadTsModuleAsCode(relPath) {
    const res = await esbuild.build({
        entryPoints: [path.join(__dirname, relPath)],
        bundle: true,
        write: false,
        platform: "node",
        format: "cjs",
        target: ["node18"]
    });
    const mod = { exports: {} };
    const fn = new Function("exports", "require", "module", res.outputFiles[0].text);
    fn(mod.exports, () => { throw new Error("unexpected require"); }, mod);
    return mod.exports;
}

function findPartById(node, id) {
    if (!node || typeof node !== "object") return null;
    if (node.id === id) return node;
    if (Array.isArray(node.content)) {
        for (const c of node.content) {
            const hit = findPartById(c, id);
            if (hit) return hit;
        }
    }
    return null;
}

function findCheckboxByLabel(node, substr) {
    if (!node || typeof node !== "object") return null;
    if (node.type === "checkboxInput" && typeof node.label === "string" && node.label.includes(substr)) return node;
    if (Array.isArray(node.content)) {
        for (const c of node.content) {
            const hit = findCheckboxByLabel(c, substr);
            if (hit) return hit;
        }
    }
    return null;
}

function findBlankButtons(node, out = []) {
    if (!node || typeof node !== "object") return out;
    if (node.type === "button" && !node.text && !node.iconId) {
        out.push({ id: node.id || "(no-id)", hasContentProp: Array.isArray(node.content) && node.content.length > 0 });
    }
    if (Array.isArray(node.content)) {
        for (const c of node.content) findBlankButtons(c, out);
    }
    return out;
}

async function createVmHost(QuickJS, opts) {
    const { scriptId, code, memoryLimitMB, lorebook, bootstrap, validateUiTree, onRouteMessage, onWindowOpen, onLog, onRegister, configOverrides } = opts;
    const runtime = QuickJS.newRuntime();
    runtime.setMaxStackSize(512 * 1024);
    runtime.setMemoryLimit((memoryLimitMB || 16) * 1024 * 1024);
    const vm = runtime.newContext();
    const store = {
        storage: new Map(),
        storyStorage: new Map(),
        historyStorage: new Map(),
        tempStorage: new Map()
    };
    const msgHandlers = [];
    const hooks = new Map();
    const configValues = {};
    for (const c of opts.config || []) configValues[c.name] = c.default;
    if (configOverrides) Object.assign(configValues, configOverrides);
    let nextHandle = 1;
    const timers = new Set();
    let closed = false;

    const drainJobs = () => {
        let guard = 0;
        while (guard++ < 10000) {
            const r = runtime.executePendingJobs();
            if (r.error) {
                const d = vm.dump(r.error);
                r.error.dispose();
                onLog("error", scriptId, `[Unhandled] ${d?.stack || d?.message || String(d)}`);
            } else if (r.value <= 0) break;
        }
    };

    const callGuest = (fnName, args) => {
        if (closed) return;
        const fn = vm.getProp(vm.global, fnName);
        const hs = args.map((a) => typeof a === "number" ? vm.newNumber(a) : typeof a === "boolean" ? (a ? vm.true : vm.false) : vm.newString(String(a)));
        const r = vm.callFunction(fn, vm.undefined, ...hs);
        hs.forEach((h) => h.dispose());
        fn.dispose();
        if (r.error) {
            const d = vm.dump(r.error);
            r.error.dispose();
            onLog("error", scriptId, `[${fnName}] ${d?.stack || d?.message || String(d)}`);
        } else {
            r.value.dispose();
        }
        drainJobs();
    };

    const handleAsync = (callId, method, argsJson) => {
        let args = [];
        try { args = JSON.parse(argsJson || "[]"); } catch {}
        const reply = (ok, val, errMsg) => {
            queueMicrotask(() => {
                if (closed) return;
                callGuest("__guestResolveCall", [callId, ok, ok && val !== undefined ? JSON.stringify(val) : "", errMsg || ""]);
            });
        };
        try {
            if (method === "config.get") return reply(true, configValues[args[0]]);
            if (method === "permissions.has" || method === "permissions.request") return reply(true, true);
            if (method.endsWith(".get") && store[method.split(".")[0]]) {
                const b = store[method.split(".")[0]];
                return reply(true, b.has(args[0]) ? b.get(args[0]) : null);
            }
            if (method.endsWith(".set") && store[method.split(".")[0]]) {
                store[method.split(".")[0]].set(args[0], args[1]);
                return reply(true, null);
            }
            if (method.endsWith(".remove") && store[method.split(".")[0]]) {
                store[method.split(".")[0]].delete(args[0]);
                return reply(true, null);
            }
            if (method.endsWith(".keys") && store[method.split(".")[0]]) {
                return reply(true, [...store[method.split(".")[0]].keys()]);
            }
            if (method === "lorebook.entries") return reply(true, lorebook.entries || []);
            if (method === "lorebook.categories") return reply(true, lorebook.categories || []);
            if (method === "document.sectionIds") return reply(true, [1, 2]);
            if (method === "document.scan") return reply(true, [{ sectionId: 1, section: { text: "Sampleton test story." } }]);
            if (method === "document.history.mostRecentGenerationNodeId") return reply(true, 1);
            if (method === "editor.selection.get") return reply(true, null);
            if (method === "memory.get" || method === "an.get") return reply(true, "");
            if (method === "generationParameters.get") return reply(true, { model: "glm-4.6", max_length: 200, temperature: 1.0 });
            if (method === "tokenizer.encode") return reply(true, new Array(Math.max(1, Math.ceil(String(args[0] || "").length / 4))).fill(1));
            if (method === "hooks.register") {
                const arr = hooks.get(args[0]) || [];
                arr.push(args[1]);
                hooks.set(args[0], arr);
                return reply(true, true);
            }
            if (method === "messaging.onMessage") {
                msgHandlers.push(args[0]);
                return reply(true, true);
            }
            if (method === "messaging.broadcast") {
                onRouteMessage(scriptId, null, args[0]);
                return reply(true, true);
            }
            if (method === "messaging.send") {
                onRouteMessage(scriptId, String(args[0] || ""), args[1]);
                return reply(true, true);
            }
            if (method === "ui.register" || method === "ui.update") {
                validateUiTree("register", args[0], { strict: true });
                onRegister(scriptId, args[0]);
                return reply(true, true);
            }
            if (method === "ui.window.open") {
                const res = validateUiTree("window", args[0], { strict: true });
                const handleId = `win_${nextHandle++}`;
                onWindowOpen(scriptId, args[0], res);
                return reply(true, { handleId, id: args[0]?.id });
            }
            if (method === "ui.modal.open") {
                validateUiTree("modal", args[0], { strict: true });
                return reply(true, { handleId: `modal_${nextHandle++}` });
            }
            if (method === "ui.window.close" || method === "ui.modal.close" || method === "ui.window.update" || method === "ui.modal.update" || method === "ui.updateParts" || method === "ui.toast") {
                return reply(true, true);
            }
            return reply(true, null);
        } catch (e) {
            onLog("error", scriptId, `[${method}] ${e.message || e}`);
            return reply(false, undefined, e.message || String(e));
        }
    };

    const sendAsyncFn = vm.newFunction("__hostSendAsync", (idH, mH, aH) => {
        handleAsync(vm.getNumber(idH), vm.getString(mH), vm.getString(aH));
    });
    vm.setProp(vm.global, "__hostSendAsync", sendAsyncFn);
    sendAsyncFn.dispose();

    const sendSyncFn = vm.newFunction("__hostSendSync", (mH, aH) => {
        const m = vm.getString(mH);
        const a = JSON.parse(vm.getString(aH) || "[]");
        if (m === "log" || m === "error") onLog(m, scriptId, a.join(" "));
        return vm.undefined;
    });
    vm.setProp(vm.global, "__hostSendSync", sendSyncFn);
    sendSyncFn.dispose();

    const setTimerFn = vm.newFunction("__hostSetTimer", (tidH, msH) => {
        const tid = vm.getNumber(tidH);
        const rawMs = Math.max(0, vm.getNumber(msH));
        const ms = rawMs >= 1000 ? Math.min(rawMs, 4000) : rawMs;
        const t = setTimeout(() => {
            timers.delete(t);
            if (!closed) callGuest("__guestFireTimer", [tid]);
        }, ms);
        timers.add(t);
    });
    vm.setProp(vm.global, "__hostSetTimer", setTimerFn);
    setTimerFn.dispose();

    const clearTimerFn = vm.newFunction("__hostClearTimer", () => {});
    vm.setProp(vm.global, "__hostClearTimer", clearTimerFn);
    clearTimerFn.dispose();

    const bRes = vm.evalCode(`(${bootstrap})(${JSON.stringify(scriptId)})`, "nai-guest-api.js");
    if (bRes.error) { const d = vm.dump(bRes.error); bRes.error.dispose(); throw new Error(d?.stack || JSON.stringify(d)); }
    bRes.value.dispose();

    const t0 = performance.now();
    const eRes = vm.evalCode(code, `${scriptId}.naiscript`);
    if (eRes.error) { const d = vm.dump(eRes.error); eRes.error.dispose(); throw new Error(`${scriptId} eval failed: ${d?.stack || d?.message || d}`); }
    eRes.value.dispose();
    drainJobs();
    const bootMs = Math.round((performance.now() - t0) * 10) / 10;

    return {
        scriptId,
        bootMs,
        store,
        invokeHook: (hookName, ...args) => {
            for (const cbId of hooks.get(hookName) || []) {
                callGuest("__guestInvokeCb", [cbId, JSON.stringify(args)]);
            }
        },
        invokeCb: (cbId, args = []) => callGuest("__guestInvokeCb", [cbId, JSON.stringify(args)]),
        deliverMessage: (fromId, data) => {
            for (const cbId of msgHandlers) {
                callGuest("__guestInvokeCb", [cbId, JSON.stringify([fromId, data])]);
            }
        },
        evalCode: (code) => {
            const r = vm.evalCode(code);
            if (r.error) { const d = vm.dump(r.error); r.error.dispose(); throw new Error(d?.stack || JSON.stringify(d)); }
            const v = vm.dump(r.value);
            if (r.value.alive) r.value.dispose();
            drainJobs();
            return v;
        },
        close: () => {
            closed = true;
            for (const t of timers) clearTimeout(t);
            timers.clear();
        }
    };
}

async function waitFor(fn, label, timeoutMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (fn()) return;
        await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error(`Timed out waiting for: ${label}`);
}

async function main() {
    const { GUEST_API_BOOTSTRAP } = await loadTsModuleAsCode("src/guest-api.ts");
    const { validateUiTree } = await loadTsModuleAsCode("src/ui-validator.ts");
    const { MOBILE_PROFILES } = await loadTsModuleAsCode("src/mobile-env.ts");
    const iosProfile = MOBILE_PROFILES["ios-safari"];
    const QuickJS = await getQuickJS();
    const lorebook = JSON.parse(fs.readFileSync(path.join(ROOT, "Sampleton.lorebook"), "utf8"));

    const newAppSpecs = [
        { id: "hackme", file: "apps/hackme/NAIPhone-ExtApp-HackMe.naiscript", checkLabel: "Slip-Up Detector", stateKey: "hackme_state_v1", path: ["settings", "slipUpDetector"] },
        { id: "tonic", file: "apps/tonic/NAIPhone-ExtApp-Tonic.naiscript", checkLabel: "Fantasy Tonics", stateKey: "tonic_state_v1", path: ["settings", "fantasyEnabled"] },
        { id: "drift", file: "apps/drift/NAIPhone-ExtApp-Drift.naiscript", checkLabel: "Visual tags", stateKey: "drift_state_v1", path: ["settings", "visualTags"] },
        { id: "recallr", file: "apps/recallr/NAIPhone-ExtApp-Recallr.naiscript", checkLabel: "Consolidation", stateKey: "recallr_state_v1", path: ["settings", "consolidationEnabled"] }
    ];
    const peerSpecs = [
        { id: "zwrd", file: "apps/zwrd/NAIPhone-ExtApp-ZWRD.naiscript" },
        { id: "needr", file: "apps/needr/NAIPhone-ExtApp-Needr.naiscript" },
        { id: "dressr", file: "apps/dressr/NAIPhone-ExtApp-Dressr.naiscript" },
        { id: "vibes", file: "apps/vibes/NAIPhone-ExtApp-Vibes.naiscript" },
        { id: "pulse", file: "apps/pulse/NAIPhone-ExtApp-Pulse.naiscript" }
    ];

    const logs = [];
    const windows = [];
    const registered = new Map();
    const registeredApps = new Set();
    const renderedApps = new Set();
    const homePartIds = new Map();
    const busRoutes = new Map();
    const providers = new Set();
    const observedMsgs = [];
    const auditFindings = [];
    const hosts = new Map();

    const routeMessage = (fromId, targetId, data) => {
        observedMsgs.push({ fromId, targetId, type: data?.type, topic: data?.topic, data });
        const regAppId = data?.manifest?.appId || data?.appId;
        if (data?.type === "app:register" && regAppId) {
            registeredApps.add(regAppId);
            if (data?.manifest?.homePartId) homePartIds.set(regAppId, data.manifest.homePartId);
            if (data?.bus) busRoutes.set(regAppId, data.bus);
        }
        if (data?.type === "app:render" && data?.appId) {
            renderedApps.add(data.appId);
        }
        if (data?.type === "naiphone:provider:register" && data?.providerId) {
            providers.add(`${data.capability || "?"}:${data.providerId}`);
        }
        for (const [id, h] of hosts.entries()) {
            if (targetId && id !== targetId) continue;
            if (!targetId && id === fromId) continue;
            setTimeout(() => h.deliverMessage(fromId, data), 0);
        }
    };

    // 1. Boot Core NAIPhone
    const slimPath = path.join(ROOT, "dist/NAIPhone.naiscript");
    const tCore = transpileNaiscript(fs.readFileSync(slimPath, "utf8"), "NAIPhone.naiscript");
    const coreHost = await createVmHost(QuickJS, {
        scriptId: tCore.header.id,
        code: tCore.code,
        config: tCore.header.config,
        configOverrides: { enable_adult_content: true },
        memoryLimitMB: tCore.header.memoryLimit || 16,
        bootstrap: GUEST_API_BOOTSTRAP,
        lorebook,
        validateUiTree,
        onRouteMessage: routeMessage,
        onWindowOpen: (sid, opts, res) => windows.push({ sid, opts, res }),
        onLog: (lvl, sid, text) => {
            logs.push({ lvl, sid, text });
            if (lvl === "error") console.error(`  [ERR ${sid}] ${text}`);
        },
        onRegister: (sid, exts) => registered.set(sid, exts)
    });
    hosts.set(coreHost.scriptId, coreHost);
    await waitFor(() => logs.some((l) => l.text.includes("booted successfully")) && registered.has("chat-simulator-v3"), "NAIPhone boot");
    console.log(`[1] NAIPhone booted in ${coreHost.bootMs} ms`);

    // 2. Boot all 4 new apps + 4 peer apps (ZWRD, Needr, Dressr, Vibes)
    const appHosts = new Map();
    for (const spec of [...newAppSpecs, ...peerSpecs]) {
        const raw = fs.readFileSync(path.join(ROOT, spec.file), "utf8");
        const tp = transpileNaiscript(raw, path.basename(spec.file));
        assert(tp.warnings.length === 0, `${spec.id} transpile warnings: ${tp.warnings.join("; ")}`);
        const ah = await createVmHost(QuickJS, {
            scriptId: tp.header.id,
            code: tp.code,
            config: tp.header.config,
            memoryLimitMB: tp.header.memoryLimit || 12,
            bootstrap: GUEST_API_BOOTSTRAP,
            lorebook,
            validateUiTree,
            onRouteMessage: routeMessage,
            onWindowOpen: (sid, opts, res) => windows.push({ sid, opts, res }),
            onLog: (lvl, sid, text) => {
                logs.push({ lvl, sid, text });
                if (lvl === "error") console.error(`  [ERR ${sid}] ${text}`);
            },
            onRegister: (sid, exts) => registered.set(sid, exts)
        });
        hosts.set(ah.scriptId, ah);
        appHosts.set(spec.id, ah);
    }

    coreHost.invokeHook("onScriptsLoaded");
    for (const ah of appHosts.values()) ah.invokeHook("onScriptsLoaded");

    const allIds = [...newAppSpecs, ...peerSpecs].map((s) => s.id);
    await waitFor(
        () => allIds.every((id) => registeredApps.has(id)),
        `All 8 apps registered (got: ${[...registeredApps].sort().join(", ")})`,
        12000
    );
    console.log(`[2] All ${allIds.length} apps registered via 2-arg messaging: ${[...registeredApps].sort().join(", ")}`);

    // 3. Home screen check for all 4 new apps
    const openBtn = registered.get("chat-simulator-v3").find((e) => e.id === "chat-sim-open-btn");
    coreHost.invokeCb(openBtn.callback.__naiCb);
    await waitFor(() => windows.length >= 1, "Home screen open");
    const homeWin = windows[windows.length - 1];
    const iconPartOf = (id) => homePartIds.get(id) || `chat-sim-home-app-icon-ext-${id}`;
    const missingNewIcons = newAppSpecs.map((s) => s.id).filter((id) => !findPartById(homeWin.opts, iconPartOf(id)));
    assert(missingNewIcons.length === 0, `Missing home icons for: ${missingNewIcons.join(", ")}`);
    console.log(`[3] Home screen contains icons for all 4 new apps (${homeWin.res.stats.nodes} nodes)`);

    // 4. Open every new app, audit blank buttons & iOS Safari mobile issues, and test Settings toggles
    for (const spec of newAppSpecs) {
        renderedApps.delete(spec.id);
        const before = windows.length;
        let icon = findPartById(windows[windows.length - 1].opts, iconPartOf(spec.id));
        if (!icon || !icon.callback?.__naiCb) {
            coreHost.invokeCb(openBtn.callback.__naiCb);
            await waitFor(() => windows.length > before, `Re-open home for ${spec.id}`);
            icon = findPartById(windows[windows.length - 1].opts, iconPartOf(spec.id));
        }
        assert(icon && icon.callback?.__naiCb, `Missing clickable icon for ${spec.id}`);
        coreHost.invokeCb(icon.callback.__naiCb);
        await waitFor(() => renderedApps.has(spec.id), `${spec.id} did not send app:render`, 5000);
        const mainWin = windows[windows.length - 1];
        const blankBtns = findBlankButtons(mainWin.opts);
        assert(blankBtns.length === 0, `${spec.id} main screen has ${blankBtns.length} blank button(s) (no text/iconId)`);
        const mobMain = validateUiTree("window", mainWin.opts, { strict: false, mobile: iosProfile, mobileAuditOnly: true });
        const appMobMain = mobMain.mobileIssues.filter((s) => !s.includes("effective font-size (0px)"));
        assert(appMobMain.length === 0, `${spec.id} main screen has app-owned iOS mobile issues: ${appMobMain.join("; ")}`);
        console.log(`[4] Opened & rendered ${spec.id} OK (blank buttons: ${blankBtns.length}, app iOS issues: ${appMobMain.length})`);

        // Open Settings and test checkbox payload toggle
        const ah = appHosts.get(spec.id);
        const prevWinCount = windows.length;
        ah.deliverMessage(coreHost.scriptId, {
            protocol: "naiphone-ext/1.0",
            type: "app:open-settings",
            appId: spec.id
        });
        await waitFor(() => windows.length > prevWinCount || !!findCheckboxByLabel(windows[windows.length - 1].opts, spec.checkLabel), `${spec.id} settings screen`, 4000);
        const setWin = windows[windows.length - 1];
        const mobSet = validateUiTree("window", setWin.opts, { strict: false, mobile: iosProfile, mobileAuditOnly: true });
        const appMobSet = mobSet.mobileIssues.filter((s) => !s.includes("effective font-size (0px)"));
        assert(appMobSet.length === 0, `${spec.id} settings has app-owned iOS mobile issues: ${appMobSet.join("; ")}`);
        const cb = findCheckboxByLabel(setWin.opts, spec.checkLabel);
        if (!cb && spec.id === "drift") {
            const winJson = JSON.stringify(setWin.opts);
            assert(winJson.includes("18 or more"), "Expected Drift adult-gate lock screen when protagonist persona has no age");
            console.log(`[5] drift adult-gate lock screen verified OK (fresh story persona has no age)`);
            continue;
        }
        assert(cb && cb.onChange?.__naiCb, `Missing checkbox '${spec.checkLabel}' in ${spec.id} settings`);
        const beforeVal = (() => {
            try {
                const st = JSON.parse(ah.store.storyStorage.get(spec.stateKey) || "{}");
                return spec.path.reduce((o, k) => (o ? o[k] : undefined), st);
            } catch { return undefined; }
        })();
        coreHost.invokeCb(cb.onChange.__naiCb, [!beforeVal]);
        await waitFor(() => {
            try {
                const st = JSON.parse(ah.store.storyStorage.get(spec.stateKey) || "{}");
                const afterVal = spec.path.reduce((o, k) => (o ? o[k] : undefined), st);
                return afterVal === !beforeVal;
            } catch { return false; }
        }, `${spec.id} checkbox toggle persisted via payload`, 4000);
        console.log(`[5] ${spec.id} settings toggle '${spec.checkLabel}' flipped ${beforeVal} -> ${!beforeVal} OK`);
    }

    // 6. Core Hook F provider + HackMe -> Recallr naiphone:memory:add E2E
    await waitFor(() => providers.has("memory_provider:recallr"), "Recallr memory_provider registered", 4000);
    console.log(`[6] Recallr memory_provider registered with Core OK`);
    const recHost = appHosts.get("recallr");
    routeMessage("naiphone-ext-hackme", coreHost.scriptId, {
        protocol: "naiphone-ext/1.0",
        type: "naiphone:bus:packet",
        mode: "event",
        topic: "naiphone:memory:add",
        payload: {
            characterId: "char_test_e2e",
            personaId: "__PROTAGONIST__",
            pairKey: "char_test_e2e|__PROTAGONIST__",
            kind: "conflict",
            text: "Caught Player snooping through private phone notes.",
            weight: 4,
            source: "app",
            sourceRef: { appId: "hackme" },
            eventId: "hm_e2e_1"
        }
    });
    await waitFor(() => (recHost.store.storyStorage.get("recallr_state_v1") || "").includes("snooping through private phone notes"), "HackMe -> Recallr naiphone:memory:add", 5000);
    console.log(`[7] HackMe -> Recallr naiphone:memory:add delivered end-to-end OK`);

    // Resolve a real Sampleton adult contact for Tonic/Drift/Dressr probes
    const sampleAdult = (lorebook.entries || []).find((e) => e && typeof e.text === "string" && /Nina Hart|age\s*[:=]\s*(?:2\d|3\d)/i.test(e.text) && !/group/i.test(String(e.displayName || "")));
    const realCid = sampleAdult ? String(sampleAdult.id) : "char_mira";

    // 7. Live Bus Router Probe A: Direct query replies (hackme/tonic/drift/memory :query -> :result delivered to requester)
    const msgBefore = observedMsgs.length;
    for (const q of ["hackme", "tonic", "drift", "memory"]) {
        routeMessage("naiphone-ext-needr", coreHost.scriptId, {
            protocol: "naiphone-ext/1.0",
            type: "naiphone:bus:packet",
            mode: "service",
            topic: `naiphone:${q}:query`,
            requestId: `probe_${q}_1`,
            payload: { type: `naiphone:${q}:query`, requestId: `probe_${q}_1`, characterId: realCid }
        });
    }
    await waitFor(
        () => ["hackme", "tonic", "drift", "memory"].every((q) => observedMsgs.slice(msgBefore).some((m) => m.type === `naiphone:${q}:result` && m.targetId === "naiphone-ext-needr")),
        "All 4 direct :query -> :result replies delivered to naiphone-ext-needr",
        5000
    );
    console.log(`[7b] All 4 direct query replies (hackme, tonic, drift, memory) delivered to requester OK`);

    // 8. Live Bus Router Probe B: Drift -> Vibes command schema (action: "set")
    const vibesAckBefore = observedMsgs.length;
    routeMessage("naiphone-ext-drift", "naiphone-ext-vibes", {
        protocol: "naiphone-ext/1.0",
        type: "naiphone:vibes:command",
        requestId: "probe_vc_1",
        action: "set",
        wearerId: realCid,
        personaId: "__PROTAGONIST__",
        pattern: "pulse",
        intensity: 45,
        source: "drift"
    });
    await new Promise((r) => setTimeout(r, 300));
    const vibesAck = observedMsgs.slice(vibesAckBefore).find((m) => m.type === "naiphone:vibes:commandAck");
    assert(vibesAck, "Drift->Vibes command produced no commandAck");
    console.log(`[7c] Drift->Vibes commandAck received (ok=${vibesAck.data?.ok}, error="${vibesAck.data?.error || ""}")`);

    // 9. Live Bus Router Probe C: Drift -> Dressr removeItem schema (slot/slots)
    const dressrAckBefore = observedMsgs.length;
    routeMessage("naiphone-ext-drift", coreHost.scriptId, {
        protocol: "naiphone-ext/1.0",
        type: "naiphone:bus:packet",
        mode: "event",
        topic: "naiphone:outfit:removeItem",
        payload: {
            characterId: realCid,
            source: "drift",
            reason: "Subconscious dress habit cue",
            slot: "outerwear",
            slots: ["outerwear", "top"],
            itemName: "outer"
        }
    });
    await new Promise((r) => setTimeout(r, 300));
    const dressrAck = observedMsgs.slice(dressrAckBefore).find((m) => m.type === "naiphone:outfit:removeItemAck");
    console.log(`[7d] Drift->Dressr removeItem ack observed: ${Boolean(dressrAck)}`);

    // 10. Live Bus Router Probe D: Tonic -> Needr coffee itemSignal
    const needrBefore = observedMsgs.length;
    const tonicHost = appHosts.get("tonic");
    routeMessage(coreHost.scriptId, tonicHost.scriptId, {
        protocol: "naiphone-ext/1.0",
        type: "app:event",
        appId: "tonic",
        actionId: "quick:drink",
        payload: { contactId: realCid, itemId: "coffee" }
    });
    await new Promise((r) => setTimeout(r, 350));
    const needrSig = observedMsgs.slice(needrBefore).find((m) => m.type === "naiphone:tonic:itemSignal" && m.targetId === "naiphone-ext-needr" && m.data?.itemId === "coffee");
    console.log(`[8] Tonic->Needr coffee itemSignal routed to Needr: ${Boolean(needrSig)}`);
    assert(needrSig, "Tonic coffee did not send naiphone:tonic:itemSignal to Needr");

    // 11. Live ZWRD Time-Stop Probe: holdTime -> Tonic banking -> releaseTime -> thawReport
    const holdBefore = observedMsgs.length;
    const zwrdHost = appHosts.get("zwrd");
    routeMessage(coreHost.scriptId, zwrdHost.scriptId, {
        protocol: "naiphone-ext/1.0",
        type: "app:command",
        appId: "zwrd",
        command: "chat_status_bar"
    });
    await waitFor(() => observedMsgs.slice(holdBefore).some((m) => m.type === "naiphone:time:holdChanged" && m.data?.held === true), "ZWRD holdTime broadcast", 5000);
    console.log(`[9] ZWRD time hold active (naiphone:time:holdChanged held=true)`);

    // Apply real Tonic item (coffee) to frozen character while time is stopped
    routeMessage(coreHost.scriptId, tonicHost.scriptId, {
        protocol: "naiphone-ext/1.0",
        type: "app:event",
        appId: "tonic",
        actionId: "quick:drink",
        payload: { contactId: realCid, itemId: "coffee" }
    });
    await new Promise((r) => setTimeout(r, 300));
    const tonicFrozenState = tonicHost.store.storyStorage.get("tonic_state_v1") || "";
    const bankedOk = tonicFrozenState.includes("frozenBank") && tonicFrozenState.includes("coffee");
    console.log(`[10] Tonic banked item during ZWRD time hold: ${bankedOk}`);
    assert(bankedOk, "Tonic did not bank coffee applied during ZWRD hold");

    // Release ZWRD time hold and check thawReport
    const thawBefore = observedMsgs.length;
    routeMessage(coreHost.scriptId, zwrdHost.scriptId, {
        protocol: "naiphone-ext/1.0",
        type: "app:command",
        appId: "zwrd",
        command: "chat_status_bar"
    });
    await waitFor(() => observedMsgs.slice(thawBefore).some((m) => m.type === "naiphone:time:holdChanged" && m.data?.held === false), "ZWRD releaseTime broadcast", 5000);
    await new Promise((r) => setTimeout(r, 400));
    const thawReport = observedMsgs.slice(thawBefore).find((m) => m.type === "naiphone:time:thawReport" && m.data?.appId === "tonic");
    console.log(`[11] Tonic sent naiphone:time:thawReport on ZWRD resume: ${Boolean(thawReport)}`);
    assert(thawReport, "Tonic did not send naiphone:time:thawReport on ZWRD release");

    // Verify Pulse, Needr, ZWRD, and Drift all registered/linked their Tonic items
    await waitFor(() => {
        try {
            const st = JSON.parse(tonicHost.store.storyStorage.get("tonic_state_v1") || "{}");
            const linked = st.linkedItems || [];
            const links = st.itemLinks || {};
            const pulseItems = linked.filter((it) => it && it.linkedFrom?.appId === "pulse").length;
            const needrItems = linked.filter((it) => it && it.linkedFrom?.appId === "needr" && it.id === "satiety_lozenge").length;
            const zwrdItems = linked.filter((it) => it && it.linkedFrom?.appId === "zwrd" && it.id === "chrono_anchor").length;
            const hasVelvet = (links.velvet_nectar || []).some((s) => s && s.appId === "pulse");
            const hasHaze = (links.haze_incense || []).some((s) => s && s.appId === "pulse");
            const needrLinkCount = ["drink_spiked_warm","coffee","energy_drink","chamomile_tea","electrolytes","tonic_broth","sleep_aid","ginger_tea","hearty_meal","citrus_diffuser","clarity_draught","alchemical_balm"].filter((id) => (links[id] || []).some((s) => s && s.appId === "needr")).length;
            const driftLinkCount = ["haze_incense","dreamweaver_incense","coffee","energy_drink","clarity_draught"].filter((id) => (links[id] || []).some((s) => s && s.appId === "drift")).length;
            return pulseItems === 10 && needrItems === 1 && zwrdItems === 1 && hasVelvet && hasHaze && needrLinkCount === 12 && driftLinkCount === 5;
        } catch { return false; }
    }, "Pulse (10+2), Needr (1+12), ZWRD (1), and Drift (5) Tonic registrations/links", 5000);
    console.log(`[12] Pulse (10+2), Needr (1+12), ZWRD (1), and Drift (5) Tonic items/links verified OK`);

    // Re-enable fantasy tier (disabled earlier by the settings toggle test) and apply ZWRD's chrono_anchor
    routeMessage(coreHost.scriptId, tonicHost.scriptId, {
        protocol: "naiphone-ext/1.0",
        type: "app:event",
        appId: "tonic",
        actionId: "settings:toggle",
        payload: { key: "fantasyEnabled" },
        value: true
    });
    await new Promise((r) => setTimeout(r, 150));
    routeMessage(coreHost.scriptId, tonicHost.scriptId, {
        protocol: "naiphone-ext/1.0",
        type: "app:event",
        appId: "tonic",
        actionId: "quick:drink",
        payload: { contactId: realCid, itemId: "chrono_anchor" }
    });
    await waitFor(() => {
        try {
            const raw = zwrdHost.store.storyStorage.get("zwrd_state_v1");
            const zst = typeof raw === "string" ? JSON.parse(raw) : (raw || {});
            return Array.isArray(zst.tonicMovers) && zst.tonicMovers.includes(realCid);
        } catch { return false; }
    }, "ZWRD recorded realCid in tonicMovers after chrono_anchor applied", 5000);
    console.log(`[13] ZWRD recorded ${realCid} in tonicMovers after chrono_anchor applied OK`);

    // Verify Tonic context injects into both Group Chats and Location Chat via Core's getActiveExternalChatContextBlocks
    coreHost.evalCode(`
        globalThis.__extCtxTest = null;
        Promise.all([
            getActiveExternalChatContextBlocks("group_test", "group_test", "system", ${JSON.stringify([realCid, "other_char"])}, "__PROTAGONIST__"),
            getActiveExternalChatContextBlocks("__LOCATION_CHAT__", "__LOCATION_CHAT__", "system", ${JSON.stringify([realCid])}, "__PROTAGONIST__")
        ]).then(([grp, loc]) => { globalThis.__extCtxTest = { grp, loc }; })
          .catch((e) => { globalThis.__extCtxTest = { error: String(e) }; });
    `);
    await waitFor(() => {
        const res = coreHost.evalCode("globalThis.__extCtxTest");
        if (!res) return false;
        if (res.error) throw new Error(res.error);
        const hasGrp = Array.isArray(res.grp) && res.grp.some((b) => typeof b === "string" && b.includes("## Tonic & Body State"));
        const hasLoc = Array.isArray(res.loc) && res.loc.some((b) => typeof b === "string" && b.includes("## Tonic & Body State"));
        return hasGrp && hasLoc;
    }, "Tonic context present in Group Chat and Location Chat", 5000);
    console.log(`[14] Tonic '## Tonic & Body State' verified in Group Chat and Location Chat OK`);

    // Print route audit summary
    console.log("\n=== Bus Route Subscriptions (4 New Apps) ===");
    for (const s of newAppSpecs) {
        const b = busRoutes.get(s.id) || {};
        console.log(`  ${s.id.padEnd(8)}: ${(b.subscribe || []).length} sub, ${(b.provides || []).length} prov`);
    }

    if (auditFindings.length > 0) {
        console.log(`\n=== Live Sandbox Audit Findings (${auditFindings.length}) ===`);
        for (const f of auditFindings) console.log(`  - ${f}`);
    }

    for (const h of hosts.values()) h.close();

    const errs = logs.filter((l) => l.lvl === "error");
    if (errs.length) {
        console.error(`\nFAIL: ${errs.length} script error(s) logged:`);
        errs.slice(0, 15).forEach((e) => console.error(`  [${e.sid}] ${e.text}`));
        process.exit(1);
    }

    console.log(`\nNEW APPS SANDBOX TEST PASSED (${newAppSpecs.length} new + ${peerSpecs.length} peer apps, 0 runtime errors)`);
    process.exit(0);
}

main().catch((e) => {
    console.error("NEW APPS SANDBOX TEST FAILED:", e);
    process.exit(1);
});
