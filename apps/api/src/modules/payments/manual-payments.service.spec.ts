import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ManualPaymentsService } from './manual-payments.service';

const STUDENT = '11111111-1111-4111-8111-111111111111';
const COURSE = '22222222-2222-4222-8222-222222222222';
const ACTOR = '33333333-3333-4333-8333-333333333333';

const VALID = {
  studentId: STUDENT,
  courseId: COURSE,
  amount: 330,
  reference: 'TRF-2026-0001',
  transferredAt: new Date('2026-09-01T10:00:00Z'),
};

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('ManualPaymentsService', () => {
  let prisma: any;
  let payments: any;
  let pricing: any;
  let enrollments: any;
  let service: ManualPaymentsService;

  beforeEach(() => {
    prisma = {
      course: {
        findFirst: vi.fn().mockResolvedValue({
          id: COURSE,
          title: 'معسكر الذكاء',
          price: 330,
          isFree: false,
          mentorId: 'mentor-1',
          deletedAt: null,
        }),
      },
      user: { findFirst: vi.fn().mockResolvedValue({ id: STUDENT }) },
      payment: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        // Online payments that might still settle (B1 overlap detection).
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockImplementation(async ({ data }) => ({ id: 'pay-1', ...data })),
      },
      manualPaymentAudit: { create: vi.fn().mockResolvedValue({}) },
      $executeRaw: vi.fn().mockResolvedValue(1),
    };
    prisma.$transaction = vi.fn((work: (tx: unknown) => unknown) => work(prisma));
    payments = {
      settlePayment: vi.fn().mockResolvedValue({ id: 'pay-1', status: 'PAID' }),
    };
    pricing = {
      mentorSharePct: vi.fn().mockResolvedValue(50),
      studentDiscountPct: vi.fn().mockResolvedValue(0),
    };
    enrollments = { hasLiveEnrollment: vi.fn().mockResolvedValue(false) };
    service = new ManualPaymentsService(prisma, payments, pricing, enrollments);
  });

  it('⛔ يرفض تسجيل دفعة لنفس المنفّذ', async () => {
    await expect(
      service.record({ ...VALID, studentId: ACTOR }, ACTOR),
    ).rejects.toThrow('لا يجوز تسجيل دفعة لنفسك');
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('⛔ يرفض رقم مرجع مكرّر', async () => {
    prisma.payment.findUnique.mockResolvedValue({ id: 'old' });
    await expect(service.record(VALID, ACTOR)).rejects.toThrow(
      ConflictException,
    );
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('⛔ يرفض مبلغاً غير موجب', async () => {
    await expect(
      service.record({ ...VALID, amount: 0 }, ACTOR),
    ).rejects.toThrow(BadRequestException);
  });

  it('⛔ يرفض طالباً مسجّلاً فعلاً', async () => {
    enrollments.hasLiveEnrollment.mockResolvedValue(true);
    await expect(service.record(VALID, ACTOR)).rejects.toThrow(
      'الطالب مسجّل في هذا المعسكر بالفعل',
    );
  });

  it('⛔ يترجم تصادم الفهرس الفريد (P2002) إلى تعارض مفهوم', async () => {
    // سباقٌ فات الفحص المبكّر: طلبان متزامنان بنفس المرجع.
    prisma.payment.create.mockRejectedValue({ code: 'P2002' });
    await expect(service.record(VALID, ACTOR)).rejects.toThrow(
      ConflictException,
    );
  });

  it('ينشئ الدفعة المؤكدة مع استكمال دائم بمزوّد OFFLINE ثم يُسوّيها على الخطّ القائم', async () => {
    await service.record(VALID, ACTOR);

    const { data } = prisma.payment.create.mock.calls[0][0];
    expect(data.provider).toBe('OFFLINE');
    expect(data.status).toBe('PAID');
    expect(data.settlementPending).toBe(true);
    expect(data.paidAt).toBeInstanceOf(Date);
    expect(data.offlineReference).toBe('TRF-2026-0001');
    expect(data.offlineTransferredAt).toEqual(VALID.transferredAt);
    expect(data.amount).toBe(330);
    expect(data.userId).toBe(STUDENT);
    expect(data.courseId).toBe(COURSE);

    // التسوية هي من يمنح الوصول ويُصدر الفاتورة والإيصال — لا نسخة منها.
    expect(payments.settlePayment).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'pay-1' }),
      true,
    );
  });

  it('يحفظ حصة المرشد لقطةً وقت البيع كالشراء العادي', async () => {
    await service.record(VALID, ACTOR);
    const { data } = prisma.payment.create.mock.calls[0][0];
    expect(data.earningMentorId).toBe('mentor-1');
    expect(data.mentorSharePctSnapshot).toBe(50);
    expect(data.mentorShareAmount).toBe(165);
  });

  it('لا يحسب حصة لمعسكر بلا مرشد', async () => {
    prisma.course.findFirst.mockResolvedValue({
      id: COURSE,
      title: 'معسكر',
      price: 330,
      isFree: false,
      mentorId: null,
      deletedAt: null,
    });
    await service.record(VALID, ACTOR);
    const { data } = prisma.payment.create.mock.calls[0][0];
    expect(data.earningMentorId).toBeNull();
    expect(data.mentorShareAmount).toBeNull();
    expect(pricing.mentorSharePct).not.toHaveBeenCalled();
  });

  it('يكتب سطر تدقيق باسم المنفّذ', async () => {
    await service.record({ ...VALID, note: 'حوالة راجحي' }, ACTOR);
    const data = prisma.payment.create.mock.calls[0][0].data.manualAudits.create;
    expect(data.actorId).toBe(ACTOR);

    expect(data.reference).toBe('TRF-2026-0001');
    expect(data.amount).toBe(330);
    expect(data.note).toBe('حوالة راجحي');
  });

  it('يحفظ التدقيق ويترك العملية قابلة للاستكمال عند تعطل قفل التسوية', async () => {
    payments.settlePayment.mockRejectedValue(new Error('Lock unavailable'));
    const result = await service.record({ ...VALID, note: 'Bank evidence' }, ACTOR);
    expect(result).toMatchObject({ status: 'PAID', settlementPending: true,
      manualAudits: { create: { actorId: ACTOR, note: 'Bank evidence' } } });
  });

  it('⛔ يرفض معسكراً مجانياً — لا تحويل يُسجَّل لما لا ثمن له', async () => {
    prisma.course.findFirst.mockResolvedValue({
      id: COURSE,
      title: 'معسكر مجاني',
      price: 0,
      isFree: true,
      mentorId: null,
      deletedAt: null,
    });
    await expect(service.record(VALID, ACTOR)).rejects.toThrow(
      BadRequestException,
    );
  });

  // ───────────── F-04: قيمة الدفعة يحسبها الخادم لا المنفّذ ─────────────

  describe('قيمة التحويل المستحقة (F-04)', () => {
    const FINANCE_PERMS = ['finance:read', 'finance:record', 'finance:refund'] as never;
    const ADMIN_PERMS = [...FINANCE_PERMS, 'access:grant'] as never;

    it('⛔ المالية لا تفتح معسكراً بـ٣٣٠ بقيد ٠٫٠١', async () => {
      await expect(
        service.record({ ...VALID, amount: 0.01 }, ACTOR, FINANCE_PERMS),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(payments.settlePayment).not.toHaveBeenCalled();
    });

    it('⛔ مُنادٍ لا يصرّح بصلاحياته يُعامَل بلا صلاحية (فشل مغلق)', async () => {
      await expect(service.record({ ...VALID, amount: 329.99 }, ACTOR)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('المستحق يحسب خصم الطالب الموثَّق — قيد ٢٦٤ لطالب خصمه ٢٠٪ مقبول من المالية', async () => {
      pricing.studentDiscountPct.mockResolvedValue(20);
      await service.record({ ...VALID, amount: 264 }, ACTOR, FINANCE_PERMS);
      const audit = prisma.payment.create.mock.calls[0][0].data.manualAudits.create;
      expect([audit.expectedAmount, audit.underpayment]).toEqual([264, false]);
      expect(pricing.studentDiscountPct).toHaveBeenCalledWith(STUDENT);
    });

    it('المبلغ الزائد عن المستحق يُقيَّد كما وصل', async () => {
      await service.record({ ...VALID, amount: 335 }, ACTOR, FINANCE_PERMS);
      expect(prisma.payment.create.mock.calls[0][0].data.amount).toBe(335);
    });

    it('⛔ الأدمن لا يقيّد مبلغاً أقل بلا سبب مكتوب', async () => {
      await expect(
        service.record({ ...VALID, amount: 100, note: 'خصم' }, ACTOR, ADMIN_PERMS),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('الأدمن يقيّد مبلغاً أقل بسبب مكتوب ويُعلَّم في الدفتر', async () => {
      await service.record(
        { ...VALID, amount: 100, note: 'تسوية متفق عليها مع الجهة الراعية' },
        ACTOR,
        ADMIN_PERMS,
      );
      const { data } = prisma.payment.create.mock.calls[0][0];
      expect(data.manualAudits.create).toMatchObject({
        amount: 100,
        expectedAmount: 330,
        underpayment: true,
      });
      expect(data.metadata).toMatchObject({ expectedAmount: 330, underpayment: true });
    });

    it('القيد يأخذ قفل صفحة الدفع نفسه داخل معاملته', async () => {
      await service.record(VALID, ACTOR, FINANCE_PERMS);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    });

    it('⛔ يرفض القيد إن وُجدت للطالب دفعة مدفوعة للمعسكر نفسه', async () => {
      prisma.payment.findFirst.mockResolvedValue({ id: 'paid-before' });
      await expect(service.record(VALID, ACTOR, FINANCE_PERMS)).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    // B1: a link that can still take a NEW payment blocks even admin approval;
    // unresolved older operations instead require admin approval and a reason.
    const onlyPayable = (row: unknown) =>
      async ({ where }: { where: { status?: unknown } }) => (where.status === 'PAID' ? null : row);

    it('⛔ يرفض القيد ما دامت صفحة دفع إلكترونية تقبل الدفع — لا تحصيل مزدوج', async () => {
      prisma.payment.findFirst.mockImplementation(
        onlyPayable({ id: 'open-checkout', checkoutExpiresAt: new Date(Date.now() + 30 * 60_000) }),
      );
      await expect(service.record(VALID, ACTOR, FINANCE_PERMS)).rejects.toThrow('ما زالت تقبل الدفع');
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('⛔ يرفض القيد أثناء إنشاء عملية إلكترونية في اللحظة نفسها', async () => {
      prisma.payment.findFirst.mockImplementation(onlyPayable({ id: 'in-flight', checkoutExpiresAt: null }));
      await expect(service.record(VALID, ACTOR, FINANCE_PERMS)).rejects.toBeInstanceOf(ConflictException);
    });

    it('⛔ المالية لا تعتمد تحويلاً فوق دفع إلكتروني غير محسوم ولو كان المبلغ كاملاً والسبب مكتوباً', async () => {
      prisma.payment.findMany.mockResolvedValue([{ id: 'expired-unconfirmed' }]);
      await expect(service.record({ ...VALID, note: 'تمت مراجعة كشف الحساب البنكي' }, ACTOR, FINANCE_PERMS))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(payments.settlePayment).not.toHaveBeenCalled();
    });

    it.each([undefined, '', '  ', 'مراجعة', '   123456789   '])(
      '⛔ اعتماد التداخل الإداري يتطلب سبباً لا يقل عن عشرة أحرف بعد التشذيب (%s)',
      async (note) => {
        prisma.payment.findMany.mockResolvedValue([{ id: 'expired-unconfirmed' }]);
        await expect(service.record({ ...VALID, note }, ACTOR, ADMIN_PERMS))
          .rejects.toBeInstanceOf(BadRequestException);
        expect(prisma.payment.create).not.toHaveBeenCalled();
        expect(payments.settlePayment).not.toHaveBeenCalled();
      },
    );

    it('عملية إلكترونية انتهى رابطها ولم تُحسم تُقبل باعتماد إداري وسبب مكتوب وتُسجَّل للمطابقة', async () => {
      prisma.payment.findMany.mockResolvedValue([{ id: 'expired-unconfirmed' }, { id: 'declined-link' }]);
      const note = 'اعتماد بعد مطابقة الحوالة ومراجعة العملية الإلكترونية';
      await service.record({ ...VALID, amount: 342.75, note }, ACTOR, ADMIN_PERMS);
      const { data } = prisma.payment.create.mock.calls[0][0];
      expect(data.metadata.overlapsOnlinePaymentIds).toEqual(['expired-unconfirmed', 'declined-link']);
      expect(data.amount).toBe(342.75);
      expect(data.manualAudits.create).toMatchObject({ actorId: ACTOR, amount: 342.75, note });
      expect(payments.settlePayment).toHaveBeenCalled();
    });

    it('⛔ وجود رابط قابل للدفع يمنع حتى الاعتماد الإداري بسبب مكتوب', async () => {
      prisma.payment.findFirst.mockImplementation(
        onlyPayable({ id: 'open-checkout', checkoutExpiresAt: new Date(Date.now() + 30 * 60_000) }),
      );
      prisma.payment.findMany.mockResolvedValue([{ id: 'open-checkout' }]);
      await expect(service.record({ ...VALID, note: 'اعتماد بعد مراجعة كشف الحساب' }, ACTOR, ADMIN_PERMS))
        .rejects.toBeInstanceOf(ConflictException);
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('يشمل خطر فشل إنشاء StreamPay دون اشتراط معرّف رابط أو صلاحية محلية', async () => {
      await service.record(VALID, ACTOR, FINANCE_PERMS);
      const unresolvedWhere = prisma.payment.findMany.mock.calls[0][0].where;
      expect(unresolvedWhere.OR).toContainEqual({ status: 'FAILED', provider: 'STREAMPAY' });
      expect(unresolvedWhere.checkoutClosedAt).toBeNull();
    });

    it('شرط «يقبل الدفع» يستثني المستبدَل والموقوف والمغلق، ولا يقرأ مفتاح العملية', async () => {
      await service.record(VALID, ACTOR, FINANCE_PERMS);
      const payableWhere = prisma.payment.findFirst.mock.calls
        .map(([args]: [{ where: Record<string, unknown> }]) => args.where)
        .find((where: Record<string, unknown>) => where.status !== 'PAID');
      expect(payableWhere).toMatchObject({
        checkoutClosedAt: null,
        linkDeactivatedAt: null,
        checkoutSupersededAt: null,
      });
      expect(JSON.stringify(payableWhere)).not.toContain('checkoutKey');
    });
  });
});
