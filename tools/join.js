// Joins the parts of the main script into one file, in the order that
// src/order.txt gives. The joined file is the whole script with its comments,
// so it can go into a story as it is, or into tools/slim.js for a release.
//
// Usage: node tools/join.js [outFile] [--lite]
//   outFile defaults to dist/NAIPhone.full.naiscript (dist/NAIPhone-Lite.full.naiscript with --lite).
//
// --lite builds NAIPhone Lite: the same script without the apps in LITE_LEAVES_OUT.
// The parts in src/lite/ go into Lite only; they stand in for what the rest of
// the script calls in the apps left out. NAIPHONE_LITE is true in Lite.
//
// It stops with an error when order.txt names a file that does not exist,
// names a file twice, or leaves out a .ts file that is in src/.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const srcDir = path.join(root, "src");
const args = process.argv.slice(2);
const LITE = args.includes("--lite");
const outFile = args.find(a => !a.startsWith("--")) || path.join(root, "dist", LITE ? "NAIPhone-Lite.full.naiscript" : "NAIPhone.full.naiscript");
// The app folders NAIPhone Lite leaves out.
const LITE_LEAVES_OUT = ["lustron/", "scrollr/", "clickr/", "bloomr/"];
// Their storage and types stay in Lite, so the rest of the script still reads
// and tidies their data (deleting a contact, backups), and nothing is lost when
// a player moves between the full script and Lite.
const LITE_KEEPS = ["lustron/types-state-storage.ts", "lustron/feed-prices-mix.ts", "scrollr/storage.ts", "scrollr/types-drafts.ts", "bloomr/storage.ts", "clickr/points-storage.ts"];
const inBuild = (p) => LITE ? (LITE_KEEPS.includes(p) || !LITE_LEAVES_OUT.some(d => p.startsWith(d))) : !p.startsWith("lite/");

// The order file: one path a line, relative to src/. Blank lines and lines
// that start with "#" are skipped.
function readOrder() {
    const text = fs.readFileSync(path.join(srcDir, "order.txt"), "utf8");
    return text.split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#"));
}

function listParts(dir, base = "") {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = base ? base + "/" + e.name : e.name;
        if (e.isDirectory()) out.push(...listParts(path.join(dir, e.name), rel));
        else if (e.name.endsWith(".ts")) out.push(rel);
    }
    return out;
}

function problems(order) {
    const errs = [];
    const seen = new Set();
    for (const p of order) {
        if (seen.has(p)) errs.push("listed twice in order.txt: " + p);
        seen.add(p);
        if (!fs.existsSync(path.join(srcDir, p))) errs.push("in order.txt but not in src/: " + p);
    }
    for (const p of listParts(srcDir)) if (!seen.has(p)) errs.push("in src/ but not in order.txt: " + p);
    return errs;
}

const order = readOrder();
const errs = problems(order);
if (errs.length) {
    errs.forEach(e => console.error("join: " + e));
    process.exit(1);
}
let out = "";
for (const p of order.filter(inBuild)) {
    let t = fs.readFileSync(path.join(srcDir, p), "utf8");
    // A part must end at a line end, so the next part starts on its own line.
    if (t && !t.endsWith("\n")) t += "\n";
    out += t;
}
// The App Store list: apps/apps.json goes where src/external-apps/app-store.ts
// has the marker, so the phone knows the add-ons and their newest versions.
const CATALOG_MARKER = "/*@apps.json*/{}";
if (out.split(CATALOG_MARKER).length !== 2) {
    console.error("join: expected the App Store marker " + CATALOG_MARKER + " exactly once");
    process.exit(1);
}
const catalog = JSON.parse(fs.readFileSync(path.join(root, "apps", "apps.json"), "utf8"));
const embeddedApps = (catalog.apps || []).map(({ lorebookDoc, ...rest }) => rest);
out = out.replace(CATALOG_MARKER, () => JSON.stringify({ apps: embeddedApps }));
// The standard values of the script's settings: the header's config goes where
// src/settings/keep-across-updates.ts has the marker, so an update with another
// standard value can tell it from a choice of the player.
const STANDARDS_MARKER = "/*@config-standards*/{}";
if (out.split(STANDARDS_MARKER).length !== 2) {
    console.error("join: expected the marker " + STANDARDS_MARKER + " exactly once");
    process.exit(1);
}
function configStandards(header) {
    const std = {};
    let name = "";
    const lines = header.slice(header.indexOf("\nconfig:")).split("\n");
    for (let i = 0; i < lines.length; i++) {
        const n = lines[i].match(/^ {2}- name: (\S+)$/);
        if (n) { name = n[1]; continue; }
        const d = lines[i].match(/^ {4}default: (.*)$/);
        if (!d || !name) continue;
        const v = d[1].trim();
        if (v === "|-") {
            const text = [];
            while (i + 1 < lines.length && (/^ {6}/.test(lines[i + 1]) || !lines[i + 1].trim())) text.push(lines[++i].slice(6));
            std[name] = text.join("\n").replace(/\n+$/, "");
        } else {
            std[name] = v === "true" ? true : v === "false" ? false : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v.replace(/^"(.*)"$/, "$1");
        }
    }
    return std;
}
const standards = configStandards(out.slice(0, out.indexOf("---*/")));
const settingCount = (out.slice(0, out.indexOf("---*/")).match(/^ {2}- name: /gm) || []).length;
if (Object.keys(standards).length !== settingCount) {
    console.error(`join: found a standard value for ${Object.keys(standards).length} of ${settingCount} settings in the header`);
    process.exit(1);
}
out = out.replace(STANDARDS_MARKER, () => JSON.stringify(standards));
const LITE_MARKER = "/*@NAIPHONE_LITE*/false";
if (out.split(LITE_MARKER).length !== 2) {
    console.error("join: expected the marker " + LITE_MARKER + " exactly once");
    process.exit(1);
}
if (LITE) {
    out = out.replace(LITE_MARKER, "true");
    out = out.replace(/^name: (.*)$/m, (_, n) => "name: " + n + " Lite");
    out = out.replace(/^description: /m, "description: NAIPhone Lite, the full phone without Lustron, Scrollr, Clickr and Bloomr. ");
}
if (/\r/.test(out)) {
    console.error("join: a part has CR line endings; the script uses LF only");
    process.exit(1);
}
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, out);
console.log(`joined ${order.filter(inBuild).length} parts${LITE ? " (Lite)" : ""} into ${path.relative(root, outFile)}`);
