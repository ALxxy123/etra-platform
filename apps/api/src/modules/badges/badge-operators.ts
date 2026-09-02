import type { BadgeConditionType, BadgeOperator } from '@prisma/client';
import { TEXT_CONDITION_TYPES } from '@etra/validators';

/**
 * مقارنة قيمة المقياس بقيمة الشرط — دوال خالصة بلا قاعدة بيانات.
 *
 * `conditionValue` نصّ في القاعدة لأن المقاييس مختلفة الأنواع (عدد، مبلغ،
 * ترتيب تسجيل). عمود واحد نصّي أوضح من ثلاثة أعمدة يبقى اثنان منها فارغين في
 * كل صفّ، والتفسير يحدث هنا في مكان واحد.
 */

/** ما يمكن أن يُقاس ويُقارَن. */
export type MetricValue = number | string;

/**
 * هل ينطبق الشرط؟
 *
 * **الافتراض عند أي غموض هو `false`** — مقارِن غير معروف، أو رقم غير قابل
 * للتفسير، أو نوع لا يطابق. منح وسام بالخطأ لا يمكن التراجع عنه بلا إرباك
 * المستخدم («سُحب وسامي؟»)، أما عدم منحه فيُصلَح بتصحيح القاعدة وإعادة
 * التشغيل. نفس منطق `matchesScope` في الكوبونات.
 */
export function compare(
  operator: BadgeOperator,
  actual: MetricValue,
  expectedRaw: string,
): boolean {
  const expected = expectedRaw.trim();

  // `IN` وحده يقبل قائمة، ويعمل على النصوص والأرقام معاً بالمقارنة النصّية.
  if (operator === 'IN') {
    return expected
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .includes(String(actual));
  }

  // مقياس نصّي (نوع الدورة مثلاً): المساواة وحدها لها معنى.
  if (typeof actual === 'string') {
    if (operator === 'EQ') return actual === expected;
    if (operator === 'NEQ') return actual !== expected;
    // «أكبر من» بين نصّين لا معنى له — قاعدة مُعدّة خطأً لا تمنح وساماً.
    return false;
  }

  // ⚠️ `Number('')` تساوي صفراً لا NaN، فقيمة شرط فارغة كانت تجعل
  // `GTE 5 ''` تمرّ (٥ ≥ ٠) وتمنح الوسام للجميع. المخطط يمنع الفراغ عند
  // الإنشاء، لكن صفّاً قديماً أو تعديلاً مباشراً على القاعدة يتجاوزه.
  if (expected === '') return false;

  const target = Number(expected);
  if (!Number.isFinite(target)) return false;

  switch (operator) {
    case 'EQ':
      return actual === target;
    case 'NEQ':
      return actual !== target;
    case 'GT':
      return actual > target;
    case 'GTE':
      return actual >= target;
    case 'LT':
      return actual < target;
    case 'LTE':
      return actual <= target;
    default:
      // مقارِن أُضيف في نسخة أحدث ولم يُعالَج هنا
      return false;
  }
}

/**
 * هل هذا المقياس نصّي؟ تحتاجه الواجهة لتعرض حقل الشرط مناسباً، ويحتاجه
 * المحرّك ليعرف أن `GTE` عليه بلا معنى.
 *
 * لا مقياس نصّياً اليوم — الوحيد (`EVENT_COURSE_KIND`) سقط مع حذف الدورات.
 * تُقرأ القائمة من `TEXT_CONDITION_TYPES` لا بشرط مكتوب هنا، فمقياس نصّي
 * جديد يُعلَن في موضع واحد وتلتقطه الواجهة والمحرّك معاً.
 */
export function isTextMetric(conditionType: BadgeConditionType): boolean {
  return (TEXT_CONDITION_TYPES as readonly string[]).includes(conditionType);
}
