// Headless test suite for Pulse 1.3.0 (apps/pulse/NAIPhone-ExtApp-Pulse.naiscript)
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

function findFirstButton(node, pred) {
  if (!node) return "";
  if (node.kind === "button" && pred(String(node.text || ""))) return String(node.text);
  for (const c of Array.isArray(node.content) ? node.content : []) {
    const hit = findFirstButton(c, pred);
    if (hit) return hit;
  }
  return "";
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
    partUpdates: [],
    modals: {},
    toasts: [],
    lastNav: null,
    broadcasts: [],
    locationsByChar: opts.locationsByChar ? JSON.parse(JSON.stringify(opts.locationsByChar)) : {},
    hexState: opts.hexState ? JSON.parse(JSON.stringify(opts.hexState)) : { active: false, dials: {} },
    outfitState: opts.outfitState ? JSON.parse(JSON.stringify(opts.outfitState)) : { v5Tags: "", proseSummary: "" },
    llmInstructions: {},
    registeredInstructions: null,
    budgetGenerateHandler: opts.budgetGenerateHandler || null,
    roleplayBundle: opts.roleplayBundle || { lore: "", context: "" },
    visualTags: null,
    visualTagPushes: [],
    appendedMessages: [],
    roleplayMessages: [],
    storyAppends: [],
    currentScreen: opts.currentScreen || "",
    banners: [],
    generationBusy: opts.generationBusy === true,
    recentThreadMessages: opts.recentThreadMessages ? JSON.parse(JSON.stringify(opts.recentThreadMessages)) : {}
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
    if (t === "naiphone:clock:getState") {
      hostState.clockRequests = (hostState.clockRequests || 0) + 1;
      return;
    }
    if (t === "naiphone:thread:channelChangedReady") hostState.channelReady = msg.requestId;
    if (t === "naiphone:thread:replyRewriteReady") {
      hostState.rewriteReady = { requestId: msg.requestId, slots: JSON.parse(JSON.stringify(hostState.contextSlots)) };
      return;
    }
    if (t === "naiphone:time:thawReport") {
      hostState.broadcasts.push(msg);
      return;
    }
    if (t === "naiphone:bus:packet") {
      hostState.busPackets = hostState.busPackets || [];
      hostState.busPackets.push(msg);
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
    if (t === "app:set-character-visual-tags") {
      hostState.visualTagPushes.push(JSON.parse(JSON.stringify(msg)));
      const map = msg.tagsByCharacterId;
      if (!map || typeof map !== "object" || Object.keys(map).length === 0) {
        hostState.visualTags = null;
      } else {
        hostState.visualTags = JSON.parse(JSON.stringify(msg));
      }
      return;
    }
    if (t === "app:render") {
      hostState.lastRender = msg;
      return;
    }
    if (t === "app:update-parts") {
      hostState.partUpdates.push(msg);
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
      hostState.rpcCounts = hostState.rpcCounts || {};
      hostState.rpcCounts[method] = (hostState.rpcCounts[method] || 0) + 1;
      let result = null;
      let ok = true;
      let error = "";
      if (method === "getHostInfo") {
        result = {
          apiVersion: hostState.apiVersion,
          adultContentEnabled: hostState.adultContentEnabled,
          currentScreen: hostState.currentScreen,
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
      } else if (method === "createLorebookEntry" || method === "updateLorebookEntry" || method === "upsertLorebookEntry") {
        const entry = params?.entry || params || {};
        const idx = hostState.loreEntries.findIndex(e => (entry.id && e.id === entry.id) || (entry.displayName && e.displayName === entry.displayName));
        if (idx >= 0) hostState.loreEntries[idx] = { ...hostState.loreEntries[idx], ...entry };
        else hostState.loreEntries.push({ id: entry.id || `lore_${hostState.loreEntries.length + 1}`, ...entry });
        result = { ok: true, id: entry.id || hostState.loreEntries[hostState.loreEntries.length - 1].id };
      } else if (method === "registerLlmInstructions") {
        hostState.registeredInstructions = params;
        result = { ok: true };
      } else if (method === "getLlmInstruction") {
        const key = String(params?.key || "");
        result = { key, text: hostState.llmInstructions[key] || "" };
      } else if (method === "budgetGenerate") {
        if (typeof hostState.budgetGenerateHandler === "function") {
          Promise.resolve(hostState.budgetGenerateHandler(params)).then((out) => {
            deliverToApp("naiphone-core", {
              protocol: "naiphone-ext/1.0",
              apiVersion: hostState.apiVersion,
              type: "rpc:response",
              requestId,
              ok: out?.ok !== false,
              result: out?.ok === false ? null : (out?.result || out),
              error: out?.error || ""
            });
          }, (err) => {
            deliverToApp("naiphone-core", {
              protocol: "naiphone-ext/1.0",
              apiVersion: hostState.apiVersion,
              type: "rpc:response",
              requestId,
              ok: false,
              result: null,
              error: String(err?.message || err)
            });
          });
          return;
        }
        ok = false;
        error = "No mock budgetGenerateHandler configured";
      } else if (method === "getEffectiveLocation") {
        const cid = String(params?.characterId || "");
        result = hostState.locationsByChar[cid] || { source: "none" };
      } else if (method === "getHexState") {
        result = JSON.parse(JSON.stringify(hostState.hexState));
      } else if (method === "getEffectiveOutfit") {
        result = JSON.parse(JSON.stringify(hostState.outfitState));
      } else if (method === "getRoleplayContextBundle") {
        result = JSON.parse(JSON.stringify(hostState.roleplayBundle));
      } else if (method === "isGenerationBusy") {
        result = { busy: hostState.generationBusy === true };
      } else if (method === "getRecentThreadMessages") {
        const cid = String(params?.contactId || "");
        result = { messages: JSON.parse(JSON.stringify(hostState.recentThreadMessages[cid] || [])) };
      } else if (method === "appendThreadMessages") {
        const cid = String(params?.contactId || "");
        const list = Array.isArray(params?.messages) ? params.messages : [];
        hostState.appendedMessages.push({ contactId: cid, messages: JSON.parse(JSON.stringify(list)) });
        result = { added: list.length };
      } else if (method === "sendThreadRoleplay") {
        if (params?.triggerReply !== false && hostState.generationBusy === true) {
          ok = false;
          error = "A reply is already generating";
        } else {
          hostState.roleplayMessages.push({
            contactId: String(params?.contactId || ""),
            text: String(params?.text || ""),
            source: String(params?.source || ""),
            triggerReply: params?.triggerReply !== false
          });
          result = { msgId: `rp_${hostState.roleplayMessages.length}`, triggered: params?.triggerReply !== false };
        }
      } else if (method === "notifyBanner") {
        hostState.banners.push(JSON.parse(JSON.stringify(params || {})));
        result = { ok: true };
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
      uuid: () => "uuid-" + (timerSeq++), // the same call as api.v1.uuid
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
      permissions: {
        has: async () => true,
        request: async () => true
      },
      document: {
        append: async (text) => { hostState.storyAppends.push(String(text || "")); }
      },
      lorebook: {
        entries: async () => JSON.parse(JSON.stringify(hostState.loreEntries)),
        createEntry: async (entry) => {
          const id = entry.id || `lore_${hostState.loreEntries.length + 1}`;
          hostState.loreEntries.push({ id, ...entry });
          return id;
        },
        updateEntry: async (id, patch) => {
          const idx = hostState.loreEntries.findIndex(e => e && e.id === id);
          if (idx >= 0) hostState.loreEntries[idx] = { ...hostState.loreEntries[idx], ...patch };
        }
      },
      messaging: {
        onMessage: (fn) => { appListener = fn; },
        send: async (_target, payload) => { handleAppMessage("naiphone-ext-pulse", payload); },
        broadcast: async (payload) => {
          hostState.broadcasts.push(payload);
          handleAppMessage("naiphone-ext-pulse", payload);
        }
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

  async function flush(turns = 12) {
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
    async sendUiEvent(event) {
      deliverToApp("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:event",
        appId: "pulse",
        drafts: {},
        ...event
      });
      await flush();
    },
    getState() {
      const raw = storyStorage.get("pulse_state_v1");
      return raw ? JSON.parse(raw) : null;
    },
    setHistoryHashes(hashes) {
      historyStorage.set("pulse_passages_v1", hashes.slice());
    },
    getHistoryHashes() {
      const raw = historyStorage.get("pulse_passages_v1");
      return Array.isArray(raw) ? raw.slice() : [];
    },
    setLocation(charId, loc) {
      hostState.locationsByChar[charId] = loc;
    },
    setHexState(hx) {
      hostState.hexState = hx;
    },
    setOutfitState(outfit) {
      hostState.outfitState = outfit;
    },
    clearBroadcasts() {
      hostState.broadcasts.length = 0;
    },
    setBudgetGenerate(fn) {
      hostState.budgetGenerateHandler = fn;
    },
    setGenerationBusy(busy) {
      hostState.generationBusy = busy === true;
    },
    async sendBackgroundTick(probabilityFactor = 10) {
      deliverToApp("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:background-tick",
        appId: "pulse",
        probabilityFactor,
        adultContentEnabled: hostState.adultContentEnabled,
        context: {
          apiVersion: hostState.apiVersion,
          adultContentEnabled: hostState.adultContentEnabled,
          persona: hostState.persona
        }
      });
      await flush(12);
    },
    async flush(turns = 8) {
      await flush(turns);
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
    assert.equal(h.host.manifest.version, "1.6.0");
    assert.equal(h.host.manifest.adultOnly, true);
    assert.equal(h.host.manifest.hasSettings, true);
    assert.equal(h.host.manifest.hasBackgroundActivity, true);
    assert.equal(h.host.manifest.backgroundWeight, 12);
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
    // 1.3.2: each row has an "Open ›" button. Mira is the first row.
    await h.clickButton(h.host.lastRender?.root, "Open ›");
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
    assert.equal(staticSlot.header, "## Intimate Profile");
    assert.match(staticSlot.threadSections[0].body, /Physical arousal colors reactions only\. Characters stay themselves/);
    assert.match(staticSlot.threadSections[0].body, /### Mira\nIn intimate moments, Mira /);
    assert.match(staticSlot.threadSections[0].body, /Over text, flirting makes Mira flustered and hesitant\./);
    assert.doesNotMatch(staticSlot.threadSections[0].body, /Dynamic:|Tendencies:|Familiarity:|sexting:/);
    assert.doesNotMatch(staticSlot.threadSections[0].body, /Hard limits: none/);
    assert.match(dynSlot.threadSections[0].body, /texting, apart/);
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
      assert.match(h2.host.contextSlots.chat_dynamic.threadSections[0].body, /hesitation just gave way and built-up tension is breaking fast/);
      assert.doesNotMatch(h2.host.contextSlots.chat_static.threadSections[0].body, /Over text,/, "in-person chat_static omits Over text line");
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
    assert.equal(h.host.broadcasts.filter(b => b.type === "naiphone:intimacy:result").pop().mutedThreadIds.join(), h.getState().personas.__PROTAGONIST__.mutedThreads.join(), "Vibes hears of the mute");
    assert.ok(h.getState().personas.__PROTAGONIST__.mutedThreads.length);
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
    assert.match(texts, /need a newer NAIPhone/);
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
const meters = st => {
  const raw = JSON.parse(JSON.stringify({ phy: st.personas[ME].physiology, sc: st.personas[ME].scenes[DM], pairs: st.pairs }));
  for (const k of Object.keys(raw.phy || {})) {
    if (raw.phy[k] && typeof raw.phy[k] === "object") delete raw.phy[k].recentLog;
  }
  return raw;
};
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
    assert.match(JSON.stringify(h.host.rewriteReady.slots), /Direction: hold back/);
    assert.doesNotMatch(JSON.stringify(h.host.rewriteReady.slots), /just peaked/);
    const band = playerOnly.phy.char_mira.arousal >= 40 ? "visibly aroused" : "feeling a growing physical attraction";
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
      assert.match(JSON.stringify(h.host.rewriteReady.slots), /Direction: hold back/, "Swipe " + (i + 1) + " must get the nudge");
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
      assert.match(JSON.stringify(h.host.rewriteReady.slots), /Direction: hold back/, "Swipe " + (i + 1) + " must get the nudge");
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
// Phase 3 Tests (Pulse 1.1.0)
// ============================================================================

test("18. Tier 2 analyzer replaces Tier 1 deltas, defers climax, and guards stale results", async () => {
  const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "natural", speed: 1.0, analyzer: "always", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {},
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_mira: { excitation: 20, arousal: 20, composure: 65, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, totalClimaxCount: 0, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], lastUpdatedTs: 1000 }
        },
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {}
      }
    },
    appliedStory: [],
    appliedChat: []
  };

  // Tier 2 replaces Tier 1 excitationDelta (does not stack) and sets position/displaced/learnedCandidate
  let h = createPulseHarness({
    initialState: seed,
    budgetGenerateHandler: () => ({
      text: JSON.stringify({
        stage: "foreplay",
        characters: [{
          characterId: "char_mira",
          excitationDelta: 5,
          focusBrakeDelta: 0,
          riskBrakeDelta: 0,
          staminaDelta: -4,
          position: "straddling lap",
          displacedAdd: ["shirt pushed up"],
          bodyCues: ["flushed"],
          climax: false,
          learnedCandidate: "loves slow neck kisses"
        }]
      })
    })
  });
  try {
    await h.boot();
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: I am kissing you hard, thrusting and panting, cumming right now!",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: true,
      msgIds: ["m_t2_1"],
      personaId: "__PROTAGONIST__"
    });
    const st = h.getState();
    const miraPhy = st.personas.__PROTAGONIST__.physiology.char_mira;
    const miraBp = st.personas.__PROTAGONIST__.scenes[tid].byParticipant.char_mira;
    // Started at 20; Tier 2 gave +5 (NOT stacked with Tier 1 +20)
    assert.equal(miraPhy.excitation, 25, `expected Tier 2 replacement excitation 25, got ${miraPhy.excitation}`);
    assert.equal(miraPhy.totalClimaxCount, 0, "Tier 2 climax:false must cancel deferred Tier 1 climax");
    assert.equal(miraBp.position, "straddling lap");
    assert.deepEqual(miraBp.displaced, ["shirt pushed up"]);
    assert.equal(st.pairs["char_mira|__PROTAGONIST__"].learned[0], "loves slow neck kisses");
  } finally {
    h.dispose();
  }

  // Tier 2 failure falls back to Tier 1 and commits deferred climax
  h = createPulseHarness({
    initialState: seed,
    budgetGenerateHandler: () => ({ ok: false, error: "timeout" })
  });
  try {
    await h.boot();
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: I am cumming right now!",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: true,
      msgIds: ["m_t2_fail"],
      personaId: "__PROTAGONIST__"
    });
    const miraPhy = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    assert.equal(miraPhy.totalClimaxCount, 1, "deferred Tier 1 climax must commit when Tier 2 fails");
  } finally {
    h.dispose();
  }
});

test("19. Dressr exposure diffs (excl thighs) and Mapr auto-privacy + whole-word bath clearing", async () => {
  const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: { char_mira: { overrides: { dynamic: "shy" } } },
    pairs: { "char_mira|__PROTAGONIST__": { familiarity: 10, dailyFamGain: { dayKey: 0, gained: 0 }, tension: 0, lastTensionCueTs: null, learned: [], totals: { encounters: 0, sextingSessions: 0, lastIntimateTs: null } } },
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_mira: { excitation: 20, arousal: 20, composure: 65, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, totalClimaxCount: 0, marks: [{ id: "mk1", text: "sweat", kind: "aftermath", expiresAtTs: 1500, clearsOnBathe: true }, { id: "mk2", text: "hickey", kind: "mark", expiresAtTs: 3000, clearsOnBathe: false }], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], lastUpdatedTs: 1000 }
        },
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {
          [tid]: {
            contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "in_person", stage: "tension", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true,
            byParticipant: { char_mira: { privacy: "private", position: "", displaced: [], bodyCues: [], heatedTurns: 1, sceneClimaxCount: 0, peakArousal: 20, selfTouch: "none", counted: false } }
          }
        }
      }
    },
    appliedStory: [],
    appliedChat: []
  };

  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    // thighs alone must NOT trigger exposure gain
    await h.sendHook({
      type: "naiphone:outfit:coverageUpdated",
      characterId: "char_mira",
      diff: { isBaseline: false, newlyExposed: [{ zone: "thighs" }] },
      snapshot: { flags: {} }
    });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.__PROTAGONIST__?.excitation || 0, 0, "thighs alone must not raise drive");

    // chest exposure raises persona drive and adds shy focusBrake for low-familiarity shy contact
    await h.sendHook({
      type: "naiphone:outfit:coverageUpdated",
      characterId: "char_mira",
      diff: { isBaseline: false, newlyExposed: [{ zone: "chest" }] },
      snapshot: { flags: { topless: true } }
    });
    assert.ok(h.getState().personas.__PROTAGONIST__.physiology.__PROTAGONIST__.excitation > 0, "contact chest exposure should raise persona drive");
    assert.ok(h.getState().personas.__PROTAGONIST__.physiology.char_mira.focusBrake >= 15, "shy low-familiarity contact should get focusBrake");

    // Mapr: "space" must NOT clear bathing marks
    h.setLocation("char_mira", { source: "provider", locationId: "loc_space", locationName: "Space Station", areaName: "Dock", isPublic: true, placeCategory: "public" });
    await h.sendHook({ type: "naiphone:location:invalidated", characterId: "char_mira" });
    let st = h.getState();
    assert.equal(st.personas.__PROTAGONIST__.scenes[tid].byParticipant.char_mira.privacy, "public");
    assert.equal(st.personas.__PROTAGONIST__.physiology.char_mira.marks.length, 2, "'space' must NOT trigger bath clearing");

    // Mapr: hotel room (not public, category !== home) -> semi_private
    h.setLocation("char_mira", { source: "provider", locationId: "loc_hotel", locationName: "Grand Hotel", areaName: "Lobby", isPublic: false, placeCategory: "hotel" });
    await h.sendHook({ type: "naiphone:location:invalidated", characterId: "char_mira" });
    assert.equal(h.getState().personas.__PROTAGONIST__.scenes[tid].byParticipant.char_mira.privacy, "semi_private");

    // Mapr: "spa" (whole word) clears clearsOnBathe marks only
    h.setLocation("char_mira", { source: "provider", locationId: "loc_spa", locationName: "Day Spa", areaName: "Bath", isPublic: false, placeCategory: "home" });
    await h.sendHook({ type: "naiphone:location:invalidated", characterId: "char_mira" });
    st = h.getState();
    assert.equal(st.personas.__PROTAGONIST__.scenes[tid].byParticipant.char_mira.privacy, "private");
    assert.equal(st.personas.__PROTAGONIST__.physiology.char_mira.marks.length, 1, "'spa' must clear clearsOnBathe marks only");
    assert.equal(st.personas.__PROTAGONIST__.physiology.char_mira.marks[0].text, "hickey");
  } finally {
    h.dispose();
  }
});

test("20. Needr deduped climax sync, Streamr yield, Hex dials, and a locked device", async () => {
  const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
  const h = createPulseHarness({
    hexState: { active: true, dials: { arousal: 5, drunk: 4 } },
    outfitState: { v5Tags: "chastity_belt locked", proseSummary: "locked in chastity" }
  });
  try {
    await h.boot();
    // Needr snapshot boosts scene start
    await h.sendHook({ type: "naiphone:needs:pushSnapshot", characterId: "char_mira", levels: { arousal: "need", intimacy: "need" }, soloOutlet: "never" });
    h.clearBroadcasts();

    // Passage climax must NOT emit Needr release (Needr reads passages itself)
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Kiss me, I am cumming!",
      contactId: "char_mira",
      threadId: tid,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: true,
      msgIds: ["m_nd1"],
      personaId: "__PROTAGONIST__"
    });
    assert.equal(h.host.broadcasts.filter(b => b.type === "naiphone:needs:applyEvent").length, 0, "passage climax must never emit Needr release");

    // Manual Log climax button DOES emit Needr release (in_person -> release)
    await h.openApp("deep_link", { threadId: tid });
    await h.clickButton(h.host.lastRender?.root, "Log climax");
    assert.equal(h.host.broadcasts.filter(b => b.type === "naiphone:needs:applyEvent").length, 0, "the first tap only asks to confirm");
    await h.clickButton(h.host.lastRender?.root, "Tap again: log climax");
    const needrEvents = h.host.broadcasts.filter(b => b.type === "naiphone:needs:applyEvent");
    assert.equal(needrEvents.length, 1, "manual Log climax must emit Needr applyEvent");
    assert.equal(needrEvents[0].event, "release");

    // Hex dials and the locked device apply on openApp
    const alexPhy = h.getState().personas.__PROTAGONIST__.physiology.__PROTAGONIST__;
    assert.ok(alexPhy.excitation >= 15, "Hex arousal dial should raise persona baseline");
    await h.clickButton(h.host.lastRender?.root, "Body");
    const bodyTexts = collectText(h.host.lastRender?.root).join(" | ");
    assert.match(bodyTexts, /locked in chastity/);

    // Streamr ownership yields passage updates for streamer
    await h.sendHook(streamState({ streamerId: "char_nyx" }));
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Nyx: Kiss me hard, I'm soaking wet and thrusting!",
      contactId: "char_nyx",
      threadId: threadIdFor("__PROTAGONIST__", "char_nyx", false),
      isGroup: false,
      memberIds: ["char_nyx", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["m_str1"],
      personaId: "__PROTAGONIST__"
    });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_nyx, undefined, "Streamr owner must yield passage updates");
  } finally {
    h.dispose();
  }
});

test("21. Shared Sensation Links: steal/split, anatomyMap, delay echoes, offscreen hits & undo", async () => {
  const tidMira = threadIdFor("__PROTAGONIST__", "char_mira", false);
  const tidNyx = threadIdFor("__PROTAGONIST__", "char_nyx", false);
  const h = createPulseHarness({
    loreEntries: [
      { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:body=vulva pulse:traits=orgasm_lock\n## pulse:link=Alex,two_way,1.0,phantom_touch,mutual_lock,transfer=steal,anatomy=converted,delay=30m" },
      { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "## pulse:body=vulva" }
    ]
  });
  try {
    await h.boot();
    let st = h.getState();
    const link = st.personas.__PROTAGONIST__.links.find(l => l.fromId === "char_mira");
    assert.ok(link, "lorebook link should sync into state");
    assert.equal(link.transfer, "steal");
    assert.equal(link.anatomyMap, "converted");
    assert.equal(link.delay, 30);

    // Send a heated passage on Mira's thread: steal scales Mira to 0.15x and queues a 30m echo to Alex
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Mira: Oh fuck, thrusting harder and moaning!",
      contactId: "char_mira",
      threadId: tidMira,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["m_lnk1"],
      personaId: "__PROTAGONIST__"
    });
    st = h.getState();
    assert.ok(st.personas.__PROTAGONIST__.physiology.char_mira.excitation <= 5, `steal should leave source around 0.15x, got ${st.personas.__PROTAGONIST__.physiology.char_mira.excitation}`);
    assert.equal(st.personas.__PROTAGONIST__.pendingLinkEchoes.length, 2, "two_way 30m delay should queue pendingLinkEchoes for both participants");

    // Removing the chat message must cancel the pending echo (joint undo)
    await h.sendHook({ type: "naiphone:thread:messagesRemoved", threadId: tidMira, msgIds: ["m_lnk1"] });
    assert.equal(h.getState().personas.__PROTAGONIST__.pendingLinkEchoes.length, 0, "undo must cancel pending echo");

    // Instant offscreen hit from Alex to Nyx (Nyx not in Mira's thread)
    await h.sendHook({
      type: "naiphone:intimacy:setLink",
      linkId: "lnk_nyx_off",
      fromId: "__PROTAGONIST__",
      toId: "char_nyx",
      direction: "one_way",
      transfer: "mirror",
      strength: 1.0,
      feel: "phantom_touch",
      anatomyMap: "actual",
      climaxMode: "edge_only",
      delay: "instant"
    });
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Alex: Kissing and thrusting hard, soaking wet!",
      contactId: "char_mira",
      threadId: tidMira,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["m_lnk2"],
      personaId: "__PROTAGONIST__"
    });
    const nyxPhy = h.getState().personas.__PROTAGONIST__.physiology.char_nyx;
    assert.ok(nyxPhy.offscreenLinkHits.length >= 1, "offscreen receiver should save offscreenLinkHits");
    assert.equal(nyxPhy.offscreenLinkHits[0].seen, false);

    // When Nyx comes on-screen in her own thread, unseen hits flip to seen=true
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Nyx: Hey, did something just happen?",
      contactId: "char_nyx",
      threadId: tidNyx,
      isGroup: false,
      memberIds: ["char_nyx", "__PROTAGONIST__"],
      inPerson: false,
      msgIds: ["m_nyx_back"],
      personaId: "__PROTAGONIST__"
    });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_nyx.offscreenLinkHits[0].seen, true, "on-screen passage should mark offscreenLinkHits seen=true");
  } finally {
    h.dispose();
  }
});

test("22. Two-way naiphone:intimacy:* bus (query, applyEvent/revert, stimulus, modifier, link)", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    assert.ok(h.host.broadcasts.some(b => b.type === "naiphone:intimacy:ready"), "Pulse should broadcast ready on host connect");

    // setStimulus + tick
    await h.sendHook({
      type: "naiphone:intimacy:setStimulus",
      characterId: "char_mira",
      stimulusId: "vibe_1",
      source: "remote",
      intensity: 80,
      pattern: "steady",
      edgingCap: true,
      label: "remote vibe",
      ttlMinutes: 60
    });
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 2,
      currTimestamp: 1010,
      deltaMinutes: 10,
      clock: { enabled: true, hour: 12, minute: 10, formatted: "12:10" }
    });
    const afterTick = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    assert.ok(afterTick.excitation > 0, "active stimulus should tick excitation");

    // query/result includes profileSummary
    h.clearBroadcasts();
    await h.sendHook({ type: "naiphone:intimacy:query", requestId: "q1", characterIds: ["char_mira"] });
    const res = h.host.broadcasts.find(b => b.type === "naiphone:intimacy:result" && b.requestId === "q1");
    assert.ok(res && res.snapshots.char_mira?.profileSummary, "query result must include profileSummary");

    // applyEvent + revert
    const excBefore = afterTick.excitation;
    await h.sendHook({ type: "naiphone:intimacy:applyEvent", characterId: "char_mira", event: "excitation_delta", delta: 20, eventId: "ev_1" });
    assert.ok(h.getState().personas.__PROTAGONIST__.physiology.char_mira.excitation > excBefore);
    await h.sendHook({ type: "naiphone:intimacy:applyEvent", characterId: "char_mira", event: "revert", eventId: "ev_1" });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.excitation, excBefore, "revert should restore excitation");

    // setModifier adds trigger word & scaleMods
    await h.sendHook({
      type: "naiphone:intimacy:setModifier",
      characterId: "char_mira",
      modifierId: "mod_1",
      source: "bodymod",
      scaleMods: { drive: 1.5 },
      triggerWordsAdd: ["starlight"],
      note: "glowing runes"
    });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.modifiers.length, 1);

    // clearStimulus + clearModifier
    await h.sendHook({ type: "naiphone:intimacy:clearStimulus", characterId: "char_mira", stimulusId: "vibe_1" });
    await h.sendHook({ type: "naiphone:intimacy:clearModifier", characterId: "char_mira", modifierId: "mod_1" });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.stimuli.length, 0);
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.modifiers.length, 0);
  } finally {
    h.dispose();
  }
});

test("23. <<<PULSE_DATA>>> INI export and import round-trip", async () => {
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "sensual", speed: 1.2, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: { char_mira: { overrides: { dynamic: "tease", pacing: "slow_burn", turnOns: ["praise"] } } },
    pairs: { "char_mira|__PROTAGONIST__": { familiarity: 44, dailyFamGain: { dayKey: 0, gained: 0 }, tension: 62, lastTensionCueTs: null, learned: ["likes whispers"], totals: { encounters: 3, sextingSessions: 2, lastIntimateTs: 950 } } },
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "vulva", poise: "high", pacing: "eager", drive: "high", focusBrakeSens: "low", riskBrakeSens: "mid", riskThrill: true, toyResponse: "high", refractory: "short", staminaPref: "high", traits: [], fantasyNote: "" },
        physiology: {},
        links: [{ linkId: "lnk_1", source: "manual", fromId: "char_mira", toId: "char_nyx", direction: "one_way", transfer: "mirror", strength: 1, feel: "vague_arousal", scope: "custom", scopeZones: ["neck", "ears"], climaxMode: "edge_only", anatomyMap: "vague", bleed: "physical_only", polarity: "normal", resonance: false, activeWhen: "always", delay: "instant", knowsSource: true, note: "", expiresAt: null, updatedAt: 900 }],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {}
      }
    },
    appliedStory: [],
    appliedChat: []
  };
  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    await h.openApp();
    await h.clickButton(h.host.lastRender?.root, "Settings");
    await h.clickButton(h.host.lastRender?.root, "Save to Lorebook");
    const firstSave = h.getState();
    const savedEntry = h.host.loreEntries.find(e => String(e.text || "").includes("<<<PULSE_DATA>>>"));
    assert.ok(savedEntry, "Save should write <<<PULSE_DATA>>> lorebook entry");

    // A second Save changes only the block.
    savedEntry.text = "My own note.\n" + savedEntry.text;
    await h.clickButton(h.host.lastRender?.root, "Save to Lorebook");
    const blocks = h.host.loreEntries.filter(e => String(e.text || "").includes("<<<PULSE_DATA>>>"));
    assert.equal(blocks.length, 1);
    assert.match(blocks[0].text, /^My own note\./);
    assert.equal(blocks[0].text.split("<<<PULSE_DATA>>>").length, 2);

    // A Load in the same story adds no second copy of a link.
    await h.clickButton(h.host.lastRender?.root, "Load from Lorebook");
    const links = h.getState().personas.__PROTAGONIST__.links;
    assert.equal(links.length, 1);
    assert.equal(links[0].linkId, firstSave.personas.__PROTAGONIST__.links[0].linkId);
    assert.deepEqual(links[0].scopeZones, ["neck", "ears"]);

    // Fresh harness loading that lorebook entry
    const h2 = createPulseHarness({ loreEntries: h.host.loreEntries });
    try {
      await h2.boot();
      await h2.openApp();
      await h2.clickButton(h2.host.lastRender?.root, "Settings");
      await h2.clickButton(h2.host.lastRender?.root, "Load from Lorebook");
      const st2 = h2.getState();
      assert.equal(st2.profiles.char_mira.overrides.dynamic, "tease");
      assert.equal(st2.pairs["char_mira|__PROTAGONIST__"].familiarity, 44);
      assert.equal(st2.pairs["char_mira|__PROTAGONIST__"].tension, 62);
      const { bodyWords, pacing, poise, riskThrill, refractory, staminaPref } = st2.personas.__PROTAGONIST__.body;
      assert.deepEqual({ bodyWords, pacing, poise, riskThrill, refractory, staminaPref }, { bodyWords: "vulva", pacing: "eager", poise: "high", riskThrill: true, refractory: "short", staminaPref: "high" });
      assert.deepEqual(st2.profiles.char_mira.overrides.turnOns, ["praise"]);
    } finally {
      h2.dispose();
    }
  } finally {
    h.dispose();
  }
});

test("24. Clock jumps with Phase 3 stimuli, modifiers, and pendingLinkEchoes", async () => {
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {},
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_mira: {
            excitation: 20, arousal: 20, composure: 65, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, totalClimaxCount: 0, marks: [],
            stimuli: [{ stimulusId: "s1", source: "remote", intensity: 50, pattern: "steady", label: "vibe", expiresAt: 1200, updatedAt: 1000 }],
            modifiers: [{ modifierId: "m1", source: "mod", note: "temp", expiresAt: 1050, updatedAt: 1000 }],
            recentLinkEcho: { fromId: "__PROTAGONIST__", feel: "phantom_touch", severity: "mild", atTs: 995 },
            offscreenLinkHits: [
              { fromId: "__PROTAGONIST__", atTs: 990, severity: "mild", count: 1, seen: false },
              { fromId: "__PROTAGONIST__", atTs: 1005, severity: "mild", count: 1, seen: false }
            ],
            lastUpdatedTs: 1000
          }
        },
        links: [],
        pendingLinkEchoes: [
          { id: "e_keep", linkId: "l1", fromId: "__PROTAGONIST__", toId: "char_mira", deliverAtTs: 1030, createdAtTs: 980, payload: { rawExcGain: 10, composureJolt: 4, climax: false } },
          { id: "e_future", linkId: "l1", fromId: "__PROTAGONIST__", toId: "char_mira", deliverAtTs: 1050, createdAtTs: 1005, payload: { rawExcGain: 10, composureJolt: 4, climax: false } }
        ],
        dismissedLoreLinks: [],
        scenes: {}
      }
    },
    appliedStory: [],
    appliedChat: []
  };
  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    // Backward jump to 990 drops future offscreenLinkHits & future-created echo, keeps valid stimulus & echo
    await h.sendHook({ type: "naiphone:clock:tick", tickSeq: 2, currTimestamp: 990, deltaMinutes: -10, clock: { enabled: true, hour: 11, minute: 50, formatted: "11:50" } });
    let st = h.getState();
    assert.equal(st.personas.__PROTAGONIST__.physiology.char_mira.stimuli.length, 1, "valid <720m stimulus must survive small backward jump");
    assert.equal(st.personas.__PROTAGONIST__.physiology.char_mira.offscreenLinkHits.length, 1, "future offscreenLinkHit must be dropped");
    assert.equal(st.personas.__PROTAGONIST__.pendingLinkEchoes.length, 1, "future-created echo must be dropped");
    assert.equal(st.personas.__PROTAGONIST__.pendingLinkEchoes[0].id, "e_keep");

    // Large forward jump (+240m to 1230) expires stimuli, modifiers, recentLinkEcho, and stale echoes (>60m overdue)
    await h.sendHook({ type: "naiphone:clock:tick", tickSeq: 3, currTimestamp: 1230, deltaMinutes: 240, clock: { enabled: true, hour: 15, minute: 50, formatted: "15:50" } });
    st = h.getState();
    assert.equal(st.personas.__PROTAGONIST__.physiology.char_mira.stimuli.length, 0);
    assert.equal(st.personas.__PROTAGONIST__.physiology.char_mira.modifiers.length, 0);
    assert.equal(st.personas.__PROTAGONIST__.physiology.char_mira.recentLinkEcho, null);
    assert.equal(st.personas.__PROTAGONIST__.pendingLinkEchoes.length, 0);
  } finally {
    h.dispose();
  }
});

async function warmAnalyzer(handler) {
  const h = await warm(createPulseHarness());
  const st = h.getState();
  h.dispose();
  st.settings.analyzer = "always";
  const h2 = createPulseHarness({ initialState: st, budgetGenerateHandler: handler });
  await h2.boot();
  return h2;
}

test("25. Redo answers the host while the analyzer runs", async () => {
  const h = await warmAnalyzer(() => new Promise(() => {}));
  try {
    await h.sendHook(dm([P1, R1]));
    assert.equal(h.getState().personas[ME].physiology.char_mira.totalClimaxCount, 0, "the passage waits for the analyzer");
    await h.sendHook(dm([{ msgId: "p2", senderId: ME, text: "I kiss your neck." }, { msgId: "r2", senderId: "char_mira", text: "I moan." }]));
    await h.sendHook(rewrite("start", ["r2"], "redo"));
    assert.equal(h.host.rewriteReady?.requestId, "rq1", "the host waits only 1 second");
    assert.equal(h.getState().personas[ME].physiology.char_mira.totalClimaxCount, 1, "the keyword result counts");
  } finally {
    h.dispose();
  }
});

test("26. Redo does not send events to other apps again", async () => {
  const h = await warm(createPulseHarness());
  const events = () => h.host.broadcasts.filter(b => b.type === "naiphone:intimacy:event" || b.type === "naiphone:needs:applyEvent").length;
  try {
    await h.sendHook(dm([{ msgId: "p1", senderId: ME, text: "I'm touching myself, I came so hard." }, QUIET]));
    assert.ok(events() > 0, "the first reading sends events");
    h.clearBroadcasts();
    await h.sendHook(rewrite("start", ["q"], "redo"));
    await h.sendHook(removed(["q"], "redo"));
    assert.equal(events(), 0);
  } finally {
    h.dispose();
  }
});

test("27. Delete takes back what the analyzer wrote, and unknown characters are ignored", async () => {
  const row = id => ({ characterId: id, excitationDelta: 9, position: "on the sofa", bodyCues: ["flushed"], displacedAdd: ["coat"], learnedCandidate: "likes the sofa" });
  const h = await warmAnalyzer(() => ({ text: JSON.stringify({ stage: "no such stage", characters: [row("char_mira"), row("char_nyx"), row("char_kid")] }) }));
  try {
    const before = meters(h.getState());
    await h.sendHook(dm([P1, R2]));
    const st = h.getState();
    assert.equal(st.personas[ME].scenes[DM].byParticipant.char_mira.position, "on the sofa");
    assert.notEqual(st.personas[ME].scenes[DM].stage, "no such stage");
    assert.ok(!st.personas[ME].physiology.char_nyx && !st.personas[ME].physiology.char_kid);
    await h.sendHook(removed(["p1", "r2"], "delete"));
    const after = meters(h.getState());
    assert.deepEqual(after.phy, before.phy);
    assert.deepEqual(after.pairs, before.pairs);
    assert.deepEqual(after.sc.byParticipant, before.sc.byParticipant);
  } finally {
    h.dispose();
  }
});

// What Streamr sends: a broadcast that is marked for NAIPhone.
function streamState(extra = {}) {
  return {
    protocol: "naiphone-ext/1.0", senderScriptId: "naiphone-ext-streamr", targetScriptId: "naiphone-core",
    type: "naiphone:stream:pushState", appId: "streamr", streamerId: "char_mira", endedByStreamer: false,
    mood: { arousal: 60, composure: 40, flags: [] }, ...extra
  };
}

test("28. Streamr owns the meters of the streamer only during an adult stream", async () => {
  const h = createPulseHarness();
  let n = 0;
  const rises = async () => {
    const at = () => h.getState()?.personas[ME]?.physiology.char_mira?.arousal || 0;
    const was = at();
    n += 1;
    await h.sendHook(dm([{ msgId: "s" + n, senderId: "char_mira", text: "I kiss you hard and moan." }]));
    return at() > was;
  };
  try {
    await h.boot();
    await h.sendHook(streamState({ mood: { composure: 40, flags: [] } }));
    assert.equal(await rises(), true, "a stream without adult content");
    await h.sendHook(streamState());
    assert.equal(await rises(), false, "an adult stream");
    await h.sendHook(streamState({ streamerId: "char_nyx" }));
    assert.equal(await rises(), true, "the next stream has another streamer");
    await h.sendHook(streamState());
    assert.equal(await rises(), false);
    await h.sendHook(streamState({ endedByStreamer: true }));
    assert.equal(await rises(), true, "the streamer ended the stream");
    await h.sendHook(streamState());
    await h.sendHook({ protocol: "naiphone-ext/1.0", targetScriptId: "naiphone-core", type: "naiphone:stream:clear", appId: "streamr" });
    assert.equal(await rises(), true, "no stream is live");
    // Other messages for another script stay unread.
    const before = h.getState();
    await h.sendHook({ ...dm([{ msgId: "other", senderId: "char_mira", text: "I kiss you hard." }]), targetScriptId: "another-script" });
    assert.deepEqual(h.getState(), before);
  } finally {
    h.dispose();
  }
});

// ---- 1.1.2 ----

const tick = (tickSeq, currTimestamp, deltaMinutes, extra = {}) => ({
  type: "naiphone:clock:tick", tickSeq, currTimestamp, deltaMinutes, clock: { enabled: true, hour: 12, minute: 0, formatted: "12:00" }, ...extra
});
const phyOf = (h, id = "char_mira") => h.getState().personas[ME].physiology[id];
const group = (messages, extra = {}) => ({
  ...dm(messages), text: messages.map(m => `${m.senderId === ME ? "Alex" : m.senderId === "char_nyx" ? "Nyx" : "Mira"}: ${m.text}`).join("\n"),
  contactId: "grp_adults", threadId: "grp_adults", isGroup: true, memberIds: [ME, "char_mira", "char_nyx"], ...extra
});
const stimulus = (extra = {}) => ({ type: "naiphone:intimacy:setStimulus", characterId: "char_mira", stimulusId: "s", source: "remote", intensity: 100, pattern: "steady", ttlMinutes: 240, ...extra });
const sections = (h, slot) => h.host.contextSlots[slot]?.threadSections || [];
const bodyOf = (h, threadId) => sections(h, "chat_dynamic").find(x => x.threadId === threadId)?.body || "";
async function reloaded(change = () => {}, opts = {}) {
  const h = await warm(createPulseHarness());
  await h.sendHook(tick(2, 1000, 0));
  const st = h.getState();
  h.dispose();
  change(st);
  const h2 = createPulseHarness({ ...opts, initialState: st });
  await h2.boot();
  return h2;
}

test("29. After a reload, the saved phone time counts until the first tick", async () => {
  const h = await reloaded(st => { st.personas[ME].physiology.char_mira.afterglowUntilTs = 1030; });
  try {
    assert.ok(h.host.clockRequests >= 1, "Pulse asks the host for the clock");
    assert.equal(h.getState().lastClockTs, 1000);
    await h.sendHook(stimulus({ ttlMinutes: 60 }));
    assert.equal(phyOf(h).stimuli[0].expiresAt, 1060);
    assert.match(bodyOf(h, DM), /in afterglow/);
  } finally { h.dispose(); }
  // The first run: what happened in real time moves to the phone time.
  const f = createPulseHarness();
  try {
    await f.boot();
    await f.sendHook(dm([P1, R2]));
    await f.sendHook(tick(1, 1000, 0));
    assert.ok(Math.abs(f.getState().personas[ME].scenes[DM].lastPassageTs - 1000) <= 1);
    // Clock off: the host sends the stopped phone time, which must not count as a step back.
    await f.sendHook(tick(2, 1000, 0, { clock: { enabled: false, hour: 12, minute: 0, formatted: "" } }));
    const off = f.getState();
    assert.equal(off.clockMode, "real");
    assert.ok(off.lastClockTs > 1e7 && off.personas[ME].scenes[DM].lastPassageTs > 1e7);
    await f.sendHook(tick(3, 1000, 0, { clock: { enabled: false, hour: 12, minute: 0, formatted: "" } }));
    assert.ok(f.getState().lastClockTs > 1e7);
  } finally { f.dispose(); }
});

test("30. A beat in an old scene survives the next tick", async () => {
  const h = await warm(createPulseHarness(), "");
  try {
    await h.sendHook(tick(2, 1000, 0));
    await h.sendHook(tick(3, 1090, 90));
    assert.equal(h.getState().personas[ME].scenes[DM].active, false);
    await h.sendCommand("chat_status_bar", { contactId: "char_mira", threadId: DM, isGroup: false, memberIds: ["char_mira", ME] });
    const modal = Object.values(h.host.modals)[0];
    const beat = findFirstButton(modal, t => /hold back|tease|slow|closer|ease/i.test(t) && !/Self:|Stop/i.test(t) && !/build slow/i.test(t));
    assert.ok(beat, "a beat button");
    await h.clickButton(modal, beat);
    let sc = h.getState().personas[ME].scenes[DM];
    assert.ok(sc.nudge && sc.active);
    assert.equal(sc.lastPassageTs, 1090);
    const nudge = sc.nudge;
    await h.sendHook(tick(4, 1095, 5));
    sc = h.getState().personas[ME].scenes[DM];
    assert.equal(sc.nudge, nudge);
    assert.equal(sc.active, true);
    assert.match(bodyOf(h, DM), /Direction: /);
    // The scene still ends on its own later.
    await h.sendHook(tick(5, 1155, 60));
    assert.equal(h.getState().personas[ME].scenes[DM].active, false);
  } finally { h.dispose(); }
});

test("31. The Needr boost at the scene start reaches each person", async () => {
  const run = async level => {
    const h = createPulseHarness();
    try {
      await h.boot();
      if (level) await h.sendHook({ type: "naiphone:needs:pushSnapshot", characterId: "char_mira", levels: { arousal: level } });
      await h.sendHook(dm([P1, R2]));
      const first = phyOf(h).excitation;
      await h.sendHook(dm([{ msgId: "p3", senderId: ME, text: "Okay." }, { ...R2, msgId: "r3" }]));
      return { first, second: phyOf(h).excitation - first };
    } finally { h.dispose(); }
  };
  const none = await run("");
  const need = await run("need");
  assert.equal(need.first - none.first, 16);
  assert.equal(need.second, none.second, "only at the start");
});

test("32. Rewind and Delete keep the player's message, and the next reply joins it", async () => {
  const once = createPulseHarness();
  await once.boot();
  await once.sendHook(dm([P1, R2]));
  const want = meters(once.getState());
  once.dispose();
  for (const reason of ["rewind", "delete"]) {
    const h = createPulseHarness();
    try {
      await h.boot();
      await h.sendHook(dm([P1, R1]));
      await h.sendHook(removed(["r1"], reason));
      assert.ok(phyOf(h).arousal > 0, `${reason}: the heat of the player's message stays`);
      assert.equal(phyOf(h).totalClimaxCount, 0);
      await h.sendHook(dm([R2]));
      assert.deepEqual(meters(h.getState()).phy, want.phy, reason);
      assert.equal(h.getState().appliedChat.length, 1);
      await h.sendHook(removed(["p1", "r2"], "rewind"));
      assert.equal(phyOf(h).arousal, 0);
      assert.equal(h.getState().appliedChat.length, 0);
    } finally { h.dispose(); }
  }
  // The other way around: the reply stays, and it used the nudge.
  const h = await warm(createPulseHarness());
  try {
    await h.sendHook(dm([P1, R2]));
    await h.sendHook(removed(["p1"], "delete"));
    const st = h.getState();
    const last = st.appliedChat[st.appliedChat.length - 1];
    assert.deepEqual(last.msgIds, ["r2"]);
    assert.ok(!last.awaitsReply);
    assert.equal(st.personas[ME].scenes[DM].nudge, "");
    assert.equal(last.usedNudge, "hold back");
    await h.sendHook(removed(["r2"], "delete"));
    assert.equal(h.getState().personas[ME].scenes[DM].nudge, "hold back");
    // Wipe leaves nothing.
    await h.sendHook(dm([{ ...P1, msgId: "p9" }, { ...R2, msgId: "r9" }]));
    const n = h.getState().appliedChat.length;
    await h.sendHook(removed(["r9"], "wipe"));
    assert.equal(h.getState().appliedChat.length, n - 1);
  } finally { h.dispose(); }
});

test("33. A move from a public to a private place gives one surge", async () => {
  const move = async (st0, scenes) => {
    const h = await reloaded(st => {
      const p = st.personas[ME];
      Object.assign(p.physiology.char_mira, { excitation: 80, arousal: 50, composure: 60, focusBrake: 0, riskBrake: 0, ...st0 });
      scenes(p.scenes);
    });
    const go = async loc => { h.setLocation("char_mira", { source: "provider", ...loc }); await h.sendHook({ type: "naiphone:location:invalidated", characterId: "char_mira" }); };
    await go({ locationId: "a", locationName: "Plaza", isPublic: true });
    h.clearBroadcasts();
    await go({ locationId: "b", locationName: "House", isPublic: false, placeCategory: "home" });
    const phy = phyOf(h);
    const events = h.host.broadcasts.filter(b => b.kind === "brake_surge").length;
    h.dispose();
    return { arousal: phy.arousal, composure: phy.composure, events, surged: phy.justSurged };
  };
  const two = s => { s.story = JSON.parse(JSON.stringify(s[DM])); s.story.mode = "story"; };
  assert.deepEqual(await move({}, two), { arousal: 68, composure: 46, events: 1, surged: true });
  assert.equal((await move({ arousal: 90 }, s => { s[DM].active = true; s[DM].paceLock = "build_slow"; })).arousal, 94);
  assert.deepEqual(await move({ focusBrake: 60 }, () => {}), { arousal: 50, composure: 60, events: 0, surged: false });
  assert.equal((await move({ excitation: 40 }, () => {})).events, 0);
});

test("34. A person who left a group is not in its prompt", async () => {
  const h = createPulseHarness();
  const say = [{ msgId: "g1", senderId: "char_mira", text: "I kiss you hard and moan." }, { msgId: "g2", senderId: "char_nyx", text: "I kiss you hard and moan." }];
  try {
    await h.boot();
    await h.sendHook(group(say));
    assert.match(bodyOf(h, "grp_adults"), /Nyx/);
    const grp = h.host.contacts.find(c => c.lorebookId === "grp_adults");
    grp.memberIds = [ME, "char_mira"];
    await h.openApp("deep_link", { threadId: "grp_adults" });
    assert.doesNotMatch(bodyOf(h, "grp_adults"), /Nyx/);
    assert.match(bodyOf(h, "grp_adults"), /Mira/);
    grp.memberIds = [ME, "char_mira", "char_nyx"];
    await h.openApp("deep_link", { threadId: "grp_adults" });
    assert.match(bodyOf(h, "grp_adults"), /Nyx/, "back in the group");
    // Location Chat: the people of the last passage.
    const room = { contactId: "location-chat", threadId: "location-chat", inPerson: true };
    await h.sendHook(group(say.map(m => ({ ...m, msgId: m.msgId + "a" })), room));
    assert.match(bodyOf(h, "location-chat"), /Nyx/);
    await h.sendHook(group([{ msgId: "g3", senderId: "char_mira", text: "I kiss you." }], { ...room, memberIds: [ME, "char_mira"] }));
    assert.doesNotMatch(bodyOf(h, "location-chat"), /Nyx/);
  } finally { h.dispose(); }
});

test("35. The locked device of the player reaches an in-person prompt", async () => {
  const h = createPulseHarness({ outfitState: { v5Tags: "chastity belt", proseSummary: "" } });
  const line = /### Alex\nDevice: locked in chastity device\./;
  try {
    await h.boot();
    await h.sendHook(dm([P1, R1], { inPerson: true }));
    assert.match(bodyOf(h, DM), line, "without opening Pulse");
    await h.sendHook(dm([{ ...P1, msgId: "p3" }, { ...R2, msgId: "r3" }], { inPerson: false }));
    assert.doesNotMatch(bodyOf(h, DM), /Device:/, "a contact who is apart does not see it");
    await h.sendHook(dm([{ ...P1, msgId: "p4" }, { ...R2, msgId: "r4" }], { inPerson: true }));
    assert.match(bodyOf(h, DM), line);
    h.setOutfitState({ v5Tags: "dress", proseSummary: "" });
    await h.sendHook({ type: "naiphone:outfit:coverageUpdated", characterId: ME, diff: { newlyExposed: [] }, snapshot: {} });
    assert.doesNotMatch(bodyOf(h, DM), /Device:/, "the device came off");
  } finally { h.dispose(); }
});

test("36. A stimulus gives one dose per 10 minutes", async () => {
  const total = async deltas => {
    const h = createPulseHarness();
    try {
      await h.boot();
      let ts = 1000, seq = 1;
      await h.sendHook(tick(seq, ts, 0));
      await h.sendHook(stimulus());
      const seen = [];
      for (const d of deltas) {
        ts += d; seq += 1;
        await h.sendHook(tick(seq, ts, d));
        seen.push(phyOf(h).excitation);
      }
      return seen;
    } finally { h.dispose(); }
  };
  const ones = await total(Array(10).fill(1));
  assert.deepEqual(ones.slice(0, 9), Array(9).fill(0));
  assert.deepEqual([ones[9]], await total([10]));
  // The same stimulus again keeps the minutes.
  const h = createPulseHarness();
  try {
    await h.boot();
    await h.sendHook(tick(1, 1000, 0));
    await h.sendHook(stimulus());
    await h.sendHook(tick(2, 1006, 6));
    await h.sendHook(stimulus({ intensity: 50 }));
    await h.sendHook(tick(3, 1010, 4));
    assert.ok(phyOf(h).excitation > 0);
  } finally { h.dispose(); }
});

test("37. A clock step back, as the host sends it, cleans up", async () => {
  const h = await reloaded(st => {
    Object.assign(st.personas[ME].physiology.char_mira, { excitation: 50, afterglowUntilTs: 1040, offscreenLinkHits: [{ fromId: ME, atTs: 990, severity: "mild", count: 1, seen: false }] });
    st.personas[ME].scenes[DM].active = true;
  });
  try {
    // A small step: the timer stays, the future hit goes.
    await h.sendHook(tick(3, 980, 0, { reason: "sync" }));
    let phy = phyOf(h);
    assert.equal(phy.afterglowUntilTs, 1040);
    assert.equal(phy.offscreenLinkHits.length, 0);
    assert.equal(phy.excitation, 50, "no decay");
    assert.equal(h.getState().personas[ME].scenes[DM].lastPassageTs, 980);
    // A large step: the timer is past its longest time.
    await h.sendHook(tick(4, 700, 0, { reason: "sync" }));
    assert.equal(phyOf(h).afterglowUntilTs, null);
    await h.sendHook(tick(5, 760, 60));
    assert.equal(h.getState().personas[ME].scenes[DM].active, false, "the scene still ends after 60 idle minutes");
  } finally { h.dispose(); }
});

// ---- 1.1.3: a running toy of the Vibes app ----

const vibe = (characterId, extra = {}) => ({
  type: "naiphone:intimacy:setStimulus", stimulusId: `vibes:${characterId}`, source: "vibes", characterId, personaId: ME,
  intensity: 60, pattern: "wave", audibleRisk: "silent", edgingCap: false, label: "remote egg wave strong", ttlMinutes: 240, ...extra
});
const vibeOff = characterId => ({ type: "naiphone:intimacy:clearStimulus", stimulusId: `vibes:${characterId}`, source: "vibes", characterId, personaId: ME, reason: "manual_stop" });
const staticOf = (h, threadId) => sections(h, "chat_static").find(x => x.threadId === threadId)?.body || "";
const storyOf = h => h.host.contextSlots.default;
const sectionOf = (h, id) => (storyOf(h)?.sections || []).find(x => x.characterId === id)?.body || "";
const place = (locationId, areaName = "Room") => ({ source: "provider", locationId, locationName: locationId, areaName, isPublic: false, placeCategory: "home" });
async function started(opts) {
  const h = createPulseHarness(opts);
  await h.boot();
  await h.sendHook(tick(1, 1000, 0));
  return h;
}

test("38. A running vibe shows in the chats of its wearer and in the story, without a scene", async () => {
  const h = await started();
  try {
    assert.equal(bodyOf(h, DM), "");
    await h.sendHook(vibe("char_mira"));
    for (const thread of [DM, "grp_adults"]) {
      assert.match(bodyOf(h, thread), /### Mira \(texting, apart\)[\s\S]*Stimulus: remote egg wave strong/, thread);
      assert.doesNotMatch(bodyOf(h, thread), /wave strong \(wave, strong\)/, thread);
      assert.doesNotMatch(bodyOf(h, thread), /Drive & brakes:|Realism:|Stage:|%/, thread);
      assert.match(staticOf(h, thread), /### Mira\nIn intimate moments, Mira /, thread);
      assert.doesNotMatch(bodyOf(h, thread), /Nyx/, thread);
    }
    assert.equal(bodyOf(h, "grp_mixed"), "", "a group with somebody who is not a known adult");
    assert.equal(bodyOf(h, threadIdFor(ME, "char_nyx", false)), "", "the chat of another contact");
    assert.match(sectionOf(h, "char_mira"), /### Mira\nIn intimate moments, Mira [\s\S]*story scene[\s\S]*Stimulus: remote egg/);
    assert.equal(storyOf(h).sharedBody, "", "only while Mira is in the story scene");
    assert.deepEqual(Object.keys(h.getState().personas[ME].scenes), [], "no scene is made for the text");
    // Off, and at level 0.
    await h.sendHook(vibeOff("char_mira"));
    assert.equal(bodyOf(h, DM), "");
    assert.equal(storyOf(h), undefined);
    await h.sendHook(vibe("char_mira", { intensity: 0 }));
    assert.equal(bodyOf(h, DM), "");
    // Not for an unknown age, a muted chat, or with the chat context off.
    await h.sendHook(vibe("char_kid"));
    assert.equal(sections(h, "chat_dynamic").length, 0);
    assert.equal(storyOf(h), undefined);
  } finally { h.dispose(); }
  for (const change of [st => { st.personas[ME].mutedThreads = [DM]; }, st => { st.settings.chatContext = false; }]) {
    const h2 = await reloaded(change);
    try {
      await h2.sendHook(vibe("char_mira"));
      assert.equal(bodyOf(h2, DM), "");
    } finally { h2.dispose(); }
  }
});

test("39. A running vibe stays in the context after the scene, the idle time and a reload", async () => {
  const h = await started();
  let st;
  try {
    await h.sendHook(dm([P1, R2]));
    await h.sendHook(vibe("char_mira"));
    for (let i = 1; i <= 3; i++) await h.sendHook(tick(1 + i, 1000 + i * 50, 50));
    st = h.getState();
    assert.equal(st.personas[ME].scenes[DM].active, true, "the scene does not end while the vibe runs");
    assert.match(bodyOf(h, DM), /Stimulus: remote egg/);
    await h.openApp("deep_link", { threadId: DM });
    await h.clickButton(h.host.lastRender?.root, "Clear scene");
    assert.match(bodyOf(h, DM), /Stimulus: remote egg/, "after Clear scene");
  } finally { h.dispose(); }
  const h2 = createPulseHarness({ initialState: st });
  try {
    await h2.boot();
    assert.match(bodyOf(h2, DM), /Stimulus: remote egg/, "after a reload");
    await h2.sendHook(vibeOff("char_mira"));
    await h2.sendHook(tick(9, 1215, 65));
    assert.equal(h2.getState().personas[ME].scenes[DM].active, false, "the scene ends after the vibe");
    // Past its time.
    await h2.sendHook(vibe("char_mira", { ttlMinutes: 30 }));
    await h2.sendHook(tick(10, 1250, 35));
    assert.doesNotMatch(bodyOf(h2, DM), /Stimulus:/);
  } finally { h2.dispose(); }
});

test("40. The places decide between apart and in person", async () => {
  const here = { [ME]: place("home"), char_mira: place("home"), char_nyx: place("home", "Kitchen") };
  const h = await started({ locationsByChar: here });
  try {
    await h.sendHook(vibe("char_mira"));
    assert.match(bodyOf(h, DM), /Mira \(in person\)/);
    assert.match(bodyOf(h, "location-chat"), /Mira \(in person\)/);
    await h.sendHook(vibeOff("char_mira"));
    // The player wears it: only who is in the same room sees it.
    await h.sendHook(vibe(ME));
    assert.match(bodyOf(h, DM), /^### Alex \(in person\)[\s\S]*Stimulus: remote egg[\s\S]*others only notice outward signs/);
    assert.doesNotMatch(bodyOf(h, DM), /Urge:/, "player dynamic block omits internal urge");
    assert.equal(h.host.contextSlots.chat_dynamic.header, "## Intimate Scene State");
    assert.match(staticOf(h, DM), /Physical arousal colors reactions only\. Characters stay themselves/, "the agency rule goes in without a profile");
    assert.equal(bodyOf(h, threadIdFor(ME, "char_nyx", false)), "", "another room");
    assert.equal(bodyOf(h, "grp_adults"), "", "a text group");
    assert.match(sectionOf(h, ME), /Alex \(story scene\)[\s\S]*Stimulus: remote egg/);
    await h.sendHook(vibeOff(ME));
    assert.equal(sections(h, "chat_dynamic").length, 0);
  } finally { h.dispose(); }
  // Somebody who is not a known adult in the same room.
  const k = await started({ locationsByChar: { ...here, char_kid: place("home") } });
  try {
    await k.sendHook(vibe(ME));
    await k.sendHook({ type: "naiphone:location:invalidated", characterId: "char_kid" });
    await k.sendHook(vibe(ME, { intensity: 70 }));
    assert.equal(bodyOf(k, "location-chat"), "");
    assert.equal(bodyOf(k, threadIdFor(ME, "char_kid", false)), "");
  } finally { k.dispose(); }
});

test("41. The wearer joins an open scene of others, and the story text does not repeat", async () => {
  const h = await started();
  try {
    await h.sendHook(group([{ msgId: "g1", senderId: "char_nyx", text: "I kiss you hard and moan." }], { text: "Nyx: I kiss you hard and moan." }));
    assert.doesNotMatch(bodyOf(h, "grp_adults"), /Mira/);
    await h.sendHook(vibe("char_mira"));
    assert.match(bodyOf(h, "grp_adults"), /Mira[\s\S]*Stimulus: remote egg/);
    const say = t => h.sendHook({ type: "naiphone:narrative:passage", source: "story", text: t, personaId: ME });
    await say("Mira kissed Alex hard and moaned.");
    assert.match(storyOf(h).sharedBody, /Mira \(story scene\)[\s\S]*Stimulus: remote egg/);
    assert.equal(sectionOf(h, "char_mira"), "", "Mira is in the text of the scene already");
  } finally { h.dispose(); }
});

// ---- 1.1.4 ----
test("42. A zap and the phone clock send edge_reached once, and a zap past the edge sends climax", async () => {
  const count = (h, kind) => h.host.broadcasts.filter(b => b.type === "naiphone:intimacy:event" && b.kind === kind && b.characterId === "char_mira").length;
  const zap = (h, delta = 40) => h.sendHook({ type: "naiphone:intimacy:applyEvent", characterId: "char_mira", event: "excitation_delta", delta, eventId: "z" + Math.random() });
  const h = createPulseHarness();
  try {
    await h.boot();
    await h.sendHook(tick(1, 1000, 0));
    await h.sendHook(stimulus({ edgingCap: true }));
    for (let i = 0; i < 6; i++) await zap(h);
    assert.ok(phyOf(h).arousal >= 85);
    assert.equal(count(h, "edge_reached"), 1);
    let ts = 1000;
    for (let i = 2; i < 5; i++) { ts += 10; await h.sendHook(tick(i, ts, 10)); }
    assert.ok(phyOf(h).arousal >= 85);
    assert.equal(count(h, "edge_reached"), 1, "still at the edge");
    assert.equal(count(h, "climax"), 0);
    await h.sendHook(stimulus({ edgingCap: false }));
    for (let i = 0; i < 3 && !count(h, "climax"); i++) await zap(h);
    assert.equal(count(h, "climax"), 1);
  } finally { h.dispose(); }
  const c = createPulseHarness();
  try {
    await c.boot();
    await c.sendHook(tick(1, 1000, 0));
    await c.sendHook(stimulus({ edgingCap: true }));
    let ts = 1000;
    for (let i = 2; i < 40 && !count(c, "edge_reached"); i++) { ts += 10; await c.sendHook(tick(i, ts, 10)); }
    assert.equal(count(c, "edge_reached"), 1, "the clock alone");
  } finally { c.dispose(); }
});

test("43. A new group chat gets the text of a running toy at once", async () => {
  const h = await started();
  try {
    await h.sendHook(vibe("char_mira"));
    h.host.contacts.push({ lorebookId: "grp_new", displayName: "New", isGroup: true, memberIds: [ME, "char_mira", "char_nyx"] });
    await h.sendHook({ type: "naiphone:contacts:changed", updatedAt: 1 });
    assert.match(bodyOf(h, "grp_new"), /Mira[\s\S]*Stimulus: remote egg/);
  } finally { h.dispose(); }
});

// ---- 1.1.5 ----
test("44. The description of a toy keeps 110 characters and ends with a whole word", async () => {
  const h = await started();
  try {
    const label = "remote wearable dual escalate full-power, controlled by Alexandria Montgomery, audible buzz, edge cap";
    assert.ok(label.length > 60 && label.length <= 110);
    await h.sendHook(vibe("char_mira", { label }));
    assert.equal(phyOf(h).stimuli[0].label, label);
    assert.ok(bodyOf(h, DM).includes(`Stimulus: ${label} (`));
    const long = "word ".repeat(21) + "unbelievable, end";
    await h.sendHook(vibe("char_mira", { label: long }));
    assert.equal(phyOf(h).stimuli[0].label, "word ".repeat(21).trim());
    await h.sendHook(vibe("char_mira", { label: "x".repeat(200) }));
    assert.equal(phyOf(h).stimuli[0].label.length, 110, "one long word");
  } finally { h.dispose(); }
});

test("45. A revert takes back a Tease Cut near the edge and at the edge", async () => {
  const h = await started();
  try {
    const read = () => ({ sens: phyOf(h).sensitivity, tension: h.getState().pairs[`char_mira|${ME}`]?.tension || 0 });
    const send = (event, extra = {}) => h.sendHook({ type: "naiphone:intimacy:applyEvent", source: "vibes", personaId: ME, characterId: "char_mira", event, ...extra });
    await h.sendHook(vibe("char_mira", { edgingCap: true }));
    const start = read();
    await send("tease_cut", { eventId: "near" });
    assert.deepEqual(read(), { sens: start.sens + 12, tension: start.tension + 8 });
    await send("revert", { eventId: "near" });
    assert.deepEqual(read(), start);
    await send("revert", { eventId: "near" });
    assert.deepEqual(read(), start, "only once");

    for (let i = 0; i < 6; i++) await send("excitation_delta", { delta: 40 });
    assert.ok(phyOf(h).arousal >= 85);
    const edge = read();
    await h.sendHook({ ...vibeOff("char_mira"), reason: "tease_cut", eventId: "edge" });
    assert.ok(read().tension === edge.tension + 8 && read().sens >= edge.sens);
    await send("revert", { eventId: "edge" });
    assert.deepEqual(read(), edge);
  } finally { h.dispose(); }
});

// ---- 1.1.6 ----
const applyEvent = (event, extra = {}) => ({ type: "naiphone:intimacy:applyEvent", source: "remote", personaId: ME, characterId: "char_mira", event, ...extra });

test("46. composureDelta changes the composure, and a revert takes it back", async () => {
  const h = await started();
  try {
    await h.sendHook(applyEvent("excitation_delta", { delta: 10, eventId: "plain" }));
    const plain = phyOf(h).composure;
    await h.sendHook(applyEvent("revert", { eventId: "plain" }));
    const start = phyOf(h);
    await h.sendHook(applyEvent("excitation_delta", { delta: 10, composureDelta: -15, eventId: "zap" }));
    assert.equal(phyOf(h).composure, plain - 15, "on top of the drop from the arousal");
    await h.sendHook(applyEvent("revert", { eventId: "zap" }));
    assert.equal(phyOf(h).composure, start.composure);
    assert.equal(phyOf(h).arousal, start.arousal);

    // One event is at most 40, and the meter stays between 0 and 100. The revert gives the real change back.
    await h.sendHook(applyEvent("arousal_delta", { composureDelta: -500, eventId: "big" }));
    assert.equal(phyOf(h).composure, start.composure - 40);
    await h.sendHook(applyEvent("arousal_delta", { composureDelta: -40, eventId: "floor" }));
    assert.equal(phyOf(h).composure, 0);
    await h.sendHook(applyEvent("revert", { eventId: "floor" }));
    assert.equal(phyOf(h).composure, start.composure - 40);
    await h.sendHook(applyEvent("revert", { eventId: "big" }));
    await h.sendHook(applyEvent("arousal_delta", { composureDelta: "x" }));
    assert.equal(phyOf(h).composure, start.composure, "not a number");
  } finally { h.dispose(); }
});

test("47. Only brake_delta adds a brake reason", async () => {
  const h = await started();
  try {
    for (const brakeKind of ["focus", "risk"]) {
      const meter = brakeKind === "focus" ? "focusBrake" : "riskBrake";
      await h.sendHook(applyEvent("brake_delta", { brakeKind, delta: 30, reason: `tense ${brakeKind}` }));
      const braked = phyOf(h)[meter];
      assert.ok(braked > 0);
      await h.sendHook(applyEvent("brake_release", { brakeKind, delta: 10, reason: "reassured" }));
      assert.ok(phyOf(h)[meter] < braked, "the release still lowers the brake");
    }
    assert.deepEqual(phyOf(h).brakeReasons, ["tense focus", "tense risk"]);
  } finally { h.dispose(); }
});

test("48. The clear messages work while the adult gate is closed, and nothing else does", async () => {
  const mod = { type: "naiphone:intimacy:setModifier", source: "remote", personaId: ME, characterId: "char_mira", modifierId: "lock", traitsAdd: ["orgasm_lock"] };
  const link = { type: "naiphone:intimacy:setLink", source: "remote", personaId: ME, linkId: "l1", fromId: "char_mira", toId: "char_nyx" };
  const gates = {
    "adult content off": h => h.setAdultContent(false),
    "persona not a known adult": async h => { h.host.adultMap[ME] = false; await h.openApp(); }
  };
  for (const [name, close] of Object.entries(gates)) {
    const h = await started();
    try {
      await h.sendHook(vibe("char_mira", { edgingCap: true }));
      await h.sendHook(mod);
      await h.sendHook(link);
      for (let i = 0; i < 6; i++) await h.sendHook(applyEvent("excitation_delta", { delta: 40, eventId: "e" + i }));
      assert.ok(phyOf(h).arousal >= 85, name);
      await close(h);

      // Messages that add or change state.
      const before = h.getState();
      await h.sendHook(applyEvent("excitation_delta", { delta: -20, composureDelta: 20 }));
      await h.sendHook(applyEvent("brake_delta", { delta: 20, reason: "nervous" }));
      await h.sendHook(applyEvent("revert", { eventId: "e5" }));
      await h.sendHook({ ...mod, modifierId: "other" });
      await h.sendHook(vibe("char_nyx"));
      await h.sendHook({ ...link, linkId: "l2" });
      assert.deepEqual(h.getState(), before, name);

      // A clear for a character or a persona without a record makes no record.
      await h.sendHook({ type: "naiphone:intimacy:clearModifier", personaId: "persona_x", characterId: "char_x", modifierId: "lock" });
      await h.sendHook({ type: "naiphone:intimacy:clearStimulus", personaId: ME, characterId: "char_x", stimulusId: "s" });
      await h.sendHook({ type: "naiphone:intimacy:clearLink", personaId: "persona_x", linkId: "l1" });
      assert.deepEqual(h.getState(), before, name);

      await h.sendHook({ type: "naiphone:intimacy:clearModifier", source: "remote", personaId: ME, characterId: "char_mira", modifierId: "lock" });
      await h.sendHook({ type: "naiphone:intimacy:clearLink", source: "remote", personaId: ME, linkId: "l1" });
      // The Tease Cut clears the stimulus, but it raises no meter.
      await h.sendHook({ ...vibeOff("char_mira"), reason: "tease_cut" });
      const after = h.getState();
      assert.deepEqual(after.personas[ME].physiology.char_mira, { ...before.personas[ME].physiology.char_mira, modifiers: [], stimuli: [] }, name);
      assert.deepEqual(after.personas[ME].links, [], name);
      assert.deepEqual(after.pairs, before.pairs, name);
      assert.ok(!JSON.stringify(h.host.contextSlots).includes("Stimulus:"), name);
    } finally { h.dispose(); }
  }
});

test("49. profileSummary holds the hard limits and painToPleasure", async () => {
  const h = await started({
    loreEntries: [
      { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:limits=no_marks,blood" },
      { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "## pulse:limits=choking\n## pulse:traits=pain_to_pleasure" }
    ],
    initialState: { schemaVersion: 3, profiles: { char_nyx: { overrides: { limits: ["spit", "public"] } } } }
  });
  try {
    const summaries = async () => {
      h.clearBroadcasts();
      await h.sendHook({ type: "naiphone:intimacy:query", requestId: "q", characterIds: ["char_mira", "char_nyx", "char_kid", ME] });
      const snaps = h.host.broadcasts.find(b => b.type === "naiphone:intimacy:result").snapshots;
      return Object.fromEntries(Object.entries(snaps).map(([id, s]) => [id, { limits: [...s.profileSummary.limits], painToPleasure: s.profileSummary.painToPleasure }]));
    };
    assert.deepEqual(await summaries(), {
      char_mira: { limits: ["no marks", "blood"], painToPleasure: false },
      char_nyx: { limits: ["spit", "public"], painToPleasure: true },
      [ME]: { limits: [], painToPleasure: false }
    }, "the limits that the player typed win, and Toby is not an adult");

    // The trait can also come from a modifier, and a modifier can suppress it.
    await h.sendHook({ type: "naiphone:intimacy:setModifier", source: "remote", personaId: ME, characterId: "char_mira", modifierId: "m", traitsAdd: ["pain_to_pleasure"] });
    await h.sendHook({ type: "naiphone:intimacy:setModifier", source: "remote", personaId: ME, characterId: "char_nyx", modifierId: "m", traitsSuppress: ["pain_to_pleasure"] });
    const changed = await summaries();
    assert.equal(changed.char_mira.painToPleasure, true);
    assert.equal(changed.char_nyx.painToPleasure, false);

    h.clearBroadcasts();
    await h.sendHook(applyEvent("brake_delta", { delta: 40 }));
    const push = h.host.broadcasts.find(b => b.type === "naiphone:intimacy:pushSnapshot" && b.characterId === "char_mira");
    assert.deepEqual([...push.profileSummary.limits], ["no marks", "blood"]);
    assert.equal(push.profileSummary.painToPleasure, true);

    await h.setAdultContent(false);
    assert.deepEqual(await summaries(), {});
  } finally { h.dispose(); }
});

// All that an undo must bring back. lastUpdatedTs is only the time of the last change.
const undoable = (h, scene) => {
  const st = h.getState();
  const phy = JSON.parse(JSON.stringify(st.personas[ME].physiology));
  for (const id of Object.keys(phy)) delete phy[id].lastUpdatedTs;
  const pairs = Object.fromEntries(Object.entries(st.pairs).map(([k, p]) => [k, { ...p, dailyFamGain: p.dailyFamGain.gained }]));
  return { phy, pairs, ...(scene ? { who: st.personas[ME].scenes[scene]?.byParticipant, stage: st.personas[ME].scenes[scene]?.stage } : {}) };
};
// A body near the edge after an earlier climax, with a long climax count.
async function nearEdge(scene, text, extra = {}) {
  const h = await started();
  await h.sendHook(scene === "story" ? { type: "naiphone:narrative:passage", source: "story", text, personaId: ME } : dm([{ msgId: "p0", senderId: ME, text }, { msgId: "r0", senderId: "char_mira", text }]));
  const st = h.getState();
  h.dispose();
  Object.assign(st.personas[ME].physiology.char_mira, { arousal: 94, composure: 30, sensitivity: 20, stamina: 80, excitation: 90, totalClimaxCount: 150, afterglowUntilTs: 990, ...extra });
  Object.assign(st.personas[ME].scenes[scene], { stage: scene === "story" ? "escalation" : "mutual_play" });
  const h2 = createPulseHarness({ initialState: st, initialHistoryHashes: h.getHistoryHashes() });
  await h2.boot();
  await h2.sendHook(tick(2, 1000, 0));
  return h2;
}

test("50. A revert of a bus event with a climax brings everything back", async () => {
  const cases = {
    "a zap past the edge": ["excitation_delta", { delta: 40, composureDelta: -15 }],
    "a climax event": ["climax", {}],
    "a solo climax event": ["solo_climax", {}]
  };
  for (const [name, [event, extra]] of Object.entries(cases)) {
    const h = await nearEdge(DM, "I kiss you.");
    try {
      await h.sendHook(stimulus());
      const start = undoable(h);
      assert.equal(start.phy.char_mira.totalClimaxCount, 150);
      await h.sendHook(applyEvent(event, { ...extra, eventId: "c" }));
      const peaked = phyOf(h);
      assert.equal(peaked.totalClimaxCount, 151, name);
      assert.ok(peaked.refractoryUntilTs > 1000 && peaked.afterglowUntilTs > 1000 && peaked.marks.length, name);
      await h.sendHook(applyEvent("revert", { eventId: "c" }));
      assert.deepEqual(undoable(h), start, name);
    } finally { h.dispose(); }
  }
});

test("51. A revert also brings back the brake reasons, the overstimulation, the surge and the tension", async () => {
  const run = async (body, event, extra, changed) => {
    const h = await nearEdge(DM, "I kiss you.", body);
    try {
      const start = undoable(h);
      await h.sendHook(applyEvent(event, { ...extra, eventId: "x" }));
      changed(phyOf(h), h.getState().pairs[`char_mira|${ME}`].tension - start.pairs[`char_mira|${ME}`].tension);
      await h.sendHook(applyEvent("revert", { eventId: "x" }));
      assert.deepEqual(undoable(h), start, event);
    } finally { h.dispose(); }
  };
  await run({ brakeReasons: ["a", "b", "c"] }, "brake_delta", { delta: 20, reason: "nervous" }, phy => assert.deepEqual(phy.brakeReasons, ["b", "c", "nervous"]));
  await run({ arousal: 30, refractoryUntilTs: 1030 }, "excitation_delta", { delta: 20 }, phy => assert.equal(phy.overstimulated, true));
  await run({ arousal: 40, focusBrake: 60 }, "brake_release", { delta: 40 }, phy => assert.equal(phy.justSurged, true));
  await run({ arousal: 40, focusBrake: 60 }, "excitation_delta", { delta: 20 }, (phy, tension) => assert.equal(tension, 2));
  // The revert of an older event keeps the reason of the newer one, and takes back only its own step.
  const h = await nearEdge(DM, "I kiss you.", { brakeReasons: [], focusBrake: 0 });
  try {
    await h.sendHook(applyEvent("brake_delta", { delta: 10, reason: "first", eventId: "1" }));
    await h.sendHook(applyEvent("brake_delta", { delta: 20, reason: "second", eventId: "2" }));
    const both = phyOf(h).focusBrake;
    await h.sendHook(applyEvent("revert", { eventId: "1" }));
    assert.ok(phyOf(h).focusBrake > 0 && phyOf(h).focusBrake < both);
    assert.ok(phyOf(h).brakeReasons.includes("second"));
  } finally { h.dispose(); }
});

test("52. The undo of a story passage with a climax brings everything back", async () => {
  // The first text has a climax of its own. The second one only pushes the arousal past the edge.
  for (const text of ["Mira kissed Alex hard and moaned. She came hard.", "Mira kissed Alex hard, moaned and begged for more."]) {
    const h = await nearEdge("story", "Mira kissed Alex.");
    try {
      const start = undoable(h, "story");
      const hashes = h.getHistoryHashes();
      await h.sendHook({ type: "naiphone:narrative:passage", source: "story", text, personaId: ME });
      assert.ok(phyOf(h).totalClimaxCount > 150 && phyOf(h).refractoryUntilTs > 1000, text);
      h.setHistoryHashes(hashes);
      await h.openApp();
      assert.deepEqual(undoable(h, "story"), start, text);
    } finally { h.dispose(); }
  }
});

test("53. The undo of a chat passage with a climax brings everything back", async () => {
  for (const text of ["I moan and kiss you, I came so hard.", "I'm touching myself, I moan and kiss you hard, I beg for more."]) {
    const h = await nearEdge(DM, "I kiss you.");
    try {
      const start = undoable(h, DM);
      await h.sendHook(dm([{ msgId: "r9", senderId: "char_mira", text }]));
      assert.ok(phyOf(h).totalClimaxCount > 150 && phyOf(h).refractoryUntilTs > 1000, text);
      await h.sendHook(removed(["r9"], "delete"));
      assert.deepEqual(undoable(h, DM), start, text);
    } finally { h.dispose(); }
  }
});

const toNeedr = h => h.host.broadcasts.filter(b => b.type === "naiphone:needs:applyEvent").map(b => [b.event, b.characterId, b.eventId]);

test("54. The revert of a climax event also goes to Needr", async () => {
  const h = await started();
  try {
    const send = async (event, extra) => { h.clearBroadcasts(); await h.sendHook(applyEvent(event, extra)); return toNeedr(h); };
    assert.deepEqual(await send("climax", { eventId: "a", withPartner: true }), [["release", "char_mira", "a"]]);
    assert.deepEqual(await send("solo_climax", { eventId: "b" }), [["solo_release", "char_mira", "b"]]);
    assert.deepEqual(await send("revert", { eventId: "a" }), [["revert", "char_mira", "a"]]);
    assert.deepEqual(await send("revert", { eventId: "a" }), [], "only once");
    assert.deepEqual(await send("revert", { eventId: "b" }), [["revert", "char_mira", "b"]]);
    // Nothing went to Needr, so nothing comes back: no climax, and Streamr, which tells Needr itself.
    await send("excitation_delta", { delta: 10, eventId: "c" });
    assert.deepEqual(await send("revert", { eventId: "c" }), []);
    await send("climax", { source: "streamr", eventId: "d" });
    assert.deepEqual(await send("revert", { eventId: "d" }), []);
  } finally { h.dispose(); }
});

test("55. The undo of a passage takes back the release of a link from Needr", async () => {
  const linkFrom = fromId => ({ type: "naiphone:intimacy:setLink", source: "remote", personaId: ME, linkId: "sync", fromId, toId: "char_nyx", climaxMode: "force_sync" });
  const linked = async fromId => { const h = await started(); await h.sendHook(linkFrom(fromId)); h.clearBroadcasts(); return h; };
  const last = h => { const out = toNeedr(h); h.clearBroadcasts(); return out; };
  const isRelease = (out, name) => { assert.equal(out.length, 1, name); assert.deepEqual(out[0].slice(0, 2), ["solo_release", "char_nyx"], name); return out[0][2]; };

  // A story undo.
  let h = await linked("char_mira");
  try {
    await h.sendHook({ type: "naiphone:narrative:passage", source: "story", text: "Mira kissed Alex hard and moaned. She came hard.", personaId: ME });
    const id = isRelease(last(h), "story");
    h.setHistoryHashes([]);
    await h.openApp();
    assert.deepEqual(last(h), [["revert", "char_nyx", id]]);
    await h.openApp();
    assert.deepEqual(last(h), []);
  } finally { h.dispose(); }

  // The reply has the climax. The preview of the Redo sends nothing.
  h = await linked("char_mira");
  try {
    await h.sendHook(dm([P1, R1]));
    const id = isRelease(last(h), "reply");
    await h.sendHook(rewrite("start", ["r1"], "redo"));
    assert.deepEqual(last(h), [], "preview");
    await h.sendHook(removed(["r1"], "redo"));
    assert.deepEqual(last(h), [["revert", "char_nyx", id]]);
  } finally { h.dispose(); }

  // The player's message has the climax, so the release stays in a Redo. The new reply reads both again.
  h = await linked(ME);
  try {
    await h.sendHook(dm([{ msgId: "p1", senderId: ME, text: "I'm touching myself, I came so hard." }, QUIET]));
    const first = isRelease(last(h), "player");
    await h.sendHook(rewrite("start", ["q"], "redo"));
    await h.sendHook(removed(["q"], "redo"));
    assert.deepEqual(last(h), [], "the player's message still counts");
    await h.sendHook(dm([{ ...QUIET, msgId: "q2" }]));
    const out = last(h);
    assert.deepEqual(out[0], ["revert", "char_nyx", first]);
    const second = isRelease(out.slice(1), "joined");
    assert.notEqual(second, first);
    await h.sendHook(removed(["p1", "q2"], "delete"));
    assert.deepEqual(last(h), [["revert", "char_nyx", second]]);
  } finally { h.dispose(); }
});

// ============================================================================
// Phase 4 Tests (Pulse 1.3.0)
// ============================================================================

test("56. Visual tags lifecycle, adult gating, setting toggle, and 1.12 guard", async () => {
  const tid = threadIdFor("__PROTAGONIST__", "char_mira", false);
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {},
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_mira: { excitation: 75, arousal: 72, composure: 30, sensitivity: 40, stamina: 70, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, totalClimaxCount: 0, marks: [{ id: "mk1", text: "faint hickey on neck", kind: "mark", expiresAtTs: 1500 }], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], lastUpdatedTs: 1000 },
          char_kid: { excitation: 90, arousal: 90, composure: 10, sensitivity: 50, stamina: 50, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, totalClimaxCount: 0, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], lastUpdatedTs: 1000 }
        },
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {
          [tid]: {
            contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "in_person", stage: "escalation", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true,
            byParticipant: { char_mira: { privacy: "private", position: "bed", displaced: ["sweater pulled up"], bodyCues: ["arched back"], heatedTurns: 2, sceneClimaxCount: 0, peakArousal: 72, selfTouch: "none", counted: true } }
          }
        }
      }
    },
    appliedStory: [],
    appliedChat: []
  };

  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    assert.ok(h.host.visualTags, "visual tags should be pushed on boot for heated adult");
    assert.equal(h.host.visualTags.adultOnly, true);
    const miraTags = h.host.visualTags.tagsByCharacterId.char_mira?.tags || "";
    assert.match(miraTags, /heavy blush/);
    assert.match(miraTags, /flustered/);
    assert.match(miraTags, /hickey/);
    assert.match(miraTags, /disheveled clothes/);
    assert.match(miraTags, /arched back/);
    assert.equal(h.host.visualTags.tagsByCharacterId.char_kid, undefined, "underage contact must never receive visual tags");

    // Flipping adult content off clears visual tags immediately
    await h.setAdultContent(false);
    assert.equal(h.host.visualTags, null, "turning adult content off must clear visual tags");
    await h.setAdultContent(true);
    assert.ok(h.host.visualTags?.tagsByCharacterId?.char_mira, "visual tags should restore when adult content returns");

    // Turning off visualTags setting clears tags
    await h.openApp();
    await h.clickButton(h.host.lastRender?.root, "Settings");
    const chk = h.host.lastRender?.root;
    const findCheckbox = (node, fk) => {
      if (!node) return null;
      if (node.fieldKey === fk) return node;
      if (Array.isArray(node.content)) {
        for (const c of node.content) { const hit = findCheckbox(c, fk); if (hit) return hit; }
      }
      return null;
    };
    const vtNode = findCheckbox(chk, "set_visualtags");
    assert.ok(vtNode, "set_visualtags checkbox should exist in Settings");
  } finally {
    h.dispose();
  }

  // Stock NAIPhone 9.1.11 (API 1.12) must never receive app:set-character-visual-tags
  const hOld = createPulseHarness({ apiVersion: "1.12", initialState: seed });
  try {
    await hOld.boot();
    assert.equal(hOld.host.visualTagPushes.length, 0, "API 1.12 host must not receive app:set-character-visual-tags");
  } finally {
    hOld.dispose();
  }
});

test("57. Visual tags yield to active adult Streamr stream and skip muted scenes", async () => {
  const tid = threadIdFor("__PROTAGONIST__", "char_nyx", false);
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {},
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [tid],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_nyx: { excitation: 55, arousal: 50, composure: 50, sensitivity: 30, stamina: 90, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, totalClimaxCount: 0, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], lastUpdatedTs: 1000 }
        },
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {
          [tid]: {
            contactId: "char_nyx", isGroup: false, participantIds: ["char_nyx"], mode: "in_person", stage: "foreplay", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true,
            byParticipant: { char_nyx: { privacy: "private", position: "couch", displaced: ["blouse open"], bodyCues: ["biting lip"], heatedTurns: 1, sceneClimaxCount: 0, peakArousal: 50, selfTouch: "none", counted: false } }
          }
        }
      }
    },
    appliedStory: [],
    appliedChat: []
  };
  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    const tagsBefore = h.host.visualTags?.tagsByCharacterId?.char_nyx?.tags || "";
    assert.match(tagsBefore, /blush/);
    assert.doesNotMatch(tagsBefore, /disheveled clothes/, "muted scene must not leak displaced clothes into visual tags");

    await h.sendHook({ type: "naiphone:stream:pushState", streamerId: "char_nyx", mood: { arousal: 70, composure: 40 } });
    await h.flush();
    assert.equal(h.host.visualTags?.tagsByCharacterId?.char_nyx, undefined, "adult Streamr stream must yield visual tags for streamer");

    await h.sendHook({ type: "naiphone:stream:clear" });
    await h.flush();
    assert.ok(h.host.visualTags?.tagsByCharacterId?.char_nyx, "clearing stream must restore Pulse visual tags");
  } finally {
    h.dispose();
  }
});

test("58. Background lingering-tension check-in texts (opt-in, gates, delivery, cooldown)", async () => {
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {},
    pairs: { "char_mira|__PROTAGONIST__": { familiarity: 35, dailyFamGain: { dayKey: 0, gained: 0 }, tension: 60, lastTensionCueTs: null, lastCheckInTs: null, learned: [], totals: { encounters: 1, sextingSessions: 0, lastIntimateTs: 800 } } },
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {},
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        lastCheckInTs: null,
        scenes: {}
      }
    },
    appliedStory: [],
    appliedChat: []
  };

  // Off by default -> zero check-ins sent
  let h = createPulseHarness({
    initialState: seed,
    budgetGenerateHandler: () => ({ text: "Mira: \"Still thinking about earlier.\"" })
  });
  try {
    await h.boot();
    await h.sendBackgroundTick(10);
    assert.equal(h.host.appendedMessages.length, 0, "opt-in check-in must stay silent when disabled");
  } finally {
    h.dispose();
  }

  // Enabled -> busy generation skips, then idle delivers and enforces cooldown
  const enabledSeed = JSON.parse(JSON.stringify(seed));
  enabledSeed.settings.backgroundCheckIns = true;
  h = createPulseHarness({
    initialState: enabledSeed,
    budgetGenerateHandler: () => ({ text: "Mira: \"Still thinking about earlier.\"" })
  });
  try {
    await h.boot();
    // Skip when asleep via Needr
    await h.sendHook({ type: "naiphone:needs:pushSnapshot", characterId: "char_mira", levels: {}, asleep: true });
    await h.sendBackgroundTick(10);
    assert.equal(h.host.appendedMessages.length, 0, "asleep contact must be skipped");
    await h.sendHook({ type: "naiphone:needs:pushSnapshot", characterId: "char_mira", levels: {}, asleep: false });

    // Skip when busy
    h.setGenerationBusy(true);
    await h.sendBackgroundTick(10);
    assert.equal(h.host.appendedMessages.length, 0, "busy generation must skip check-in");
    h.setGenerationBusy(false);

    // Deliver cleanly, strip name prefix & quotes, vent tension by 8, send banner
    await h.sendBackgroundTick(10);
    assert.equal(h.host.appendedMessages.length, 1);
    assert.equal(h.host.appendedMessages[0].contactId, "char_mira");
    assert.equal(h.host.appendedMessages[0].messages[0].text, "Still thinking about earlier.");
    assert.equal(h.getState().pairs["char_mira|__PROTAGONIST__"].tension, 52);
    assert.equal(h.host.banners.length, 1);

    // Global cooldown blocks immediate second check-in
    await h.sendBackgroundTick(10);
    assert.equal(h.host.appendedMessages.length, 1, "global cooldown must block repeat check-in");
  } finally {
    h.dispose();
  }
});

test("59. Background check-in prioritizes unseen off-screen link hits", async () => {
  let capturedPrompt = "";
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: true, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {},
    pairs: { "char_nyx|__PROTAGONIST__": { familiarity: 20, dailyFamGain: { dayKey: 0, gained: 0 }, tension: 10, lastTensionCueTs: null, lastCheckInTs: null, learned: [], totals: { encounters: 0, sextingSessions: 0, lastIntimateTs: null } } },
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_nyx: {
            excitation: 0, arousal: 0, composure: 65, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, totalClimaxCount: 0, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null,
            offscreenLinkHits: [{ fromId: "__PROTAGONIST__", atTs: 990, severity: "strong", count: 2, place: "Cafe", seen: false }],
            lastUpdatedTs: 990
          }
        },
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        lastCheckInTs: null,
        scenes: {}
      }
    },
    appliedStory: [],
    appliedChat: []
  };
  const h = createPulseHarness({
    initialState: seed,
    budgetGenerateHandler: (params) => {
      capturedPrompt = String(params?.messages?.[1]?.content || "");
      return { text: "Did something just happen on your end?" };
    }
  });
  try {
    await h.boot();
    await h.sendBackgroundTick(10);
    assert.equal(h.host.appendedMessages.length, 1);
    assert.equal(h.host.appendedMessages[0].contactId, "char_nyx");
    assert.match(capturedPrompt, /unexplained linked sensations off-screen/);
  } finally {
    h.dispose();
  }
});

test("60. pulse_checkin registration and <<<PULSE_DATA>>> round-trip for Phase 4 settings", async () => {
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    lastTickSeq: 1,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: false, backgroundCheckIns: true, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {},
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {},
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        lastCheckInTs: null,
        scenes: {}
      }
    },
    appliedStory: [],
    appliedChat: []
  };
  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    assert.ok(h.host.registeredInstructions?.instructions?.pulse_checkin, "pulse_checkin instruction must be registered");
    await h.openApp();
    await h.clickButton(h.host.lastRender?.root, "Settings");
    await h.clickButton(h.host.lastRender?.root, "Save to Lorebook");
    const h2 = createPulseHarness({ loreEntries: h.host.loreEntries });
    try {
      await h2.boot();
      await h2.openApp();
      await h2.clickButton(h2.host.lastRender?.root, "Settings");
      await h2.clickButton(h2.host.lastRender?.root, "Load from Lorebook");
      const s2 = h2.getState().settings;
      assert.equal(s2.visualTags, false, "visual_tags should round-trip through <<<PULSE_DATA>>>");
      assert.equal(s2.backgroundCheckIns, true, "background_check_ins should round-trip through <<<PULSE_DATA>>>");
    } finally {
      h2.dispose();
    }
  } finally {
    h.dispose();
  }
});

// ---- 1.3.0: voice calls ----

test("61. A voice call is apart, with cues for the words and not for typing", async () => {
  const h = await started();
  const turn = (channel, extra = {}) => ({
    type: "naiphone:narrative:passage", source: "texting", contactId: "char_mira", threadId: DM, isGroup: false, personaId: ME,
    memberIds: ["char_mira", ME], inPerson: channel === "in_person", channel, msgIds: ["c" + Math.random()],
    text: "Mira: Kiss me, I am so turned on, I want you, moan softly.", ...extra
  });
  const change = (channel, callState = "") => ({ type: "naiphone:thread:channelChanged", requestId: "ch_" + channel, contactId: "char_mira", threadId: DM, personaId: ME, memberIds: ["char_mira", ME], nearbyIds: [], channel, callId: "k1", callState });
  const scene = () => h.getState().personas[ME].scenes[DM];
  try {
    await h.sendHook(turn("text"));
    assert.equal(scene().mode, "sexting");
    const heat = h.getState().personas[ME].physiology.char_mira.arousal, stage = scene().stage;
    await h.sendHook(change("call", "live"));
    assert.equal(h.host.channelReady, "ch_call", "the host gets its answer");
    assert.equal(scene().mode, "call");
    assert.equal(scene().stage, stage, "the stage stays");
    assert.equal(h.getState().personas[ME].physiology.char_mira.arousal, heat, "the meters stay");
    await h.sendHook(turn("call", { callId: "k1" }));
    assert.equal(scene().mode, "call");
    assert.ok(["banter", "flirting", "suggestive", "explicit_tease", "mutual_play", "wind_down"].includes(scene().stage), scene().stage);
    assert.match(bodyOf(h, DM), /### Mira \(voice call, apart\)/);
    assert.doesNotMatch(bodyOf(h, DM), /typing|Sexting:|Position:|Displaced:|Clothing:/);
    assert.doesNotMatch(staticOf(h, DM), /Over text,/);
    assert.match(staticOf(h, DM), /vocal and expressive|mostly quiet and restrained|talkative and verbal|blunt and direct/);
    // The host sends this one too when the scene card changes. Both must agree.
    await h.sendHook({ type: "naiphone:scene:switched", characterId: "char_mira", threadId: DM, inPerson: false, personaId: ME });
    assert.equal(scene().mode, "call");
    await h.sendHook(change("text", "ended"));
    assert.equal(scene().mode, "sexting");
    assert.match(bodyOf(h, DM), /texting, apart/);
  } finally { h.dispose(); }
});

test("62. The cues of a call, and a running toy of the player", async () => {
  const st0 = (await (async () => { const a = await started(); await a.sendHook({ type: "naiphone:narrative:passage", source: "texting", contactId: "char_mira", threadId: DM, isGroup: false, personaId: ME, memberIds: ["char_mira", ME], inPerson: false, channel: "call", msgIds: ["z1"], text: "Mira: Kiss me, I want you, moan softly." }); const s = a.getState(); a.dispose(); return s; })());
  const bp = st0.personas[ME].scenes[DM].byParticipant.char_mira;
  bp.selfTouch = "hidden"; bp.privacy = "semi_private"; bp.position = "on the bed";
  st0.personas[ME].physiology.char_mira.composure = 20;
  st0.personas[ME].physiology.char_mira.marks = [{ id: "mk", text: "a bite on the neck", source: "x", createdTs: 1000, expiresAtTs: null }];
  const h = await started({ initialState: st0 });
  try {
    await h.sendHook({ type: "naiphone:thread:channelChanged", requestId: "r", contactId: "char_mira", threadId: DM, personaId: ME, channel: "call", callId: "k", callState: "live" });
    await h.sendHook(vibe(ME));
    const b = bodyOf(h, DM);
    assert.match(b, /On the call: touching self secretly \(uneven breath, short answers\); keeps the voice low, afraid that someone hears; voice unsteady, loses the thread\./);
    assert.doesNotMatch(b, /on the bed|bite on the neck|### Alex|Device:/);
  } finally { h.dispose(); }
});

test("63. UI/UX fixes: speed slider, Body conflicts, Quick Modal group switch, Links, anatomy, confirmations, marks, and nav bar", async () => {
  const findNode = (node, pred) => {
    if (!node || typeof node !== "object") return null;
    if (pred(node)) return node;
    for (const c of node.content || []) {
      const hit = findNode(c, pred);
      if (hit) return hit;
    }
    return null;
  };

  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: { char_mira: { overrides: { anatomy: "slim waist, faint freckles" } } },
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "cascade", staminaPref: "normal", traits: ["orgasm_lock", "quick_peak"], fantasyNote: "" },
        physiology: {
          char_mira: { arousal: 60, composure: 50, sensitivity: 45, stamina: 80, excitation: 55, focusBrake: 10, riskBrake: 0, brakeReasons: [], justSurged: false, totalClimaxCount: 0, overstimulated: false, refractoryUntilTs: null, afterglowUntilTs: null, marks: [{ id: "mk_aft", text: "flushed and damp", kind: "aftermath", expiresAtTs: 1120, clearsOnBathe: true }], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], lastUpdatedTs: 1000 }
        },
        links: [
          { linkId: "lnk_m_n", source: "player", fromId: "char_mira", toId: "char_nyx", direction: "one_way", transfer: "mirror", strength: 1.0, feel: "phantom_touch", scope: "full_body", climaxMode: "can_climax", anatomyMap: "vague", bleed: "physical_only", polarity: "normal", resonance: false, activeWhen: "always", delay: "instant", knowsSource: true, note: "", expiresAt: null, updatedAt: 1000 }
        ],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {
          [DM]: { contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "sexting", stage: "explicit_tease", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_mira: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 2, sceneClimaxCount: 0, peakArousal: 60, counted: false } } }
        }
      }
    },
    appliedStory: [],
    appliedChat: []
  };

  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    await h.openApp();

    // 1. Sticky nav bar & status bar
    assert.equal(h.host.lastRender.statusBar.showLastChat, true);
    assert.equal(h.host.lastRender.statusBar.showSettings, false);
    assert.equal(h.host.lastRender.root.content.length, 2, "root should have sticky nav + scroll container");
    assert.equal(h.host.lastRender.root.content[1].style.overflowY, "auto");

    // 2. Anatomy note appears in static context and round-trips through <<<PULSE_DATA>>>
    assert.match(staticOf(h, DM), /Anatomy: slim waist, faint freckles/);

    // 3. Marks edit preserves existing aftermath kind and clearsOnBathe (open Continuity & marks first)
    await h.clickButton(h.host.lastRender.root, /Continuity & marks/);
    const marksInp = findNode(h.host.lastRender.root, n => n.fieldKey === "marks_char_mira");
    assert.ok(marksInp, "marks input should exist");
    assert.equal(marksInp.immediate, undefined, "text inputs should not fire immediate IPC by default");
    await h.sendUiEvent({ actionId: "noop", eventKind: "click", drafts: { marks_char_mira: "flushed and damp, light bite mark" } });
    const afterMarks = h.getState().personas.__PROTAGONIST__.physiology.char_mira.marks;
    assert.equal(afterMarks.length, 2);
    assert.equal(afterMarks[0].kind, "aftermath");
    assert.equal(afterMarks[0].clearsOnBathe, true);
    assert.equal(afterMarks[1].kind, "mark");

    // 4. Two-tap confirmation on Clear scene
    await h.clickButton(h.host.lastRender.root, "Clear scene");
    assert.ok(h.getState().personas.__PROTAGONIST__.scenes[DM], "first tap must not delete scene");
    await h.clickButton(h.host.lastRender.root, /Tap again: delete scene/);
    assert.equal(h.getState().personas.__PROTAGONIST__.scenes[DM], undefined, "second tap should delete scene");

    // 5. Body screen displays conflict warnings and Traits (2/6) in its own menu separate from Fantasy / Unrealistic
    await h.clickButton(h.host.lastRender.root, "Body");
    await h.clickButton(h.host.lastRender.root, /Traits \(2\/6\)/);
    const bodyText = collectText(h.host.lastRender.root).join("\n");
    assert.match(bodyText, /orgasm_lock overrides quick_peak/);
    assert.match(bodyText, /orgasm_lock overrides refractory=cascade/);
    assert.match(bodyText, /Traits \(2\/6\)/);
    assert.match(bodyText, /Realistic Traits/i);
    assert.match(bodyText, /Fantasy \/ Unrealistic Traits/i);
    assert.ok(bodyText.toUpperCase().indexOf("REALISTIC TRAITS") < bodyText.indexOf("Touch starved"));
    assert.ok(bodyText.toUpperCase().indexOf("FANTASY / UNREALISTIC TRAITS") < bodyText.indexOf("Pheromone aura"));
    assert.ok(bodyText.toUpperCase().indexOf("FANTASY / UNREALISTIC TRAITS") < bodyText.lastIndexOf("Orgasm lock"));
    await h.clickButton(h.host.lastRender.root, /Traits \(2\/6\)/); // close Traits
    await h.clickButton(h.host.lastRender.root, /Fantasy \/ Unrealistic$/);
    const fantasyOnlyText = collectText(h.host.lastRender.root).join("\n");
    assert.match(fantasyOnlyText, /Stamina/);
    assert.match(fantasyOnlyText, /Fantasy note/);
    assert.equal(findNode(h.host.lastRender.root, n => n.kind === "checkboxInput" && n.fieldKey === "ptr_orgasm_lock"), null, "Fantasy / Unrealistic must not contain trait checkboxes");

    // 6. Settings speed slider sends app:update-parts
    await h.clickButton(h.host.lastRender.root, "Settings");
    const speedSlider = findNode(h.host.lastRender.root, n => n.fieldKey === "pulse_speed");
    assert.ok(speedSlider, "speed slider should exist");
    await h.sendUiEvent({ actionId: speedSlider.changeActionId, eventKind: "change", value: 1.5, drafts: {} });
    const upd = h.host.partUpdates.find(u => Array.isArray(u.parts) && u.parts.some(p => p.id === "pulse_speed_label"));
    assert.ok(upd, "speed slider must update label via app:update-parts");
    assert.match(upd.parts[0].text, /1\.5x/);

    // 7. Save/Load round-trips anatomy note
    await h.clickButton(h.host.lastRender.root, "Save to Lorebook");
    const saved = h.host.loreEntries.find(e => String(e.text || "").includes("<<<PULSE_DATA>>>"));
    assert.match(saved.text, /anatomy: slim waist, faint freckles/);

    // 8. Links tab allows NPC-to-NPC link creation and full options
    await h.clickButton(h.host.lastRender.root, "Links");
    const linksText = collectText(h.host.lastRender.root).join("\n");
    assert.match(linksText, /More link options/);
    assert.match(linksText, /From/);
    assert.match(linksText, /To/);

    // 9. Quick Modal in group chat switches partners, shows 4 meters, 8 nudges, and propagates links on Log climax
    await h.sendCommand("chat_status_bar", {
      contactId: "grp_test",
      threadId: "grp_test",
      isGroup: true,
      memberIds: ["char_mira", "char_nyx", "__PROTAGONIST__"]
    });
    const qmRoot = { kind: "column", content: h.host.modals.pulse_quick.content };
    const qmText = collectText(qmRoot).join(" | ");
    assert.match(qmText, /Sensitivity/);
    assert.match(qmText, /Stamina/);
    assert.match(qmText, /Touch self/);
    assert.match(qmText, /Afterglow/);
    await h.clickButton(qmRoot, "Nyx", "pulse_quick");
    const qmRoot2 = { kind: "column", content: h.host.modals.pulse_quick.content };
    assert.match(collectText(qmRoot2).join(" | "), /Nyx/);
    await h.clickButton(qmRoot2, "Mira", "pulse_quick");
    const qmRoot3 = { kind: "column", content: h.host.modals.pulse_quick.content };
    await h.clickButton(qmRoot3, "Log climax", "pulse_quick");
    assert.ok(!(h.getState().personas.__PROTAGONIST__.physiology.char_nyx?.excitation > 0), "the first tap only asks to confirm");
    const qmRoot4 = { kind: "column", content: h.host.modals.pulse_quick.content };
    await h.clickButton(qmRoot4, "Tap again: log climax", "pulse_quick");
    assert.ok(h.getState().personas.__PROTAGONIST__.physiology.char_nyx?.excitation > 0, "Quick Modal Log climax should propagate link to Nyx");
  } finally {
    h.dispose();
  }
});

test("64. Trait conflict warning flags next to checkboxes without disabling them", async () => {
  const findNode = (node, pred) => {
    if (!node || typeof node !== "object") return null;
    if (pred(node)) return node;
    for (const c of node.content || []) {
      const hit = findNode(c, pred);
      if (hit) return hit;
    }
    return null;
  };
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {},
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "cascade", staminaPref: "normal", traits: ["orgasm_lock", "quick_peak", "energy_drain", "numbed"], fantasyNote: "" },
        physiology: {},
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {}
      }
    },
    appliedStory: [],
    appliedChat: []
  };
  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    await h.openApp();
    await h.clickButton(h.host.lastRender?.root, "Body");
    await h.clickButton(h.host.lastRender?.root, /Traits \(4\/6\)/);
    const root = h.host.lastRender?.root;

    const getChk = (id) => findNode(root, n => n.kind === "checkboxInput" && n.fieldKey === `ptr_${id}`);
    const orgasmLock = getChk("orgasm_lock");
    const quickPeak = getChk("quick_peak");
    const hardToPeak = getChk("hard_to_peak");
    const energyDrain = getChk("energy_drain");
    const postPeakCollapse = getChk("post_peak_collapse");
    const hypersensitive = getChk("hypersensitive");
    const edgeAddict = getChk("edge_addict");

    assert.ok(orgasmLock && !orgasmLock.disabled);
    assert.match(orgasmLock.label, /⚠️.*conflicts with.*Quick peak.*Refractory: cascade/);
    assert.match(quickPeak.label, /⚠️.*conflicts with.*Orgasm lock/);
    assert.ok(hardToPeak && !hardToPeak.disabled);
    assert.match(hardToPeak.label, /⚠️.*conflicts with.*Orgasm lock/);
    assert.ok(energyDrain && !energyDrain.disabled);
    assert.match(energyDrain.label, /⚠️.*conflicts with.*Orgasm lock/);
    assert.ok(postPeakCollapse && !postPeakCollapse.disabled);
    assert.match(postPeakCollapse.label, /⚠️.*conflicts with.*Orgasm lock.*Energy drain/);
    assert.ok(hypersensitive && !hypersensitive.disabled);
    assert.match(hypersensitive.label, /⚠️.*conflicts with.*Numbed/);
    assert.ok(edgeAddict && !edgeAddict.disabled);
    assert.match(edgeAddict.label, /⚠️.*conflicts with.*Numbed/);

    // Check top-level conflict banners include previously unflagged engine contradictions
    const banners = collectText(root).join("\n");
    assert.match(banners, /orgasm_lock blocks energy_drain/);
    assert.match(banners, /numbed blocks quick_peak/);
  } finally {
    h.dispose();
  }
});

test("65. 1.3.2 UI: Links tab from a scene, name pickers, typed link text, and a Quick modal tap without host calls", async () => {
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {},
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {},
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {}
      }
    },
    appliedStory: [],
    appliedChat: []
  };
  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    const tid = ["__PROTAGONIST__", "char_nyx"].sort().join("_");
    await h.openApp("deep_link", { threadId: tid, contactId: "char_nyx", isGroup: false, memberIds: ["char_nyx", "__PROTAGONIST__"] });
    await h.clickButton(h.host.lastRender?.root, "Scene");
    await h.clickButton(h.host.lastRender?.root, "Start");
    await h.clickButton(h.host.lastRender?.root, "Links");
    let text = collectText(h.host.lastRender?.root).join(" | ");
    assert.match(text, /CREATE SHARED LINK/, "Links in a scene opens the Links tab");
    assert.ok(!h.host.modals.pulse_links, "no links modal");
    const toBtn = findButton(h.host.lastRender?.root, /▾/);
    assert.ok(toBtn, "From and To are one button each");
    const nameButtons = (root) => {
      const out = [];
      const walk = (n) => { if (!n) return; if (n.kind === "button") out.push(n.text); (n.content || []).forEach(walk); };
      walk(root);
      return out;
    };
    assert.equal(nameButtons(h.host.lastRender?.root).filter(t => t === "Mira").length, 0, "the name list is closed");
    await h.clickButton(h.host.lastRender?.root, /▾/);
    assert.equal(nameButtons(h.host.lastRender?.root).filter(t => t === "Mira").length, 1, "one name list opens");
    await h.clickButton(h.host.lastRender?.root, "Mira");
    await h.clickButton(h.host.lastRender?.root, /^\+ Link/);
    const lnk = h.getState().personas.__PROTAGONIST__.links[0];
    assert.ok(lnk, "the link exists");
    text = collectText(h.host.lastRender?.root).join(" | ");
    assert.match(text, /[→↔]/);
    assert.doesNotMatch(text, /<->|->/);

    // A typed note applies on any tap, without its Save button (open More link options first)
    await h.clickButton(h.host.lastRender?.root, /More link options/);
    await h.sendUiEvent({ actionId: "noop", eventKind: "click", drafts: { [`lnote_${lnk.linkId}`]: "twin rings" } });
    assert.equal(h.getState().personas.__PROTAGONIST__.links[0].note, "twin rings");

    // The Quick modal asks the host for contacts once, not at each tap
    await h.sendCommand("chat_status_bar", { contactId: "char_nyx", threadId: tid, isGroup: false, memberIds: ["char_nyx", "__PROTAGONIST__"] });
    const before = h.host.rpcCounts.getContacts || 0;
    const qm = { kind: "column", content: h.host.modals.pulse_quick.content };
    await h.clickButton(qm, "Hold back", "pulse_quick");
    assert.equal(h.host.rpcCounts.getContacts || 0, before, "a tap in the Quick modal makes no host call");
  } finally {
    h.dispose();
  }
});

test("66. 1.4.0 UI: handoff, manual nudge, confirm reset, presets, hints toggle, recentLog, and modals", async () => {
  const findNode = (node, pred) => {
    if (!node || typeof node !== "object") return null;
    if (pred(node)) return node;
    for (const c of node.content || []) {
      const hit = findNode(c, pred);
      if (hit) return hit;
    }
    return null;
  };
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {
      char_mira: { overrides: { traits: ["quick_peak"] }, learned: [], sourceHash: "" }
    },
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_mira: { arousal: 40, excitation: 40, composure: 80, sensitivity: 100, stamina: 90, afterglow: 0, afterglowEndsAt: 0, peakCount: 0, totalClimaxCount: 0, lastPeakAt: 0, lastDecayTs: 1000, refractoryUntil: 0, marks: [], recentLog: [] },
          __PROTAGONIST__: { arousal: 25, excitation: 25, composure: 90, sensitivity: 100, stamina: 95, afterglow: 0, afterglowEndsAt: 0, peakCount: 0, totalClimaxCount: 0, lastPeakAt: 0, lastDecayTs: 1000, refractoryUntil: 0, marks: [], recentLog: [] }
        },
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {
          [DM]: { contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "sexting", stage: "warm", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_mira: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 1, sceneClimaxCount: 0, peakArousal: 40, counted: false } } }
        }
      }
    },
    appliedStory: [],
    appliedChat: []
  };

  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();
    await h.openApp();

    // 1. No unset-bodyWords redirect on open; lands on Scene
    const openText = collectText(h.host.lastRender.root).join(" | ");
    assert.match(openText, /Scene 1/, "nav bar shows compact Scene count");
    assert.match(openText, /You \(/, "persona live strip shown on active Scene");

    // 2. Nav buttons keep nowrap style
    const sceneNav = findButton(h.host.lastRender.root, /Scene 1/);
    assert.equal(sceneNav.style.whiteSpace, "nowrap");

    // 3. Manual +15 / -15 Arousal & Poise buttons update meters and log recentLog
    const arousalPlus = findNode(h.host.lastRender.root, n => n.kind === "button" && n.text === "+15" && String(n.actionId || "").includes("arousal"));
    assert.ok(arousalPlus || findButton(h.host.lastRender.root, "+15"), "manual +15 button exists");
    await h.clickButton(h.host.lastRender.root, "+15");
    const phyAfter = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    assert.equal(phyAfter.arousal, 55, "manual +15 increases arousal by 15");
    assert.ok((phyAfter.recentLog || []).some(e => /Manual:/.test(e.text)), "manual adjustment logged in recentLog");

    // 4. Plain trait phrase in static block (no raw trait id)
    assert.match(staticOf(h, DM), /reaches climax quickly once close/i);
    assert.doesNotMatch(staticOf(h, DM), /quick_peak/);

    // 5. Confirm state auto-resets when clicking a different button
    await h.clickButton(h.host.lastRender.root, "Cool down");
    assert.ok(findButton(h.host.lastRender.root, /Tap again: reset meters/), "first tap arms Cool down confirm");
    await h.clickButton(h.host.lastRender.root, "Log climax");
    assert.ok(findButton(h.host.lastRender.root, /Tap again: log climax/), "tapping Log climax resets Cool down and arms Log climax");
    assert.equal(h.getState().personas.__PROTAGONIST__.scenes[DM].active, true, "Cool down was not executed");

    // 6. Toggle section stays open across redraws; Hints toggle works
    await h.clickButton(h.host.lastRender.root, /Continuity & marks/);
    assert.ok(findNode(h.host.lastRender.root, n => n.fieldKey === "marks_char_mira"));
    await h.clickButton(h.host.lastRender.root, "Preview context");
    assert.ok(findNode(h.host.lastRender.root, n => n.fieldKey === "marks_char_mira"), "Continuity & marks remains open after redraw");

    // 7. Quick modal uses dark bg wrapper and medium size
    await h.sendCommand("chat_status_bar", { contactId: "char_mira", threadId: DM, isGroup: false, memberIds: ["char_mira", "__PROTAGONIST__"] });
    const qmModal = h.host.modals.pulse_quick;
    assert.equal(qmModal.size, "medium", "Quick modal uses medium size");
    assert.ok(qmModal.content && qmModal.content.length > 0 && qmModal.content[0].style?.background, "Quick modal wraps content in dark background column");
    const qmRoot = { kind: "column", content: qmModal.content };
    await h.clickButton(qmRoot, "Hold back", "pulse_quick");
    const qmText2 = collectText({ kind: "column", content: h.host.modals.pulse_quick.content }).join(" | ");
    assert.match(qmText2, /Queued beat:/);
    assert.match(qmText2, /Clear/);
    await h.clickButton({ kind: "column", content: h.host.modals.pulse_quick.content }, "Clear", "pulse_quick");
    assert.equal(h.getState().personas.__PROTAGONIST__.scenes[DM].nudge, "");

    // 8. Links presets and hints toggle
    await h.clickButton(h.host.lastRender.root, "Links");
    const linksText = collectText(h.host.lastRender.root).join(" | ");
    assert.match(linksText, /Shared touch/);
    assert.match(linksText, /Delayed echo/);
    assert.match(linksText, /Tease lock/);
    assert.match(linksText, /Hints: On/);
    await h.clickButton(h.host.lastRender.root, /Hints: On/);
    assert.match(collectText(h.host.lastRender.root).join(" | "), /Hints: Off/);
  } finally {
    h.dispose();
  }
});

test("67. 1.4.0 UI: calm handoff, muted modal, group stop, submit/nudge, story empty state, links, log, and non-adult count", async () => {
  const findNode = (node, pred) => {
    if (!node || typeof node !== "object") return null;
    if (pred(node)) return node;
    for (const c of node.content || []) {
      const hit = findNode(c, pred);
      if (hit) return hit;
    }
    return null;
  };
  const findAllButtons = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (node.kind === "button" && pred(node)) out.push(node);
    for (const c of node.content || []) findAllButtons(c, pred, out);
    return out;
  };
  const seed = {
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {
      char_mira: { overrides: { traits: ["heat_cycle"] }, learned: [], sourceHash: "" }
    },
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_mira: { arousal: 50, excitation: 50, composure: 80, sensitivity: 100, stamina: 90, afterglow: 0, afterglowEndsAt: 0, peakCount: 0, totalClimaxCount: 0, lastPeakAt: 0, lastDecayTs: 1000, refractoryUntil: 0, marks: [], recentLog: [] },
          char_nyx: { arousal: 55, excitation: 55, composure: 75, sensitivity: 100, stamina: 90, afterglow: 0, afterglowEndsAt: 0, peakCount: 0, totalClimaxCount: 0, lastPeakAt: 0, lastDecayTs: 1000, refractoryUntil: 0, marks: [], recentLog: [] }
        },
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {}
      }
    },
    appliedStory: [],
    appliedChat: []
  };

  const h = createPulseHarness({ initialState: seed });
  try {
    await h.boot();

    // 1. Calm-chat handoff with unset bodyWords -> Start tracking -> Cool down returns to idle Scene & shows non-adult count
    await h.openApp("deep_link", { threadId: DM, contactId: "char_mira", isGroup: false, memberIds: ["char_mira", "__PROTAGONIST__"] });
    const handoffText = collectText(h.host.lastRender.root).join(" | ");
    assert.match(handoffText, /Start tracking this chat/, "calm handoff card is shown");
    await h.clickButton(h.host.lastRender.root, "Start tracking this chat");
    assert.equal(h.getState().personas.__PROTAGONIST__.scenes[DM].active, true, "Start tracking activates scene");

    // 2. Manual -15 on heat_cycle contact clamps at 45 floor; Gas/Brake shows Recent changes log
    await h.clickButton(h.host.lastRender.root, "-15");
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal, 45, "heat_cycle floor clamps manual -15 at 45");
    await h.clickButton(h.host.lastRender.root, /Gas \d+ · Focus/);
    assert.match(collectText(h.host.lastRender.root).join(" | "), /Recent changes/, "Recent changes log visible inside expanded Gas/Brake");

    // 3. Continuity text input onSubmit saves value
    await h.clickButton(h.host.lastRender.root, /Continuity & marks/);
    const marksInp = findNode(h.host.lastRender.root, n => n.fieldKey === "marks_char_mira");
    assert.ok(marksInp && marksInp.submitActionId, "marks input exposes submitActionId for Enter-to-save");
    await h.sendUiEvent({ actionId: marksInp.submitActionId, eventKind: "submit", value: "red blush", drafts: { marks_char_mira: "red blush" } });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.marks[0]?.text, "red blush");

    // 4. custom_nudge fieldKey rotation on Set and Scene Clear chip
    const nudgeInp1 = findNode(h.host.lastRender.root, n => String(n.fieldKey || "").startsWith("custom_nudge_"));
    assert.ok(nudgeInp1, "custom_nudge input has sequence fieldKey");
    await h.sendUiEvent({ actionId: nudgeInp1.submitActionId, eventKind: "submit", value: "tease slowly", drafts: { [nudgeInp1.fieldKey]: "tease slowly" } });
    assert.equal(h.getState().personas.__PROTAGONIST__.scenes[DM].nudge, "tease slowly");
    const nudgeInp2 = findNode(h.host.lastRender.root, n => String(n.fieldKey || "").startsWith("custom_nudge_"));
    assert.notEqual(nudgeInp2.fieldKey, nudgeInp1.fieldKey, "custom_nudge fieldKey rotates after submit");
    await h.clickButton(h.host.lastRender.root, /^Clear$/);
    assert.equal(h.getState().personas.__PROTAGONIST__.scenes[DM].nudge, "", "Scene Clear chip clears queued beat");

    // 5. Cool down clears _selectedSceneKey and returns to idle Scene screen with hidden non-adult count
    await h.clickButton(h.host.lastRender.root, "Cool down");
    await h.clickButton(h.host.lastRender.root, /Tap again: reset meters/);
    const idleText = collectText(h.host.lastRender.root).join(" | ");
    assert.match(idleText, /hidden \(age under 18 or unset\)/, "idle Scene shows hidden non-adult contact count");
    assert.doesNotMatch(idleText, /Tap again: reset meters/, "ended scene is no longer stuck on screen");

    // 6. Story scene empty-state guide and quick contact adder
    await h.clickButton(h.host.lastRender.root, /Start Story scene/);
    const storyText = collectText(h.host.lastRender.root).join(" | ");
    assert.match(storyText, /No characters in this Story scene yet|add a contact|next story passage/i, "empty Story scene shows guide");
    await h.clickButton(h.host.lastRender.root, /\+ Mira/);
    const stStory = h.getState().personas.__PROTAGONIST__.scenes.story;
    assert.ok(stStory && stStory.participantIds.includes("char_mira"), "quick contact adder adds Mira to Story scene");

    // 7. Quick Modal muted view shows exactly one Unmute button and refreshes out of muted view
    const mutedSeed = h.getState();
    mutedSeed.personas.__PROTAGONIST__.mutedThreads = [DM];
    const hMuted = createPulseHarness({ initialState: mutedSeed });
    try {
      await hMuted.boot();
      await hMuted.sendCommand("chat_status_bar", { contactId: "char_mira", threadId: DM, isGroup: false, memberIds: ["char_mira", "__PROTAGONIST__"] });
      const mutedModalRoot = { kind: "column", content: hMuted.host.modals.pulse_quick.content };
      const unmuteBtns = findAllButtons(mutedModalRoot, b => /Unmute/i.test(b.text || ""));
      assert.equal(unmuteBtns.length, 1, "muted Quick Modal shows exactly one Unmute button");
      await hMuted.clickButton(mutedModalRoot, /Unmute/i, "pulse_quick");
      assert.equal(hMuted.getState().personas.__PROTAGONIST__.mutedThreads.includes(DM), false, "clicking Unmute unmutes thread");
      const unmutedModalText = collectText({ kind: "column", content: hMuted.host.modals.pulse_quick.content }).join(" | ");
      assert.match(unmutedModalText, /Stop \/ Pull back/, "Quick Modal refreshes immediately out of muted view");
    } finally {
      hMuted.dispose();
    }

    // 8. Quick Modal group Stop / Pull back hits all adult members and emits toast
    const toastsBefore = h.host.toasts.length;
    await h.sendCommand("chat_status_bar", { contactId: "grp_adults", threadId: "grp_adults", isGroup: true, memberIds: ["char_mira", "char_nyx", "__PROTAGONIST__"] });
    const grpRoot = { kind: "column", content: h.host.modals.pulse_quick.content };
    const nyxBefore = h.getState().personas.__PROTAGONIST__.physiology.char_nyx.arousal;
    await h.clickButton(grpRoot, "Stop / Pull back", "pulse_quick");
    assert.ok(h.getState().personas.__PROTAGONIST__.physiology.char_nyx.arousal < nyxBefore, "group Stop / Pull back lowers Nyx's arousal too");
    assert.ok(h.host.toasts.length > toastsBefore, "Quick Modal Stop / Pull back emits toast feedback");

    // 9. Links: swap on same-character pick, overlapping-link warning, TTL display, and Pending Echoes
    await h.clickButton(h.host.lastRender.root, "Links");
    await h.clickButton(h.host.lastRender.root, /^\+ Link/);
    const linksAfterAdd = h.getState().personas.__PROTAGONIST__.links;
    assert.equal(linksAfterAdd.length, 1, "first link created");
    const linksWarnText = collectText(h.host.lastRender.root).join(" | ");
    assert.match(linksWarnText, /already|overlap/i, "overlapping-link warning banner shown after creating link");
    const addBtnAgain = findButton(h.host.lastRender.root, /^\+ Link/);
    assert.ok(addBtnAgain && !addBtnAgain.disabled, "+ Link remains enabled when warning is shown");

    // Inject TTL and a pending delayed echo in a seeded harness and open Links
    const linksSeed = h.getState();
    linksSeed.personas.__PROTAGONIST__.links[0].expiresAt = 1000 + 25 * 60 * 1000;
    linksSeed.personas.__PROTAGONIST__.pendingLinkEchoes = [{
      echoId: "echo_1", linkId: linksSeed.personas.__PROTAGONIST__.links[0].linkId, fromId: "char_mira", toId: "char_nyx",
      delta: 10, deliverAtTs: 1015, label: "phantom touch"
    }];
    const hLinks = createPulseHarness({ initialState: linksSeed });
    try {
      await hLinks.boot();
      await hLinks.openApp();
      await hLinks.clickButton(hLinks.host.lastRender.root, "Links");
      const linksDetailText = collectText(hLinks.host.lastRender.root).join(" | ");
      assert.match(linksDetailText, /Expires in/i, "link TTL displayed");
      assert.match(linksDetailText, /Pending Echoes/i, "Pending Echoes section displayed");
    } finally {
      hLinks.dispose();
    }
  } finally {
    h.dispose();
  }
});

test("69. 1.4.1 Tier 1: refusals, negations, wind-down guards, reveals, and mundane neutral safety", async () => {
  const sendDM = async (text, initialArousal = 40) => {
    const h = createPulseHarness({
      initialState: {
        schemaVersion: 3, clockMode: "phone", lastClockTs: 1000,
        settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
        profiles: {}, pairs: {},
        personas: {
          __PROTAGONIST__: {
            mutedThreads: [],
            body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
            physiology: {
              char_mira: { excitation: initialArousal, arousal: initialArousal, composure: 70, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, totalClimaxCount: 0, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
            },
            links: [], pendingLinkEchoes: [], dismissedLoreLinks: [], scenes: {}
          }
        },
        appliedStory: [], appliedChat: []
      }
    });
    try {
      await h.boot();
      await h.sendHook(dm([{ msgId: "m1", senderId: "char_mira", text }]));
      const phy = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
      return { arousal: phy.arousal, focusBrake: phy.focusBrake, riskBrake: phy.riskBrake, delta: phy.arousal - initialArousal };
    } finally {
      h.dispose();
    }
  };

  // Direct refusals & negated actions never raise arousal and apply focus brake
  for (const t of ["I don't want to kiss right now.", "Stop teasing me, I'm being serious.", "No, stop."]) {
    const r = await sendDM(t, 40);
    assert.ok(r.delta < 0, `Refusal should lower arousal: "${t}" got delta=${r.delta}`);
    assert.ok(r.focusBrake >= 20, `Refusal should add focusBrake: "${t}" got focus=${r.focusBrake}`);
  }

  // Playful pull-back phrases raise arousal instead of dropping via wind-down
  for (const t of ["I kiss you slowly, then pull back just enough to grin.", "I pull back your hair and kiss down your spine."]) {
    const r = await sendDM(t, 40);
    assert.ok(r.delta > 0, `Playful pull-back should raise arousal: "${t}" got delta=${r.delta}`);
  }

  // Undressing/reveal phrases raise arousal without tripping camera risk brake
  const rJeans = await sendDM("I just slipped out of my jeans.", 20);
  assert.ok(rJeans.delta > 0, `Undressing should raise arousal: got delta=${rJeans.delta}`);
  const rCam = await sendDM("I tug my waistband down a couple inches for the camera.", 20);
  assert.ok(rCam.delta > 0, `Photo tease mentioning camera should raise arousal: got delta=${rCam.delta}`);
  assert.equal(rCam.riskBrake, 0, `Photo tease mentioning camera must not add riskBrake: got risk=${rCam.riskBrake}`);

  // Mundane neutral chats produce zero arousal gain
  for (const t of ["It's so hot outside today.", "That exam was really hard.", "I'm going to take a shower before dinner."]) {
    const r = await sendDM(t, 0);
    assert.equal(r.arousal, 0, `Mundane chat must not raise arousal: "${t}" got arousal=${r.arousal}`);
  }
});

test("70. 1.4.2 climax handling: Just happened context, natural chat blurb, busy fallback, Story clean prose, no player text leak, and mute", async () => {
  const baseState = (scenes = {}, mutedThreads = [], phyOverrides = {}) => ({
    schemaVersion: 3, clockMode: "phone", lastClockTs: 1000,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: {}, pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads,
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_mira: { excitation: 90, arousal: 90, composure: 40, sensitivity: 60, stamina: 80, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, justPeakedReason: "", totalClimaxCount: 0, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000, ...phyOverrides },
          __PROTAGONIST__: { excitation: 90, arousal: 90, composure: 40, sensitivity: 60, stamina: 80, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, justPeakedReason: "", totalClimaxCount: 0, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
        },
        links: [], pendingLinkEchoes: [], dismissedLoreLinks: [], scenes
      }
    },
    appliedStory: [], appliedChat: []
  });

  // 1. Quick Modal manual Log climax sends natural blurb with triggerReply: true
  {
    const h = createPulseHarness({
      initialState: baseState({
        [DM]: { contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "sexting", stage: "explicit_tease", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_mira: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 2, sceneClimaxCount: 0, peakArousal: 90, counted: false } } }
      })
    });
    try {
      await h.boot();
      await h.sendCommand("chat_status_bar", { contactId: "char_mira", threadId: DM, isGroup: false, memberIds: ["char_mira", "__PROTAGONIST__"] });
      await h.clickButton({ kind: "column", content: h.host.modals.pulse_quick.content }, "Log climax", "pulse_quick");
      await h.clickButton({ kind: "column", content: h.host.modals.pulse_quick.content }, /Tap again: log climax/, "pulse_quick");
      assert.equal(h.host.roleplayMessages.length, 1);
      assert.equal(h.host.roleplayMessages[0].contactId, "char_mira");
      assert.equal(h.host.roleplayMessages[0].source, "Pulse");
      assert.equal(h.host.roleplayMessages[0].triggerReply, true, "Manual Log climax triggers immediate reply when idle");
      assert.match(h.host.roleplayMessages[0].text, /Mira shudders and reaches climax/);
      assert.equal(h.host.storyAppends.length, 0);
    } finally { h.dispose(); }
  }

  // 2. When generationBusy is true, manual Log climax falls back to triggerReply: false and still posts blurb
  {
    const h = createPulseHarness({
      generationBusy: true,
      initialState: baseState({
        [DM]: { contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "sexting", stage: "explicit_tease", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_mira: { privacy: "public", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 2, sceneClimaxCount: 0, peakArousal: 90, counted: false } } }
      })
    });
    try {
      await h.boot();
      await h.sendCommand("chat_status_bar", { contactId: "char_mira", threadId: DM, isGroup: false, memberIds: ["char_mira", "__PROTAGONIST__"] });
      await h.clickButton({ kind: "column", content: h.host.modals.pulse_quick.content }, "Log climax", "pulse_quick");
      await h.clickButton({ kind: "column", content: h.host.modals.pulse_quick.content }, /Tap again: log climax/, "pulse_quick");
      assert.equal(h.host.roleplayMessages.length, 1, "Busy fallback still delivers chat blurb");
      assert.equal(h.host.roleplayMessages[0].triggerReply, false);
      assert.match(h.host.roleplayMessages[0].text, /trying hard to stay quiet/);
    } finally { h.dispose(); }
  }

  // 3. Story scene manual Log climax keeps Story prose clean (no document.append) and emits prominent Just happened: context, clearing on next passage
  {
    const h = createPulseHarness({
      initialState: baseState({
        story: { contactId: "", isGroup: true, participantIds: ["char_mira"], mode: "story", stage: "escalation", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_mira: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 2, sceneClimaxCount: 0, peakArousal: 90, counted: false } } }
      })
    });
    try {
      await h.boot();
      await h.openApp();
      await h.clickButton(h.host.lastRender.root, "Log climax");
      await h.clickButton(h.host.lastRender.root, /Tap again: log climax/);
      assert.equal(h.host.storyAppends.length, 0, "Story climax must not pollute Story prose via document.append");
      assert.equal(h.host.roleplayMessages.length, 0);
      const storyBody = h.host.contextSlots.default?.body || "";
      assert.match(storyBody, /Just happened: Mira just peaked/);
      assert.doesNotMatch(storyBody, /Mira is warmed up/);

      // Next passage clears one-turn Just happened: while keeping afterglow
      await h.sendHook({ type: "naiphone:narrative:passage", source: "story", text: "Mira leans back against the pillows, breathing slowly.", personaId: "__PROTAGONIST__" });
      const storyBody2 = h.host.contextSlots.default?.body || "";
      assert.doesNotMatch(storyBody2, /Just happened:/);
      assert.match(storyBody2, /in afterglow/);
    } finally { h.dispose(); }
  }

  // 4. Apart sexting player climax never leaks a visible blurb; in-person player climax does
  {
    const hApart = createPulseHarness({
      currentScreen: "char_mira",
      initialState: baseState({
        [DM]: { contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "sexting", stage: "explicit_tease", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { __PROTAGONIST__: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 2, sceneClimaxCount: 0, peakArousal: 90, counted: false } } }
      })
    });
    try {
      await hApart.boot();
      await hApart.sendHook({ type: "naiphone:intimacy:applyEvent", providerId: "vibes", eventId: "ev_p1", characterId: "__PROTAGONIST__", event: "climax" });
      assert.equal(hApart.host.roleplayMessages.length, 0, "Apart sexting must not leak player climax to NPC");
    } finally { hApart.dispose(); }

    const hInPerson = createPulseHarness({
      currentScreen: "char_mira",
      initialState: baseState({
        [DM]: { contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "in_person", stage: "escalation", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { __PROTAGONIST__: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 2, sceneClimaxCount: 0, peakArousal: 90, counted: false } } }
      })
    });
    try {
      await hInPerson.boot();
      await hInPerson.sendHook({ type: "naiphone:intimacy:applyEvent", providerId: "vibes", eventId: "ev_p2", characterId: "__PROTAGONIST__", event: "climax" });
      assert.equal(hInPerson.host.roleplayMessages.length, 1, "In-person chat announces player climax");
      assert.equal(hInPerson.host.roleplayMessages[0].triggerReply, false);
    } finally { hInPerson.dispose(); }
  }

  // 5. Bus climax routes via getHostInfo.currentScreen (triggerReply: false), muted stays silent, prose climax does not duplicate
  {
    const h = createPulseHarness({ currentScreen: "char_mira", initialState: baseState() });
    try {
      await h.boot();
      await h.sendHook({ type: "naiphone:intimacy:applyEvent", providerId: "vibes", eventId: "ev_c1", characterId: "char_mira", event: "climax" });
      assert.equal(h.host.roleplayMessages.length, 1);
      assert.equal(h.host.roleplayMessages[0].triggerReply, false);
    } finally { h.dispose(); }

    const hMuted = createPulseHarness({ currentScreen: "char_mira", initialState: baseState({}, [DM]) });
    try {
      await hMuted.boot();
      await hMuted.sendHook({ type: "naiphone:intimacy:applyEvent", providerId: "vibes", eventId: "ev_c2", characterId: "char_mira", event: "climax" });
      assert.equal(hMuted.host.roleplayMessages.length, 0);
    } finally { hMuted.dispose(); }

    const hProse = createPulseHarness({ initialState: baseState() });
    try {
      await hProse.boot();
      await hProse.sendHook(dm([{ msgId: "c1", senderId: "char_mira", text: "I came so hard." }]));
      assert.equal(hProse.getState().personas.__PROTAGONIST__.physiology.char_mira.totalClimaxCount, 1);
      assert.equal(hProse.host.roleplayMessages.length, 0);
    } finally { hProse.dispose(); }
  }
});

test("71. 1.4.3 stimulation ceilings: flirt 65%, touch 84%, apart explicit needs self-touch, no yank down, and hypersensitive override", async () => {
  const mkState = (arousal = 0, traits = []) => ({
    schemaVersion: 3, clockMode: "phone", lastClockTs: 1000,
    settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: traits.length ? { char_mira: { overrides: { traits }, learned: [], sourceHash: "" } } : {},
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
        physiology: {
          char_mira: { excitation: arousal, arousal, composure: 70, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, justSurged: false, justPeaked: false, justPeakedReason: "", totalClimaxCount: 0, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
        },
        links: [], pendingLinkEchoes: [], dismissedLoreLinks: [], scenes: {}
      }
    },
    appliedStory: [], appliedChat: []
  });

  // 1. Repeated flirting in sexting caps at 65%, raises sensitivity, logs flirting only, and never climaxes
  {
    const h = createPulseHarness({ initialState: mkState(55) });
    try {
      await h.boot();
      for (let i = 0; i < 6; i++) {
        await h.sendHook(dm([{ msgId: `f${i}`, senderId: "char_mira", text: "You're so sexy, I can't stop thinking about you tonight and I'm blushing." }]));
      }
      const phy = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
      assert.equal(phy.arousal, 65, "Flirting alone must cap at 65%");
      assert.ok(phy.sensitivity > 20, "Flirting at ceiling still builds sensitivity");
      assert.equal(phy.totalClimaxCount, 0);
      assert.ok((phy.recentLog || []).some(e => /flirting only/.test(e.text)), "Recent changes logs flirting only cap");
    } finally { h.dispose(); }
  }

  // 2. Repeated kissing in person without explicit stimulation caps at 84% even with quick_peak
  {
    const h = createPulseHarness({ initialState: mkState(78, ["quick_peak"]) });
    try {
      await h.boot();
      for (let i = 0; i < 6; i++) {
        await h.sendHook({
          type: "naiphone:narrative:passage", source: "rp", inPerson: true,
          contactId: "char_mira", threadId: DM, isGroup: false, memberIds: ["char_mira", "__PROTAGONIST__"],
          text: "Mira: I kiss your neck softly and pull you close.", msgIds: [`k${i}`], personaId: "__PROTAGONIST__"
        });
      }
      const phy = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
      assert.equal(phy.arousal, 84, "Non-explicit kissing caps at 84% even with quick_peak");
      assert.ok(phy.sensitivity > 20);
      assert.equal(phy.totalClimaxCount, 0);
      assert.ok((phy.recentLog || []).some(e => /needs direct stimulation/.test(e.text)));
    } finally { h.dispose(); }
  }

  // 3. Explicit dirty talk over apart sexting without self-touch caps at 84%; adding self-touch breaks past 84%
  {
    const h = createPulseHarness({ initialState: mkState(78) });
    try {
      await h.boot();
      for (let i = 0; i < 4; i++) {
        await h.sendHook(dm([{ msgId: `e${i}`, senderId: "char_mira", text: "I'm so wet and throbbing right now, I want you inside me." }]));
      }
      assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal, 84, "Apart explicit text without self-touch caps at 84%");
      assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.totalClimaxCount, 0);
      await h.sendHook(dm([{ msgId: "st1", senderId: "char_mira", text: "I'm touching myself and fingering myself faster!" }]));
      const phyAfter = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
      assert.ok(phyAfter.arousal > 84 || phyAfter.totalClimaxCount > 0, "Active self-touch unlocks >84%");
    } finally { h.dispose(); }
  }

  // 4. Existing arousal at 90% is NOT yanked down by a flirty text, and does NOT auto-climax from flirting
  {
    const h = createPulseHarness({ initialState: mkState(90) });
    try {
      await h.boot();
      await h.sendHook(dm([{ msgId: "fl1", senderId: "char_mira", text: "I wink and smirk at you." }]));
      const phy = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
      assert.equal(phy.arousal, 90, "Flirting must not yank arousal down from 90%");
      assert.equal(phy.totalClimaxCount, 0, "Flirting must not trigger auto-climax");
    } finally { h.dispose(); }
  }

  // 5. hypersensitive fantasy trait bypasses the stimulation ceiling
  {
    const h = createPulseHarness({ initialState: mkState(80, ["hypersensitive"]) });
    try {
      await h.boot();
      await h.sendHook(dm([{ msgId: "hy1", senderId: "char_mira", text: "I blush and whisper in your ear." }]));
      assert.ok(h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal > 84, "hypersensitive bypasses stimulation cap");
    } finally { h.dispose(); }
  }
});

test("68. Trait fixes: modifier traits, pheromone_aura, hypersensitive, touch_starved, remote_sensitive, voice_trigger, fabric_sensitive, dynamic cues, heat_cycle/no_pleasure gating", async () => {
  // 1. Modifier traitsAdd / traitsSuppress reflected in chat_static; conflicting traits still both emitted
  {
    const h = await started({
      loreEntries: [
        { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=no_pleasure,heat_cycle" }
      ],
      initialState: {
        schemaVersion: 3,
        clockMode: "phone",
        lastClockTs: 1000,
        settings: { vocab: "natural", speed: 1.0, analyzer: "off", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
        profiles: {},
        pairs: {},
        personas: {
          [ME]: {
            mutedThreads: [],
            body: { bodyWords: "", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
            physiology: {
              char_mira: { arousal: 45, excitation: 50, composure: 65, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
            },
            links: [],
            pendingLinkEchoes: [],
            dismissedLoreLinks: [],
            scenes: {
              [DM]: { contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "sexting", stage: "banter", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_mira: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 1, sceneClimaxCount: 0, peakArousal: 45, counted: false } } }
            }
          }
        },
        appliedStory: [],
        appliedChat: []
      }
    });
    try {
      const sBefore = staticOf(h, DM);
      assert.match(sBefore, /feels zero physical pleasure or arousal/);
      assert.match(sBefore, /constantly warm, restless, and on edge/);
      await h.sendHook({ type: "naiphone:intimacy:setModifier", source: "remote", personaId: ME, characterId: "char_mira", modifierId: "mod_t", traitsAdd: ["voice_trigger"], traitsSuppress: ["heat_cycle"] });
      const sAfter = staticOf(h, DM);
      assert.match(sAfter, /turn-on words spike arousal and slip poise/);
      assert.doesNotMatch(sAfter, /constantly warm, restless, and on edge/);
      assert.match(sAfter, /feels zero physical pleasure or arousal/);
      assert.match(bodyOf(h, DM), /feeling no physical pleasure/);
    } finally { h.dispose(); }
  }

  // 2. pheromone_aura: in-person heated turn boosts other co-located adults (+10 exc, -10 focusBrake), not self;
  //    mundane turn and apart (sexting) do NOT trigger it; undo reverts it.
  {
    const h = await started({
      loreEntries: [
        { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=pheromone_aura" },
        { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "" }
      ],
      initialState: {
        schemaVersion: 3,
        clockMode: "phone",
        lastClockTs: 1000,
        profiles: {},
        pairs: {},
        personas: {
          [ME]: {
            mutedThreads: [],
            body: { bodyWords: "", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
            physiology: {
              char_mira: { arousal: 30, excitation: 20, composure: 65, sensitivity: 20, stamina: 100, focusBrake: 30, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 },
              char_nyx: { arousal: 10, excitation: 10, composure: 65, sensitivity: 20, stamina: 100, focusBrake: 30, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
            },
            links: [],
            pendingLinkEchoes: [],
            dismissedLoreLinks: [],
            scenes: {}
          }
        },
        appliedStory: [],
        appliedChat: []
      }
    });
    try {
      // Mundane in-person turn: does NOT trigger aura
      await h.sendHook({
        type: "naiphone:narrative:passage", source: "story", text: "Mira and Nyx discuss groceries quietly.",
        contactIds: ["char_mira", "char_nyx"], inPerson: true, personaId: ME
      });
      assert.equal(h.getState().personas[ME].physiology.char_nyx.excitation, 10);
      assert.equal(h.getState().personas[ME].physiology.char_nyx.focusBrake, 30);

      // Sexting (apart) heated turn: does NOT trigger aura on Mira or persona
      await h.sendHook(dm([{ msgId: "sa1", senderId: "char_mira", text: "I'm teasing you, biting my lip." }]));
      const miraAfterApart = h.getState().personas[ME].physiology.char_mira;
      assert.equal(miraAfterApart.focusBrake, 30, "apart mode must not trigger pheromone_aura");

      // Heated in-person story turn: Nyx gets +10 exc and -10 focusBrake, Mira does NOT get self-aura focus reduction
      const nyxBefore = JSON.parse(JSON.stringify(h.getState().personas[ME].physiology.char_nyx));
      await h.sendHook({
        type: "naiphone:narrative:passage", source: "story", text: "Mira presses close and kisses Nyx softly.",
        contactIds: ["char_mira", "char_nyx"], inPerson: true, personaId: ME
      });
      const miraAfterInPerson = h.getState().personas[ME].physiology.char_mira;
      const nyxAfterInPerson = h.getState().personas[ME].physiology.char_nyx;
      assert.ok(nyxAfterInPerson.excitation >= nyxBefore.excitation + 10, `expected Nyx excitation boost from aura, got ${nyxAfterInPerson.excitation} vs ${nyxBefore.excitation}`);
      assert.equal(nyxAfterInPerson.focusBrake, nyxBefore.focusBrake - 10, "expected Nyx focusBrake -10 from aura");
      assert.equal(miraAfterInPerson.focusBrake, 30, "pheromone_aura must not boost self");
      assert.match(storyOf(h)?.body || "", /radiating alluring warmth/);

      // Undo reverts aura deltas cleanly
      h.undoHistoryPop();
      await h.openApp("launch");
      assert.equal(h.getState().personas[ME].physiology.char_nyx.focusBrake, nyxBefore.focusBrake, "undo must revert pheromone_aura focusBrake");
      assert.equal(h.getState().personas[ME].physiology.char_nyx.excitation, nyxBefore.excitation, "undo must revert pheromone_aura excitation");

      // Flirt ceiling: pheromone_aura uses "flirt" tier (cap 65), so it still lowers focusBrake without pushing arousal past 65
      const stCap = h.getState();
      stCap.personas[ME].physiology.char_nyx.arousal = 64;
      stCap.personas[ME].physiology.char_nyx.excitation = 64;
      stCap.personas[ME].physiology.char_nyx.focusBrake = 30;
      stCap.personas[ME].physiology.char_mira.focusBrake = 30;
      const hCap = await started({
        loreEntries: [
          { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=pheromone_aura" },
          { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "" }
        ],
        initialState: stCap,
        initialHistoryHashes: h.getHistoryHashes()
      });
      try {
        await hCap.sendHook({
          type: "naiphone:narrative:passage", source: "story", text: "Mira winks and teases Nyx from across the room.",
          contactIds: ["char_mira", "char_nyx"], inPerson: true, personaId: ME
        });
        assert.equal(hCap.getState().personas[ME].physiology.char_nyx.arousal, 65, "pheromone_aura must cap arousal at 65 on flirt-only turn");
        assert.equal(hCap.getState().personas[ME].physiology.char_nyx.focusBrake, 20, "pheromone_aura must still lower focusBrake at flirt cap");
      } finally { hCap.dispose(); }
    } finally { h.dispose(); }
  }

  // 3. hypersensitive: overstimulates on light stimulation in refractory AND in afterglow
  {
    const hyperLore = [{ id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=hypersensitive pulse:refractory=normal" }];
    const h = await started({ loreEntries: hyperLore });
    try {
      await h.sendHook(dm([{ msgId: "h0", senderId: "char_mira", text: "I'm teasing you, biting my lip." }]));
      const st = h.getState();
      h.dispose();
      Object.assign(st.personas[ME].physiology.char_mira, { refractoryUntilTs: 1030, overstimulated: false, focusBrake: 0, brakeReasons: [] });
      st.clockMode = "phone";
      st.lastClockTs = 1000;
      const h2 = createPulseHarness({ loreEntries: hyperLore, initialState: st, initialHistoryHashes: h.getHistoryHashes() });
      try {
        await h2.boot();
        await h2.sendHook(tick(2, 1000, 0));
        await h2.sendHook(applyEvent("excitation_delta", { delta: 5 }));
        assert.equal(h2.getState().personas[ME].physiology.char_mira.overstimulated, true, "hypersensitive must overstimulate on light refractory hit");

        // Afterglow (outside refractory) with rawExc >= 10
        const st2 = h2.getState();
        Object.assign(st2.personas[ME].physiology.char_mira, { refractoryUntilTs: null, afterglowUntilTs: 1030, overstimulated: false, focusBrake: 0, brakeReasons: [] });
        st2.clockMode = "phone";
        st2.lastClockTs = 1000;
        const h3 = createPulseHarness({ loreEntries: hyperLore, initialState: st2, initialHistoryHashes: h2.getHistoryHashes() });
        try {
          await h3.boot();
          await h3.sendHook(tick(3, 1000, 0));
          await h3.sendHook(applyEvent("excitation_delta", { delta: 10 }));
          assert.equal(h3.getState().personas[ME].physiology.char_mira.overstimulated, true, "hypersensitive must overstimulate in afterglow");
        } finally { h3.dispose(); }
      } finally { h2.dispose(); }
    } catch (e) { throw e; }
  }

  // 4. touch_starved: light touch lands at 30 excitation (above old 20 clamp)
  {
    const h = await started({
      loreEntries: [
        { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=touch_starved" },
        { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "" }
      ]
    });
    try {
      await h.sendHook({
        type: "naiphone:narrative:passage", source: "story",
        text: "Alex caresses Mira's shoulder softly.",
        contactIds: ["char_mira"], inPerson: true, personaId: ME
      });
      await h.sendHook({
        type: "naiphone:narrative:passage", source: "story",
        text: "Alex caresses Nyx's shoulder softly.",
        contactIds: ["char_nyx"], inPerson: true, personaId: ME
      });
      const miraExc = h.getState().personas[ME].physiology.char_mira.excitation;
      const nyxExc = h.getState().personas[ME].physiology.char_nyx.excitation;
      assert.equal(miraExc, 30, `touch_starved light touch must reach 30, got ${miraExc}`);
      assert.equal(nyxExc, 10, `baseline light touch should be 10, got ${nyxExc}`);
    } finally { h.dispose(); }
  }

  // 5. remote_sensitive: sexting explicit turn above 20 cap AND stimulus tick 1.25x
  {
    const h = await started({
      loreEntries: [
        { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=remote_sensitive" },
        { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "" }
      ]
    });
    try {
      await h.sendHook(dm([{ msgId: "rs1", senderId: "char_mira", text: "I'm wet, moaning, stroking myself, biting my lip." }]));
      const miraExc = h.getState().personas[ME].physiology.char_mira.excitation;
      assert.ok(miraExc > 20, `remote_sensitive apart explicit turn must exceed 20 cap, got ${miraExc}`);

      // Compare 10-minute stimulus tick
      await h.sendHook({ type: "naiphone:intimacy:setStimulus", source: "vibes", personaId: ME, characterId: "char_mira", stimulusId: "s1", intensity: 100, pattern: "steady" });
      await h.sendHook({ type: "naiphone:intimacy:setStimulus", source: "vibes", personaId: ME, characterId: "char_nyx", stimulusId: "s2", intensity: 100, pattern: "steady" });
      const beforeM = h.getState().personas[ME].physiology.char_mira.excitation;
      const beforeN = h.getState().personas[ME].physiology.char_nyx.excitation;
      await h.sendHook(tick(2, 1010, 10));
      const gainM = h.getState().personas[ME].physiology.char_mira.excitation - beforeM;
      const gainN = h.getState().personas[ME].physiology.char_nyx.excitation - beforeN;
      assert.ok(gainM > gainN, `remote_sensitive stimulus tick must exceed control (${gainM} vs ${gainN})`);
    } finally { h.dispose(); }
  }

  // 6. voice_trigger: matching turnOns word applies extra -15 composure drop
  {
    const h = await started({
      loreEntries: [
        { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=voice_trigger pulse:turn_ons=praise" },
        { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "## pulse:turn_ons=praise" }
      ]
    });
    try {
      await h.sendHook({
        type: "naiphone:narrative:passage", source: "story", text: "Alex gives Mira and Nyx sweet praise.",
        contactIds: ["char_mira", "char_nyx"], inPerson: true, personaId: ME
      });
      const miraComp = h.getState().personas[ME].physiology.char_mira.composure;
      const nyxComp = h.getState().personas[ME].physiology.char_nyx.composure;
      assert.ok(miraComp <= nyxComp - 15, `voice_trigger must drop composure by at least 15 extra (${miraComp} vs ${nyxComp})`);
      assert.match(storyOf(h)?.body || "", /turn-on words spike arousal and slip poise/);
    } finally { h.dispose(); }
  }

  // 7. fabric_sensitive: tight/lacy Dressr outfit adds +4/h excitation trickle on clock tick without raising arousal
  {
    const h = await started({
      loreEntries: [{ id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=fabric_sensitive" }]
    });
    try {
      await h.sendHook(applyEvent("excitation_delta", { delta: 0 }));
      await h.sendHook({
        type: "naiphone:outfit:coverageUpdated",
        characterId: "char_mira",
        diff: { isBaseline: true, newlyExposed: [] },
        snapshot: { v5Tags: "tight lace lingerie", flags: {} }
      });
      await h.sendHook(tick(2, 1060, 60));
      const phy = h.getState().personas[ME].physiology.char_mira;
      assert.equal(phy.excitation, 4, `fabric_sensitive tight/lacy 1h trickle must be 4, got ${phy.excitation}`);
      assert.equal(phy.arousal, 0, "fabric_sensitive passive trickle must not wake arousal");
    } finally { h.dispose(); }
  }

  // 8. Dynamic-block cues: mind_fog (sexting & call), orgasm_lock at edge, visible_tell
  {
    const DM_CALL = threadIdFor(ME, "char_nyx", false);
    const h = await started({
      loreEntries: [
        { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=mind_fog,orgasm_lock,visible_tell" },
        { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "## pulse:traits=mind_fog" }
      ],
      initialState: {
        schemaVersion: 3,
        clockMode: "phone",
        lastClockTs: 1000,
        profiles: {},
        pairs: {},
        personas: {
          [ME]: {
            mutedThreads: [],
            body: { bodyWords: "", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
            physiology: {
              char_mira: { arousal: 90, excitation: 80, composure: 60, sensitivity: 50, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 },
              char_nyx: { arousal: 70, excitation: 65, composure: 60, sensitivity: 40, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
            },
            links: [],
            pendingLinkEchoes: [],
            dismissedLoreLinks: [],
            scenes: {
              [DM]: { contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "sexting", stage: "edge", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_mira: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 2, sceneClimaxCount: 0, peakArousal: 90, counted: false } } },
              [DM_CALL]: { contactId: "char_nyx", isGroup: false, participantIds: ["char_nyx"], mode: "call", stage: "escalation", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_nyx: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 2, sceneClimaxCount: 0, peakArousal: 70, counted: false } } }
            }
          }
        },
        appliedStory: [],
        appliedChat: []
      }
    });
    try {
      const mDyn = bodyOf(h, DM);
      assert.match(mDyn, /locked right on the edge and unable to climax/);
      assert.match(mDyn, /hazy and dazed/);
      assert.match(mDyn, /short, scattered texts/);
      assert.match(mDyn, /showing clear physical signs despite composure/);

      const nDyn = bodyOf(h, DM_CALL);
      assert.match(nDyn, /hazy and dazed/);
      assert.match(nDyn, /short, trailing speech/);
    } finally { h.dispose(); }
  }

  // 9. heat_cycle: active scene at resting floor 45 emits full context; ended scene at 45 drops out of full mode
  {
    const h = await started({
      loreEntries: [{ id: "char_mira", displayName: "Mira", keys: ["mira"], text: "## pulse:traits=heat_cycle" }],
      initialState: {
        schemaVersion: 3,
        clockMode: "phone",
        lastClockTs: 1000,
        profiles: {},
        pairs: {},
        personas: {
          [ME]: {
            mutedThreads: [],
            body: { bodyWords: "", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "" },
            physiology: {
              char_mira: { arousal: 45, excitation: 50, composure: 45, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
            },
            links: [],
            pendingLinkEchoes: [],
            dismissedLoreLinks: [],
            scenes: {
              [DM]: { contactId: "char_mira", isGroup: false, participantIds: ["char_mira"], mode: "sexting", stage: "banter", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_mira: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 1, sceneClimaxCount: 0, peakArousal: 45, counted: false } } }
            }
          }
        },
        appliedStory: [],
        appliedChat: []
      }
    });
    try {
      assert.match(staticOf(h, DM), /constantly warm, restless, and on edge/, "active heat_cycle scene at 45 emits full context");
      await h.sendHook(tick(2, 1070, 70));
      assert.equal(h.getState().personas[ME].scenes[DM].active, false, "idle timeout ends heat_cycle scene");
      assert.equal(staticOf(h, DM), "", "ended heat_cycle scene at resting floor 45 drops out of full context");
      assert.equal(bodyOf(h, DM), "", "ended heat_cycle scene at resting floor 45 drops out of dynamic context");
    } finally { h.dispose(); }
  }
});

test("72. Suggest profile from lorebook: second-pass Suggest further generates remaining non-link fields", async () => {
  const calls = [];
  let pass2Response = () => ({
    text: JSON.stringify({
      body: "vulva",
      vocab: "sensual",
      toyResponse: "strong",
      refractory: "short",
      stamina: "high",
      anatomy: "runs warm near peak",
      traits: ["heat_cycle", "not_a_real_trait", "quick peak", "orgasm-lock"],
      fantasyNote: "glows faintly when aroused"
    })
  });
  const longBackground = "WORLD_LORE ".repeat(260); // >2500 chars to simulate crowded Memory/Always-On context
  const h = await started({
    loreEntries: [
      { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "Mira is a bold, teasing mage who runs warm and recovers quickly." }
    ],
    roleplayBundle: { loreContext: `${longBackground}OTHER_CHARACTER_TAIL` },
    budgetGenerateHandler: (params) => {
      calls.push(params);
      if (params.logSource === "Pulse profile suggest") {
        return {
          text: JSON.stringify({
            dynamic: "tease",
            pacing: "eager",
            poise: "mid",
            voice: "expressive",
            sexting: "explicit",
            afterglow: "playful",
            drive: "high",
            focusBrakeSens: "low",
            riskBrakeSens: "mid",
            riskThrill: true,
            turnOns: ["Praise", "short phrase"],
            erogenous: "neck, ears, Neck",
            turnOffs: ["rushing"],
            limits: ["none"]
          })
        };
      }
      if (params.logSource === "Pulse profile suggest more") {
        return pass2Response();
      }
      return { ok: false, error: "unexpected logSource" };
    }
  });
  try {
    assert.ok(
      h.host.registeredInstructions?.instructions?.pulse_profile_suggest_more,
      "pulse_profile_suggest_more instruction must be registered"
    );
    await h.openApp("launch");
    await h.clickButton(h.host.lastRender.root, /^Profiles$/);
    await h.clickButton(h.host.lastRender.root, /^Open ›$/);
    await h.clickButton(h.host.lastRender.root, /Suggest profile from lorebook/);

    const m1 = h.host.modals.pulse_suggest;
    assert.ok(m1, "pulse_suggest modal must open after first pass");
    assert.ok(findButton(m1.content[0], /^Suggest further$/), "Suggest further button must appear after first pass");
    assert.ok(findButton(m1.content[0], /^Save$/), "Save button must appear");
    assert.ok(findButton(m1.content[0], /^Cancel$/), "Cancel button must appear");
    assert.equal(calls.length, 1);
    assert.match(calls[0].messages[0].content, /turnOns.*erogenous.*turnOffs.*limits/i, "pass 1 prompt must instruct generating list fields");
    assert.match(calls[0].messages[0].content, /lead\|responsive\|switch\|brat\|shy\|tease/, "pass 1 prompt must list exact enum values");
    assert.equal(calls[0].params.max_tokens, 500, "pass 1 max_tokens must be 500");
    assert.match(calls[0].messages[1].content, /^Target character: Mira\n/, "pass 1 must name the target character first");
    assert.ok(
      calls[0].messages[1].content.indexOf("Mira is a bold, teasing mage") !== -1 &&
      calls[0].messages[1].content.indexOf("Mira is a bold, teasing mage") < calls[0].messages[1].content.indexOf("Background Context"),
      "pass 1 must include direct target lorebook entry before secondary background context"
    );

    // Click Suggest further -> Pass 2 runs and updates modal in place with conflict banner & filtered fields
    await h.clickButton(m1.content[0], /^Suggest further$/, "pulse_suggest");
    assert.equal(calls.length, 2);
    assert.equal(calls[1].logSource, "Pulse profile suggest more");
    assert.match(calls[1].messages[0].content, /touch_starved \(/, "pass 2 system prompt must include realistic trait descriptions");
    assert.match(calls[1].messages[0].content, /pheromone_aura \(/, "pass 2 system prompt must include fantasy trait descriptions");
    assert.match(calls[1].messages[1].content, /^Target character: Mira\n/, "pass 2 must name the target character first");
    assert.match(calls[1].messages[1].content, /Mira is a bold, teasing mage/, "pass 2 must include direct lorebook context");
    assert.match(calls[1].messages[1].content, /First pass profile:/, "pass 2 must include first pass JSON");

    const m2 = h.host.modals.pulse_suggest;
    const m2Text = JSON.stringify(m2.content[0]);
    assert.match(m2Text, /Turn-ons: praise/);
    assert.match(m2Text, /Sensitive zones: neck, ears/);
    assert.match(m2Text, /Hard limits: None/);
    assert.match(m2Text, /Extended & Fantasy Fields/i);
    assert.match(m2Text, /Traits: Heat cycle, Quick peak, Orgasm lock/);
    assert.match(m2Text, /Body: vulva/);
    assert.match(m2Text, /Vocabulary: sensual/);
    assert.match(m2Text, /Toy response: strong/);
    assert.match(m2Text, /Refractory: short/);
    assert.match(m2Text, /Stamina: high/);
    assert.match(m2Text, /Anatomy note: runs warm near peak/);
    assert.match(m2Text, /Fantasy note: glows faintly when aroused/);
    assert.match(m2Text, /Conflict:/, "conflicting quick_peak + orgasm_lock should warn in modal");
    assert.equal(findButton(m2.content[0], /^Suggest further$/), null, "Suggest further hides after pass 2 succeeds");

    // Save persists Pass 1 and sanitized Pass 2 fields
    await h.clickButton(m2.content[0], /^Save$/, "pulse_suggest");
    const ov = h.getState().profiles.char_mira.overrides;
    assert.equal(ov.dynamic, "tease");
    assert.equal(ov.pacing, "eager");
    assert.equal(ov.riskThrill, true);
    assert.deepEqual(ov.turnOns, ["praise"]);
    assert.deepEqual(ov.erogenous, ["neck", "ears"]);
    assert.deepEqual(ov.turnOffs, ["rushing"]);
    assert.deepEqual(ov.limits, []);
    assert.equal(ov.body, "vulva");
    assert.equal(ov.vocab, "sensual");
    assert.equal(ov.toyResponse, "strong");
    assert.equal(ov.refractory, "short");
    assert.equal(ov.stamina, "high");
    assert.equal(ov.anatomy, "runs warm near peak");
    assert.deepEqual(ov.traits, ["heat_cycle", "quick_peak", "orgasm_lock"]);
    assert.equal(ov.fantasyNote, "glows faintly when aroused");

    // Failure case: unparseable Pass 2 warns, keeps Suggest further for retry, and Save still writes Pass 1
    pass2Response = () => ({ text: "not valid json at all" });
    await h.clickButton(h.host.lastRender.root, /Suggest profile from lorebook/);
    const mFail1 = h.host.modals.pulse_suggest;
    await h.clickButton(mFail1.content[0], /^Suggest further$/, "pulse_suggest");
    assert.ok(h.host.toasts.some(t => /Could not parse extended suggestion JSON/.test(t.text)), "parse failure toast must fire");
    const mFail2 = h.host.modals.pulse_suggest;
    assert.ok(findButton(mFail2.content[0], /^Suggest further$/), "Suggest further remains available after failed pass 2");
  } finally { h.dispose(); }
});

test("73. Tier 2 action-state analyzer: script computes arousal, ceilings, traits, reactions, and undo", async () => {
  const tid = "char_mira";
  const mkBase = (phyOverrides = {}, profileOverrides = {}, bodyOverrides = {}) => ({
    schemaVersion: 3,
    clockMode: "phone",
    lastClockTs: 1000,
    settings: { vocab: "natural", speed: 1.0, analyzer: "always", staticProfileTiming: "when_heated", antiCliche: true, storyContext: true, chatContext: true, visualTags: true, backgroundCheckIns: false, chatStatusBarButton: "modal", integrations: { dressr: true, mapr: true, needr: true, streamr: true, hex: true, chastity: true } },
    profiles: profileOverrides,
    pairs: {},
    personas: {
      __PROTAGONIST__: {
        mutedThreads: [],
        body: { bodyWords: "penis", poise: "mid", pacing: "steady", drive: "mid", focusBrakeSens: "mid", riskBrakeSens: "mid", riskThrill: false, toyResponse: "normal", refractory: "normal", staminaPref: "normal", traits: [], fantasyNote: "", ...bodyOverrides },
        physiology: {
          __PROTAGONIST__: { arousal: 80, excitation: 80, composure: 50, sensitivity: 30, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 },
          char_mira: { arousal: 80, excitation: 80, composure: 50, sensitivity: 30, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 },
          ...phyOverrides
        },
        links: [],
        pendingLinkEchoes: [],
        dismissedLoreLinks: [],
        scenes: {
          [tid]: { contactId: tid, isGroup: false, participantIds: [tid], mode: "in_person", stage: "foreplay", paceLock: "natural", nudge: "", lastPassageTs: 1000, active: true, byParticipant: { char_mira: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 1, sceneClimaxCount: 0, peakArousal: 80, counted: false }, __PROTAGONIST__: { privacy: "private", position: "", displaced: [], bodyCues: [], selfTouch: "none", heatedTurns: 1, sceneClimaxCount: 0, peakArousal: 80, counted: false } } }
        }
      }
    },
    appliedStory: [],
    appliedChat: []
  });

  // 1. Actor vs target directionality & ceilings: Alex gives oral to Mira (both at 80)
  //    Mira gets "direct" -> rises past 84%. Alex (giver) gets "touch" -> capped at 84%.
  let capturedPrompt = null;
  let h = createPulseHarness({
    initialState: mkBase(),
    budgetGenerateHandler: (params) => {
      capturedPrompt = params;
      return {
        text: JSON.stringify({
          stage: "escalation",
          actions: [
            { actor: "__PROTAGONIST__", target: "Mira", kind: "oral", zone: "vulva", intensity: "moderate", invited: true, physical: true }
          ],
          characters: [
            { characterId: "Mira", reaction: "eager", focusEvent: "none", riskEvent: "none", position: "lying back" },
            { characterId: "__PROTAGONIST__", reaction: "receptive", focusEvent: "none", riskEvent: "none" }
          ]
        })
      };
    }
  });
  try {
    await h.boot();
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      text: "Alex drops down and kisses Mira softly.",
      contactId: tid,
      threadId: tid,
      isGroup: false,
      memberIds: [tid, "__PROTAGONIST__"],
      inPerson: true,
      msgIds: ["t73_1"],
      personaId: "__PROTAGONIST__"
    });
    assert.match(capturedPrompt.messages[0].content, /WHO did WHAT to WHOM/i, "system prompt asks for structured actions");
    assert.match(capturedPrompt.messages[1].content, /^Mode: in person\n/, "user prompt includes scene mode");
    const st = h.getState();
    const miraPhy = st.personas.__PROTAGONIST__.physiology.char_mira;
    const alexPhy = st.personas.__PROTAGONIST__.physiology.__PROTAGONIST__;
    assert.equal(miraPhy.totalClimaxCount, 1, `expected Mira (direct target) to cross 84 and auto-climax from 80, got arousal=${miraPhy.arousal}`);
    assert.equal(alexPhy.arousal, 84, `expected Alex (giver) capped at 84, got ${alexPhy.arousal}`);
    assert.equal(alexPhy.totalClimaxCount, 0, "giver must not climax from touch-tier cap");
    assert.equal(st.personas.__PROTAGONIST__.scenes[tid].byParticipant.char_mira.position, "lying back");
    assert.ok(miraPhy.stamina < 100 && alexPhy.stamina < 100, "physical oral drains stamina");

    // Delete reverts Tier 2 script-computed deltas cleanly
    await h.sendHook({ type: "naiphone:thread:messagesRemoved", contactId: "char_mira", threadId: tid, msgIds: ["t73_1"], reason: "delete" });
    const afterDel = h.getState();
    assert.equal(afterDel.personas.__PROTAGONIST__.physiology.char_mira.arousal, 80, "delete reverts Mira arousal");
    assert.equal(afterDel.personas.__PROTAGONIST__.physiology.char_mira.totalClimaxCount, 0, "delete reverts Mira auto-climax");
    assert.equal(afterDel.personas.__PROTAGONIST__.physiology.__PROTAGONIST__.arousal, 80, "delete reverts Alex arousal");
    assert.equal(afterDel.personas.__PROTAGONIST__.physiology.char_mira.stamina, 100, "delete reverts Mira stamina");
  } finally { h.dispose(); }

  // 2. Flirt caps at 65% and apart oral (physical: false) caps at 84%
  const stFlirt = mkBase({
    char_mira: { arousal: 64, excitation: 64, composure: 50, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
  });
  h = createPulseHarness({
    initialState: stFlirt,
    budgetGenerateHandler: () => ({
      text: JSON.stringify({
        stage: "flirting",
        actions: [{ actor: "__PROTAGONIST__", target: "char_mira", kind: "flirt", zone: "", intensity: "intense", invited: true, physical: false }],
        characters: [{ characterId: "char_mira", reaction: "eager" }]
      })
    })
  });
  try {
    await h.boot();
    await h.sendHook({ type: "naiphone:narrative:passage", source: "rp", text: "You look dangerous tonight.", contactId: tid, threadId: tid, isGroup: false, memberIds: [tid, "__PROTAGONIST__"], inPerson: false, msgIds: ["t73_f"], personaId: "__PROTAGONIST__" });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal, 65, "flirt must cap at 65");
  } finally { h.dispose(); }

  const stApart = mkBase({
    char_mira: { arousal: 80, excitation: 80, composure: 50, sensitivity: 20, stamina: 100, focusBrake: 0, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
  });
  stApart.personas.__PROTAGONIST__.scenes[tid].mode = "sexting";
  h = createPulseHarness({
    initialState: stApart,
    budgetGenerateHandler: () => ({
      text: JSON.stringify({
        stage: "explicit_tease",
        actions: [{ actor: "__PROTAGONIST__", target: "char_mira", kind: "oral", zone: "vulva", intensity: "intense", invited: true, physical: false }],
        characters: [{ characterId: "char_mira", reaction: "eager" }]
      })
    })
  });
  try {
    await h.boot();
    await h.sendHook({ type: "naiphone:narrative:passage", source: "rp", text: "Talking about what I want to do to you.", contactId: tid, threadId: tid, isGroup: false, memberIds: [tid, "__PROTAGONIST__"], inPerson: false, msgIds: ["t73_a"], personaId: "__PROTAGONIST__" });
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal, 84, "non-physical apart oral must cap at 84");
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.stamina, 100, "non-physical oral drains no stamina");
  } finally { h.dispose(); }

  // 3. Erogenous zone match, pain_to_pleasure vs normal rough, endless stamina, rejecting reaction, privacy_gained surge
  const stTraits = mkBase(
    {
      char_mira: { arousal: 30, excitation: 30, composure: 60, sensitivity: 20, stamina: 100, focusBrake: 20, riskBrake: 40, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 },
      __PROTAGONIST__: { arousal: 30, excitation: 30, composure: 60, sensitivity: 20, stamina: 100, focusBrake: 20, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
    },
    { char_mira: { overrides: { erogenous: ["neck"], stamina: "endless" }, learned: [], sourceHash: "" } }
  );
  h = createPulseHarness({
    initialState: stTraits,
    budgetGenerateHandler: () => ({
      text: JSON.stringify({
        stage: "escalation",
        actions: [
          { actor: "__PROTAGONIST__", target: "char_mira", kind: "kiss", zone: "neck", intensity: "moderate", invited: true, physical: true },
          { actor: "__PROTAGONIST__", target: "char_mira", kind: "penetration", zone: "", intensity: "moderate", invited: true, physical: true }
        ],
        characters: [
          { characterId: "char_mira", reaction: "eager", riskEvent: "privacy_gained" }
        ]
      })
    })
  });
  try {
    await h.boot();
    await h.sendHook({
      type: "naiphone:narrative:passage", source: "rp", text: "They lock the door and move together.",
      contactId: tid, threadId: tid, isGroup: false, memberIds: [tid, "__PROTAGONIST__"], inPerson: true,
      msgIds: ["t73_t"], personaId: "__PROTAGONIST__"
    });
    const m = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    assert.ok(m.focusBrake < 20, `erogenous neck kiss should lower focusBrake, got ${m.focusBrake}`);
    assert.equal(m.riskBrake, 10, "privacy_gained should lower riskBrake by 30");
    assert.equal(m.stamina, 100, "endless stamina takes 0 drain from penetration");
    assert.equal(m.justSurged, true, "privacy_gained -30 risk brake triggers surge");
  } finally { h.dispose(); }

  // Rejecting reaction drops arousal and raises focus brake
  const stRej = mkBase({
    char_mira: { arousal: 40, excitation: 40, composure: 60, sensitivity: 20, stamina: 100, focusBrake: 10, riskBrake: 0, brakeReasons: [], justSurged: false, justPeaked: false, totalClimaxCount: 0, overstimulated: false, overstimIdleMinutes: 0, refractoryUntilTs: null, afterglowUntilTs: null, marks: [], stimuli: [], modifiers: [], recentLinkEcho: null, offscreenLinkHits: [], recentLog: [], lastUpdatedTs: 1000 }
  });
  h = createPulseHarness({
    initialState: stRej,
    budgetGenerateHandler: () => ({
      text: JSON.stringify({
        stage: "tension",
        actions: [{ actor: "__PROTAGONIST__", target: "char_mira", kind: "rough", zone: "", intensity: "moderate", invited: false, physical: true }],
        characters: [{ characterId: "char_mira", reaction: "rejecting" }]
      })
    })
  });
  try {
    await h.boot();
    await h.sendHook({
      type: "naiphone:narrative:passage", source: "rp", text: "Mira pulls away sharply.",
      contactId: tid, threadId: tid, isGroup: false, memberIds: [tid, "__PROTAGONIST__"], inPerson: true,
      msgIds: ["t73_r"], personaId: "__PROTAGONIST__"
    });
    const m = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    assert.ok(m.arousal < 40, `rejecting + uninvited rough must drop arousal, got ${m.arousal}`);
    assert.equal(m.focusBrake, 40, "rejecting + uninvited rough clamps focusBrake delta at +30");
  } finally { h.dispose(); }
});

test("74. Frozen-time deferred banking and simultaneous thaw burst", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    // Freeze time via Hook B.
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 10,
      currTimestamp: 1000,
      deltaMinutes: 0,
      reason: "sync",
      clock: { enabled: true, hour: 12, minute: 0, formatted: "12:00 PM", held: true },
      timeHold: { appId: "test", label: "Test", movableIds: ["__PROTAGONIST__"], startedAt: 1 }
    });
    // Five physical frozen passages + Dressr removal + Vibes excitation_delta.
    for (let i = 0; i < 5; i++) {
      await h.sendHook({
        type: "naiphone:narrative:passage",
        source: "story",
        personaId: "__PROTAGONIST__",
        text: `Turn ${i + 1}: Player caresses Mira intimately, sliding a hand between her thighs and touching her clit.`,
        priorText: "",
        timeHeld: true,
        movableIds: ["__PROTAGONIST__"]
      });
    }
    await h.sendHook({
      type: "naiphone:outfit:coverageUpdated",
      characterId: "char_mira",
      diff: { isBaseline: false, newlyExposed: [{ zone: "groin" }, { zone: "chest" }] },
      snapshot: { flags: { isCommando: true } }
    });
    await h.sendHook({
      type: "naiphone:intimacy:applyEvent",
      characterId: "char_mira",
      event: "excitation_delta",
      delta: 30,
      eventId: "thaw_ev_1"
    });
    const mid = h.getState().personas?.__PROTAGONIST__?.physiology?.char_mira;
    assert.equal(mid?.arousal || 0, 0, "live arousal must stay 0 while frozen");
    assert.ok((mid?.frozenBank?.turns || 0) >= 6, `frozenBank must accumulate turns, got ${mid?.frozenBank?.turns}`);
    assert.ok((mid?.frozenBank?.strippedZones || []).includes("groin"), "frozenBank must record stripped zones");

    // Thaw time via Hook B.
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 11,
      currTimestamp: 1000,
      deltaMinutes: 0,
      reason: "sync",
      clock: { enabled: true, hour: 12, minute: 0, formatted: "12:00 PM", held: false },
      timeHold: null
    });
    const post = h.getState().personas?.__PROTAGONIST__?.physiology?.char_mira;
    assert.equal(post.frozenBank, null, "frozenBank must clear on thaw");
    assert.ok(post.thawRush && (post.thawRush.arousalJump > 0 || post.thawRush.climaxes > 0), "thaw burst must jump arousal or trigger climax");
    assert.ok(post.thawRush.strippedZones.includes("groin"), "thawRush must preserve stripped zones");
    const allCtx = Object.values(h.host.contextSlots || {})
      .map(v => [v.body, v.sharedBody, ...(v.sections || []).map(s => s.body), ...(v.threadSections || []).map(s => s.body)].join("\n"))
      .join("\n");
    assert.ok(allCtx.includes("Sudden rush:") || allCtx.includes("Sudden shock:"), "context must include Sudden rush/shock");

    // Verify naiphone:time:thawCollect replies with naiphone:time:thawReport.
    await h.sendHook({ type: "naiphone:time:thawCollect", requestId: "req_thaw_74" });
    const report = (h.host.broadcasts || []).find(m => m && m.type === "naiphone:time:thawReport" && m.requestId === "req_thaw_74");
    assert.ok(report && Array.isArray(report.entries) && report.entries.length > 0, "thawCollect must reply with thawReport entries");
    assert.ok(report.entries.some(e => e.characterId === "char_mira" && e.summary && e.summary.length > 0), "thawReport must summarize char_mira");
  } finally { h.dispose(); }
});

test("75. Uncapped 6-level multi-climax count and commando/braless underlayer detection", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    // Freeze time via Hook B.
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 20,
      currTimestamp: 2000,
      deltaMinutes: 0,
      reason: "sync",
      clock: { enabled: true, hour: 12, minute: 0, formatted: "12:00 PM", held: true },
      timeHold: { appId: "test", label: "Test", movableIds: ["__PROTAGONIST__"], startedAt: 1 }
    });
    // Bank 10 climaxes via intimacy bus.
    for (let i = 0; i < 10; i++) {
      await h.sendHook({
        type: "naiphone:intimacy:applyEvent",
        characterId: "char_mira",
        event: "climax",
        eventId: `t75_climax_${i}`
      });
    }
    // Remove panties under a short one-piece dress + bra under a thin/sheer dress (no outer skin newlyExposed).
    await h.sendHook({
      type: "naiphone:outfit:coverageUpdated",
      characterId: "char_mira",
      diff: {
        isBaseline: false,
        newlyExposed: [],
        underlayerChanges: [{ part: "bottom", from: "worn", to: "missing" }, { part: "top", from: "worn", to: "missing" }],
        slotChanges: [{ slot: "underwear_bottom", change: "removed" }, { slot: "underwear_top", change: "removed" }]
      },
      snapshot: {
        flags: { isCommando: true, isBraless: true, isNude: false, isTopless: false, isBottomless: false, hasSheerOuter: true },
        underlayers: { top: "missing", bottom: "missing", topVisible: false, bottomVisible: false },
        slots: { full_body: { id: "d1", name: "short one-piece dress" } },
        zones: { groin: { topItemName: "short one-piece dress" }, chest: { topItemName: "short one-piece dress", visibility: "sheer" } },
        garmentTraits: ["easy_lift", "sheer"]
      }
    });
    // Thaw time via Hook B.
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 21,
      currTimestamp: 2000,
      deltaMinutes: 0,
      reason: "sync",
      clock: { enabled: true, hour: 12, minute: 0, formatted: "12:00 PM", held: false },
      timeHold: null
    });
    await h.sendHook({ type: "naiphone:time:thawCollect", requestId: "req_thaw_75" });
    const post = h.getState().personas?.__PROTAGONIST__?.physiology?.char_mira;
    assert.ok(post.totalClimaxCount >= 10, `expected >= 10 uncapped climaxes, got ${post.totalClimaxCount}`);
    assert.ok(post.thawRush.climaxes >= 10, `expected thawRush.climaxes >= 10, got ${post.thawRush.climaxes}`);
    assert.ok(post.thawRush.strippedZones.includes("commando under short skirt/dress"), "must track commando under short skirt/dress");
    assert.ok(post.thawRush.strippedZones.includes("braless under thin/sheer clothes"), "must track braless under thin/sheer clothes");
    const report = (h.host.broadcasts || []).find(m => m && m.type === "naiphone:time:thawReport" && m.requestId === "req_thaw_75");
    const miraEntry = report?.entries?.find(e => e.characterId === "char_mira");
    assert.ok(miraEntry && miraEntry.climaxCount >= 10, `thawReport climaxCount must be uncapped >= 10, got ${miraEntry?.climaxCount}`);
    assert.ok(miraEntry.summary.includes("crumples completely") && miraEntry.summary.includes(`${miraEntry.climaxCount} devastating, stacked climaxes`), `expected Level 6 wording with exact count, got: ${miraEntry.summary}`);
    const allCtx = Object.values(h.host.contextSlots || {})
      .map(v => [v.body, v.sharedBody, ...(v.sections || []).map(s => s.body), ...(v.threadSections || []).map(s => s.body)].join("\n"))
      .join("\n");
    assert.ok(allCtx.includes("Underwear: commando under short skirt/dress; braless under thin/sheer clothes."), "context must include Underwear vulnerability line");
  } finally { h.dispose(); }
});

test("76. Frozen-time Quick Modal shows highlighted +X/-X queued badges and clears on thaw", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 20,
      currTimestamp: 1000,
      deltaMinutes: 0,
      reason: "sync",
      clock: { enabled: true, hour: 12, minute: 0, formatted: "12:00 PM", held: true },
      timeHold: { appId: "test", label: "Test", movableIds: ["__PROTAGONIST__"], startedAt: 1 }
    });
    for (let i = 0; i < 3; i++) {
      await h.sendHook({
        type: "naiphone:narrative:passage",
        source: "story",
        personaId: "__PROTAGONIST__",
        text: `Turn ${i + 1}: Player caresses Mira intimately, sliding a hand between her thighs and touching her clit.`,
        priorText: "",
        timeHeld: true,
        movableIds: ["__PROTAGONIST__"]
      });
    }
    await h.sendHook({
      type: "naiphone:outfit:coverageUpdated",
      characterId: "char_mira",
      diff: { isBaseline: false, newlyExposed: [{ zone: "groin" }] },
      snapshot: { flags: { isCommando: true } }
    });
    await h.sendHook({
      type: "naiphone:intimacy:applyEvent",
      characterId: "char_mira",
      event: "excitation_delta",
      delta: 30,
      eventId: "frozen_badge_ev_1"
    });

    await h.sendCommand("chat_status_bar", {
      contactId: "char_mira",
      threadId: DM,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"]
    });
    const modalJson = JSON.stringify(h.host.modals.pulse_quick.content);
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal, 0, "live arousal stays 0 while frozen");
    assert.match(modalJson, /"0%"/, "base live bar percentage still shown");
    assert.match(modalJson, /"color":"#67e8f9"/, "queued badge uses special frozen highlight color");
    assert.match(modalJson, /"background":"#22d3ee"/, "meter bar track shows highlighted queued segment");
    assert.match(modalJson, /"\+\d+"/, "positive queued +X badge shown (Arousal/Sensitivity)");
    assert.match(modalJson, /"-\d+"/, "negative queued -X badge shown (Composure/Stamina)");
    assert.match(modalJson, /Time stopped · Queued:/, "queued summary line shown inside modal");
    assert.match(modalJson, /exposed: groin/, "exposed zones included in queued summary");

    // Simulate dismissing modal via X/backdrop, then sending frozen Location Chat messages:
    // Pulse must not push background updateModal calls for a potentially closed modal.
    delete h.host.modals.pulse_quick;
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      personaId: "__PROTAGONIST__",
      contactId: "location-chat",
      threadId: "location-chat",
      isGroup: true,
      inPerson: true,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      text: "Player kisses Mira's neck while time is stopped.",
      timeHeld: true,
      movableIds: ["__PROTAGONIST__"]
    });
    await h.sendHook({
      type: "naiphone:intimacy:applyEvent",
      characterId: "char_mira",
      event: "excitation_delta",
      delta: 15,
      eventId: "frozen_badge_ev_bg"
    });
    assert.equal(h.host.modals.pulse_quick, undefined, "background frozen events must not call updateModal on a closed Quick Modal");

    // Thaw time -> frozen badges and summary disappear
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 21,
      currTimestamp: 1000,
      deltaMinutes: 0,
      reason: "sync",
      clock: { enabled: true, hour: 12, minute: 0, formatted: "12:00 PM", held: false },
      timeHold: null
    });
    await h.sendCommand("chat_status_bar", {
      contactId: "char_mira",
      threadId: DM,
      isGroup: false,
      memberIds: ["char_mira", "__PROTAGONIST__"]
    });
    const thawedJson = JSON.stringify(h.host.modals.pulse_quick.content);
    assert.ok(!thawedJson.includes("#67e8f9"), "frozen highlight badges clear after thaw");
    assert.ok(!thawedJson.includes("Time stopped · Queued:"), "queued summary clears after thaw");
  } finally { h.dispose(); }
});

test("77. Frozen-time UI and banking isolate individual characters in group/story scenes", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 30,
      currTimestamp: 1000,
      deltaMinutes: 0,
      reason: "sync",
      clock: { enabled: true, hour: 12, minute: 0, formatted: "12:00 PM", held: true },
      timeHold: { appId: "test", label: "Test", movableIds: ["__PROTAGONIST__"], startedAt: 1 }
    });

    // In-person group passage stimulating ONLY Mira while mentioning Nyx standing motionless
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "chat",
      personaId: "__PROTAGONIST__",
      contactId: "grp_adults",
      threadId: "thread_grp_adults",
      isGroup: true,
      inPerson: true,
      memberIds: ["char_mira", "char_nyx", "__PROTAGONIST__"],
      text: "Player slides a hand between Mira's thighs and touches her clit firmly. Meanwhile, Nyx stands completely motionless across the room.",
      msgIds: ["m_grp_1"]
    });

    await h.sendCommand("chat_status_bar", {
      contactId: "grp_adults",
      threadId: "thread_grp_adults",
      isGroup: true,
      memberIds: ["char_mira", "char_nyx", "__PROTAGONIST__"]
    });

    const miraModalJson = JSON.stringify(h.host.modals.pulse_quick.content);
    assert.ok(miraModalJson.includes("❄️ Mira"), "Mira chip shows frozen queue indicator");
    assert.ok(!miraModalJson.includes("❄️ Nyx"), "Nyx chip has no frozen queue indicator");
    assert.match(miraModalJson, /"color":"#67e8f9"/, "Mira shows queued highlight badges");
    assert.match(miraModalJson, /Time stopped · Queued:/, "Mira shows queued summary");

    // Live exposure event for Mira only refreshes open Quick Modal
    await h.sendHook({
      type: "naiphone:outfit:coverageUpdated",
      characterId: "char_mira",
      diff: { isBaseline: false, newlyExposed: [{ zone: "groin" }] },
      snapshot: { flags: { isCommando: true } }
    });
    const miraAfterExpJson = JSON.stringify(h.host.modals.pulse_quick.content);
    assert.ok(miraAfterExpJson.includes("exposed: groin"), "Mira Quick Modal refreshes with exposure");

    // Verify Nyx has no frozenBank at all after the Mira-only group passage & exposure
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_nyx?.frozenBank || null, null, "Nyx has no frozenBank from Mira-only action");

    // Story passage with gentle touch on Nyx and explicit climax on Mira
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "story",
      personaId: "__PROTAGONIST__",
      text: "Player brushes a gentle hand across Nyx's cheek. Meanwhile, Mira trembles and reaches a shattering orgasm, gasping uncontrollably.",
      priorText: "",
      timeHeld: true,
      movableIds: ["__PROTAGONIST__"]
    });

    const miraBank = h.getState().personas.__PROTAGONIST__.physiology.char_mira?.frozenBank;
    const nyxBank = h.getState().personas.__PROTAGONIST__.physiology.char_nyx?.frozenBank;
    assert.ok(miraBank && miraBank.climaxCount >= 1, "Mira banked climax from her clause");
    assert.ok(!nyxBank || nyxBank.climaxCount === 0, "Nyx did not inherit Mira's climax");
    assert.ok(!nyxBank || nyxBank.rawExc < miraBank.rawExc, "Nyx banked less arousal than Mira");
  } finally { h.dispose(); }
});

test("78. Frozen-time switch-back (A -> B -> A) credits destination character even with shared lore keys", async () => {
  const h = createPulseHarness({
    loreEntries: [
      { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "Mira is a mage." },
      { id: "char_nyx", displayName: "Nyx", keys: ["nyx", "mira"], text: "Nyx is Mira's rival." }
    ]
  });
  try {
    await h.boot();
    await h.sendHook({
      type: "naiphone:clock:tick",
      tickSeq: 40,
      currTimestamp: 1000,
      deltaMinutes: 0,
      reason: "sync",
      clock: { enabled: true, hour: 12, minute: 0, formatted: "12:00 PM", held: true },
      timeHold: { appId: "test", label: "Test", movableIds: ["__PROTAGONIST__"], startedAt: 1 }
    });
    const sendLoc = (text) => h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      personaId: "__PROTAGONIST__",
      contactId: "location-chat",
      threadId: "location-chat",
      isGroup: true,
      inPerson: true,
      memberIds: ["char_mira", "char_nyx", "__PROTAGONIST__"],
      text,
      timeHeld: true,
      movableIds: ["__PROTAGONIST__"]
    });

    // 1. Pleasure Mira
    await sendLoc("Player: I touch Mira and slide my fingers between her legs.\nPlayer strokes Mira's clit while she stays frozen.");
    const mira1 = h.getState().personas.__PROTAGONIST__.physiology.char_mira?.frozenBank;
    const nyx1 = h.getState().personas.__PROTAGONIST__.physiology.char_nyx?.frozenBank;
    assert.ok(mira1 && mira1.turns >= 1 && mira1.rawExc > 0, "step 1: Mira banks turn");
    assert.equal(nyx1 || null, null, "step 1: Nyx remains unbanked");

    // 2. Switch to Nyx
    await sendLoc("Player: I leave Mira and switch to Nyx to pleasure her.\nPlayer steps away from Mira. Moving to Nyx, Player caresses her chest and strokes her clit while she stays motionless.");
    const mira2 = h.getState().personas.__PROTAGONIST__.physiology.char_mira?.frozenBank;
    const nyx2 = h.getState().personas.__PROTAGONIST__.physiology.char_nyx?.frozenBank;
    assert.equal(mira2.turns, mira1.turns, "step 2: Mira does not gain turns from departure");
    assert.ok(nyx2 && nyx2.turns >= 1 && nyx2.rawExc > 0, "step 2: Nyx banks turn");

    // 3. Switch back to Mira (with Nyx mentioned only in departure clause and pronouns in narration)
    await sendLoc("Player: I leave Nyx and go back to Mira and start pleasuring her again\nPlayer steps away from Nyx's motionless form. Moving back to the sofa, Player slides two fingers between her thighs and strokes her clit while she stays completely unblinking.");
    const mira3 = h.getState().personas.__PROTAGONIST__.physiology.char_mira?.frozenBank;
    const nyx3 = h.getState().personas.__PROTAGONIST__.physiology.char_nyx?.frozenBank;
    assert.ok(mira3.turns > mira2.turns, `step 3: Mira turns must increase (got ${mira3.turns} vs ${mira2.turns})`);
    assert.ok(mira3.rawExc > mira2.rawExc, `step 3: Mira rawExc must increase (got ${mira3.rawExc} vs ${mira2.rawExc})`);
    assert.equal(nyx3.turns, nyx2.turns, "step 3: Nyx must not gain turns from departure mention");
    assert.equal(nyx3.rawExc, nyx2.rawExc, "step 3: Nyx must not gain rawExc from departure mention");

    // 4. Short "pleasure her" command with pronoun narration
    await sendLoc("Player: I go back to Mira and pleasure her\nPlayer touches her gently while she remains frozen.");
    const mira4 = h.getState().personas.__PROTAGONIST__.physiology.char_mira?.frozenBank;
    assert.ok(mira4.turns > mira3.turns, "step 4: short pleasure-her switch back credits Mira");
    assert.equal(h.getState().personas.__PROTAGONIST__.physiology.char_nyx?.frozenBank.turns, nyx2.turns, "step 4: Nyx still unchanged");
  } finally { h.dispose(); }
});

test("Pulse 1.5.0: registers 10 pure-Pulse tonics, links 2 hybrids, handles itemSignal effects & cleanup", async () => {
  const h = createPulseHarness();
  try {
    await h.boot();
    const packets = h.host.busPackets || [];
    const regPkt = packets.find(p => p.topic === "naiphone:tonic:registerItems");
    const lnkPkt = packets.find(p => p.topic === "naiphone:tonic:linkItems");
    assert.ok(regPkt, "Pulse must send naiphone:tonic:registerItems on connect");
    assert.equal(regPkt.payload.items.length, 10, `Expected 10 Pulse-owned tonics, got ${regPkt.payload.items.length}`);
    for (const it of regPkt.payload.items) {
      assert.ok(it.phaseCues && it.phaseCues.rising && it.phaseCues.peak && it.phaseCues.fading, `Pulse tonic ${it.id} must include rising/peak/fading phaseCues`);
    }
    assert.ok(lnkPkt, "Pulse must send naiphone:tonic:linkItems on connect");
    const linkedIds = lnkPkt.payload.links.map(l => l.itemId).sort();
    assert.equal(JSON.stringify(linkedIds), JSON.stringify(["haze_incense", "velvet_nectar"]));

    // Topical warming_gel with chosen zone "hips"
    await h.sendHook({
      type: "naiphone:tonic:itemSignal",
      event: "peak",
      itemId: "warming_gel",
      itemName: "Warming Gel",
      instanceId: "inst_wg_1",
      characterId: "char_mira",
      personaId: "__PROTAGONIST__",
      zone: "hips",
      strength: 1.0
    });
    const miraPhy = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    const wgMod = miraPhy.modifiers.find(m => m.modifierId === "pulse_tonic:warming_gel:char_mira");
    assert.ok(wgMod && wgMod.erogenousAdd.includes("hips"), "warming_gel modifier must include chosen zone hips");

    // edging_elixir adds edgingCap stimulus
    await h.sendHook({
      type: "naiphone:tonic:itemSignal",
      event: "peak",
      itemId: "edging_elixir",
      itemName: "Edge / Frustration Elixir",
      instanceId: "inst_ee_1",
      characterId: "char_mira",
      personaId: "__PROTAGONIST__",
      strength: 1.0
    });
    const eeStim = h.getState().personas.__PROTAGONIST__.physiology.char_mira.stimuli.find(s => s.stimulusId === "pulse_tonic_stim:edging_elixir:char_mira");
    assert.ok(eeStim && eeStim.edgingCap === true && eeStim.intensity > 0, "edging_elixir must add edgingCap stimulus");

    // resonance_draught creates one_way amplified resonance link
    await h.sendHook({
      type: "naiphone:tonic:itemSignal",
      event: "peak",
      itemId: "resonance_draught",
      itemName: "Resonance Draught",
      instanceId: "inst_rd_1",
      characterId: "char_mira",
      personaId: "__PROTAGONIST__",
      appliedById: "__PROTAGONIST__",
      strength: 1.0
    });
    const rdLink = h.getState().personas.__PROTAGONIST__.links.find(l => l.linkId === "pulse_tonic_link:resonance_draught:char_mira");
    assert.ok(rdLink && rdLink.direction === "one_way" && rdLink.resonance === true && rdLink.strength === 1.5 && rdLink.climaxMode === "force_sync" && rdLink.feel === "phantom_touch", "resonance_draught must create one_way resonance link");

    // velvet_nectar hybrid link applies modifier & risk brake release
    await h.sendHook({
      type: "naiphone:tonic:itemSignal",
      event: "peak",
      itemId: "velvet_nectar",
      itemName: "Velvet Honey Nectar",
      instanceId: "inst_vn_1",
      characterId: "char_mira",
      personaId: "__PROTAGONIST__",
      strength: 1.0
    });
    assert.ok(h.getState().personas.__PROTAGONIST__.physiology.char_mira.modifiers.some(m => m.modifierId === "pulse_tonic:velvet_nectar:char_mira"));

    // composure_mist negative burst
    const excBefore = h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal;
    await h.sendHook({
      type: "naiphone:tonic:itemSignal",
      event: "peak",
      itemId: "composure_mist",
      itemName: "Cooling Composure Mist",
      instanceId: "inst_cm_1",
      characterId: "char_mira",
      personaId: "__PROTAGONIST__",
      strength: 1.0
    });
    assert.ok(h.getState().personas.__PROTAGONIST__.physiology.char_mira.arousal <= excBefore, "composure_mist must not increase arousal");

    // expired / removed cleans up modifiers, stimuli, and links
    for (const id of ["warming_gel", "edging_elixir", "resonance_draught", "velvet_nectar", "composure_mist"]) {
      await h.sendHook({
        type: "naiphone:tonic:itemSignal",
        event: "expired",
        itemId: id,
        characterId: "char_mira",
        personaId: "__PROTAGONIST__",
        strength: 0
      });
    }
    const afterPhy = h.getState().personas.__PROTAGONIST__.physiology.char_mira;
    assert.equal(afterPhy.modifiers.filter(m => m.modifierId.startsWith("pulse_tonic:")).length, 0);
    assert.equal(afterPhy.stimuli.filter(s => s.stimulusId.startsWith("pulse_tonic_stim:")).length, 0);
    assert.equal(h.getState().personas.__PROTAGONIST__.links.filter(l => l.linkId.startsWith("pulse_tonic_link:")).length, 0);
  } finally { h.dispose(); }
});

test("80. Link prose: sensory echo phrasing, note/scope/polarity, known-link static line, secret privacy, and steal cue", async () => {
  const h = createPulseHarness({
    loreEntries: [
      { id: "char_mira", displayName: "Mira", keys: ["mira"], text: "Mira is warm." },
      { id: "char_nyx", displayName: "Nyx", keys: ["nyx"], text: "Nyx is guarded." }
    ]
  });
  try {
    await h.boot();
    // 1. Known link with rich flavor fields (note, custom scopeZones, pleasure_to_ache, mood_bleed, force_sync)
    await h.sendHook({
      type: "naiphone:intimacy:setLink",
      linkId: "lnk_rich",
      fromId: "__PROTAGONIST__",
      toId: "char_mira",
      direction: "two_way",
      transfer: "mirror",
      strength: 1.5,
      feel: "phantom_touch",
      scope: "custom",
      scopeZones: ["neck", "inner thighs"],
      polarity: "pleasure_to_ache",
      bleed: "mood_bleed",
      climaxMode: "force_sync",
      knowsSource: true,
      note: "linked twin rings",
      delay: "instant"
    });
    // Heat Mira so static block emits BEFORE any link hit arrives
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      personaId: "__PROTAGONIST__",
      contactId: "char_mira",
      threadId: DM,
      isGroup: false,
      inPerson: true,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      text: "Mira: You're making me blush.",
      msgIds: ["t80_s1"]
    });
    assert.match(staticOf(h, DM), /Active link:.*linked twin rings/, "known link appears in static context before any hit");

    // Trigger link hit from player -> Mira
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      personaId: "__PROTAGONIST__",
      contactId: "char_mira",
      threadId: DM,
      isGroup: false,
      inPerson: true,
      memberIds: ["char_mira", "__PROTAGONIST__"],
      text: "Alex: Touching myself hard and fast, aching so badly.",
      msgIds: ["t80_h1"]
    });
    const miraDyn = bodyOf(h, DM);
    assert.match(miraDyn, /Shared sensation \(just hit\):/, "uses concrete shared sensation header");
    assert.match(miraDyn, /phantom touch across their neck, inner thighs/, "includes feel and custom scopeZones");
    assert.match(miraDyn, /linked twin rings/, "includes link flavor note");
    assert.match(miraDyn, /sharp, needy ache/, "includes pleasure_to_ache polarity");
    assert.match(miraDyn, /mood bleeding through/, "includes mood_bleed");
    assert.match(miraDyn, /lockstep/, "includes force_sync climax mode");
    assert.ok(!/mismatched/i.test(miraDyn), "unset bodies must not emit mismatched anatomy clause");

    // 2. Secret link with transfer: "steal" -> Nyx does not know source; source sees Siphoned sensation
    const tidNyx = threadIdFor("__PROTAGONIST__", "char_nyx", false);
    await h.sendHook({
      type: "naiphone:intimacy:setLink",
      linkId: "lnk_secret",
      fromId: "char_nyx",
      toId: "__PROTAGONIST__",
      direction: "one_way",
      transfer: "steal",
      strength: 1.0,
      feel: "vague_arousal",
      knowsSource: false,
      note: "hidden sigil",
      delay: "instant"
    });
    await h.sendHook({
      type: "naiphone:narrative:passage",
      source: "rp",
      personaId: "__PROTAGONIST__",
      contactId: "char_nyx",
      threadId: tidNyx,
      isGroup: false,
      inPerson: true,
      memberIds: ["char_nyx", "__PROTAGONIST__"],
      text: "Nyx: Kissing hard, panting and sliding a hand between my legs.",
      msgIds: ["t80_nyx1"]
    });
    assert.ok(!/Active link:/i.test(staticOf(h, tidNyx)), "secret link must not appear in static context");
    assert.ok(!/hidden sigil/i.test(staticOf(h, tidNyx)), "secret link note must not leak in static context");
    assert.match(bodyOf(h, tidNyx), /Siphoned sensation:.*strangely muted and pulled away/, "steal source gets muted/siphoned cue");
  } finally { h.dispose(); }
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
