import { BadGatewayException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { ROLES, ROLE_PERMISSIONS } from "@etra/constants";
import { PaymentsService } from "./payments.service";
import { fakeCheckoutSessions } from "./checkout-sessions.test-doubles";
import { GatewayRequestRejectedError } from "./providers/gateway-errors";
import type { VerifiedWebhook } from "./providers/payment-provider.interface";

/** دفعة اشتراك مدفوعة أصلاً — نقطة انطلاق كل سيناريوهات التجديد */
function paidSubscriptionPayment(metadata: Record<string, unknown> = {}) {
  return {
    id: "etra-payment-1",
    userId: "user-1",
    type: "SUBSCRIPTION",
    status: "PAID",
    provider: "STREAMPAY",
    amount: 49,
    currency: "SAR",
    subscriptionId: "sub-etra-1",
    metadata,
  };
}

function buildService(options: {
  verified: Partial<VerifiedWebhook>;
  payment?: unknown;
  existingRenewal?: unknown;
}) {
  const paymentCreate = vi
    .fn()
    .mockImplementation(({ data }) =>
      Promise.resolve({ ...data, id: "renewal-payment-1" }),
    );
  let currentPayment = options.payment ?? null;
  const paymentUpdate = vi.fn().mockImplementation(({ data }) => {
    currentPayment = { ...(currentPayment as object), ...data };
    return Promise.resolve(currentPayment);
  });
  const refundAuditCreate = vi.fn().mockResolvedValue({});
  const prisma = {
    payment: {
      findUnique: vi
        .fn()
        .mockImplementation(() => Promise.resolve(currentPayment)),
      // الدفعة الأصلية تُلتقط عبر findUnique (metadata.paymentId)؛
      // findFirst هنا = فحص تكرار فاتورة التجديد فقط
      findFirst: vi.fn().mockResolvedValue(options.existingRenewal ?? null),
      create: paymentCreate,
      update: paymentUpdate,
    },
    paymentRefundAudit: { create: refundAuditCreate },
    course: { findUnique: vi.fn().mockResolvedValue(null) },
    user: { findUnique: vi.fn().mockResolvedValue(null) },
  };
  const subscriptions = {
    renew: vi.fn().mockResolvedValue({}),
    linkProviderSubscription: vi.fn().mockResolvedValue(undefined),
    findByProviderSubscriptionId: vi.fn().mockResolvedValue(null),
    cancelFromProvider: vi.fn().mockResolvedValue({}),
  };
  const notifications = {
    create: vi.fn().mockResolvedValue({}),
    notifyAdmins: vi.fn().mockResolvedValue(undefined),
  };
  const coupons = {
    resolveForPurchase: vi.fn(),
    recordRedemption: vi.fn().mockResolvedValue(undefined),
  };
  const enrollments = {
    enrollAfterPayment: vi.fn().mockResolvedValue({}),
    revokeAfterRefund: vi.fn().mockResolvedValue({ revoked: true }),
    hasLiveEnrollment: vi.fn().mockResolvedValue(false),
    progressSnapshot: vi.fn().mockResolvedValue(null),
  };
  const provider = {
    name: "STREAMPAY",
    verifyWebhook: vi.fn().mockResolvedValue({
      providerPaymentId: "pay_x",
      status: "paid",
      amount: 49,
      metadata: { paymentId: "etra-payment-1" },
      ...options.verified,
    } satisfies VerifiedWebhook),
  };

  const bootcamps = {
    ensurePurchasable: vi.fn(),
    ensureRefundable: vi.fn(),
    // الافتراض: لم ينطلق. الاختبارات التي تعنيها هذه الحالة تقلبها صراحةً.
    hasStarted: vi.fn().mockResolvedValue(false),
    noteOversellAtSettlement: vi.fn(),
  };

  // المحفظة: تُقيَّد حصّة المرشد عند التسوية وتُعكس عند الاسترداد.
  const wallet = {
    creditMentorShare: vi.fn().mockResolvedValue(null),
    reverseMentorShare: vi.fn().mockResolvedValue(null),
  };

  const service = new PaymentsService(
    prisma as never,
    { get: () => undefined } as never,
    provider as never,
    enrollments as never,
    subscriptions as never,
    { recordReferral: vi.fn() } as never,
    notifications as never,
    { isConfigured: true, send: vi.fn().mockResolvedValue(true) } as never,
    { issueForPayment: vi.fn().mockResolvedValue(null) } as never,
    wallet as never,
    coupons as never,
    { planPrice: vi.fn(), planName: vi.fn(), coursePrice: vi.fn() } as never,
    // معسكرات: الدورة العادية تمرّ بلا قيد، والمعسكر يُفحص في اختباراته
    bootcamps as never,
    { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
    { run: (_id: string, work: () => Promise<unknown>) => work() } as never,
    fakeCheckoutSessions(prisma, coupons) as never,
  );

  return {
    service,
    wallet,
    prisma,
    subscriptions,
    enrollments,
    notifications,
    coupons,
    bootcamps,
    paymentCreate,
    paymentUpdate,
    refundAuditCreate,
  };
}

describe("PaymentsService — الكوبونات", () => {
  /** بيئة كافية لاختبار createCoursePayment مع كوبون */
  function buildCheckout(options: {
    discount: number;
    listPrice: number;
    /** نسبة خصم الطالب الجامعي — صفر يعني مشترياً غير موثَّق. */
    studentPct?: number;
  }) {
    const studentPct = options.studentPct ?? 0;
    // الكوبون يُحسب على المبلغ **بعد** خصم الطالب، فالمزيّف يحاكي ذلك.
    const afterStudent =
      options.listPrice - (options.listPrice * studentPct) / 100;
    const finalAmount = afterStudent - options.discount;
    const created = {
      id: "payment-1",
      userId: "user-1",
      type: "ONE_TIME",
      status: "PENDING",
      provider: "STREAMPAY",
      amount: finalAmount,
      currency: "SAR",
      courseId: "course-1",
      couponId: "coupon-1",
      discountAmount: options.discount,
      description: "شراء دورة: دورة",
      metadata: {},
    };
    const prisma = {
      course: {
        findFirst: vi.fn().mockResolvedValue({
          id: "course-1",
          title: "دورة",
          price: options.listPrice,
          isFree: false,
          mentorId: "mentor-1",
        }),
      },
      payment: {
        findUnique: vi.fn().mockResolvedValue(created),
        // Settlement looks for another PAID purchase of the same course (overlap check).
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(created),
        update: vi
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ ...created, ...data }),
          ),
      },
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ email: "a@b.co", fullName: "أحمد" }),
      },
    };
    const coupons = {
      reserveInTransaction: vi.fn().mockResolvedValue({
        coupon: { id: "coupon-1", code: "SAVE" },
        discount: options.discount,
      }),
      resolveForPurchase: vi.fn().mockResolvedValue({
        coupon: { id: "coupon-1", code: "SAVE" },
        discount: options.discount,
        finalAmount,
      }),
      recordRedemption: vi.fn().mockResolvedValue(undefined),
    };
    const enrollments = {
      enrollAfterPayment: vi.fn().mockResolvedValue({}),
      hasLiveEnrollment: vi.fn().mockResolvedValue(false),
    };
    const provider = {
      name: "STREAMPAY",
      // StreamPay يرفض أي سعر دون ريال واحد (٤٢٢) — الحدّ جزء من عقد البوابة
      // لا رقم في الخدمة، فالمزيّف يحمله كما يحمله الموفّر الحقيقي.
      minAmount: 1,
      createPayment: vi.fn().mockResolvedValue({
        providerPaymentId: "pl_1",
        paymentUrl: "https://pay",
      }),
    };

    const service = new PaymentsService(
      prisma as never,
      { get: () => "https://etra.test" } as never,
      provider as never,
      enrollments as never,
      { activate: vi.fn() } as never,
      { recordReferral: vi.fn() } as never,
      { create: vi.fn().mockResolvedValue({}) } as never,
      { isConfigured: true, send: vi.fn().mockResolvedValue(true) } as never,
      { issueForPayment: vi.fn().mockResolvedValue(null) } as never,
      {
        creditMentorShare: vi.fn().mockResolvedValue(null),
        reverseMentorShare: vi.fn().mockResolvedValue(null),
      } as never,
      coupons as never,
      {
        planPrice: vi.fn(),
        planName: vi.fn(),
        mentorSharePct: vi.fn().mockResolvedValue(40),
        // صفر افتراضاً: مشترٍ غير موثَّق طالبياً، فتبقى أرقام الاختبارات
        // القائمة كما كانت قبل إدخال خصم الطالب.
        studentDiscountPct: vi.fn().mockResolvedValue(studentPct),
      } as never,
      {
        ensurePurchasable: vi.fn(),
        ensureRefundable: vi.fn(),
        noteOversellAtSettlement: vi.fn(),
      } as never,
      { dispatch: vi.fn().mockResolvedValue(undefined) } as never,
      { run: (_id: string, work: () => Promise<unknown>) => work() } as never,
      fakeCheckoutSessions(prisma, coupons) as never,
    );
    return { service, prisma, coupons, provider, enrollments };
  }

  it("يخصم قيمة الكوبون ويحفظ سعر القائمة على الدفعة", async () => {
    const { service, prisma, provider } = buildCheckout({
      listPrice: 499,
      discount: 100,
    });

    await service.createCoursePayment("user-1", {
      courseId: "course-1",
      couponCode: "SAVE",
    } as never);

    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: 399,
          originalAmount: 499,
          discountAmount: 100,
          couponId: "coupon-1",
          earningMentorId: "mentor-1",
          mentorSharePctSnapshot: 40,
          mentorShareAmount: 159.6,
        }),
      }),
    );
    // البوابة تُحصّل المبلغ بعد الخصم لا سعر القائمة
    expect(provider.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 399 }),
    );
  });

  it("خصم 100% يسجّل الشراء محلياً بلا مرور على البوابة", async () => {
    const { service, provider, enrollments, coupons } = buildCheckout({
      listPrice: 499,
      discount: 499,
    });

    const { payment, paymentUrl } = await service.createCoursePayment(
      "user-1",
      {
        courseId: "course-1",
        couponCode: "FREE100",
      } as never,
    );

    expect(provider.createPayment).not.toHaveBeenCalled();
    expect(payment.status).toBe("PAID");
    expect(enrollments.enrollAfterPayment).toHaveBeenCalledWith(
      "user-1",
      "course-1",
    );
    expect(paymentUrl).toContain("/payment/callback?paymentId=payment-1");
    // الاستهلاك يُسجَّل لأن الشراء تمّ فعلاً
    expect(coupons.recordRedemption).toHaveBeenCalledWith(
      expect.objectContaining({ couponId: "coupon-1", discountAmount: 499 }),
    );
  });

  /**
   * الحادثة التي ولّدت هذا الاختبار: معسكر بريال واحد وكوبون ٥٠٪ ⇒ ٠٫٥٠،
   * فردّت StreamPay ٤٢٢ «greater than or equal to 1» وظهر للعميل
   * «Internal server error». الصفر وحده كان مُعالَجاً، وما دونه بقليل لا.
   */
  it("مبلغ دون الحدّ الأدنى للبوابة يُسوّى محلياً بلا مرور عليها", async () => {
    const { service, provider, enrollments } = buildCheckout({
      listPrice: 1,
      discount: 0.5,
    });

    const { payment } = await service.createCoursePayment("user-1", {
      courseId: "course-1",
      couponCode: "HALF",
    } as never);

    expect(provider.createPayment).not.toHaveBeenCalled();
    expect(payment.status).toBe("PAID");
    expect(enrollments.enrollAfterPayment).toHaveBeenCalledWith(
      "user-1",
      "course-1",
    );
  });

  it("رفض البوابة يُعلّم الدفعة FAILED ويرمي خطأً مفهوماً لا 500", async () => {
    const { service, provider, prisma } = buildCheckout({
      listPrice: 499,
      discount: 100,
    });
    provider.createPayment.mockRejectedValue(
      new GatewayRequestRejectedError("فشل طلب StreamPay (422)"),
    );

    await expect(
      service.createCoursePayment("user-1", {
        courseId: "course-1",
        couponCode: "SAVE",
      } as never),
    ).rejects.toBeInstanceOf(BadGatewayException);

    // بلا هذا تبقى الدفعة PENDING أبداً: لا هي دُفعت ولا هي فشلت
    expect(prisma.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "payment-1" },
        // لا رابط أُعطي للمشتري: لا عملية مفتوحة تُعاد له.
        data: { status: "FAILED", checkoutKey: null },
      }),
    );
  });

  it("لا يستهلك الكوبون عند إنشاء دفعة تنتظر السداد", async () => {
    const { service, coupons } = buildCheckout({
      listPrice: 499,
      discount: 100,
    });

    await service.createCoursePayment("user-1", {
      courseId: "course-1",
      couponCode: "SAVE",
    } as never);

    expect(coupons.recordRedemption).not.toHaveBeenCalled();
  });

  /**
   * لقطة حصّة المرشد تُلتقط وقت البيع لا وقت قراءة التقرير.
   *
   * وهي معلّقة كلّها على `course.mentorId`: بدونه لا `earningMentorId` ولا
   * `mentorShareAmount`، فيُنسب الإيراد للمنصة بحصّة صفر. سلوك مقصود، لكنه
   * أسقط فحص e2e الذي كان يفترض النموذج القديم (النسبة تُحسب لمنشئ الدورة).
   */
  it("يثبّت حصّة المرشد على الدفعة حين تكون الدورة مُسنَدة", async () => {
    const { service, prisma } = buildCheckout({
      listPrice: 400,
      discount: 100,
    });

    await service.createCoursePayment("user-1", {
      courseId: "course-1",
      couponCode: "SAVE",
    } as never);

    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          earningMentorId: "mentor-1",
          mentorSharePctSnapshot: 40,
          // النسبة على المبلغ المدفوع فعلاً (٣٠٠) لا على سعر القائمة
          mentorShareAmount: 120,
        }),
      }),
    );
  });

  it("لا يثبّت حصّة لدورة بلا مرشد مُسنَد", async () => {
    const { service, prisma } = buildCheckout({
      listPrice: 400,
      discount: 100,
    });
    prisma.course.findFirst.mockResolvedValue({
      id: "course-1",
      title: "دورة بلا مرشد",
      price: 400,
      isFree: false,
      mentorId: null,
    });

    await service.createCoursePayment("user-1", {
      courseId: "course-1",
      couponCode: "SAVE",
    } as never);

    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          earningMentorId: null,
          mentorShareAmount: null,
        }),
      }),
    );
  });

  // ───────────────────────── خصم الطالب الجامعي ─────────────────────────

  it("يخصم للطالب الموثَّق ويحفظ نسبته لقطةً على الدفعة", async () => {
    const { service, prisma, provider } = buildCheckout({
      listPrice: 400,
      discount: 0,
      studentPct: 20,
    });

    await service.createCoursePayment("user-1", {
      courseId: "course-1",
    } as never);

    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: 320,
          originalAmount: 400,
          studentDiscountAmount: 80,
          studentDiscountPctSnapshot: 20,
          // بلا كوبون: عمود خصم الكوبون يبقى فارغاً لا صفراً موهماً
          couponId: undefined,
          discountAmount: undefined,
        }),
      }),
    );
    expect(provider.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 320 }),
    );
  });

  it("يطبّق خصم الطالب أولاً ثم الكوبون على الباقي لا على سعر القائمة", async () => {
    // القرار المعتمد: ٤٠٠ ⇒ خصم طالب ٢٠٪ = ٨٠ ⇒ ٣٢٠، ثم كوبون ٣٢ (١٠٪ من
    // ٣٢٠) ⇒ ٢٨٨. لو حُسب الكوبون على سعر القائمة لكان ٤٠ والإجمالي ٢٨٠،
    // وهو الفرق الذي يجعل المعروض يخالف المحاسَب.
    const { service, prisma } = buildCheckout({
      listPrice: 400,
      discount: 32,
      studentPct: 20,
    });

    await service.createCoursePayment("user-1", {
      courseId: "course-1",
      couponCode: "SAVE",
    } as never);

    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: 288,
          originalAmount: 400,
          studentDiscountAmount: 80,
          discountAmount: 32,
          couponId: "coupon-1",
        }),
      }),
    );
  });

  it("يمرّر المبلغ بعد خصم الطالب إلى التحقق من الكوبون", async () => {
    // ⚠️ أثر مقصود: `minAmount` ونطاق الكوبون يُقاسان على المبلغ المخفَّض.
    // تمرير سعر القائمة هنا كان سيقبل كوبوناً لا يستحقّه المشتري.
    const { service, coupons } = buildCheckout({
      listPrice: 400,
      discount: 32,
      studentPct: 20,
    });

    await service.createCoursePayment("user-1", {
      courseId: "course-1",
      couponCode: "SAVE",
    } as never);

    expect(coupons.reserveInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      "SAVE",
      "user-1",
      expect.objectContaining({ amount: 320 }),
    );
  });

  it("حصّة المرشد تُحسب على المبلغ بعد خصم الطالب", async () => {
    // قرار منتَج صريح: الخصم ينقص حصّة المرشد كما ينقصها الكوبون اليوم.
    // ٣٢٠ × ٤٠٪ = ١٢٨.
    const { service, prisma } = buildCheckout({
      listPrice: 400,
      discount: 0,
      studentPct: 20,
    });

    await service.createCoursePayment("user-1", {
      courseId: "course-1",
    } as never);

    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          mentorSharePctSnapshot: 40,
          mentorShareAmount: 128,
        }),
      }),
    );
  });

  it("غير الموثَّق لا يُخصم له ولا تُكتب أعمدة خصم الطالب", async () => {
    const { service, prisma } = buildCheckout({
      listPrice: 400,
      discount: 0,
      studentPct: 0,
    });

    await service.createCoursePayment("user-1", {
      courseId: "course-1",
    } as never);

    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: 400,
          studentDiscountAmount: undefined,
          studentDiscountPctSnapshot: undefined,
          // بلا خصم إطلاقاً: لا سعر قائمة مكرّر على الدفعة
          originalAmount: undefined,
        }),
      }),
    );
  });
});

describe("PaymentsService.handleWebhook — تجديد الاشتراك", () => {
  it("لا يعتبر فاتورة الشراء الأولى تجديداً، بل يثبّت معرّفها على الدفعة", async () => {
    const { service, paymentCreate, paymentUpdate, subscriptions } =
      buildService({
        verified: {
          eventType: "INVOICE_COMPLETED",
          providerInvoiceId: "inv_1",
          providerSubscriptionId: "sp_sub_1",
        },
        payment: paidSubscriptionPayment(),
      });

    await service.handleWebhook("{}", "sig");

    expect(paymentCreate).not.toHaveBeenCalled();
    expect(subscriptions.renew).not.toHaveBeenCalled();
    expect(paymentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({ invoiceId: "inv_1" }),
        }),
      }),
    );
    // يربط معرّف الاشتراك لدى البوابة لمطابقة الأحداث القادمة
    expect(subscriptions.linkProviderSubscription).toHaveBeenCalledWith(
      "sub-etra-1",
      "sp_sub_1",
    );
  });

  it("فاتورة لاحقة بمعرّف مختلف = تجديد: دفعة جديدة + تمديد الاشتراك + إشعار", async () => {
    const periodEnd = new Date("2026-09-01T00:00:00.000Z");
    const { service, paymentCreate, subscriptions, notifications } =
      buildService({
        verified: {
          eventType: "INVOICE_COMPLETED",
          providerInvoiceId: "inv_2",
          providerSubscriptionId: "sp_sub_1",
          periodEnd,
          amount: 49,
        },
        payment: paidSubscriptionPayment({ invoiceId: "inv_1" }),
      });

    await service.handleWebhook("{}", "sig");

    expect(paymentCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "PAID",
          type: "SUBSCRIPTION",
          subscriptionId: "sub-etra-1",
          moyasarPaymentId: "inv_2",
        }),
      }),
    );
    expect(subscriptions.renew).toHaveBeenCalledWith(
      "sub-etra-1",
      periodEnd,
      "sp_sub_1",
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: "تم تجديد اشتراكك" }),
    );
  });

  it("لا يكرّر التجديد عند إعادة إرسال نفس فاتورة التجديد", async () => {
    const { service, paymentCreate, subscriptions } = buildService({
      verified: {
        eventType: "INVOICE_COMPLETED",
        providerInvoiceId: "inv_2",
        providerSubscriptionId: "sp_sub_1",
      },
      payment: paidSubscriptionPayment({ invoiceId: "inv_1" }),
      existingRenewal: { id: "renewal-payment-1", moyasarPaymentId: "inv_2" },
    });

    await service.handleWebhook("{}", "sig");

    expect(paymentCreate).not.toHaveBeenCalled();
    expect(subscriptions.renew).not.toHaveBeenCalled();
  });

  it("PAYMENT_REFUNDED يسحب التسجيل ويعلّم الدفعة REFUNDED", async () => {
    const { service, prisma, enrollments, notifications, paymentUpdate } =
      buildService({
        verified: {
          eventType: "PAYMENT_REFUNDED",
          status: "refunded",
          providerInvoiceId: "inv_9",
        },
        payment: {
          id: "etra-payment-2",
          userId: "user-1",
          type: "ONE_TIME",
          status: "PAID",
          provider: "STREAMPAY",
          amount: 499,
          currency: "SAR",
          courseId: "course-1",
          metadata: {},
        },
      });

    await service.handleWebhook("{}", "sig");

    expect(paymentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "REFUNDED" }),
      }),
    );
    expect(enrollments.revokeAfterRefund).toHaveBeenCalledWith(
      "user-1",
      "course-1",
      // F-03: the refund names the specific payment it revokes.
      expect.any(String),
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: "تم استرداد مبلغ دفعتك" }),
    );
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it("لا يكرّر الاسترداد لدفعة مستردّة أصلاً", async () => {
    const { service, paymentUpdate, enrollments } = buildService({
      verified: { eventType: "PAYMENT_REFUNDED", status: "refunded" },
      payment: {
        id: "etra-payment-2",
        userId: "user-1",
        type: "ONE_TIME",
        status: "REFUNDED",
        provider: "STREAMPAY",
        amount: 499,
        currency: "SAR",
        courseId: "course-1",
        metadata: {},
      },
    });

    await service.handleWebhook("{}", "sig");

    expect(paymentUpdate).not.toHaveBeenCalled();
    expect(enrollments.revokeAfterRefund).not.toHaveBeenCalled();
  });

  it("SUBSCRIPTION_CANCELED يلغي الاشتراك المطابق ولا يلمس الدفعات", async () => {
    const { service, subscriptions, notifications, paymentCreate } =
      buildService({
        verified: {
          eventType: "SUBSCRIPTION_CANCELED",
          status: "pending",
          providerSubscriptionId: "sp_sub_1",
          metadata: {},
        },
      });
    subscriptions.findByProviderSubscriptionId.mockResolvedValue({
      id: "sub-etra-1",
      userId: "user-1",
      status: "ACTIVE",
    });

    await service.handleWebhook("{}", "sig");

    expect(subscriptions.cancelFromProvider).toHaveBeenCalledWith("sub-etra-1");
    expect(paymentCreate).not.toHaveBeenCalled();
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: "SUBSCRIPTION" }),
    );
  });
});

describe("PaymentsService.refundByAdmin", () => {
  function buildRefund(payment: unknown) {
    const built = buildService({ verified: {}, payment });
    const refund = vi.fn().mockResolvedValue({ providerRefundId: "r_1" });
    // البوابة في الحزمة الأساسية بلا refund — نُلحقه هنا
    (built.service as unknown as { provider: { refund: unknown } }).provider = {
      ...(built.service as unknown as { provider: object }).provider,
      refund,
    };
    return { ...built, refund };
  }

  const hoursAgo = (n: number) => new Date(Date.now() - n * 60 * 60 * 1000);

  const paidCoursePayment = {
    id: "p-1",
    userId: "user-1",
    type: "ONE_TIME",
    status: "PAID",
    // الاسترداد يمرّ ببوابة **الدفعة** — فالدفعة تحمل بوابتها كما في القاعدة.
    provider: "STREAMPAY",
    amount: 499,
    currency: "SAR",
    courseId: "course-1",
    moyasarPaymentId: "link_abc",
    metadata: { invoiceId: "inv_9" },
    // داخل مهلة الأيام الثلاثة — الفحص صار جزءاً من المسار الأساسي
    paidAt: hoursAgo(5),
  };

  const ADMIN = "admin-1";
  /** صلاحيات الأدمن كما يبنيها `JwtStrategy` من `ROLE_PERMISSIONS`. */
  const ADMIN_PERMISSIONS = ROLE_PERMISSIONS[ROLES.ADMIN];
  const FINANCE_PERMISSIONS = ROLE_PERMISSIONS[ROLES.FINANCE];

  it("يطلب الاسترداد من البوابة ثم يسحب الوصول فوراً", async () => {
    const { service, refund, enrollments, paymentUpdate } =
      buildRefund(paidCoursePayment);

    await expect(
      service.refundByAdmin("p-1", { reason: "REQUESTED_BY_CUSTOMER" }, ADMIN),
    ).resolves.toEqual({
      status: "REFUNDED",
    });

    // معرّف الفاتورة يُمرَّر: مسار استرداد StreamPay لا يقبل معرّف رابط الدفع
    expect(refund).toHaveBeenCalledWith(
      expect.objectContaining({
        providerPaymentId: "link_abc",
        providerInvoiceId: "inv_9",
        amount: 499,
        reason: "REQUESTED_BY_CUSTOMER",
      }),
    );
    expect(paymentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "REFUNDED" }),
      }),
    );
    // لا ننتظر webhook: قد يكون الحدث غير مفعّل فيبقى الوصول قائماً
    expect(enrollments.revokeAfterRefund).toHaveBeenCalledWith(
      "user-1",
      "course-1",
      // F-03: the refund names the specific payment it revokes.
      expect.any(String),
    );
  });

  it("لا يسحب الوصول إذا رفضت البوابة الاسترداد", async () => {
    const { service, refund, enrollments, paymentUpdate } =
      buildRefund(paidCoursePayment);
    refund.mockRejectedValue(new Error("فشل طلب StreamPay (400)"));

    await expect(
      service.refundByAdmin("p-1", { reason: "OTHER" }, ADMIN),
    ).rejects.toThrow();

    expect(paymentUpdate).not.toHaveBeenCalled();
    expect(enrollments.revokeAfterRefund).not.toHaveBeenCalled();
  });

  it("يرفض استرداد دفعة غير مدفوعة، ويمرّ بلا أثر على المستردّة أصلاً", async () => {
    const pending = buildRefund({ ...paidCoursePayment, status: "PENDING" });
    await expect(
      pending.service.refundByAdmin("p-1", { reason: "OTHER" }, ADMIN),
    ).rejects.toThrow();
    expect(pending.refund).not.toHaveBeenCalled();

    const already = buildRefund({ ...paidCoursePayment, status: "REFUNDED" });
    await expect(
      already.service.refundByAdmin("p-1", { reason: "OTHER" }, ADMIN),
    ).resolves.toEqual({
      status: "REFUNDED",
    });
    expect(already.refund).not.toHaveBeenCalled();
  });

  /**
   * دفعة `OFFLINE` (تحويل بنكي سجّلته المالية) لا معرّف بوابة لها. المال أُعيد
   * في البنك خارج المنصة، والمنصة تسجّل ما حدث لا تُحدثه.
   */
  describe("استرداد تحويل بنكي (OFFLINE)", () => {
    const offlinePayment = {
      ...paidCoursePayment,
      provider: "OFFLINE",
      moyasarPaymentId: null,
      offlineReference: "TRF-2026-0001",
      metadata: {},
    };

    it("⛔ يرفض بلا رقم مرجع التحويل العكسي", async () => {
      const { service, refund, enrollments } = buildRefund(offlinePayment);

      await expect(
        service.refundByAdmin("p-1", { reason: "OTHER" }, ADMIN),
      ).rejects.toThrow(/مرجع التحويل العكسي/);

      // الرفض قبل أي أثر: لا سحب وصول ولا نداء بوابة
      expect(refund).not.toHaveBeenCalled();
      expect(enrollments.revokeAfterRefund).not.toHaveBeenCalled();
    });

    it("لا ينادي البوابة، ويسحب الوصول كأي استرداد", async () => {
      const { service, refund, enrollments } = buildRefund(offlinePayment);

      await expect(
        service.refundByAdmin(
          "p-1",
          { reason: "REQUESTED_BY_CUSTOMER", reverseReference: "TRF-REV-1" },
          ADMIN,
        ),
      ).resolves.toEqual({ status: "REFUNDED" });

      expect(refund).not.toHaveBeenCalled();
      expect(enrollments.revokeAfterRefund).toHaveBeenCalledWith(
        "user-1",
        "course-1",
        // F-03: the refund names the specific payment it revokes.
        expect.any(String),
      );
    });

    it("يحفظ المرجع العكسي في دفتر التدقيق", async () => {
      const { service, prisma } = buildRefund(offlinePayment);

      await service.refundByAdmin(
        "p-1",
        { reason: "OTHER", reverseReference: "TRF-REV-9" },
        ADMIN,
      );

      const call = prisma.payment.update.mock.calls.find((call: unknown[]) =>
        Boolean((call[0] as { data?: { refundAudits?: unknown } }).data?.refundAudits));
      expect(call, "لم يُكتب سطر تدقيق ذري").toBeDefined();
      expect((call![0] as { data: { refundAudits: { create: { note?: string } } } }).data.refundAudits.create.note).toContain("TRF-REV-9");

    });

    it("⛔ الضوابط تنطبق عليه كغيره — لا استثناء للتحويل البنكي", async () => {
      const { service } = buildRefund({
        ...offlinePayment,
        paidAt: hoursAgo(24 * 5),
      });

      await expect(
        service.refundByAdmin(
          "p-1",
          { reason: "OTHER", reverseReference: "TRF-REV-2" },
          ADMIN,
        ),
      ).rejects.toThrow(/مهلة الاسترداد/);
    });

    it("⛔ دفعة بوابة بلا معرّف ما زالت تُرفض", async () => {
      // الحارس القديم يجب ألّا يسقط مع إضافة مسار OFFLINE.
      const { service } = buildRefund({
        ...paidCoursePayment,
        provider: "STREAMPAY",
        moyasarPaymentId: null,
      });

      await expect(
        service.refundByAdmin("p-1", { reason: "OTHER" }, ADMIN),
      ).rejects.toThrow(/معرّف لدى البوابة/);
    });
  });

  describe("ضوابط المهلة وانطلاق المعسكر", () => {
    const stale = { ...paidCoursePayment, paidAt: hoursAgo(24 * 5) };

    it("يرفض استرداداً بعد انقضاء مهلة الأيام الثلاثة", async () => {
      const { service, refund, enrollments } = buildRefund(stale);

      await expect(
        service.refundByAdmin(
          "p-1",
          { reason: "REQUESTED_BY_CUSTOMER" },
          ADMIN,
        ),
      ).rejects.toThrow(/مهلة الاسترداد/);

      // الرفض قبل البوابة: لا نطلب استرداداً ثم نتراجع
      expect(refund).not.toHaveBeenCalled();
      expect(enrollments.revokeAfterRefund).not.toHaveBeenCalled();
    });

    it("يرفض استرداد دفعة بلا تاريخ سداد — لا تُثبت أنها داخل المهلة", async () => {
      const { service, refund } = buildRefund({
        ...paidCoursePayment,
        paidAt: null,
      });
      await expect(
        service.refundByAdmin("p-1", { reason: "OTHER" }, ADMIN),
      ).rejects.toThrow(/مهلة الاسترداد/);
      expect(refund).not.toHaveBeenCalled();
    });

    it("يرفض استرداد معسكر انطلق ولو كان داخل المهلة", async () => {
      const { service, refund, bootcamps } = buildRefund(paidCoursePayment);
      bootcamps.hasStarted.mockResolvedValue(true);
      bootcamps.ensureRefundable.mockRejectedValue(
        new Error("لا يُستردّ مبلغ معسكر بدأ فعلاً"),
      );

      await expect(
        service.refundByAdmin("p-1", { reason: "OTHER" }, ADMIN),
      ).rejects.toThrow(/معسكر بدأ/);
      expect(refund).not.toHaveBeenCalled();
    });

    it("التجاوز يرفع الضابطين معاً — ويسحب الوصول كأي استرداد", async () => {
      const { service, refund, enrollments, bootcamps } = buildRefund(stale);
      bootcamps.hasStarted.mockResolvedValue(true);

      await expect(
        service.refundByAdmin(
          "p-1",
          { reason: "OTHER", note: "ألغينا المعسكر", override: true },
          ADMIN,
          ADMIN_PERMISSIONS,
        ),
      ).resolves.toEqual({ status: "REFUNDED" });

      expect(refund).toHaveBeenCalled();
      // الضابط الأهمّ: لا مسار يستردّ المال ويُبقي الوصول
      expect(enrollments.revokeAfterRefund).toHaveBeenCalledWith(
        "user-1",
        "course-1",
        // F-03: the refund names the specific payment it revokes.
        expect.any(String),
      );
    });

    it("يرفض التجاوز بلا ملاحظة — سطرٌ في الدفتر بلا سبب يوهم بالمساءلة", async () => {
      const { service, refund } = buildRefund(stale);

      await expect(
        service.refundByAdmin(
          "p-1",
          { reason: "OTHER", override: true, note: "   " },
          ADMIN,
          ADMIN_PERMISSIONS,
        ),
      ).rejects.toThrow(/ملاحظة/);
      expect(refund).not.toHaveBeenCalled();
    });

    it("⛔ يرفض التجاوز ممّن لا يملك صلاحيته — المالية مثلاً", async () => {
      const { service, refund } = buildRefund(stale);

      await expect(
        service.refundByAdmin(
          "p-1",
          { reason: "OTHER", note: "محاولة تجاوز", override: true },
          "finance-1",
          FINANCE_PERMISSIONS,
        ),
      ).rejects.toThrow(/صلاحية إدارية/);
      expect(refund).not.toHaveBeenCalled();
    });

    it("⛔ يرفض التجاوز حين لا تُمرَّر صلاحيات أصلاً — فشلٌ مغلق", async () => {
      // مُنادٍ لا يُصرّح بصلاحياته (سكربت، اختبار، مسار مستقبلي) لا يُمنح
      // التجاوز ضمناً. الافتراضي منعٌ لا سماح.
      const { service, refund } = buildRefund(stale);

      await expect(
        service.refundByAdmin(
          "p-1",
          { reason: "OTHER", note: "بلا صلاحيات", override: true },
          ADMIN,
        ),
      ).rejects.toThrow(/صلاحية إدارية/);
      expect(refund).not.toHaveBeenCalled();
    });
  });

  describe("دفتر التدقيق", () => {
    it("يسجّل كل استرداد — لا التجاوزات وحدها", async () => {
      const { service, refundAuditCreate } = buildRefund(paidCoursePayment);
      await service.refundByAdmin(
        "p-1",
        { reason: "REQUESTED_BY_CUSTOMER" },
        ADMIN,
      );

      expect(refundAuditCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          paymentId: "p-1",
          actorId: ADMIN,
          reason: "REQUESTED_BY_CUSTOMER",
          overridden: false,
          outsideWindow: false,
          bootcampStarted: false,
        }),
      });
    });

    it("يسجّل المتجاوِز وسببه والضابطين اللذين اصطدم بهما", async () => {
      const { service, refundAuditCreate, bootcamps } = buildRefund({
        ...paidCoursePayment,
        paidAt: hoursAgo(24 * 9),
      });
      bootcamps.hasStarted.mockResolvedValue(true);

      await service.refundByAdmin(
        "p-1",
        { reason: "OTHER", note: "ألغينا المعسكر", override: true },
        ADMIN,
        ADMIN_PERMISSIONS,
      );

      expect(refundAuditCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorId: ADMIN,
          note: "ألغينا المعسكر",
          overridden: true,
          outsideWindow: true,
          bootcampStarted: true,
          daysSincePayment: 9,
        }),
      });
    });

    it("فشل الدفتر لا يُفشل استرداداً تمّ — المال عاد والوصول سُحب", async () => {
      const { service, refundAuditCreate, enrollments } =
        buildRefund(paidCoursePayment);
      refundAuditCreate.mockRejectedValue(new Error("القاعدة مقطوعة"));

      await expect(
        service.refundByAdmin("p-1", { reason: "OTHER" }, ADMIN),
      ).resolves.toEqual({ status: "REFUNDED" });
      expect(enrollments.revokeAfterRefund).toHaveBeenCalled();
    });
  });
});

/*
 * دفعة نجحت ولم نجد لها سجلاً.
 *
 * رُصدت في سجلّ الإنتاج: `PAYMENT_SUCCEEDED` بلا دفعة مطابقة. كانت تُسجَّل
 * تحذيراً ويمضي الطلب — أي **مالٌ وصل ولا أحد يعلم**: لا العميل نال ما اشترى،
 * ولا الإدارة عرفت أن عليها تسويةً يدوية.
 */
describe("PaymentsService.handleWebhook — أحداث لا تُسوّى", () => {
  /** دفعة معلّقة نمطية بمبلغ ٤٩٩ — أساس اختبارات هذه المجموعة. */
  const pendingPayment = {
    id: "etra-payment-3",
    userId: "user-1",
    type: "ONE_TIME",
    status: "PENDING",
    provider: "STREAMPAY",
    amount: 499,
    currency: "SAR",
    courseId: "course-1",
    metadata: {},
  };

  /*
   * كان `settlePayment(payment, verified.status === 'paid')` يُقيَّم `false`
   * لكل حدث وسيط فيقلب الدفعة `FAILED` والعملية جارية: المشتري يرى «تعذّر
   * الدفع» وقد دفع، وتسقط الدفعة من تذكير السلّة المتروكة الذي يفلتر `PENDING`.
   */
  it("لا يقلب الدفعة FAILED على حدث وسيط (pending)", async () => {
    const { service, paymentUpdate, enrollments } = buildService({
      verified: { eventType: "INVOICE_CREATED", status: "pending" },
      payment: pendingPayment,
    });

    await service.handleWebhook("{}", "sig");

    expect(paymentUpdate).not.toHaveBeenCalled();
    expect(enrollments.enrollAfterPayment).not.toHaveBeenCalled();
  });

  it("يمنح الوصول حين يصل حدث النجاح بالمبلغ المطابق", async () => {
    const { service, enrollments } = buildService({
      verified: {
        eventType: "PAYMENT_SUCCEEDED",
        status: "paid",
        amount: 499,
      },
      payment: pendingPayment,
    });

    await service.handleWebhook("{}", "sig");

    expect(enrollments.enrollAfterPayment).toHaveBeenCalledWith(
      "user-1",
      "course-1",
    );
  });

  /*
   * التوقيع يثبت أن الحدث من البوابة، لا أنه يخصّ هذه الدفعة بمبلغها. دفع
   * جزئي كان يمنح الوصول كاملاً.
   */
  it("لا يمنح وصولاً حين لا يطابق المبلغ المحصَّل المطلوبَ", async () => {
    const { service, enrollments, notifications, paymentUpdate } = buildService(
      {
        verified: { eventType: "PAYMENT_SUCCEEDED", status: "paid", amount: 1 },
        payment: pendingPayment,
      },
    );

    await service.handleWebhook("{}", "sig");

    expect(enrollments.enrollAfterPayment).not.toHaveBeenCalled();
    expect(paymentUpdate).not.toHaveBeenCalled();
    expect(notifications.notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({ title: "مبلغ محصَّل لا يطابق الدفعة" }),
    );
  });

  /*
   * فشل التسوية يُسجّل لإعادة المحاولة ويُبلّغ الإدارة.
   */
  it("يُشعر الإدارة حين تُدفع الدفعة ويفشل منح الوصول", async () => {
    const { service, enrollments, notifications } = buildService({
      verified: {
        eventType: "PAYMENT_SUCCEEDED",
        status: "paid",
        amount: 499,
      },
      payment: pendingPayment,
    });
    enrollments.enrollAfterPayment.mockRejectedValue(new Error("db down"));

    await service.handleWebhook("{}", "sig");

    expect(notifications.notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "عملية مالية تحتاج استكمالاً",
        message: expect.stringContaining("etra-payment-3"),
      }),
    );
  });
});

describe("PaymentsService.handleWebhook — حدث بلا دفعة مطابقة", () => {
  it("يُشعر الإدارة حين تنجح دفعة لا سجلّ لها بدل ابتلاعها", async () => {
    const { service, notifications } = buildService({
      verified: {
        eventType: "PAYMENT_SUCCEEDED",
        status: "paid",
        providerLinkId: "link_orphan",
        providerInvoiceId: "inv_orphan",
      },
      payment: null,
    });

    await service.handleWebhook("{}", "sig");

    expect(notifications.notifyAdmins).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining("دفعة"),
        message: expect.stringContaining("link_orphan"),
      }),
    );
  });

  /*
   * محاولة فاشلة بلا سجلّ لا تستدعي أحداً: لا مال وصل، والإشعار عليها ضجيج
   * يُغرق الإدارة فتتوقّف عن قراءة الإشعارات المهمّة.
   */
  it("لا يُشعر الإدارة على محاولة فاشلة بلا سجلّ", async () => {
    const { service, notifications } = buildService({
      verified: {
        eventType: "PAYMENT_LINK_PAY_ATTEMPT_FAILED",
        status: "failed",
        providerLinkId: "link_orphan",
      },
      payment: null,
    });

    await service.handleWebhook("{}", "sig");

    expect(notifications.notifyAdmins).not.toHaveBeenCalled();
  });
});

describe("payment reconciliation regressions", () => {
  const payment = {
    id: "etra-payment-1",
    userId: "user-1",
    type: "ONE_TIME",
    status: "PENDING",
    amount: 49,
    currency: "SAR",
    courseId: "course-1",
    metadata: {},
  };
  it("never reactivates access when a late paid event follows a refund", async () => {
    const { service, enrollments, paymentUpdate } = buildService({
      verified: { status: "paid" },
      payment: { ...payment, status: "REFUNDED" },
    });
    await service.handleWebhook("{}", "signature");
    expect(enrollments.enrollAfterPayment).not.toHaveBeenCalled();
    expect(paymentUpdate).not.toHaveBeenCalled();
  });
  it("retries failed access after durable payment confirmation", async () => {
    const { service, enrollments, prisma } = buildService({
      verified: { status: "paid" },
      payment,
    });
    enrollments.enrollAfterPayment.mockRejectedValueOnce(
      new Error("temporary roster failure"),
    );
    await service.handleWebhook("{}", "signature");
    expect(await prisma.payment.findUnique()).toMatchObject({
      status: "PAID",
      settlementPending: true,
    });
    await service.handleWebhook("{}", "signature");
    expect(enrollments.enrollAfterPayment).toHaveBeenCalledTimes(2);
    expect(await prisma.payment.findUnique()).toMatchObject({
      status: "PAID",
      settlementPending: false,
      accessGrantedAt: expect.any(Date),
    });
  });
  it("does not grant access again when only notification delivery failed", async () => {
    const { service, enrollments, notifications, prisma } = buildService({
      verified: { status: "paid" },
      payment,
    });
    notifications.create.mockRejectedValueOnce(
      new Error("notification unavailable"),
    );
    await service.handleWebhook("{}", "signature");
    await service.handleWebhook("{}", "signature");
    expect(enrollments.enrollAfterPayment).toHaveBeenCalledTimes(1);
    expect(await prisma.payment.findUnique()).toMatchObject({
      settlementPending: false,
    });
  });
  it("resumes access revocation when a refund webhook is redelivered", async () => {
    const { service, enrollments, prisma } = buildService({
      verified: { status: "refunded" },
      payment: { ...payment, status: "PAID" },
    });
    enrollments.revokeAfterRefund.mockRejectedValueOnce(
      new Error("temporary roster failure"),
    );
    await service.handleWebhook("{}", "signature");
    expect(await prisma.payment.findUnique()).toMatchObject({
      status: "REFUNDED",
      settlementPending: true,
    });
    await service.handleWebhook("{}", "signature");
    expect(enrollments.revokeAfterRefund).toHaveBeenCalledTimes(2);
    expect(await prisma.payment.findUnique()).toMatchObject({
      status: "REFUNDED",
      settlementPending: false,
    });
  });
});

describe('PaymentsService — نتيجة الدفع الخاصة', () => {
  it('يربط القراءة بصاحب العملية ويعيد وجهة المعسكر دون بيانات البوابة', async () => {
    const { service, prisma } = buildService({ verified: {}, existingRenewal: { id: 'payment-1', status: 'PAID', courseId: 'course-1' } });
    await expect(service.findMineById('owner-1', 'payment-1')).resolves.toEqual({ id: 'payment-1', status: 'PAID', courseId: 'course-1' });
    expect(prisma.payment.findFirst).toHaveBeenCalledWith({ where: { id: 'payment-1', userId: 'owner-1' }, select: { id: true, status: true, courseId: true } });
  });
  it('لا يعطي وجهة عملية غير متاحة للمستخدم', async () => {
    const { service } = buildService({ verified: {} });
    await expect(service.findMineById('another-user', 'payment-1')).rejects.toThrow('عملية الدفع غير موجودة');
  });
});
