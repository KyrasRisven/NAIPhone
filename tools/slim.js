// Strip comments and indentation from a naiscript without changing what it does.
// The /*--- ---*/ frontmatter is itself a comment, so it is set aside first.
const ts = require('typescript');
const fs = require('fs');
const [,, inPath, outPath] = process.argv;
const src = fs.readFileSync(inPath, 'utf8');
const end = src.indexOf('---*/') + 5;
const header = src.slice(0, end);
const body = src.slice(end);

// 1. Comments: re-print the AST. The printer is faithful by construction.
const sf = ts.createSourceFile('b.ts', body, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
const printed = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed }).printFile(sf);

// 2. Indentation: protect every string, template and regex literal, found from
//    the parsed tree — so a line that STARTS inside one keeps its spaces.
const sf2 = ts.createSourceFile('p.ts', printed, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
const protect = [];
(function walk(node) {
  const k = node.kind;
  if (k === ts.SyntaxKind.StringLiteral || k === ts.SyntaxKind.NoSubstitutionTemplateLiteral ||
      k === ts.SyntaxKind.TemplateExpression || k === ts.SyntaxKind.RegularExpressionLiteral) {
    protect.push([node.getStart(sf2), node.end]);
    if (k !== ts.SyntaxKind.TemplateExpression) return;
  }
  ts.forEachChild(node, walk);
})(sf2);
protect.sort((a, b) => a[0] - b[0]);
const inside = (pos) => {
  let lo = 0, hi = protect.length - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1; const [a, b] = protect[m];
    if (pos <= a) hi = m - 1; else if (pos >= b) lo = m + 1; else return true; }
  return false;
};
let out = '', pos = 0;
for (const line of printed.split('\n')) {
  out += inside(pos) ? line + '\n' : line.replace(/^[ \t]+/, '') + '\n';
  pos += line.length + 1;
}
out = out.replace(/\n{2,}/g, '\n');

// 3. Spaces between tokens (added for the 2 MB script limit). A space outside
//    every literal goes unless both neighbours are word characters, both are
//    operator characters (so "a - -b" or "x / /re/" never merge), or it stands
//    between a digit and a dot. verify2.js checks the token stream afterwards.
{
  const sf3 = ts.createSourceFile('q.ts', out, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const prot = [];
  (function walk(node) {
    const k = node.kind;
    if (k === ts.SyntaxKind.StringLiteral || k === ts.SyntaxKind.NoSubstitutionTemplateLiteral ||
        k === ts.SyntaxKind.TemplateExpression || k === ts.SyntaxKind.RegularExpressionLiteral ||
        k === ts.SyntaxKind.JsxText) {
      prot.push([node.getStart(sf3), node.end]);
      return;
    }
    ts.forEachChild(node, walk);
  })(sf3);
  prot.sort((a, b) => a[0] - b[0]);
  const WORD = /[A-Za-z0-9_$\u0080-\uFFFF]/;
  const KEYWORDS = new Set(['typeof','return','await','new','delete','void','throw','case','in','of','instanceof','yield','else','do','async','as','satisfies','keyof','extends','import','export','default','const','let','var','function','class']);
  const OP = /[+\-*\/%&|^!<>=?.:~]/;
  let res = '', pi = 0, curWord = '', curProp = false;
  for (let i = 0; i < out.length; i++) {
    while (pi < prot.length && prot[pi][1] <= i) pi++;
    const ch = out[i];
    if (ch === ' ' && !(pi < prot.length && prot[pi][0] <= i && i < prot[pi][1])) {
      const L = res.length ? res[res.length - 1] : '\n';
      const R = i + 1 < out.length ? out[i + 1] : '\n';
      if (R === ' ') continue;   // runs of spaces: decide at the last one
      // 9.0.2: a keyword keeps its space ("typeof (x)?.y", "return (a)"). NovelAI's
      // TypeScript step glued "typeof(x)?.y" into "typeof_optionalChain(...)".
      const lw = WORD.test(L) && !curProp ? curWord : '';
      const keep = (WORD.test(L) && WORD.test(R)) || (OP.test(L) && OP.test(R)) ||
                   (!!lw && KEYWORDS.has(lw)) ||
                   (/[0-9]/.test(L) && R === '.') || L === '\n' || R === '\n';
      if (!keep) continue;
    }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      if (curWord === '') curProp = res.length > 0 && res[res.length - 1] === '.';
      curWord += ch;
    } else { curWord = ''; curProp = false; }
    res += ch;
  }
  out = res;
}

// 4. Shared style objects (9.1.9, for the 2 MB script limit). Many `style: {...}`
//    objects repeat, whole or in part. Each repeated one moves into a shared
//    const at the top of the body, named `$` + 1-2 characters:
//    - a whole object that holds only fixed values becomes `style:$a`;
//    - a run of fixed-value properties that sits side by side in several
//      objects becomes `...$b` in the same place, so key order (shorthand
//      before longhand, later keys win) stays exactly the same.
//    Only `style:` literals change, never a style object kept in a variable,
//    because code may write into those. verify.js expands the names back.
out = shareStyles(out);
fs.mkdirSync(require('path').dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, header + '\n' + out);

function shareStyles(text) {
  const sf = ts.createSourceFile('s.ts', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const used = new Set(); const objs = [];
  const isLit = (p) => ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) &&
    (ts.isStringLiteral(p.initializer) || ts.isNumericLiteral(p.initializer) ||
     ts.isNoSubstitutionTemplateLiteral(p.initializer) ||
     (ts.isPrefixUnaryExpression(p.initializer) && ts.isNumericLiteral(p.initializer.operand)));
  (function walk(n) {
    if (ts.isIdentifier(n)) used.add(n.text);
    if (ts.isPropertyAssignment(n) && !ts.isComputedPropertyName(n.name) && n.name.text === 'style' &&
        ts.isObjectLiteralExpression(n.initializer)) {
      const o = n.initializer;
      objs.push({ start: o.getStart(sf), end: o.end, text: o.getText(sf),
        props: o.properties.map(p => ({ t: p.getText(sf), lit: isLit(p) })) });
    }
    ts.forEachChild(n, walk);
  })(sf);
  for (const u of used) if (/^\$[0-9A-Za-z]{1,2}$/.test(u)) throw new Error('slim: name ' + u + ' is taken, shared styles need it');

  const len = (s) => Buffer.byteLength(s);
  const L = 3;           // planned name length, for the cost estimate only
  const shared = [];     // { body: "{...}", uses }
  // A. Whole objects that hold only fixed values, by their exact text.
  const whole = new Map();
  for (const o of objs) if (o.props.length && o.props.every(p => p.lit)) whole.set(o.text, (whole.get(o.text) || 0) + 1);
  const wholeId = new Map();
  for (const [t, n] of whole) if (n >= 2 && n * (len(t) - L) - (L + len(t) + 2) > 0) {
    wholeId.set(t, shared.length); shared.push({ body: t, uses: n });
  }
  for (const o of objs) if (wholeId.has(o.text)) { o.props = [{ t: '\0' + wholeId.get(o.text), lit: false }]; o.changed = true; }
  // B. Runs of side-by-side fixed-value properties, chosen greedily by bytes saved.
  for (;;) {
    const cnt = new Map();
    for (const o of objs) {
      const seen = new Set(); const p = o.props;
      for (let i = 0; i < p.length; i++) {
        if (!p[i].lit) continue;
        let key = p[i].t;
        for (let j = i + 1; j < p.length && p[j].lit; j++) {
          key += ',' + p[j].t;
          if (!seen.has(key)) { seen.add(key); cnt.set(key, (cnt.get(key) || 0) + 1); }
        }
      }
    }
    let best = null, bestS = 8;
    for (const [k, n] of cnt) {
      if (n < 2) continue;
      const s = n * (len(k) - (3 + L)) - (L + len(k) + 4);
      if (s > bestS) { bestS = s; best = k; }
    }
    if (!best) break;
    const id = shared.length; let uses = 0;
    for (const o of objs) {
      const p = o.props;
      for (let i = 0; i < p.length; i++) {
        if (!p[i].lit) continue;
        let key = p[i].t, j = i;
        while (key !== best && key.length < best.length && j + 1 < p.length && p[j + 1].lit) key += ',' + p[++j].t;
        if (key === best) { p.splice(i, j - i + 1, { t: '\0' + id, lit: false, spread: true }); o.changed = true; uses++; break; }
      }
    }
    shared.push({ body: '{' + best + '}', uses });
  }
  if (!shared.length) return text;
  // Shortest names for the most used objects.
  const CH = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const names = []; for (const a of CH) names.push('$' + a); for (const a of CH) for (const b of CH) names.push('$' + a + b);
  const order = shared.map((s, i) => i).sort((a, b) => shared[b].uses - shared[a].uses);
  const nameOf = []; order.forEach((id, r) => { nameOf[id] = names[r]; });
  // Shared bodies can hold names of earlier runs only through B, which never
  // matches a '\0' placeholder, so every body is plain text.
  const edits = objs.filter(o => o.changed).sort((a, b) => b.start - a.start);
  let res = text;
  for (const o of edits) {
    const p = o.props;
    const rep = p.length === 1 && p[0].t[0] === '\0'
      ? nameOf[+p[0].t.slice(1)]
      : '{' + p.map(x => x.t[0] === '\0' ? '...' + nameOf[+x.t.slice(1)] : x.t).join(',') + '}';
    res = res.slice(0, o.start) + rep + res.slice(o.end);
  }
  const decl = 'const ' + shared.map((s, id) => nameOf[id] + '=' + s.body).join(',') + ';';
  return decl + '\n' + res;
}
