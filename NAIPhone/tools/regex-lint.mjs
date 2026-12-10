import fs from "fs"; import { createRequire } from "module";
const ts = createRequire(import.meta.url)("typescript");
const src = fs.readFileSync(process.argv[2],"utf8");
const sf = ts.createSourceFile("b.ts", src, ts.ScriptTarget.ES2020, true);
let n=0,bad=0;
const check=(body,where)=>{ n++; const m=body.match(/\\[^\^$\\.*+?()[\]{}|\/dDsSwWbBnrtfvpPkuxc0-9]/g); if(m){bad++;console.log("RISKY unicode-mode escape "+[...new Set(m)].join(" ")+" in: "+where.slice(0,140));} };
(function walk(node){
  if (node.kind === ts.SyntaxKind.RegularExpressionLiteral){ const l=node.getText(sf); const i=l.lastIndexOf("/"); if (l.slice(i+1).includes("u")) check(l.slice(1,i), l); }
  if (node.kind === ts.SyntaxKind.NewExpression && node.expression.getText(sf)==="RegExp" && node.arguments && node.arguments.length===2){
    const f=node.arguments[1]; if ((ts.isStringLiteral(f)||ts.isNoSubstitutionTemplateLiteral(f)) && f.text.includes("u")){
      const a=node.arguments[0]; const parts=[]; (function strs(x){ if(ts.isStringLiteral(x)||ts.isNoSubstitutionTemplateLiteral(x)) parts.push(x.text); else if(ts.isTemplateExpression(x)){parts.push(x.head.text); x.templateSpans.forEach(s=>parts.push(s.literal.text));} ts.forEachChild(x,strs); })(a);
      check(parts.join(" "), node.getText(sf)); } }
  ts.forEachChild(node, walk); })(sf);
console.log(n+" unicode-mode regexes checked, "+bad+" risky");
