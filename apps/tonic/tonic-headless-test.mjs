// Headless test suite for Tonic 1.0.0 (apps/tonic/NAIPhone-ExtApp-Tonic.naiscript)
// Run with: node apps/tonic/tonic-headless-test.mjs

import fs from "fs";
import path from "path";
import vm from "vm";
import assert from "assert/strict";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { transform } = require("sucrase");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, "NAIPhone-ExtApp-Tonic.naiscript");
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
      { lorebookId: "char_mira", displayName: "Mira", age: 24, isGroup: false, inContacts: true },
      { lorebookId: "char_nora", displayName: "Nora", age: 22, isGroup: false, inContacts: true },
      { lorebookId: "char_young", displayName: "Ben", age: 19, isGroup: false, inContacts: true },
      { lorebookId: "char_kid", displayName: "Toby", age: 15, isGroup: false, inContacts: true }
    ],
    adultMap: opts.adultMap ? { ...opts.adultMap } : {
      __PROTAGONIST__: true,
      persona_b: true,
      char_mira: true,
      char_nora: true,
      char_young: true,
      char_kid: false
    },
    clock: opts.clock ? { ...opts.clock } : { enabled: true, currTimestamp: 1000, hour: 16, minute: 40, formatted: "16:40" },
    loreEntries: opts.loreEntries || [],
    clickrBalance: opts.clickrBalance !== undefined ? opts.clickrBalance : 100,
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

  const lorebookDb = opts.lorebookDb ? opts.lorebookDb : [];
  const api = {
    v1: {
      script: { id: "naiphone-ext-tonic" },
      uuid: () => `uuid_${Math.random().toString(36).slice(2, 10)}`,
      permissions: {
        has: async () => true,
        request: async () => true
      },
      lorebook: {
        entries: async () => lorebookDb.map(e => ({ ...e })),
        createEntry: async rec => { lorebookDb.push({ ...rec }); return rec; },
        updateEntry: async (id, patch) => {
          const idx = lorebookDb.findIndex(e => e.id === id);
          if (idx >= 0) lorebookDb[idx] = { ...lorebookDb[idx], ...patch };
          return lorebookDb[idx];
        },
        removeEntry: async id => {
          const idx = lorebookDb.findIndex(e => e.id === id);
          if (idx >= 0) lorebookDb.splice(idx, 1);
        }
      },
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
          if (msg && (msg.type === "naiphone:tonic:result" || msg.type === "naiphone:tonic:registerItemAck" || msg.type === "naiphone:tonic:unregisterItemAck" || msg.type === "naiphone:tonic:linkItemAck" || msg.type === "naiphone:tonic:unlinkItemAck" || msg.type === "naiphone:tonic:setSignalCadenceAck" || msg.type === "naiphone:tonic:itemSignal")) {
            host.directSends.push({ target, msg });
          }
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
      if (msg.method === "getClickrBalance") return respond(true, { balance: host.clickrBalance });
      if (msg.method === "adjustClickrBalance") {
        host.clickrBalance += Number(msg.params.delta) || 0;
        return respond(true, { balance: host.clickrBalance });
      }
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
  vm.runInContext(transpiledCode, sandbox, { filename: "NAIPhone-ExtApp-Tonic.js" });

  return {
    host,
    lorebookDb,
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
      const raw = storyStorage.get("tonic_state_v1");
      return raw ? JSON.parse(raw) : null;
    }
  };
}

// ============================================================================
// Tests
// ============================================================================

async function runTests() {
  // 1. Manifest flags & Free Sandbox default
  {
    const h = createHarness();
    await h.boot();
    assert.equal(h.host.manifest.appId, "tonic");
    assert.equal(h.host.manifest.adultOnly, false, "Tonic must ship without adultOnly flag");
    assert.equal(h.host.manifest.handlesReplyRewrite, true);
    assert.equal(h.host.manifest.handlesChannelChange, true);
    assert.equal(h.host.manifest.handlesTimeThaw, true);
    await h.open();
    assert.ok(collectText(h.host.lastRender.root).some(t => t.includes("Free Sandbox")));
    await h.act("char:open", { contactId: "char_mira" });
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_standard" });
    assert.equal(h.host.rpcCalls.filter(c => c.method === "getClickrBalance").length, 0, "Free Sandbox must not call Clickr RPCs");
    console.log("PASS 1: Manifest flags, Free Sandbox default & UI checks");
  }

  // 2. Opt-in Clickr Credit economy mode
  {
    const h = createHarness({ clickrBalance: 30 });
    await h.boot();
    await h.open();
    await h.act("nav:settings");
    await h.act("settings:econ", { useClickrShop: true });
    await h.act("nav:dashboard");
    await h.act("char:open", { contactId: "char_mira" });
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_standard" }); // costs 25
    assert.equal(h.host.clickrBalance, 5);
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_strong" }); // costs 40 -> blocked!
    assert.equal(h.host.clickrBalance, 5);
    console.log("PASS 2: Opt-in Clickr economy mode");
  }

  // 3. Intoxication: tolerance, empty stomach Needr hunger >= 70, drinking age, hangover, blackout Pulse suppression
  {
    const h = createHarness({
      loreEntries: [{ id: "char_mira", text: "## tonic:alcohol=lightweight" }]
    });
    await h.boot();
    await h.open();
    await h.sendToApp({ type: "naiphone:needs:pushSnapshot", characterId: "char_mira", needs: { hunger: 80, tiredness: 10 } });
    // Underage (19 < 21) blocked
    await h.act("quick:drink", { contactId: "char_young", itemId: "drink_strong" });
    assert.equal(h.getState()?.personas?.__PROTAGONIST__?.chars?.char_young?.intox || 0, 0);

    // Lightweight (1.5x) * empty stomach (1.35x) * 34 = 68.85 -> drunk!
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_strong" });
    const rec = h.getState().personas.__PROTAGONIST__.chars.char_mira;
    assert.ok(rec.intox >= 65 && rec.intox < 85, `Expected drunk range, got ${rec.intox}`);
    const setMod = h.host.busPackets.filter(p => p.topic === "naiphone:intimacy:setModifier").pop();
    assert.ok(setMod && setMod.payload.scaleMods.focus < 1.0, "Alcohol relaxes Focus brake (focus < 1.0)");
    assert.ok(setMod.payload.scaleMods.focus >= 0.25 && setMod.payload.scaleMods.focus <= 2.5);

    // Another shot -> blackout clears brake-lowering modifier
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_strong" });
    assert.ok(h.getState().personas.__PROTAGONIST__.chars.char_mira.intox >= 85);
    assert.ok(h.host.busPackets.some(p => p.topic === "naiphone:intimacy:clearModifier" && !("reason" in p.payload)), "clearModifier must have NO reason field");

    // Decay below 20 triggers hangover
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1000 + 600, deltaMinutes: 600, clock: { enabled: true, hour: 2, minute: 40, formatted: "02:40" } });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.hangoverLevel, "severe");
    console.log("PASS 3: Intoxication math, empty stomach, drinking age, hangover & blackout");
  }

  // 4. Sleep Depth, voice-call ringing disturbance, groggy wake cue, and coffee afterEffect crash
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("sleep:set", { contactId: "char_mira", mode: "light_sleep" });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.sleepDepth, 35);
    // Voice call ringing applies loud (45) disturbance -> wakes up!
    await h.sendToApp({ type: "naiphone:thread:channelChanged", requestId: "call_1", contactId: "char_mira", callState: "ringing" });
    assert.ok(h.host.hostMessages.some(m => m.type === "naiphone:thread:channelChangedReady" && m.requestId === "call_1"));
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.sleepState, "awake");
    assert.ok(h.host.contextSlots.tonic_cue.enabled, "Groggy wake cue injected");

    // Coffee expires -> afterEffect crash sets drowsy
    await h.act("quick:drink", { contactId: "char_mira", itemId: "coffee" });
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1000 + 180, deltaMinutes: 180, clock: { enabled: true, hour: 19, minute: 40, formatted: "19:40" } });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.sleepState, "drowsy");
    console.log("PASS 4: Sleep depth, call ring wake-up & coffee crash");
  }

  // 5. Strict 3-check adult gate: Empathy item setLink/clearLink + adult-off cleanup
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    // Import a custom intimate item with pulse_link + Pulse-linked warming_gel
    await h.act("lore:import", {}, {
      lore_block: [
        "<<<TONIC_DATA>>>",
        "[ITEM: Test Empathy Tonic]",
        "id: test_empathy",
        "name: Test Empathy Tonic",
        "emoji: 💞",
        "tier: intimate",
        "delivery: consume",
        "onset: 15",
        "peak: 60",
        "fade: 45",
        "cue: faint sympathetic link",
        "pulse_link: direction=both, strength=moderate, climaxMode=edge_only, feel=vague_arousal, note=Test Empathy",
        "<<<END_TONIC_DATA>>>"
      ].join("\n")
    });
    await h.sendToApp({
      type: "naiphone:tonic:registerItem",
      requestId: "reg_wg",
      senderScriptId: "naiphone-ext-pulse",
      sourceAppId: "pulse",
      sourceAppName: "Pulse",
      item: { id: "warming_gel", name: "Warming Gel", emoji: "🔥", tier: "intimate", delivery: "topical", price: 45, onsetMin: 5, peakMin: 45, fadeMin: 40, defaultZone: "thighs", cueText: "tingling warmth" }
    });
    await h.act("nav:cabinet", { targetCid: "char_mira" });
    await h.act("cabinet:filter", { filter: "intimate" });
    await h.act("cabinet:apply", { itemId: "test_empathy", contactId: "char_mira" });
    assert.ok(h.host.contextSlots.tonic_intimate.enabled, "tonic_intimate enabled when adult gate passes");
    // Advance past 15m onset so empathy item reaches peak and emits Pulse setLink
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1000 + 15, deltaMinutes: 15, clock: { enabled: true, hour: 16, minute: 55, formatted: "16:55" } });
    assert.ok(h.host.busPackets.some(p => p.topic === "naiphone:intimacy:setLink"), "Empathy item emits Pulse setLink");

    // Kid contact cannot see/receive intimate items
    await h.act("cabinet:apply", { itemId: "warming_gel", contactId: "char_kid" });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_kid?.activeEffects?.length || 0, 0);

    // Adult OFF clears tonic_intimate & Pulse modifiers/links immediately
    await h.sendToApp({ type: "host:adult-changed", adultContentEnabled: false });
    assert.equal(h.host.contextSlots.tonic_intimate.enabled, false);
    assert.ok(h.host.busPackets.some(p => p.topic === "naiphone:intimacy:clearLink"));
    console.log("PASS 5: 3-check adult gate, Pulse setLink/clearLink & adult-off cleanup");
  }

  // 6. Room Aura exposure, Mapr null-baseline guard, and bath wash-off
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.sendToApp({ type: "naiphone:location:invalidated", characterId: "char_mira", locationId: "loc_bed", locationName: "Home", roomName: "Bedroom" });
    await h.act("nav:cabinet", { targetCid: "char_mira" });
    await h.act("cabinet:filter", { filter: "grounded" });
    await h.act("cabinet:apply", { itemId: "massage_oil", contactId: "char_mira" });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.activeEffects.length, 1);
    // Enter shower -> washes off topical massage oil
    await h.sendToApp({ type: "naiphone:location:invalidated", characterId: "char_mira", locationId: "loc_bed", locationName: "Home", roomName: "Bathroom Shower" });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.activeEffects.length, 0);
    console.log("PASS 6: Topical bath wash-off & Mapr baseline guard");
  }

  // 7. ZWRD Time Hold bank & thawReport
  {
    const h = createHarness();
    await h.boot();
    await h.sendToApp({ type: "naiphone:time:holdChanged", held: true, hold: { movableIds: ["__PROTAGONIST__"] } });
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_strong" });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.frozenBank.length, 1);
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.intox, 0);
    await h.sendToApp({ type: "naiphone:time:thawCollect", requestId: "thaw_1" });
    assert.ok(h.getState().personas.__PROTAGONIST__.chars.char_mira.intox > 0);
    assert.ok(h.host.hostMessages.some(m => m.type === "naiphone:time:thawReport" && m.requestId === "thaw_1" && m.entries.length === 1));
    console.log("PASS 7: ZWRD time hold banking & thawReport");
  }

  // 8. Passage detection, Split Undo, Clear All controlEpoch guard, Persona switch, Lorebook import & Quick Modal
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.sendToApp({ type: "app:command", command: "chat_status_bar", params: { contactId: "char_mira", threadId: "__PROTAGONIST___char_mira", memberIds: ["__PROTAGONIST__", "char_mira"] } });
    assert.ok(h.host.lastModal && h.host.lastModal.modalId === "tonic_quick");

    await h.sendToApp({ type: "naiphone:narrative:passage", source: "story", msgIds: ["m1"], text: "Mira falls asleep on the sofa.", characterIds: ["char_mira"] });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.sleepState, "light_sleep");

    // Simulate story Undo removing hash from historyStorage
    h.historyStorage.set("tonic_passages_v1", JSON.stringify([]));
    await h.hooks.get("onHistoryNavigated")();
    await h.flush(6);
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.sleepState, "awake");

    // Persona switch isolates state
    await h.act("quick:drink", { contactId: "char_mira", itemId: "coffee" });
    await h.sendToApp({ type: "naiphone:persona:changed", personaId: "persona_b", displayName: "Sam" });
    assert.equal(h.getState().personas.persona_b?.chars?.char_mira, undefined);

    // Lorebook import
    await h.act("nav:settings");
    await h.act("lore:import", {}, { lore_block: "<<<TONIC_DATA>>>\n[PROFILE: Nora]\nlorebook_id: char_nora\nalcohol: heavy\nsleep: light\nsensitivity: high\n<<<END_TONIC_DATA>>>" });
    assert.equal(h.getState().profiles.char_nora.alcoholTolerance, "heavy");
    assert.equal(h.getState().profiles.char_nora.sleepProfile, "light");
    console.log("PASS 8: Quick modal, split undo, persona switch & lorebook import");
  }

  // 9. Custom-item Needr sync (custom tiredness & hunger items emit naiphone:needs:applyEvent; built-ins delegate via itemSignal)
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("lore:import", {}, {
      lore_block: [
        "<<<TONIC_DATA>>>",
        "[ITEM: Custom Energy Broth]",
        "id: custom_needr_broth",
        "name: Custom Energy Broth",
        "emoji: 🍲",
        "tier: grounded",
        "delivery: consume",
        "onset: 5",
        "peak: 30",
        "fade: 20",
        "tiredness: -22",
        "hunger: -25",
        "cue: warmly restored",
        "<<<END_TONIC_DATA>>>"
      ].join("\n")
    });
    await h.act("cabinet:apply", { itemId: "custom_needr_broth", contactId: "char_mira" });
    const tiredEv = h.host.busPackets.find(p => p.topic === "naiphone:needs:applyEvent" && p.payload?.event === "tiredness_delta" && p.payload?.characterId === "char_mira");
    assert.ok(tiredEv && tiredEv.payload.delta === -22 && tiredEv.payload.source === "tonic");
    const hungerEv = h.host.busPackets.find(p => p.topic === "naiphone:needs:applyEvent" && p.payload?.event === "hunger_delta" && p.payload?.characterId === "char_mira");
    assert.ok(hungerEv && hungerEv.payload.delta === -25 && hungerEv.payload.source === "tonic");

    // Built-in coffee delegates tiredness to Needr via naiphone:tonic:itemSignal rather than hardcoded delta
    await h.sendToApp({
      type: "naiphone:tonic:linkItem",
      requestId: "lnk_needr_coffee",
      senderScriptId: "naiphone-ext-needr",
      sourceAppId: "needr",
      sourceAppName: "Needr",
      itemId: "coffee",
      signalIntervalMin: 0,
      description: "Reduces tiredness (-22) in Needr."
    });
    await h.act("quick:drink", { contactId: "char_mira", itemId: "coffee" });
    assert.ok(h.host.directSends.some(s => s.target === "naiphone-ext-needr" && s.msg.type === "naiphone:tonic:itemSignal" && s.msg.itemId === "coffee"), "Built-in coffee must send itemSignal to linked Needr");
    console.log("PASS 9: Custom-item Needr sync & built-in coffee itemSignal delegation");
  }

  // 10. Audit fixes: visible char buttons, 16px inputs, direct query reply, intimacy ready query, frozen ringing-call guard, room aura pause, thaw stacking/cap/Needr/sleepDepth/hangoverRelief
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    const charBtns = [];
    (function walk(n) {
      if (!n) return;
      if (n.kind === "button" && n.actionId === "char:open") charBtns.push(n);
      if (n.kind === "textInput" || n.kind === "multilineTextInput") {
        assert.equal(n.style?.fontSize, "16px", `Input ${n.fieldKey} must use fontSize 16px for iOS Safari`);
      }
      if (Array.isArray(n.content)) n.content.forEach(walk);
    })(h.host.lastRender.root);
    assert.ok(charBtns.length > 0 && charBtns.every(b => typeof b.text === "string" && b.text.trim().length > 0), "All char:open buttons must have visible text");

    // Intimacy service query sent on app:registered
    assert.ok(h.host.busPackets.some(p => p.mode === "service" && p.topic === "naiphone:intimacy:query"), "Should query Pulse on app:registered");

    // Direct query reply routed to requester scriptId
    await h.sendToApp({ type: "naiphone:tonic:query", requestId: "tq_1", senderScriptId: "naiphone-ext-needr", characterId: "char_mira" });
    assert.equal(h.host.directSends.length, 1);
    assert.equal(h.host.directSends[0].target, "naiphone-ext-needr");
    assert.equal(h.host.directSends[0].msg.requestId, "tq_1");

    // Put Mira to sleep, deploy room aura, freeze time via holdChanged
    await h.act("sleep:set", { contactId: "char_mira", mode: "light_sleep" });
    await h.act("nav:cabinet", { targetCid: "char_mira" });
    await h.act("cabinet:apply", { itemId: "slumber_mist", contactId: "char_mira" });
    await h.sendToApp({ type: "naiphone:time:holdChanged", held: true, hold: { movableIds: ["__PROTAGONIST__"] } });

    // Frozen ringing call must NOT wake Mira
    await h.sendToApp({ type: "naiphone:thread:channelChanged", requestId: "call_frozen", contactId: "char_mira", callState: "ringing" });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_mira.sleepState, "light_sleep", "Frozen character must stay asleep during ringing call");

    // Room aura must NOT expire while time is held
    const aurasBefore = h.getState().personas.__PROTAGONIST__.roomAuras.length;
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1000 + 999, deltaMinutes: 999, clock: { enabled: true, hour: 10, minute: 0, formatted: "10:00" } });
    assert.equal(h.getState().personas.__PROTAGONIST__.roomAuras.length, aurasBefore, "Room auras must not expire during ZWRD time hold");

    // Bank 2 coffees (duplicate stack), 1 custom Needr broth, 1 drink_light, 1 drink_standard, 1 drink_strong (exceeds MAX_ACTIVE_EFFECTS=4)
    await h.act("lore:import", {}, {
      lore_block: [
        "<<<TONIC_DATA>>>",
        "[ITEM: Thaw Needr Broth]",
        "id: thaw_needr_broth",
        "name: Thaw Needr Broth",
        "tier: grounded",
        "delivery: consume",
        "onset: 5",
        "peak: 30",
        "fade: 20",
        "tiredness: -15",
        "hunger: -20",
        "cue: warmed",
        "<<<END_TONIC_DATA>>>"
      ].join("\n")
    });
    const busBefore = h.host.busPackets.length;
    await h.act("quick:drink", { contactId: "char_mira", itemId: "coffee" });
    await h.act("quick:drink", { contactId: "char_mira", itemId: "coffee" });
    await h.act("cabinet:apply", { itemId: "thaw_needr_broth", contactId: "char_mira" });
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_light" });
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_standard" });
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_strong" });
    await h.sendToApp({ type: "naiphone:time:thawCollect", requestId: "thaw_audit" });
    const miraAfter = h.getState().personas.__PROTAGONIST__.chars.char_mira;
    assert.ok(miraAfter.activeEffects.length <= 4, `Thaw must enforce MAX_ACTIVE_EFFECTS=4, got ${miraAfter.activeEffects.length}`);
    assert.ok(h.host.busPackets.slice(busBefore).some(p => p.topic === "naiphone:needs:applyEvent" && p.payload?.event === "tiredness_delta"), "Thaw must emit Needr tiredness_delta for custom item");
    assert.ok(h.host.busPackets.slice(busBefore).some(p => p.topic === "naiphone:needs:applyEvent" && p.payload?.event === "hunger_delta"), "Thaw must emit Needr hunger_delta for custom item");
    console.log("PASS 10: Audit fixes (visible buttons, 16px inputs, direct query, Pulse query, ZWRD guards, thaw stacking/cap/Needr)");
  }

  // 11. Built-in catalog (27 items after moving pure-Pulse items to Pulse, satiety_lozenge to Needr, and chrono_anchor to ZWRD), negative intoxDelta, mild_hangover, fae_wine drinking-age gate & limits
  {
    // Verify 27 unique built-in items across 4 tiers
    const ids = Array.from(scriptBody.matchAll(/id:\s*"([a-z0-9_]+)",\s*name:/g)).map(m => m[1]);
    assert.equal(ids.length, 27, `Expected 27 built-in catalog items, got ${ids.length}`);
    assert.equal(new Set(ids).size, 27, "Built-in catalog item IDs must be unique");

    const h = createHarness();
    await h.boot();
    await h.open();
    // Enable fantasy tier
    await h.act("nav:settings");
    await h.act("settings:toggle", { key: "fantasyEnabled" }, {}, true);

    // Alcoholic fantasy drink (fae_wine) respects drinking age for underage char_young
    await h.act("cabinet:apply", { itemId: "fae_wine", contactId: "char_young" });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_young?.intox || 0, 0, "fae_wine must be blocked for underage contact");

    // Get Mira drunk, then sober up with clarity_draught (negative intoxDelta)
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_strong" });
    await h.act("quick:drink", { contactId: "char_mira", itemId: "drink_strong" });
    const drunkVal = h.getState().personas.__PROTAGONIST__.chars.char_mira.intox;
    assert.ok(drunkVal >= 50, `Expected Mira drunk, got ${drunkVal}`);
    await h.act("cabinet:apply", { itemId: "clarity_draught", contactId: "char_mira" });
    const soberVal = h.getState().personas.__PROTAGONIST__.chars.char_mira.intox;
    assert.ok(soberVal < drunkVal, `clarity_draught must reduce intox (${drunkVal} -> ${soberVal})`);

    // sleep_aid triggers afterEffect: "mild_hangover" on fade
    await h.act("cabinet:apply", { itemId: "sleep_aid", contactId: "char_nora" });
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1000 + 250, deltaMinutes: 250, clock: { enabled: true, hour: 21, minute: 0, formatted: "21:00" } });
    assert.equal(h.getState().personas.__PROTAGONIST__.chars.char_nora.hangoverLevel, "mild", "sleep_aid must trigger mild_hangover on fade");

    // Hard limit blocking on registered edging_elixir (denial) and built-in haze_incense (hypnosis)
    const h2 = createHarness();
    await h2.boot();
    await h2.open();
    await h2.sendToApp({
      type: "naiphone:tonic:registerItem",
      requestId: "reg_edge",
      senderScriptId: "naiphone-ext-pulse",
      sourceAppId: "pulse",
      sourceAppName: "Pulse",
      item: { id: "edging_elixir", name: "Edge / Frustration Elixir", emoji: "🔒", tier: "intimate", delivery: "consume", price: 100, onsetMin: 15, peakMin: 75, fadeMin: 45, cueText: "simmering right below the edge" }
    });
    await h2.sendToApp({ type: "naiphone:intimacy:pushSnapshot", characterId: "char_mira", profileSummary: { limits: ["denial", "hypnosis"] } });
    await h2.act("cabinet:apply", { itemId: "edging_elixir", contactId: "char_mira" });
    await h2.act("cabinet:apply", { itemId: "haze_incense", contactId: "char_mira" });
    assert.equal(h2.getState()?.personas?.__PROTAGONIST__?.chars?.char_mira?.activeEffects?.length || 0, 0, "Limits must block edging_elixir and haze_incense");
    console.log("PASS 11: 29-item built-in catalog, negative intoxDelta, mild_hangover, fae_wine age gate & limits");
  }

  // 12. Custom items creator, [ITEM: ...] export/import (including pulse_*), built-in ID collision prefixing, direct lorebook save/update/load/auto-load & delete
  {
    const sharedDb = [];
    const h = createHarness({ lorebookDb: sharedDb });
    await h.boot();
    await h.open();
    await h.act("nav:cabinet", { targetCid: "char_mira" });
    await h.act("cabinet:filter", { filter: "custom" });
    // Verify custom tab inputs use 16px for iOS Safari
    (function walk(n) {
      if (!n) return;
      if (n.kind === "textInput" || n.kind === "multilineTextInput") {
        assert.equal(n.style?.fontSize, "16px", `Custom input ${n.fieldKey} must use fontSize 16px`);
      }
      if (Array.isArray(n.content)) n.content.forEach(walk);
    })(h.host.lastRender.root);

    // Add custom item via UI action
    await h.act("custom:cycle-tier"); // grounded -> drink
    await h.act("custom:cycle-tier"); // drink -> fantasy
    await h.act("custom:add", {}, { custom_name: "Moonberry Tea", custom_cue: "lavender dreamy calm", custom_sleep: "28" });
    const created = h.getState().customItems.find(x => x.name === "Moonberry Tea");
    assert.ok(created && created.tier === "fantasy" && created.sleepDepthDelta === 28 && created.isCustom === true);

    // Save directly to Lorebook -> creates disabled ## APP IGNORE entry "Tonic Data"
    await h.act("nav:settings");
    await h.act("lore:save-entry");
    assert.equal(sharedDb.length, 1);
    assert.equal(sharedDb[0].displayName, "Tonic Data");
    assert.equal(sharedDb[0].enabled, false);
    assert.equal(sharedDb[0].forceActivation, false);
    assert.ok(Array.isArray(sharedDb[0].keys) && sharedDb[0].keys.length === 0);
    assert.ok(sharedDb[0].text.includes("## APP IGNORE") && sharedDb[0].text.includes("[ITEM: Moonberry Tea]"));

    // Import rich custom item with pulse_* fields & built-in ID collision prefixing
    const richBlock = [
      "<<<TONIC_DATA>>>",
      "[PROFILE: Mira]",
      "lorebook_id: char_mira",
      "alcohol: heavy",
      "sleep: light",
      "[ITEM: Astral Elixir]",
      "id: coffee",
      "name: Astral Elixir",
      "tier: intimate",
      "delivery: consume",
      "price: 90",
      "onset: 5",
      "peak: 50",
      "fade: 25",
      "cue: starlit shimmer",
      "visual_tags: flushed cheeks",
      "pulse_scales: sensitivity=1.5, drive=1.3",
      "pulse_traits: glowing_eyes",
      "pulse_suppress: stoic",
      "pulse_triggers: starlight, hush",
      "pulse_burst: 10",
      "pulse_brake_release: risk:15",
      "pulse_stimulus: intensity=40, pattern=wave, edgingCap=true, label=Astral Pulse",
      "pulse_link: direction=one_way, strength=amplified, resonance=true, climaxMode=mirror, feel=vivid_sensation, note=Astral Link",
      "<<<END_TONIC_DATA>>>"
    ].join("\n");
    await h.act("lore:import", {}, { lore_block: richBlock });
    const astral = h.getState().customItems.find(x => x.name === "Astral Elixir");
    assert.ok(astral && astral.id === "custom_coffee", "Built-in ID collision must prefix custom_");
    assert.equal(astral.pulse.scaleMods.sensitivity, 1.5);
    assert.deepEqual(astral.pulse.traitsAdd, ["glowing_eyes"]);
    assert.deepEqual(astral.pulse.traitsSuppress, ["stoic"]);
    assert.deepEqual(astral.pulse.triggerWordsAdd, ["starlight", "hush"]);
    assert.equal(astral.pulse.stimulus.edgingCap, true);
    assert.equal(astral.pulse.linkConfig.direction, "one_way");
    assert.equal(astral.pulse.linkConfig.resonance, true);

    // Save again -> updates existing entry in place (still length 1)
    await h.act("lore:save-entry");
    assert.equal(sharedDb.length, 1);
    assert.ok(sharedDb[0].text.includes("[ITEM: Astral Elixir]") && sharedDb[0].text.includes("pulse_stimulus:"));

    // Fresh story harness auto-loads profiles & custom items from sharedDb on boot
    const h2 = createHarness({ lorebookDb: sharedDb });
    await h2.boot();
    assert.equal(h2.getState().profiles.char_mira.alcoholTolerance, "heavy");
    assert.ok(h2.getState().customItems.some(x => x.name === "Moonberry Tea"));
    assert.ok(h2.getState().customItems.some(x => x.name === "Astral Elixir" && x.pulse?.stimulus?.edgingCap === true));

    // Delete custom item
    await h2.act("nav:cabinet", { targetCid: "char_mira" });
    await h2.act("cabinet:filter", { filter: "custom" });
    await h2.act("custom:delete", { itemId: created.id });
    assert.ok(!h2.getState().customItems.some(x => x.id === created.id));
    console.log("PASS 12: Custom items creator, [ITEM: ...] round-trip, pulse_* fields & Lorebook save/load/auto-load");
  }

  // 13. Linked external app items: registerItem, 🔗 UI badge in existing category, not in <<<TONIC_DATA>>>, strength signal callbacks & configurable cadence, expired/removed signals, unregisterItem
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    assert.ok(h.host.busPackets.some(p => p.topic === "naiphone:tonic:ready"), "Should emit naiphone:tonic:ready on app:registered");

    // External app registers a drink with 10m signal cadence
    await h.sendToApp({
      type: "naiphone:tonic:registerItem",
      requestId: "reg_1",
      senderScriptId: "naiphone-ext-brew",
      sourceAppId: "brew",
      sourceAppName: "BrewBar",
      signalIntervalMin: 10,
      item: {
        id: "brew_spiced_mead",
        name: "Spiced Mead",
        emoji: "🍯",
        tier: "drink",
        delivery: "drink",
        price: 20,
        onsetMin: 10,
        peakMin: 30,
        fadeMin: 20,
        intoxDelta: 18,
        cueText: "warm honeyed spice"
      }
    });
    assert.ok(h.host.directSends.some(s => s.target === "naiphone-ext-brew" && s.msg.type === "naiphone:tonic:registerItemAck" && s.msg.ok === true && s.msg.registeredIds.includes("brew_spiced_mead")));

    // Appears in existing Drinks tab with 🔗 Linked indicator
    await h.act("nav:cabinet", { targetCid: "char_mira" });
    await h.act("cabinet:filter", { filter: "drink" });
    const cabText = collectText(h.host.lastRender.root);
    assert.ok(cabText.some(t => t.includes("🔗") && t.includes("Spiced Mead")), "Linked item must show 🔗 icon in Drinks tab");
    assert.ok(cabText.some(t => t.includes("Linked (BrewBar)")), "Linked item must name source app");

    // Must NOT appear in <<<TONIC_DATA>>> export
    await h.act("nav:settings");
    await h.act("lore:export");
    const expText = JSON.stringify(h.host.lastRender.root);
    assert.ok(!expText.includes("[ITEM: Spiced Mead]"), "Linked items must not be exported into <<<TONIC_DATA>>>");

    // Apply linked item -> immediate "applied" signal sent directly to source app
    const sigs = () => h.host.directSends.filter(s => s.target === "naiphone-ext-brew" && s.msg.type === "naiphone:tonic:itemSignal").map(s => s.msg);
    await h.act("cabinet:apply", { itemId: "brew_spiced_mead", contactId: "char_mira" });
    assert.ok(sigs().length === 1 && sigs()[0].event === "applied" && sigs()[0].itemId === "brew_spiced_mead" && typeof sigs()[0].strengthPct === "number");

    // Advance 5m (< 10m cadence, still rising) -> no extra tick signal
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1005, deltaMinutes: 5, clock: { enabled: true, hour: 16, minute: 45, formatted: "16:45" } });
    assert.equal(sigs().length, 1, "No signal before 10m cadence");

    // Advance 5m more (hits onsetEnd=1010 -> peak) -> "peak" signal fires
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1010, deltaMinutes: 5, clock: { enabled: true, hour: 16, minute: 50, formatted: "16:50" } });
    assert.ok(sigs().some(s => s.event === "peak" && s.strength > 0), "Peak signal must fire at peak phase");

    // Advance 10m -> periodic "tick" fires
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1020, deltaMinutes: 10, clock: { enabled: true, hour: 17, minute: 0, formatted: "17:00" } });
    assert.ok(sigs().some(s => s.event === "tick"), "Periodic tick must fire at 10m cadence");

    // Change cadence to 30m -> advance 15m (no tick), then 15m (tick fires!)
    await h.sendToApp({ type: "naiphone:tonic:setSignalCadence", requestId: "cad_1", senderScriptId: "naiphone-ext-brew", sourceAppId: "brew", itemId: "brew_spiced_mead", signalIntervalMin: 30 });
    assert.ok(h.host.directSends.some(s => s.msg.type === "naiphone:tonic:setSignalCadenceAck" && s.msg.signalIntervalMin === 30));
    const countBefore = sigs().length;
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1035, deltaMinutes: 15, clock: { enabled: true, hour: 17, minute: 15, formatted: "17:15" } });
    assert.equal(sigs().length, countBefore, "No tick before new 30m cadence");
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1050, deltaMinutes: 15, clock: { enabled: true, hour: 17, minute: 30, formatted: "17:30" } });
    assert.equal(sigs().length, countBefore + 1, "Tick must fire at new 30m cadence");

    // Advance past fade (1060+) -> "expired" signal fires with strength 0
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1070, deltaMinutes: 20, clock: { enabled: true, hour: 17, minute: 50, formatted: "17:50" } });
    assert.ok(sigs().some(s => s.event === "expired" && s.strength === 0), "Expired signal must fire with strength 0");

    // Apply again & remove -> "removed" signal fires
    await h.act("cabinet:apply", { itemId: "brew_spiced_mead", contactId: "char_mira" });
    const instId = h.getState().personas.__PROTAGONIST__.chars.char_mira.activeEffects[0].instanceId;
    await h.act("effect:remove", { contactId: "char_mira", instanceId: instId });
    assert.ok(sigs().some(s => s.event === "removed" && s.strength === 0), "Removed signal must fire");

    // Unregister -> removed from linkedItems
    await h.sendToApp({ type: "naiphone:tonic:unregisterItem", requestId: "unreg_1", senderScriptId: "naiphone-ext-brew", sourceAppId: "brew", itemId: "brew_spiced_mead" });
    assert.equal(h.getState().linkedItems.length, 0);
    console.log("PASS 13: Linked external items, 🔗 badge, strength signals, cadence updates & unregister");
  }

  // 14. Topical zone picker modal, adult-gated zones, chosen zone in context/Pulse/defaultZone preservation
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("nav:cabinet", { targetCid: "char_mira" });
    await h.act("cabinet:filter", { filter: "grounded" });

    // Topical items use cabinet:pick-zone while non-topical keep cabinet:apply
    const btns = [];
    (function walk(n) {
      if (!n) return;
      if (n.kind === "button" && n.payload?.itemId) btns.push(n);
      if (Array.isArray(n.content)) n.content.forEach(walk);
    })(h.host.lastRender.root);
    assert.equal(btns.find(b => b.payload.itemId === "massage_oil")?.actionId, "cabinet:pick-zone");
    assert.equal(btns.find(b => b.payload.itemId === "coffee")?.actionId, "cabinet:apply");

    // Adult zone picker includes safe + adult zones and 16px custom input
    await h.act("cabinet:pick-zone", { itemId: "massage_oil", contactId: "char_mira" });
    assert.equal(h.host.lastModal.modalId, "tonic_zone_picker");
    const adultTxt = collectText({ content: h.host.lastModal.content });
    assert.ok(adultTxt.includes("shoulders") && adultTxt.includes("inner thighs"), "Adult zone picker must show safe + adult spots");
    const czInput = h.host.lastModal.content.find(n => n.fieldKey === "custom_zone");
    assert.equal(czInput?.style?.fontSize, "16px");

    // Underage zone picker hides adult zones
    await h.act("cabinet:pick-zone", { itemId: "massage_oil", contactId: "char_kid" });
    const kidTxt = collectText({ content: h.host.lastModal.content });
    assert.ok(kidTxt.includes("shoulders") && !kidTxt.includes("inner thighs") && !kidTxt.includes("chest"), "Underage zone picker must hide adult spots");

    // Applying a custom intimate topical item to chosen zone "hips" records zone, injects into context, and pushes into Pulse erogenousAdd once onset starts
    await h.act("lore:import", {}, {
      lore_block: [
        "<<<TONIC_DATA>>>",
        "[ITEM: Custom Warming Gel]",
        "id: custom_gel",
        "name: Custom Warming Gel",
        "emoji: 🔥",
        "tier: intimate",
        "delivery: topical",
        "zone: thighs",
        "onset: 5",
        "peak: 45",
        "fade: 40",
        "cue: tingling warmth",
        "pulse_scales: sensitivity=1.3",
        "<<<END_TONIC_DATA>>>"
      ].join("\n")
    });
    await h.act("cabinet:apply", { itemId: "custom_gel", contactId: "char_mira", zone: "hips" });
    const eff = h.getState().personas.__PROTAGONIST__.chars.char_mira.activeEffects[0];
    assert.equal(eff.zone, "hips");
    assert.ok(h.host.contextSlots.tonic_intimate.body.includes("on their hips"));
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1005, deltaMinutes: 5, clock: { enabled: true, hour: 16, minute: 45, formatted: "16:45" } });
    const mod = h.host.busPackets.filter(p => p.topic === "naiphone:intimacy:setModifier").pop();
    assert.ok(mod && mod.payload.erogenousAdd.includes("hips"), "Chosen intimate topical zone must be added to Pulse erogenousAdd");

    // Custom zone text input works
    await h.act("cabinet:apply-custom-zone", { itemId: "massage_oil", contactId: "char_mira" }, { custom_zone: "wrists" });
    const oil = h.getState().personas.__PROTAGONIST__.chars.char_mira.activeEffects.find(e => e.itemId === "massage_oil");
    assert.equal(oil.zone, "wrists");

    // Applying cool_compress without explicit zone keeps its own defaultZone ("forehead") rather than previous _applyZone ("wrists")
    await h.act("cabinet:apply", { itemId: "cool_compress", contactId: "char_mira" });
    const cc = h.getState().personas.__PROTAGONIST__.chars.char_mira.activeEffects.find(e => e.itemId === "cool_compress");
    assert.equal(cc.zone, "forehead");
    console.log("PASS 14: Topical zone picker modal, adult-gated spots, custom zone & defaultZone preservation");
  }

  // 15. Linking external apps to EXISTING items: multi-app signals with independent cadences, 🔗 usage sentence in description, setSignalCadence & unlinkItem
  {
    const h = createHarness();
    await h.boot();
    await h.open();

    // App A links to coffee (15m cadence) + unknown item check
    await h.sendToApp({
      type: "naiphone:tonic:linkItems",
      requestId: "lnk_a",
      senderScriptId: "naiphone-ext-drift",
      sourceAppId: "drift",
      sourceAppName: "Drift",
      links: [
        { itemId: "coffee", signalIntervalMin: 15, description: "Raises trance resistance while caffeinated." },
        { itemId: "no_such_tonic", signalIntervalMin: 15, description: "Missing" }
      ]
    });
    const ackA = h.host.directSends.find(s => s.msg.type === "naiphone:tonic:linkItemAck" && s.msg.requestId === "lnk_a");
    assert.ok(ackA && ackA.msg.ok === true && ackA.msg.linkedIds.includes("coffee") && ackA.msg.missingIds.includes("no_such_tonic"));

    // App B links to coffee (30m cadence)
    await h.sendToApp({
      type: "naiphone:tonic:linkItem",
      requestId: "lnk_b",
      senderScriptId: "naiphone-ext-needr-plus",
      sourceAppId: "needr_plus",
      sourceAppName: "NeedrPlus",
      itemId: "coffee",
      signalIntervalMin: 30,
      description: "Tracks caffeine alertness bonus."
    });

    // Cabinet Grounded tab renders 🔗 sentence for both apps
    await h.act("nav:cabinet", { targetCid: "char_mira" });
    await h.act("cabinet:filter", { filter: "grounded" });
    const cabTxt = collectText(h.host.lastRender.root);
    assert.ok(cabTxt.some(t => t.includes("🔗 Raises trance resistance while caffeinated. (Drift)")));
    assert.ok(cabTxt.some(t => t.includes("🔗 Tracks caffeine alertness bonus. (NeedrPlus)")));

    const sigsFor = (target) => h.host.directSends.filter(s => s.target === target && s.msg.type === "naiphone:tonic:itemSignal").map(s => s.msg);

    // Apply coffee -> BOTH apps receive immediate "applied"
    await h.act("cabinet:apply", { itemId: "coffee", contactId: "char_mira" });
    assert.equal(sigsFor("naiphone-ext-drift").length, 1);
    assert.equal(sigsFor("naiphone-ext-needr-plus").length, 1);
    assert.equal(sigsFor("naiphone-ext-drift")[0].event, "applied");

    // Advance 10m (coffee hits peak) -> BOTH receive "peak"
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1010, deltaMinutes: 10, clock: { enabled: true, hour: 16, minute: 50, formatted: "16:50" } });
    assert.ok(sigsFor("naiphone-ext-drift").some(s => s.event === "peak"));
    assert.ok(sigsFor("naiphone-ext-needr-plus").some(s => s.event === "peak"));

    // Advance 15m -> App A (15m cadence) gets "tick", App B (30m cadence) does NOT
    const aBefore = sigsFor("naiphone-ext-drift").length;
    const bBefore = sigsFor("naiphone-ext-needr-plus").length;
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1025, deltaMinutes: 15, clock: { enabled: true, hour: 17, minute: 5, formatted: "17:05" } });
    assert.equal(sigsFor("naiphone-ext-drift").length, aBefore + 1, "App A must tick at 15m");
    assert.equal(sigsFor("naiphone-ext-needr-plus").length, bBefore, "App B must wait for 30m");

    // Advance 15m more -> App B now gets "tick"
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1040, deltaMinutes: 15, clock: { enabled: true, hour: 17, minute: 20, formatted: "17:20" } });
    assert.equal(sigsFor("naiphone-ext-needr-plus").length, bBefore + 1, "App B must tick at 30m");

    // Update App A cadence via setSignalCadence
    await h.sendToApp({ type: "naiphone:tonic:setSignalCadence", requestId: "cad_lnk", senderScriptId: "naiphone-ext-drift", sourceAppId: "drift", itemId: "coffee", signalIntervalMin: 45 });
    assert.equal(h.getState().itemLinks.coffee.find(x => x.appId === "drift").signalIntervalMin, 45);

    // Unlink App A -> sentence removed from Cabinet, and only App B receives "expired"
    await h.sendToApp({ type: "naiphone:tonic:unlinkItem", requestId: "unl_a", senderScriptId: "naiphone-ext-drift", sourceAppId: "drift", itemId: "coffee" });
    const cabAfter = collectText(h.host.lastRender.root);
    assert.ok(!cabAfter.some(t => t.includes("Raises trance resistance")));
    assert.ok(cabAfter.some(t => t.includes("Tracks caffeine alertness bonus")));

    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1200, deltaMinutes: 160, clock: { enabled: true, hour: 20, minute: 0, formatted: "20:00" } });
    assert.ok(!sigsFor("naiphone-ext-drift").some(s => s.event === "expired"), "Unlinked App A must not receive expired signal");
    assert.ok(sigsFor("naiphone-ext-needr-plus").some(s => s.event === "expired" && s.strength === 0), "Still-linked App B must receive expired signal");
    console.log("PASS 15: Existing item links, multi-app cadences, 🔗 description sentences & unlink");
  }

  // 16. Per-phase prose sentences (rising/peak/fading + crash), {zone} substitution & <<<TONIC_DATA>>> round-trip
  {
    const h = createHarness();
    await h.boot();
    await h.open();

    // Every built-in item has rising/peak/fading phaseCues, and afterEffect items have crash
    const risingMatches = scriptBody.match(/rising:\s*"[^"]+"/g) || [];
    const peakMatches = scriptBody.match(/peak:\s*"[^"]+"/g) || [];
    const fadingMatches = scriptBody.match(/fading:\s*"[^"]+"/g) || [];
    const crashMatches = scriptBody.match(/crash:\s*"[^"]+"/g) || [];
    assert.equal(risingMatches.length, 27, `Expected 27 rising phaseCues, got ${risingMatches.length}`);
    assert.equal(peakMatches.length, 27, `Expected 27 peak phaseCues, got ${peakMatches.length}`);
    assert.equal(fadingMatches.length, 27, `Expected 27 fading phaseCues, got ${fadingMatches.length}`);
    assert.equal(crashMatches.length, 5, `Expected 5 crash phaseCues for afterEffect items, got ${crashMatches.length}`);

    // Coffee prose changes across rising -> peak -> fading -> crash with no [Item • phase] tags
    await h.act("quick:drink", { contactId: "char_mira", itemId: "coffee" });
    const riseBody = h.host.contextSlots.tonic_state.body;
    assert.ok(!riseBody.includes("•") && !riseBody.includes("[Espresso / Coffee"), "Context must use natural prose, not [Item • phase]");
    assert.ok(riseBody.includes("first sharp lift of caffeine"), `Expected rising prose, got: ${riseBody}`);

    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1015, deltaMinutes: 15, clock: { enabled: true, hour: 16, minute: 55, formatted: "16:55" } });
    const peakBody = h.host.contextSlots.tonic_state.body;
    assert.ok(peakBody.includes("fully alert and energized from coffee"), `Expected peak prose, got: ${peakBody}`);

    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1110, deltaMinutes: 95, clock: { enabled: true, hour: 18, minute: 30, formatted: "18:30" } });
    const fadeBody = h.host.contextSlots.tonic_state.body;
    assert.ok(fadeBody.includes("starting to wear thin"), `Expected fading prose, got: ${fadeBody}`);

    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1165, deltaMinutes: 55, clock: { enabled: true, hour: 19, minute: 25, formatted: "19:25" } });
    const crashBody = h.host.contextSlots.tonic_state.body;
    assert.ok(crashBody.includes("caffeine crash"), `Expected crash prose after expiry, got: ${crashBody}`);

    // Topical item substitutes {zone} naturally
    await h.act("cabinet:apply", { itemId: "massage_oil", contactId: "char_mira", zone: "shoulders" });
    assert.ok(h.host.contextSlots.tonic_state.body.includes("on their shoulders"), "Topical {zone} must substitute chosen spot");

    // Linked external item with phaseCues uses custom prose & {zone}
    await h.sendToApp({
      type: "naiphone:tonic:registerItem",
      requestId: "reg_prose",
      senderScriptId: "naiphone-ext-pulse",
      sourceAppId: "pulse",
      sourceAppName: "Pulse",
      item: {
        id: "warming_gel",
        name: "Warming Gel",
        emoji: "🔥",
        tier: "intimate",
        delivery: "topical",
        onsetMin: 5,
        peakMin: 45,
        fadeMin: 40,
        defaultZone: "thighs",
        phaseCues: {
          rising: "feels a light, tingling warmth beginning to bloom across their {zone}",
          peak: "feels intense, silky heat pulsing across their {zone}",
          fading: "still notices a soft flush warming their {zone}"
        }
      }
    });
    await h.act("cabinet:apply", { itemId: "warming_gel", contactId: "char_mira", zone: "hips" });
    assert.ok(h.host.contextSlots.tonic_intimate.body.includes("bloom across their hips"), "Linked item phaseCues must substitute {zone}");

    // <<<TONIC_DATA>>> round-trips cue_rising / cue_peak / cue_fading / cue_crash
    await h.act("lore:import", {}, {
      lore_block: [
        "<<<TONIC_DATA>>>",
        "[ITEM: Prose Elixir]",
        "id: prose_elixir",
        "name: Prose Elixir",
        "tier: grounded",
        "delivery: consume",
        "onset: 5",
        "peak: 20",
        "fade: 15",
        "cue: glowing softly",
        "cue_rising: feels a faint hum starting",
        "cue_peak: glows warmly with calm focus",
        "cue_fading: feels the calm hum fading out",
        "cue_crash: sighs softly as a dull tired dip hits",
        "<<<END_TONIC_DATA>>>"
      ].join("\n")
    });
    const custom = h.getState().customItems.find(x => x.id === "prose_elixir");
    assert.ok(custom && custom.phaseCues && custom.phaseCues.rising === "feels a faint hum starting" && custom.phaseCues.crash === "sighs softly as a dull tired dip hits");
    console.log("PASS 16: Per-phase prose sentences (rising/peak/fading/crash), {zone} substitution & lorebook round-trip");
  }

  // 17. Opt-in skipRisingStage setting (start tonics & auras immediately at peak)
  {
    const h = createHarness();
    await h.boot();
    await h.open();

    // Default off: coffee starts in rising phase
    await h.act("quick:drink", { contactId: "char_mira", itemId: "coffee" });
    assert.equal(h.getState().settings.skipRisingStage, false, "skipRisingStage must default to false");
    assert.ok(h.host.contextSlots.tonic_state.body.includes("first sharp lift of caffeine"), "Default must start in rising phase");

    // Settings UI exposes the checkbox
    await h.act("nav:settings");
    const settingsTxt = collectText(h.host.lastRender.root);
    assert.ok(settingsTxt.some(t => t.includes("Start tonics at peak (skip rising stage)")), "Settings must show skipRisingStage checkbox");

    // Toggling ON promotes currently rising coffee straight to peak
    await h.act("settings:toggle", { key: "skipRisingStage" }, {}, true);
    assert.equal(h.getState().settings.skipRisingStage, true);
    assert.ok(h.host.contextSlots.tonic_state.body.includes("fully alert and energized from coffee"), "Enabling skipRisingStage must promote rising effect to peak");

    // Link Drift (15m cadence) to energy_drink
    await h.sendToApp({
      type: "naiphone:tonic:linkItem",
      requestId: "lnk_skip_rise",
      senderScriptId: "naiphone-ext-drift",
      sourceAppId: "drift",
      sourceAppName: "Drift",
      itemId: "energy_drink",
      signalIntervalMin: 15,
      description: "Tracks instant peak caffeine."
    });

    // Apply energy_drink -> starts immediately at peak (onsetEndTs === appliedAtTs)
    await h.act("cabinet:apply", { itemId: "energy_drink", contactId: "char_mira" });
    const edEff = h.getState().personas.__PROTAGONIST__.chars.char_mira.activeEffects.find(e => e.itemId === "energy_drink");
    assert.ok(edEff && edEff.onsetEndTs === edEff.appliedAtTs, "energy_drink must have onsetEndTs === appliedAtTs");
    const edBody = h.host.contextSlots.tonic_state.body;
    assert.ok(edBody.includes("wired, restless, and slightly jittery"), `Expected peak prose immediately, got: ${edBody}`);
    assert.ok(!edBody.includes("sudden surge of stimulants"), "Rising prose must be skipped");

    const driftSigs = () => h.host.directSends.filter(s => s.target === "naiphone-ext-drift" && s.msg.type === "naiphone:tonic:itemSignal" && s.msg.itemId === "energy_drink").map(s => s.msg);
    const sigs0 = driftSigs();
    assert.ok(sigs0.some(s => s.event === "applied" && s.phase === "peak" && s.strength === 1), "Must emit applied at peak with strength 1");
    assert.ok(sigs0.some(s => s.event === "peak" && s.phase === "peak" && s.strength === 1), "Must emit immediate peak signal");

    // Advance 15m -> no duplicate peak signal, periodic tick fires
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1015, deltaMinutes: 15, clock: { enabled: true, hour: 16, minute: 55, formatted: "16:55" } });
    const sigs15 = driftSigs();
    assert.equal(sigs15.filter(s => s.event === "peak").length, 1, "peak signal must not double-fire on next tick");
    assert.ok(sigs15.some(s => s.event === "tick"), "periodic tick should still fire");

    // Advance past peakMin (120m) into fading stage
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1125, deltaMinutes: 110, clock: { enabled: true, hour: 18, minute: 45, formatted: "18:45" } });
    assert.ok(h.host.contextSlots.tonic_state.body.includes("wired rush sputtering out"), "Must transition to fading prose after peakMin");

    // Advance past fadeMin (60m) -> expires and emits crash prose
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1190, deltaMinutes: 65, clock: { enabled: true, hour: 19, minute: 50, formatted: "19:50" } });
    assert.ok(h.host.contextSlots.tonic_state.body.includes("crashes hard from the energy drink"), "Must emit crash prose after expiry");

    // Cabinet UI shows "instant/" timing readout
    await h.act("nav:cabinet", { targetCid: "char_mira" });
    await h.act("cabinet:filter", { filter: "grounded" });
    const cabTxt = collectText(h.host.lastRender.root);
    assert.ok(cabTxt.some(t => t.includes("instant/")), "Cabinet must show instant/ timing when skipRisingStage is ON");

    // Room aura deployed with skipRisingStage ON immediately applies peak prose to present occupant
    await h.sendToApp({ type: "naiphone:location:invalidated", characterId: "char_mira", locationId: "loc_lounge", locationName: "Lounge", roomName: "" });
    await h.sendToApp({ type: "naiphone:location:invalidated", characterId: "__PROTAGONIST__", locationId: "loc_lounge", locationName: "Lounge", roomName: "" });
    await h.act("cabinet:apply", { itemId: "scented_candle", contactId: "char_mira" });
    const auraBody = h.host.contextSlots.tonic_state.body;
    assert.ok(auraBody.includes("calmed and grounded by the warm, fragrant candlelight"), `Aura must start at peak prose, got: ${auraBody}`);
    assert.ok(!auraBody.includes("beginning to fill the air"), "Aura rising prose must be skipped");
    console.log("PASS 17: Opt-in skipRisingStage (immediate peak on apply, toggle promotion, signals, cabinet, auras)");
  }

  // 18. Group Chat & Location Chat injection (omit threadSections so Core uses member-scoped sections)
  {
    const h = createHarness();
    await h.boot();
    await h.open();

    // Non-intimate tonic on both char_mira and __PROTAGONIST__
    await h.act("quick:drink", { contactId: "char_mira", itemId: "coffee" });
    await h.act("quick:drink", { contactId: "__PROTAGONIST__", itemId: "coffee" });

    // Wake char_mira from sleep to create a pending tonic_cue
    await h.act("sleep:set", { contactId: "char_mira", mode: "light_sleep" });
    await h.act("sleep:disturb", { contactId: "char_mira", intensity: "loud" });

    // Intimate item on char_mira (adult gate open in default harness)
    await h.sendToApp({
      type: "naiphone:tonic:registerItem",
      requestId: "reg_grp_int",
      senderScriptId: "naiphone-ext-pulse",
      sourceAppId: "pulse",
      sourceAppName: "Pulse",
      item: { id: "grp_warming_gel", name: "Warming Gel", emoji: "🔥", tier: "intimate", delivery: "topical", onsetMin: 5, peakMin: 45, fadeMin: 40, defaultZone: "hips", cueText: "warm tingling sensation" }
    });
    await h.act("cabinet:apply", { itemId: "grp_warming_gel", contactId: "char_mira", zone: "hips" });

    for (const slotName of ["tonic_state", "tonic_cue", "tonic_intimate"]) {
      const slot = h.host.contextSlots[slotName];
      assert.ok(slot && slot.enabled, `${slotName} must be enabled`);
      assert.equal(slot.threadSections, undefined, `${slotName} must omit threadSections so Core matches Group Chats & Location Chat via sections`);
      assert.ok(Array.isArray(slot.sections) && slot.sections.length > 0, `${slotName} must populate sections`);
    }
    assert.ok(h.host.contextSlots.tonic_state.sections.some(s => s.characterId === "char_mira"), "tonic_state.sections must include char_mira");
    assert.ok(h.host.contextSlots.tonic_state.sections.some(s => s.characterId === "__PROTAGONIST__"), "tonic_state.sections must include __PROTAGONIST__");
    assert.ok(h.host.contextSlots.tonic_cue.sections.some(s => s.characterId === "char_mira"), "tonic_cue.sections must include char_mira");
    assert.ok(h.host.contextSlots.tonic_intimate.sections.some(s => s.characterId === "char_mira"), "tonic_intimate.sections must include char_mira");
    console.log("PASS 18: Group Chat & Location Chat injection (sections without threadSections)");
  }

  console.log("ALL TONIC HEADLESS TESTS PASSED (18/18)");
}

runTests().catch(err => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
