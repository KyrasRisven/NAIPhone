// ── Settings: updates ───────────────────────────────────────────────────────
// 9.1.11: Settings › Updates. Three places where the bridge (8.4.30+) looks for
// the newest release, in this order. The bridge uses the first one that answers.
// The script cannot download or import a script, so it only sends the addresses.
const UPDATE_REPO_LABELS = ["Primary", "Secondary", "Tertiary"];
const UPDATE_REPO_DEFAULTS = ["https://mpotts93.github.io/NAIPhone", "https://kyrasrisven.github.io/NAIPhone", ""];
const UPDATE_REPOS_PART_ID = "nai-bridge-update-repos";

// 9.1.12: a nightly build uses the nightly site by default. tools/nightly-site.mjs
// rewrites UPDATE_REPO_DEFAULTS for each site; the SCRIPT_VERSION check covers a
// nightly build made before the workflow on main has the updated tool.
function updateRepoDefaults(): string[] {
    if (!/\/nightly$/i.test(UPDATE_REPO_DEFAULTS[0] || "") && /^\d+\.\d+\.\d+\.\d{8}\.\d+$/.test(SCRIPT_VERSION)) {
        return ["https://kyrasrisven.github.io/NAIPhone/nightly", "https://kyrasrisven.github.io/NAIPhone", ""];
    }
    return UPDATE_REPO_DEFAULTS;
}

// Takes "owner/repo", a github.com link or a web address. Returns the GitHub Pages
// address with no slash at the end, "" for an empty field, or null when it is no
// valid address. Pages needs https, and a space would split the list for the bridge.
function normalizeUpdateRepo(raw: unknown): string | null {
    let s = String(raw || "").trim();
    if (!s) return "";
    const gh = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([a-z0-9][a-z0-9-]*)\/([a-z0-9._-]+)(?:\/.*)?$/i.exec(s);
    if (gh) {
        const owner = gh[1].toLowerCase();
        const repo = gh[2].replace(/\.git$/i, "");
        // The repo "<owner>.github.io" is the root of the owner's Pages site.
        return repo.toLowerCase() === `${owner}.github.io` ? `https://${owner}.github.io` : `https://${owner}.github.io/${repo}`;
    }
    s = /^[a-z]+:\/\//i.test(s) ? s.replace(/^http:/i, "https:") : `https://${s}`;
    // A github.com link with no repo name. The page of an owner has no release files.
    if (/^https:\/\/(?:www\.)?github\.com(?:\/|$)/i.test(s)) return null;
    s = s.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/\/latest(?:\/[^/]+\.[a-z.]+)?$/i, "");
    return /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:\/[^\s"'<>\\]*)?$/i.test(s) ? s : null;
}

// A missing entry means the default. A stored "" means that the player cleared the field.
function updateReposOf(prefs: any): string[] {
    const stored = Array.isArray(prefs?.updateRepos) ? prefs.updateRepos : [];
    return updateRepoDefaults().map((d, i) => typeof stored[i] === "string" ? stored[i] : d);
}

// "repos:" plus the addresses with a space between them. The bridge remembers the
// last value it saw, because the User Scripts window also opens with no phone open.
function updateReposPartText(repos: string[], custom: boolean = false): string {
    const list = repos.filter(Boolean);
    return `repos:${list.join(" ")}${custom ? (list.length ? " " : "") + "custom" : ""}`;
}

async function bridgeUpdateReposPart(): Promise<UIPart> {
    const prefs = await getPrefs();
    return api.v1.ui.part.text({
        id: UPDATE_REPOS_PART_ID,
        text: updateReposPartText(updateReposOf(prefs), Array.isArray(prefs?.updateRepos)),
        style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", opacity: "0" }
    });
}

// 9.1.12: the versions in this story, for the update notification that the bridge (8.4.37+)
// puts on the home screen: "versions:main=9.1.12 mapr=1.0.58". "lite" stands in for "main"
// in NAIPhone Lite, because a nightly Lite can have a version of its own.
// "adult=hide" or "adult=show" (bridge 8.4.42+): if the bridge leaves adult-only apps out of
// its own release list and out of "Update all", by the same rule as the App Store.
// Left out: adult-only apps that the App Store hides, and several Helper copies, which
// the bridge cannot update (canInstallApp).
const PHONE_VERSIONS_PART_ID = "nai-bridge-versions";
async function phoneVersionsPartText(): Promise<string> {
    const hideAdult = shouldHideAdultApps(await getPrefs(), (await getConfigValue("enable_adult_content")) === true);
    const list: string[] = [`${NAIPHONE_LITE ? "lite" : "main"}=${SCRIPT_VERSION}`, `adult=${hideAdult ? "hide" : "show"}`];
    const add = (id: string, version: unknown) => { if (/^\d+(\.\d+)*$/.test(String(version || ""))) list.push(`${id}=${version}`); };
    for (const m of _externalApps.values()) if (!(hideAdult && m.adultOnly === true)) add(m.appId, m.version);
    if (_phoneHelpers.size === 1) for (const h of _phoneHelpers.values()) add("helper", h.version);
    return `versions:${list.join(" ")}`;
}

async function bridgePhoneVersionsPart(): Promise<UIPart> {
    return api.v1.ui.part.text({
        id: PHONE_VERSIONS_PART_ID,
        text: await phoneVersionsPartText(),
        style: { fontSize: "0px", height: "0px", overflow: "hidden", margin: "0", padding: "0", opacity: "0" }
    });
}

// An app or a helper can register while the phone is open.
function onInstalledVersionsChanged(): void {
    _appStoreRefresh?.();
    if (!_phoneWindowHandle) return;
    void (async () => {
        try { await api.v1.ui.updateParts([{ id: PHONE_VERSIONS_PART_ID, text: await phoneVersionsPartText() } as any]); } catch { }
    })();
}

async function openSettingsUpdates(refresh: () => void): Promise<void> {
    const draft = updateReposOf(await getPrefs());
    let handle: any = null;
    const note = (text: string): UIPart => api.v1.ui.part.text({ text, style: { fontSize: "0.75em", opacity: "0.7", margin: "0 0 8px", lineHeight: "1.4" } });
    const save = async (repos: string[] | undefined, message: string) => {
        await savePrefs({ ...(await getPrefs()), updateRepos: repos });
        // The hidden part sits in the phone window behind this page.
        try { await api.v1.ui.updateParts([{ id: UPDATE_REPOS_PART_ID, text: updateReposPartText(updateReposOf({ updateRepos: repos }), Array.isArray(repos)) } as any]); } catch { }
        api.v1.ui.toast(message, { type: "success" });
        try { await handle?.close(); } catch { }
        await openSettingsUpdates(refresh);
    };
    handle = await navModalOpen({ title: "\u{1F504} Updates", size: "small", content: [
        note("The bridge looks here for the newest NAIPhone and apps when you tap Install or Update in the App Store, or \u2B07 Latest release in NovelAI's User Scripts window. It tries the repos in this order, and uses the first one that answers."),
        // 9.1.12: the bridge (8.4.38+) sees the tap through the part id, asks the repos and shows
        // the result. The script cannot read the web, and it does not know if the bridge answered.
        api.v1.ui.part.button({ id: "nai-update-check-now", text: "\u{1F504} Check now", style: { width: "100%", justifyContent: "center", textAlign: "center", margin: "0 0 4px" }, callback: () => { } }),
        note("Looks for new versions of NAIPhone, your apps and the bridge right now. If no message shows after a tap, install the bridge 8.4.38 or newer."),
        ...UPDATE_REPO_LABELS.flatMap((label, i): UIPart[] => [
            api.v1.ui.part.text({ text: `${label} repo`, style: { fontSize: "0.85em", fontWeight: "bold", margin: "4px 0 2px" } }),
            api.v1.ui.part.textInput({
                id: `settings-update-repo-${i}`,
                initialValue: draft[i],
                placeholder: "owner/repo or https://\u2026",
                style: { width: "100%", margin: "0 0 4px" },
                onChange: (v: string) => { draft[i] = String(v || ""); }
            })
        ]),
        note("Write owner/repo, a GitHub link or a GitHub Pages address. Leave a field empty to skip it. The repo must publish its releases on GitHub Pages the same way as NAIPhone. Only add a repo that you trust, because its scripts run in your stories."),
        api.v1.ui.part.row({ style: { gap: "8px", justifyContent: "flex-end" }, content: [
            api.v1.ui.part.button({ text: "\u21BA Defaults", callback: async () => { await save(undefined, "Default repos are back."); } }),
            api.v1.ui.part.button({
                text: "\u2714\uFE0F Save",
                style: { backgroundColor: "#1a3d1a", borderColor: "#2d7a2d" },
                callback: async () => {
                    const repos = draft.map(normalizeUpdateRepo);
                    const bad = repos.indexOf(null);
                    if (bad >= 0) { api.v1.ui.toast(`The ${UPDATE_REPO_LABELS[bad].toLowerCase()} repo is not a valid address.`, { type: "error" }); return; }
                    await save(repos as string[], "Repos saved.");
                }
            })
        ] }),
        note("Needs the bridge 8.4.30 or newer. The bridge 8.4.37 or newer also looks here by itself, every 4 hours, or every 5 minutes with a nightly build. When NAIPhone, an app or the bridge has an update, the home screen shows it. Tampermonkey updates the bridge by itself only from the repo that you installed it from.")
    ] }, () => openSettingsUpdates(refresh));
}
