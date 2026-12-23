// Adds the nightly builds to the GitHub Pages site, with no release and no tag.
// .github/workflows/backup-site.yml (once an hour) and pages.yml (after a release)
// run it after tools/pages-site.mjs, when the repo variable NIGHTLY_BRANCH is set.
//
// Usage: node tools/nightly-site.mjs [siteDir]       (default: site)
//   NIGHTLY_BRANCH     the branch to build
//   NIGHTLY_REPO_URL   git address of the repo with that branch (default: this repo)
//   PAGES_URL          address of the Pages site
//   GH_TOKEN           token with read access to the repo with the releases
//
// Input: <siteDir>/latest, the newest released version of each script.
// Output: <siteDir>/nightly/latest, the same kind of list and files. The address
// for a tester is <PAGES_URL>/nightly, in the phone's Settings > Updates.
//
// For each script, the folder holds the released copy, or a nightly build when the
// branch has newer code. So a tester also gets each release from this folder.
//
// Versions. The bridge offers a script only when its version is higher. A nightly
// build gets the last RELEASED version plus the time (UTC) of the last commit that
// changed it, for example 9.1.11.20261219.1432. This is higher than 9.1.11 and lower
// than 9.1.12, so the next release replaces it. The version in the source does not
// count: with 9.1.12 in the source, 9.1.12.20261219.1432 would hide the release 9.1.12.
//
// A problem here must never stop the normal site. When the build fails, the last
// nightly build of the live site stays. The exit code is always 0.
import fs from "fs"; import os from "os"; import path from "path"; import { execFileSync } from "child_process"; import { createHash } from "crypto"; import { fileURLToPath } from "url";

const SITE = path.resolve(process.argv[2] || "site");
const LATEST = path.join(SITE, "latest"), NIGHTLY = path.join(SITE, "nightly");
const BRANCH = process.env.NIGHTLY_BRANCH || "";
const REPO_URL = process.env.NIGHTLY_REPO_URL || `${process.env.GITHUB_SERVER_URL || "https://github.com"}/${process.env.GITHUB_REPOSITORY || ""}.git`;
const PAGES = (process.env.PAGES_URL || "").replace(/^(?![a-z]+:\/\/)/i, "https://").replace(/^http:\/\/(?!127\.)/i, "https://").replace(/\/+$/, "");
const API = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
const TOKEN = process.env.GH_TOKEN || "";
const MAIN_ID = "chat-simulator-v3", BRIDGE_FILE = "NAIPhone-bridge.user.js";
const BRIDGE = { id: "bridge", name: "bridge" };

const warn = (m) => console.log(`::warning::Nightly: ${m}`);
const sha = (t) => createHash("sha256").update(t).digest("hex");
const keyOf = (s) => `${s.id}\n${s.name}`;   // NAIPhone and NAIPhone Lite have the same id
const read = (f) => fs.readFileSync(f, "utf8");
function cmpVer(a, b) {
    const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
    return 0;
}
function headerOf(text) {
    const m = /^\uFEFF?\s*\/\*---\r?\n([\s\S]*?)---\*\//.exec(text);
    if (!m) throw new Error("a script has no header");
    const g = (k) => ((new RegExp(`^${k}:[ \\t]*(.*?)[ \\t]*\\r?$`, "m").exec(m[1]) || [])[1] || "").replace(/^["']|["']$/g, "");
    return { id: g("id"), name: g("name"), version: g("version") };
}
// Replaces the one place that the pattern finds. Another count means that the code
// changed, and a build with a wrong version must not go out.
function once(text, re, to, what) {
    const n = (text.match(re) || []).length;
    if (n !== 1) throw new Error(`${what}: expected 1 place, found ${n}`);
    return text.replace(re, to);
}

// ── Versions ──
// 2026-12-19 14:32 UTC -> "20261219.1432". The bridge compares the parts as numbers,
// so a time such as 09:05 is written without the zero at the front: "905".
function stampOf(ms) {
    const d = new Date(ms);
    return `${d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate()}.${d.getUTCHours() * 100 + d.getUTCMinutes()}`;
}
// "9.1.11.20261219.1432" -> { base: "9.1.11", ms }, or null for a released version.
function parseNightly(v) {
    const m = /^(\d+(?:\.\d+)*)\.(\d{4})(\d\d)(\d\d)\.(\d{1,4})$/.exec(v || "");
    return m ? { base: m[1], ms: Date.UTC(+m[2], m[3] - 1, +m[4], Math.floor(m[5] / 100), m[5] % 100) } : null;
}
// prev: the script in the live nightly list. The same code keeps its version. Other
// code always gets a higher one, also when its commit is older (a late merge).
function nightlyVersion(base, commitMs, hash, prev) {
    const p = prev && parseNightly(prev.version);
    if (!p || p.base !== base) return `${base}.${stampOf(commitMs)}`;
    if (prev.code === hash) return prev.version;
    const v = `${base}.${stampOf(commitMs)}`;
    return cmpVer(v, prev.version) > 0 ? v : `${base}.${stampOf(p.ms + 60000)}`;
}

// ── The live site ──
async function getLive() {
    const none = { list: null, texts: new Map(), bridge: "" };
    try {
        const base = `${PAGES}/nightly/latest/`, q = `?run=${process.env.GITHUB_RUN_ID || Date.now()}`;
        const get = async (f) => {
            const res = await fetch(base + f + q, { signal: AbortSignal.timeout(60000) });
            if (f === "latest.json" && res.status === 404) return "";
            if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
            return res.text();
        };
        const raw = await get("latest.json");
        if (!raw) { console.log("The live site has no nightly builds yet"); return none; }
        const list = JSON.parse(raw), texts = new Map();
        const files = await Promise.all([...list.scripts.map(s => s.file), BRIDGE_FILE].map(get));
        // Just after a publish, the server can send old and new files together.
        list.scripts.forEach((s, i) => { if (sha(files[i]) !== s.sha) throw new Error(`${s.file} does not fit the list`); texts.set(keyOf(s), files[i]); });
        const bridge = files[files.length - 1];
        if (sha(bridge) !== list.bridge.sha) throw new Error("the bridge does not fit the list");
        return { list, texts, bridge };
    } catch (e) { warn(`cannot read the live nightly builds (${e.message})`); return none; }
}

// ── The build ──
// Only this function runs code of the branch. It gets no token.
function buildBranch(dir) {
    const env = { ...process.env }; delete env.GH_TOKEN;
    const npm = (...a) => execFileSync("npm", a, { cwd: dir, env, stdio: "inherit", timeout: 15 * 60000, shell: process.platform === "win32" });
    npm("ci");
    npm("run", "check");
    const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
    // --first-parent: a merge counts with the time of the merge, not of its old commits.
    const changed = (...p) => Number(git("log", "-1", "--first-parent", "--format=%ct", "--", ...p)) * 1000;
    const mainAt = changed("src", "tools/join.js", "tools/minify.js", "apps/apps.json", "package-lock.json");
    const out = [];
    const add = (from, file, at, app) => {
        const text = read(path.join(dir, from)), h = headerOf(text);
        if (!h.id || !h.name || !/^\d+(\.\d+)*$/.test(h.version)) throw new Error(`${from} has no id, name or version`);
        out.push({ ...(app ? { app: app.id } : {}), id: h.id, name: h.name, version: h.version, file, at, text, ...(app?.needsNaiphone ? { needsNaiphone: app.needsNaiphone } : {}), ...(app?.adultOnly === true ? { adultOnly: true } : {}) });
    };
    add("dist/NAIPhone.naiscript", "NAIPhone-nightly.naiscript", mainAt);
    add("dist/NAIPhone-Lite.naiscript", "NAIPhone-Lite-nightly.naiscript", mainAt);
    const appsList = JSON.parse(read(path.join(dir, "apps/apps.json"))).apps || [];
    const appFileById = new Map(appsList.map(a => [a.id, a.file]));
    for (const a of appsList) add(a.file, path.posix.basename(a.file), changed(a.file), a);
    const packsJsonPath = path.join(dir, "apps/packs.json");
    if (fs.existsSync(packsJsonPath)) {
        for (const p of JSON.parse(read(packsJsonPath)).packs || []) {
            const memberFiles = (p.apps || []).map(id => appFileById.get(id)).filter(Boolean);
            const packAt = changed("tools/pack-apps.mjs", "apps/packs.json", "src/core/header.ts", ...memberFiles);
            const text = read(path.join(dir, p.file)), h = headerOf(text);
            if (!h.id || !h.name || !/^\d+(\.\d+)*$/.test(h.version)) throw new Error(`${p.file} has no id, name or version`);
            out.push({ pack: true, id: h.id, name: h.name, version: h.version, file: path.posix.basename(p.file), at: packAt, text, ...(p.adultOnly === true ? { adultOnly: true } : {}) });
        }
    }
    const bridge = read(path.join(dir, "bridge", BRIDGE_FILE));
    const bridgeVersion = (/^\/\/ @version[ \t]+([0-9.]+)/m.exec(bridge) || [])[1];
    if (!bridgeVersion) throw new Error("the bridge has no version");
    out.push({ ...BRIDGE, version: bridgeVersion, file: BRIDGE_FILE, at: changed(`bridge/${BRIDGE_FILE}`), text: bridge });
    return out;
}

// ── The code without the parts that do not count as a change ──
// The address in the bridge, and the app versions in the App Store list of NAIPhone.
// Without this, each new app version would also be an update for NAIPhone.
const URL_LINES = /^(\/\/ @(?:updateURL|downloadURL)[ \t]+).*$/gm;
const NIGHTLY_REPO_LINE = /^([ \t]*const NIGHTLY_REPO = )['"][^'"]*['"];$/m;
const BRIDGE_DEFAULTS_LINE = /^([ \t]*const RELEASE_REPO_DEFAULTS = )\[[^\]]*\];$/m;
const MAIN_DEFAULTS = /\bUPDATE_REPO_DEFAULTS\s*=\s*\[[^\]]*\]/;
const STORE_VERSIONS = /\bversion:"[\d.]+",file:"(apps\/[^"]+)"/g;
const PACK_UPDATED_AT = /^updatedAt:[ \t]*\d+[ \t]*$/m;
const codeOf = (s, text) => s.id === BRIDGE.id ? text.replace(URL_LINES, "$1") : s.id === MAIN_ID ? text.replace(STORE_VERSIONS, 'version:"",file:"$1"') : s.pack ? text.replace(PACK_UPDATED_AT, "updatedAt: 0") : text;

const cap = (need, max) => cmpVer(need, max) > 0 ? max : need;

// Writes the nightly version into each place that check.mjs compares.
function stamp(s, v, bridgeReleased) {
    const from = s.version.replace(/\./g, "\\.");
    if (s.id === BRIDGE.id) {
        const t = once(s.text, new RegExp(`^// @version[ \\t]+${from}[ \\t]*$`, "gm"), `// @version      ${v}`, "bridge @version");
        return once(t, new RegExp(`\\bBRIDGE_VERSION = '${from}'`, "g"), `BRIDGE_VERSION = '${v}'`, "BRIDGE_VERSION");
    }
    const end = s.text.indexOf("---*/");
    const head = once(s.text.slice(0, end), new RegExp(`^version:[ \\t]*["']?${from}["']?[ \\t]*$`, "gm"), `version: ${v}`, `header of ${s.name}`);
    let body = s.text.slice(end);
    if (s.id === MAIN_ID) {
        if (!STORE_VERSIONS.test(body)) throw new Error("the App Store list in NAIPhone looks different now");
        STORE_VERSIONS.lastIndex = 0;
        // A nightly version is lower than the next version in the source. So a script
        // that asks for that next version must ask for the last release here.
        body = once(body, /\bREQUIRED_BRIDGE_VERSION\s*=\s*"[\d.]+"/g, (m) => m.replace(/[\d.]+(?="$)/, n => cap(n, bridgeReleased)), "REQUIRED_BRIDGE_VERSION");
        return head + once(body, new RegExp(`\\bSCRIPT_VERSION\\s*=\\s*"${from}"`, "g"), `SCRIPT_VERSION="${v}"`, "SCRIPT_VERSION");
    }
    if (s.pack) return head + body;
    // An app reports its version to the phone (the same two patterns as in check.mjs).
    // The Helper reports none.
    const own = new RegExp(`\\b((?:APP|DRESSR)_VERSION\\s*=\\s*)"${from}"`, "g"), manifest = new RegExp(`^(\\s*version:\\s*)"${from}",[ \\t]*$`, "gm");
    if (own.test(body)) body = once(body, own, `$1"${v}"`, `version of ${s.name}`);
    else if (manifest.test(body)) body = once(body, manifest, `$1"${v}",`, `version of ${s.name}`);
    return head + body;
}

async function releaseTime(source, tag) {
    const res = await fetch(`${API}/repos/${source}/commits/${encodeURIComponent(tag)}`, { headers: { accept: "application/vnd.github+json", "user-agent": "naiphone-pages", ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}) } });
    if (!res.ok) throw new Error(`commit of ${tag}: HTTP ${res.status}`);
    return Date.parse((await res.json()).commit.committer.date);
}

async function main() {
    if (!BRANCH) return console.log("NIGHTLY_BRANCH is not set");
    if (!PAGES) throw new Error("PAGES_URL is not set");
    const stable = JSON.parse(read(path.join(LATEST, "latest.json")));
    const live = await getLive();
    const me = sha(read(fileURLToPath(import.meta.url)).replace(/\r/g, ""));

    // 1. The branch. "--filter" leaves out the old file contents, but keeps all
    //    commits, because the versions need the commit times.
    const src = fs.mkdtempSync(path.join(os.tmpdir(), "nightly-"));
    let commit = live.list?.commit || "", built = [], failed = "";
    try {
        execFileSync("git", ["clone", "--quiet", "--filter=blob:none", "--single-branch", `--branch=${BRANCH}`, REPO_URL, src], { stdio: "inherit", timeout: 5 * 60000 });
        const head = execFileSync("git", ["-C", src, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
        // Nothing new since the last run: no branch, release or tool change.
        if (live.list && live.list.commit === head && live.list.stable === stable.digest && live.list.tool === me && !live.list.failed) {
            console.log(`Nightly: no change since ${head.slice(0, 7)}`);
        } else {
            built = buildBranch(src);
            commit = head;
        }
    } catch (e) {
        failed = String(e.message || e).split("\n")[0];
        warn(`the branch ${BRANCH} did not build, so the last nightly builds stay (${failed})`);
    } finally { try { fs.rmSync(src, { recursive: true, force: true }); } catch { } }

    // 2. For each script: the released copy, the new build or the live nightly build.
    const stableBridge = read(path.join(LATEST, BRIDGE_FILE));
    const released = new Map(stable.scripts.map(s => [keyOf(s), { ...s, text: read(path.join(LATEST, s.file)) }]));
    released.set(keyOf(BRIDGE), { ...BRIDGE, version: stable.bridgeVersion, file: BRIDGE_FILE, release: stable.tag, text: stableBridge });
    const liveOf = new Map((live.list?.scripts || []).map(s => [keyOf(s), { ...s, text: live.texts.get(keyOf(s)) }]));
    if (live.list) liveOf.set(keyOf(BRIDGE), { ...BRIDGE, ...live.list.bridge, file: BRIDGE_FILE, text: live.bridge });
    const times = new Map();
    const timeOf = async (tag) => { if (!times.has(tag)) times.set(tag, await releaseTime(stable.source, tag)); return times.get(tag); };
    let chosen = new Map(released);
    if (built.length) try {
        for (const b of built) {
            const k = keyOf(b), r = released.get(k), hash = sha(codeOf(b, b.text));
            if (r) {
                if (sha(codeOf(r, r.text)) === hash) continue;
                // A branch that did not get the last release yet has older code.
                if (cmpVer(b.version, r.version) < 0) { console.log(`${b.name}: the branch has the older version ${b.version}`); continue; }
                if (b.at <= await timeOf(r.release)) { console.log(`${b.name}: no commit since ${r.release}`); continue; }
            }
            // 0.0.0 for a script with no release yet, so each first version is higher.
            const v = nightlyVersion(r ? r.version : "0.0.0", b.at, hash, liveOf.get(k));
            // from: the version in the source, which the page shows next to the nightly version.
            chosen.set(k, { ...b, version: v, from: b.version, release: "nightly", code: hash, text: stamp(b, v, stable.bridgeVersion) });
        }
    } catch (e) {
        failed = e.message;
        warn(`the new builds are not usable, so the last nightly builds stay (${failed})`);
        built = []; commit = live.list?.commit || ""; chosen = new Map(released);
    }
    if (!built.length) {
        for (const [k, l] of liveOf) {
            const r = released.get(k);
            if (parseNightly(l.version) && cmpVer(l.version, r ? r.version : "0") > 0) chosen.set(k, l);
        }
    }

    // 3. needsNaiphone, as in stamp(), and the versions in the App Store list of NAIPhone.
    const mainReleased = stable.scripts.filter(s => s.id === MAIN_ID).map(s => s.version).sort(cmpVer).pop();
    const byFile = new Map([...chosen.values()].filter(s => s.app).map(a => [a.file, a]));
    const nightlyRepo = `${PAGES}/nightly`;
    for (const s of chosen.values()) {
        if (s.needsNaiphone) s.needsNaiphone = cap(s.needsNaiphone, mainReleased);
        if (s.id !== MAIN_ID || s.release !== "nightly") continue;
        s.text = s.text.replace(/\bneedsNaiphone:"([\d.]+)"/g, (_, v) => `needsNaiphone:"${cap(v, mainReleased)}"`)
            .replace(STORE_VERSIONS, (m, f) => { const a = byFile.get(path.posix.basename(f)); return a ? `version:"${a.version}",file:"${f}"` : m; })
            .replace(MAIN_DEFAULTS, `UPDATE_REPO_DEFAULTS=[${JSON.stringify(nightlyRepo)},${JSON.stringify(PAGES)},""]`);
    }

    // 4. The files and the list.
    const dir = path.join(NIGHTLY, "latest");
    fs.rmSync(NIGHTLY, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const b = chosen.get(keyOf(BRIDGE)); chosen.delete(keyOf(BRIDGE));
    // Tampermonkey updates a bridge from this folder out of this folder.
    b.text = b.text.replace(URL_LINES, (_, k) => `${k}${PAGES}/nightly/latest/${BRIDGE_FILE}`);
    if (NIGHTLY_REPO_LINE.test(b.text)) {
        b.text = b.text.replace(NIGHTLY_REPO_LINE, (_, k) => `${k}${JSON.stringify(nightlyRepo)};`);
    } else if (BRIDGE_DEFAULTS_LINE.test(b.text)) {
        b.text = b.text.replace(BRIDGE_DEFAULTS_LINE, (_, k) => `${k}[${JSON.stringify(nightlyRepo)}, ${JSON.stringify(PAGES)}];`);
    }
    fs.writeFileSync(path.join(dir, BRIDGE_FILE), b.text);
    const names = new Set([BRIDGE_FILE, "latest.json"]);
    const rank = (x) => x.id === MAIN_ID ? 0 : x.pack ? 2 : 1;
    const scripts = [...chosen.values()].sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name)).map(({ text, at, bytes, sha: _, ...s }) => {
        if (!/^[\w.-]+\.naiscript$/.test(s.file) || names.has(s.file)) throw new Error(`the file name ${s.file} is not usable or is there two times`);
        names.add(s.file);
        fs.writeFileSync(path.join(dir, s.file), text);
        return { ...s, bytes: Buffer.byteLength(text), sha: sha(text) };
    });
    const list = {
        source: stable.source, branch: BRANCH, commit, stable: stable.digest, tool: me, ...(failed ? { failed: true } : {}), tag: stable.tag, name: `${stable.name} (nightly builds)`,
        publishedAt: stable.publishedAt, bridgeVersion: b.version, bridge: { version: b.version, release: b.release, ...(b.from ? { from: b.from } : {}), ...(b.code ? { code: b.code } : {}), sha: sha(b.text) }, scripts
    };
    // backup-site.yml compares the digest with the live site.
    fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify({ digest: sha(JSON.stringify(list)), ...list }, null, 1) + "\n");
    const index = path.join(SITE, "index.html");
    if (fs.existsSync(index)) {
        const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
        const from = (s) => s.release === "nightly" && s.from ? ` (from ${esc(s.from)})` : "";
        const standaloneScripts = scripts.filter(s => !s.pack);
        const packScripts = scripts.filter(s => s.pack === true);
        const packHtml = packScripts.length ? `<h3>Nightly mobile packs</h3>
<ul>${packScripts.map(s => `<li${s.adultOnly ? ' class="adult"' : ""}><a href="nightly/latest/${s.file}" download>${esc(s.name)}</a> ${esc(s.version)}${from(s)}${s.adultOnly ? ' <span class="adult-badge">18+</span>' : ""}</li>`).join("")}</ul>
` : "";
        fs.appendFileSync(index, `<h2>Nightly builds</h2>
<p>For testers. These builds are not released and can have bugs. <a href="nightly/latest/${BRIDGE_FILE}">bridge ${esc(b.version)}</a>${from(b)}</p>
<ul>${standaloneScripts.map(s => `<li${s.adultOnly ? ' class="adult"' : ""}><a href="nightly/latest/${s.file}" download>${esc(s.name)}</a> ${esc(s.version)}${from(s)}${s.adultOnly ? ' <span class="adult-badge">18+</span>' : ""}</li>`).join("")}</ul>
${packHtml}`);
    }
    console.log(`\nNightly builds of ${BRANCH} at ${commit.slice(0, 7) || "no commit"}`);
    for (const s of [{ ...b, name: "Bridge" }, ...scripts]) console.log(`${s.release === "nightly" ? "*" : " "} ${s.name} ${s.version}`);
}

main().catch((e) => {
    warn(`no nightly builds on the site this time (${e.stack || e})`);
    fs.rmSync(NIGHTLY, { recursive: true, force: true });
});
