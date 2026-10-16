import { spawn, type ChildProcess } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('static export server used by the web container', () => {
  let fixture: string;
  let child: ChildProcess;
  let origin: string;

  beforeAll(async () => {
    fixture = await mkdtemp(join(tmpdir(), 'etra-static-export-'));
    await mkdir(join(fixture, 'scripts'));
    await mkdir(join(fixture, 'apps/web/out'), { recursive: true });
    await writeFile(join(fixture, 'apps/web/out/index.html'), '<h1>Exported app</h1>');
    await writeFile(join(fixture, 'apps/web/out/app.js'), 'window.exportLoaded = true;');
    const script = join(fixture, 'scripts/serve-web-out.mjs');
    await copyFile(fileURLToPath(new URL('./serve-web-out.mjs', import.meta.url)), script);
    child = spawn(process.execPath, [script], {
      env: { ...process.env, WEB_OUT_HOST: '0.0.0.0', WEB_OUT_PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    origin = await new Promise<string>((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => reject(new Error(`Static server exited early (${code})`)));
      child.stderr?.on('data', (chunk) => reject(new Error(String(chunk))));
      let output = '';
      child.stdout?.on('data', (chunk) => {
        output += chunk;
        const match = /http:\/\/0\.0\.0\.0:(\d+)/.exec(output);
        if (match) resolve(`http://127.0.0.1:${match[1]}`);
      });
    });
  }, 10_000);

  afterAll(async () => {
    if (child && child.exitCode === null) {
      await new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
        child.kill();
      });
    }
    if (fixture) await rm(fixture, { recursive: true, force: true });
  });

  it('serves the exported app on the container listen interface with SPA fallback', async () => {
    for (const path of ['/', '/courses/example']) {
      const response = await fetch(`${origin}${path}`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/html');
      expect(await response.text()).toContain('Exported app');
    }
  });

  it('serves static files and distinguishes missing assets/API routes', async () => {
    const asset = await fetch(`${origin}/app.js`);
    expect(asset.headers.get('content-type')).toContain('javascript');
    expect(await asset.text()).toContain('exportLoaded');
    expect((await fetch(`${origin}/missing.js`)).status).toBe(404);
    expect((await fetch(`${origin}/api/health`)).status).toBe(404);
  });
});
