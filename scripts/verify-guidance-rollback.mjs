// Local-only rollback boundary proof. Executes historical guard/availability source,
// not historical business handlers or a production database/application image.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
require('reflect-metadata');
const common = require('@nestjs/common');
const { Reflector } = require('@nestjs/core');
const { Test } = require('@nestjs/testing');
const out = resolve('output/guidance-release/rollback');
await mkdir(out, { recursive: true });
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
// f6fb0bd = source of production 1.51.1, the rollback target of this release.
const refs = (process.env.GUIDANCE_ROLLBACK_REFS || 'f6fb0bd,HEAD').split(',').map(ref => ref.trim());
const report = { generatedAt: new Date().toISOString(), environment: 'loopback HTTP only, no database/provider',
  limit: 'Historical guard and availability are executed; route/feature metadata reconstructed from historical AST. Business handlers, complete historical images, production flags and reverse proxy configuration are not tested.', refs: [] };

function historicalModule(source, replacements) {
  const module = { exports: {} };
  const script = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022, experimentalDecorators: true, emitDecoratorMetadata: false } }).outputText;
  vm.runInNewContext(script, { module, exports: module.exports, require: name => replacements[name] ?? require(name) });
  return module.exports;
}
function decorators(node) { return (ts.getDecorators(node) ?? []).map(d => d.expression).filter(ts.isCallExpression); }
function namedDecorator(node, name) { return decorators(node).find(d => ts.isIdentifier(d.expression) && d.expression.text === name); }
function literalArgument(call) {
  if (!call?.arguments.length) return '';
  assert.ok(ts.isStringLiteralLike(call.arguments[0]), 'Rollback verifier needs an explicit string route');
  return call.arguments[0].text;
}

for (const ref of refs) {
  const commit = git('rev-parse', '--verify', `${ref}^{commit}`);
  const read = path => git('show', `${commit}:${path}`);
  const featurePath = 'apps/api/src/modules/guidance/core/guidance-feature.decorator.ts';
  const guardPath = 'apps/api/src/modules/guidance/core/guidance-kill-switch.guard.ts';
  const availabilityPath = 'apps/api/src/modules/guidance/core/guidance-availability.service.ts';
  const feature = historicalModule(read(featurePath), {});
  const availabilitySource = read(availabilityPath);
  const { GuidanceAvailabilityService } = historicalModule(availabilitySource, { '../../settings/settings.service': {}, '@nestjs/config': {} });
  // Builds up to 1.51.1 read `guidance.enabled`; this release reads only
  // `guidance.service.enabled` and never writes the legacy key, so an old build
  // served after it still sees `false`.
  let enabled = false;
  const keysRead = new Set();
  const availability = new GuidanceAvailabilityService({ get: async key => { assert.ok(['guidance.enabled', 'guidance.service.enabled'].includes(key), key); keysRead.add(key); return enabled; } },
    { get: key => ({ NODE_ENV: 'production', GUIDANCE_PREVIEW: 'true' })[key] });
  const { GuidanceKillSwitchGuard } = historicalModule(read(guardPath), {
    './guidance-feature.decorator': feature, './guidance-availability.service': { GuidanceAvailabilityService },
  });
  assert.equal(await availability.isAvailable(), false, 'Production preview must not override disabled Guidance');
  const appModule = read('apps/api/src/app.module.ts');
  assert.match(appModule, /provide:\s*APP_GUARD,\s*useExisting:\s*GuidanceKillSwitchGuard/);
  assert.ok(appModule.indexOf('useExisting: GuidanceKillSwitchGuard') < appModule.indexOf('useClass: JwtAuthGuard'), 'Old Guidance guard must precede JWT');
  const files = git('ls-tree', '-r', '--name-only', commit, 'apps/api/src/modules').split('\n')
    .filter(path => /\/(guidance(?:-labs)?|network-labs)\//.test(path) && path.endsWith('.controller.ts'));
  const routes = [], controllers = [], unguarded = [];
  let entered = 0;
  for (const path of files) {
    const ast = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true);
    for (const node of ast.statements.filter(ts.isClassDeclaration)) {
      const controller = namedDecorator(node, 'Controller');
      if (!controller) continue;
      const base = literalArgument(controller);
      const featureTagged = !!namedDecorator(node, 'GuidanceFeature');
      const availabilityOnly = base === 'guidance-availability';
      if (!featureTagged && !availabilityOnly) unguarded.push({ path, base, class: node.name?.text });
      class HistoricalRouteHarness {}
      common.Controller(base)(HistoricalRouteHarness);
      if (featureTagged) feature.GuidanceFeature()(HistoricalRouteHarness);
      for (const [index, member] of node.members.entries()) {
        const endpoint = decorators(member).find(d => ts.isIdentifier(d.expression) && ['Get', 'Post', 'Put', 'Patch', 'Delete'].includes(d.expression.text));
        if (!endpoint) continue;
        const method = endpoint.expression.text;
        const suffix = literalArgument(endpoint);
        const handler = `historicalRoute${index}`;
        Object.defineProperty(HistoricalRouteHarness.prototype, handler, { value: async () => {
          if (availabilityOnly) return { available: await availability.isAvailable() };
          entered += 1; return { handlerEntered: true };
        }, configurable: true });
        const descriptor = Object.getOwnPropertyDescriptor(HistoricalRouteHarness.prototype, handler);
        common[method](suffix)(HistoricalRouteHarness.prototype, handler, descriptor);
        if (namedDecorator(member, 'GuidanceFeature')) feature.GuidanceFeature()(HistoricalRouteHarness.prototype, handler, descriptor);
        const url = `/api/${[base, suffix].filter(Boolean).join('/')}`.replace(/:[A-Za-z][A-Za-z0-9_]*/g, '00000000-0000-4000-8000-000000000001');
        routes.push({ method: method.toUpperCase(), url, protected: featureTagged || !!namedDecorator(member, 'GuidanceFeature'), availabilityOnly });
      }
      controllers.push(HistoricalRouteHarness);
    }
  }
  // Unguarded network simulator routes existed in 1.52.0; they are recorded as a
  // rollback limitation, never silently counted as protected Guidance routes.
  assert.ok(unguarded.every(row => row.base === 'network-labs'), 'Unexpected unguarded sensitive historical controller');
  const module = await Test.createTestingModule({ controllers }).compile();
  const app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  app.useGlobalGuards(new GuidanceKillSwitchGuard(new Reflector(), availability));
  // Admin recovery routes (grants, launch state, setup checklist) pass the kill switch by design;
  // the JWT, ADMIN role and guidance:manage guards — absent from this harness — still apply.
  const recoveryRoute = /\/(?:guidance\/admin\/access-grants(?:\/|$)|guidance\/admin\/tracks\/[0-9a-f-]{36}\/launch$|guidance\/admin\/setup$)/i;
  let denied = 0, bypassed = 0, recovery = 0;
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    for (const route of routes) {
      const response = await fetch(base + route.url, { method: route.method, headers: { 'content-type': 'application/json' },
        ...(['POST', 'PUT', 'PATCH'].includes(route.method) ? { body: '{}' } : {}) });
      if (route.protected && recoveryRoute.test(route.url.split('?')[0]) && response.status !== 404) { assert.ok(response.status < 300, `${ref}: ${route.method} ${route.url}`); recovery += 1; entered -= 1; }
      else if (route.protected) { assert.equal(response.status, 404, `${ref}: ${route.method} ${route.url}`); denied += 1; }
      else if (route.availabilityOnly) { assert.deepEqual(await response.json(), { available: false }); }
      else { assert.ok(response.status >= 200 && response.status < 300); bypassed += 1; }
    }
    assert.equal(entered, bypassed, 'Protected handler was entered while disabled');
    enabled = true;
    const route = routes.find(row => row.protected && row.method === 'GET');
    assert.equal((await fetch(base + route.url)).status, 200, 'Harness must exercise actual guard, not only unknown paths');
  } finally { await app.close(); }
  report.refs.push({ ref, commit, guardSha256: createHash('sha256').update(read(guardPath)).digest('hex'), availabilitySha256: createHash('sha256').update(availabilitySource).digest('hex'),
    killSwitchKey: [...keysRead].join(','), protectedRoutesDenied: denied, adminRecoveryRoutes: recovery, availabilityFalse: true, productionPreviewCannotOverrideOff: true, unguardedRoutes: bypassed, unguardedControllers: unguarded,
    rollbackRequirement: bypassed ? 'Disable guidance.enabled AND edge-deny /api/guidance, /api/guidance-labs and /api/network-labs before serving this historical build.' : 'Disable guidance.enabled, keep NODE_ENV=production and verify historical /api/guidance-availability returns false before serving this build.' });
}
report.status = report.refs.some(row => row.unguardedRoutes) ? 'PASS_WITH_EXPLICIT_LEGACY_LIMITATION' : 'PASS';
await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
