import { SandboxHost } from "./host-api";
import { UiRenderer } from "./ui-renderer";
import { getMobileProfile, MobileProfileId } from "./mobile-env";

type ScriptCatalog = {
    mainScripts: Array<{ label: string; path: string; size: number }>;
    externalApps: Array<{ id: string; name: string; version: string; file: string; exists: boolean }>;
};

let catalog: ScriptCatalog = { mainScripts: [], externalApps: [] };
let lorebookFiles: string[] = [];
let activeTab: "scripts" | "story" | "console" | "storage" = "scripts";
let logFilter: "all" | "log" | "error" | "ui" | "bus" | "gen" = "all";
let bridgeLoaded = false;
let keyboardOpen = false;
const origMatchMedia = window.matchMedia ? window.matchMedia.bind(window) : null;
const origMaxTouchPointsDesc = Object.getOwnPropertyDescriptor(Navigator.prototype, "maxTouchPoints");
const origToBlob = HTMLCanvasElement.prototype.toBlob;

function applyBrowserShims(profileId: MobileProfileId | string) {
    const p = getMobileProfile(profileId);
    document.body.classList.toggle("mobile-mode", p.mobile);
    document.documentElement.style.setProperty("--mobile-vw", `${p.viewportWidth}px`);
    document.documentElement.style.setProperty("--mobile-vh", `${p.viewportHeight}px`);
    document.documentElement.style.setProperty("--mobile-kb-h", `${p.keyboardHeightPx}px`);
    if (!p.mobile) {
        keyboardOpen = false;
        document.body.classList.remove("mobile-keyboard-android", "inspector-open");
        el("mobile-keyboard-overlay").hidden = true;
    }
    try {
        if (p.mobile) {
            Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, get: () => p.maxTouchPoints });
        } else if (origMaxTouchPointsDesc) {
            Object.defineProperty(navigator, "maxTouchPoints", origMaxTouchPointsDesc);
        }
    } catch {}
    if (origMatchMedia) {
        window.matchMedia = (q: string) => {
            if (p.mobile && /hover:\s*hover|pointer:\s*fine/i.test(q)) {
                return { matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false } as MediaQueryList;
            }
            return origMatchMedia(q);
        };
    }
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback, type?: string, quality?: any) {
        if (!p.webpEncode && type === "image/webp") {
            return origToBlob.call(this, cb, "image/png", quality);
        }
        return origToBlob.call(this, cb, type, quality);
    };
    host.setMobileProfile(p.id);
}

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const ui = new UiRenderer({
    toolbarEl: el("nai-script-toolbar"),
    windowsLayer: el("nai-windows-layer"),
    modalsLayer: el("nai-modals-layer"),
    toastLayer: el("nai-toast-layer"),
    invokeCb: (sid, cbId, args) => host.invokeCallback(sid, cbId, args),
    releaseScope: (sid, scope) => host.releaseScope(sid, scope),
    handleClosed: (sid, hid) => host.notifyHandleClosed(sid, hid)
});

let renderQueued = false;
function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
        renderQueued = false;
        renderInspector();
        renderStoryArea();
    });
}

const host = new SandboxHost(ui, scheduleRender);
host.attachStoryElement(el("story-decorations"));

function fmtBytes(b?: number): string {
    if (!b && b !== 0) return "-";
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / 1048576).toFixed(2)} MB`;
}

async function fetchJson(url: string, opts?: RequestInit) {
    const res = await fetch(url, opts);
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json();
}

async function loadScriptFromServer(relPath: string) {
    try {
        host.addLog("log", "host", `Transpiling ${relPath}...`);
        const data = await fetchJson(`/api/script?path=${encodeURIComponent(relPath)}`);
        await host.loadScript({
            header: data.header,
            code: data.code,
            sourcePath: relPath,
            rawSize: data.rawSize,
            transpileMs: data.transpileMs,
            warnings: data.warnings
        });
    } catch (e: any) {
        host.addLog("error", "host", `Failed to load ${relPath}: ${e.message || e}`);
    }
}

async function loadLorebookFromServer(file: string) {
    try {
        const data = await fetchJson(`/api/lorebook?file=${encodeURIComponent(file)}`);
        host.lorebookEntries = Array.isArray(data.entries) ? data.entries : [];
        host.lorebookCategories = Array.isArray(data.categories) ? data.categories : [];
        host.addLog("log", "host", `Loaded lorebook "${file}" (${host.lorebookEntries.length} entries, ${host.lorebookCategories.length} categories).`);
        scheduleRender();
    } catch (e: any) {
        host.addLog("error", "host", `Failed to load lorebook ${file}: ${e.message || e}`);
    }
}

function loadBridgeUserscript() {
    if (bridgeLoaded) return;
    bridgeLoaded = true;
    const s = document.createElement("script");
    s.src = "/api/bridge";
    s.onload = () => host.addLog("log", "host", "Loaded bridge/NAIPhone-bridge.user.js");
    s.onerror = () => {
        bridgeLoaded = false;
        host.addLog("error", "host", "Failed to load bridge/NAIPhone-bridge.user.js");
    };
    document.head.appendChild(s);
}

function renderStoryArea() {
    const ta = el<HTMLTextAreaElement>("story-editor");
    const joined = host.sections.map((s) => s.text).join("\n");
    if (document.activeElement !== ta && ta.value !== joined) {
        ta.value = joined;
    }
    el("story-node-badge").textContent = `Node #${host.historyNodeId} · ${host.lorebookEntries.length} lore`;
}

function renderInspector() {
    document.querySelectorAll(".tab-btn").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-tab") === activeTab);
    });
    const body = el("inspector-body");
    body.innerHTML = "";

    if (activeTab === "scripts") {
        // Controls
        const opts = document.createElement("div");
        opts.className = "panel-section";
        opts.innerHTML = `<div class="section-title">Sandbox Options</div>`;

        const strictLbl = document.createElement("label");
        strictLbl.className = "toggle-row";
        strictLbl.innerHTML = `<input type="checkbox" ${host.strictUiValidation ? "checked" : ""}/> Strict UI schema validation`;
        strictLbl.querySelector("input")!.addEventListener("change", (e) => {
            host.strictUiValidation = (e.target as HTMLInputElement).checked;
        });
        opts.appendChild(strictLbl);

        const memLbl = document.createElement("label");
        memLbl.className = "toggle-row";
        memLbl.innerHTML = `<input type="checkbox" ${host.enforceMemoryLimit ? "checked" : ""}/> Enforce header memoryLimit`;
        memLbl.querySelector("input")!.addEventListener("change", (e) => {
            host.enforceMemoryLimit = (e.target as HTMLInputElement).checked;
        });
        opts.appendChild(memLbl);

        const permLbl = document.createElement("label");
        permLbl.className = "toggle-row";
        permLbl.innerHTML = `<input type="checkbox" ${host.autoGrantPermissions ? "checked" : ""}/> Auto-grant permissions`;
        permLbl.querySelector("input")!.addEventListener("change", (e) => {
            host.autoGrantPermissions = (e.target as HTMLInputElement).checked;
        });
        opts.appendChild(permLbl);

        const testImgLbl = document.createElement("label");
        testImgLbl.className = "toggle-row";
        testImgLbl.innerHTML = `<input type="checkbox" ${ui.getUseTestImages() ? "checked" : ""}/> Auto-fill image cards with test images`;
        testImgLbl.querySelector("input")!.addEventListener("change", (e) => {
            ui.setUseTestImages((e.target as HTMLInputElement).checked);
        });
        opts.appendChild(testImgLbl);

        const row = document.createElement("div");
        row.className = "btn-row";
        const bridgeBtn = document.createElement("button");
        bridgeBtn.className = "btn";
        bridgeBtn.textContent = bridgeLoaded ? "Bridge Loaded" : "Load Bridge";
        bridgeBtn.disabled = bridgeLoaded;
        bridgeBtn.addEventListener("click", loadBridgeUserscript);
        row.appendChild(bridgeBtn);

        const statsBtn = document.createElement("button");
        statsBtn.className = "btn";
        statsBtn.textContent = "Refresh Heap";
        statsBtn.addEventListener("click", () => host.refreshStats());
        row.appendChild(statsBtn);

        const auditBtn = document.createElement("button");
        auditBtn.className = "btn";
        auditBtn.textContent = "Mobile Audit";
        auditBtn.addEventListener("click", () => {
            const issues = ui.auditMobileDom();
            if (!issues.length) host.addLog("log", "host", "Mobile DOM audit: 0 issues found.");
            else issues.forEach((m) => host.addLog("error", "host", `[Mobile DOM] ${m}`));
            activeTab = "console";
            renderInspector();
        });
        row.appendChild(auditBtn);
        opts.appendChild(row);
        body.appendChild(opts);

        // Main scripts
        const mainSec = document.createElement("div");
        mainSec.className = "panel-section";
        mainSec.innerHTML = `<div class="section-title">Main Script (dist/)</div>`;
        for (const s of catalog.mainScripts) {
            const card = document.createElement("div");
            card.className = "item-row";
            card.innerHTML = `<div class="item-meta"><div class="item-name">${s.label}</div><div class="item-sub">${fmtBytes(s.size)}</div></div>`;
            const btn = document.createElement("button");
            btn.className = "btn btn-primary";
            btn.textContent = "Load";
            btn.addEventListener("click", () => void loadScriptFromServer(s.path));
            card.appendChild(btn);
            mainSec.appendChild(card);
        }
        body.appendChild(mainSec);

        // Upload custom .naiscript
        const upSec = document.createElement("div");
        upSec.className = "panel-section";
        upSec.innerHTML = `<div class="section-title">Custom .naiscript</div>`;
        const fileInp = document.createElement("input");
        fileInp.type = "file";
        fileInp.accept = ".naiscript,.ts,.js";
        fileInp.className = "file-input";
        fileInp.addEventListener("change", async () => {
            const f = fileInp.files?.[0];
            if (!f) return;
            const text = await f.text();
            const data = await fetchJson("/api/transpile", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ filename: f.name, source: text })
            });
            await host.loadScript({
                header: data.header,
                code: data.code,
                sourcePath: f.name,
                rawSize: data.rawSize,
                transpileMs: data.transpileMs,
                warnings: data.warnings
            });
        });
        upSec.appendChild(fileInp);
        body.appendChild(upSec);

        // Running scripts
        const runSec = document.createElement("div");
        runSec.className = "panel-section";
        runSec.innerHTML = `<div class="section-title">Running Workers (${host.scripts.size})</div>`;
        if (host.scripts.size === 0) {
            runSec.innerHTML += `<div class="empty-note">No scripts loaded yet.</div>`;
        }
        for (const inst of host.scripts.values()) {
            const mem = inst.memoryUsage?.memory_used_size
                ? fmtBytes(inst.memoryUsage.memory_used_size)
                : "-";
            const card = document.createElement("div");
            card.className = "item-row";
            card.innerHTML = `<div class="item-meta">
                <div class="item-name"><span class="dot dot-${inst.status}"></span>${inst.label}</div>
                <div class="item-sub">${inst.scriptId} · v${inst.header.version || "?"} · heap ${mem} · boot ${inst.bootMs ?? "-"} ms</div>
            </div>`;
            const stopBtn = document.createElement("button");
            stopBtn.className = "btn btn-danger";
            stopBtn.textContent = "Stop";
            stopBtn.addEventListener("click", () => host.unloadScript(inst.scriptId));
            card.appendChild(stopBtn);
            runSec.appendChild(card);
        }
        body.appendChild(runSec);

        // External apps
        const extSec = document.createElement("div");
        extSec.className = "panel-section";
        extSec.innerHTML = `<div class="section-title">External Apps (${catalog.externalApps.length})</div>`;
        for (const app of catalog.externalApps) {
            const card = document.createElement("div");
            card.className = "item-row";
            card.innerHTML = `<div class="item-meta"><div class="item-name">${app.name}</div><div class="item-sub">v${app.version}</div></div>`;
            const btn = document.createElement("button");
            btn.className = "btn";
            btn.disabled = !app.exists;
            btn.textContent = "Load";
            btn.addEventListener("click", () => void loadScriptFromServer(app.file));
            card.appendChild(btn);
            extSec.appendChild(card);
        }
        body.appendChild(extSec);
    } else if (activeTab === "story") {
        const sec = document.createElement("div");
        sec.className = "panel-section";
        sec.innerHTML = `<div class="section-title">Mock LLM Response</div>`;
        const mockTa = document.createElement("textarea");
        mockTa.className = "panel-textarea";
        mockTa.value = host.mockReply;
        mockTa.addEventListener("input", () => { host.mockReply = mockTa.value; });
        sec.appendChild(mockTa);

        const memTitle = document.createElement("div");
        memTitle.className = "section-title";
        memTitle.textContent = "Memory";
        sec.appendChild(memTitle);
        const memTa = document.createElement("textarea");
        memTa.className = "panel-textarea";
        memTa.value = host.memoryText;
        memTa.addEventListener("input", () => { host.memoryText = memTa.value; });
        sec.appendChild(memTa);

        const anTitle = document.createElement("div");
        anTitle.className = "section-title";
        anTitle.textContent = "Author's Note";
        sec.appendChild(anTitle);
        const anTa = document.createElement("textarea");
        anTa.className = "panel-textarea";
        anTa.value = host.anText;
        anTa.addEventListener("input", () => { host.anText = anTa.value; });
        sec.appendChild(anTa);
        body.appendChild(sec);

        const lbSec = document.createElement("div");
        lbSec.className = "panel-section";
        lbSec.innerHTML = `<div class="section-title">Lorebook (${host.lorebookEntries.length} entries)</div>`;
        for (const f of lorebookFiles) {
            const btn = document.createElement("button");
            btn.className = "btn btn-primary";
            btn.style.marginBottom = "6px";
            btn.textContent = `Load ${f}`;
            btn.addEventListener("click", () => void loadLorebookFromServer(f));
            lbSec.appendChild(btn);
        }
        const upLb = document.createElement("input");
        upLb.type = "file";
        upLb.accept = ".lorebook,.json";
        upLb.className = "file-input";
        upLb.addEventListener("change", async () => {
            const f = upLb.files?.[0];
            if (!f) return;
            const parsed = JSON.parse(await f.text());
            host.lorebookEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
            host.lorebookCategories = Array.isArray(parsed.categories) ? parsed.categories : [];
            host.addLog("log", "host", `Uploaded lorebook "${f.name}" (${host.lorebookEntries.length} entries).`);
            scheduleRender();
        });
        lbSec.appendChild(upLb);

        const list = document.createElement("div");
        list.className = "lore-list";
        for (const entry of host.lorebookEntries.slice(0, 80)) {
            const row = document.createElement("div");
            row.className = "lore-item";
            row.textContent = `${entry.forceActivation ? "★ " : ""}${entry.displayName || entry.id}`;
            list.appendChild(row);
        }
        lbSec.appendChild(list);
        body.appendChild(lbSec);
    } else if (activeTab === "console") {
        const bar = document.createElement("div");
        bar.className = "filter-bar";
        for (const k of ["all", "log", "error", "ui", "bus", "gen"] as const) {
            const b = document.createElement("button");
            b.className = `chip ${logFilter === k ? "active" : ""}`;
            b.textContent = k;
            b.addEventListener("click", () => { logFilter = k; renderInspector(); });
            bar.appendChild(b);
        }
        const clr = document.createElement("button");
        clr.className = "chip";
        clr.textContent = "clear";
        clr.addEventListener("click", () => { host.logs = []; renderInspector(); });
        bar.appendChild(clr);
        body.appendChild(bar);

        const list = document.createElement("div");
        list.className = "log-list";
        const items = host.logs.filter((l) => logFilter === "all" || l.kind === logFilter).slice(-200).reverse();
        for (const l of items) {
            const row = document.createElement("div");
            row.className = `log-row log-${l.kind}`;
            const time = new Date(l.ts).toLocaleTimeString();
            row.textContent = `[${time}] [${l.kind}:${l.scriptId}] ${l.text}`;
            list.appendChild(row);
        }
        body.appendChild(list);
    } else if (activeTab === "storage") {
        const sec = document.createElement("div");
        sec.className = "panel-section";
        sec.innerHTML = `<div class="section-title">Storage & Config</div>`;
        const clrBtn = document.createElement("button");
        clrBtn.className = "btn btn-danger";
        clrBtn.textContent = "Clear All Sandbox Storage";
        clrBtn.addEventListener("click", () => host.clearStorage());
        sec.appendChild(clrBtn);
        body.appendChild(sec);

        for (const inst of host.scripts.values()) {
            const s = document.createElement("div");
            s.className = "panel-section";
            s.innerHTML = `<div class="section-title">${inst.label}</div>`;
            const keys = host.dumpStorageSummary(inst.scriptId);
            s.innerHTML += `<div class="item-sub">${keys.length} stored keys</div>`;
            for (const row of keys.slice(0, 30)) {
                const div = document.createElement("div");
                div.className = "lore-item";
                div.textContent = `${row.bucket}: ${row.key} (${fmtBytes(row.size)})`;
                s.appendChild(div);
            }
            if (inst.header.config?.length) {
                const ct = document.createElement("div");
                ct.className = "section-title";
                ct.style.marginTop = "8px";
                ct.textContent = "Header Config";
                s.appendChild(ct);
                for (const item of inst.header.config) {
                    const row = document.createElement("div");
                    row.className = "config-row";
                    const lbl = document.createElement("span");
                    lbl.textContent = item.name;
                    row.appendChild(lbl);
                    if (item.type === "boolean") {
                        const cb = document.createElement("input");
                        cb.type = "checkbox";
                        cb.checked = !!inst.configValues[item.name];
                        cb.addEventListener("change", () => { inst.configValues[item.name] = cb.checked; });
                        row.appendChild(cb);
                    } else if (item.type === "int" || item.type === "number") {
                        const inp = document.createElement("input");
                        inp.type = "number";
                        inp.value = String(inst.configValues[item.name] ?? 0);
                        inp.addEventListener("input", () => { inst.configValues[item.name] = Number(inp.value); });
                        row.appendChild(inp);
                    } else {
                        const inp = document.createElement("input");
                        inp.type = "text";
                        inp.value = String(inst.configValues[item.name] ?? "");
                        inp.addEventListener("input", () => { inst.configValues[item.name] = inp.value; });
                        row.appendChild(inp);
                    }
                    s.appendChild(row);
                }
            }
            body.appendChild(s);
        }
    }
}

async function init() {
    document.querySelectorAll(".tab-btn").forEach((b) => {
        b.addEventListener("click", () => {
            activeTab = b.getAttribute("data-tab") as any;
            renderInspector();
        });
    });

    const storyTa = el<HTMLTextAreaElement>("story-editor");
    storyTa.addEventListener("input", () => {
        const lines = storyTa.value.split("\n");
        host.sections = lines.map((text, idx) => ({ sectionId: idx + 1, text }));
        host.nextSectionId = host.sections.length + 1;
    });
    storyTa.addEventListener("select", () => host.setSelectionFromTextarea(storyTa));
    storyTa.addEventListener("mouseup", () => host.setSelectionFromTextarea(storyTa));

    el("btn-undo").addEventListener("click", () => host.undo());
    el("btn-redo").addEventListener("click", () => host.redo());
    el("btn-send").addEventListener("click", () => host.simulateGeneration());
    el("btn-theme").addEventListener("click", () => {
        document.body.classList.toggle("theme-light");
    });

    document.addEventListener("pointerdown", () => { host.lastUserGestureTs = Date.now(); }, true);
    const mobileSel = el<HTMLSelectElement>("mobile-profile");
    const kbBtn = el<HTMLButtonElement>("btn-keyboard");
    const bgBtn = el<HTMLButtonElement>("btn-bg-tab");
    const inspBtn = el<HTMLButtonElement>("btn-inspector");
    mobileSel.addEventListener("change", () => applyBrowserShims(mobileSel.value));
    kbBtn.addEventListener("click", () => {
        keyboardOpen = !keyboardOpen;
        kbBtn.classList.toggle("btn-primary", keyboardOpen);
        const kbOverlay = el("mobile-keyboard-overlay");
        kbOverlay.hidden = !keyboardOpen;
        kbOverlay.textContent = `${host.mobileProfile.label} Virtual Keyboard (${host.mobileProfile.keyboardHeightPx}px)`;
        document.body.classList.toggle("mobile-keyboard-android", keyboardOpen && host.mobileProfile.keyboardMode === "android-resizes-content");
        ui.applyKeyboardViewport(keyboardOpen);
    });
    bgBtn.addEventListener("click", () => {
        const next = !host.backgroundTab;
        bgBtn.classList.toggle("btn-primary", next);
        host.setBackgroundTab(next);
    });
    inspBtn.addEventListener("click", () => {
        document.body.classList.toggle("inspector-open");
    });

    const urlMobile = new URLSearchParams(window.location.search).get("mobile");
    if (urlMobile) {
        mobileSel.value = getMobileProfile(urlMobile).id;
        applyBrowserShims(mobileSel.value);
    }

    try {
        catalog = await fetchJson("/api/scripts");
        lorebookFiles = await fetchJson("/api/lorebooks");
    } catch (e: any) {
        host.addLog("error", "host", `Catalog fetch failed: ${e.message || e}`);
    }
    try {
        const ti = await fetchJson("/api/test-images");
        if (ti?.preferred) {
            ui.setTestImages({
                widescreen: ti.preferred.widescreen?.url,
                square: ti.preferred.square?.url,
                portrait: ti.preferred.portrait?.url
            });
        }
    } catch {}

    renderStoryArea();
    renderInspector();

    // Auto-load Sampleton.lorebook if available.
    if (lorebookFiles.includes("Sampleton.lorebook")) {
        await loadLorebookFromServer("Sampleton.lorebook");
    }
}

void init();
