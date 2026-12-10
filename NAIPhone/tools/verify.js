const ts = require('typescript'); const fs = require('fs');
const body = p => { const s = fs.readFileSync(p, 'utf8'); return s.slice(s.indexOf('---*/') + 5); };
const toJs = src => ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext, removeComments: true } }).outputText;
function tokens(p) {
  // Compiled first: what runs is the JavaScript, and types are erased there.
  const src = toJs(body(p));
  const sf = ts.createSourceFile('x.ts', src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const out = [];
  (function walk(n) {
    if (n.kind >= ts.SyntaxKind.FirstJSDocNode && n.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const kids = n.getChildren(sf);
    if (kids.length === 0) { if (n.kind !== ts.SyntaxKind.EndOfFileToken) out.push(n.kind + ":" + n.getText(sf)); return; }
    kids.forEach(walk);
  })(sf);
  return { out, diags: sf.parseDiagnostics.length };
}
const A = tokens(process.argv[2]), B = tokens(process.argv[3]);
// The printer adds a semicolon wherever the source relied on automatic
// insertion. Those are the only tokens it is allowed to add.
// ...and it drops trailing commas ("f(a, b,)" -> "f(a, b)"), which mean nothing.
const CLOSERS = new Set([ts.SyntaxKind.CloseParenToken, ts.SyntaxKind.CloseBracketToken,
                         ts.SyntaxKind.CloseBraceToken, ts.SyntaxKind.GreaterThanToken].map(String));
const strip = a => a.filter((t, i) => {
  if (t === ts.SyntaxKind.SemicolonToken + ":;") return false;
  if (t === ts.SyntaxKind.CommaToken + ":,") {
    let j = i + 1; while (j < a.length && a[j] === ts.SyntaxKind.SemicolonToken + ":;") j++;
    if (j < a.length && CLOSERS.has(a[j].split(":")[0])) return false;
  }
  return true;
});
const a = strip(A.out), b = strip(B.out);
let same = a.length === b.length;
let firstDiff = -1;
for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) { same = false; firstDiff = i; break; }
console.log("  tokens (excl. semicolons): original", a.length.toLocaleString(), " slim", b.length.toLocaleString());
console.log("  token streams identical  :", same);
if (firstDiff >= 0) console.log("   first diff:", a.slice(firstDiff, firstDiff+3), "vs", b.slice(firstDiff, firstDiff+3));
console.log("  semicolons added by printer:", (B.out.length - b.length) - (A.out.length - a.length));
console.log("  parse errors: original", A.diags, " slim", B.diags);
