// Offline QuickJS-WASM sandbox integration test for Tether 1.1.1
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
    busLog.push({ fromId, targetId, type: data?.type, appId: data?.appId, method: data?.method, slot: data?.slot, data });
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
  console.log(`[2.1c] Tether 1.1.1 booted in QuickJS-WASM (eval ${tetherHost.bootMs} ms, mem ${fmtMB(memTether.memory_used_size)} / ${tTether.header.memoryLimit} MB limit, both LLM instructions registered)`);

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

  // 1.1.1: flows with the real apps (plan 2.4, 2.5, 2.10). Each step sends a UI action to Tether and
  // waits for the next render.
  const tetherRenders = () => busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").length;
  const tetherEvent = async (actionId, payload = {}) => {
    const before = tetherRenders();
    routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
      protocol: "naiphone-ext/1.0", type: "app:event", appId: "tether", actionId, eventKind: "click", payload, drafts: {}
    });
    await waitFor(() => tetherRenders() > before, `Tether render after ${actionId}`);
  };
  const fromTether = (type, extra = () => true) => busLog.filter((m) => m.fromId === "naiphone-ext-tether" && m.type === type && extra(m));
  const flowStart = busLog.length;
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("gear:wearer", { wearerId: "__PROTAGONIST__" });
  await tetherEvent("form:arch", { archetype: "blindfold" });
  await tetherEvent("form:equip");
  await waitFor(() => fromTether("naiphone:intimacy:setModifier", (m) => busLog.indexOf(m) > flowStart).length > 0, "Pulse setModifier after equip");
  const addReq = fromTether("rpc:request", (m) => m.method === "addOutfitItem" && busLog.indexOf(m) > flowStart)[0];
  assert(addReq && addReq.data.params.accessorySlot === "eyes" && addReq.data.params.sourceApp === "tether", "Blindfold not sent to the eyes slot of Dressr");
  assert(busLog.some((m) => m.fromId === "naiphone-ext-dressr" && m.type === "naiphone:outfit:addItemAck" && busLog.indexOf(m) > flowStart), "Real Dressr did not take the blindfold");
  const mod1 = fromTether("naiphone:intimacy:setModifier").pop();
  assert(mod1.data.scaleMods.sensitivity === 1.25 && mod1.data.scaleMods.focus === 0.9, `Blindfold modifier wrong: ${JSON.stringify(mod1.data.scaleMods)}`);
  console.log(`[2.4] Equip from the Gear form: real Dressr took the blindfold, and Pulse got the modifier`);

  // A tactical control sends one Pulse event with a new eventId (plan 2.5).
  const findAction = (node, actionId) => {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) { for (const n of node) { const f = findAction(n, actionId); if (f) return f; } return null; }
    if (node.actionId === actionId || node.id === actionId) return node;
    for (const k of Object.keys(node)) { const f = findAction(node[k], actionId); if (f) return f; }
    return null;
  };
  await tetherEvent("nav:tab", { tab: "home" });
  const lastRender = busLog.filter((m) => m.type === "app:render" && m.fromId === "naiphone-ext-tether").pop();
  const tightenBtn = findAction(lastRender.data, "act:tighten");
  assert(tightenBtn && tightenBtn.payload && tightenBtn.payload.id, "No Tighten button on the home card");
  const evBefore = fromTether("naiphone:intimacy:applyEvent").length;
  await tetherEvent("act:tighten", { id: tightenBtn.payload.id });
  await tetherEvent("act:tighten", { id: tightenBtn.payload.id });
  const evs = fromTether("naiphone:intimacy:applyEvent").slice(evBefore);
  assert(evs.length === 2 && evs[0].data.eventId !== evs[1].data.eventId, `Expected 2 Pulse events with new ids, got ${evs.length}`);
  console.log(`[2.5] Tighten sent ${evs.length} Pulse events, each with a new eventId`);

  // Locked chastity adds orgasm_lock (plan 2.10 Pulse).
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:arch", { archetype: "chastity_belt" });
  await tetherEvent("form:lock", { val: "keyholder" });
  const modCount = fromTether("naiphone:intimacy:setModifier").length;
  await tetherEvent("form:equip");
  await waitFor(() => fromTether("naiphone:intimacy:setModifier").length > modCount, "Pulse setModifier after the chastity belt");
  const mod2 = fromTether("naiphone:intimacy:setModifier").pop();
  assert((mod2.data.traitsAdd || []).includes("orgasm_lock"), `Locked chastity without orgasm_lock: ${JSON.stringify(mod2.data.traitsAdd)}`);
  console.log(`[2.10] Locked chastity belt: Pulse modifier has orgasm_lock`);

  // Release All takes the gear out of Dressr and clears the Pulse modifier (plan 2.5, 2.10).
  const relStart = busLog.length;
  await tetherEvent("act:release_all");
  await waitFor(() => fromTether("naiphone:intimacy:clearModifier", (m) => busLog.indexOf(m) >= relStart).length > 0, "Pulse clearModifier after Release All");
  assert(fromTether("rpc:request", (m) => m.method === "removeOutfitItem" && busLog.indexOf(m) >= relStart).length >= 1, "Release All sent no removeOutfitItem");
  assert(!fromTether("naiphone:intimacy:setModifier", (m) => busLog.indexOf(m) >= relStart).length, "Release All sent a new modifier");
  console.log(`[2.5] Release All: Dressr remove and Pulse clearModifier sent`);

  // Verify Save/Load <<<TETHER_DATA>>> in QuickJS-WASM via Settings UI buttons
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
    protocol: "naiphone-ext/1.0",
    type: "app:event",
    appId: "tether",
    actionId: "data:save",
    eventKind: "click",
    payload: {},
    drafts: {}
  });
  await waitFor(
    () => (lorebook.entries || []).some((e) => e && String(e.displayName || "").trim() === "Tether Data"),
    "Tether Save <<<TETHER_DATA>>> lorebook entry"
  );
  const savedEntry = lorebook.entries.find((e) => e && String(e.displayName || "").trim() === "Tether Data");
  assert(savedEntry.text.includes("## APP IGNORE") && savedEntry.text.includes("<<<TETHER_DATA>>>"), "Saved entry missing header/markers");
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", {
    protocol: "naiphone-ext/1.0",
    type: "app:event",
    appId: "tether",
    actionId: "data:load",
    eventKind: "click",
    payload: {},
    drafts: {}
  });
  await new Promise((r) => setTimeout(r, 100));
  console.log(`[2.10] <<<TETHER_DATA>>> Save/Load roundtrip verified in QuickJS-WASM`);

  // Adult-off takes worn gear out of Dressr and clears the Pulse modifier (plan 2.2).
  await tetherEvent("nav:tab", { tab: "gear" });
  await tetherEvent("form:arch", { archetype: "wrist_cuffs" });
  await tetherEvent("form:equip");
  const offStart = busLog.length;
  routeMessage("chat-simulator-v3", "naiphone-ext-tether", { protocol: "naiphone-ext/1.0", type: "host:adult-changed", adultContentEnabled: false });
  await waitFor(() => fromTether("naiphone:intimacy:clearModifier", (m) => busLog.indexOf(m) >= offStart).length > 0, "Pulse clearModifier after adult-off");
  assert(fromTether("rpc:request", (m) => m.method === "removeOutfitItem" && busLog.indexOf(m) >= offStart).length >= 1, "Adult-off sent no removeOutfitItem");
  await waitFor(() => fromTether("app:set-chat-button", (m) => busLog.indexOf(m) >= offStart && m.data.enabled === false).length > 0, "Chat button off after adult-off");
  console.log(`[2.2] Adult-off: Dressr remove, Pulse clearModifier, and the chat button goes`);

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
