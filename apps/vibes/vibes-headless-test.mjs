// Headless test suite for Vibes (apps/vibes/NAIPhone-ExtApp-Vibes.naiscript)
// Run with: node apps/vibes/vibes-headless-test.mjs

import fs from "fs";
import path from "path";
import vm from "vm";
import assert from "assert/strict";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { transform } = require("sucrase");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VIBES_PATH = path.join(__dirname, "NAIPhone-ExtApp-Vibes.naiscript");
const rawScript = fs.readFileSync(VIBES_PATH, "utf8");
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

// NovelAI refuses a whole screen when one part has an unknown field.
const INPUT_FIELDS = {
  numberInput: ["label", "fieldKey", "initialValue", "placeholder", "disabled", "immediate", "changeActionId", "submitActionId", "changePayload", "style", "id", "kind"],
  sliderInput: ["label", "fieldKey", "initialValue", "min", "max", "step", "disabled", "immediate", "changeActionId", "changePayload", "payload", "style", "id", "kind"]
};
function checkUi(node) {
  if (!node || typeof node !== "object") return;
  const allowed = INPUT_FIELDS[node.kind];
  if (allowed) for (const k of Object.keys(node)) assert.ok(allowed.includes(k), `${node.kind} has the field ${k}`);
  // Without immediate the change action never arrives.
  if (node.kind === "sliderInput" && node.changeActionId) assert.equal(node.immediate, true);
  if (Array.isArray(node.content)) node.content.forEach(checkUi);
}
function buttons(node, out = []) {
  if (!node) return out;
  if (node.kind === "button") out.push(node);
  if (Array.isArray(node.content)) node.content.forEach(c => buttons(c, out));
  return out;
}
function field(node, key) {
  if (!node) return null;
  if (node.fieldKey === key) return node;
  for (const c of Array.isArray(node.content) ? node.content : []) { const f = field(c, key); if (f) return f; }
  return null;
}

function threadIdFor(personaId, contactId, isGroup) {
  return isGroup ? contactId : [personaId, contactId].sort().join("_");
}

function createVibesHarness(opts = {}) {
  const hostState = {
    apiVersion: opts.apiVersion || "1.13",
    adultContentEnabled: opts.adultContentEnabled !== undefined ? opts.adultContentEnabled : true,
    persona: opts.persona || { personaId: "__PROTAGONIST__", displayName: "Alex" },
    contacts: opts.contacts ? JSON.parse(JSON.stringify(opts.contacts)) : [
      { lorebookId: "char_mira", displayName: "Mira", isGroup: false, inContacts: true },
      { lorebookId: "char_nora", displayName: "Nora", isGroup: false, inContacts: true },
      { lorebookId: "char_kid", displayName: "Toby", isGroup: false, inContacts: true },
      { lorebookId: "grp_adults", displayName: "Adults Group", isGroup: true, memberIds: ["__PROTAGONIST__", "char_mira", "char_nora"] },
      { lorebookId: "grp_mixed", displayName: "Mixed Group", isGroup: true, memberIds: ["__PROTAGONIST__", "char_mira", "char_kid"] },
      { lorebookId: "location-chat", displayName: "Location Chat", isGroup: true, memberIds: ["__PROTAGONIST__", "char_mira", "char_nora"] }
    ],
    adultMap: opts.adultMap ? { ...opts.adultMap } : {
      __PROTAGONIST__: true,
      persona_b: true,
      char_mira: true,
      char_nora: true,
      char_kid: false
    },
    clock: opts.clock ? { ...opts.clock } : { enabled: true, hour: 12, minute: 0, formatted: "12:00", currTimestamp: 1000 },
    budgetReply: opts.budgetReply !== undefined ? opts.budgetReply : JSON.stringify({ accepted: true, reply: "Okay, fine." }),
    manifest: null,
    contextSlots: {},
    chatButton: null,
    lastRender: null,
    modals: {},
    modalUpdates: [],
    banners: [],
    thread: [],
    instructions: {},
    generateCalls: [],
    contextLog: [],
    ready: [],
    broadcasts: [],
    drafts: {},
    inits: {},
    permissionAsks: [],
    lorebookEdit: opts.lorebookEdit,
    grant: true,
    loreEntries: opts.loreEntries ? JSON.parse(JSON.stringify(opts.loreEntries)) : [],
    locations: opts.locations ? JSON.parse(JSON.stringify(opts.locations)) : {},
    wardrobes: opts.wardrobes ? JSON.parse(JSON.stringify(opts.wardrobes)) : {},
    outfits: opts.outfits ? JSON.parse(JSON.stringify(opts.outfits)) : {},
    relationshipLines: opts.relationshipLines || [],
    outfitAdds: [],
    outfitRemoves: [],
    addOutfitFallback: opts.addOutfitFallback === true,
    visualTags: null,
    visualTagsLog: [],
    generationBusy: false,
    clockReply: opts.clockReply,
    appendedMessages: [],
    appendAdded: 1,
    roleplaySent: [],
    roleplayError: null
  };

  const storyStorage = new Map();
  const historyStorage = new Map();
  const hooks = new Map();
  let appListener = null;
  let timerSeq = 1;
  const activeTimers = new Map();

  if (opts.initialState) storyStorage.set("vibes_state_v1", JSON.stringify(opts.initialState));
  if (opts.initialHistoryHashes) historyStorage.set("vibes_passages_v1", opts.initialHistoryHashes.slice());

  function deliver(fromId, payload) {
    if (appListener) appListener(fromId, payload);
  }

  // A small copy of the rule for typed values in src/external-apps/registry-ui.ts: a redraw gives a number or
  // a checkbox its initialValue again. Text stays only with keepTyped and the same initialValue as before.
  function drawFields(node) {
    if (!node || typeof node !== "object") return;
    const k = node.fieldKey;
    if (k && node.initialValue !== undefined) {
      const isText = node.kind === "textInput" || node.kind === "multilineTextInput";
      const kept = isText && node.keepTyped === true && hostState.inits[k] === node.initialValue && typeof hostState.drafts[k] === "string";
      if (isText && node.keepTyped === true) hostState.inits[k] = node.initialValue;
      if (!kept) hostState.drafts[k] = node.initialValue;
    }
    if (Array.isArray(node.content)) node.content.forEach(drawFields);
  }

  function handleAppMessage(fromId, msg) {
    if (!msg || typeof msg !== "object") return;
    hostState.broadcasts.push(msg);
    const t = String(msg.type || "");
    if (t === "host:discover") {
      deliver("naiphone-core", {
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
      deliver("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:registered",
        appId: msg.manifest.appId,
        hostScriptId: "naiphone-core"
      });
      return;
    }
    if (t === "app:render") {
      checkUi(msg.root);
      hostState.lastRender = msg;
      hostState.drafts = msg.resetDrafts === true ? { ...(msg.initialDrafts || {}) } : Object.assign(hostState.drafts, msg.initialDrafts || {});
      if (msg.resetDrafts === true) hostState.inits = {};
      drawFields(msg.root);
      return;
    }
    if (t === "app:open-modal" || t === "app:update-modal") {
      checkUi({ content: msg.content });
      hostState.modals[msg.modalId || "default"] = msg;
      if (t === "app:update-modal") hostState.modalUpdates.push(msg);
      return;
    }
    if (t === "app:close-modal") {
      delete hostState.modals[msg.modalId || "default"];
      return;
    }
    if (t === "app:set-context") {
      hostState.contextSlots[msg.slot || "default"] = msg;
      hostState.contextLog.push(msg);
      return;
    }
    if (t === "app:set-chat-button") {
      hostState.chatButton = msg;
      return;
    }
    if (t === "app:set-character-visual-tags") {
      hostState.visualTags = msg;
      hostState.visualTagsLog.push(msg);
      return;
    }
    if (t === "naiphone:clock:getState") {
      if (hostState.clockReply === false) return;
      deliver("naiphone-core", { type: "naiphone:clock:tick", requestId: msg.requestId, currTimestamp: hostState.clock.currTimestamp, deltaMinutes: 0, reason: "sync", clock: { enabled: hostState.clock.enabled !== false } });
      return;
    }
    if (t === "naiphone:thread:replyRewriteReady") {
      hostState.ready.push(msg.requestId);
      return;
    }
    if (t === "rpc:request") {
      const reply = (ok, result, error) => deliver("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "rpc:response",
        requestId: msg.requestId,
        ok,
        result,
        error
      });
      const m = msg.method;
      const p = msg.params || {};
      if (m === "getHostInfo") {
        reply(true, { apiVersion: hostState.apiVersion, adultContentEnabled: hostState.adultContentEnabled, clock: hostState.clock });
      } else if (m === "getPersona") {
        reply(true, hostState.persona);
      } else if (m === "getContacts") {
        reply(true, hostState.contacts);
      } else if (m === "isAdult") {
        if (Array.isArray(p.contactIds)) {
          const results = {};
          for (const id of p.contactIds) results[id] = hostState.adultMap[id] === true;
          reply(true, { results });
        } else {
          reply(true, { contactId: p.contactId, isAdult: hostState.adultMap[p.contactId] === true });
        }
      } else if (m === "registerLlmInstructions") {
        assert.ok(p.categoryFilters.every(f => f && f.id && f.emoji));
        assert.ok(!Array.isArray(p.instructions));
        for (const k of Object.keys(p.instructions)) {
          assert.ok(Array.isArray(p.instructions[k].filter) && p.instructions[k].default);
          hostState.instructions[k] = p.instructions[k].default;
        }
        reply(true, { ok: true });
      } else if (m === "getLlmInstruction") {
        const tpl = hostState.instructions[p.key] || "";
        reply(true, { text: tpl.replace(/\$\{([A-Z_]+)\}/g, (x, k) => (p.vars && p.vars[k] !== undefined ? p.vars[k] : x)) });
      } else if (m === "getRecentThreadMessages") {
        reply(true, { threadId: threadIdFor(hostState.persona.personaId, p.contactId, false), messages: hostState.thread });
      } else if (m === "notifyBanner") {
        hostState.banners.push(p.label || "");
        reply(true, { ok: true });
      } else if (m === "budgetGenerate") {
        hostState.generateCalls.push(p);
        const badParam = Object.keys(p.params || {}).find(k => ["max_tokens", "temperature", "top_p", "top_k", "min_p", "stop", "model"].indexOf(k) < 0);
        if (badParam) reply(false, null, "Unrecognized key: " + badParam);
        else if (hostState.budgetReply instanceof Error) reply(false, null, hostState.budgetReply.message);
        else if (typeof hostState.beforeBudgetReply === "function") {
          Promise.resolve(hostState.beforeBudgetReply(p)).then(() => reply(true, { text: hostState.budgetReply }));
        }
        else reply(true, { text: hostState.budgetReply });
      } else if (m === "getLorebookEntries") {
        reply(true, { entries: hostState.loreEntries });
      } else if (m === "getEffectiveLocation") {
        reply(true, hostState.locations[p.characterId] || { source: "base", locationId: "", locationName: "", areaName: "", placeCategory: "", isPublic: false, locationProvider: { running: false } });
      } else if (m === "getOutfitStack") {
        const eff = hostState.outfits[p.characterId];
        reply(true, { characterId: p.characterId, effective: eff || { source: "base", v5Tags: "", proseSummary: "" }, layers: [] });
      } else if (m === "getRoleplayContextBundle") {
        reply(true, { relationshipLines: hostState.relationshipLines });
      } else if (m === "getWardrobe") {
        reply(true, hostState.wardrobes[p.characterId] || { worn: [], items: [] });
      } else if (m === "addOutfitItem") {
        hostState.outfitAdds.push(p);
        reply(true, { ok: true, fallback: hostState.addOutfitFallback });
      } else if (m === "removeOutfitItem") {
        hostState.outfitRemoves.push(p);
        reply(true, { ok: true });
      } else if (m === "isGenerationBusy") {
        reply(true, { busy: hostState.generationBusy === true });
      } else if (m === "appendThreadMessages") {
        hostState.appendedMessages.push(p);
        reply(true, { added: hostState.appendAdded });
      } else if (m === "sendThreadRoleplay") {
        if (hostState.roleplayError) {
          reply(false, null, hostState.roleplayError);
        } else {
          hostState.roleplaySent.push(p);
          reply(true, { msgId: "rp_" + hostState.roleplaySent.length, triggered: p.triggerReply !== false });
        }
      } else {
        reply(true, { ok: true });
      }
    }
  }

  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Promise,
    Map,
    Set,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    api: {
      v1: {
        script: { id: "naiphone-ext-vibes" },
        storyStorage: {
          get: async (k) => storyStorage.get(k),
          set: async (k, v) => { storyStorage.set(k, v); }
        },
        historyStorage: {
          get: async (k) => historyStorage.get(k),
          set: async (k, v) => { historyStorage.set(k, v); }
        },
        permissions: {
          has: async () => hostState.lorebookEdit !== false,
          request: async (name) => { hostState.permissionAsks.push(name); return hostState.lorebookEdit = hostState.grant !== false; }
        },
        lorebook: {
          entries: async () => hostState.loreEntries,
          createEntry: async (e) => {
            const rec = { id: `lb_${hostState.loreEntries.length + 1}`, ...e };
            hostState.loreEntries.push(rec);
            return rec;
          },
          updateEntry: async (id, patch) => {
            const hit = hostState.loreEntries.find(x => x.id === id);
            if (hit) Object.assign(hit, patch);
          }
        },
        messaging: {
          onMessage: (fn) => { appListener = fn; },
          broadcast: async (payload) => { handleAppMessage("naiphone-ext-vibes", payload); },
          send: async (_target, payload) => { handleAppMessage("naiphone-ext-vibes", payload); }
        },
        timers: {
          // Only the short waits run. The long ones are time limits for RPC answers.
          setTimeout: async (fn, ms) => {
            if (ms <= 500) setImmediate(fn);
            const id = timerSeq++;
            activeTimers.set(id, true);
            return id;
          },
          clearTimeout: async (id) => { activeTimers.delete(id); }
        },
        hooks: {
          register: (name, fn) => { hooks.set(name, fn); }
        },
        log: () => {},
        error: () => {}
      }
    }
  };

  vm.runInNewContext(transpiledCode, sandbox, { filename: "NAIPhone-ExtApp-Vibes.naiscript" });

  async function flush(n = 8) {
    for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r));
  }

  return {
    hostState,
    storyStorage,
    historyStorage,
    flush,
    async boot() {
      const fn = hooks.get("onScriptsLoaded");
      if (fn) await fn();
      await flush(12);
    },
    async open(reason = "launch", params) {
      deliver("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:open",
        appId: "vibes",
        reason,
        params,
        context: { adultContentEnabled: hostState.adultContentEnabled }
      });
      await flush(12);
    },
    async action(actionId, payload = {}, drafts = {}, value, modalId) {
      deliver("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:event",
        appId: "vibes",
        actionId,
        eventKind: "click",
        payload,
        drafts,
        value,
        modalId
      });
      await flush(12);
    },
    // Type in a field of the screen, tap one of its buttons, or press Enter, with the drafts of the host.
    type(key, value) {
      assert.ok(field(hostState.lastRender.root, key), `no field ${key}`);
      hostState.drafts[key] = value;
    },
    async tap(actionId, text) {
      const b = buttons(hostState.lastRender.root).find(x => x.actionId === actionId && (text === undefined || x.text === text));
      assert.ok(b && !b.disabled, `no button ${actionId} ${text || ""}`);
      await this.action(actionId, b.payload, { ...hostState.drafts });
    },
    async enter(key) {
      const f = field(hostState.lastRender.root, key);
      assert.ok(f && f.submitActionId, `Enter does nothing in ${key}`);
      await this.action(f.submitActionId, f.payload || {}, { ...hostState.drafts });
    },
    async command(command, params = {}) {
      deliver("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "app:command",
        appId: "vibes",
        command,
        params,
        context: { adultContentEnabled: hostState.adultContentEnabled }
      });
      await flush(12);
    },
    async adultChanged(enabled) {
      hostState.adultContentEnabled = enabled;
      deliver("naiphone-core", {
        protocol: "naiphone-ext/1.0",
        apiVersion: hostState.apiVersion,
        type: "host:adult-changed",
        adultContentEnabled: enabled
      });
      await flush(12);
    },
    async tick(currTimestamp, deltaMinutes = 0, enabled = true, reason = "manual_advance") {
      hostState.clock.enabled = enabled;
      hostState.clock.currTimestamp = currTimestamp;
      deliver("naiphone-core", {
        type: "naiphone:clock:tick",
        currTimestamp,
        deltaMinutes,
        reason,
        clock: { enabled }
      });
      await flush(12);
    },
    async passage(msg) {
      deliver("naiphone-core", { type: "naiphone:narrative:passage", ...msg });
      await flush(12);
    },
    async hook(name) {
      await hooks.get(name)();
      await flush(12);
    },
    async replyRewrite(msg) {
      deliver("naiphone-core", { type: "naiphone:thread:replyRewrite", ...msg });
      await flush(12);
    },
    async hostRestart() {
      deliver("naiphone-core", { protocol: "naiphone-ext/1.0", apiVersion: hostState.apiVersion, type: "host:ready", hostScriptId: "naiphone-core", adultContentEnabled: hostState.adultContentEnabled });
      await flush(30);
    },
    async backgroundTick(probabilityFactor = 1, hostCtx = { adultContentEnabled: hostState.adultContentEnabled }) {
      deliver("naiphone-core", { protocol: "naiphone-ext/1.0", type: "app:background-tick", appId: "vibes", probabilityFactor, context: hostCtx });
      await flush(30);
    },
    async deliver(fromId, payload) {
      deliver(fromId, { protocol: "naiphone-ext/1.0", ...payload });
      await flush(20);
    },
    getHashes() {
      return (historyStorage.get("vibes_passages_v1") || []).slice();
    },
    setHashes(arr) {
      historyStorage.set("vibes_passages_v1", arr.slice());
    },
    async navigate() {
      await hooks.get("onHistoryNavigated")();
      await flush(20);
    },
    dev(name) {
      const p = this.getState().personas[hostState.persona.personaId];
      return Object.values(p.devices).find(d => d.name === name);
    },
    async addToy(name, wearer, drafts = {}, level = 0, holder) {
      await this.action("dev_new");
      if (holder !== undefined) await this.action("dev_pick_ctrl", { controllerId: holder });
      await this.action("dev_save", {}, { dev_name: name, dev_wearer: wearer, dev_arch: "egg", dev_noise: "whisper", dev_power_max: 100, ...drafts });
      const id = this.dev(name).deviceId;
      await this.action("dev_toggle_equip", { deviceId: id });
      if (level) await this.action("dev_preset", { deviceId: id, value: level });
      return id;
    },
    async messagesRemoved(msg) {
      deliver("naiphone-core", { type: "naiphone:thread:messagesRemoved", ...msg });
      await flush(12);
    },
    getState() {
      const raw = storyStorage.get("vibes_state_v1");
      return raw ? JSON.parse(raw) : null;
    },
    getCtx() {
      return hostState.contextSlots.vibes_live;
    }
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS ${name}`);
}

await test("1. Manifest registration and persona lock screen", async () => {
  const h = createVibesHarness({ adultMap: { __PROTAGONIST__: false, char_mira: true } });
  await h.boot();
  assert.equal(h.hostState.manifest.appId, "vibes");
  assert.equal(h.hostState.manifest.adultOnly, true);
  assert.equal(h.hostState.manifest.version, "1.8.1");
  assert.equal(h.hostState.manifest.hasBackgroundActivity, true);
  await h.open();
  const txt = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(txt.includes("Set an age of 18 or more"));
  assert.equal(h.getCtx().enabled, false);
});

await test("2. Add, equip with consent (accept/refuse/limit), zone swap, and max 3 cap", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();

  // Save hard limit on Mira
  await h.action("nav", { screen: "profile" });
  await h.action("prof_pick", { contactId: "char_mira" });
  await h.action("prof_pick_field", { field: "wearAttitude", value: "enjoys" });
  await h.action("prof_pick_field", { field: "reaction", value: "flustered" });
  await h.action("prof_save", {}, { prof_limits: "plug, rear" });

  // Add egg for Mira -> consent accepts
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Rose Egg", dev_wearer: "char_mira", dev_arch: "egg", dev_noise: "whisper", dev_power_max: 100 });
  let p = h.getState().personas.__PROTAGONIST__;
  const eggId = Object.keys(p.devices)[0];
  await h.action("dev_toggle_equip", { deviceId: eggId });
  assert.equal(h.getState().personas.__PROTAGONIST__.devices[eggId].equipped, true);

  // Add plug for Mira -> auto-refused due to limit
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Rear Plug", dev_wearer: "char_mira", dev_arch: "plug", dev_noise: "whisper", dev_power_max: 100 });
  p = h.getState().personas.__PROTAGONIST__;
  const plugId = Object.keys(p.devices).find(k => k !== eggId);
  await h.action("dev_toggle_equip", { deviceId: plugId });
  assert.equal(h.getState().personas.__PROTAGONIST__.devices[plugId].equipped, false);
  const txt = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(txt.includes("hard limit"));

  // Add wearable_dual (same zone: internal) -> swaps out egg
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Dual Vibe", dev_wearer: "char_mira", dev_arch: "wearable_dual", dev_noise: "standard", dev_power_max: 100 });
  p = h.getState().personas.__PROTAGONIST__;
  const dualId = Object.keys(p.devices).find(k => k !== eggId && k !== plugId);
  await h.action("dev_toggle_equip", { deviceId: dualId });
  p = h.getState().personas.__PROTAGONIST__;
  assert.equal(p.devices[dualId].equipped, true);
  assert.equal(p.devices[eggId].equipped, false);
});

await test("3. Audible risk rounding (39 * 0.65 = 25.35 -> silent), Zap, Tease Cut, Stop All", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Whisper Egg", dev_wearer: "char_mira", dev_arch: "egg", dev_noise: "whisper", dev_power_max: 100 });
  const devId = Object.keys(h.getState().personas.__PROTAGONIST__.devices)[0];
  await h.action("dev_toggle_equip", { deviceId: devId });
  await h.action("dev_slider", { deviceId: devId }, {}, 39);
  assert.equal(h.getState().personas.__PROTAGONIST__.devices[devId].audibleRisk, "silent");

  // Quick Zap drains 1% battery and sets pendingZap
  await h.action("dev_zap", { deviceId: devId });
  let s = h.getState();
  assert.equal(s.personas.__PROTAGONIST__.devices[devId].battery, 99);
  assert.equal(s.personas.__PROTAGONIST__.sessions[devId].pendingZap, true);
  assert.ok(h.getCtx().body.includes("sudden sharp zap"));

  // Verify STOP ALL revokes a non-player contact controller
  const h2 = createVibesHarness({
    initialState: {
      ...h.getState(),
      personas: {
        __PROTAGONIST__: {
          ...h.getState().personas.__PROTAGONIST__,
          devices: {
            [devId]: {
              ...h.getState().personas.__PROTAGONIST__.devices[devId],
              controllerId: "char_nora",
              intensity: 65
            }
          }
        }
      }
    }
  });
  await h2.boot();
  await h2.open();
  await h2.action("stop_all");
  const after = h2.getState().personas.__PROTAGONIST__.devices[devId];
  assert.equal(after.intensity, 0);
  assert.equal(after.controllerId, null);
  assert.equal(after.lastManualStopEpoch, after.controlEpoch);
});

await test("4. Hook B clock: sync rollback via lastClockTs, phone<->real flip, >=120m shutoff", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Egg", dev_wearer: "char_mira", dev_arch: "egg", dev_noise: "whisper", dev_power_max: 100 });
  const devId = Object.keys(h.getState().personas.__PROTAGONIST__.devices)[0];
  await h.action("dev_toggle_equip", { deviceId: devId });
  await h.action("dev_preset", { deviceId: devId, value: 65 });

  await h.tick(1000, 0, true, "sync");
  await h.tick(1030, 30, true, "manual_advance");
  const battAfter30 = h.getState().personas.__PROTAGONIST__.devices[devId].battery;
  assert.ok(battAfter30 < 100);

  // Undo sends sync with deltaMinutes: 0 and smaller currTimestamp -> no negative drain
  await h.tick(1010, 0, true, "sync");
  assert.equal(h.getState().personas.__PROTAGONIST__.devices[devId].battery, battAfter30);

  // Flip phone clock off -> switches to real mode cleanly
  await h.tick(1010, 0, false, "sync");
  assert.equal(h.getState().clockMode, "real");

  // Flip back on & test large forward jump >= 120 -> shuts off running motor
  await h.tick(1010, 0, true, "sync");
  await h.tick(1200, 190, true, "manual_advance");
  assert.equal(h.getState().personas.__PROTAGONIST__.devices[devId].intensity, 0);
});

await test("5. Standalone context: sections, threadSections, empty sharedBody, mixed group suppressed", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Rose Egg", dev_wearer: "char_mira", dev_arch: "egg", dev_noise: "standard", dev_power_max: 100 });
  const devId = Object.keys(h.getState().personas.__PROTAGONIST__.devices)[0];
  await h.action("dev_toggle_equip", { deviceId: devId });
  await h.action("dev_preset", { deviceId: devId, value: 65 });

  const ctx = h.getCtx();
  assert.equal(ctx.slot, "vibes_live");
  assert.equal(ctx.sharedBody, "");
  assert.ok(ctx.sections.some(s => s.characterId === "char_mira"));
  const miraTid = threadIdFor("__PROTAGONIST__", "char_mira", false);
  const mixedTid = "grp_mixed";
  const adultGrpTid = "grp_adults";
  assert.ok(ctx.threadSections.some(s => s.threadId === miraTid));
  assert.ok(ctx.threadSections.some(s => s.threadId === adultGrpTid));
  assert.ok(!ctx.threadSections.some(s => s.threadId === mixedTid));
});

await test("6. Split undo never restarts toy after manual Stop All", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Egg", dev_wearer: "char_mira", dev_arch: "egg", dev_noise: "whisper", dev_power_max: 100 });
  const devId = Object.keys(h.getState().personas.__PROTAGONIST__.devices)[0];
  await h.action("dev_toggle_equip", { deviceId: devId });
  await h.action("dev_preset", { deviceId: devId, value: 40 });

  // Passage turns it up from 40 -> 60
  await h.passage({
    source: "texting",
    text: "Alex: I turn it up.",
    threadId: threadIdFor("__PROTAGONIST__", "char_mira", false),
    msgIds: ["m1"],
    memberIds: ["__PROTAGONIST__", "char_mira"],
    inPerson: false
  });
  assert.equal(h.getState().personas.__PROTAGONIST__.devices[devId].intensity, 60);

  // Player hits STOP ALL
  await h.action("stop_all");
  assert.equal(h.getState().personas.__PROTAGONIST__.devices[devId].intensity, 0);

  // Remove m1 -> rollback MUST NOT raise intensity back to 40
  await h.messagesRemoved({ threadId: threadIdFor("__PROTAGONIST__", "char_mira", false), msgIds: ["m1"], reason: "delete" });
  assert.equal(h.getState().personas.__PROTAGONIST__.devices[devId].intensity, 0);
});

await test("7. adult-changed stops motors, clears context, and disables chat button", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("set_chat_btn", { mode: "modal" });
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Egg", dev_wearer: "char_mira", dev_arch: "egg", dev_noise: "whisper", dev_power_max: 100 });
  const devId = Object.keys(h.getState().personas.__PROTAGONIST__.devices)[0];
  await h.action("dev_toggle_equip", { deviceId: devId });
  await h.action("dev_preset", { deviceId: devId, value: 65 });
  assert.equal(h.hostState.chatButton.enabled, true);

  await h.adultChanged(false);
  assert.equal(h.getState().personas.__PROTAGONIST__.devices[devId].intensity, 0);
  assert.equal(h.getCtx().enabled, false);
  assert.equal(h.hostState.chatButton.enabled, false);
});

await test("8. Quick Remote Modal empty state and mute toggle", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const tid = threadIdFor("__PROTAGONIST__", "char_nora", false);
  await h.command("chat_status_bar", { contactId: "char_nora", threadId: tid, isGroup: false, memberIds: ["__PROTAGONIST__", "char_nora"] });
  const modal = h.hostState.modals.vibes_quick;
  assert.ok(modal);
  assert.ok(collectText({ content: modal.content }).join(" ").includes("Add a toy for Nora"));
  await h.action("modal_toggle_mute", { threadId: tid });
  assert.ok(h.getState().personas.__PROTAGONIST__.mutedThreads.includes(tid));
});

const ME = "__PROTAGONIST__";
const TID = threadIdFor(ME, "char_mira", false);
const chat = (lines, extra = {}) => ({
  source: "texting",
  text: lines.map(l => l.text).join("\n"),
  threadId: TID,
  msgIds: lines.map(l => l.msgId),
  memberIds: [ME, "char_mira"],
  inPerson: false,
  messages: lines,
  ...extra
});

await test("9. Device form draws, keeps typed values, and sets wearer, holder and power limit", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("dev_new");
  assert.ok(field(h.hostState.lastRender.root, "dev_power_max"));
  assert.equal(h.hostState.lastRender.resetDrafts, true);
  await h.action("dev_pick_wearer", { wearerId: "char_mira" }, { dev_power_max: 60 });
  assert.equal(field(h.hostState.lastRender.root, "dev_power_max").initialValue, 60);
  assert.ok(!h.hostState.lastRender.resetDrafts);
  await h.action("dev_pick_ctrl", { controllerId: "char_nora" }, { dev_power_max: 60, dev_wearer: "char_mira" });
  const labels = buttons(h.hostState.lastRender.root).map(b => b.text);
  assert.ok(!labels.includes("Toby"));
  await h.action("dev_save", {}, { dev_name: "Form Egg", dev_wearer: "char_mira", dev_arch: "egg", dev_noise: "whisper", dev_power_max: 60 });
  const d = h.dev("Form Egg");
  assert.equal(d.wearerId, "char_mira");
  assert.equal(d.controllerId, "char_nora");
  assert.equal(d.powerMax, 60);
});

await test("10. Adult content off after a restart of the main script stops every motor", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("set_chat_btn", { mode: "modal" });
  await h.addToy("Egg", "char_mira", {}, 65);
  h.hostState.adultContentEnabled = false;
  await h.hostRestart();
  assert.equal(h.dev("Egg").intensity, 0);
  assert.equal(h.getCtx().enabled, false);
  assert.equal(h.hostState.chatButton.enabled, false);
});

await test("11. A deleted contact loses toys and profile, and gives up a remote", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("prof_pick", { contactId: "char_nora" });
  await h.action("prof_save", {}, { prof_limits: "plug" });
  await h.addToy("Nora Egg", "char_nora", {}, 40);
  await h.addToy("Mira Egg", "char_mira", {}, 40, "char_nora");
  h.hostState.contacts.find(c => c.lorebookId === "char_nora").inContacts = false;
  await h.open();
  assert.equal(h.dev("Nora Egg"), undefined);
  assert.equal(h.getState().profiles.char_nora, undefined);
  assert.equal(h.dev("Mira Egg").controllerId, null);
  assert.equal(h.dev("Mira Egg").intensity, 0);
  await h.action("dev_new");
  assert.ok(!buttons(h.hostState.lastRender.root).some(b => b.text === "Nora"));
});

await test("12. The consent check runs, fills its instruction, and can refuse", async () => {
  const h = createVibesHarness({ budgetReply: JSON.stringify({ accepted: false, reply: "Not today." }) });
  await h.boot();
  await h.open();
  await h.addToy("Egg", "char_mira");
  assert.equal(h.hostState.generateCalls.length, 1);
  const prompt = JSON.stringify(h.hostState.generateCalls[0]);
  assert.ok(prompt.includes("Mira") && prompt.includes("Egg") && !prompt.includes("${"));
  assert.equal(h.dev("Egg").equipped, false);
});

await test("13. Pattern cues need a control verb", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.addToy("Egg", "char_mira", {}, 40);
  const say = async (id, text) => { await h.passage(chat([{ msgId: id, senderId: ME, text }])); return h.dev("Egg").pattern; };
  assert.equal(await say("a1", "I switch it to pulse."), "pulse");
  assert.equal(await say("a2", "I turn to wave at her."), "pulse");
  assert.equal(await say("a3", "She tries to steady herself."), "pulse");
  assert.equal(await say("a4", "I set it to wave."), "wave");
  assert.equal(await say("a5", "I change the pattern to escalate"), "escalate");
  assert.equal(await say("a6", "Pattern: random"), "random");
  assert.equal(await say("a7", "I flip it to the steady setting."), "steady");
});

await test("14. Redo of the reply keeps the player's cue, and its prompt does not count the old reply", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("Egg", "char_mira", {}, 40);
  await h.action("dev_pattern", { deviceId: id, pattern: "escalate" });
  await h.action("dev_zap", { deviceId: id });
  await h.passage(chat([{ msgId: "p1", senderId: ME, text: "I turn it up." }, { msgId: "r1", senderId: "char_mira", text: "Oh! I turn it off." }]));
  assert.equal(h.dev("Egg").intensity, h.dev("Egg").pattern === "escalate" ? 65 : 60);
  const now = h.dev("Egg").intensity;
  await h.replyRewrite({ requestId: "q1", phase: "start", contactId: "char_mira", threadId: TID, msgIds: ["r1"], reason: "redo" });
  assert.deepEqual(h.hostState.ready, ["q1"]);
  assert.equal(h.dev("Egg").intensity, now);
  assert.ok(h.getCtx().body.includes("zap"));
  await h.messagesRemoved({ threadId: TID, msgIds: ["r1"], reason: "redo" });
  assert.equal(h.dev("Egg").intensity, 60);
  await h.messagesRemoved({ threadId: TID, msgIds: ["p1"], reason: "delete" });
  assert.equal(h.dev("Egg").intensity, 40);
});

await test("15. NovelAI Undo takes the story cue back at once, and keeps a later chat cue", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.addToy("Egg", "char_mira", {}, 40);
  const bodyAt40 = h.getCtx().body;
  const before = h.historyStorage.get("vibes_passages_v1") || [];
  await h.passage({ source: "story", text: "I turn it up and smile.", memberIds: [ME, "char_mira"] });
  assert.equal(h.dev("Egg").intensity, 60);
  h.historyStorage.set("vibes_passages_v1", before);
  await h.hook("onHistoryNavigated");
  assert.equal(h.dev("Egg").intensity, 40);
  assert.equal(h.getCtx().body, bodyAt40);

  await h.passage({ source: "story", text: "I turn it up again.", memberIds: [ME, "char_mira"] });
  await h.passage(chat([{ msgId: "c1", senderId: ME, text: "I turn it up." }]));
  assert.equal(h.dev("Egg").intensity, 80);
  h.historyStorage.set("vibes_passages_v1", before);
  await h.hook("onHistoryNavigated");
  assert.equal(h.dev("Egg").intensity, 60);
  await h.messagesRemoved({ threadId: TID, msgIds: ["c1"], reason: "delete" });
  assert.equal(h.dev("Egg").intensity, 40);
});

await test("16. Quick modal: only toys of this chat, forced open, and Take remote", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.addToy("Mira Egg", "char_mira", {}, 40);
  const id = await h.addToy("Nora Egg", "char_nora", {}, 40);
  const open = who => h.command("chat_status_bar", { contactId: who, threadId: threadIdFor(ME, who, false), isGroup: false, memberIds: [ME, who] });
  const text = () => collectText({ content: h.hostState.modals.vibes_quick.content }).join(" ");
  await open("char_nora");
  assert.ok(text().includes("Nora Egg") && !text().includes("Mira Egg"));
  await h.action("modal_disconnect", { deviceId: id }, {}, undefined, "vibes_quick");
  assert.equal(h.dev("Nora Egg").controllerId, null);
  await h.action("dev_take", { deviceId: id }, {}, undefined, "vibes_quick");
  assert.equal(h.dev("Nora Egg").controllerId, ME);
  await h.action("modal_open_app", {}, {}, undefined, "vibes_quick");
  assert.equal(h.hostState.lastRender.forceOpen, true);
});

await test("17. A contact who holds the remote controls the toy in chat and story", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.addToy("My Egg", ME, {}, 40, "char_mira");
  await h.passage(chat([{ msgId: "x1", senderId: ME, text: "I turn it up." }, { msgId: "x2", senderId: "char_mira", text: "Mira turns it down." }]));
  assert.equal(h.dev("My Egg").intensity, 20);
  await h.passage({ source: "story", text: "I turn it off. Then Mira turns it up.", memberIds: [ME, "char_mira"] });
  assert.equal(h.dev("My Egg").intensity, 40);
});

await test("18. Profile text does not move to the next contact, and the battery banner names the toy", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("nav", { screen: "profile" });
  await h.action("prof_pick", { contactId: "char_mira" });
  assert.equal(h.hostState.lastRender.resetDrafts, true);
  const id = await h.addToy("Banner Egg", "char_mira", {}, 100);
  await h.tick(1000, 0, true, "sync");
  for (let t = 1060; t <= 2200 && h.dev("Banner Egg").battery > 0; t += 60) {
    await h.tick(t, 60);
    if (h.dev("Banner Egg").battery > 0) await h.action("dev_preset", { deviceId: id, value: 100 });
  }
  assert.equal(h.dev("Banner Egg").battery, 0);
  assert.ok(h.hostState.banners.some(b => b.includes("Banner Egg")));
});

await test("19. A swiped reply counts with its new text, also after the check button", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.addToy("My Egg", ME, {}, 40, "char_mira");
  await h.passage(chat([{ msgId: "p", senderId: ME, text: "Hi." }, { msgId: "r", senderId: "char_mira", text: "Mira turns it up." }]));
  assert.equal(h.dev("My Egg").intensity, 60);
  h.hostState.thread = [{ id: "p", senderId: ME, text: "Hi." }, { id: "r", senderId: "char_mira", text: "Mira turns it down." }];
  await h.messagesRemoved({ contactId: "char_mira", threadId: TID, msgIds: ["r"], reason: "swipe" });
  assert.equal(h.dev("My Egg").intensity, 20);
  h.hostState.thread[1].id = "r2";
  await h.messagesRemoved({ contactId: "char_mira", threadId: TID, msgIds: ["r"], reason: "swipe" });
  assert.equal(h.dev("My Egg").intensity, 20);
  await h.messagesRemoved({ contactId: "char_mira", threadId: TID, msgIds: ["r2"], reason: "delete" });
  assert.equal(h.dev("My Egg").intensity, 40);
});

await test("20. Nobody underage near the chat or the story", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.addToy("Egg", "char_mira", {}, 40);
  await h.passage(chat([{ msgId: "n1", senderId: ME, text: "I turn it up." }], { nearbyIds: ["char_kid"] }));
  await h.passage({ source: "story", text: "I turn it up.", nearbyIds: ["char_kid"] });
  assert.equal(h.dev("Egg").intensity, 40);
});

await test("21. Pulse bus: ready, setStimulus, live-queried tease_cut, Quick Zap + revert", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("Pulse Egg", "char_mira", {}, 65);
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  const setMsg = h.hostState.broadcasts.find(b => b.type === "naiphone:intimacy:setStimulus" && b.stimulusId === `vibes:${id}`);
  assert.ok(setMsg, "Expected setStimulus on Pulse ready");
  assert.equal(setMsg.intensity, 65);
  assert.equal(/[0-9]/.test(setMsg.label), false, "Pulse label must have no digits");

  // Quick Zap emits applyEvent excitation_delta; undo emits revert
  await h.action("dev_zap", { deviceId: id });
  const zapEv = h.hostState.broadcasts.find(b => b.type === "naiphone:intimacy:applyEvent" && b.event === "excitation_delta");
  assert.ok(zapEv && zapEv.eventId, "Expected Quick Zap applyEvent");
  await h.passage({ source: "story", text: "A brief moment passes in silence.", characterIds: ["char_mira"] });
  const hashes = h.getHashes();
  h.setHashes(hashes.slice(0, -1));
  await h.navigate();
  const revEv = h.hostState.broadcasts.find(b => b.type === "naiphone:intimacy:applyEvent" && b.event === "revert" && b.eventId === zapEv.eventId);
  assert.ok(revEv, "Expected revert event on undo");

  // Live-queried Tease Cut at arousal 78 sends clearStimulus(tease_cut) + applyEvent(tease_cut)
  await h.action("dev_preset", { deviceId: id, value: 65 });
  await h.deliver("naiphone-ext-pulse", {
    type: "naiphone:intimacy:result",
    providerId: "pulse",
    snapshots: { char_mira: { arousal: 78, arousalBand: "high", composure: 40, profileSummary: { toyResponse: "strong", riskThrill: false } } },
    mutedThreadIds: []
  });
  await h.action("dev_cut", { deviceId: id });
  const cutClear = h.hostState.broadcasts.find(b => b.type === "naiphone:intimacy:clearStimulus" && b.reason === "tease_cut");
  assert.ok(cutClear, "Expected clearStimulus with reason tease_cut");
});

await test("22. Pulse events: Auto-Edge loop, Overstim Guard gentle_hold vs overstimulated stop", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("naiphone-ext-pulse", {
    type: "naiphone:intimacy:result",
    snapshots: { char_mira: { arousal: 50, arousalBand: "high", composure: 50, profileSummary: {} } },
    mutedThreadIds: []
  });
  const id = await h.addToy("Edge Toy", "char_mira", {}, 65);
  await h.action("nav", { screen: "programs" });
  await h.action("prog_pick_dev", { deviceId: id });
  await h.action("ae_toggle", { deviceId: id });
  assert.equal(h.dev("Edge Toy").edgingCap, true);
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:event", characterId: "char_mira", kind: "edge_reached" });
  assert.equal(h.dev("Edge Toy").intensity, 0, "Auto-Edge should cut on edge_reached");
  // Pause is 2 turns -> resume after 2 passages
  await h.passage({ source: "story", text: "Turn one passes calmly." });
  assert.equal(h.dev("Edge Toy").intensity, 0);
  await h.passage({ source: "story", text: "Turn two passes calmly." });
  assert.equal(h.dev("Edge Toy").intensity, 65, "Auto-Edge should resume after pause");

  // Overstim Guard: climax in gentle_hold drops to 10; overstimulated always stops to 0
  await h.action("set_hold_mode", { mode: "gentle_hold" });
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:event", characterId: "char_mira", kind: "climax" });
  assert.equal(h.dev("Edge Toy").intensity, 10);
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:event", characterId: "char_mira", kind: "overstimulated" });
  assert.equal(h.dev("Edge Toy").intensity, 0);
});

await test("23. Pulse-connected context anti-duplication and pulseMutedThreads fallback", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.addToy("Mira Vibe", "char_mira", {}, 65);
  await h.deliver("naiphone-ext-pulse", {
    type: "naiphone:intimacy:result",
    snapshots: { char_mira: { arousal: 60, arousalBand: "high", composure: 50, profileSummary: {} } },
    mutedThreadIds: []
  });
  const ctx = h.getCtx();
  const ts = ctx.threadSections.find(s => s.threadId === TID);
  assert.equal(ts, undefined, "Running device should not duplicate Pulse stimulus context");

  // When Pulse mutes the thread, Vibes falls back to standalone context for that thread
  await h.deliver("naiphone-ext-pulse", {
    type: "naiphone:intimacy:result",
    snapshots: {},
    mutedThreadIds: [TID]
  });
  const ts2 = h.getCtx().threadSections.find(s => s.threadId === TID);
  assert.ok(ts2 && ts2.body.includes("Mira Vibe"), "Should emit standalone context when Pulse muted thread");
});

await test("24. Timed programs multi-step wrap (repeat) and completion (non-repeat)", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.tick(1000, 0, true, "sync");
  const id = await h.addToy("Prog Toy", "char_mira", {}, 0);
  await h.action("nav", { screen: "programs" });
  await h.action("prog_pick_dev", { deviceId: id });
  await h.action("prog_start", { programId: "slow_warmup" });
  assert.equal(h.dev("Prog Toy").intensity, 20);
  // Advance 22m -> should skip step 0 (10m) and step 1 (10m) into step 2 (65 wave)
  await h.tick(1022, 22);
  assert.equal(h.dev("Prog Toy").intensity, 65);
  assert.equal(h.dev("Prog Toy").pattern, "wave");
  // Moving slider cancels program
  await h.action("dev_preset", { deviceId: id, value: 40 });
  const p = h.getState().personas[ME];
  assert.equal(p.sessions[id].activeProgramId, null);
});

await test("25. Synced twin toys: mirror mode and haptic_link Pulse-offline fallback", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const idA = await h.addToy("Alex Ring", ME, { dev_arch: "ring", dev_power_max: 100 }, 0);
  const idB = await h.addToy("Mira Egg", "char_mira", { dev_arch: "egg", dev_power_max: 80 }, 0);
  await h.action("dev_edit", { deviceId: idA });
  await h.action("dev_pick_sync", { deviceId: idB });
  await h.action("dev_pick_sync_mode", { mode: "mirror" });
  await h.action("dev_save", {}, { dev_name: "Alex Ring", dev_wearer: ME, dev_arch: "ring", dev_noise: "standard", dev_power_max: 100 });
  await h.action("dev_preset", { deviceId: idA, value: 90 });
  assert.equal(h.dev("Mira Egg").intensity, 80, "Mirror should independently clamp to partner powerMax");
  await h.action("stop_all");
  assert.equal(h.dev("Alex Ring").syncWithDeviceId, idB, "Stop All must preserve sync link");

  // haptic_link sends setLink when Pulse connected and does not double-send setStimulus
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  await h.action("dev_edit", { deviceId: idA });
  await h.action("dev_pick_sync", { deviceId: idB });
  await h.action("dev_pick_sync_mode", { mode: "haptic_link" });
  await h.action("dev_save", {}, { dev_name: "Alex Ring", dev_wearer: ME, dev_arch: "ring", dev_noise: "standard", dev_power_max: 100 });
  const linkMsg = h.hostState.broadcasts.find(b => b.type === "naiphone:intimacy:setLink");
  assert.ok(linkMsg && linkMsg.direction === "two_way", "Expected setLink for haptic_link");
});

await test("26. Hook A: concealed never writes, fallback removes, locked self-removal guard", async () => {
  const h = createVibesHarness({ addOutfitFallback: true });
  await h.boot();
  await h.open();
  // Concealed egg never calls addOutfitItem even if dev_hook_a passed
  const eggId = await h.addToy("Hidden Egg", "char_mira", { dev_arch: "egg", dev_hook_a: true }, 0);
  assert.equal(h.hostState.outfitAdds.length, 0);

  // Exposed wand with hookAEnabled writes and removes even when fallback: true
  await h.action("dev_new");
  await h.action("dev_pick_wearer", { wearerId: "char_mira" });
  await h.action("dev_save", {}, { dev_name: "Silver Wand", dev_wearer: "char_mira", dev_arch: "wand", dev_noise: "loud", dev_power_max: 100, dev_hook_a: true });
  const wandId = h.dev("Silver Wand").deviceId;
  await h.action("dev_toggle_equip", { deviceId: wandId });
  assert.equal(h.hostState.outfitAdds.length, 1);
  assert.equal(h.dev("Silver Wand").inOutfitApp, true);
  assert.equal(h.dev("Silver Wand").outfitFallback, true);
  await h.action("dev_toggle_equip", { deviceId: wandId });
  assert.equal(h.hostState.outfitRemoves.length, 1);
  assert.equal(h.dev("Silver Wand").inOutfitApp, false);

  // Locked plug ignores wearer self-removal cue
  await h.action("dev_new");
  await h.action("dev_pick_wearer", { wearerId: "char_mira" });
  await h.action("dev_pick_keyholder", { id: ME });
  await h.action("dev_save", {}, { dev_name: "Locked Plug", dev_wearer: "char_mira", dev_arch: "plug", dev_noise: "whisper", dev_power_max: 100 });
  const plugId = h.dev("Locked Plug").deviceId;
  await h.action("dev_toggle_equip", { deviceId: plugId });
  await h.passage(chat([{ msgId: "l1", senderId: "char_mira", text: "Mira pulls it out." }]));
  assert.equal(h.dev("Locked Plug").equipped, true, "Locked toy must ignore self-removal");
  void eggId;
});

await test("27. Hook D: ordered ambient noise masking and Bluetooth range", async () => {
  const h = createVibesHarness({
    locations: {
      __PROTAGONIST__: { source: "mapr", locationId: "loc_club", locationName: "Neon Club", placeCategory: "nightlife", isPublic: true, locationProvider: { running: true }, enabledForApp: true },
      char_mira: { source: "mapr", locationId: "loc_club", locationName: "Neon Club", placeCategory: "nightlife", isPublic: true, locationProvider: { running: true }, enabledForApp: true }
    }
  });
  await h.boot();
  await h.open();
  // standard noise 80 - 25 (nightlife) = 55 -> quiet (would be audible without masking)
  const id = await h.addToy("Club Vibe", "char_mira", { dev_arch: "wearable_dual", dev_noise: "standard" }, 80);
  assert.equal(h.dev("Club Vibe").audibleRisk, "quiet");

  // Switch to Bluetooth and move Mira to a different location -> pauses outOfRange
  await h.action("dev_edit", { deviceId: id });
  await h.action("dev_pick_conn", { mode: "bluetooth" });
  await h.action("dev_save", {}, { dev_name: "Club Vibe", dev_wearer: "char_mira", dev_arch: "wearable_dual", dev_noise: "standard", dev_power_max: 100 });
  h.hostState.locations.char_mira = { source: "mapr", locationId: "loc_home", locationName: "Home", placeCategory: "home", isPublic: false, locationProvider: { running: true }, enabledForApp: true };
  await h.deliver("mapr", { type: "naiphone:location:invalidated" });
  assert.equal(h.dev("Club Vibe").outOfRange, true);
  assert.equal(h.dev("Club Vibe").intensity, 0);
});

await test("28. Streamr Tip-Vibe direct intercept, dedupe, goalBurst, and stream clear", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.tick(1000, 0, true, "sync");
  await h.addToy("Stream Egg", "char_mira", {}, 20, "stream");
  await h.deliver("naiphone-ext-streamr", {
    type: "naiphone:stream:pushState",
    appId: "streamr",
    targetScriptId: "naiphone-core",
    streamId: 101,
    streamerId: "char_mira",
    guestIds: [],
    recentChat: [{ kind: "superchat", authorName: "Fan1", amount: 250, text: "Go!" }],
    goal: { label: "Goal", currentCredits: 100, targetCredits: 500 }
  });
  assert.equal(h.dev("Stream Egg").intensity, 80, "Big tip tier should trigger 80% burst");
  // Burst expires while live -> restores 20%
  await h.tick(1004, 4);
  assert.equal(h.dev("Stream Egg").intensity, 20);
  // Goal completion triggers goalBurst (100%)
  await h.deliver("naiphone-ext-streamr", {
    type: "naiphone:stream:pushState",
    appId: "streamr",
    targetScriptId: "naiphone-core",
    streamId: 101,
    streamerId: "char_mira",
    guestIds: [],
    recentChat: [{ kind: "superchat", authorName: "Fan1", amount: 250, text: "Go!" }],
    goal: { label: "Goal", currentCredits: 500, targetCredits: 500 }
  });
  assert.equal(h.dev("Stream Egg").intensity, 100, "Goal completion should trigger goalBurst");
  // Stream end stops at 0
  await h.deliver("naiphone-ext-streamr", { type: "naiphone:stream:clear", appId: "streamr", targetScriptId: "naiphone-core" });
  assert.equal(h.dev("Stream Egg").intensity, 0);
});

await test("29. ## vibes: lore tags, risk_thrill conflict, and <<<VIBES_DATA>>> round-trip", async () => {
  const h = createVibesHarness({
    loreEntries: [{
      id: "char_mira",
      displayName: "Mira",
      text: "## vibes:owns=egg,panty vibes:style=strict vibes:public_play=thrill vibes:limits=public_removal\n## pulse:risk_thrill=false"
    }]
  });
  await h.boot();
  await h.open();
  await h.action("nav", { screen: "profile" });
  await h.action("prof_pick", { contactId: "char_mira" });
  const profText = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(profText.includes("Toys in public is Thrill here"), "Expected risk_thrill conflict warning");

  await h.addToy("Export Egg", "char_mira", {}, 0);
  await h.action("nav", { screen: "settings" });
  await h.action("data_save");
  const saved = h.hostState.loreEntries.find(e => String(e.text || "").includes("<<<VIBES_DATA>>>"));
  assert.ok(saved, "Expected <<<VIBES_DATA>>> entry saved");

  const h2 = createVibesHarness({ loreEntries: [saved] });
  await h2.boot();
  await h2.open();
  await h2.action("nav", { screen: "settings" });
  await h2.action("data_load");
  assert.ok(h2.dev("Export Egg"), "Expected Export Egg imported from <<<VIBES_DATA>>>");
});

await test("30. naiphone:vibes:* bus (ready, query, command authorization, stop, ttlMinutes)", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.tick(1000, 0, true, "sync");
  const id = await h.addToy("Bus Egg", "char_mira", {}, 0, "char_nora");
  assert.ok(h.hostState.broadcasts.some(b => b.type === "naiphone:vibes:ready"));

  await h.deliver("other-app", { type: "naiphone:vibes:query", requestId: "vq1", wearerIds: ["char_mira"] });
  const qRes = h.hostState.broadcasts.find(b => b.type === "naiphone:vibes:result" && b.requestId === "vq1");
  assert.ok(qRes && qRes.devices.length === 1 && qRes.devices[0].deviceId === id);

  // Wrong controller rejected
  await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "vc1", source: "other", controllerId: "char_mira", action: "set", deviceId: id, intensity: 50 });
  const ackBad = h.hostState.broadcasts.find(b => b.type === "naiphone:vibes:commandAck" && b.requestId === "vc1");
  assert.equal(ackBad.ok, false);

  // Matching controller allowed with ttlMinutes
  await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "vc2", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 55, ttlMinutes: 10 });
  const ackOk = h.hostState.broadcasts.find(b => b.type === "naiphone:vibes:commandAck" && b.requestId === "vc2");
  assert.equal(ackOk.ok, true);
  assert.equal(h.dev("Bus Egg").intensity, 55);
  await h.tick(1010, 10);
  assert.equal(h.dev("Bus Egg").intensity, 0, "External command ttlMinutes should auto-stop");

  // Stop is always allowed regardless of controllerId
  await h.action("dev_preset", { deviceId: id, value: 40 });
  await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "vc3", source: "other", action: "stop", deviceId: id });
  const ackStop = h.hostState.broadcasts.find(b => b.type === "naiphone:vibes:commandAck" && b.requestId === "vc3");
  assert.equal(ackStop.ok, true);
  assert.equal(h.dev("Bus Egg").intensity, 0);
});

await test("31. Theme safety, Settings public-only integrations, Overstim disabled state, Lock Re-check", async () => {
  const hLock = createVibesHarness({ adultMap: { __PROTAGONIST__: false } });
  await hLock.boot();
  await hLock.open();
  assert.ok(buttons(hLock.hostState.lastRender.root).some(b => b.text === "Re-check"));
  assert.equal(hLock.hostState.lastRender.bodyStyle.background, "#111018");

  const h = createVibesHarness();
  await h.boot();
  await h.open();
  assert.equal(h.hostState.lastRender.bodyStyle.background, "#111018");
  await h.action("nav", { screen: "settings" });
  const setBtns = buttons(h.hostState.lastRender.root);
  for (const name of ["Pulse: On", "Dressr: On", "Mapr: On", "Streamr: On"]) {
    assert.ok(setBtns.some(b => b.text === name), `Settings must include ${name}`);
  }
  const toggles = setBtns.map(b => String(b.text || "")).filter(t => /^[A-Za-z]+: (On|Off)$/.test(t));
  assert.deepEqual(toggles.sort(), ["Dressr: On", "Mapr: On", "Pulse: On", "Streamr: On"], "Settings must list only these apps");
  await h.action("set_toggle", {}, { set_overstim: false });
  const holdBtns = buttons(h.hostState.lastRender.root).filter(b => b.actionId === "set_hold_mode");
  assert.ok(holdBtns.length === 2 && holdBtns.every(b => b.disabled === true), "Overstim hold buttons must disable when guard is off");

  await h.action("set_chat_btn", { mode: "modal" });
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: [ME, "char_mira"] });
  const modalRoot = h.hostState.modals.vibes_quick.content[0];
  assert.equal(modalRoot.style.background, "#111018", "Quick Modal should wrap content in dark theme-safe container");
});

await test("32. Live archetype picker, haptic_link config controls, and 2-step delete confirm", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const idA = await h.addToy("Partner Ring", ME, { dev_arch: "ring" }, 0);
  await h.action("dev_new");
  await h.action("dev_pick_wearer", { wearerId: "char_mira" });
  await h.action("dev_fold_adv");
  await h.action("dev_pick_arch", { archetype: "chastity_vibe" });
  const formText = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(formText.includes("Show the toy in the outfit") && formText.includes("Keyholder"), "The outfit option and Keyholder should show before saving new chastity_vibe");
  await h.action("dev_pick_sync", { deviceId: idA });
  await h.action("dev_pick_sync_mode", { mode: "haptic_link" });
  await h.action("dev_pick_sync_str", { strength: 1.5 });
  await h.action("dev_pick_sync_climax", { mode: "can_climax" });
  await h.action("dev_save", {}, { dev_name: "Cage Vibe", dev_power_max: 100 });
  const saved = h.dev("Cage Vibe");
  assert.equal(saved.archetype, "chastity_vibe");
  assert.equal(saved.syncConfig.strength, 1.5);
  assert.equal(saved.syncConfig.climaxMode, "can_climax");

  // 2-step delete confirm
  await h.action("dev_delete", { deviceId: saved.deviceId });
  assert.ok(h.dev("Cage Vibe"), "First Delete tap must ask for confirmation");
  assert.ok(buttons(h.hostState.lastRender.root).some(b => b.text === "Confirm delete?"));
  await h.action("dev_delete_confirm", { deviceId: saved.deviceId });
  assert.equal(h.dev("Cage Vibe"), undefined, "Confirm delete must remove the device");
});

await test("33. Profile save, Auto-Edge controls, and single-preset highlight", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("nav", { screen: "profile" });
  await h.action("prof_pick", { contactId: "char_mira" });
  await h.action("prof_pick_field", { field: "style", value: "tease" });
  await h.action("prof_pick_field", { field: "wearAttitude", value: "shy" });
  await h.action("prof_save", {}, { prof_limits: "pain" });
  const txtAfter = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(txtAfter.includes("Profile saved."), "Profile save should show confirmation banner");
  const ov = h.getState().profiles.char_mira.overrides;
  assert.equal(ov.style, "tease");
  assert.equal(ov.wearAttitude, "shy");

  // Single-preset highlight when powerMax is 60 and intensity is 60
  const id = await h.addToy("Low Max Egg", "char_mira", { dev_power_max: 60 }, 60);
  await h.action("nav", { screen: "remote" });
  const presets = buttons(h.hostState.lastRender.root).filter(b => b.actionId === "dev_preset");
  const activePresets = presets.filter(b => b.style && b.style.background === "#be185d");
  assert.equal(activePresets.length, 1, "Only one preset button should highlight at powerMax");
  assert.equal(activePresets[0].text, "Max");

  // Auto-Edge parameter adjustments
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  await h.action("nav", { screen: "programs" });
  await h.action("prog_pick_dev", { deviceId: id });
  await h.action("ae_adj", { deviceId: id, field: "targetEdges", delta: 2 });
  await h.action("ae_pattern", { deviceId: id, pattern: "pulse" });
  const ae = h.getState().personas[ME].sessions[id].autoEdge;
  assert.equal(ae.targetEdges, 5);
  assert.equal(ae.resumePattern, "pulse");
});

const OWN_LORE = [
  { id: "char_mira", displayName: "Mira", text: "## vibes:owns=egg,panty" },
  { id: ME, displayName: "Alex", text: "## vibes:owns=plug" }
];
const chips = (node, actionId) => buttons(node).filter(b => b.actionId === actionId && (b.payload || {}).archetype).map(b => b.text);

await test("34. Device form: the chosen wearer's toys and your toys are options", async () => {
  const h = createVibesHarness({ loreEntries: OWN_LORE });
  await h.boot();
  await h.open();
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "My Ring", dev_wearer: ME, dev_arch: "ring", dev_power_max: 60 });
  const ringId = h.dev("My Ring").deviceId;
  const form = () => h.hostState.lastRender.root;

  await h.action("dev_new");
  assert.equal(chips(form(), "dev_pick_toy").length, 2, "My Ring and my plug");
  await h.action("dev_pick_wearer", { wearerId: "char_mira" });
  const txt = collectText(form()).join("|");
  assert.ok(txt.includes("Mira's toys") && txt.includes("Your toys"));
  assert.equal(chips(form(), "dev_pick_toy").length, 4, "Mira's egg and panty, my ring and plug");
  await h.action("dev_pick_wearer", { wearerId: "char_nora" });
  assert.ok(!collectText(form()).join("|").includes("Nora's toys"));
  assert.equal(chips(form(), "dev_pick_toy").length, 2);

  // A stored toy of mine goes to Mira and stays mine.
  await h.action("dev_pick_wearer", { wearerId: "char_mira" });
  await h.action("dev_pick_toy", { wearerId: "char_mira", ownerId: ME, deviceId: ringId, archetype: "ring" });
  assert.equal(field(form(), "dev_name").initialValue, "My Ring");
  assert.equal(field(form(), "dev_power_max").initialValue, 60);
  await h.action("dev_save", {}, { dev_name: "My Ring", dev_power_max: 60 });
  assert.equal(h.dev("My Ring").deviceId, ringId);
  assert.equal(h.dev("My Ring").wearerId, "char_mira");
  assert.equal(h.dev("My Ring").ownerId, ME);
  await h.action("dev_new");
  await h.action("dev_pick_wearer", { wearerId: "char_nora" });
  assert.ok(chips(form(), "dev_pick_toy").includes("My Ring"), "My toy is an option for the next wearer too");

  // An owned type makes a toy with the right owner. A new wearer drops the toy of the last wearer.
  await h.action("dev_pick_wearer", { wearerId: "char_mira" });
  await h.action("dev_pick_toy", { wearerId: "char_mira", ownerId: "char_mira", deviceId: "", archetype: "panty" });
  await h.action("dev_pick_wearer", { wearerId: "char_nora" });
  await h.action("dev_save", {}, { dev_name: "Nora Panty", dev_power_max: 100 });
  assert.equal(h.dev("Nora Panty").ownerId, "char_nora");

  // Edit shows its one toy only.
  await h.action("dev_edit", { deviceId: ringId });
  assert.equal(chips(form(), "dev_pick_toy").length, 0);
});

await test("35. Quick modal: give their toy or your toy, refusal, and the owner after a delete", async () => {
  const h = createVibesHarness({ loreEntries: OWN_LORE });
  await h.boot();
  await h.open();
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "My Ring", dev_wearer: ME, dev_arch: "ring", dev_power_max: 100 });
  const ringId = h.dev("My Ring").deviceId;
  const modal = () => ({ content: h.hostState.modals.vibes_quick.content });
  const give = payload => h.action("modal_give_toy", { wearerId: "char_mira", ...payload }, {}, undefined, "vibes_quick");
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: [ME, "char_mira"] });
  assert.equal(chips(modal(), "modal_give_toy").length, 4);

  h.hostState.budgetReply = JSON.stringify({ accepted: false, reply: "No way." });
  await give({ ownerId: ME, deviceId: ringId, archetype: "ring" });
  assert.equal(h.dev("My Ring").wearerId, ME, "A refused toy stays with its owner");
  assert.ok(collectText(modal()).join("|").includes("No way."));
  const count = Object.keys(h.getState().personas[ME].devices).length;
  await give({ ownerId: "char_mira", deviceId: "", archetype: "egg" });
  assert.equal(Object.keys(h.getState().personas[ME].devices).length, count, "A refused type makes no toy");

  h.hostState.budgetReply = JSON.stringify({ accepted: true, reply: "Okay." });
  await give({ ownerId: ME, deviceId: ringId, archetype: "ring" });
  assert.ok(h.dev("My Ring").equipped && h.dev("My Ring").wearerId === "char_mira" && h.dev("My Ring").ownerId === ME);
  await give({ ownerId: "char_mira", deviceId: "", archetype: "egg" });
  const worn = Object.values(h.getState().personas[ME].devices).filter(d => d.equipped);
  assert.equal(worn.length, 2);
  assert.equal(worn.find(d => d.archetype === "egg").ownerId, "char_mira");
  assert.equal(chips(modal(), "modal_give_toy").length, 2, "Worn toys are no longer options");

  // A toy that I wear is an option too. It moves only after a yes.
  const eggId = await h.addToy("My Nipple", ME, { dev_arch: "nipple" }, 40);
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: [ME, "char_mira"] });
  await h.action("modal_wearer", { wearerId: "char_mira" }, {}, undefined, "vibes_quick");
  assert.ok(chips(modal(), "modal_give_toy").includes("My Nipple (moves from you)"));
  h.hostState.budgetReply = JSON.stringify({ accepted: false, reply: "No." });
  await give({ ownerId: ME, deviceId: eggId, archetype: "nipple" });
  assert.ok(h.dev("My Nipple").equipped && h.dev("My Nipple").wearerId === ME && h.dev("My Nipple").intensity === 40);
  h.hostState.budgetReply = JSON.stringify({ accepted: true, reply: "Okay." });
  await give({ ownerId: ME, deviceId: eggId, archetype: "nipple" });
  assert.ok(h.dev("My Nipple").equipped && h.dev("My Nipple").wearerId === "char_mira" && h.dev("My Nipple").intensity === 0);

  // Group: a tab for each member.
  await h.command("chat_status_bar", { contactId: "grp_adults", threadId: "grp_adults", isGroup: true, memberIds: [ME, "char_mira", "char_nora"] });
  await h.action("modal_wearer", { wearerId: "char_nora" }, {}, undefined, "vibes_quick");
  assert.ok(collectText(modal()).join("|").includes("Nora wears no toy."));
  assert.deepEqual(chips(modal(), "modal_give_toy").sort(), ["My Nipple (moves from Mira)", "My Ring (moves from Mira)", "Vibrating Plug"]);

  // The owner stays in the data block.
  await h.action("nav", { screen: "settings" });
  await h.action("data_save");
  const saved = h.hostState.loreEntries.find(e => String(e.text || "").includes("<<<VIBES_DATA>>>"));
  const h2 = createVibesHarness({ loreEntries: [saved] });
  await h2.boot();
  await h2.open();
  await h2.action("data_load");
  assert.equal(h2.dev("My Ring").ownerId, ME);
  assert.equal(h2.dev("My Ring").wearerId, "char_mira");

  // Mira is deleted: my ring comes back, her egg goes.
  h.hostState.contacts.find(c => c.lorebookId === "char_mira").inContacts = false;
  await h.open();
  assert.equal(h.dev("My Ring").wearerId, ME);
  assert.equal(h.dev("My Ring").equipped, false);
  assert.equal(Object.keys(h.getState().personas[ME].devices).length, 2);
});

await test("36. The player's toy, on or off: hidden from contacts who are apart, not from the controller", async () => {
  const place = (locationId, areaName = "Room") => ({ source: "provider", locationId, locationName: locationId, areaName, placeCategory: "home", isPublic: false });
  const ready = h => h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  const body = (h, tid) => (h.getCtx()?.threadSections || []).find(s => s.threadId === tid)?.body || "";

  // Off, uncontrolled player toy never leaks to non-controlling NPCs (apart OR in the same room).
  for (const pulse of [true, false]) {
    const h = createVibesHarness({ locations: { [ME]: place("home"), char_mira: place("office") } });
    await h.boot();
    await h.open();
    if (pulse) await ready(h);
    await h.addToy("My Egg", ME);
    assert.equal(h.getCtx().header, "## Active Devices");
    assert.equal(body(h, TID), "", "apart");
    assert.equal(body(h, "grp_adults"), "", "a text group");
    assert.ok(h.getCtx().sections.some(s => s.characterId === ME), "the story keeps it");

    // Same house, different room, then same room.
    h.hostState.locations.char_mira = place("home", "Kitchen");
    await h.deliver("mapr", { type: "naiphone:location:invalidated" });
    assert.equal(body(h, TID), "", "another room");
    h.hostState.locations.char_mira = place("home");
    await h.deliver("mapr", { type: "naiphone:location:invalidated" });
    assert.equal(body(h, TID), "", "off uncontrolled player toy stays hidden in the same room");
  }

  // A running toy, when Vibes describes it: without Pulse, and in a chat that is muted in Pulse.
  for (const pulse of [false, true]) {
    const r = createVibesHarness({ locations: { [ME]: place("home"), char_mira: place("office") } });
    await r.boot();
    await r.open();
    if (pulse) {
      await ready(r);
      await r.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:result", snapshots: {}, mutedThreadIds: [TID] });
    }
    await r.addToy("My Egg", ME, {}, 65);
    assert.equal(body(r, TID), "", "running, apart");
    r.hostState.locations.char_mira = place("home");
    await r.deliver("mapr", { type: "naiphone:location:invalidated" });
    assert.ok(body(r, TID).includes("Alex is wearing a hidden My Egg") && body(r, TID).includes("others only notice outward signs"), "running, outward-only in the same room");
    assert.ok(!body(r, TID).includes("Reactions:") && !body(r, TID).includes("Limits:"), "player private reactions/limits stay hidden");
  }

  // Standalone, controller apart.
  const rc = createVibesHarness({ locations: { [ME]: place("home"), char_mira: place("office") } });
  await rc.boot();
  await rc.open();
  await rc.addToy("My Egg", ME, {}, 65, "char_mira");
  assert.ok(body(rc, TID).includes("Mira controls Alex's My Egg:") && !body(rc, TID).includes("You control"), "running, the controller is apart");

  // Pulse-connected, Mira controls Alex's toy:
  // - OFF toy emits controller note without redundant "Current setting:"
  // - RUNNING toy in the same room does NOT duplicate Pulse's Stimulus line
  const c = createVibesHarness({ locations: { [ME]: place("home"), char_mira: place("office") } });
  await c.boot();
  await c.open();
  await ready(c);
  const cId = await c.addToy("My Egg", ME, {}, 0, "char_mira");
  assert.ok(body(c, TID).includes("Mira controls Alex's My Egg (currently off).") && !body(c, TID).includes("Current setting:") && !body(c, TID).includes("You control"));
  c.hostState.locations.char_mira = place("home");
  await c.deliver("mapr", { type: "naiphone:location:invalidated" });
  await c.action("dev_preset", { deviceId: cId, value: 65 });
  assert.equal(body(c, TID), "", "Pulse covers running controlled toy when together");
  const stim = c.hostState.broadcasts.find(m => m.type === "naiphone:intimacy:setStimulus");
  assert.ok(stim && stim.label.includes("egg vibrator"), "Pulse stimulus label uses plain archetype name");

  // Edge cap wording uses plain English in stimulus labels.
  await c.action("dev_edge", { deviceId: cId });
  const stimEdge = c.hostState.broadcasts.filter(m => m.type === "naiphone:intimacy:setStimulus").pop();
  assert.ok(stimEdge && stimEdge.label.includes("stops short of climax") && !stimEdge.label.includes("edge cap"), "stimulus label avoids 'edge cap' jargon");

  // Places are unknown: the last message decides. Mira's own OFF toy uses clean wording without "paired" or "battery normal".
  const u = createVibesHarness();
  await u.boot();
  await u.open();
  await ready(u);
  await u.addToy("My Egg", ME);
  await u.addToy("Her Egg", "char_mira");
  const say = inPerson => u.passage({ source: "chat", text: "Hello there.", threadId: TID, contactId: "char_mira", memberIds: [ME, "char_mira"], inPerson });
  assert.ok(!body(u, TID).includes("My Egg") && body(u, TID).includes("Mira is wearing a Her Egg (currently off)."));
  assert.ok(!body(u, TID).includes("paired") && !body(u, TID).includes("battery normal"));
  await say(true);
  assert.ok(!body(u, TID).includes("My Egg"), "uncontrolled off player toy stays hidden even in person");
  await say(false);
  assert.ok(!body(u, TID).includes("My Egg"));

  // Standalone multi-device: natural Reactions grammar, single AGENCY_RULE per thread, and outOfRange filtered out.
  const multi = createVibesHarness({ locations: { [ME]: place("home"), char_mira: place("home") } });
  await multi.boot();
  await multi.open();
  await multi.action("nav", { screen: "profile" });
  await multi.action("prof_pick", { contactId: "char_mira" });
  await multi.action("prof_set", { field: "wearAttitude", value: "neutral" });
  await multi.action("prof_set", { field: "publicPlay", value: "thrill" });
  await multi.addToy("Egg A", "char_mira", { dev_noise: "whisper" }, 40);
  await multi.addToy("Plug B", "char_mira", { dev_arch: "plug", dev_noise: "whisper" }, 40);
  const mb = body(multi, TID);
  assert.ok(mb.includes("neutral about wearing it") && mb.includes("cautious about wearing it in public"), mb);
  assert.ok(!mb.includes("neutral wearing") && !mb.includes("public play:"), mb);
  const ruleCount = mb.split("Physical sensation colors reactions only.").length - 1;
  assert.equal(ruleCount, 1, "AGENCY_RULE should appear once per thread, not once per device");
  const btId = await multi.addToy("BT Toy", "char_mira", { dev_arch: "ring" }, 50, ME);
  await multi.action("dev_edit", { deviceId: btId });
  await multi.action("dev_pick_conn", { mode: "bluetooth" });
  await multi.action("dev_save", {}, { dev_name: "BT Toy", dev_wearer: "char_mira", dev_arch: "ring", dev_noise: "standard", dev_power_max: 100 });
  multi.hostState.locations.char_mira = place("office");
  await multi.deliver("mapr", { type: "naiphone:location:invalidated" });
  assert.equal(multi.dev("BT Toy").outOfRange, true);
  assert.ok(!body(multi, TID).includes("BT Toy"), "outOfRange device should not appear in context");
});

await test("37. Advanced stays open, a closed section keeps its values, and no part takes a theme color", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const root = () => h.hostState.lastRender.root;
  const kinds = (n, out = []) => { out.push(n.kind); (n.content || []).forEach(c => kinds(c, out)); return out; };
  await h.action("dev_new");
  assert.equal(field(root(), "dev_note"), null, "closed at first");
  await h.action("dev_fold_adv");
  assert.ok(field(root(), "dev_note"));
  await h.action("dev_pick_conn", { mode: "bluetooth" }, { dev_note: "Pink", dev_drain_hr: 33, dev_push_ref: true });
  assert.ok(field(root(), "dev_note"), "a chip keeps the section open");
  await h.action("dev_fold_adv", {}, { dev_note: "Pink one", dev_drain_hr: 33, dev_push_ref: true, dev_knows_ctrl: false });
  assert.equal(field(root(), "dev_note"), null);
  // The host sends no values of a closed section.
  await h.action("dev_save", {}, { dev_name: "Keep Egg", dev_power_max: 90 });
  const d = h.dev("Keep Egg");
  assert.deepEqual([d.note, d.batteryDrainPerHour, d.pushThroughRefractory, d.knowsController, d.connectionMode, d.powerMax], ["Pink one", 33, true, false, "bluetooth", 90]);
  await h.action("dev_edit", { deviceId: d.deviceId });
  assert.equal(field(root(), "dev_note").initialValue, "Pink one", "open, because a value is set");
  assert.ok(!kinds(root()).includes("collapsibleSection"));
  await h.action("nav", { screen: "settings" });
  assert.ok(!collectText(root()).join("|").includes("no toy is worn"));
  await h.action("set_fold_preview");
  assert.ok(collectText(root()).join("|").includes("no toy is worn"));
  assert.ok(!kinds(root()).includes("collapsibleSection"));
});

await test("38. A new group gets its text at once, also from a host without the signal", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.addToy("Egg", "char_mira", {}, 40);
  const has = id => h.getCtx().threadSections.some(s => s.threadId === id);
  h.hostState.contacts.push({ lorebookId: "grp_new", displayName: "New", isGroup: true, memberIds: [ME, "char_mira"] });
  await h.deliver("naiphone-core", { type: "naiphone:contacts:changed" });
  assert.ok(has("grp_new"));
  h.hostState.contacts.push({ lorebookId: "grp_old", displayName: "Old host", isGroup: true, memberIds: [ME, "char_mira"] });
  await h.passage({ source: "texting", threadId: "grp_old", contactId: "grp_old", isGroup: true, memberIds: [ME, "char_mira"], text: "Hello.", messages: [{ msgId: "g1", senderId: ME, text: "Hello." }] });
  assert.ok(has("grp_old"));
});

await test("39. Story: each person takes off only the own toy", async () => {
  const run = async (text, priorText = "") => {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.addToy("My Egg", ME);
    await h.addToy("Her Egg", "char_mira");
    await h.passage({ source: "story", text, priorText, characterIds: [] });
    return [h.dev("My Egg").equipped, h.dev("Her Egg").equipped];
  };
  const none = [true, true], mine = [false, true], hers = [true, false];
  assert.deepEqual(await run("Mira feels the egg stop. She pulls it out."), hers);
  assert.deepEqual(await run("She pulls it out.", "Mira feels the egg stop."), hers);
  assert.deepEqual(await run("Mira looks at you and slowly pulls it out, and the egg is still warm."), hers);
  assert.deepEqual(await run("I look at Mira and pull it out."), mine);
  assert.deepEqual(await run("Mira watches the egg as I pull it out."), mine);
  assert.deepEqual(await run("You pull it out."), mine);
  assert.deepEqual(await run("Alex smiles. She pulls it out."), mine);
  assert.deepEqual(await run("Nora holds an egg. She pulls it out."), none, "Nora wears no toy");
  assert.deepEqual(await run("Mira opens her coat. She takes it off."), none, "a coat");
  assert.deepEqual(await run("Mira feels the egg. She does not pull it out."), none);
  assert.deepEqual(await run("Mira points at the egg. \"I pull it out when I want,\" she says."), none, "spoken words");
  assert.deepEqual(await run("She pulls it out."), none, "nobody has a name");
  assert.deepEqual(await run("I remove the plate."), none);
  assert.deepEqual(await run("Mira locks the door. She pulls the egg out and puts it in her bag."), hers);
  assert.deepEqual(await run("Mira sighs and takes out the small egg."), hers);
  assert.deepEqual(await run("You slip your egg out."), mine);
  assert.deepEqual(await run("Mira feels the egg. She takes her coat off."), none, "a coat");
  assert.deepEqual(await run("Mira pulls the plug out of the wall."), none, "a wall plug");
});

await test("40. Undo of a Pulse zap: story without a character list, a reply that changes no toy, and Redo", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("Egg", "char_mira", {}, 40);
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  const events = ev => h.hostState.broadcasts.filter(b => b.type === "naiphone:intimacy:applyEvent" && b.event === ev);
  const zap = async () => { await h.action("dev_zap", { deviceId: id }); return events("excitation_delta").pop().eventId; };
  const back = e => events("revert").filter(b => b.eventId === e);

  const z1 = await zap();
  await h.passage({ source: "story", text: "A quiet moment.", characterIds: [] });
  h.setHashes(h.getHashes().slice(0, -1));
  await h.navigate();
  assert.equal(back(z1).length, 1);
  assert.equal(back(z1)[0].characterId, "char_mira", "Pulse ignores an event without a character");

  const z2 = await zap();
  await h.passage(chat([{ msgId: "a1", senderId: ME, text: "Hi." }, { msgId: "a2", senderId: "char_mira", text: "Hello." }]));
  await h.replyRewrite({ requestId: "q", phase: "start", contactId: "char_mira", threadId: TID, msgIds: ["a2"], reason: "redo" });
  await h.messagesRemoved({ threadId: TID, msgIds: ["a2"], reason: "redo" });
  assert.equal(back(z2).length, 0, "the new reply reacts to the same zap");
  await h.passage(chat([{ msgId: "a3", senderId: "char_mira", text: "Hello again." }]));
  await h.messagesRemoved({ threadId: TID, msgIds: ["a3"], reason: "delete" });
  assert.equal(back(z2).length, 1);
});

await test("41. The goal burst editor keeps the typed numbers", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("nav", { screen: "programs" });
  await h.action("tip_toggle_editor");
  await h.action("goal_pick_pat", { pattern: "wave" }, { goal_intensity: 70, goal_duration: 9 });
  const root = h.hostState.lastRender.root;
  assert.equal(field(root, "goal_intensity").initialValue, 70);
  assert.equal(field(root, "goal_duration").initialValue, 9);
  await h.action("goal_save", {}, { goal_intensity: 70, goal_duration: 9 });
  assert.deepEqual(h.getState().personas[ME].goalBurst, { intensity: 70, pattern: "wave", durationMinutes: 9 });
});

await test("42. A Superchat with viewer lines after it, the same tip twice, and an old tip", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.tick(1000, 0, true, "sync");
  const id = await h.addToy("Egg", "char_mira", {}, 20);
  const push = tips => h.deliver("naiphone-ext-streamr", { type: "naiphone:stream:pushState", streamId: 7, streamerId: "char_mira", guestIds: [],
    recentChat: Array.from({ length: 6 }, (x, i) => ({ kind: "viewer", authorName: "V" + i, amount: 0, text: "Hi" })), recentTips: tips });
  const tip = n => ({ id: "sc_" + n, authorName: "Alex", amount: 250, text: "Go!" });
  await push([tip(1)]);
  await h.action("dev_edit", { deviceId: id });
  await h.action("dev_pick_ctrl", { controllerId: "stream" });
  await h.action("dev_save", {}, { dev_name: "Egg", dev_power_max: 100 });
  await push([tip(1)]);
  assert.equal(h.dev("Egg").intensity, 20, "a tip from before the stream held the remote");
  await push([tip(1), tip(2)]);
  assert.equal(h.dev("Egg").intensity, 80);
  await h.tick(1004, 4);
  assert.equal(h.dev("Egg").intensity, 20);
  await push([tip(1), tip(2), tip(3)]);
  assert.equal(h.dev("Egg").intensity, 80, "the same amount and text again");
});

await test("43. Save asks for the permission, and the keyholder comes back", async () => {
  const h = createVibesHarness({ lorebookEdit: false });
  await h.boot();
  await h.open();
  await h.action("dev_new");
  await h.action("dev_pick_arch", { archetype: "plug" });
  await h.action("dev_pick_keyholder", { id: "char_nora" });
  await h.action("dev_pick_ai", { mode: "manual" });
  await h.action("dev_save", {}, { dev_name: "Plug", dev_wearer: "char_mira", dev_power_max: 100, dev_lock_mod: true });
  await h.action("nav", { screen: "settings" });
  h.hostState.grant = false;
  await h.action("data_save");
  assert.equal(h.hostState.loreEntries.length, 0);
  assert.ok(collectText(h.hostState.lastRender.root).join("|").includes("Not saved."));
  h.hostState.grant = true;
  await h.action("data_save");
  assert.deepEqual([...h.hostState.permissionAsks], ["lorebookEdit", "lorebookEdit"]);
  const h2 = createVibesHarness({ loreEntries: h.hostState.loreEntries });
  await h2.boot();
  await h2.open();
  await h2.action("data_load");
  const d = h2.dev("Plug");
  assert.deepEqual([d.lockedById, d.chastityLockModifier, d.controllerAiOverride], ["char_nora", true, "manual"]);
});

await test("44. Undo of a Tease Cut at the edge: a tap, a cue in the reply, and Redo", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("Egg", "char_mira", {}, 65, "char_mira");
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:result", snapshots: { char_mira: { arousal: 92, arousalBand: "edge", composure: 20, profileSummary: {} } }, mutedThreadIds: [] });
  const cuts = () => h.hostState.broadcasts.filter(b => b.type === "naiphone:intimacy:clearStimulus" && b.reason === "tease_cut");
  const back = e => h.hostState.broadcasts.filter(b => b.type === "naiphone:intimacy:applyEvent" && b.event === "revert" && b.eventId === e).length;
  const reply = (msgId, text) => h.passage(chat([{ msgId, senderId: "char_mira", text }]));
  const redo = async msgId => {
    await h.replyRewrite({ requestId: "q" + msgId, phase: "start", contactId: "char_mira", threadId: TID, msgIds: [msgId], reason: "redo" });
    await h.messagesRemoved({ threadId: TID, msgIds: [msgId], reason: "redo" });
  };

  // A tap: the cut waits for the new reply on Redo, and goes away with the last reply.
  await h.action("dev_cut", { deviceId: id });
  const tap = cuts().pop().eventId;
  assert.ok(tap);
  await reply("b1", "Hello.");
  await redo("b1");
  assert.equal(back(tap), 0, "the new reply reacts to the same cut");
  await reply("b2", "Hello again.");
  await h.messagesRemoved({ threadId: TID, msgIds: ["b2"], reason: "delete" });
  assert.equal(back(tap), 1);

  // A cue in the reply: the cut goes away with that reply, also on Redo.
  await h.action("dev_preset", { deviceId: id, value: 65 });
  await reply("b3", "So close. I turn it off to tease you.");
  assert.equal(h.dev("Egg").intensity, 0);
  const cue = cuts().pop().eventId;
  assert.ok(cue && cue !== tap);
  await h.replyRewrite({ requestId: "qx", phase: "start", contactId: "char_mira", threadId: TID, msgIds: ["b3"], reason: "redo" });
  assert.equal(back(cue), 0, "the Redo can still fail");
  await h.messagesRemoved({ threadId: TID, msgIds: ["b3"], reason: "redo" });
  assert.equal(back(cue), 1);
  await reply("b4", "Hello.");
  await h.messagesRemoved({ threadId: TID, msgIds: ["b4"], reason: "delete" });
  assert.equal(back(cue), 1, "only once");
});

await test("45. Visual cue tags in standalone mode (tiers, zap, public audible, edgingCap, clear)", async () => {
  const h = createVibesHarness({
    locations: { __PROTAGONIST__: { source: "mapr", locationName: "Cafe", placeCategory: "public", isPublic: true, locationProvider: { running: true } } }
  });
  await h.boot();
  await h.open();
  const id = await h.addToy("LoudEgg", "__PROTAGONIST__", { dev_noise: "loud" }, 0, "char_mira");

  await h.action("dev_preset", { deviceId: id, value: 30 });
  let entry = h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__;
  assert.ok(entry && entry.tags.includes("slight blush"), "low tier cue");
  assert.ok(entry.tags.includes("trying to stay composed"), "public audible cue");

  await h.action("dev_preset", { deviceId: id, value: 75 });
  entry = h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__;
  assert.ok(entry.tags.includes("heavy blush") && entry.tags.includes("biting lip"), "high tier cue");

  await h.action("dev_preset", { deviceId: id, value: 95 });
  entry = h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__;
  assert.ok(entry.tags.includes("deep blush") && entry.tags.includes("sweat"), "peak tier cue");

  await h.action("dev_edge", { deviceId: id });
  entry = h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__;
  assert.ok(entry.tags.includes("restrained expression"), "edgingCap cue");

  await h.action("dev_zap", { deviceId: id });
  entry = h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__;
  assert.ok(entry.tags.includes("startled expression") && entry.tags.includes("gasping"), "pendingZap cue");

  await h.action("stop_all");
  assert.equal(Object.keys(h.hostState.visualTags.tagsByCharacterId).length, 0, "Stop All clears visual tags");

  await h.action("dev_preset", { deviceId: id, value: 50 });
  assert.ok(h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__, "re-emits when restarted");
  await h.action("set_toggle", {}, { set_visual_tags: false });
  assert.equal(Object.keys(h.hostState.visualTags.tagsByCharacterId).length, 0, "turning off visualTags clears tags");

  await h.action("set_toggle", {}, { set_visual_tags: true });
  assert.ok(h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__, "turning on visualTags re-emits tags");
  await h.deliver("naiphone-core", { type: "host:adult-changed", adultContentEnabled: false });
  assert.equal(Object.keys(h.hostState.visualTags.tagsByCharacterId).length, 0, "adultChanged(false) clears tags");
});

await test("46. Visual cue tags Pulse anti-duplication and Streamr mood yield", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("PulseEgg", "__PROTAGONIST__", { dev_noise: "whisper" }, 65, "char_mira");
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  await h.action("dev_preset", { deviceId: id, value: 80 });
  const pulseEntry = h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__;
  assert.ok(pulseEntry && pulseEntry.tags.includes("biting lip"), "Vibes distinctive cue emitted with Pulse");
  assert.ok(!pulseEntry.tags.includes("blush") && !pulseEntry.tags.includes("sweat"), "does not duplicate Pulse blush/sweat tags");

  // Streamr mood yield: streamer wearing active toy with Streamr mood active clears Vibes visual tags, even when not controlled by "stream".
  await h.deliver("naiphone-ext-streamr", {
    type: "naiphone:stream:pushState",
    streamId: 1,
    streamerId: "__PROTAGONIST__",
    mood: "flustered"
  });
  assert.equal(h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__, undefined, "yields visual tags when Streamr owns mood");

  await h.deliver("naiphone-ext-streamr", { type: "naiphone:stream:clear" });
  assert.ok(h.hostState.visualTags.tagsByCharacterId.__PROTAGONIST__, "restores visual tags when Streamr clears");
});

await test("47. Background contact mischief (off by default, Stealth, cooldown, epoch abort, muted, busy)", async () => {
  const origRandom = Math.random;
  try {
    Math.random = () => 0;
    const h = createVibesHarness({
      locations: { __PROTAGONIST__: { source: "mapr", locationName: "Library", placeCategory: "public", isPublic: true, locationProvider: { running: true } } },
      budgetReply: "Mira: Check your phone. Turning it up just a little."
    });
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("HiddenEgg", "__PROTAGONIST__", { dev_noise: "loud" }, 0, "char_mira");

    // Off by default.
    await h.backgroundTick(1);
    assert.equal(h.hostState.appendedMessages.length, 0, "disabled by default");

    // Enable background mischief and Public Stealth.
    await h.action("set_toggle", {}, { set_bg_mischief: true });
    await h.action("dev_stealth", { deviceId: id });

    // Busy guard blocks mischief.
    h.hostState.generationBusy = true;
    await h.backgroundTick(1);
    assert.equal(h.hostState.appendedMessages.length, 0, "skips when generation is busy");
    h.hostState.generationBusy = false;

    // Muted thread blocks mischief.
    await h.action("modal_toggle_mute", { threadId: TID });
    await h.backgroundTick(1);
    assert.equal(h.hostState.appendedMessages.length, 0, "skips when controller thread is muted");
    await h.action("modal_toggle_mute", { threadId: TID });

    // Active mischief sends message and turns motor on (respecting Public Stealth cap).
    await h.backgroundTick(1);
    assert.equal(h.hostState.appendedMessages.length, 1, "appends one contact text");
    assert.equal(h.hostState.appendedMessages[0].contactId, "char_mira");
    assert.equal(h.hostState.appendedMessages[0].messages[0].from, "contact");
    assert.equal(h.dev("HiddenEgg").intensity, 35, "motor started at tease preset (35%)");
    assert.notEqual(h.dev("HiddenEgg").audibleRisk, "audible", "Public Stealth keeps noise risk below audible");

    // Cooldown prevents immediate second mischief tick.
    await h.backgroundTick(1);
    assert.equal(h.hostState.appendedMessages.length, 1, "respects 2h persona cooldown");

    // Advance clock past 3h, recharge after the >=120m shutoff drained battery, and test mid-generation Stop All / controlEpoch abort.
    await h.tick(1240, 240, true, "delta");
    await h.action("dev_charge", { deviceId: id });
    h.hostState.beforeBudgetReply = async () => {
      h.hostState.beforeBudgetReply = null;
      await h.action("stop_all");
    };
    await h.backgroundTick(1);
    assert.equal(h.hostState.beforeBudgetReply, null, "mid-generation hook fired");
    assert.equal(h.hostState.appendedMessages.length, 1, "mid-generation Stop All aborts delivery");
    assert.equal(h.dev("HiddenEgg").controllerId, null, "Stop All removes controller");
  } finally {
    Math.random = origRandom;
  }
});

await test("48. <<<VIBES_DATA>>> round-trip preserves visual_tags and background_mischief settings", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("set_toggle", {}, { set_visual_tags: false, set_bg_mischief: true });
  await h.action("nav", { screen: "settings" });
  await h.action("data_save");
  const saved = h.hostState.loreEntries.find(e => String(e.text || "").includes("<<<VIBES_DATA>>>"));
  assert.ok(saved, "Expected <<<VIBES_DATA>>> entry saved");
  assert.ok(saved.text.includes("visual_tags: false"));
  assert.ok(saved.text.includes("background_mischief: true"));

  const h2 = createVibesHarness({ loreEntries: [saved] });
  await h2.boot();
  await h2.open();
  await h2.action("nav", { screen: "settings" });
  await h2.action("data_load");
  assert.equal(h2.getState().settings.visualTags, false);
  assert.equal(h2.getState().settings.backgroundMischief, true);
});

await test("49. Let contact act now redraws on success, hold, invalid JSON, error, and updates modal", async () => {
  const h = createVibesHarness({
    budgetReply: JSON.stringify({ intensity: 60, pattern: "wave", edgingCap: true, action: "set" })
  });
  await h.boot();
  await h.open();
  const id = await h.addToy("ActEgg", "__PROTAGONIST__", { dev_noise: "whisper" }, 20, "char_mira");

  // 1. Valid JSON updates device, replaces "Asking ...", and redraws lastRender.
  await h.action("dev_contact_act", { deviceId: id });
  assert.equal(h.dev("ActEgg").intensity, 60);
  assert.equal(h.dev("ActEgg").pattern, "wave");
  assert.equal(h.dev("ActEgg").edgingCap, true);
  let txt = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(!txt.includes("Asking "), "clears Asking notice on success");
  assert.ok(txt.includes("Mira set ActEgg to 60% (wave)."), "shows updated result notice");

  // 2. "action": "hold" updates statusNotice and redraws.
  h.hostState.budgetReply = JSON.stringify({ action: "hold" });
  await h.action("dev_contact_act", { deviceId: id });
  txt = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(txt.includes("Mira kept ActEgg at 60% (wave)."), "shows hold notice");

  // 3. Empty/non-JSON reply clears "Asking ..." and redraws.
  h.hostState.budgetReply = "";
  await h.action("dev_contact_act", { deviceId: id });
  txt = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(txt.includes("Mira did not return a valid remote action for ActEgg."), "shows invalid JSON notice");

  // 4. RPC error clears "Asking ..." and redraws.
  h.hostState.budgetReply = new Error("timeout");
  await h.action("dev_contact_act", { deviceId: id });
  txt = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(txt.includes("Could not reach Mira for ActEgg."), "shows error notice");

  // 5. Triggering from vibes_quick updates via app:update-modal instead of reopening.
  h.hostState.budgetReply = JSON.stringify({ action: "hold" });
  const prevUpdates = h.hostState.modalUpdates.length;
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: ["__PROTAGONIST__", "char_mira"] });
  await h.action("dev_contact_act", { deviceId: id }, {}, undefined, "vibes_quick");
  assert.ok(h.hostState.modalUpdates.length > prevUpdates, "updates modal via app:update-modal");
  assert.equal(h.hostState.modalUpdates[h.hostState.modalUpdates.length - 1].type, "app:update-modal");
  const modalTxt = collectText(h.hostState.modalUpdates[h.hostState.modalUpdates.length - 1]).join(" ");
  assert.ok(modalTxt.includes("Mira kept ActEgg at 60% (wave)."), "modal shows updated notice");
});

await test("50. Quick Remote Modal roleplay message (preview, send, error retry, Auto-RP, mute, round-trip)", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("ModalEgg", "char_mira", { dev_noise: "whisper" }, 0, "__PROTAGONIST__");

  // Open Quick Remote Modal for Mira.
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: ["__PROTAGONIST__", "char_mira"] });
  assert.ok(h.hostState.modals.vibes_quick, "modal opened");

  // Preset, pattern, and edge changes inside vibes_quick show RP preview without auto-sending.
  await h.action("dev_preset", { deviceId: id, value: 65 }, {}, undefined, "vibes_quick");
  assert.equal(h.hostState.roleplaySent.length, 0, "Auto-RP is off by default");
  let mTxt = collectText(h.hostState.modals.vibes_quick).join(" ");
  assert.ok(mTxt.includes("Message for the chat:") && mTxt.includes("Send to chat & react"), "shows RP preview and send button");
  assert.ok(mTxt.includes("65%"), "preview includes intensity");

  await h.action("dev_pattern", { deviceId: id, pattern: "pulse" }, {}, undefined, "vibes_quick");
  await h.action("dev_edge", { deviceId: id }, {}, undefined, "vibes_quick");
  mTxt = collectText(h.hostState.modals.vibes_quick).join(" ");
  assert.ok(mTxt.includes("edge cap on"), "edge toggle updates RP preview");

  // Host error preserves pending RP and keeps modal open with warning.
  h.hostState.roleplayError = "A reply is already generating";
  await h.action("modal_send_rp", {}, {}, undefined, "vibes_quick");
  assert.equal(h.hostState.roleplaySent.length, 0, "error prevents send");
  assert.ok(h.hostState.modals.vibes_quick, "modal stays open on error");
  mTxt = collectText(h.hostState.modals.vibes_quick).join(" ");
  assert.ok(mTxt.includes("A reply is already generating") && mTxt.includes("Send to chat & react"), "keeps RP ready for retry");

  // Retry succeeds, sends roleplay with source Vibes and triggerReply true, and closes modal.
  h.hostState.roleplayError = null;
  await h.action("modal_send_rp", {}, {}, undefined, "vibes_quick");
  assert.equal(h.hostState.roleplaySent.length, 1);
  assert.equal(h.hostState.roleplaySent[0].contactId, "char_mira");
  assert.equal(h.hostState.roleplaySent[0].source, "Vibes");
  assert.equal(h.hostState.roleplaySent[0].triggerReply, true);
  assert.equal(h.hostState.modals.vibes_quick, undefined, "closes modal after send");

  // Reopen, toggle Auto-RP On, and verify dev_zap sends immediately and closes modal.
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: ["__PROTAGONIST__", "char_mira"] });
  await h.action("modal_toggle_autorp", {}, {}, undefined, "vibes_quick");
  assert.equal(h.getState().settings.modalAutoSendRp, true);
  await h.action("dev_zap", { deviceId: id }, {}, undefined, "vibes_quick");
  assert.equal(h.hostState.roleplaySent.length, 2, "Auto-RP sends zap immediately");
  assert.ok(h.hostState.roleplaySent[1].text.includes("zap"), "zap RP text mentions zap");
  assert.equal(h.hostState.modals.vibes_quick, undefined, "Auto-RP closes modal");

  // Muted thread suppresses Auto-RP even when Auto-RP is On.
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: ["__PROTAGONIST__", "char_mira"] });
  await h.action("modal_toggle_mute", { threadId: TID }, {}, undefined, "vibes_quick");
  await h.action("dev_preset", { deviceId: id, value: 40 }, {}, undefined, "vibes_quick");
  assert.equal(h.hostState.roleplaySent.length, 2, "muted thread skips Auto-RP");
  assert.ok(h.hostState.modals.vibes_quick, "modal stays open when muted");

  // <<<VIBES_DATA>>> round-trip preserves modal_auto_send_rp.
  await h.action("nav", { screen: "settings" });
  await h.action("data_save");
  const saved = h.hostState.loreEntries.find(e => String(e.text || "").includes("<<<VIBES_DATA>>>"));
  assert.ok(saved && saved.text.includes("modal_auto_send_rp: true"), "exported modal_auto_send_rp");

  const h2 = createVibesHarness({ loreEntries: [saved] });
  await h2.boot();
  await h2.open();
  await h2.action("nav", { screen: "settings" });
  await h2.action("data_load");
  assert.equal(h2.getState().settings.modalAutoSendRp, true, "imported modal_auto_send_rp");
});

await test("51. A voice call: what the contact hears, from the remote or without it", async () => {
  const ready = h => h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  const body = (h, tid) => (h.getCtx()?.threadSections || []).find(s => s.threadId === tid)?.body || "";
  const call = (h, channel, extra = {}) => h.deliver("naiphone-core", { type: "naiphone:thread:channelChanged", requestId: "ch1", contactId: "char_mira", threadId: TID, memberIds: ["char_mira", ME], nearbyIds: [], channel, callId: "k1", callState: channel === "call" ? "live" : "ended", ...extra });
  const start = async () => { const h = createVibesHarness({ apiVersion: "1.14" }); await h.boot(); await h.open(); await ready(h); return h; };
  const buzz = "On the call: a low buzz is audible on Alex's end (Mira does not know what it is).";
  for (const [level, noise, risk] of [[20, "whisper", "silent"], [40, "standard", "quiet"], [80, "loud", "audible"]]) {
    const h = await start();
    await h.addToy("My Egg", ME, { dev_noise: noise }, level);
    assert.equal(h.dev("My Egg").audibleRisk, risk);
    await call(h, "call");
    assert.equal(body(h, TID).includes(buzz), risk === "audible", risk);
    assert.ok(!body(h, TID).includes("My Egg"), "the contact does not learn about the toy");
    await call(h, "text");
    assert.ok(!body(h, TID).includes("On the call"), "a text chat has no line about the call");
  }
  const c = await start();
  await c.addToy("My Egg", ME, { dev_noise: "loud" }, 80, "char_mira");
  await call(c, "call");
  assert.ok(body(c, TID).includes("(audible buzz over the call)") && !body(c, TID).includes("does not know what it is"));
  const q = await start();
  await q.addToy("My Egg", ME, { dev_noise: "standard" }, 40, "char_mira");
  await call(q, "call");
  assert.ok(body(q, TID).includes("Mira controls Alex's My Egg:") && !body(q, TID).includes("You control") && !body(q, TID).includes("buzz nearby") && !body(q, TID).includes("over the call"));

  const w = await start();
  await w.addToy("Her Egg", "char_mira", {}, 60);
  await call(w, "call");
  assert.ok(body(w, TID).includes("On the call: Mira can hide the vibration from Her Egg only as well as Mira's voice allows."));
  assert.ok(w.hostState.broadcasts.some(m => m.type === "naiphone:thread:channelChangedReady" && m.requestId === "ch1"), "the host gets its answer");
  // The command of a spoken line counts. A sound between asterisks does not.
  const say = text => w.passage({ source: "texting", text: "Alex: " + text, threadId: TID, contactId: "char_mira", msgIds: ["s" + text.length], memberIds: [ME, "char_mira"], inPerson: false, channel: "call", callId: "k1", messages: [{ msgId: "s" + text.length, senderId: ME, text }] });
  const was = w.dev("Her Egg").intensity;
  await say("*I turn it up* hello");
  assert.equal(w.dev("Her Egg").intensity, was);
  await say("I turn it up.");
  assert.ok(w.dev("Her Egg").intensity > was);
  // A host before API 1.14 sends no channel.
  await w.passage({ source: "texting", text: "Alex: Hi.", threadId: TID, contactId: "char_mira", memberIds: [ME, "char_mira"], inPerson: false });
  assert.ok(!body(w, TID).includes("On the call"));
});

await test("52. Quick Remote Modal updates in place via app:update-modal and exposes player tab", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("InPlaceEgg", "char_mira", { dev_noise: "whisper" }, 0, ME);

  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: [ME, "char_mira"] });
  const initModal = h.hostState.modals.vibes_quick;
  assert.equal(initModal.type, "app:open-modal", "initial open uses app:open-modal");
  const tabLabels = buttons({ content: initModal.content }).filter(b => b.actionId === "modal_wearer").map(b => b.text);
  // 1.5.0: a tab shows the state of the toys after the name, for example "Mira · off".
  assert.ok(tabLabels.some(l => l.indexOf("Mira") === 0) && tabLabels.some(l => l.indexOf("Alex (You)") === 0), "player persona tab should be available");

  const prevUpdates = h.hostState.modalUpdates.length;
  await h.action("dev_preset", { deviceId: id, value: 65 }, {}, undefined, "vibes_quick");
  await h.action("dev_pattern", { deviceId: id, pattern: "pulse" }, {}, undefined, "vibes_quick");
  await h.action("dev_edge", { deviceId: id }, {}, undefined, "vibes_quick");
  await h.action("modal_wearer", { wearerId: ME }, {}, undefined, "vibes_quick");
  await h.action("modal_wearer", { wearerId: "char_mira" }, {}, undefined, "vibes_quick");
  await h.action("modal_toggle_mute", { threadId: TID }, {}, undefined, "vibes_quick");
  assert.equal(h.hostState.modalUpdates.length - prevUpdates, 6, "all in-modal actions must use app:update-modal");

  // Pending RP accumulates multiple changes instead of overwriting the prior change.
  // 1.4.1: intensity and pattern of one toy make one sentence about the end state.
  const mTxt = collectText({ content: h.hostState.modals.vibes_quick.content }).join(" ");
  assert.ok(mTxt.includes("on to 65% pulse") && mTxt.includes("edge cap on"), "combined RP preview should include the end state and edge cap");
  assert.ok(!mTxt.includes("steady") && !mTxt.includes("pulse pattern"), "no second sentence with the old pattern");

  // modal_disconnect records RP when disconnecting.
  await h.action("modal_disconnect", { deviceId: id }, {}, undefined, "vibes_quick");
  const mTxt2 = collectText({ content: h.hostState.modals.vibes_quick.content }).join(" ");
  assert.ok(mTxt2.includes("disconnects the remote"), "modal_disconnect should record RP");
});

await test("53. Pinned header, active-motor STOP ALL strip, alert badge clearing, and notice colors", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  const id = await h.addToy("AlertEgg", "char_mira", {}, 80, ME);

  // Overstimulated sets alert badge and stops motor.
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:event", kind: "overstimulated", characterId: "char_mira" });
  await h.action("nav", { screen: "remote" });
  assert.ok(collectText(h.hostState.lastRender.root).join(" ").includes("Overstimulated — stopped"));

  // Manual restart clears the stale overstimulated badge.
  await h.action("dev_preset", { deviceId: id, value: 40 });
  assert.ok(!collectText(h.hostState.lastRender.root).join(" ").includes("Overstimulated — stopped"), "restarting clears overstimulated badge");

  // Non-Remote tab shows pinned active-motor STOP ALL strip.
  await h.action("nav", { screen: "settings" });
  const root = h.hostState.lastRender.root;
  assert.equal(h.hostState.lastRender.bodyStyle.overflowY, "hidden", "outer body does not scroll");
  const pinnedHeader = root.content[0];
  const scrollBody = root.content[1];
  assert.equal(pinnedHeader.style.flexShrink, "0");
  assert.equal(scrollBody.style.overflowY, "auto");
  assert.ok(buttons(pinnedHeader).some(b => b.text === "STOP ALL"), "STOP ALL strip is pinned on non-Remote tabs");

  // Saving an invalid custom program sets error color on the pinned notice banner.
  await h.action("nav", { screen: "programs" });
  await h.action("prog_toggle_editor");
  await h.action("prog_save_custom", {}, { prog_name: "BadProg", prog_steps: "50 bogustypo 5m" });
  const pinnedTxt = collectText(h.hostState.lastRender.root.content[0]).join(" ");
  assert.ok(pinnedTxt.includes("Unknown pattern"), "invalid pattern shows error notice in pinned header");
  const bannerBox = h.hostState.lastRender.root.content[0].content.find(n => n.content && n.content[0] && n.content[0].kind === "box");
  assert.equal(bannerBox.content[0].content[0].style.color, "#f87171", "error notice uses dangerText color");
});

await test("54. Custom program validation, edit flow, and Auto-Edge empty hint", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
  await h.action("nav", { screen: "programs" });

  // Pulse connected with no equipped toy shows helpful Auto-Edge empty hint.
  const progTxt = collectText(h.hostState.lastRender.root).join(" ");
  assert.ok(progTxt.includes("Put a toy on someone in Toys to use Auto-Edge."), "shows Auto-Edge empty hint");

  // Valid custom program saves, then edits in place.
  await h.action("prog_toggle_editor");
  await h.action("prog_save_custom", {}, { prog_name: "Warm Wave", prog_steps: "25 steady 5m, 60 wave 5m edge_cap", prog_repeat: true });
  const p = h.getState().personas[ME];
  const customId = Object.keys(p.programs).find(k => !p.programs[k].builtIn);
  assert.ok(customId && p.programs[customId].name === "Warm Wave");
  await h.action("prog_edit", { programId: customId });
  assert.equal(field(h.hostState.lastRender.root, "prog_name").initialValue, "Warm Wave");
  await h.action("prog_save_custom", {}, { prog_name: "Warm Wave 2", prog_steps: "30 pulse 4m stealth_cap", prog_repeat: false });
  assert.equal(h.getState().personas[ME].programs[customId].name, "Warm Wave 2");
  assert.equal(h.getState().personas[ME].programs[customId].steps[0].stealthCap, true);
});

await test("55. Profiles owned-toy toggle and Device Save & Equip flow", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();

  // Profiles toggles and saves owns.
  await h.action("nav", { screen: "profile" });
  await h.action("prof_pick", { contactId: "char_mira" });
  await h.action("prof_toggle_own", { archetype: "egg" });
  await h.action("prof_toggle_own", { archetype: "plug" });
  assert.ok(buttons(h.hostState.lastRender.root).some(b => b.text === "Save profile (unsaved changes)"), "dirty indicator shows on Save profile");
  await h.action("prof_save", {}, { prof_limits: "" });
  assert.deepEqual(h.getState().profiles.char_mira.overrides.owns, ["egg", "plug"]);

  // Device Save & Equip creates and equips a new toy in one step, navigating to Remote.
  await h.action("dev_new");
  await h.action("dev_pick_wearer", { wearerId: "char_mira" });
  await h.action("dev_save", { equipAfter: true }, { dev_name: "Instant Egg", dev_power_max: 80 });
  const saved = h.dev("Instant Egg");
  assert.ok(saved && saved.equipped === true, "Save & Equip equips new toy");
  assert.ok(collectText(h.hostState.lastRender.root).join(" ").includes("Active Toys"), "Save & Equip opens Remote tab");
  assert.ok(collectText(h.hostState.lastRender.root).join(" ").includes("Cap 80%"), "Remote card shows powerMax cap when below 100");
});

await test("56. UI review 1.4.1: profile drafts, one RP sentence, lock options, Load asks, STOP ALL", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const text = () => collectText(h.hostState.lastRender.root).join(" ");

  // Empty Remote: STOP ALL has nothing to stop.
  assert.ok(buttons(h.hostState.lastRender.root).find(b => b.text === "STOP ALL").disabled === true, "STOP ALL is gray with nothing to stop");

  // A chosen style stays as a draft when you look at another contact, and Discard drops it.
  await h.action("nav", { screen: "profile" });
  await h.action("prof_pick", { contactId: "char_mira" });
  await h.action("prof_pick_field", { field: "style", value: "playful" });
  await h.action("prof_pick", { contactId: ME }, { prof_limits: "pain", prof_note: "" });
  assert.ok(buttons(h.hostState.lastRender.root).some(b => b.actionId === "prof_pick" && b.text.endsWith(" •")), "the contact with a draft has a dot");
  await h.action("nav", { screen: "remote" });
  await h.action("nav", { screen: "profile" });
  await h.action("prof_pick", { contactId: "char_mira" });
  assert.ok(text().includes("Save profile (unsaved changes)"), "the draft is back");
  assert.equal(field(h.hostState.lastRender.root, "prof_limits").initialValue, "pain", "typed limits are back");
  await h.action("prof_save", {}, {});
  assert.equal(h.getState().profiles.char_mira.overrides.style, "playful");
  assert.deepEqual(h.getState().profiles.char_mira.overrides.limits, ["pain"]);
  await h.action("prof_pick_field", { field: "style", value: "cruel" });
  await h.action("prof_discard");
  assert.equal(h.getState().profiles.char_mira.overrides.style, "playful", "Discard keeps the saved value");
  assert.ok(!text().includes("unsaved changes"));

  // The lock options show only for a lockable toy.
  await h.action("dev_new");
  await h.action("dev_fold_adv");
  assert.ok(!text().includes("cannot climax") && !text().includes("Keyholder"), "an egg has no lock options");
  await h.action("dev_pick_arch", { archetype: "plug" });
  assert.ok(text().includes("cannot climax") && text().includes("Keyholder"), "a plug has the lock options");
  assert.ok(!text().includes("Hook A") && !text().includes("orgasm_lock"), "no internal names");

  // Quick Remote: High, then Wave, gives one sentence about the end state.
  const id = await h.addToy("ReviewEgg", "char_mira", {}, 0, ME);
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: [ME, "char_mira"] });
  await h.action("dev_preset", { deviceId: id, value: 85 }, {}, undefined, "vibes_quick");
  await h.action("dev_pattern", { deviceId: id, pattern: "wave" }, {}, undefined, "vibes_quick");
  const rp = collectText({ content: h.hostState.modals.vibes_quick.content }).find(x => x.indexOf("on to 85%") >= 0) || "";
  assert.ok(rp.includes("on to 85% wave"), rp);
  assert.ok(!rp.includes("steady") && rp.split(".").filter(s => s.trim()).length === 1, "one sentence: " + rp);

  // Load asks first.
  await h.action("nav", { screen: "settings" });
  await h.action("data_load_ask");
  assert.ok(buttons(h.hostState.lastRender.root).some(b => b.actionId === "data_load" && b.text === "Load now"));
  await h.action("data_load_cancel");
  assert.ok(!buttons(h.hostState.lastRender.root).some(b => b.actionId === "data_load"));
});

await test("57. UX review 1.5.0: names, remote holder, program notice, unlinked toy, short cards, long lists", async () => {
  const many = ["Ada", "Bea", "Cal", "Dee", "Eli", "Fay", "Gus", "Hal", "Ivy"].map(n => ({ lorebookId: "char_" + n.toLowerCase(), displayName: n, isGroup: false, inContacts: true }));
  const adultMap = { __PROTAGONIST__: true };
  many.forEach(c => { adultMap[c.lorebookId] = true; });
  const h = createVibesHarness({ contacts: many, adultMap });
  await h.boot();
  await h.open();
  const root = () => h.hostState.lastRender.root;
  const text = () => collectText(root()).join(" ");

  // A new toy is named after its type, and the name follows the type until the player types one.
  await h.action("dev_new");
  assert.equal(field(root(), "dev_name").initialValue, "Egg");
  await h.action("dev_pick_arch", { archetype: "plug" }, { dev_name: "Egg" });
  assert.equal(field(root(), "dev_name").initialValue, "Plug");
  await h.action("dev_save", {}, { dev_name: "Plug" });
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Plug" });
  assert.ok(h.dev("Plug") && h.dev("Plug 2"), "a new toy never takes the name of another toy");

  // Ten people: the form shows a short list and "All 10".
  await h.action("dev_new");
  const wearBtns = () => buttons(root()).filter(b => b.actionId === "dev_pick_wearer");
  assert.ok(wearBtns().length <= 5, "short list: " + wearBtns().length);
  assert.ok(buttons(root()).some(b => b.text === "All 10 ▸"));
  await h.action("picker_toggle", { key: "wearer" });
  assert.equal(wearBtns().length, 10);

  // A contact holds the remote: the controls are gray, and Take remote unlocks them.
  const held = await h.addToy("Held", "char_ada", {}, 0, "char_ada");
  await h.action("nav", { screen: "remote" });
  const preset = (id) => buttons(root()).find(b => b.actionId === "dev_preset" && b.payload.deviceId === id && b.payload.value === 65);
  assert.equal(preset(held).disabled, true);
  assert.ok(text().includes("Ada holds the remote"));
  await h.action("dev_take", { deviceId: held });
  assert.equal(preset(held).disabled, false);

  // A tap by hand on a running program says that the program stopped.
  await h.action("prog_pick_dev", { deviceId: held });
  await h.action("prog_start", { programId: "slow_warmup" });
  await h.action("dev_preset", { deviceId: held, value: 85 });
  assert.ok(text().includes("Slow Warmup stopped"), text());

  // Two worn toys: short cards, and More shows the patterns.
  const second = await h.addToy("Second", "char_bea", {}, 0, ME);
  await h.action("nav", { screen: "remote" });
  const patterns = (id) => buttons(root()).filter(b => b.actionId === "dev_pattern" && b.payload.deviceId === id);
  assert.equal(patterns(second).length, 0);
  await h.action("dev_card_more", { deviceId: second });
  assert.equal(patterns(second).length, 6);

  // An unlinked worn toy stays on the Remote with a way back.
  await h.action("dev_toggle_pair", { deviceId: second });
  assert.ok(text().includes("Not linked to the app"));
  assert.ok(buttons(root()).some(b => b.actionId === "dev_toggle_pair" && b.text === "Link to app"));

  // Help explains the controls.
  await h.action("remote_help");
  assert.ok(text().includes("Tease Cut: turns a running toy off"));
});

await test("58. 1.5.1: adult content off closes the Quick Remote, and a late tap changes nothing", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("Gate Egg", "char_mira", {}, 0, ME);
  const openQuick = () => h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: [ME, "char_mira"] });
  await openQuick();
  await h.action("dev_preset", { deviceId: id, value: 40 }, {}, undefined, "vibes_quick");
  await h.adultChanged(false);
  assert.ok(!h.hostState.modals.vibes_quick, "the Quick Remote closes");
  assert.equal(h.dev("Gate Egg").intensity, 0);
  for (const [a, pl] of [["dev_preset", { deviceId: id, value: 85 }], ["dev_zap", { deviceId: id }], ["modal_give_toy", { wearerId: ME, ownerId: ME, archetype: "ring", deviceId: "" }], ["modal_send_rp", {}]]) {
    await h.action(a, pl, {}, undefined, "vibes_quick");
  }
  await h.action("dev_preset", { deviceId: id, value: 85 });
  assert.equal(h.dev("Gate Egg").intensity, 0, "a late tap changes nothing");
  assert.equal(Object.keys(h.getState().personas[ME].devices).length, 1);
  assert.equal(h.hostState.roleplaySent.length, 0);

  // On again: the toy is off, and the old message is gone.
  await h.adultChanged(true);
  await openQuick();
  assert.ok(!collectText({ content: h.hostState.modals.vibes_quick.content }).some(x => x.includes("Message for the chat")));
  await h.action("dev_preset", { deviceId: id, value: 65 }, {}, undefined, "vibes_quick");
  assert.equal(h.dev("Gate Egg").intensity, 65, "the remote works again");

  // A chat with somebody who is not adult: the tap does nothing, but a stop works.
  await h.command("chat_status_bar", { contactId: "grp_mixed", threadId: "grp_mixed", isGroup: true, memberIds: [ME, "char_mira", "char_kid"] });
  await h.action("dev_preset", { deviceId: id, value: 100 }, {}, undefined, "vibes_quick");
  assert.equal(h.dev("Gate Egg").intensity, 65);
  await h.action("modal_stop_all", {}, {}, undefined, "vibes_quick");
  assert.equal(h.dev("Gate Egg").intensity, 0);

  // Adult content goes off while the contact thinks about a toy.
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "Late Plug", dev_wearer: "char_nora", dev_arch: "plug" });
  h.hostState.beforeBudgetReply = () => h.adultChanged(false);
  await h.action("dev_toggle_equip", { deviceId: h.dev("Late Plug").deviceId });
  await h.flush(30);
  assert.equal(h.dev("Late Plug").equipped, false);
});

await test("59. 1.5.1: Save and Load keep toys and programs apart", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const add = async (name, wearer, arch) => {
    await h.action("dev_new");
    await h.action("dev_save", {}, { dev_name: name, dev_wearer: wearer, dev_arch: arch || "egg" });
    return h.dev(name).deviceId;
  };
  const a = await add("Twin A", "char_mira");
  const b = await add("Twin B", "char_nora");
  await add("Egg [red]", ME, "plug");
  // Two toys with one name exist in old stories only, so make them in the stored state.
  const old = h.getState();
  old.personas[ME].devices[a].name = "Rose";
  old.personas[ME].devices[b].name = "Rose";
  const list = (x) => Object.values(x.getState().personas[ME].devices).map(d => [d.name, d.wearerId].join("@")).sort();
  const want = ["Egg [red]@" + ME, "Rose@char_mira", "Rose@char_nora"];
  const loreOf = (x) => x.hostState.loreEntries.find(e => e.displayName === "Vibes Data");
  const customs = (x) => Object.values(x.getState().personas[ME].programs).filter(g => !g.builtIn);

  const h2 = createVibesHarness({ initialState: old });
  await h2.boot();
  await h2.open();
  await h2.action("prog_toggle_editor");
  await h2.action("prog_save_custom", {}, { prog_name: "Mine", prog_steps: "25 steady 5m", prog_repeat: false });
  await h2.action("dev_edit", { deviceId: a });
  await h2.action("dev_pick_sync", { deviceId: b });
  await h2.action("dev_save", {}, { dev_name: "Rose" });
  assert.deepEqual(list(h2), want, "an old name that did not change stays");
  await h2.action("data_save");
  await h2.action("data_load");
  await h2.action("data_load");
  assert.deepEqual(list(h2), want);
  assert.equal(customs(h2).length, 1, "no second copy of a program");
  assert.equal(h2.getState().personas[ME].devices[a].syncWithDeviceId, b);
  assert.equal(h2.getState().personas[ME].devices[b].syncWithDeviceId, a);

  // Another story, loaded two times. Then an old entry without ids.
  const text = loreOf(h2).text;
  const noIds = text.split("\n").filter(x => !/^(device_id|program_id|sync_with_id):/.test(x)).join("\n");
  for (const t of [text, noIds]) {
    const h3 = createVibesHarness({ loreEntries: [{ id: "lb_1", displayName: "Vibes Data", text: t }] });
    await h3.boot();
    await h3.open();
    await h3.action("data_load");
    await h3.action("data_load");
    assert.deepEqual(list(h3), want);
    assert.equal(customs(h3).length, 1);
    const ds = Object.values(h3.getState().personas[ME].devices);
    const roses = ds.filter(d => d.name === "Rose");
    assert.equal(roses[0].syncWithDeviceId, roses[1].deviceId, "the two toys stay linked");
    assert.equal(roses[1].syncWithDeviceId, roses[0].deviceId);
  }
  await h2.action("dev_new");
  assert.equal(noIds.includes("_id: dev_"), false);

  // The same block in two entries still gives one set of toys.
  const h4 = createVibesHarness({ loreEntries: [{ id: "lb_1", displayName: "Vibes Data", text }, { id: "lb_2", displayName: "Copy", text: noIds }] });
  await h4.boot();
  await h4.open();
  await h4.action("data_load");
  assert.deepEqual(list(h4), want);

  // A new name in the entry renames the toy.
  loreOf(h2).text = text.replace("[DEVICE: Egg [red]]", "[DEVICE: Blue Plug]");
  await h2.action("data_load");
  assert.ok(h2.dev("Blue Plug") && !h2.dev("Egg [red]"));

  // An edit cannot take the name of another toy.
  await h2.action("dev_edit", { deviceId: h2.dev("Blue Plug").deviceId });
  await h2.action("dev_save", {}, { dev_name: "Rose" });
  assert.ok(h2.dev("Rose 2"));
});

await test("60. 1.5.1: Load takes a toy off when the wearer or the zone changes", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("Mover", "char_mira", {}, 85, ME);
  const stay = await h.addToy("Stayer", ME, {}, 85);
  await h.action("data_save");
  const e = h.hostState.loreEntries.find(x => x.displayName === "Vibes Data");
  const base = e.text;
  await h.action("data_load");
  assert.equal(h.dev("Mover").equipped, true, "nothing changed, so the toy stays on");
  assert.equal(h.dev("Mover").intensity, 85);

  e.text = base.replace("wearer_lorebook_id: char_mira", "wearer_lorebook_id: char_nora").replace(/power_max: 100/g, "power_max: 60");
  await h.action("data_load");
  const text = collectText(h.hostState.lastRender.root).join(" ");
  assert.equal(h.dev("Mover").wearerId, "char_nora");
  assert.equal(h.dev("Mover").equipped, false);
  assert.equal(h.dev("Mover").intensity, 0);
  assert.ok(text.includes("Mover changed, so equip it again"), text.slice(0, 200));
  assert.equal(h.dev("Stayer").equipped, true);
  assert.equal(h.dev("Stayer").intensity, 60, "the power follows a lower highest power");
  assert.ok(id && stay);
});

const customId = (h) => Object.values(h.getState().personas[ME].programs).find(g => !g.builtIn).programId;
const sessionOf = (h, id) => h.getState().personas[ME].sessions[id];
const makeProgram = async (h, name, steps) => {
  await h.action("nav", { screen: "programs" });
  await h.action("prog_toggle_editor");
  await h.action("prog_save_custom", {}, { prog_name: name, prog_steps: steps, prog_repeat: false });
};
const screenText = (h) => collectText(h.hostState.lastRender.root).join(" | ");

await test("61. 1.5.2: the first program uses the phone clock, and a step back keeps the time that is left", async () => {
  // The host answers the question for the time. An old host gives no answer, and then the first tick helps.
  for (const clockReply of [true, false]) {
    const h = createVibesHarness({ clockReply });
    await h.boot();
    await h.open();
    const id = await h.addToy("A", ME);
    await h.action("nav", { screen: "programs" });
    await h.action("prog_start", { programId: "slow_warmup" });
    if (clockReply) assert.equal(sessionOf(h, id).stepEndsAtTs, 1010);
    await h.tick(1011, 11);
    assert.equal(h.dev("A").intensity, 40, "step 2 after 11 minutes, reply " + clockReply);
  }
  for (const step of [100, 300]) {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    const id = await h.addToy("A", ME);
    await h.action("nav", { screen: "programs" });
    await h.action("prog_start", { programId: "slow_warmup" });
    await h.tick(1000 - step, 0, true, "sync");
    assert.equal(sessionOf(h, id).stepEndsAtTs - (1000 - step), 10);
    await h.tick(1000 - step + 35, 35);
    assert.equal(h.dev("A").intensity, 0, "the program ends");
    assert.equal(sessionOf(h, id).activeProgramId, null);
  }
  // A paused Auto-Edge toy starts again after a step back.
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("pulse", { type: "naiphone:intimacy:ready" });
  const id = await h.addToy("A", ME);
    await h.action("nav", { screen: "programs" });
  await h.action("ae_mode", { deviceId: id, value: "minutes" });
  await h.action("ae_toggle", { deviceId: id });
  await h.deliver("pulse", { type: "naiphone:intimacy:event", characterId: ME, kind: "edge_reached" });
  assert.equal(h.dev("A").intensity, 0);
  await h.tick(700, 0, true, "sync");
  await h.tick(703, 3);
  assert.equal(h.dev("A").intensity, 65, "the pause ends");
});

await test("62. 1.5.2: delete and change of a running program, and edge_cap for one step", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("A", ME);
  await makeProgram(h, "Mine", "60 steady 5m, 30 wave 5m");
  const pid = customId(h);
  await h.action("prog_start", { programId: pid });
  await h.tick(1006, 6);
  assert.equal(h.dev("A").intensity, 30);
  await h.action("prog_edit", { programId: pid });
  await h.action("prog_save_custom", {}, { prog_name: "Mine", prog_steps: "20 wave 5m", prog_repeat: false });
  assert.equal(h.dev("A").intensity, 20);
  assert.equal(sessionOf(h, id).stepIndex, 0);
  assert.equal(sessionOf(h, id).stepEndsAtTs, 1011);
  assert.ok(screenText(h).includes("A started it again from step 1"));
  await h.action("prog_delete", { programId: pid });
  await h.action("prog_delete_confirm", { programId: pid });
  assert.equal(h.dev("A").intensity, 0);
  assert.ok(screenText(h).includes("Deleted program Mine. A stopped."));

  await makeProgram(h, "Cap", "60 pulse 5m edge_cap, 80 wave 5m");
  await h.action("prog_start", { programId: customId(h) });
  assert.equal(h.dev("A").edgingCap, true);
  await h.tick(1012, 6);
  assert.deepEqual([h.dev("A").intensity, h.dev("A").edgingCap], [80, false]);
  // A tap on Edge Cap during the program counts for the rest and after it.
  await h.action("dev_edge", { deviceId: id });
  await h.tick(1018, 6);
  assert.deepEqual([h.dev("A").intensity, h.dev("A").edgingCap], [0, true]);
  await h.action("dev_edge", { deviceId: id });
  await h.action("prog_start", { programId: customId(h) });
  await h.action("dev_preset", { deviceId: id, value: 40 });
  assert.equal(h.dev("A").edgingCap, false, "a change by hand ends the program and its edge cap");
});

await test("63. 1.5.2: Modes needs the remote and a worn toy with power, and Load checks the steps", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("pulse", { type: "naiphone:intimacy:ready" });
  const held = await h.addToy("Held", "char_mira", {}, 0, "char_nora");
  await h.action("nav", { screen: "programs" });
  const find = (actionId) => buttons(h.hostState.lastRender.root).filter(b => b.actionId === actionId);
  assert.ok(find("prog_start").every(b => b.disabled === true));
  assert.ok(find("ae_toggle")[0].disabled === true && find("ae_adj").every(b => b.disabled === true));
  assert.ok(screenText(h).includes("Nora holds the remote"));
  await h.action("prog_start", { programId: "slow_warmup" });
  await h.action("ae_toggle", { deviceId: held });
  assert.equal(h.dev("Held").intensity, 0, "the handler checks it too");
  await h.action("dev_take", { deviceId: held });
  assert.ok(find("prog_start").every(b => !b.disabled));
  await h.action("prog_start", { programId: "slow_warmup" });
  assert.equal(h.dev("Held").intensity, 20);

  // A chosen toy that comes off is no choice any more.
  const own = await h.addToy("Own", ME);
  await h.action("nav", { screen: "programs" });
  await h.action("prog_pick_dev", { deviceId: own });
  await h.action("dev_toggle_equip", { deviceId: own });
  await h.action("nav", { screen: "programs" });
  assert.deepEqual(find("prog_pick_dev").map(b => b.text), ["Held · Mira"]);
  assert.ok(find("prog_stop").length === 1, "the shown program is the one of the worn toy");
  await h.action("prog_stop");
  await h.action("dev_preset", { deviceId: held, value: 100 });
  await h.tick(1125, 125);
  await h.action("nav", { screen: "programs" });
  await h.action("prog_start", { programId: "slow_warmup" });
  assert.ok(screenText(h).includes("Held has no battery left"), screenText(h).slice(0, 200));

  // Step times.
  for (const [steps, minutes] of [["25 steady 5m", 5], ["25 steady 5", 5], ["25 steady 1.5m", 0], ["25 steady 1h", 0]]) {
    await makeProgram(h, "T" + steps, steps);
    const made = Object.values(h.getState().personas[ME].programs).find(g => g.name === "T" + steps);
    assert.equal(made ? made.steps[0].durationMinutes : 0, minutes, steps);
    if (!made) {
      assert.ok(screenText(h).includes("use whole minutes"));
      await h.action("prog_toggle_editor");
    }
  }
  await h.action("data_save");
  const e = h.hostState.loreEntries.find(x => x.displayName === "Vibes Data");
  e.text = e.text.replace("steps: 25 steady 5m", "steps: 25 steady 1h");
  await h.action("data_load");
  assert.ok(screenText(h).includes("was not loaded"));
});

await test("64. 1.5.2: Save & Equip closes the form, and a new tab stays open", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  let answer = null;
  h.hostState.beforeBudgetReply = () => new Promise(r => { answer = r; });
  await h.action("dev_new");
  await h.action("dev_save", { equipAfter: true }, { dev_name: "Egg", dev_wearer: "char_mira" });
  assert.ok(screenText(h).includes("Asking Mira about Egg"));
  assert.ok(!field(h.hostState.lastRender.root, "dev_name"), "the form is closed");
  await h.action("nav", { screen: "settings" });
  answer();
  await h.flush(30);
  assert.equal(h.dev("Egg").equipped, true);
  assert.ok(screenText(h).includes("Save to Lorebook"), "the player stays on Settings");

  // The player stays on Toys: then the Remote opens.
  await h.action("dev_new");
  await h.action("dev_save", { equipAfter: true }, { dev_name: "Nora Egg", dev_wearer: "char_nora" });
  answer();
  await h.flush(30);
  assert.ok(screenText(h).includes("Active Toys"));

  // A toy that the player deletes in that time does not come back.
  await h.action("dev_new");
  await h.action("dev_save", { equipAfter: true }, { dev_name: "Gone", dev_wearer: "char_nora", dev_arch: "plug" });
  await h.action("dev_delete_confirm", { deviceId: h.dev("Gone").deviceId });
  answer();
  await h.flush(30);
  assert.equal(h.dev("Gone"), undefined);
});

await test("65. 1.5.2: the Pulse switch ends the effect in Pulse, and finds Pulse again", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("pulse", { type: "naiphone:intimacy:ready" });
  const id = await h.addToy("A", ME, {}, 65);
  await h.action("dev_apply_gel", { deviceId: id }, { dev_gel_mins: 60 });
  await h.action("nav", { screen: "settings" });
  const sent = (from) => h.hostState.broadcasts.slice(from).map(m => m.type);
  let from = h.hostState.broadcasts.length;
  await h.action("set_integ_toggle", { key: "pulse" });
  assert.ok(sent(from).includes("naiphone:intimacy:clearStimulus") && sent(from).includes("naiphone:intimacy:clearModifier"));
  assert.ok(screenText(h).includes("Pulse is switched off here"));
  assert.equal(h.dev("A").intensity, 65, "the toy itself runs on");
  await h.deliver("pulse", { type: "naiphone:intimacy:pushSnapshot", characterId: ME, arousalBand: "warm" });
  await h.action("nav", { screen: "remote" });
  assert.ok(!screenText(h).includes("Pulse: Warm"));

  await h.action("nav", { screen: "settings" });
  from = h.hostState.broadcasts.length;
  await h.action("set_integ_toggle", { key: "pulse" });
  const q = h.hostState.broadcasts.slice(from).find(m => m.type === "naiphone:intimacy:query");
  assert.ok(q, "Vibes asks for Pulse");
  assert.ok(screenText(h).includes("Pulse is not in this story"));
  await h.deliver("pulse", { type: "naiphone:intimacy:result", requestId: q.requestId, snapshots: {} });
  assert.ok(screenText(h).includes("Pulse is in this story"));
  assert.ok(sent(from).includes("naiphone:intimacy:setStimulus") && sent(from).includes("naiphone:intimacy:setModifier"));
});

const addLocked = async (h, name, arch, wearer, keyholder, extra = {}) => {
  await h.action("dev_new");
  await h.action("dev_pick_arch", { archetype: arch });
  if (keyholder) await h.action("dev_pick_keyholder", { id: keyholder });
  await h.action("dev_save", { equipAfter: true }, { dev_name: name, dev_wearer: wearer, ...extra });
  return h.dev(name).deviceId;
};

await test("66. 1.5.3: each toy has its own slider wait, and a preset wins over it", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const a = await h.addToy("A", ME);
  const b = await h.addToy("B", "char_mira", {}, 0, ME);
  await Promise.all([h.action("dev_slider", { deviceId: a }, {}, 40), h.action("dev_slider", { deviceId: b }, {}, 60)]);
  assert.deepEqual([h.dev("A").intensity, h.dev("B").intensity], [40, 60]);
  // Many steps of one drag: only the last one counts.
  await Promise.all([10, 20, 30].map(v => h.action("dev_slider", { deviceId: a }, {}, v)));
  assert.equal(h.dev("A").intensity, 30);
  await Promise.all([h.action("dev_slider", { deviceId: a }, {}, 80), h.action("dev_preset", { deviceId: a, value: 0 })]);
  assert.equal(h.dev("A").intensity, 0, "the later tap on Off wins");
  await Promise.all([h.action("dev_slider", { deviceId: a }, {}, 80), h.action("stop_all")]);
  assert.equal(h.dev("A").intensity, 0, "Stop All wins too");
});

await test("67. 1.5.3: an open form keeps its numbers and checkboxes", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("A", ME, {}, 40);
  const val = (key) => field(h.hostState.lastRender.root, key).initialValue;
  await h.action("dev_edit", { deviceId: id });
  await h.action("dev_fold_adv");
  const before = h.hostState.lastRender;
  await h.passage({ source: "story", text: "The rain fell on the roof." });
  assert.equal(h.hostState.lastRender, before, "a story passage does not redraw the form");
  await h.action("dev_apply_gel", { deviceId: id }, { dev_power_max: 60, dev_push_ref: true, dev_gel_mins: 30 });
  assert.equal(val("dev_power_max"), 60);
  assert.equal(val("dev_push_ref"), true);
  await h.action("dev_clear_gel", { deviceId: id }, { dev_power_max: 70 });
  assert.equal(val("dev_power_max"), 70);
  // The lock screen still comes at once.
  await h.adultChanged(false);
  assert.ok(!field(h.hostState.lastRender.root, "dev_power_max"));
  await h.adultChanged(true);

  await h.action("nav", { screen: "programs" });
  await h.action("prog_toggle_editor");
  await h.action("prog_pick_dev", { deviceId: id }, { prog_repeat: true });
  assert.equal(val("prog_repeat"), true);
  await h.action("prog_save_custom", {}, { prog_name: "Bad", prog_steps: "nonsense", prog_repeat: true });
  assert.equal(val("prog_repeat"), true, "a failed save keeps it too");
  const form = h.hostState.lastRender;
  await h.passage({ source: "story", text: "The rain fell on the street." });
  assert.equal(h.hostState.lastRender, form);
  await h.action("prog_toggle_editor");
  if (!field(h.hostState.lastRender.root, "goal_intensity")) {
    if (!buttons(h.hostState.lastRender.root).some(b => b.actionId === "tip_toggle_editor")) await h.action("tip_toggle_section");
    await h.action("tip_toggle_editor");
  }
  await h.action("goal_pick_pat", { pattern: "wave" }, { goal_intensity: 55, goal_duration: 9 });
  await h.action("prog_pick_dev", { deviceId: id }, { goal_intensity: 45, goal_duration: 8 });
  assert.deepEqual([val("goal_intensity"), val("goal_duration")], [45, 8]);
  // The redraw waits only while a form is open.
  await h.action("nav", { screen: "remote" });
  const remote = h.hostState.lastRender;
  await h.passage({ source: "story", text: "The rain fell on the garden." });
  assert.notEqual(h.hostState.lastRender, remote);
});

await test("68. 1.5.3: a locked toy stays on, and the notice names a toy that came off", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await addLocked(h, "Plug A", "plug", ME, "char_mira");
  assert.equal(h.dev("Plug A").equipped, true);
  await addLocked(h, "Plug B", "plug", ME, null);
  assert.equal(h.dev("Plug A").equipped, true);
  assert.equal(h.dev("Plug B").equipped, false);
  assert.ok(screenText(h).includes("Plug A is locked on in the same place, and Mira has the key. Unlock it first."), screenText(h).slice(0, 300));
  await h.action("dev_unlock", { deviceId: h.dev("Plug A").deviceId });
  await h.action("dev_toggle_equip", { deviceId: h.dev("Plug B").deviceId });
  assert.deepEqual([h.dev("Plug A").equipped, h.dev("Plug B").equipped], [false, true]);
  assert.ok(screenText(h).includes("Equipped Plug B. Plug A came off, because both use the same place."));
});

await test("69. 1.5.3: a change of a worn toy reaches the outfit", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const adds = h.hostState.outfitAdds, removes = h.hostState.outfitRemoves;
  const id = await addLocked(h, "Wand A", "wand", ME, null);
  assert.equal(adds.length, 0);
  const save = async (drafts) => { await h.action("dev_edit", { deviceId: id }); await h.action("dev_save", {}, drafts); };
  await save({ dev_hook_a: true });
  assert.deepEqual(adds.map(x => x.itemName), ["Wand A"], "the switch puts the item in the outfit");
  await save({ dev_name: "New name" });
  assert.deepEqual(removes.map(x => x.itemName), ["Wand A"]);
  assert.deepEqual(adds.map(x => x.itemName), ["Wand A", "New name"]);
  await save({ dev_note: "nothing for the outfit" });
  assert.deepEqual([adds.length, removes.length], [2, 1], "another change sends nothing");
  await save({ dev_hook_a: false });
  assert.deepEqual(removes.map(x => x.itemName), ["Wand A", "New name"]);
  assert.equal(h.dev("New name").inOutfitApp, false);

  // Another keyholder: the old one opens the lock, the new one gets the key.
  const plug = await addLocked(h, "Plug", "plug", ME, "char_mira", { dev_hook_a: true });
  assert.equal(adds[adds.length - 1].keyholderId, "char_mira");
  await h.action("dev_edit", { deviceId: plug });
  await h.action("dev_pick_keyholder", { id: "char_nora" });
  await h.action("dev_save");
  assert.equal(removes[removes.length - 1].byCharacterId, "char_mira");
  assert.equal(adds[adds.length - 1].keyholderId, "char_nora");
  await h.action("dev_toggle_equip", { deviceId: plug });
  assert.equal(removes[removes.length - 1].byCharacterId, "char_nora");
});

await test("70. 1.5.3: a lower highest power reaches Pulse", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("pulse", { type: "naiphone:intimacy:ready" });
  const id = await h.addToy("A", ME, {}, 85);
  await h.action("dev_edit", { deviceId: id });
  const from = h.hostState.broadcasts.length;
  await h.action("dev_save", {}, { dev_power_max: 50 });
  assert.equal(h.dev("A").intensity, 50);
  const sent = h.hostState.broadcasts.slice(from).filter(m => m.type === "naiphone:intimacy:setStimulus");
  assert.ok(sent.length >= 1, "Pulse gets the new power");
  assert.ok(JSON.stringify(sent[sent.length - 1]).includes("50"), JSON.stringify(sent));
});

await test("71. 1.5.3: Add a toy for Mira opens the form for Mira", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.command("chat_status_bar", { contactId: "char_mira", threadId: TID, isGroup: false, memberIds: [ME, "char_mira"] });
  await h.action("modal_wearer", { wearerId: "char_mira" }, {}, undefined, "vibes_quick");
  const add = buttons({ content: h.hostState.modals.vibes_quick.content }).find(b => b.text === "Add a toy for Mira ›");
  await h.action(add.actionId, add.payload, {}, undefined, "vibes_quick");
  assert.ok(!h.hostState.modals.vibes_quick);
  assert.ok(field(h.hostState.lastRender.root, "dev_name"), "the form is open");
  assert.equal(h.hostState.lastRender.forceOpen, true);
  assert.equal(h.hostState.lastRender.resetDrafts, true);
  await h.action("dev_save", {}, { dev_name: "Gift" });
  assert.equal(h.dev("Gift").wearerId, "char_mira");
});

await test("72. 1.5.3: a deleted contact leaves no lock and no partner behind", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const plug = await addLocked(h, "Plug", "plug", ME, "char_nora", { dev_hook_a: true });
  const noras = await h.addToy("Nora Egg", "char_nora", {}, 0, ME);
  await h.action("dev_edit", { deviceId: plug });
  await h.action("dev_pick_sync", { deviceId: noras });
  await h.action("dev_save");
  assert.equal(h.dev("Plug").syncWithDeviceId, noras);
  h.hostState.contacts = h.hostState.contacts.filter(c => c.lorebookId !== "char_nora");
  await h.open();
  await h.flush(30);
  assert.equal(h.dev("Nora Egg"), undefined);
  assert.equal(h.dev("Plug").lockedById, null);
  assert.equal(h.dev("Plug").syncWithDeviceId, null);
  const lock = h.hostState.broadcasts.find(m => m.type === "naiphone:outfit:lockItem");
  assert.deepEqual([lock.itemName, lock.locked, lock.byCharacterId], ["Plug", false, "char_nora"]);
  await h.action("nav", { screen: "devices" });
  assert.ok(!screenText(h).includes("char_nora"));
});

await test("73. 1.5.3: a new custom program starts with an empty form", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.action("nav", { screen: "programs" });
  await h.action("prog_toggle_editor");
  assert.equal(h.hostState.lastRender.resetDrafts, true);
  await h.action("prog_save_custom", {}, { prog_name: "Bad", prog_steps: "nonsense" });
  assert.ok(!h.hostState.lastRender.resetDrafts, "a failed save keeps the typed text");
  await h.action("prog_save_custom", {}, { prog_name: "One", prog_steps: "25 steady 5m" });
  assert.equal(h.hostState.lastRender.resetDrafts, true);
});

await test("74. 1.5.3: another tap or a new start takes a delete question back", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const a = await h.addToy("A", ME);
  await makeProgram(h, "Mine", "25 steady 5m");
  const pid = customId(h);
  const has = (actionId) => buttons(h.hostState.lastRender.root).some(b => b.actionId === actionId);
  await h.action("nav", { screen: "devices" });
  await h.action("dev_delete", { deviceId: a });
  assert.ok(has("dev_delete_confirm"));
  await h.action("dev_charge", { deviceId: a });
  assert.ok(!has("dev_delete_confirm"));
  await h.action("dev_delete", { deviceId: a });
  await h.open();
  assert.ok(!has("dev_delete_confirm"), "a new start takes it back");
  await h.action("nav", { screen: "programs" });
  await h.action("prog_delete", { programId: pid });
  assert.ok(has("prog_delete_confirm"));
  await h.action("nav", { screen: "remote" });
  await h.action("nav", { screen: "programs" });
  assert.ok(!has("prog_delete_confirm"));
  await h.action("nav", { screen: "settings" });
  await h.action("data_load_ask");
  assert.ok(has("data_load"));
  await h.action("data_save");
  assert.ok(!has("data_load"));
  // The question itself still works.
  await h.action("nav", { screen: "devices" });
  await h.action("dev_delete", { deviceId: a });
  await h.action("dev_delete_confirm", { deviceId: a });
  assert.equal(h.dev("A"), undefined);
});

await test("75. 1.5.3: a new start shows no old notice, but an empty battery shows once", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const leave = () => h.deliver("naiphone-core", { type: "app:leave", appId: "vibes", nextScreen: "home", context: {} });
  const id = await h.addToy("A", ME, { dev_drain_hr: 60 }, 100);
  await h.action("dev_charge", { deviceId: id });
  assert.ok(screenText(h).includes("Charged A to 100%"));
  await leave();
  await h.open();
  assert.ok(!screenText(h).includes("Charged A"));
  await leave();
  await h.tick(1100, 100);
  assert.equal(h.dev("A").battery, 0);
  await h.open();
  assert.ok(screenText(h).includes("A ran out of battery"), screenText(h).slice(0, 400));
  await leave();
  await h.open();
  assert.ok(!screenText(h).includes("A ran out of battery"), "it shows once");
});

const modalText = (h) => collectText({ content: h.hostState.modals.vibes_quick.content }).join(" | ");
const modalButtons = (h) => buttons({ content: h.hostState.modals.vibes_quick.content });
const screenButtons = (h) => buttons(h.hostState.lastRender.root);
const openQuickIn = (h, cid) => h.command("chat_status_bar", { contactId: cid, threadId: threadIdFor(ME, cid, false), isGroup: false, memberIds: [ME, cid] });

await test("76. 1.6.0: the words on the screen are plain", async () => {
  const h = createVibesHarness({ addOutfitFallback: true });
  await h.boot();
  await h.open();
  await h.action("nav", { screen: "programs" });
  assert.ok(screenText(h).includes("Put a toy on someone in Toys to run programs or Auto-Edge."));
  const id = await addLocked(h, "Wand", "wand", ME, null, { dev_hook_a: true });
  await h.action("nav", { screen: "devices" });
  assert.ok(screenText(h).includes("In the outfit"));
  await h.action("dev_toggle_equip", { deviceId: id });
  assert.ok(screenText(h).includes("Wand is off and charges now."));
  await h.action("stop_all");
  assert.ok(screenText(h).includes("All toys are off. Contacts and streams no longer hold a remote."));
  await h.action("data_load");
  assert.ok(screenText(h).includes("The lorebook has no Vibes data yet."));
  await h.action("data_save");
  assert.ok(screenText(h).includes("Saved to the lorebook entry Vibes Data."));
  await h.action("data_load");
  assert.ok(screenText(h).includes("Loaded the Vibes Data entry."));
  const old = rawScript.match(/setNotice\([^\n]*(VIBES_DATA|this device|remote controllers|anchor)[^\n]*/);
  assert.equal(old, null, old && old[0]);
});

await test("77. 1.6.0: a gray card says why, and an empty toy can charge there", async () => {
  const h = createVibesHarness({
    locations: {
      [ME]: { source: "live", locationId: "cafe", isPublic: false },
      char_mira: { source: "live", locationId: "home", isPublic: false }
    }
  });
  await h.boot();
  await h.open();
  const id = await h.addToy("A", "char_mira", { dev_drain_hr: 60 }, 100, ME);
  await h.action("nav", { screen: "remote" });
  assert.ok(!screenButtons(h).some(b => b.actionId === "dev_charge"));
  await h.tick(1100, 100);
  assert.ok(screenText(h).includes("The battery is empty."), "the open Remote shows it at once");
  await openQuickIn(h, "char_mira");
  assert.ok(modalText(h).includes("The battery is empty."));
  const charge = modalButtons(h).find(b => b.actionId === "dev_charge");
  await h.action("dev_charge", charge.payload, {}, undefined, "vibes_quick");
  assert.equal(h.dev("A").battery, 100);
  assert.ok(modalText(h).includes("Charged A to 100%."), "the Quick Remote shows the result");

  await h.action("dev_edit", { deviceId: id });
  await h.action("dev_pick_conn", { mode: "bluetooth" });
  if (!field(h.hostState.lastRender.root, "dev_drain_hr")) await h.action("dev_fold_adv");
  assert.ok(screenText(h).includes("Bluetooth works only in the same place (needs Mapr)."));
  await h.action("dev_save");
  await h.action("nav", { screen: "remote" });
  assert.equal(h.dev("A").outOfRange, true);
  assert.ok(screenText(h).includes("Bluetooth works only in the same place. You are apart from Mira."));
});

await test("78. 1.6.0: Stealth says that it lowers the power", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("A", ME, { dev_noise: "loud" });
  await h.action("dev_stealth", { deviceId: id });
  await h.action("nav", { screen: "remote" });
  await h.action("dev_preset", { deviceId: id, value: 85 });
  const at = h.dev("A").intensity;
  assert.ok(at > 0 && at < 85);
  assert.ok(screenText(h).includes(`Stealth keeps A at ${at}%, so nobody hears it.`), screenText(h).slice(0, 300));
  assert.ok(screenText(h).includes(`Stealth: ${at}% at most`));
  await h.action("dev_preset", { deviceId: id, value: 15 });
  assert.ok(!screenText(h).includes("Stealth keeps"), "a low value needs no notice");
  await h.action("dev_stealth", { deviceId: id });
  await h.action("dev_preset", { deviceId: id, value: 85 });
  await h.action("dev_stealth", { deviceId: id });
  assert.ok(screenText(h).includes(`It goes down from 85% to ${at}%`));
});

await test("79. 1.6.0: Save and Load keep all settings, and a missing line changes nothing", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("pulse", { type: "naiphone:intimacy:ready" });
  await h.action("set_toggle", {}, { set_story_ctx: false, set_chat_ctx: false });
  await h.action("set_chat_btn", { mode: "app" });
  await h.action("set_integ_toggle", { key: "pulse" });
  await h.action("set_integ_toggle", { key: "mapr" });
  const before = h.getState().settings;
  await h.action("data_save");
  const e = h.hostState.loreEntries.find(x => x.displayName === "Vibes Data");
  for (const l of ["story_context: false", "chat_context: false", "chat_status_bar_button: app"]) assert.ok(e.text.includes(l), l);
  assert.ok(/^integrations: (?!.*(pulse|mapr)).*dressr/m.test(e.text));

  const h2 = createVibesHarness({ loreEntries: h.hostState.loreEntries });
  await h2.boot();
  await h2.open();
  await h2.action("data_load");
  assert.deepEqual(h2.getState().settings, before);
  assert.equal(h2.hostState.chatButton.openMode, "app");
  // An old entry has none of the four lines.
  const e2 = h2.hostState.loreEntries.find(x => x.displayName === "Vibes Data");
  e2.text = e2.text.split("\n").filter(l => !/^(story_context|chat_context|chat_status_bar_button|integrations):/.test(l)).join("\n");
  await h2.action("data_load");
  assert.deepEqual(h2.getState().settings, before);
  // All four off.
  e2.text = e2.text.replace("[SETTINGS]", "[SETTINGS]\nintegrations: none");
  await h2.action("data_load");
  assert.deepEqual(Object.values(h2.getState().settings.integrations), [false, false, false, false]);
});

await test("80. 1.6.0: Profiles show the lorebook values and say when text does not fit", async () => {
  const h = createVibesHarness({ loreEntries: [{ id: "char_mira", displayName: "Mira", text: "## vibes:limits=pain,public\n## vibes:note=likes_music" }] });
  await h.boot();
  await h.open();
  await h.action("nav", { screen: "profile" });
  await h.action("prof_pick", { contactId: "char_mira" });
  assert.ok(screenText(h).includes("From the lorebook: pain, public."), screenText(h).slice(-700));
  assert.ok(screenText(h).includes("From the lorebook: likes music"));
  assert.ok(screenText(h).includes("Hard limits (up to 6)") && screenText(h).includes("Note (up to 120 characters)"));
  h.type("prof_limits", "a, b, c, d, e, f, g, h");
  h.type("prof_note", "x".repeat(130));
  await h.enter("prof_note");
  assert.ok(screenText(h).includes("Only 6 limits fit, so these are not saved: g, h."));
  assert.ok(screenText(h).includes("The note was longer than 120 characters"));
  assert.equal(h.hostState.drafts.prof_limits, "a, b, c, d, e, f", "the field shows the saved text");
  await h.action("dev_new");
  await h.action("dev_save", {}, { dev_name: "N".repeat(60) });
  assert.ok(screenText(h).includes("The name was longer than 48 characters"));
});

await test("81. 1.6.0: the preview shows the story and the chats, and the true reason when it is empty", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const id = await h.addToy("A", "char_mira", {}, 65, ME);
  await h.action("nav", { screen: "settings" });
  await h.action("set_fold_preview");
  assert.ok(screenText(h).includes("Story · Mira") && /Chat · [^|]*Mira/.test(screenText(h)), screenText(h).slice(-900));
  await h.deliver("pulse", { type: "naiphone:intimacy:ready" });
  await h.action("nav", { screen: "settings" });
  assert.ok(screenText(h).includes("Pulse tells the AI about the running toys."));
  assert.ok(!screenText(h).includes("no toy is worn"));
  await h.action("set_toggle", {}, { set_story_ctx: false, set_chat_ctx: false });
  assert.ok(screenText(h).includes("\"Tell the story AI\" and \"Tell chat replies\" are off"));
  await h.action("dev_toggle_pair", { deviceId: id });
  assert.ok(screenText(h).includes("no worn toy is linked to the app"));
});

await test("82. 1.6.0: Auto-Edge gives Edge Cap back, and each stop has a notice", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("pulse", { type: "naiphone:intimacy:ready" });
  const id = await h.addToy("A", ME);
  await h.action("nav", { screen: "programs" });
  const toggle = () => h.action("ae_toggle", { deviceId: id });
  await toggle();
  assert.equal(h.dev("A").edgingCap, true);
  assert.ok(screenText(h).includes("Auto-Edge is on. A runs at 65%."));
  await toggle();
  assert.equal(h.dev("A").edgingCap, false);
  assert.equal(h.dev("A").intensity, 65);
  assert.ok(screenText(h).includes("Auto-Edge is off. A still runs at 65%."));
  // Edge Cap from before stays on, and a change by hand counts.
  await h.action("dev_edge", { deviceId: id });
  await toggle();
  await toggle();
  assert.equal(h.dev("A").edgingCap, true);
  await toggle();
  await h.action("dev_edge", { deviceId: id });
  await toggle();
  assert.equal(h.dev("A").edgingCap, false);
  // The other ways to end it.
  for (const end of ["dev_cut", "stop_all"]) {
    await toggle();
    assert.equal(h.dev("A").edgingCap, true);
    await h.action(end, { deviceId: id });
    assert.equal(h.dev("A").edgingCap, false, end);
  }
  // Auto-Edge on, then a program, then all off.
  await toggle();
  await h.action("prog_start", { programId: "slow_warmup" });
  await h.action("prog_stop");
  assert.equal(h.dev("A").edgingCap, false);
  assert.ok(screenText(h).includes("Slow Warmup stopped. A is off."), screenText(h).slice(0, 300));
});

await test("83. 1.6.0: the link options have a line of help, and Custom zones is gone", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.deliver("pulse", { type: "naiphone:intimacy:ready" });
  const a = await h.addToy("A", ME);
  const b = await h.addToy("B", "char_mira", {}, 0, ME);
  await h.action("dev_edit", { deviceId: a });
  await h.action("dev_fold_adv");
  await h.action("dev_pick_sync", { deviceId: b });
  await h.action("dev_pick_sync_mode", { mode: "haptic_link" });
  for (const x of ["Mirror: both toys always run the same.", "Converted: each person feels it", "Edge only: the link alone"]) assert.ok(screenText(h).includes(x), x);
  assert.ok(!screenText(h).includes("Custom zones"));
  await h.action("dev_save");
  const link = h.hostState.broadcasts.filter(m => m.type === "naiphone:intimacy:setLink").pop();
  assert.equal(link.scope, "genitals_only");
  await h.action("nav", { screen: "remote" });
  await h.action("remote_help");
  assert.ok(screenText(h).includes("and 5% for each 5 phone minutes"));
});

await test("84. 1.6.0: the open screen follows the clock", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.addToy("A", ME);
  await makeProgram(h, "Mine", "20 steady 5m, 40 wave 30m");
  await h.action("prog_start", { programId: customId(h) });
  await h.action("nav", { screen: "remote" });
  await h.tick(1006, 6);
  assert.equal(h.dev("A").intensity, 40);
  assert.ok(screenText(h).includes("40% · Wave") && screenText(h).includes("step 2 of 2"));
  // No redraw without a change of time, in an open form, or after the player leaves.
  let last = h.hostState.lastRender;
  await h.tick(1006, 0);
  assert.equal(h.hostState.lastRender, last);
  await h.action("dev_new");
  last = h.hostState.lastRender;
  await h.tick(1008, 2);
  assert.equal(h.hostState.lastRender, last);
  await h.action("nav", { screen: "remote" });
  await h.deliver("naiphone-core", { type: "app:leave", appId: "vibes", nextScreen: "home", context: {} });
  last = h.hostState.lastRender;
  await h.tick(1010, 2);
  assert.equal(h.hostState.lastRender, last);
});

await test("85. 1.6.0: a suggested toy goes away once it exists, and hidden contacts have a note", async () => {
  const h = createVibesHarness({ loreEntries: [{ id: "char_mira", displayName: "Mira", text: "## vibes:owns=plug" }] });
  await h.boot();
  await h.open();
  await h.action("nav", { screen: "devices" });
  assert.ok(screenText(h).includes("From profiles and the lorebook:"));
  const chip = screenButtons(h).find(b => b.actionId === "dev_quick_add");
  await h.action(chip.actionId, chip.payload);
  assert.ok(!screenButtons(h).some(b => b.actionId === "dev_quick_add"));
  await h.action("dev_new");
  assert.ok(screenText(h).includes("1 contact is not shown, because the age is under 18 or not set."));
  assert.ok(!screenText(h).includes("Toby"));
  await h.action("nav", { screen: "profile" });
  assert.ok(screenText(h).includes("1 contact is not shown"));

  // The Quick Remote gives a new toy the short name too.
  const h2 = createVibesHarness({ loreEntries: [{ id: "char_mira", displayName: "Mira", text: "## vibes:owns=plug" }] });
  await h2.boot();
  await h2.open();
  await openQuickIn(h2, "char_mira");
  const give = modalButtons(h2).find(b => b.actionId === "modal_give_toy");
  await h2.action(give.actionId, give.payload, {}, undefined, "vibes_quick");
  await h2.flush(30);
  assert.ok(h2.dev("Plug"), Object.values(h2.getState().personas[ME].devices).map(d => d.name).join());
});

await test("86. 1.6.0: typed text with the rule of the host, and the Enter key saves", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  await h.tap("nav", "Modes");
  await h.tap("prog_toggle_editor");
  h.type("prog_name", "One");
  h.type("prog_steps", "30 wave 4m");
  h.type("prog_repeat", true);
  await h.tap("tip_toggle_section");
  assert.deepEqual([h.hostState.drafts.prog_name, h.hostState.drafts.prog_repeat], ["One", true], "another button keeps the form");
  await h.enter("prog_steps");
  const progs = () => Object.values(h.getState().personas[ME].programs).filter(g => !g.builtIn);
  assert.deepEqual(progs().map(g => [g.name, g.repeat]), [["One", true]]);
  await h.tap("prog_toggle_editor");
  assert.equal(h.hostState.drafts.prog_name, "", "the next program starts empty");
  assert.equal(h.hostState.drafts.prog_repeat, false);
});

await test("87. 1.6.0: the Quick Remote keeps the message of each chat, and STOP ALL is gray with nothing to stop", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const quick = (a, pl) => h.action(a, pl, {}, undefined, "vibes_quick");
  const id = await h.addToy("A", "char_mira", {}, 0, ME);
  const nora = await h.addToy("N", "char_nora", {}, 0, ME);
  await openQuickIn(h, "char_mira");
  const stopAll = () => modalButtons(h).find(b => b.actionId === "modal_stop_all").disabled;
  assert.equal(stopAll(), true);
  await quick("dev_preset", { deviceId: id, value: 40 });
  assert.equal(stopAll(), false);
  assert.ok(modalText(h).includes("Message for the chat"));
  await quick("modal_open_app", { screen: "remote" });
  await openQuickIn(h, "char_nora");
  assert.ok(!modalText(h).includes("Message for the chat"));
  await quick("dev_preset", { deviceId: nora, value: 20 });
  await openQuickIn(h, "char_mira");
  assert.ok(modalText(h).includes("up to 40%") || modalText(h).includes("on to 40%"), modalText(h));
  await openQuickIn(h, "char_nora");
  assert.ok(modalText(h).includes("20%") && modalText(h).includes("Message for the chat"));
  // A toy of the message changed in the app.
  await h.action("dev_preset", { deviceId: id, value: 85 });
  await openQuickIn(h, "char_mira");
  assert.ok(!modalText(h).includes("Message for the chat:"));
  assert.ok(modalText(h).includes("is gone, because a toy in it changed since"));
  await openQuickIn(h, "char_nora");
  await quick("modal_send_rp", {});
  assert.equal(h.hostState.roleplaySent.length, 1);
  await openQuickIn(h, "char_nora");
  assert.ok(!modalText(h).includes("Message for the chat"), "a sent message does not come back");
});

await test("88. 1.6.0: a tab change keeps the toy form", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const cont = () => screenButtons(h).find(b => b.actionId === "dev_continue");
  await h.tap("nav", "Toys");
  await h.tap("dev_new");
  await h.tap("nav", "Settings");
  await h.tap("nav", "Toys");
  assert.ok(!cont(), "a form without a change does not wait");
  await h.tap("dev_new");
  await h.tap("dev_pick_arch", "Vibrating Plug");
  h.type("dev_name", "Red one");
  h.type("dev_power_max", 70);
  await h.tap("nav", "Settings");
  await h.tap("nav", "Toys");
  assert.equal(cont().text, "Continue: New toy");
  await h.tap("dev_continue");
  assert.deepEqual([h.hostState.drafts.dev_name, h.hostState.drafts.dev_power_max], ["Red one", 70]);
  await h.tap("dev_save", "Save");
  assert.deepEqual([h.dev("Red one").archetype, h.dev("Red one").powerMax], ["plug", 70]);
  assert.ok(!cont(), "a saved form does not wait");

  // Cancel drops the form. A deleted toy has no form that waits.
  await h.tap("dev_edit");
  h.type("dev_name", "Blue one");
  await h.tap("nav", "Cancel");
  assert.ok(!cont());
  await h.tap("dev_edit");
  assert.equal(h.hostState.drafts.dev_name, "Red one");
  h.type("dev_name", "Blue one");
  await h.tap("nav", "Toys");
  assert.equal(cont().text, "Continue: Edit Red one");
  await h.tap("dev_delete");
  await h.tap("dev_delete_confirm");
  assert.ok(!cont());
});

await test("89. 1.6.0: the answer of a contact has a name and a result, and rows start at the left side", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  h.hostState.budgetReply = JSON.stringify({ accepted: true, reply: "\"Okay, fine.\"" });
  await h.addToy("A", "char_mira", {}, 0, ME);
  assert.ok(screenText(h).includes('Mira: "Okay, fine." Equipped A.'), screenText(h).slice(0, 200));
  h.hostState.budgetReply = JSON.stringify({ accepted: false, reply: "No way." });
  await h.action("dev_new");
  await h.action("dev_pick_arch", { archetype: "plug" });
  await h.action("dev_pick_wearer", { wearerId: "char_mira" });
  await h.action("dev_save", { equipAfter: true }, { dev_name: "B" });
  await h.flush(30);
  assert.ok(screenText(h).includes('Mira: "No way." B stays off.'), screenText(h).slice(0, 200));

  const walk = (n) => {
    if (n.kind === "row") assert.ok(n.style && n.style.justifyContent, JSON.stringify(n).slice(0, 200));
    if (n.kind === "text") assert.ok(n.style && n.style.margin !== undefined, n.text);
    (n.content || []).forEach(walk);
  };
  for (const screen of ["remote", "devices", "programs", "profile", "settings"]) {
    await h.action("nav", { screen });
    walk(h.hostState.lastRender.root);
  }
  await openQuickIn(h, "char_mira");
  h.hostState.modals.vibes_quick.content.forEach(walk);
});

await test("90. 1.7.0: the consent question has the character, place, clothes and Pulse state", async () => {
  const h = createVibesHarness({
    loreEntries: [
      { id: "char_nora", displayName: "Nora", text: "Nora sells boats." },
      { id: "char_mira", displayName: "Mira", text: "Mira is a careful librarian.\n## vibes:wear_attitude=shy\n## streamr: never_lewd\n## Past: She grew up here.\nShe trusts Alex. She costs $& and ${CHAR_NAME}." }
    ],
    locations: { char_mira: { source: "provider", locationId: "loc1", locationName: "City Library", areaName: "Reading Room", placeCategory: "work_school", isPublic: true } },
    outfits: { char_mira: { source: "provider", proseSummary: "a long green dress and boots", v5Tags: "green dress" } },
    relationshipLines: ["[ Mira has the following relation to Alex: girlfriend ]"]
  });
  await h.boot();
  await h.open();
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:result", snapshots: { char_mira: { arousal: 62, arousalBand: "aroused", composure: 35, sensitivity: 10, brakeReasons: ["public place"], profileSummary: { limits: ["wax"] } } }, mutedThreadIds: [] });
  await h.addToy("Egg", "char_mira");
  const text = h.hostState.generateCalls[0].messages[0].content;
  for (const part of [
    "Alex asks Mira to wear a Egg",
    "Mira is a careful librarian.",
    "She trusts Alex. She costs $& and ${CHAR_NAME}.",
    "Relationship: Mira has the following relation to Alex: girlfriend",
    "Current location: City Library, Reading Room (work school, public, strangers can be there)",
    "Current clothing: a long green dress and boots",
    "arousal 62 of 100 (aroused), composure 35 of 100 (close to losing self-control), held back by: public place",
    "Attitude to toys: shy",
    "Limits: wax."
  ]) assert.ok(text.includes(part), part + "\n---\n" + text);
  assert.ok(!text.includes("## vibes:") && !text.includes("never_lewd") && text.includes("## Past: She grew up here.") && !text.includes("Nora"), "No tag lines and no other character");
});

await test("91. 1.7.0: a new Pulse answer wins over the last snapshot, and an app switch that is off keeps its part out", async () => {
  const h = createVibesHarness({
    locations: { char_mira: { source: "provider", locationId: "loc1", locationName: "City Library", isPublic: true } },
    outfits: { char_mira: { source: "provider", proseSummary: "a green dress" } }
  });
  await h.boot();
  await h.open();
  await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:result", snapshots: { char_mira: { arousal: 10, composure: 90 } }, mutedThreadIds: [] });
  const send = h.hostState.broadcasts.push.bind(h.hostState.broadcasts);
  let asked = 0;
  h.hostState.broadcasts.push = m => {
    const n = send(m);
    if (m.type === "naiphone:intimacy:query" && m.characterIds.length === 1) {
      asked++;
      void h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:result", requestId: m.requestId, snapshots: { char_mira: { arousal: 80, composure: 20 } } });
    }
    return n;
  };
  await h.addToy("Egg", "char_mira");
  const last = () => h.hostState.generateCalls[h.hostState.generateCalls.length - 1].messages[0].content;
  assert.ok(asked > 0 && last().includes("arousal 80 of 100, composure 20 of 100"), last());

  for (const key of ["pulse", "dressr", "mapr"]) await h.action("set_integ_toggle", { key });
  await h.addToy("Ring", "char_mira", { dev_arch: "ring" });
  assert.equal(h.hostState.generateCalls.length, 2);
  assert.ok(last().includes("Character details:\nnot known"));
  assert.ok(last().includes("Current location: not known"));
  assert.ok(last().includes("Current clothing: not known"));
  assert.ok(last().includes("Current body and mind: not known"));
  assert.ok(!/arousal \d|green dress|City Library/.test(last()), last());
  assert.equal(h.dev("Ring").equipped, true);
});

await test("92. 1.8.0: the answer goes into the Location Chat at the same place, else into Messenger", async () => {
  const at = (room, id = "cafe") => ({ source: "provider", locationId: id, locationName: "Cafe", areaName: room, roomName: room, isPublic: true });
  const ask = async (locations, opts = {}) => {
    const h = createVibesHarness({ locations });
    await h.boot();
    await h.open();
    if (opts.before) await opts.before(h);
    h.hostState.budgetReply = opts.reply !== undefined ? opts.reply : JSON.stringify({ accepted: true, reply: "\"I will wear the egg.\"" });
    await h.addToy("Egg", "char_mira");
    return { h, sent: JSON.parse(JSON.stringify(h.hostState.appendedMessages)), prompt: (h.hostState.generateCalls[0] || { messages: [{ content: "" }] }).messages[0].content };
  };
  const line = [{ from: "contact", text: "I will wear the egg." }];

  let r = await ask({ [ME]: at("Patio"), char_mira: at("Patio") });
  assert.deepEqual(r.sent.map(m => [m.contactId, m.messages, m.locationChat, m.triggerReply === undefined]), [["char_mira", line, true, true]]);
  assert.ok(r.prompt.includes("The reply is spoken out loud to Alex, who is at the same place."), r.prompt);

  r = await ask({ [ME]: at(""), char_mira: at("Patio") });
  assert.equal(r.sent[0].locationChat, true, "An unknown room counts as the same room, as in NAIPhone");

  for (const locations of [
    {},
    { [ME]: at("Patio"), char_mira: at("Kitchen") },
    { [ME]: at("", "park"), char_mira: at("") },
    { [ME]: at("", "travel:1"), char_mira: at("", "travel:1") }
  ]) {
    r = await ask(locations);
    assert.equal(r.sent.length, 1);
    assert.deepEqual([r.sent[0].contactId, r.sent[0].messages, r.sent[0].locationChat], ["char_mira", line, undefined]);
    assert.ok(r.prompt.includes("The reply is a text message to Alex, who is somewhere else."));
  }

  r = await ask({ [ME]: at("Patio"), char_mira: at("Patio") }, { before: h => h.action("set_integ_toggle", { key: "mapr" }) });
  assert.equal(r.sent[0].locationChat, undefined, "With the Mapr switch off, Vibes does not use places");
});

await test("93. 1.8.0: a no is a message too, but no answer of the AI and a paused chat give none", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const long = "No, I will not wear that. ".repeat(12).trim();
  h.hostState.budgetReply = JSON.stringify({ accepted: false, reply: long });
  const id = await h.addToy("Egg", "char_mira");
  assert.equal(h.dev("Egg").equipped, false);
  assert.deepEqual(h.hostState.appendedMessages.map(m => m.messages[0].text), [long], "The chat gets all the words");
  assert.ok(screenText(h).includes("…\" Egg stays off.") && !screenText(h).includes(long), "The notice is short");

  h.hostState.budgetReply = new Error("no AI");
  await h.action("dev_toggle_equip", { deviceId: id });
  await h.action("dev_toggle_equip", { deviceId: id });
  assert.equal(h.hostState.appendedMessages.length, 1);

  h.hostState.budgetReply = JSON.stringify({ accepted: false, reply: "No." });
  await openQuickIn(h, "char_mira");
  await h.action("modal_toggle_mute", { threadId: TID }, {}, undefined, "vibes_quick");
  await h.addToy("Ring", "char_mira", { dev_arch: "ring" });
  assert.equal(h.dev("Ring").equipped, false);
  assert.equal(h.hostState.appendedMessages.length, 1, "Vibes is paused in this chat");

  await h.addToy("Mine", ME, { dev_arch: "nipple" });
  assert.equal(h.hostState.appendedMessages.length, 1, "No answer for a toy on yourself");
});

await test("94. 1.8.1: an edit while the contact answers makes the answer count for nothing", async () => {
  const start = async () => {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    let answer;
    h.hostState.beforeBudgetReply = () => new Promise(r => { answer = r; });
    const id = await h.addToy("Egg", "char_mira");
    return { h, id, finish: async () => { answer(); await h.flush(30); } };
  };
  for (const change of [{ dev_wearer: "char_mira", dev_arch: "plug" }, { dev_wearer: "char_mira", dev_arch: "wearable_dual" }, { dev_wearer: "char_nora", dev_arch: "egg" }]) {
    const { h, id, finish } = await start();
    await h.action("dev_edit", { deviceId: id });
    await h.action("dev_save", {}, { dev_name: "Egg", ...change });
    await finish();
    assert.deepEqual([h.dev("Egg").equipped, h.dev("Egg").wearerId, h.dev("Egg").archetype], [false, change.dev_wearer, change.dev_arch]);
    assert.ok(screenText(h).includes("Egg changed while Mira answered, so the answer does not count."), screenText(h).slice(0, 300));
    assert.equal(h.hostState.appendedMessages.length, 0);
  }
  // Another name or note is the same toy.
  const { h, id, finish } = await start();
  await h.action("dev_edit", { deviceId: id });
  await h.action("dev_save", {}, { dev_name: "Rose Egg", dev_wearer: "char_mira", dev_arch: "egg" });
  await finish();
  assert.equal(h.dev("Rose Egg").equipped, true);
  assert.equal(h.hostState.appendedMessages.length, 1);
});

await test("95. 1.8.1: a new type of a worn toy needs a new yes, also in the same place", async () => {
  const h = createVibesHarness();
  await h.boot();
  await h.open();
  const save = async (id, name, wearer, arch) => {
    await h.action("dev_edit", { deviceId: id });
    await h.action("dev_save", {}, { dev_name: name, dev_wearer: wearer, dev_arch: arch });
  };
  const id = await h.addToy("Egg", "char_mira", {}, 40);
  await save(id, "Egg 2", "char_mira", "egg");
  assert.deepEqual([h.dev("Egg 2").equipped, h.dev("Egg 2").intensity], [true, 40], "A new name keeps it on");
  await save(id, "Egg 2", "char_mira", "wearable_dual");
  assert.deepEqual([h.dev("Egg 2").equipped, h.dev("Egg 2").intensity], [false, 0]);
  assert.ok(screenText(h).includes("Egg 2 changed, so equip it again."));
  const asked = h.hostState.generateCalls.length;
  await h.action("dev_toggle_equip", { deviceId: id });
  assert.equal(h.hostState.generateCalls.length, asked + 1);
  assert.equal(h.dev("Egg 2").equipped, true);

  // A Load has the same rule.
  await h.action("data_save");
  await h.action("data_load");
  assert.equal(h.dev("Egg 2").equipped, true, "The same type stays on");
  const lore = h.hostState.loreEntries.find(e => e.displayName === "Vibes Data");
  assert.ok(/wearable_dual/.test(lore.text));
  const text = lore.text;
  lore.text = text.replace("wearable_dual", "egg");
  await h.action("data_load");
  assert.deepEqual([h.dev("Egg 2").archetype, h.dev("Egg 2").equipped], ["egg", false]);
  assert.ok(screenText(h).includes("the type or the place of Egg 2 changed"), screenText(h).slice(0, 300));
  lore.text = text;
  await h.action("data_load");
  await h.action("dev_toggle_equip", { deviceId: id });

  const mine = await h.addToy("Mine", ME);
  await save(mine, "Mine", ME, "wearable_dual");
  assert.equal(h.dev("Mine").equipped, true, "Your own toy needs no yes");
  await h.action("set_toggle", {}, { set_consent: false });
  await save(id, "Egg 2", "char_mira", "egg");
  assert.equal(h.dev("Egg 2").equipped, true, "No question with the check off");
});

await test("96. 1.8.1: an undo puts back only the same toy on the same person in a free place", async () => {
  const start = async (text = "I pull the egg out.") => {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    const id = await h.addToy("Egg", "char_mira", {}, 40);
    await h.passage(chat([{ msgId: "r1", senderId: "char_mira", text }]));
    assert.equal(h.dev("Egg").equipped, false);
    return { h, id, undo: () => h.messagesRemoved({ threadId: TID, msgIds: ["r1"], reason: "delete" }) };
  };
  const edit = async (h, id, wearer, arch) => {
    await h.action("dev_edit", { deviceId: id });
    await h.action("dev_save", {}, { dev_name: "Egg", dev_wearer: wearer, dev_arch: arch });
  };

  let t = await start();
  await t.undo();
  assert.equal(t.h.dev("Egg").equipped, true, "Nothing changed, so it goes back on");

  for (const [wearer, arch] of [["char_nora", "egg"], ["char_mira", "plug"]]) {
    t = await start();
    await edit(t.h, t.id, wearer, arch);
    await t.undo();
    assert.deepEqual([t.h.dev("Egg").equipped, t.h.dev("Egg").intensity], [false, 0]);
    await t.h.action("nav", { screen: "devices" });
    assert.ok(screenText(t.h).includes("Egg stays off after the undo, because the toy or its wearer changed."), screenText(t.h).slice(0, 300));
  }

  t = await start();
  await t.h.addToy("Egg B", "char_mira");
  await t.h.replyRewrite({ requestId: "q1", phase: "start", contactId: "char_mira", threadId: TID, msgIds: ["r1"], reason: "redo" });
  await t.h.action("nav", { screen: "devices" });
  assert.ok(!screenText(t.h).includes("after the undo"), "The trial run before a Redo says nothing");
  await t.undo();
  assert.deepEqual([t.h.dev("Egg").equipped, t.h.dev("Egg B").equipped], [false, true]);
  await t.h.action("nav", { screen: "devices" });
  assert.ok(screenText(t.h).includes("because Egg B uses the same place now."), screenText(t.h).slice(0, 300));
});

await test("97. Timer expiry sends sendThreadRoleplay when most recent activity is a chat with the wearer", async () => {
  // 1) Non-repeating program finishes while most recent activity is 1-on-1 chat with Mira
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Silk Egg", "char_mira", {}, 0);
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "hey" }]));
    await h.action("nav", { screen: "programs" });
    await h.action("prog_pick_dev", { deviceId: id });
    await h.action("prog_toggle_editor");
    await h.action("prog_save_custom", {}, { prog_name: "Quick Tease", prog_steps: "50 pulse 5m", prog_repeat: false });
    const progId = Object.keys(h.getState().personas[ME].programs).find(k => h.getState().personas[ME].programs[k].name === "Quick Tease");
    await h.action("prog_start", { programId: progId });
    assert.equal(h.dev("Silk Egg").intensity, 50);
    await h.tick(1005, 5);
    assert.equal(h.dev("Silk Egg").intensity, 0);
    assert.equal(h.hostState.roleplaySent.length, 1);
    const rp = h.hostState.roleplaySent[0];
    assert.equal(rp.contactId, "char_mira");
    assert.equal(rp.source, "Vibes");
    assert.equal(rp.triggerReply, true);
    assert.ok(rp.text.includes("Mira") && rp.text.includes("Silk Egg") && rp.text.includes("Quick Tease"), rp.text);
  }

  // 2) Most recent activity is Story -> NO chat message
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Story Egg", "char_mira", {}, 0, "char_nora");
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "chat first" }]));
    await h.passage({ source: "story", text: "Alex and Mira walk down the quiet hallway." });
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_story", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    await h.tick(1005, 5);
    assert.equal(h.dev("Story Egg").intensity, 0);
    assert.equal(h.hostState.roleplaySent.length, 0);
  }

  // 3) Most recent activity is a chat WITHOUT the wearer (Nora while Mira wears it) -> NO chat message
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Mira Egg", "char_mira", {}, 0, "char_nora");
    await h.passage({
      source: "texting",
      contactId: "char_nora",
      threadId: threadIdFor(ME, "char_nora", false),
      isGroup: false,
      memberIds: [ME, "char_nora"],
      text: "Nora: hey",
      messages: [{ msgId: "n1", senderId: "char_nora", text: "hey" }]
    });
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_other", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    await h.tick(1005, 5);
    assert.equal(h.dev("Mira Egg").intensity, 0);
    assert.equal(h.hostState.roleplaySent.length, 0);
  }

  // 4) Group chat and Location Chat with wearer in it -> sends commandStopAtTs expiry
  for (const [cid, members] of [["grp_adults", [ME, "char_mira", "char_nora"]], ["location-chat", [ME, "char_mira", "char_nora"]]]) {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Grp Egg", "char_mira", {}, 0, "char_nora");
    await h.passage({
      source: "texting",
      contactId: cid,
      threadId: cid,
      isGroup: true,
      memberIds: members,
      text: "Mira: hi everyone",
      messages: [{ msgId: "g1", senderId: "char_mira", text: "hi everyone" }]
    });
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_grp", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 60, ttlMinutes: 5 });
    await h.tick(1005, 5);
    assert.equal(h.dev("Grp Egg").intensity, 0);
    assert.equal(h.hostState.roleplaySent.length, 1);
    assert.equal(h.hostState.roleplaySent[0].contactId, cid);
    assert.equal(h.hostState.roleplaySent[0].triggerReply, true);
    assert.ok(h.hostState.roleplaySent[0].text.includes("Grp Egg"));
  }

  // 5) Streamr tip-burst timer expiry and Auto-Edge minute-pause timer expiry
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Tip Egg", "char_mira", {}, 0, "stream");
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "live now" }]));
    await h.deliver("naiphone-ext-streamr", {
      type: "naiphone:stream:pushState",
      appId: "streamr",
      targetScriptId: "naiphone-core",
      streamId: 77,
      streamerId: "char_mira",
      guestIds: [],
      recentChat: [{ kind: "superchat", authorName: "fan1", amount: 100, text: "Go!" }],
      goal: { label: "Goal", currentCredits: 0, targetCredits: 500 }
    });
    assert.ok(h.dev("Tip Egg").intensity > 0);
    await h.tick(1005, 5);
    assert.equal(h.dev("Tip Egg").intensity, 0);
    assert.equal(h.hostState.roleplaySent.length, 1);
    assert.ok(h.hostState.roleplaySent[0].text.includes("tip burst timer") && h.hostState.roleplaySent[0].text.includes("Tip Egg"), h.hostState.roleplaySent[0].text);
  }
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Edge Egg", "char_mira", {}, 60);
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "ready" }]));
    await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:ready", providerId: "pulse", apiVersion: "1.0" });
    await h.action("nav", { screen: "programs" });
    await h.action("prog_pick_dev", { deviceId: id });
    await h.action("ae_mode", { deviceId: id, value: "minutes" });
    await h.action("ae_toggle", { deviceId: id });
    await h.deliver("naiphone-ext-pulse", { type: "naiphone:intimacy:event", kind: "edge_reached", characterId: "char_mira", personaId: ME });
    assert.equal(h.dev("Edge Egg").intensity, 0);
    await h.tick(1005, 5);
    assert.ok(h.dev("Edge Egg").intensity > 0);
    assert.equal(h.hostState.roleplaySent.length, 1);
    assert.ok(h.hostState.roleplaySent[0].text.includes("pause timer") && h.hostState.roleplaySent[0].text.includes("Edge Egg"), h.hostState.roleplaySent[0].text);
  }
});

await test("98. Timer expiry respects player privacy, safety gates, time skips, and busy deferral", async () => {
  // 1) Player's hidden self-controlled toy while texting apart does NOT leak
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Secret Egg", ME, {}, 0);
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "hey from across town" }]));
    await h.action("nav", { screen: "programs" });
    await h.action("prog_pick_dev", { deviceId: id });
    await h.action("prog_toggle_editor");
    await h.action("prog_save_custom", {}, { prog_name: "Solo Run", prog_steps: "45 steady 5m", prog_repeat: false });
    const progId = Object.keys(h.getState().personas[ME].programs).find(k => h.getState().personas[ME].programs[k].name === "Solo Run");
    await h.action("prog_start", { programId: progId });
    await h.tick(1005, 5);
    assert.equal(h.dev("Secret Egg").intensity, 0);
    assert.equal(h.hostState.roleplaySent.length, 0);
  }

  // 2) Player's toy controlled by Mira OR in-person DOES send
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Shared Egg", ME, {}, 0, "char_mira");
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "feeling that?" }]));
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_ctrl", source: "other", controllerId: "char_mira", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    await h.tick(1005, 5);
    assert.equal(h.hostState.roleplaySent.length, 1);
    assert.equal(h.hostState.roleplaySent[0].contactId, "char_mira");
  }
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Room Egg", ME, {}, 0);
    await h.passage({
      source: "texting",
      contactId: "char_mira",
      threadId: TID,
      isGroup: false,
      memberIds: [ME, "char_mira"],
      inPerson: true,
      channel: "in_person",
      text: "Mira: sit next to me",
      messages: [{ msgId: "m1", senderId: "char_mira", text: "sit next to me" }]
    });
    await h.action("nav", { screen: "programs" });
    await h.action("prog_pick_dev", { deviceId: id });
    await h.action("prog_toggle_editor");
    await h.action("prog_save_custom", {}, { prog_name: "Together Run", prog_steps: "45 steady 5m", prog_repeat: false });
    const progId = Object.keys(h.getState().personas[ME].programs).find(k => h.getState().personas[ME].programs[k].name === "Together Run");
    await h.action("prog_start", { programId: progId });
    await h.tick(1005, 5);
    assert.equal(h.hostState.roleplaySent.length, 1);
    assert.equal(h.hostState.roleplaySent[0].contactId, "char_mira");
  }

  // 3) Safety gates: muted thread, mixed group, nearby minor, large time skip, adult off
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Muted Egg", "char_mira", {}, 0, "char_nora");
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "hey" }]));
    await h.action("modal_toggle_mute", { threadId: TID });
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_mute", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    await h.tick(1005, 5);
    assert.equal(h.hostState.roleplaySent.length, 0);
  }
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Mixed Egg", "char_mira", {}, 0, "char_nora");
    await h.passage({
      source: "texting",
      contactId: "grp_mixed",
      threadId: "grp_mixed",
      isGroup: true,
      memberIds: [ME, "char_mira", "char_kid"],
      text: "hi",
      messages: [{ msgId: "g1", senderId: "char_mira", text: "hi" }]
    });
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_mix", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    await h.tick(1005, 5);
    assert.equal(h.hostState.roleplaySent.length, 0);
  }
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Near Egg", "char_mira", {}, 0, "char_nora");
    await h.passage({ ...chat([{ msgId: "m1", senderId: "char_mira", text: "hey" }]), nearbyIds: ["char_kid"] });
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_near", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    await h.tick(1005, 5);
    assert.equal(h.hostState.roleplaySent.length, 0);
  }
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Skip Egg", "char_mira", {}, 0, "char_nora");
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "hey" }]));
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_skip", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    await h.tick(1150, 150);
    assert.equal(h.hostState.roleplaySent.length, 0);
  }
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Off Egg", "char_mira", {}, 0, "char_nora");
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "hey" }]));
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_off", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    await h.deliver("naiphone-core", { type: "host:adult-changed", enabled: false });
    await h.tick(1005, 5);
    assert.equal(h.hostState.roleplaySent.length, 0);
  }

  // 4) Busy generation defers until reply finishes, then sends triggerReply: true
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Busy Egg", "char_mira", {}, 0, "char_nora");
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_busy", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    h.hostState.generationBusy = true;
    setImmediate(() => {
      h.hostState.generationBusy = false;
      void h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "there you are" }]));
    });
    await h.tick(1005, 5);
    assert.equal(h.hostState.roleplaySent.length, 1);
    assert.equal(h.hostState.roleplaySent[0].contactId, "char_mira");
    assert.equal(h.hostState.roleplaySent[0].triggerReply, true);
  }

  // 5) Persistent busy falls back once with triggerReply: false
  {
    const h = createVibesHarness();
    await h.boot();
    await h.open();
    await h.tick(1000, 0, true, "sync");
    const id = await h.addToy("Stuck Egg", "char_mira", {}, 0, "char_nora");
    await h.passage(chat([{ msgId: "m1", senderId: "char_mira", text: "still here" }]));
    await h.deliver("other-app", { type: "naiphone:vibes:command", requestId: "t_stuck", source: "other", controllerId: "char_nora", action: "set", deviceId: id, intensity: 50, ttlMinutes: 5 });
    h.hostState.generationBusy = true;
    await h.tick(1005, 5);
    assert.equal(h.hostState.roleplaySent.length, 1);
    assert.equal(h.hostState.roleplaySent[0].contactId, "char_mira");
    assert.equal(h.hostState.roleplaySent[0].triggerReply, false);
  }
});

await test("99. Time stop skips consent checks for frozen characters, keeps them for movable ones", async () => {
  const h = createVibesHarness({ budgetReply: JSON.stringify({ accepted: false, reply: "No way." }) });
  await h.boot();
  await h.open();
  await h.tick(1000, 0, true, "sync");

  // 1) Frozen character via naiphone:time:holdChanged -> skips AI consent, equips immediately
  await h.deliver("naiphone-core", { type: "naiphone:time:holdChanged", held: true, hold: { movableIds: [ME] } });
  const frozenId = await h.addToy("Frozen Egg", "char_mira");
  assert.equal(h.dev("Frozen Egg").equipped, true, "Frozen character should be equipped even if budgetReply refuses");
  assert.equal(h.hostState.generateCalls.length, 0, "Consent AI call must be skipped while frozen");
  assert.equal(h.hostState.appendedMessages.length, 0, "No consent reply should be posted while frozen");

  // 2) Movable character during time stop -> consent check DOES run and can refuse
  await h.deliver("naiphone-core", { type: "naiphone:time:holdChanged", held: true, hold: { movableIds: [ME, "char_mira"] } });
  await h.addToy("Movable Egg", "char_mira");
  assert.equal(h.dev("Movable Egg").equipped, false, "Movable character should still be asked and can refuse");
  assert.equal(h.hostState.generateCalls.length, 1, "Consent AI call must run for movable character");

  // 3) After time resumes -> consent check runs normally again
  await h.deliver("naiphone-core", { type: "naiphone:time:holdChanged", held: false, hold: null });
  await h.addToy("Thawed Egg", "char_mira");
  assert.equal(h.dev("Thawed Egg").equipped, false, "Thawed character should be asked again");
  assert.equal(h.hostState.generateCalls.length, 2, "Consent AI call must run after time resumes");
  assert.ok(frozenId);

  // 4) timeHold delivered via clock tick also skips consent
  await h.deliver("naiphone-core", {
    type: "naiphone:clock:tick",
    currTimestamp: 1000,
    deltaMinutes: 0,
    reason: "sync",
    clock: { enabled: true, held: true },
    timeHold: { movableIds: [ME] }
  });
  await h.addToy("Tick Frozen Egg", "char_nora");
  assert.equal(h.dev("Tick Frozen Egg").equipped, true);
  assert.equal(h.hostState.generateCalls.length, 2);
});

console.log(`\nALL ${passed} VIBES TESTS PASSED`);
