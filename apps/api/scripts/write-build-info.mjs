#!/usr/bin/env node
/**
 * يختم بصمة البناء في `apps/api/dist/build-info.json`: الإصدار والكوميت ووقت
 * البناء. يُشغَّل بعد `nest build` (سكربت `build` في package.json)، ويقرؤه
 * `GET /api/health` — انظر `src/common/build-info.ts` لسبب وجوده.
 *
 * الكوميت: متغيّر منصة البناء أولاً (لا تضمن كل المنصات وجود `.git`)، ثم
 * `git rev-parse HEAD`، وإلا `null`. البصمة لا تُسقط بناءً أبداً.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** أسماء متغيّر الكوميت لدى منصات البناء الشائعة (Coolify/Nixpacks، GitHub…). */
export const COMMIT_ENV_KEYS = [
  'SOURCE_COMMIT',
  'GIT_COMMIT_SHA',
  'GIT_COMMIT',
  'COMMIT_SHA',
  'GITHUB_SHA',
  'RAILWAY_GIT_COMMIT_SHA',
  'VERCEL_GIT_COMMIT_SHA',
  'RENDER_GIT_COMMIT',
];

const COMMIT = /^[0-9a-f]{7,40}$/i;

export function resolveCommit(env, git) {
  for (const key of COMMIT_ENV_KEYS) {
    const value = env[key]?.trim();
    if (value && COMMIT.test(value)) return value.toLowerCase();
  }
  try {
    const value = String(git()).trim();
    if (COMMIT.test(value)) return value.toLowerCase();
  } catch {
    // لا `.git` في بيئة البناء — مقبول.
  }
  return null;
}

export function createBuildInfo({ env, git, version, now }) {
  return {
    version: version ?? null,
    commit: resolveCommit(env, git),
    builtAt: now.toISOString(),
  };
}

function main() {
  const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const repoRoot = resolve(apiRoot, '..', '..');
  let version = null;
  try {
    // الجذر هو المرجع الرسمي لرقم الإصدار (قاعدة SemVer في المشروع).
    version = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')).version ?? null;
  } catch {
    version = null;
  }

  const info = createBuildInfo({
    env: process.env,
    git: () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, stdio: ['ignore', 'pipe', 'ignore'] }),
    version,
    now: new Date(),
  });

  try {
    const target = resolve(apiRoot, 'dist', 'build-info.json');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(info, null, 2)}\n`);
    console.log(`[build-info] v${info.version} commit=${info.commit ?? 'unknown'} builtAt=${info.builtAt}`);
  } catch (error) {
    console.warn(`[build-info] تعذّر ختم البصمة — يمضي البناء: ${String(error)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
