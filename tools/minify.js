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

// The script says api.v1.ui.part about 2,000 times. Each becomes $_p, and the
// other api.v1.ui and api.v1 uses become $_u and $_v, set once at the top. They
// are the same objects, so every call behaves the same (methods still run on
// the same object). Saves about 30 KB. Only code is changed, never text in
// strings or comments, and never types.
const ts = require("typescript");
const ALIASES = [["api.v1.ui.part", "$_p"], ["api.v1.ui", "$_u"], ["api.v1", "$_v"]];
function aliasApi(code) {
    for (const [, short] of ALIASES) {
        if (new RegExp("(^|[^\\w$])\\" + short + "(?![\\w$])").test(code)) {
            console.error(`minify: the script already uses the name ${short}; pick another alias`);
            process.exit(1);
        }
    }
    const sf = ts.createSourceFile("b.ts", code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const edits = [];
    const visit = (node) => {
        if (ts.isTypeNode(node)) return;                      // types are dropped anyway
        if (ts.isPropertyAccessExpression(node)) {
            const text = node.getText(sf);
            const hit = ALIASES.find(([long]) => text === long);
            const isTarget = node.parent && ts.isBinaryExpression(node.parent) && node.parent.left === node
                && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
            if (hit && !isTarget) { edits.push([node.getStart(sf), node.getEnd(), hit[1]]); return; }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    edits.sort((a, b) => b[0] - a[0]);
    for (const [s, e, t] of edits) code = code.slice(0, s) + t + code.slice(e);
    return "const $_v = api.v1, $_u = $_v.ui, $_p = $_u.part;\n" + code;
}

// Repeated style objects become shared constants named $ + 1-2 characters
// (tools/share-styles.js). Then the api aliases, which use $_ names so the two
// never clash.
const { shareStyles } = require("./share-styles");
const out = esbuild.transformSync(aliasApi(shareStyles(body)), {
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
