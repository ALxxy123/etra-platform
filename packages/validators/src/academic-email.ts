/**
 * هل هذا العنوان بريد جامعي؟ — دالة خالصة مشتركة بين الواجهة والخادم.
 *
 * ### لماذا وُجدت
 *
 * البريد الجامعي في إترا **أداة توثيق لا هوية حساب**: يُثبت أن صاحبه طالب
 * فيستحق الخصم، ويُخزَّن في `users.studentEmail`. لكن لا شيء كان يمنع من
 * اتّخاذه بريداً أساسياً للحساب — ففعلها ناسٌ حقيقيون، فوقعوا في فخّ:
 * يسجّلون ببريدهم الجامعي، ثم لا يُكملون، ثم يعيدون التسجيل ببريد شخصي،
 * فيصير للشخص الواحد حسابان. (ثلاثة من ثلاثة سجّلوا ببريد جامعي هجروا
 * حسابهم ولم يدخلوا ولا مرّة.)
 *
 * ### لماذا لا تكفي `findUniversity`
 *
 * تلك تجيب عن سؤال آخر: «هل يطابق هذا البريد جامعة **مسجّلة عندنا**؟» وهي
 * البوّابة إلى الخصم فتشترط جامعة بعينها. أما هنا فالسؤال «هل هذا عنوان
 * أكاديمي أصلاً؟» — وجواب مبني على شكل النطاق وحده يشمل الجامعات التي لم
 * تُسجَّل بعد. (`tvtc.edu.sa` كان نطاقاً غير مدعوم يوم وقع فيه الفخّ.)
 *
 * فهما مصدران لحقيقتين مختلفتين، لا تكراراً لحقيقة واحدة.
 */

/**
 * الحكم على **آخر** لاحقتين لا على ورودهما في أي موضع.
 *
 * ⚠️ `domain.includes('edu')` أو `endsWith('edu.sa')` الساذجة تجعل
 * `ksu.edu.sa.evil.net` أكاديمياً — وهو نطاق يملكه أي أحد. نفس الخطر الذي
 * يحرس منه `matchesDomain` في وحدة التوثيق الطلابي.
 */
export function isAcademicEmail(raw: string): boolean {
  const domain = academicDomainOf(raw);
  if (!domain) return false;

  const labels = domain.split('.');
  if (labels.length < 2) return false;

  const tld = labels[labels.length - 1] ?? '';
  const beforeTld = labels[labels.length - 2] ?? '';

  // mit.edu
  if (tld === 'edu') return true;
  // ksu.edu.sa · unimelb.edu.au — رمز الدولة حرفان دائماً
  if (beforeTld === 'edu' && tld.length === 2) return true;
  // ox.ac.uk · u-tokyo.ac.jp
  if (beforeTld === 'ac' && tld.length === 2) return true;

  return false;
}

/** الجزء بعد `@` موحَّد الصيغة، أو `null` إن لم يكن العنوان بريداً معقولاً. */
function academicDomainOf(raw: string): string | null {
  const normalized = raw.trim().toLowerCase();
  const at = normalized.lastIndexOf('@');
  if (at <= 0 || at === normalized.length - 1) return null;

  const domain = normalized.slice(at + 1);
  if (!domain.includes('.') || /\s/.test(domain)) return null;
  return domain;
}

/**
 * رسالة واحدة لكل موضع يمنع.
 *
 * تُصاغ **مخرجاً لا حائطاً**: من يُمنع الآن هو نفسه من نريده أن يُكمل ويحصل
 * على خصمه. رسالة «غير مسموح» كانت ستطرده إلى نفس الفخّ من باب آخر.
 */
export const ACADEMIC_EMAIL_MESSAGE =
  'هذا بريد جامعي، وهو عندنا للتوثيق لا لإنشاء الحساب. أنشئ حسابك ببريدك الشخصي، ثم وثّق بريدك الجامعي من صفحة الخصم الطلابي لتحصل على الخصم.';
