import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleDispatcher } from './lifecycle.dispatcher';
import { MailService } from '../mail/mail.service';

const USER = 'user-1';
const NOW = new Date();

/* eslint-disable @typescript-eslint/no-explicit-any */
function message(overrides: Record<string, unknown> = {}): any {
  return {
    id: 'm1',
    userId: USER,
    enrollmentId: null,
    kind: 'welcome',
    category: 'SERVICE',
    dedupeKey: 'k',
    data: {},
    status: 'PROCESSING',
    leaseToken: 'lease',
    attempts: 0,
    createdAt: NOW,
    ...overrides,
  };
}

describe('LifecycleDispatcher', () => {
  let prisma: any;
  let mail: any;
  let lifecycle: any;
  let dispatcher: LifecycleDispatcher;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ deletedAt: null, status: 'ACTIVE', emailVerifiedAt: NOW }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ email: 'sara@example.com', fullName: 'سارة' }),
      },
      lifecycleRule: { findUnique: vi.fn().mockResolvedValue(null) },
      lifecycleMessage: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      enrollment: { findUnique: vi.fn() },
      assignment: { findUnique: vi.fn() },
      assignmentSubmission: { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      lessonProgress: { groupBy: vi.fn().mockResolvedValue([]) },
      sessionParticipant: { findMany: vi.fn().mockResolvedValue([]) },
      liveSession: { findUnique: vi.fn() },
      lesson: { findFirst: vi.fn().mockResolvedValue(null) },
      payment: { findUnique: vi.fn() },
      supportTicket: { findUnique: vi.fn() },
      guidanceSession: { findFirst: vi.fn() },
      guidanceMentorAssignment: { findFirst: vi.fn().mockResolvedValue({ id: 'assignment-1' }) },
      $queryRaw: vi.fn(),
      $executeRaw: vi.fn().mockResolvedValue(1),
      $transaction: vi.fn(async (work: (tx: any) => unknown) => work(prisma)),
    };
    mail = { isConfigured: true, send: vi.fn().mockResolvedValue(true) };
    lifecycle = {
      mode: 'live',
      preferences: vi.fn().mockResolvedValue({ reminders: true, motivation: true, news: true }),
      unsubscribeUrl: vi.fn().mockReturnValue('https://etra.sa/email/unsubscribe?token=t'),
    };
    dispatcher = new LifecycleDispatcher(prisma, mail, lifecycle);
  });

  const finalStatus = () => prisma.lifecycleMessage.updateMany.mock.calls.at(-1)[0].data;

  describe('تذكير جلسة الإرشاد وقت الإرسال', () => {
    const metadata = {
      enrollmentId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
      slotId: '33333333-3333-4333-8333-333333333333',
      rescheduleCount: 0,
      startsAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
    };
    const reminder = (overrides: Record<string, unknown> = {}) => message({
      kind: 'guidance_update',
      data: { title: 'تذكير الجلسة', message: 'افتح صفحة جلساتك', guidanceSessionReminder: metadata },
      ...overrides,
    });
    const setup = () => {
      const endAt = new Date(NOW.getTime() + 5_400_000);
      prisma.guidanceSession.findFirst.mockResolvedValue({
        id: metadata.sessionId, mentorId: 'mentor-1', endAt, slot: { endAt }, enrollment: { endsAt: null },
      });
      const available = { isAvailable: vi.fn().mockResolvedValue(true) };
      dispatcher = new LifecycleDispatcher(prisma, mail, lifecycle, available as never);
      return available;
    };

    it('الرسالة الصحيحة تذهب عبر قناة البريد المعتادة', async () => {
      setup();
      expect(await dispatcher.exclusion(reminder(), NOW)).toBeNull();
      await dispatcher.dispatch(reminder());
      expect(mail.send).toHaveBeenCalledTimes(1);
      expect(finalStatus()).toMatchObject({ status: 'ACCEPTED' });
    });

    it.each(['إلغاء الجلسة', 'إعادة الجدولة', 'سحب الاشتراك', 'تغير صاحب الاشتراك'])('%s قبل إعادة محاولة الإرسال يلغي التذكير ولا يستدعي البريد', async () => {
      setup();
      prisma.guidanceSession.findFirst.mockResolvedValue(null);
      await dispatcher.dispatch(reminder());
      expect(mail.send).not.toHaveBeenCalled();
      expect(finalStatus()).toMatchObject({ status: 'CANCELLED', lastError: expect.stringContaining('التذكير القديم') });
    });

    it('الإرشاد المطفأ يمنع التذكير قبل فحص الجلسة', async () => {
      const available = setup();
      available.isAvailable.mockResolvedValue(false);
      expect(await dispatcher.exclusion(reminder(), NOW)).toBe('إرشاد إترا غير متاح');
      expect(prisma.guidanceSession.findFirst).not.toHaveBeenCalled();
    });

    it('هوية الموعد الناقصة أو بدء الجلسة يمنعان إرسال التذكير', async () => {
      setup();
      expect(await dispatcher.exclusion(reminder({ data: { guidanceSessionReminder: {} } }), NOW)).not.toBeNull();
      expect(await dispatcher.exclusion(reminder(), new Date(metadata.startsAt))).not.toBeNull();
      expect(prisma.guidanceSession.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('الأهلية وقت الإرسال', () => {
    it.each([-1, 0, 1])('revalidates the deadline at dispatch (offset %i)', async (offset) => {
      const dueAt = new Date(NOW.getTime() + offset);
      prisma.assignment.findUnique.mockResolvedValue({ deletedAt: null, dueAt });
      prisma.assignmentSubmission.findUnique.mockResolvedValue(null);
      const reason = await dispatcher.exclusion(message({ kind: 'assignment_due', data: { assignmentId: 'a1', dueAt: dueAt.toISOString() } }), NOW);
      if (offset > 0) expect(reason).toBeNull();
      else expect(reason).not.toBeNull();
    });
    it('يتجاهل الحساب غير النشط والبريد غير المؤكَّد', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ deletedAt: null, status: 'SUSPENDED', emailVerifiedAt: NOW });
      expect(await dispatcher.exclusion(message())).toBe('الحساب غير نشط');
      prisma.user.findUnique.mockResolvedValueOnce({ deletedAt: null, status: 'ACTIVE', emailVerifiedAt: null });
      expect(await dispatcher.exclusion(message())).toBe('البريد غير مؤكَّد');
    });

    it('يحترم التفضيلات للاختيارية ويتجاوزها للخدمة', async () => {
      lifecycle.preferences.mockResolvedValue({ reminders: false, motivation: true, news: true });
      expect(await dispatcher.exclusion(message({ kind: 'session_reminder', category: 'REMINDER' }))).toBe(
        'أوقف المستخدم هذا النوع من الرسائل',
      );
      expect(await dispatcher.exclusion(message())).toBeNull();
    });

    it('القاعدة الموقوفة لا تُرسل', async () => {
      prisma.lifecycleRule.findUnique.mockResolvedValue({ enabled: false });
      expect(await dispatcher.exclusion(message())).toBe('القاعدة موقوفة من الإدارة');
    });

    it('الرسالة التي فات أوانها لا تُرسل', async () => {
      expect(await dispatcher.exclusion(message({ createdAt: new Date(Date.now() - 3 * 86_400_000) }))).toBe(
        'فات أوان الرسالة في الصندوق',
      );
    });

    it('تغيّر تاريخ الانتهاء يلغي التذكير القديم', async () => {
      prisma.enrollment.findUnique.mockResolvedValue({
        studentId: USER,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 5 * 86_400_000),
      });
      const stale = message({
        kind: 'expiry_7',
        enrollmentId: 'e1',
        data: { expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() },
      });
      expect(await dispatcher.exclusion(stale)).toBe('تغيّر تاريخ نهاية الوصول');
    });

    it('رسالة الانتهاء لا تُرسل قبل الانتهاء، وغيرها لا يُرسل بعده', async () => {
      const future = new Date(Date.now() + 86_400_000);
      prisma.enrollment.findUnique.mockResolvedValue({ studentId: USER, status: 'ACTIVE', expiresAt: future });
      expect(
        await dispatcher.exclusion(
          message({ kind: 'expired', enrollmentId: 'e1', data: { expiresAt: future.toISOString() } }),
        ),
      ).toBe('لم ينتهِ الوصول');

      const past = new Date(Date.now() - 1000);
      prisma.enrollment.findUnique.mockResolvedValue({ studentId: USER, status: 'ACTIVE', expiresAt: past });
      expect(
        await dispatcher.exclusion(
          message({ kind: 'assignment_due', category: 'REMINDER', enrollmentId: 'e1', data: { expiresAt: past.toISOString() } }),
        ),
      ).toBe('انتهى الوصول');
    });

    it('عودة الطالب للتعلّم تلغي رسالة الخمول', async () => {
      prisma.enrollment.findUnique.mockResolvedValue({
        id: 'e1',
        studentId: USER,
        courseId: 'c1',
        status: 'ACTIVE',
        expiresAt: null,
        progressPercent: 20,
      });
      prisma.lessonProgress.groupBy.mockResolvedValue([{ enrollmentId: 'e1', _max: { updatedAt: new Date() } }]);
      expect(
        await dispatcher.exclusion(
          message({ kind: 'no_start', category: 'MOTIVATION', enrollmentId: 'e1', data: {} }),
        ),
      ).toBe('عاد الطالب إلى التعلّم');
    });

    it('المهمة المسلَّمة لا يُذكَّر بها', async () => {
      const dueAt = new Date(Date.now() + 86_400_000);
      prisma.assignment.findUnique.mockResolvedValue({ deletedAt: null, dueAt });
      prisma.assignmentSubmission.findUnique.mockResolvedValue({ submittedAt: new Date(), status: 'SUBMITTED' });
      expect(
        await dispatcher.exclusion(
          message({ kind: 'assignment_due', category: 'REMINDER', data: { assignmentId: 'a1', dueAt: dueAt.toISOString() } }),
        ),
      ).toBe('سلّم الطالب المهمة');
    });

    it('تذكير الجلسة يسقط إذا تغيّر موعدها', async () => {
      const startAt = new Date(Date.now() + 5 * 3_600_000);
      prisma.liveSession.findUnique.mockResolvedValue({
        deletedAt: null,
        status: 'SCHEDULED',
        startAt: new Date(startAt.getTime() + 3_600_000),
        participants: [{ attended: false }],
      });
      expect(
        await dispatcher.exclusion(
          message({ kind: 'session_reminder', category: 'REMINDER', data: { sessionId: 's1', startAt: startAt.toISOString() } }),
        ),
      ).toBe('تغيّر موعد الجلسة');
    });
  });

  describe('الإرسال', () => {
    it('a real mail transport network failure is UNCERTAIN, never scheduled again', async () => {
      const transport = new MailService({ get: (key: string) => key === 'SNDR_API_KEY' ? 'test' : undefined } as never);
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('socket hang up')));
      try {
        await new LifecycleDispatcher(prisma, transport, lifecycle).dispatch(message());
        expect(finalStatus()).toMatchObject({ status: 'UNCERTAIN' });
      } finally { vi.unstubAllGlobals(); }
    });
    it('وضع المحاكاة لا يستدعي المزوّد', async () => {
      lifecycle.mode = 'dry-run';
      await dispatcher.dispatch(message());
      expect(mail.send).not.toHaveBeenCalled();
      expect(finalStatus()).toMatchObject({ status: 'DRY_RUN' });
    });

    it('قبول المزوّد يُسجَّل ACCEPTED لا «وصلت»', async () => {
      await dispatcher.dispatch(message());
      expect(mail.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'sara@example.com' }), { throwOnUncertain: true });
      expect(finalStatus()).toMatchObject({ status: 'ACCEPTED', acceptedAt: expect.any(Date) });
    });

    it('رسالة الخدمة بلا رابط إيقاف، والاختيارية معه', async () => {
      await dispatcher.dispatch(message());
      expect(lifecycle.unsubscribeUrl).not.toHaveBeenCalled();
      await dispatcher.dispatch(message({ kind: 'weekly_digest', category: 'MOTIVATION' }));
      expect(lifecycle.unsubscribeUrl).toHaveBeenCalledWith(USER, 'motivation');
    });

    it('الرفض يعيد الجدولة بتباعد، والأخير يفشل نهائياً', async () => {
      mail.send.mockResolvedValue(false);
      await dispatcher.dispatch(message());
      expect(finalStatus()).toMatchObject({ status: 'SCHEDULED', dispatchStartedAt: null });
      await dispatcher.dispatch(message({ attempts: 4 }));
      expect(finalStatus()).toMatchObject({ status: 'FAILED' });
    });

    it('الخطأ أثناء الإرسال نتيجة ملتبسة لا تُعاد آلياً', async () => {
      mail.send.mockRejectedValue(new Error('socket hang up'));
      await dispatcher.dispatch(message());
      expect(finalStatus()).toMatchObject({ status: 'UNCERTAIN' });
    });

    it('لا مزوّد مهيّأ: فشل صريح بلا محاولات عبثية', async () => {
      mail.isConfigured = false;
      await dispatcher.dispatch(message());
      expect(mail.send).not.toHaveBeenCalled();
      expect(finalStatus()).toMatchObject({ status: 'FAILED' });
    });

    it('سقف رسائل التحفيز: رسالة واحدة في اليوم', async () => {
      prisma.lifecycleMessage.findMany.mockResolvedValue([{ acceptedAt: new Date(), dispatchStartedAt: new Date() }]);
      await dispatcher.dispatch(message({ kind: 'weekly_digest', category: 'MOTIVATION' }));
      expect(prisma.$executeRaw).toHaveBeenCalled(); // قفل المستخدم
      expect(mail.send).not.toHaveBeenCalled();
      expect(finalStatus()).toMatchObject({ status: 'CANCELLED', lastError: 'تجاوز سقف رسائل المتابعة للمستخدم' });
    });

    it('سقف التحفيز لا يمسّ رسائل الخدمة', async () => {
      prisma.lifecycleMessage.findMany.mockResolvedValue([{ acceptedAt: new Date(), dispatchStartedAt: new Date() }]);
      await dispatcher.dispatch(message());
      expect(mail.send).toHaveBeenCalled();
    });

    it('يكمل الدرس التالي والتقدّم لرسائل المتابعة', async () => {
      prisma.enrollment.findUnique.mockResolvedValue({
        id: 'e1',
        studentId: USER,
        courseId: 'c1',
        status: 'ACTIVE',
        expiresAt: null,
        progressPercent: 40,
      });
      prisma.lesson.findFirst.mockResolvedValue({ id: 'l3', title: 'مقدمة React' });
      await dispatcher.dispatch(message({ kind: 'no_start', category: 'MOTIVATION', enrollmentId: 'e1' }));
      const sent = mail.send.mock.calls[0][0];
      expect(sent.text).toContain('«مقدمة React»');
      expect(sent.text).toContain('/student/courses/c1/lessons/l3');
    });
  });
});
