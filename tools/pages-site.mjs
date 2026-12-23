// Builds the GitHub Pages site from the published releases of a repo.
// .github/workflows/pages.yml runs it after each release of this repo.
// .github/workflows/backup-site.yml runs it on a schedule in a backup repo, with
// the releases of the main repo.
//
// Usage: node tools/pages-site.mjs [outDir]          (default: site)
//   SOURCE_REPO        owner/repo with the releases (default: GITHUB_REPOSITORY)
//   GH_TOKEN           token with read access to that repo
//   PAGES_URL          address of the Pages site
//   TAG                tag of the release that started the run (optional)
//
// There are two types of release:
//   v9.1.11        full release: one .zip with the bridge and every .naiscript file
//   mapr-v1.0.57   app release: the .naiscript file of one app. The part before
//                  "-v" is the id of the app in apps/apps.json
//
// The site gets the newest full release. For each app it gets the newest version,
// from the zip or from an app release. The version number decides, not the date:
// a full release can come out after an app release and hold an older copy.
//
//   latest/latest.json              the list that the bridge reads
//   latest/<file>.naiscript         each script of the list
//   latest/NAIPhone-bridge.user.js  the bridge from the full release
//   latest/NAIPhone.zip             the zip of the full release (bridge 8.4.30 and
//                                   older read it, and it is a plain download)
//   latest/NAIPhone-Adult.zip       the zip of adult-only apps (hidden behind 18+ toggle)
//   latest/NAIPhone-Mobile-Packs.zip       the zip of safe mobile multi-app packs
//   latest/NAIPhone-Mobile-Pack-Adult.zip  the zip of adult mobile packs (hidden behind 18+ toggle)
import fs from "fs"; import path from "path"; import { execFileSync } from "child_process"; import { createHash } from "crypto";

const OUT = path.resolve(process.argv[2] || "site");
const LATEST = path.join(OUT, "latest");
const API = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
const REPO = process.env.SOURCE_REPO || process.env.GITHUB_REPOSITORY || "";
const TOKEN = process.env.GH_TOKEN || "";
const TAG = process.env.TAG || "";
const PAGES_URL = (process.env.PAGES_URL || "").replace(/^[a-z]+:\/\//i, "").replace(/\/+$/, "");
const TRIES = 20, WAIT_MS = Number(process.env.WAIT_MS || 15000);
const MAIN_ID = "chat-simulator-v3";
const BRIDGE_FILE = "NAIPhone-bridge.user.js";

const die = (m) => { console.log(`::error::${m}`); process.exit(1); };
const warn = (m) => console.log(`::warning::${m}`);
if (!/^[\w.-]+\/[\w.-]+$/.test(REPO)) die(`"${REPO}" is no repo in the form owner/repo`);
if (!PAGES_URL) die("PAGES_URL is not set");

async function get(url, accept, okMissing) {
    const res = await fetch(url, { headers: { accept, "user-agent": "naiphone-pages", "x-github-api-version": "2022-11-28", ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}) } });
    if (okMissing && res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return res;
}
async function listReleases() {
    const all = [];
    for (let page = 1; ; page++) {
        const part = await (await get(`${API}/repos/${REPO}/releases?per_page=100&page=${page}`, "application/vnd.github+json")).json();
        all.push(...part);
        if (part.length < 100) return all.filter(r => !r.draft && !r.prerelease);
    }
}
const download = async (asset) => Buffer.from(await (await get(asset.url, "application/octet-stream")).arrayBuffer());

function cmpVer(a, b) {
    const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
    return 0;
}
function headerOf(text) {
    const m = /^\uFEFF?\s*\/\*---\r?\n([\s\S]*?)---\*\//.exec(text);
    if (!m) return null;
    const g = (k) => ((new RegExp(`^${k}:[ \\t]*(.*?)[ \\t]*\\r?$`, "m").exec(m[1]) || [])[1] || "").replace(/^["']|["']$/g, "");
    return { id: g("id"), name: g("name"), version: g("version") };
}
// { app: "", version } for a full release, { app: "mapr", version } for an app release.
function parseTag(tag) {
    const m = /^(?:([a-z0-9][a-z0-9-]*)-)?v(\d+(?:\.\d+)*)$/.exec(tag);
    return m ? { app: m[1] || "", version: m[2] } : null;
}
const ADULT_ZIP = "NAIPhone-Adult.zip";
const PACKS_ZIP = "NAIPhone-Mobile-Packs.zip";
const ADULT_PACKS_ZIP = "NAIPhone-Mobile-Pack-Adult.zip";
const isAdultPacksZip = (name) => /-mobile-packs?-adult(?:-[^/]+)?\.zip$/i.test(name);
const isPacksZip = (name) => /-mobile-packs?(?:-[^/]+)?\.zip$/i.test(name) && !isAdultPacksZip(name);
const isAdultZip = (name) => /-adult(?:-[^/]+)?\.zip$/i.test(name) && !isAdultPacksZip(name);
const mainZipOf = (r) => r.assets.find(a => a.state !== "starter" && a.name.toLowerCase().endsWith(".zip") && !isAdultZip(a.name) && !isPacksZip(a.name) && !isAdultPacksZip(a.name));
const adultZipOf = (r) => r.assets.find(a => a.state !== "starter" && isAdultZip(a.name));
const packsZipOf = (r) => r.assets.find(a => a.state !== "starter" && isPacksZip(a.name));
const adultPacksZipOf = (r) => r.assets.find(a => a.state !== "starter" && isAdultPacksZip(a.name));
const assetOf = (r, ext) => ext === ".zip" ? mainZipOf(r) : r.assets.find(a => a.state !== "starter" && a.name.toLowerCase().endsWith(ext));
const neededExt = (t) => t.app ? ".naiscript" : ".zip";

// The entries of apps/apps.json at a tag, by file name. They hold the app id,
// needsNaiphone (the lowest NAIPhone version that the app works with) and adultOnly
// (the bridge hides these apps while adult content is off).
async function catalogAt(tag) {
    const res = await get(`${API}/repos/${REPO}/contents/apps/apps.json?ref=${encodeURIComponent(tag)}`, "application/vnd.github.raw+json", true);
    if (!res) return new Map();
    return new Map(((await res.json()).apps || []).map(a => [path.posix.basename(a.file || ""), a]));
}
async function packsCatalogAt(tag) {
    const res = await get(`${API}/repos/${REPO}/contents/apps/packs.json?ref=${encodeURIComponent(tag)}`, "application/vnd.github.raw+json", true);
    if (!res) return new Map();
    return new Map(((await res.json()).packs || []).map(p => [path.posix.basename(p.file || ""), p]));
}
function entryOf(text, file, cat, release) {
    const h = headerOf(text);
    if (!h || !h.id || !/^\d+(\.\d+)*$/.test(h.version)) return null;
    const a = cat.get(file);
    return { ...(a ? { app: a.id } : {}), id: h.id, name: h.name, version: h.version, file, release, ...(a && a.needsNaiphone ? { needsNaiphone: a.needsNaiphone } : {}), ...(a && a.adultOnly === true ? { adultOnly: true } : {}), text };
}

// 1. The releases. A file that is uploaded right after "Publish" can come a little
//    late, so wait for the release that started this run.
let releases = await listReleases();
const trigger = TAG ? parseTag(TAG) : null;
if (TAG && !trigger) warn(`The tag ${TAG} is no full release (v9.1.11) and no app release (mapr-v1.0.57), so it adds nothing to the list`);
if (trigger) {
    for (let i = 1; ; i++) {
        const r = releases.find(x => x.tag_name === TAG);
        // A prerelease is not in the list, so there is nothing to wait for.
        if (r ? assetOf(r, neededExt(trigger)) : i > 2) break;
        if (i > TRIES) die(`The release ${TAG} has no ${neededExt(trigger)} file`);
        console.log(`No ${neededExt(trigger)} file on ${TAG} yet, try ${i} of ${TRIES}`);
        await new Promise(ok => setTimeout(ok, WAIT_MS));
        releases = await listReleases();
    }
}
const tagged = releases.map(r => ({ r, t: parseTag(r.tag_name) })).filter(x => x.t).sort((a, b) => cmpVer(b.t.version, a.t.version));

// 2. The newest full release.
const full = tagged.find(x => !x.t.app && assetOf(x.r, ".zip"));
if (!full) die("No published full release (tag v9.1.11) with a .zip file");
console.log(`Full release: ${full.r.tag_name} of ${REPO}`);
fs.rmSync(LATEST, { recursive: true, force: true });
fs.mkdirSync(LATEST, { recursive: true });
const zipPath = path.join(LATEST, "NAIPhone.zip");
fs.writeFileSync(zipPath, await download(assetOf(full.r, ".zip")));
const unpacked = path.join(OUT, ".unpacked");
fs.rmSync(unpacked, { recursive: true, force: true });
execFileSync("unzip", ["-o", "-q", "-j", zipPath, "-d", unpacked], { stdio: "inherit" });
const fullCat = await catalogAt(full.r.tag_name);
const mains = [], apps = new Map();   // apps: script id -> entry
for (const file of fs.readdirSync(unpacked).filter(f => f.toLowerCase().endsWith(".naiscript"))) {
    const e = entryOf(fs.readFileSync(path.join(unpacked, file), "utf8"), file, fullCat, full.r.tag_name);
    if (!e) { warn(`${file} in ${full.r.tag_name} has no script header`); continue; }
    if (e.id === MAIN_ID) mains.push(e); else apps.set(e.id, e);
}
if (!mains.length) die(`The zip of ${full.r.tag_name} has no NAIPhone script`);

// 2b. Optional adult-only apps zip attached to the same full release.
const adultAsset = adultZipOf(full.r);
const adultReleaseZip = path.join(OUT, ".adult-release.zip");
if (adultAsset) {
    console.log(`Adult zip: ${adultAsset.name} (${full.r.tag_name})`);
    fs.writeFileSync(adultReleaseZip, await download(adultAsset));
    const unpackedAdult = path.join(OUT, ".unpacked-adult");
    fs.rmSync(unpackedAdult, { recursive: true, force: true });
    execFileSync("unzip", ["-o", "-q", "-j", adultReleaseZip, "-d", unpackedAdult], { stdio: "inherit" });
    for (const file of fs.readdirSync(unpackedAdult).filter(f => f.toLowerCase().endsWith(".naiscript"))) {
        const e = entryOf(fs.readFileSync(path.join(unpackedAdult, file), "utf8"), file, fullCat, full.r.tag_name);
        if (!e) { warn(`${file} in ${adultAsset.name} has no script header`); continue; }
        if (e.id === MAIN_ID) { warn(`${file} in ${adultAsset.name} is NAIPhone itself; skipping`); continue; }
        e.adultOnly = true;
        apps.set(e.id, e);
    }
    fs.rmSync(unpackedAdult, { recursive: true, force: true });
}

// 2c. Optional mobile multi-app packs zips attached to the same full release.
const packsAsset = packsZipOf(full.r);
const adultPacksAsset = adultPacksZipOf(full.r);
if (packsAsset || adultPacksAsset) {
    const packsCat = await packsCatalogAt(full.r.tag_name);
    for (const [asset, isAdult] of [[packsAsset, false], [adultPacksAsset, true]]) {
        if (!asset) continue;
        console.log(`${isAdult ? "Adult packs" : "Mobile packs"} zip: ${asset.name} (${full.r.tag_name})`);
        const tmpZip = path.join(OUT, isAdult ? ".adult-packs-release.zip" : ".packs-release.zip");
        const tmpDir = path.join(OUT, isAdult ? ".unpacked-adult-packs" : ".unpacked-packs");
        fs.writeFileSync(tmpZip, await download(asset));
        fs.rmSync(tmpDir, { recursive: true, force: true });
        execFileSync("unzip", ["-o", "-q", "-j", tmpZip, "-d", tmpDir], { stdio: "inherit" });
        for (const file of fs.readdirSync(tmpDir).filter(f => f.toLowerCase().endsWith(".naiscript"))) {
            const e = entryOf(fs.readFileSync(path.join(tmpDir, file), "utf8"), file, new Map(), full.r.tag_name);
            if (!e) { warn(`${file} in ${asset.name} has no script header`); continue; }
            if (e.id === MAIN_ID) { warn(`${file} in ${asset.name} is NAIPhone itself; skipping`); continue; }
            const packMeta = packsCat.get(file);
            e.pack = true;
            if (isAdult || packMeta?.adultOnly === true) e.adultOnly = true;
            apps.set(e.id, e);
        }
        fs.rmSync(tmpDir, { recursive: true, force: true });
        fs.rmSync(tmpZip, { force: true });
    }
}

// 3. The newest app release of each app. A release with a wrong file does not count,
//    and the next older one is tried. The release that started this run must be right.
const bad = (tag, m) => { if (tag === TAG) die(m); warn(m); };
for (const app of new Set(tagged.filter(x => x.t.app).map(x => x.t.app))) {
    for (const { r, t } of tagged.filter(x => x.t.app === app)) {
        const asset = assetOf(r, ".naiscript");
        if (!asset) { bad(r.tag_name, `The release ${r.tag_name} has no .naiscript file`); continue; }
        const e = entryOf((await download(asset)).toString("utf8"), asset.name, await catalogAt(r.tag_name), r.tag_name);
        if (!e) { bad(r.tag_name, `${asset.name} in ${r.tag_name} has no script header`); continue; }
        if (e.app !== app) { bad(r.tag_name, `${asset.name} in ${r.tag_name} is not the file of the app "${app}" in apps/apps.json`); continue; }
        if (e.id === MAIN_ID) { bad(r.tag_name, `${r.tag_name} holds NAIPhone itself. Use a full release for it`); continue; }
        if (cmpVer(e.version, t.version)) { bad(r.tag_name, `${asset.name} in ${r.tag_name} says version ${e.version}`); continue; }
        const have = apps.get(e.id);
        if (!have || cmpVer(e.version, have.version) > 0) apps.set(e.id, e);
        else console.log(`${r.tag_name} is not newer than the copy in ${have.release}`);
        break;
    }
}

// 4. The bridge, with the address of this Pages site for its updates. A bridge older
//    than 8.4.29 has no such lines. Tampermonkey then uses the address of the install.
const bridgeSrc = path.join(unpacked, BRIDGE_FILE);
if (!fs.existsSync(bridgeSrc)) die(`The zip of ${full.r.tag_name} has no ${BRIDGE_FILE}`);
const bridge = fs.readFileSync(bridgeSrc, "utf8")
    .replace(/^(\/\/ @(?:updateURL|downloadURL)[ \t]+).*$/gm, (_, k) => `${k}https://${PAGES_URL}/latest/${BRIDGE_FILE}`);
fs.writeFileSync(path.join(LATEST, BRIDGE_FILE), bridge);
const bridgeVersion = (/^\/\/ @version[ \t]+([0-9.]+)/m.exec(bridge) || [])[1] || "";
fs.rmSync(unpacked, { recursive: true, force: true });

// 5. The files and the list.
const rank = (s) => s.id === MAIN_ID ? 0 : s.pack ? 2 : 1;
const scripts = [...mains, ...apps.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
const files = new Set([BRIDGE_FILE, "NAIPhone.zip", ADULT_ZIP, PACKS_ZIP, ADULT_PACKS_ZIP, "latest.json"]);
for (const e of scripts) {
    if (!/^[\w.-]+$/.test(e.file) || files.has(e.file)) die(`The file name "${e.file}" (${e.release}) is not usable or is there two times`);
    files.add(e.file);
    fs.writeFileSync(path.join(LATEST, e.file), e.text);
    e.bytes = Buffer.byteLength(e.text);
    delete e.text;
}
const adultScripts = scripts.filter(s => s.adultOnly === true && !s.pack);
let adultZipBytes = 0;
if (adultScripts.length) {
    const adultZipPath = path.join(LATEST, ADULT_ZIP);
    execFileSync("zip", ["-q", "-j", adultZipPath, ...adultScripts.map(s => path.join(LATEST, s.file))], { stdio: "inherit" });
    adultZipBytes = fs.statSync(adultZipPath).size;
}
const safePacks = scripts.filter(s => s.pack === true && !s.adultOnly);
let packsZipBytes = 0;
if (safePacks.length) {
    const packsZipPath = path.join(LATEST, PACKS_ZIP);
    execFileSync("zip", ["-q", "-j", packsZipPath, ...safePacks.map(s => path.join(LATEST, s.file))], { stdio: "inherit" });
    packsZipBytes = fs.statSync(packsZipPath).size;
}
const adultPacks = scripts.filter(s => s.pack === true && s.adultOnly === true);
let adultPacksZipBytes = 0;
if (adultPacks.length) {
    const adultPacksZipPath = path.join(LATEST, ADULT_PACKS_ZIP);
    execFileSync("zip", ["-q", "-j", adultPacksZipPath, ...adultPacks.map(s => path.join(LATEST, s.file))], { stdio: "inherit" });
    adultPacksZipBytes = fs.statSync(adultPacksZipPath).size;
}
fs.rmSync(adultReleaseZip, { force: true });
// digest: one value for all files. backup-site.yml compares it with the live site.
const hash = createHash("sha256");
for (const f of fs.readdirSync(LATEST).sort()) hash.update(f + "\0").update(fs.readFileSync(path.join(LATEST, f)));
hash.update(JSON.stringify([full.r.tag_name, full.r.name, full.r.published_at, scripts]));
const list = { digest: hash.digest("hex"), source: REPO, tag: full.r.tag_name, name: full.r.name || full.r.tag_name, publishedAt: full.r.published_at, zip: "NAIPhone.zip", zipBytes: fs.statSync(zipPath).size, ...(adultZipBytes ? { adultZip: ADULT_ZIP, adultZipBytes } : {}), ...(packsZipBytes ? { packsZip: PACKS_ZIP, packsZipBytes } : {}), ...(adultPacksZipBytes ? { adultPacksZip: ADULT_PACKS_ZIP, adultPacksZipBytes } : {}), bridgeVersion, scripts };
fs.writeFileSync(path.join(LATEST, "latest.json"), JSON.stringify(list, null, 1) + "\n");
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const standaloneScripts = scripts.filter(s => !s.pack);
const packScripts = scripts.filter(s => s.pack === true);
const packSection = packScripts.length ? `<h3>Mobile packs</h3>
<p>Bundled scripts for mobile devices (fewer workers, lower memory).${packsZipBytes ? ` <a href="latest/${PACKS_ZIP}" download>${PACKS_ZIP}</a>` : ""}${adultPacksZipBytes ? `<span class="adult">${packsZipBytes ? " · " : " "}<a href="latest/${ADULT_PACKS_ZIP}" download>${ADULT_PACKS_ZIP}</a> <span class="adult-badge">18+</span></span>` : ""}</p>
<ul>${packScripts.map(s => `<li${s.adultOnly ? ' class="adult"' : ""}><a href="latest/${s.file}" download>${esc(s.name)}</a> ${esc(s.version)}${s.adultOnly ? ' <span class="adult-badge">18+</span>' : ""}</li>`).join("")}</ul>
` : "";
fs.writeFileSync(path.join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NAIPhone</title>
<style>
:root{color-scheme:light dark}
.adult{display:none}
body:has(#show-adult:checked) li.adult,body.show-adult li.adult{display:list-item}
body:has(#show-adult:checked) span.adult,body.show-adult span.adult{display:inline}
.adult-toggle{display:none;align-items:center;gap:.4em;cursor:pointer;user-select:none;margin:.75em 0}
body:has(.adult) .adult-toggle,body.has-adult .adult-toggle{display:inline-flex}
.adult-badge{font-size:.75em;padding:1px 6px;border-radius:4px;border:1px solid currentColor;opacity:.75;margin-left:.35em}
</style>
<h1>${esc(list.name)}</h1>
<p><a href="latest/NAIPhone.zip">NAIPhone.zip</a> · <a href="latest/${BRIDGE_FILE}">bridge ${esc(bridgeVersion)}</a>${adultZipBytes ? `<span class="adult"> · <a href="latest/${ADULT_ZIP}" download>${ADULT_ZIP}</a> <span class="adult-badge">18+</span></span>` : ""}</p>
<label class="adult-toggle"><input type="checkbox" id="show-adult"> Show 18+ apps</label>
<ul>${standaloneScripts.map(s => `<li${s.adultOnly ? ' class="adult"' : ""}><a href="latest/${s.file}" download>${esc(s.name)}</a> ${esc(s.version)}${s.adultOnly ? ' <span class="adult-badge">18+</span>' : ""}</li>`).join("")}</ul>
${packSection}<script>document.addEventListener("DOMContentLoaded",function(){var c=document.getElementById("show-adult");if(document.querySelector(".adult"))document.body.classList.add("has-adult");if(!c)return;var s=function(){document.body.classList.toggle("show-adult",c.checked)};s();c.addEventListener("change",s)});</script>
`);
console.log(`Bridge ${bridgeVersion}`);
for (const s of scripts) console.log(`${s.name} ${s.version} (${s.release})${s.needsNaiphone ? `, needs NAIPhone ${s.needsNaiphone}` : ""}`);
