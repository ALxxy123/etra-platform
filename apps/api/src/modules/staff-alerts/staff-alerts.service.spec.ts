import { describe, expect, it, vi } from 'vitest';
import { StaffAlertsService } from './staff-alerts.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

const ENROLLMENT = {
  id: 'enr-1',
  studentId: 'student-1',
  courseId: 'course-1',
  enrolledAt: new Date('2026-09-12T09:00:00Z'),
  student: { fullName: 'سارة العتيبي', email: 'sara@example.com', phone: '0500000000' },
  course: {
    id: 'course-1',
    title: 'معسكر تطوير الويب',
    kind: 'BOOTCAMP',
    seats: 20,
    startsAt: new Date('2026-10-01T16:00:00Z'),
    mentor: {
      id: 'mentor-1',
      fullName: 'أحمد الحربي',
      email: 'mentor@example.com',
      status: 'ACTIVE',
      deletedAt: null,
    },
  },
};

const ADMINS = [
  { id: 'admin-1', fullName: 'مدير أول', email: 'admin1@etra.sa' },
  { id: 'admin-2', fullName: 'مدير ثانٍ', email: 'admin2@etra.sa' },
];

function build(options: { env?: Record<string, string>; prisma?: any } = {}) {
  const env: Record<string, string> = { ...options.env };
  const prisma = {
    enrollment: {
      findUnique: vi.fn().mockResolvedValue(ENROLLMENT),
      count: vi.fn().mockResolvedValue(7),
    },
    payment: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'pay-1',
        amount: 1499,
        currency: 'SAR',
        coupon: { code: 'EARLY20' },
      }),
    },
    // لم يُنبَّه الفريق بعد
    notification: { findFirst: vi.fn().mockResolvedValue(null) },
    user: { findMany: vi.fn().mockResolvedValue(ADMINS) },
    subscription: { findUnique: vi.fn() },
    ...options.prisma,
  };
  const mail = { isConfigured: true, send: vi.fn().mockResolvedValue(true) };
  const notifications = { create: vi.fn().mockResolvedValue({}) };
  const service = new StaffAlertsService(
    prisma as never,
    { get: (key: string) => env[key] } as never,
    mail as never,
    notifications as never,
  );
  return { service, prisma, mail, notifications };
}

function sentTo(mail: any, address: string) {
  return mail.send.mock.calls.map((call: any[]) => call[0]).find((m: any) => m.to === address);
}

describe('StaffAlertsService.enrollmentActivated', () => {
  it('ينبّه كل أدمن ومرشد المعسكر بريداً وإشعاراً', async () => {
    const { service, mail, notifications } = build();
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    expect(mail.send).toHaveBeenCalledTimes(3);
    expect(notifications.create).toHaveBeenCalledTimes(3);
    for (const address of ['admin1@etra.sa', 'admin2@etra.sa', 'mentor@example.com']) {
      expect(sentTo(mail, address)).toBeTruthy();
    }
  });

  it('يذكر اسم المشترك والمعسكر في العنوان والمتن', async () => {
    const { service, mail } = build();
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    const message = sentTo(mail, 'admin1@etra.sa');
    expect(message.subject).toContain('معسكر تطوير الويب');
    expect(message.text).toContain('سارة العتيبي');
    expect(message.text).toContain('sara@example.com');
    // ٢٠ مقعداً و٧ مسجّلين ⇒ ١٣ متبقياً
    expect(message.text).toContain('المقاعد المتبقية');
  });

  it('يحجب المال والجوال عن المرشد ويُبقيهما للأدمن', async () => {
    const { service, mail } = build();
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    const admin = sentTo(mail, 'admin1@etra.sa');
    expect(admin.text).toContain('1499.00 SAR');
    expect(admin.text).toContain('EARLY20');
    expect(admin.text).toContain('0500000000');

    const mentor = sentTo(mail, 'mentor@example.com');
    expect(mentor.text).not.toContain('1499.00');
    expect(mentor.text).not.toContain('EARLY20');
    expect(mentor.text).not.toContain('0500000000');
    expect(mentor.text).toContain('سارة العتيبي');
  });

  it('لا يكرّر التنبيه حين سبق أن نُبِّه الفريق بالحدث نفسه', async () => {
    const { service, mail, notifications } = build({
      prisma: { notification: { findFirst: vi.fn().mockResolvedValue({ id: 'n-1' }) } },
    });
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    expect(mail.send).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('يبني مفتاح منع التكرار من الدفعة، فإعادة الشراء بعد استرداد تنبّه من جديد', async () => {
    const { service, notifications } = build();
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    const keys = notifications.create.mock.calls.map((call: any[]) => call[0].dedupeKey);
    expect(keys).toContain('staff-alert:enrollment:enr-1:pay-1:admin-1');
  });

  it('يسمّي المنحة منحةً ولا يعرض مبلغاً لها', async () => {
    const { service, mail, prisma } = build();
    await service.enrollmentActivated({
      enrollmentId: 'enr-1',
      joinMethod: 'GRANT',
      sourceId: 'grant-9',
    });

    // لا يُستعلم عن دفعة أصلاً: المنحة لا دفعة لها
    expect(prisma.payment.findFirst).not.toHaveBeenCalled();
    const admin = sentTo(mail, 'admin1@etra.sa');
    expect(admin.text).toContain('مقعد ممنوح');
    expect(admin.text).not.toContain('المبلغ');
  });

  it('لا يراسل مرشداً موقوفاً', async () => {
    const { service, mail } = build({
      prisma: {
        enrollment: {
          findUnique: vi.fn().mockResolvedValue({
            ...ENROLLMENT,
            course: {
              ...ENROLLMENT.course,
              mentor: { ...ENROLLMENT.course.mentor, status: 'SUSPENDED' },
            },
          }),
          count: vi.fn().mockResolvedValue(7),
        },
      },
    });
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    expect(mail.send).toHaveBeenCalledTimes(2);
    expect(sentTo(mail, 'mentor@example.com')).toBeUndefined();
  });

  it('يرسل رسالة واحدة لمن يجمع دور الأدمن والإرشاد', async () => {
    const { service, mail } = build({
      prisma: {
        user: {
          findMany: vi
            .fn()
            .mockResolvedValue([
              { id: 'mentor-1', fullName: 'أحمد الحربي', email: 'mentor@example.com' },
            ]),
        },
      },
    });
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    expect(mail.send).toHaveBeenCalledTimes(1);
    // النسخة الباقية هي الأوسع: نسخة الأدمن
    expect(sentTo(mail, 'mentor@example.com').text).toContain('1499.00 SAR');
  });

  it('يضيف العناوين التشغيلية ولا يكرّر عنوان أدمن قائم', async () => {
    const { service, mail } = build({
      env: { STAFF_ALERT_EMAILS: 'ops@etra.sa, admin1@etra.sa , ليس بريداً' },
    });
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    const addresses = mail.send.mock.calls.map((call: any[]) => call[0].to);
    expect(addresses.filter((a: string) => a === 'admin1@etra.sa')).toHaveLength(1);
    expect(addresses).toContain('ops@etra.sa');
    expect(addresses).not.toContain('ليس بريداً');
  });

  it('يوقف كل شيء حين STAFF_ALERTS=off', async () => {
    const { service, mail, notifications, prisma } = build({ env: { STAFF_ALERTS: 'off' } });
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    expect(prisma.enrollment.findUnique).not.toHaveBeenCalled();
    expect(mail.send).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('يُبقي الإشعار داخل المنصة حين لا مزوّد بريد', async () => {
    const { service, mail, notifications } = build();
    (mail as any).isConfigured = false;
    await service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' });

    expect(mail.send).not.toHaveBeenCalled();
    expect(notifications.create).toHaveBeenCalledTimes(3);
  });

  it('لا يرمي أبداً — تعثّر القاعدة يُسجَّل ولا يُسقط مسار التسجيل', async () => {
    const { service } = build({
      prisma: {
        enrollment: {
          findUnique: vi.fn().mockRejectedValue(new Error('قاعدة البيانات لا تستجيب')),
          count: vi.fn(),
        },
      },
    });
    await expect(
      service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' }),
    ).resolves.toBeUndefined();
  });

  it('لا يرمي حين يرفض مزوّد البريد كل الرسائل', async () => {
    const { service, mail, notifications } = build();
    mail.send.mockRejectedValue(new Error('صندوق ممتلئ'));
    await expect(
      service.enrollmentActivated({ enrollmentId: 'enr-1', joinMethod: 'PURCHASE' }),
    ).resolves.toBeUndefined();
    expect(notifications.create).toHaveBeenCalledTimes(3);
  });
});

describe('StaffAlertsService.subscriptionActivated', () => {
  const SUBSCRIPTION = {
    id: 'sub-1',
    plan: 'YEARLY',
    status: 'ACTIVE',
    amount: 899,
    currency: 'SAR',
    currentPeriodEnd: new Date('2027-09-12T09:00:00Z'),
    startedAt: new Date('2026-09-12T09:00:00Z'),
    createdAt: new Date('2026-09-12T08:00:00Z'),
    ambassadorCode: 'AMB7',
    user: {
      id: 'user-1',
      fullName: 'خالد الدوسري',
      email: 'khaled@example.com',
      phone: '0511111111',
    },
  };

  function buildSub(subscription: unknown = SUBSCRIPTION) {
    return build({
      prisma: { subscription: { findUnique: vi.fn().mockResolvedValue(subscription) } },
    });
  }

  it('ينبّه الأدمن وحدهم — لا مرشد لاشتراك منصة', async () => {
    const { service, mail, notifications } = buildSub();
    await service.subscriptionActivated('sub-1');

    expect(mail.send).toHaveBeenCalledTimes(2);
    const message = sentTo(mail, 'admin1@etra.sa');
    expect(message.subject).toContain('الباقة السنوية');
    expect(message.text).toContain('خالد الدوسري');
    expect(message.text).toContain('899.00 SAR');
    expect(message.text).toContain('AMB7');
    expect(notifications.create.mock.calls[0]?.[0].type).toBe('SUBSCRIPTION');
  });

  it('لا ينبّه عن اشتراك معلّق لم يُدفع', async () => {
    const { service, mail } = buildSub({ ...SUBSCRIPTION, status: 'PENDING' });
    await service.subscriptionActivated('sub-1');
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('لا يكرّر التنبيه عند إعادة تسوية الدفعة نفسها', async () => {
    const { service, mail } = build({
      prisma: {
        subscription: { findUnique: vi.fn().mockResolvedValue(SUBSCRIPTION) },
        notification: { findFirst: vi.fn().mockResolvedValue({ id: 'n-1' }) },
      },
    });
    await service.subscriptionActivated('sub-1');
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('لا يرمي حين يختفي الاشتراك', async () => {
    const { service } = buildSub(null);
    await expect(service.subscriptionActivated('sub-1')).resolves.toBeUndefined();
  });
});
