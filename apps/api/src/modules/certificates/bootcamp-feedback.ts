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
