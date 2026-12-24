// Headless test suite for Tether 1.2.0 (apps/tether/NAIPhone-ExtApp-Tether.naiscript)
// Run with: node apps/tether/tether-headless-test.mjs

import fs from "fs";
import path from "path";
import vm from "vm";
import assert from "assert/strict";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { transform } = require("sucrase");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TETHER_PATH = path.join(__dirname, "NAIPhone-ExtApp-Tether.naiscript");
const rawScript = fs.readFileSync(TETHER_PATH, "utf8");
const scriptBody = rawScript.slice(rawScript.indexOf("---*/") + 5);
const transpiledCode = transform(scriptBody, { transforms: ["typescript"] }).code;

// ============================================================================
// Static QuickJS & file checks
// ============================================================================

assert.ok(!rawScript.includes("\r\n"), "Script must use LF line endings only (no CRLF)");
assert.ok(Buffer.byteLength(rawScript, "utf8") < 2 * 1024 * 1024, "Script must be under 2 MB");
assert.ok(!/\\p\{/.test(rawScript), "No Unicode property escapes (\\p{...}) allowed in QuickJS");
// Check regex literals for /u flag (naive scan ignoring comments/strings)
const regexUFlag = /\/(?:\\.|[^\/\r\n])+\/[gimsuy]*u[gimsuy]*/g;
const uHits = [];
for (const line of scriptBody.split("\n")) {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
  const m = line.match(regexUFlag);
  if (m) uHits.push(trimmed);
}
assert.equal(uHits.length, 0, `No /u regex flags allowed in QuickJS: ${uHits.join(" | ")}`);
// Check keyword-without-space bugs like typeof(x)
const kwNoSpace = /(?<!\.)\b(?:typeof|delete|void)\(/g;
assert.ok(!kwNoSpace.test(scriptBody), "Keep a space after keywords (typeof (x), not typeof(x))");

// ============================================================================
// UI validation helpers (matches apps/vibes/vibes-headless-test.mjs)
// ============================================================================

const INPUT_FIELDS = {
  numberInput: ["label", "fieldKey", "initialValue", "placeholder", "disabled", "immediate", "changeActionId", "submitActionId", "changePayload", "style", "id", "kind"],
  sliderInput: ["label", "fieldKey", "initialValue", "min", "max", "step", "disabled", "immediate", "changeActionId", "changePayload", "payload", "style", "id", "kind"]
};

function checkUi(node) {
  if (!node || typeof node !== "object") return;
  const allowed = INPUT_FIELDS[node.kind];
  if (allowed) {
    for (const k of Object.keys(node)) {
      assert.ok(allowed.includes(k), `${node.kind} has unknown field "${k}"`);
    }
  }
  if (node.kind === "sliderInput" && node.changeActionId) {
    assert.equal(node.immediate, true, "sliderInput with changeActionId requires immediate: true");
  }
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

function threadIdFor(personaId, contactId, isGroup) {
  return isGroup ? contactId : [personaId, contactId].sort().join("_");
}

// ============================================================================
// Mock host harness
// ============================================================================

function createHarness(opts = {}) {
  const host = {
    apiVersion: opts.apiVersion || "1.13",
    adultContentEnabled: opts.adultContentEnabled !== undefined ? opts.adultContentEnabled : true,
    persona: opts.persona || { personaId: "__PROTAGONIST__", displayName: "Alex", isAdult: true },
    contacts: opts.contacts ? JSON.parse(JSON.stringify(opts.contacts)) : [
      { lorebookId: "char_mira", displayName: "Mira", isGroup: false, inContacts: true, isAdult: true },
      { lorebookId: "char_nora", displayName: "Nora", isGroup: false, inContacts: true, isAdult: true },
      { lorebookId: "char_kid", displayName: "Toby", isGroup: false, inContacts: true, isAdult: false },
      { lorebookId: "grp_adults", displayName: "Adults Group", isGroup: true, memberIds: ["__PROTAGONIST__", "char_mira", "char_nora"] },
      { lorebookId: "grp_mixed", displayName: "Mixed Group", isGroup: true, memberIds: ["__PROTAGONIST__", "char_mira", "char_kid"] },
      { lorebookId: "location-chat", displayName: "Location Chat", isGroup: true, memberIds: ["__PROTAGONIST__", "char_mira"] }
    ],
    adultMap: opts.adultMap ? { ...opts.adultMap } : {
      __PROTAGONIST__: true,
      persona_b: true,
      char_mira: true,
      char_nora: true,
      char_kid: false
    },
    clock: opts.clock ? { ...opts.clock } : { enabled: true, currTimestamp: 1000 },
    loreEntries: opts.loreEntries ? JSON.parse(JSON.stringify(opts.loreEntries)) : [],
    budgetReply: opts.budgetReply !== undefined ? opts.budgetReply : JSON.stringify({ accepted: true, reply: "Okay." }),
    budgetCalls: 0,
    registeredInstructions: null,
    manifest: null,
    contextSlots: {},
    chatButton: null,
    lastRender: null,
    modals: {},
    banners: [],
    rewriteReady: [],
    channelReady: [],
    broadcasts: [],
    activeTimers: new Map(),
    clearedTimerIds: [],
    // 1.1.1: a test can hold the AI reply (holdBudget) and answer it later with releaseBudget().
    holdBudget: false,
    heldBudget: [],
    // 1.1.1: ids for which isAdult gives no answer, every RPC call, and a custom Dressr reply.
    adultNoAnswer: new Set(opts.adultNoAnswer || []),
    rpcCalls: [],
    outfitReply: null,
    // 1.1.1: a mock Pulse that answers each query at once, as the real Pulse does. pulseOn() turns it on.
    pulseAutoAnswer: false
  };

  const storyStorage = new Map();
  const historyStorage = new Map();
  const hooks = new Map();
  let appListener = null;
  let timerSeq = 1;
  let fakeNowMs = opts.startNowMs || 1700000000000;

  if (opts.initialState) storyStorage.set("tether_state_v1", JSON.stringify(opts.initialState));
  if (opts.initialHistoryHashes) historyStorage.set("tether_passages_v1", opts.initialHistoryHashes.slice());

  const api = {
    v1: {
      script: { id: "naiphone-ext-tether" },
      storyStorage: {
        async get(k) { return storyStorage.get(k) ?? null; },
        async set(k, v) { storyStorage.set(k, v); }
      },
      historyStorage: {
        async get(k) { return historyStorage.get(k) ?? null; },
        async set(k, v) { historyStorage.set(k, v); }
      },
      timers: {
        // Matches NovelAI: setTimeout returns Promise<number>!
        setTimeout(fn, ms) {
          const id = timerSeq++;
          host.activeTimers.set(id, { fn, ms });
          return Promise.resolve(id);
        },
        clearTimeout(id) {
          host.clearedTimerIds.push(id);
          host.activeTimers.delete(id);
        }
      },
      hooks: {
        register(name, fn) { hooks.set(name, fn); }
      },
      messaging: {
        onMessage(fn) { appListener = fn; },
        async broadcast(msg) { host.broadcasts.push(msg); handleOutbound(msg); },
        async send(_target, msg) { handleOutbound(msg); }
      }
    }
  };

  function deliver(msg) {
    if (!appListener) return;
    appListener("host-script", { protocol: "naiphone-ext/1.0", senderScriptId: "host-script", ...msg });
  }

  let hostDrafts = {};
  let hostFieldInits = {};
  function syncHostDraftsFromNode(node) {
    if (!node || typeof node !== "object") return;
    if ((node.kind === "textInput" || node.kind === "multilineTextInput") && node.fieldKey) {
      const fk = node.fieldKey;
      let initVal = node.initialValue !== undefined ? String(node.initialValue) : (hostDrafts[fk] !== undefined ? String(hostDrafts[fk]) : "");
      let typedKept = false;
      if (node.keepTyped === true && node.initialValue !== undefined) {
        typedKept = hostFieldInits[fk] === initVal && typeof hostDrafts[fk] === "string";
        hostFieldInits[fk] = initVal;
        if (typedKept) initVal = hostDrafts[fk];
      }
      if (!typedKept && (node.initialValue !== undefined || hostDrafts[fk] === undefined)) {
        hostDrafts[fk] = initVal;
      }
    }
    if (Array.isArray(node.content)) node.content.forEach(syncHostDraftsFromNode);
  }

  function handleOutbound(msg) {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "app:register") host.manifest = msg.manifest;
    else if (msg.type === "app:set-context") host.contextSlots[msg.slot || "default"] = msg;
    else if (msg.type === "app:set-chat-button") host.chatButton = msg;
    else if (msg.type === "app:render") {
      if (msg.initialDrafts && typeof msg.initialDrafts === "object") {
        Object.assign(hostDrafts, msg.initialDrafts);
      }
      if (msg.resetDrafts === true) {
        hostFieldInits = {};
        hostDrafts = (msg.initialDrafts && typeof msg.initialDrafts === "object") ? { ...msg.initialDrafts } : {};
      }
      host.lastRender = msg;
      if (msg.root) { checkUi(msg.root); syncHostDraftsFromNode(msg.root); }
      if (Array.isArray(msg.roots)) msg.roots.forEach(r => { checkUi(r); syncHostDraftsFromNode(r); });
    } else if (msg.type === "app:open-modal") {
      host.modals[msg.modalId || "default"] = msg;
      if (Array.isArray(msg.content)) msg.content.forEach(checkUi);
    } else if (msg.type === "app:update-modal") {
      const mid = msg.modalId || "default";
      host.modals[mid] = { ...(host.modals[mid] || {}), ...msg };
      if (Array.isArray(msg.content)) msg.content.forEach(checkUi);
    } else if (msg.type === "app:close-modal") {
      delete host.modals[msg.modalId || "default"];
    } else if (msg.type === "naiphone:thread:channelChangedReady") {
      host.channelReady.push(msg.requestId);
    } else if (msg.type === "naiphone:thread:replyRewriteReady") {
      host.rewriteReady.push(msg.requestId);
    } else if (msg.type === "naiphone:intimacy:query" && host.pulseAutoAnswer) {
      Promise.resolve().then(() => deliver({ type: "naiphone:intimacy:result", requestId: msg.requestId, characters: {} }));
    } else if (msg.type && msg.type.indexOf("naiphone:tether:") === 0) {
      host.broadcasts.push(msg);
    } else if (msg.type === "rpc:request") {
      handleRpc(msg);
    }
  }

  function handleRpc(msg) {
    const reply = (ok, result, error) => {
      Promise.resolve().then(() => deliver({
        type: "rpc:response",
        requestId: msg.requestId,
        ok,
        result,
        error
      }));
    };
    const m = msg.method;
    const p = msg.params || {};
    host.rpcCalls.push({ method: m, params: p });
    if (m === "registerLlmInstructions") {
      host.registeredInstructions = p;
      reply(true, { ok: true });
    } else if (m === "getLlmInstruction") {
      reply(true, { text: "" });
    } else if (m === "getContacts") {
      reply(true, { contacts: host.contacts });
    } else if (m === "isAdult") {
      if (Array.isArray(p.contactIds)) {
        const results = {};
        for (const raw of p.contactIds) {
          const id = String(raw || "");
          if (!id || host.adultNoAnswer.has(id)) continue;
          if (id in host.adultMap) results[id] = host.adultMap[id] === true;
        }
        reply(true, { results });
      } else {
        assert.ok(typeof p.contactId === "string" && p.contactId.trim(), "isAdult RPC requires contactId");
        const id = String(p.contactId || "");
        if (host.adultNoAnswer.has(id)) reply(true, {});
        else reply(true, { isAdult: host.adultMap[id] === true });
      }
    } else if (m === "getLorebookEntries") {
      reply(true, { entries: host.loreEntries });
    } else if (m === "budgetGenerate") {
      assert.ok(Array.isArray(p.messages) && p.messages.length > 0, "budgetGenerate RPC requires non-empty messages[]");
      host.budgetCalls++;
      if (host.holdBudget) host.heldBudget.push({ requestId: msg.requestId, reply });
      else reply(true, host.budgetReply);
    } else if (m === "addOutfitItem" && host.outfitReply) {
      reply(true, host.outfitReply(p));
    } else if (m === "notifyBanner") {
      assert.ok(typeof p.label === "string", "notifyBanner RPC requires label");
      host.banners.push(p);
      reply(true, { notified: true });
    } else {
      reply(true, {});
    }
  }

  const fakeDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNowMs])); }
    static now() { return fakeNowMs; }
  };

  const sandbox = {
    api,
    console,
    Date: fakeDate,
    Math,
    JSON,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(transpiledCode, ctx, { filename: "NAIPhone-ExtApp-Tether.naiscript" });

  async function flush(ticks = 80) {
    for (let i = 0; i < ticks; i++) await Promise.resolve();
  }

  function getState() {
    const raw = storyStorage.get("tether_state_v1");
    return raw ? JSON.parse(raw) : null;
  }

  async function connect() {
    deliver({
      type: "host:ready",
      hostScriptId: "host-script",
      apiVersion: host.apiVersion,
      adultContentEnabled: host.adultContentEnabled,
      activePersona: host.persona,
      clock: host.clock
    });
    await flush(80);
  }

  async function open(extraCtx = {}) {
    deliver({
      type: "app:open",
      appId: "tether",
      reason: "launch",
      context: {
        apiVersion: host.apiVersion,
        adultContentEnabled: host.adultContentEnabled,
        activePersona: host.persona,
        clock: host.clock,
        ...extraCtx
      }
    });
    await flush(80);
  }

  async function act(actionId, payload = {}, drafts = {}, value = undefined) {
    Object.assign(hostDrafts, drafts);
    deliver({
      type: "app:event",
      appId: "tether",
      actionId,
      eventKind: "click",
      payload,
      drafts: { ...hostDrafts },
      value
    });
    await flush(80);
  }

  function type(fieldKey, value) {
    hostDrafts[fieldKey] = String(value);
  }

  async function submit(fieldKey, value) {
    hostDrafts[fieldKey] = String(value);
    const node = host.lastRender && host.lastRender.root
      ? (function find(n) {
          if (!n || typeof n !== "object") return null;
          if (n.fieldKey === fieldKey) return n;
          if (Array.isArray(n.content)) {
            for (const c of n.content) { const h = find(c); if (h) return h; }
          }
          return null;
        })(host.lastRender.root)
      : null;
    if (!node || !node.submitActionId) throw new Error(`No submitActionId on ${fieldKey}`);
    deliver({
      type: "app:event",
      appId: "tether",
      actionId: node.submitActionId,
      eventKind: "submit",
      payload: node.payload || {},
      drafts: { ...hostDrafts },
      value: String(value)
    });
    await flush(80);
  }

  async function hook(type, data = {}, fromId = "") {
    deliver({ type, ...(fromId ? { senderScriptId: fromId } : {}), ...data });
    await flush(80);
  }

  return {
    host,
    storyStorage,
    historyStorage,
    ctx,
    eval: (code) => vm.runInContext(code, ctx),
    flush,
    getState,
    connect,
    open,
    act,
    type,
    submit,
    hook,
    getHostDrafts: () => ({ ...hostDrafts }),
    advanceRealMinutes: (m) => { fakeNowMs += m * 60000; },
    async fireRealTimers() {
      const entries = [...host.activeTimers.entries()];
      for (const [id, t] of entries) {
        if (t.ms >= 60000) {
          host.activeTimers.delete(id);
          await t.fn();
          await flush(15);
        }
      }
    },
    // Answers the oldest held AI call. A string becomes { text }.
    async releaseBudget(result) {
      const b = host.heldBudget.shift();
      assert.ok(b, "no held AI call");
      b.reply(true, typeof result === "string" ? { text: result } : result);
      await flush(200);
    },
    async progress(stage) {
      const b = host.heldBudget[0];
      assert.ok(b, "no held AI call");
      deliver({ type: "rpc:progress", requestId: b.requestId, stage });
      await flush(20);
    },
    // Runs the timers that wait exactly ms milliseconds.
    async fireTimersMs(ms) {
      for (const [id, t] of [...host.activeTimers.entries()]) {
        if (t.ms !== ms) continue;
        host.activeTimers.delete(id);
        await t.fn();
        await flush(200);
      }
    },
    async command(command, params = {}) {
      deliver({
        type: "app:command",
        appId: "tether",
        command,
        params,
        context: {
          apiVersion: host.apiVersion,
          adultContentEnabled: host.adultContentEnabled,
          activePersona: host.persona,
          clock: host.clock
        }
      });
      await flush(20);
    }
  };
}

let passed = 0;
// 1.1.1: a failed test no longer stops the run. The run lists every failure and exits with code 1.
const failed = [];
async function test(name, fn) {
  try {
    await fn();
  } catch (e) {
    failed.push(name);
    console.log(`  FAIL: ${name}\n    ${String(e && e.stack || e).split("\n").slice(0, 3).join("\n    ")}`);
    return;
  }
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log("Running Tether 1.2.0 headless test suite...");

// ----------------------------------------------------------------------------
// 1.1 Adult gate, multi-partner safety, deleted contacts & persona switch
// ----------------------------------------------------------------------------

await test("1.1a Underage persona shows lock screen with exact help text", async () => {
  const h = createHarness({
    persona: { personaId: "kid_p", displayName: "Kid", isAdult: false },
    adultMap: { kid_p: false, char_mira: true }
  });
  await h.connect();
  await h.open();
  const txt = collectText(h.host.lastRender.root).join(" ");
  assert.ok(txt.includes("Set your persona's age to 18 or more (or tick 'Treat as adult' on your persona's character sheet) to use Tether."));
  assert.equal(h.host.contextSlots.tether_live?.enabled, false);
});

await test("1.1b host:adult-changed(false) clears worn gear, locks, connections, context, and chat button", async () => {
  const h = createHarness();
  await h.connect();
  await h.act("set:chat_btn", { mode: "modal" });
  await h.act("form:arch", { archetype: "collar" });
  await h.act("form:lock", { val: "keyholder" });
  await h.act("form:equip");
  assert.equal(h.host.contextSlots.tether_live.enabled, true);
  assert.equal(h.host.chatButton.enabled, true);

  h.host.adultContentEnabled = false;
  await h.hook("host:adult-changed", { adultContentEnabled: false });
  const st = h.getState();
  const p = st.personas.__PROTAGONIST__;
  const worn = Object.values(p.restraints).filter(r => r.equipped);
  assert.equal(worn.length, 0);
  assert.equal(p.connections.length, 0);
  assert.equal(h.host.contextSlots.tether_live.enabled, false);
  assert.equal(h.host.chatButton.enabled, false);
});

await test("1.1c Multi-partner safety blocks mixed group chat & underage name in story", async () => {
  const h = createHarness();
  await h.connect();
  await h.act("form:arch", { archetype: "wrist_cuffs" });
  await h.act("form:equip");
  const adultTid = threadIdFor("__PROTAGONIST__", "grp_adults", true);
  const mixedTid = threadIdFor("__PROTAGONIST__", "grp_mixed", true);
  await h.hook("naiphone:narrative:passage", { source: "texting", threadId: adultTid, inPerson: true, memberIds: ["__PROTAGONIST__", "char_mira", "char_nora"], messages: [] });
  await h.hook("naiphone:narrative:passage", { source: "texting", threadId: mixedTid, inPerson: true, memberIds: ["__PROTAGONIST__", "char_mira", "char_kid"], messages: [] });
  await h.eval(`pushContext()`);
  const ctxMsg = h.host.contextSlots.tether_live;
  assert.ok(ctxMsg.threadSections.some(t => t.threadId === adultTid), "in-person adult group should get context");
  assert.ok(!ctxMsg.threadSections.some(t => t.threadId === mixedTid), "mixed underage group must be blocked");

  // Story text mentioning underage Toby blocks story sections
  await h.hook("naiphone:narrative:passage", { source: "story", text: "Toby walked into the kitchen." });
  const afterStory = h.host.contextSlots.tether_live;
  assert.equal(afterStory.sections.length, 0, "story section must be suppressed when underage name appears");
});

await test("1.1d Deleted contact cleanup removes gear, connections, keyholderId, and anchor.holderId", async () => {
  const h = createHarness();
  await h.connect();
  // Equip collar on protagonist locked by Mira
  await h.act("form:arch", { archetype: "collar" });
  await h.act("form:lock", { val: "keyholder" });
  h.eval(`formDraft.keyholderId = "char_mira";`);
  await h.act("form:equip");
  // Set partner_hold anchor by Mira
  h.eval(`setWearerAnchor(ensurePersona(activePersonaId), activePersonaId, { kind: "partner_hold", label: "Mira", slack: "short", attachedRestraintId: null, holderId: "char_mira" });`);
  // Equip wrist cuffs on Mira
  await h.act("gear:wearer", { wearerId: "char_mira" });
  await h.act("form:arch", { archetype: "wrist_cuffs" });
  await h.act("form:equip");

  // Now delete Mira from contacts
  h.host.contacts = h.host.contacts.filter(c => c.lorebookId !== "char_mira");
  delete h.host.adultMap.char_mira;
  await h.hook("naiphone:contacts:changed", {});

  const p = h.getState().personas.__PROTAGONIST__;
  assert.ok(!Object.values(p.restraints).some(r => r.wearerId === "char_mira"), "Mira's restraints removed");
  const myCollar = Object.values(p.restraints).find(r => r.wearerId === "__PROTAGONIST__" && r.archetype === "collar");
  assert.equal(myCollar.lockMode, "none", "lock reset when keyholder deleted");
  assert.equal(myCollar.keyholderId, null);
  assert.equal(p.wearerState.__PROTAGONIST__.anchor, null, "partner_hold anchor cleared");
});

await test("1.1e Persona switch freezes and restores timed lock & comfort timestamps", async () => {
  const h = createHarness({
    clock: { enabled: true, currTimestamp: 1000 },
    persona: { personaId: "__PROTAGONIST__", displayName: "Alex", isAdult: true }
  });
  await h.connect();
  await h.act("form:arch", { archetype: "wrist_cuffs" });
  await h.act("form:lock", { val: "timed" });
  await h.act("form:equip", {}, { form_timer_min: "60" });

  // Advance clock by 20m -> 40m left
  h.host.clock.currTimestamp = 1020;
  await h.hook("naiphone:clock:tick", { currTimestamp: 1020, clock: h.host.clock });

  // Switch to persona_b at t=1020
  h.host.persona = { personaId: "persona_b", displayName: "Blake", isAdult: true };
  await h.open({ activePersona: h.host.persona, clock: h.host.clock });
  let st = h.getState();
  const alexCuff = Object.values(st.personas.__PROTAGONIST__.restraints)[0];
  assert.equal(alexCuff.pausedRemainingMin, 40);
  assert.equal(alexCuff.unlockAtTs, null);

  // Advance clock by 500m while playing persona_b, then switch back to Alex
  h.host.clock.currTimestamp = 1520;
  await h.hook("naiphone:clock:tick", { currTimestamp: 1520, clock: h.host.clock });
  h.host.persona = { personaId: "__PROTAGONIST__", displayName: "Alex", isAdult: true };
  await h.open({ activePersona: h.host.persona, clock: h.host.clock });
  st = h.getState();
  const alexCuffBack = Object.values(st.personas.__PROTAGONIST__.restraints)[0];
  assert.equal(alexCuffBack.unlockAtTs, 1560, "still 40m remaining after switching back");
  assert.equal(alexCuffBack.pausedRemainingMin, null);
});

// ----------------------------------------------------------------------------
// 1.2 Lorebook tag parser (## tether: and ## pulse:)
// ----------------------------------------------------------------------------

const plain = (v) => JSON.parse(JSON.stringify(v));

await test("1.2a Lorebook parser: owns grammar, gag:tape vs gag@tape, caps, APP IGNORE & data blocks", async () => {
  const h = createHarness({
    loreEntries: [
      {
        id: "char_mira",
        name: "Mira",
        text: [
          "## tether:owns=gag:tape,gag@tape,collar:invalid@steel,unknown_item,blindfold:partial@lace",
          "## tether:safeword=red tether:limits=neck_pressure,pain,pain",
          "## pulse:traits=flirt,pain_to_pleasure pulse:risk_thrill=true pulse:limits=breath",
          "<<<TETHER_DATA>>>",
          "## tether:safeword=should_be_ignored",
          "<<<END_TETHER_DATA>>>"
        ].join("\n")
      },
      {
        id: "char_nora",
        name: "Nora",
        text: [
          "## APP IGNORE",
          "## tether:safeword=ignored_entry"
        ].join("\n")
      }
    ]
  });
  await h.connect();
  const miraProf = h.eval(`getEffectiveProfile("char_mira")`);
  assert.equal(miraProf.owns.length, 4);
  assert.deepEqual(plain(miraProf.owns[0]), { archetype: "gag", subtype: "tape" });
  assert.deepEqual(plain(miraProf.owns[1]), { archetype: "gag", material: "tape" });
  assert.deepEqual(plain(miraProf.owns[2]), { archetype: "collar", material: "steel" });
  assert.deepEqual(plain(miraProf.owns[3]), { archetype: "blindfold", subtype: "partial", material: "lace" });
  assert.equal(miraProf.safeword, "red");
  assert.equal(miraProf.safeSignal, "three short hums");
  assert.deepEqual(plain(miraProf.limits), ["neck pressure", "pain"]);
  assert.deepEqual(plain(miraProf.effectiveLimits), ["neck pressure", "pain", "breath"]);
  assert.equal(miraProf.pulsePainToPleasure, true);
  assert.equal(miraProf.pulseRiskThrill, true);

  const noraProf = h.eval(`getEffectiveProfile("char_nora")`);
  assert.equal(noraProf.safeword, "");
});

await test("1.2b safe_signal=none disables default, public_play conflict warns, overrides win incl []", async () => {
  const h = createHarness({
    loreEntries: [
      {
        id: "char_mira",
        name: "Mira",
        text: "## tether:safeword=mercy tether:safe_signal=none tether:public_play=avoids tether:owns=collar@steel\n## pulse:risk_thrill=true"
      }
    ]
  });
  await h.connect();
  let prof = h.eval(`getEffectiveProfile("char_mira")`);
  assert.equal(prof.safeSignal, "", "safe_signal=none disables default");
  assert.equal(prof.publicPlayConflict, true, "avoids vs risk_thrill=true warns");

  // Explicit empty array override clears lorebook owns
  h.eval(`getProfileOverrides("char_mira").owns = [];`);
  prof = h.eval(`getEffectiveProfile("char_mira")`);
  assert.deepEqual(plain(prof.owns), []);
});

// ----------------------------------------------------------------------------
// 1.3 Hard limits, alias precedence, limit-change warning & contact consent
// ----------------------------------------------------------------------------

await test("1.3a Hard limits run even when consentCheck=false; neck_pressure allows standard snug collar", async () => {
  const h = createHarness({
    loreEntries: [{ id: "char_mira", name: "Mira", text: "## tether:limits=neck_pressure" }]
  });
  await h.connect();
  await h.act("set:toggle", { key: "consentCheck" }); // turn consentCheck OFF
  assert.equal(h.getState().settings.consentCheck, false);

  await h.act("gear:wearer", { wearerId: "char_mira" });
  // Standard snug collar is ALLOWED under neck_pressure
  await h.act("form:arch", { archetype: "collar" });
  await h.act("form:collar_style", { val: "standard" });
  await h.act("form:tight", { tightness: "snug" });
  await h.act("form:equip");
  const p = h.getState().personas.__PROTAGONIST__;
  assert.equal(Object.values(p.restraints).filter(r => r.equipped).length, 1);

  // Tightening to tight is BLOCKED by neck_pressure even with consentCheck=false
  const cid = Object.keys(p.restraints)[0];
  await h.act("act:tighten", { id: cid });
  assert.equal(h.getState().personas.__PROTAGONIST__.restraints[cid].tightness, "snug");

  // Posture collar is BLOCKED
  await h.act("form:collar_style", { val: "posture" });
  const r2 = await h.eval(`equipNewRestraint("char_mira", { archetype: "collar", collarStyle: "posture", tightness: "light" })`);
  assert.equal(r2.ok, false);
});

await test("1.3b Adding a limit while gear is worn warns without auto-removing (Decision #15)", async () => {
  const h = createHarness();
  await h.connect();
  await h.act("form:arch", { archetype: "gag" });
  await h.act("form:equip");
  await h.act("nav:tab", { tab: "profiles" });
  await h.act("prof:select", { charId: "__PROTAGONIST__" });
  await h.act("prof:save", {}, { prof_limits: "gag" });
  const p = h.getState().personas.__PROTAGONIST__;
  assert.equal(Object.values(p.restraints).filter(r => r.equipped).length, 1, "must NOT auto-remove");
  const txt = collectText(h.host.lastRender.root).join(" ");
  assert.ok(txt.includes("does not auto-remove") || txt.includes("Remove conflicting gear"));

  await h.act("prof:remove_conflicts");
  assert.equal(Object.values(h.getState().personas.__PROTAGONIST__.restraints).filter(r => r.equipped).length, 0);
});

await test("1.3c Contact consent: AI accept/refuse, escalation runs offline with NO AI call, Quick Set = 1 call", async () => {
  const h = createHarness({
    budgetReply: JSON.stringify({ accepted: true, reply: "Sounds fun." })
  });
  await h.connect();
  await h.act("gear:wearer", { wearerId: "char_mira" });
  await h.act("form:arch", { archetype: "wrist_cuffs" });
  await h.act("form:equip");
  assert.equal(h.host.budgetCalls, 1);

  // Tightening runs offline rules only — NO extra AI call (Decision #12)
  const rid = Object.keys(h.getState().personas.__PROTAGONIST__.restraints)[0];
  await h.act("act:tighten", { id: rid });
  assert.equal(h.host.budgetCalls, 1, "escalation must NOT call AI");

  // Quick set uses single combined consent check
  h.host.budgetCalls = 0;
  await h.act("set:open_confirm", { setId: "builtin_sensory_focus" });
  await h.act("set:apply_confirmed");
  assert.equal(h.host.budgetCalls, 1, "Quick Set must use 1 combined AI consent check");
});

// ----------------------------------------------------------------------------
// 1.4 22 archetypes, 18 zones, collisions, connections & derived wearerState
// ----------------------------------------------------------------------------

await test("1.4a No 6-item cap; compound collisions (hood, armbinder, straightjacket, sleep_sack, spreader_bar, groin)", async () => {
  const h = createHarness();
  await h.connect();
  const resList = [];
  for (const arch of ["collar", "blindfold", "gag", "ear_plugs", "wrist_cuffs", "harness", "thigh_cuffs", "knee_cuffs", "ankle_cuffs"]) {
    resList.push(await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "${arch}" }, true)`));
  }
  assert.equal(resList.filter(x => x.ok).length, 9, "must allow >6 non-colliding restraints");

  // Groin mutual exclusion
  const g1 = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "chastity_belt" }, true)`);
  const g2 = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "chastity_cage" }, true)`);
  const g3 = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "crotch_rope" }, true)`);
  assert.equal(g1.ok, true);
  assert.equal(g2.ok, false);
  assert.equal(g3.ok, false);

  // Spreader bar conflicts with ankle_cuffs
  const sb = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "spreader_bar" }, true)`);
  assert.equal(sb.ok, false);

  // Full hood covers eyes (conflicts with blindfold)
  const fh = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "hood", hoodStyle: "full_hood" }, true)`);
  assert.equal(fh.ok, false);

  // Open harness hood coexists with blindfold/gag/ear_plugs
  const oh = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "hood", hoodStyle: "open_harness" }, true)`);
  assert.equal(oh.ok, true);

  // Armbinder conflicts with wrist_cuffs
  const ab = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "armbinder" }, true)`);
  assert.equal(ab.ok, false);

  // Release all & test sleep_sack enclosing chastity_belt + collar + clamps while blocking ankle_cuffs
  await h.act("act:release_all");
  assert.equal((await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "sleep_sack" }, true)`)).ok, true);
  assert.equal((await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "chastity_belt" }, true)`)).ok, true);
  assert.equal((await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "collar" }, true)`)).ok, true);
  assert.equal((await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "clamps" }, true)`)).ok, true);
  assert.equal((await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "ankle_cuffs" }, true)`)).ok, false);
});

await test("1.4b Connections: thigh-to-belt stabilizer = free; wrist-to-ankle short=immobilized / long=hobbled; yoke; auto-cleanup", async () => {
  const h = createHarness();
  await h.connect();
  const belt = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "chastity_belt", lockMode: "keyholder" }, true)`);
  const thigh = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "thigh_cuffs", selfLink: "unlinked" }, true)`);
  const res = h.eval(`addConnection(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__", "${thigh.restraint.restraintId}", "${belt.restraint.restraintId}", "strap", "short", false, "")`);
  assert.equal(res.ok, true);
  let ws = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws.mobility, "free", "thigh cuffs to chastity belt must NOT hurt mobility");
  assert.equal(ws.chastityState, "locked");

  // Hogtie short vs long
  const wc = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs", selfLink: "unlinked" }, true)`);
  const ac = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "ankle_cuffs", selfLink: "unlinked" }, true)`);
  h.eval(`addConnection(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__", "${wc.restraint.restraintId}", "${ac.restraint.restraintId}", "chain", "short", false, "")`);
  ws = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws.mobility, "immobilized");

  h.eval(`addConnection(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__", "${wc.restraint.restraintId}", "${ac.restraint.restraintId}", "chain", "long", false, "")`);
  ws = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws.mobility, "hobbled");

  // Yoke: wrist_cuffs <-> collar via bar
  const col = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "collar" }, true)`);
  h.eval(`addConnection(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__", "${wc.restraint.restraintId}", "${col.restraint.restraintId}", "bar", "none", false, "")`);
  ws = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws.handsState, "bound_spread");
  assert.equal(ws.dexterity, "unavailable");

  // Unequipping wrist_cuffs auto-deletes its connections
  h.eval(`unequipRestraint(ensurePersona("__PROTAGONIST__"), ensurePersona("__PROTAGONIST__").restraints["${wc.restraint.restraintId}"])`);
  const conns = h.eval(`ensurePersona("__PROTAGONIST__").connections`);
  assert.equal(conns.length, 1, "only thigh-belt connection should remain");
});

// ----------------------------------------------------------------------------
// 1.5 Unlimited timers, Hook B clock, realTimerEpoch & comfort check-in
// ----------------------------------------------------------------------------

await test("1.5a Unlimited timers (7d), backward clamp, large skip keeps locked gear (Decision #11)", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  const cLocked = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "chastity_belt", lockMode: "timed", timerDurationMin: 10080 }, true)`);
  const wUnlocked = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs", lockMode: "none" }, true)`);
  const colWearable = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "collar", lockMode: "none" }, true)`);
  await h.eval(`saveState()`);
  assert.equal(cLocked.restraint.unlockAtTs, 1000 + 10080, "no 240m cap");

  // Large forward jump (+180m) in phone mode
  await h.hook("naiphone:clock:tick", { currTimestamp: 1180, clock: { enabled: true, currTimestamp: 1180 } });
  const p = h.getState().personas.__PROTAGONIST__;
  assert.equal(p.restraints[cLocked.restraint.restraintId].equipped, true, "locked gear NEVER releases on time skip");
  assert.equal(p.restraints[wUnlocked.restraint.restraintId].equipped, false, "unlocked non-wearable released");
  assert.equal(p.restraints[colWearable.restraint.restraintId].equipped, true, "long-term wearable persists");

  // Backward jump clamps unlockAtTs to now + timerDurationMin
  await h.hook("naiphone:clock:tick", { currTimestamp: 500, clock: { enabled: true, currTimestamp: 500 } });
  assert.equal(h.getState().personas.__PROTAGONIST__.restraints[cLocked.restraint.restraintId].unlockAtTs, 500 + 10080);

  // timed_keyholder sets timerReady without unlocking
  const tk = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "ankle_cuffs", lockMode: "timed_keyholder", timerDurationMin: 30 }, true)`);
  await h.eval(`saveState()`);
  await h.hook("naiphone:clock:tick", { currTimestamp: 540, clock: { enabled: true, currTimestamp: 540 } });
  const tkAfter = h.getState().personas.__PROTAGONIST__.restraints[tk.restraint.restraintId];
  assert.equal(tkAfter.lockMode, "timed_keyholder");
  assert.equal(tkAfter.timerReady, true);
});

await test("1.5b clockMode flip converts all *Ts, real-time Promise timer cleans up, real mode skips auto-release", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  const r = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs", lockMode: "timed", timerDurationMin: 60 }, true)`);
  await h.eval(`saveState()`);
  const remBefore = r.restraint.unlockAtTs - 1000;
  assert.equal(remBefore, 60);

  // Flip to real clock mode
  await h.hook("naiphone:clock:tick", { clock: { enabled: false } });
  assert.equal(h.getState().clockMode, "real");
  assert.ok(h.host.activeTimers.size >= 1, "real-time minute timer scheduled");
  const realUnlock = h.getState().personas.__PROTAGONIST__.restraints[r.restraint.restraintId].unlockAtTs;
  const realNow = h.eval(`realNowMinutes()`);
  assert.equal(realUnlock - realNow, 60, "remaining timer preserved on clock mode flip");

  // Advance real clock by 3 hours -> locked & unlocked stay on (real mode skips auto-release)
  const unlockedGag = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "gag" }, true)`);
  await h.eval(`saveState()`);
  h.advanceRealMinutes(180);
  await h.fireRealTimers();
  assert.equal(h.getState().personas.__PROTAGONIST__.restraints[unlockedGag.restraint.restraintId].equipped, true, "real mode skips auto-release");
  assert.equal(h.getState().personas.__PROTAGONIST__.restraints[r.restraint.restraintId].lockMode, "none", "timed lock expired in real mode");

  // Flip back to phone cancels real-time timer cleanly
  await h.hook("naiphone:clock:tick", { currTimestamp: 1200, clock: { enabled: true, currTimestamp: 1200 } });
  assert.equal(h.getState().clockMode, "phone");
  assert.ok(h.host.clearedTimerIds.length > 0, "clearPendingTimer resolved Promise<number> and cleared");
});

await test("1.5c Comfort check-in excludes standard collar/chastity unless strict", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "collar", collarStyle: "standard", tightness: "snug" }, true)`);
  await h.eval(`saveState()`);
  await h.hook("naiphone:clock:tick", { currTimestamp: 1090, clock: { enabled: true, currTimestamp: 1090 } });
  assert.equal(h.getState().personas.__PROTAGONIST__.wearerState.__PROTAGONIST__.comfortWarned, false);

  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs" }, true)`);
  await h.eval(`saveState()`);
  await h.hook("naiphone:clock:tick", { currTimestamp: 1160, clock: { enabled: true, currTimestamp: 1160 } });
  assert.equal(h.getState().personas.__PROTAGONIST__.wearerState.__PROTAGONIST__.comfortWarned, true);
});

// ----------------------------------------------------------------------------
// 1.6 Tactical actions, neutral Release All & Quick Sets
// ----------------------------------------------------------------------------

await test("1.6 Tactical actions (Struggle+Slip Free, +Time, Release All neutral cue) & stocks preset", async () => {
  const h = createHarness();
  await h.connect();
  const wc = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs", material: "silk", tightness: "light" }, true)`);
  await h.eval(`saveState()`);
  await h.act("act:struggle", { id: wc.restraint.restraintId });
  assert.ok(collectText(h.host.lastRender.root).join(" ").includes("Slip Free"));
  await h.act("act:slip_free", { id: wc.restraint.restraintId });
  assert.equal(h.getState().personas.__PROTAGONIST__.restraints[wc.restraint.restraintId].equipped, false);

  // Release All emits neutral release cue with NO aftercare text
  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "gag" }, true)`);
  await h.eval(`saveState()`);
  await h.act("act:release_all");
  const ws = h.getState().personas.__PROTAGONIST__.wearerState.__PROTAGONIST__;
  assert.ok(ws.pendingCue && ws.pendingCue.includes("released"));
  assert.ok(!/aftercare|cuddle|hydrate|blanket/i.test(ws.pendingCue), "must never prescribe aftercare");
  assert.ok(h.host.contextSlots.tether_live.enabled, "one-turn release cue exception emits");

  // Built-in wooden stocks preset immobilizes (requires at least one worn restraint)
  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs" }, true)`);
  await h.eval(`saveState()`);
  await h.act("anchor:preset", { idx: 0 });
  const ws2 = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws2.anchor.label, "wooden stocks / pillory");
  assert.equal(ws2.mobility, "immobilized");
});

// ----------------------------------------------------------------------------
// 1.7 Context output, Decision #14, safeword / safe_signal, split undo & replyRewrite
// ----------------------------------------------------------------------------

await test("1.7a Context output slot/priority/sharedBody and apart vs keyholder rule (Decision #14)", async () => {
  const h = createHarness();
  await h.connect();
  // Lock collar with Mira as keyholder
  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "collar", lockMode: "keyholder", keyholderId: "char_mira" }, true)`);
  await h.eval(`saveState()`);
  await h.eval(`pushContext()`);
  const ctxMsg = h.host.contextSlots.tether_live;
  assert.equal(ctxMsg.slot, "tether_live");
  assert.equal(ctxMsg.priority, 48);
  assert.equal(ctxMsg.sharedBody, "");

  const miraTid = threadIdFor("__PROTAGONIST__", "char_mira", false);
  const noraTid = threadIdFor("__PROTAGONIST__", "char_nora", false);
  assert.ok(ctxMsg.threadSections.some(s => s.threadId === miraTid && s.body.includes("Collar")), "apart keyholder sees gear");
  assert.ok(!ctxMsg.threadSections.some(s => s.threadId === noraTid), "apart non-keyholder does NOT see gear");
});

await test("1.7b Safeword runs in muted chat; 'red dress' ignored; 'Red!' triggers; gagged uses safe_signal", async () => {
  const h = createHarness({
    loreEntries: [{ id: "__PROTAGONIST__", name: "Alex", text: "## tether:safeword=red" }]
  });
  await h.connect();
  const miraTid = threadIdFor("__PROTAGONIST__", "char_mira", false);
  h.eval(`ensurePersona("__PROTAGONIST__").mutedThreads.push("${miraTid}")`);
  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs" }, true)`);
  await h.eval(`saveState()`);

  // 'red dress' must NOT trigger
  await h.hook("naiphone:narrative:passage", { source: "texting", threadId: miraTid, messages: [{ msgId: "m1", senderId: "__PROTAGONIST__", text: "I wore my red dress." }] });
  assert.equal(h.host.banners.length, 0);

  // 'Red!' in muted chat MUST trigger
  await h.hook("naiphone:narrative:passage", { source: "texting", threadId: miraTid, messages: [{ msgId: "m2", senderId: "__PROTAGONIST__", text: "Red!" }] });
  assert.equal(h.host.banners.length, 1);

  // Equip gag -> switches to safe_signal ("three short hums")
  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "gag", gagStyle: "ball" }, true)`);
  await h.eval(`saveState()`);
  await h.hook("naiphone:narrative:passage", { source: "story", text: "Alex let out three short hums." });
  assert.equal(h.host.banners.length, 2);
});

await test("1.7c Split chat undo, replyRewrite & lastManualReleaseEpoch guard", async () => {
  const h = createHarness();
  await h.connect();
  const miraTid = threadIdFor("__PROTAGONIST__", "char_mira", false);
  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs" }, true)`);
  await h.eval(`saveState()`);
  await h.act("act:reassure", { wearerId: "__PROTAGONIST__" });
  assert.ok(h.getState().personas.__PROTAGONIST__.wearerState.__PROTAGONIST__.pendingCue);

  // Chat passage consumes pendingCue
  await h.hook("naiphone:narrative:passage", { source: "texting", threadId: miraTid, messages: [{ msgId: "msg_1", senderId: "char_mira", text: "I'm right here." }] });
  assert.equal(h.getState().personas.__PROTAGONIST__.wearerState.__PROTAGONIST__.pendingCue, null);

  // replyRewrite start sends preview context restoring pendingCue & answers ready
  await h.hook("naiphone:thread:replyRewrite", { phase: "start", requestId: "rw_1", threadId: miraTid, msgIds: ["msg_1"] });
  assert.ok(h.host.rewriteReady.includes("rw_1"));
  assert.ok(h.host.contextSlots.tether_live.body.includes("Event:"));

  // messagesRemoved rolls back pendingCue
  await h.hook("naiphone:thread:messagesRemoved", { threadId: miraTid, msgIds: ["msg_1"], reason: "delete" });
  assert.ok(h.getState().personas.__PROTAGONIST__.wearerState.__PROTAGONIST__.pendingCue);
});

// ----------------------------------------------------------------------------
// 1.8 UI screens & Quick Restraints Modal pass checkUi()
// ----------------------------------------------------------------------------

await test("1.8 All core screens & Messenger Quick Restraints Modal render cleanly and pass checkUi()", async () => {
  const h = createHarness();
  await h.connect();
  await h.open();
  await h.act("nav:tab", { tab: "gear" });
  await h.act("toggle:connections");
  await h.act("toggle:anchor");
  await h.act("nav:tab", { tab: "profiles" });
  await h.act("nav:tab", { tab: "settings" });
  await h.act("toggle:preview");
  await h.act("nav:tab", { tab: "home" });

  // Quick modal empty state + bound multi-wearer
  await h.command("chat_status_bar", {
    contactId: "grp_adults",
    threadId: "grp_adults",
    isGroup: true,
    memberIds: ["__PROTAGONIST__", "char_mira", "char_nora"]
  });
  assert.ok(h.host.modals.tether_quick, "Quick modal opened");
  const emptyText = collectText({ content: h.host.modals.tether_quick.content }).join(" ");
  assert.ok(emptyText.includes("Apply Quick Set / Equip gear"));

  await h.act("modal:toggle_mute");
  assert.ok(h.getState().personas.__PROTAGONIST__.mutedThreads.includes("grp_adults"));
});

// ----------------------------------------------------------------------------
// 1.9 Draft 10 [1.0] extra contract checks & 1.10 zero cross-app writes in 1.0
// ----------------------------------------------------------------------------

await test("1.9a Draft 10 handsState/phoneAccess (straightjacket, sleep_sack, mitts) & Slip Free rules", async () => {
  const h = createHarness();
  await h.connect();

  // straightjacket & sleep_sack -> bound_front
  const sj = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "straightjacket" }, true)`);
  let ws = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws.handsState, "bound_front");
  await h.act("act:release_all");

  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "sleep_sack" }, true)`);
  ws = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws.handsState, "bound_front");
  assert.equal(ws.mobility, "immobilized");
  await h.act("act:release_all");

  // mitts + free wrists -> clumsy; mitts + bound_front short -> impossible; long -> clumsy
  await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "mitts" }, true)`);
  ws = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws.dexterity, "no_fingers");
  assert.equal(ws.phoneAccess, "clumsy");

  const wc = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs", handPosition: "front", selfLink: "short" }, true)`);
  ws = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws.phoneAccess, "impossible");

  h.eval(`ensurePersona("__PROTAGONIST__").restraints["${wc.restraint.restraintId}"].selfLink = "long"`);
  ws = h.eval(`deriveWearerState(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__")`);
  assert.equal(ws.phoneAccess, "clumsy");
  await h.act("act:release_all");

  // Slip free: only lockMode === "none", tightness === "light", and free hands (or bound_front with silk/rope)
  const leatherLight = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs", material: "leather", tightness: "light", handPosition: "front", selfLink: "short" }, true)`);
  let str = h.eval(`struggleRestraint(ensurePersona("__PROTAGONIST__"), ensurePersona("__PROTAGONIST__").restraints["${leatherLight.restraint.restraintId}"])`);
  assert.equal(str.canSlipFree, false, "leather bound_front cannot slip free");
  await h.act("act:release_all");

  const silkLight = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs", material: "silk", tightness: "light", handPosition: "front", selfLink: "short" }, true)`);
  str = h.eval(`struggleRestraint(ensurePersona("__PROTAGONIST__"), ensurePersona("__PROTAGONIST__").restraints["${silkLight.restraint.restraintId}"])`);
  assert.equal(str.canSlipFree, true, "silk bound_front light unlocked CAN slip free");
});

await test("1.9b Offline consent rules (shy & reluctant), tug leash limit check, Locked Chastity cage vs belt", async () => {
  const h = createHarness({
    // 1.1.1: the offline rules decide only without a usable AI answer, so the AI gives no JSON here.
    budgetReply: { text: "no json here" },
    loreEntries: [
      { id: "char_mira", name: "Mira", text: "## tether:wear_attitude=shy" },
      { id: "char_nora", name: "Nora", text: "## tether:wear_attitude=reluctant tether:limits=neck_pressure" }
    ]
  });
  await h.connect();

  // Shy refuses tight & accepts lock
  const shyTight = await h.eval(`equipNewRestraint("char_mira", { archetype: "wrist_cuffs", tightness: "tight" })`);
  assert.equal(shyTight.ok, false);
  const shyLock = await h.eval(`equipNewRestraint("char_mira", { archetype: "collar", tightness: "snug", lockMode: "keyholder", keyholderId: "__PROTAGONIST__" })`);
  assert.equal(shyLock.ok, true);

  // Reluctant refuses locks & gag; allows light standard collar, but tug leash blocked by neck_pressure
  const relLock = await h.eval(`equipNewRestraint("char_nora", { archetype: "collar", tightness: "light", lockMode: "keyholder", keyholderId: "__PROTAGONIST__" })`);
  assert.equal(relLock.ok, false);
  const relGag = await h.eval(`equipNewRestraint("char_nora", { archetype: "gag" })`);
  assert.equal(relGag.ok, false);
  const relCollar = await h.eval(`equipNewRestraint("char_nora", { archetype: "collar", tightness: "light", leashAttached: true })`);
  assert.equal(relCollar.ok, true);
  const tug = h.eval(`tugLeashForWearer(ensurePersona("__PROTAGONIST__"), "char_nora")`);
  assert.equal(tug.ok, false, "neck_pressure blocks tug leash");

  // Locked Chastity default = cage (no strap connection); alt = belt (creates strap connection when thigh_cuffs on)
  await h.eval(`applyQuickSet(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__", ensurePersona("__PROTAGONIST__").sets.builtin_locked_chastity, { optionalEnabled: { 2: true }, useAlt: {} })`);
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").connections.length`), 0, "cage gets no strap connection");
  await h.act("act:release_all");

  await h.eval(`applyQuickSet(ensurePersona("__PROTAGONIST__"), "__PROTAGONIST__", ensurePersona("__PROTAGONIST__").sets.builtin_locked_chastity, { optionalEnabled: { 2: true }, useAlt: { 0: true } })`);
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").connections.length`), 1, "belt gets strap connection with thigh_cuffs");
});

await test("1.9c Distant keyholder remote note, knowsKeyholder:false, Lock reset keeps keyholderId, 1.10 zero cross-app broadcasts", async () => {
  const h = createHarness();
  await h.connect();
  const col = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "collar", lockMode: "keyholder", keyholderId: "char_mira", knowsKeyholder: false, keyLocation: "Mira's purse" }, true)`);
  await h.eval(`saveState()`);
  await h.eval(`pushContext()`);
  const miraTid = threadIdFor("__PROTAGONIST__", "char_mira", false);
  const miraSection = h.host.contextSlots.tether_live.threadSections.find(s => s.threadId === miraTid);
  assert.equal(h.host.contextSlots.tether_live.header, "## Active Restraints (True Right Now)");
  assert.ok(miraSection && miraSection.body.includes("remote"), "distant keyholder gets remote note");
  assert.ok(miraSection.body.includes("Mira holds the key to:"), "remote keyholder note names keyholder");
  assert.ok(miraSection.body.includes("Mira holds the key in secret") && !miraSection.body.includes("You hold"), "knowsKeyholder:false names secret holder");
  assert.ok(!miraSection.body.includes(".."), "no double period in remote note");
  assert.ok(!h.host.contextSlots.tether_live.body.includes("Mira's purse"), "keyLocation hidden when knowsKeyholder:false");

  // Normal unlock keeps keyholderId (Section 4.5)
  h.eval(`unlockRestraint(ensurePersona("__PROTAGONIST__"), ensurePersona("__PROTAGONIST__").restraints["${col.restraint.restraintId}"])`);
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${col.restraint.restraintId}"].keyholderId`), "char_mira");

  // 1.1.0 broadcasts tether:ready on connect
  const readyMsg = h.host.broadcasts.find(b => b && b.type === "naiphone:tether:ready");
  assert.ok(readyMsg && readyMsg.providerId === "tether", "1.1.0 broadcasts naiphone:tether:ready");
});

// ---- 1.1.0: Phase 3 Cross-App Integrations, Tier 1/2, Save/Load & Tether Bus ----

await test("1.1 Pulse: setModifier scaleMods, orgasm_lock, clearModifier (no reason), limits union & reactions", async () => {
  const h = createHarness();
  await h.connect();
  // Simulate Pulse 1.1.6+ snapshot with profileSummary.limits + muted thread
  await h.hook("naiphone:intimacy:result", {
    requestId: "pq1",
    mutedThreadIds: [threadIdFor("__PROTAGONIST__", "char_nora", false)],
    characters: {
      char_mira: {
        arousal: 35, arousalBand: "heated", composure: 60, brakeReasons: [], overstimulated: false,
        profileSummary: { limits: ["choking"], painToPleasure: true, riskThrill: true }
      },
      __PROTAGONIST__: {
        arousal: 20, arousalBand: "heated", composure: 80, brakeReasons: [], overstimulated: false,
        profileSummary: { limits: ["should_not_apply_to_persona"] }
      }
    }
  });
  assert.equal(h.eval(`pulseConnected`), true);
  assert.equal(h.eval(`pulseSupportsV116`), true);
  assert.ok(h.eval(`getEffectiveProfile("char_mira").effectiveLimits.includes("choking")`), "contact inherits Pulse limits");
  assert.ok(!h.eval(`getEffectiveProfile("__PROTAGONIST__").effectiveLimits.includes("should_not_apply_to_persona")`), "persona does NOT inherit Pulse limits");

  // Equip blindfold + locked chastity belt on Mira -> composed modifier
  const bf = await h.eval(`equipNewRestraint("char_mira", { archetype: "blindfold", material: "silk", tightness: "tight" }, true)`);
  assert.equal(bf.ok, true);
  const cb = await h.eval(`equipNewRestraint("char_mira", { archetype: "chastity_belt", lockMode: "keyholder", keyholderId: "__PROTAGONIST__", orgasmLockModifier: true }, true)`);
  assert.equal(cb.ok, true);
  await h.eval(`syncPulseModifierForWearer(ensurePersona("__PROTAGONIST__"), "char_mira")`);
  const setMod = h.host.broadcasts.slice().reverse().find(b => b && b.type === "naiphone:intimacy:setModifier" && b.characterId === "char_mira");
  assert.ok(setMod, "Pulse setModifier emitted");
  assert.equal(setMod.modifierId, "tether:char_mira");
  assert.ok(setMod.scaleMods.sensitivity > 1.0, "blindfold boosts sensitivity");
  assert.ok(setMod.traitsAdd.includes("orgasm_lock"), "locked chastity adds orgasm_lock");
  assert.equal(setMod.note, undefined, "note omitted while Tether context is enabled");

  // Overstimulated event sets badge; cooled_down clears badge but keeps comfortWarned
  h.eval(`ensureWearerState(ensurePersona("__PROTAGONIST__"), "char_mira").comfortWarned = true`);
  await h.hook("naiphone:intimacy:event", { characterId: "char_mira", event: "overstimulated" });
  assert.equal(h.eval(`pulseNoticeByWearer["char_mira"].overstimBadge`), true);
  await h.hook("naiphone:intimacy:event", { characterId: "char_mira", event: "cooled_down" });
  assert.equal(h.eval(`pulseNoticeByWearer["char_mira"].overstimBadge`), false);
  assert.equal(h.eval(`ensureWearerState(ensurePersona("__PROTAGONIST__"), "char_mira").comfortWarned`), true, "cooled_down keeps comfortWarned");

  // Release All sends clearModifier WITHOUT reason field
  await h.eval(`saveState()`);
  await h.act("act:release_all");
  const clr = h.host.broadcasts.slice().reverse().find(b => b && b.type === "naiphone:intimacy:clearModifier" && b.characterId === "char_mira");
  assert.ok(clr, "clearModifier emitted on release all");
  assert.equal("reason" in clr, false, "clearModifier must have no reason field");
});

await test("1.1 Dressr: 17-zone auto concealment, own-gear topItemId guard, sleep_sack enclosure & slots", async () => {
  const h = createHarness();
  await h.connect();
  await h.hook("naiphone:provider:register", { providerId: "dressr", supportsAccessorySlots: true });
  assert.equal(h.eval(`dressrSupportsAccessorySlots`), true);

  // ballet_boots -> footwear; straightjacket/sleep_sack -> accessory
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.eval(`getDressrSlotForRestraint({ archetype: "ballet_boots", zone: "feet", accessorySlot: "" })`))),
    { slot: "footwear" }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.eval(`getDressrSlotForRestraint({ archetype: "straightjacket", zone: "upper_body", accessorySlot: "" })`))),
    { slot: "accessory", accessorySlot: "upper body" }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.eval(`getDressrSlotForRestraint({ archetype: "gag", zone: "mouth", accessorySlot: "" })`))),
    { slot: "accessory", accessorySlot: "mouth" }
  );

  // Own-gear topItemId guard: blindfold never hides itself
  const bf = await h.eval(`equipNewRestraint("char_mira", { archetype: "blindfold", concealment: "auto" }, true)`);
  h.eval(`ensurePersona("__PROTAGONIST__").restraints["${bf.restraint.restraintId}"].outfitItemId = "own_bf_1"`);
  await h.hook("naiphone:outfit:coverageResult", {
    characterId: "char_mira",
    zones: { eyes: { state: "covered", topItemId: "own_bf_1" } }
  });
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${bf.restraint.restraintId}"].effectiveConcealed`), false, "own gear must not hide itself");

  // External clothing covering eyes hides blindfold
  await h.hook("naiphone:outfit:coverageResult", {
    characterId: "char_mira",
    zones: { eyes: { state: "covered", topItemId: "mask_1" } }
  });
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${bf.restraint.restraintId}"].effectiveConcealed`), true, "external mask hides blindfold");

  // Sleep sack conceals enclosed chastity_belt
  const cb = await h.eval(`equipNewRestraint("char_mira", { archetype: "chastity_belt", concealment: "auto" }, true)`);
  assert.equal(cb.ok, true);
  h.eval(`ensurePersona("__PROTAGONIST__").restraints["${cb.restraint.restraintId}"].effectiveConcealed = false`);
  await h.eval(`equipNewRestraint("char_mira", { archetype: "sleep_sack", concealment: "exposed" }, true)`);
  assert.equal(h.eval(`computeEffectiveConcealed(ensurePersona("__PROTAGONIST__"), ensurePersona("__PROTAGONIST__").restraints["${cb.restraint.restraintId}"])`), true, "sleep_sack hides enclosed chastity_belt");
});

await test("1.1 Mapr: privacy cues, public_play avoids refusal, Bluetooth range & fixed anchor detach", async () => {
  const h = createHarness();
  await h.connect();
  h.eval(`locationByChar["__PROTAGONIST__"] = { locationId: "loc_cafe", name: "Cafe", privacy: "public" }`);
  h.eval(`locationByChar["char_mira"] = { locationId: "loc_cafe", name: "Cafe", privacy: "public" }`);
  h.eval(`locationByChar["char_nora"] = { locationId: "loc_home", name: "Home", privacy: "private" }`);

  // public_play: avoids refuses exposed gear in public
  h.eval(`getProfileOverrides("char_mira").publicPlay = "avoids"`);
  const refused = await h.eval(`checkContactConsent("char_mira", "leather wrist cuffs", { isExposed: true })`);
  assert.equal(refused.accepted, false, "public_play: avoids must refuse exposed gear in public");

  // Hook D co-location overrides apart/text for inPerson check
  assert.equal(h.eval(`isThreadInPersonByHookD(["__PROTAGONIST__", "char_mira"])`), true);
  assert.equal(h.eval(`isThreadInPersonByHookD(["__PROTAGONIST__", "char_nora"])`), false);

  // Fixed anchor records first known location without detaching, detaches on move
  await h.eval(`equipNewRestraint("char_mira", { archetype: "collar" }, true)`);
  h.eval(`setWearerAnchor(ensurePersona("__PROTAGONIST__"), "char_mira", { kind: "furniture", label: "chair", slack: "short", attachedRestraintId: null, holderId: null, locationId: null })`);
  h.eval(`refreshBluetoothRangesAndAnchors(ensurePersona("__PROTAGONIST__"))`);
  assert.equal(h.eval(`ensureWearerState(ensurePersona("__PROTAGONIST__"), "char_mira").anchor.locationId`), "loc_cafe", "records first known place");
  h.eval(`locationByChar["char_mira"].locationId = "loc_park"`);
  h.eval(`refreshBluetoothRangesAndAnchors(ensurePersona("__PROTAGONIST__"))`);
  assert.equal(h.eval(`ensureWearerState(ensurePersona("__PROTAGONIST__"), "char_mira").anchor`), null, "detaches fixed anchor on move");

  // Bluetooth range: solo always in range; different known places -> outOfRange
  const bt = await h.eval(`equipNewRestraint("char_mira", { archetype: "wrist_cuffs", lockMode: "remote_smart", keyholderId: "__PROTAGONIST__", connectionMode: "bluetooth" }, true)`);
  h.eval(`refreshBluetoothRangesAndAnchors(ensurePersona("__PROTAGONIST__"))`);
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${bt.restraint.restraintId}"].outOfRange`), true);
  h.eval(`locationByChar["char_mira"].locationId = "loc_cafe"`);
  h.eval(`refreshBluetoothRangesAndAnchors(ensurePersona("__PROTAGONIST__"))`);
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${bt.restraint.restraintId}"].outOfRange`), false);
});

await test("1.1 Vibes: synergy line & stopVibesOnReleaseAll", async () => {
  const h = createHarness();
  await h.connect();
  await h.eval(`equipNewRestraint("char_mira", { archetype: "wrist_cuffs", handPosition: "behind_back" }, true)`);
  await h.hook("naiphone:vibes:result", {
    requestId: "vq1",
    devices: [{ deviceId: "d1", wearerId: "char_mira", name: "remote egg", intensity: 60 }]
  });
  await h.eval(`pushContext()`);
  assert.ok(h.host.contextSlots.tether_live.body.includes("Device:"), "Vibes synergy line emitted when bound");
  assert.ok(h.host.contextSlots.tether_live.body.includes("remote egg"));

  h.eval(`state.settings.stopVibesOnReleaseAll = true`);
  await h.eval(`saveState()`);
  await h.act("act:release_all");
  const stopCmd = h.host.broadcasts.slice().reverse().find(b => b && b.type === "naiphone:vibes:command" && b.action === "stop");
  assert.ok(stopCmd, "stopVibesOnReleaseAll sends vibes stop command");
});

await test("1.1 <<<TETHER_DATA>>> Save/Load roundtrip, load order, validation & single tape on gag", async () => {
  const h = createHarness();
  await h.connect();
  h.eval(`getProfileOverrides("char_mira").limits = ["pain"]`);
  await h.eval(`equipNewRestraint("char_mira", { archetype: "wrist_cuffs", name: "Saved Cuffs", lockMode: "timed_keyholder", keyholderId: "__PROTAGONIST__", timerDurationMin: 30 }, true)`);
  const exported = h.eval(`exportTetherLorebookData()`);
  assert.ok(exported.includes("## APP IGNORE"));
  assert.ok(exported.includes("<<<TETHER_DATA>>>"));
  assert.ok(exported.includes("equipped: true"));
  assert.ok(exported.includes("timer_minutes:"));
  assert.ok(!stripCheck(exported), "no runtime outfitItemId leaked");
  function stripCheck(s) { return s.includes("outfitItemId") || s.includes("effectiveConcealed"); }

  // Strip helper removes block before LLM prompts
  assert.equal(h.eval(`stripTetherDataBlocks("before\\n<<<TETHER_DATA>>>\\nsecret\\n<<<END_TETHER_DATA>>>\\nafter")`), "before\n\nafter");

  // Single bare `tape` on gag sets both material & gagStyle
  const tapeItem = h.eval(`parseSetItemSpec("gag tape snug")`);
  assert.equal(tapeItem.material, "tape");
  assert.equal(tapeItem.gagStyle, "tape");

  // Load validates equipped, downgrades timed/timed_keyholder without timer_minutes, skips bad connection
  const loadText = [
    "## APP IGNORE",
    "<<<TETHER_DATA>>>",
    "[PROFILE: Mira]",
    "lorebook_id: char_mira",
    "limits: pain",
    "[RESTRAINT: Bad Clamps]",
    "archetype: clamps",
    "wearer_lorebook_id: char_mira",
    "equipped: true",
    "[RESTRAINT: Untimed Cuffs]",
    "archetype: wrist_cuffs",
    "wearer_lorebook_id: char_mira",
    "equipped: true",
    "lock_mode: timed",
    "[RESTRAINT: Untimed KH Collar]",
    "archetype: collar",
    "wearer_lorebook_id: char_mira",
    "equipped: true",
    "lock_mode: timed_keyholder",
    "keyholder: __PROTAGONIST__",
    "[CONNECTION: Bad Conn]",
    "wearer_lorebook_id: char_mira",
    "from: Bad Clamps",
    "to: Untimed Cuffs",
    "link_type: chain",
    "slack: short",
    "<<<END_TETHER_DATA>>>"
  ].join("\n");
  h.eval(`ensurePersona("__PROTAGONIST__").restraints = {}; ensurePersona("__PROTAGONIST__").connections = [];`);
  const res = h.eval(`importTetherLorebookData([{ id: "e1", text: ${JSON.stringify(loadText)} }])`);
  assert.ok(res.warnings.length >= 3, "warns on limit failure, downgraded timers, and unworn connection");
  const allR = Object.values(h.eval(`ensurePersona("__PROTAGONIST__").restraints`));
  assert.equal(allR.find(r => r.name === "Bad Clamps").equipped, false);
  assert.equal(allR.find(r => r.name === "Untimed Cuffs").lockMode, "none");
  assert.equal(allR.find(r => r.name === "Untimed KH Collar").lockMode, "keyholder");
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").connections.length`), 0);
});

await test("1.1 Tier 1 passage scan (equip + before:null undo, keyholder unlock guard, bound-hands guard)", async () => {
  const h = createHarness();
  await h.connect();
  h.eval(`activePersonaName = "Alex"`);

  // Passage equips cuffs on Mira -> new record with before: null
  await h.hook("naiphone:narrative:passage", {
    source: "story",
    text: "Alex clips steel wrist cuffs onto Mira."
  });
  const miraWorn = h.eval(`getEquippedRestraints(ensurePersona("__PROTAGONIST__"), "char_mira")`);
  assert.equal(miraWorn.length, 1);
  assert.equal(miraWorn[0].archetype, "wrist_cuffs");
  assert.equal(miraWorn[0].material, "steel");

  // Story undo deletes the newly created record
  h.eval(`setPassageHashes([])`);
  await h.eval(`reconcileStoryUndo()`);
  assert.equal(Object.keys(h.eval(`ensurePersona("__PROTAGONIST__").restraints`)).length, 0, "undo deletes before:null record");

  // Locked piece: unknown person opening shows Unlock/Keep chip, keeps piece locked
  const col = await h.eval(`equipNewRestraint("char_mira", { archetype: "collar", lockMode: "keyholder", keyholderId: "__PROTAGONIST__" }, true)`);
  await h.eval(`saveState()`);
  await h.hook("naiphone:narrative:passage", {
    source: "story",
    text: "Someone unlocks Mira's collar."
  });
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${col.restraint.restraintId}"].equipped`), true, "stays worn on unknown opener");
  assert.equal(h.eval(`pendingUnlockChips.length`), 1, "shows Unlock/Keep locked chip");

  // 1.1.1: bound-hands guard. Mira cannot take off her own unlocked ankle cuffs with her hands behind her back.
  await h.eval(`equipNewRestraint("char_mira", { archetype: "wrist_cuffs", handPosition: "behind_back", selfLink: "short" }, true)`);
  const ank = await h.eval(`equipNewRestraint("char_mira", { archetype: "ankle_cuffs" }, true)`);
  await h.eval(`saveState()`);
  await h.hook("naiphone:narrative:passage", { source: "story", text: "Mira takes off the ankle cuffs." });
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${ank.restraint.restraintId}"].equipped`), true, "a wearer with bound hands cannot free herself");
  // Another person can.
  await h.hook("naiphone:narrative:passage", { source: "story", text: "Nora takes off Mira's ankle cuffs." });
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${ank.restraint.restraintId}"].equipped`), false, "another person can take them off");
});

await test("1.1 naiphone:tether:* bus: query/result, release always allowed, auth & omitted restraintId", async () => {
  const h = createHarness();
  await h.connect();
  await h.eval(`equipNewRestraint("char_mira", { archetype: "wrist_cuffs", lockMode: "keyholder", keyholderId: "__PROTAGONIST__", handPosition: "behind_back" }, true)`);

  await h.hook("naiphone:tether:query", { requestId: "tq1" }, "ext_other");
  const qRes = h.host.broadcasts.slice().reverse().find(b => b && b.type === "naiphone:tether:result" && b.requestId === "tq1");
  assert.ok(qRes && qRes.wearers.length === 1);
  assert.equal(qRes.wearers[0].handsState, "bound_back");
  assert.ok("dexterity" in qRes.wearers[0] && "hearingState" in qRes.wearers[0] && "chastityState" in qRes.wearers[0]);

  // Unauthorized tighten rejected
  await h.hook("naiphone:tether:command", { requestId: "tc_bad", action: "tighten", wearerId: "char_mira", keyholderId: "char_nora" }, "ext_other");
  const badAck = h.host.broadcasts.slice().reverse().find(b => b && b.type === "naiphone:tether:commandAck" && b.requestId === "tc_bad");
  assert.equal(badAck.ok, false);

  // Release ALWAYS works even when allowExternalCommands === false
  h.eval(`state.settings.allowExternalCommands = false`);
  await h.hook("naiphone:tether:command", { requestId: "tc_rel", action: "release", wearerId: "char_mira" }, "ext_other");
  const relAck = h.host.broadcasts.slice().reverse().find(b => b && b.type === "naiphone:tether:commandAck" && b.requestId === "tc_rel");
  assert.equal(relAck.ok, true);
  assert.equal(h.eval(`getEquippedRestraints(ensurePersona("__PROTAGONIST__"), "char_mira").length`), 0);
});

await test("1.1 Tier 2 tether_keyholder_turn: registered prompt, valid JSON action, bad JSON ignored", async () => {
  const h = createHarness();
  await h.connect();
  assert.ok(h.host.registeredInstructions.instructions.tether_keyholder_turn, "tether_keyholder_turn registered");

  const cuffs = await h.eval(`equipNewRestraint("__PROTAGONIST__", { archetype: "wrist_cuffs", tightness: "snug", lockMode: "keyholder", keyholderId: "char_mira" }, true)`);
  h.host.budgetReply = { text: '{"action": "tighten", "reason": "testing"}' };
  const res = await h.eval(`runKeyholderTurnForWearer("__PROTAGONIST__", { manual: true })`);
  assert.equal(res.ok, true);
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${cuffs.restraint.restraintId}"].tightness`), "tight");

  // Bad JSON leaves state unchanged
  h.host.budgetReply = { text: "not json at all" };
  const bad = await h.eval(`runKeyholderTurnForWearer("__PROTAGONIST__", { manual: true })`);
  assert.equal(bad.ok, false);
  assert.equal(h.eval(`ensurePersona("__PROTAGONIST__").restraints["${cuffs.restraint.restraintId}"].tightness`), "tight");
});

// ---- 1.0.1: voice calls ----
const CALL_TID = threadIdFor("__PROTAGONIST__", "char_mira", false);
const callHook = (h, callState, extra = {}) => h.hook("naiphone:thread:channelChanged", { requestId: "ch_" + callState, contactId: "char_mira", threadId: CALL_TID, memberIds: ["char_mira", "__PROTAGONIST__"], nearbyIds: [], channel: callState === "ended" ? "text" : "call", callId: "k1", callState, ...extra });
const callBody = h => (h.host.contextSlots.tether_live.threadSections || []).find(s => s.threadId === CALL_TID)?.body || "";
const wear = async (h, wearer, spec) => {
  const r = await h.eval(`equipNewRestraint("${wearer}", ${JSON.stringify(spec)}, true)`);
  assert.equal(r.ok, true, r.reason);
  await h.eval("saveState()");
};

await test("1.0 call: the phrases of each state, while it rings and when it is live", async () => {
  const h = createHarness({ apiVersion: "1.14" });
  await h.connect();
  const say = (ws, ringing) => h.eval(`buildCallPhrases(${JSON.stringify({ phoneAccess: "free", speechState: "clear", hearingState: "clear", ...ws })}, ${ringing}, true).join(" | ")`);
  assert.equal(say({}, true), ""); assert.equal(say({}, false), "");
  assert.match(say({ phoneAccess: "impossible" }, true), /only by voice control or with help, otherwise no answer/);
  assert.match(say({ phoneAccess: "impossible", speechState: "muffled" }, true), /by hand or by voice; no answer unless someone helps/);
  assert.equal(say({ phoneAccess: "impossible" }, false), "phone is on speaker; hands are not free");
  assert.equal(say({ phoneAccess: "clumsy" }, true), "slow to pick up"); assert.equal(say({ phoneAccess: "clumsy" }, false), "");
  assert.match(say({ speechState: "slurred" }, false), /has to guess some/); assert.match(say({ speechState: "muffled" }, false), /write the sounds, not sentences/);
  assert.equal(say({ hearingState: "muffled" }, true), "may not hear the ring"); assert.match(say({ hearingState: "muffled" }, false), /mishears words/);
  assert.equal(say({ hearingState: "blocked" }, true), "does not hear the ring"); assert.equal(say({ hearingState: "blocked" }, false), "cannot hear the caller");
});

await test("1.0 call: a contact in gear, and no typing phrases", async () => {
  const h = createHarness({ apiVersion: "1.14" });
  await h.connect();
  await wear(h, "char_mira", { archetype: "gag", gagStyle: "ball" });
  await wear(h, "char_mira", { archetype: "wrist_cuffs", tightness: "tight", handPosition: "behind_back", selfLink: "short" });
  await callHook(h, "ringing");
  assert.equal(h.host.channelReady[0], "ch_ringing", "the host gets its answer");
  const ring = callBody(h);
  assert.ok(ring && !/typing|texts|muffled sounds/i.test(ring), ring);
  await callHook(h, "live");
  const live = callBody(h);
  assert.match(live, /write the sounds, not sentences/); assert.match(live, /never claim free hands or unrestricted movement/); assert.ok(!/typing|texts/i.test(live), live);
  await callHook(h, "ended");
  assert.ok(!/other person has to guess|write the sounds/.test(callBody(h)));
});

await test("1.0 call: the player in gear, with and without the keyholder", async () => {
  const h = createHarness({ apiVersion: "1.14" });
  await h.connect();
  await wear(h, "__PROTAGONIST__", { archetype: "gag", gagStyle: "ball" });
  await callHook(h, "ringing");
  assert.ok(!/On the call/.test(callBody(h)), "no words yet while it rings");
  await callHook(h, "live");
  const b = callBody(h);
  assert.match(b, /On the call: Alex('s words are slurred| makes only muffled sounds)\. Mira does not know why\./);
  assert.ok(!/gag/i.test(b), "the contact does not learn the cause");
  await callHook(h, "live"); await callHook(h, "live");
  assert.equal(h.host.banners.filter(x => /no safe signal/.test(x.label)).length, 1, "one warning for each call");
  await callHook(h, "ended");
  assert.equal(callBody(h), "");
  const k = createHarness({ apiVersion: "1.14" });
  await k.connect();
  await wear(k, "__PROTAGONIST__", { archetype: "gag", gagStyle: "ball", lockMode: "keyholder", keyholderId: "char_mira" });
  await callHook(k, "live");
  assert.ok(callBody(k).indexOf("remote") >= 0 && callBody(k).indexOf("remote") < callBody(k).indexOf("On the call: Alex"), callBody(k));
  assert.ok(!/does not know why/.test(callBody(k)));
});

await test("1.0 call: a minor near the call, and a host before API 1.14", async () => {
  const h = createHarness({ apiVersion: "1.14" });
  await h.connect();
  await wear(h, "__PROTAGONIST__", { archetype: "gag", gagStyle: "ball" });
  await callHook(h, "live", { nearbyIds: ["char_kid"] });
  assert.equal(callBody(h), "");
  assert.equal(h.host.banners.length, 0);
  const o = createHarness();
  await o.connect();
  await wear(o, "char_mira", { archetype: "gag", gagStyle: "ball" });
  await o.eval("pushContext()");
  await o.hook("naiphone:narrative:passage", { source: "texting", threadId: CALL_TID, inPerson: false, memberIds: ["__PROTAGONIST__", "char_mira"], messages: [] });
  assert.ok(callBody(o) && !/other person has to guess|write the sounds/.test(callBody(o)));
});

// ============================================================================
// 1.1.1: tests for TEST_PLAN items that had no test
// ============================================================================

const P = "__PROTAGONIST__";
const persona = (h) => h.eval(`ensurePersona(activePersonaId)`);
const equip = async (h, wearer, spec) => {
  const r = await h.eval(`equipNewRestraint("${wearer}", ${JSON.stringify(spec)}, true)`);
  assert.equal(r.ok, true, r.reason);
  await h.eval("saveState()");
  return r.restraint.restraintId;
};
const rec = (h, id) => h.eval(`ensurePersona(activePersonaId).restraints["${id}"]`);
const wsOf = (h, wid) => h.eval(`ensureWearerState(ensurePersona(activePersonaId), "${wid}")`);
const sent = (h, type, pred = () => true) => h.host.broadcasts.filter(b => b && b.type === type && pred(b));
const rpcs = (h, method) => h.host.rpcCalls.filter(c => c.method === method);
const hasAction = (node, actionId) => !!node && (node.actionId === actionId || (Array.isArray(node.content) && node.content.some(c => hasAction(c, actionId))));
const pulseOn = async (h) => {
  h.host.pulseAutoAnswer = true;
  await h.hook("naiphone:intimacy:result", { requestId: "pq0", characters: {} });
};

// ---- Plan 1.2: adult gate and cleanup ----

await test("plan 1.2 adult-off: full lock reset, anchor, posture, cue, epochs, Pulse clear, Dressr remove", async () => {
  const h = createHarness();
  await h.connect();
  await pulseOn(h);
  const col = await equip(h, P, { archetype: "collar", lockMode: "keyholder", keyholderId: "char_mira", leashAttached: true });
  await equip(h, P, { archetype: "wrist_cuffs" });
  h.eval(`setWearerAnchor(ensurePersona(activePersonaId), activePersonaId, { kind: "leash", label: "Mira", slack: "short", attachedRestraintId: "${col}", holderId: "char_mira" })`);
  h.eval(`ensureWearerState(ensurePersona(activePersonaId), activePersonaId).posture = "kneeling"`);
  h.eval(`ensureWearerState(ensurePersona(activePersonaId), activePersonaId).pendingCue = "x"`);
  h.eval(`ensurePersona(activePersonaId).restraints["${col}"].inOutfitApp = true`);
  await h.eval("saveState()");
  const epoch0 = wsOf(h, P).controlEpoch;
  h.host.adultContentEnabled = false;
  await h.hook("host:adult-changed", { adultContentEnabled: false });
  const r = rec(h, col);
  assert.equal(r.equipped, false);
  assert.equal(r.lockMode, "none");
  assert.equal(r.keyholderId, null);
  assert.equal(r.lockedSinceTs, null);
  const ws = wsOf(h, P);
  assert.equal(ws.anchor, null);
  assert.equal(ws.posture, "standing");
  assert.equal(ws.pendingCue, null);
  assert.ok(ws.controlEpoch > epoch0);
  assert.equal(ws.lastManualReleaseEpoch, ws.controlEpoch);
  assert.ok(sent(h, "naiphone:intimacy:clearModifier", b => b.characterId === P).length > 0, "clearModifier sent");
  assert.ok(rpcs(h, "removeOutfitItem").some(c => c.params.force === true), "Dressr removeItem with force");
  assert.equal(Object.keys(persona(h).restraints).length, 2, "the inventory stays");
});

await test("plan 1.2 persona fails isAdult: cleanup for that persona only, with Pulse and Dressr", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await pulseOn(h);
  // Persona B has gear too.
  h.host.persona = { personaId: "persona_b", displayName: "Blake", isAdult: true };
  await h.open();
  await equip(h, "persona_b", { archetype: "wrist_cuffs" });
  h.host.persona = { personaId: P, displayName: "Alex", isAdult: true };
  await h.open();
  const cuffs = await equip(h, P, { archetype: "wrist_cuffs" });
  h.eval(`ensurePersona(activePersonaId).restraints["${cuffs}"].inOutfitApp = true`);
  await h.eval("saveState()");
  h.host.broadcasts.length = 0;
  // The age is removed: the host answers false.
  h.host.adultMap[P] = false;
  h.host.persona = { personaId: P, displayName: "Alex" };
  await h.open();
  assert.equal(rec(h, cuffs).equipped, false, "the persona's gear comes off");
  const st = h.getState();
  assert.ok(Object.values(st.personas.persona_b.restraints).some(r => r.equipped), "other personas keep their gear");
  assert.ok(sent(h, "naiphone:intimacy:clearModifier", b => b.characterId === P).length > 0, "Pulse modifier cleared");
  assert.ok(rpcs(h, "removeOutfitItem").length > 0, "Dressr item removed");
  const txt = collectText(h.host.lastRender.root).join(" ");
  assert.ok(txt.includes("Set your persona's age to 18 or more"));
});

await test("plan 1.2 persona isAdult has no answer: gear stays, context, button and modifiers go, then come back", async () => {
  const h = createHarness();
  await h.connect();
  await pulseOn(h);
  await h.act("set:chat_btn", { mode: "modal" });
  const cuffs = await equip(h, P, { archetype: "wrist_cuffs" });
  await h.eval("pushContext()");
  assert.equal(h.host.contextSlots.tether_live.enabled, true);
  h.host.broadcasts.length = 0;
  h.host.adultNoAnswer.add(P);
  h.host.persona = { personaId: P, displayName: "Alex" };
  await h.open();
  assert.equal(rec(h, cuffs).equipped, true, "gear stays");
  assert.equal(h.host.contextSlots.tether_live.enabled, false, "context goes");
  assert.equal(h.host.chatButton.enabled, false, "button goes");
  assert.ok(sent(h, "naiphone:intimacy:clearModifier", b => b.characterId === P).length > 0, "Pulse modifier goes");
  assert.ok(collectText(h.host.lastRender.root).join(" ").includes("Set your persona's age"));
  h.host.adultNoAnswer.delete(P);
  h.host.broadcasts.length = 0;
  await h.open();
  assert.equal(h.host.contextSlots.tether_live.enabled, true, "context comes back");
  assert.equal(h.host.chatButton.enabled, true, "button comes back");
  assert.ok(sent(h, "naiphone:intimacy:setModifier", b => b.characterId === P).length > 0, "modifier comes back");
});

await test("plan 1.2 multi-partner: nearbyIds and Location Chat members with a minor block the chat", async () => {
  const h = createHarness();
  await h.connect();
  await equip(h, "char_mira", { archetype: "wrist_cuffs" });
  const tid = threadIdFor(P, "char_mira", false);
  h.eval(`channelByThread["${tid}"] = "in_person"`);
  await h.eval("pushContext()");
  assert.ok(h.host.contextSlots.tether_live.threadSections.some(s => s.threadId === tid));
  h.host.contacts.find(c => c.lorebookId === "char_mira").nearbyIds = ["char_kid"];
  await h.hook("naiphone:contacts:changed", {});
  assert.ok(!h.host.contextSlots.tether_live.threadSections.some(s => s.threadId === tid), "a minor nearby blocks the chat");
  h.host.contacts.find(c => c.lorebookId === "location-chat").memberIds.push("char_kid");
  await h.hook("naiphone:contacts:changed", {});
  assert.ok(!h.host.contextSlots.tether_live.threadSections.some(s => s.threadId === "location-chat"), "a minor in Location Chat blocks it");
});

await test("plan 1.2 deleted contact: timed lock keeps its time, Pulse and Dressr hear about it", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await pulseOn(h);
  const belt = await equip(h, P, { archetype: "chastity_belt", lockMode: "timed_keyholder", keyholderId: "char_mira", timerDurationMin: 60 });
  h.eval(`ensurePersona(activePersonaId).restraints["${belt}"].inOutfitApp = true`);
  await h.eval("saveState()");
  await equip(h, "char_mira", { archetype: "gag" });
  h.host.broadcasts.length = 0;
  h.host.contacts = h.host.contacts.filter(c => c.lorebookId !== "char_mira");
  delete h.host.adultMap.char_mira;
  await h.hook("naiphone:contacts:changed", {});
  const r = rec(h, belt);
  assert.equal(r.keyholderId, null);
  assert.equal(r.lockMode, "timed", "an unexpired timed_keyholder lock becomes timed");
  assert.equal(r.unlockAtTs, 1060);
  assert.ok(sent(h, "naiphone:intimacy:clearModifier", b => b.characterId === "char_mira").length > 0, "the deleted contact's modifier goes");
  assert.ok(sent(h, "naiphone:outfit:lockItem", b => b.locked === false && b.force === true).length > 0, "Dressr unlocks the piece");
});

// ---- Plan 1.3: limits and consent ----

await test("plan 1.3 limit aliases: immobilization, pain, chastity, sensory_deprivation, hogtie, and normalization", async () => {
  const h = createHarness({ loreEntries: [{ id: "char_mira", name: "Mira", text: "## tether:limits=Immobilization,PAIN" }, { id: "char_nora", name: "Nora", text: "## tether:limits=sensory-deprivation,chastity" }] });
  await h.connect();
  const lim = (w, spec) => h.eval(`checkHardLimitsForRestraint("${w}", ${JSON.stringify(spec)}).ok`);
  assert.equal(lim("char_mira", { archetype: "sleep_sack" }), false);
  assert.equal(lim("char_mira", { archetype: "straightjacket" }), false);
  assert.equal(lim("char_mira", { archetype: "armbinder" }), false);
  assert.equal(lim("char_mira", { archetype: "clamps" }), false);
  assert.equal(lim("char_mira", { archetype: "wrist_cuffs", tightness: "strict" }), false);
  assert.equal(lim("char_mira", { archetype: "wrist_cuffs", tightness: "snug" }), true);
  assert.equal(lim("char_nora", { archetype: "blindfold" }), false);
  assert.equal(lim("char_nora", { archetype: "ear_plugs" }), false);
  assert.equal(lim("char_nora", { archetype: "hood", hoodStyle: "full_hood" }), false);
  assert.equal(lim("char_nora", { archetype: "hood", hoodStyle: "open_harness" }), true);
  assert.equal(lim("char_nora", { archetype: "chastity_cage" }), false);
  assert.equal(lim("char_nora", { archetype: "wrist_cuffs", orgasmLockModifier: true }), false);
  // immobilization also blocks wrists to knees and a rigid anchor.
  const w = await equip(h, "char_mira", { archetype: "wrist_cuffs", selfLink: "unlinked" });
  const k = await equip(h, "char_mira", { archetype: "knee_cuffs" });
  assert.equal(h.eval(`addConnection(ensurePersona(activePersonaId), "char_mira", "${w}", "${k}", "chain", "short", false, "", true).ok`), false);
  assert.equal(h.eval(`addConnection(ensurePersona(activePersonaId), "char_mira", "${w}", "${k}", "chain", "long", false, "", true).ok`), true);
  assert.equal(h.eval(`checkHardLimitsForAnchor("char_mira", "none").ok`), false);
  assert.equal(h.eval(`checkHardLimitsForAnchor("char_mira", "short").ok`), true);
});

await test("plan 1.3 neck_pressure: connections and anchors on a collar", async () => {
  const h = createHarness({ loreEntries: [{ id: "char_mira", name: "Mira", text: "## tether:limits=neck_pressure" }] });
  await h.connect();
  const col = await equip(h, "char_mira", { archetype: "collar", tightness: "light", leashAttached: true });
  const w = await equip(h, "char_mira", { archetype: "wrist_cuffs", selfLink: "unlinked" });
  const conn = (slack, type) => h.eval(`checkHardLimitsForConnection("char_mira", ensurePersona(activePersonaId).restraints["${w}"], ensurePersona(activePersonaId).restraints["${col}"], "${slack}", "${type}").ok`);
  assert.equal(conn("short", "chain"), false);
  assert.equal(conn("none", "chain"), false);
  assert.equal(conn("long", "bar"), false);
  assert.equal(conn("long", "chain"), true);
  assert.equal(h.eval(`checkHardLimitsForAnchor("char_mira", "short", true).ok`), false);
  assert.equal(h.eval(`checkHardLimitsForAnchor("char_mira", "long", true).ok`), true);
});

await test("plan 1.3 Keep hides the limit chip until the limit changes", async () => {
  const h = createHarness();
  await h.connect();
  await equip(h, P, { archetype: "gag" });
  await h.act("nav:tab", { tab: "profiles" });
  await h.act("prof:select", { charId: P });
  await h.act("prof:save", {}, { prof_limits: "gag" });
  const shows = () => hasAction(h.host.lastRender.root, "prof:keep_conflicts");
  assert.ok(shows(), "the chip shows");
  await h.act("prof:keep_conflicts");
  assert.ok(!shows(), "Keep hides the chip");
  assert.equal(Object.values(persona(h).restraints).filter(r => r.equipped).length, 1, "the gear stays");
  await h.act("prof:save", {}, { prof_limits: "gag, pain" });
  assert.ok(shows(), "a changed limit shows the chip again");
});

await test("plan 1.3 Pulse query before the limits check is skipped when Pulse is off", async () => {
  const h = createHarness();
  await h.connect();
  await pulseOn(h);
  h.host.broadcasts.length = 0;
  const p1 = h.eval(`ensureFreshPulseLimitsForContact("char_nora")`);
  await h.flush(20);
  assert.equal(sent(h, "naiphone:intimacy:query").length, 1, "Pulse on: one query");
  await h.fireTimersMs(300);
  await p1;
  h.host.broadcasts.length = 0;
  h.eval(`state.settings.integrations.pulse = false`);
  await h.eval(`ensureFreshPulseLimitsForContact("char_nora")`);
  assert.equal(sent(h, "naiphone:intimacy:query").length, 0, "Pulse off: no query");
});

await test("plan 1.3 consent: unusable JSON and a timeout after 'started' fall back to the offline rules", async () => {
  const h = createHarness({ loreEntries: [{ id: "char_mira", name: "Mira", text: "## tether:wear_attitude=reluctant" }] });
  await h.connect();
  h.host.budgetReply = { text: "Sure, why not!" };
  let r = await h.eval(`checkContactConsent("char_mira", "a gag", { candidates: [{ archetype: "gag" }] })`);
  assert.equal(r.accepted, false, "non-JSON: reluctant refuses a gag offline");
  r = await h.eval(`checkContactConsent("char_mira", "wrist cuffs", { candidates: [{ archetype: "wrist_cuffs" }] })`);
  assert.equal(r.accepted, true, "non-JSON: reluctant accepts plain cuffs offline");
  h.host.holdBudget = true;
  const pending = h.eval(`checkContactConsent("char_mira", "a gag", { candidates: [{ archetype: "gag" }] }).then(x => { globalThis.__c = x; })`);
  await h.flush(40);
  await h.progress("started");
  await h.fireTimersMs(20000);
  await pending;
  assert.equal(h.eval("globalThis.__c.accepted"), false, "timeout: offline rules decide");
});

await test("plan 1.3 shy refuses everything that leads to immobilized, but accepts a lock", async () => {
  const h = createHarness({ loreEntries: [{ id: "char_mira", name: "Mira", text: "## tether:wear_attitude=shy" }] });
  await h.connect();
  const off = (spec, o = {}) => h.eval(`checkOfflineRuleForRestraint("char_mira", ${JSON.stringify(spec)}, "x", ${JSON.stringify(o)}).accepted`);
  for (const a of ["armbinder", "straightjacket", "sleep_sack"]) assert.equal(off({ archetype: a }), false, a);
  assert.equal(off({ archetype: "hood", hoodStyle: "full_hood" }), false);
  assert.equal(off({ archetype: "wrist_cuffs", tightness: "strict" }), false);
  assert.equal(off({ archetype: "wrist_cuffs" }, { leadsToImmobilized: true }), false);
  assert.equal(off({ archetype: "collar", lockMode: "keyholder" }, { isLock: true }), true);
});

await test("plan 1.3 Put back on, undo and Load never bring back a piece against a limit", async () => {
  const h = createHarness({ loreEntries: [{ id: "char_mira", name: "Mira", text: "## tether:limits=gag" }] });
  await h.connect();
  // Load
  const res = h.eval(`importTetherLorebookData([{ id: "e1", text: ${JSON.stringify(["## APP IGNORE", "<<<TETHER_DATA>>>", "[RESTRAINT: Ball]", "archetype: gag", "wearer_lorebook_id: char_mira", "equipped: true", "<<<END_TETHER_DATA>>>"].join("\n"))} }])`);
  assert.ok(res.warnings.length >= 1);
  assert.ok(!Object.values(persona(h).restraints).some(r => r.archetype === "gag" && r.equipped), "Load keeps it off");
  // Put back on after Dressr removed it
  h.host.loreEntries = [];
  await h.hook("naiphone:contacts:changed", {});
  const g = await equip(h, "char_mira", { archetype: "gag" });
  h.eval(`dressrRemovedChips.push({ restraintId: "${g}", wearerId: "char_mira", name: "Gag" })`);
  h.eval(`ensurePersona(activePersonaId).restraints["${g}"].inOutfitApp = false`);
  await h.eval("saveState()");
  h.host.loreEntries = [{ id: "char_mira", name: "Mira", text: "## tether:limits=gag" }];
  await h.hook("naiphone:contacts:changed", {});
  const before = rpcs(h, "addOutfitItem").length;
  await h.act("dressr:put_back", { id: g });
  assert.equal(rpcs(h, "addOutfitItem").length, before, "Put back on refuses it");
});

await test("plan 1.3 an AI that accepts wins over the offline rules", async () => {
  const h = createHarness({ loreEntries: [{ id: "char_mira", name: "Mira", text: "## tether:wear_attitude=reluctant" }] });
  await h.connect();
  h.host.budgetReply = JSON.stringify({ accepted: true, reply: "Fine, put it in." });
  const r = await h.eval(`equipNewRestraint("char_mira", { archetype: "gag" })`);
  assert.equal(r.ok, true, "the AI answer decides");
});

// ---- Plan 1.5 and 1.6: locks, clock, timers, comfort ----

await test("plan 1.5 Add Time on a ready timed_keyholder lock starts the new time from now", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  const id = await equip(h, P, { archetype: "ankle_cuffs", lockMode: "timed_keyholder", keyholderId: "char_mira", timerDurationMin: 30 });
  await h.hook("naiphone:clock:tick", { currTimestamp: 1100, clock: { enabled: true, currTimestamp: 1100 } });
  assert.equal(rec(h, id).timerReady, true);
  const res = h.eval(`addTimeToRestraint(ensurePersona(activePersonaId), ensurePersona(activePersonaId).restraints["${id}"], 60)`);
  assert.equal(res.ok, true);
  assert.equal(rec(h, id).timerReady, false);
  assert.equal(rec(h, id).unlockAtTs, 1160, "the new time starts now");
  assert.ok(rec(h, id).timerDurationMin >= 60);
});

await test("plan 1.6 very long timers: 365 days and 100 years", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  const y = await equip(h, P, { archetype: "chastity_belt", lockMode: "timed", timerDurationMin: 525600 });
  assert.equal(rec(h, y).unlockAtTs, 1000 + 525600);
  const c = await equip(h, "char_mira", { archetype: "collar", lockMode: "timed", timerDurationMin: 52560000 });
  assert.equal(rec(h, c).unlockAtTs, 1000 + 52560000);
  h.eval(`addTimeToRestraint(ensurePersona(activePersonaId), ensurePersona(activePersonaId).restraints["${y}"], 1440)`);
  assert.equal(rec(h, y).timerDurationMin, 525600 + 1440, "timerDurationMin grows");
});

await test("plan 1.6 forward skip: cue cleared, switches for auto-release and long-term pieces", async () => {
  const run = async (settings) => {
    const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
    await h.connect();
    const cuffs = await equip(h, P, { archetype: "wrist_cuffs" });
    const col = await equip(h, P, { archetype: "collar" });
    h.eval(`Object.assign(state.settings, ${JSON.stringify(settings)}); ensureWearerState(ensurePersona(activePersonaId), activePersonaId).pendingCue = "old cue"`);
    await h.eval("saveState()");
    await h.hook("naiphone:clock:tick", { currTimestamp: 1120, clock: { enabled: true, currTimestamp: 1120 } });
    return { cuffs: rec(h, cuffs).equipped, col: rec(h, col).equipped, cue: wsOf(h, P).pendingCue };
  };
  const a = await run({});
  assert.deepEqual(a, { cuffs: false, col: true, cue: null }, "defaults: 120 minutes releases scene gear only");
  const b = await run({ persistWearablesOnSkip: false });
  assert.equal(b.col, false, "persistWearablesOnSkip off: the collar comes off too");
  const c = await run({ autoReleaseOnTimeSkip: false });
  assert.equal(c.cuffs, true, "autoReleaseOnTimeSkip off: nothing comes off");
  assert.equal(c.cue, null, "the cue still clears");
  // 119 minutes is not a large skip.
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  const cf = await equip(h, P, { archetype: "wrist_cuffs" });
  await h.hook("naiphone:clock:tick", { currTimestamp: 1119, clock: { enabled: true, currTimestamp: 1119 } });
  assert.equal(rec(h, cf).equipped, true);
});

await test("plan 1.6 autoDropOnUnlock takes the piece off when its timer ends", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  h.eval(`state.settings.autoDropOnUnlock = true`);
  const id = await equip(h, P, { archetype: "wrist_cuffs", lockMode: "timed", timerDurationMin: 30 });
  await h.hook("naiphone:clock:tick", { currTimestamp: 1030, clock: { enabled: true, currTimestamp: 1030 } });
  assert.equal(rec(h, id).equipped, false);
  assert.equal(rec(h, id).lockMode, "none");
  assert.ok(h.host.banners.some(b => /timer expired/.test(b.label)));
});

await test("plan 1.6 remote_smart over wifi is never out of range", async () => {
  const h = createHarness();
  await h.connect();
  const id = await equip(h, "char_mira", { archetype: "collar", lockMode: "remote_smart", keyholderId: P, connectionMode: "wifi" });
  h.eval(`locationByChar["${P}"] = { locationId: "loc_a", privacy: "private" }; locationByChar["char_mira"] = { locationId: "loc_b", privacy: "private" }`);
  h.eval(`refreshBluetoothRangesAndAnchors(ensurePersona(activePersonaId))`);
  assert.equal(rec(h, id).outOfRange, false);
});

await test("plan 1.6 timer end sends brake_release: -20 for long chastity, -10 only when heated", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await pulseOn(h);
  await equip(h, "char_mira", { archetype: "chastity_cage", lockMode: "timed", timerDurationMin: 400 });
  await equip(h, "char_nora", { archetype: "wrist_cuffs", lockMode: "timed", timerDurationMin: 400 });
  await equip(h, P, { archetype: "ankle_cuffs", lockMode: "timed", timerDurationMin: 400 });
  h.eval(`pulseByChar["char_nora"] = { arousal: 30, arousalBand: "heated", composure: 50, fetchedAt: Date.now() }`);
  await h.hook("naiphone:clock:tick", { currTimestamp: 1400, clock: { enabled: true, currTimestamp: 1400 } });
  const ev = (cid) => sent(h, "naiphone:intimacy:applyEvent", b => b.characterId === cid && b.event === "brake_release");
  assert.equal(ev("char_mira")[0]?.delta, -20, "chastity after 360 minutes");
  assert.equal(ev("char_nora")[0]?.delta, -10, "other gear when heated");
  assert.equal(ev(P).length, 0, "no event when calm");
});

await test("plan 1.6 comfort: posture collar at tight counts, Reassure restarts, reminders off, interval limits", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await equip(h, P, { archetype: "collar", collarStyle: "posture", tightness: "tight" });
  await h.hook("naiphone:clock:tick", { currTimestamp: 1060, clock: { enabled: true, currTimestamp: 1060 } });
  assert.equal(wsOf(h, P).comfortWarned, true, "a tight posture collar counts");
  const n = h.host.banners.length;
  await h.hook("naiphone:clock:tick", { currTimestamp: 1100, clock: { enabled: true, currTimestamp: 1100 } });
  assert.equal(h.host.banners.length, n, "one banner per interval");
  await h.act("act:reassure", { wearerId: P });
  assert.equal(wsOf(h, P).comfortWarned, false, "Reassure starts the interval again");
  h.eval(`state.settings.comfortReminders = false`);
  await h.eval("saveState()");
  await h.hook("naiphone:clock:tick", { currTimestamp: 1300, clock: { enabled: true, currTimestamp: 1300 } });
  assert.equal(wsOf(h, P).comfortWarned, false, "reminders off: no banner");
  await h.act("set:comfort_interval", {}, {}, 500);
  assert.equal(h.getState().settings.comfortIntervalMinutes, 180);
  await h.act("set:comfort_interval", {}, {}, 5);
  assert.equal(h.getState().settings.comfortIntervalMinutes, 30);
  // A light posture collar does not count.
  const h2 = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h2.connect();
  await equip(h2, P, { archetype: "collar", collarStyle: "posture", tightness: "snug" });
  await h2.hook("naiphone:clock:tick", { currTimestamp: 1100, clock: { enabled: true, currTimestamp: 1100 } });
  assert.equal(wsOf(h2, P).comfortWarned, false);
});

// ---- Plan 1.8: context output ----

const ctxOf = (h) => h.host.contextSlots.tether_live;
const tsec = (h, tid) => (ctxOf(h).threadSections || []).find(s => s.threadId === tid)?.body || "";
const MIRA_TID = threadIdFor(P, "char_mira", false);

await test("plan 1.8 no gear and no cue: no context, and the release cue goes after the next passage", async () => {
  const h = createHarness();
  await h.connect();
  await h.eval("pushContext()");
  assert.equal(ctxOf(h).enabled, false);
  assert.equal(ctxOf(h).body, "");
  await equip(h, P, { archetype: "wrist_cuffs" });
  await h.act("act:release_all");
  assert.ok(ctxOf(h).body.includes("released"));
  await h.hook("naiphone:narrative:passage", { source: "story", text: "The evening went on." });
  assert.equal(ctxOf(h).enabled, false, "the cue is gone after one passage");
});

await test("plan 1.8 hidden gear: contacts in the same place read the hidden phrase, the keyholder does not", async () => {
  const h = createHarness();
  await h.connect();
  const belt = await equip(h, P, { archetype: "chastity_belt", lockMode: "keyholder", keyholderId: "char_mira" });
  h.eval(`ensurePersona(activePersonaId).restraints["${belt}"].effectiveConcealed = true`);
  h.eval(`channelByThread["${MIRA_TID}"] = "in_person"; channelByThread["${threadIdFor(P, "char_nora", false)}"] = "in_person"`);
  await h.eval("saveState()");
  await h.eval("pushContext()");
  assert.ok(tsec(h, threadIdFor(P, "char_nora", false)).includes("hidden under clothes; others do not know unless told"));
  assert.ok(!tsec(h, MIRA_TID).includes("hidden under clothes"), "the keyholder knows");
  assert.ok(!tsec(h, MIRA_TID).includes("Reply constraint:"), "player in chat does not get Reply constraint");
  assert.ok(!tsec(h, MIRA_TID).includes("free hands"), "collar does not forbid free hands");
});

await test("plan 1.8 phone phrases: dictation, short texts, in person, and enforcePhoneCue off", async () => {
  const h = createHarness();
  await h.connect();
  await equip(h, "char_mira", { archetype: "wrist_cuffs", handPosition: "behind_back", selfLink: "short" });
  await h.eval("pushContext()");
  assert.ok(tsec(h, MIRA_TID).includes("dictates texts by voice"), "apart: dictation");
  await equip(h, "char_mira", { archetype: "gag", gagStyle: "ball" });
  await h.eval("pushContext()");
  assert.ok(tsec(h, MIRA_TID).includes("only very short, clumsy texts"), "gagged: short texts");
  h.eval(`channelByThread["${MIRA_TID}"] = "in_person"`);
  await h.eval("pushContext()");
  assert.ok(tsec(h, MIRA_TID).includes("cannot operate a phone"), "in person: cannot use phone");
  assert.ok(!tsec(h, MIRA_TID).includes("dictates"));
  h.eval(`channelByThread["${MIRA_TID}"] = "text"`);
  await h.act("set:toggle", { key: "enforcePhoneCue" });
  assert.ok(!/dictat|clumsy texts|operate a phone|voice-dictated/.test(tsec(h, MIRA_TID)), "enforcePhoneCue off: no phone phrase");
});

await test("plan 1.8 story and chat context switches stop only their own output", async () => {
  const h = createHarness();
  await h.connect();
  await equip(h, "char_mira", { archetype: "wrist_cuffs" });
  await h.eval("pushContext()");
  assert.ok(ctxOf(h).sections.length > 0 && ctxOf(h).threadSections.length > 0);
  await h.act("set:toggle", { key: "storyContext" });
  assert.equal(ctxOf(h).sections.length, 0);
  assert.ok(ctxOf(h).threadSections.length > 0);
  await h.act("set:toggle", { key: "storyContext" });
  await h.act("set:toggle", { key: "chatContext" });
  assert.ok(ctxOf(h).sections.length > 0);
  assert.equal(ctxOf(h).threadSections.length, 0);
});

await test("plan 1.8 safeword line: both, only a safeword, only a signal, none", async () => {
  const line = async (tags, gagged) => {
    const h = createHarness({ loreEntries: [{ id: "char_mira", name: "Mira", text: tags }] });
    await h.connect();
    await equip(h, "char_mira", { archetype: gagged ? "gag" : "wrist_cuffs" });
    await h.eval("pushContext()");
    return (ctxOf(h).sections[0]?.body || "").split("\n").find(l => /^Safe/.test(l)) || "";
  };
  assert.equal(await line("## tether:safeword=red", true), 'Safeword: "red" / Safe signal: "three short hums".');
  assert.equal(await line("## tether:safeword=red", false), 'Safeword: "red".');
  assert.equal(await line("## tether:safeword=red tether:safe_signal=none", true), 'Safeword: "red".');
  assert.equal(await line("## tether:safe_signal=two_taps", true), 'Safe signal: "two taps".');
  assert.equal(await line("## tether:note=x", true), "");
});

await test("plan 1.8 lock line: time locked and key location", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await equip(h, "char_mira", { archetype: "chastity_cage", lockMode: "keyholder", keyholderId: P, keyLocation: "the drawer" });
  await h.hook("naiphone:clock:tick", { currTimestamp: 1090, clock: { enabled: true, currTimestamp: 1090 } });
  const body = ctxOf(h).sections[0].body;
  assert.match(body, /Lock: locked 1h 30m, key: the drawer\./);
  assert.match(body, /locked in chastity/);
});

await test("plan 1.8 host with API 1.12: no error, status line and Copy restraint note", async () => {
  const h = createHarness({ apiVersion: "1.12" });
  await h.connect();
  await equip(h, "char_mira", { archetype: "wrist_cuffs" });
  await h.open({ apiVersion: "1.12" });
  const txt = collectText(h.host.lastRender.root).join(" ");
  assert.ok(txt.includes("Host API 1.12 detected"));
  assert.ok(txt.includes("Copy restraint note"));
  await h.eval("pushContext()");
  assert.ok(ctxOf(h).body.includes("### Mira (worn right now)"), "the story gets the body");
});

await test("plan 1.10 Pulse-muted chat gets the standalone block with Style, Limits and Note", async () => {
  const h = createHarness({ loreEntries: [{ id: "char_mira", name: "Mira", text: "## tether:wear_attitude=shy tether:limits=pain tether:note=likes_silk" }] });
  await h.connect();
  h.host.pulseAutoAnswer = true;
  await h.hook("naiphone:intimacy:result", { requestId: "pq1", mutedThreadIds: [MIRA_TID], characters: {} });
  await equip(h, "char_mira", { archetype: "wrist_cuffs" });
  await h.eval("pushContext()");
  const b = tsec(h, MIRA_TID);
  assert.match(b, /Reactions: shy about wearing restraints/);
  assert.match(b, /Limits: pain/);
  assert.match(b, /Note: likes silk/);
  assert.ok(!/Reactions:/.test(ctxOf(h).sections[0].body), "Pulse mode elsewhere: no Reactions line");
});

// ---- Plan 1.9: held Tier 1 action, Tier 2 timing, undo ----

// The persona wears snug wrist cuffs, locked by Mira, with the keyholder AI in "auto".
const autoSetup = async (opts = {}) => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 }, ...opts });
  await h.connect();
  h.eval(`state.settings.keyholderAiMode = "auto"`);
  const id = await equip(h, P, { archetype: "wrist_cuffs", tightness: "snug", lockMode: "keyholder", keyholderId: "char_mira" });
  h.host.holdBudget = true;
  return { h, id };
};
const tight = (h, id) => rec(h, id).tightness;
const storyPassage = (h, text) => h.hook("naiphone:narrative:passage", { source: "story", text });

await test("plan 1.9 held Tier 1 action: dropped when Tier 2 succeeds, also with hold", async () => {
  const { h, id } = await autoSetup();
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  assert.equal(tight(h, id), "snug", "Tier 1 waits for Tier 2");
  assert.equal(h.host.heldBudget.length, 1, "Tier 2 started");
  await h.releaseBudget('{"action": "hold", "reason": "not yet"}');
  assert.equal(tight(h, id), "snug", "hold: the held action is dropped");
  await storyPassage(h, "Mira tightens the wrist cuffs again.");
  await h.releaseBudget('{"action": "loosen"}');
  assert.equal(tight(h, id), "light", "Tier 2 replaces Tier 1");
});

await test("plan 1.9 held Tier 1 action: applied after a failure, a timeout, or a newer passage", async () => {
  let { h, id } = await autoSetup();
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  await h.releaseBudget("no json");
  assert.equal(tight(h, id), "tight", "failure: Tier 1 applies");

  ({ h, id } = await autoSetup());
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  await h.progress("started");
  await h.fireTimersMs(20000);
  assert.equal(tight(h, id), "tight", "20 seconds after started: Tier 1 applies");

  ({ h, id } = await autoSetup());
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  await h.progress("queued");
  await h.fireTimersMs(20000);
  assert.equal(tight(h, id), "snug", "queued: 20 seconds is not the limit");
  await h.fireTimersMs(15 * 60 * 1000);
  assert.equal(tight(h, id), "tight", "15 minutes while queued: Tier 1 applies");

  ({ h, id } = await autoSetup());
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  await storyPassage(h, "The rain goes on outside, and Alex waits.");
  assert.equal(tight(h, id), "tight", "a newer passage applies the held action");
  await h.releaseBudget('{"action": "tighten"}');
  assert.equal(tight(h, id), "tight", "the old Tier 2 result is stale");
});

await test("plan 1.9 held Tier 1 action: dropped after a manual edit, Release All, persona switch, adult-off", async () => {
  let { h, id } = await autoSetup();
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  await h.act("act:loosen", { id });
  assert.equal(tight(h, id), "light");
  await h.releaseBudget("no json");
  assert.equal(tight(h, id), "light", "manual edit: the held action and the late result go");

  ({ h, id } = await autoSetup());
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  await h.act("act:release_all");
  await h.releaseBudget('{"action": "tighten"}');
  assert.equal(rec(h, id).equipped, false, "Release All: the late result is dropped");
  assert.equal(tight(h, id), "snug");

  ({ h, id } = await autoSetup());
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  h.host.persona = { personaId: "persona_b", displayName: "Blake", isAdult: true };
  await h.open();
  await h.releaseBudget("no json");
  assert.equal(h.getState().personas[P].restraints[id].tightness, "snug", "persona switch: dropped");
});

await test("plan 1.9 undo or delete while Tier 2 runs drops the held action and the late result", async () => {
  let { h, id } = await autoSetup();
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  const hashes = await h.eval("getPassageHashes()");
  await h.eval(`setPassageHashes(${JSON.stringify(hashes.slice(0, -1))})`);
  await h.eval("reconcileStoryUndo()");
  await h.releaseBudget('{"action": "tighten"}');
  assert.equal(tight(h, id), "snug", "story undo");

  ({ h, id } = await autoSetup());
  await h.hook("naiphone:narrative:passage", { source: "texting", threadId: MIRA_TID, messages: [{ msgId: "m1", senderId: "char_mira", text: "Mira tightens the wrist cuffs." }] });
  await h.hook("naiphone:thread:messagesRemoved", { threadId: MIRA_TID, msgIds: ["m1"], reason: "delete" });
  await h.releaseBudget("no json");
  assert.equal(tight(h, id), "snug", "chat delete");
});

await test("plan 1.9 Redo while Tier 2 runs: the result waits, then continues or goes", async () => {
  let { h, id } = await autoSetup();
  await h.hook("naiphone:narrative:passage", { source: "texting", threadId: MIRA_TID, messages: [{ msgId: "m1", senderId: "char_mira", text: "Mira tightens the wrist cuffs." }] });
  await h.hook("naiphone:thread:replyRewrite", { phase: "start", requestId: "rw1", threadId: MIRA_TID, msgIds: ["m1"] });
  await h.releaseBudget('{"action": "tighten"}');
  assert.equal(tight(h, id), "snug", "the result waits during the rewrite");
  await h.hook("naiphone:thread:replyRewrite", { phase: "end", requestId: "rw1", threadId: MIRA_TID, msgIds: ["m1"] });
  assert.equal(tight(h, id), "tight", "the old reply stays: the result continues");

  ({ h, id } = await autoSetup());
  await h.hook("naiphone:narrative:passage", { source: "texting", threadId: MIRA_TID, messages: [{ msgId: "m1", senderId: "char_mira", text: "Mira tightens the wrist cuffs." }] });
  await h.hook("naiphone:thread:replyRewrite", { phase: "start", requestId: "rw1", threadId: MIRA_TID, msgIds: ["m1"] });
  await h.releaseBudget('{"action": "tighten"}');
  await h.hook("naiphone:thread:messagesRemoved", { threadId: MIRA_TID, msgIds: ["m1"], reason: "redo" });
  await h.hook("naiphone:thread:replyRewrite", { phase: "end", requestId: "rw1", threadId: MIRA_TID, msgIds: ["m1"] });
  assert.equal(tight(h, id), "snug", "the reply is gone: the result goes");
});

await test("plan 1.9 the deltas of a late Tier 2 action go into the record of their own passage", async () => {
  const { h, id } = await autoSetup();
  await storyPassage(h, "Mira tightens the wrist cuffs.");
  await h.releaseBudget('{"action": "tighten"}');
  assert.equal(tight(h, id), "tight");
  const hashes = await h.eval("getPassageHashes()");
  await h.eval(`setPassageHashes(${JSON.stringify(hashes.slice(0, -1))})`);
  await h.eval("reconcileStoryUndo()");
  assert.equal(tight(h, id), "snug", "undo of that passage takes the late change back");
});

await test("plan 1.9 a second request for the same wearer replaces the waiting one", async () => {
  const { h, id } = await autoSetup();
  h.eval(`runKeyholderTurnForWearer("${P}", { manual: true })`);
  await h.flush(40);
  h.eval(`runKeyholderTurnForWearer("${P}", { manual: true, passageText: "second" })`);
  h.eval(`runKeyholderTurnForWearer("${P}", { manual: true, passageText: "third" })`);
  await h.flush(40);
  assert.equal(h.host.budgetCalls, 1, "one call runs at a time");
  await h.releaseBudget('{"action": "hold"}');
  assert.equal(h.host.heldBudget.length, 1, "only the latest waiting request runs next");
  await h.releaseBudget('{"action": "hold"}');
  assert.equal(h.host.budgetCalls, 2);
  assert.equal(tight(h, id), "snug");
});

await test("plan 1.9 bad Tier 2 answers change nothing, and add_time stays in its limits", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  const id = await equip(h, P, { archetype: "wrist_cuffs", lockMode: "timed_keyholder", keyholderId: "char_mira", timerDurationMin: 60 });
  const run = async (json) => { h.host.budgetReply = { text: json }; return h.eval(`runKeyholderTurnForWearer("${P}", { manual: true })`); };
  assert.equal((await run('{"action": "tighten", "targetId": "nope"}')).ok, false);
  assert.equal((await run('{"action": "set_posture", "posture": "flying"}')).ok, false);
  assert.equal(wsOf(h, P).posture, "standing");
  assert.equal((await run('{"action": "add_time", "minutes": 5000}')).ok, false, "cuffs: at most 1440 minutes");
  assert.equal((await run('{"action": "add_time", "minutes": 0}')).ok, false);
  assert.equal(rec(h, id).unlockAtTs, 1060);
  assert.equal((await run('{"action": "add_time", "minutes": 30}')).ok, true);
  assert.equal(rec(h, id).unlockAtTs, 1090);
});

await test("plan 1.9 keyholderAiMode off, manual, auto, and the per-wearer override", async () => {
  const h = createHarness();
  await h.connect();
  await equip(h, P, { archetype: "wrist_cuffs", lockMode: "keyholder", keyholderId: "char_mira" });
  h.host.budgetCalls = 0;
  for (const mode of ["off", "manual"]) {
    h.eval(`state.settings.keyholderAiMode = "${mode}"`);
    await h.eval("saveState()");
    await storyPassage(h, `Mira tightens the wrist cuffs (${mode}).`);
  }
  assert.equal(h.host.budgetCalls, 0, "off and manual: no call after a passage");
  h.eval(`state.settings.keyholderAiMode = "auto"`);
  h.eval(`ensureWearerState(ensurePersona(activePersonaId), activePersonaId).keyholderAiOverride = "off"`);
  await h.eval("saveState()");
  await storyPassage(h, "Mira tightens the wrist cuffs (override).");
  assert.equal(h.host.budgetCalls, 0, "the override wins");
  await h.act("keyholder:set_override", { wearerId: P, mode: "inherit" });
  await storyPassage(h, "Mira tightens the wrist cuffs (auto).");
  assert.equal(h.host.budgetCalls, 1, "auto: one call");
});

await test("plan 1.9 several keyholders: the contact of the open chat acts, else the last controlled piece", async () => {
  const h = createHarness();
  await h.connect();
  const a = await equip(h, P, { archetype: "wrist_cuffs", lockMode: "keyholder", keyholderId: "char_mira" });
  const b = await equip(h, P, { archetype: "ankle_cuffs", lockMode: "keyholder", keyholderId: "char_nora" });
  h.eval(`ensurePersona(activePersonaId).restraints["${a}"].lastControlledAt = 1; ensurePersona(activePersonaId).restraints["${b}"].lastControlledAt = 2`);
  assert.equal(h.eval(`pickKeyholderForWearer(ensurePersona(activePersonaId), "${P}")`), "char_nora");
  assert.equal(h.eval(`pickKeyholderForWearer(ensurePersona(activePersonaId), "${P}", "char_mira")`), "char_mira");
});

await test("plan 1.9 undo order follows undoSeq, and Release All is never undone", async () => {
  const h = createHarness();
  await h.connect();
  const id = await equip(h, "char_mira", { archetype: "wrist_cuffs", tightness: "light" });
  await storyPassage(h, "Alex tightens Mira's wrist cuffs.");
  await storyPassage(h, "Alex tightens Mira's wrist cuffs once more.");
  assert.equal(tight(h, id), "tight");
  let hashes = await h.eval("getPassageHashes()");
  await h.eval(`setPassageHashes(${JSON.stringify(hashes.slice(0, -1))})`);
  await h.eval("reconcileStoryUndo()");
  assert.equal(tight(h, id), "snug", "only the last passage goes back");
  await h.act("act:release_all");
  hashes = await h.eval("getPassageHashes()");
  await h.eval(`setPassageHashes(${JSON.stringify(hashes.slice(0, -1))})`);
  await h.eval("reconcileStoryUndo()");
  assert.equal(rec(h, id).equipped, false, "after Release All, an undo puts nothing back");
});

await test("plan 1.9 pendingPulseEvents go into the undo record and expire after 15 minutes", async () => {
  const h = createHarness();
  await h.connect();
  await pulseOn(h);
  await equip(h, "char_mira", { archetype: "collar", leashAttached: true });
  await h.act("act:tug_leash", { wearerId: "char_mira" });
  assert.equal(persona(h).pendingPulseEvents.length, 1);
  await storyPassage(h, "Alex tugs the leash and Mira follows.");
  const entry = h.eval("state.appliedStory[state.appliedStory.length - 1]");
  assert.ok(entry && entry.pulseEventIds.length >= 1, "the event goes into the record");
  await h.act("act:tug_leash", { wearerId: "char_mira" });
  h.advanceRealMinutes(16);
  h.eval("prunePendingPulseEvents(ensurePersona(activePersonaId))");
  assert.equal(persona(h).pendingPulseEvents.length, 0, "old events expire");
});

await test("plan 1.3 a hook during the consent call does not lose the new piece", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  h.host.holdBudget = true;
  const pending = h.eval(`equipNewRestraint("char_mira", { archetype: "wrist_cuffs" }).then(x => { globalThis.__eq = x; return saveState(); })`);
  await h.flush(40);
  await h.hook("naiphone:clock:tick", { currTimestamp: 1001, clock: { enabled: true, currTimestamp: 1001 } });
  await h.releaseBudget(JSON.stringify({ accepted: true, reply: "Okay." }));
  await pending;
  assert.equal(h.eval("globalThis.__eq.ok"), true);
  assert.ok(Object.values(h.getState().personas[P].restraints).some(r => r.wearerId === "char_mira" && r.equipped), "the piece is saved");
});

await test("plan 1.3 equip asks Pulse for fresh limits and uses them", async () => {
  const h = createHarness();
  await h.connect();
  await pulseOn(h);
  h.host.pulseAutoAnswer = false;
  h.host.broadcasts.length = 0;
  h.eval(`pulseByChar["char_mira"] = undefined`);
  const pending = h.eval(`equipNewRestraint("char_mira", { archetype: "clamps" }, true).then(x => { globalThis.__eq = x; })`);
  await h.flush(20);
  const q = sent(h, "naiphone:intimacy:query");
  assert.equal(q.length, 1, "one query before the limits check");
  await h.hook("naiphone:intimacy:result", { requestId: q[0].requestId, characters: { char_mira: { arousal: 0, arousalBand: "calm", composure: 80, brakeReasons: [], profileSummary: { limits: ["pain"] } } } });
  await pending;
  assert.equal(h.eval("globalThis.__eq.ok"), false, "the fresh Pulse limit blocks the clamps");
});

// ---- Plan 1.10: messages to other apps ----

await test("plan 1.10 Pulse modifier: limits 0.25 to 2.5, focus sign with a blindfold, isReceptive, fantasyTraits", async () => {
  const h = createHarness({ loreEntries: [
    { id: "char_mira", name: "Mira", text: "## tether:wear_attitude=reluctant tether:role=sub" },
    { id: "char_nora", name: "Nora", text: "## tether:reaction=bratty" }
  ] });
  await h.connect();
  const mod = (w) => plain(h.eval(`computePulseModifierPayload(ensurePersona(activePersonaId), "${w}")`));
  await equip(h, "char_nora", { archetype: "blindfold" });
  assert.equal(mod("char_nora").scaleMods.focus, 0.9, "blindfold: focus -0.10");
  await equip(h, "char_mira", { archetype: "blindfold" });
  assert.equal(mod("char_mira").scaleMods.focus, 1.15, "reluctant with a blindfold: focus +0.15");
  assert.equal(h.eval(`isWearerReceptive("char_mira")`), false, "reluctant wins over role: sub");
  assert.equal(h.eval(`isWearerReceptive("char_nora")`), false, "bratty is not receptive, and not reluctant");
  assert.equal(mod("char_mira").scaleMods.sensitivity, 1.25);
  for (const a of ["gag", "ear_plugs", "clamps", "crotch_rope", "sleep_sack"]) await equip(h, "char_mira", { archetype: a });
  const big = mod("char_mira");
  assert.ok(big.scaleMods.sensitivity <= 2.5 && big.scaleMods.sensitivity > 1.5, "clamped to 2.5 at most");
  assert.ok(!big.traitsAdd.includes("mind_fog"), "fantasyTraits off: no extra traits");
  h.eval(`state.settings.fantasyTraits = true`);
  assert.ok(mod("char_mira").traitsAdd.includes("mind_fog"), "fantasyTraits on");
  const none = mod("char_kid");
  assert.deepEqual(none.scaleMods, {}, "no key at 1.0");
});

await test("plan 1.10 Pulse events: each tactical control sends its own event with a new eventId", async () => {
  const h = createHarness();
  await h.connect();
  await pulseOn(h);
  const col = await equip(h, "char_mira", { archetype: "collar", tightness: "light", leashAttached: true });
  const cuffs = await equip(h, "char_mira", { archetype: "wrist_cuffs", material: "silk", tightness: "light" });
  h.host.broadcasts.length = 0;
  await h.act("act:tighten", { id: cuffs });
  await h.act("act:loosen", { id: cuffs });
  await h.act("act:tug_leash", { wearerId: "char_mira" });
  await h.act("act:reassure", { wearerId: "char_mira" });
  await h.act("act:struggle", { id: cuffs });
  const evs = sent(h, "naiphone:intimacy:applyEvent", b => b.characterId === "char_mira");
  assert.ok(evs.length >= 5, `five controls, ${evs.length} events: ${evs.map(e => e.event).join(",")}`);
  assert.equal(new Set(evs.map(e => e.eventId)).size, evs.length, "every eventId is new");
  // A Pulse older than 1.1.6 gets no reason with brake_release.
  h.eval(`pulseSupportsV116 = false`);
  await h.eval(`sendPulseEvent(ensurePersona(activePersonaId), "char_mira", { event: "brake_release", brakeKind: "focus", delta: -10, reason: "x" })`);
  const last = sent(h, "naiphone:intimacy:applyEvent").pop();
  assert.equal("reason" in last, false);
  void col;
});

await test("plan 1.10 Pulse reactions: autoReleaseOnOverstim loosens only when on, brake_surge shows its notice", async () => {
  const h = createHarness();
  await h.connect();
  const id = await equip(h, "char_mira", { archetype: "wrist_cuffs", tightness: "tight" });
  await h.hook("naiphone:intimacy:event", { characterId: "char_mira", event: "overstimulated" });
  assert.equal(rec(h, id).tightness, "tight", "off: nothing changes");
  h.eval(`state.settings.autoReleaseOnOverstim = true`);
  await h.eval("saveState()");
  await h.hook("naiphone:intimacy:event", { characterId: "char_mira", event: "overstimulated" });
  assert.equal(rec(h, id).tightness, "snug", "on: the tightest piece loosens");
  await h.hook("naiphone:intimacy:event", { characterId: "char_mira", event: "brake_surge" });
  await h.open();
  assert.ok(collectText(h.host.lastRender.root).join(" ").includes("Tension broke"));
});

await test("plan 1.10 Dressr: Tether ignores coverage updates that it caused itself", async () => {
  const h = createHarness();
  await h.connect();
  const bf = await equip(h, "char_mira", { archetype: "blindfold", concealment: "auto" });
  await h.hook("naiphone:outfit:coverageUpdated", { characterId: "char_mira", zones: { eyes: { state: "covered", topItemId: "mask_1" } }, diff: { sourceApp: "tether", slotChanges: [] } });
  assert.equal(rec(h, bf).effectiveConcealed, false, "own update ignored");
  await h.hook("naiphone:outfit:coverageUpdated", { characterId: "char_mira", zones: { eyes: { state: "covered", topItemId: "mask_1" } }, diff: { sourceApp: "dressr", slotChanges: [] } });
  assert.equal(rec(h, bf).effectiveConcealed, true, "other updates count");
});

// A Dressr that replaces the glasses when the blindfold goes on.
const glassesDressr = (p) => ({ ok: true, items: [{ itemId: "it_" + p.itemName.replace(/\W/g, ""), worn: true, replaced: p.itemName === "Glasses" ? [] : (/blindfold/i.test(p.itemName) ? [{ itemId: "gl1", name: "Glasses", slot: "accessory", accessorySlot: "eyes" }] : []) }] });
const glassesBack = (h) => rpcs(h, "addOutfitItem").filter(c => c.params.itemName === "Glasses").length;

await test("plan 1.10 replaced pieces come back after Release All, an undo, and adult-off", async () => {
  // Release All
  let h = createHarness();
  await h.connect();
  h.host.outfitReply = glassesDressr;
  await equip(h, "char_mira", { archetype: "blindfold", name: "Silk Blindfold" });
  await h.act("act:release_all");
  assert.equal(glassesBack(h), 1, "Release All");
  // Undo of a passage that put the blindfold on
  h = createHarness();
  await h.connect();
  h.host.outfitReply = glassesDressr;
  await storyPassage(h, "Alex ties a silk blindfold over Mira's eyes.");
  assert.ok(Object.values(persona(h).restraints).some(r => r.archetype === "blindfold" && r.equipped), "the passage put it on");
  const hashes = await h.eval("getPassageHashes()");
  await h.eval(`setPassageHashes(${JSON.stringify(hashes.slice(0, -1))})`);
  await h.eval("reconcileStoryUndo()");
  assert.equal(glassesBack(h), 1, "undo");
  // Adult-off
  h = createHarness();
  await h.connect();
  h.host.outfitReply = glassesDressr;
  await equip(h, "char_mira", { archetype: "blindfold", name: "Silk Blindfold" });
  await h.hook("host:adult-changed", { adultContentEnabled: false });
  assert.equal(glassesBack(h), 1, "adult-off");
});

await test("plan 1.10 replaced pieces do not come back when clothes only hide the restraint", async () => {
  const h = createHarness();
  await h.connect();
  h.host.outfitReply = glassesDressr;
  await equip(h, "char_mira", { archetype: "blindfold", name: "Silk Blindfold", concealment: "auto" });
  await h.hook("naiphone:outfit:coverageUpdated", { characterId: "char_mira", zones: { eyes: { state: "covered", topItemId: "mask_1" } }, diff: { sourceApp: "dressr", slotChanges: [] } });
  assert.ok(rpcs(h, "removeOutfitItem").length >= 1, "the hidden blindfold leaves Dressr");
  assert.equal(glassesBack(h), 0, "the glasses stay off");
});

await test("plan 1.10 ballet_boots store the shoes first and give them back", async () => {
  const h = createHarness();
  await h.connect();
  h.host.outfitReply = (p) => ({ ok: true, items: [{ itemId: "it_" + p.itemName.replace(/\W/g, ""), worn: true }] });
  await h.hook("naiphone:outfit:coverageResult", { characterId: "char_mira", snapshot: { slots: { footwear: { itemId: "sn1", name: "Sneakers" } }, zones: {} } });
  const id = await equip(h, "char_mira", { archetype: "ballet_boots" });
  assert.equal(rec(h, id).replacedItems[0].name, "Sneakers");
  await h.hook("naiphone:outfit:coverageResult", { characterId: "char_mira", snapshot: { slots: { footwear: { itemId: "it_BalletBoots", name: "Ballet Boots" } }, zones: {} } });
  h.eval(`coverageSnapshots["char_mira"].slots.footwear = null`);
  await h.act("act:unequip", { id });
  await h.act("act:unequip", { id });   // Remove asks for a second tap.
  assert.ok(rpcs(h, "addOutfitItem").some(c => c.params.itemName === "Sneakers" && c.params.slot === "footwear"), "the sneakers come back");
});

await test("plan 1.10 Dressr answers: blockedBy gives a notice and a retry, fallback pieces are sent again after a move", async () => {
  const h = createHarness();
  await h.connect();
  let blocked = true;
  h.host.outfitReply = (p) => blocked
    ? { ok: true, items: [{ itemId: "x", worn: false, blockedBy: [{ itemId: "gloves1", name: "Gloves" }] }] }
    : { ok: true, fallback: true, items: [{ itemId: "it_cuffs", worn: true }] };
  const id = await equip(h, "char_mira", { archetype: "wrist_cuffs", name: "Cuffs" });
  await h.open();
  assert.ok(collectText(h.host.lastRender.root).join(" ").includes("blocked by Gloves"));
  blocked = false;
  const n = rpcs(h, "addOutfitItem").length;
  await h.hook("naiphone:outfit:coverageUpdated", { characterId: "char_mira", zones: {}, diff: { sourceApp: "dressr", slotChanges: [{ action: "removed", prevItemId: "gloves1" }] } });
  assert.equal(rpcs(h, "addOutfitItem").length, n + 1, "retry after the blocker goes");
  assert.equal(rec(h, id).outfitFallback, true);
  h.eval(`locationByChar["char_mira"] = { locationId: "loc_a", privacy: "private" }`);
  h.host.rpcCalls.length = 0;
  // The move: Mapr now reports another place.
  const origRpc = h.host.outfitReply;
  h.host.outfitReply = origRpc;
  h.eval(`locationByChar["char_mira"] = { locationId: "loc_b", privacy: "private" }`);
  await h.eval(`(async () => { const prev = { char_mira: "loc_a" }; const p = ensurePersona(activePersonaId); for (const r of getEquippedRestraints(p, "char_mira")) if (r.outfitFallback && r.hookAEnabled && !r.effectiveConcealed && getKnownLocationId("char_mira") !== prev.char_mira) await syncRestraintAddToDressr(r); })()`);
  assert.equal(rpcs(h, "addOutfitItem").length, 1, "sent again after the move");
});

await test("plan 1.10 Mapr: unknown place shows Range unverified, a leash goes when the holder is elsewhere", async () => {
  const h = createHarness();
  await h.connect();
  await equip(h, "char_mira", { archetype: "wrist_cuffs", name: "BT Cuffs", lockMode: "remote_smart", keyholderId: P, connectionMode: "bluetooth" });
  h.eval(`refreshBluetoothRangesAndAnchors(ensurePersona(activePersonaId))`);
  await h.open();
  let txt = collectText(h.host.lastRender.root).join(" ");
  assert.ok(txt.includes("BT Cuffs: Range unverified"), "unknown place");
  h.eval(`locationByChar["${P}"] = { locationId: "loc_a", privacy: "private" }; locationByChar["char_mira"] = { locationId: "loc_b", privacy: "private" }`);
  h.eval(`refreshBluetoothRangesAndAnchors(ensurePersona(activePersonaId))`);
  await h.eval("saveState()");
  await h.open();
  txt = collectText(h.host.lastRender.root).join(" ");
  assert.ok(txt.includes("BT Cuffs: Out of range"), "known places apart");
  const col = await equip(h, "char_mira", { archetype: "collar", leashAttached: true });
  h.eval(`setWearerAnchor(ensurePersona(activePersonaId), "char_mira", { kind: "leash", label: "Alex", slack: "short", attachedRestraintId: "${col}", holderId: "${P}" })`);
  // The equip step asked the mock Mapr again, so set the two places again.
  h.eval(`locationByChar["${P}"] = { locationId: "loc_a", privacy: "private" }; locationByChar["char_mira"] = { locationId: "loc_b", privacy: "private" }`);
  h.eval(`refreshBluetoothRangesAndAnchors(ensurePersona(activePersonaId))`);
  assert.equal(wsOf(h, "char_mira").anchor, null, "the leash goes");
});

await test("plan 1.10 outside lock badge: shows for a chastity piece from another app, not with Tether's own", async () => {
  const h = createHarness();
  await h.connect();
  h.eval(`dressrSupportsAccessorySlots = true; selectedWearerId = "char_mira"`);
  // Opening the app asks Dressr for the accessories of the selected wearer.
  const answer = async (items) => {
    const n = sent(h, "naiphone:outfit:queryAccessories").length;
    await h.open();
    await h.flush(20);
    const qs = sent(h, "naiphone:outfit:queryAccessories");
    assert.ok(qs.length > n, "the open sends a query");
    await h.hook("naiphone:outfit:accessoriesResult", { requestId: qs[qs.length - 1].requestId, accessories: items });
    await h.flush(20);
  };
  await equip(h, "char_mira", { archetype: "wrist_cuffs" });
  await answer([{ itemId: "ext1", name: "Steel Cage", accessorySlot: "groin", locked: true, keyholderName: "Nora" }]);
  assert.equal(h.eval(`externalGroinLockByWearer["char_mira"].name`), "Steel Cage");
  await equip(h, "char_mira", { archetype: "chastity_belt" });
  await answer([{ itemId: "ext1", name: "Steel Cage", accessorySlot: "groin", locked: true }]);
  assert.equal(h.eval(`externalGroinLockByWearer["char_mira"]`), null);
});

await test("plan 1.10 Tether bus: an unlocked piece with an old keyholderId counts as unassigned, outside commands off", async () => {
  const h = createHarness();
  await h.connect();
  const id = await equip(h, "char_mira", { archetype: "wrist_cuffs", tightness: "light", lockMode: "keyholder", keyholderId: "char_nora" });
  h.eval(`unlockRestraint(ensurePersona(activePersonaId), ensurePersona(activePersonaId).restraints["${id}"])`);
  await h.eval("saveState()");
  assert.equal(rec(h, id).keyholderId, "char_nora");
  await h.hook("naiphone:tether:command", { requestId: "c1", action: "tighten", wearerId: "char_mira", keyholderId: "char_kid" }, "ext_other");
  const ack = h.host.broadcasts.find(b => b && b.type === "naiphone:tether:commandAck" && b.requestId === "c1");
  assert.equal(ack && ack.ok, true, "anyone may tighten an unlocked piece");
  h.eval(`state.settings.allowExternalCommands = false`);
  await h.eval("saveState()");
  await h.hook("naiphone:tether:command", { requestId: "c2", action: "tighten", wearerId: "char_mira" }, "ext_other");
  const ack2 = h.host.broadcasts.find(b => b && b.type === "naiphone:tether:commandAck" && b.requestId === "c2");
  assert.equal(ack2.ok, false, "outside commands off");
});

await test("plan 1.10 each integration switch stops the messages to its app", async () => {
  const h = createHarness();
  await h.connect();
  await pulseOn(h);
  for (const name of Object.keys(plain(h.eval("state.settings.integrations")))) await h.act("set:integration", { name });
  assert.ok(Object.values(h.getState().settings.integrations).every(v => v === false));
  h.host.broadcasts.length = 0;
  h.host.rpcCalls.length = 0;
  await equip(h, "char_mira", { archetype: "wrist_cuffs", handPosition: "behind_back" });
  await h.act("act:release_all");
  await h.eval(`refreshLocationsForCharacters()`);
  await h.eval(`queryVibesIfNeeded()`);
  const types = h.host.broadcasts.map(b => b && b.type).filter(Boolean);
  assert.ok(!types.some(t => /^naiphone:(intimacy|outfit|vibes|location):/.test(t)), types.join(","));
  assert.ok(!h.host.rpcCalls.some(c => /OutfitItem|getEffectiveLocation/.test(c.method)), h.host.rpcCalls.map(c => c.method).join(","));
});

await test("plan 2.6 chat button: Open Tether opens the app, Off hides the button", async () => {
  const h = createHarness();
  await h.connect();
  await h.act("set:chat_btn", { mode: "app" });
  assert.equal(h.host.chatButton.enabled, true);
  assert.equal(h.host.chatButton.openMode, "app");
  await h.act("set:chat_btn", { mode: "off" });
  assert.equal(h.host.chatButton.enabled, false);
});

await test("plan 1.9 a passage that names two people puts gear only on the clear wearer", async () => {
  const h = createHarness();
  await h.connect();
  await storyPassage(h, "Alex ties a silk blindfold over Mira's eyes.");
  const bf = Object.values(persona(h).restraints).filter(r => r.archetype === "blindfold" && r.equipped);
  assert.deepEqual(bf.map(r => r.wearerId), ["char_mira"], "only Mira, not the actor");
  await storyPassage(h, "Alex watches as the guard puts a gag on Mira and Nora.");
  assert.equal(Object.values(persona(h).restraints).filter(r => r.archetype === "gag").length, 0, "no clear wearer: no gear");
});

await test("plan 1.4 a new chastity piece has the orgasm lock on by default", async () => {
  const h = createHarness();
  await h.connect();
  const id = await equip(h, "char_mira", { archetype: "chastity_cage", lockMode: "keyholder", keyholderId: P });
  assert.equal(rec(h, id).orgasmLockModifier, true);
  assert.ok(plain(h.eval(`computePulseModifierPayload(ensurePersona(activePersonaId), "char_mira")`)).traitsAdd.includes("orgasm_lock"));
  h.eval(`initFormDraftForArchetype("chastity_belt")`);
  assert.equal(h.eval("formDraft.orgasmLockModifier"), true, "the form starts with it on");
  h.eval(`initFormDraftForArchetype("wrist_cuffs")`);
  assert.equal(h.eval("formDraft.orgasmLockModifier"), false);
});

await test("ui/ux: numberInput uses numeric initialValue, getWearerKeyholderIds excludes player, unbound import hints show on Active", async () => {
  const h = createHarness();
  await h.connect();
  await h.open();

  // Check gear form timed numberInput is numeric
  await h.act("nav:tab", { tab: "gear" });
  await h.act("form:lock", { val: "timed" });
  const findNodes = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (pred(node)) out.push(node);
    if (Array.isArray(node.content)) node.content.forEach(c => findNodes(c, pred, out));
    return out;
  };
  // 1.1.1: the timer is a text field that takes days, hours, and minutes.
  const timerInputs = findNodes(h.host.lastRender.root, n => n.fieldKey === "form_timer");
  assert.equal(timerInputs.length, 1, "timed lock shows the timer field");
  assert.equal(timerInputs[0].initialValue, "1h");
  for (const ni of findNodes(h.host.lastRender.root, n => n.kind === "numberInput")) {
    assert.equal(typeof ni.initialValue, "number", `numberInput ${ni.fieldKey} initialValue must be number`);
  }

  // Player-held lock must NOT list player as AI keyholder
  const cid = await equip(h, "char_mira", { archetype: "collar", lockMode: "keyholder", keyholderId: P });
  assert.deepEqual(plain(h.eval(`getWearerKeyholderIds(ensurePersona(activePersonaId), "char_mira")`)), [], "player excluded from AI keyholder ids");
  await h.act("nav:tab", { tab: "home" });
  assert.ok(!hasAction(h.host.lastRender.root, "keyholder:act_now"), "no Let Player act now button");

  // Unbound wearer Dressr import hint still renders on Active when wearerIds is empty
  await h.act("act:release_all");
  h.eval(`dressrImportHints.push({ id: "imp_1", wearerId: "char_mira", archetype: "blindfold", label: "Silk Blindfold", itemId: "item_bf" });`);
  await h.act("nav:tab", { tab: "home" });
  assert.ok(hasAction(h.host.lastRender.root, "dressr:import"), "import hint renders on empty Active screen");
  const activeText = collectText(h.host.lastRender.root).join(" ");
  assert.ok(activeText.includes("Silk Blindfold"), "import hint names item");
});

await test("ui/ux: edit restraint in-place, conn:delete derives correct wearer, deep_link focuses contact, per-wearer conflict dismiss", async () => {
  const h = createHarness();
  await h.connect();

  // Edit restraint in-place
  const id = await equip(h, "char_mira", { archetype: "wrist_cuffs", material: "leather", tightness: "light" });
  await h.act("act:edit_restraint", { id });
  assert.equal(h.eval("editingRestraintId"), id);
  assert.equal(h.eval("currentTab"), "gear");
  await h.act("form:tight", { tightness: "snug" });
  await h.act("form:equip");
  assert.equal(h.eval("editingRestraintId"), null);
  assert.equal(rec(h, id).tightness, "snug", "edited in-place");

  // conn:delete derives state for connection's wearer even if selectedWearerId is different
  const ank = await equip(h, "char_mira", { archetype: "ankle_cuffs" });
  h.eval(`addConnection(ensurePersona(activePersonaId), "char_mira", "${id}", "${ank}", "chain", "short", false, "");`);
  assert.equal(h.eval(`deriveWearerState(ensurePersona(activePersonaId), "char_mira").mobility`), "immobilized");
  const connId = h.eval(`ensurePersona(activePersonaId).connections[0].connectionId`);
  h.eval(`selectedWearerId = "${P}";`);
  await h.act("conn:delete", { id: connId });
  assert.equal(h.eval(`ensurePersona(activePersonaId).wearerState["char_mira"].mobility`), "hobbled", "conn:delete re-derived char_mira");

  // Quick modal updates via app:update-modal and includes muted banner + toggle blindfold/gag + global Release All
  await h.command("chat_status_bar", {
    contactId: "char_mira",
    threadId: threadIdFor(P, "char_mira", false),
    isGroup: false,
    memberIds: [P, "char_mira"]
  });
  await h.act("modal:wearer", { wearerId: "char_mira" });
  await h.act("modal:toggle_mute");
  const mText = collectText({ content: h.host.modals.tether_quick.content }).join(" ");
  assert.ok(mText.includes("muted for this chat"), "muted notice shown inside modal");
  await h.act("modal:toggle_blindfold", { wearerId: "char_mira" });
  assert.ok(Object.values(persona(h).restraints).some(r => r.wearerId === "char_mira" && r.archetype === "blindfold" && r.equipped), "modal equipped blindfold");
  await h.act("modal:release_all");
  assert.equal(Object.values(persona(h).restraints).filter(r => r.equipped).length, 0, "modal Release All releases all wearers");

  // deep_link focuses the chat's contact
  await h.hook("app:open", {
    appId: "tether",
    reason: "deep_link",
    params: { contactId: "char_nora", threadId: threadIdFor(P, "char_nora", false), isGroup: false, memberIds: [P, "char_nora"] },
    context: { apiVersion: "1.13", adultContentEnabled: true, activePersona: h.host.persona, clock: h.host.clock }
  });
  await h.flush(60);
  assert.equal(h.eval("selectedWearerId"), "char_nora", "deep_link selects chat contact");

  // per-wearer dismissedLimitConflictSigByWearer
  const g1 = await equip(h, P, { archetype: "gag" });
  const g2 = await equip(h, "char_mira", { archetype: "gag" });
  h.eval(`getProfileOverrides("${P}").limits = ["gag"]; getProfileOverrides("char_mira").limits = ["gag"];`);
  await h.eval(`saveState()`);
  await h.act("prof:keep_conflicts", { wearerId: P });
  assert.equal(h.eval(`getActiveLimitConflictsForWearer(ensurePersona(activePersonaId), "${P}").length`), 0, "P conflict dismissed");
  assert.equal(h.eval(`getActiveLimitConflictsForWearer(ensurePersona(activePersonaId), "char_mira").length`), 1, "Mira conflict remains active");
  assert.ok(g1 && g2);
});

// ---- 1.1.1: UI confirms and defaults ----
const btnTexts = (h) => {
  const out = [];
  const walk = (n) => { if (!n || typeof n !== "object") return; if (Array.isArray(n)) { n.forEach(walk); return; } if (n.kind === "button") out.push(n.text); for (const k of Object.keys(n)) if (typeof n[k] === "object") walk(n[k]); };
  walk(h.host.lastRender.root);
  return out;
};

await test("plan 2.3 Unlock asks twice when a timer runs or another person holds the key", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await h.open();
  const timed = await equip(h, "char_mira", { archetype: "wrist_cuffs", lockMode: "timed_keyholder", keyholderId: P, timerDurationMin: 120 });
  const theirs = await equip(h, "char_mira", { archetype: "ankle_cuffs", lockMode: "keyholder", keyholderId: "char_nora" });
  const mine = await equip(h, "char_mira", { archetype: "collar", lockMode: "keyholder", keyholderId: P });
  await h.act("act:unlock", { id: timed });
  assert.notEqual(rec(h, timed).lockMode, "none", "first tap: still locked");
  assert.ok(btnTexts(h).includes("Confirm Unlock?"));
  assert.ok(h.eval("statusNotice").includes("left on the timer"));
  await h.act("act:unlock", { id: timed });
  assert.equal(rec(h, timed).lockMode, "none", "second tap opens it");
  await h.act("act:unlock", { id: theirs });
  assert.ok(h.eval("statusNotice").includes("holds the key"));
  await h.act("nav:tab", { tab: "home" });
  await h.act("act:unlock", { id: theirs });
  assert.notEqual(rec(h, theirs).lockMode, "none", "another tap between: the confirm starts again");
  await h.act("act:unlock", { id: mine });
  assert.equal(rec(h, mine).lockMode, "none", "the player's own lock with no timer opens with one tap");
});

await test("plan 2.10 Load Backup shows what the backup holds and asks twice", async () => {
  const block = ["## APP IGNORE", "<<<TETHER_DATA>>>", "[RESTRAINT: Red Cuffs]", "archetype: wrist_cuffs", "wearer_lorebook_id: char_mira", "equipped: true",
    "[RESTRAINT: Red Gag]", "archetype: gag", "wearer_lorebook_id: char_mira", "[SET: Evening]", "items: collar@leather", "<<<END_TETHER_DATA>>>"].join("\n");
  const h = createHarness({ loreEntries: [{ id: "tdata", name: "Tether Data", text: block }] });
  await h.connect();
  await h.open();
  await h.act("nav:tab", { tab: "settings" });
  await h.act("data:load");
  assert.ok(!Object.values(persona(h).restraints).some(r => r.name === "Red Cuffs"), "first tap changes nothing");
  const txt = collectText(h.host.lastRender.root).join(" ");
  assert.ok(txt.includes("The backup holds 2 pieces and 1 set."), txt.slice(0, 300));
  assert.ok(btnTexts(h).includes("Confirm Load"));
  await h.act("data:load");
  assert.ok(Object.values(persona(h).restraints).some(r => r.name === "Red Cuffs"), "second tap loads");
  // No blocks: one tap gives the notice, and nothing waits for a confirm.
  const h2 = createHarness();
  await h2.connect();
  await h2.open();
  await h2.act("data:load");
  assert.ok(h2.eval("statusNotice").includes("No Tether backup found in the lorebook."));
  assert.equal(h2.eval("pendingLoadBackup"), false);
});

await test("plan 2.6 Quick modal opens on the bound chat contact, not on the player", async () => {
  const h = createHarness();
  await h.connect();
  await equip(h, "char_mira", { archetype: "wrist_cuffs" });
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: MIRA_TID, isGroup: false, memberIds: [] });
  await h.flush(20);
  assert.equal(h.eval("modalActiveWearerId"), "char_mira");
  assert.ok(collectText({ content: h.host.modals.tether_quick.content }).join(" ").includes("Mira (1 worn)"));
  // Group: the member with gear comes first. The player with gear wins only when no one else wears any.
  await h.command("chat_status_bar", { contactId: "grp", threadId: "grp", isGroup: true, memberIds: [P, "char_nora", "char_mira"] });
  await h.flush(20);
  assert.equal(h.eval("modalActiveWearerId"), "char_mira");
  const h2 = createHarness();
  await h2.connect();
  await equip(h2, P, { archetype: "blindfold" });
  await h2.command("chat_status_bar", { contactId: "char_mira", threadId: MIRA_TID, isGroup: false, memberIds: [] });
  await h2.flush(20);
  assert.equal(h2.eval("modalActiveWearerId"), P, "only the player wears gear");
});

await test("plan 2.6 the chat button is on for a new story, and an old story with Off gets a hint", async () => {
  const h = createHarness();
  await h.connect();
  assert.equal(h.eval("state.settings.chatStatusBarButton"), "modal");
  h.eval(`state.settings.chatStatusBarButton = "off"`);
  await h.eval("saveState()");
  await h.open();
  assert.ok(!collectText(h.host.lastRender.root).join(" ").includes("Turn on the ⛓️ button"), "no hint while no contact wears gear");
  await equip(h, "char_mira", { archetype: "wrist_cuffs" });
  await h.open();
  assert.ok(collectText(h.host.lastRender.root).join(" ").includes("Turn on the ⛓️ button"), "hint");
  await h.act("set:chat_btn_hint_hide");
  assert.ok(!collectText(h.host.lastRender.root).join(" ").includes("Turn on the ⛓️ button"), "Hide removes it");
  h.eval(`state.settings.chatButtonHintDismissed = false`);
  await h.eval("saveState()");
  await h.act("set:chat_btn", { mode: "modal" });
  assert.equal(h.host.chatButton.enabled, true, "Turn on shows the button");
});

await test("plan 2.3 a profile switch asks twice before it drops typed profile text", async () => {
  const h = createHarness();
  await h.connect();
  await h.open();
  await h.act("nav:tab", { tab: "profiles" });
  await h.act("prof:select", { charId: "char_mira" });
  assert.equal(h.eval("selectedProfileId"), "char_mira", "no typed text: one tap");
  await h.act("prof:role", { val: "sub" }, { prof_safeword: "", prof_note: "" });
  assert.ok(!btnTexts(h).includes("Save Profile Overrides (unsaved)"), "unchanged drafts do not count as unsaved");
  await h.act("prof:select", { charId: "char_nora" }, { prof_safeword: "amber" });
  assert.equal(h.eval("selectedProfileId"), "char_mira", "typed text: the first tap stays");
  assert.ok(h.eval("statusNotice").includes("not saved"));
  assert.ok(btnTexts(h).includes("Save Profile Overrides (unsaved)"));
  await h.act("prof:select", { charId: "char_nora" }, { prof_safeword: "amber" });
  assert.equal(h.eval("selectedProfileId"), "char_nora", "second tap switches");
  assert.notEqual(h.eval(`getEffectiveProfile("char_mira").safeword`), "amber", "the typed text was dropped");
});

// ---- 1.1.1: medium-priority UI fixes ----
const screenText = (h) => collectText(h.host.lastRender.root).join(" ");
const findAll = (node, pred, out = []) => {
  if (!node || typeof node !== "object") return out;
  if (pred(node)) out.push(node);
  if (Array.isArray(node.content)) node.content.forEach(c => findAll(c, pred, out));
  return out;
};

await test("plan 2.4 chips, badges, and buttons use plain words, and each lock mode has a help line", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await equip(h, "char_mira", { archetype: "wrist_cuffs", handPosition: "behind_back", lockMode: "keyholder", keyholderId: "char_nora" });
  await h.open();
  await h.act("gear:wearer", { wearerId: "char_mira" });
  await h.act("nav:tab", { tab: "home" });
  const t = screenText(h);
  assert.ok(t.includes("Hands: tied behind back"), t.slice(0, 400));
  assert.ok(t.includes("Key lock") && t.includes("Key: Nora"), "lock badge names the lock and the keyholder");
  assert.ok(!/\b(dex|mob|hear): /.test(t) && !t.includes("Locked 0m"), "no code words, no Locked 0m");
  assert.ok(btnTexts(h).includes("Default (Manual)"), "AI buttons");
  await h.act("nav:tab", { tab: "gear" });
  await h.act("form:lock", { val: "timed_keyholder" });
  assert.ok(btnTexts(h).includes("Timer + key"));
  assert.ok(screenText(h).includes("After the timer ends, the keyholder must still open it."));
  await h.act("nav:tab", { tab: "settings" });
  assert.ok(!btnTexts(h).some(b => /\((ON|OFF)\)/.test(b)), "switches show only the box");
  assert.ok(btnTexts(h).includes("☑ Mapr (not found)"), "an app that never answered");
  await h.hook("naiphone:provider:register", { providerId: "mapr", capability: "location_provider" });
  await h.act("nav:tab", { tab: "settings" });
  assert.ok(btnTexts(h).includes("☑ Mapr"));
});

await test("plan 2.4 time fields take days, hours, and minutes", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  const cases = { "3d": 4320, "2h 30m": 150, "90": 90, "1.5h": 90, "2 days and 4 hours": 3120, "1w": 10080, "abc": null, "5x": null, "0": null, "": null };
  for (const [text, want] of Object.entries(cases)) assert.equal(h.eval(`parseDurationText(${JSON.stringify(text)})`), want, text);
  assert.equal(h.eval("durationInputText(1470)"), "1d 30m");
  await h.open();
  await h.act("nav:tab", { tab: "gear" });
  await h.act("form:arch", { archetype: "wrist_cuffs" });
  await h.act("form:lock", { val: "timed" });
  await h.act("form:equip", {}, { form_timer: "soon" });
  assert.ok(h.eval("statusNotice").includes("Type a timer"));
  assert.equal(Object.values(persona(h).restraints).filter(r => r.equipped).length, 0, "bad text: nothing equipped");
  await h.act("form:equip", {}, { form_timer: "3d" });
  const cuffs = Object.values(persona(h).restraints).find(r => r.equipped);
  assert.equal(cuffs.timerDurationMin, 4320);
  // Add time: a picker when more than one timer runs.
  const second = await equip(h, P, { archetype: "collar", lockMode: "timed", timerDurationMin: 60 });
  await h.act("nav:tab", { tab: "home" });
  assert.ok(hasAction(h.host.lastRender.root, "act:custom_time_target"), "picker for two timers");
  const before = rec(h, second).unlockAtTs;
  await h.act("act:custom_time_target", { id: second });
  await h.act("act:add_time_custom", { id: second }, { custom_add_time: "1d" });
  assert.equal(rec(h, second).unlockAtTs - before, 1440);
  await h.act("act:add_time_custom", { id: second }, { custom_add_time: "later" });
  assert.ok(h.eval("statusNotice").includes("Type a time"));
});

await test("plan 2.4 owned gear and limits take plain words and name the words Tether does not know", async () => {
  const h = createHarness();
  await h.connect();
  const res = plain(h.eval(`parseOwnsText("steel collar, silicone ball gag, collar:posture@leather, Leather Wrist Cuffs (behind back), flying saucer")`));
  assert.deepEqual(res.owns, [
    { archetype: "collar", material: "steel" },
    { archetype: "gag", subtype: "ball", material: "silicone" },
    { archetype: "collar", subtype: "posture", material: "leather" },
    { archetype: "wrist_cuffs", subtype: "behind_back", material: "leather" }
  ]);
  assert.deepEqual(res.unknown, ["flying saucer"]);
  const shown = h.eval(`formatOwnsText(${JSON.stringify(res.owns)})`);
  assert.deepEqual(plain(h.eval(`parseOwnsText(${JSON.stringify(shown)})`)).owns, res.owns, "the shown text reads back the same");
  assert.equal(h.eval(`limitTermKnown("neck_pressure")`), true);
  assert.equal(h.eval(`limitTermKnown("cuffs")`), true);
  assert.equal(h.eval(`limitTermKnown("neck presure")`), false);
  await h.open();
  await h.act("nav:tab", { tab: "profiles" });
  await h.act("prof:select", { charId: "char_mira" });
  await h.act("prof:add_limit", { term: "breath" });
  assert.ok(String(h.eval("profileDraft.limits")).includes("breath"));
  await h.act("prof:save", {}, { prof_limits: "breath, neck presure", prof_owns: "steel collar, flying saucer" });
  const note = h.eval("statusNotice");
  assert.ok(note.includes(`"neck presure"`) && note.includes(`"flying saucer"`), note);
  assert.deepEqual(plain(h.eval(`getEffectiveProfile("char_mira").owns`)), [{ archetype: "collar", material: "steel" }]);
});

await test("plan 2.4 Gear form: rare fields in More options, Dressr slot picker, swap prompt above Equip", async () => {
  const h = createHarness();
  await h.connect();
  await h.open();
  await h.act("nav:tab", { tab: "gear" });
  await h.act("form:arch", { archetype: "wrist_cuffs" });
  const fieldKeys = () => findAll(h.host.lastRender.root, n => !!n.fieldKey).map(n => n.fieldKey);
  assert.ok(!fieldKeys().includes("form_v5_tags") && !fieldKeys().includes("form_note"), "closed by default");
  await h.act("form:more");
  assert.ok(fieldKeys().includes("form_v5_tags") && !fieldKeys().includes("form_accessory_slot"));
  assert.ok(btnTexts(h).includes("Auto (wrist)"));
  await h.act("form:slot", { mode: "custom" });
  assert.ok(fieldKeys().includes("form_accessory_slot"));
  await h.act("form:tight", { tightness: "tight" }, { form_accessory_slot: "left wrist" });
  assert.equal(h.eval("formDraft.accessorySlot"), "left wrist");
  await h.act("form:slot", { mode: "auto" }, { form_accessory_slot: "left wrist" });
  await h.act("form:tight", { tightness: "snug" }, { form_accessory_slot: "left wrist" });
  assert.equal(h.eval("formDraft.accessorySlot"), "", "old typed text does not come back after Auto");
  await h.act("form:slot", { mode: "none" });
  assert.equal(h.eval("formDraft.accessorySlot"), "none");
  assert.ok(btnTexts(h).some(b => b.startsWith("▾ More options (in use)")));
  // Swap prompt
  await h.act("form:equip");
  await h.act("form:arch", { archetype: "wrist_cuffs" });
  await h.act("form:equip");
  const order = findAll(h.host.lastRender.root, n => n.actionId === "form:confirm_swap" || n.actionId === "form:equip").map(n => n.actionId);
  assert.deepEqual(order, ["form:confirm_swap", "form:equip"]);
});

await test("plan 2.4 comfort and Pulse badges offer Loosen and Check in, and say what happened", async () => {
  const h = createHarness();
  await h.connect();
  const strict = await equip(h, "char_mira", { archetype: "wrist_cuffs", tightness: "strict" });
  await equip(h, "char_mira", { archetype: "collar", tightness: "snug" });
  h.eval(`pulseNoticeByWearer["char_mira"] = { overstimBadge: true, tensionBroke: true }`);
  h.eval(`ensureWearerState(ensurePersona(activePersonaId), "char_mira").comfortWarned = true`);
  await h.eval("saveState()");
  await h.open();
  const t = screenText(h);
  assert.ok(t.includes("Mira is overwhelmed") && t.includes("stopped holding back") && t.includes("worn the gear for a long time"), t.slice(0, 500));
  assert.equal(findAll(h.host.lastRender.root, n => n.actionId === "act:loosen_wearer").length, 2);
  await h.act("act:loosen_wearer", { wearerId: "char_mira" });
  assert.equal(rec(h, strict).tightness, "tight", "the tightest piece loosens one step");
  assert.equal(h.eval(`pulseNoticeByWearer["char_mira"].overstimBadge`), false);
});

// ---- 1.1.1: low-priority UI fixes ----
await test("plan 2.3 text and buttons meet the size floors on every tab and in the Quick modal", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await equip(h, "char_mira", { archetype: "wrist_cuffs", lockMode: "timed_keyholder", keyholderId: P, timerDurationMin: 120 });
  await h.open();
  const check = (root, where) => {
    for (const n of findAll(root, x => x.kind === "text" || x.kind === "button")) {
      const px = parseFloat(n.style && n.style.fontSize);
      if (n.kind === "text") assert.ok(px >= 11, `${where}: text "${n.text}" is ${px}px`);
      else {
        assert.ok(px >= 12, `${where}: button "${n.text}" is ${px}px`);
        assert.ok(parseFloat(n.style.minHeight) >= 36, `${where}: button "${n.text}" has no 36px height`);
      }
    }
  };
  for (const tab of ["home", "gear", "profiles", "settings"]) {
    await h.act("nav:tab", { tab });
    if (tab === "gear") {
      if (!findAll(h.host.lastRender.root, x => x.fieldKey === "custom_set_name").length) await h.act("toggle:quicksets");
      await h.act("form:more");
      await h.act("form:lock", { val: "timed" });
    }
    check(h.host.lastRender.root, tab);
  }
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: MIRA_TID, isGroup: false, memberIds: [] });
  await h.flush(20);
  check({ kind: "column", content: h.host.modals.tether_quick.content }, "modal");
});

await test("plan 2.3 each piece has two fixed button rows, and only the tab body scrolls", async () => {
  const h = createHarness();
  await h.connect();
  const id = await equip(h, "char_mira", { archetype: "collar", lockMode: "keyholder", keyholderId: "char_nora" });
  await h.open();
  const rows = findAll(h.host.lastRender.root, n => n.kind === "row" && Array.isArray(n.content) && n.content.some(c => c.payload && c.payload.id === id));
  assert.deepEqual(plain(rows.map(r => r.content.map(c => c.text))), [["Tighten", "Loosen", "Struggle"], ["Edit", "Unlock", "Remove"]]);
  assert.ok(rows.every(r => !r.style.flexWrap && r.content.every(c => c.style.flex === "1")), "no wrap, equal width");
  const root = h.host.lastRender.root;
  assert.ok(hasAction(root.content[0], "nav:tab"), "the tab bar sits outside the scroll area");
  assert.equal(root.content[1].id, "tether-body-home");
  assert.equal(root.content[1].style.overflowY, "auto");
  await h.act("nav:tab", { tab: "settings" });
  assert.equal(h.host.lastRender.root.content[1].id, "tether-body-settings", "a new scroll area for each tab");
});

// ---- 1.1.1: Release 1.1.1 fix plan (Tiers 0-3) ----
await test("tier 0 A: Edit keeps note and image tags after More options was opened and closed", async () => {
  const h = createHarness();
  await h.connect();
  const id = await equip(h, "char_mira", { archetype: "wrist_cuffs", note: "Keep me", v5Tags: "brass padlock" });
  await h.open();
  await h.act("nav:tab", { tab: "gear" });
  await h.act("form:more"); // caches "" for form_note and form_v5_tags in hostDrafts
  await h.act("form:more"); // hides the fold while hostDrafts still has ""
  await h.act("nav:tab", { tab: "home" });
  await h.act("act:edit_restraint", { id });
  await h.act("form:tight", { tightness: "tight" });
  await h.act("form:equip");
  assert.equal(rec(h, id).note, "Keep me", "note preserved across Edit");
  assert.equal(rec(h, id).v5Tags, "brass padlock", "v5Tags preserved across Edit");
});

await test("tier 0 B & C: swap keeps wearer, checks before removing, and handles multi-conflict compound gear", async () => {
  const h = createHarness();
  await h.connect();
  const cuffs = await equip(h, "char_mira", { archetype: "wrist_cuffs", lockMode: "keyholder", keyholderId: "char_nora" });
  const harness = await equip(h, "char_mira", { archetype: "harness" });
  await h.open();
  await h.act("nav:tab", { tab: "gear" });
  await h.act("gear:wearer", { wearerId: "char_mira" });
  // Straightjacket conflicts with BOTH wrist_cuffs and harness
  await h.act("form:arch", { archetype: "straightjacket" });
  await h.act("form:equip");
  const sw = plain(h.eval("pendingSwap"));
  assert.equal(sw.wearerId, "char_mira");
  assert.equal(sw.conflictIds.length, 2, "both conflicting pieces captured");
  assert.equal(sw.hasLockedConflict, true, "locked conflict flagged");
  assert.ok(screenText(h).includes("Includes locked gear."), "lock warning shown in swap prompt");

  // Refused swap keeps old pieces equipped
  h.host.budgetReply = JSON.stringify({ accepted: false, reply: "No." });
  await h.act("form:confirm_swap");
  assert.equal(rec(h, cuffs).equipped, true, "refused swap keeps cuffs");
  assert.equal(rec(h, harness).equipped, true, "refused swap keeps harness");

  // Switching wearer clears pendingSwap
  await h.act("form:equip");
  assert.ok(h.eval("pendingSwap") !== null);
  await h.act("gear:wearer", { wearerId: P });
  assert.equal(h.eval("pendingSwap"), null, "wearer switch clears pendingSwap");

  // Accepted swap removes both conflicts and equips straightjacket on Mira
  h.host.budgetReply = JSON.stringify({ accepted: true, reply: "Fine." });
  await h.act("gear:wearer", { wearerId: "char_mira" });
  await h.act("form:arch", { archetype: "straightjacket" });
  await h.act("form:equip");
  await h.act("form:confirm_swap");
  assert.equal(rec(h, cuffs).equipped, false);
  assert.equal(rec(h, harness).equipped, false);
  const sj = Object.values(persona(h).restraints).find(r => r.equipped && r.wearerId === "char_mira" && r.archetype === "straightjacket");
  assert.ok(sj, "straightjacket equipped on Mira");
});

await test("tier 0 D & tier 2/3 modal: locked removal asks twice, size medium, plain status, Release All count, Unlock, keyholder turn, tab routing, stale notice cleared", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  const bf = await equip(h, "char_mira", { archetype: "blindfold", tightness: "tight", lockMode: "timed_keyholder", keyholderId: "char_nora", timerDurationMin: 120 });
  await equip(h, P, { archetype: "collar" });
  h.eval(`setNotice("Stale settings notice", "info")`);
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: MIRA_TID, isGroup: false, memberIds: [] });
  await h.flush(20);
  const modal = h.host.modals.tether_quick;
  assert.equal(modal.size, "medium");
  const modalText = collectText({ content: modal.content }).join(" ");
  assert.ok(!modalText.includes("Stale settings notice"), "stale main notice cleared on open");
  assert.ok(modalText.includes("Tight") && modalText.includes("2h left"), "plain capitalized status line");
  assert.ok(modalText.includes("Release All (2)"), "Release All shows global count");
  assert.ok(hasAction({ content: modal.content }, "modal:unlock"), "Unlock button present");
  assert.ok(hasAction({ content: modal.content }, "modal:keyholder_act"), "keyholder action button present");

  // Locked blindfold removal requires two taps
  await h.act("modal:toggle_blindfold", { wearerId: "char_mira" });
  assert.equal(rec(h, bf).equipped, true, "first tap does not remove locked blindfold");
  assert.ok(collectText({ content: h.host.modals.tether_quick.content }).join(" ").includes("Confirm Remove?"));
  // Switching wearer clears pendingModalRemoveId
  await h.act("modal:wearer", { wearerId: P });
  await h.act("modal:wearer", { wearerId: "char_mira" });
  await h.act("modal:toggle_blindfold", { wearerId: "char_mira" });
  assert.equal(rec(h, bf).equipped, true, "wearer switch cleared confirm");

  // Two-step modal:unlock works
  await h.act("modal:unlock", { id: bf });
  assert.notEqual(rec(h, bf).lockMode, "none", "first Unlock tap stays locked");
  await h.act("modal:unlock", { id: bf });
  assert.equal(rec(h, bf).lockMode, "none", "second Unlock tap opens it");

  // Keyholder turn from modal works (re-lock first)
  await h.eval(`persona = ensurePersona(activePersonaId); persona.restraints[${JSON.stringify(bf)}].lockMode = "keyholder"; persona.restraints[${JSON.stringify(bf)}].keyholderId = "char_nora";`);
  await h.eval("saveState()");
  h.host.budgetReply = JSON.stringify({ action: "hold", reason: "watching" });
  await h.act("modal:keyholder_act", { wearerId: "char_mira" });
  assert.ok(h.eval("statusNotice").includes("waits"), "modal keyholder turn ran");

  // modal:open_app routes to Active when bound and clears statusNotice
  await h.act("modal:open_app", { wearerId: "char_mira", tab: "home" });
  assert.equal(h.eval("currentTab"), "home");
  assert.equal(h.eval("statusNotice"), "");
});

await test("tier 0 E & tier 2 #9: inv:reequip keeps equipped piece and swaps on zone collision", async () => {
  const h = createHarness();
  await h.connect();
  const invId = await equip(h, "char_mira", { archetype: "wrist_cuffs", name: "Saved Satin Cuffs", material: "silk", tightness: "snug" });
  await h.act("act:unequip", { id: invId });
  await h.act("act:unequip", { id: invId });
  assert.equal(rec(h, invId).equipped, false);
  await h.open();
  await h.act("nav:tab", { tab: "gear" });
  await h.act("gear:wearer", { wearerId: "char_mira" });
  await h.act("toggle:inventory");
  // Re-equip into empty zone: must NOT delete the newly equipped piece!
  await h.act("inv:reequip", { id: invId });
  assert.equal(rec(h, invId), undefined, "old inventory record removed");
  const eq = Object.values(persona(h).restraints).find(r => r.equipped && r.wearerId === "char_mira" && r.name === "Saved Satin Cuffs");
  assert.ok(eq, "newly equipped piece exists with a new ID");

  // Re-equip with zone collision triggers pendingSwap on the inventory row
  const inv2 = await equip(h, "char_mira", { archetype: "gag", name: "Saved Ring Gag" });
  await h.act("act:unequip", { id: inv2 });
  await h.act("act:unequip", { id: inv2 });
  const wornGag = await equip(h, "char_mira", { archetype: "gag", name: "Active Ball Gag" });
  await h.act("inv:reequip", { id: inv2 });
  assert.equal(h.eval("pendingSwap.sourceInvId"), inv2);
  await h.act("form:confirm_swap");
  assert.equal(rec(h, wornGag).equipped, false, "old gag unequipped");
  assert.equal(rec(h, inv2), undefined, "source inventory record removed after swap");
  const eq2 = Object.values(persona(h).restraints).find(r => r.equipped && r.wearerId === "char_mira" && r.name === "Saved Ring Gag");
  assert.ok(eq2, "swapped inventory gag is now equipped");
});

await test("tier 0 F: autoDropOnUnlock removes dropped gear from Dressr on unlock", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  h.eval(`state.settings.autoDropOnUnlock = true`);
  await h.eval("saveState()");
  await h.hook("naiphone:provider:register", { providerId: "dressr", capability: "outfit_provider" });
  const id = await equip(h, "char_mira", { archetype: "collar", lockMode: "keyholder", keyholderId: P });
  h.host.rpcCalls.length = 0;
  await h.act("act:unlock", { id });
  assert.equal(rec(h, id).equipped, false);
  const removed = h.host.rpcCalls.find(c => c.method === "removeOutfitItem" && c.params.characterId === "char_mira");
  assert.ok(removed, "removeOutfitItem sent instead of lockItem when autoDropOnUnlock unequips");
});

await test("tier 1 #1 & #2: resetDrafts clears saved inputs, form:arch preserves shared fields, form:mat clears auto name, gear:wearer exits Edit cleanly", async () => {
  const h = createHarness();
  await h.connect();
  await equip(h, "char_mira", { archetype: "wrist_cuffs" });
  await h.open();
  await h.act("nav:tab", { tab: "gear" });
  await h.act("gear:wearer", { wearerId: "char_mira" });
  await h.act("toggle:quicksets"); // Mira already has a worn collar, so Quick Sets defaults closed
  h.type("custom_set_name", "Evening Set");
  await h.act("set:save_current");
  assert.equal(h.getHostDrafts().custom_set_name, "", "custom_set_name cleared in host drafts");

  // form:arch keeps shared fields and resets archetype-specific fields
  await h.act("form:arch", { archetype: "wrist_cuffs" });
  await h.act("form:tight", { tightness: "tight" });
  await h.act("form:lock", { val: "timed" });
  h.type("form_note", "Shared note");
  h.type("form_timer", "2h");
  await h.act("form:arch", { archetype: "gag" });
  assert.equal(h.eval("formDraft.tightness"), "tight");
  assert.equal(h.eval("formDraft.lockMode"), "timed");
  assert.equal(h.eval("formDraft.timerText"), "2h");
  assert.equal(h.eval("formDraft.note"), "Shared note");

  // Edit mode: form_name blank for auto name, form:mat clears auto name cleanly, gear:wearer exits Edit cleanly
  const cid = await equip(h, "char_mira", { archetype: "collar", material: "leather" });
  await h.act("act:edit_restraint", { id: cid });
  assert.equal(h.eval("formDraft.name"), "", "auto name leaves formDraft.name blank");
  assert.equal(h.host.lastRender.root.content[1].id, `tether-body-gear-edit-${cid}`, "per-piece edit scroll ID");
  assert.ok(collectText(h.host.lastRender.root.content[1].content[0]).join(" ").includes("Edit Restraint"), "Edit card renders at top");
  await h.act("gear:wearer", { wearerId: P });
  assert.equal(h.eval("editingRestraintId"), null);
  assert.equal(h.eval("formDraft.archetype"), "wrist_cuffs", "gear:wearer reset formDraft on Edit exit");
});

await test("tier 1 #4 & #5: unlocked Key kept hidden; editExistingRestraint re-syncs Dressr on rename, slot change, hide+rename, and lock actor switch", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  await h.hook("naiphone:provider:register", { providerId: "dressr", capability: "outfit_provider" });
  const id = await equip(h, "char_mira", { archetype: "wrist_cuffs", name: "Old Cuffs", lockMode: "keyholder", keyholderId: P, keyLocation: "on desk", knowsKeyholder: true });
  await h.act("act:unlock", { id });
  await h.open();
  assert.ok(!screenText(h).includes("Key kept:"), "unlocked restraint hides Key kept:");

  // Re-lock and simulate inOutfitApp = true, then rename via Edit
  await h.eval(`{ const r = ensurePersona(activePersonaId).restraints[${JSON.stringify(id)}]; r.lockMode = "keyholder"; r.keyholderId = ${JSON.stringify(P)}; r.inOutfitApp = true; r.outfitItemId = "old_item_1"; }`);
  await h.eval("saveState()");
  h.host.rpcCalls.length = 0;
  await h.eval(`editExistingRestraint(ensurePersona(activePersonaId), ${JSON.stringify(id)}, { archetype: "wrist_cuffs", name: "New Cuffs", lockMode: "keyholder", keyholderId: ${JSON.stringify(P)} })`);
  await h.flush(20);
  const rm = h.host.rpcCalls.find(c => c.method === "removeOutfitItem");
  const add = h.host.rpcCalls.find(c => c.method === "addOutfitItem");
  assert.ok(rm && rm.params.itemName === "Old Cuffs", "removeOutfitItem uses OLD name");
  assert.ok(add && add.params.itemName === "New Cuffs", "addOutfitItem uses NEW name");

  // Rename + hide in one save uses old name for removeOutfitItem
  h.host.rpcCalls.length = 0;
  await h.eval(`editExistingRestraint(ensurePersona(activePersonaId), ${JSON.stringify(id)}, { archetype: "wrist_cuffs", name: "Hidden Cuffs", concealment: "under_clothes", lockMode: "keyholder", keyholderId: ${JSON.stringify(P)} })`);
  await h.flush(20);
  const rmHide = h.host.rpcCalls.find(c => c.method === "removeOutfitItem");
  assert.ok(rmHide && rmHide.params.itemName === "New Cuffs", "hide+rename removes OLD name");
  assert.equal(rec(h, id).inOutfitApp, false, "cleared inOutfitApp copied onto candidate");

  // Self-timed vs self-keyholder actor switch sends force lockItem
  await h.eval(`{ const r = ensurePersona(activePersonaId).restraints[${JSON.stringify(id)}]; r.concealment = "exposed"; r.effectiveConcealed = false; r.lockMode = "timed"; r.keyholderId = "char_mira"; r.inOutfitApp = true; r.outfitItemId = "item_2"; }`);
  await h.eval("saveState()");
  h.host.broadcasts.length = 0;
  await h.eval(`editExistingRestraint(ensurePersona(activePersonaId), ${JSON.stringify(id)}, { archetype: "wrist_cuffs", name: "Hidden Cuffs", concealment: "exposed", lockMode: "keyholder", keyholderId: "char_mira" })`);
  await h.flush(20);
  const lockMsg = h.host.broadcasts.find(b => b.type === "naiphone:outfit:lockItem");
  assert.ok(lockMsg && lockMsg.force === true && lockMsg.keyholderId === "char_mira", "actor switch forces Dressr lockItem");
});

await test("tier 2 #10 & tier 3 #13/#14: submitActionId wired, Gear tab flex 1.25, plain inventory & Preview context & backup notices", async () => {
  const h = createHarness({ clock: { enabled: true, currTimestamp: 1000 } });
  await h.connect();
  const timed = await equip(h, "char_mira", { archetype: "collar", lockMode: "timed", timerDurationMin: 60 });
  const inv = await equip(h, "char_mira", { archetype: "wrist_cuffs", name: "Test Inv", material: "leather", tightness: "snug" });
  await h.act("act:unequip", { id: inv });
  await h.act("act:unequip", { id: inv });
  await h.open();
  const gearTabBtn = findAll(h.host.lastRender.root, n => n.actionId === "nav:tab" && n.payload && n.payload.tab === "gear")[0];
  assert.equal(gearTabBtn.style.flex, "1.25");

  // custom_add_time Enter submit targets chosen piece
  const before = rec(h, timed).unlockAtTs;
  await h.submit("custom_add_time", "2h");
  assert.equal(rec(h, timed).unlockAtTs - before, 120);

  await h.act("nav:tab", { tab: "gear" });
  await h.act("gear:wearer", { wearerId: "char_mira" });
  await h.act("toggle:inventory");
  assert.ok(screenText(h).includes("Wrist Cuffs • Leather • Snug"), "formatted inventory row");
  const gearInputs = findAll(h.host.lastRender.root, n => n.kind === "textInput");
  assert.equal(gearInputs.find(n => n.fieldKey === "custom_set_name"), undefined, "quicksets closed");
  await h.act("toggle:quicksets");
  await h.act("toggle:connections");
  await h.act("toggle:anchor");
  const openInputs = findAll(h.host.lastRender.root, n => n.kind === "textInput");
  assert.equal(openInputs.find(n => n.fieldKey === "custom_set_name").submitActionId, "set:save_current");
  assert.equal(openInputs.find(n => n.fieldKey === "anchor_label").submitActionId, "anchor:apply");
  assert.equal(openInputs.find(n => n.fieldKey === "form_name").submitActionId, undefined, "form_* must NOT wire submitActionId");

  await h.act("nav:tab", { tab: "profiles" });
  const profInputs = findAll(h.host.lastRender.root, n => n.kind === "textInput");
  for (const fk of ["prof_safeword", "prof_safe_signal", "prof_limits", "prof_owns", "prof_note"]) {
    assert.equal(profInputs.find(n => n.fieldKey === fk).submitActionId, "prof:save", fk);
  }

  await h.act("nav:tab", { tab: "settings" });
  await h.act("toggle:preview");
  assert.ok(!screenText(h).includes(MIRA_TID) && screenText(h).includes("[Mira]"), "Preview context resolves threadId to contact name");
  assert.equal(h.eval(`resolveThreadDisplayName("location-chat")`), "Location Chat");
  assert.equal(h.eval(`resolveThreadDisplayName("nonexistent")`), "Unknown chat");
});

// ---- 1.2.0: Release 1.2.0 (Tiers 4-5) ----
await test("1.2.0 #15 & #19: empty Active quick-starts, released pendingCue before empty state, and Clear cue", async () => {
  const h = createHarness();
  await h.connect();
  const id = await equip(h, "char_mira", { archetype: "wrist_cuffs" });
  await h.act("act:release_wearer", { wearerId: "char_mira" });
  await h.open();
  const t = screenText(h);
  assert.ok(t.includes("Queued for next reply:"), "released wearer cue shown even with no active gear");
  assert.ok(t.includes("Light Tease") && t.includes("Collar & Leash"), "quick-start sets shown on empty Active");
  await h.act("act:clear_cue", { wearerId: "char_mira" });
  assert.equal(h.eval(`ensureWearerState(ensurePersona(activePersonaId), "char_mira").pendingCue`), null);
  await h.act("home:quick_wearer", { wearerId: "char_mira" });
  await h.act("set:open_confirm", { setId: "builtin_light_tease", wearerId: "char_mira", openGear: true });
  assert.equal(h.eval("currentTab"), "gear");
  assert.equal(h.eval("selectedWearerId"), "char_mira");
  assert.equal(h.eval("quickSetConfirmId"), "builtin_light_tease");
  assert.ok(collectText(h.host.lastRender.root.content[1].content[0]).join(" ").includes(`Apply "Light Tease" to Mira`), "confirm panel renders at top");
});

await test("1.2.0 #16: Active card Posture and Clear Anchor target only that card's wearer", async () => {
  const h = createHarness();
  await h.connect();
  await equip(h, "char_mira", { archetype: "collar" });
  await equip(h, P, { archetype: "collar" });
  h.eval(`setWearerAnchor(ensurePersona(activePersonaId), "char_mira", { kind: "furniture", label: "bed frame", slack: "short", attachedRestraintId: null, holderId: null })`);
  await h.eval("saveState()");
  await h.open();
  await h.act("gear:wearer", { wearerId: P }); // Gear tab targets player
  await h.act("nav:tab", { tab: "home" });
  await h.act("act:toggle_posture", { wearerId: "char_mira" });
  await h.act("anchor:posture", { wearerId: "char_mira", val: "kneeling" });
  assert.equal(h.eval(`ensureWearerState(ensurePersona(activePersonaId), "char_mira").posture`), "kneeling");
  assert.equal(h.eval(`ensureWearerState(ensurePersona(activePersonaId), ${JSON.stringify(P)}).posture`), "standing");
  await h.act("anchor:clear", { wearerId: "char_mira" });
  assert.equal(h.eval(`ensureWearerState(ensurePersona(activePersonaId), "char_mira").anchor`), null);
});

await test("1.2.0 #17: Quick Modal shows limit chips, + Wrist Cuffs toggle, and Quick Set shortcut", async () => {
  const h = createHarness();
  await h.connect();
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: MIRA_TID, isGroup: false, memberIds: [] });
  await h.flush(20);
  assert.ok(hasAction({ content: h.host.modals.tether_quick.content }, "modal:open_quickset"));
  await h.act("modal:toggle_wrist_cuffs", { wearerId: "char_mira" });
  const cuffs = Object.values(persona(h).restraints).find(r => r.equipped && r.wearerId === "char_mira" && r.archetype === "wrist_cuffs");
  assert.ok(cuffs, "+ Wrist Cuffs equipped cuffs");
  const mt = collectText({ content: h.host.modals.tether_quick.content }).join(" ");
  assert.ok(mt.includes("Hands:"), "limit chips shown in Quick Modal");

  // Lock cuffs and verify two-tap remove in modal
  await h.eval(`{ const r = ensurePersona(activePersonaId).restraints[${JSON.stringify(cuffs.restraintId)}]; r.lockMode = "keyholder"; r.keyholderId = "char_nora"; }`);
  await h.eval("saveState()");
  await h.act("modal:toggle_wrist_cuffs", { wearerId: "char_mira" });
  assert.equal(rec(h, cuffs.restraintId).equipped, true, "first tap keeps locked cuffs on");
  await h.act("modal:toggle_wrist_cuffs", { wearerId: "char_mira" });
  assert.equal(rec(h, cuffs.restraintId).equipped, false, "second tap removes locked cuffs");

  // Quick Set shortcut closes modal and opens Gear confirm panel
  await h.act("modal:open_quickset", { setId: "builtin_sensory_focus", wearerId: "char_mira" });
  assert.equal(h.host.modals.tether_quick, undefined, "modal closed");
  assert.equal(h.eval("currentTab"), "gear");
  assert.equal(h.eval("quickSetConfirmId"), "builtin_sensory_focus");
});

await test("1.2.0 #18, #20, #22: muted chats on Active/Settings, Struggle helper line, concealment badges", async () => {
  const h = createHarness();
  await h.connect();
  h.eval(`ensurePersona(activePersonaId).mutedThreads.push(${JSON.stringify(MIRA_TID)})`);
  await h.eval("saveState()");
  await equip(h, "char_mira", { archetype: "harness", concealment: "under_clothes" });
  await equip(h, "char_mira", { archetype: "collar", concealment: "exposed" });
  await h.open();
  const ht = screenText(h);
  assert.ok(ht.includes("Muted chats: Mira"), "muted chat visible on Active");
  assert.ok(ht.includes("Hidden under clothes") && ht.includes("Visible"), "concealment badges shown");
  assert.ok(ht.includes("Struggle queues a story beat"), "Struggle/Reassure helper line shown");
  await h.act("nav:tab", { tab: "settings" });
  assert.ok(screenText(h).includes("Muted chats") && btnTexts(h).includes("Unmute"));
  await h.act("set:unmute_thread", { threadId: MIRA_TID });
  assert.equal(persona(h).mutedThreads.length, 0);
});

await test("1.2.0 #21, #23, #24, #25: effect preview without mutation, connection presets, Quick Set defaults/keyholder hiding, stocks posture", async () => {
  const h = createHarness();
  await h.connect();
  await h.open();
  await h.act("nav:tab", { tab: "gear" });
  await h.act("gear:wearer", { wearerId: "char_mira" });
  // Quick Sets defaults open when Mira wears nothing
  assert.ok(findAll(h.host.lastRender.root, n => n.fieldKey === "custom_set_name").length === 1, "Quick Sets open by default when unbound");
  assert.ok(screenText(h).includes("2 pieces: Wrist Cuffs, Blindfold"), "Quick Set summary shown");
  // Light Tease & Timed Self-Bondage hide Keyholder role
  await h.act("set:open_confirm", { setId: "builtin_light_tease" });
  assert.ok(!screenText(h).includes("Keyholder role:"), "Light Tease hides Keyholder role");
  await h.act("set:open_confirm", { setId: "builtin_timed_self" });
  assert.ok(!screenText(h).includes("Keyholder role:"), "Timed Self-Bondage hides Keyholder role");
  // Collar & Leash shows Keyholder role
  await h.act("set:open_confirm", { setId: "builtin_collar_leash" });
  assert.ok(screenText(h).includes("Keyholder role:"), "Collar & Leash shows Keyholder role");
  await h.act("set:cancel_confirm");

  // Effect preview runs without mutating live wearerState
  await h.act("form:arch", { archetype: "wrist_cuffs" });
  await h.act("form:hand_pos", { val: "behind_back" });
  assert.ok(screenText(h).includes("Effect preview:") && screenText(h).includes("tied behind back"));
  assert.equal(h.eval(`ensureWearerState(ensurePersona(activePersonaId), "char_mira").handsState`), "free", "preview did not mutate live state");

  // Equip cuffs + ankles + collar + belt and test Connection presets
  await equip(h, "char_mira", { archetype: "wrist_cuffs", handPosition: "behind_back" });
  await equip(h, "char_mira", { archetype: "ankle_cuffs" });
  await equip(h, "char_mira", { archetype: "collar" });
  await equip(h, "char_mira", { archetype: "belt_anchor" });
  await h.act("toggle:connections");
  const gt = screenText(h);
  assert.ok(gt.includes("Hogtie (rope, short)") && gt.includes("Yoke (bar, short)") && gt.includes("Wrists to waist (strap, short)"));
  await h.act("conn:preset", { presetId: "hogtie" });
  assert.equal(persona(h).connections.length, 1);
  assert.equal(h.eval(`ensureWearerState(ensurePersona(activePersonaId), "char_mira").mobility`), "immobilized");

  // Furniture presets capitalized with slack, stocks sets bent_over posture & keeps lowercase label
  await h.act("toggle:anchor");
  assert.ok(btnTexts(h).includes("Wooden stocks / pillory (no slack)"));
  await h.act("anchor:preset", { idx: 0 });
  const ws = h.eval(`ensureWearerState(ensurePersona(activePersonaId), "char_mira")`);
  assert.equal(ws.anchor.label, "wooden stocks / pillory");
  assert.equal(ws.posture, "bent_over");
});

await test("1.2.0 #26, #27, #28: Profiles hints/edited/persona-scope/reset, Keyholder AI cost note, Settings helper lines", async () => {
  const h = createHarness();
  await h.connect();
  await h.open();
  await h.act("nav:tab", { tab: "profiles" });
  const pt = screenText(h);
  assert.ok(!pt.includes("Pulse limits (read-only):"), "persona hides Pulse limits");
  assert.ok(!pt.includes("Keyholder style"), "persona hides Keyholder style");
  assert.ok(pt.includes("Wear attitude") && pt.includes("Public play"), "persona keeps Wear attitude & Public play");
  assert.ok(pt.includes("Affects offline consent refusals"), "trait hint present");

  await h.act("prof:select", { charId: "char_mira" });
  assert.ok(screenText(h).includes("Keyholder style") && screenText(h).includes("Pulse limits (read-only):"));
  await h.act("prof:role", { val: "sub" });
  assert.ok(screenText(h).includes("Role (edited)"), "edited marker shown");
  assert.ok(btnTexts(h).includes("Reset overrides to lorebook"));
  await h.act("prof:reset_overrides");
  assert.ok(h.eval("statusNotice").includes("safeword and hard limits"), "reset warns about safeword/limits");
  await h.act("prof:reset_overrides");
  assert.equal(Object.keys(h.eval(`getProfileOverrides("char_mira")`)).length, 0, "overrides cleared");

  await h.act("nav:tab", { tab: "settings" });
  const st = screenText(h);
  assert.ok(st.includes("Auto-unequip gear when unlocked"), "renamed autoDropOnUnlock toggle");
  assert.ok(st.includes("Auto runs an extra AI call after each exchange."));
  assert.ok(st.includes("edge_addict") && st.includes("mind_fog"));
  assert.ok(st.includes("Safety releases always work"));
});

await test("Time stop skips AI and offline consent checks for frozen characters", async () => {
  const h = createHarness({
    budgetReply: JSON.stringify({ accepted: false, reply: "Not right now." })
  });
  await h.connect();
  await h.open();
  await h.act("nav:tab", { tab: "profiles" });
  await h.act("prof:select", { charId: "char_mira" });
  await h.act("prof:attitude", { val: "reluctant" });
  await h.act("nav:tab", { tab: "home" });
  await h.act("home:quick_wearer", { wearerId: "char_mira" });

  // 1) Frozen character -> AI consent AND offline reluctant refusal are skipped
  await h.hook("naiphone:time:holdChanged", { held: true, hold: { movableIds: [P] } });
  const beforeAi = h.eval("lastAiConsentCheckCount");
  const gagRes = await h.eval(`equipNewRestraint("char_mira", { archetype: "gag", name: "Frozen Gag" }, false)`);
  assert.equal(gagRes.ok, true, "Gag must equip on frozen reluctant character");
  assert.equal(h.eval("lastAiConsentCheckCount"), beforeAi, "AI consent call must be skipped while frozen");

  // Tightening to strict also skips offline reluctant refusal while frozen
  const gagId = gagRes.restraint.restraintId;
  await h.act("act:tighten", { id: gagId });
  await h.act("act:tighten", { id: gagId });
  const tightGag = rec(h, gagId);
  assert.equal(tightGag.tightness, "strict", "Strict tightening must succeed while frozen");

  // 2) Movable character during time stop -> consent check runs and refuses
  await h.hook("naiphone:time:holdChanged", { held: true, hold: { movableIds: [P, "char_mira"] } });
  const bfMov = await h.eval(`equipNewRestraint("char_mira", { archetype: "blindfold", name: "Movable Blindfold" }, false)`);
  assert.equal(bfMov.ok, false, "Refused blindfold must not equip on movable character");
  assert.equal(h.eval("lastAiConsentCheckCount"), beforeAi + 1, "AI consent call must run for movable character");

  // 3) After time resumes -> consent check runs and refuses again
  await h.hook("naiphone:time:holdChanged", { held: false, hold: null });
  const bfAfter = await h.eval(`equipNewRestraint("char_mira", { archetype: "blindfold", name: "Thawed Blindfold" }, false)`);
  assert.equal(bfAfter.ok, false, "Refused blindfold must not equip after time resumes");
  assert.equal(h.eval("lastAiConsentCheckCount"), beforeAi + 2, "AI consent call must run after time resumes");
});

await test("Persistence & contact safety: loadState guard, includeHidden, failed RPCs keep equipped gear", async () => {
  // 1) Dressr coverage arriving before onHostConnected does not wipe stored state
  const hPre = createHarness({
    initialState: {
      schemaVersion: 1,
      clockMode: "phone",
      lastClockTs: 1000,
      settings: { integrations: { pulse: true, dressr: true, mapr: true, vibes: true, teasr: true } },
      profiles: {},
      personas: {
        [P]: {
          profile: { overrides: {} },
          mutedThreads: [],
          pendingPulseEvents: [],
          restraints: {
            r_pre: {
              restraintId: "r_pre", name: "Leather Collar", archetype: "collar", zone: "neck",
              wearerId: "char_mira", material: "leather", equipped: true, tightness: "snug",
              concealment: "exposed", effectiveConcealed: false, lockMode: "none", keyholderId: null,
              knowsKeyholder: true, keyLocation: "", lockedSinceTs: null, pausedLockedElapsedMin: null,
              unlockAtTs: null, timerDurationMin: null, pausedRemainingMin: null,
              connectionMode: "wifi", outOfRange: false, hookAEnabled: true,
              inOutfitApp: false, outfitItemId: null, replacedItems: [], outfitFallback: true,
              v5Tags: "", note: "", equippedAtTs: 1000, lastControlledAt: 1000, updatedAt: 1000
            }
          },
          connections: [],
          sets: {},
          wearerState: {}
        }
      },
      undoSeq: 0,
      appliedStory: [],
      appliedChat: []
    }
  });
  hPre.host.outfitReply = () => ({ ok: true, items: [{ itemId: "it_col", worn: true }] });
  await hPre.hook("naiphone:provider:register", { providerId: "dressr", capability: "outfit_provider", supportsAccessorySlots: true });
  assert.equal(rec(hPre, "r_pre").equipped, true, "Stored restraint must remain equipped");
  assert.equal(rec(hPre, "r_pre").inOutfitApp, true, "Fallback restraint should resync when Dressr registers");
  assert.equal(rec(hPre, "r_pre").outfitItemId, "it_col");

  // 2) getContacts requests includeHidden: true and keeps hidden contacts' gear
  const h = createHarness({
    contacts: [
      { lorebookId: "char_mira", displayName: "Mira", isGroup: false, inContacts: true, isAdult: true },
      { lorebookId: "char_hidden", displayName: "Hidden NPC", isGroup: false, inContacts: false, isAdult: true },
      { lorebookId: "char_unknown_age", displayName: "NoAge", isGroup: false, inContacts: true, isAdult: true }
    ]
  });
  await h.connect();
  const gcCalls = rpcs(h, "getContacts");
  assert.ok(gcCalls.length > 0 && gcCalls[0].params.includeHidden === true, "getContacts must pass includeHidden: true");
  const hidId = await equip(h, "char_hidden", { archetype: "wrist_cuffs", name: "Hidden Cuffs" });
  const unkId = await equip(h, "char_unknown_age", { archetype: "ankle_cuffs", name: "Unk Cuffs" });
  // Simulate contacts changed while isAdult returns nothing for char_unknown_age (unknown, NOT false)
  h.host.contacts = [
    { lorebookId: "char_mira", displayName: "Mira", isGroup: false, inContacts: true, isAdult: true },
    { lorebookId: "char_hidden", displayName: "Hidden NPC", isGroup: false, inContacts: false, isAdult: true },
    { lorebookId: "char_unknown_age", displayName: "NoAge", isGroup: false, inContacts: true }
  ];
  h.eval(`delete adultMap["char_unknown_age"]`);
  await h.hook("naiphone:contacts:changed", {});
  assert.ok(rec(h, hidId) && rec(h, hidId).equipped, "Hidden contact gear must not be deleted");
  assert.ok(rec(h, unkId) && rec(h, unkId).equipped, "Contact with unknown age must not lose gear");

  // Deleting the contact from contacts list DOES clean up their gear
  h.host.contacts = [{ lorebookId: "char_mira", displayName: "Mira", isGroup: false, inContacts: true, isAdult: true }];
  await h.hook("naiphone:contacts:changed", {});
  assert.equal(rec(h, hidId), undefined, "Deleted contact gear should be cleaned up");
});

await test("Dressr protocol shapes: visibility, snapshotsByChar, object blockedBy, change=removed, slots map, accessorySlot=none", async () => {
  const h = createHarness();
  await h.connect();

  // 1) accessorySlot: "none" omits accessorySlot in addOutfitItem
  await equip(h, "char_mira", { archetype: "wrist_cuffs", name: "Plain Cuffs", accessorySlot: "none" });
  const addPlain = rpcs(h, "addOutfitItem").find(c => c.params && c.params.itemName === "Plain Cuffs");
  assert.ok(addPlain && !("accessorySlot" in addPlain.params), "accessorySlot='none' must omit accessorySlot field");

  // 2) blockedBy as single object + slotChanges[].change === "removed" auto-retries ONCE
  let blocked = true;
  h.host.outfitReply = (p) => blocked
    ? { ok: true, items: [{ itemId: "x", worn: false, blockedBy: { itemId: "glv_1", name: "Silk Gloves" } }] }
    : { ok: true, items: [{ itemId: "it_ank", worn: true }] };
  const beltId = await equip(h, "char_mira", { archetype: "chastity_belt", name: "Steel Belt", concealment: "auto" });
  // Initially concealed by default; expose via real Dressr snapshotsByChar + zones[z].visibility
  h.host.rpcCalls.length = 0;
  await h.hook("naiphone:outfit:coverageResult", {
    characterId: "*",
    supportsAccessorySlots: true,
    snapshotsByChar: {
      char_mira: {
        zones: { groin: { visibility: "exposed" } },
        flags: { isBlindfolded: false, isGagged: false },
        slots: {}
      }
    }
  });
  assert.equal(rec(h, beltId).effectiveConcealed, false, "visibility='exposed' must expose chastity belt");
  assert.equal(rpcs(h, "addOutfitItem").length, 1, "Exposed belt must sync to Dressr");
  assert.equal(rec(h, beltId).inOutfitApp, false);

  blocked = false;
  h.host.rpcCalls.length = 0;
  await h.hook("naiphone:outfit:coverageUpdated", {
    characterId: "char_mira",
    snapshot: { zones: { groin: { visibility: "exposed" } }, slots: {} },
    diff: { sourceApp: "dressr", isBaseline: false, slotChanges: [{ slot: "accessory", change: "removed", prevItemId: "glv_1" }] }
  });
  assert.equal(rpcs(h, "addOutfitItem").length, 1, "Object blockedBy should retry exactly once when change='removed'");
  assert.equal(rec(h, beltId).inOutfitApp, true);
  assert.equal(rec(h, beltId).outfitItemId, "it_ank");

  // 3) queryAccessories parses real Dressr slots map
  const origBroadcast = h.eval("extClient.broadcastHook");
  const accPromise = h.eval(`queryDressrAccessories("char_mira", undefined, 500)`);
  const qMsg = h.host.broadcasts.filter(b => b.type === "naiphone:outfit:queryAccessories").pop();
  assert.ok(qMsg && qMsg.requestId);
  await h.hook("naiphone:outfit:accessoriesResult", {
    requestId: qMsg.requestId,
    characterId: "char_mira",
    known: true,
    slots: {
      wrist: { worn: true, locked: false, items: [{ itemId: "w1", name: "Watch", worn: true, locked: false }] },
      groin: { worn: true, locked: true, items: [{ itemId: "g1", name: "Lock", worn: true, locked: true, keyholder: { id: P, name: "Alex" } }] }
    }
  });
  const accItems = await accPromise;
  assert.equal(accItems.length, 2, "Must flatten Dressr slots map");
  assert.equal(accItems[0].accessorySlot, "wrist");
  assert.equal(accItems[1].accessorySlot, "groin");
  void origBroadcast;
});

if (failed.length > 0) {
  console.log(`\n${failed.length} TETHER HEADLESS TESTS FAILED, ${passed} PASSED:\n  ${failed.join("\n  ")}`);
  process.exit(1);
}
console.log(`\nALL ${passed} TETHER HEADLESS TESTS PASSED!`);
