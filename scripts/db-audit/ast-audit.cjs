// Static audit of Prisma usage via the TypeScript AST. Read-only.
// usage: node ast-audit.cjs <srcDir> <typescriptModulePath>
const fs = require('fs');
const path = require('path');
const [, , srcDir, tsPath] = process.argv;
const ts = require(tsPath);

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.ts$/.test(e.name) && !/\.(spec|e2e-spec|d)\.ts$/.test(e.name)) files.push(p);
  }
})(srcDir);

const READ = new Set(['findMany', 'findFirst', 'findUnique', 'findUniqueOrThrow', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy']);
const WRITE = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']);
const res = { unboundedFindMany: [], loopQueries: [], txs: [], rawLocks: [], advisory: [], serializable: [], includeDeep: [] };

function rel(f) { return path.relative(srcDir, f).replace(/\\/g, '/'); }
function lineOf(sf, n) { return sf.getLineAndCharacterOfPosition(n.getStart()).line + 1; }
function isPrismaCall(node) {
  // x.<model>.<method>(...) where x text matches prisma|tx|this.prisma|client
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
  const method = node.expression.name.text;
  const target = node.expression.expression;
  if (!ts.isPropertyAccessExpression(target)) return null;
  const root = target.expression.getText();
  if (!/(^|\.)(prisma|tx|client|db|repo)$|^tx$|^prisma$/.test(root)) return null;
  return { model: target.name.text, method, root };
}
function argText(node) { return node.arguments[0] ? node.arguments[0].getText() : ''; }
function depthOfInclude(text) { let m = 0, d = 0, inInc = false; const re = /include\s*:\s*\{|select\s*:\s*\{|\{|\}/g; const st = []; let x; while ((x = re.exec(text))) { if (/include|select/.test(x[0])) { st.push(1); d++; m = Math.max(m, d); } else if (x[0] === '{') st.push(0); else { const p = st.pop(); if (p === 1) d--; } } return m; }

for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true);
  const loopStack = [];
  function visit(n) {
    const isLoop = ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n);
    const isCbLoop = ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ['map', 'forEach', 'flatMap', 'reduce'].includes(n.expression.name.text) && n.arguments[0] && (ts.isArrowFunction(n.arguments[0]) || ts.isFunctionExpression(n.arguments[0]));
    if (isLoop) loopStack.push('loop');
    if (isCbLoop) loopStack.push(n.expression.name.text);
    const pc = isPrismaCall(n);
    if (pc) {
      const a = argText(n);
      if (pc.method === 'findMany' && !/\btake\s*:|\bcursor\s*:/.test(a)) res.unboundedFindMany.push({ f: rel(f), l: lineOf(sf, n), model: pc.model, hasWhere: /\bwhere\s*:/.test(a), a: a.length > 0 });
      if (loopStack.length && (READ.has(pc.method) || WRITE.has(pc.method))) res.loopQueries.push({ f: rel(f), l: lineOf(sf, n), call: `${pc.model}.${pc.method}`, ctx: loopStack[loopStack.length - 1], write: WRITE.has(pc.method) });
      if (['findMany', 'findFirst', 'findUnique'].includes(pc.method)) { const d = depthOfInclude(a); if (d >= 3) res.includeDeep.push({ f: rel(f), l: lineOf(sf, n), call: `${pc.model}.${pc.method}`, depth: d }); }
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === '$transaction') {
      const txt = n.getText();
      const iso = (txt.match(/isolationLevel\s*:\s*([\w.'"]+)/) || [])[1] || null;
      const interactive = n.arguments[0] && (ts.isArrowFunction(n.arguments[0]) || ts.isFunctionExpression(n.arguments[0]));
      const to = (txt.match(/timeout\s*:\s*([\d_]+)/) || [])[1] || null;
      const mw = (txt.match(/maxWait\s*:\s*([\d_]+)/) || [])[1] || null;
      res.txs.push({ f: rel(f), l: lineOf(sf, n), iso, interactive: !!interactive, timeout: to, maxWait: mw, len: txt.split('\n').length });
    }
    if (ts.isTaggedTemplateExpression(n) || ts.isCallExpression(n)) {
      const t = n.getText();
      if (/\$queryRaw|\$executeRaw|\$queryRawUnsafe|\$executeRawUnsafe/.test(t.slice(0, 40))) {
        if (/FOR\s+(NO\s+KEY\s+)?UPDATE/i.test(t)) res.rawLocks.push({ f: rel(f), l: lineOf(sf, n), skipLocked: /SKIP\s+LOCKED/i.test(t), nowait: /NOWAIT/i.test(t), t: t.replace(/\s+/g, ' ').slice(0, 140) });
        if (/pg_(try_)?advisory/i.test(t)) res.advisory.push({ f: rel(f), l: lineOf(sf, n), t: t.replace(/\s+/g, ' ').slice(0, 120) });
      }
    }
    ts.forEachChild(n, visit);
    if (isLoop) loopStack.pop();
    if (isCbLoop) loopStack.pop();
  }
  visit(sf);
}
fs.writeFileSync(process.argv[4] || 'ast-audit.json', JSON.stringify(res, null, 1));
console.log(JSON.stringify({
  files: files.length,
  unboundedFindMany: res.unboundedFindMany.length,
  unboundedWithoutWhere: res.unboundedFindMany.filter((x) => !x.hasWhere).length,
  loopQueries: res.loopQueries.length,
  loopWrites: res.loopQueries.filter((x) => x.write).length,
  transactions: res.txs.length,
  interactive: res.txs.filter((x) => x.interactive).length,
  withIsolation: res.txs.filter((x) => x.iso).length,
  withTimeout: res.txs.filter((x) => x.timeout).length,
  rawForUpdate: res.rawLocks.length,
  advisory: res.advisory.length,
  deepInclude: res.includeDeep.length,
}, null, 1));
