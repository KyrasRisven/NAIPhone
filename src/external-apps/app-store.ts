// ── App Store ────────────────────────────────────────────────────────────────
//
// Lists the add-on apps from apps/apps.json and says, for this story, which are
// in it, which have a newer version, and which are not added yet.
//
// The list is copied in at build time: tools/join.js puts the contents of
// apps/apps.json where the marker below is. In the source it stays an empty
// list, so the screen just says there is nothing to show.
//
// A NovelAI script cannot add another script to a story, so "Get" and "Update"
// copy the download link and say how to import the file by hand.

type AppCatalogEntry = { id: string; name: string; emoji: string; version: string; file: string; about: string; kind?: string; adultOnly?: boolean };
const APP_CATALOG_DATA: { apps?: AppCatalogEntry[] } = /*@apps.json*/{};
const APP_STORE_DOWNLOAD_URL = "https://github.com/MPotts93/NAIPhone/releases/latest";

function appCatalog(): AppCatalogEntry[] {
    const list = Array.isArray(APP_CATALOG_DATA.apps) ? APP_CATALOG_DATA.apps : [];
    return list.filter(a => a && typeof a.id === "string" && typeof a.name === "string");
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
    const steps = st.state === "update"
        ? [
            `1. Download ${file} from the latest NAIPhone release.`,
            `2. In NovelAI, open this story's script settings and replace the old ${a.name} script with the new file. Don't keep both.`,
            "3. Reload the story. The App Store will show the new version."
        ]
        : [
            `1. Download ${file} from the latest NAIPhone release.`,
            "2. In NovelAI, open this story's script settings and import the file, the same way you added NAIPhone.",
            a.kind === "helper"
                ? "3. Reload the story. The helper has no icon; it shows up here and in Settings › Debug info."
                : `3. Reload the story. ${a.name}'s icon appears on the home screen.`
        ];
    await navModalOpen({
        title: `${a.emoji} ${st.state === "update" ? "Update" : "Get"} ${a.name}`,
        size: "small",
        content: [
            api.v1.ui.part.text({ text: steps.join("\n"), style: { whiteSpace: "pre-line", fontSize: "0.85em", lineHeight: "1.5", margin: "0 0 8px" } }),
            api.v1.ui.part.text({ text: APP_STORE_DOWNLOAD_URL, style: { fontSize: "0.75em", opacity: "0.7", wordBreak: "break-all", margin: "0 0 6px" } }),
            api.v1.ui.part.button({
                text: "Copy download link", iconId: "clipboard", style: { width: "100%", fontWeight: "bold" },
                callback: async () => { await copyToClipboard(APP_STORE_DOWNLOAD_URL, "Link copied. Open it in your browser.", "Copy failed. The link is above."); }
            })
        ]
    }, () => openAppStoreGetModal(a, st));
}

async function openAppStore(): Promise<void> {
    // Adult-only apps follow the home screen's "Hide adult-only apps" switch.
    const hideAdult = shouldHideAdultApps(await getPrefs(), (await getConfigValue("enable_adult_content")) === true);
    const list = appCatalog().filter(a => !(hideAdult && (a.adultOnly === true || _externalApps.get(a.id)?.adultOnly === true)));
    const rows: UIPart[] = [];
    const statuses = list.map(a => ({ a, st: appStoreStatus(a) }));
    const updates = statuses.filter(x => x.st.state === "update").length;
    rows.push(api.v1.ui.part.text({
        text: !list.length
            ? "No app list in this build."
            : updates
                ? `${updates} update${updates === 1 ? "" : "s"} available.`
                : "Add-ons for your phone. Each one is its own script in this story.",
        style: { fontSize: "0.8em", opacity: "0.75", textAlign: "center", margin: "0 0 6px" }
    }));
    const order = { update: 0, installed: 1, missing: 2 } as const;
    statuses.sort((x, y) => order[x.st.state] - order[y.st.state]);
    for (const { a, st } of statuses) {
        const color = st.state === "update" ? "#f5b342" : st.state === "installed" ? "#4ade80" : "rgba(255,255,255,0.55)";
        const right: UIPart = st.state === "installed"
            ? api.v1.ui.part.text({ text: "✓", style: { color, fontSize: "1.1em", padding: "0 6px" } })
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
                        api.v1.ui.part.text({ text: st.line, style: { fontSize: "0.72em", color, margin: "2px 0 0" } })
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
    await navModalOpen({ title: "🛍️ App Store", size: "small", content: rows }, () => openAppStore());
}
