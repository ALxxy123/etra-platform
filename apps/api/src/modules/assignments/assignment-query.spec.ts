import { describe, expect, it } from 'vitest';
import {
  createAssignmentSchema,
  listPendingSubmissionsQuerySchema,
  reviewSubmissionSchema,
  submitAssignmentSchema,
  updateAssignmentSchema,
} from './dto/assignment.dto';

describe('assignment DTO schemas', () => {
  it('persists project brief metadata and defaults backward-compatible fields', () => {
    expect(createAssignmentSchema.parse({
      courseId: '9e063be9-fd7c-41db-879f-2193b13563bf',
      title: 'Final project',
      kind: 'PROJECT',
      isRequired: true,
      requirements: 'Build the feature',
      deliverables: 'Repository URL',
      rubric: 'Correctness and clarity',
    })).toMatchObject({ kind: 'PROJECT', isRequired: true });
    expect(createAssignmentSchema.parse({
      courseId: '9e063be9-fd7c-41db-879f-2193b13563bf',
      title: 'Homework',
    })).toMatchObject({ kind: 'HOMEWORK', isRequired: false });
  });

  it('allows nullable assignment fields to be cleared on update', () => {
    expect(updateAssignmentSchema.parse({
      lessonId: null,
      description: null,
      requirements: null,
      deliverables: null,
      rubric: null,
      dueAt: null,
    })).toEqual({
      lessonId: null,
      description: null,
      requirements: null,
      deliverables: null,
      rubric: null,
      dueAt: null,
    });
  });

  it('requires nonempty content or an HTTP(S) file URL', () => {
    expect(submitAssignmentSchema.safeParse({ content: '   ' }).success).toBe(false);
    expect(submitAssignmentSchema.safeParse({}).success).toBe(false);
    expect(() =>
      submitAssignmentSchema.safeParse({ fileUrl: 'not a url' }),
    ).not.toThrow();
    expect(
      submitAssignmentSchema.safeParse({ fileUrl: 'not a url' }).success,
    ).toBe(false);
    expect(submitAssignmentSchema.safeParse({ fileUrl: 'ftp://files.test/a.pdf' }).success).toBe(false);
    expect(submitAssignmentSchema.safeParse({ fileUrl: 'https://files.test/a.pdf' }).success).toBe(true);
    expect(submitAssignmentSchema.parse({ content: '  answer  ' }).content).toBe('answer');
  });

  it('allows review scores up to the assignment maximum model limit', () => {
    expect(reviewSubmissionSchema.safeParse({ score: 1000 }).success).toBe(true);
    expect(reviewSubmissionSchema.safeParse({ score: 1001 }).success).toBe(false);
  });
});

/**
 * حدود ترقيم طابور المراجعة.
 *
 * السقف هو ما يمنع الالتفاف على الترقيم كلّه بـ`?pageSize=100000` — أي عودة
 * المشكلة التي جاء الترقيم لحلّها، بمعامل استعلام واحد.
 */
describe('listPendingSubmissionsQuerySchema', () => {
  it('يبدأ من الصفحة الأولى بحجم عشرين حين لا يُطلب شيء', () => {
    expect(listPendingSubmissionsQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
    });
  });

  it('يقبل الأرقام نصّاً — معاملات الاستعلام تصل نصوصاً دائماً', () => {
    expect(
      listPendingSubmissionsQuerySchema.parse({ page: '3', pageSize: '50' }),
    ).toEqual({ page: 3, pageSize: 50 });
  });

  it('يقبل السقف ١٠٠ ويرفض ما فوقه', () => {
    expect(
      listPendingSubmissionsQuerySchema.parse({ pageSize: 100 }).pageSize,
    ).toBe(100);
    expect(
      listPendingSubmissionsQuerySchema.safeParse({ pageSize: 101 }).success,
    ).toBe(false);
    expect(
      listPendingSubmissionsQuerySchema.safeParse({ pageSize: 100_000 }).success,
    ).toBe(false);
  });

  /** صفر وسالب يُنتجان `skip` سالباً — ترفضهما القاعدة، ويُرفضان هنا أولاً. */
  it('يرفض الصفحة أو الحجم غير الموجبين', () => {
    for (const bad of [0, -1, -100]) {
      expect(listPendingSubmissionsQuerySchema.safeParse({ page: bad }).success).toBe(
        false,
      );
      expect(
        listPendingSubmissionsQuerySchema.safeParse({ pageSize: bad }).success,
      ).toBe(false);
    }
  });

  it('يرفض الكسور والنصوص غير الرقمية', () => {
    expect(listPendingSubmissionsQuerySchema.safeParse({ page: 1.5 }).success).toBe(
      false,
    );
    expect(
      listPendingSubmissionsQuerySchema.safeParse({ page: 'صفحة' }).success,
    ).toBe(false);
  });
});
