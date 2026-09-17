import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { MentorApplicationsService } from "./mentor-applications.service";

const APPLICATION = {
  id: "app-1",
  fullName: "سارة",
  email: "sara@etra.sa",
  phone: null,
  domain: "تطوير الويب",
  yearsOfExperience: 5,
  link: null,
  bio: "خبرة في بناء واجهات ويب.",
  status: "PENDING" as const,
  reviewedAt: null,
  reviewedById: null,
  reviewNote: null,
  createdUserId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  reviewedBy: null,
  createdUser: null,
};

function build(overrides: Record<string, unknown> = {}) {
  const repo = {
    list: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue(APPLICATION),
    findPendingByEmail: vi.fn().mockResolvedValue(null),
    create: vi
      .fn()
      .mockImplementation((data) =>
        Promise.resolve({ ...APPLICATION, ...data }),
      ),
    update: vi
      .fn()
      .mockImplementation((id, data) =>
        Promise.resolve({ ...APPLICATION, id, ...data }),
      ),
    ...overrides,
  };
  const prisma = {
    user: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([{ id: "admin-1" }]),
      create: vi.fn().mockResolvedValue({ id: "new-user" }),
      update: vi.fn().mockResolvedValue({ id: "existing-user" }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      ...(overrides.user as object),
    },
  };
  const tx = {
    ...prisma,
    $queryRaw: vi.fn().mockResolvedValue([]),
    $executeRaw: vi.fn().mockResolvedValue(1),
    mentorApplication: {
      findFirst: () => repo.findPendingByEmail(),
      findUnique: () => repo.findById(),
      create: ({ data }: { data: unknown }) => repo.create(data),
      update: ({ where, data }: { where: { id: string }; data: unknown }) =>
        repo.update(where.id, data),
    },
  };
  Object.assign(prisma, {
    $transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
  });
  const notifications = {
    create: vi.fn().mockResolvedValue(undefined),
    createForUsers: vi.fn(async (ids: string[]) => ids.length),
  };
  const auth = {
    requestPasswordReset: vi.fn().mockResolvedValue({ token: "raw-token" }),
    passwordResetUrl: vi
      .fn()
      .mockReturnValue("https://etra.sa/reset-password?token=raw-token"),
  };
  const mail = { send: vi.fn().mockResolvedValue(true) };
  // البوّابة مفتوحة افتراضياً في الاختبارات كما في الإنتاج، ويغطّي إغلاقها
  // اختبارٌ مستقلّ أدناه.
  const settings = {
    get: vi.fn().mockResolvedValue(true),
    ...(overrides.settings as object),
  };

  const service = new MentorApplicationsService(
    repo as never,
    prisma as never,
    notifications as never,
    auth as never,
    mail as never,
    settings as never,
  );
  return { service, repo, prisma, notifications, auth, mail, settings };
}

/**
 * بوّابة الاستقبال — مفتاح الأدمن في إعدادات المنصة.
 *
 * الحارس في الخدمة لا في الكنترولر عمداً، فالمساران `POST /mentor-applications`
 * و`/submit` كلاهما يمرّ بـ`apply`. وهذا ما يجعل إخفاء النموذج في الواجهة
 * تحسينَ تجربة لا حراسة.
 */
describe("MentorApplicationsService — بوّابة الاستقبال", () => {
  it("يرفض التقديم حين تكون البوّابة مغلقة", async () => {
    const { service, repo } = build({
      settings: { get: vi.fn().mockResolvedValue(false) },
    });

    await expect(
      service.apply({ ...APPLICATION } as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
    // لا يصل الطلب إلى القاعدة أصلاً — الرفض قبل المعاملة لا بعدها.
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("يقرأ المفتاح الصحيح من الكتالوج", async () => {
    const { service, settings } = build();

    await service.apply({ ...APPLICATION } as never);

    expect(settings.get).toHaveBeenCalledWith("registration.mentorOpen");
  });

  it("يقبل التقديم حين تكون البوّابة مفتوحة", async () => {
    const { service, repo } = build();

    await expect(
      service.apply({ ...APPLICATION } as never),
    ).resolves.toEqual({ id: "app-1" });
    expect(repo.create).toHaveBeenCalled();
  });
});

describe("MentorApplicationsService — التقديم", () => {
  it("يرفض طلباً ثانياً معلَّقاً بالبريد نفسه", async () => {
    const { service } = build({
      findPendingByEmail: vi.fn().mockResolvedValue(APPLICATION),
    });

    await expect(
      service.apply({ ...APPLICATION, email: "sara@etra.sa" } as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  /** من يملك حساب مرشد أو أدمن داخل المنصة أصلاً — يسجّل الدخول لا يتقدّم. */
  it("يرفض بريداً يملك حساب مرشد", async () => {
    const { service } = build({
      user: { findFirst: vi.fn().mockResolvedValue({ role: "MENTOR" }) },
    });

    await expect(
      service.apply({ ...APPLICATION } as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("يقبل بريد طالب قائم — الطالب قد يصير مرشداً", async () => {
    const { service, repo } = build({
      user: { findFirst: vi.fn().mockResolvedValue({ role: "STUDENT" }) },
    });

    await expect(
      service.apply({ ...APPLICATION } as never),
    ).resolves.toHaveProperty("id");
    expect(repo.create).toHaveBeenCalled();
  });

  it("يُشعر كل أدمن نشط بالطلب الجديد", async () => {
    const { service, notifications } = build();

    await service.apply({ ...APPLICATION } as never);

    // كتابة واحدة تحمل كل الأدمن — لا كتابة لكل واحد.
    expect(notifications.createForUsers).toHaveBeenCalledWith(
      ["admin-1"],
      expect.objectContaining({ title: "طلب انضمام إرشاد جديد" }),
    );
  });
});

describe("MentorApplicationsService — القرار", () => {
  it("لا يُبتّ في طلب بُتّ فيه مسبقاً", async () => {
    const { service } = build({
      findById: vi
        .fn()
        .mockResolvedValue({ ...APPLICATION, status: "APPROVED" }),
    });

    await expect(
      service.review("app-1", { status: "APPROVED" }, "admin-1"),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  /**
   * جوهر القرار: القبول يُنشئ الحساب — فالمرشد يدخل ولا يسجّل — ويرسل رابط
   * تعيين كلمة المرور برسالة سياقها القبول لا «طلب أحدهم إعادة تعيين».
   */
  it("القبول يُنشئ حساب مرشد ويرسل رابط تعيين كلمة المرور", async () => {
    const { service, prisma, auth, mail } = build();

    await service.review("app-1", { status: "APPROVED" }, "admin-1");

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: "MENTOR", status: "ACTIVE" }),
      }),
    );
    // `false` = لا تُرسل الرسالة القياسية، فرسالة الترحيب تحلّ محلّها
    expect(auth.requestPasswordReset).toHaveBeenCalledWith(
      "sara@etra.sa",
      false,
    );
    expect(mail.send).toHaveBeenCalled();
  });

  it("القبول يُرقّي حساباً قائماً بدل إنشاء ثانٍ بالبريد نفسه", async () => {
    const { service, prisma } = build({
      user: { findFirst: vi.fn().mockResolvedValue({ id: "existing-user" }) },
    });

    await service.review("app-1", { status: "APPROVED" }, "admin-1");

    expect(prisma.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: "MENTOR" }),
      }),
    );
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  /** الحساب أُنشئ فعلاً، فتعذّر البريد لا يصحّ أن يُسقط القبول. */
  it("القبول لا يسقط حين يتعذّر إرسال البريد", async () => {
    const { service, prisma, auth } = build();
    auth.requestPasswordReset.mockRejectedValue(new Error("mail down"));

    await expect(
      service.review("app-1", { status: "APPROVED" }, "admin-1"),
    ).resolves.toBeDefined();
    // الحساب أُنشئ رغم فشل البريد — وبإمكان المرشد طلب رابط من «نسيت كلمة المرور»
    expect(prisma.user.create).toHaveBeenCalled();
  });

  it("الرفض لا يُنشئ حساباً ويرسل إشعاراً للمتقدّم", async () => {
    const { service, prisma, mail } = build();

    await service.review(
      "app-1",
      { status: "REJECTED", reviewNote: "خبرة أقل" },
      "admin-1",
    );

    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(mail.send).toHaveBeenCalled();
  });
});

describe("mentor application safety", () => {
  it("keeps saved applications successful if notifications fail", async () => {
    const { service, notifications, repo } = build();
    notifications.createForUsers.mockRejectedValue(
      new Error("notifications unavailable"),
    );
    await expect(service.apply({ ...APPLICATION } as never)).resolves.toEqual({
      id: APPLICATION.id,
    });
    expect(repo.create).toHaveBeenCalledOnce();
  });
  it("does not approve when the existing account is no longer an active student", async () => {
    const { service, prisma, repo } = build({
      user: {
        findFirst: vi.fn().mockResolvedValue({ id: "existing-user" }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    });
    await expect(
      service.review("app-1", { status: "APPROVED" }, "admin-1"),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repo.update).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });
});
