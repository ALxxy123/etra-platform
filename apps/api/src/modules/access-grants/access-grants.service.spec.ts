import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessGrantsService } from './access-grants.service';

const STUDENT = '11111111-1111-4111-8111-111111111111';
const COURSE = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';

const INPUT = {
  studentId: STUDENT,
  courseId: COURSE,
  reason: 'فائز مسابقة رمضان',
};

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('AccessGrantsService', () => {
  let prisma: any;
  let enrollments: any;
  let bootcamps: any;
  let notifications: any;
  let service: AccessGrantsService;

  beforeEach(() => {
    prisma = {
      course: {
        findFirst: vi.fn().mockResolvedValue({
          id: COURSE,
          title: 'معسكر الذكاء',
          price: 330,
          deletedAt: null,
        }),
      },
      user: { findFirst: vi.fn().mockResolvedValue({ id: STUDENT }) },
      payment: { create: vi.fn() },
      accessGrant: {
        create: vi.fn().mockResolvedValue({ id: 'grant-1' }),
        findUnique: vi.fn().mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({ id: 'grant-1' }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        aggregate: vi
          .fn()
          .mockResolvedValue({ _sum: { listPriceSnapshot: null } }),
      },
    };
    enrollments = {
      hasLiveEnrollment: vi.fn().mockResolvedValue(false),
      enrollAfterPayment: vi.fn().mockResolvedValue({ id: 'enr-1' }),
      revokeAccess: vi.fn().mockResolvedValue(undefined),
    };
    bootcamps = {
      noteOversellAtSettlement: vi.fn().mockResolvedValue(undefined),
      ensurePurchasable: vi.fn(),
    };
    notifications = { create: vi.fn().mockResolvedValue(undefined) };
    service = new AccessGrantsService(
      prisma,
      enrollments,
      bootcamps,
      notifications,
    );
  });

  describe('grant', () => {
    it('⛔ يرفض منح مقعد للنفس', async () => {
      await expect(
        service.grant({ ...INPUT, studentId: ADMIN }, ADMIN),
      ).rejects.toThrow('لا يجوز منح مقعد لنفسك');
      expect(enrollments.enrollAfterPayment).not.toHaveBeenCalled();
    });

    it('⛔ يرفض طالباً مسجّلاً فعلاً', async () => {
      enrollments.hasLiveEnrollment.mockResolvedValue(true);
      await expect(service.grant(INPUT, ADMIN)).rejects.toThrow(
        'الطالب مسجّل في هذا المعسكر بالفعل',
      );
    });

    it('⛔ يرفض معسكراً غير موجود', async () => {
      prisma.course.findFirst.mockResolvedValue(null);
      await expect(service.grant(INPUT, ADMIN)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('⛔ يرفض طالباً غير موجود', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      await expect(service.grant(INPUT, ADMIN)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('ينشئ تسجيلاً فعلياً — الوصول يُقرَّر من Enrollment', async () => {
      await service.grant(INPUT, ADMIN);
      expect(enrollments.enrollAfterPayment).toHaveBeenCalledWith(
        STUDENT,
        COURSE,
      );
    });

    it('⛔ لا يُنشئ دفعة إطلاقاً — جوهر القرار المعتمد', async () => {
      await service.grant(INPUT, ADMIN);
      // دفعة صفرية كانت ستلوّث «متوسّط قيمة الطلب» ونِسَب التحويل، وتُقيّد
      // حصة مرشد عن مالٍ لم يُقبض.
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('يحفظ قيمة المقعد لقطةً وقت المنح', async () => {
      await service.grant(INPUT, ADMIN);
      const { data } = prisma.accessGrant.create.mock.calls[0][0];
      expect(Number(data.listPriceSnapshot)).toBe(330);
      expect(data.grantedById).toBe(ADMIN);
      expect(data.enrollmentId).toBe('enr-1');
      expect(data.reason).toBe('فائز مسابقة رمضان');
    });

    it('يُسجّل تجاوز المقاعد ولا يمنع المنحة في معسكر ممتلئ', async () => {
      await service.grant(INPUT, ADMIN);
      // `noteOversellAtSettlement` تُسجّل ولا ترمي — بخلاف `ensurePurchasable`
      // التي كانت سترفض منح فائزٍ مقعداً في معسكر امتلأ.
      expect(bootcamps.noteOversellAtSettlement).toHaveBeenCalledWith(
        COURSE,
        STUDENT,
      );
      expect(bootcamps.ensurePurchasable).not.toHaveBeenCalled();
    });

    it('يُشعر الطالب بنوع ENROLLMENT لا PAYMENT', async () => {
      await service.grant(INPUT, ADMIN);
      const params = notifications.create.mock.calls[0][0];
      expect(params.userId).toBe(STUDENT);
      expect(params.type).toBe('ENROLLMENT');
      expect(params.message).toContain('معسكر الذكاء');
    });
  });

  describe('revoke', () => {
    it('⛔ يرفض منحة غير موجودة', async () => {
      await expect(service.revoke('missing', ADMIN)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('⛔ يرفض منحة مسحوبة مسبقاً', async () => {
      prisma.accessGrant.findUnique.mockResolvedValue({
        id: 'grant-1',
        studentId: STUDENT,
        courseId: COURSE,
        revokedAt: new Date(),
      });
      await expect(service.revoke('grant-1', ADMIN)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('يسحب الوصول ويختم السطر ولا يحذفه', async () => {
      prisma.accessGrant.findUnique.mockResolvedValue({
        id: 'grant-1',
        studentId: STUDENT,
        courseId: COURSE,
        revokedAt: null,
      });

      await service.revoke('grant-1', ADMIN);

      expect(enrollments.revokeAccess).toHaveBeenCalledWith(
        STUDENT,
        COURSE,
        'سحب منحة',
      );
      const call = prisma.accessGrant.update.mock.calls[0][0];
      expect(call.data.revokedById).toBe(ADMIN);
      expect(call.data.revokedAt).toBeInstanceOf(Date);
    });
  });

  describe('list', () => {
    it('يُرجع مجموع القيمة التقديرية — جواب «كم وهبنا وبكم؟»', async () => {
      prisma.accessGrant.count.mockResolvedValue(3);
      prisma.accessGrant.aggregate.mockResolvedValue({
        _sum: { listPriceSnapshot: 990 },
      });

      const result = await service.list();

      expect(result.total).toBe(3);
      expect(result.totalValue).toBe(990);
    });

    it('يعامل الدفتر الفارغ كصفر لا كـnull', async () => {
      const result = await service.list();
      expect(result.totalValue).toBe(0);
    });

    it('يحدّ حجم الصفحة كي لا يُستنزف الخادم بطلب واحد', async () => {
      await service.list({ page: 1, pageSize: 10_000 });
      const args = prisma.accessGrant.findMany.mock.calls[0][0];
      expect(args.take).toBeLessThanOrEqual(200);
    });
  });
});
