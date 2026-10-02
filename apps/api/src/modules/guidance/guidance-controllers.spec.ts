import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * حارس مصدر: كل controller في وحدة الإرشاد يخضع لمفتاح الإيقاف العام. نسيان
 * `@GuidanceFeature()` في مسار جديد يفتحه في الإنتاج والمفتاح مطفأ — وهو عطل
 * لا يظهر في أي اختبار سلوكي لأن كل شيء «يعمل».
 */
const ROOT = __dirname;
/** مسار الإتاحة وحده خارج المفتاح عمداً: منه تعرف الواجهة أن الإرشاد مطفأ. */
const EXEMPT = new Set(['core/guidance-availability.controller.ts']);

function controllerFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) return controllerFiles(full, rel);
    return name.endsWith('.controller.ts') ? [rel] : [];
  });
}

describe('controllers الإرشاد خلف مفتاح الإيقاف', () => {
  const files = controllerFiles(ROOT);
  const guarded = files.filter((file) => !EXEMPT.has(file));

  it('يوجد مسار الإتاحة المستثنى', () => {
    expect(files).toContain('core/guidance-availability.controller.ts');
  });

  it('كل controller غير مستثنى موسوم بـ@GuidanceFeature()', () => {
    for (const file of guarded) {
      const source = readFileSync(join(ROOT, file), 'utf8');
      const controllers = source.match(/@Controller\(/g)?.length ?? 0;
      const marked =
        source.match(/@GuidanceFeature\(\)\s*(?:@\w+\([^)]*\)\s*)*@Controller\(/g)?.length ?? 0;
      expect(controllers, file).toBeGreaterThan(0);
      expect(marked, file).toBe(controllers);
    }
  });
});

describe('ترتيب الحراس العامة', () => {
  it('مفتاح الإيقاف قبل حارس المصادقة', () => {
    const source = readFileSync(join(ROOT, '../../app.module.ts'), 'utf8');
    const killSwitch = source.indexOf('useExisting: GuidanceKillSwitchGuard');
    const auth = source.indexOf('useClass: JwtAuthGuard');
    expect(killSwitch).toBeGreaterThan(-1);
    expect(auth).toBeGreaterThan(killSwitch);
  });
});
