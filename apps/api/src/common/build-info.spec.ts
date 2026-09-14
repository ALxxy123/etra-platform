import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseBuildInfo, readBuildInfo } from './build-info';

const SHA = '4948ef074ad17bdbad8bf1bb7f4fa9157e429675';

describe('build-info — بصمة النسخة التي تعمل فعلاً', () => {
  const dir = mkdtempSync(join(tmpdir(), 'etra-build-info-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('يقرأ الإصدار والكوميت ووقت البناء كما كتبها البناء', () => {
    const file = join(dir, 'ok.json');
    writeFileSync(file, JSON.stringify({ version: '1.11.1', commit: SHA, builtAt: '2026-09-14T15:00:00.000Z' }));
    expect(readBuildInfo(file)).toEqual({ version: '1.11.1', commit: SHA, builtAt: '2026-09-14T15:00:00.000Z' });
  });

  it('غياب الملف لا يُسقط مسار الصحة: كل الحقول null', () => {
    expect(readBuildInfo(join(dir, 'missing.json'))).toEqual({ version: null, commit: null, builtAt: null });
  });

  it('ملف تالف لا يُسقط مسار الصحة', () => {
    const file = join(dir, 'broken.json');
    writeFileSync(file, '{not json');
    expect(readBuildInfo(file)).toEqual({ version: null, commit: null, builtAt: null });
  });

  it('يرفض القيم التي لا تشبه ما يدّعيه كل حقل بدل أن يعرضها', () => {
    expect(
      parseBuildInfo({ version: 42, commit: 'main; rm -rf', builtAt: 'yesterday' }),
    ).toEqual({ version: null, commit: null, builtAt: null });
  });

  it('يوحّد الكوميت بحروف صغيرة ويقبل الهاش المختصر', () => {
    expect(parseBuildInfo({ commit: '4948EF0' }).commit).toBe('4948ef0');
  });
});
