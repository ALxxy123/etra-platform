import { describe, expect, it } from 'vitest';
import { compare, isTextMetric } from './badge-operators';

/**
 * كل حالة هنا احتمال منح وسام بالخطأ أو حرمان مستحقّ منه. والقاعدة الحاكمة:
 * **عند أي غموض لا يُمنح** — لأن سحب وسام مُنح خطأً يُربك المستخدم، بينما
 * عدم منحه يُصلَح بتصحيح القاعدة وإعادة التشغيل.
 */

describe('compare — المقارنات العددية', () => {
  it('GTE يمرّ عند التساوي بالضبط', () => {
    // الحدّ الأشيع: «أكمل ٥ دورات» يجب أن يمرّ بالخامسة لا بالسادسة.
    expect(compare('GTE', 5, '5')).toBe(true);
    expect(compare('GTE', 4, '5')).toBe(false);
  });

  it('GT لا يمرّ عند التساوي', () => {
    expect(compare('GT', 5, '5')).toBe(false);
    expect(compare('GT', 6, '5')).toBe(true);
  });

  it('LTE و LT على حدودهما', () => {
    expect(compare('LTE', 50, '50')).toBe(true);
    expect(compare('LT', 50, '50')).toBe(false);
    expect(compare('LT', 49, '50')).toBe(true);
  });

  it('EQ و NEQ', () => {
    expect(compare('EQ', 3, '3')).toBe(true);
    expect(compare('EQ', 3, '4')).toBe(false);
    expect(compare('NEQ', 3, '4')).toBe(true);
  });

  it('الصفر قيمة صالحة لا قيمة غائبة', () => {
    // `!value` كان سيعامل الصفر كغياب — وهو خطأ شائع يُسقط شروطاً مشروعة.
    expect(compare('EQ', 0, '0')).toBe(true);
    expect(compare('GTE', 0, '0')).toBe(true);
    expect(compare('LTE', 0, '5')).toBe(true);
  });

  it('يقبل الأرقام العشرية (مبالغ الإنفاق)', () => {
    expect(compare('GTE', 1500.5, '1500')).toBe(true);
    expect(compare('GTE', 1499.99, '1500')).toBe(false);
  });

  it('يتجاهل الفراغات حول قيمة الشرط', () => {
    expect(compare('GTE', 5, '  5  ')).toBe(true);
  });
});

describe('compare — الرفض عند الغموض', () => {
  it('قيمة شرط غير رقمية على مقياس عددي لا تمنح شيئاً', () => {
    expect(compare('GTE', 5, 'خمسة')).toBe(false);
    expect(compare('GTE', 5, '')).toBe(false);
  });

  it('مقارِن غير معروف لا يمنح شيئاً', () => {
    // مقارِن أُضيف في نسخة أحدث ولم يُعالَج هنا.
    expect(compare('WEIRD' as never, 5, '1')).toBe(false);
  });

  it('«أكبر من» بين نصّين بلا معنى فلا يمنح', () => {
    expect(compare('GT', 'BOOTCAMP', 'COURSE')).toBe(false);
    expect(compare('GTE', 'BOOTCAMP', 'BOOTCAMP')).toBe(false);
  });
});

describe('compare — المقاييس النصّية', () => {
  it('EQ و NEQ وحدهما لهما معنى', () => {
    expect(compare('EQ', 'BOOTCAMP', 'BOOTCAMP')).toBe(true);
    expect(compare('EQ', 'COURSE', 'BOOTCAMP')).toBe(false);
    expect(compare('NEQ', 'COURSE', 'BOOTCAMP')).toBe(true);
  });
});

describe('compare — IN', () => {
  it('يطابق أحد عناصر القائمة', () => {
    expect(compare('IN', 'BOOTCAMP', 'COURSE,BOOTCAMP,WORKSHOP')).toBe(true);
    expect(compare('IN', 'LIVE', 'COURSE,BOOTCAMP')).toBe(false);
  });

  it('يتجاهل الفراغات حول العناصر', () => {
    expect(compare('IN', 'BOOTCAMP', 'COURSE , BOOTCAMP , WORKSHOP')).toBe(true);
  });

  it('يعمل على الأرقام بالمقارنة النصّية', () => {
    expect(compare('IN', 3, '1,3,5')).toBe(true);
    expect(compare('IN', 4, '1,3,5')).toBe(false);
  });

  it('قائمة فارغة لا تطابق شيئاً', () => {
    expect(compare('IN', 'X', '')).toBe(false);
    expect(compare('IN', 'X', ' , , ')).toBe(false);
  });
});

describe('isTextMetric', () => {
  /*
   * لا مقياس نصّياً بعد حذف الدورات (`EVENT_COURSE_KIND` كان الوحيد)، فما
   * يبقى قابلاً للاختبار هو النفي: كل المقاييس الحالية عددية. الحالة الموجبة
   * تعود يوم يُضاف مقياس نصّي إلى `TEXT_CONDITION_TYPES`.
   */
  it('عدّادات الإنجاز مقاييس عددية', () => {
    expect(isTextMetric('COMPLETED_BOOTCAMPS_COUNT')).toBe(false);
    expect(isTextMetric('TOTAL_SPEND_SAR')).toBe(false);
  });
});
