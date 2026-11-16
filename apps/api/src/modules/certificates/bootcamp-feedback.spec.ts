import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PUBLIC_RATING_MIN_RESPONSES, publicBootcampRating, publicReviewerName, summarizeBootcampFeedback, toPublicReview } from './bootcamp-feedback';
import { CertificateEligibilityError } from './certificate-eligibility.error';
import { CertificatesService } from './certificates.service';

const ENROLLMENT = '00000000-0000-4000-8000-000000000001';
const answers = { enrollmentId: ENROLLMENT, overallRating: 4, hadIssues: true, issuesDetails: ' انقطع  البث ', skillsImpact: 'PARTIALLY' };

function serviceWith(prisma: unknown) {
  const service = new CertificatesService(
    prisma as never,
    { create: vi.fn() } as never,
    { emitToUser: vi.fn() } as never,
    { get: vi.fn() } as never,
    { dispatch: vi.fn() } as never,
    { send: vi.fn() } as never,
  );
  const internals = service as unknown as Record<string, (...args: unknown[]) => unknown>;
  return {
    service,
    validate: vi.spyOn(internals, 'validateEnrollment' as never).mockResolvedValue({ certificateManualPending: false } as never),
    completion: vi.spyOn(internals, 'assertAutomaticCompletion' as never).mockResolvedValue(undefined as never),
    requiredWork: vi.spyOn(internals, 'assertRequiredWorkCompleted' as never).mockResolvedValue(undefined as never),
  };
}

function prismaFor(options: { kind?: string; feedback?: { createdAt: Date } | null; certificate?: { id: string } | null } = {}) {
  return {
    enrollment: {
      findFirst: vi.fn().mockResolvedValue({
        id: ENROLLMENT,
        courseId: 'course-1',
        course: { kind: options.kind ?? 'BOOTCAMP' },
        certificate: options.certificate ?? null,
        bootcampFeedback: options.feedback ?? null,
      }),
    },
    bootcampFeedback: {
      create: vi.fn(async () => ({ createdAt: new Date('2026-11-05T10:00:00Z') })),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    course: { findUnique: vi.fn().mockResolvedValue({ kind: options.kind ?? 'BOOTCAMP' }) },
    certificate: { findUnique: vi.fn().mockResolvedValue(null) },
  };
}

describe('bootcamp feedback submission', () => {
  it('stores normalized answers once the bootcamp is complete', async () => {
    const prisma = prismaFor();
    const { service, completion, requiredWork } = serviceWith(prisma);
    await expect(service.submitFeedback('student-1', answers)).resolves.toMatchObject({ submitted: true });
    expect(completion).toHaveBeenCalled();
    expect(requiredWork).toHaveBeenCalledWith('student-1', 'course-1');
    expect(prisma.bootcampFeedback.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        enrollmentId: ENROLLMENT, studentId: 'student-1', courseId: 'course-1',
        overallRating: 4, hadIssues: true, issuesDetails: 'انقطع البث',
        improvementSuggestions: null, etraSuggestions: null, skillsImpact: 'PARTIALLY',
      }),
    }));
  });

  it('only looks up the enrollment owned by the caller', async () => {
    const prisma = prismaFor();
    prisma.enrollment.findFirst.mockResolvedValue(null);
    await expect(serviceWith(prisma).service.submitFeedback('intruder', answers)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.enrollment.findFirst.mock.calls[0]?.[0].where).toMatchObject({ studentId: 'intruder', deletedAt: null });
    expect(prisma.bootcampFeedback.create).not.toHaveBeenCalled();
  });

  it('refuses feedback before the bootcamp is complete', async () => {
    const prisma = prismaFor();
    const { service, completion } = serviceWith(prisma);
    completion.mockRejectedValue(new CertificateEligibilityError('لم ينتهِ المعسكر'));
    await expect(service.submitFeedback('student-1', answers)).rejects.toBeInstanceOf(CertificateEligibilityError);
    expect(prisma.bootcampFeedback.create).not.toHaveBeenCalled();
  });

  it('is idempotent: a second submission does not overwrite the first', async () => {
    const createdAt = new Date('2026-11-01T08:00:00Z');
    const prisma = prismaFor({ feedback: { createdAt } });
    await expect(serviceWith(prisma).service.submitFeedback('student-1', answers)).resolves.toEqual({ submitted: true, submittedAt: createdAt });
    expect(prisma.bootcampFeedback.create).not.toHaveBeenCalled();
  });

  it('resolves a concurrent double submit to the stored response', async () => {
    const prisma = prismaFor();
    const createdAt = new Date('2026-11-05T09:59:59Z');
    prisma.bootcampFeedback.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' }));
    prisma.bootcampFeedback.findUnique.mockResolvedValue({ createdAt });
    await expect(serviceWith(prisma).service.submitFeedback('student-1', answers)).resolves.toEqual({ submitted: true, submittedAt: createdAt });
  });

  it('rejects feedback for a non-bootcamp course', async () => {
    const prisma = prismaFor({ kind: 'COURSE' });
    await expect(serviceWith(prisma).service.submitFeedback('student-1', answers)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('bootcamp public review', () => {
  const REVIEW = 'تعلّمت بناء مشروع كامل من الصفر مع مرشد متابع.';
  const FEEDBACK = '00000000-0000-4000-8000-0000000000fb';

  function reviewPrisma(existing: { publicReview: string | null; publicReviewStatus: string | null } | null) {
    return {
      bootcampFeedback: {
        findFirst: vi.fn().mockResolvedValue(existing ? { id: FEEDBACK, ...existing } : null),
        update: vi.fn(async ({ data }: { data: { publicReview: string; publicReviewStatus: string } }) => ({ publicReview: data.publicReview, publicReviewStatus: data.publicReviewStatus })),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({ studentId: 'student-1', course: { title: 'معسكر البيانات', slug: 'data' } }),
      },
    };
  }

  function serviceAndNotifications(prisma: unknown) {
    const notifications = { create: vi.fn() };
    const service = new CertificatesService(
      prisma as never,
      notifications as never,
      { emitToUser: vi.fn() } as never,
      { get: vi.fn() } as never,
      { dispatch: vi.fn() } as never,
      { send: vi.fn() } as never,
    );
    return { service, notifications };
  }

  it('stores the survey review as pending only with consent', async () => {
    const prisma = prismaFor();
    await serviceWith(prisma).service.submitFeedback('student-1', { ...answers, publicReview: REVIEW, publishConsent: true });
    expect(prisma.bootcampFeedback.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ publicReview: REVIEW, publicReviewStatus: 'PENDING', publicReviewConsentAt: expect.any(Date) }),
    }));

    const silent = prismaFor();
    await serviceWith(silent).service.submitFeedback('student-1', answers);
    const data = (silent.bootcampFeedback.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(data).not.toHaveProperty('publicReview');
    expect(data).not.toHaveProperty('publicReviewStatus');
  });

  it('sends every edit back to moderation and clears the old decision', async () => {
    const prisma = reviewPrisma({ publicReview: 'نص قديم معتمد من قبل للنشر', publicReviewStatus: 'APPROVED' });
    const { service } = serviceAndNotifications(prisma);
    await expect(service.saveMyReview('student-1', ENROLLMENT, { text: REVIEW, consent: true })).resolves.toEqual({ text: REVIEW, status: 'PENDING' });
    expect(prisma.bootcampFeedback.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { enrollmentId: ENROLLMENT, studentId: 'student-1', enrollment: { deletedAt: null } },
    }));
    expect(prisma.bootcampFeedback.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ publicReviewStatus: 'PENDING', publicReviewDecidedAt: null, publicReviewDecidedById: null }),
    }));
  });

  it('keeps an approved review published when the same text is resubmitted', async () => {
    const prisma = reviewPrisma({ publicReview: REVIEW, publicReviewStatus: 'APPROVED' });
    const { service } = serviceAndNotifications(prisma);
    await expect(service.saveMyReview('student-1', ENROLLMENT, { text: ` ${REVIEW} `, consent: true })).resolves.toEqual({ text: REVIEW, status: 'APPROVED' });
    expect(prisma.bootcampFeedback.update).not.toHaveBeenCalled();
  });

  it('refuses a review from someone who never answered the survey, and without consent', async () => {
    const { service } = serviceAndNotifications(reviewPrisma(null));
    await expect(service.saveMyReview('intruder', ENROLLMENT, { text: REVIEW, consent: true })).rejects.toBeInstanceOf(NotFoundException);
    const owned = reviewPrisma({ publicReview: null, publicReviewStatus: null });
    await expect(serviceAndNotifications(owned).service.saveMyReview('student-1', ENROLLMENT, { text: REVIEW })).rejects.toThrow();
    expect(owned.bootcampFeedback.update).not.toHaveBeenCalled();
  });

  it('withdrawal erases the text itself, scoped to its owner', async () => {
    const prisma = reviewPrisma({ publicReview: REVIEW, publicReviewStatus: 'APPROVED' });
    const { service } = serviceAndNotifications(prisma);
    await expect(service.withdrawMyReview('student-1', ENROLLMENT)).resolves.toEqual({ text: null, status: null });
    expect(prisma.bootcampFeedback.updateMany).toHaveBeenCalledWith({
      where: { enrollmentId: ENROLLMENT, studentId: 'student-1' },
      data: { publicReview: null, publicReviewStatus: null, publicReviewConsentAt: null, publicReviewDecidedAt: null, publicReviewDecidedById: null },
    });
    prisma.bootcampFeedback.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.withdrawMyReview('intruder', ENROLLMENT)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('approves exactly the text the admin read, records who decided, and tells the student', async () => {
    const prisma = reviewPrisma({ publicReview: REVIEW, publicReviewStatus: 'PENDING' });
    const { service, notifications } = serviceAndNotifications(prisma);
    await expect(service.decideReview(FEEDBACK, { decision: 'APPROVED', reviewedText: REVIEW }, 'admin-1')).resolves.toEqual({ id: FEEDBACK, status: 'APPROVED' });
    expect(prisma.bootcampFeedback.updateMany).toHaveBeenCalledWith({
      where: { id: FEEDBACK, publicReview: REVIEW },
      data: { publicReviewStatus: 'APPROVED', publicReviewDecidedAt: expect.any(Date), publicReviewDecidedById: 'admin-1' },
    });
    expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'student-1', type: 'SYSTEM' }));
  });

  it('refuses a decision on a review edited or withdrawn after it was shown', async () => {
    const prisma = reviewPrisma({ publicReview: 'نص جديد كتبه الطالب بعد التحميل', publicReviewStatus: 'PENDING' });
    prisma.bootcampFeedback.updateMany.mockResolvedValue({ count: 0 });
    const { service, notifications } = serviceAndNotifications(prisma);
    await expect(service.decideReview(FEEDBACK, { decision: 'APPROVED', reviewedText: REVIEW }, 'admin-1')).rejects.toBeInstanceOf(ConflictException);
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('rejecting stays silent and a failed notification never undoes an approval', async () => {
    const prisma = reviewPrisma({ publicReview: REVIEW, publicReviewStatus: 'PENDING' });
    const { service, notifications } = serviceAndNotifications(prisma);
    await service.decideReview(FEEDBACK, { decision: 'REJECTED', reviewedText: REVIEW }, 'admin-1');
    expect(notifications.create).not.toHaveBeenCalled();
    notifications.create.mockRejectedValue(new Error('down'));
    await expect(service.decideReview(FEEDBACK, { decision: 'APPROVED', reviewedText: REVIEW }, 'admin-1')).resolves.toEqual({ id: FEEDBACK, status: 'APPROVED' });
  });
});

describe('public review projection', () => {
  it('publishes the first name only, keeping compound names whole', () => {
    expect(publicReviewerName('سارة أحمد العتيبي')).toBe('سارة');
    expect(publicReviewerName('  عبد الله محمد ')).toBe('عبد الله');
    expect(publicReviewerName('Sara Ahmed')).toBe('Sara');
  });

  it('never publishes an identifier in place of a name', () => {
    for (const name of [null, undefined, '', '   ', 'sara@example.com', '0551234567', '---'])
      expect(publicReviewerName(name)).toBe('خرّيج المعسكر');
  });

  it('carries only the review, the rating, the first name and the date', () => {
    const consentAt = new Date('2026-11-10T09:00:00Z');
    const view = toPublicReview({
      id: 'fb-1', overallRating: 5, publicReview: 'رأي منشور', publicReviewConsentAt: consentAt,
      createdAt: new Date('2026-11-01T09:00:00Z'), student: { fullName: 'سارة أحمد' },
    });
    expect(view).toEqual({ id: 'fb-1', name: 'سارة', rating: 5, text: 'رأي منشور', writtenAt: consentAt });
    expect(toPublicReview({ id: 'fb-2', overallRating: 5, publicReview: null, publicReviewConsentAt: null, createdAt: new Date(), student: null })).toBeNull();
  });
});

describe('certificate claim gate', () => {
  const claim = { enrollmentId: ENROLLMENT, studentName: 'محمد علي', confirmed: true };
  function claimPrisma(kind: string, feedback: { id: string } | null) {
    return {
      enrollment: { findFirst: vi.fn().mockResolvedValue({ id: ENROLLMENT, courseId: 'course-1', studentId: 'student-1' }) },
      certificate: { findUnique: vi.fn().mockResolvedValue(null) },
      course: { findUnique: vi.fn().mockResolvedValue({ kind }) },
      bootcampFeedback: { findUnique: vi.fn().mockResolvedValue(feedback) },
    };
  }

  it('blocks a bootcamp certificate until the feedback is submitted', async () => {
    const { service } = serviceWith(claimPrisma('BOOTCAMP', null));
    const generate = vi.spyOn(service, 'generate');
    await expect(service.claim('student-1', claim)).rejects.toThrow('استبيان ختام المعسكر');
    expect(generate).not.toHaveBeenCalled();
  });

  it('issues once the feedback exists', async () => {
    const { service } = serviceWith(claimPrisma('BOOTCAMP', { id: 'fb' }));
    const generate = vi.spyOn(service, 'generate').mockResolvedValue({ status: 'ISSUED' } as never);
    vi.spyOn(service as unknown as { publicCertificate: () => unknown }, 'publicCertificate').mockReturnValue({ ok: true });
    await expect(service.claim('student-1', claim)).resolves.toEqual({ ok: true });
    expect(generate).toHaveBeenCalled();
  });

  it('does not ask courses for bootcamp feedback', async () => {
    const prisma = claimPrisma('COURSE', null);
    const { service } = serviceWith(prisma);
    vi.spyOn(service, 'generate').mockResolvedValue({ status: 'ISSUED' } as never);
    vi.spyOn(service as unknown as { publicCertificate: () => unknown }, 'publicCertificate').mockReturnValue({ ok: true });
    await expect(service.claim('student-1', claim)).resolves.toEqual({ ok: true });
    expect(prisma.bootcampFeedback.findUnique).not.toHaveBeenCalled();
  });
});

describe('summarizeBootcampFeedback', () => {
  it('reports null average with no responses', () => {
    expect(summarizeBootcampFeedback([])).toMatchObject({ count: 0, averageRating: null, ratingDistribution: [0, 0, 0, 0, 0] });
  });

  it('aggregates ratings, issues and skills impact', () => {
    const summary = summarizeBootcampFeedback([
      { overallRating: 5, hadIssues: false, skillsImpact: 'FULLY' },
      { overallRating: 4, hadIssues: true, skillsImpact: 'PARTIALLY' },
      { overallRating: 4, hadIssues: false, skillsImpact: 'FULLY' },
    ]);
    expect(summary).toEqual({
      count: 3, averageRating: 4.3, ratingDistribution: [0, 0, 0, 2, 1], issuesCount: 1,
      skillsImpact: { FULLY: 2, PARTIALLY: 1, NOT_REALLY: 0 },
    });
  });
});

describe('publicBootcampRating', () => {
  const row = (
    overallRating: number,
    skillsImpact: 'FULLY' | 'PARTIALLY' | 'NOT_REALLY' = 'FULLY',
  ) => ({ overallRating, hadIssues: false, skillsImpact });

  it('لا ينشر شيئاً تحت حدّ الردود — ولا عند انعدامها', () => {
    expect(publicBootcampRating([])).toBeNull();
    expect(
      publicBootcampRating(
        Array.from({ length: PUBLIC_RATING_MIN_RESPONSES - 1 }, () => row(5)),
      ),
    ).toBeNull();
  });

  it('ينشر المتوسط والعدد ونسبة «تماماً» عند بلوغ الحدّ', () => {
    const rating = publicBootcampRating([
      row(5),
      row(5),
      row(4),
      row(4, 'PARTIALLY'),
      row(3, 'NOT_REALLY'),
    ]);
    expect(rating).toEqual({ average: 4.2, count: 5, skillsFullyPercent: 60 });
  });

  it('لا يجمّل تقييماً منخفضاً ولا يحمل غير الأرقام المجمّعة', () => {
    const rating = publicBootcampRating(
      Array.from({ length: 6 }, () => row(2, 'NOT_REALLY')),
    );
    expect(rating).toEqual({ average: 2, count: 6, skillsFullyPercent: 0 });
    expect(Object.keys(rating!).sort()).toEqual([
      'average',
      'count',
      'skillsFullyPercent',
    ]);
  });
});
