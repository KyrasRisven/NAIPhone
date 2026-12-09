// NovelAI runs the script through a TypeScript-stripping step before QuickJS.
// That step glues "typeof(x)?.y" into "typeof_optionalChain(...)" when the
// space after a keyword is missing. This catches that, and any output that no
// longer parses. Exit code 1 on a problem.
const fs = require('fs'); const { transform } = require('sucrase');
let t = fs.readFileSync(process.argv[2], 'utf8'); t = t.slice(t.indexOf('---*/') + 5);
const out = transform(t, { transforms: ['typescript'] }).code;
const re = /\b(typeof|return|await|new|delete|void|throw|case|in|of|instanceof|yield|else|do)(_optionalChain|_nullishCoalesce|_asyncOptionalChain|_asyncNullishCoalesce)\b/g;
const hits = out.match(re) || [];
console.log('glued keywords:', hits.length, [...new Set(hits)].join(' '));
let ok = hits.length === 0;
try { new Function(out); console.log('transpiled output parses'); } catch (e) { console.log('PARSE ERROR', e.message); ok = false; }
process.exit(ok ? 0 : 1);
