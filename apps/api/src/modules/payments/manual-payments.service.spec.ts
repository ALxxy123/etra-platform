import { BadRequestException, ConflictException } from '@nestjs/common';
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
        create: vi.fn().mockImplementation(async ({ data }) => ({ id: 'pay-1', ...data })),
      },
      manualPaymentAudit: { create: vi.fn().mockResolvedValue({}) },
    };
    payments = {
      settlePayment: vi.fn().mockResolvedValue({ id: 'pay-1', status: 'PAID' }),
    };
    pricing = { mentorSharePct: vi.fn().mockResolvedValue(50) };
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
});
