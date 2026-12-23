// Release gate: build dist/, then check it. Run with `npm run check`.
import fs from "fs"; import { execFileSync } from "child_process"; import path from "path"; import { fileURLToPath } from "url"; import { createRequire } from "module";
const require = createRequire(import.meta.url);
// 9.1.6: fileURLToPath, so the root is right on Windows too (a URL pathname starts with "/C:").
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// The source is the parts in src/, joined in the order of src/order.txt.
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, encoding: "utf8", stdio: opts.quiet ? "pipe" : "inherit", ...opts });
let failed = false; const fail = (m) => { console.log("FAIL: " + m); failed = true; };

fs.mkdirSync(path.join(root, "dist"), { recursive: true });

// Steps 0 to 6 run for each build: the full NAIPhone, then NAIPhone Lite
// (tools/join.js --lite, the full script without Lustron, Scrollr, Clickr and Bloomr).
function checkBuild(label, lite) {
    const tag = lite ? "lite-" : "";
    const src = path.join(root, lite ? "dist/NAIPhone-Lite.full.naiscript" : "dist/NAIPhone.full.naiscript");
    const dist = path.join(root, lite ? "dist/NAIPhone-Lite.naiscript" : "dist/NAIPhone.naiscript");
    console.log(`\n== ${label}`);
    // 0. Every part is listed once in src/order.txt, and the parts join.
    try { process.stdout.write(run("node", ["tools/join.js", src, ...(lite ? ["--lite"] : [])], { quiet: true })); }
    catch (e) { process.stdout.write(String(e.stderr || e.stdout || "")); console.log("FAIL: parts do not join\n\nCHECKS FAILED"); process.exit(1); }
    process.stdout.write(run("node", ["tools/minify.js", src, dist], { quiet: true }));

    // 1. The release file keeps the header as it is and every top-level name
    //    (tools/minify.js shortens only the names inside functions).
    {
        const full = fs.readFileSync(src, "utf8"), min = fs.readFileSync(dist, "utf8");
        const cut = (t) => t.indexOf("---*/") + 5;
        if (full.slice(0, cut(full)) !== min.slice(0, cut(min))) fail("the release file's header differs from the source");
        const ts = require("typescript");
        const topNames = (code, kind) => {
            const sf = ts.createSourceFile("x." + kind, code, ts.ScriptTarget.ES2022, false, kind === "ts" ? ts.ScriptKind.TS : ts.ScriptKind.JS);
            const names = new Set();
            for (const st of sf.statements) {
                if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) names.add(st.name.text);
                else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) names.add(d.name.text);
            }
            return names;
        };
        const want = topNames(full.slice(cut(full)), "ts"), have = topNames(min.slice(cut(min)), "js");
        const missing = [...want].filter(n => !have.has(n));
        console.log(`top-level names: ${want.size} in the source, ${missing.length} missing from the release file`);
        if (missing.length) { fail("top-level names missing after minify: " + missing.slice(0, 10).join(", ")); }
    }

    // 2. Header YAML: the parts NovelAI reads.
    const s = fs.readFileSync(src, "utf8"); const hdr = s.slice(5, s.indexOf("---*/"));
    const ver = (hdr.match(/^version:\s*(\S+)/m) || [])[1], sv = (s.match(/const SCRIPT_VERSION = "([^"]+)"/) || [])[1];
    console.log(`header version ${ver}, SCRIPT_VERSION ${sv}`);
    if (!ver || ver !== sv) fail("header version and SCRIPT_VERSION differ");

    // 3. Types (NovelAI's api globals are not declared here, so those errors are ignored).
    fs.writeFileSync(path.join(root, `dist/${tag}body.ts`), s.slice(s.indexOf("---*/") + 5));
    // 9.1.6: run tsc through node. On Windows, "npx" cannot start without a shell, and the error
    // left tsc empty, so the check counted 0 type errors without a type check.
    let tsc = ""; try { tsc = run("node", [path.join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "--target", "es2020", "--lib", "es2020", "--skipLibCheck", "--strict", "false", "--noImplicitAny", "false", `dist/${tag}body.ts`], { quiet: true }); } catch (e) { tsc = String(e.stdout || ""); if (!tsc) fail("tsc did not run: " + e.message); }
    const errs = tsc.split("\n").filter(l => /error TS/.test(l) && !/TS2550|WindowOptions/.test(l) && !/TS2304.*'(api|UIPart|IconId|Message|GenerationParams|OnBeforeContextBuild)'/.test(l));
    console.log(`type errors: ${errs.length}`); errs.slice(0, 20).forEach(l => console.log("  " + l)); if (errs.length) fail("type errors");

    // 4. QuickJS rejects some escapes in u-flag regexes.
    const d = fs.readFileSync(dist, "utf8"); fs.writeFileSync(path.join(root, `dist/${tag}slimbody.ts`), d.slice(d.indexOf("---*/") + 5));
    const rl = run("node", ["tools/regex-lint.mjs", `dist/${tag}slimbody.ts`], { quiet: true }); process.stdout.write(rl);
    if (!/, 0 risky/.test(rl)) fail("risky regexes");

    // 5. NovelAI's TypeScript step.
    try { process.stdout.write(run("node", ["tools/check-transpile.js", dist], { quiet: true })); } catch (e) { process.stdout.write(String(e.stdout || "")); fail("transpile check"); }

    // 6. NovelAI's 2 MB script limit (2 MiB).
    const size = fs.statSync(dist).size, LIMIT = 2 * 1024 * 1024;
    console.log(`size ${(size / 1048576).toFixed(3)} MB of 2 MB (${LIMIT - size} bytes left)`);
    if (size > LIMIT) fail("over the 2 MB limit"); else if (size > LIMIT * 0.95) console.log("WARNING: within 5% of the limit");
}
checkBuild("NAIPhone", false);
checkBuild("NAIPhone Lite", true);

// 7. The App Store list (apps/apps.json) names real files at their real versions.
//    Each app's header version must match, and so must the version it reports
//    to the phone (its manifest), or the App Store would offer a false update.
try {
    const cat = JSON.parse(fs.readFileSync(path.join(root, "apps/apps.json"), "utf8"));
    for (const a of cat.apps || []) {
        const f = path.join(root, a.file || "");
        if (!a.file || !fs.existsSync(f)) { fail(`apps.json: ${a.id} names a missing file ${a.file}`); continue; }
        const t = fs.readFileSync(f, "utf8");
        const hv = (t.slice(0, 4000).match(/^version:\s*(\S+)/m) || [])[1];
        if (hv !== a.version) fail(`apps.json: ${a.id} is ${a.version} but ${a.file} says version ${hv}`);
        const mv = (t.match(/\b(?:APP|DRESSR)_VERSION\s*=\s*"([^"]+)"/) || t.match(/^\s*version:\s*"([^"]+)",\s*$/m) || [])[1];
        if (mv && mv !== a.version) fail(`apps.json: ${a.id} is ${a.version} but its manifest reports ${mv}`);
    }
    // needsNaiphone (optional): the lowest NAIPhone version that the app works with.
    // The bridge and the App Store warn a player who has an older one.
    for (const a of cat.apps || []) {
        if (a.needsNaiphone !== undefined && !/^\d+\.\d+\.\d+$/.test(a.needsNaiphone)) fail(`apps.json: needsNaiphone of ${a.id} must look like "9.1.11"`);
        if (a.lorebookDoc !== undefined && !fs.existsSync(path.join(root, a.lorebookDoc))) fail(`apps.json: ${a.id} names a missing lorebookDoc ${a.lorebookDoc}`);
    }
    // The "Draft release" workflow can release each app of the list.
    const wf = fs.readFileSync(path.join(root, ".github/workflows/draft-release.yml"), "utf8");
    const choices = ((wf.match(/\n +options:\n((?: +- .+\n)+)/) || [])[1] || "").split("\n").map(l => l.replace(/^ +- /, "").trim()).filter(l => l && l !== "full release");
    const ids = (cat.apps || []).map(a => a.id);
    if ([...choices].sort().join() !== [...ids].sort().join()) fail(`draft-release.yml offers the apps ${choices.join(", ") || "(none)"}, but apps.json lists ${ids.join(", ")}`);
    console.log(`app list: ${(cat.apps || []).length} apps`);
} catch (e) { fail("apps/apps.json: " + e.message); }

// 8. Generated combined lorebook docs match their source specs.
try {
    process.stdout.write(run("node", ["tools/join-lorebook-docs.mjs", "--check"], { quiet: true }));
} catch (e) {
    process.stdout.write(String(e.stdout || "") + String(e.stderr || ""));
    fail("combined lorebook docs are out of date (run: node tools/join-lorebook-docs.mjs)");
}

// 9. Mobile multi-app packs build cleanly, stay QuickJS-safe, and fit under 2 MB.
try {
    console.log("\n== Mobile Multi-App Packs");
    process.stdout.write(run("node", ["tools/pack-apps.mjs"], { quiet: true }));
    const packsCat = JSON.parse(fs.readFileSync(path.join(root, "apps/packs.json"), "utf8"));
    const LIMIT = 2 * 1024 * 1024;
    for (const p of packsCat.packs || []) {
        const pf = path.join(root, p.file);
        const body = fs.readFileSync(pf, "utf8");
        const tmpBody = path.join(root, `dist/pack-${p.id}-body.ts`);
        fs.writeFileSync(tmpBody, body.slice(body.indexOf("---*/") + 5));
        const rl = run("node", ["tools/regex-lint.mjs", `dist/pack-${p.id}-body.ts`], { quiet: true });
        if (!/, 0 risky/.test(rl)) fail(`pack ${p.id}: risky regexes (${rl.trim()})`);
        try { run("node", ["tools/check-transpile.js", pf], { quiet: true }); }
        catch (e) { fail(`pack ${p.id}: transpile check failed (${String(e.stdout || e.stderr || e.message).trim()})`); }
        const size = fs.statSync(pf).size;
        if (size > LIMIT) fail(`pack ${p.id}: over 2 MB limit (${size} bytes)`);
        console.log(`  ${p.id}: ${(size / 1024).toFixed(1)} KB (${((size / LIMIT) * 100).toFixed(1)}% of 2 MB) OK`);
    }
} catch (e) { fail("mobile packs: " + e.message); }

console.log(failed ? "\nCHECKS FAILED" : "\nall checks passed");
process.exit(failed ? 1 : 0);
