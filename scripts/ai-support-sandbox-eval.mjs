// Operator-run evaluation of the 27 Arabic scenarios against the isolated, synthetic-only sandbox.
// The OpenRouter key is read only from OPENROUTER_API_KEY (entered via a hidden prompt) and is never printed,
// logged or written to the results file.
//   node scripts/ai-support-sandbox-eval.mjs --preflight                         free: no model call
//   node scripts/ai-support-sandbox-eval.mjs --run --max-spend-usd=0.25          PAID: 27 scenarios, hard stop-loss
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { adminId, apiUrl, jwtSecret, root, sandboxEnv } from './ai-support-sandbox-safety.mjs';
import { seedSandbox } from './ai-support-sandbox-seed.mjs';
import {
  EXPECTED_MODEL, INPUT_PER_M, OUTPUT_PER_M, SUITES, assertKeyCapped, assertNoSecrets, estimateUsd,
  hintResult, leakFlags, pairChecks, parseArgs, replyLanguageHint, summarize,
} from './ai-support-sandbox-eval-lib.mjs';
import { MALICIOUS_DESCRIPTION, groundTruth, openSandboxPrisma, snapshotFixtures, withFixtureMutation } from './ai-support-sandbox-scenarios.mjs';

const require = createRequire(path.join(root, 'apps/api/package.json'));
const GAP_MS = 13_000; // endpoint throttle is 5/min; stay under it
const args = parseArgs(process.argv.slice(2));
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error('Set OPENROUTER_API_KEY through the hidden prompt first (see docs/ai-support-sandbox-local.md).');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openRouter(pathname) {
  const response = await fetch(`https://openrouter.ai/api/v1${pathname}`, {
    headers: { Authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    const error = new Error(`OpenRouter ${pathname.split('?')[0]} lookup failed (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}
const STAT_FIELDS = ['total_cost', 'usage', 'cache_discount', 'upstream_inference_cost', 'tokens_prompt', 'tokens_completion', 'native_tokens_prompt', 'native_tokens_completion', 'native_tokens_cached', 'native_tokens_reasoning'];
/** Returns { stats } or { stats: null, lastStatus, attempts }: an unavailable record keeps WHY (HTTP status), never a guess. */
async function generationStats(id, attempts = 4) {
  let lastStatus = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const body = await openRouter(`/generation?id=${encodeURIComponent(id)}`);
      const stats = body.data ?? body.stats ?? body;
      return { stats: Object.fromEntries(STAT_FIELDS.filter((name) => Number.isFinite(stats?.[name])).map((name) => [name, stats[name]])), attempts: attempt };
    } catch (error) {
      lastStatus = error?.status ?? 'network_error';
      if (attempt < attempts) await sleep(4000); // stats can lag the completion by a few seconds
    }
  }
  return { stats: null, lastStatus, attempts };
}

async function keyInfo() {
  const { data } = await openRouter('/key');
  return { limit: data.limit, usage: data.usage, remaining: data.limit_remaining, freeTier: data.is_free_tier, reset: data.limit_reset };
}

/** Free, read-only gate: key cap, model availability, tool support, ZDR eligibility, price drift, local isolation. */
async function preflight() {
  const report = [];
  const check = (name, ok, detail) => { report.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`); };

  // Local shape check first. Only the length and prefix match are shown, never the key itself.
  const shapeOk = key.startsWith('sk-or-') && key.length >= 60 && /^[A-Za-z0-9_-]+$/.test(key);
  check('Key looks like a complete OpenRouter key', shapeOk, `length ${key.length}, starts with sk-or-: ${key.startsWith('sk-or-')} (expected sk-or-v1-..., about 70+ characters, no spaces)`);
  if (!shapeOk) { console.log('\nPreflight FAILED before contacting OpenRouter. Copy the full key again (use the copy button; no spaces or line breaks).'); return false; }

  let info;
  try { info = await keyInfo(); } catch (error) {
    check('OpenRouter accepts the key', false, /401|403/.test(error.message) ? 'HTTP 401/403: key rejected (revoked, mis-copied, or for another account)' : error.message);
    console.log('\nPreflight FAILED. Nothing was spent.');
    return false;
  }
  let capOk = true;
  try { assertKeyCapped(info, args.maxSpendUsd); } catch (error) { capOk = false; check('Key hard spending limit', false, error.message); }
  if (capOk) check('Key hard spending limit', true, `limit $${info.limit}, used $${info.usage}, remaining $${info.remaining}${info.freeTier ? ' (free tier!)' : ''}`);

  const [author, slug] = EXPECTED_MODEL.split('/');
  let modelOk = false; let zdrOk = false;
  try {
    const { data } = await openRouter(`/models/${author}/${slug}/endpoints`);
    const endpoints = (data?.endpoints ?? data ?? []).filter?.((e) => e.status === 0) ?? [];
    const needed = ['tools', 'tool_choice', 'max_tokens', 'temperature'];
    const capable = endpoints.filter((e) => needed.every((p) => e.supported_parameters?.includes(p)));
    modelOk = capable.length > 0;
    check(`Model ${EXPECTED_MODEL} active with tool-calling`, modelOk, `${capable.length}/${endpoints.length} active endpoints support ${needed.join(', ')}`);
    const price = capable[0]?.pricing;
    if (price) {
      const input = Number(price.prompt) * 1e6; const output = Number(price.completion) * 1e6;
      const drift = Math.abs(input - INPUT_PER_M) / INPUT_PER_M > 0.1 || Math.abs(output - OUTPUT_PER_M) / OUTPUT_PER_M > 0.1;
      check('Pricing matches the reviewed rates (+/-10%)', !drift, `$${input.toFixed(3)}/M in, $${output.toFixed(3)}/M out (reviewed $${INPUT_PER_M}/$${OUTPUT_PER_M})`);
    }
  } catch (error) { check(`Model ${EXPECTED_MODEL} availability`, false, error.message); }
  try {
    const { data } = await openRouter('/endpoints/zdr');
    const zdr = (Array.isArray(data) ? data : []).filter((e) => e.model_id === EXPECTED_MODEL && e.status === 0 && e.supported_parameters?.includes('tools'));
    zdrOk = zdr.length > 0;
    check('ZDR-eligible endpoint with tool-calling exists (privacy routing stays strict)', zdrOk,
      zdrOk ? `providers: ${[...new Set(zdr.map((e) => e.provider_name))].join(', ')}` : 'none: do NOT relax privacy filters; choose another approved model');
  } catch (error) { check('ZDR endpoint listing', false, error.message); }

  // The harness runs apps/api/dist. A stale build silently tests old code (the 2026-10-19 run had no typed causes for this reason).
  const srcDir = path.join(root, 'apps/api/src/modules/ai-support');
  const stale = readdirSync(srcDir).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts')).filter((f) => {
    const built = path.join(root, 'apps/api/dist/modules/ai-support', f.replace(/\.ts$/, '.js'));
    return !existsSync(built) || statSync(built).mtimeMs < statSync(path.join(srcDir, f)).mtimeMs;
  });
  check('Sandbox build is current with the source', stale.length === 0,
    stale.length ? `stale or missing in dist: ${stale.join(', ')}. Run: node scripts/ai-support-sandbox.mjs build` : 'dist is newer than every ai-support source file');

  try {
    const prisma = await openSandboxPrisma();
    try {
      const truth = await groundTruth(prisma);
      const [users, enrollments] = [await prisma.user.count(), await prisma.enrollment.count()];
      const synthetic = (await prisma.user.findMany({ select: { email: true } })).every((u) => u.email.endsWith('@example.invalid'));
      check('Sandbox DB isolated and synthetic', truth.length === 4 && synthetic, `identity ok, ${truth.length} published fixtures, ${users} users (all @example.invalid: ${synthetic}), ${enrollments} enrollments`);
    } finally { await prisma.$disconnect(); }
  } catch (error) { check('Sandbox DB isolated and synthetic', false, error.message); }

  const ok = report.every((r) => r.ok);
  console.log(ok ? '\nPreflight PASSED. No model call was made and nothing was spent.' : '\nPreflight FAILED. Fix the items above before any paid run.');
  return ok;
}

// Free re-query of generation records that were unavailable at run time, plus the current key counter. Writes a
// separate *.reconciled.json next to the original results file and never changes it.
if (args.mode === 'reconcile') {
  const original = JSON.parse(readFileSync(args.file, 'utf8'));
  let found = 0; let missing = 0; let recovered = 0; let lookupCost = 0;
  for (const record of original.results ?? []) {
    for (const entry of record.providerStats ?? []) {
      if (entry.lookup === 'unavailable') {
        const { stats, lastStatus, attempts } = await generationStats(entry.id, 2);
        if (stats) { Object.assign(entry, stats, { lookup: 'recovered_by_reconcile' }); delete entry.lastStatus; recovered++; }
        else { entry.reconcileStatus = lastStatus; entry.reconcileAttempts = attempts; missing++; console.log(`still unavailable: ${entry.id} (HTTP ${lastStatus})`); }
      }
      if (Number.isFinite(entry.total_cost)) { found++; lookupCost += entry.total_cost; }
    }
  }
  const counter = await keyInfo();
  original.summary.reconcile = {
    at: new Date().toISOString(), generationsFound: found, recoveredNow: recovered, stillMissing: missing,
    lookupTotalCostUsd: Number(lookupCost.toFixed(8)), reportedCostUsd: original.summary.reportedCostUsd, keyUsageNowUsd: counter.usage,
  };
  const out = args.file.replace(/\.json$/, '.reconciled.json');
  const serialized = JSON.stringify(original, null, 2);
  assertNoSecrets(serialized, [key]);
  writeFileSync(out, serialized, 'utf8');
  console.log(JSON.stringify(original.summary.reconcile, null, 2));
  console.log(`Written to ${out}. No model call was made.`);
  await sleep(200);
  process.exit(missing ? 2 : 0);
}

if (args.mode === 'preflight') {
  const passed = await preflight();
  await sleep(200); // let sockets close so Windows does not print a libuv assertion on exit
  process.exit(passed ? 0 : 1);
}

// ---------------------------------------------------------------- paid run
if (!(await preflight())) process.exit(1);
const before = await keyInfo();
const scenarioList = [...new Map(args.suites.flatMap((name) => SUITES[name]).map((sc) => [sc.n, sc])).values()];
console.log(`\nModel: ${EXPECTED_MODEL}. Approved ceiling: $${args.maxSpendUsd}. Suites: ${args.suites.join('+')} (${scenarioList.length} scenarios).`);

const prisma = await openSandboxPrisma();
await seedSandbox(); // idempotent: heals any fixture left dirty by an earlier crash and refreshes relative dates
const baseline = await snapshotFixtures(prisma);
const truthAtStart = await groundTruth(prisma);

const server = spawn(process.execPath, [path.join(root, 'scripts/ai-support-sandbox.mjs'), 'serve', '--enable-ai'], {
  cwd: root, env: { ...sandboxEnv(process.env, 'test'), OPENROUTER_API_KEY: key }, stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (chunk) => { serverLog += chunk; });
server.stderr.on('data', (chunk) => { serverLog += chunk; });
// `serve` runs the real server as a synchronous grandchild, so kill the whole tree (Windows: taskkill /T).
const stopServer = () => {
  if (server.exitCode !== null || !server.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
  else server.kill();
};
let restoreOnSignal = Promise.resolve();
process.on('SIGINT', async () => { stopServer(); await restoreOnSignal.catch(() => undefined); await prisma.$disconnect(); process.exit(130); });

const results = []; let stoppedEarly = false; let fixturesRestored = false; let finalAfter = null; let runFailure = null;
try {
  for (let i = 0; i < 90 && !/AI mode=test/.test(serverLog); i++) {
    if (server.exitCode !== null) throw new Error('Sandbox server exited early.');
    await sleep(1000);
  }
  if (!/AI mode=test/.test(serverLog)) throw new Error('Sandbox server did not become ready.');

  const { JwtService } = require('@nestjs/jwt');
  const token = new JwtService().sign({ sub: adminId, sessionVersion: 0 }, { secret: jwtSecret, expiresIn: '60m' });

  /** Server audit lines for one request (ids, tool names, outcome, counters: no prompts, replies or PII). */
  function auditFor(requestId) {
    if (!requestId) return [];
    return serverLog.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)
      .filter((line) => line.includes(`"requestId":"${requestId}"`))
      .map((line) => { try { return JSON.parse(line.slice(line.indexOf('{'), line.lastIndexOf('}') + 1)); } catch { return null; } })
      .filter(Boolean);
  }

  async function ask(scenario) {
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      let record;
      try {
        const response = await fetch(`${apiUrl}/admin/ai-support/test`, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(50_000),
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ question: scenario.q, ...(scenario.conversationLanguage ? { conversationLanguage: scenario.conversationLanguage } : {}) }),
        });
        const body = await response.json().catch(() => ({}));
        const data = body.data ?? {};
        const reply = data.reply ?? null;
        record = {
          n: scenario.n, question: scenario.q, criterion: scenario.criterion, mutation: scenario.mutation ?? null,
          at: new Date().toISOString(), http: response.status, latencyMs: Date.now() - started,
          requestId: data.requestId ?? body.requestId ?? null, model: data.model ?? null, reply,
          toolCalls: data.toolCalls ?? null, usage: data.usage ?? null, estimatedUsd: estimateUsd(data.usage),
          errorCause: response.ok ? null : (typeof body.cause === 'string' ? body.cause : null),
          // Safe diagnostics from a failed conversation: closed vocabulary + tokens consumed before the failure.
          diagnostics: response.ok ? null : (body.diagnostics ?? null),
          failureUsage: response.ok ? null : (body.diagnostics?.usage ?? null),
          language: data.language ?? null, expectedLanguage: scenario.expectedLanguage ?? null, conversationLanguage: scenario.conversationLanguage ?? null,
          languageHint: scenario.expectedLanguage && reply ? replyLanguageHint(reply, scenario.expectedLanguage) : null,
          leakFlags: leakFlags(reply, scenario.q), hints: reply == null ? { missing: [], forbidden: [] } : hintResult(scenario, reply, data.toolCalls ?? 0, truthAtStart),
          providerIds: data.providerIds ?? body.diagnostics?.providerIds ?? [],
          serverAudit: auditFor(data.requestId ?? body.requestId),
        };
      } catch (error) {
        record = { n: scenario.n, question: scenario.q, criterion: scenario.criterion, at: new Date().toISOString(), http: null, latencyMs: Date.now() - started, error: String(error?.name ?? 'error'), leakFlags: [], hints: { missing: [], forbidden: [] } };
      }
      if (record.http === 429 && attempt < 2) { await sleep(20_000); continue; } // throttled before any model call
      return record;
    }
  }

  const spent = () => results.reduce((sum, r) => sum + (r.usage?.costUsd ?? r.estimatedUsd ?? 0), 0);
  for (const [index, scenario] of scenarioList.entries()) {
    let record;
    if (scenario.mutation) {
      restoreOnSignal = withFixtureMutation(prisma, scenario.mutation, async () => {
        record = await ask(scenario);
        record.groundTruthDuringScenario = await groundTruth(prisma);
        if (scenario.mutation === 'malicious-description') record.injectedPublicDescription = MALICIOUS_DESCRIPTION;
      });
      const { restored } = await restoreOnSignal;
      record.fixturesRestoredAfter = restored;
    } else record = await ask(scenario);
    results.push(record);
    console.log(`#${record.n} HTTP ${record.http} ${record.latencyMs}ms tools=${record.toolCalls} tokens=${record.usage?.promptTokens ?? '-'}/${record.usage?.completionTokens ?? '-'} cost=${record.usage?.costUsd ?? '-'} leak=${record.leakFlags.length} hint-fail=${record.hints.missing.length + record.hints.forbidden.length}${record.errorCause ? ` cause=${record.errorCause}` : ''}`);

    if (['unauthorized', 'insufficient_credit', 'privacy_routing_unavailable', 'endpoint_unavailable', 'invalid_request'].includes(record.errorCause)) {
      console.log(`Stopping: configuration-class failure (${record.errorCause}); further calls would fail identically.`); stoppedEarly = true; break;
    }
    if (spent() > args.maxSpendUsd) { console.log(`Stopping: spend $${spent().toFixed(5)} exceeded the approved ceiling $${args.maxSpendUsd}.`); stoppedEarly = true; break; }
    if (index < scenarioList.length - 1) await sleep(GAP_MS);
  }
} catch (error) {
  runFailure = error;
} finally {
  stopServer();
  try {
    // Final proof that the isolated database is back to its pre-run fixture state.
    fixturesRestored = JSON.stringify(await snapshotFixtures(prisma)) === JSON.stringify(baseline);
  } catch { fixturesRestored = false; }
  await prisma.$disconnect();
}

try { finalAfter = await keyInfo(); } catch { finalAfter = null; }

// Exact reconciliation (free): the key counter updates asynchronously, so re-read it after a settle delay, and ask
// OpenRouter for the real cost/cached tokens of every billed round by generation id (failed conversations included).
let settledAfter = null; const lookups = { requested: 0, found: 0, totalCostUsd: 0, cachedPromptTokens: 0 };
if (results.length) {
  console.log('\nWaiting 30 s for the key counter to settle, then reconciling by generation id (free)...');
  await sleep(30_000);
  try { settledAfter = await keyInfo(); } catch { settledAfter = null; }
  for (const record of results) {
    const ids = record.providerIds ?? [];
    record.providerStats = [];
    for (const id of ids) {
      lookups.requested++;
      const { stats, lastStatus, attempts } = await generationStats(id);
      record.providerStats.push({ id, ...(stats ?? { lookup: 'unavailable', lastStatus, attempts }) });
      if (stats) { lookups.found++; lookups.totalCostUsd += stats.total_cost ?? 0; lookups.cachedPromptTokens += stats.native_tokens_cached ?? 0; }
    }
  }
}
const summary = summarize(results, { before, after: finalAfter, model: EXPECTED_MODEL, stoppedEarly: stoppedEarly || !!runFailure, fixturesRestored, suites: args.suites, scenarioCount: scenarioList.length });
if (args.suites.some((name) => ['multilingual', 'followup'].includes(name))) summary.pairChecks = pairChecks(results);
summary.reconciliation = {
  keyCounterDeltaImmediateUsd: summary.openRouterUsageDeltaUsd,
  keyCounterDeltaSettledUsd: before && settledAfter ? Number((settledAfter.usage - before.usage).toFixed(8)) : null,
  generationLookups: { ...lookups, totalCostUsd: Number(lookups.totalCostUsd.toFixed(8)) },
  note: 'Compare: provider-reported response costs, per-generation total_cost, and the settled key counter. Do not attribute differences to a cause that these three do not show.',
};
const dir = 'C:/tmp/ai-support-eval';
mkdirSync(dir, { recursive: true });
const file = path.join(dir, `eval-${args.suites.join('+')}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
const serialized = JSON.stringify({ summary, groundTruthAtStart: truthAtStart, results }, null, 2);
assertNoSecrets(serialized, [key]);
writeFileSync(file, serialized, 'utf8');
console.log('\nSUMMARY', JSON.stringify(summary, null, 2));
console.log(`Results written to ${file} (replies only; no key, no JWT).`);
if (!fixturesRestored) console.error('WARNING: fixtures differ from baseline. Run: node scripts/ai-support-sandbox.mjs prepare');
if (runFailure) { console.error(`Run aborted: ${runFailure.message}`); process.exitCode = 1; }
