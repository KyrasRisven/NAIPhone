import { UiRenderer } from "./ui-renderer";
import { validateUiTree } from "./ui-validator";
import { getMobileProfile, MOBILE_PROFILES, MobileProfile, MobileProfileId } from "./mobile-env";

export type ScriptHeader = {
    compatibilityVersion?: string;
    id: string;
    name: string;
    version: string;
    author?: string;
    description?: string;
    memoryLimit?: number;
    config: Array<{
        name: string;
        prettyName?: string;
        type: string;
        default?: any;
        description?: string;
        multiline?: boolean;
    }>;
};

export type ScriptInstance = {
    scriptId: string;
    label: string;
    sourcePath: string;
    header: ScriptHeader;
    worker: Worker;
    status: "booting" | "ready" | "error";
    error?: string;
    bootMs?: number;
    transpileMs?: number;
    rawSize?: number;
    memoryUsage?: any;
    hooks: Map<string, string[]>;
    messageHandlers: string[];
    configValues: Record<string, any>;
    permissions: Set<string>;
};

export type LogEntry = {
    ts: number;
    kind: "log" | "error" | "ui" | "bus" | "gen";
    scriptId: string;
    text: string;
};

export type StorySection = {
    sectionId: number;
    text: string;
};

export type LorebookEntry = {
    id: string;
    displayName: string;
    text: string;
    keys: string[];
    enabled?: boolean;
    forceActivation?: boolean;
    category?: string;
    searchRange?: number;
    contextConfig?: any;
    [k: string]: any;
};

export class SandboxHost {
    scripts = new Map<string, ScriptInstance>();
    ui: UiRenderer;
    logs: LogEntry[] = [];
    storyId = "sandbox-story-1";
    sections: StorySection[] = [
        { sectionId: 1, text: "Late September rain tapped against the window of Risven Cycle Works on College Avenue." },
        { sectionId: 2, text: "Kai wiped grease from his hands and glanced down at the glowing screen of his phone." }
    ];
    nextSectionId = 3;
    historyNodeId = 1;
    historySnapshots = new Map<number, Record<string, Record<string, string>>>();
    redoStack: number[] = [];

    memoryText = "";
    anText = "";
    mockReply = "Hey! Just saw your message — heading over to Castellano's now.";
    modelName = "glm-4.6";

    lorebookEntries: LorebookEntry[] = [];
    lorebookCategories: any[] = [];
    decorations = new Map<string, { kind: "marker" | "widget"; scriptId: string; opts: any }>();
    nextDecoId = 1;
    tempStorage = new Map<string, Map<string, any>>();

    strictUiValidation = true;
    enforceMemoryLimit = false;
    autoGrantPermissions = true;
    mobileProfile: MobileProfile = MOBILE_PROFILES.desktop;
    backgroundTab = false;
    lastUserGestureTs = 0;

    private onChange: () => void;
    private selection: { from: { sectionId: number; position: number }; to: { sectionId: number; position: number } } | null = null;
    private storyEl: HTMLElement | null = null;

    constructor(ui: UiRenderer, onChange: () => void) {
        this.ui = ui;
        this.onChange = onChange;
    }

    attachStoryElement(el: HTMLElement) {
        this.storyEl = el;
        this.renderStoryDecorations();
    }

    setMobileProfile(id: MobileProfileId | string) {
        this.mobileProfile = getMobileProfile(id);
        this.ui.setMobileProfile(this.mobileProfile);
        if (this.mobileProfile.mobile) {
            this.enforceMemoryLimit = true;
        }
        const clamp = this.currentTimerClampMs();
        for (const inst of this.scripts.values()) {
            inst.worker.postMessage({ type: "setMobileEnv", timerClampMs: clamp });
        }
        this.addLog("log", "host", `Switched environment to ${this.mobileProfile.label}.`);
        this.onChange();
    }

    setBackgroundTab(on: boolean) {
        this.backgroundTab = !!on;
        const clamp = this.currentTimerClampMs();
        for (const inst of this.scripts.values()) {
            inst.worker.postMessage({ type: "setMobileEnv", timerClampMs: clamp });
        }
        this.addLog("log", "host", `Background tab throttling: ${on ? `ON (${clamp} ms)` : "OFF"}.`);
        this.onChange();
    }

    private currentTimerClampMs(): number {
        if (!this.mobileProfile.mobile) return 0;
        return this.backgroundTab ? this.mobileProfile.backgroundTimerClampMs : this.mobileProfile.timerClampMs;
    }

    private storageBytesUsed(): number {
        let total = 0;
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !k.startsWith("nai_sandbox::")) continue;
            total += k.length + (localStorage.getItem(k)?.length || 0);
        }
        return total;
    }

    setSelectionFromTextarea(ta: HTMLTextAreaElement) {
        const text = ta.value;
        const start = ta.selectionStart || 0;
        const end = ta.selectionEnd || 0;
        if (start === end) {
            this.selection = null;
            return;
        }
        const full = this.sections.map((s) => s.text).join("\n");
        const idx = full.indexOf(text.slice(start, end));
        if (idx >= 0 && this.sections.length > 0) {
            this.selection = {
                from: { sectionId: this.sections[0].sectionId, position: Math.max(0, start) },
                to: { sectionId: this.sections[0].sectionId, position: Math.max(0, end) }
            };
        }
    }

    addLog(kind: LogEntry["kind"], scriptId: string, text: string) {
        this.logs.push({ ts: Date.now(), kind, scriptId, text });
        if (this.logs.length > 600) this.logs.splice(0, this.logs.length - 600);
        this.onChange();
    }

    private storageKey(bucket: string, scriptId: string, key: string): string {
        if (bucket === "storage") return `nai_sandbox::global::${scriptId}::${key}`;
        if (bucket === "storyStorage") return `nai_sandbox::${this.storyId}::${scriptId}::${key}`;
        return `nai_sandbox::hist::${this.storyId}::${this.historyNodeId}::${scriptId}::${key}`;
    }

    private readBucket(bucket: string, scriptId: string, key: string): any {
        if (bucket === "tempStorage") {
            return this.tempStorage.get(scriptId)?.get(key) ?? null;
        }
        if (bucket === "historyStorage") {
            const snap = this.historySnapshots.get(this.historyNodeId);
            if (snap && snap[scriptId] && key in snap[scriptId]) {
                try { return JSON.parse(snap[scriptId][key]); } catch { return snap[scriptId][key]; }
            }
            return null;
        }
        const raw = localStorage.getItem(this.storageKey(bucket, scriptId, key));
        if (raw === null) return null;
        try { return JSON.parse(raw); } catch { return raw; }
    }

    private writeBucket(bucket: string, scriptId: string, key: string, value: any) {
        if (bucket === "tempStorage") {
            let m = this.tempStorage.get(scriptId);
            if (!m) { m = new Map(); this.tempStorage.set(scriptId, m); }
            if (value === null || value === undefined) m.delete(key);
            else m.set(key, value);
            return;
        }
        if (bucket === "historyStorage") {
            let snap = this.historySnapshots.get(this.historyNodeId);
            if (!snap) { snap = {}; this.historySnapshots.set(this.historyNodeId, snap); }
            if (!snap[scriptId]) snap[scriptId] = {};
            if (value === null || value === undefined) delete snap[scriptId][key];
            else snap[scriptId][key] = JSON.stringify(value);
            return;
        }
        const sk = this.storageKey(bucket, scriptId, key);
        if (value === null || value === undefined) {
            localStorage.removeItem(sk);
        } else {
            const encoded = JSON.stringify(value);
            if (this.mobileProfile.mobile && this.mobileProfile.storageQuotaBytes > 0) {
                const prevLen = localStorage.getItem(sk)?.length || 0;
                const nextTotal = this.storageBytesUsed() - prevLen + sk.length + encoded.length;
                if (nextTotal > this.mobileProfile.storageQuotaBytes) {
                    throw new Error(`QuotaExceededError: Storage quota exceeded (${Math.round(nextTotal / 1024)} KB > ${Math.round(this.mobileProfile.storageQuotaBytes / 1024)} KB limit on ${this.mobileProfile.label})`);
                }
            }
            localStorage.setItem(sk, encoded);
        }
    }

    private listBucketKeys(bucket: string, scriptId: string): string[] {
        if (bucket === "tempStorage") {
            return [...(this.tempStorage.get(scriptId)?.keys() || [])];
        }
        if (bucket === "historyStorage") {
            return Object.keys(this.historySnapshots.get(this.historyNodeId)?.[scriptId] || {});
        }
        const prefix = this.storageKey(bucket, scriptId, "");
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefix)) keys.push(k.slice(prefix.length));
        }
        return keys;
    }

    clearStorage(scriptId?: string) {
        const toRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !k.startsWith("nai_sandbox::")) continue;
            if (!scriptId || k.includes(`::${scriptId}::`)) toRemove.push(k);
        }
        toRemove.forEach((k) => localStorage.removeItem(k));
        if (scriptId) {
            this.tempStorage.delete(scriptId);
            for (const snap of this.historySnapshots.values()) delete snap[scriptId];
        } else {
            this.tempStorage.clear();
            this.historySnapshots.clear();
        }
        this.addLog("log", scriptId || "host", "Cleared storage.");
        this.onChange();
    }

    dumpStorageSummary(scriptId: string): Array<{ bucket: string; key: string; size: number }> {
        const rows: Array<{ bucket: string; key: string; size: number }> = [];
        for (const bucket of ["storage", "storyStorage", "historyStorage", "tempStorage"]) {
            for (const key of this.listBucketKeys(bucket, scriptId)) {
                const v = this.readBucket(bucket, scriptId, key);
                let size = 0;
                try { size = JSON.stringify(v).length; } catch {}
                rows.push({ bucket, key, size });
            }
        }
        return rows;
    }

    private cloneHistorySnapshot(fromNode: number, toNode: number) {
        const src = this.historySnapshots.get(fromNode);
        if (!src) {
            this.historySnapshots.set(toNode, {});
            return;
        }
        const copy: Record<string, Record<string, string>> = {};
        for (const sid of Object.keys(src)) copy[sid] = { ...src[sid] };
        this.historySnapshots.set(toNode, copy);
    }

    async loadScript(payload: {
        header: ScriptHeader;
        code: string;
        sourcePath: string;
        rawSize?: number;
        transpileMs?: number;
        warnings?: string[];
    }) {
        const scriptId = (payload.header && payload.header.id) || payload.sourcePath.replace(/[^a-zA-Z0-9_-]/g, "-");
        if (this.scripts.has(scriptId)) {
            this.unloadScript(scriptId);
        }

        if (payload.warnings && payload.warnings.length) {
            for (const w of payload.warnings) this.addLog("error", scriptId, `[Transpile Warning] ${w}`);
        }

        const configValues: Record<string, any> = {};
        for (const item of payload.header?.config || []) {
            configValues[item.name] = item.default;
        }

        const worker = new Worker("/client/worker.js");
        const inst: ScriptInstance = {
            scriptId,
            label: payload.header?.name || scriptId,
            sourcePath: payload.sourcePath,
            header: payload.header,
            worker,
            status: "booting",
            rawSize: payload.rawSize,
            transpileMs: payload.transpileMs,
            hooks: new Map(),
            messageHandlers: [],
            configValues,
            permissions: new Set()
        };

        this.scripts.set(scriptId, inst);
        this.onChange();

        worker.onmessage = (ev) => {
            const msg = ev.data;
            if (!msg) return;
            if (msg.type === "console") {
                this.addLog(msg.level === "error" ? "error" : "log", scriptId, (msg.args || []).join(" "));
            } else if (msg.type === "ready") {
                inst.status = "ready";
                inst.bootMs = msg.bootMs;
                inst.memoryUsage = msg.memoryUsage;
                this.addLog("log", scriptId, `Worker ready in ${msg.bootMs} ms.`);
                this.onChange();
            } else if (msg.type === "initError") {
                inst.status = "error";
                inst.error = msg.error;
                this.addLog("error", scriptId, `Boot failed: ${msg.error}`);
                this.onChange();
            } else if (msg.type === "apiCall") {
                void this.handleApiCall(inst, msg.callId, msg.method, msg.argsJson);
            } else if (msg.type === "stats") {
                inst.memoryUsage = msg.memoryUsage;
                this.onChange();
            }
        };

        worker.onerror = (ev) => {
            inst.status = "error";
            inst.error = ev.message;
            this.addLog("error", scriptId, `Worker crashed: ${ev.message}`);
            this.onChange();
        };

        const useMemLimit = this.enforceMemoryLimit || this.mobileProfile.enforceHeaderMemoryLimit;
        const memLimit = useMemLimit ? (Number(payload.header?.memoryLimit) || this.mobileProfile.memoryLimitMB || 16) : 0;
        worker.postMessage({
            type: "init",
            scriptId,
            code: payload.code,
            memoryLimitMB: memLimit,
            maxStackKB: this.mobileProfile.maxStackKB || 2048,
            timerClampMs: this.currentTimerClampMs()
        });
    }

    unloadScript(scriptId: string) {
        const inst = this.scripts.get(scriptId);
        if (!inst) return;
        try {
            inst.worker.postMessage({ type: "dispose" });
            inst.worker.terminate();
        } catch {}
        this.scripts.delete(scriptId);
        this.ui.clearScriptUi(scriptId);
        for (const [id, d] of [...this.decorations.entries()]) {
            if (d.scriptId === scriptId) this.decorations.delete(id);
        }
        this.renderStoryDecorations();
        this.onChange();
    }

    refreshStats() {
        for (const inst of this.scripts.values()) {
            if (inst.status === "ready") inst.worker.postMessage({ type: "getStats" });
        }
    }

    invokeCallback(scriptId: string, cbId: string, args: any[]) {
        const inst = this.scripts.get(scriptId);
        if (!inst) return;
        inst.worker.postMessage({
            type: "invokeCb",
            cbId,
            argsJson: JSON.stringify(args)
        });
    }

    releaseScope(scriptId: string, scope: string) {
        const inst = this.scripts.get(scriptId);
        if (!inst || !scope) return;
        inst.worker.postMessage({ type: "releaseScope", scope });
    }

    notifyHandleClosed(scriptId: string, handleId: string) {
        const inst = this.scripts.get(scriptId);
        if (!inst || !handleId) return;
        inst.worker.postMessage({ type: "handleClosed", handleId });
    }

    private routeMessage(fromId: string, targetId: string | null, data: any) {
        const preview = (() => {
            try { return JSON.stringify(data).slice(0, 140); } catch { return String(data); }
        })();
        this.addLog("bus", fromId, `${targetId ? `-> ${targetId}` : "broadcast"}: ${preview}`);
        for (const inst of this.scripts.values()) {
            if (targetId && inst.scriptId !== targetId) continue;
            if (!targetId && inst.scriptId === fromId) continue;
            for (const cbId of inst.messageHandlers) {
                inst.worker.postMessage({
                    type: "invokeCb",
                    cbId,
                    argsJson: JSON.stringify([{ fromScriptId: fromId, data }])
                });
            }
        }
    }

    simulateGeneration() {
        const prev = this.historyNodeId;
        const next = prev + 1;
        this.cloneHistorySnapshot(prev, next);
        this.redoStack = [];

        for (const inst of this.scripts.values()) {
            for (const cbId of inst.hooks.get("onBeforeContextBuild") || []) {
                this.invokeCallback(inst.scriptId, cbId, [{ text: this.sections.map((s) => s.text).join("\n") }]);
            }
            for (const cbId of inst.hooks.get("onGenerationRequested") || []) {
                this.invokeCallback(inst.scriptId, cbId, [{}]);
            }
        }

        const newText = this.mockReply || "The rain softened as the streetlights flickered on.";
        const sid = this.nextSectionId++;
        this.sections.push({ sectionId: sid, text: newText });
        this.historyNodeId = next;

        for (const inst of this.scripts.values()) {
            for (const cbId of inst.hooks.get("onResponse") || []) {
                this.invokeCallback(inst.scriptId, cbId, [{ text: newText, isFinal: true }]);
            }
            for (const cbId of inst.hooks.get("onGenerationEnd") || []) {
                this.invokeCallback(inst.scriptId, cbId, [{ text: newText }]);
            }
        }
        this.addLog("gen", "host", `Simulated generation -> node #${next} (section ${sid})`);
        this.onChange();
    }

    undo() {
        if (this.historyNodeId <= 1) return;
        this.redoStack.push(this.historyNodeId);
        this.historyNodeId -= 1;
        if (this.sections.length > 1) this.sections.pop();
        for (const inst of this.scripts.values()) {
            for (const cbId of inst.hooks.get("onHistoryNavigated") || []) {
                this.invokeCallback(inst.scriptId, cbId, [{ direction: "undo", nodeId: this.historyNodeId }]);
            }
        }
        this.addLog("gen", "host", `Undo -> node #${this.historyNodeId}`);
        this.onChange();
    }

    redo() {
        if (!this.redoStack.length) return;
        const next = this.redoStack.pop()!;
        this.historyNodeId = next;
        for (const inst of this.scripts.values()) {
            for (const cbId of inst.hooks.get("onHistoryNavigated") || []) {
                this.invokeCallback(inst.scriptId, cbId, [{ direction: "redo", nodeId: this.historyNodeId }]);
            }
        }
        this.addLog("gen", "host", `Redo -> node #${this.historyNodeId}`);
        this.onChange();
    }

    renderStoryDecorations() {
        if (!this.storyEl) return;
        this.storyEl.querySelectorAll(".nai-editor-deco").forEach((el) => el.remove());
        for (const [id, d] of this.decorations.entries()) {
            const chip = document.createElement("div");
            chip.className = "nai-editor-deco";
            chip.textContent = d.kind === "marker"
                ? `[Marker ${id}]`
                : `[Widget ${id}]`;
            this.storyEl.appendChild(chip);
        }
    }

    private async handleApiCall(inst: ScriptInstance, callId: number, method: string, argsJson: string) {
        let args: any[] = [];
        try { args = JSON.parse(argsJson || "[]"); } catch {}

        const reply = (ok: boolean, value?: any, errorMsg?: string) => {
            const send = () => inst.worker.postMessage({
                type: "apiResult",
                callId,
                ok,
                valueJson: ok && value !== undefined ? JSON.stringify(value) : "",
                errorMsg
            });
            const lat = this.mobileProfile.mobile ? this.mobileProfile.asyncLatencyMs : 0;
            const slowMethod = /^(storage|storyStorage|historyStorage|lorebook|messaging|ui)\./.test(method);
            if (lat > 0 && slowMethod) setTimeout(send, lat);
            else send();
        };

        try {
            switch (method) {
                case "config.get": {
                    const key = String(args[0] || "");
                    reply(true, inst.configValues[key]);
                    return;
                }
                case "permissions.has": {
                    const perm = String(args[0] || "");
                    reply(true, this.autoGrantPermissions || inst.permissions.has(perm));
                    return;
                }
                case "permissions.request": {
                    const perm = String(args[0] || "");
                    if (this.autoGrantPermissions) {
                        inst.permissions.add(perm);
                        reply(true, true);
                    } else {
                        const ok = window.confirm(`[${inst.label}] requests permission "${perm}":\n${args[1] || ""}`);
                        if (ok) inst.permissions.add(perm);
                        reply(true, ok);
                    }
                    return;
                }
                case "storage.get":
                case "storyStorage.get":
                case "historyStorage.get":
                case "tempStorage.get": {
                    const bucket = method.split(".")[0];
                    reply(true, this.readBucket(bucket, inst.scriptId, String(args[0])));
                    return;
                }
                case "storage.set":
                case "storyStorage.set":
                case "historyStorage.set":
                case "tempStorage.set": {
                    const bucket = method.split(".")[0];
                    this.writeBucket(bucket, inst.scriptId, String(args[0]), args[1]);
                    reply(true, null);
                    return;
                }
                case "storage.remove":
                case "storyStorage.remove":
                case "historyStorage.remove":
                case "tempStorage.remove": {
                    const bucket = method.split(".")[0];
                    this.writeBucket(bucket, inst.scriptId, String(args[0]), null);
                    reply(true, null);
                    return;
                }
                case "storage.keys":
                case "storyStorage.keys":
                case "historyStorage.keys":
                case "tempStorage.keys": {
                    const bucket = method.split(".")[0];
                    reply(true, this.listBucketKeys(bucket, inst.scriptId));
                    return;
                }
                case "lorebook.entries": {
                    reply(true, this.lorebookEntries);
                    return;
                }
                case "lorebook.categories": {
                    reply(true, this.lorebookCategories);
                    return;
                }
                case "lorebook.createEntry": {
                    const e = args[0] || {};
                    const id = String(e.id || `lb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
                    const entry: LorebookEntry = { ...e, id };
                    this.lorebookEntries.push(entry);
                    this.onChange();
                    reply(true, entry);
                    return;
                }
                case "lorebook.updateEntry": {
                    const id = String(args[0] || "");
                    const patch = args[1] || {};
                    const idx = this.lorebookEntries.findIndex((e) => e.id === id);
                    if (idx !== -1) {
                        this.lorebookEntries[idx] = { ...this.lorebookEntries[idx], ...patch };
                        this.onChange();
                        reply(true, this.lorebookEntries[idx]);
                    } else {
                        reply(true, null);
                    }
                    return;
                }
                case "lorebook.removeEntry": {
                    const id = String(args[0] || "");
                    this.lorebookEntries = this.lorebookEntries.filter((e) => e.id !== id);
                    this.onChange();
                    reply(true, true);
                    return;
                }
                case "document.sectionIds": {
                    reply(true, this.sections.map((s) => s.sectionId));
                    return;
                }
                case "document.scan": {
                    const opts = args[1] || {};
                    const from = opts?.from;
                    const to = opts?.to;
                    const list = this.sections
                        .filter((s) => (from === undefined || s.sectionId >= from) && (to === undefined || s.sectionId <= to))
                        .map((s) => ({ sectionId: s.sectionId, section: { text: s.text } }));
                    reply(true, list);
                    return;
                }
                case "document.append": {
                    const text = String(args[0] || "");
                    this.sections.push({ sectionId: this.nextSectionId++, text });
                    this.onChange();
                    reply(true, true);
                    return;
                }
                case "document.textFromSelection": {
                    const sel = args[0] || this.selection;
                    if (!sel || !this.sections.length) { reply(true, ""); return; }
                    const sec = this.sections.find((s) => s.sectionId === sel.from?.sectionId) || this.sections[0];
                    reply(true, sec.text.slice(sel.from?.position || 0, sel.to?.position ?? sec.text.length));
                    return;
                }
                case "document.history.mostRecentGenerationNodeId": {
                    reply(true, this.historyNodeId);
                    return;
                }
                case "editor.selection.get": {
                    reply(true, this.selection);
                    return;
                }
                case "editor.decorations.createMarker": {
                    const id = `m_${this.nextDecoId++}`;
                    this.decorations.set(id, { kind: "marker", scriptId: inst.scriptId, opts: args[0] });
                    this.renderStoryDecorations();
                    reply(true, { id });
                    return;
                }
                case "editor.decorations.removeMarker":
                case "editor.decorations.removeWidget": {
                    this.decorations.delete(String(args[0] || ""));
                    this.renderStoryDecorations();
                    reply(true, true);
                    return;
                }
                case "editor.decorations.createWidget": {
                    const id = `w_${this.nextDecoId++}`;
                    this.decorations.set(id, { kind: "widget", scriptId: inst.scriptId, opts: args[0] });
                    this.renderStoryDecorations();
                    reply(true, { id });
                    return;
                }
                case "editor.decorations.updateWidget": {
                    const d = this.decorations.get(String(args[0] || ""));
                    if (d) d.opts = { ...d.opts, ...(args[1] || {}) };
                    reply(true, true);
                    return;
                }
                case "editor.decorations.clearWidgets": {
                    for (const [id, d] of [...this.decorations.entries()]) {
                        if (d.kind === "widget" && d.scriptId === inst.scriptId) this.decorations.delete(id);
                    }
                    this.renderStoryDecorations();
                    reply(true, true);
                    return;
                }
                case "memory.get": {
                    reply(true, this.memoryText);
                    return;
                }
                case "an.get": {
                    reply(true, this.anText);
                    return;
                }
                case "generationParameters.get": {
                    reply(true, { model: this.modelName, max_length: 200, temperature: 1.0 });
                    return;
                }
                case "tokenizer.encode": {
                    const text = String(args[0] || "");
                    const count = Math.max(0, Math.ceil(text.length / 4));
                    const tokens = new Array(count).fill(0).map((_, i) => i + 1);
                    reply(true, tokens);
                    return;
                }
                case "generate": {
                    const msgs = args[0] || [];
                    this.addLog("gen", inst.scriptId, `generate(${Array.isArray(msgs) ? msgs.length : 0} msgs) -> mock reply`);
                    reply(true, { choices: [{ text: this.mockReply }] });
                    return;
                }
                case "hooks.register": {
                    const name = String(args[0] || "");
                    const cbId = String(args[1] || "");
                    const list = inst.hooks.get(name) || [];
                    list.push(cbId);
                    inst.hooks.set(name, list);
                    reply(true, true);
                    return;
                }
                case "messaging.onMessage": {
                    const cbId = String(args[0] || "");
                    inst.messageHandlers.push(cbId);
                    reply(true, true);
                    return;
                }
                case "messaging.broadcast": {
                    this.routeMessage(inst.scriptId, null, args[0]);
                    reply(true, true);
                    return;
                }
                case "messaging.send": {
                    this.routeMessage(inst.scriptId, String(args[0] || ""), args[1]);
                    reply(true, true);
                    return;
                }
                case "clipboard.writeText": {
                    const text = String(args[0] || "");
                    if (this.mobileProfile.mobile && !this.mobileProfile.clipboardAsyncAllowed && (Date.now() - this.lastUserGestureTs > 15)) {
                        const msg = "NotAllowedError: The request is not allowed by the user agent or the platform in the current context (iOS Safari transient activation expired)";
                        this.addLog("error", inst.scriptId, `[clipboard.writeText] ${msg}`);
                        reply(false, undefined, msg);
                        return;
                    }
                    try { await navigator.clipboard.writeText(text); } catch {}
                    reply(true, true);
                    return;
                }
                case "file.prompt": {
                    reply(true, null);
                    return;
                }
                case "file.save": {
                    const filename = String(args[0] || "download.txt");
                    const content = String(args[1] || "");
                    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(blob);
                    a.download = filename;
                    a.click();
                    URL.revokeObjectURL(a.href);
                    reply(true, true);
                    return;
                }
                case "tts.speak": {
                    reply(true, true);
                    return;
                }
                case "ui.register":
                case "ui.update": {
                    const exts = args[0];
                    const res = validateUiTree("register", exts, { strict: this.strictUiValidation, mobile: this.mobileProfile, mobileAuditOnly: true });
                    this.addLog("ui", inst.scriptId, `${method}: OK (${res.stats.nodes} nodes, ${res.stats.callbacks} cbs)`);
                    for (const mi of res.mobileIssues) this.addLog("error", inst.scriptId, `[Mobile Audit] ${mi}`);
                    this.ui.registerExtensions(inst.scriptId, exts);
                    reply(true, true);
                    return;
                }
                case "ui.window.open": {
                    const opts = args[0];
                    const scope = String(args[1] || "");
                    const res = validateUiTree("window", opts, { strict: this.strictUiValidation, mobile: this.mobileProfile, mobileAuditOnly: true });
                    this.addLog("ui", inst.scriptId, `window.open("${opts?.id || ""}"): ${res.stats.nodes} nodes, ${res.stats.callbacks} cbs, ${Math.round(res.stats.bytes / 1024)} KB`);
                    for (const mi of res.mobileIssues) this.addLog("error", inst.scriptId, `[Mobile Audit] ${mi}`);
                    const out = this.ui.openWindow(inst.scriptId, opts, scope);
                    reply(true, out);
                    return;
                }
                case "ui.window.update": {
                    const handleId = String(args[0] || "");
                    const nextOpts = args[1];
                    const scope = String(args[2] || "");
                    const res = validateUiTree("window", nextOpts, { strict: this.strictUiValidation, mobile: this.mobileProfile, mobileAuditOnly: true });
                    for (const mi of res.mobileIssues) this.addLog("error", inst.scriptId, `[Mobile Audit] ${mi}`);
                    this.ui.updateWindow(inst.scriptId, handleId, nextOpts, scope);
                    reply(true, true);
                    return;
                }
                case "ui.window.close": {
                    this.ui.closeWindow(String(args[0] || ""));
                    reply(true, true);
                    return;
                }
                case "ui.modal.open": {
                    const opts = args[0];
                    const scope = String(args[1] || "");
                    const res = validateUiTree("modal", opts, { strict: this.strictUiValidation, mobile: this.mobileProfile, mobileAuditOnly: true });
                    this.addLog("ui", inst.scriptId, `modal.open("${opts?.title || ""}"): ${res.stats.nodes} nodes, ${res.stats.callbacks} cbs`);
                    for (const mi of res.mobileIssues) this.addLog("error", inst.scriptId, `[Mobile Audit] ${mi}`);
                    const out = this.ui.openModal(inst.scriptId, opts, scope);
                    reply(true, out);
                    return;
                }
                case "ui.modal.update": {
                    const handleId = String(args[0] || "");
                    const nextOpts = args[1];
                    const scope = String(args[2] || "");
                    const res = validateUiTree("modal", nextOpts, { strict: this.strictUiValidation, mobile: this.mobileProfile, mobileAuditOnly: true });
                    for (const mi of res.mobileIssues) this.addLog("error", inst.scriptId, `[Mobile Audit] ${mi}`);
                    this.ui.updateModal(inst.scriptId, handleId, nextOpts, scope);
                    reply(true, true);
                    return;
                }
                case "ui.modal.close": {
                    this.ui.closeModal(String(args[0] || ""));
                    reply(true, true);
                    return;
                }
                case "ui.updateParts": {
                    const parts = args[0];
                    const res = validateUiTree("updateParts", parts, { strict: this.strictUiValidation, mobile: this.mobileProfile, mobileAuditOnly: true });
                    for (const mi of res.mobileIssues) this.addLog("error", inst.scriptId, `[Mobile Audit] ${mi}`);
                    this.ui.updateParts(inst.scriptId, parts);
                    reply(true, true);
                    return;
                }
                case "ui.toast": {
                    this.ui.toast(String(args[0] || ""), args[1] || {});
                    reply(true, true);
                    return;
                }
                default: {
                    this.addLog("error", inst.scriptId, `Unknown API method: ${method}`);
                    reply(false, undefined, `Unknown API method: ${method}`);
                    return;
                }
            }
        } catch (err: any) {
            const msg = err?.message || String(err);
            this.addLog("error", inst.scriptId, `[${method}] ${msg}`);
            reply(false, undefined, msg);
        }
    }
}
