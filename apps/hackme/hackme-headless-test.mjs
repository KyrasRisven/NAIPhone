// Headless test suite for HackMe 1.0.0 (apps/hackme/NAIPhone-ExtApp-HackMe.naiscript)
// Run with: node apps/hackme/hackme-headless-test.mjs

import fs from "fs";
import path from "path";
import vm from "vm";
import assert from "assert/strict";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { transform } = require("sucrase");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, "NAIPhone-ExtApp-HackMe.naiscript");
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

// ============================================================================
// UI validator & text collectors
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

function findNodeById(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  if (Array.isArray(node.content)) {
    for (const c of node.content) {
      const hit = findNodeById(c, id);
      if (hit) return hit;
    }
  }
  return null;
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
    loreEntries: opts.loreEntries ? JSON.parse(JSON.stringify(opts.loreEntries)) : [],
    budgetReply: opts.budgetReply !== undefined ? opts.budgetReply : JSON.stringify({
      note: {
        title: "Midnight thoughts",
        mood: "conflicted",
        body: "I hid the blue notebook under the mattress before Alex arrived.",
        secretKeywords: ["blue notebook", "mattress"]
      },
      drafts: [
        { toName: "Alex", text: "Actually, I lied about going to the library.", secretKeywords: ["library"], adultOnly: false }
      ],
      searches: ["how to delete search history", "gift ideas for alex", "best coffee near me", "why am i blushing"],
      vault: {
        title: "Secret mirror photo",
        caption: "Only for myself",
        prompt: "mira, candid mirror photo, indoor bedroom, soft lamp light",
        aspect: "V",
        adultOnly: opts.vaultAdultDefault === true
      }
    }),
    budgetCalls: [],
    holdBudget: false,
    heldBudget: [],
    hexConsumeCalls: [],
    contextSlots: {},
    busPackets: [],
    rpcCalls: [],
    manifest: null,
    lastRender: null,
    registeredInstructions: null,
    directSends: [],
    toasts: []
  };

  const storyStorage = new Map();
  if (opts.initialState) {
    storyStorage.set("hackme_state_v1", JSON.stringify(opts.initialState));
  }
  const historyStorage = new Map();
  const hooks = new Map();
  let appListener = null;

  const api = {
    v1: {
      script: { id: "naiphone-ext-hackme" },
      storyStorage: {
        get: async k => storyStorage.has(k) ? storyStorage.get(k) : null,
        set: async (k, v) => { storyStorage.set(k, v); }
      },
      historyStorage: {
        get: async k => historyStorage.has(k) ? historyStorage.get(k) : null,
        set: async (k, v) => { historyStorage.set(k, v); }
      },
      timers: {
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: id => clearTimeout(id)
      },
      hooks: {
        register: (name, fn) => { hooks.set(name, fn); }
      },
      ui: {
        toast: (msg, o) => { host.toasts.push({ msg, type: o?.type || "info" }); }
      },
      messaging: {
        onMessage: fn => { appListener = fn; },
        broadcast: async msg => { await dispatchToHost(msg); },
        send: async (target, msg) => {
          if (msg && msg.type === "naiphone:hackme:result") host.directSends.push({ target, msg });
          await dispatchToHost(msg);
        }
      }
    }
  };

  async function dispatchToHost(msg) {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "app:register") {
      host.manifest = msg.manifest;
      await sendToApp({ type: "app:registered", protocol: "naiphone-ext/1.0", ok: true });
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
    if (msg.type === "naiphone:bus:packet") {
      host.busPackets.push(msg);
      return;
    }
    if (msg.type === "rpc:request") {
      host.rpcCalls.push({ method: msg.method, params: msg.params });
      const respond = async (ok, result, error) => {
        await sendToApp({ type: "rpc:response", protocol: "naiphone-ext/1.0", requestId: msg.requestId, ok, result, error });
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
      if (msg.method === "registerLlmInstructions") {
        host.registeredInstructions = msg.params;
        return respond(true, { ok: true });
      }
      if (msg.method === "getClockState") {
        return respond(true, { currTimestamp: host.clock.currTimestamp, clock: host.clock });
      }
      if (msg.method === "getLlmInstruction") {
        return respond(true, { text: "" });
      }
      if (msg.method === "getRoleplayContextBundle") {
        return respond(true, { loreText: "Mira is shy.", relationshipText: "Friend", storyText: "They met at the cafe." });
      }
      if (msg.method === "getHexState") {
        host.hexConsumeCalls.push(msg.params);
        return respond(true, { active: true, readout: "warmth +4", awareness: "uneasy" });
      }
      if (msg.method === "budgetGenerate") {
        host.budgetCalls.push(msg.params);
        if (msg.params?.params && "maxTokens" in msg.params.params) {
          return respond(false, undefined, "Invalid key: maxTokens");
        }
        if (host.holdBudget) {
          host.heldBudget.push(respond);
          return;
        }
        return respond(true, { text: host.budgetReply });
      }
      if (msg.method === "upsertImageRequest") {
        return respond(true, {
          request: {
            msgId: msg.params.msgId,
            prompt: msg.params.prompt,
            charCaptions: [],
            negative: "",
            width: 832,
            height: 1216,
            seed: 12345,
            status: "idle"
          }
        });
      }
      if (msg.method === "registerGalleryEntry") return respond(true, { ok: true, galleryEntryId: "g_1" });
      if (msg.method === "unregisterGalleryEntries") return respond(true, { ok: true, removedCount: 1 });
      if (msg.method === "deleteImageRequests") return respond(true, { deleted: 1 });
      if (msg.method === "appendThreadMessages") return respond(true, { added: 1, triggered: true });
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
    for (let i = 0; i < n; i++) {
      await new Promise(r => setImmediate(r));
    }
  }

  const sandbox = {
    api,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    JSON,
    Math,
    Date,
    RegExp,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Set,
    Map,
    Error
  };
  vm.createContext(sandbox);
  vm.runInContext(transpiledCode, sandbox, { filename: "NAIPhone-ExtApp-HackMe.js" });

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
      const raw = storyStorage.get("hackme_state_v1");
      return raw ? JSON.parse(raw) : null;
    }
  };
}

// ============================================================================
// Tests
// ============================================================================

async function runTests() {
  // 1. Default Sandbox mode + registration + all 5 tabs open directly
  {
    const h = createHarness();
    await h.boot();
    assert.equal(h.host.manifest.appId, "hackme");
    assert.equal(h.host.manifest.adultOnly, false);
    await h.open();
    assert.ok(collectText(h.host.lastRender.root).some(t => t.includes("Mode: Sandbox")));
    await h.act("target:open", { contactId: "char_mira" });
    const txt = collectText(h.host.lastRender.root);
    assert.ok(txt.some(t => t.includes("Mira's Phone")), "Sandbox should open device directly");
    for (const tab of ["notes", "drafts", "search", "trail", "vault"]) {
      await h.act("device:tab", { tab });
      assert.ok(h.host.lastRender, `Tab ${tab} should render cleanly`);
    }
    console.log("PASS 1: Sandbox default & 5-tab UI validation");
  }

  // 2. Lazy combined daily generator + consume: false on getHexState + multi-day skip cap + Vault bridge card
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    // Buffering passages must NOT trigger budgetGenerate
    await h.sendToApp({ type: "naiphone:narrative:passage", source: "story", text: "Mira hid a blue notebook.", characterIds: ["char_mira"] });
    await h.sendToApp({ type: "naiphone:clock:tick", currTimestamp: 1000 + 3 * 1440, deltaMinutes: 3 * 1440, clock: { enabled: true, hour: 16, minute: 40, formatted: "16:40" } });
    assert.equal(h.host.budgetCalls.length, 0, "Buffering and ticks must stay lazy");

    await h.act("target:open", { contactId: "char_mira" });
    await h.act("device:sync", { contactId: "char_mira" });
    assert.equal(h.host.budgetCalls.length, 1, "Sync runs exactly 1 combined call even after 3-day skip");
    assert.equal(h.host.budgetCalls[0].params.max_tokens, 480, "Sync Today must pass max_tokens");
    assert.equal("maxTokens" in h.host.budgetCalls[0].params, false, "Sync Today must not pass maxTokens");
    assert.ok(h.host.hexConsumeCalls.length >= 1);
    assert.equal(h.host.hexConsumeCalls[0].consume, false, "getHexState MUST use consume: false");

    // Check Vault bridge card + hidden_thumbnail + Save Copy to Gallery
    await h.act("device:tab", { tab: "vault" });
    const dev = h.getState().personas.__PROTAGONIST__.devices.char_mira;
    const vaultEntry = dev.entries.find(e => e.kind === "vault");
    assert.ok(vaultEntry && vaultEntry.photo, "Vault photo entry should be created in Part 1");
    assert.ok(findNodeById(h.host.lastRender.root, `nai-meta-${vaultEntry.photo.msgId}`), "Bridge nai-meta- card must render");

    await h.act("vault:start-gen", { contactId: "char_mira", entryId: vaultEntry.id });
    const reg1 = h.host.rpcCalls.find(c => c.method === "registerGalleryEntry");
    assert.ok(reg1 && reg1.params.visibility === "hidden_thumbnail", "Initial Vault photo must be hidden_thumbnail");

    await h.act("vault:save-gallery", { contactId: "char_mira", entryId: vaultEntry.id });
    const regs = h.host.rpcCalls.filter(c => c.method === "registerGalleryEntry");
    assert.equal(regs[regs.length - 1].params.visibility, "gallery", "Save Copy upgrades visibility to gallery");

    // Gallery purge clears generated/saved flags
    await h.sendToApp({ type: "naiphone:gallery:purged", purgedImageIds: [vaultEntry.photo.msgId] });
    const afterPurge = h.getState().personas.__PROTAGONIST__.devices.char_mira.entries.find(e => e.id === vaultEntry.id);
    assert.equal(afterPurge.photo.generated, false);
    assert.equal(afterPurge.photo.savedToGallery, false);

    // Manual vault photo creation also passes max_tokens (not maxTokens)
    await h.act("vault:new-photo", { contactId: "char_mira" }, { vault_hint: "candid" });
    assert.equal(h.host.budgetCalls.length, 2, "Vault photo creation runs a second budgetGenerate call");
    assert.equal(h.host.budgetCalls[1].params.max_tokens, 280, "Vault photo creation must pass max_tokens");
    assert.equal("maxTokens" in h.host.budgetCalls[1].params, false, "Vault photo creation must not pass maxTokens");
    console.log("PASS 2: Lazy generator, Hex consume:false, Vault bridge card & Gallery bus");
  }

  // 3. Game Mode: Planr birthday PIN clue, Mastermind deduction, lockout, ZWRD zero risk, Caught Snooping memory block
  {
    const h = createHarness({
      loreEntries: [{ id: "char_mira", text: "## hackme:security=low hackme:tech=low hackme:pin=0417" }]
    });
    await h.boot();
    await h.open();
    await h.act("mode:toggle");
    assert.equal(h.getState().settings.mode, "game");

    await h.act("target:open", { contactId: "char_mira" });
    assert.ok(collectText(h.host.lastRender.root).some(t => t.includes("PIN Deduction")), "Game Mode locks device");

    // ZWRD time hold grants zero-risk sneak peek
    await h.sendToApp({ type: "naiphone:time:holdChanged", held: true, hold: { movableIds: ["__PROTAGONIST__"] } });
    await h.act("access:sneak", { contactId: "char_mira" });
    assert.equal(h.getState().personas.__PROTAGONIST__.devices.char_mira.suspicion, 0, "ZWRD time hold must be zero risk");
    assert.ok(collectText(h.host.lastRender.root).some(t => t.includes("Mira's Phone")));

    // Wrong PIN guesses raise suspicion to 100 -> Caught Snooping!
    await h.act("nav:targets");
    await h.act("vault:unlock", { contactId: "char_mira" });
    assert.equal(h.getState().personas.__PROTAGONIST__.devices.char_mira.suspicion, 20);
    for (let i = 0; i < 4; i++) {
      await h.act("access:pin", { contactId: "char_mira" }, { pin_guess: "9999" });
    }
    const dev = h.getState().personas.__PROTAGONIST__.devices.char_mira;
    assert.equal(dev.suspicion, 100);
    assert.equal(dev.accessLevel, "locked");
    assert.equal(dev.caughtMemories.length, 1);
    assert.ok(h.host.contextSlots.hackme_state.enabled, "Caught memory must enable hackme_state context");
    assert.ok(h.host.contextSlots.hackme_state.body.includes("caught Alex snooping"), "Strong caught snooping memory block injected");
    assert.ok(h.host.busPackets.some(p => p.topic === "naiphone:memory:add"), "Emits forward-compatible naiphone:memory:add");
    assert.equal(h.host.rpcCalls.filter(c => c.method === "appendThreadMessages").length, 0, "Must NOT auto-send forced chat message on bust");
    console.log("PASS 3: Game Mode PIN, ZWRD zero risk, Caught Snooping memory & naiphone:memory:add");
  }

  // 4. Slip-Up Detector (fires on player keyword, ignores NPC-spoken & resolved)
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("target:open", { contactId: "char_mira" });
    await h.act("device:sync", { contactId: "char_mira" });
    const note = h.getState().personas.__PROTAGONIST__.devices.char_mira.entries.find(e => e.kind === "note");
    await h.act("entry:read", { contactId: "char_mira", entryId: note.id });

    await h.sendToApp({
      type: "naiphone:narrative:passage",
      source: "rp",
      characterIds: ["char_mira"],
      threadId: "__PROTAGONIST___char_mira",
      text: "Alex: Did you hide the blue notebook?",
      messages: [
        { senderId: "__PROTAGONIST__", text: "Did you hide the blue notebook?" },
        { senderId: "char_mira", text: "What?" }
      ]
    });
    assert.equal(h.host.contextSlots.hackme_slipup.enabled, true, "Slip-up reply_note should fire");
    assert.ok(h.host.contextSlots.hackme_slipup.body.includes("blue notebook"));
    console.log("PASS 4: Slip-Up Detector");
  }

  // 5. 3-Check Adult Gate + adult-off hides adult Vault items & clears hackme_private
  {
    const h = createHarness({ vaultAdultDefault: true });
    await h.boot();
    await h.open();
    await h.act("target:open", { contactId: "char_mira" });
    await h.act("device:sync", { contactId: "char_mira" });
    await h.act("device:tab", { tab: "vault" });
    await h.act("caught:simulate", { contactId: "char_mira" });
    assert.equal(h.host.contextSlots.hackme_private.enabled, true, "Adult vault caught memory should enable hackme_private when adult gate passes");

    await h.sendToApp({ type: "host:adult-changed", adultContentEnabled: false });
    assert.equal(h.host.contextSlots.hackme_private.enabled, false, "Turning adult off must clear hackme_private");
    console.log("PASS 5: 3-check adult gate & adult-off cleanup");
  }

  // 6. Control Epoch guard discards stale budgetGenerate after Wipe All
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("target:open", { contactId: "char_mira" });
    h.host.holdBudget = true;
    const syncP = h.act("device:sync", { contactId: "char_mira" });
    await h.flush(6);
    assert.equal(h.host.heldBudget.length, 1);
    await h.act("wipe:all");
    const respond = h.host.heldBudget.shift();
    await respond(true, { text: h.host.budgetReply });
    await syncP;
    await h.flush(6);
    assert.equal(h.getState().personas.__PROTAGONIST__.devices.char_mira.entries.length, 0, "Stale generation must be discarded after Wipe All");
    console.log("PASS 6: controlEpoch wipe guard");
  }

  // 7. Persona switch isolation & Mapr Trail baseline guard
  {
    const h = createHarness();
    await h.boot();
    await h.sendToApp({ type: "naiphone:location:invalidated", characterId: "char_mira", locationId: "loc_cafe", locationName: "Cafe", roomName: "Main" });
    assert.equal(h.getState()?.personas?.__PROTAGONIST__?.devices?.char_mira?.trail?.length || 0, 0, "First null -> loc snapshot must not pollute trail");
    await h.sendToApp({ type: "naiphone:location:invalidated", characterId: "char_mira", locationId: "loc_lib", locationName: "Library", roomName: "Reading Room" });
    assert.equal(h.getState().personas.__PROTAGONIST__.devices.char_mira.trail.length, 1);

    await h.sendToApp({ type: "naiphone:persona:changed", personaId: "persona_b", displayName: "Sam" });
    assert.equal(h.getState().personas.persona_b?.devices?.char_mira, undefined, "Persona B must stay isolated");
    console.log("PASS 7: Persona isolation & Mapr baseline guard");
  }

  // 8. Split Undo (historyStorage branch reconciliation)
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("target:open", { contactId: "char_mira" });
    await h.act("device:sync", { contactId: "char_mira" });
    assert.ok(h.getState().personas.__PROTAGONIST__.devices.char_mira.entries.length > 0);
    // Simulate story Undo dropping one entry from hackme_branch_v1 while keeping another.
    const raw = JSON.parse(h.historyStorage.get("hackme_branch_v1"));
    assert.ok(raw.length >= 2);
    const keepOnly = [raw[0]];
    h.historyStorage.set("hackme_branch_v1", JSON.stringify(keepOnly));
    await h.hooks.get("onHistoryNavigated")();
    await h.flush(8);
    assert.equal(h.getState().personas.__PROTAGONIST__.devices.char_mira.entries.length, 1, "Undo must remove non-pinned entries missing from hackme_branch_v1");
    console.log("PASS 8: Split Undo reconciliation");
  }

  // 9. Lorebook export/import round-trip & Contact deletion cleanup
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    await h.act("nav:settings");
    await h.act("lore:import", {}, {
      lore_block: "<<<HACKME_DATA>>>\n[PROFILE: Nora]\nlorebook_id: char_nora\nsecurity: high\ntech: low\nstyle: secretive\npin: 123456\n<<<END_HACKME_DATA>>>"
    });
    assert.equal(h.getState().profiles.char_nora.securityTier, "high");
    assert.equal(h.getState().profiles.char_nora.customPin, "123456");

    await h.act("nav:targets");
    await h.act("target:open", { contactId: "char_mira" });
    await h.act("device:sync", { contactId: "char_mira" });
    h.host.contacts = h.host.contacts.filter(c => c.lorebookId !== "char_mira");
    await h.sendToApp({ type: "naiphone:contacts:changed" });
    assert.equal(h.getState().personas.__PROTAGONIST__.devices.char_mira, undefined, "Deleted contact device must be cleaned up");
    assert.ok(h.host.rpcCalls.some(c => c.method === "deleteImageRequests"), "Deleted contact Vault images must be purged");
    console.log("PASS 9: Lorebook import & contact deletion cleanup");
  }

  // 10. Phase 2/3 polish: chat quick modal, phishing reply follow-up, manual pinned secret & Recallr memory payload
  {
    const h = createHarness();
    await h.boot();
    await h.open();
    assert.ok(h.host.chatButton && h.host.chatButton.appId === "hackme" && h.host.chatButton.enabled === true);

    await h.act("target:open", { contactId: "char_mira" });
    await h.act("manual:add", { contactId: "char_mira" }, { man_title: "Secret Note", man_body: "She hid the spare key under the blue pot.", man_keywords: "spare key, blue pot" });
    const entry = h.getState().personas.__PROTAGONIST__.devices.char_mira.entries[0];
    assert.ok(entry && entry.pinned === true && entry.title === "Secret Note" && entry.secretKeywords.includes("blue pot"));

    // Simulate caught snooping & verify full Recallr payload shape
    await h.act("caught:simulate", { contactId: "char_mira" });
    const memEv = h.host.busPackets.find(p => p.topic === "naiphone:memory:add");
    assert.ok(memEv && memEv.payload.pairKey === "char_mira|__PROTAGONIST__" && memEv.payload.eventId && memEv.payload.weight === 4);

    // Quick modal opens cleanly
    await h.sendToApp({ type: "app:command", appId: "hackme", command: "chat_status_bar", params: { contactId: "char_mira" } });
    assert.ok(h.host.lastModal && h.host.lastModal.modalId === "hackme_quick");

    // Game Mode phishing reply follow-up (accept)
    const seeded = h.getState();
    seeded.settings.mode = "game";
    seeded.personas.__PROTAGONIST__.devices.char_mira.pendingPhishSentTs = 1000;
    seeded.personas.__PROTAGONIST__.devices.char_mira.accessLevel = "locked";
    const h2 = createHarness({ initialState: seeded });
    await h2.boot();
    await h2.sendToApp({ type: "naiphone:narrative:passage", source: "chat", characterIds: ["char_mira"], text: "Mira: Oh cool, I clicked the link and synced it.", messages: [{ senderId: "char_mira", text: "Oh cool, I clicked the link and synced it." }] });
    assert.equal(h2.getState().personas.__PROTAGONIST__.devices.char_mira.accessLevel, "remote_mirror");
    console.log("PASS 10: Chat quick modal, phishing reply follow-up, manual pinned secret & Recallr payload");
  }

  // 11. Audit fixes: non-blank target button, 16px inputs, direct query reply, Planr ready query, ZWRD guards, memberIds quick modal, empty-ledger undo
  {
    const h = createHarness();
    h.host.timeHold = { held: true, movableIds: [] };
    await h.boot();
    await h.open();
    // Target button must have visible text (Core ignores node.content on buttons)
    const allBtns = [];
    (function walk(n) {
      if (!n) return;
      if (n.kind === "button" && n.actionId === "target:open") allBtns.push(n);
      if (n.kind === "textInput" || n.kind === "multilineTextInput") {
        assert.equal(n.style?.fontSize, "16px", `Input ${n.fieldKey} must use fontSize 16px for iOS Safari`);
      }
      if (Array.isArray(n.content)) n.content.forEach(walk);
    })(h.host.lastRender.root);
    assert.ok(allBtns.length > 0 && allBtns.every(b => typeof b.text === "string" && b.text.trim().length > 0), "All target:open buttons must have visible text");

    // Planr ready query emitted on app:registered & naiphone:plans:ready
    assert.ok(h.host.busPackets.some(p => p.mode === "service" && p.topic === "naiphone:plans:query"), "Should query Planr on app:registered");

    // Direct query reply goes straight to requester scriptId
    await h.sendToApp({ type: "naiphone:hackme:query", requestId: "rq_1", senderScriptId: "naiphone-ext-needr", characterId: "char_mira" });
    assert.equal(h.host.directSends.length, 1, "naiphone:hackme:query must reply directly to requester");
    assert.equal(h.host.directSends[0].target, "naiphone-ext-needr");
    assert.equal(h.host.directSends[0].msg.requestId, "rq_1");

    // ZWRD timeHold synced from getHostInfo blocks access:phish & passage slip-ups
    await h.act("access:phish", { contactId: "char_mira" });
    assert.ok(h.host.toasts.some(t => t.msg.includes("frozen in stopped time")), "access:phish must block frozen targets");

    // memberIds fallback on quick modal
    await h.sendToApp({ type: "app:command", appId: "hackme", command: "chat_status_bar", params: { memberIds: ["__PROTAGONIST__", "char_nora"] } });
    assert.ok(collectText({ content: h.host.lastModal.content }).some(t => t.includes("Nora")), "Quick modal must resolve contact from memberIds");

    // Empty historyStorage ledger ("[]") must still prune non-pinned entries on branch rewind
    await h.act("target:open", { contactId: "char_mira" });
    await h.act("manual:add", { contactId: "char_mira" }, { man_title: "Pinned", man_body: "Keep me" });
    const st = h.getState();
    st.personas.__PROTAGONIST__.devices.char_mira.entries.push({ id: "hm_branch_only", kind: "note", title: "Temp", body: "Gone", mood: "", secretKeywords: [], ts: 1000, read: false, resolved: false, adultOnly: false, pinned: false });
    const h2 = createHarness({ initialState: st });
    h2.historyStorage.set("hackme_branch_v1", "[]");
    await h2.boot();
    const hookFn = h2.hooks.get("onHistoryNavigated");
    assert.ok(typeof hookFn === "function");
    hookFn();
    await h2.flush(12);
    const afterEntries = h2.getState().personas.__PROTAGONIST__.devices.char_mira.entries;
    assert.ok(!afterEntries.some(e => e.id === "hm_branch_only"), "Empty branch ledger must prune non-pinned entries");
    assert.ok(afterEntries.some(e => e.title === "Pinned"), "Pinned entries must survive empty branch rewind");
    console.log("PASS 11: Audit fixes (visible buttons, 16px inputs, direct query, Planr query, ZWRD guards, memberIds modal, empty-ledger undo)");
  }

  console.log("ALL HACKME HEADLESS TESTS PASSED (11/11)");
}

runTests().catch(err => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
