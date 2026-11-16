/** ملخّص استبيان ختام المعسكر — دالة خالصة تُختبر بلا قاعدة بيانات. */

export type FeedbackRow = {
  overallRating: number;
  hadIssues: boolean;
  skillsImpact: 'FULLY' | 'PARTIALLY' | 'NOT_REALLY';
};

export type FeedbackSummary = {
  count: number;
  /** متوسط النجوم بمنزلة عشرية واحدة، و`null` حين لا ردود — لا صفر يوهم بتقييم سيئ. */
  averageRating: number | null;
  /** عدد الردود لكل نجمة من ١ إلى ٥ بالترتيب. */
  ratingDistribution: [number, number, number, number, number];
  issuesCount: number;
  skillsImpact: Record<FeedbackRow['skillsImpact'], number>;
};

export function summarizeBootcampFeedback(rows: readonly FeedbackRow[]): FeedbackSummary {
  const ratingDistribution: FeedbackSummary['ratingDistribution'] = [0, 0, 0, 0, 0];
  const skillsImpact: FeedbackSummary['skillsImpact'] = { FULLY: 0, PARTIALLY: 0, NOT_REALLY: 0 };
  let total = 0;
  let issuesCount = 0;
  for (const row of rows) {
    const index = row.overallRating - 1;
    if (index >= 0 && index < 5) ratingDistribution[index as 0 | 1 | 2 | 3 | 4] += 1;
    total += row.overallRating;
    if (row.hadIssues) issuesCount += 1;
    skillsImpact[row.skillsImpact] += 1;
  }
  return {
    count: rows.length,
    averageRating: rows.length ? Math.round((total / rows.length) * 10) / 10 : null,
    ratingDistribution,
    issuesCount,
    skillsImpact,
  };
}

/**
 * أقل عدد ردود يُنشر معه تقييم المعسكر للعموم.
 *
 * سببان: متوسطٌ من ردّين لا يمثّل المعسكر (نجمة واحدة تقلبه)، وعددٌ صغير
 * يكشف رأي أفراد بأعينهم لمن يعرف من حضر — والطالب وُعد أن إجاباته تصل
 * الفريق لا العموم. المجموع فوق هذا الحدّ رقمٌ لا يدلّ على أحد.
 */
export const PUBLIC_RATING_MIN_RESPONSES = 5;

export type PublicBootcampRating = {
  /** متوسط النجوم بمنزلة عشرية واحدة. */
  average: number;
  count: number;
  /** نسبة من قالوا إن المعسكر بنى مهاراتهم «تماماً» — عدد صحيح من ١٠٠. */
  skillsFullyPercent: number;
};

/**
 * ما يُعرض في صفحة المعسكر العامة: أرقام مجمّعة فقط، بلا نصّ ولا اسم.
 * `null` تحت الحدّ — الواجهة لا تعرض شيئاً، ولا تختلق تقييماً.
 */
export function publicBootcampRating(
  rows: readonly FeedbackRow[],
): PublicBootcampRating | null {
  const summary = summarizeBootcampFeedback(rows);
  if (summary.count < PUBLIC_RATING_MIN_RESPONSES || summary.averageRating === null) {
    return null;
  }
  return {
    average: summary.averageRating,
    count: summary.count,
    skillsFullyPercent: Math.round(
      (summary.skillsImpact.FULLY / summary.count) * 100,
    ),
  };
}

/** أقصى ما يُعرض من الآراء في صفحة المعسكر؛ العدد الكلي يُرسل معها. */
export const PUBLIC_REVIEWS_LIMIT = 12;

export type PublicBootcampReview = {
  id: string;
  /** الاسم الأول وحده — ما وافق الخرّيج على نشره. */
  name: string;
  rating: number;
  text: string;
  /** تاريخ كتابة الرأي، لا تاريخ اعتماده. */
  writtenAt: Date;
};

const ANONYMOUS_GRADUATE = 'خرّيج المعسكر';

/**
 * الاسم المنشور مع الرأي: أول كلمة من اسم الحساب.
 *
 * اسم حسابٍ على هيئة بريد أو بلا حرف واحد (أرقام، رموز) لا يُنشر كما هو: قد
 * يكون معرّفاً لا اسماً. والمركّب («عبد الله») يُحفظ كاملاً فلا يُبتر إلى «عبد».
 */
export function publicReviewerName(fullName: string | null | undefined): string {
  const words = (fullName ?? '').normalize('NFC').trim().split(/\s+/u).filter(Boolean);
  const first = words[0] ?? '';
  if (!first || first.includes('@') || !/\p{L}/u.test(first)) return ANONYMOUS_GRADUATE;
  const compound = /^(عبد|عبدال|أبو|ابو|أم|ام)$/u.test(first) && words[1];
  return (compound ? `${first} ${words[1]}` : first).slice(0, 40);
}

export function toPublicReview(row: {
  id: string;
  overallRating: number;
  publicReview: string | null;
  publicReviewConsentAt: Date | null;
  createdAt: Date;
  student: { fullName: string | null } | null;
}): PublicBootcampReview | null {
  if (!row.publicReview) return null;
  return {
    id: row.id,
    name: publicReviewerName(row.student?.fullName),
    rating: row.overallRating,
    text: row.publicReview,
    writtenAt: row.publicReviewConsentAt ?? row.createdAt,
  };
}
