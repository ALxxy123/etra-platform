import { describe, expect, it } from "vitest";
import {
  attemptCounts,
  completionRate,
  CSV_HEADER,
  csvRow,
  normalizePaymentsPage,
  paymentsQuery,
  EMPTY_FILTERS,
  statusView,
  whatsappLink,
  type AdminPaymentRow,
} from "./transactionsModel";

const NOW = Date.parse("2026-09-29T12:00:00Z");

function row(overrides: Partial<AdminPaymentRow> = {}): AdminPaymentRow {
  return {
    id: "e97f2503-0000-4000-8000-000000000001",
    amount: "85.00",
    currency: "SAR",
    status: "PENDING",
    provider: "STREAMPAY",
    type: "ONE_TIME",
    createdAt: "2026-09-29T01:45:00Z",
    paidAt: null,
    refundedAt: null,
    originalAmount: "100.00",
    discountAmount: "15.00",
    studentDiscountAmount: null,
    moyasarPaymentId: "link_1",
    offlineReference: null,
    accessGrantedAt: null,
    settlementPending: false,
    user: { id: "u1", fullName: "abdullah s", email: "a@x.sa", phone: "0500000000" },
    course: { id: "c1", title: "معسكر إترا", slug: "camp" },
    subscription: null,
    coupon: { code: "ET96" },
    invoice: null,
    ...overrides,
  };
}

describe("statusView — «معلّق» ليست حالة واحدة", () => {
  it("المحاولة الحديثة «قيد الدفع» والقديمة «لم تكتمل»", () => {
    expect(statusView(row({ createdAt: "2026-09-29T11:50:00Z" }), NOW).label).toBe("قيد الدفع");
    expect(statusView(row(), NOW)).toEqual({ label: "لم تكتمل", tone: "warning" });
  });

  it("المستردّة لها تسمية عربية لا رمز الخادم", () => {
    expect(statusView(row({ status: "REFUNDED" }), NOW).label).toBe("مستردّة");
  });
});

describe("paymentsQuery", () => {
  it("بلا فلاتر يطلب الصفحة وحدها", () => {
    expect(paymentsQuery(2, EMPTY_FILTERS)).toBe("/payments/admin/page?page=2&pageSize=50");
  });

  it("حدود اليوم بتوقيت الرياض، والبحث مُرمَّز", () => {
    const url = paymentsQuery(1, {
      status: "PENDING",
      provider: "STREAMPAY",
      q: " شذا ",
      from: "2026-09-28",
      to: "2026-09-29",
    });
    const params = new URL(url, "https://etra.sa").searchParams;
    expect(params.get("status")).toBe("PENDING");
    expect(params.get("provider")).toBe("STREAMPAY");
    expect(params.get("q")).toBe("شذا");
    expect(params.get("from")).toBe("2026-09-28T00:00:00.000+03:00");
    expect(params.get("to")).toBe("2026-09-29T23:59:59.999+03:00");
  });
});

describe("attemptCounts — محاولات العميل لنفس المنتج", () => {
  it("يعدّ محاولتي العميل نفسه للمعسكر نفسه، ولا يخلط بعميل آخر", () => {
    const a = row({ id: "a" });
    const b = row({ id: "b" });
    const other = row({ id: "c", user: { id: "u2", fullName: "شذا", email: null, phone: null } });
    const counts = attemptCounts([a, b, other]);
    expect(counts.get("a")).toBe(2);
    expect(counts.get("b")).toBe(2);
    expect(counts.get("c")).toBe(1);
  });
});

describe("completionRate", () => {
  it("المستردّة تُحسب دفعاً تمّ، ولا نسبة بلا عمليات", () => {
    expect(completionRate({ PAID: 3, REFUNDED: 1, PENDING: 4, FAILED: 0 })).toBe(50);
    expect(completionRate({ PAID: 0, REFUNDED: 0, PENDING: 0, FAILED: 0 })).toBeNull();
  });
});

describe("normalizePaymentsPage", () => {
  it("خادم قديم بلا stats لا يُسقط الشاشة", () => {
    const page = normalizePaymentsPage({ items: [row()], total: 1, page: 1, pageSize: 50, totalPages: 1 });
    expect(page.stats.counts.PAID).toBe(0);
    expect(page.items).toHaveLength(1);
  });
});

describe("csvRow", () => {
  it("عمود لكل ترويسة، والمبالغ أرقام", () => {
    const cells = csvRow(row());
    expect(cells).toHaveLength(CSV_HEADER.length);
    expect(cells).toContain(85);
    expect(cells).toContain("ET96");
  });
});

describe("whatsappLink", () => {
  it("يقبل الصيغ السعودية الشائعة ويرفض غيرها", () => {
    expect(whatsappLink("0551234567")).toBe("https://wa.me/966551234567");
    expect(whatsappLink("+966 55 123 4567")).toBe("https://wa.me/966551234567");
    expect(whatsappLink("12345")).toBeNull();
    expect(whatsappLink(null)).toBeNull();
  });
});
