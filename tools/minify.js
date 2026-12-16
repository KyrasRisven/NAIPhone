// Makes the release file: the joined script with its types and comments taken
// out and the names inside functions shortened (esbuild).
//
// Usage: node tools/minify.js <in.naiscript> <out.naiscript>
//
// Top-level names (functions, constants and types declared at the top of the
// script) are kept as they are. esbuild does not rename them in a script that
// has no import or export, so an error from a player's copy still names the
// function it happened in, and tools/check.mjs checks that they are all there.
// Names inside functions become one or two letters, which is most of the saving.
//
// The /*--- ---*/ header is set aside first and put back unchanged, because
// NovelAI reads the script's name, version and settings from it.
const fs = require("fs");
const esbuild = require("esbuild");

const [, , inPath, outPath] = process.argv;
if (!inPath || !outPath) {
    console.error("usage: node tools/minify.js <in.naiscript> <out.naiscript>");
    process.exit(1);
}
const src = fs.readFileSync(inPath, "utf8");
const end = src.indexOf("---*/") + 5;
if (end < 5) { console.error("minify: no /*--- ---*/ header"); process.exit(1); }
const header = src.slice(0, end);
const body = src.slice(end);

const out = esbuild.transformSync(body, {
    loader: "ts",
    target: "es2020",          // what NovelAI's QuickJS runs
    charset: "utf8",           // keep emoji as they are, not as \u escapes
    legalComments: "none",
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: true
}).code;

fs.writeFileSync(outPath, header + "\n" + out);
const kb = (n) => (n / 1024).toFixed(0) + " KB";
console.log(`minified ${kb(Buffer.byteLength(src))} into ${kb(Buffer.byteLength(header) + 1 + Buffer.byteLength(out))}: ${outPath}`);
