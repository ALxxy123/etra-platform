import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentVerificationService } from './student-verification.service';

/**
 * اختبارات التوثيق الطلابي.
 *
 * تركّز على ما يُسيء استغلاله: كشف من سجّل في المنصة عبر فروق الرسائل،
 * وإعادة استخدام بريد واحد لحسابات متعدّدة، وقصف البريد الجامعي.
 */

const KSU = {
  id: 'uni-1',
  name: 'جامعة الملك سعود',
  acceptedDomains: ['ksu.edu.sa'],
};

function build(options: {
  universities?: typeof KSU[];
  takenBy?: string | null;
  recentOtp?: { createdAt: Date } | null;
  pendingOtp?: unknown;
  mailSent?: boolean;
  user?: Record<string, unknown>;
} = {}) {
  const auditCreate = vi.fn().mockResolvedValue({});
  const userUpdate = vi.fn().mockResolvedValue({});

  const prisma = {
    user: {
      findFirst: vi.fn().mockImplementation(({ where }) => {
        // فحص «هل البريد مأخوذ؟» يمرّر `studentEmail`
        if (where?.studentEmail) {
          return Promise.resolve(
            options.takenBy ? { id: options.takenBy } : null,
          );
        }
        return Promise.resolve({
          id: 'user-1',
          email: 'a@b.co',
          fullName: 'أحمد',
          studentVerifiedAt: null,
          studentVerifiedUntil: null,
          ...options.user,
        });
      }),
      update: userUpdate,
    },
    university: {
      findMany: vi.fn().mockResolvedValue(options.universities ?? [KSU]),
    },
    studentEmailOtp: {
      findFirst: vi
        .fn()
        .mockResolvedValue(
          options.pendingOtp !== undefined
            ? options.pendingOtp
            : (options.recentOtp ?? null),
        ),
      updateMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    studentProofRequest: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'req-1', universityEmail: null }),
    },
    studentVerificationAudit: { create: auditCreate },
    $transaction: vi.fn().mockResolvedValue([]),
  };

  const mail = { send: vi.fn().mockResolvedValue(options.mailSent ?? true) };
  const notifications = {
    create: vi.fn().mockResolvedValue({}),
    notifyAdmins: vi.fn().mockResolvedValue({}),
  };
  const settings = {
    get: vi.fn().mockImplementation((key: string) =>
      key === 'student.verificationMonths' ? 12 : 20,
    ),
  };

  const service = new StudentVerificationService(
    prisma as never,
    mail as never,
    notifications as never,
    settings as never,
    {
      get: (key: string) =>
        key === 'R2_PUBLIC_URL' ? 'https://files.etra.sa' : undefined,
    } as never,
  );

  return { service, prisma, mail, notifications, auditCreate, userUpdate };
}

describe('requestOtp', () => {
  beforeEach(() => vi.clearAllMocks());

  it('يرسل الرمز لبريد جامعة مدعومة', async () => {
    const { service, mail } = build();
    const result = await service.requestOtp('user-1', 'ahmed@ksu.edu.sa');

    expect(result).toMatchObject({ supported: true, sent: true });
    expect(mail.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'ahmed@ksu.edu.sa' }),
    );
  });

  it('يقبل النطاق الفرعي للجامعة', async () => {
    const { service } = build();
    const result = await service.requestOtp('user-1', 'a@students.ksu.edu.sa');
    expect(result.supported).toBe(true);
  });

  it('النطاق غير المدعوم يُردّ supported:false لا خطأً — إنه فرع رفع الإثبات', async () => {
    // رميه استثناءً كان سيعرض رسالة حمراء لمن جامعته غير مسجّلة، وليس ذنبه.
    const { service, mail } = build();
    const result = await service.requestOtp('user-1', 'a@gmail.com');

    expect(result).toMatchObject({ supported: false, sent: false });
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('⛔ البريد المأخوذ يُردّ كالنجاح تماماً ولا يُرسل بريد', async () => {
    // فرق في الردّ هنا يحوّل المسار إلى أداة تكشف من سجّل في المنصة.
    const { service, mail, auditCreate } = build({ takenBy: 'other-user' });
    const result = await service.requestOtp('user-1', 'ahmed@ksu.edu.sa');

    expect(result).toMatchObject({ supported: true, sent: true });
    expect(mail.send).not.toHaveBeenCalled();
    // السبب الحقيقي في التدقيق للأدمن لا في الردّ
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ success: false, detail: 'email_taken' }),
      }),
    );
  });

  it('يرفض طلباً ثانياً قبل انقضاء التهدئة بـ429', async () => {
    const { service } = build({ recentOtp: { createdAt: new Date() } });
    await expect(
      service.requestOtp('user-1', 'ahmed@ksu.edu.sa'),
    ).rejects.toMatchObject({ status: 429 });
  });

  it('يسمح بطلب جديد بعد انقضاء التهدئة', async () => {
    const { service, mail } = build({
      recentOtp: { createdAt: new Date(Date.now() - 5 * 60_000) },
    });
    await service.requestOtp('user-1', 'ahmed@ksu.edu.sa');
    expect(mail.send).toHaveBeenCalled();
  });

  it('يرفض توثيق حساب موثَّق أصلاً', async () => {
    const { service } = build({
      user: {
        studentVerifiedAt: new Date('2026-01-01'),
        studentVerifiedUntil: new Date('2099-01-01'),
      },
    });
    await expect(
      service.requestOtp('user-1', 'ahmed@ksu.edu.sa'),
    ).rejects.toThrow('موثَّق كطالب بالفعل');
  });

  it('يسجّل التدقيق في مسار النطاق غير المدعوم أيضاً', async () => {
    const { service, auditCreate } = build();
    await service.requestOtp('user-1', 'a@gmail.com');
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'DOMAIN_CHECKED' }),
      }),
    );
  });
});

describe('verifyOtp', () => {
  beforeEach(() => vi.clearAllMocks());

  it('بلا رمز معلّق: نفس رسالة الرمز الخاطئ', async () => {
    // «لا رمز معلّق» كانت ستكشف من طلب توثيقاً ومن لم يطلب.
    const { service } = build({ pendingOtp: null });
    await expect(service.verifyOtp('user-1', '123456')).rejects.toThrow(
      'الرمز غير صحيح أو منتهي الصلاحية',
    );
  });

  it('رمز منتهٍ: نفس الرسالة ويُستهلَك', async () => {
    const { service, prisma } = build({
      pendingOtp: {
        id: 'otp-1',
        expiresAt: new Date(Date.now() - 1000),
        attempts: 0,
        codeHash: 'x',
        universityEmail: 'a@ksu.edu.sa',
        universityId: 'uni-1',
      },
    });
    await expect(service.verifyOtp('user-1', '123456')).rejects.toThrow(
      'الرمز غير صحيح أو منتهي الصلاحية',
    );
    expect(prisma.studentEmailOtp.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ consumedAt: expect.any(Date) }),
      }),
    );
  });

  it('تجاوز المحاولات يُبطل الرمز برسالة مختلفة عمداً', async () => {
    // هذه الرسالة لا تكشف شيئاً عن وجود بريد — تكشف عن سلوك المستخدم نفسه،
    // وإخفاؤها كان سيترك من استنفد محاولاته يعيد المحاولة بلا فائدة.
    const { service } = build({
      pendingOtp: {
        id: 'otp-1',
        expiresAt: new Date(Date.now() + 60_000),
        attempts: 5,
        codeHash: 'x',
        universityEmail: 'a@ksu.edu.sa',
        universityId: 'uni-1',
      },
    });
    await expect(service.verifyOtp('user-1', '123456')).rejects.toThrow(
      'تجاوزت عدد المحاولات',
    );
  });
});

/** ما يُرجعه `POST /storage/image/finalize` لغرض `student-proofs` فعلاً. */
const PROOF_URL =
  'https://files.etra.sa/student-proofs/2026-09-16/card-0b7d1c1e-8c1a-4f7e-9d5f-2f6a1b3c4d5e.png';

describe('submitProof', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ينشئ الطلب ويُشعر الإدارة', async () => {
    const { service, notifications } = build();
    await service.submitProof('user-1', {
      proofUrl: PROOF_URL,
      universityName: 'جامعة غير مسجّلة',
    });
    // الأدمن لا يفتح الطابور إلا إن علم أن فيه شيئاً.
    expect(notifications.notifyAdmins).toHaveBeenCalled();
  });

  it('يرفض طلباً ثانياً وطلبٌ معلّق قائم', async () => {
    const { service, prisma } = build();
    prisma.studentProofRequest.findFirst.mockResolvedValue({ id: 'req-0' });
    await expect(
      service.submitProof('user-1', { proofUrl: PROOF_URL }),
    ).rejects.toThrow('قيد المراجعة');
  });

  /**
   * ⚠️ `proofUrl` كان أيّ رابط، والأدمن يفتحه من طابور المراجعة: رابط تصيّد
   * أو متتبّع يُسلَّم للإدارة باسم «إثبات طالب». الإثبات يُرفع عبر المنصة،
   * فلا يُقبل إلا رابطٌ في تخزيننا تحت بادئة الإثباتات.
   */
  it.each([
    'https://evil.example/student-proofs/2026-09-16/x.png',
    'https://files.etra.sa.evil.example/student-proofs/x.png',
    'http://files.etra.sa/student-proofs/2026-09-16/x.png',
    'https://files.etra.sa/avatars/2026-09-16/x.png',
    'https://files.etra.sa/student-proofs/../avatars/x.png',
    'https://user@files.etra.sa/student-proofs/2026-09-16/x.png',
  ])('يرفض رابط إثبات خارج تخزين الإثباتات: %s', async (proofUrl) => {
    const { service, prisma } = build();
    await expect(service.submitProof('user-1', { proofUrl })).rejects.toThrow(
      'ارفع الإثبات من المنصة',
    );
    expect(prisma.studentProofRequest.create).not.toHaveBeenCalled();
  });
});

describe('revoke', () => {
  beforeEach(() => vi.clearAllMocks());

  it('يُفرّغ البريد الجامعي فيعود قابلاً للاستعمال', async () => {
    // بدون هذا يبقى بريد أُدخل خطأً محجوزاً بقيد التفرّد إلى الأبد.
    const { service, userUpdate } = build();
    await service.revoke('admin-1', 'user-1', 'بريد خاطئ');

    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          studentEmail: null,
          studentVerifiedAt: null,
          studentVerifiedUntil: null,
        }),
      }),
    );
  });
});

/*
 * تفاصيل البرنامج للعرض العام.
 *
 * كان الطالب لا يرى نسبة الخصم إلا بعد التوثيق، فيُطلب منه بريده الجامعي بلا
 * أن يعرف ما يكسبه — ولا يعرف مشتري المعسكر أن له خصماً أصلاً.
 */
describe('programDetails', () => {
  it('يقرأ النسبة والمدة من الإعدادات لا من ثابت في الكود', async () => {
    const { service } = build();
    const details = await service.programDetails();

    expect(details.discountPct).toBe(20);
    expect(details.verificationMonths).toBe(12);
  });

  /*
   * الفحص على الاستعلام لا على المخرَج: الـmock يتجاهل `select` ويردّ الكائن
   * كاملاً، فالتأكيد على شكله كان سيفحص الـmock لا الكود. أما `select` فهو
   * ما يمنع تسرّب النطاقات فعلاً في التشغيل.
   */
  it('لا يطلب نطاقات الجامعات — سطح استكشاف لا داعي لكشفه', async () => {
    const { service, prisma } = build();
    await service.programDetails();

    const query = prisma.university.findMany.mock.calls.at(-1)?.[0];
    expect(query.select).toEqual({ id: true, name: true });
    expect(query.where).toMatchObject({ active: true });
  });
})
