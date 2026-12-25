// Headless test suite for Drift 1.0.0 (apps/drift/NAIPhone-ExtApp-Drift.naiscript)
// Run with: node apps/drift/drift-headless-test.mjs

import fs from "fs";
import path from "path";
import vm from "vm";
import assert from "assert/strict";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { transform } = require("sucrase");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, "NAIPhone-ExtApp-Drift.naiscript");
const rawScript = fs.readFileSync(SCRIPT_PATH, "utf8");
const scriptBody = rawScript.slice(rawScript.indexOf("---*/") + 5);
const transpiledCode = transform(scriptBody, { transforms: ["typescript"] }).code;

// ============================================================================
// Static QuickJS & file checks
// ============================================================================

assert.ok(!rawScript.includes("\r\n"), "Script must use LF line endings only (no CRLF)");
assert.ok(Buffer.byteLength(rawScript, "utf8") < 2 * 1024 * 1024, "Script must be under 2 MB");
assert.ok(!/\\p\{/.test(rawScript), "No Unicode property escapes (\\p{...}) allowed in QuickJS");
const regexUFlag = /\/(?:\\.|[^\/\r\n])+\/[gimsuy]*u[gimsuy]*/g;
for (const line of scriptBody.split("\n")) {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
  assert.ok(!regexUFlag.test(line), `No /u regex flag allowed in QuickJS: ${trimmed}`);
}
const kwNoSpace = /(?<!\.)\b(?:typeof|delete|void)\(/g;
assert.ok(!kwNoSpace.test(scriptBody), "Keep a space after keywords (typeof (x), not typeof(x))");

const INPUT_FIELDS = {
  numberInput: ["label", "fieldKey", "initialValue", "placeholder", "disabled", "immediate", "changeActionId", "submitActionId", "changePayload", "style", "id", "kind"],
  sliderInput: ["label", "fieldKey", "initialValue", "min", "max", "step", "disabled", "immediate", "changeActionId", "changePayload", "payload", "style", "id", "kind"]
};
function checkUi(node) {
  if (!node || typeof node !== "object") return;
  const allowed = INPUT_FIELDS[node.kind];
  if (allowed) {
    for (const k of Object.keys(node)) assert.ok(allowed.includes(k), `${node.kind} has unknown field "${k}"`);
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

// ============================================================================
// Mock host harness
// ============================================================================

function createHarness(opts = {}) {
  const host = {
    adultContentEnabled: opts.adultContentEnabled !== undefined ? opts.adultContentEnabled : true,
    persona: opts.persona ? { ...opts.persona } : { personaId: "__PROTAGONIST__", displayName: "Alex" },
    contacts: opts.contacts ? JSON.parse(JSON.stringify(opts.contacts)) : [
      { lorebookId: "char_mira", displayName: "Mira", isGroup: false, inContacts: true },
      { lorebookId: "char_nora", displayName: "Nora", isGroup: false, inContacts: true },
      { lorebookId: "char_kid", displayName: "Toby", isGroup: false, inContacts: true }
    ],
    adultMap: opts.adultMap ? { ...opts.adultMap } : {
      __PROTAGONIST__: true,
      persona_b: true,
      char_mira: true,
      char_nora: true,
      char_kid: false
    },
    clock: opts.clock ? { ...opts.clock } : { enabled: true, currTimestamp: 1000, hour: 16, minute: 40, formatted: "16:40" },
    loreEntries: opts.loreEntries || [],
    hexConsumeCalls: [],
    manifest: null,
    contextSlots: {},
    visualTags: null,
    chatButton: null,
    busPackets: [],
    rpcCalls: [],
    hostMessages: [],
    lastRender: null,
    lastModal: null,
    directSends: [],
    toasts: []
  };

  const storyStorage = new Map();
  const historyStorage = new Map();
  const hooks = new Map();
  let appListener = null;

  const api = {
    v1: {
      script: { id: "naiphone-ext-drift" },
      storyStorage: {
        get: async k => storyStorage.has(k) ? storyStorage.get(k) : null,
        set: async (k, v) => { storyStorage.set(k, v); }
      },
      historyStorage: {
        get: async k => historyStorage.has(k) ? historyStorage.get(k) : null,
        set: async (k, v) => { historyStorage.set(k, v); }
      },
      timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: id => clearTimeout(id) },
      hooks: { register: (name, fn) => { hooks.set(name, fn); } },
      ui: { toast: (msg, o) => { host.toasts.push({ msg, type: o?.type || "info" }); } },
      messaging: {
        onMessage: fn => { appListener = fn; },
        broadcast: async msg => { await dispatchToHost(msg); },
        send: async (target, msg) => {
          if (msg && msg.type === "naiphone:drift:result") host.directSends.push({ target, msg });
          await dispatchToHost(msg);
        }
      }
    }
  };

  async function dispatchToHost(msg) {
    if (!msg || typeof msg !== "object") return;
    host.hostMessages.push(msg);
    if (msg.type === "app:register") {
      host.manifest = msg.manifest;
      await sendToApp({ type: "app:registered", ok: true });
      return;
    }
    if (msg.type === "app:render") {
      checkUi(msg.root);
      host.lastRender = msg;
      return;
    }
    if (msg.type === "app:open-modal") {
      for (const c of (msg.content || [])) checkUi(c);
      host.lastModal = msg;
      return;
    }
    if (msg.type === "app:set-context") {
      host.contextSlots[msg.slot] = msg;
      return;
    }
    if (msg.type === "app:set-character-visual-tags") {
      host.visualTags = msg;
      return;
    }
    if (msg.type === "app:set-chat-button") {
      host.chatButton = msg;
      return;
    }
    if (msg.type === "naiphone:bus:packet") {
      host.busPackets.push(msg);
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
      if (msg.method === "getLorebookEntries") return respond(true, { entries: host.loreEntries });
      if (msg.method === "getClockState") return respond(true, { currTimestamp: host.clock.currTimestamp, clock: host.clock });
      if (msg.method === "getHexState") {
        host.hexConsumeCalls.push(msg.params);
        return respond(true, { active: true, readout: "warmth +5" });
      }
      if (msg.method === "appendThreadMessages") return respond(true, { added: 1, triggered: false });
      return respond(false, undefined, `Unhandled mock RPC: ${msg.method}`);
    }
  }

  async function sendToApp(msg) {
    if (!appListener) return;
    const envelope = Object.assign({ protocol: "naiphone-ext/1.0" }, msg);
    await appListener("chat-simulator-v3", envelope);
    await flush();
  }
  async function flush(n = 6) {
    for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r));
  }

  const sandbox = { api, console, setTimeout, clearTimeout, Promise, JSON, Math, Date, RegExp, Array, Object, String, Number, Boolean, Set, Map, Error };
  vm.createContext(sandbox);
  vm.runInContext(transpiledCode, sandbox, { filename: "NAIPhone-ExtApp-Drift.js" });

  return {
    host,
    storyStorage,
    historyStorage,
    hooks,
    sendToApp,
    flush,
    async boot() {
      await flush();
      await sendToApp({ type: "host:ready", coreScriptId: "core", adultContentEnabled: host.adultContentEnabled });
      await flush(10);
    },
    async open() {
      await sendToApp({ type: "app:open", context: { adultContentEnabled: host.adultContentEnabled } });
      await flush(8);
    },
    async act(actionId, payload = {}, drafts = {}, value = undefined) {
      await sendToApp({ type: "app:event", actionId, payload, drafts, value });
      await flush(8);
    },
    getState() {
      const raw = storyStorage.get("drift_state_v1");
      return raw ? JSON.parse(raw) : null;
    }
  };
}

// ============================================================================
// Tests
// ============================================================================

async function runTests() {
  // 1. Manifest, Sandbox default, no dress_habit / no Dressr calls, 3-check adult gate
  {
    const h = createHarness();
    await h.boot();
    assert.equal(h.host.manifest.appId, "drift");
    assert.equal(h.host.manifest.adultOnly, true);
    assert.equal(h.host.manifest.handlesReplyRewrite, true);
    assert.equal(h.host.manifest.handlesChannelChange, true);
    await h.open();
    const homeTxt = collectText(h.host.lastRender.root);
    assert.ok(homeTxt.some(t => t.includes("Mode: Sandbox")), "Defaults to Sandbox mode");
    assert.ok(!homeTxt.some(t => t.includes("Toby")), "Underage contact must be hidden");
    const codeOnly = scriptBody.split("\n").filter(l => !l.trim().startsWith("//")).join("\n");
    assert.ok(!codeOnly.includes("removeOutfitItem"), "No legacy removeOutfitItem calls");
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "dress_habit" });
    assert.ok(!h.host.busPackets.some(p => p.topic === "naiphone:outfit:removeItem"), "dress_habit blocked while OFF");
    await h.act("player:induce", { contactId: "char_mira" });
    assert.equal(h.getState()?.personas?.__PROTAGONIST__?.playerTrance || null, null, "reverse hypnosis blocked while OFF");
    console.log("PASS 1: Manifest, Sandbox default & Phase 2 opt-in defaults OFF");
  }

  // 2. Underage persona lock screen
  {
    const h = createHarness({ adultMap: { __PROTAGONIST__: false, char_mira: true } });
    await h.boot();
    await h.open();
    assert.ok(collectText(h.host.lastRender.root).some(t => t.includes("Set your persona's age to 18")));
    console.log("PASS 2: Underage persona lock screen");
  }

  // 3. Sandbox cast, Hex consume:false, Pulse setModifier, hard-limit union blocking
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("subject:open", { contactId: "char_mira" });
    assert.equal(h.host.hexConsumeCalls[0].consume, false, "getHexState MUST use consume: false");

    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "induce" });
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "induce" }); // depth 60 -> suggestible
    const sub = h.getState().personas.__PROTAGONIST__.subjects.char_mira;
    assert.equal(sub.tranceDepth, 60);
    const mod = h.host.busPackets.filter(p => p.topic === "naiphone:intimacy:setModifier").pop();
    assert.ok(mod && mod.payload.scaleMods.focus < 1.0 && mod.payload.traitsAdd.includes("mind_fog"));

    // Pulse reports denial hard limit -> blocks orgasm_denial even in Sandbox
    await h.sendToApp({ type: "naiphone:intimacy:pushSnapshot", characterId: "char_mira", arousal: 20, composure: 80, profileSummary: { limits: ["denial"] } });
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "orgasm_denial" });
    assert.ok(!h.getState().personas.__PROTAGONIST__.subjects.char_mira.commands.some(c => c.cmdId === "orgasm_denial"), "Hard limit blocks orgasm_denial");
    console.log("PASS 3: Sandbox casts, Hex consume:false, Pulse sync & hard-limit union");
  }

  // 4. Game Rolls: Mapr eyewitness block, ZWRD time-hold block, Tonic sleep block
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("mode:toggle");
    assert.equal(h.getState().settings.rollMode, "game");

    // ZWRD time hold blocks cast
    await h.sendToApp({ type: "naiphone:time:holdChanged", held: true, hold: { movableIds: ["__PROTAGONIST__"] } });
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "induce" });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth, 0);
    await h.sendToApp({ type: "naiphone:time:holdChanged", held: false, hold: null });

    // Tonic deep sleep blocks waking cast
    await h.sendToApp({ type: "naiphone:tonic:pushSnapshot", characterId: "char_mira", intox: 0, sleepState: "deep_sleep" });
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "induce" });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth, 0);
    await h.sendToApp({ type: "naiphone:tonic:pushSnapshot", characterId: "char_mira", intox: 40, sleepState: "awake" });

    // Mapr eyewitness blocks cast
    await h.sendToApp({ type: "naiphone:location:invalidated", characterId: "char_mira", locationId: "loc_cafe", roomName: "Main", isPublic: true });
    await h.sendToApp({ type: "naiphone:location:invalidated", characterId: "char_nora", locationId: "loc_cafe", roomName: "Main", isPublic: true });
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "induce" });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth, 0);
    console.log("PASS 4: Game Rolls guards (ZWRD, Tonic sleep, Mapr eyewitness)");
  }

  // 5. Sleeper triggers: multi-trigger tie-break, Mapr public cue, Vibes anchor command, Split Undo
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("nav:triggers", { contactId: "char_mira" });
    await h.act("trig:cycle-anchor"); // none -> pulse
    await h.act("trig:add", { contactId: "char_mira" }, { trig_phrase: "velvet dusk" });
    await h.act("trig:add", { contactId: "char_mira" }, { trig_phrase: "soft hush" });
    const tList = h.getState().personas.__PROTAGONIST__.subjects.char_mira.triggers;
    assert.equal(tList.length, 2);

    // Fire + Vibes sends naiphone:vibes:command
    await h.act("trig:fire", { contactId: "char_mira", triggerId: tList[0].triggerId });
    assert.ok(h.host.busPackets.some(p => p.topic === "naiphone:vibes:command" && p.payload.pattern === "pulse"));

    // Public passage hits highest-strength off-cooldown trigger only
    await h.sendToApp({ type: "naiphone:location:invalidated", characterId: "char_mira", locationId: "loc_cafe", roomName: "Main", isPublic: true });
    await h.sendToApp({
      type: "naiphone:narrative:passage",
      source: "rp",
      msgIds: ["m1"],
      memberIds: ["__PROTAGONIST__", "char_mira"],
      characterIds: ["char_mira"],
      text: "Alex says velvet dusk and soft hush."
    });
    assert.ok(h.host.contextSlots.drift_hit.enabled);
    assert.ok(h.host.contextSlots.drift_hit.body.includes("in public"));

    // Split Undo restores pre-passage trance depth & conditioning
    h.historyStorage.set("drift_passages_v1", JSON.stringify([]));
    await h.hooks.get("onHistoryNavigated")();
    await h.flush(6);
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth, 15);
    console.log("PASS 5: Triggers, Vibes anchor, Mapr public cue & Split Undo");
  }

  // 6. Audio loops, adult-off Wake All (clearModifier with NO reason), persona switch & lorebook import
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("audio:send", { contactId: "char_mira", loopId: "spiral_drift" });
    assert.ok(h.host.rpcCalls.some(c => c.method === "appendThreadMessages"));
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1020, deltaMinutes: 20, clock: { enabled: true, hour: 17, minute: 0, formatted: "17:00" } });
    assert.ok(h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth >= 20);

    // Adult OFF wakes all & clears Pulse modifier with no reason field
    await h.sendToApp({ type: "host:adult-changed", adultContentEnabled: false });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth, 0);
    assert.ok(h.host.busPackets.some(p => p.topic === "naiphone:intimacy:clearModifier" && !("reason" in p.payload)));

    // Re-enable adult, test persona isolation & lorebook import
    await h.sendToApp({ type: "host:adult-changed", adultContentEnabled: true });
    await h.sendToApp({ type: "naiphone:persona:changed", personaId: "persona_b", displayName: "Sam" });
    assert.equal(h.getState().personas.persona_b?.subjects?.char_mira, undefined);

    await h.act("nav:settings");
    await h.act("lore:import", {}, { lore_block: "<<<DRIFT_DATA>>>\n[PROFILE: Nora]\nlorebook_id: char_nora\nwillpower: weak\nconsented: true\nlimits: denial\n<<<END_DRIFT_DATA>>>" });
    assert.equal(h.getState().profiles.char_nora.willpowerTier, -1);
    assert.equal(h.getState().profiles.char_nora.defaultConsented, true);
    console.log("PASS 6: Audio loops, adult-off Wake All, persona isolation & lorebook import");
  }

  // 7. Opt-in Dressr dress_habit & Two-Way Reverse Hypnosis
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("nav:settings");
    await h.sendToApp({ type: "app:event", appId: "drift", actionId: "settings:toggle", payload: { key: "dressHabitEnabled" }, value: true });
    await h.sendToApp({ type: "app:event", appId: "drift", actionId: "settings:toggle", payload: { key: "reverseHypnosisEnabled" }, value: true });

    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "dress_habit" });
    assert.ok(h.host.busPackets.some(p => p.topic === "naiphone:outfit:removeItem" && p.payload?.characterId === "char_mira"));
    assert.ok(h.getState().personas.__PROTAGONIST__.subjects.char_mira.commands.some(c => c.cmdId === "dress_habit"));

    await h.act("player:induce", { contactId: "char_mira" });
    assert.ok(h.getState().personas.__PROTAGONIST__.playerTrance?.depth >= 35);
    assert.ok(h.host.contextSlots.drift_live.body.includes("Player Trance"));

    await h.act("player:wake");
    assert.equal(h.getState().personas.__PROTAGONIST__.playerTrance, null);
    assert.ok(!h.host.contextSlots.drift_live.body.includes("Player Trance"));
    console.log("PASS 7: Opt-in dress_habit (Dressr) & two-way reverse hypnosis");
  }

  // 8. Real-time Vibes stateChanged instant pattern anchor + cooldown
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("trig:cycle-anchor"); // cycle from "none" -> first pattern (e.g., "pulse")
    await h.act("trig:add", { contactId: "char_mira" }, { trig_phrase: "quiet bell" });
    const trig = h.getState().personas.__PROTAGONIST__.subjects.char_mira.triggers[0];
    assert.ok(trig && trig.patternAnchor && trig.patternAnchor !== "none");

    await h.sendToApp({
      type: "naiphone:vibes:stateChanged",
      deviceId: "v_1",
      wearerId: "char_mira",
      active: true,
      pattern: trig.patternAnchor.toUpperCase(),
      intensity: 60
    });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.triggers[0].reinforceCount, 1);

    // Cooldown prevents immediate re-fire
    await h.sendToApp({
      type: "naiphone:vibes:stateChanged",
      deviceId: "v_1",
      wearerId: "char_mira",
      active: true,
      pattern: trig.patternAnchor,
      intensity: 80
    });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.triggers[0].reinforceCount, 1);
    console.log("PASS 8: Vibes stateChanged instant pattern anchor & cooldown");
  }

  // 9. Audit fixes: visible subject buttons, 16px inputs, direct query reply, Vibes action:"set", Dressr slot/slots, *:ready queries, ZWRD guards & thawReport
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    assert.equal(h.host.manifest.handlesTimeThaw, true);
    const subBtns = [];
    (function walk(n) {
      if (!n) return;
      if (n.kind === "button" && n.actionId === "subject:open") subBtns.push(n);
      if (n.kind === "textInput" || n.kind === "multilineTextInput") {
        assert.equal(n.style?.fontSize, "16px", `Input ${n.fieldKey} must use fontSize 16px for iOS Safari`);
      }
      if (Array.isArray(n.content)) n.content.forEach(walk);
    })(h.host.lastRender.root);
    assert.ok(subBtns.length > 0 && subBtns.every(b => typeof b.text === "string" && b.text.trim().length > 0), "All subject:open buttons must have visible text");

    // Service queries on app:registered
    assert.ok(h.host.busPackets.some(p => p.mode === "service" && p.topic === "naiphone:intimacy:query"));
    assert.ok(h.host.busPackets.some(p => p.mode === "service" && p.topic === "naiphone:vibes:query"));

    // Direct query reply routed to requester scriptId
    await h.sendToApp({ type: "naiphone:drift:query", requestId: "dq_1", senderScriptId: "naiphone-ext-needr", characterId: "char_mira" });
    assert.equal(h.host.directSends.length, 1);
    assert.equal(h.host.directSends[0].target, "naiphone-ext-needr");
    assert.equal(h.host.directSends[0].msg.requestId, "dq_1");

    // Vibes command uses action:"set" (not command:"set")
    await h.act("trig:cycle-anchor");
    await h.act("trig:add", { contactId: "char_mira" }, { trig_phrase: "moon tide" });
    const tr = h.getState().personas.__PROTAGONIST__.subjects.char_mira.triggers[0];
    await h.act("trig:fire", { contactId: "char_mira", triggerId: tr.triggerId });
    const vc = h.host.busPackets.find(p => p.topic === "naiphone:vibes:command");
    assert.ok(vc && vc.payload.action === "set" && !vc.payload.command, "Vibes command must send action: 'set'");

    // Dressr removeItem uses slot/slots (not layer)
    await h.act("nav:settings");
    await h.sendToApp({ type: "app:event", appId: "drift", actionId: "settings:toggle", payload: { key: "dressHabitEnabled" }, value: true });
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "dress_habit" });
    const rm = h.host.busPackets.find(p => p.topic === "naiphone:outfit:removeItem");
    assert.ok(rm && rm.payload.slot === "outerwear" && Array.isArray(rm.payload.slots) && !rm.payload.layer, "Dressr removeItem must send slot/slots");

    // ZWRD time-hold blocks audio:send, vibes:stateChanged, clock tick, and passage; allowDuringTimeStop banks for thawReport
    await h.sendToApp({ type: "naiphone:time:holdChanged", held: true, hold: { movableIds: ["__PROTAGONIST__"] } });
    const depthFrozenBefore = h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth;
    await h.act("audio:send", { contactId: "char_mira", loopId: "spiral_drift" });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.audioLoop, null, "audio:send blocked for frozen target when allowDuringTimeStop is false");
    await h.sendToApp({ type: "naiphone:vibes:stateChanged", deviceId: "v_1", wearerId: "char_mira", active: true, pattern: tr.patternAnchor, intensity: 60 });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth, depthFrozenBefore, "vibes:stateChanged must skip frozen subject");

    // Enable allowDuringTimeStop -> cast banks -> thawCollect emits thawReport
    await h.sendToApp({ type: "app:event", appId: "drift", actionId: "settings:toggle", payload: { key: "allowDuringTimeStop" }, value: true });
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "calm" });
    await h.sendToApp({ type: "naiphone:time:thawCollect", requestId: "dr_thaw_1" });
    assert.ok(h.host.hostMessages.some(m => m.type === "naiphone:time:thawReport" && m.requestId === "dr_thaw_1" && m.appId === "drift" && m.entries.length === 1), "Drift must emit thawReport with banked command");
    console.log("PASS 9: Audit fixes (visible buttons, 16px inputs, direct query, Vibes/Dressr payloads, ZWRD guards & thawReport)");
  }

  // 10. Drift 1.3.0: links 5 Tonic items, responds to itemSignal (haze_incense, coffee, clarity_draught) & cleans up on expiry
  {
    const h = createHarness();
    await h.boot();
    const lnkPkt = h.host.busPackets.find(p => p.topic === "naiphone:tonic:linkItems");
    assert.ok(lnkPkt, "Drift must send naiphone:tonic:linkItems on app:registered");
    assert.equal(lnkPkt.payload.links.length, 5, `Expected 5 Drift Tonic links, got ${lnkPkt.payload.links.length}`);
    const ids = lnkPkt.payload.links.map(l => l.itemId).sort();
    assert.equal(JSON.stringify(ids), JSON.stringify(["clarity_draught", "coffee", "dreamweaver_incense", "energy_drink", "haze_incense"]));

    // Put Mira into trance first
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "induce" });
    const d0 = h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth;
    assert.ok(d0 > 0, "Expected Mira in trance");

    // haze_incense deepens trance on peak
    await h.sendToApp({ type: "naiphone:tonic:itemSignal", event: "peak", itemId: "haze_incense", characterId: "char_mira", strength: 1.0 });
    const d1 = h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth;
    assert.ok(d1 > d0, `haze_incense must deepen trance (${d0} -> ${d1})`);

    // coffee nudges trance depth down
    await h.sendToApp({ type: "naiphone:tonic:itemSignal", event: "peak", itemId: "coffee", characterId: "char_mira", strength: 1.0 });
    const d2 = h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth;
    assert.ok(d2 < d1, `coffee must reduce trance depth (${d1} -> ${d2})`);

    // clarity_draught snaps trance cleanly to 0
    await h.sendToApp({ type: "naiphone:tonic:itemSignal", event: "peak", itemId: "clarity_draught", characterId: "char_mira", strength: 1.0 });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth, 0, "clarity_draught must clear trance to 0");

    // Expiry removes active modifier cleanly (smoke check)
    await h.sendToApp({ type: "naiphone:tonic:itemSignal", event: "expired", itemId: "haze_incense", characterId: "char_mira", strength: 0 });
    await h.sendToApp({ type: "naiphone:tonic:itemSignal", event: "expired", itemId: "coffee", characterId: "char_mira", strength: 0 });
    await h.sendToApp({ type: "naiphone:tonic:itemSignal", event: "expired", itemId: "clarity_draught", characterId: "char_mira", strength: 0 });
    console.log("PASS 10: Drift 1.3.0 Tonic item links & itemSignal trance effects");
  }

  // 11. Drift 1.4.0: per-trance-band prose for triggers & suggestions + NAIPhone context injection formatting standards
  {
    const h = createHarness();
    await h.boot();

    // Cast suggestion "calm" at awake (depth 0), then induce into relaxed/suggestible/deep_drift and confirm prose changes
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "calm" });
    const awakeLive = h.host.contextSlots.drift_live;
    assert.ok(awakeLive.enabled && awakeLive.adultOnly === true, "drift_live must be enabled and adultOnly");
    assert.ok(Array.isArray(awakeLive.sections) && awakeLive.sections.length === 1, "drift_live must use sections for Story/DM/Group/Location Chat scoping");
    assert.equal(awakeLive.threadSections, undefined, "drift_live must omit threadSections so group & location chats receive it");
    assert.ok(awakeLive.sharedBody.includes("never overrides hard limits"), "Agency rule must be in sharedBody");
    assert.ok(awakeLive.sections[0].body.startsWith("### Mira\n- "), "Character block must use ### Name markdown subsection + bullets");
    assert.ok(!/depth\s+\d+\/100|\d+%|\[ Drift/i.test(awakeLive.body), "Must not leak raw depth numbers, %, or [ Drift ] brackets");
    const calmAwake = awakeLive.sections[0].body;

    // Deepen into suggestible/deep_drift
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "induce" });
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "induce" });
    await h.act("cmd:cast", { contactId: "char_mira", cmdId: "induce" });
    const deepLive = h.host.contextSlots.drift_live.sections[0].body;
    assert.notEqual(deepLive, calmAwake, "Suggestion prose must differ across trance bands");

    // Trigger hit uses per-band prose + ### Name + sections + threadSections + no [ Drift Cue: ] wrapper
    await h.act("trig:add", { contactId: "char_mira" }, { trig_phrase: "velvet chime" });
    const tr = h.getState().personas.__PROTAGONIST__.subjects.char_mira.triggers[0];
    await h.act("trig:fire", { contactId: "char_mira", triggerId: tr.triggerId });
    const hit = h.host.contextSlots.drift_hit;
    assert.ok(hit.enabled && hit.adultOnly === true && hit.target === "both" && hit.chatPlacement === "reply_note");
    assert.ok(Array.isArray(hit.sections) && hit.sections.length === 1 && Array.isArray(hit.threadSections) && hit.threadSections.length === 1);
    assert.ok(hit.body.startsWith("### Mira\n") && !hit.body.includes("[ Drift Cue:"), "drift_hit must use ### Name formatting without [ Drift Cue: ] brackets");
    assert.ok(hit.body.includes("velvet chime"), "Trigger hit prose must include trigger phrase");
    console.log("PASS 11: Drift 1.4.0 per-trance-band prose & context injection formatting standards");
  }

  // 12. Drift 1.5.0: opt-in gradual trance over time (target, descending/surfacing prose, passage steps, Split Undo, clock ticks & ZWRD hold)
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    assert.equal(h.getState()?.settings?.gradualTranceEnabled || false, false, "gradualTranceEnabled must default OFF");

    // Enable gradual mode and set target to 85 (deep_drift)
    await h.sendToApp({ type: "app:event", appId: "drift", actionId: "settings:toggle", payload: { key: "gradualTranceEnabled" }, value: true });
    await h.act("trance:target", { contactId: "char_mira", target: 85 });
    let sub = h.getState().personas.__PROTAGONIST__.subjects.char_mira;
    assert.ok(sub.tranceDepth > 0 && sub.tranceDepth < 85 && sub.targetTranceDepth === 85, `Expected gradual initial pull toward 85, got depth=${sub.tranceDepth} target=${sub.targetTranceDepth}`);
    assert.ok(h.host.contextSlots.drift_live.body.includes("steadily sinking deeper"), "Must inject descending prose while drifting toward deep_drift");

    // Story/chat passage steps depth deeper; Split Undo restores pre-step depth & target
    const dBeforeTurn = sub.tranceDepth;
    await h.sendToApp({ type: "naiphone:narrative:passage", source: "story", msgIds: ["g1"], text: "She blinks slowly as the conversation goes on.", characterIds: ["char_mira"] });
    sub = h.getState().personas.__PROTAGONIST__.subjects.char_mira;
    assert.ok(sub.tranceDepth > dBeforeTurn && sub.tranceDepth < 85, `Passage must step trance deeper (${dBeforeTurn} -> ${sub.tranceDepth})`);

    h.historyStorage.set("drift_passages_v1", JSON.stringify([]));
    await h.hooks.get("onHistoryNavigated")();
    await h.flush(6);
    sub = h.getState().personas.__PROTAGONIST__.subjects.char_mira;
    assert.equal(sub.tranceDepth, dBeforeTurn, "Split Undo must restore pre-passage tranceDepth");
    assert.equal(sub.targetTranceDepth, 85, "Split Undo must restore targetTranceDepth");

    // ZWRD hold pauses gradual progression for frozen character
    await h.sendToApp({ type: "naiphone:time:holdChanged", held: true, hold: { movableIds: ["__PROTAGONIST__"] } });
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1020, deltaMinutes: 20, clock: { enabled: true, hour: 17, minute: 0, formatted: "17:00" } });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.tranceDepth, dBeforeTurn, "ZWRD hold must pause gradual drift");
    await h.sendToApp({ type: "naiphone:time:holdChanged", held: false, hold: { movableIds: [] } });

    // Phone clock ticks bring Mira all the way to target 85 and clear targetTranceDepth
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1060, deltaMinutes: 40, clock: { enabled: true, hour: 17, minute: 40, formatted: "17:40" } });
    sub = h.getState().personas.__PROTAGONIST__.subjects.char_mira;
    assert.equal(sub.tranceDepth, 85, "Clock ticks must reach target depth 85");
    assert.equal(sub.targetTranceDepth, null, "targetTranceDepth must clear once reached");
    assert.ok(h.host.contextSlots.drift_live.body.includes("deeply sunk in a soft, velvet trance"), "Reached deep_drift must show deep_drift prose");

    // Surface smoothly back to 0
    await h.act("trance:target", { contactId: "char_mira", target: 0 });
    assert.equal(h.getState().personas.__PROTAGONIST__.subjects.char_mira.targetTranceDepth, 0);
    assert.ok(h.host.contextSlots.drift_live.body.includes("gradually surfacing"), "Must inject surfacing prose while target < depth");
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1120, deltaMinutes: 60, clock: { enabled: true, hour: 18, minute: 40, formatted: "18:40" } });
    sub = h.getState().personas.__PROTAGONIST__.subjects.char_mira;
    assert.equal(sub.tranceDepth, 0);
    assert.equal(sub.targetTranceDepth, null);
    console.log("PASS 12: Drift 1.5.0 gradual trance over time (turns, clock, prose, Split Undo & ZWRD hold)");
  }

  console.log("ALL DRIFT HEADLESS TESTS PASSED (12/12)");
}

runTests().catch(err => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
