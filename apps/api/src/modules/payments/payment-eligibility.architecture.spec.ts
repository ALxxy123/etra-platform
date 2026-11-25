import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * حارس بنية «أهلية الوسيلة في مكان واحد».
 *
 * لا يفحص سلوكاً — يفحص ما لا يلتقطه اختبار سلوكي: مسار شراء يُضاف بعد شهور
 * فيفتح جلسة لدى البوابة بنفسه متجاوزاً `openGateway`، أو حدّ «١٠١» يُكتب في
 * مكوّن فيفترق عن الإعداد يوم يغيّره الأدمن. كلاهما يبدو سليماً معزولاً.
 */

const ROOT = join(__dirname, '..', '..', '..', '..', '..');

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '.next' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.(spec|test|e2e)\.tsx?$/.test(name) && !name.includes('test-doubles')) {
      out.push(path);
    }
  }
  return out;
}

const read = (path: string) => readFileSync(path, 'utf8');
const rel = (path: string) => relative(ROOT, path);

describe('أهلية وسائل الدفع — مصدر واحد', () => {
  it('لا جلسة دفع لدى أي بوابة إلا عبر PaymentsService.openGateway', () => {
    const callers = sources(join(ROOT, 'apps/api/src'))
      .filter((file) => /\.createPayment\(/.test(read(file)))
      .map(rel);
    expect(callers).toEqual(['apps/api/src/modules/payments/payments.service.ts']);

    const service = read(join(ROOT, 'apps/api/src/modules/payments/payments.service.ts'));
    expect(service.match(/\.createPayment\(/g)).toHaveLength(1);
    // والنداء الوحيد يسبقه فحص الأهلية داخل `openGateway` نفسها.
    const gate = service.slice(service.indexOf('private async openGateway('));
    expect(gate.indexOf('evaluateForProvider(')).toBeGreaterThan(-1);
    expect(gate.indexOf('evaluateForProvider(')).toBeLessThan(gate.indexOf('.createPayment('));
  });

  it('حدّ المبلغ لا يُكتب رقماً خارج كتالوج الإعدادات (خادماً وواجهة)', () => {
    const dirs = ['apps/api/src', 'apps/web/prototype', 'apps/web/app', 'apps/web/lib', 'apps/web/components'];
    const offenders = dirs
      .flatMap((dir) => sources(join(ROOT, dir)))
      .filter((file) => !file.endsWith('settings.catalog.ts'))
      .filter((file) => /\b10_?100\b|\bminAmountMinor\s*[:=]\s*\d/.test(read(file)))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it('المقارنة نفسها في الحزمة المشتركة وحدها — الخادم والواجهة يستوردانها', () => {
    const service = read(join(ROOT, 'apps/api/src/modules/payments/payment-eligibility.service.ts'));
    expect(service).toContain('evaluatePaymentAmount');
    expect(service).toContain("from '@etra/validators'");
    const web = read(join(ROOT, 'apps/web/prototype/lib/tabby.ts'));
    expect(web).toContain('evaluatePaymentAmount');
    expect(web).toContain("from '@etra/validators'");
  });
});
