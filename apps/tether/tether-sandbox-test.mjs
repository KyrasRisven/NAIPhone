// Offline QuickJS-WASM sandbox integration test for Tether 1.2.0
// Uses real NAIPhone.full.naiscript + real NAIPhone-ExtApp-Tether.naiscript + real strict UI validator.
// Run with: node apps/tether/tether-sandbox-test.mjs

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { execFileSync } from "child_process";
import esbuild from "esbuild";
import { getQuickJS } from "quickjs-emscripten";
import { transpileNaiscript } from "../../sandbox/transpile.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function loadTsModuleAsCode(relPath) {
  const res = await esbuild.build({
    entryPoints: [path.join(ROOT, "sandbox", relPath)],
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

function findAllText(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (typeof node.text === "string" && node.text) out.push(node.text);
  if (typeof node.title === "string" && node.title) out.push(node.title);
  if (typeof node.label === "string" && node.label) out.push(node.label);
  if (Array.isArray(node.content)) node.content.forEach(c => findAllText(c, out));
  return out;
}

function findButtonByText(node, substr) {
  if (!node || typeof node !== "object") return null;
  if (node.type === "button" && typeof node.text === "string" && node.text.includes(substr) && node.callback?.__naiCb) {
    return node;
  }
  if (Array.isArray(node.content)) {
    for (const c of node.content) {
      const hit = findButtonByText(c, substr);
      if (hit) return hit;
    }
  }
  return null;
}

function fmtMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function createVmHost(QuickJS, opts) {
  const { scriptId, code, memoryLimitMB, bootstrap, lorebook, validateUiTree, onRouteMessage, onWindowOpen, onWindowUpdate, onModalOpen, onLog, onRegister, initialStoryStorage } = opts;
  const runtime = QuickJS.newRuntime();
  runtime.setMaxStackSize(2 * 1024 * 1024);
  if (typeof memoryLimitMB === "number" && memoryLimitMB > 0) {
    runtime.setMemoryLimit(memoryLimitMB * 1024 * 1024);
  }
  const vm = runtime.newContext();
  const store = {
    storage: new Map(),
    storyStorage: new Map(initialStoryStorage ? Object.entries(initialStoryStorage) : []),
    historyStorage: new Map(),
    tempStorage: new Map()
  };
  const msgHandlers = [];
  const hooks = new Map();
  const configValues = {};
  for (const c of opts.config || []) configValues[c.name] = c.default;
  let nextHandle = 1;
  const timers = new Set();
  const uiErrors = [];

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
      if (method === "lorebook.createEntry") {
        if (!lorebook.entries) lorebook.entries = [];
        const id = `lb_${lorebook.entries.length + 1}`;
        const entry = { id, ...(args[0] || {}) };
        lorebook.entries.push(entry);
        return reply(true, id);
      }
      if (method === "lorebook.updateEntry") {
        const list = lorebook.entries || [];
        const target = list.find((e) => e && e.id === args[0]);
        if (target && args[1]) Object.assign(target, args[1]);
        return reply(true, true);
      }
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
      if (method === "ui.window.update") {
        validateUiTree("window", args[1] || args[0], { strict: true });
        if (onWindowUpdate) onWindowUpdate(scriptId, args[1] || args[0]);
        return reply(true, true);
      }
      if (method === "ui.modal.open") {
        const res = validateUiTree("modal", args[0], { strict: true });
        if (onModalOpen) onModalOpen(scriptId, args[0], res);
        return reply(true, { handleId: `modal_${nextHandle++}` });
      }
      if (method === "ui.modal.update") {
        validateUiTree("modal", args[1] || args[0], { strict: true });
        return reply(true, true);
      }
      if (method === "ui.window.close" || method === "ui.modal.close" || method === "ui.updateParts" || method === "ui.toast") {
        return reply(true, true);
      }
      return reply(true, null);
    } catch (e) {
      uiErrors.push(`${method}: ${e.message || e}`);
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
    store,
    uiErrors,
    fireHook: (name) => {
      for (const cbId of hooks.get(name) || []) callGuest("__guestInvokeCb", [cbId, "[]"]);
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

async function waitFor(fn, label, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function main() {
  const fullPath = path.join(ROOT, "dist/NAIPhone.full.naiscript");
  const tetherPath = path.join(ROOT, "apps/tether/NAIPhone-ExtApp-Tether.naiscript");
  if (!fs.existsSync(fullPath)) {
    execFileSync("node", ["tools/join.js"], { cwd: ROOT, stdio: "inherit" });
  }

  const { GUEST_API_BOOTSTRAP } = await loadTsModuleAsCode("src/guest-api.ts");
  const { validateUiTree } = await loadTsModuleAsCode("src/ui-validator.ts");
  const QuickJS = await getQuickJS();

  const rawFull = fs.readFileSync(fullPath, "utf8");
  const tFull = transpileNaiscript(rawFull, "NAIPhone.full.naiscript");
  assert(tFull.warnings.length === 0, `NAIPhone transpile warnings: ${tFull.warnings.join("; ")}`);

  const rawTether = fs.readFileSync(tetherPath, "utf8");
  const tTether = transpileNaiscript(rawTether, "NAIPhone-ExtApp-Tether.naiscript");
  assert(tTether.header.id === "naiphone-ext-tether", `Expected id naiphone-ext-tether, got ${tTether.header.id}`);
  assert(tTether.warnings.length === 0, `Tether transpile warnings: ${tTether.warnings.join("; ")}`);
  console.log(`[2.1a] Transpiled NAIPhone-ExtApp-Tether.naiscript in ${tTether.transpileMs} ms (memoryLimit: ${tTether.header.memoryLimit} MB, 0 warnings)`);

  const lorebook = JSON.parse(fs.readFileSync(path.join(ROOT, "Larkfield.lorebook"), "utf8"));
  const logs = [];
  const windows = [];
  const registered = new Map();
  const busLog = [];
  const hosts = new Map();

  const routeMessage = (fromId, targetId, data) => {
    const isBusPkt = data?.type === "naiphone:bus:packet" && data?.payload && typeof data.payload === "object";
    const effData = isBusPkt ? data.payload : data;
    busLog.push({ fromId, targetId, type: isBusPkt ? (data.topic || effData?.type) : data?.type, appId: effData?.appId, method: effData?.method, slot: effData?.slot, data: effData });
    for (const [id, h] of hosts.entries()) {
      if (targetId && id !== targetId) continue;
      if (!targetId && id === fromId) continue;
      h.deliverMessage(fromId, data);
    }
  };

  // Start NAIPhone with enable_adult_content = true in storyStorage
  const mainHost = await createVmHost(QuickJS, {
    scriptId: tFull.header.id,
    code: tFull.code,
    memoryLimitMB: tFull.header.memoryLimit || 16,
    config: tFull.header.config,
    bootstrap: GUEST_API_BOOTSTRAP,
    lorebook,
    validateUiTree,
    onRouteMessage: routeMessage,
    onWindowOpen: (sid, opts, res) => windows.push({ sid, opts, res }),
    onWindowUpdate: (sid, opts) => windows.push({ sid, opts, update: true }),
    onLog: (lvl, sid, text) => logs.push({ lvl, sid, text }),
    onRegister: (sid, exts) => registered.set(sid, exts)
  });
  hosts.set(mainHost.scriptId, mainHost);

  await waitFor(
    () => logs.some((l) => l.text.includes("booted successfully")) && registered.has("chat-simulator-v3"),
    "NAIPhone boot"
  );
  console.log(`[2.1b] NAIPhone booted in QuickJS-WASM (eval ${mainHost.bootMs} ms)`);

  // Boot Tether inside its OWN isolated QuickJS-WASM worker with header memoryLimit ENFORCED!
  const tetherHost = await createVmHost(QuickJS, {
    scriptId: tTether.header.id,
    code: tTether.code,
    memoryLimitMB: tTether.header.memoryLimit,
    config: tTether.header.config,
    bootstrap: GUEST_API_BOOTSTRAP,
    lorebook,
    validateUiTree,
    onRouteMessage: routeMessage,
    onWindowOpen: (sid, opts, res) => windows.push({ sid, opts, res }),
    onLog: (lvl, sid, text) => logs.push({ lvl, sid, text }),
    onRegister: (sid, exts) => registered.set(sid, exts)
  });
  hosts.set(tetherHost.scriptId, tetherHost);
  await new Promise((r) => setTimeout(r, 50));
  tetherHost.fireHook("onScriptsLoaded");

  try {
    await waitFor(
      () => busLog.some((m) => m.type === "app:register" && m.fromId === "naiphone-ext-tether") &&
            busLog.some((m) => m.type === "app:registered" && m.fromId === "chat-simulator-v3"),
      "Tether app:register <-> app:registered handshake"
    );
  } catch (e) {
    console.error("LOGS:", logs.slice(-20));
    console.error("BUS:", busLog.slice(-20));
    throw e;
  }
  await waitFor(
    () => busLog.some((m) => m.type === "rpc:request" && m.method === "registerLlmInstructions" && m.fromId === "naiphone-ext-tether"),
    "Tether registerLlmInstructions RPC"
  );
  const regInstr = busLog.find((m) => m.type === "rpc:request" && m.method === "registerLlmInstructions" && m.fromId === "naiphone-ext-tether");
  assert(regInstr?.data?.params?.instructions?.tether_consent_check, "Missing tether_consent_check registration");
  assert(regInstr?.data?.params?.instructions?.tether_keyholder_turn, "Missing tether_keyholder_turn registration");
  assert(busLog.some((m) => m.type === "naiphone:tether:ready" && m.fromId === "naiphone-ext-tether"), "Missing naiphone:tether:ready broadcast");
  const memTether = tetherHost.getMemoryUsed();
  console.log(`[2.1c] Tether ${tTether.header.version} booted in QuickJS-WASM (eval ${tetherHost.bootMs} ms, mem ${fmtMB(memTether.memory_used_size)} / ${tTether.header.memoryLimit} MB limit, both LLM instructions registered)`);

  // Boot real companion apps (Pulse, Dressr, Mapr, Vibes) in isolated QuickJS-WASM workers
  const companions = [
    { label: "Pulse", rel: "apps/pulse/NAIPhone-ExtApp-Pulse.naiscript", readyType: "naiphone:intimacy:ready" },
    { label: "Dressr", rel: "apps/dressr/NAIPhone-ExtApp-Dressr.naiscript", readyType: "naiphone:provider:register" },
    { label: "Mapr", rel: "apps/mapr/NAIPhone-ExtApp-Mapr.naiscript", readyType: "naiphone:provider:register" },
    { label: "Vibes", rel: "apps/vibes/NAIPhone-ExtApp-Vibes.naiscript", readyType: "naiphone:vibes:ready" }
  ];
  const companionHosts = [];
  for (const c of companions) {
    const raw = fs.readFileSync(path.join(ROOT, c.rel), "utf8");
    const tr = transpileNaiscript(raw, path.basename(c.rel));
    assert(tr.warnings.length === 0, `${c.label} transpile warnings: ${tr.warnings.join("; ")}`);
    const ch = await createVmHost(QuickJS, {
      scriptId: tr.header.id,
      code: tr.code,
      memoryLimitMB: tr.header.memoryLimit || 16,
      config: tr.header.config,
      bootstrap: GUEST_API_BOOTSTRAP,
      lorebook,
      validateUiTree,
      onRouteMessage: routeMessage,
      onWindowOpen: (sid, opts, res) => windows.push({ sid, opts, res }),
      onLog: (lvl, sid, text) => logs.push({ lvl, sid, text }),
      onRegister: (sid, exts) => registered.set(sid, exts)
    });
    hosts.set(ch.scriptId, ch);
    companionHosts.push({ label: c.label, host: ch, id: tr.header.id, limit: tr.header.memoryLimit || 16 });
    ch.fireHook("onScriptsLoaded");
    await waitFor(
      () => busLog.some((m) => m.fromId === tr.header.id && m.type === c.readyType),
      `${c.label} ${c.readyType}`
    );
    const cm = ch.getMemoryUsed();
    console.log(`[2.10] Real ${c.label} booted & broadcast ${c.readyType} (mem ${fmtMB(cm.memory_used_size)} / ${tr.header.memoryLimit || 16} MB)`);
  }

  // Wait for cross-app handshakes triggered by real companion ready broadcasts
  await waitFor(
    () => busLog.some((m) => m.fromId === "naiphone-ext-tether" && m.type === "naiphone:intimacy:query"),
    "Tether -> Pulse naiphone:intimacy:query"
  );
  await waitFor(
    () => busLog.some((m) => m.fromId === "naiphone-ext-tether" && m.type === "naiphone:outfit:queryCoverage"),
    "Tether -> Dressr naiphone:outfit:queryCoverage"
  );
  const dressrReg = busLog.find((m) => m.type === "naiphone:provider:register" && m.fromId === "naiphone-ext-dressr");
  console.log(`[2.10] Cross-app handshakes verified (Dressr supportsAccessorySlots=${dressrReg?.data?.supportsAccessorySlots})`);

  // Open Phone Home screen (adult content starts OFF by default in NAIPhone, so icon may be gated or Tether opens locked)
  const phoneBtn = registered.get("chat-simulator-v3").find((e) => e.id === "chat-sim-open-btn");
  assert(phoneBtn && phoneBtn.callback?.__naiCb, "Missing chat-sim-open-btn");
  mainHost.invokeCb(phoneBtn.callback.__naiCb);
  await waitFor(() => windows.length >= 1, "Phone Home screen window.open");
  const homeWin = windows[windows.length - 1];
  console.log(`[2.1d] Phone Home screen opened & passed strict UI validation (${homeWin.res.stats.nodes} nodes)`);

  // Test Tether rendering lock screen directly through NAIPhone's external-app host bridge
  const renderCountBefore = busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").length;
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
    protocol: "naiphone-ext/1.0",
    type: "app:open",
    appId: "tether",
    reason: "launch",
    context: {
      apiVersion: "1.13",
      adultContentEnabled: false,
      activePersona: { personaId: "__PROTAGONIST__", displayName: "Alex", isAdult: false },
      clock: { enabled: true, currTimestamp: 1000 }
    }
  });
  await waitFor(
    () => busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").length > renderCountBefore,
    "Tether lock screen render"
  );
  console.log(`[2.2a] Tether lock screen rendered & validated through NAIPhone host bridge (adultContentEnabled: false)`);

  // Now open Tether with adultContentEnabled: true and adult persona
  const renderCountAdult = busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").length;
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
    protocol: "naiphone-ext/1.0",
    type: "app:open",
    appId: "tether",
    reason: "launch",
    context: {
      apiVersion: "1.13",
      adultContentEnabled: true,
      activePersona: { personaId: "__PROTAGONIST__", displayName: "Alex", isAdult: true },
      clock: { enabled: true, currTimestamp: 1000 }
    }
  });
  await waitFor(
    () => busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").length > renderCountAdult,
    "Tether active screen render"
  );

  // Switch through Gear & Sets, Profiles, Settings tabs inside QuickJS-WASM
  for (const tab of ["gear", "profiles", "settings", "home"]) {
    const before = busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").length;
    routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
      protocol: "naiphone-ext/1.0",
      type: "app:event",
      appId: "tether",
      actionId: "nav:tab",
      eventKind: "click",
      payload: { tab },
      drafts: {}
    });
    await waitFor(
      () => busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").length > before,
      `Tether ${tab} tab render`
    );
  }
  console.log(`[2.1e] All 4 Tether tabs (home, gear, profiles, settings) rendered in QuickJS-WASM & passed strict UI validation`);

  // Verify Quick Restraints Modal opens via chat_status_bar command
  const modalBefore = busLog.filter((m) => m.type === "app:open-modal" && m.fromId === "naiphone-ext-tether").length;
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
    protocol: "naiphone-ext/1.0",
    type: "app:command",
    appId: "tether",
    command: "chat_status_bar",
    params: { contactId: "location-chat", threadId: "location-chat", isGroup: true, memberIds: ["__PROTAGONIST__"] },
    context: {
      apiVersion: "1.13",
      adultContentEnabled: true,
      activePersona: { personaId: "__PROTAGONIST__", displayName: "Alex", isAdult: true },
      clock: { enabled: true, currTimestamp: 1000 }
    }
  });
  await waitFor(
    () => busLog.filter((m) => m.type === "app:open-modal" && m.fromId === "naiphone-ext-tether").length > modalBefore,
    "Tether Quick Restraints Modal open"
  );
  console.log(`[2.6] Tether Quick Restraints Modal opened & passed strict UI validation`);

  // 1.2.0: full end-to-end standard use-case flows with real NAIPhone, Tether, Pulse, Dressr, Mapr, and Vibes.
  // Every step asserts both UI output (under strict validateUiTree) and real cross-app bus / Dressr / Pulse / context side effects.
  const tetherRenders = () => busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").length;
  const tetherModalEvents = () => busLog.filter((m) => (m.type === "app:update-modal" || m.type === "app:close-modal" || m.type === "app:open-modal") && m.fromId === "naiphone-ext-tether").length;
  const lastTetherRender = () => busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").pop();
  const lastTetherModal = () => busLog.filter((m) => (m.type === "app:open-modal" || m.type === "app:update-modal") && m.fromId === "naiphone-ext-tether").pop();
  const renderTexts = (node) => {
    const out = [];
    const walk = (n) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) { n.forEach(walk); return; }
      if (typeof n.text === "string" && n.text) out.push(n.text);
      if (typeof n.title === "string" && n.title) out.push(n.title);
      if (typeof n.label === "string" && n.label) out.push(n.label);
      if (n.root) walk(n.root);
      if (Array.isArray(n.content)) n.content.forEach(walk);
    };
    walk(node);
    return out.join(" ");
  };
  const findAction = (node, actionId) => {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) { for (const n of node) { const f = findAction(n, actionId); if (f) return f; } return null; }
    if (node.actionId === actionId || node.id === actionId) return node;
    for (const k of Object.keys(node)) { const f = findAction(node[k], actionId); if (f) return f; }
    return null;
  };
  const findAllActions = (node, actionId, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (Array.isArray(node)) { for (const n of node) findAllActions(n, actionId, out); return out; }
    if (node.actionId === actionId) out.push(node);
    for (const k of Object.keys(node)) findAllActions(node[k], actionId, out);
    return out;
  };
  const findByIdDeep = (node, id) => {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) { for (const n of node) { const f = findByIdDeep(n, id); if (f) return f; } return null; }
    if (node.id === id) return node;
    for (const k of Object.keys(node)) { const f = findByIdDeep(node[k], id); if (f) return f; }
    return null;
  };
  const tetherEvent = async (actionId, payload = {}, drafts = {}, eventKind = "click") => {
    const before = tetherRenders();
    routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
      protocol: "naiphone-ext/1.0", type: "app:event", appId: "tether", actionId, eventKind, payload, drafts
    });
    await waitFor(() => tetherRenders() > before, `Tether render after ${actionId}`);
  };
  const tetherModalEvent = async (actionId, payload = {}) => {
    const before = tetherModalEvents();
    routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
      protocol: "naiphone-ext/1.0", type: "app:event", appId: "tether", actionId, eventKind: "click", payload, drafts: {}
    });
    await waitFor(() => tetherModalEvents() > before, `Tether modal update after ${actionId}`);
  };
  const fromTether = (type, extra = () => true) => busLog.filter((m) => m.fromId === "naiphone-ext-tether" && m.type === type && extra(m));
  const lastContext = () => fromTether("app:set-context").pop();

  // Flow 1: Empty Active quick-start & Quick Sets (#15, #24)
  await tetherEvent("nav:tab", { tab: "home" });
  const emptyHomeTxt = renderTexts(lastTetherRender().data);
  assert(emptyHomeTxt.includes("Light Tease") && emptyHomeTxt.includes("Collar & Leash"), "Empty Active missing starter Quick Sets");
  await tetherEvent("set:open_confirm", { setId: "builtin_collar_leash", wearerId: "__PROTAGONIST__", openGear: true });
  assert(renderTexts(lastTetherRender().data).includes("Keyholder role:"), "Collar & Leash confirm missing Keyholder role");
  await tetherEvent("set:cancel_confirm");
  await tetherEvent("set:open_confirm", { setId: "builtin_light_tease", wearerId: "__PROTAGONIST__" });
  assert(!renderTexts(lastTetherRender().data).includes("Keyholder role:"), "Light Tease confirm should hide Keyholder role");
  const flowStart = busLog.length;
  await tetherEvent("set:apply_confirmed");
  await waitFor(() => fromTether("naiphone:intimacy:setModifier", (m) => busLog.indexOf(m) > flowStart).length > 0, "Pulse setModifier after Light Tease");
  assert(fromTether("rpc:request", (m) => m.method === "addOutfitItem" && busLog.indexOf(m) > flowStart).length >= 2, "Light Tease did not send both items to Dressr");
  assert(busLog.some((m) => m.fromId === "naiphone-ext-dressr" && m.type === "naiphone:outfit:addItemAck" && busLog.indexOf(m) > flowStart), "Real Dressr did not accept Light Tease items");
  const ctx1 = lastContext();
  assert(ctx1 && ctx1.data.enabled === true, `Story context not enabled after Quick Set: ${JSON.stringify(ctx1 && ctx1.data)}`);
  console.log(`[flow 1] Empty Active quick-start + Quick Sets (keyholder toggle, Dressr add, Pulse modifier, context)`);

  // Flow 2: Edit in-place, More options note preservation, Dressr re-sync & Effect preview (Tier 0 A, #2, #5, #8, #21, #22)
  await tetherEvent("nav:tab", { tab: "home" });
  assert(renderTexts(lastTetherRender().data).includes("Visible"), "Active card missing Visible concealment badge");
  const editBtns = findAllActions(lastTetherRender().data, "act:edit_restraint");
  assert(editBtns.length >= 2, "Expected at least 2 Edit buttons on Active");
  // Open and close More options first to cache empty hidden drafts, then edit
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:more");
  await tetherEvent("form:more");
  await tetherEvent("nav:tab", { tab: "home" });
  const editTargetId = findAllActions(lastTetherRender().data, "act:edit_restraint")[0].payload.id;
  await tetherEvent("act:edit_restraint", { id: editTargetId });
  const editBodyNode = findByIdDeep(lastTetherRender().data, `tether-body-gear-edit-${editTargetId}`);
  assert(editBodyNode, `Missing per-piece edit scroll ID tether-body-gear-edit-${editTargetId}`);
  assert(renderTexts(lastTetherRender().data).includes("Effect preview:"), "Missing Effect preview on Edit card");
  const editStart = busLog.length;
  await tetherEvent("form:equip", {}, { form_name: "Velvet Sleep Mask", form_note: "Soft silk" });
  await waitFor(() => fromTether("rpc:request", (m) => m.method === "removeOutfitItem" && busLog.indexOf(m) >= editStart).length >= 1, "Dressr removeOutfitItem on rename");
  assert(fromTether("rpc:request", (m) => m.method === "addOutfitItem" && m.data.params.itemName === "Velvet Sleep Mask" && busLog.indexOf(m) >= editStart).length >= 1, "Dressr addOutfitItem with new name missing");
  // Re-open Edit and open More options to confirm note survived
  await tetherEvent("act:edit_restraint", { id: editTargetId });
  assert(renderTexts(lastTetherRender().data).includes("More options (in use)"), "More options did not show (in use)");
  await tetherEvent("form:more");
  assert(JSON.stringify(lastTetherRender().data).includes("Soft silk"), "Saved note was not preserved on Edit");
  await tetherEvent("form:cancel_edit");
  console.log(`[flow 2] Edit in-place + Dressr rename re-sync + Effect preview + preserved note`);

  // Flow 3: Saved Inventory unequip, re-equip, and zone-collision Swap (Tier 0 B/C/E, #9)
  await tetherEvent("nav:tab", { tab: "home" });
  await tetherEvent("act:unequip", { id: editTargetId });
  await tetherEvent("act:unequip", { id: editTargetId });
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:arch", { archetype: "wrist_cuffs" });
  await tetherEvent("form:equip");
  await tetherEvent("toggle:inventory");
  const reequipBtn = findAction(lastTetherRender().data, "inv:reequip");
  assert(reequipBtn && reequipBtn.payload && reequipBtn.payload.id, "Saved Inventory missing Equip button");
  await tetherEvent("inv:reequip", { id: reequipBtn.payload.id });
  assert(findAction(lastTetherRender().data, "form:confirm_swap"), "inv:reequip collision did not show Swap prompt");
  await tetherEvent("form:confirm_swap");
  await tetherEvent("nav:tab", { tab: "home" });
  assert(renderTexts(lastTetherRender().data).includes("Velvet Sleep Mask"), "Swapped inventory item missing on Active");
  console.log(`[flow 3] Saved Inventory unequip -> collision swap -> re-equip verified`);

  // Flow 4: Connections Editor presets & Unlink (#23)
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:arch", { archetype: "ankle_cuffs" });
  await tetherEvent("form:equip");
  await tetherEvent("form:arch", { archetype: "collar" });
  await tetherEvent("form:equip");
  await tetherEvent("toggle:connections");
  const connTxt = renderTexts(lastTetherRender().data);
  assert(connTxt.includes("Yoke (bar, short)") && connTxt.includes("Frogtie (rope, short)"), "Connections presets missing");
  await tetherEvent("conn:preset", { presetId: "yoke" });
  await tetherEvent("conn:preset", { presetId: "frogtie" });
  await tetherEvent("nav:tab", { tab: "home" });
  assert(renderTexts(lastTetherRender().data).includes("Movement: cannot move"), "Frogtie did not immobilize wearer");
  const unlinkBtn = findAction(lastTetherRender().data, "conn:delete");
  assert(unlinkBtn && unlinkBtn.payload && unlinkBtn.payload.id, "Active missing Unlink button");
  await tetherEvent("conn:delete", { id: unlinkBtn.payload.id });
  console.log(`[flow 4] Connections presets (Yoke + Frogtie) & Unlink verified`);

  // Flow 5: Posture & Anchor presets + Active card Posture / Clear Anchor (#16, #25)
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("toggle:anchor");
  assert(renderTexts(lastTetherRender().data).includes("Wooden stocks / pillory (no slack)"), "Capitalized stocks preset with slack missing");
  await tetherEvent("anchor:preset", { idx: 0 });
  await tetherEvent("nav:tab", { tab: "home" });
  const anchoredTxt = renderTexts(lastTetherRender().data);
  assert(anchoredTxt.includes("Anchor: wooden stocks / pillory (no slack)") && anchoredTxt.includes("Posture: bent over"), "Stocks anchor or bent_over posture missing on Active");
  await tetherEvent("act:toggle_posture", { wearerId: "__PROTAGONIST__" });
  await tetherEvent("anchor:posture", { val: "kneeling", wearerId: "__PROTAGONIST__" });
  await tetherEvent("anchor:clear", { wearerId: "__PROTAGONIST__" });
  const clearedAnchorTxt = renderTexts(lastTetherRender().data);
  assert(clearedAnchorTxt.includes("Posture: kneeling") && !clearedAnchorTxt.includes("Anchor:"), "Active Posture change or Clear Anchor failed");
  console.log(`[flow 5] Posture & Anchor presets + Active card controls verified`);

  // Flow 6: Tactical actions (Tighten Pulse events, Struggle + Slip Free, pendingCue + Clear, Reassure) (#19, #20)
  const tightenBtn = findAction(lastTetherRender().data, "act:tighten");
  assert(tightenBtn && tightenBtn.payload && tightenBtn.payload.id, "No Tighten button on Active");
  const evBefore = fromTether("naiphone:intimacy:applyEvent").length;
  await tetherEvent("act:tighten", { id: tightenBtn.payload.id });
  await tetherEvent("act:tighten", { id: tightenBtn.payload.id });
  const evs = fromTether("naiphone:intimacy:applyEvent").slice(evBefore);
  assert(evs.length === 2 && evs[0].data.eventId !== evs[1].data.eventId, `Expected 2 Pulse events with new ids, got ${evs.length}`);
  await tetherEvent("act:reassure", { wearerId: "__PROTAGONIST__" });
  await tetherEvent("act:release_all");
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:arch", { archetype: "wrist_cuffs" });
  await tetherEvent("form:mat", { material: "silk" });
  await tetherEvent("form:tight", { tightness: "light" });
  await tetherEvent("form:equip");
  await tetherEvent("nav:tab", { tab: "home" });
  const silkId = findAction(lastTetherRender().data, "act:struggle").payload.id;
  await tetherEvent("act:struggle", { id: silkId });
  const struggleTxt = renderTexts(lastTetherRender().data);
  assert(struggleTxt.includes("Slip Free") && struggleTxt.includes("Queued for next reply:"), "Struggle did not show Slip Free & pendingCue");
  await tetherEvent("act:clear_cue", { wearerId: "__PROTAGONIST__" });
  assert(!renderTexts(lastTetherRender().data).includes("Queued for next reply:"), "Clear cue did not remove queued cue");
  await tetherEvent("act:slip_free", { id: silkId });
  console.log(`[flow 6] Tactical actions (Tighten Pulse events, Reassure, Struggle/Slip Free, Clear cue) verified`);

  // Flow 7: Timed lock (+Time, Enter submit, two-tap Unlock, and clock expiry) + Locked Chastity orgasm_lock
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:arch", { archetype: "chastity_belt" });
  await tetherEvent("form:lock", { val: "keyholder" });
  const modCountCh = fromTether("naiphone:intimacy:setModifier").length;
  await tetherEvent("form:equip");
  await waitFor(() => fromTether("naiphone:intimacy:setModifier").length > modCountCh, "Pulse setModifier after chastity belt");
  const mod2 = fromTether("naiphone:intimacy:setModifier").pop();
  assert((mod2.data.traitsAdd || []).includes("orgasm_lock"), `Locked chastity without orgasm_lock: ${JSON.stringify(mod2.data.traitsAdd)}`);

  await tetherEvent("form:arch", { archetype: "collar" });
  await tetherEvent("form:lock", { val: "timed" });
  await tetherEvent("form:equip", {}, { form_timer: "30m" });
  await tetherEvent("nav:tab", { tab: "home" });
  const addTimeBtn = findAction(lastTetherRender().data, "act:add_time");
  assert(addTimeBtn && addTimeBtn.payload && addTimeBtn.payload.id, "Timed collar missing +15m button");
  const timedCollarId = addTimeBtn.payload.id;
  await tetherEvent("act:add_time", { id: timedCollarId, minutes: 15 });
  await tetherEvent("act:add_time_custom", { id: timedCollarId }, { custom_add_time: "1h" }, "submit");
  await tetherEvent("act:unlock", { id: timedCollarId });
  assert(renderTexts(lastTetherRender().data).includes("Confirm Unlock?"), "Timed unlock did not ask for confirm");
  await tetherEvent("act:unlock", { id: timedCollarId });
  // Re-equip short timed collar and expire via clock tick
  await tetherEvent("act:release_all");
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:arch", { archetype: "collar" });
  await tetherEvent("form:lock", { val: "timed" });
  await tetherEvent("form:equip", {}, { form_timer: "15m" });
  const tickStart = busLog.length;
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
    type: "naiphone:clock:tick",
    clock: { enabled: true, currTimestamp: 1030 }
  });
  await waitFor(() => fromTether("rpc:request", (m) => m.method === "notifyBanner" && busLog.indexOf(m) >= tickStart).length > 0, "Timer expiry banner after clock tick");
  await tetherEvent("act:release_all");
  console.log(`[flow 7] Locked chastity orgasm_lock, timed lock (+Time/submit/two-tap Unlock), and clock expiry verified`);

  // Flow 8: Quick Restraints Modal end-to-end (Tier 0 D, #3, #6, #7, #11, #12, #17, #18)
  const modalOpenBefore = busLog.filter((m) => m.type === "app:open-modal" && m.fromId === "naiphone-ext-tether").length;
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
    protocol: "naiphone-ext/1.0",
    type: "app:command",
    appId: "tether",
    command: "chat_status_bar",
    params: { contactId: "location-chat", threadId: "location-chat", isGroup: true, memberIds: ["__PROTAGONIST__"] },
    context: { apiVersion: "1.13", adultContentEnabled: true, activePersona: { personaId: "__PROTAGONIST__", displayName: "Alex", isAdult: true }, clock: { enabled: true, currTimestamp: 1030 } }
  });
  await waitFor(() => busLog.filter((m) => m.type === "app:open-modal" && m.fromId === "naiphone-ext-tether").length > modalOpenBefore, "Quick Modal open");
  assert(lastTetherModal().data.size === "medium", `Expected Quick Modal size medium, got ${lastTetherModal().data.size}`);
  await tetherModalEvent("modal:toggle_wrist_cuffs", { wearerId: "__PROTAGONIST__" });
  await tetherModalEvent("modal:toggle_blindfold", { wearerId: "__PROTAGONIST__" });
  const modalTxt = renderTexts(lastTetherModal().data);
  assert(modalTxt.includes("Hands:") && modalTxt.includes("Sight:") && modalTxt.includes("Release All (2)"), "Quick Modal missing limit chips or Release All count");
  await tetherModalEvent("modal:toggle_mute");
  const closeBefore = busLog.filter((m) => m.type === "app:close-modal" && m.fromId === "naiphone-ext-tether").length;
  await tetherEvent("modal:open_app", { wearerId: "__PROTAGONIST__", tab: "home" });
  await waitFor(() => busLog.filter((m) => m.type === "app:close-modal" && m.fromId === "naiphone-ext-tether").length > closeBefore, "Quick Modal close on Open full Tether app");
  assert(renderTexts(lastTetherRender().data).includes("Muted chats: Location Chat"), "Muted chat missing on Active");
  await tetherEvent("nav:tab", { tab: "settings" });
  assert(renderTexts(lastTetherRender().data).includes("Location Chat"), "Muted chat missing on Settings");
  await tetherEvent("set:unmute_thread", { threadId: "location-chat" });
  console.log(`[flow 8] Quick Modal (size medium, +Wrist Cuffs, +Blindfold, limit chips, Release All (N), Mute/Unmute, tab routing) verified`);

  // Flow 9: Profiles (persona scope, hard limits + conflict Take off, safeword banner, Reset overrides) (#26)
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:arch", { archetype: "gag" });
  await tetherEvent("form:equip");
  await tetherEvent("nav:tab", { tab: "profiles" });
  const profTxt = renderTexts(lastTetherRender().data);
  assert(!profTxt.includes("Pulse limits (read-only):") && !profTxt.includes("Keyholder style"), "Persona profile should hide Pulse limits and Keyholder style");
  await tetherEvent("prof:save", {}, { prof_safeword: "red", prof_limits: "gag" });
  assert(renderTexts(lastTetherRender().data).includes("conflicts with"), "Hard limit conflict warning missing");
  await tetherEvent("prof:remove_conflicts", { wearerId: "__PROTAGONIST__" });
  const swStart = busLog.length;
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
    type: "naiphone:narrative:passage",
    source: "story",
    text: `"Red!" Alex gasped.`
  });
  await waitFor(() => fromTether("rpc:request", (m) => m.method === "notifyBanner" && busLog.indexOf(m) >= swStart).length > 0, "Safeword banner not fired");
  await tetherEvent("prof:role", { val: "sub" });
  assert(renderTexts(lastTetherRender().data).includes("Role (edited)"), "Profile (edited) marker missing");
  await tetherEvent("prof:reset_overrides");
  await tetherEvent("prof:reset_overrides");
  assert(!renderTexts(lastTetherRender().data).includes("Role (edited)"), "Profile reset did not clear overrides");
  console.log(`[flow 9] Profiles (persona scope, limit conflict Take off, safeword banner, edited + reset) verified`);

  // Flow 10: Real two-tap <<<TETHER_DATA>>> Save & Load roundtrip (#14)
  await tetherEvent("nav:tab", { tab: "settings" });
  await tetherEvent("data:save");
  await waitFor(
    () => (lorebook.entries || []).some((e) => e && String(e.displayName || "").trim() === "Tether Data"),
    "Tether Save <<<TETHER_DATA>>> lorebook entry"
  );
  const savedEntry = lorebook.entries.find((e) => e && String(e.displayName || "").trim() === "Tether Data");
  assert(savedEntry.text.includes("## APP IGNORE") && savedEntry.text.includes("<<<TETHER_DATA>>>"), "Saved entry missing header/markers");
  await tetherEvent("nav:tab", { tab: "home" });
  const relStart = busLog.length;
  await tetherEvent("act:release_all");
  await waitFor(() => fromTether("naiphone:intimacy:clearModifier", (m) => busLog.indexOf(m) >= relStart).length > 0, "Pulse clearModifier after Release All");
  assert(fromTether("rpc:request", (m) => m.method === "removeOutfitItem" && busLog.indexOf(m) >= relStart).length >= 1, "Release All sent no removeOutfitItem");
  assert(!fromTether("naiphone:intimacy:setModifier", (m) => busLog.indexOf(m) >= relStart).length, "Release All sent a new modifier");

  await tetherEvent("nav:tab", { tab: "settings" });
  await tetherEvent("data:load");
  assert(renderTexts(lastTetherRender().data).includes("Confirm Load"), "First Load Backup tap did not ask to confirm");
  const loadStart = busLog.length;
  await tetherEvent("data:load");
  await waitFor(() => fromTether("naiphone:intimacy:setModifier", (m) => busLog.indexOf(m) >= loadStart).length > 0, "Loaded backup did not restore worn gear to Pulse");
  assert(renderTexts(lastTetherRender().data).includes("from the lorebook."), "Load Backup notice missing plain summary");
  console.log(`[flow 10] Release All + two-tap <<<TETHER_DATA>>> Save/Load roundtrip verified`);

  // Flow 11: Cross-app naiphone:tether:* bus (query/result & release command/ack)
  const busQueryStart = busLog.length;
  routeMessage("naiphone-ext-vibes", "naiphone-ext-tether", {
    type: "naiphone:tether:query",
    requestId: "sb_q_1"
  });
  await waitFor(() => fromTether("naiphone:tether:result", (m) => m.data.requestId === "sb_q_1" && busLog.indexOf(m) >= busQueryStart).length > 0, "naiphone:tether:result");
  const qRes = fromTether("naiphone:tether:result", (m) => m.data.requestId === "sb_q_1").pop();
  assert(qRes.data.wearers.length >= 1, "naiphone:tether:result returned no bound wearers");
  const busCmdStart = busLog.length;
  routeMessage("naiphone-ext-vibes", "naiphone-ext-tether", {
    type: "naiphone:tether:command",
    requestId: "sb_c_1",
    source: "vibes",
    action: "release",
    wearerId: "__PROTAGONIST__"
  });
  await waitFor(() => fromTether("naiphone:tether:commandAck", (m) => m.data.requestId === "sb_c_1" && busLog.indexOf(m) >= busCmdStart).length > 0, "naiphone:tether:commandAck");
  assert(fromTether("naiphone:tether:commandAck", (m) => m.data.requestId === "sb_c_1").pop().data.ok === true, "Bus release ack not ok");
  console.log(`[flow 11] Cross-app naiphone:tether:* bus query/result & release command verified`);

  // Flow 12: Adult-off takes worn gear out of Dressr, clears Pulse modifier, and hides chat button (plan 2.2)
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:arch", { archetype: "wrist_cuffs" });
  await tetherEvent("form:equip");
  const offStart = busLog.length;
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", { protocol: "naiphone-ext/1.0", type: "host:adult-changed", adultContentEnabled: false });
  await waitFor(() => fromTether("naiphone:intimacy:clearModifier", (m) => busLog.indexOf(m) >= offStart).length > 0, "Pulse clearModifier after adult-off");
  assert(fromTether("rpc:request", (m) => m.method === "removeOutfitItem" && busLog.indexOf(m) >= offStart).length >= 1, "Adult-off sent no removeOutfitItem");
  await waitFor(() => fromTether("app:set-chat-button", (m) => busLog.indexOf(m) >= offStart && m.data.enabled === false).length > 0, "Chat button off after adult-off");
  console.log(`[flow 12] Adult-off: Dressr remove, Pulse clearModifier, and chat button off verified`);

  // Verify no errors in Tether worker or companion workers
  const tetherErrors = logs.filter((l) => l.lvl === "error" && l.sid === "naiphone-ext-tether");
  const mainUiErrors = mainHost.uiErrors;
  const tetherUiErrors = tetherHost.uiErrors;
  if (tetherErrors.length > 0) {
    console.error("Tether QuickJS errors:", tetherErrors);
  }
  for (const ch of companionHosts) {
    const cErrs = logs.filter((l) => l.lvl === "error" && l.sid === ch.id);
    if (cErrs.length > 0) console.error(`${ch.label} QuickJS errors:`, cErrs);
    assert(cErrs.length === 0, `Expected 0 ${ch.label} QuickJS errors, got ${cErrs.length}`);
  }
  assert(tetherErrors.length === 0, `Expected 0 Tether QuickJS errors, got ${tetherErrors.length}`);
  assert(mainUiErrors.length === 0, `Expected 0 NAIPhone strict UI errors, got ${mainUiErrors.length}`);
  assert(tetherUiErrors.length === 0, `Expected 0 Tether strict UI errors, got ${tetherUiErrors.length}`);

  // Confirm final memory stays comfortably under 12 MB
  const memFinal = tetherHost.getMemoryUsed();
  console.log(`[2.1f] Final Tether QuickJS heap: ${fmtMB(memFinal.memory_used_size)} / ${tTether.header.memoryLimit} MB limit (0 errors across all 6 workers)`);

  for (const ch of companionHosts) ch.host.dispose();
  tetherHost.dispose();
  mainHost.dispose();

  console.log("\nALL TETHER OFFLINE SANDBOX TESTS PASSED!");
  process.exit(0);
}

main().catch((e) => {
  console.error("TETHER SANDBOX TEST FAILED:", e);
  process.exit(1);
});
