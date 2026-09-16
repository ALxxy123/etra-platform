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
    studentProofFile: {
      findUnique: vi.fn().mockResolvedValue(null),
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

/** صورة PNG صغيرة كما يرسلها المتصفح في `multipart`. */
const PNG_PROOF = {
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
  mimetype: 'image/png',
  originalname: 'card.png',
};

describe('submitProof', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ينشئ الطلب ويُشعر الإدارة', async () => {
    const { service, notifications } = build();
    await service.submitProof(
      'user-1',
      { universityName: 'جامعة غير مسجّلة' },
      PNG_PROOF,
    );
    // الأدمن لا يفتح الطابور إلا إن علم أن فيه شيئاً.
    expect(notifications.notifyAdmins).toHaveBeenCalled();
  });

  it('يرفض طلباً ثانياً وطلبٌ معلّق قائم', async () => {
    const { service, prisma } = build();
    prisma.studentProofRequest.findFirst.mockResolvedValue({ id: 'req-0' });
    await expect(service.submitProof('user-1', {}, PNG_PROOF)).rejects.toThrow(
      'قيد المراجعة',
    );
  });

  /**
   * ⚠️ ثغرة مُصلَحة: الوثيقة كانت تُرفع إلى الحاوية العامة `files.etra.sa`
   * فيفتحها كل من وصله رابطها بلا انتهاء. صارت تُحفظ مع الطلب في القاعدة،
   * بنوعٍ مستنتج من محتواها، ولا رابط عام لها.
   */
  it('يحفظ الوثيقة خاصّةً مع الطلب بلا أي رابط عام', async () => {
    const { service, prisma } = build();
    await service.submitProof('user-1', {}, { ...PNG_PROOF, mimetype: 'text/html' });

    const data = prisma.studentProofRequest.create.mock.calls[0]![0].data;
    expect(data).not.toHaveProperty('proofUrl');
    expect(data.file.create.contentType).toBe('image/png');
    expect(Buffer.from(data.file.create.data)).toEqual(PNG_PROOF.buffer);
  });

  it('يرفض الطلب بلا وثيقة أو بوثيقة ليست صورة ولا PDF', async () => {
    const { service, prisma } = build();
    await expect(service.submitProof('user-1', {}, undefined)).rejects.toThrow();
    await expect(
      service.submitProof('user-1', {}, {
        ...PNG_PROOF,
        buffer: Buffer.from('<svg onload=alert(1)>'),
      }),
    ).rejects.toThrow('JPG أو PNG أو WEBP أو PDF');
    expect(prisma.studentProofRequest.create).not.toHaveBeenCalled();
  });

  it('يُرجع الوثيقة للأدمن بنوعها المحفوظ، و404 بلا وثيقة', async () => {
    const { service, prisma } = build();
    await expect(service.proofFile('req-1')).rejects.toThrow('لا وثيقة');

    prisma.studentProofFile.findUnique.mockResolvedValue({
      requestId: 'req-1',
      contentType: 'application/pdf',
      data: new Uint8Array([37, 80, 68, 70]),
    });
    await expect(service.proofFile('req-1')).resolves.toEqual({
      contentType: 'application/pdf',
      data: Buffer.from('%PDF'),
    });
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
