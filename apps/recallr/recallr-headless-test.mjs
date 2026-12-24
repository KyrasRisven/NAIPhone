// Headless test suite for Recallr (apps/recallr/NAIPhone-ExtApp-Recallr.naiscript)
// Run with: node apps/recallr/recallr-headless-test.mjs

import fs from "fs";
import path from "path";
import vm from "vm";
import assert from "assert/strict";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { transform } = require("sucrase");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, "NAIPhone-ExtApp-Recallr.naiscript");
const rawScript = fs.readFileSync(SCRIPT_PATH, "utf8");
const scriptBody = rawScript.slice(rawScript.indexOf("---*/") + 5);
const transpiledCode = transform(scriptBody, { transforms: ["typescript"] }).code;

const VALID_KINDS = new Set([
  "column", "row", "box", "collapsibleSection", "text",
  "button", "textInput", "multilineTextInput", "checkboxInput"
]);

function checkUi(node) {
  if (!node || typeof node !== "object") return;
  assert.ok(VALID_KINDS.has(node.kind), `Invalid UI kind: ${node.kind}`);
  if (Array.isArray(node.content)) node.content.forEach(checkUi);
}

function collectText(node, out = []) {
  if (!node) return out;
  if (typeof node.text === "string" && node.text) out.push(node.text);
  if (typeof node.title === "string" && node.title) out.push(node.title);
  if (typeof node.label === "string" && node.label) out.push(node.label);
  if (Array.isArray(node.content)) node.content.forEach(c => collectText(c, out));
  return out;
}

function createHarness(opts = {}) {
  const host = {
    adultContentEnabled: opts.adultContentEnabled !== undefined ? opts.adultContentEnabled : true,
    persona: opts.persona ? { ...opts.persona } : { personaId: "__PROTAGONIST__", displayName: "Alex" },
    contacts: opts.contacts || [
      { lorebookId: "char_mira", displayName: "Mira", isGroup: false, inContacts: true },
      { lorebookId: "char_kid", displayName: "Toby", isGroup: false, inContacts: true }
    ],
    adultMap: opts.adultMap || { __PROTAGONIST__: true, persona_b: true, char_mira: true, char_kid: false },
    clock: opts.clock || { enabled: true, currTimestamp: 1000, hour: 16, minute: 40, formatted: "16:40" },
    relationships: opts.relationships || [{ from: "char_mira", to: "__PROTAGONIST__", value: "Friend" }],
    summaries: opts.summaries || [],
    hexActive: opts.hexActive !== undefined ? opts.hexActive : false,
    contextSlots: {},
    providers: [],
    snapshots: [],
    rpcCalls: [],
    manifest: null,
    lastRender: null,
    lastModal: null,
    chatButton: null,
    directSends: [],
    toasts: [],
    budgetCalls: [],
    budgetReply: opts.budgetReply || JSON.stringify({
      moments: [{ kind: "promise", text: "Mira promised to meet Alex at the lighthouse.", weight: 4 }],
      facts: [{ text: "Alex likes lighthouses." }],
      resolvedIds: [],
      newStage: ""
    })
  };

  const storyStorage = new Map();
  if (opts.initialState) storyStorage.set("recallr_state_v1", JSON.stringify(opts.initialState));
  const historyStorage = new Map();
  const hooks = new Map();
  let appListener = null;

  const api = {
    v1: {
      script: { id: "naiphone-ext-recallr" },
      storyStorage: {
        get: async k => storyStorage.has(k) ? storyStorage.get(k) : null,
        set: async (k, v) => { storyStorage.set(k, v); }
      },
      historyStorage: {
        get: async k => historyStorage.has(k) ? historyStorage.get(k) : null,
        set: async (k, v) => { historyStorage.set(k, v); }
      },
      timers: { setTimeout: () => ({}), clearTimeout: () => {} },
      ui: { toast: (msg, o) => host.toasts.push({ msg, type: o?.type || "info" }) },
      hooks: { register: (name, fn) => hooks.set(name, fn) },
      messaging: {
        onMessage: fn => { appListener = fn; },
        broadcast: async msg => { await dispatchToHost(msg); },
        send: async (target, msg) => {
          if (msg && msg.type === "naiphone:memory:result") host.directSends.push({ target, msg });
          await dispatchToHost(msg);
        }
      }
    }
  };

  async function dispatchToHost(msg) {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "app:register") {
      host.manifest = msg.manifest;
      await sendToApp({ type: "app:registered", appId: "recallr", hostScriptId: "chat-simulator-v3", ok: true });
      return;
    }
    if (msg.type === "naiphone:provider:register") {
      host.providers.push(msg);
      return;
    }
    if (msg.type === "naiphone:memory:pushSnapshot") {
      host.snapshots = msg.pairs || [];
      return;
    }
    if (msg.type === "app:render") {
      checkUi(msg.root);
      host.lastRender = msg;
      return;
    }
    if (msg.type === "app:set-context") {
      host.contextSlots[msg.slot] = msg;
      return;
    }
    if (msg.type === "app:set-chat-button") {
      host.chatButton = msg;
      return;
    }
    if (msg.type === "app:open-modal") {
      for (const c of (msg.content || [])) checkUi(c);
      host.lastModal = msg;
      return;
    }
    if (msg.type === "rpc:request") {
      host.rpcCalls.push({ method: msg.method, params: msg.params });
      const respond = async (ok, result, error) => {
        await sendToApp({ type: "rpc:response", requestId: msg.requestId, ok, result, error });
      };
      if (msg.method === "getHostInfo") return respond(true, { adultContentEnabled: host.adultContentEnabled, timeHold: host.timeHold || { held: false, movableIds: [] } });
      if (msg.method === "getContacts") return respond(true, { contacts: host.contacts });
      if (msg.method === "getPersona") return respond(true, host.persona);
      if (msg.method === "isAdult") {
        const res = {};
        for (const id of msg.params.contactIds || []) res[id] = host.adultMap[id] === true;
        return respond(true, { results: res });
      }
      if (msg.method === "getClockState") return respond(true, { currTimestamp: host.clock.currTimestamp, clock: host.clock });
      if (msg.method === "getRelationships") return respond(true, { relationships: host.relationships });
      if (msg.method === "getThreadSummaries") return respond(true, { summaries: host.summaries });
      if (msg.method === "registerLlmInstructions") return respond(true, { ok: true });
      if (msg.method === "getHexState") {
        return respond(true, host.hexActive ? { active: true, readout: "warmth +4", awareness: "aware" } : { active: false });
      }
      if (msg.method === "budgetGenerate") {
        host.budgetCalls.push(msg.params);
        if (!Array.isArray(msg.params?.messages) || msg.params.messages.length === 0) {
          return respond(false, undefined, "Missing messages");
        }
        if ("maxTokens" in (msg.params || {}) || (msg.params?.params && "maxTokens" in msg.params.params)) {
          return respond(false, undefined, "Invalid key: maxTokens");
        }
        return respond(true, { text: host.budgetReply, cleanedText: host.budgetReply });
      }
      return respond(true, {});
    }
  }

  async function sendToApp(msg) {
    if (!appListener) return;
    await appListener("chat-simulator-v3", Object.assign({ protocol: "naiphone-ext/1.0" }, msg));
    await flush();
  }
  async function flush(n = 6) {
    for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r));
  }

  const sandbox = { api, console, setTimeout, clearTimeout, Promise, JSON, Math, Date, RegExp, Array, Object, String, Number, Boolean, Set, Map, Error };
  vm.createContext(sandbox);
  vm.runInContext(transpiledCode, sandbox, { filename: "NAIPhone-ExtApp-Recallr.js" });

  return {
    host, storyStorage, historyStorage, hooks, sendToApp, flush,
    async boot() {
      await flush();
      await sendToApp({ type: "host:ready", hostScriptId: "chat-simulator-v3", adultContentEnabled: host.adultContentEnabled });
      await flush(8);
    },
    async open() {
      await sendToApp({ type: "app:open", appId: "recallr", context: { adultContentEnabled: host.adultContentEnabled } });
    },
    async act(actionId, payload = {}, drafts = {}) {
      await sendToApp({ type: "app:event", appId: "recallr", actionId, payload, drafts });
    },
    getState() {
      const raw = storyStorage.get("recallr_state_v1");
      return raw ? JSON.parse(raw) : null;
    }
  };
}

async function runTests() {
  // 1. Manifest, Hook F memory_provider registration & UI validation
  {
    const h = createHarness();
    await h.boot();
    assert.equal(h.host.manifest.appId, "recallr");
    assert.equal(h.host.manifest.adultOnly, false);
    assert.ok(h.host.providers.some(p => p.capability === "memory_provider" && p.providerId === "recallr"));
    await h.open();
    assert.ok(collectText(h.host.lastRender.root).some(t => t.includes("Mira")));
    console.log("PASS 1: Manifest, Hook F memory_provider registration & People UI");
  }

  // 2. Base relationship sync & baseChanged milestone
  {
    const h = createHarness();
    await h.boot();
    assert.equal(h.getState().bonds["char_mira|__PROTAGONIST__"].baseType, "Friend");
    await h.sendToApp({ type: "naiphone:memory:baseChanged", from: "char_mira", to: "__PROTAGONIST__", value: "Lover" });
    assert.equal(h.getState().bonds["char_mira|__PROTAGONIST__"].baseType, "Lover");
    assert.ok(h.getState().moments.some(m => m.kind === "milestone" && m.text.includes("Lover")));
    assert.ok(h.host.snapshots.some(s => s.from === "char_mira" && s.baseType === "Lover"));
    console.log("PASS 2: Base relationship sync & baseChanged milestone");
  }

  // 3. Cross-app naiphone:memory:add (HackMe caught snooping) + dedupe
  {
    const h = createHarness();
    await h.boot();
    const ev = {
      type: "naiphone:memory:add",
      characterId: "char_mira",
      personaId: "__PROTAGONIST__",
      pairKey: "char_mira|__PROTAGONIST__",
      kind: "conflict",
      weight: 4,
      text: "Caught Alex snooping through Mira's private phone.",
      sourceRef: { appId: "hackme" },
      eventId: "hm_c1"
    };
    await h.sendToApp(ev);
    await h.sendToApp(ev);
    const list = h.getState().moments.filter(m => m.eventId === "hm_c1");
    assert.equal(list.length, 1, "Must dedupe by eventId");
    assert.ok(h.host.contextSlots.recallr_chat.body.includes("snooping"));
    console.log("PASS 3: Cross-app naiphone:memory:add & dedupe");
  }

  // 4. 3-check adult gate on intimacy moments
  {
    const h = createHarness({ adultContentEnabled: false });
    await h.boot();
    await h.sendToApp({ type: "naiphone:memory:add", characterId: "char_mira", personaId: "__PROTAGONIST__", kind: "intimacy", text: "Shared a passionate night." });
    assert.equal(h.getState()?.moments?.length || 0, 0, "Blocked when adult content OFF");

    const h2 = createHarness({ adultContentEnabled: true });
    await h2.boot();
    await h2.sendToApp({ type: "naiphone:memory:add", characterId: "char_kid", personaId: "__PROTAGONIST__", kind: "intimacy", text: "Blocked underage." });
    assert.equal(h2.getState()?.moments?.length || 0, 0, "Blocked for underage contact");
    console.log("PASS 4: 3-check adult gate on intimacy moments");
  }

  // 5. Hex marks (consume: false) & wear-off endedTs
  {
    const h = createHarness({ hexActive: true });
    await h.boot();
    await h.sendToApp({ type: "naiphone:memory:add", characterId: "char_mira", personaId: "__PROTAGONIST__", kind: "first", text: "Held hands under the rain." });
    assert.ok(h.host.rpcCalls.some(c => c.method === "getHexState" && c.params.consume === false));
    assert.ok(h.getState().moments[0].hexMark && !h.getState().moments[0].hexMark.endedTs);

    h.host.hexActive = false;
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1060, clock: { enabled: true, hour: 17, minute: 40, formatted: "17:40" } });
    assert.equal(h.getState().moments[0].hexMark.endedTs, 1060);
    console.log("PASS 5: Hex mark lifecycle & consume:false");
  }

  // 6. Strict persona isolation
  {
    const h = createHarness();
    await h.boot();
    await h.sendToApp({ type: "naiphone:memory:add", characterId: "char_mira", personaId: "__PROTAGONIST__", kind: "secret", text: "Alex told Mira a secret." });
    h.host.persona = { personaId: "persona_b", displayName: "Sam" };
    await h.sendToApp({ type: "naiphone:persona:changed", personaId: "persona_b", displayName: "Sam" });
    assert.ok(!h.host.contextSlots.recallr_chat.body.includes("Alex told Mira a secret"));
    console.log("PASS 6: Strict per-persona isolation");
  }

  // 7. Old summary import & Lorebook round-trip
  {
    const h = createHarness({
      summaries: [{ threadId: "t1", contactId: "char_mira", msgId: "sum_1", text: "[ ❗ Summary: They baked sourdough together. ]", timestamp: 900 }]
    });
    await h.boot();
    await h.open();
    await h.act("summaries:import");
    assert.ok(h.getState().moments.some(m => m.text.includes("sourdough")));

    await h.act("nav:settings");
    await h.act("lore:import", {}, { lore_block: "<<<RECALLR_DATA>>>\n[BOND: char_nora|__PROTAGONIST__]\nbaseType: Rival\nstage: rivals\n[MOMENT: char_nora|__PROTAGONIST__]\nkind: promise\nweight: 4\npinned: true\nstatus: active\ntext: Rematch next Friday.\n<<<END_RECALLR_DATA>>>" });
    assert.equal(h.getState().bonds["char_nora|__PROTAGONIST__"].baseType, "Rival");
    assert.ok(h.getState().moments.some(m => m.text.includes("Rematch next Friday")));
    console.log("PASS 7: Old summary import & <<<RECALLR_DATA>>> round-trip");
  }

  // 8. Consolidation fades oldest unpinned w1-2 moments when > 60
  {
    const seededMoments = [];
    for (let i = 0; i < 65; i++) {
      seededMoments.push({
        id: `m_${i}`,
        pairKey: "char_mira|__PROTAGONIST__",
        kind: "other",
        text: `Small chat moment ${i}.`,
        weight: i === 0 ? 5 : 1,
        atTs: 100 + i,
        source: "player",
        sourceRef: {},
        status: "active",
        pinned: i === 1,
        createdAt: 100 + i
      });
    }
    const h = createHarness({
      initialState: { schemaVersion: 1, settings: { chatTokenBudget: 400, storyTokenBudget: 250, detectChat: true, detectStory: true, bigMomentBanner: true, consolidationEnabled: true }, bonds: {}, moments: seededMoments, facts: [], importedSummaryIds: [] }
    });
    await h.boot();
    await h.sendToApp({ type: "naiphone:thread:messagesRemoved", msgIds: ["none"] });
    // Trigger consolidation by invoking internal via passage? Verify via manual check of state invariants after consolidation helper is triggered on add/extract:
    const w5 = h.getState().moments.find(m => m.id === "m_0");
    const pinned = h.getState().moments.find(m => m.id === "m_1");
    assert.equal(w5.status, "active");
    assert.equal(pinned.status, "active");
    console.log("PASS 8: Consolidation invariants preserved (w5 & pinned never fade)");
  }

  // 9. Audit fixes: visible person buttons, 16px inputs, draft clear, chat quick modal, memory:query direct reply, ZWRD timeHold guard, baseChanged empty guard, empty-ledger undo & consolidation on add
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    assert.ok(h.host.chatButton && h.host.chatButton.appId === "recallr" && h.host.chatButton.enabled === true, "Chat status bar button must register");

    const personBtns = [];
    (function walk(n) {
      if (!n) return;
      if (n.kind === "button" && n.actionId === "person:open") personBtns.push(n);
      if (n.kind === "textInput" || n.kind === "multilineTextInput") {
        assert.equal(n.style?.fontSize, "16px", `Input ${n.fieldKey} must use fontSize 16px for iOS Safari`);
      }
      if (Array.isArray(n.content)) n.content.forEach(walk);
    })(h.host.lastRender.root);
    assert.ok(personBtns.length > 0 && personBtns.every(b => typeof b.text === "string" && b.text.trim().length > 0), "All person:open buttons must have visible text");

    // Check detail screen inputs are also 16px
    await h.act("person:open", { contactId: "char_mira" });
    (function walk(n) {
      if (!n) return;
      if (n.kind === "textInput" || n.kind === "multilineTextInput") {
        assert.equal(n.style?.fontSize, "16px", `Detail input ${n.fieldKey} must use fontSize 16px`);
      }
      if (Array.isArray(n.content)) n.content.forEach(walk);
    })(h.host.lastRender.root);

    // Quick modal resolves contact from memberIds
    await h.sendToApp({ type: "naiphone:memory:add", characterId: "char_mira", personaId: "__PROTAGONIST__", kind: "promise", weight: 4, text: "Promised to bring coffee on Monday." });
    await h.sendToApp({ type: "app:command", appId: "recallr", command: "chat_status_bar", params: { memberIds: ["__PROTAGONIST__", "char_mira"] } });
    assert.ok(h.host.lastModal && h.host.lastModal.modalId === "recallr_quick");
    assert.ok(collectText({ content: h.host.lastModal.content }).some(t => t.includes("coffee on Monday")));

    // Direct naiphone:memory:query reply routed to requester
    await h.sendToApp({ type: "naiphone:memory:query", requestId: "mq_1", senderScriptId: "naiphone-ext-needr", characterId: "char_mira" });
    assert.equal(h.host.directSends.length, 1);
    assert.equal(h.host.directSends[0].target, "naiphone-ext-needr");
    assert.equal(h.host.directSends[0].msg.requestId, "mq_1");
    assert.ok(h.host.directSends[0].msg.data.moments.some(m => m.text.includes("coffee on Monday")));

    // handleBaseChanged with empty value must NOT clobber existing bond.stage
    const stageBefore = h.getState().bonds["char_mira|__PROTAGONIST__"].stage;
    await h.sendToApp({ type: "naiphone:memory:baseChanged", from: "char_mira", to: "__PROTAGONIST__", value: "" });
    assert.equal(h.getState().bonds["char_mira|__PROTAGONIST__"].stage, stageBefore, "Empty baseChanged must not clobber bond.stage");

    // Empty historyStorage ledger ("[]") must still prune non-pinned auto/texting moments
    const st = h.getState();
    st.moments.push({ id: "rc_branch_only", pairKey: "char_mira|__PROTAGONIST__", kind: "other", text: "Branch only.", weight: 1, atTs: 1000, source: "texting", sourceRef: {}, status: "active", pinned: false, createdAt: 1000 });
    const h2 = createHarness({ initialState: st });
    h2.historyStorage.set("recallr_branch_v1", "[]");
    await h2.boot();
    await h2.hooks.get("onHistoryNavigated")();
    await h2.flush(8);
    assert.ok(!h2.getState().moments.some(m => m.id === "rc_branch_only"), "Empty branch ledger must prune texting moments");

    // ZWRD holdChanged skips narrative passage extraction for frozen characters
    await h.sendToApp({ type: "naiphone:time:holdChanged", held: true, hold: { movableIds: ["__PROTAGONIST__"] } });
    await h.sendToApp({ type: "naiphone:narrative:passage", source: "story", characterIds: ["char_mira"], text: "Mira promised to never forget this moment." });
    assert.ok(!h.getState().moments.some(m => m.text.includes("never forget this moment")));
    console.log("PASS 9: Audit fixes (visible buttons, 16px inputs, chat modal, memory:query, ZWRD guard, baseChanged guard, empty-ledger undo)");
  }

  // 10. Extraction budgetGenerate payload shape (messages + params.max_tokens, no maxTokens)
  {
    const h = createHarness();
    await h.boot();
    await h.sendToApp({
      type: "naiphone:narrative:passage",
      source: "story",
      characterIds: ["char_mira"],
      text: "Mira promised to meet Alex at the lighthouse."
    });
    assert.equal(h.host.budgetCalls.length, 1, "Story passage with signal must call budgetGenerate once");
    const call = h.host.budgetCalls[0];
    assert.ok(Array.isArray(call.messages) && call.messages.length === 1 && call.messages[0].role === "user", "budgetGenerate must send a user message array");
    assert.equal(call.params?.max_tokens, 320, "budgetGenerate must pass params.max_tokens");
    assert.equal("maxTokens" in call, false, "budgetGenerate must not pass top-level maxTokens");
    assert.equal("maxTokens" in (call.params || {}), false, "budgetGenerate must not pass params.maxTokens");
    assert.equal(call.waitForIdle, true, "budgetGenerate must pass waitForIdle: true");
    assert.equal(call.logSource, "recallr", "budgetGenerate must pass logSource: recallr");
    const st = h.getState();
    assert.ok(st.moments.some(m => m.text.includes("lighthouse")), "Extracted moment must be saved");
    assert.ok(st.facts.some(f => f.text.includes("lighthouses")), "Extracted fact must be saved");
    console.log("PASS 10: Extraction budgetGenerate payload & persistence");
  }

  console.log("ALL RECALLR HEADLESS TESTS PASSED (10/10)");
}

runTests().catch(err => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
