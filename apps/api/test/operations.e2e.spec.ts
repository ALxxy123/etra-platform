import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BOOTSTRAP_TOKEN,
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  registerAndVerify,
  resetTestSchema,
  unwrap,
} from "./e2e-setup";
import type { PrismaService } from "../src/database/prisma/prisma.service";
import { AuthService } from "../src/modules/auth/auth.service";

/**
 * عمليات المنصة على قاعدة حقيقية: تذاكر الدعم (بما فيها عزل الوصول)،
 * الإعلانات وبثّها، فلترة الكلمات في تعليقات المدونة، وحالات صرف عمولات
 * السفراء.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

describeE2E("عمليات المنصة (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;

  let adminToken = "";
  let studentToken = "";
  let otherToken = "";
  let ambassadorUserId = "";

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);

    adminToken = await register("/api/auth/bootstrap-admin", {
      fullName: "مالك المنصة",
      email: "owner@ops.test",
      password: "OwnerPass123",
      token: BOOTSTRAP_TOKEN,
    });
    studentToken = await registerAndVerify(http, codes, {
      fullName: "طالب الدعم",
      email: "student@ops.test",
      password: "StudentPass123",
    });
    otherToken = await registerAndVerify(http, codes, {
      fullName: "طالب آخر",
      email: "other@ops.test",
      password: "OtherPass123",
    });

    const ambassador = await registerAndVerify(http, codes, {
      fullName: "سفير إترا",
      email: "amb@ops.test",
      password: "AmbPass123",
    });
    expect(ambassador.length).toBeGreaterThan(0);
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "amb@ops.test" },
    });
    ambassadorUserId = user.id;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  async function register(path: string, body: unknown): Promise<string> {
    const res = await http().post(path).send(body).expect(201);
    return unwrap<{ accessToken: string }>(res.body).accessToken;
  }

  // ─────────────────────────────── تذاكر الدعم ───────────────────────────────

  let ticketId = "";

  it("يفتح الطالب تذكرة فتصل الأدمن ويُشعَر بها", async () => {
    const res = await http()
      .post("/api/support/tickets")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({
        subject: "لا يفتح درس البرمجة",
        category: "TECHNICAL",
        priority: "HIGH",
        body: "الفيديو لا يعمل على المتصفح.",
      })
      .expect(201);

    ticketId = unwrap<{ id: string }>(res.body).id;
    expect(await prisma.supportMessage.count({ where: { ticketId } })).toBe(1);

    const list = await http()
      .get("/api/support/admin/tickets")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(unwrap<{ total: number }>(list.body).total).toBe(1);

    // إشعار داخل المنصة لكل أدمن نشط
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: "owner@ops.test" },
    });
    expect(
      await prisma.notification.count({ where: { userId: admin.id } }),
    ).toBeGreaterThan(0);
  });

  it("يمنع مستخدماً آخر من قراءة تذكرة ليست له", async () => {
    await http()
      .get(`/api/support/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${otherToken}`)
      .expect(403);
  });

  it("ردّ الفريق يُشعر صاحب التذكرة ويضعها بانتظار العميل", async () => {
    await http()
      .post(`/api/support/tickets/${ticketId}/messages`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ body: "جرّب متصفحاً آخر وأخبرنا بالنتيجة." })
      .expect(201);

    const ticket = await prisma.supportTicket.findUniqueOrThrow({
      where: { id: ticketId },
    });
    expect(ticket.status).toBe("PENDING");

    const detail = await http()
      .get(`/api/support/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${studentToken}`)
      .expect(200);
    const messages = unwrap<{ messages: Array<{ isStaff: boolean }> }>(
      detail.body,
    ).messages;
    expect(messages).toHaveLength(2);
    expect(messages[1]?.isStaff).toBe(true);
  });

  it("التذكرة المغلقة لا تقبل ردوداً جديدة", async () => {
    await http()
      .patch(`/api/support/admin/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "CLOSED" })
      .expect(200);

    await http()
      .post(`/api/support/tickets/${ticketId}/messages`)
      .set("Authorization", `Bearer ${studentToken}`)
      .send({ body: "ما زالت المشكلة قائمة" })
      .expect(403);
  });

  // ──────────────────────────────── الإعلانات ────────────────────────────────

  it("ملف صاحب التذكرة مخصص للأدمن، ولا تُعاد أسرار الحساب حتى له", async () => {
    const path = `/api/support/admin/tickets/${ticketId}/requester`;
    await http().get(path).expect(401);
    for (const token of [studentToken, otherToken]) {
      await http()
        .get(path)
        .set("Authorization", `Bearer ${token}`)
        .expect(403);
      await http()
        .get(`${path}/payments`)
        .set("Authorization", `Bearer ${token}`)
        .expect(403);
    }
    const response = await http()
      .get(path)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    const profile = unwrap<Record<string, unknown>>(response.body);
    expect(profile.email).toBe("student@ops.test");
    expect(profile).toHaveProperty("_count");
    for (const key of [
      "passwordHash",
      "googleId",
      "sessionVersion",
      "refreshTokens",
      "emailOtps",
    ])
      expect(profile).not.toHaveProperty(key);
  });

  it("سجلات المدفوعات تتبع صاحب التذكرة وحده وتدعم الصفحات", async () => {
    const owner = await prisma.user.findUniqueOrThrow({
      where: { email: "student@ops.test" },
    });
    const other = await prisma.user.findUniqueOrThrow({
      where: { email: "other@ops.test" },
    });
    await prisma.payment.createMany({
      data: [
        { userId: owner.id, amount: 100, type: "ONE_TIME", status: "PAID" },
        { userId: owner.id, amount: 200, type: "ONE_TIME", status: "REFUNDED" },
        { userId: other.id, amount: 9999, type: "ONE_TIME", status: "PAID" },
      ],
    });
    const first = unwrap<{
      items: { id: string; amount: string }[];
      total: number;
    }>(
      (
        await http()
          .get(
            `/api/support/admin/tickets/${ticketId}/requester/payments?pageSize=1`,
          )
          .set("Authorization", `Bearer ${adminToken}`)
          .expect(200)
      ).body,
    );
    const second = unwrap<{ items: { id: string; amount: string }[] }>(
      (
        await http()
          .get(
            `/api/support/admin/tickets/${ticketId}/requester/payments?page=2&pageSize=1`,
          )
          .set("Authorization", `Bearer ${adminToken}`)
          .expect(200)
      ).body,
    );
    expect(first.total).toBe(2);
    expect(first.items).toHaveLength(1);
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
    expect(
      [first.items[0]?.amount, second.items[0]?.amount]
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual([100, 200]);
    await http()
      .get(
        `/api/support/admin/tickets/${ticketId}/requester/payments?pageSize=500`,
      )
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(400);
    await http()
      .get(`/api/support/admin/tickets/${ticketId}/requester/unknown`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(400);
  });

  it("يرفض إسناد التذكرة إلى طالب ويسمح بإعادة فتحها ومسؤول نشط", async () => {
    const owner = await prisma.user.findUniqueOrThrow({
      where: { email: "student@ops.test" },
    });
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: "owner@ops.test" },
    });
    await http()
      .patch(`/api/support/admin/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ assignedToId: owner.id })
      .expect(400);
    await http()
      .patch(`/api/support/admin/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ assignedToId: admin.id, status: "OPEN" })
      .expect(200);
    const ticket = await prisma.supportTicket.findUniqueOrThrow({
      where: { id: ticketId },
    });
    expect(ticket.closedAt).toBeNull();
    expect(ticket.assignedToId).toBe(admin.id);
    const result = unwrap<{ total: number }>(
      (
        await http()
          .get(
            "/api/support/admin/tickets?search=student%40ops.test&priority=HIGH&category=TECHNICAL",
          )
          .set("Authorization", `Bearer ${adminToken}`)
          .expect(200)
      ).body,
    );
    expect(result.total).toBe(1);
  });

  it("نشر إعلان للطلاب يصل الطلاب وحدهم", async () => {
    const before = await prisma.notification.count();

    const res = await http()
      .post("/api/announcements/admin")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        title: "انطلاق مسار جديد",
        body: "تم نشر مسار تطوير الويب.",
        audience: "STUDENTS",
        publish: true,
      })
      .expect(201);

    const announcement = unwrap<{
      notifiedCount: number;
      emailedCount: number;
    }>(res.body);
    // ثلاثة طلاب مسجّلين (الطالب، الآخر، السفير قبل ترقيته)
    expect(announcement.notifiedCount).toBe(3);
    // لا مزوّد بريد في بيئة الاختبار ⇒ صفر رسائل، والنشر لا يفشل
    expect(announcement.emailedCount).toBe(0);
    expect(await prisma.notification.count()).toBe(before + 3);

    const active = await http()
      .get("/api/announcements/active")
      .set("Authorization", `Bearer ${studentToken}`)
      .expect(200);
    expect(unwrap<unknown[]>(active.body)).toHaveLength(1);
  });

  it("لا يُنشر الإعلان مرتين فلا تتكرّر الإشعارات", async () => {
    const announcement = await prisma.announcement.findFirstOrThrow();
    await http()
      .post(`/api/announcements/admin/${announcement.id}/publish`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({})
      .expect(400);
  });

  it("يمنع غير الأدمن من إدارة الإعلانات", async () => {
    await http()
      .get("/api/announcements/admin")
      .set("Authorization", `Bearer ${studentToken}`)
      .expect(403);
  });

  // ───────────────────────────── فلاتر الكلمات ─────────────────────────────

  it("الكلمة المحظورة ترفض التعليق قبل حفظه", async () => {
    await http()
      .put("/api/moderation/admin/banned-words")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ words: ["سبام", "Spam"] })
      .expect(200);

    const post = await http()
      .post("/api/blog/posts")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        title: "مقال الاختبار",
        slug: "ops-post",
        content: "محتوى المقال",
        status: "PUBLISHED",
      })
      .expect(201);
    const postId = unwrap<{ id: string }>(post.body).id;

    // المطابقة تتجاهل التشكيل واختلاف الهمزة
    const rejected = await http()
      .post("/api/blog/comments")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({ postId, content: "هذا سبَام مزعج" })
      .expect(400);
    expect(JSON.stringify(rejected.body)).toContain("كلمة غير مسموح");

    await http()
      .post("/api/blog/comments")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({ postId, content: "مقال مفيد، شكراً" })
      .expect(201);

    expect(await prisma.blogComment.count()).toBe(1);
  });

  // ──────────────────────────── مدفوعات السفراء ────────────────────────────

  it("يمرّ طلب الصرف بحالاته ويُشعر السفير، ولا يُعدَّل بعد الدفع", async () => {
    await http()
      .patch(`/api/users/${ambassadorUserId}/role`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "AMBASSADOR" })
      .expect(200);

    const profile = await prisma.ambassadorProfile.findUniqueOrThrow({
      where: { userId: ambassadorUserId },
    });
    // Administrative requests draw from an actual recorded entitlement and
    // retain a validated destination, just like a member's own request.
    await prisma.ambassadorProfile.update({
      where: { id: profile.id },
      data: {
        payoutAccountName: "سفير إترا",
        payoutBankName: "الراجحي",
        payoutIban: "SA0380000000608010167519",
      },
    });
    await prisma.ambassadorEarning.create({
      data: {
        ambassadorId: profile.id,
        period: "2026-01",
        qualifiedSales: 20,
        amount: 300,
      },
    });

    const created = await http()
      .post("/api/ambassadors/admin/payouts")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ ambassadorId: profile.id, amount: 250 })
      .expect(201);
    const payoutId = unwrap<{ id: string }>(created.body).id;

    await http()
      .patch(`/api/ambassadors/admin/payouts/${payoutId}/approve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    const paid = await http()
      .patch(`/api/ambassadors/admin/payouts/${payoutId}/paid`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reference: "TRX-250" })
      .expect(200);
    expect(unwrap<{ status: string; paidAt: string }>(paid.body).status).toBe(
      "PAID",
    );

    expect(
      await prisma.notification.count({
        where: { userId: ambassadorUserId, type: "COMMISSION" },
      }),
    ).toBe(2);

    // المدفوع نهائي — لا يُعاد فتحه
    await http()
      .patch(`/api/ambassadors/admin/payouts/${payoutId}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ note: "محاولة بعد الدفع" })
      .expect(400);
  });

  it("يمنع غير الأدمن من إدارة المدفوعات", async () => {
    await http()
      .get("/api/ambassadors/admin/payouts")
      .set("Authorization", `Bearer ${studentToken}`)
      .expect(403);
  });

  // ───────────────────────── تسجيل الدخول عبر قوقل ─────────────────────────

  it("يعطّل مسار قوقل بلا مفاتيح ويعيد المستخدم برسالة لا بخطأ خام", async () => {
    // بيئة الاختبار بلا GOOGLE_CLIENT_ID
    const res = await http().get("/api/auth/google").expect(302);
    expect(res.headers.location).toContain("/login?google=disabled");
  });

  it("عودة قوقل بلا state صالح لا تُنشئ جلسة", async () => {
    for (const query of [
      "?error=access_denied",
      "?code=abc&state=forged",
      "?code=abc",
    ]) {
      const res = await http()
        .get(`/api/auth/google/callback${query}`)
        .expect(302);
      expect(res.headers.location).toContain("/login?google=error");
      // لا كوكي تجديد يُسلَّم في أي من الحالات
      expect(res.headers["set-cookie"]?.join(" ") ?? "").not.toContain(
        "etra_refresh",
      );
    }
  });

  it("يربط حساب قوقل ببريد موثّق قائم بدل إنشاء حساب مكرر", async () => {
    const auth = app.get(AuthService);
    const before = await prisma.user.count();

    const outcome = await auth.loginWithGoogle({
      googleId: "google-sub-1",
      email: "student@ops.test", // نفس بريد الطالب المسجَّل بكلمة مرور
      emailVerified: true,
      fullName: "طالب الدعم",
    });

    expect(await prisma.user.count()).toBe(before);
    const linked = await prisma.user.findUniqueOrThrow({
      where: { email: "student@ops.test" },
    });
    expect(linked.googleId).toBe("google-sub-1");
    // كلمة المرور القديمة تبقى صالحة — الربط لا يُلغي طريقة دخول
    expect(linked.passwordHash).not.toBeNull();

    // `auth.requireLoginOtp` مفعّل افتراضياً ويسري على مسار قوقل كما يسري على
    // كلمة المرور: لا تُسلَّم جلسة قبل الرمز. الرمز موجَّه لبريد الحساب القائم
    // نفسه، وهو الدليل على الربط لا على إنشاء حساب جديد.
    expect(outcome).toMatchObject({
      requiresOtp: true,
      purpose: "LOGIN",
      email: "student@ops.test",
    });
    expect(outcome).not.toHaveProperty("accessToken");
  });

  it("يرفض بريد قوقل غير الموثّق ولا يمسّ الحساب القائم", async () => {
    const auth = app.get(AuthService);
    const before = await prisma.user.count();

    // بريد شخص آخر بحساب قوقل غير موثّق = محاولة استيلاء
    await expect(
      auth.loginWithGoogle({
        googleId: "google-sub-2",
        email: "other@ops.test",
        emailVerified: false,
        fullName: "منتحل محتمل",
      }),
    ).rejects.toThrow();

    expect(await prisma.user.count()).toBe(before);
    const original = await prisma.user.findFirstOrThrow({
      where: { email: "other@ops.test" },
    });
    expect(original.googleId).toBeNull();
  });

  it("حساب قوقل بلا كلمة مرور يُوجَّه لزر قوقل لا يُرفض بغموض", async () => {
    const auth = app.get(AuthService);
    await auth.loginWithGoogle({
      googleId: "google-sub-3",
      email: "googleonly@ops.test",
      emailVerified: true,
      fullName: "مستخدم قوقل",
    });

    const res = await http()
      .post("/api/auth/login")
      .send({ email: "googleonly@ops.test", password: "AnyPass123" })
      .expect(401);
    expect(JSON.stringify(res.body)).toContain("عبر قوقل");
  });
});
