import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * بصمة النسخة التي تعمل فعلاً — تُختم وقت البناء في `dist/build-info.json`
 * (`scripts/write-build-info.mjs`) ويعرضها `GET /api/health`.
 *
 * ### لماذا
 * رُصد مرتين (2026-09-07 و2026-09-14) أن CranL يسجّل النشر `done` ويُعيد
 * تشغيل الحاوية بينما تعمل **صورة البناء السابق**. زمن التشغيل ينخفض فيبدو
 * النشر ناجحاً، ولم يكن هناك ما يقول «أيّ كود هذا». الكوميت ووقت البناء هنا
 * يحسمان ذلك بطلب واحد.
 *
 * كل حقل يُتحقَّق من شكله قبل عرضه، وأي تعذّر يعطي `null` — مسار الصحة لا
 * يسقط أبداً بسبب البصمة.
 */
export type BuildInfo = {
  version: string | null;
  commit: string | null;
  builtAt: string | null;
};

const UNKNOWN: BuildInfo = { version: null, commit: null, builtAt: null };

const SEMVER = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const COMMIT = /^[0-9a-f]{7,40}$/i;

export function parseBuildInfo(raw: unknown): BuildInfo {
  if (!raw || typeof raw !== 'object') return UNKNOWN;
  const { version, commit, builtAt } = raw as Record<string, unknown>;
  return {
    version: typeof version === 'string' && SEMVER.test(version) ? version : null,
    commit: typeof commit === 'string' && COMMIT.test(commit) ? commit.toLowerCase() : null,
    builtAt:
      typeof builtAt === 'string' && !Number.isNaN(Date.parse(builtAt)) && builtAt.includes('T')
        ? builtAt
        : null,
  };
}

/** `dist/build-info.json` بجوار `dist/app.controller.js` بعد البناء. */
export function readBuildInfo(file = join(__dirname, '..', 'build-info.json')): BuildInfo {
  try {
    return parseBuildInfo(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return UNKNOWN;
  }
}
