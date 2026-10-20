import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { adminId, apiUrl, assertSandboxUrl, databaseUrl, dockerArgs, jwtSecret, project, root, sandboxEnv } from './ai-support-sandbox-safety.mjs';

const require = createRequire(path.join(root, 'apps/api/package.json'));
// A fresh Docker config prevents reading saved registry credentials or contexts.
const dockerConfig = mkdtempSync(path.join(tmpdir(), 'etra-ai-sandbox-docker-'));
writeFileSync(path.join(dockerConfig, 'config.json'), JSON.stringify({
  cliPluginsExtraDirs: process.platform === 'win32' ? ['C:/Program Files/Docker/Docker/resources/cli-plugins'] : [],
}));
process.on('exit', () => { unlinkSync(path.join(dockerConfig, 'config.json')); rmdirSync(dockerConfig); });
const compose = ['compose', '--project-name', project, '--env-file', process.platform === 'win32' ? 'NUL' : '/dev/null', '--file', path.join(root, 'docker-compose.ai-support-sandbox.yml')];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, env: sandboxEnv(), encoding: 'utf8', stdio: 'inherit', ...options });
  if (result.error || result.status !== 0) throw new Error(`Sandbox command failed: ${path.basename(command)} (exit ${result.status ?? 'unavailable'}).`);
  return result.stdout;
}
function docker(args, options = {}) { return run('docker', dockerArgs(['--config', dockerConfig, ...args]), { timeout: 60_000, ...options }); }

function assertContainer() {
  const id = docker([...compose, 'ps', '-q', 'db'], { stdio: 'pipe' }).trim();
  if (!/^[a-f0-9]{12,64}$/.test(id)) throw new Error('Dedicated sandbox container is not running. Start it with setup.');
  const [container] = JSON.parse(docker(['inspect', id], { stdio: 'pipe' }));
  const bindings = container.NetworkSettings?.Ports?.['5432/tcp'];
  const networks = Object.keys(container.NetworkSettings?.Networks ?? {});
  if (container.Config?.Labels?.['com.docker.compose.project'] !== project ||
      container.Config?.Labels?.['com.docker.compose.service'] !== 'db' ||
      container.Config?.Image !== 'postgres:18-alpine' ||
      !container.State?.Running || bindings?.length !== 1 ||
      bindings[0].HostIp !== '127.0.0.1' || bindings[0].HostPort !== '55432' ||
      networks.length !== 1 || networks[0] !== `${project}_sandbox` ||
      !container.Mounts?.some((mount) => mount.Name === 'etra_ai_support_sandbox_data')) {
    throw new Error('Sandbox container identity/loopback/volume check failed.');
  }
  assertSandboxUrl(databaseUrl);
}

function prisma(command) {
  const cli = path.join(path.dirname(require.resolve('prisma/package.json')), 'build/index.js');
  run(process.execPath, [cli, ...command, '--config', path.join(root, 'scripts/ai-support-sandbox-prisma.config.ts')]);
}

async function prepare() {
  assertContainer();
  prisma(['migrate', 'deploy']);
  prisma(['generate']);
  const { seedSandbox } = await import('./ai-support-sandbox-seed.mjs');
  await seedSandbox();
}

async function main() {
  const [command = 'check', ...args] = process.argv.slice(2);
  if (command === 'check') {
    docker(['info', '--format', '{{.ServerVersion}}']);
    docker([...compose, 'config', '--quiet']);
    console.log('Local Docker daemon and isolated compose configuration verified. No database connection made.');
  } else if (command === 'config') {
    docker([...compose, 'config', '--quiet']);
    console.log('Dedicated DB-only compose configuration is valid; AI remains off.');
  } else if (command === 'setup') {
    docker(['info', '--format', '{{.ServerVersion}}']);
    const volumes = docker(['volume', 'ls', '--format', '{{.Name}}'], { stdio: 'pipe' }).trim().split(/\r?\n/);
    if (volumes.includes('etra_ai_support_sandbox_data')) throw new Error('Sandbox volume already exists; setup requires a fresh volume. Use prepare to resume this dedicated sandbox without deleting data.');
    docker([...compose, 'up', '--detach', '--wait', 'db']);
    await prepare();
  } else if (command === 'prepare') {
    await prepare();
  } else if (command === 'build') {
    prisma(['generate']);
    // Fixed shell source only, without interpolated arguments, on Windows.
    if (process.platform === 'win32') {
      run('cmd.exe', ['/d', '/s', '/c', 'pnpm -r --filter ./packages/* --fail-if-no-match build']);
      run('cmd.exe', ['/d', '/s', '/c', 'pnpm --filter @etra/api build']);
    } else {
      run('pnpm', ['-r', '--filter', './packages/*', '--fail-if-no-match', 'build']);
      run('pnpm', ['--filter', '@etra/api', 'build']);
    }
  } else if (command === 'test') {
    assertContainer();
    const vitest = path.join(root, 'node_modules/vitest/vitest.mjs');
    run(process.execPath, [vitest, 'run', 'scripts/ai-support-sandbox.integration.spec.ts']);
  } else if (command === 'serve') {
    assertContainer();
    if (args.some((arg) => arg !== '--enable-ai')) throw new Error('Only --enable-ai is accepted.');
    const enabled = args.includes('--enable-ai');
    const env = sandboxEnv(process.env, enabled ? 'test' : 'off');
    // This is the only secret passed through, only upon the operator's explicit opt-in.
    if (enabled) {
      if (!process.env.OPENROUTER_API_KEY) throw new Error('Configure OPENROUTER_API_KEY privately in this terminal first.');
      env.OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
    }
    run(process.execPath, [path.join(root, 'scripts/ai-support-sandbox-server.mjs')], { env });
  } else if (command === 'request') {
    assertContainer();
    const question = args.join(' ') || 'ما أسعار المعسكرات التجريبية المتاحة وما مواعيدها؟';
    if (question.length > 1000) throw new Error('Question exceeds 1000 characters.');
    const { JwtService } = require('@nestjs/jwt');
    const token = new JwtService().sign({ sub: adminId, sessionVersion: 0 }, { secret: jwtSecret, expiresIn: '15m' });
    const response = await fetch(`${apiUrl}/admin/ai-support/test`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(50_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ question }),
    });
    console.log(`HTTP ${response.status}`);
    console.log(JSON.stringify(await response.json(), null, 2));
    if (!response.ok) process.exitCode = 1;
  } else if (command === 'stop') {
    docker([...compose, 'stop']);
  } else throw new Error('Commands: check, config, setup, prepare, build, test, serve [--enable-ai], request [question], stop.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
