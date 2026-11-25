import {
  BadRequestException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { PaymentsService } from "./payments.service";
import { fakeCheckoutSessions } from "./checkout-sessions.test-doubles";
import { GatewayDeclinedError } from "./providers/gateway-errors";
import type { VerifiedWebhook } from "./providers/payment-provider.interface";
import { TABBY_REJECTION_MESSAGES } from "./providers/tabby/tabby.messages";
import { PAYMENT_METHOD_INELIGIBLE, PaymentEligibilityService } from "./payment-eligibility.service";

/**
 * تابي بجانب البطاقة: الاختيار عند الإنشاء، وكل ما بعده بحسب بوابة الدفعة.
 *
 * أهمّ ما يحرسه هذا الملف: **المحجوز ليس مدفوعاً**. لا وصول قبل تحصيل ناجح
 * بمبلغ مطابق، ولا تحصيل مرّتين، ولا نكوص عن حالة نهائية.
 */

const PAYMENT_ID = "etra-pay-1";
const TABBY_ID = "tabby-pay-1";
const QA_EMAIL = "qa@example.test";
const STUDENT_EMAIL = "student@example.test";

type Row = Record<string, unknown>;

function pendingTabby(overrides: Row = {}): Row {
  return {
    id: PAYMENT_ID,
    userId: "user-1",
    type: "ONE_TIME",
    status: "PENDING",
    provider: "TABBY",
    amount: 960,
    currency: "SAR",
    courseId: "course-1",
    moyasarPaymentId: TABBY_ID,
    metadata: { gateway: "TABBY" },
    paidAt: null,
    accessGrantedAt: null,
    settlementPending: false,
    ...overrides,
  };
}

function verified(overrides: Partial<VerifiedWebhook> = {}): VerifiedWebhook {
  return {
    providerPaymentId: TABBY_ID,
    providerLinkId: TABBY_ID,
    status: "authorized",
    amount: 960,
    metadata: { paymentId: PAYMENT_ID },
    eventType: "TABBY_AUTHORIZED",
    ...overrides,
  };
}

function build(
  options: {
    payment?: Row | null;
    tabbyConfigured?: boolean;
    verified?: VerifiedWebhook;
    captureError?: Error;
    pendingRows?: Row[];
    studentPct?: number;
    coupon?: { id: string; discount: number };
    /** ما تعلنه StreamPay عن رابط الدفعة (`fetchLinkPayment`). غيابه = لا تدعمه البوابة. */
    cardLinkPayment?: VerifiedWebhook | null;
    /** سعر قائمة المعسكر بالريال (افتراضياً ١٢٠٠). */
    price?: number;
    /** حدّ تابي في الإعدادات بالهللة. غيابه ⇒ لا خدمة مُحقَنة فيُطبَّق الافتراضي. */
    minAmountMinor?: number;
  } = {},
) {
  let current: Row | null =
    options.payment === undefined ? pendingTabby() : options.payment;
  const events: string[] = [];

  const prisma = {
    payment: {
      findUnique: vi.fn(({ where }) =>
        Promise.resolve(current && current.id === where.id ? current : null),
      ),
      findFirst: vi.fn(({ where }) => {
        if (!current) return Promise.resolve(null);
        if (where.id && where.userId) {
          return Promise.resolve(
            current.id === where.id && current.userId === where.userId
              ? current
              : null,
          );
        }
        if (where.moyasarPaymentId) {
          return Promise.resolve(
            current.moyasarPaymentId === where.moyasarPaymentId ? current : null,
          );
        }
        return Promise.resolve(null);
      }),
      findMany: vi.fn().mockResolvedValue(options.pendingRows ?? []),
      create: vi.fn(({ data }) => {
        current = { id: PAYMENT_ID, ...data };
        return Promise.resolve(current);
      }),
      update: vi.fn(({ data }) => {
        events.push(`update:${JSON.stringify(data)}`);
        current = { ...(current as Row), ...data };
        return Promise.resolve(current);
      }),
    },
    paymentRefundAudit: { create: vi.fn().mockResolvedValue({}) },
    course: {
      findFirst: vi.fn().mockResolvedValue({
        id: "course-1",
        slug: "web",
        title: "معسكر الويب",
        price: options.price ?? 1200,
        isFree: false,
        mentorId: null,
        thumbnailUrl: "https://files.etra.sa/web.png",
      }),
      findUnique: vi.fn().mockResolvedValue({ kind: "COURSE", deliveryMode: "RECORDED" }),
    },
    user: { findUnique: vi.fn().mockResolvedValue(null) },
  };

  const card = {
    name: "STREAMPAY",
    minAmount: 1,
    createPayment: vi.fn().mockResolvedValue({ providerPaymentId: "pl_1", paymentUrl: "https://pay" }),
    verifyWebhook: vi.fn(),
    refund: vi.fn().mockResolvedValue({}),
  };
  const fetchLinkPayment = vi.fn().mockResolvedValue(options.cardLinkPayment ?? null);
  if (options.cardLinkPayment !== undefined) Object.assign(card, { fetchLinkPayment });

  const tabby = {
    name: "TABBY",
    minAmount: 1,
    createPayment: vi.fn().mockResolvedValue({
      providerPaymentId: TABBY_ID,
      paymentUrl: "https://checkout.tabby.sa/?sessionId=s1",
    }),
    verifyWebhook: vi.fn().mockResolvedValue(options.verified ?? verified()),
    fetchPayment: vi.fn().mockResolvedValue(options.verified ?? verified()),
    capture: vi.fn(async () => {
      events.push("capture");
      if (options.captureError) throw options.captureError;
    }),
    refund: vi.fn().mockResolvedValue({ providerRefundId: "r1" }),
    prescore: vi.fn().mockResolvedValue({ available: true }),
  };

  const tabbyConfigured = options.tabbyConfigured ?? true;
  // وضع تجريبي محصور: حساب الفحص وحده يبدأ دفعة تابي.
  const availableTo = (email?: string | null) => tabbyConfigured && email === QA_EMAIL;
  const gateways = {
    primary: card,
    tabbyEnabled: () => tabbyConfigured,
    tabbyAvailableTo: availableTo,
    tabbyPublicConfig: (email?: string | null) =>
      availableTo(email) ? { publicKey: "pk_test_x", merchantCode: "ETRA" } : null,
    forMethod: (method: string, email?: string | null) => {
      if (method === "card") return card;
      if (!availableTo(email)) throw new BadRequestException("التقسيط غير متاح حالياً");
      return tabby;
    },
    forProvider: (name: string) =>
      name === "STREAMPAY" ? card : name === "TABBY" && tabbyConfigured ? tabby : null,
  };

  const buyer = {
    userId: "user-1",
    name: "سارة",
    email: "sara@example.com",
    phone: "+966501234567",
    registeredSince: new Date("2026-01-01T00:00:00Z"),
    emailVerified: true,
    socialConnected: false,
    history: [],
  };
  const tabbyCheckout = {
    buyerFor: vi.fn().mockResolvedValue(buyer),
    contactFor: vi.fn().mockResolvedValue({
      user: { fullName: "سارة", email: "sara@example.com" },
      phone: "+966501234567",
    }),
  };

  const enrollments = {
    enrollAfterPayment: vi.fn(async () => {
      events.push("enroll");
      return {};
    }),
    revokeAfterRefund: vi.fn().mockResolvedValue({ revoked: true }),
    hasLiveEnrollment: vi.fn().mockResolvedValue(false),
    progressSnapshot: vi.fn().mockResolvedValue(null),
  };
  const notifications = {
    create: vi.fn().mockResolvedValue({}),
    notifyAdmins: vi.fn().mockResolvedValue(undefined),
  };
  const coupons = {
    reserveInTransaction: vi.fn().mockResolvedValue({
      coupon: { id: options.coupon?.id ?? "c1" },
      discount: options.coupon?.discount ?? 0,
    }),
    resolveForPurchase: vi.fn().mockResolvedValue({
      coupon: { id: options.coupon?.id ?? "c1" },
      discount: options.coupon?.discount ?? 0,
    }),
    recordRedemption: vi.fn().mockResolvedValue(undefined),
  };
  const pricing = {
    coursePrice: vi.fn().mockResolvedValue(options.price ?? 1200),
    studentDiscountPct: vi.fn().mockResolvedValue(options.studentPct ?? 0),
    mentorSharePct: vi.fn().mockResolvedValue(40),
  };

  const settings = {
    get: vi.fn().mockResolvedValue(options.minAmountMinor),
    getFresh: vi.fn().mockResolvedValue(options.minAmountMinor),
  };
  const eligibility =
    options.minAmountMinor === undefined ? undefined : new PaymentEligibilityService(settings as never);

  const service = new PaymentsService(
    prisma as never,
    { get: (key: string) => (key === "WEB_ORIGIN" ? "https://etra.sa" : undefined) } as never,
    card as never,
    enrollments as never,
    { activate: vi.fn() } as never,
    { recordReferral: vi.fn() } as never,
    notifications as never,
    { isConfigured: false, send: vi.fn() } as never,
    { issueForPayment: vi.fn().mockResolvedValue(null) } as never,
    { creditMentorShare: vi.fn(), reverseMentorShare: vi.fn() } as never,
    coupons as never,
    pricing as never,
    {
      ensurePurchasable: vi.fn(),
      ensureRefundable: vi.fn(),
      hasStarted: vi.fn().mockResolvedValue(false),
      noteOversellAtSettlement: vi.fn(),
    } as never,
    { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
    {
      run: (_id: string, work: () => Promise<unknown>) => work(),
      runSingleton: async (_name: string, work: () => Promise<unknown>) => ({ skipped: false, result: await work() }),
    } as never,
    fakeCheckoutSessions(prisma, coupons) as never,
    gateways as never,
    tabbyCheckout as never,
    undefined,
    undefined,
    eligibility as never,
  );

  return {
    service,
    settings,
    prisma,
    card,
    fetchLinkPayment,
    tabby,
    tabbyCheckout,
    enrollments,
    notifications,
    events,
    current: () => current,
  };
}

describe("الشراء بتابي", () => {
  it("ينشئ دفعة TABBY ويمرّر المشتري والبند وروابط العودة", async () => {
    const h = build({ payment: null, studentPct: 10, coupon: { id: "c1", discount: 80 } });

    const result = await h.service.createCoursePayment("user-1", {
      courseId: "course-1",
      couponCode: "SAVE",
      method: "tabby",
      phone: "0501234567",
    } as never, QA_EMAIL);

    expect(result.paymentUrl).toBe("https://checkout.tabby.sa/?sessionId=s1");
    expect(h.prisma.payment.create.mock.calls[0]![0].data).toMatchObject({
      provider: "TABBY",
      amount: 1000,
      metadata: { gateway: "TABBY" },
    });
    expect(h.tabbyCheckout.buyerFor).toHaveBeenCalledWith("user-1", null, "0501234567");
    const params = h.tabby.createPayment.mock.calls[0]![0];
    expect(params.lineItem).toEqual({
      title: "معسكر الويب",
      listPrice: 1200,
      discount: 200,
      productUrl: "https://etra.sa/bootcamps/web",
      imageUrl: "https://files.etra.sa/web.png",
    });
    expect(params.amount).toBe(1000);
    expect(params.callbackUrl).toBe(
      `https://etra.sa/payment/callback?paymentId=${PAYMENT_ID}&gateway=tabby`,
    );
    expect(params.metadata).toEqual({ paymentId: PAYMENT_ID });
    expect(h.card.createPayment).not.toHaveBeenCalled();
    expect(h.current()!.moyasarPaymentId).toBe(TABBY_ID);
  });

  it("بلا method تبقى البطاقة كما كانت (انحدار)", async () => {
    const h = build({ payment: null });
    await h.service.createCoursePayment("user-1", { courseId: "course-1" } as never);
    expect(h.card.createPayment).toHaveBeenCalled();
    expect(h.tabby.createPayment).not.toHaveBeenCalled();
    expect(h.tabbyCheckout.buyerFor).not.toHaveBeenCalled();
    expect(h.prisma.payment.create.mock.calls[0]![0].data.provider).toBe("STREAMPAY");
  });

  it("المشتري يُتحقَّق منه قبل إنشاء أي سجلّ — جوال ناقص لا يترك دفعة يتيمة", async () => {
    const h = build({ payment: null });
    h.tabbyCheckout.buyerFor.mockRejectedValueOnce(new BadRequestException("جوال"));
    await expect(
      h.service.createCoursePayment("user-1", { courseId: "course-1", method: "tabby" } as never, QA_EMAIL),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(h.prisma.payment.create).not.toHaveBeenCalled();
  });

  it("تابي غير مهيّأ ⇒ رفض واضح", async () => {
    const h = build({ payment: null, tabbyConfigured: false });
    await expect(
      h.service.createCoursePayment("user-1", { courseId: "course-1", method: "tabby" } as never, QA_EMAIL),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(h.prisma.payment.create).not.toHaveBeenCalled();
  });

  it("رفض تابي ⇒ ٤٢٢ بالرسالة المعتمدة، والدفعة FAILED", async () => {
    const h = build({ payment: null });
    h.tabby.createPayment.mockRejectedValueOnce(
      new GatewayDeclinedError("not_available", TABBY_REJECTION_MESSAGES.not_available),
    );
    const error = await h.service
      .createCoursePayment("user-1", { courseId: "course-1", method: "tabby" } as never, QA_EMAIL)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect((error as Error).message).toBe(TABBY_REJECTION_MESSAGES.not_available);
    expect(h.current()!.status).toBe("FAILED");
  });
});

describe("تسوية تابي", () => {
  it("محجوز بمبلغ مطابق ⇒ تحصيل ثم وصول، بهذا الترتيب", async () => {
    const h = build();
    await h.service.handleWebhook("{}", "sig", "TABBY");

    expect(h.tabby.capture).toHaveBeenCalledWith({
      providerPaymentId: TABBY_ID,
      amount: 960,
      referenceId: `capture-${PAYMENT_ID}`,
    });
    expect(h.current()!.status).toBe("PAID");
    expect(h.events.indexOf("capture")).toBeLessThan(h.events.indexOf("enroll"));
    expect(h.card.verifyWebhook).not.toHaveBeenCalled();
  });

  it("مبلغ غير مطابق ⇒ لا تحصيل ولا وصول، والأدمن يُبلَّغ", async () => {
    const h = build({ verified: verified({ amount: 500 }) });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.tabby.capture).not.toHaveBeenCalled();
    expect(h.enrollments.enrollAfterPayment).not.toHaveBeenCalled();
    expect(h.current()!.status).toBe("PENDING");
    expect(h.notifications.notifyAdmins).toHaveBeenCalled();
  });

  it("فشل التحصيل ⇒ يُرمى (تابي تعيد الإرسال) ولا وصول", async () => {
    const h = build({ captureError: new Error("timeout") });
    await expect(h.service.handleWebhook("{}", "sig", "TABBY")).rejects.toThrow("timeout");
    expect(h.enrollments.enrollAfterPayment).not.toHaveBeenCalled();
    expect(h.current()!.status).toBe("PENDING");
  });

  it("إغلاق بعد التسوية لا يكرّر شيئاً", async () => {
    const h = build({
      payment: pendingTabby({ status: "PAID", paidAt: new Date(), accessGrantedAt: new Date() }),
      verified: verified({ status: "paid", eventType: "TABBY_CLOSED" }),
    });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.tabby.capture).not.toHaveBeenCalled();
    expect(h.enrollments.enrollAfterPayment).not.toHaveBeenCalled();
  });

  it("«محجوز» متأخّر بعد الدفع يُتجاهل — الحالات لا ترجع", async () => {
    const h = build({ payment: pendingTabby({ status: "PAID", paidAt: new Date(), accessGrantedAt: new Date() }) });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.tabby.capture).not.toHaveBeenCalled();
    expect(h.current()!.status).toBe("PAID");
  });

  it("إغلاق مباشر (تحصيل تلقائي) ⇒ تسوية بلا تحصيل منّا", async () => {
    const h = build({ verified: verified({ status: "paid", eventType: "TABBY_CLOSED" }) });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.tabby.capture).not.toHaveBeenCalled();
    expect(h.current()!.status).toBe("PAID");
  });

  it("رفض/انتهاء ⇒ FAILED، ولا يمسّ دفعة مدفوعة", async () => {
    const failed = verified({ status: "failed", eventType: "TABBY_EXPIRED" });
    const pending = build({ verified: failed });
    await pending.service.handleWebhook("{}", "sig", "TABBY");
    expect(pending.current()!.status).toBe("FAILED");

    const paid = build({ payment: pendingTabby({ status: "PAID", paidAt: new Date() }), verified: failed });
    await paid.service.handleWebhook("{}", "sig", "TABBY");
    expect(paid.current()!.status).toBe("PAID");
  });

  it("webhook تابي لدفعة لا نعرفها ⇒ 404 لتعيد تابي المحاولة", async () => {
    const h = build({ payment: null, verified: verified({ metadata: {} }) });
    await expect(h.service.handleWebhook("{}", "sig", "TABBY")).rejects.toBeInstanceOf(NotFoundException);
    expect(h.notifications.notifyAdmins).not.toHaveBeenCalled();
  });

  it("webhook تابي وتابي مطفأ ⇒ 404", async () => {
    const h = build({ tabbyConfigured: false });
    await expect(h.service.handleWebhook("{}", "sig", "TABBY")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("webhook سبق حفظ معرّف تابي ⇒ يُطابق بمرجع الطلب ويُكمَل المعرّف", async () => {
    const h = build({ payment: pendingTabby({ moyasarPaymentId: null }) });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.tabby.capture).toHaveBeenCalledWith(
      expect.objectContaining({ providerPaymentId: TABBY_ID }),
    );
    expect(h.current()!.moyasarPaymentId).toBe(TABBY_ID);
  });
});

describe("المزامنة والمهمة المجدولة", () => {
  it("مزامنة دفعة تابي معلّقة تقرأ من تابي وتسوّي", async () => {
    const h = build();
    const status = await h.service.syncMine("user-1", PAYMENT_ID);
    expect(h.tabby.fetchPayment).toHaveBeenCalledWith(TABBY_ID);
    // المزيّف يتجاهل `select` — الحقول الثلاثة وحدها تهمّ هنا.
    expect(status).toMatchObject({ id: PAYMENT_ID, status: "PAID", courseId: "course-1" });
  });

  it("مزامنة دفعة غيرك ⇒ 404 بلا نداء بوابة", async () => {
    const h = build();
    await expect(h.service.syncMine("intruder", PAYMENT_ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(h.tabby.fetchPayment).not.toHaveBeenCalled();
  });

  it("مزامنة دفعة بطاقة أو منتهية لا تنادي أي بوابة", async () => {
    const card = build({ payment: pendingTabby({ provider: "STREAMPAY" }) });
    await expect(card.service.syncMine("user-1", PAYMENT_ID)).resolves.toMatchObject({ status: "PENDING" });
    expect(card.tabby.fetchPayment).not.toHaveBeenCalled();

    const done = build({ payment: pendingTabby({ status: "FAILED" }) });
    await done.service.syncMine("user-1", PAYMENT_ID);
    expect(done.tabby.fetchPayment).not.toHaveBeenCalled();
  });

  it("خطأ تابي أثناء المزامنة لا يُفشل صفحة النتيجة", async () => {
    const h = build();
    h.tabby.fetchPayment.mockRejectedValueOnce(new Error("down"));
    await expect(h.service.syncMine("user-1", PAYMENT_ID)).resolves.toMatchObject({ status: "PENDING" });
  });

  it("المهمة تراجع دفعات تابي المعلّقة الحديثة، وفشل واحدة لا يوقف الباقي", async () => {
    const h = build({
      pendingRows: [
        pendingTabby({ id: "a", moyasarPaymentId: "tabby-a" }),
        pendingTabby(),
      ],
    });
    h.tabby.fetchPayment.mockRejectedValueOnce(new Error("boom"));
    await h.service.reconcileTabbyPending();

    const query = h.prisma.payment.findMany.mock.calls[0]![0];
    expect(query.where).toMatchObject({ provider: "TABBY", status: "PENDING" });
    expect(query.where.moyasarPaymentId).toEqual({ not: null });
    expect(query.where.createdAt.gte).toBeInstanceOf(Date);
    expect(query.where.createdAt.lte).toBeInstanceOf(Date);
    /*
     * أسبوع لا يوم: دفعة محجوزة لم يصلها حدث (انقطاع طويل) كانت تسقط من
     * المراجعة بعد ٢٤ ساعة فيبقى مال العميل محجوزاً بلا وصول. والنافذة
     * الأوسع لا تكلّف شيئاً: الدفعات المعلّقة تبلغ حالة نهائية خلال ~٣٠ دقيقة.
     */
    const windowMs = Date.now() - query.where.createdAt.gte.getTime();
    expect(windowMs).toBeGreaterThan(6.9 * 24 * 3600_000);
    expect(windowMs).toBeLessThan(7.1 * 24 * 3600_000);
    expect(h.current()!.status).toBe("PAID");
  });

  it("المهمة لا تعمل وتابي مطفأ", async () => {
    const h = build({ tabbyConfigured: false });
    await h.service.reconcileTabbyPending();
    expect(h.prisma.payment.findMany).not.toHaveBeenCalled();
  });
});

/*
 * الوضع التجريبي على الإنتاج: مفاتيح الاختبار لفريق فحص تابي وحده. طالبٌ
 * عادي يُكمل دفعة تجريبية كان سيظنّ أنه دفع ولم يُحصَّل منه شيء.
 */
describe("حصر تابي التجريبي في حسابات الفحص", () => {
  it("طالب خارج القائمة لا يبدأ دفعة تابي، ولا يُنشأ سجلّ ولا يُحفظ جوال", async () => {
    const h = build({ payment: null });
    await expect(
      h.service.createCoursePayment(
        "user-1",
        { courseId: "course-1", method: "tabby", phone: "0501234567" } as never,
        STUDENT_EMAIL,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(h.prisma.payment.create).not.toHaveBeenCalled();
    expect(h.tabbyCheckout.buyerFor).not.toHaveBeenCalled();
    expect(h.tabby.createPayment).not.toHaveBeenCalled();
  });

  it("والبطاقة تعمل له كما هي", async () => {
    const h = build({ payment: null });
    await h.service.createCoursePayment("user-1", { courseId: "course-1" } as never, STUDENT_EMAIL);
    expect(h.card.createPayment).toHaveBeenCalled();
  });

  it("طرق الدفع والأهلية لا تُظهر تابي له ولا للزائر", async () => {
    const h = build();
    for (const email of [STUDENT_EMAIL, undefined]) {
      expect((await h.service.paymentMethods(email)).tabby.enabled).toBe(false);
      await expect(
        h.service.tabbyEligibility("user-1", { courseId: "course-1" }, email),
      ).resolves.toMatchObject({ available: false, needsPhone: false });
    }
    expect(h.tabby.prescore).not.toHaveBeenCalled();
  });

  it("دفعة تابي قائمة تُزامَن لصاحبها ولو خرج من القائمة", async () => {
    const h = build();
    await expect(h.service.syncMine("user-1", PAYMENT_ID)).resolves.toMatchObject({ status: "PAID" });
  });
});

describe("هوية الحدث قبل أي مال", () => {
  it("استرداد بمعرّف تابي مختلف لا يسحب وصول دفعة صحيحة", async () => {
    const h = build({
      payment: pendingTabby({ status: "PAID", paidAt: new Date(), accessGrantedAt: new Date() }),
      verified: verified({ status: "refunded", providerPaymentId: "tabby-other", providerLinkId: "tabby-other" }),
    });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.current()!.status).toBe("PAID");
    expect(h.enrollments.revokeAfterRefund).not.toHaveBeenCalled();
    expect(h.prisma.payment.update).not.toHaveBeenCalled();
    expect(h.notifications.notifyAdmins).toHaveBeenCalled();
  });

  it("استرداد بمعرّف تابي مطابق يسحب الوصول مرة واحدة", async () => {
    const h = build({
      payment: pendingTabby({ status: "PAID", paidAt: new Date(), accessGrantedAt: new Date() }),
      verified: verified({ status: "refunded" }),
    });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.current()!.status).toBe("REFUNDED");
    expect(h.enrollments.revokeAfterRefund).toHaveBeenCalledTimes(1);
  });

  it("معرّف تابي لا يطابق المحفوظ على الدفعة ⇒ لا تحصيل ولا وصول، والأدمن يُبلَّغ", async () => {
    const h = build({ verified: verified({ providerPaymentId: "tabby-other", providerLinkId: "tabby-other" }) });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.tabby.capture).not.toHaveBeenCalled();
    expect(h.enrollments.enrollAfterPayment).not.toHaveBeenCalled();
    expect(h.current()!.status).toBe("PENDING");
    expect(h.notifications.notifyAdmins).toHaveBeenCalled();
  });

  it("حدث تابي يشير إلى دفعة بطاقة ⇒ 404 ولا يُمسّ شيء", async () => {
    const h = build({ payment: pendingTabby({ provider: "STREAMPAY" }) });
    await expect(h.service.handleWebhook("{}", "sig", "TABBY")).rejects.toBeInstanceOf(NotFoundException);
    expect(h.tabby.capture).not.toHaveBeenCalled();
    expect(h.current()!.status).toBe("PENDING");
  });

  it.each(["authorized", "paid"] as const)("عملة غير الريال (%s) ⇒ لا تحصيل ولا وصول", async (status) => {
    const h = build({ verified: verified({ status, currency: "AED" }) });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.tabby.capture).not.toHaveBeenCalled();
    expect(h.enrollments.enrollAfterPayment).not.toHaveBeenCalled();
    expect(h.current()!.status).toBe("PENDING");
    expect(h.notifications.notifyAdmins).toHaveBeenCalled();
  });

  it("الريال يمرّ", async () => {
    const h = build({ verified: verified({ currency: "SAR" }) });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.current()!.status).toBe("PAID");
  });
});

describe("طرق الدفع", () => {
  it("تابي مفعّل ⇒ المفتاح العام ورمز التاجر وحدّ المبلغ فقط", async () => {
    await expect(build().service.paymentMethods(QA_EMAIL)).resolves.toEqual({
      tabby: { enabled: true, publicKey: "pk_test_x", merchantCode: "ETRA", minAmountMinor: 10_100 },
    });
  });

  it("تابي مطفأ ⇒ لا خيار ولا حدّ", async () => {
    await expect(build({ tabbyConfigured: false }).service.paymentMethods(QA_EMAIL)).resolves.toEqual({
      tabby: { enabled: false, publicKey: null, merchantCode: null, minAmountMinor: null },
    });
  });
});

describe("الاسترداد والأهلية", () => {
  it("استرداد دفعة تابي يمرّ بتابي لا بالبطاقة", async () => {
    const h = build({
      payment: pendingTabby({ status: "PAID", paidAt: new Date(), accessGrantedAt: new Date() }),
    });
    await h.service.refundByAdmin(PAYMENT_ID, { reason: "REQUESTED_BY_CUSTOMER" }, "admin-1");
    expect(h.tabby.refund).toHaveBeenCalledWith(
      expect.objectContaining({ providerPaymentId: TABBY_ID, amount: 960, referenceId: PAYMENT_ID }),
    );
    expect(h.card.refund).not.toHaveBeenCalled();
    expect(h.current()!.status).toBe("REFUNDED");
  });

  it("دفعة تابي وتابي مطفأ ⇒ لا تُسترد عبر بوابة أخرى", async () => {
    const h = build({
      tabbyConfigured: false,
      payment: pendingTabby({ status: "PAID", paidAt: new Date() }),
    });
    await expect(
      h.service.refundByAdmin(PAYMENT_ID, { reason: "OTHER" }, "admin-1"),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(h.card.refund).not.toHaveBeenCalled();
  });

  it("الأهلية تُفحص بالمبلغ المحسوب على الخادم", async () => {
    const h = build({ studentPct: 10 });
    const result = await h.service.tabbyEligibility("user-1", { courseId: "course-1" }, QA_EMAIL);
    expect(result).toEqual({ available: true, needsPhone: false });
    expect(h.tabby.prescore).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1080, buyer: expect.objectContaining({ phone: "+966501234567" }) }),
    );
  });

  it("بلا جوال ⇒ needsPhone بلا نداء تابي", async () => {
    const h = build();
    h.tabbyCheckout.contactFor.mockResolvedValueOnce({ user: {}, phone: null });
    await expect(h.service.tabbyEligibility("user-1", { courseId: "course-1" }, QA_EMAIL)).resolves.toEqual({
      available: false,
      needsPhone: true,
    });
    expect(h.tabby.prescore).not.toHaveBeenCalled();
  });

  it("رفض مسبق ⇒ الرسالة المعتمدة", async () => {
    const h = build();
    h.tabby.prescore.mockResolvedValueOnce({ available: false, reason: "order_amount_too_high" });
    await expect(h.service.tabbyEligibility("user-1", { courseId: "course-1" }, QA_EMAIL)).resolves.toEqual({
      available: false,
      needsPhone: false,
      reason: "order_amount_too_high",
      message: TABBY_REJECTION_MESSAGES.order_amount_too_high,
    });
  });

  it("تابي مطفأ ⇒ غير متاح بلا سبب يُعرض", async () => {
    const h = build({ tabbyConfigured: false });
    await expect(h.service.tabbyEligibility("user-1", { courseId: "course-1" }, QA_EMAIL)).resolves.toEqual({
      available: false,
      needsPhone: false,
      reason: "not_available",
      message: TABBY_REJECTION_MESSAGES.not_available,
    });
  });
});

/*
 * 2026-10-20 → 22: webhook StreamPay كان مسجّلاً على حاوية قديمة فانقطع، وكان
 * **المسار الوحيد** لتسوية دفعاتها. دفع ثمانية مشترين وبقيت دفعاتهم «غير
 * مكتملة» بلا وصول ولا تنبيه. هذه شبكة الأمان: البوابة نفسها تُسأل.
 */
describe("StreamPay — التسوية من البوابة حين لا يصل الـwebhook", () => {
  const LINK_ID = "pl_link_1";
  const GATEWAY_PAYMENT_ID = "sp_payment_1";

  function pendingCard(overrides: Row = {}): Row {
    return pendingTabby({
      provider: "STREAMPAY",
      amount: 85,
      moyasarPaymentId: LINK_ID,
      metadata: { gateway: "STREAMPAY" },
      ...overrides,
    });
  }

  function collected(overrides: Partial<VerifiedWebhook> = {}): VerifiedWebhook {
    return {
      providerPaymentId: GATEWAY_PAYMENT_ID,
      verifiedPaymentId: GATEWAY_PAYMENT_ID,
      status: "paid",
      amount: 85,
      currency: "SAR",
      metadata: {},
      eventType: "GATEWAY_RECONCILIATION",
      providerLinkId: LINK_ID,
      providerInvoiceId: "inv_1",
      ...overrides,
    };
  }

  it("العودة إلى صفحة النتيجة تسأل البوابة برابط الدفعة وتسوّي وتمنح الوصول", async () => {
    const h = build({ payment: pendingCard(), cardLinkPayment: collected() });
    await expect(h.service.syncMine("user-1", PAYMENT_ID)).resolves.toMatchObject({ status: "PAID" });
    expect(h.fetchLinkPayment).toHaveBeenCalledWith(LINK_ID);
    expect(h.enrollments.enrollAfterPayment).toHaveBeenCalled();
    // معرّف الدفعة لدى البوابة يُحفظ — الاسترداد يحتاجه لا معرّف الرابط.
    expect(h.current()!.metadata).toMatchObject({
      verifiedProviderPaymentId: GATEWAY_PAYMENT_ID,
      invoiceId: "inv_1",
    });
  });

  it("لا شيء محصَّل لدى البوابة ⇒ تبقى معلّقة ولا تُقلب فشلاً", async () => {
    const h = build({ payment: pendingCard(), cardLinkPayment: null });
    await expect(h.service.syncMine("user-1", PAYMENT_ID)).resolves.toMatchObject({ status: "PENDING" });
    expect(h.enrollments.enrollAfterPayment).not.toHaveBeenCalled();
  });

  it("مبلغ محصَّل لا يطابق ⇒ لا وصول، والأدمن يُبلَّغ", async () => {
    const h = build({ payment: pendingCard(), cardLinkPayment: collected({ amount: 40 }) });
    await expect(h.service.syncMine("user-1", PAYMENT_ID)).resolves.toMatchObject({ status: "PENDING" });
    expect(h.enrollments.enrollAfterPayment).not.toHaveBeenCalled();
    expect(h.notifications.notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({ title: "مبلغ محصَّل لا يطابق الدفعة" }),
    );
  });

  it("محاولة فاشلة ثم دفعٌ ناجح على الرابط نفسه تُسوّى", async () => {
    const h = build({ payment: pendingCard({ status: "FAILED" }), cardLinkPayment: collected() });
    await expect(h.service.syncMine("user-1", PAYMENT_ID)).resolves.toMatchObject({ status: "PAID" });
  });

  it("خطأ البوابة أثناء المزامنة لا يُفشل صفحة النتيجة", async () => {
    const h = build({ payment: pendingCard(), cardLinkPayment: null });
    h.fetchLinkPayment.mockRejectedValueOnce(new Error("down"));
    await expect(h.service.syncMine("user-1", PAYMENT_ID)).resolves.toMatchObject({ status: "PENDING" });
  });

  /*
   * حارس انحدار: `fetchLinkPayment` منفصلة عن `fetchPayment` لأن وجود الأخيرة
   * يفعّل مطابقة معرّف الحدث بالمحفوظ — وأحداث StreamPay تحمل معرّف الدفعة
   * لا الرابط، فكانت كل webhooks البطاقة ستُتجاهل.
   */
  it("webhook StreamPay ما زال يسوّي بعد إضافة المراجعة (لا مطابقة معرّف تُسقطه)", async () => {
    const h = build({ payment: pendingCard(), cardLinkPayment: null });
    h.card.verifyWebhook.mockResolvedValue({
      ...collected(),
      metadata: { paymentId: PAYMENT_ID },
      eventType: "PAYMENT_SUCCEEDED",
    });
    await h.service.handleWebhook("{}", "sig");
    expect(h.current()!.status).toBe("PAID");
  });

  it("المهمة الدورية تراجع المعلّقة والفاشلة من البوابة، وتُبلغ الأدمن بما سوّته", async () => {
    const h = build({
      payment: pendingCard(),
      cardLinkPayment: collected(),
      pendingRows: [pendingCard({ id: "other", moyasarPaymentId: "pl_other" }), pendingCard()],
    });
    h.fetchLinkPayment.mockRejectedValueOnce(new Error("boom"));
    const now = new Date();
    await expect(h.service.reconcileRecentLinkPayments(now)).resolves.toBe(1);

    const query = h.prisma.payment.findMany.mock.calls[0]![0];
    expect(query.where).toMatchObject({
      provider: { in: ["STREAMPAY"] },
      status: { in: ["PENDING", "FAILED"] },
      moyasarPaymentId: { not: null },
    });
    expect(now.getTime() - query.where.createdAt.lte.getTime()).toBe(2 * 60_000);
    expect(now.getTime() - query.where.createdAt.gte.getTime()).toBe(6 * 3600_000);
    expect(h.current()!.status).toBe("PAID");
    expect(h.notifications.notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({ title: "دفعات سُوّيت من البوابة دون إشعارها" }),
    );
  });

  it("المراجعة الساعية تغطي ٣٠ يوماً وتبدأ حيث تنتهي الحديثة", async () => {
    const h = build({ payment: pendingCard(), cardLinkPayment: null, pendingRows: [] });
    const now = new Date();
    await expect(h.service.reconcileOlderLinkPayments(now)).resolves.toBe(0);
    const { createdAt } = h.prisma.payment.findMany.mock.calls[0]![0].where;
    expect(now.getTime() - createdAt.gte.getTime()).toBe(30 * 24 * 3600_000);
    expect(now.getTime() - createdAt.lte.getTime()).toBe(6 * 3600_000);
    expect(h.notifications.notifyAdmins).not.toHaveBeenCalled();
  });

  it("بوابة لا تدعم قراءة الرابط ⇒ المهمة لا تقرأ القاعدة أصلاً", async () => {
    const h = build({ payment: pendingCard() });
    await expect(h.service.reconcileRecentLinkPayments()).resolves.toBe(0);
    expect(h.prisma.payment.findMany).not.toHaveBeenCalled();
  });
});

/*
 * حدّ مبلغ التقسيط (١٠١ ريال افتراضياً) — قاعدة المنصة، تُفرض على الخادم.
 *
 * الواجهة تُخفي الخيار، لكن هذا الملف يثبت ما لا تستطيعه الواجهة: نداء
 * `/payments/course` مباشرةً بـ`method: "tabby"` لمبلغ غير مؤهَّل لا ينشئ
 * دفعة ولا جلسة تابي — أياً كان ما يرسله المتصفّح.
 */
describe("حدّ مبلغ التقسيط — الفرض على الخادم", () => {
  const tabbyBody = { courseId: "course-1", method: "tabby", phone: "0501234567" } as never;

  async function attempt(h: ReturnType<typeof build>, body: unknown = tabbyBody) {
    return h.service.createCoursePayment("user-1", body as never, QA_EMAIL).catch((e: unknown) => e);
  }

  function expectIneligible(error: unknown) {
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect((error as UnprocessableEntityException).getResponse()).toMatchObject({
      code: PAYMENT_METHOD_INELIGIBLE,
      method: "tabby",
      minAmountMinor: 10_100,
    });
  }

  it.each([0, 39.99, 50, 99.99, 100, 100.99])(
    "المبلغ النهائي %s ريال ⇒ ٤٢٢، بلا دفعة ولا جلسة تابي ولا طلب جوال",
    async (price) => {
      const h = build({ payment: null, price });
      expectIneligible(await attempt(h));
      expect(h.prisma.payment.create).not.toHaveBeenCalled();
      expect(h.tabby.createPayment).not.toHaveBeenCalled();
      // المبلغ قبل الكوبون غير مؤهَّل ⇒ لا يُسأل عن المشتري ولا يُحفظ جوال.
      expect(h.tabbyCheckout.buyerFor).not.toHaveBeenCalled();
    },
  );

  it.each([101, 150, 1000])("المبلغ النهائي %s ريال ⇒ جلسة تابي بالمبلغ نفسه", async (price) => {
    const h = build({ payment: null, price });
    const result = await h.service.createCoursePayment("user-1", tabbyBody, QA_EMAIL);
    expect(result.paymentUrl).toBe("https://checkout.tabby.sa/?sessionId=s1");
    expect(h.tabby.createPayment.mock.calls[0]![0].amount).toBe(price);
    expect(h.prisma.payment.create.mock.calls[0]![0].data).toMatchObject({ provider: "TABBY", amount: price });
  });

  it("١٥٠ ريالاً وكوبون يجعلها ٩٠ ⇒ رفض داخل المعاملة قبل إنشاء أي دفعة", async () => {
    const h = build({ payment: null, price: 150, coupon: { id: "c90", discount: 60 } });
    expectIneligible(await attempt(h, { ...(tabbyBody as object), couponCode: "SAVE60" }));
    expect(h.prisma.payment.create).not.toHaveBeenCalled();
    expect(h.tabby.createPayment).not.toHaveBeenCalled();
  });

  it("إزالة الكوبون (٩٠ ⇒ ١٥٠) ⇒ تابي متاح من جديد", async () => {
    const h = build({ payment: null, price: 150 });
    await h.service.createCoursePayment("user-1", tabbyBody, QA_EMAIL);
    expect(h.tabby.createPayment.mock.calls[0]![0].amount).toBe(150);
  });

  it("خصم الطالب يُحتسب: ١٢٠ ريالاً بخصم ٢٠٪ = ٩٦ ⇒ غير مؤهَّل", async () => {
    const h = build({ payment: null, price: 120, studentPct: 20 });
    expectIneligible(await attempt(h));
    expect(h.tabby.createPayment).not.toHaveBeenCalled();
  });

  it("تجاوز عبر الـAPI: «مبلغ متوقَّع» مزيّف من المتصفّح لا يُغيّر شيئاً", async () => {
    const h = build({ payment: null, price: 90 });
    expectIneligible(
      await attempt(h, { ...(tabbyBody as object), expectedTotalMinor: "50000", expectedWalletMinor: "0" }),
    );
    expect(h.prisma.payment.create).not.toHaveBeenCalled();
    expect(h.tabby.createPayment).not.toHaveBeenCalled();
  });

  it("تغيّر السعر بين الفحص والشراء: الأهلية رأت ١٥٠، والشراء يُحاسَب بـ٩٠ ⇒ رفض", async () => {
    const h = build({ payment: null, price: 150 });
    await expect(h.service.tabbyEligibility("user-1", { courseId: "course-1" }, QA_EMAIL)).resolves.toEqual({
      available: true,
      needsPhone: false,
    });
    // الأدمن خفّض السعر بعد أن عرضت الصفحة تابي.
    h.prisma.course.findFirst.mockResolvedValue({
      id: "course-1", slug: "web", title: "معسكر الويب", price: 90, isFree: false, mentorId: null, thumbnailUrl: null,
    });
    expectIneligible(await attempt(h));
    expect(h.tabby.createPayment).not.toHaveBeenCalled();
  });

  it("الحدّ إعدادٌ: خفضه إلى ٥٠ ريالاً يتيح ٩٠ بلا تعديل كود", async () => {
    const h = build({ payment: null, price: 90, minAmountMinor: 5_000 });
    await h.service.createCoursePayment("user-1", tabbyBody, QA_EMAIL);
    expect(h.tabby.createPayment.mock.calls[0]![0].amount).toBe(90);
    // نقطة فرض: الحدّ من القاعدة الآن لا من الكاش.
    expect(h.settings.getFresh).toHaveBeenCalledWith("payments.tabby.minAmountMinor");
  });

  it("الحدّ إعدادٌ: رفعه إلى ٢٠٠ ريال يمنع ١٥٠", async () => {
    const h = build({ payment: null, price: 150, minAmountMinor: 20_000 });
    const error = await attempt(h);
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect((error as UnprocessableEntityException).getResponse()).toMatchObject({ minAmountMinor: 20_000 });
  });

  it("البطاقة لا تتأثّر: ٥٠ ريالاً بالبطاقة تُنشأ كما كانت (انحدار)", async () => {
    const h = build({ payment: null, price: 50 });
    await h.service.createCoursePayment("user-1", { courseId: "course-1" } as never);
    expect(h.card.createPayment.mock.calls[0]![0].amount).toBe(50);
    expect(h.tabby.createPayment).not.toHaveBeenCalled();
  });

  it("المحفظة مع تابي ما زالت مرفوضة صراحةً — لا مبلغ مختلط يصل تابي", async () => {
    const h = build({ payment: null, price: 1000 });
    const error = await attempt(h, { ...(tabbyBody as object), useWallet: true });
    expect(error).toBeInstanceOf(Error);
    expect(h.tabby.createPayment).not.toHaveBeenCalled();
    expect(h.prisma.payment.create).not.toHaveBeenCalled();
  });

  it("الطبقة الأخيرة (openGateway): أي مسار يوجّه ٩٠ ريالاً إلى تابي يُرفض، والدفعة FAILED", async () => {
    // مسارٌ مستقبلي لا يعرف القاعدة: يُنشئ دفعته ويفتح البوابة مباشرةً.
    const h = build({ payment: pendingTabby({ amount: 90, moyasarPaymentId: null }) });
    const openGateway = (h.service as unknown as {
      openGateway: (payment: unknown, params: unknown, gateway: unknown) => Promise<unknown>;
    }).openGateway.bind(h.service);
    const error = await openGateway(
      h.current(),
      { amount: 90, currency: "SAR", description: "x", callbackUrl: "https://etra.sa/cb", metadata: { paymentId: PAYMENT_ID } },
      h.tabby,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    // الردّ نفسه الذي ترسله معاملة الشراء — رمز ثابت لا نصّ يُطابَق.
    expect((error as UnprocessableEntityException).getResponse()).toMatchObject({
      code: PAYMENT_METHOD_INELIGIBLE,
      method: "tabby",
      reason: "BELOW_MINIMUM",
      minAmountMinor: 10_100,
    });
    expect((error as Error).message).toContain("101");
    expect(h.tabby.createPayment).not.toHaveBeenCalled();
    expect(h.current()!.status).toBe("FAILED");
  });

  it("الطبقة الأخيرة لا تمسّ البطاقة: ٥٠ ريالاً عبر openGateway تصل البوابة", async () => {
    const h = build({ payment: pendingTabby({ provider: "STREAMPAY", amount: 50 }) });
    const openGateway = (h.service as unknown as {
      openGateway: (payment: unknown, params: unknown, gateway: unknown) => Promise<unknown>;
    }).openGateway.bind(h.service);
    await openGateway(
      h.current(),
      { amount: 50, currency: "SAR", description: "x", callbackUrl: "https://etra.sa/cb", metadata: { paymentId: PAYMENT_ID } },
      h.card,
    );
    expect(h.card.createPayment).toHaveBeenCalledOnce();
  });
});

describe("حدّ مبلغ التقسيط — فحص الأهلية للواجهة", () => {
  it("تحت الحدّ ⇒ amount_not_eligible بلا جوال ولا نداء تابي", async () => {
    const h = build({ price: 100.99 });
    await expect(h.service.tabbyEligibility("user-1", { courseId: "course-1" }, QA_EMAIL)).resolves.toEqual({
      available: false,
      needsPhone: false,
      reason: "amount_not_eligible",
      message: "التقسيط مع تابي متاح للطلبات بقيمة 101 ريال أو أكثر. اختر وسيلة دفع أخرى.",
      minAmountMinor: 10_100,
    });
    expect(h.tabbyCheckout.contactFor).not.toHaveBeenCalled();
    expect(h.tabby.prescore).not.toHaveBeenCalled();
  });

  it("الكوبون يُنزل المبلغ تحت الحدّ ⇒ غير مؤهَّل؛ بلا كوبون ⇒ مؤهَّل ويُفحص مسبقاً", async () => {
    const h = build({ price: 150, coupon: { id: "c", discount: 60 } });
    await expect(
      h.service.tabbyEligibility("user-1", { courseId: "course-1", couponCode: "SAVE60" }, QA_EMAIL),
    ).resolves.toMatchObject({ available: false, reason: "amount_not_eligible" });
    expect(h.tabby.prescore).not.toHaveBeenCalled();

    await expect(h.service.tabbyEligibility("user-1", { courseId: "course-1" }, QA_EMAIL)).resolves.toEqual({
      available: true,
      needsPhone: false,
    });
    expect(h.tabby.prescore).toHaveBeenCalledWith(expect.objectContaining({ amount: 150 }));
  });

  it("١٠١ بالضبط ⇒ تُكمَل بقية الشروط (الجوال ثم الفحص المسبق لتابي)", async () => {
    const h = build({ price: 101 });
    h.tabbyCheckout.contactFor.mockResolvedValueOnce({ user: {}, phone: null });
    await expect(h.service.tabbyEligibility("user-1", { courseId: "course-1" }, QA_EMAIL)).resolves.toEqual({
      available: false,
      needsPhone: true,
    });
  });

  it("وما زال الفحص المسبق لتابي حَكَماً فوق الحدّ: رفضه يبقى برسالته المعتمدة", async () => {
    const h = build({ price: 500 });
    h.tabby.prescore.mockResolvedValueOnce({ available: false, reason: "not_available" });
    await expect(h.service.tabbyEligibility("user-1", { courseId: "course-1" }, QA_EMAIL)).resolves.toMatchObject({
      reason: "not_available",
      message: TABBY_REJECTION_MESSAGES.not_available,
    });
  });
});

/*
 * القاعدة تُفرض عند فتح جلسة جديدة وحده. دفعة تابي قائمة بمبلغ تحت الحدّ
 * (أُنشئت قبل النشر، أو قبل رفع الحدّ) تكمل دورتها كاملة: تحصيل، وصول،
 * استرداد — المال حجزه العميل فعلاً، ورفضه الآن يتركه معلّقاً بلا وصول.
 */
describe("حدّ مبلغ التقسيط — لا أثر على الدفعات القائمة", () => {
  it("دفعة تابي محجوزة بـ٩٠ ريالاً ⇒ تُحصَّل ويُمنح الوصول (webhook)", async () => {
    const h = build({
      payment: pendingTabby({ amount: 90 }),
      verified: verified({ amount: 90 }),
    });
    await h.service.handleWebhook("{}", "sig", "TABBY");
    expect(h.tabby.capture).toHaveBeenCalledWith(expect.objectContaining({ amount: 90 }));
    expect(h.current()!.status).toBe("PAID");
    expect(h.enrollments.enrollAfterPayment).toHaveBeenCalled();
  });

  it("ودفعة تابي مدفوعة بـ٩٠ ريالاً تُسترد عبر تابي كالمعتاد", async () => {
    const h = build({
      payment: pendingTabby({ amount: 90, status: "PAID", paidAt: new Date(), accessGrantedAt: new Date() }),
    });
    await h.service.refundByAdmin(PAYMENT_ID, { reason: "REQUESTED_BY_CUSTOMER" }, "admin-1");
    expect(h.tabby.refund).toHaveBeenCalledWith(expect.objectContaining({ amount: 90 }));
    expect(h.current()!.status).toBe("REFUNDED");
  });

  it("ومزامنة صاحبها عند العودة تسوّيها كذلك", async () => {
    const h = build({
      payment: pendingTabby({ amount: 90 }),
      verified: verified({ amount: 90 }),
    });
    await h.service.syncMine("user-1", PAYMENT_ID);
    expect(h.current()!.status).toBe("PAID");
  });
});
