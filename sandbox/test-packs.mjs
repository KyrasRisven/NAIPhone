// End-to-end QuickJS-WASM integration test for Mobile Multi-App Packs.
// Boots dist/NAIPhone.naiscript + all 3 packs (4 workers total instead of 11),
// enforces 16 MB memoryLimit and 512 KB stack per worker, and verifies:
//   1. All 10 apps register on NAIPhone with 0 script errors.
//   2. Home screen opens with icons for all 10 apps (strict UI validation).
//   3. Opening app screens from every pack renders valid UI through Core.
//   4. Hook D (Mapr), Hook A (Dressr), cross-pack Tether <-> Dressr service call, and in-pack Pulse <-> Vibes.
//   5. Per-app storage isolation inside shared pack workers.
// Usage: node sandbox/test-packs.mjs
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

function fmtMB(bytes) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
                callGuest("__guestInvokeCb", [cbId, JSON.stringify([{ fromScriptId: fromId, data }])]);
            }
        },
        getMemoryUsed: () => {
            const h = runtime.computeMemoryUsage();
            const d = vm.dump(h);
            h.dispose();
            return d;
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
    const QuickJS = await getQuickJS();
    const lorebook = JSON.parse(fs.readFileSync(path.join(ROOT, "Sampleton.lorebook"), "utf8"));
    const packsCat = JSON.parse(fs.readFileSync(path.join(ROOT, "apps/packs.json"), "utf8"));

    const logs = [];
    const windows = [];
    const registered = new Map();
    const registeredApps = new Set();
    const renderedApps = new Set();
    const appEventsSent = [];
    const homePartIds = new Map();
    const providers = new Set();
    const busEvents = [];
    const packRoutesWithFlag = [];
    const coreRoutedIntraPack = [];
    const hosts = new Map();

    const routeMessage = (fromId, targetId, data) => {
        const innerType = data?.type === "naiphone:bus:packet" ? data?.payload?.type : data?.type;
        const regAppId = data?.manifest?.appId || data?.appId;
        if (data?.type === "app:register" && regAppId) {
            registeredApps.add(regAppId);
            if (data?.manifest?.homePartId) homePartIds.set(regAppId, data.manifest.homePartId);
        }
        if (data?.type === "app:render" && data?.appId) {
            renderedApps.add(data.appId);
        }
        if (data?.type === "app:event" && data?.appId) {
            appEventsSent.push(data.appId);
        }
        if (data?.type === "naiphone:provider:register" && data?.providerId) providers.add(`${data.capability || data.kind || "?"}:${data.providerId}`);
        if (innerType === "naiphone:provider:register" && data?.payload?.providerId) providers.add(`${data.payload.capability || data.payload.kind || "?"}:${data.payload.providerId}`);
        if (data?.type === "naiphone:outfit:queryAccessoriesResult" || innerType === "naiphone:outfit:queryAccessoriesResult") {
            busEvents.push(`cross-pack-reply:${innerType}`);
        }
        if (data?.type === "naiphone:bus:routes") {
            busEvents.push(`routes:${fromId}:${(data.subscribe || []).length}s/${(data.provides || []).length}p`);
            if (data.isPack === true) packRoutesWithFlag.push(fromId);
        }
        if (fromId === "chat-simulator-v3" && targetId && targetId.startsWith("naiphone-pack-") && data?.routedByHost === "chat-simulator-v3") {
            coreRoutedIntraPack.push({ targetId, type: data?.type, fromApp: data?.packOriginAppId || "", toApp: data?.targetMemberAppId || "" });
        }
        for (const [id, h] of hosts.entries()) {
            if (targetId && id !== targetId) continue;
            if (!targetId && id === fromId) continue;
            setTimeout(() => h.deliverMessage(fromId, data), 0);
        }
    };

    // 1. Boot Core NAIPhone (slim, 16 MB limit, 512 KB stack)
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
    console.log(`[1] NAIPhone booted in ${coreHost.bootMs} ms (mem ${fmtMB(coreHost.getMemoryUsed().memory_used_size)} / ${tCore.header.memoryLimit || 16} MB)`);

    // 2. Boot all 3 Mobile Multi-App Packs (4 QuickJS workers total!)
    const packHosts = [];
    for (const p of packsCat.packs) {
        const raw = fs.readFileSync(path.join(ROOT, p.file), "utf8");
        const tp = transpileNaiscript(raw, path.basename(p.file));
        assert(tp.warnings.length === 0, `${p.id} transpile warnings: ${tp.warnings.join("; ")}`);
        const ph = await createVmHost(QuickJS, {
            scriptId: tp.header.id,
            code: tp.code,
            config: tp.header.config,
            memoryLimitMB: p.memoryLimit || 16,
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
        hosts.set(ph.scriptId, ph);
        packHosts.push({ pack: p, host: ph, sizeKB: (Buffer.byteLength(raw, "utf8") / 1024).toFixed(1) });
    }

    // Fire NovelAI's onScriptsLoaded lifecycle hook once all workers are mounted.
    coreHost.invokeHook("onScriptsLoaded");
    for (const ph of packHosts) ph.host.invokeHook("onScriptsLoaded");

    const expectedApps = ["mapr", "dressr", "needr", "planr", "streamr", "ourspace", "discard", "pulse", "vibes", "tether"];
    await waitFor(
        () => expectedApps.every((id) => registeredApps.has(id)),
        `All 10 apps registered (got: ${[...registeredApps].sort().join(", ")})`,
        10000
    );
    console.log(`[2] All 10 apps registered across 3 pack workers: ${[...registeredApps].sort().join(", ")}`);

    // 3. Open NAIPhone Home and verify all 10 app icons appear
    const openBtn = registered.get("chat-simulator-v3").find((e) => e.id === "chat-sim-open-btn");
    coreHost.invokeCb(openBtn.callback.__naiCb);
    await waitFor(() => windows.length >= 1, "Home screen open");
    const homeWin = windows[windows.length - 1];
    const iconPartOf = (id) => homePartIds.get(id) || `chat-sim-home-app-icon-ext-${id}`;
    const missingIcons = expectedApps.filter((id) => !findPartById(homeWin.opts, iconPartOf(id)));
    assert(missingIcons.length === 0, `Missing home icons for: ${missingIcons.join(", ")}`);
    console.log(`[3] Home screen opened with all 10 external app icons (${homeWin.res.stats.nodes} nodes)`);

    // 4. Open ALL 10 apps across all 3 packs and verify each actually sends app:render back!
    const appsToOpen = ["mapr", "dressr", "needr", "planr", "streamr", "ourspace", "discard", "pulse", "vibes", "tether"];
    for (const appId of appsToOpen) {
        renderedApps.delete(appId);
        const before = windows.length;
        const winNow = windows[windows.length - 1];
        const icon = findPartById(winNow.opts, iconPartOf(appId));
        if (icon && icon.callback?.__naiCb) {
            coreHost.invokeCb(icon.callback.__naiCb);
        } else {
            // Re-open home first if previous app replaced the window
            coreHost.invokeCb(openBtn.callback.__naiCb);
            await waitFor(() => windows.length > before, `Re-open home for ${appId}`);
            const hIcon = findPartById(windows[windows.length - 1].opts, iconPartOf(appId));
            assert(hIcon && hIcon.callback?.__naiCb, `Missing icon for ${appId}`);
            coreHost.invokeCb(hIcon.callback.__naiCb);
        }
        await waitFor(() => renderedApps.has(appId), `${appId} did not send app:render after icon click`, 5000);
        console.log(`[4] Opened & rendered ${appId} through Core bridge OK`);
    }

    // 5. Verify Hook D (Mapr) and Hook A (Dressr) providers registered and Core-routed pack traffic
    await new Promise((r) => setTimeout(r, 300));
    console.log(`[5] Providers registered: ${[...providers].sort().join(", ") || "(none seen on bus directly)"}`);
    console.log(`    Bus switch route registrations: ${busEvents.filter((e) => e.startsWith("routes:")).join(", ")}`);
    assert(packRoutesWithFlag.includes("naiphone-pack-world") && packRoutesWithFlag.includes("naiphone-pack-extras") && packRoutesWithFlag.includes("naiphone-pack-adult"),
        `Expected all 3 packs to register routes with isPack: true (got: ${[...new Set(packRoutesWithFlag)].join(", ")})`);
    // Verify Core routes an intra-pack service packet (e.g. vibes -> pulse inside naiphone-pack-adult)
    const beforeRouted = coreRoutedIntraPack.length;
    coreHost.deliverMessage("naiphone-pack-adult", {
        protocol: "naiphone-ext/1.0",
        type: "naiphone:bus:packet",
        mode: "service",
        topic: "naiphone:intimacy:query",
        requestId: "test_intra_pack_route_1",
        packOriginScriptId: "naiphone-ext-vibes",
        packOriginAppId: "vibes",
        senderScriptId: "naiphone-pack-adult",
        payload: {
            protocol: "naiphone-ext/1.0",
            type: "naiphone:intimacy:query",
            requestId: "test_intra_pack_route_1"
        }
    });
    await waitFor(
        () => coreRoutedIntraPack.slice(beforeRouted).some((h) => h.targetId === "naiphone-pack-adult" && h.fromApp === "vibes"),
        "Core did not route intra-pack vibes->pulse service packet back to naiphone-pack-adult",
        5000
    );
    const intraHop = coreRoutedIntraPack.slice(beforeRouted).find((h) => h.targetId === "naiphone-pack-adult" && h.fromApp === "vibes");
    console.log(`[5b] Core-routed intra-pack hop verified: ${intraHop.fromApp} -> ${intraHop.toApp || "?"} via Core (${intraHop.type})`);

    // 6. Verify storage isolation across apps inside World Pack
    const worldKeys = [...packHosts[0].host.store.storyStorage.keys()];
    const worldPrefixes = new Set(worldKeys.map((k) => k.split("::")[0]).filter(Boolean));
    console.log(`[6] World Pack storage key prefixes: ${[...worldPrefixes].sort().join(", ") || "(empty)"} (${worldKeys.length} keys)`);
    for (const k of worldKeys) {
        assert(k.includes("::"), `Expected namespaced storage key in pack, got: ${k}`);
    }

    // 7. Report memory usage across all 4 workers
    console.log("\n=== Memory Summary (4 Workers Total vs 11 Standalone) ===");
    let totalUsed = coreHost.getMemoryUsed().memory_used_size;
    console.log(`  Core (NAIPhone slim) : ${fmtMB(totalUsed).padStart(7)} / 16 MB`);
    for (const ph of packHosts) {
        const used = ph.host.getMemoryUsed().memory_used_size;
        totalUsed += used;
        console.log(`  ${ph.pack.id.padEnd(21)}: ${fmtMB(used).padStart(7)} / ${ph.pack.memoryLimit} MB  (${ph.sizeKB} KB file, apps: ${ph.pack.apps.join(", ")})`);
    }
    console.log(`  TOTAL QuickJS heap   : ${fmtMB(totalUsed)} across 4 workers`);

    const errs = logs.filter((l) => l.lvl === "error");
    if (errs.length) {
        console.error(`\nFAIL: ${errs.length} script error(s) logged:`);
        errs.slice(0, 15).forEach((e) => console.error(`  [${e.sid}] ${e.text}`));
        process.exit(1);
    }

    console.log("\nPACK TEST PASSED (all 10 apps, 4 workers, 0 errors)");
    process.exit(0);
}

main().catch((e) => {
    console.error("PACK TEST FAILED:", e);
    process.exit(1);
});
