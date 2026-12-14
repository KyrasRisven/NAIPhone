// Splits one whole main-script file into parts: src/<theme>/<subtheme>.ts,
// plus src/order.txt, which tools/join.js reads to put them back together.
// The repo already holds the parts, so this is only for a whole file that
// came from somewhere else (an old copy, a joined dist file).
//
// Usage: node tools/split.js <inFile> [outDir]   (default outDir: src)
//
// A part starts at each "// ====" section banner and at each "// ── Name ──"
// sub-banner at the left edge of a line, when the line before is not a
// comment. A sub-banner right under a section banner, with no code between,
// joins that section's part. A banner title "Theme: subtheme" gives
// <theme>/<subtheme>.ts. A title with no colon gives <theme>.ts. Text in
// (...) or [...] and version numbers stay out of the name.
const fs = require("fs");
const path = require("path");

const inPath = process.argv[2];
const outDir = process.argv[3] || path.join(__dirname, "..", "src");
if (!inPath) { console.error("usage: node tools/split.js <inFile> [outDir]"); process.exit(1); }
if (fs.existsSync(path.join(outDir, "order.txt"))) {
    console.error(`split: ${path.join(outDir, "order.txt")} already exists. Split into an empty folder.`);
    process.exit(1);
}

const text = fs.readFileSync(inPath, "utf8");
// Keep each line's own newline, so a join gives back the exact text.
const lines = text.match(/[^\n]*\n|[^\n]+$/g) || [];

function slug(s, max) {
    const words = s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
    return words.slice(0, max).join("-");
}

function pathFor(titleLine) {
    let t = titleLine.replace(/^\/\/\s*/, "");
    t = t.replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
    const m = t.match(/^([^:]{0,24}):\s+/);
    if (m && /^[\d.\s]+$/.test(m[1])) t = t.slice(m[0].length);
    t = t.replace(/\bv?\d+(\.\d+)+\+?/g, " ");
    const c = t.indexOf(":");
    const theme = slug(c === -1 ? t : t.slice(0, c), 4) || "section";
    const sub = c === -1 ? "" : slug(t.slice(c + 1), 6);
    return sub ? theme + "/" + sub + ".ts" : theme + ".ts";
}

function hasCode(part) {
    return part.lines.some(l => l.trim() !== "" && !l.trim().startsWith("//"));
}

const parts = [{ file: "core/header.ts", lines: [] }];
for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prev = i > 0 ? lines[i - 1] : "";
    if (line.startsWith("// ====") && !prev.startsWith("//")) {
        parts.push({ file: pathFor(lines[i + 1] || ""), lines: [] });
    } else if (line.startsWith("// ── ") && !prev.startsWith("//") && hasCode(parts[parts.length - 1])) {
        parts.push({ file: pathFor(line.replace(/[─]+/g, " ")), lines: [] });
    }
    parts[parts.length - 1].lines.push(line);
}

const seen = new Map();
for (const p of parts) {
    if (seen.has(p.file)) {
        console.error(`split: two parts get the name ${p.file}. Give one of the banners a different title.`);
        process.exit(1);
    }
    seen.set(p.file, true);
}

for (const p of parts) {
    const f = path.join(outDir, p.file);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, p.lines.join(""));
}
fs.writeFileSync(path.join(outDir, "order.txt"),
    "# The parts of the main script, in load order. tools/join.js joins them.\n" +
    "# Order matters for top-level const and let: code that runs at load must\n" +
    "# come after the values it reads.\n" +
    parts.map(p => p.file).join("\n") + "\n");
console.log(`wrote ${parts.length} parts and order.txt to ${outDir}`);
