import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BADGE_CONDITION_TYPES,
  BADGE_EVENT_TYPES,
  BADGE_OPERATORS,
  BADGE_RARITIES,
} from '@etra/validators';
import { KNOWN_CONDITION_TYPES } from './badge-metrics';

/**
 * حارس تطابق مفردات المحرّك بين ثلاثة مواضع:
 *
 *   ١. `schema.prisma`     — ما تقبله القاعدة
 *   ٢. `@etra/validators`  — ما تعرضه لوحة الإدارة وما يتحقّق به الخادم
 *   ٣. `badge-metrics.ts`  — ما يعرف المحرّك كيف يحسبه
 *
 * انحرافها لا يظهر في أي اختبار سلوكي: القيمة تمرّ من الواجهة، ويقبلها zod،
 * ثم تُرفض في القاعدة برسالة غير مفهومة — أو أسوأ: تُقبل في القاعدة ولا
 * يعرف المحرّك كيف يحسبها، فيبقى الوسام بلا منح إلى الأبد بلا خطأ ظاهر.
 */

const schema = readFileSync(
  join(__dirname, '..', '..', '..', 'prisma', 'schema.prisma'),
  'utf8',
);

/** يقرأ أعضاء enum من نصّ المخطط. */
function prismaEnum(name: string): string[] {
  const match = new RegExp(`enum ${name} \\{([^}]*)\\}`).exec(schema);
  if (!match) throw new Error(`enum ${name} غير موجود في schema.prisma`);
  return match[1]!
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, '').trim())
    .filter((line) => line.length > 0 && /^[A-Z_]+$/.test(line));
}

describe('مفردات الأوسمة متطابقة عبر المواضع الثلاثة', () => {
  it('الندرة', () => {
    expect(new Set(BADGE_RARITIES)).toEqual(new Set(prismaEnum('BadgeRarity')));
  });

  it('أنواع الأحداث', () => {
    expect(new Set(BADGE_EVENT_TYPES)).toEqual(
      new Set(prismaEnum('BadgeEventType')),
    );
  });

  it('المقارِنات', () => {
    expect(new Set(BADGE_OPERATORS)).toEqual(
      new Set(prismaEnum('BadgeOperator')),
    );
  });

  it('أنواع الشروط', () => {
    expect(new Set(BADGE_CONDITION_TYPES)).toEqual(
      new Set(prismaEnum('BadgeConditionType')),
    );
  });

  it('لكل نوع شرط في المخطط مُحلِّل في المحرّك', () => {
    // نوع بلا مُحلِّل يعني قاعدة تُحفظ ولا تُقيَّم أبداً — وسام لا يُمنح
    // ولا يُبلَّغ عن سبب.
    expect(new Set(KNOWN_CONDITION_TYPES)).toEqual(
      new Set(prismaEnum('BadgeConditionType')),
    );
  });

  it('نتائج التقييم في المخطط تغطي ما يكتبه المحرّك', () => {
    const results = prismaEnum('BadgeEvaluationResult');
    for (const written of [
      'AWARDED',
      'NOT_ELIGIBLE',
      'ALREADY_AWARDED',
      'NO_RULES',
      'ERROR',
    ]) {
      expect(results).toContain(written);
    }
  });

  it('نوع إشعار الوسام مُعرَّف في المخطط', () => {
    // بدونه يفشل `notifications.create({ type: 'BADGE' })` وقت التشغيل وحده.
    expect(prismaEnum('NotificationType')).toContain('BADGE');
  });
});
