/**
 * مطابقة نطاق البريد الجامعي — دوال خالصة بلا قاعدة بيانات.
 *
 * ### لماذا هذا الملف أمنيّ لا شكليّ
 *
 * هذه الدوال هي **البوّابة الوحيدة** بين «بريد يدّعي صاحبه أنه جامعي» وبين
 * خصم دائم على الحساب. خطأ مطابقة واحد هنا يعني خصماً لكل من يملك نطاقاً
 * يشبه نطاق جامعة — و`endsWith` الساذجة تفعل ذلك بالضبط:
 * `evilksu.edu.sa`.endsWith(`ksu.edu.sa`) تساوي `true`.
 *
 * فالمطابقة تشترط حدّ نقطة: إمّا النطاق نفسه، أو نطاق فرعي منه.
 */

export type MatchableUniversity = {
  id: string;
  name: string;
  acceptedDomains: string[];
};

/**
 * يوحّد صيغة البريد: قصّ وتصغير.
 *
 * **لا يُزال ما بعد `+`**: بعض الجامعات تسمح بعناوين فرعية مشروعة، وحذفها
 * كان سيدمج بريدين مختلفين في واحد. والحماية من إعادة الاستخدام مصدرها قيد
 * التفرّد في القاعدة لا تطبيع العنوان.
 */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** الجزء بعد `@`، أو `null` إن لم يكن العنوان بريداً معقولاً. */
export function domainOf(email: string): string | null {
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf('@');
  if (at <= 0 || at === normalized.length - 1) return null;

  const domain = normalized.slice(at + 1);
  // نطاق بلا نقطة أو بمسافة ليس نطاقاً
  if (!domain.includes('.') || /\s/.test(domain)) return null;
  return domain;
}

/**
 * هل ينتمي النطاق إلى النطاق المقبول؟
 *
 * يقبل التطابق التام والنطاقات الفرعية (`s.ksu.edu.sa` ضمن `ksu.edu.sa`)،
 * ويرفض التشابه اللاحق (`evilksu.edu.sa`) لأنه يشترط النقطة قبل اللاحقة.
 */
export function matchesDomain(domain: string, accepted: string): boolean {
  const target = accepted.trim().toLowerCase().replace(/^@/, '');
  if (!target) return false;
  if (domain === target) return true;
  return domain.endsWith(`.${target}`);
}

/** أول جامعة يطابق أحد نطاقاتها، أو `null`. */
export function findUniversity<T extends MatchableUniversity>(
  email: string,
  universities: T[],
): T | null {
  const domain = domainOf(email);
  if (!domain) return null;
  return (
    universities.find((university) =>
      university.acceptedDomains.some((accepted) =>
        matchesDomain(domain, accepted),
      ),
    ) ?? null
  );
}

/**
 * تطبيع قائمة نطاقات كما يكتبها الأدمن: يقبل `@ksu.edu.sa` و`KSU.EDU.SA`
 * ويُخرجها موحّدة بلا تكرار.
 *
 * التطبيع عند الكتابة لا عند المطابقة: المطابقة تجري آلاف المرّات والكتابة
 * مرّة، وترك التطبيع للمطابقة يخفي البيانات المشوّهة عن الأدمن الذي كتبها.
 */
export function normalizeDomains(raw: string[]): string[] {
  const cleaned = raw
    .map((entry) => entry.trim().toLowerCase().replace(/^@/, ''))
    .filter((entry) => entry.length > 0 && entry.includes('.') && !/\s/.test(entry));
  return [...new Set(cleaned)];
}
