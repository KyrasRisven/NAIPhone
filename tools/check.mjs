// Release gate: build dist/, then check it. Run with `npm run check`.
import fs from "fs"; import { execFileSync } from "child_process"; import path from "path"; import { fileURLToPath } from "url";
// 9.1.6: fileURLToPath, so the root is right on Windows too (a URL pathname starts with "/C:").
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// The source is the parts in src/, joined in the order of src/order.txt.
const src = path.join(root, "dist/NAIPhone.full.naiscript"), dist = path.join(root, "dist/NAIPhone.naiscript");
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, encoding: "utf8", stdio: opts.quiet ? "pipe" : "inherit", ...opts });
let failed = false; const fail = (m) => { console.log("FAIL: " + m); failed = true; };
fs.mkdirSync(path.join(root, "dist"), { recursive: true });

// 0. Every part is listed once in src/order.txt, and the parts join.
try { process.stdout.write(run("node", ["tools/join.js", src], { quiet: true })); }
catch (e) { process.stdout.write(String(e.stderr || e.stdout || "")); console.log("FAIL: parts do not join\n\nCHECKS FAILED"); process.exit(1); }
run("node", ["tools/slim.js", src, dist], { quiet: true });

// 1. The built file must be the same program as the source.
const v = run("node", ["tools/verify.js", src, dist], { quiet: true }); process.stdout.write(v);
if (!/token streams identical\s*:\s*true/.test(v)) fail("build is not the same program as the source");

// 2. Header YAML: the parts NovelAI reads.
const s = fs.readFileSync(src, "utf8"); const hdr = s.slice(5, s.indexOf("---*/"));
const ver = (hdr.match(/^version:\s*(\S+)/m) || [])[1], sv = (s.match(/const SCRIPT_VERSION = "([^"]+)"/) || [])[1];
console.log(`header version ${ver}, SCRIPT_VERSION ${sv}`);
if (!ver || ver !== sv) fail("header version and SCRIPT_VERSION differ");

// 3. Types (NovelAI's api globals are not declared here, so those errors are ignored).
fs.writeFileSync(path.join(root, "dist/body.ts"), s.slice(s.indexOf("---*/") + 5));
// 9.1.6: run tsc through node. On Windows, "npx" cannot start without a shell, and the error
// left tsc empty, so the check counted 0 type errors without a type check.
let tsc = ""; try { tsc = run("node", [path.join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "--target", "es2020", "--lib", "es2020", "--skipLibCheck", "--strict", "false", "--noImplicitAny", "false", "dist/body.ts"], { quiet: true }); } catch (e) { tsc = String(e.stdout || ""); if (!tsc) fail("tsc did not run: " + e.message); }
const errs = tsc.split("\n").filter(l => /error TS/.test(l) && !/TS2550|WindowOptions/.test(l) && !/TS2304.*'(api|UIPart|IconId|Message|GenerationParams|OnBeforeContextBuild)'/.test(l));
console.log(`type errors: ${errs.length}`); errs.slice(0, 20).forEach(l => console.log("  " + l)); if (errs.length) fail("type errors");

// 4. QuickJS rejects some escapes in u-flag regexes.
const d = fs.readFileSync(dist, "utf8"); fs.writeFileSync(path.join(root, "dist/slimbody.ts"), d.slice(d.indexOf("---*/") + 5));
const rl = run("node", ["tools/regex-lint.mjs", "dist/slimbody.ts"], { quiet: true }); process.stdout.write(rl);
if (!/, 0 risky/.test(rl)) fail("risky regexes");

// 5. NovelAI's TypeScript step.
try { process.stdout.write(run("node", ["tools/check-transpile.js", dist], { quiet: true })); } catch (e) { process.stdout.write(String(e.stdout || "")); fail("transpile check"); }

// 6. NovelAI's 2 MB script limit (2 MiB).
const size = fs.statSync(dist).size, LIMIT = 2 * 1024 * 1024;
console.log(`size ${(size / 1048576).toFixed(3)} MB of 2 MB (${LIMIT - size} bytes left)`);
if (size > LIMIT) fail("over the 2 MB limit"); else if (size > LIMIT * 0.95) console.log("WARNING: within 5% of the limit");

console.log(failed ? "\nCHECKS FAILED" : "\nall checks passed");
process.exit(failed ? 1 : 0);
