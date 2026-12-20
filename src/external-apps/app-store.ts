// ── App Store ────────────────────────────────────────────────────────────────
//
// Lists the add-on apps from apps/apps.json and says, for this story, which are
// in it, which have a newer version, and which are not added yet.
//
// The list is copied in at build time: tools/join.js puts the contents of
// apps/apps.json where the marker below is. In the source it stays an empty
// list, so the screen just says there is nothing to show.
//
// A NovelAI script cannot add another script to a story. With the bridge 8.4.35+,
// the bridge does it: it sees a tap on a button with the part id "nai-app-install-<app id>"
// ("main" = NAIPhone itself, "all" = every update). Without it, "Get" and "Update" say
// how to import the file by hand.
//
// 9.1.11: an app can have a release of its own, after this build. The script
// cannot read the web, so the bridge (8.4.31+) types the list of newest versions
// into the hidden input "nai-app-versions" while the App Store is open. Without the
// bridge, the versions of this build count.

// needsNaiphone: the lowest NAIPhone version that the app works with.
type AppCatalogEntry = { id: string; name: string; emoji: string; version: string; file: string; about: string; kind?: string; adultOnly?: boolean; needsNaiphone?: string; url?: string };
const APP_CATALOG_DATA: { apps?: AppCatalogEntry[] } = /*@apps.json*/{};
// 9.1.12: lorebook text without the tag lines of the add-on apps ("## mapr:likes=park"). Only the apps read
// them, and a tag such as "never_lewd" can look like a rule for the character. Only known app names count,
// so a heading of the player ("## Personality: shy") stays.
function stripAppTagLines(text: string): string {
    const ids = new Set<string>([...(APP_CATALOG_DATA.apps || []).map(a => String(a.id || "")), ..._externalApps.keys()].map(x => x.toLowerCase()).filter(Boolean));
    return String(text || "").replace(/^[ \t]*##[ \t]*([\w-]+)[ \t]*:[^\n]*(?:\n|$)/gm, (m: string, id: string) => ids.has(id.toLowerCase()) ? "" : m);
}
const APP_STORE_DOWNLOAD_URL = "https://github.com/MPotts93/NAIPhone/releases/latest";

const APP_VERSIONS_PART_ID = "nai-app-versions";
type AppOnlineEntry = { version: string; needs: string; url: string };
let _appOnlineRaw = "";
let _appOnline: Map<string, AppOnlineEntry> = new Map();
const APP_INSTALL_PART_PREFIX = "nai-app-install-";
let _bridgeCanInstall = false;       // this bridge can install apps on this page
let _mainOnlineVersion = "";         // the newest NAIPhone version, from the bridge
let _appStoreRefresh: (() => void) | null = null;   // draws the open App Store again

// Reads the text from the bridge: {"base":"https://.../latest/","apps":{"mapr":{"v":"1.0.57","f":"<file>","n":"9.1.12"}}}.
// The bridge 8.4.35+ adds "main":"9.1.12" and "install":1. Returns true when the list changed.
function readAppOnlineList(raw: string): boolean {
    if (!raw || raw === _appOnlineRaw) return false;
    let d: any = null;
    try { d = JSON.parse(raw); } catch { return false; }
    const base = String(d?.base || "");
    if (!/^https?:\/\/[^\s"'<>]+\/$/i.test(base) || !d.apps || typeof d.apps !== "object") return false;
    const isVersion = (v: unknown) => /^\d+(\.\d+)*$/.test(String(v || ""));
    const next: Map<string, AppOnlineEntry> = new Map();
    for (const id of Object.keys(d.apps)) {
        const e = d.apps[id];
        if (!e || !isVersion(e.v) || !/^[\w.-]+$/.test(String(e.f || ""))) continue;
        next.set(id, { version: String(e.v), needs: isVersion(e.n) ? String(e.n) : "", url: base + e.f });
    }
    _appOnlineRaw = raw;
    _appOnline = next;
    _bridgeCanInstall = d.install === 1;
    _mainOnlineVersion = isVersion(d.main) ? String(d.main) : "";
    return true;
}

// {"fail":"mapr"}: the bridge could not install this app. "" for any other text.
function readAppInstallFail(raw: string): string {
    try { return String(JSON.parse(raw)?.fail || ""); } catch { return ""; }
}

// True when the bridge can do the install or the update of this app. It finds the old
// script by its name, so several Helper copies stay a job by hand.
function canInstallApp(a: AppCatalogEntry): boolean {
    return _bridgeCanInstall && !!a.url && !appNeedsLine(a) && !(a.kind === "helper" && _phoneHelpers.size > 1);
}

function appInstallButton(target: string, text: string, style: any = {}): UIPart {
    return api.v1.ui.part.button({
        id: APP_INSTALL_PART_PREFIX + target,
        text,
        style: { fontSize: "0.8em", padding: "4px 12px", borderRadius: "14px", fontWeight: "bold", ...style },
        callback: () => { }   // the bridge acts on the tap
    });
}

// The list of this build, with the newer versions from the bridge.
function appCatalog(): AppCatalogEntry[] {
    const list = Array.isArray(APP_CATALOG_DATA.apps) ? APP_CATALOG_DATA.apps : [];
    return list.filter(a => a && typeof a.id === "string" && typeof a.name === "string").map(a => {
        const on = _appOnline.get(a.id);
        if (!on || compareAppVersions(on.version, a.version) < 0) return a;
        return { ...a, version: on.version, needsNaiphone: on.needs, url: on.url };
    });
}

// "" when this NAIPhone is new enough for the app.
function appNeedsLine(a: AppCatalogEntry): string {
    return a.needsNaiphone && compareAppVersions(SCRIPT_VERSION, a.needsNaiphone) < 0
        ? `Needs NAIPhone ${a.needsNaiphone} or newer. You have ${SCRIPT_VERSION}.` : "";
}

// -1 when a is older than b, 0 when the same, 1 when newer. Missing parts count as 0.
function compareAppVersions(a: string, b: string): number {
    const pa = String(a || "").split(".").map(n => parseInt(n, 10) || 0);
    const pb = String(b || "").split(".").map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d) return d < 0 ? -1 : 1;
    }
    return 0;
}

type AppStoreStatus = { state: "missing" | "installed" | "update"; installed: string; line: string };

function appStoreStatus(a: AppCatalogEntry): AppStoreStatus {
    if (a.kind === "helper") {
        const helpers = Array.from(_phoneHelpers.values());
        if (!helpers.length) return { state: "missing", installed: "", line: "Not in this story" };
        const oldest = helpers.map(h => h.version).sort(compareAppVersions)[0] || "";
        const count = helpers.length === 1 ? "1 copy" : `${helpers.length} copies`;
        if (oldest && compareAppVersions(oldest, a.version) < 0)
            return { state: "update", installed: oldest, line: `${count} · update: v${oldest} → v${a.version}` };
        return { state: "installed", installed: oldest, line: `${count} in this story` + (oldest ? ` · v${oldest}` : "") };
    }
    const m = _externalApps.get(a.id);
    if (!m) return { state: "missing", installed: "", line: "Not in this story" };
    const v = String(m.version || "");
    if (v && compareAppVersions(v, a.version) < 0)
        return { state: "update", installed: v, line: `Update: v${v} → v${a.version}` };
    return { state: "installed", installed: v, line: "In this story" + (v ? ` · v${v}` : "") };
}

function appStoreFileName(a: AppCatalogEntry): string {
    return String(a.file || "").split("/").pop() || `${a.name}.naiscript`;
}

async function openAppStoreGetModal(a: AppCatalogEntry, st: AppStoreStatus): Promise<void> {
    const file = appStoreFileName(a);
    const needs = appNeedsLine(a);
    const link = a.url || APP_STORE_DOWNLOAD_URL;
    // NovelAI adds a new script switched off.
    const turnOn = "Switch the new script on: tap the dot next to its name.";
    const done = a.kind === "helper" && st.state !== "update"
        ? `${turnOn} Then open the phone again. The helper has no icon. It shows up here and in Settings › Debug info.`
        : st.state === "update" ? "Open the phone again. The App Store shows the new version."
        : `${turnOn} Then open the phone again. ${a.name}'s icon is on the home screen.`;
    // a.url comes from the bridge, so the bridge is there and has the import button.
    const steps = [
        ...(needs ? [`⚠️ ${needs} Update NAIPhone too.`] : []),
        ...(a.url ? [
            "1. In NovelAI, open the User Scripts window and tap ⬇ Latest release.",
            `2. Tick ${a.name} and tap Import.`,
            `3. ${done}`,
            `To do it by hand, download ${file} from this link:`
        ] : [
            `1. Download ${file} from the latest NAIPhone release.`,
            st.state === "update"
                ? `2. In NovelAI, open this story's script settings and replace the old ${a.name} script with the new file. Don't keep both.`
                : "2. In NovelAI, open this story's script settings and import the file, the same way you added NAIPhone.",
            `3. ${done}`
        ])
    ];
    await navModalOpen({
        title: `${a.emoji} ${st.state === "update" ? "Update" : "Get"} ${a.name}`,
        size: "small",
        content: [
            api.v1.ui.part.text({ text: steps.join("\n"), style: { whiteSpace: "pre-line", fontSize: "0.85em", lineHeight: "1.5", margin: "0 0 8px" } }),
            api.v1.ui.part.text({ text: link, style: { fontSize: "0.75em", opacity: "0.7", wordBreak: "break-all", margin: "0 0 6px" } }),
            api.v1.ui.part.button({
                text: "Copy download link", iconId: "clipboard", style: { width: "100%", fontWeight: "bold" },
                callback: async () => { await copyToClipboard(link, "Link copied. Open it in your browser.", "Copy failed. The link is above."); }
            })
        ]
    }, () => openAppStoreGetModal(a, st));
}

async function appStoreRows(): Promise<UIPart[]> {
    // Adult-only apps follow the home screen's "Hide adult-only apps" switch.
    const hideAdult = shouldHideAdultApps(await getPrefs(), (await getConfigValue("enable_adult_content")) === true);
    const list = appCatalog().filter(a => !(hideAdult && (a.adultOnly === true || _externalApps.get(a.id)?.adultOnly === true)));
    const rows: UIPart[] = [];
    const statuses = list.map(a => ({ a, st: appStoreStatus(a) }));
    const mainUpdate = _bridgeCanInstall && !!_mainOnlineVersion && compareAppVersions(SCRIPT_VERSION, _mainOnlineVersion) < 0;
    const updates = statuses.filter(x => x.st.state === "update").length + (mainUpdate ? 1 : 0);
    rows.push(api.v1.ui.part.text({
        text: !list.length
            ? "No app list in this build."
            : updates
                ? `${updates} update${updates === 1 ? "" : "s"} available.`
                : "Add-ons for your phone. Each one is its own script in this story.",
        style: { fontSize: "0.8em", opacity: "0.75", textAlign: "center", margin: "0 0 6px" }
    }));
    if (_bridgeCanInstall)
        rows.push(api.v1.ui.part.text({ text: "The phone closes during an install or an update. Open it again after it.", style: { fontSize: "0.72em", opacity: "0.6", textAlign: "center", margin: "0 0 6px" } }));
    if (_bridgeCanInstall && updates > 1)
        rows.push(appInstallButton("all", "Update all", { width: "100%", margin: "0 0 6px" }));
    if (mainUpdate)
        rows.push(api.v1.ui.part.row({
            style: { gap: "8px", alignItems: "center", padding: "8px 6px", borderBottom: "1px solid rgba(255,255,255,0.08)" },
            content: [
                api.v1.ui.part.text({ text: "📱", style: { fontSize: "1.6em", width: "36px", textAlign: "center" } }),
                api.v1.ui.part.column({
                    style: { flex: "1", gap: "1px" },
                    content: [
                        api.v1.ui.part.text({ text: `NAIPhone  v${_mainOnlineVersion}`, style: { fontWeight: "bold", fontSize: "0.9em" } }),
                        api.v1.ui.part.text({ text: "The phone itself.", style: { fontSize: "0.76em", opacity: "0.8", lineHeight: "1.35" } }),
                        api.v1.ui.part.text({ text: `Update: v${SCRIPT_VERSION} → v${_mainOnlineVersion}`, style: { fontSize: "0.72em", color: "#f5b342", margin: "2px 0 0" } })
                    ]
                }),
                appInstallButton("main", "Update")
            ]
        }));
    const order = { update: 0, installed: 1, missing: 2 } as const;
    statuses.sort((x, y) => order[x.st.state] - order[y.st.state]);
    for (const { a, st } of statuses) {
        const color = st.state === "update" ? "#f5b342" : st.state === "installed" ? "#4ade80" : "rgba(255,255,255,0.55)";
        const right: UIPart = st.state === "installed"
            ? api.v1.ui.part.text({ text: "✓", style: { color, fontSize: "1.1em", padding: "0 6px" } })
            : canInstallApp(a) ? appInstallButton(a.id, st.state === "update" ? "Update" : "Install")
            : api.v1.ui.part.button({
                text: st.state === "update" ? "Update" : "Get",
                style: { fontSize: "0.8em", padding: "4px 12px", borderRadius: "14px", fontWeight: "bold" },
                callback: async () => { await openAppStoreGetModal(a, st); }
            });
        rows.push(api.v1.ui.part.row({
            style: { gap: "8px", alignItems: "center", padding: "8px 6px", borderBottom: "1px solid rgba(255,255,255,0.08)" },
            content: [
                api.v1.ui.part.text({ text: a.emoji || "🧩", style: { fontSize: "1.6em", width: "36px", textAlign: "center" } }),
                api.v1.ui.part.column({
                    style: { flex: "1", gap: "1px" },
                    content: [
                        api.v1.ui.part.text({ text: `${a.name}  v${a.version}`, style: { fontWeight: "bold", fontSize: "0.9em" } }),
                        api.v1.ui.part.text({ text: a.about, style: { fontSize: "0.76em", opacity: "0.8", lineHeight: "1.35" } }),
                        api.v1.ui.part.text({ text: st.line, style: { fontSize: "0.72em", color, margin: "2px 0 0" } }),
                        ...(st.state !== "installed" && appNeedsLine(a) ? [api.v1.ui.part.text({ text: appNeedsLine(a), style: { fontSize: "0.72em", color: "#f5b342" } })] : [])
                    ]
                }),
                right
            ]
        }));
    }
    // Apps in this story that the list doesn't know, so players can still see them.
    const known = new Set(list.map(a => a.id));
    const others = Array.from(_externalApps.values()).filter(m => !known.has(m.appId) && !(hideAdult && m.adultOnly === true));
    if (others.length) {
        rows.push(api.v1.ui.part.text({ text: "Also in this story", style: { fontSize: "0.78em", fontWeight: "bold", margin: "10px 0 2px" } }));
        for (const m of others)
            rows.push(api.v1.ui.part.text({ text: `${m.emoji || "🧩"} ${m.label}` + (m.version ? `  v${m.version}` : ""), style: { fontSize: "0.8em", opacity: "0.8", padding: "2px 6px" } }));
    }
    return rows;
}

async function openAppStore(): Promise<void> {
    let handle: any = null;
    const door = (): UIPart => api.v1.ui.part.textInput({
        id: APP_VERSIONS_PART_ID,
        initialValue: "",
        placeholder: "",
        style: { width: "0", height: "0", padding: "0", margin: "0", border: "none", background: "transparent", fontSize: "0px", opacity: "0", position: "absolute", pointerEvents: "none", overflow: "hidden" },
        onChange: (v: string) => {
            const raw = String(v || "").trim();
            const failed = readAppInstallFail(raw);
            if (failed) {
                const a = appCatalog().find(x => x.id === failed);
                if (a) void openAppStoreGetModal(a, appStoreStatus(a));
                return;
            }
            if (readAppOnlineList(raw)) refresh();
        }
    });
    const refresh = () => {
        void (async () => {
            try { await handle?.update({ content: [...await appStoreRows(), door()] }); } catch { }
        })();
    };
    handle = await navModalOpen({ title: "🛍️ App Store", size: "small", content: [...await appStoreRows(), door()] }, () => openAppStore());
    // An app can register while the App Store is open, for example just after a start.
    _appStoreRefresh = refresh;
    handle?.closed?.then?.(() => { if (_appStoreRefresh === refresh) _appStoreRefresh = null; })?.catch?.(() => { });
}
