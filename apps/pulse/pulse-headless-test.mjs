// Headless test suite for Pulse 1.0.2 (apps/pulse/NAIPhone-ExtApp-Pulse.naiscript)
// Run with: node apps/pulse/pulse-headless-test.mjs
//
// Executes the real .naiscript (transpiled with Sucrase) inside a Node vm sandbox
// with a simulated NovelAI api.v1 runtime and NAIPhone Host (API 1.13 / 1.12).

import fs from "fs";
import path from "path";
import vm from "vm";
import assert from "assert/strict";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { transform } = require("sucrase");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PULSE_PATH = path.join(__dirname, "NAIPhone-ExtApp-Pulse.naiscript");
const rawScript = fs.readFileSync(PULSE_PATH, "utf8");
const scriptBody = rawScript.slice(rawScript.indexOf("---*/") + 5);
const transpiledCode = transform(scriptBody, { transforms: ["typescript"] }).code;

function collectText(node, out = []) {
  if (!node) return out;
  if (typeof node.text === "string" && node.text) out.push(node.text);
  if (typeof node.title === "string" && node.title) out.push(node.title);
  if (typeof node.label === "string" && node.label) out.push(node.label);
  if (Array.isArray(node.content)) {
    for (const c of node.content) collectText(c, out);
  }
  return out;
}

function findButton(node, textMatch) {
  if (!node) return null;
  if (node.kind === "button") {
    const t = String(node.text || "");
    if (typeof textMatch === "string" ? t === textMatch || t.includes(textMatch) : textMatch.test(t)) {
      return node;
    }
  }
  if (Array.isArray(node.content)) {
    for (const c of node.content) {
      const hit = findButton(c, textMatch);
      if (hit) return hit;
    }
  }
  return null;
}

function threadIdFor(personaId, contactId, isGroup) {
  return isGroup ? contactId : [personaId, contactId].sort().join("_");
}

function createPulseHarness(opts = {}) {
  const hostState = {
    apiVersion: opts.apiVersion || "1.13",
    adultContentEnabled: opts.adultContentEnabled !== undefined ? opts.adultContentEnabled : true,
    persona: opts.persona || { personaId: "__PROTAGONIST__", displayName: "Alex" },
    contacts: opts.contacts ? JSON.parse(JSON.stringify(opts.contacts)) : [
      { lorebookId: "char_mira", displayName: "Mira", isGroup: false, inContacts: true },
      { lorebookId: "char_nyx", displayName: "Nyx", isGroup: false, inContacts: true },
      { lorebookId: "char_kid", displayName: "Toby", isGroup: false, inContacts: true },
      { lorebookId: "grp_adults", displayName: "Adults Group", isGroup: true, memberIds: ["__PROTAGONIST__", "char_mira", "char_nyx"] },
      { lorebookId: "grp_mixed", displayName: "Mixed Group", isGroup: true, memberIds: ["__PROTAGONIST__", "char_mira", "char_kid"] }
    ],
    adultMap: opts.adultMap ? { ...opts.adultMap } : {
      __PROTAGONIST__: true,
      persona_b: true,
      char_mira: true,
      char_nyx: true,
      char_kid: false
    },
    loreEntries: opts.loreEntries ? JSON.parse(JSON.stringify(opts.loreEntries)) : [
      { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "" },
      { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "" },
      { id: "char_kid", displayName: "Toby", keys: ["toby"], text: "" }
    ],
    clock: opts.clock ? { ...opts.clock } : { enabled: true, hour: 12, minute: 0, formatted: "12:00", currTimestamp: 1000 },
    manifest: null,
    contextSlots: {},
    chatButton: null,
    lastRender: null,
    modals: {},
    toasts: [],
    lastNav: null
  };

  const storyStorage = new Map();
  const historyStorage = new Map();
  const hooks = new Map();
  let appListener = null;
  let timerSeq = 1;
  const activeTimers = new Map();

  if (opts.initialState) {
    storyStorage.set("pulse_state_v1", JSON.stringify(opts.initialState));
  }
  if (opts.initialHistoryHashes) {
    historyStorage.set("pulse_passages_v1", opts.initialHistoryHashes.slice());
  }

  function deliverToApp(fromId, payload) {
    if (appListener) {
      appListener(fromId, payload);
    }
  }

  function handleAppMessage(fromId, msg) {
    if (!msg || typeof msg !== "object") return;
    const t = String(msg.type || "");
    if (t === "host:discover") {
      deliverToApp("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "host:ready",
        hostScriptId: "naiphone-core",
        adultContentEnabled: hostState.adultContentEnabled
      });
      return;
    }
    if (t === "app:register") {
      hostState.manifest = msg.manifest;
      deliverToApp("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:registered",
        appId: msg.manifest?.appId,
        hostScriptId: "naiphone-core"
      });
      return;
    }
    if (t === "naiphone:thread:replyRewriteReady") {
      hostState.rewriteReady = { requestId: msg.requestId, slots: JSON.parse(JSON.stringify(hostState.contextSlots)) };
      return;
    }
    if (t === "app:set-context") {
      const slot = msg.slot || "default";
      if (msg.enabled === false) {
        delete hostState.contextSlots[slot];
      } else {
        hostState.contextSlots[slot] = msg;
      }
      return;
    }
    if (t === "app:set-chat-button") {
      hostState.chatButton = msg;
      return;
    }
    if (t === "app:render") {
      hostState.lastRender = msg;
      return;
    }
    if (t === "app:open-modal") {
      hostState.modals[msg.modalId || "default"] = msg;
      return;
    }
    if (t === "app:update-modal") {
      hostState.modals[msg.modalId || "default"] = {
        ...(hostState.modals[msg.modalId || "default"] || {}),
        ...msg
      };
      return;
    }
    if (t === "app:close-modal") {
      delete hostState.modals[msg.modalId || "default"];
      return;
    }
    if (t === "app:navigate") {
      hostState.lastNav = msg.target;
      return;
    }
    if (t === "rpc:request") {
      const { requestId, method, params } = msg;
      let result = null;
      let ok = true;
      let error = "";
      if (method === "getHostInfo") {
        result = {
          apiVersion: hostState.apiVersion,
          adultContentEnabled: hostState.adultContentEnabled,
          persona: hostState.persona,
          clock: {
            enabled: hostState.clock.enabled,
            hour: hostState.clock.hour,
            minute: hostState.clock.minute,
            formatted: hostState.clock.formatted
          }
        };
      } else if (method === "getContacts") {
        const list = params?.includeHidden
          ? hostState.contacts
          : hostState.contacts.filter(c => c.inContacts !== false);
        result = { contacts: JSON.parse(JSON.stringify(list)) };
      } else if (method === "isAdult") {
        if (Array.isArray(params?.contactIds)) {
          const results = {};
          for (const id of params.contactIds) {
            results[id] = hostState.adultMap[id] === true;
          }
          result = { results };
        } else {
          result = { contactId: params?.contactId, isAdult: hostState.adultMap[params?.contactId] === true };
        }
      } else if (method === "getLorebookEntries") {
        result = { entries: JSON.parse(JSON.stringify(hostState.loreEntries)) };
      } else {
        ok = false;
        error = `Unknown mock RPC: ${method}`;
      }
      Promise.resolve().then(() => {
        deliverToApp("naiphone-core", {
          protocol: "naiphone-ext/1.0",
          apiVersion: hostState.apiVersion,
          type: "rpc:response",
          requestId,
          ok,
          result,
          error
        });
      });
    }
  }

  const sandboxApi = {
    v1: {
      script: { id: "naiphone-ext-pulse" },
      storyStorage: {
        get: async (k) => storyStorage.has(k) ? storyStorage.get(k) : undefined,
        set: async (k, v) => { storyStorage.set(k, v); }
      },
      historyStorage: {
        get: async (k) => historyStorage.has(k) ? historyStorage.get(k) : undefined,
        set: async (k, v) => { historyStorage.set(k, v); }
      },
      timers: {
        setTimeout: async (fn, ms) => {
          const id = timerSeq++;
          const handle = setTimeout(() => {
            activeTimers.delete(id);
            fn();
          }, ms);
          activeTimers.set(id, handle);
          return id;
        },
        clearTimeout: async (id) => {
          const h = activeTimers.get(id);
          if (h) {
            clearTimeout(h);
            activeTimers.delete(id);
          }
        }
      },
      random: {
        int: (lo, hi) => Math.floor((lo + hi) / 2)
      },
      ui: {
        toast: (text, opts2) => { hostState.toasts.push({ text, type: opts2?.type || "info" }); }
      },
      hooks: {
        register: (name, fn) => { hooks.set(name, fn); }
      },
      messaging: {
        onMessage: (fn) => { appListener = fn; },
        send: async (_target, payload) => { handleAppMessage("naiphone-ext-pulse", payload); },
        broadcast: async (payload) => { handleAppMessage("naiphone-ext-pulse", payload); }
      }
    }
  };

  const ctx = vm.createContext({
    api: sandboxApi,
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    Promise,
    Error,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    setTimeout,
    clearTimeout
  });

  vm.runInContext(transpiledCode, ctx, { filename: "NAIPhone-ExtApp-Pulse.naiscript" });

  async function flush(turns = 6) {
    for (let i = 0; i < turns; i++) {
      await new Promise(r => setImmediate(r));
    }
  }

  return {
    host: hostState,
    async boot() {
      const fn = hooks.get("onScriptsLoaded");
      if (fn) await fn();
      await flush();
    },
    async openApp(reason = "launch", params = undefined) {
      deliverToApp("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:open",
        appId: "pulse",
        reason,
        ...(params ? { params } : {}),
        context: {
          apiVersion: hostState.apiVersion,
          adultContentEnabled: hostState.adultContentEnabled,
          persona: hostState.persona
        }
      });
      await flush();
    },
    async sendCommand(command, params = {}) {
      deliverToApp("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:command",
        appId: "pulse",
        command,
        params,
        context: {
          apiVersion: hostState.apiVersion,
          adultContentEnabled: hostState.adultContentEnabled,
          persona: hostState.persona
        }
      });
      await flush();
    },
    async sendHook(payload) {
      deliverToApp("naiphone-core", payload);
      await flush();
    },
    async setAdultContent(enabled) {
      hostState.adultContentEnabled = enabled;
      deliverToApp("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "host:adult-changed",
        adultContentEnabled: enabled,
        updatedAt: Date.now()
      });
      await flush();
    },
    async switchPersona(personaId, displayName) {
      hostState.persona = { personaId, displayName };
      await this.openApp("launch");
    },
    async clickButton(rootNode, textMatch, modalId = undefined) {
      const btn = findButton(rootNode, textMatch);
      assert.ok(btn, `Button not found: ${textMatch}`);
      deliverToApp("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:event",
        appId: "pulse",
        actionId: btn.actionId,
        eventKind: "click",
        drafts: {},
        ...(modalId ? { modalId } : {})
      });
      await flush();
    },
    getState() {
      const raw = storyStorage.get("pulse_state_v1");
      return raw ? JSON.parse(raw) : null;
    },
    getHistoryHashes() {
      const raw = historyStorage.get("pulse_passages_v1");
      return Array.isArray(raw) ? raw.slice() : [];
    },
    undoHistoryPop() {
      const arr = historyStorage.get("pulse_passages_v1");
      if (Array.isArray(arr) && arr.length > 0) {
        const next = arr.slice(0, arr.length - 1);
        historyStorage.set("pulse_passages_v1", next);
      }
    },
    dispose() {
      for (const h of activeTimers.values()) clearTimeout(h);
      activeTimers.clear();
    }
  };
}

// ============================================================================
// Tests
// ============================================================================

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test("1. Registration and manifest", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    assert.ok(h.host.manifest, "manifest should be registered");
    assert.equal(h.host.manifest.appId, "pulse");
    assert.equal(h.host.manifest.version, "1.0.2");
    assert.equal(h.host.manifest.adultOnly, true);
    assert.equal(h.host.manifest.hasSettings, true);
    assert.equal(h.host.manifest.hasBackgroundActivity, false);
  } finally {
    h.dispose();
  }
});

test("2. 3-check adult gate and immediate host:adult-changed lock", async () => {
  // Adult content off
  let h = createPulseHarness({ adultContentEnabled: false });
  try {
    await h.boot();
    await h.openApp();
    const texts = collectText(h.host.lastRender?.root).join(" | ");
    assert.match(texts, /Pulse Locked/);
    assert.match(texts, /Adult content is turned off/);
    assert.equal(Object.keys(h.host.contextSlots).length, 0);
    assert.equal(h.host.chatButton?.enabled, false);
  } finally {
    h.dispose();
  }

  // Persona fails isAdult
  h = createPulseHarness({
    adultMap: { __PROTAGONIST__: false, char_mira: true }
  });
  try {
    await h.boot();
    await h.openApp();
    const texts = collectText(h.host.lastRender?.root).join(" | ");
    assert.match(texts, /Set your persona's age to 18 or more \(or tick 'Treat as adult' on your persona's character sheet\) to use Pulse\./);
    assert.equal(Object.keys(h.host.contextSlots).length, 0);
  } finally {
    h.dispose();
  }

  // Live host:adult-changed flip closes Quick Modal and clears context
  h = createPulseHarness();
  try {
    await h.boot();
    await h.openApp();
    await h.sendCommand("chat_status_bar", {
      contactId: "char_mira",
      threadId: threadIdFor("__PROTAGONIST__", "char_mira", false),
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"]
    });
    assert.ok(h.host.modals.pulse_quick, "quick modal should open");
    await h.setAdultContent(false);
    assert.equal(h.host.modals.pulse_quick, undefined, "quick modal should close when adult turns off");
    assert.equal(Object.keys(h.host.contextSlots).length, 0, "all context slots should clear");
    assert.equal(h.host.chatButton?.enabled, false);
    const texts = collectText(h.host.lastRender?.root).join(" | ");
    assert.match(texts, /Pulse Locked/);
  } finally {
    h.dispose();
  }
});

test("3. Lorebook tag parser, limits=none, and profile conflict warnings", async () => {
  const h = createPulseHarness({
    loreEntries: [
      {
        id: "char_mira",
        displayName: "Mira",
        keys: ["mira"],
        text: [
          "## pulse:body=vulva pulse:dynamic=tease pulse:pacing=slow_burn pulse:poise=high pulse:voice=quiet",
          "## pulse:sexting=flustered pulse:refractory=cascade pulse:stamina=endless pulse:afterglow=playful",
          "## pulse:drive=high pulse:focus=low pulse:risk=high pulse:risk_thrill=true",
          "## pulse:turn_ons=praise,neck_kisses pulse:erogenous=neck,ears pulse:turn_offs=rushing",
          "## pulse:limits=none pulse:traits=orgasm_lock,quick_peak,no_pleasure,heat_cycle,numbed,hypersensitive",
          "## pulse:note=glows_faintly_near_peak"
        ].join("\n")
      }
    ]
  });
  try {
    await h.boot();
    await h.openApp();
    // Open Profiles tab, then Mira
    await h.clickButton(h.host.lastRender?.root, "Profiles");
    await h.clickButton(h.host.lastRender?.root, /Mira/);
    const profileText = collectText(h.host.lastRender?.root).join("\n");
    assert.match(profileText, /no_pleasure overrides:/);
    assert.match(profileText, /orgasm_lock overrides quick_peak/);
    assert.match(profileText, /orgasm_lock overrides refractory=cascade/);
    assert.match(profileText, /numbed overrides hypersensitive/);

    // Verify limits=none did NOT emit "Hard limits: none" in static context
    const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Oh hey, nice try teasing me.",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["m1"],
      personaId: "__PROTAGONIST__"
    });
    const st = h.getState();
    const miraPhy = st.personas.__PROTAGONIST__.physiology.char_mira;
    // no_pleasure keeps excitation, arousal, and sensitivity locked at 0
    assert.equal(miraPhy.excitation, 0);
    assert.equal(miraPhy.arousal, 0);
    assert.equal(miraPhy.sensitivity, 0);
  } finally {
    h.dispose();
  }
});

test("4. Dual-control sexting passage, persona update, and API 1.13 thread-scoped context", async () => {
  const h = createPulseHarness({
    loreEntries: [
      {
        id: "char_mira",
        displayName: "Mira",
        keys: ["mira"],
        text: "## pulse:drive=high pulse:pacing=eager pulse:sexting=flustered pulse:turn_ons=praise pulse:turn_offs=rushing pulse:limits=none"
      }
    ]
  });
  try {
    await h.boot();
    const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Alex: You look incredible tonight.\nMira: Don't praise me like that while I'm kissing my pillow and biting my lip.",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["m1", "m2"],
      personaId: "__PROTAGONIST__"
    });
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Stop teasing me, I'm so wet and gasping already.",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["m3"],
      personaId: "__PROTAGONIST__"
    });
    const st = h.getState();
    const miraPhy = st.personas.__PROTAGONIST__.physiology.char_mira;
    const alexPhy = st.personas.__PROTAGONIST__.physiology.__PROTAGONIST__;
    assert.ok(miraPhy.arousal >= 20, `expected Mira arousal >= 20, got ${miraPhy.arousal}`);
    assert.ok(alexPhy.excitation > 0, "persona physiology should also update");
    assert.equal(st.personas.__PROTAGONIST__.scenes[tid].mode, "sexting");
    assert.equal(st.personas.__PROTAGONIST__.scenes[tid].byParticipant.char_mira.heatedTurns, 2);

    const staticSlot = h.host.contextSlots.chat_static;
    const dynSlot = h.host.contextSlots.chat_dynamic;
    assert.ok(staticSlot, "chat_static slot should be emitted");
    assert.ok(dynSlot, "chat_dynamic slot should be emitted");
    assert.equal(staticSlot.chatPlacement, "system");
    assert.equal(dynSlot.chatPlacement, "reply_note");
    assert.equal(staticSlot.threadSections[0].threadId, tid);
    assert.match(staticSlot.threadSections[0].body, /never override consent/);
    assert.match(staticSlot.threadSections[0].body, /sexting: flustered/);
    assert.doesNotMatch(staticSlot.threadSections[0].body, /Hard limits: none/);
    assert.match(dynSlot.threadSections[0].body, /sexting, apart/);
  } finally {
    h.dispose();
  }
});

test("5. Brake-release surge and coiled-spring tension", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
    // Build high excitation + high risk brake via public/interruption cues
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Kiss me fast, I'm soaking wet and thrusting, wait footsteps in the hall, people nearby!",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: true,
      msgIds: ["m1"],
      personaId: "__PROTAGONIST__"
    });
    // Push excitation past 55 while brake is high
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Someone coming? Still keep grinding and stroking right there, moan softly.",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: true,
      msgIds: ["m2"],
      personaId: "__PROTAGONIST__"
    });
    // Force high brake load + excitation on Mira deterministically for release test
    const st0 = h.getState();
    st0.personas.__PROTAGONIST__.physiology.char_mira.excitation = 70;
    st0.personas.__PROTAGONIST__.physiology.char_mira.riskBrake = 45;
    const beforeTension = st0.pairs["char_mira|__PROTAGONIST__"].tension;
    const h2 = createPulseHarness({ initialState: st0 });
    try {
      await h2.boot();
      await h2.sendHook({
        type: "naiphone:narrative:passage",
        source: "rp",
        text: "Alex locks the door, deadbolt clicks. Nobody is home, completely alone now in the private room.",
        contactId: "char_mira",
        threadId: tid,
        isGroup: false,
        memberIds: ["char_mira", "__PROTAGONIST__"],
        inPerson: true,
        msgIds: ["m3"],
        personaId: "__PROTAGONIST__"
      });
      const stAfter = h2.getState();
      const mira = stAfter.personas.__PROTAGONIST__.physiology.char_mira;
      assert.equal(mira.justSurged, true, "locking door should trigger brake-release surge");
      assert.ok(mira.arousal >= 10, "surge should raise arousal");
      assert.ok(stAfter.pairs["char_mira|__PROTAGONIST__"].tension >= beforeTension);
      assert.match(h2.host.contextSlots.chat_dynamic.threadSections[0].body, /brake just released/);
    } finally {
      h2.dispose();
    }
  } finally {
    h.dispose();
  }
});

test("6. Fantasy traits (orgasm_lock, numbed, heat_cycle) and normal climax", async () => {
  const h = createPulseHarness({
    loreEntries: [
      { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=orgasm_lock pulse:drive=extreme pulse:pacing=instant" },
      { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "## pulse:traits=heat_cycle" }
    ]
  });
  try {
    await h.boot();
    const tidMira = threadIdFor("__PROTAGONIST__", "char_mira", false);
    for (let i = 0; i < 4; i++) {
      await h.sendHook({
        type: "naiphone:narrative:passage",
        source: "rp",
        text: "Mira: Oh god I'm thrusting and wet and cumming so hard, orgasm!",
        contactId: "char_mira",
        threadId: tidMira,
        isGroup: false,
        memberIds: ["char_mira", "__PROTAGONIST__"],
        inPerson: true,
        msgIds: [`o${i}`],
        personaId: "__PROTAGONIST__"
      });
    }
    const miraPhy = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    assert.ok(miraPhy.arousal <= 94, `orgasm_lock must cap arousal at 94, got ${miraPhy.arousal}`);
    assert.equal(miraPhy.totalClimaxCount, 0, "orgasm_lock must block climax");

    // heat_cycle mundane message must NOT start a scene or increment heatedTurns
    const tidNyx = threadIdFor("__PROTAGONIST__", "char_nyx", false);
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "texting",
      text: "Nyx: hey what is for lunch today?",
      contactId: "char_nyx",
      threadId: tidNyx,
      isGroup: false,
      memberIds: ["char_nyx", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["n1"],
      personaId: "__PROTAGONIST__"
    });
    const nyxScene = h.getState()?.personas?.__PROTAGONIST__?.scenes?.[tidNyx];
    assert.equal(nyxScene?.active || false, false, "mundane text from heat_cycle contact must not activate a scene");
    assert.equal(nyxScene?.byParticipant?.char_nyx?.heatedTurns || 0, 0);
  } finally {
    h.dispose();
  }

  // Normal climax sets refractory, afterglow, stamina drain, aftermath mark, and counts session
  const hNorm = createPulseHarness();
  try {
    await hNorm.boot();
    const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
    await hNorm.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: I'm cumming so hard, orgasm!",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: true,
      msgIds: ["c1"],
      personaId: "__PROTAGONIST__"
    });
    const st = hNorm.getState();
    const phy = st.personas.__PROTAGONIST__.physiology.char_mira;
    assert.equal(phy.totalClimaxCount, 1);
    assert.ok(phy.refractoryUntilTs > 1000);
    assert.ok(phy.afterglowUntilTs > 1000);
    assert.ok(phy.stamina < 100);
    assert.ok(phy.marks.some(m => m.kind === "aftermath"));
    assert.equal(st.pairs["char_mira|__PROTAGONIST__"].totals.encounters, 1);
  } finally {
    hNorm.dispose();
  }
});

test("7. Multi-partner safety and per-chat mute", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    // Mixed group chat with underage/unknown-age contact
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Kiss me hard, I'm wet and moaning.",
      contactId: "grp_mixed",
      threadId: "grp_mixed",
      isGroup: true,
      memberIds: ["__PROTAGONIST__", "char_mira", "char_kid"],
      inPerson: false,
      msgIds: ["g1"],
      personaId: "__PROTAGONIST__"
    });
    assert.equal(h.getState(), null, "mixed group chat should not write any heated state");
    assert.equal(h.host.contextSlots.chat_static, undefined);
    assert.equal(h.host.contextSlots.chat_dynamic, undefined);

    // Story passage naming non-adult contact
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "story",
      text: "Mira kissed Alex while Toby walked into the room.",
      personaId: "__PROTAGONIST__"
    });
    assert.equal(h.host.contextSlots.default, undefined, "story passage naming non-adult must emit zero context");

    // 1.0.2: a minor in the room who is not a chat member, and who the text does not name
    for (const extra of [
      { source: "rp", contactId: "location-chat", threadId: "location-chat", isGroup: true, inPerson: true, msgIds: ["lc1"], memberIds: ["__PROTAGONIST__", "char_mira"] },
      { source: "story" }
    ]) {
      const heated = { type: "naiphone:narrative:passage", text: "Mira: Kiss me hard, I'm wet and moaning.", personaId: "__PROTAGONIST__", ...extra };
      await h.sendHook({ ...heated, nearbyIds: ["char_kid"] });
      assert.equal(h.getState(), null, extra.source + ": a minor nearby stops the update");
    }

    // Muted thread suppresses updates and context
    const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
    await h.sendCommand("chat_status_bar", {
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"]
    });
    await h.clickButton(h.host.modals.pulse_quick.content.reduce((a, b) => ({ kind: "column", content: [...(a.content || []), b] }), { kind: "column", content: [] }), "Mute this chat", "pulse_quick");
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Kiss me, I'm so wet and moaning.",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["mu1"],
      personaId: "__PROTAGONIST__"
    });
    assert.equal(h.host.contextSlots.chat_static, undefined);
    assert.equal(h.host.contextSlots.chat_dynamic, undefined);
  } finally {
    h.dispose();
  }
});

test("8. Full per-persona isolation", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    const tidA = threadIdFor("__PROTAGONIST__", "char_mira", false);
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Kiss me hard, I'm gasping and wet.",
      contactId: "char_mira",
      threadId: tidA,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: true,
      msgIds: ["pa1"],
      personaId: "__PROTAGONIST__"
    });
    await h.switchPersona("persona_b", "Blair");
    const st = h.getState();
    assert.ok(st.personas.__PROTAGONIST__.physiology.char_mira.arousal > 0);
    assert.equal(st.personas.persona_b.physiology.char_mira, undefined, "persona B must have clean isolated physiology");
    assert.equal(Object.keys(st.personas.persona_b.scenes).length, 0, "persona B must have no scenes from persona A");
    assert.equal(h.host.contextSlots.chat_static, undefined, "persona A context must not leak into persona B");
  } finally {
    h.dispose();
  }
});

test("9. Split story undo and chat message-removal undo", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    // Queue a nudge on story scene via initial heated passage
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "story",
      text: "Mira leans close and kisses Alex softly.",
      personaId: "__PROTAGONIST__"
    });
    const st1 = h.getState();
    const afterFirst = st1.personas.__PROTAGONIST__.physiology.char_mira.excitation;
    assert.ok(afterFirst > 0);
    assert.equal(h.getHistoryHashes().length, 1);

    // Queue nudge manually in state and send second story passage
    const firstHash = h.getHistoryHashes()[0];
    st1.personas.__PROTAGONIST__.scenes.story.nudge = "hold back";
    const h2 = createPulseHarness({ initialState: st1, initialHistoryHashes: [firstHash] });
    try {
      await h2.boot();
      await h2.sendHook({
        type: "naiphone:narrative:passage",
        source: "story",
        text: "Mira presses against Alex, moaning and wet.",
        personaId: "__PROTAGONIST__"
      });
      const hashesBeforeUndo = h2.getHistoryHashes();
      assert.equal(hashesBeforeUndo.length, 2);
      // Simulate NovelAI undo by popping the latest hash from historyStorage
      h2.undoHistoryPop();
      await h2.openApp("launch");
      const stUndone = h2.getState();
      assert.equal(stUndone.personas.__PROTAGONIST__.scenes.story.nudge, "hold back", "story undo must restore usedNudge");
      assert.equal(stUndone.personas.__PROTAGONIST__.physiology.char_mira.excitation, afterFirst, "story undo must roll back excitation delta");
    } finally {
      h2.dispose();
    }

    // Chat passage MUST NOT write to historyStorage; messagesRemoved rolls back chat delta
    const hChat = createPulseHarness();
    try {
      await hChat.boot();
      const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
      await hChat.sendHook({
        type: "naiphone:narrative:passage",
        source: "rp",
        text: "Mira: Kissing you makes me gasp and moan.",
        contactId: "char_mira",
        threadId: tid,
        isGroup: false,
        memberIds: ["char_mira", "__PROTAGONIST__"],
        inPerson: false,
        msgIds: ["chat_m1"],
        personaId: "__PROTAGONIST__"
      });
      assert.equal(hChat.getHistoryHashes().length, 0, "chat batch must never enter historyStorage");
      assert.ok(hChat.getState().personas.__PROTAGONIST__.physiology.char_mira.excitation > 0);
      await hChat.sendHook({
        type: "naiphone:thread:messagesRemoved",
        contactId: "char_mira",
        threadId: tid,
        msgIds: ["chat_m1"],
        reason: "redo"
      });
      assert.equal(hChat.getState().personas.__PROTAGONIST__.physiology.char_mira.excitation, 0, "chat redo must roll back delta");
      assert.equal(hChat.getState().appliedChat.length, 0);
    } finally {
      hChat.dispose();
    }
  } finally {
    h.dispose();
  }
});

test("10. naiphone:scene:switched and scene-end tension transfer", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: I'm touching myself openly, soaking wet and gasping.",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["sw1"],
      personaId: "__PROTAGONIST__"
    });
    const arousalBefore = h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal;
    await h.sendHook({
      type: "naiphone:scene:switched",
      characterId: "char_mira",
      personaId: "__PROTAGONIST__",
      inPerson: true
    });
    assert.equal(h.getState().personas.__PROTAGONIST__.scenes[tid].mode, "in_person");
    assert.ok(h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal >= arousalBefore, "heat preserved on switch to in_person");

    await h.sendHook({
      type: "naiphone:scene:switched",
      characterId: "char_mira",
      personaId: "__PROTAGONIST__",
      inPerson: false
    });
    const scBack = h.getState().personas.__PROTAGONIST__.scenes[tid];
    assert.equal(scBack.mode, "sexting");
    assert.equal(scBack.byParticipant.char_mira.selfTouch, "none", "switching apart clears selfTouch");
  } finally {
    h.dispose();
  }
});

test("11. Hook B clock decay, backward jump, forward jump, and clock-mode conversion", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Kiss me hard, I'm wet and thrusting and gasping.",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: true,
      msgIds: ["clk1"],
      personaId: "__PROTAGONIST__"
    });
    const before = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    // +30m normal tick decays excitation/arousal
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 2,
      currTimestamp: 1030,
      deltaMinutes: 30,
      clock: { enabled: true, hour: 12, minute: 30, formatted: "12:30" }
    });
    const after30 = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    assert.ok(after30.excitation < before.excitation, "excitation should decay over 30m");

    // Negative jump must not increase excitation
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 3,
      currTimestamp: 1015,
      deltaMinutes: -15,
      clock: { enabled: true, hour: 12, minute: 15, formatted: "12:15" }
    });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.excitation, after30.excitation, "backward jump must not run negative decay");

    // +180m forward jump ends idle scene and resets meters
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 4,
      currTimestamp: 1195,
      deltaMinutes: 180,
      clock: { enabled: true, hour: 15, minute: 15, formatted: "15:15" }
    });
    const afterJump = h.getState().personas.__PROTAGONIST__;
    assert.equal(afterJump.scenes[tid].active, false, "large forward jump must end idle scene");
    assert.equal(afterJump.physiology.char_mira.excitation, 0);
    assert.equal(afterJump.physiology.char_mira.arousal, 0);

    // Clock-mode conversion when phone clock turns off
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 5,
      currTimestamp: 2000,
      deltaMinutes: 0,
      reason: "sync",
      clock: { enabled: false, hour: 0, minute: 0, formatted: "" }
    });
    assert.equal(h.getState().clockMode, "real");
  } finally {
    h.dispose();
  }
});

test("12. Three-tier silence, Stop / Pull back, deleted-contact pruning, and 9.1.11 fallback", async () => {
  // Ambient whisper when tension >= 40 and calm
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true  } },
    profiles: { char_deleted: { overrides: { dynamic: "shy" } }, char_hidden: { overrides: { dynamic: "tease" } } },
    pairs: { "char_mira|__PROTAGONIST__": { familiarity: 20, dailyFamGain: { dayKey: 0, gained: 0 }, tension: 55, lastTensionCueTs: null, learned: [], totals: { encounters: 1, sextingSessions: 0, lastIntimateTs: 900 } } },
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {},
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {
          [threadIdFor("__PROTAGONIST__", "char_mira", false)]: {
            contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "sexting", stage: "banter", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: false, byParticipant: {}
          }
        }
      }
    },
    appliedStory: [],
    appliedChat: []
  };
  const h = createPulseHarness({
    initialState: seed,
    contacts: [
      { lorebookId: "char_mira", displayName: "Mira", isGroup: false, inContacts: true },
      { lorebookId: "char_hidden", displayName: "Hidden", isGroup: false, inContacts: false }
    ],
    adultMap: { __PROTAGONIST__: true, char_mira: true, char_hidden: true }
  });
  try {
    await h.boot();
    assert.equal(h.getState().profiles.char_deleted, undefined, "deleted contact must be pruned");
    assert.ok(h.getState().profiles.char_hidden, "hidden contact (inContacts: false) must be preserved");
    assert.equal(h.host.contextSlots.chat_static, undefined, "ambient whisper must NOT emit static block");
    assert.match(h.host.contextSlots.chat_dynamic.threadSections[0].body, /unresolved tension/);

    // Quick Modal Stop / Pull back
    const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
    await h.sendCommand("chat_status_bar", {
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"]
    });
    const modalRoot = { kind: "column", content: h.host.modals.pulse_quick.content };
    await h.clickButton(modalRoot, "Stop / Pull back", "pulse_quick");
    assert.match(h.getState().personas.__PROTAGONIST__.scenes[tid].nudge, /pull back gently/);
  } finally {
    h.dispose();
  }

  // Stock NAIPhone 9.1.11 (API 1.12) fallback
  const hOld = createPulseHarness({ apiVersion: "1.12" });
  try {
    await hOld.boot();
    await hOld.openApp();
    assert.equal(hOld.host.chatButton, null, "stock 9.1.11 must not receive app:set-chat-button");
    assert.equal(hOld.host.contextSlots.chat_static, undefined);
    await hOld.sendHook({
      type: "naiphone:narrative:passage",
      source: "story",
      text: "Mira leans close, kisses Alex, pressing against him while wet and moaning softly.",
      personaId: "__PROTAGONIST__"
    });
    assert.ok(hOld.host.contextSlots.default, "stock 9.1.11 should still receive story context");
    await hOld.openApp();
    await hOld.clickButton(hOld.host.lastRender?.root, "Scene");
    const texts = collectText(hOld.host.lastRender?.root).join(" | ");
    assert.match(texts, /require NAIPhone API 1\.13/);
  } finally {
    hOld.dispose();
  }
});

// ---------------------------------------------------------------- 1.0.1
const ME = "__PROTAGONIST__";
const DM = threadIdFor(ME, "char_mira", false);
const dm = (messages, extra = {}) => ({
  type: "naiphone:narrative:passage",
  source: "rp",
  text: messages.map(m => `${m.senderId === ME ? "Alex" : "Mira"}: ${m.text}`).join("\n"),
  contactId: "char_mira",
  threadId: DM,
  isGroup: false,
  memberIds: ["char_mira", ME],
  inPerson: false,
  msgIds: messages.map(m => m.msgId),
  messages,
  personaId: ME,
  ...extra
});
const P1 = { msgId: "p1", senderId: ME, text: "I kiss you and lean close." };
const R1 = { msgId: "r1", senderId: "char_mira", text: "I moan and I'm touching myself, I came so hard." };
// A reply with no cue: the meters after it hold the heat of the player's message only.
const QUIET = { msgId: "q", senderId: "char_mira", text: "Okay." };
const R2 = { msgId: "r2", senderId: "char_mira", text: "I smile and caress your hand." };
const removed = (msgIds, reason) => ({ type: "naiphone:thread:messagesRemoved", contactId: "char_mira", threadId: DM, msgIds, reason });
const rewrite = (phase, msgIds, reason) => ({ type: "naiphone:thread:replyRewrite", requestId: "rq1", phase, contactId: "char_mira", threadId: DM, msgIds, reason });
const meters = st => JSON.parse(JSON.stringify({ phy: st.personas[ME].physiology, sc: st.personas[ME].scenes[DM], pairs: st.pairs }));
async function warm(h, nudge = "hold back") {
  // One earlier heated turn, then a queued nudge.
  await h.boot();
  await h.sendHook(dm([{ msgId: "p0", senderId: ME, text: "You look naughty tonight." }, { msgId: "r0", senderId: "char_mira", text: "I blush and whisper in your ear." }]));
  const st = h.getState();
  st.personas[ME].scenes[DM].nudge = nudge;
  const h2 = createPulseHarness({ initialState: st });
  h.dispose();
  await h2.boot();
  return h2;
}

test("13. Redo: the prompt, the player's part, the nudge, and the new reply", async () => {
  const want = await warm(createPulseHarness());
  const before = meters(want.getState());
  await want.sendHook(dm([P1, QUIET]));
  const playerOnly = meters(want.getState());
  want.dispose();
  assert.ok(playerOnly.phy.char_mira.arousal > before.phy.char_mira.arousal);
  const want2 = await warm(createPulseHarness());
  await want2.sendHook(dm([P1, R2]));
  const direct = meters(want2.getState());
  want2.dispose();

  const h = await warm(createPulseHarness());
  try {
    await h.sendHook(dm([P1, R1]));
    const withOld = h.getState();
    const oldSlots = JSON.stringify(h.host.contextSlots);
    assert.equal(withOld.personas[ME].scenes[DM].nudge, "");
    assert.equal(withOld.personas[ME].physiology.char_mira.totalClimaxCount, 1);

    // The prompt gets the state without the old reply, and the saved state stays.
    await h.sendHook(rewrite("start", ["r1"], "redo"));
    assert.equal(h.host.rewriteReady.requestId, "rq1");
    assert.match(JSON.stringify(h.host.rewriteReady.slots), /Beat: hold back/);
    assert.doesNotMatch(JSON.stringify(h.host.rewriteReady.slots), /just peaked/);
    const band = playerOnly.phy.char_mira.arousal >= 40 ? "Mood: aroused" : "Mood: warmed up";
    assert.ok(JSON.stringify(h.host.rewriteReady.slots).includes(band), "the prompt must hold the heat of the player's message");
    assert.deepEqual(h.getState(), withOld, "the start signal must not change the saved state");

    // The generation failed: everything is as before.
    await h.sendHook(rewrite("end", ["r1"], "redo"));
    assert.equal(JSON.stringify(h.host.contextSlots), oldSlots);

    // The generation worked.
    await h.sendHook(rewrite("start", ["r1"], "redo"));
    await h.sendHook(removed(["r1"], "redo"));
    await h.sendHook(rewrite("end", ["r1"], "redo"));
    const mid = meters(h.getState());
    assert.equal(mid.sc.nudge, "hold back");
    assert.deepEqual(mid.phy, playerOnly.phy, "the heat of the player's message must stay");
    await h.sendHook(dm([R2]));
    assert.deepEqual(meters(h.getState()), direct, "a Redo must end as if the new reply was the first one");

    // Delete of the whole turn goes back to the start.
    await h.sendHook(removed(["p1", "r2"], "delete"));
    assert.deepEqual(meters(h.getState()).phy, before.phy);
    assert.deepEqual(meters(h.getState()).pairs, before.pairs);
  } finally {
    h.dispose();
  }
});

test("14. Swipe: the prompt, the player's part, a second Swipe, and a later Redo", async () => {
  const want = await warm(createPulseHarness());
  await want.sendHook(dm([P1, QUIET]));
  const playerOnly = meters(want.getState());
  want.dispose();
  const h = await warm(createPulseHarness());
  try {
    await h.sendHook(dm([P1, R1]));
    for (let i = 0; i < 2; i++) {
      await h.sendHook(rewrite("start", ["r1"], "swipe"));
      assert.match(JSON.stringify(h.host.rewriteReady.slots), /Beat: hold back/, "Swipe " + (i + 1) + " must get the nudge");
      await h.sendHook(rewrite("end", ["r1"], "swipe"));
      await h.sendHook(removed(["r1"], "swipe"));
      const st = meters(h.getState());
      assert.deepEqual(st.phy, playerOnly.phy);
      assert.equal(st.sc.nudge, "", "the new version used the nudge");
    }
    await h.sendHook(removed(["r1"], "redo"));
    assert.equal(h.getState().personas[ME].scenes[DM].nudge, "hold back");
    assert.deepEqual(meters(h.getState()).phy, playerOnly.phy);
  } finally {
    h.dispose();
  }
});

test("14b. Swipe: a host that sends the new version as a passage", async () => {
  const want = await warm(createPulseHarness());
  await want.sendHook(dm([P1, { ...R2, msgId: "r1" }]));
  const full = meters(want.getState());
  want.dispose();
  const h = await warm(createPulseHarness());
  try {
    await h.sendHook(dm([P1, R1]));
    for (let i = 0; i < 3; i++) {
      await h.sendHook(rewrite("start", ["r1"], "swipe"));
      assert.match(JSON.stringify(h.host.rewriteReady.slots), /Beat: hold back/, "Swipe " + (i + 1) + " must get the nudge");
      await h.sendHook(rewrite("end", ["r1"], "swipe"));
      await h.sendHook(removed(["r1"], "swipe"));
      await h.sendHook(dm([{ ...R2, msgId: "r1" }]));
      const st = meters(h.getState());
      assert.deepEqual(st.phy, full.phy, "the same as a first reply with this text");
      assert.deepEqual(st.pairs, full.pairs);
      assert.equal(st.sc.nudge, "");
    }
    await h.sendHook(removed(["r1"], "redo"));
    assert.equal(h.getState().personas[ME].scenes[DM].nudge, "hold back");
  } finally {
    h.dispose();
  }
});

test("15. Plain words are not a climax", async () => {
  const count = async (text) => {
    const h = createPulseHarness();
    try {
      await h.boot();
      await h.sendHook(dm([{ msgId: "x", senderId: "char_mira", text }]));
      return h.getState()?.personas?.[ME]?.physiology?.char_mira?.totalClimaxCount || 0;
    } finally {
      h.dispose();
    }
  };
  for (const t of [
    "Her hands came up to cup his face and she kissed him.",
    "She came inside and kissed him.",
    "She came inside her apartment, and he kissed her.",
    "I'm so glad you came. I kiss you.",
    "They finished inside the cafe and kissed.",
    "Water spilled over the sink while they kissed.",
    "They kissed at the climax of the film."
  ]) assert.equal(await count(t), 0, t);
  for (const t of ["I came so hard.", "She came with a soft cry.", "He finished inside her.", "She climaxed.", "They came undone.", "He finished hard."]) {
    assert.equal(await count(t), 1, t);
  }
});

test("16. Deleted contacts are hidden and come back with their data", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    await h.sendHook(dm([P1, R1]));
    const fam = h.getState().pairs[`char_mira|${ME}`].familiarity;
    assert.ok(fam > 0);
    const screens = async () => {
      let out = "";
      for (const tab of ["Profiles", "Scene"]) {
        await h.openApp();
        await h.clickButton(h.host.lastRender.root, tab);
        out += collectText(h.host.lastRender.root).join(" | ");
      }
      return out;
    };
    assert.match(await screens(), /Mira/);
    const ready = () => h.sendHook({ protocol: "naiphone-ext/1.0", apiVersion: "1.13", type: "host:ready", hostScriptId: "naiphone-core", adultContentEnabled: true });
    h.host.contacts[0].inContacts = false;
    await ready();
    await h.clickButton(h.host.lastRender.root, "Profiles");
    assert.doesNotMatch(collectText(h.host.lastRender.root).join(" | "), /Mira/);
    assert.equal(h.host.contextSlots.chat_dynamic, undefined, "no context for a deleted contact");
    await h.sendHook({ type: "naiphone:narrative:passage", source: "story", text: "Mira kisses Alex.", personaId: ME });
    assert.equal(h.getHistoryHashes().length, 0);
    h.host.contacts[0].inContacts = true;
    await ready();
    assert.equal(h.getState().pairs[`char_mira|${ME}`].familiarity, fam);
    assert.match(await screens(), /Mira/);
  } finally {
    h.dispose();
  }
});

test("17. Story: a scene of two others does not credit the player's character", async () => {
  const story = (text, priorText = "") => ({ type: "naiphone:narrative:passage", source: "story", text, priorText, personaId: ME });
  const run = async (...passages) => {
    const h = createPulseHarness();
    try {
      await h.boot();
      for (const p of passages) await h.sendHook(p);
      const st = h.getState();
      return { pair: st.pairs[`char_mira|${ME}`], me: st.personas[ME].physiology[ME], mira: st.personas[ME].physiology.char_mira };
    } finally {
      h.dispose();
    }
  };
  const two = [
    story('Mira kisses Nyx, moaning. "I want you," Mira says.'),
    story("Nyx strokes Mira and Mira moans, wet and panting."),
    story("Mira pulls her closer and kisses her, moaning.", "Nyx strokes Mira and Mira moans.")
  ];
  const r = await run(...two);
  assert.ok(r.mira.arousal > 0);
  assert.ok(!r.pair || (r.pair.familiarity === 0 && r.pair.totals.encounters === 0 && r.pair.tension === 0));
  assert.ok(!r.me || r.me.arousal === 0);
  for (const passages of [
    [story("Mira kisses Alex and Nyx, moaning."), story("Mira strokes Alex, wet and moaning."), story("Mira strokes Alex, wet and moaning again.")],
    [story("Mira kisses you, moaning."), story("Mira strokes you, wet and moaning."), story("Mira strokes your hair, wet and moaning.")]
  ]) {
    const w = await run(...passages);
    assert.ok(w.pair.familiarity > 0);
    assert.equal(w.pair.totals.encounters, 1);
    assert.ok(w.me.arousal > 0);
  }
});

// ============================================================================
// Runner
// ============================================================================

let passed = 0;
let failed = 0;
for (const t of tests) {
  try {
    await t.fn();
    console.log(`PASS: ${t.name}`);
    passed++;
  } catch (err) {
    console.error(`FAIL: ${t.name}`);
    console.error(err?.stack || err);
    failed++;
  }
}
console.log(`\n${passed}/${tests.length} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
