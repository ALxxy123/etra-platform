import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { SubmissionReviewService } from './submission-review.service';

const MENTOR = { id: 'mentor-1', role: 'MENTOR' } as never;
const OTHER_MENTOR = { id: 'mentor-2', role: 'MENTOR' } as never;
const ADMIN = { id: 'admin-1', role: 'ADMIN' } as never;

type Overrides = {
  submission?: Record<string, unknown>;
  assignment?: Record<string, unknown>;
  /** أزواج الإشراف (تسجيل نشط بإسناد المرشد أو مرشد الدورة) */
  supervised?: Array<{ studentId: string; courseId: string }>;
  /** طلاب الإسناد الشامل وتسجيلاتهم النشطة */
  delegated?: Array<{ studentId: string; courseId: string }>;
  certificate?: { id: string; certificateNumber: string } | null;
  updateCount?: number;
};

function fixture(o: Overrides = {}) {
  const assignment = {
    id: 'assignment-1',
    title: 'المشروع النهائي',
    maxScore: 100,
    kind: 'PROJECT',
    isRequired: true,
    courseId: 'course-1',
    dueAt: null,
    deletedAt: null,
    ...o.assignment,
  };
  const current = {
    id: 'submission-1',
    assignmentId: 'assignment-1',
    studentId: 'student-1',
    content: 'رابط الهوية البصرية',
    fileUrl: 'https://behance.net/x',
    status: 'GRADED',
    score: 80,
    feedback: 'عمل جيد',
    certificatePassed: true,
    reviewedById: 'mentor-1',
    submittedAt: new Date('2026-12-01T10:00:00Z'),
    reviewedAt: new Date('2026-12-02T10:00:00Z'),
    version: 2,
    attempt: 1,
    reopenReason: null,
    reopenInstructions: null,
    reopenedAt: null,
    reopenedById: null,
    resubmitDueAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...o.submission,
  };
  let written: Record<string, unknown> = {};
  const updateMany = vi.fn(async (args: { data: Record<string, unknown> }) => {
    written = args.data;
    return { count: o.updateCount ?? 1 };
  });
  const after = () => ({
    ...current,
    ...Object.fromEntries(
      Object.entries(written).filter(([, v]) => !(v && typeof v === 'object' && 'increment' in (v as object))),
    ),
    version: current.version + 1,
  });
  const event = vi.fn().mockResolvedValue({});
  const supervised = o.supervised ?? [{ studentId: 'student-1', courseId: 'course-1' }];
  const delegated = o.delegated ?? [];
  const prisma = {
    assignmentSubmission: {
      findUnique: vi.fn().mockResolvedValue({ ...current, assignment }),
      findUniqueOrThrow: vi.fn(async () => (Object.keys(written).length ? after() : current)),
      updateMany,
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      groupBy: vi.fn().mockResolvedValue([
        { status: 'SUBMITTED', _count: { _all: 3 } },
        { status: 'GRADED', _count: { _all: 5 } },
      ]),
    },
    assignmentSubmissionEvent: { create: event, findMany: vi.fn().mockResolvedValue([]) },
    enrollment: {
      findMany: vi.fn(async (args: { where: Record<string, unknown> }) => {
        // نداء الإسناد الشامل يُميَّز بقائمة الطلاب.
        const studentFilter = (args.where as { studentId?: unknown }).studentId;
        if (studentFilter && typeof studentFilter === "object") return delegated;
        if ((args.where as { AND?: unknown }).AND) return supervised;
        return [{ id: 'enrollment-1' }];
      }),
    },
    mentorStudent: {
      findMany: vi.fn().mockResolvedValue(delegated.map((p) => ({ studentId: p.studentId }))),
    },
    certificate: { findFirst: vi.fn().mockResolvedValue(o.certificate ?? null) },
    user: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  const notify = vi.fn().mockResolvedValue({});
  const emit = vi.fn();
  const badge = vi.fn().mockResolvedValue(undefined);
  const dispatch = vi.fn().mockResolvedValue(undefined);
  const impact = vi.fn().mockResolvedValue({
    enrollmentId: 'enrollment-1',
    certificate: o.certificate ? { ...o.certificate, status: 'ISSUED', issuedAt: new Date() } : null,
    before: { status: 'READY', headline: '', projectsPassed: 1, projectsTotal: 1, requiredDone: 1, requiredTotal: 1 },
    after: { status: 'BLOCKED', headline: '', projectsPassed: 0, projectsTotal: 1, requiredDone: 0, requiredTotal: 1 },
  });
  const service = new SubmissionReviewService(
    prisma as never,
    { create: notify } as never,
    { emitToUser: emit } as never,
    { dispatch: badge } as never,
    { dispatch } as never,
    { submissionImpact: impact } as never,
  );
  return { service, prisma, updateMany, event, notify, emit, badge, dispatch, impact, written: () => written };
}

describe('SubmissionReviewService — النطاق والحارس', () => {
  it('المرشد خارج النطاق لا يرى التسليم ولا يعدّله (403)', async () => {
    const { service, updateMany } = fixture({ supervised: [] });
    await expect(service.detail(OTHER_MENTOR, 'submission-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.review(OTHER_MENTOR, 'submission-1', { score: 90, status: 'GRADED', certificatePassed: true, reason: 'تصحيح خطأ' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('الإشراف على الطالب في معسكر آخر لا يفتح تسليماته هنا', async () => {
    const { service } = fixture({ supervised: [{ studentId: 'student-1', courseId: 'course-OTHER' }] });
    await expect(service.ensureCanManage(MENTOR, 'submission-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('الإسناد الشامل يفتح الواجبات ولا يفتح اعتماد المشروع', async () => {
    const delegated = [{ studentId: 'student-1', courseId: 'course-1' }];
    const project = fixture({ supervised: [], delegated });
    await expect(project.service.ensureCanManage(MENTOR, 'submission-1')).rejects.toThrow('لا يمكنك اعتماد');
    const homework = fixture({ supervised: [], delegated, assignment: { kind: 'HOMEWORK' } });
    await expect(homework.service.ensureCanManage(MENTOR, 'submission-1')).resolves.toMatchObject({ id: 'submission-1' });
  });

  it('الطالب لا يملك المسار أصلاً', async () => {
    const { service } = fixture();
    await expect(
      service.review({ id: 'student-1', role: 'STUDENT' } as never, 'submission-1', { score: 100, status: 'GRADED', certificatePassed: true }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('الأدمن يدير أي تسليم', async () => {
    const { service } = fixture({ supervised: [] });
    await expect(service.ensureCanManage(ADMIN, 'submission-1')).resolves.toMatchObject({ id: 'submission-1' });
  });
});

describe('SubmissionReviewService.list', () => {
  it('يطبّق النطاق والتبويب والتصفية في الخادم ويعيد عدّادات التبويبات', async () => {
    const { service, prisma } = fixture();
    const result = await service.list(MENTOR, {
      tab: 'GRADED',
      q: 'خالد',
      courseId: '00000000-0000-4000-8000-000000000001',
      decision: 'PASSED',
      submittedFrom: '2026-12-01',
      page: 2,
      pageSize: 10,
    });
    const args = prisma.assignmentSubmission.findMany.mock.calls[0]![0];
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    const json = JSON.stringify(args.where);
    expect(json).toContain('"status":"GRADED"');
    expect(json).toContain('"contains":"خالد"');
    expect(json).toContain('"certificatePassed":true');
    // ٠٠:٠٠ بتوقيت الرياض = ٢١:٠٠ UTC من اليوم السابق.
    expect(json).toContain('2026-11-30T21:00:00.000Z');
    expect(json).toContain('"studentId":{"in":["student-1"]}');
    expect(result.counts).toEqual({ PENDING: 3, REVIEWED: 0, GRADED: 5, RETURNED: 0, ALL: 8 });
  });

  it('نطاقٌ فارغ لا يعني «كل التسليمات»', async () => {
    const { service, prisma } = fixture({ supervised: [] });
    await service.list(MENTOR, { tab: 'ALL', page: 1, pageSize: 20 });
    expect(JSON.stringify(prisma.assignmentSubmission.findMany.mock.calls[0]![0].where)).toContain('"id":{"in":[]}');
  });
});

describe('SubmissionReviewService.review', () => {
  it('يرفض درجة فوق الحد الأعلى', async () => {
    const { service } = fixture({ submission: { status: 'SUBMITTED' } });
    await expect(service.review(MENTOR, 'submission-1', { score: 101, status: 'GRADED', certificatePassed: true })).rejects.toThrow(/100/);
  });

  it('يرفض اعتماد المشروع بلا قرار صريح', async () => {
    const { service } = fixture({ submission: { status: 'SUBMITTED' } });
    await expect(service.review(MENTOR, 'submission-1', { score: 100, status: 'GRADED' })).rejects.toThrow('اختر اجتياز');
  });

  it('يرفض تعديل تقييمٍ قائم بلا سبب', async () => {
    const { service, updateMany } = fixture();
    await expect(
      service.review(MENTOR, 'submission-1', { score: 70, status: 'GRADED', certificatePassed: true }),
    ).rejects.toThrow('اكتب سبب');
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('يرفض الحفظ على نسخة قديمة (409) ولا يكتب شيئاً', async () => {
    const { service, updateMany } = fixture();
    await expect(
      service.review(MENTOR, 'submission-1', { score: 70, status: 'GRADED', certificatePassed: true, reason: 'إعادة احتساب', expectedVersion: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('خسارة سباق الكتابة (صفٌّ تغيّر داخل المعاملة) = 409 بلا سجلّ', async () => {
    const { service, event } = fixture({ updateCount: 0 });
    await expect(
      service.review(MENTOR, 'submission-1', { score: 70, status: 'GRADED', certificatePassed: true, reason: 'إعادة احتساب', expectedVersion: 2 }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(event).not.toHaveBeenCalled();
  });

  it('إعادة ما قُيّم إلى الطالب تمرّ من «إعادة فتح التسليم» وحدها', async () => {
    const { service } = fixture();
    await expect(
      service.review(MENTOR, 'submission-1', { score: 70, status: 'RETURNED', certificatePassed: false, reason: 'يحتاج تعديل' }),
    ).rejects.toThrow('إعادة فتح التسليم');
  });

  it('التقييم الأول: يسجّل REVIEWED بلقطتين ويعيد احتساب الشهادة ويمنح الوسام', async () => {
    const { service, event, dispatch, badge, notify, updateMany } = fixture({
      submission: { status: 'SUBMITTED', score: null, certificatePassed: null, reviewedById: null, feedback: null },
    });
    await service.review(MENTOR, 'submission-1', { score: 92, status: 'GRADED', certificatePassed: true, feedback: 'ممتاز', expectedVersion: 2 });
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'submission-1', version: 2 } }));
    const logged = event.mock.calls[0]![0].data;
    expect(logged).toMatchObject({ type: 'REVIEWED', fromStatus: 'SUBMITTED', toStatus: 'GRADED', actorId: 'mentor-1' });
    expect(logged.after).toMatchObject({ score: 92, certificatePassed: true });
    expect(dispatch).toHaveBeenCalledWith({ enrollmentId: 'enrollment-1', studentId: 'student-1', courseId: 'course-1' });
    expect(badge).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'PROJECT_COMPLETED' }));
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'تم تصحيح مهمتك' }));
  });

  it('تعديل الدرجة بسبب: يحفظ القديم والجديد والمنفّذ والسبب ويُشعر الطالب بالتحديث', async () => {
    const { service, event, notify } = fixture();
    await service.review(MENTOR, 'submission-1', { score: 95, status: 'GRADED', certificatePassed: true, reason: 'أغفلتُ معيار الطباعة', expectedVersion: 2 });
    const logged = event.mock.calls[0]![0].data;
    expect(logged.type).toBe('REVIEW_UPDATED');
    expect(logged.reason).toBe('أغفلتُ معيار الطباعة');
    expect(logged.before).toMatchObject({ score: 80, certificatePassed: true });
    expect(logged.after).toMatchObject({ score: 95, certificatePassed: true });
    expect(logged.metadata).toMatchObject({ certificateImpact: { before: 'READY', after: 'BLOCKED' } });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'تحديث تقييم مهمتك', message: expect.stringContaining('95') }));
  });

  it('إتمام مراجعة أوّلية لا يُعدّ تعديلاً (بلا سبب)', async () => {
    const { service, event } = fixture({ submission: { status: 'REVIEWED', certificatePassed: false } });
    await service.review(MENTOR, 'submission-1', { score: 85, status: 'GRADED', certificatePassed: true });
    expect(event.mock.calls[0]![0].data.type).toBe('REVIEWED');
  });

  describe('شهادة صادرة', () => {
    const certificate = { id: 'cert-1', certificateNumber: 'ETRA-2026-1' };

    it('المرشد لا يسحب اعتماد مشروعٍ صدرت شهادته — القرار للإدارة', async () => {
      const { service, updateMany } = fixture({ certificate });
      await expect(
        service.review(MENTOR, 'submission-1', { score: 50, status: 'GRADED', certificatePassed: false, reason: 'لم يستوفِ المعايير' }),
      ).rejects.toThrow('القرار للإدارة');
      expect(updateMany).not.toHaveBeenCalled();
    });

    it('تعديل الدرجة وحدها (القرار باقٍ «اجتاز») مسموح للمرشد', async () => {
      const { service, updateMany } = fixture({ certificate });
      await service.review(MENTOR, 'submission-1', { score: 85, status: 'GRADED', certificatePassed: true, reason: 'تصحيح جمع الدرجات' });
      expect(updateMany).toHaveBeenCalled();
    });

    it('الأدمن يلزمه إقرار صريح، والإقرار يُسجَّل والشهادة لا تُمسّ', async () => {
      const blocked = fixture({ certificate });
      await expect(
        blocked.service.review(ADMIN, 'submission-1', { score: 50, status: 'GRADED', certificatePassed: false, reason: 'قرار لجنة' }),
      ).rejects.toThrow('أكّد أنك تعلم');
      const allowed = fixture({ certificate });
      await allowed.service.review(ADMIN, 'submission-1', { score: 50, status: 'GRADED', certificatePassed: false, reason: 'قرار لجنة', acknowledgeIssuedCertificate: true });
      expect(allowed.event.mock.calls[0]![0].data.metadata).toMatchObject({ issuedCertificateAcknowledged: 'ETRA-2026-1' });
      expect(allowed.prisma).not.toHaveProperty('certificate.update');
    });
  });
});

describe('SubmissionReviewService.reopen', () => {
  const future = () => new Date(Date.now() + 3 * 86_400_000).toISOString();

  it('يعيد فتح تسليمٍ مقيّم لطالبٍ واحد: RETURNED، يُلغى الاجتياز، يُسجَّل، ويُشعَر الطالب بالسبب', async () => {
    const { service, updateMany, event, notify } = fixture();
    const due = future();
    await service.reopen(MENTOR, 'submission-1', {
      reason: 'يلزم تعديل الشعار',
      instructions: 'وضّح التباين اللوني',
      resubmitDueAt: due,
      expectedVersion: 2,
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'submission-1', version: 2 },
      data: expect.objectContaining({
        status: 'RETURNED',
        certificatePassed: false,
        reopenReason: 'يلزم تعديل الشعار',
        reopenInstructions: 'وضّح التباين اللوني',
        resubmitDueAt: new Date(due),
        reopenedById: 'mentor-1',
      }),
    });
    // الدرجة والملاحظات السابقة لا تُمحى من الصفّ.
    expect(updateMany.mock.calls[0]![0].data).not.toHaveProperty('score');
    expect(updateMany.mock.calls[0]![0].data).not.toHaveProperty('feedback');
    const logged = event.mock.calls[0]![0].data;
    expect(logged).toMatchObject({ type: 'REOPENED', reason: 'يلزم تعديل الشعار', fromStatus: 'GRADED', toStatus: 'RETURNED' });
    expect(logged.before).toMatchObject({ score: 80, certificatePassed: true });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'student-1', title: 'أُعيد فتح تسليمك', message: expect.stringContaining('يلزم تعديل الشعار') }),
    );
  });

  it('لا يُعاد فتح ما ينتظر التقييم أصلاً', async () => {
    const { service } = fixture({ submission: { status: 'SUBMITTED' } });
    await expect(service.reopen(MENTOR, 'submission-1', { reason: 'سبب كافٍ', expectedVersion: 2 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يرفض موعداً في الماضي', async () => {
    const { service } = fixture();
    await expect(
      service.reopen(MENTOR, 'submission-1', { reason: 'سبب كافٍ', resubmitDueAt: '2020-01-01T00:00:00.000Z', expectedVersion: 2 }),
    ).rejects.toThrow('المستقبل');
  });

  it('يرفض نسخة قديمة (409)', async () => {
    const { service } = fixture();
    await expect(service.reopen(MENTOR, 'submission-1', { reason: 'سبب كافٍ', expectedVersion: 0 })).rejects.toBeInstanceOf(ConflictException);
  });

  it('المرشد لا يعيد فتح مشروعٍ صدرت شهادته', async () => {
    const { service } = fixture({ certificate: { id: 'c', certificateNumber: 'N' } });
    await expect(service.reopen(MENTOR, 'submission-1', { reason: 'سبب كافٍ', expectedVersion: 2 })).rejects.toThrow('القرار للإدارة');
  });
});

describe('SubmissionReviewService.previewImpact', () => {
  it('يكشف أن الإجراء يسحب أساس شهادة صادرة ولمن القرار', async () => {
    const mentorView = await fixture({ certificate: { id: 'c', certificateNumber: 'N' } }).service.previewImpact(MENTOR, 'submission-1', { action: 'REOPEN' });
    expect(mentorView).toMatchObject({ withdrawsCertificateBasis: true, certificateIssued: true, blocked: 'ADMIN_ONLY' });
    const adminView = await fixture({ certificate: { id: 'c', certificateNumber: 'N' } }).service.previewImpact(ADMIN, 'submission-1', { action: 'REOPEN' });
    expect(adminView.blocked).toBe('ACKNOWLEDGE_REQUIRED');
    const scoreOnly = await fixture().service.previewImpact(MENTOR, 'submission-1', { action: 'REVIEW', status: 'GRADED', certificatePassed: true });
    expect(scoreOnly).toMatchObject({ withdrawsCertificateBasis: false, blocked: null });
  });
});
