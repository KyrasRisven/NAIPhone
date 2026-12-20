// Headless test suite for Tether 1.0.1 (apps/tether/NAIPhone-ExtApp-Tether.naiscript)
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
    clearedTimerIds: []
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

  function handleOutbound(msg) {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "app:register") host.manifest = msg.manifest;
    else if (msg.type === "app:set-context") host.contextSlots[msg.slot || "default"] = msg;
    else if (msg.type === "app:set-chat-button") host.chatButton = msg;
    else if (msg.type === "app:render") {
      host.lastRender = msg;
      if (msg.root) checkUi(msg.root);
      if (Array.isArray(msg.roots)) msg.roots.forEach(checkUi);
    } else if (msg.type === "app:open-modal") {
      host.modals[msg.modalId || "default"] = msg;
      if (Array.isArray(msg.content)) msg.content.forEach(checkUi);
    } else if (msg.type === "app:close-modal") {
      delete host.modals[msg.modalId || "default"];
    } else if (msg.type === "naiphone:thread:channelChangedReady") {
      host.channelReady.push(msg.requestId);
    } else if (msg.type === "naiphone:thread:replyRewriteReady") {
      host.rewriteReady.push(msg.requestId);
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
    if (m === "registerLlmInstructions") {
      host.registeredInstructions = p;
      reply(true, { ok: true });
    } else if (m === "getLlmInstruction") {
      reply(true, { text: "" });
    } else if (m === "getContacts") {
      reply(true, { contacts: host.contacts });
    } else if (m === "isAdult") {
      assert.ok(typeof p.contactId === "string" && p.contactId.trim(), "isAdult RPC requires contactId");
      const id = String(p.contactId || "");
      reply(true, { isAdult: host.adultMap[id] === true });
    } else if (m === "getLorebookEntries") {
      reply(true, { entries: host.loreEntries });
    } else if (m === "budgetGenerate") {
      assert.ok(Array.isArray(p.messages) && p.messages.length > 0, "budgetGenerate RPC requires non-empty messages[]");
      host.budgetCalls++;
      reply(true, host.budgetReply);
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
    deliver({
      type: "app:event",
      appId: "tether",
      actionId,
      eventKind: "click",
      payload,
      drafts,
      value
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
    hook,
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
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log("Running Tether 1.0.1 headless test suite...");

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
  assert.ok(miraSection && miraSection.body.includes("remote"), "distant keyholder gets remote note");
  assert.ok(miraSection.body.includes("in secret"), "knowsKeyholder:false tells secret holder");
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
  assert.ok(h.host.contextSlots.tether_live.body.includes("Synergy:"), "Vibes synergy line emitted when bound");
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
  assert.ok(callBody(k).indexOf("remote") >= 0 && callBody(k).indexOf("remote") < callBody(k).indexOf("[ On the call: Alex"), callBody(k));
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

console.log(`\nALL ${passed} TETHER HEADLESS TESTS PASSED!`);
