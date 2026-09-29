import { describe, expect, it } from "vitest";
import {
  buildAdminPaymentWhere,
  CHECKOUT_IN_PROGRESS_MS,
  diagnosePayment,
} from "./admin-payment-insights";
import { adminPaymentsQuerySchema } from "./dto/payment.dto";

const NOW = new Date("2026-09-29T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

function payment(overrides: Partial<Parameters<typeof diagnosePayment>[0]> = {}) {
  return {
    id: "p1",
    status: "PENDING" as const,
    provider: "STREAMPAY" as const,
    createdAt: hoursAgo(5),
    courseId: "c1",
    accessGrantedAt: null,
    settlementPending: false,
    metadata: null,
    ...overrides,
  };
}

describe("buildAdminPaymentWhere — الفلترة على السجلّ كلّه", () => {
  it("بلا فلاتر لا يقيّد شيئاً", () => {
    expect(buildAdminPaymentWhere({})).toEqual({});
  });

  it("يجمع الحالة والبوابة والفترة", () => {
    const where = buildAdminPaymentWhere({
      status: "PENDING",
      provider: "STREAMPAY",
      from: "2026-09-01T00:00:00+03:00",
      to: "2026-09-30T23:59:59+03:00",
    });
    expect(where.status).toBe("PENDING");
    expect(where.provider).toBe("STREAMPAY");
    expect(where.createdAt).toEqual({
      gte: new Date("2026-09-01T00:00:00+03:00"),
      lte: new Date("2026-09-30T23:59:59+03:00"),
    });
  });

  it("البحث النصّي يطابق العميل والمنتج والمراجع، ولا يقارن معرّفاً بنصّ غير uuid", () => {
    const where = buildAdminPaymentWhere({ q: "  شذا " });
    const or = where.OR ?? [];
    expect(or).toContainEqual({
      user: { fullName: { contains: "شذا", mode: "insensitive" } },
    });
    expect(or).toContainEqual({ invoice: { number: "شذا" } });
    // عمود `id` من نوع uuid — مقارنته بنصّ عربي ترمي خطأ في Postgres.
    expect(or.some((clause) => "id" in clause)).toBe(false);
  });

  it("معرّف الدفعة الكامل يُطابَق مباشرة", () => {
    const id = "e97f2503-1111-4222-8333-444455556666";
    const where = buildAdminPaymentWhere({ q: id });
    expect(where.OR?.[0]).toEqual({ id });
  });
});

describe("adminPaymentsQuerySchema", () => {
  it("يطبّق الافتراضيات ويحوّل الأرقام", () => {
    expect(adminPaymentsQuerySchema.parse({ page: "2" })).toMatchObject({
      page: 2,
      pageSize: 50,
    });
  });

  it("يرفض صفحة سالبة وحجماً فوق المئة وفترة مقلوبة", () => {
    expect(adminPaymentsQuerySchema.safeParse({ page: "-1" }).success).toBe(false);
    expect(adminPaymentsQuerySchema.safeParse({ pageSize: "500" }).success).toBe(false);
    expect(
      adminPaymentsQuerySchema.safeParse({
        from: "2026-09-30T00:00:00Z",
        to: "2026-09-01T00:00:00Z",
      }).success,
    ).toBe(false);
  });

  it("يرفض حالة غير معروفة", () => {
    expect(adminPaymentsQuerySchema.safeParse({ status: "LOST" }).success).toBe(false);
  });
});

describe("diagnosePayment — «معلّق» ليست حالة واحدة", () => {
  it("محاولة حديثة: العميل قد يكون في صفحة الدفع", () => {
    const recent = payment({
      createdAt: new Date(NOW.getTime() - CHECKOUT_IN_PROGRESS_MS / 2),
    });
    expect(diagnosePayment(recent, [], NOW).code).toBe("IN_PROGRESS");
  });

  it("محاولة قديمة بلا إشعار من البوابة: لم يُكمل العميل", () => {
    const result = diagnosePayment(payment(), [], NOW);
    expect(result.code).toBe("ABANDONED");
    expect(result.detail).toContain("لم يُحصَّل مال");
  });

  it("يعدّ المحاولات اللاحقة غير الناجحة للمنتج نفسه", () => {
    const first = payment({ id: "a", createdAt: hoursAgo(5) });
    const result = diagnosePayment(
      first,
      [
        { id: "a", status: "PENDING", createdAt: hoursAgo(5) },
        { id: "b", status: "PENDING", createdAt: hoursAgo(4.9) },
      ],
      NOW,
    );
    expect(result.code).toBe("ABANDONED");
    expect(result.detail).toContain("مرة أخرى");
  });

  it("محاولة سبقت شراءً مدفوعاً لا تحتاج متابعة", () => {
    const first = payment({ id: "a", createdAt: hoursAgo(5) });
    const result = diagnosePayment(
      first,
      [{ id: "b", status: "PAID", createdAt: hoursAgo(4) }],
      NOW,
    );
    expect(result.code).toBe("SUPERSEDED");
  });

  it("دفعة مدفوعة قبل هذه المحاولة لا تجعلها «مُتجاوَزة»", () => {
    const later = payment({ id: "b", createdAt: hoursAgo(2) });
    const result = diagnosePayment(
      later,
      [{ id: "a", status: "PAID", createdAt: hoursAgo(10) }],
      NOW,
    );
    expect(result.code).toBe("ABANDONED");
  });

  it("تابي المعلّقة تُشرح بلغة التقسيط", () => {
    expect(diagnosePayment(payment({ provider: "TABBY" }), [], NOW).code).toBe(
      "AWAITING_TABBY",
    );
  });

  it("يذكر التذكير المرسَل", () => {
    const result = diagnosePayment(
      payment({ metadata: { abandonedReminderAt: hoursAgo(1).toISOString() } }),
      [],
      NOW,
    );
    expect(result.detail).toContain("تذكير");
  });

  it("المدفوعة: تسوية معلّقة، ووصول مفقود، واكتمال", () => {
    expect(
      diagnosePayment(payment({ status: "PAID", settlementPending: true }), [], NOW).code,
    ).toBe("SETTLEMENT_PENDING");
    expect(diagnosePayment(payment({ status: "PAID" }), [], NOW).code).toBe(
      "PAID_NO_ACCESS",
    );
    expect(
      diagnosePayment(payment({ status: "PAID", accessGrantedAt: hoursAgo(1) }), [], NOW)
        .code,
    ).toBe("PAID_DELIVERED");
  });

  it("الفاشلة والمستردّة", () => {
    expect(diagnosePayment(payment({ status: "FAILED" }), [], NOW).tone).toBe("error");
    expect(diagnosePayment(payment({ status: "REFUNDED" }), [], NOW).code).toBe(
      "REFUNDED",
    );
  });
});
