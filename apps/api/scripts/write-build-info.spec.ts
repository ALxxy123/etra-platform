import { describe, expect, it } from 'vitest';
import { createBuildInfo, resolveCommit } from './write-build-info.mjs';

const SHA = '4948ef074ad17bdbad8bf1bb7f4fa9157e429675';
const noGit = () => {
  throw new Error('git unavailable');
};

describe('write-build-info — بصمة تُختم وقت البناء', () => {
  it('يأخذ الكوميت من متغيّر منصة البناء أولاً', () => {
    expect(resolveCommit({ SOURCE_COMMIT: SHA }, noGit)).toBe(SHA);
    expect(resolveCommit({ GITHUB_SHA: SHA.toUpperCase() }, noGit)).toBe(SHA);
  });

  it('يرجع إلى git حين لا تمرّر المنصة الكوميت', () => {
    expect(resolveCommit({}, () => `${SHA}\n`)).toBe(SHA);
  });

  it('يتجاهل قيمة لا تشبه هاشاً ويكمل البحث', () => {
    expect(resolveCommit({ SOURCE_COMMIT: 'main' }, () => SHA)).toBe(SHA);
  });

  it('بلا متغيّر ولا git: null لا خطأ — البناء لا يسقط بسبب البصمة', () => {
    expect(resolveCommit({}, noGit)).toBeNull();
  });

  it('يختم الإصدار ووقت البناء', () => {
    const info = createBuildInfo({
      env: { SOURCE_COMMIT: SHA },
      git: noGit,
      version: '1.11.1',
      now: new Date('2026-09-14T15:00:00.000Z'),
    });
    expect(info).toEqual({ version: '1.11.1', commit: SHA, builtAt: '2026-09-14T15:00:00.000Z' });
  });
});
