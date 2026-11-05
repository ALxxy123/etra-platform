import { describe, expect, it } from 'vitest';
import { bootcampFeedbackSchema } from './certificate.schema';

const base = {
  enrollmentId: '00000000-0000-4000-8000-000000000001',
  overallRating: 5,
  hadIssues: false,
  skillsImpact: 'FULLY',
};

describe('bootcamp feedback', () => {
  it('accepts the minimal answers and nulls the optional texts', () => {
    expect(bootcampFeedbackSchema.parse(base)).toEqual({
      ...base,
      issuesDetails: null,
      improvementSuggestions: null,
      etraSuggestions: null,
    });
  });

  it('rejects ratings outside 1–5 and non-integers', () => {
    for (const overallRating of [0, 6, 3.5]) {
      expect(bootcampFeedbackSchema.safeParse({ ...base, overallRating }).success).toBe(false);
    }
  });

  it('requires details when the student reports issues', () => {
    const result = bootcampFeedbackSchema.safeParse({ ...base, hadIssues: true, issuesDetails: '   ' });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.path).toEqual(['issuesDetails']);
    expect(
      bootcampFeedbackSchema.parse({ ...base, hadIssues: true, issuesDetails: '  تأخر  الفيديو ' }).issuesDetails,
    ).toBe('تأخر الفيديو');
  });

  it('drops stale issue details when the answer is no', () => {
    expect(bootcampFeedbackSchema.parse({ ...base, issuesDetails: 'نص قديم' }).issuesDetails).toBeNull();
  });

  it('requires an answer to the issues and skills questions', () => {
    expect(bootcampFeedbackSchema.safeParse({ ...base, hadIssues: undefined }).success).toBe(false);
    expect(bootcampFeedbackSchema.safeParse({ ...base, skillsImpact: 'MAYBE' }).success).toBe(false);
  });

  it('caps free text length after trimming', () => {
    expect(bootcampFeedbackSchema.safeParse({ ...base, etraSuggestions: 'ا'.repeat(2001) }).success).toBe(false);
    expect(bootcampFeedbackSchema.safeParse({ ...base, etraSuggestions: ` ${'ا'.repeat(2000)} ` }).success).toBe(true);
  });
});
