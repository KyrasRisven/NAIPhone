import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { execFileSync } from "child_process";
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
    const { scriptId, code, bootstrap, lorebook, validateUiTree, onRouteMessage, onWindowOpen, onLog, onRegister } = opts;
    const runtime = QuickJS.newRuntime();
    runtime.setMaxStackSize(2 * 1024 * 1024);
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
    let nextHandle = 1;
    const timers = new Set();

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
            if (method === "document.scan") return reply(true, [{ sectionId: 1, section: { text: "Larkfield test story." } }]);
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

    let closed = false;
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
        const ms = Math.min(200, Math.max(0, vm.getNumber(msH)));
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
        },
        dispose: () => {
            closed = true;
            for (const t of timers) clearTimeout(t);
            timers.clear();
            vm.dispose();
            runtime.dispose();
        }
    };
}

async function waitFor(fn, label, timeoutMs = 4000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (fn()) return;
        await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`Timed out waiting for: ${label}`);
}

async function main() {
    const fullPath = path.join(ROOT, "dist/NAIPhone.full.naiscript");
    if (!fs.existsSync(fullPath)) {
        console.log("dist/NAIPhone.full.naiscript missing, running tools/join.js...");
        execFileSync("node", ["tools/join.js"], { cwd: ROOT, stdio: "inherit" });
    }

    const { GUEST_API_BOOTSTRAP } = await loadTsModuleAsCode("src/guest-api.ts");
    const { validateUiTree } = await loadTsModuleAsCode("src/ui-validator.ts");
    const QuickJS = await getQuickJS();

    const rawFull = fs.readFileSync(fullPath, "utf8");
    const tFull = transpileNaiscript(rawFull, "NAIPhone.full.naiscript");
    assert(tFull.header.id === "chat-simulator-v3", `Expected id chat-simulator-v3, got ${tFull.header.id}`);
    assert(tFull.warnings.length === 0, `Unexpected transpile warnings: ${tFull.warnings.join("; ")}`);
    assert(tFull.header.config.length >= 10, `Expected >=10 config items, got ${tFull.header.config.length}`);
    console.log(`[1] Transpiled NAIPhone.full.naiscript in ${tFull.transpileMs} ms (${tFull.header.config.length} config entries, 0 warnings)`);

    const lorebook = JSON.parse(fs.readFileSync(path.join(ROOT, "Larkfield.lorebook"), "utf8"));
    const logs = [];
    const windows = [];
    const registered = new Map();
    const busLog = [];
    const hosts = new Map();

    const routeMessage = (fromId, targetId, data) => {
        busLog.push({ fromId, targetId, type: data?.type });
        for (const [id, h] of hosts.entries()) {
            if (targetId && id !== targetId) continue;
            if (!targetId && id === fromId) continue;
            h.deliverMessage(fromId, data);
        }
    };

    const mainHost = await createVmHost(QuickJS, {
        scriptId: tFull.header.id,
        code: tFull.code,
        config: tFull.header.config,
        bootstrap: GUEST_API_BOOTSTRAP,
        lorebook,
        validateUiTree,
        onRouteMessage: routeMessage,
        onWindowOpen: (sid, opts, res) => windows.push({ sid, opts, res }),
        onLog: (lvl, sid, text) => logs.push({ lvl, sid, text }),
        onRegister: (sid, exts) => registered.set(sid, exts)
    });
    hosts.set(mainHost.scriptId, mainHost);

    await waitFor(
        () => logs.some((l) => l.text.includes("booted successfully")) && registered.has("chat-simulator-v3"),
        "NAIPhone boot log & toolbar registration"
    );
    const bootLine = logs.find((l) => l.text.includes("booted successfully"));
    console.log(`[2] ${bootLine.text} (eval ${mainHost.bootMs} ms)`);

    const exts = registered.get("chat-simulator-v3");
    const phoneBtn = exts.find((e) => e.id === "chat-sim-open-btn");
    assert(phoneBtn && phoneBtn.callback?.__naiCb, "Missing chat-sim-open-btn callback");

    mainHost.invokeCb(phoneBtn.callback.__naiCb);
    await waitFor(() => windows.length >= 1, "Home screen window.open");
    const homeWin = windows[0];
    assert(homeWin.opts.id === "chat-sim-main-window", "Home window id mismatch");
    console.log(`[3] Home screen opened & passed strict UI validation (${homeWin.res.stats.nodes} nodes, ${homeWin.res.stats.callbacks} cbs, ${Math.round(homeWin.res.stats.bytes / 1024)} KB)`);

    const msgIcon = findPartById(homeWin.opts, "chat-sim-home-app-icon-messenger");
    assert(msgIcon && msgIcon.callback?.__naiCb, "Missing chat-sim-home-app-icon-messenger");
    mainHost.invokeCb(msgIcon.callback.__naiCb);
    await waitFor(() => windows.length >= 2, "Messenger window.open");
    const msgWin = windows[1];
    console.log(`[4] Messenger opened & passed strict UI validation (${msgWin.res.stats.nodes} nodes, ${msgWin.res.stats.callbacks} cbs, ${Math.round(msgWin.res.stats.bytes / 1024)} KB)`);

    // Check Mapr external app handshake
    const maprPath = path.join(ROOT, "apps/mapr/NAIPhone-ExtApp-Mapr.naiscript");
    let maprHost = null;
    if (fs.existsSync(maprPath)) {
        const tMapr = transpileNaiscript(fs.readFileSync(maprPath, "utf8"), "NAIPhone-ExtApp-Mapr.naiscript");
        maprHost = await createVmHost(QuickJS, {
            scriptId: tMapr.header.id,
            code: tMapr.code,
            config: tMapr.header.config,
            bootstrap: GUEST_API_BOOTSTRAP,
            lorebook,
            validateUiTree,
            onRouteMessage: routeMessage,
            onWindowOpen: (sid, opts, res) => windows.push({ sid, opts, res }),
            onLog: (lvl, sid, text) => logs.push({ lvl, sid, text }),
            onRegister: (sid, exts) => registered.set(sid, exts)
        });
        hosts.set(maprHost.scriptId, maprHost);

        await waitFor(
            () => busLog.some((m) => m.type === "app:register" || m.type === "host:ready"),
            "External app messaging handshake"
        );
        const types = [...new Set(busLog.map((b) => b.type))];
        console.log(`[5] Mapr external app messaging handshake succeeded (types seen: ${types.join(", ")})`);
    }

    const memFull = mainHost.getMemoryUsed();
    console.log(`[6] QuickJS memory (NAIPhone.full.naiscript): used ${fmtMB(memFull.memory_used_size)}, malloc_limit ${fmtMB(memFull.malloc_limit)} (header memoryLimit: ${tFull.header.memoryLimit} MB)`);

    // Also measure minified build if present
    const slimPath = path.join(ROOT, "dist/NAIPhone.naiscript");
    if (fs.existsSync(slimPath)) {
        const tSlim = transpileNaiscript(fs.readFileSync(slimPath, "utf8"), "NAIPhone.naiscript");
        const slimHost = await createVmHost(QuickJS, {
            scriptId: tSlim.header.id + "-slim",
            code: tSlim.code,
            config: tSlim.header.config,
            bootstrap: GUEST_API_BOOTSTRAP,
            lorebook,
            validateUiTree,
            onRouteMessage: () => {},
            onWindowOpen: () => {},
            onLog: () => {},
            onRegister: () => {}
        });
        await new Promise((r) => setTimeout(r, 150));
        const memSlim = slimHost.getMemoryUsed();
        console.log(`[7] QuickJS memory (NAIPhone.naiscript slim): used ${fmtMB(memSlim.memory_used_size)}, malloc_limit ${fmtMB(memSlim.malloc_limit)}`);
        slimHost.dispose();
    }

    const errs = logs.filter((l) => l.lvl === "error");
    if (errs.length) {
        console.log(`NOTE: ${errs.length} script error log(s) during smoke test:`);
        errs.slice(0, 10).forEach((e) => console.log(`  [${e.sid}] ${e.text}`));
    }

    if (maprHost) maprHost.dispose();
    mainHost.dispose();

    console.log("\n== Negative tests (must fail)");

    // [N1] Glued keyword transpile check
    const glued = transpileNaiscript("const a = typeof(x)?.y;", "glued.naiscript");
    assert(glued.warnings.length > 0 && glued.warnings[0].includes("typeof_optionalChain"),
        `Expected glued keyword warning mentioning typeof_optionalChain, got: ${JSON.stringify(glued.warnings)}`);
    console.log(`[N1] Caught glued keyword: ${glued.warnings[0]}`);

    // [N2] Forbidden browser globals inside QuickJS-WASM
    const forbiddenCases = [
        ["window.location", "window.location"],
        ["document.body", "document.body"],
        ["fetch", 'fetch("https://example.com")'],
        ["setTimeout", "setTimeout(() => {}, 0)"]
    ];
    for (const [label, expr] of forbiddenCases) {
        const rt = QuickJS.newRuntime();
        const vm = rt.newContext();
        const res = vm.evalCode(expr, "forbidden.js");
        assert(res.error, `Expected ${label} to throw in QuickJS, but it succeeded`);
        const err = vm.dump(res.error);
        res.error.dispose();
        const msg = `${err?.name || "Error"}: ${err?.message || String(err)}`;
        assert(err?.name === "ReferenceError" || /not defined/i.test(msg), `Expected ReferenceError for ${label}, got ${msg}`);
        console.log(`[N2] Blocked global ${label}: ${msg}`);
        vm.dispose();
        rt.dispose();
    }

    // [N3] QuickJS memoryLimit enforcement
    {
        const rt = QuickJS.newRuntime();
        rt.setMemoryLimit(2 * 1024 * 1024);
        const vm = rt.newContext();
        const res = vm.evalCode('const a = []; for (let i = 0; i < 200000; i++) a.push({ i, s: "payload-" + i });', "oom.js");
        assert(res.error, "Expected OOM allocation loop to fail under 2 MB memoryLimit");
        const err = vm.dump(res.error);
        res.error.dispose();
        const msg = `${err?.name || "Error"}: ${err?.message || String(err)}`;
        assert(/out of memory/i.test(msg), `Expected out of memory error, got ${msg}`);
        console.log(`[N3] Enforced 2 MB memoryLimit: ${msg}`);
        vm.dispose();
        rt.dispose();
    }

    // [N4] Strict UI refusals through real QuickJS guest -> host api.v1.ui.window.open
    const uiNegativeResults = [];
    const negScript = `
        (async () => {
            const cases = [
                ["bare string in content", { id: "neg-1", title: "Bad 1", content: ["stray text"] }],
                ["numeric/letter keys", { id: "neg-2", title: "Bad 2", content: [api.v1.ui.part.text("hello")] }],
                ["duplicate id", { id: "neg-3", title: "Bad 3", content: [
                    api.v1.ui.part.text({ id: "dup-1", text: "one" }),
                    api.v1.ui.part.text({ id: "dup-1", text: "two" })
                ]}],
                ["invalid style value", { id: "neg-4", title: "Bad 4", content: [
                    api.v1.ui.part.text({ text: "hi", style: { color: ["red"] } })
                ]}],
                ["invalid part type", { id: "neg-5", title: "Bad 5", content: [
                    { type: "rawDiv", text: "nope" }
                ]}]
            ];
            for (const [label, opts] of cases) {
                try {
                    await api.v1.ui.window.open(opts);
                    api.v1.log("UNEXPECTED_OPEN:" + label);
                } catch (e) {
                    api.v1.log("REJECTED:" + label + "::" + (e && e.message ? e.message : String(e)));
                }
            }
            api.v1.log("NEG_UI_DONE");
        })();
    `;
    const negHost = await createVmHost(QuickJS, {
        scriptId: "neg-ui-test",
        code: negScript,
        config: [],
        bootstrap: GUEST_API_BOOTSTRAP,
        lorebook: { entries: [], categories: [] },
        validateUiTree,
        onRouteMessage: () => {},
        onWindowOpen: () => {},
        onLog: (_lvl, _sid, text) => uiNegativeResults.push(text),
        onRegister: () => {}
    });
    await waitFor(() => uiNegativeResults.includes("NEG_UI_DONE"), "Negative UI test completion");
    negHost.dispose();

    const expectedUiFailures = [
        ["bare string in content", "expected UI part object"],
        ["numeric/letter keys", "unexpected keys: 0, 1, 2"],
        ["duplicate id", 'duplicate id "dup-1"'],
        ["invalid style value", "style value must be a string or number"],
        ["invalid part type", "invalid UI part type"]
    ];
    for (const [label, substr] of expectedUiFailures) {
        const line = uiNegativeResults.find((l) => l.startsWith(`REJECTED:${label}::`));
        assert(line && line.includes(substr), `Expected "${label}" to reject with "${substr}", got: ${JSON.stringify(uiNegativeResults.filter((l) => l.includes(label)))}`);
        const msg = line.split("::")[1];
        console.log(`[N4] Refused ${label}: ${msg}`);
    }

    console.log("\nSMOKE TEST PASSED (positive + negative)");
    process.exit(0);
}

main().catch((e) => {
    console.error("SMOKE TEST FAILED:", e);
    process.exit(1);
});
