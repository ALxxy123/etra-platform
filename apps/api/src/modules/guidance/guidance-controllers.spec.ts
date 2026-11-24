import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * حارس مصدر: كل controller في وحدة الإرشاد يخضع لمفتاح الإيقاف العام. نسيان
 * `@GuidanceFeature()` في مسار جديد يفتحه في الإنتاج والمفتاح مطفأ — وهو عطل
 * لا يظهر في أي اختبار سلوكي لأن كل شيء «يعمل».
 */
const ROOT = join(__dirname, '..');
const SCOPES = ['guidance', 'guidance-labs', 'network-labs'] as const;
// Availability must work while disabled. The standalone network simulator has
// free scenarios; paid/custom scenarios retain their own service-level checks.
// The paid network studio is deliberately NOT exempt.
// Cisco labs serve bootcamps too, so the controller cannot sit behind the
// guidance switch; track-scoped labs are re-checked against it in the service.
const EXEMPT = new Set([
  'guidance/core/guidance-availability.controller.ts',
  'network-labs/network-labs.controller.ts',
  'network-labs/network-live.controller.ts',
]);

function controllerFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) return controllerFiles(full, rel);
    return name.endsWith('.controller.ts') ? [rel] : [];
  });
}

describe('controllers الإرشاد خلف مفتاح الإيقاف', () => {
  const files = SCOPES.flatMap((scope) => controllerFiles(join(ROOT, scope), scope));
  const guarded = files.filter((file) => !EXEMPT.has(file));

  it('يوجد مسار الإتاحة المستثنى', () => {
    expect(files).toContain('guidance/core/guidance-availability.controller.ts');
  });

  it('covers both lab modules and keeps their paid studios guarded', () => {
    expect(guarded).toContain('guidance-labs/guidance-labs.controller.ts');
    expect(guarded).toContain('network-labs/network-lab-studio.controller.ts');
    expect(files).toContain('network-labs/network-labs.controller.ts');
    for (const file of EXEMPT) expect(files).toContain(file);
    const freeSimulator = readFileSync(join(ROOT, 'network-labs/network-labs.controller.ts'), 'utf8');
    expect(freeSimulator).toMatch(/@Controller\(['"]network-labs['"]\)/);
    expect(freeSimulator).not.toMatch(/@Controller\(['"]network-labs\/studio['"]\)/);
  });

  it('keeps guidance-track Cisco labs behind the switch inside the service', () => {
    const service = readFileSync(join(ROOT, 'network-labs/network-live.service.ts'), 'utf8');
    expect(service).toMatch(/trackIds\.length && \(await this\.guidance\.isAvailable\(\)\)/);
    expect(service).toContain('this.studio.studentAccess(');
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
    const source = readFileSync(join(ROOT, '../app.module.ts'), 'utf8');
    const killSwitch = source.indexOf('useExisting: GuidanceKillSwitchGuard');
    const auth = source.indexOf('useClass: JwtAuthGuard');
    expect(killSwitch).toBeGreaterThan(-1);
    expect(auth).toBeGreaterThan(killSwitch);
  });
});
