import { describe, expect, it } from 'vitest';
import {
  BOOTCAMP_REVIEW_MAX_LENGTH,
  bootcampFeedbackSchema,
  bootcampReviewDecisionSchema,
  bootcampReviewSchema,
} from './certificate.schema';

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
      publicReview: null,
      publishConsent: false,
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

describe('bootcamp public review', () => {
  const review = 'تعلّمت بناء مشروع كامل من الصفر مع مرشد متابع.';

  it('keeps the survey valid without a review and stores no consent for nothing', () => {
    const parsed = bootcampFeedbackSchema.parse({ ...base, publicReview: '   ', publishConsent: true });
    expect(parsed.publicReview).toBeNull();
    expect(parsed.publishConsent).toBe(false);
  });

  it('refuses a review in the survey without explicit consent', () => {
    for (const publishConsent of [undefined, false]) {
      const result = bootcampFeedbackSchema.safeParse({ ...base, publicReview: review, publishConsent });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0]?.path).toEqual(['publishConsent']);
    }
    expect(bootcampFeedbackSchema.parse({ ...base, publicReview: `  ${review} `, publishConsent: true })).toMatchObject({
      publicReview: review,
      publishConsent: true,
    });
  });

  it('refuses a review too short to help a reader', () => {
    const result = bootcampFeedbackSchema.safeParse({ ...base, publicReview: 'ممتاز', publishConsent: true });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.path).toEqual(['publicReview']);
    expect(bootcampReviewSchema.safeParse({ text: 'ممتاز', consent: true }).success).toBe(false);
  });

  it('normalizes the standalone review and bounds its length', () => {
    expect(bootcampReviewSchema.parse({ text: `  ${review}\n\n\n\nشكراً   لكم `, consent: true }).text).toBe(`${review}\n\nشكراً لكم`);
    expect(bootcampReviewSchema.safeParse({ text: 'ا'.repeat(BOOTCAMP_REVIEW_MAX_LENGTH + 1), consent: true }).success).toBe(false);
    expect(bootcampReviewSchema.safeParse({ text: 'ا'.repeat(BOOTCAMP_REVIEW_MAX_LENGTH), consent: true }).success).toBe(true);
  });

  it('never accepts a standalone review without consent', () => {
    expect(bootcampReviewSchema.safeParse({ text: review }).success).toBe(false);
    expect(bootcampReviewSchema.safeParse({ text: review, consent: false }).success).toBe(false);
  });

  it('ties an admin decision to the text that was reviewed', () => {
    expect(bootcampReviewDecisionSchema.safeParse({ decision: 'APPROVED' }).success).toBe(false);
    expect(bootcampReviewDecisionSchema.safeParse({ decision: 'PENDING', reviewedText: review }).success).toBe(false);
    expect(bootcampReviewDecisionSchema.parse({ decision: 'REJECTED', reviewedText: review })).toEqual({ decision: 'REJECTED', reviewedText: review });
  });
});
