import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaService } from "../src/database/prisma/prisma.service";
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

const describeE2E = hasTestDatabase ? describe : describe.skip;

if (!hasTestDatabase) {
  console.warn(
    "[e2e] TEST_DATABASE_URL غير مضبوط — تُخطّى اختبارات عقود لوحات التحكم.",
  );
}

describeE2E("عقود لوحات التحكم حسب الدور (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let codes: Map<string, string>;

  let adminToken = "";
  let studentToken = "";
  let mentorToken = "";
  let otherMentorToken = "";
  let ambassadorToken = "";
  let studentId = "";
  let mentorId = "";
  let assignmentId = "";
  let submissionId = "";

  const credentials = {
    student: {
      fullName: "طالب اللوحة",
      email: "student@dash.test",
      password: "StudentPass123",
    },
    mentor: {
      fullName: "مرشد اللوحة",
      email: "mentor@dash.test",
      password: "MentorPass123",
    },
    otherMentor: {
      fullName: "مرشد آخر",
      email: "other-mentor@dash.test",
      password: "MentorPass123",
    },
    ambassador: {
      fullName: "سفير اللوحة",
      email: "ambassador@dash.test",
      password: "AmbassadorPass123",
    },
  };

  const bearer = (token: string) => (req: request.Test) =>
    req.set("Authorization", `Bearer ${token}`);

  async function loginAfterRoleChange(
    email: string,
    password: string,
  ): Promise<string> {
    const login = await http()
      .post("/api/auth/login")
      .send({ email, password })
      .expect(200);
    const result = unwrap<{
      accessToken?: string;
      requiresOtp?: boolean;
      purpose?: string;
    }>(login.body);
    if (result.accessToken) return result.accessToken;

    expect(result.requiresOtp).toBe(true);
    const code = codes.get(email);
    if (!code) throw new Error(`لم يصل رمز دخول إلى ${email}`);
    const verified = await http()
      .post("/api/auth/verify-otp")
      .send({ email, code, purpose: "LOGIN" })
      .expect(200);
    return unwrap<{ accessToken: string }>(verified.body).accessToken;
  }

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    codes = await captureOtpCodes(app);

    const admin = await http()
      .post("/api/auth/bootstrap-admin")
      .send({
        fullName: "مالك لوحات التحكم",
        email: "owner@dash.test",
        password: "OwnerPass123",
        token: BOOTSTRAP_TOKEN,
      })
      .expect(201);
    adminToken = unwrap<{ accessToken: string }>(admin.body).accessToken;

    studentToken = await registerAndVerify(http, codes, credentials.student);
    await registerAndVerify(http, codes, credentials.mentor);
    await registerAndVerify(http, codes, credentials.otherMentor);
    await registerAndVerify(http, codes, credentials.ambassador);

    const users = await prisma.user.findMany({
      where: {
        email: { in: Object.values(credentials).map((item) => item.email) },
      },
      select: { id: true, email: true },
    });
    const idFor = (email: string) => {
      const id = users.find((user) => user.email === email)?.id;
      if (!id) throw new Error(`المستخدم الاختباري غير موجود: ${email}`);
      return id;
    };
    studentId = idFor(credentials.student.email);
    mentorId = idFor(credentials.mentor.email);
    const otherMentorId = idFor(credentials.otherMentor.email);
    const ambassadorId = idFor(credentials.ambassador.email);

    const asAdmin = bearer(adminToken);
    await asAdmin(http().patch(`/api/users/${mentorId}/role`))
      .send({ role: "MENTOR" })
      .expect(200);
    await asAdmin(http().patch(`/api/users/${otherMentorId}/role`))
      .send({ role: "MENTOR" })
      .expect(200);
    await asAdmin(http().patch(`/api/users/${ambassadorId}/role`))
      .send({ role: "AMBASSADOR" })
      .expect(200);

    mentorToken = await loginAfterRoleChange(
      credentials.mentor.email,
      credentials.mentor.password,
    );
    otherMentorToken = await loginAfterRoleChange(
      credentials.otherMentor.email,
      credentials.otherMentor.password,
    );
    ambassadorToken = await loginAfterRoleChange(
      credentials.ambassador.email,
      credentials.ambassador.password,
    );

    await asAdmin(http().post(`/api/users/${studentId}/assign-mentor`))
      .send({ mentorId })
      .expect(201);

    const courseResponse = await asAdmin(http().post("/api/courses"))
      .send({
        title: "دورة عقود اللوحات",
        slug: "dashboard-contract-course",
        price: 0,
        isFree: true,
        status: "PUBLISHED",
        mentorId,
      })
      .expect(201);
    const courseId = unwrap<{ id: string }>(courseResponse.body).id;

    await prisma.enrollment.create({
      data: { studentId, courseId, mentorId, status: "ACTIVE" },
    });

    const assignment = await asAdmin(http().post("/api/assignments"))
      .send({ courseId, title: "مهمة تحقق اللوحة", maxScore: 100 })
      .expect(201);
    assignmentId = unwrap<{ id: string }>(assignment.body).id;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it("يفرض حدود الأدوار ولا يحوّل 403 إلى بيانات فارغة", async () => {
    await bearer(studentToken)(
      http().get("/api/users/mentor/dashboard"),
    ).expect(403);
    await bearer(mentorToken)(http().get("/api/ambassadors/dashboard")).expect(
      403,
    );
    await bearer(mentorToken)(http().get("/api/payments/admin/summary")).expect(
      403,
    );
  });

  it("يعرض للمرشد طالبه الحقيقي فقط ويمنع مرشداً آخر", async () => {
    const dashboard = await bearer(mentorToken)(
      http().get("/api/users/mentor/dashboard"),
    ).expect(200);
    expect(
      unwrap<{ totalStudents: number }>(dashboard.body).totalStudents,
    ).toBe(1);

    const detail = await bearer(mentorToken)(
      http().get(`/api/users/mentor/students/${studentId}`),
    ).expect(200);
    expect(unwrap<{ id: string; email: string }>(detail.body)).toMatchObject({
      id: studentId,
      email: credentials.student.email,
    });

    await bearer(otherMentorToken)(
      http().get(`/api/users/mentor/students/${studentId}`),
    ).expect(404);
  });

  it("يعيد أرباح المرشد وملخص السفير من قاعدة الاختبار بلا أرقام مخترعة", async () => {
    const earnings = await bearer(mentorToken)(
      http().get("/api/reports/mentor/earnings"),
    ).expect(200);
    expect(
      unwrap<{ totalAmount: number; rows: unknown[] }>(earnings.body),
    ).toMatchObject({
      totalAmount: 0,
      rows: [],
    });

    const ambassador = await bearer(ambassadorToken)(
      http().get("/api/ambassadors/dashboard"),
    ).expect(200);
    const data = unwrap<{
      code: string;
      currentPeriod: { qualifiedSales: number; tierAmount: number };
      balance: { earned: number; paid: number; available: number };
      tiers: Array<{ minSales: number; amount: number }>;
    }>(ambassador.body);
    expect(data.code).toMatch(/^ETRA/);
    expect(data.currentPeriod).toMatchObject({ qualifiedSales: 0, tierAmount: 0 });
    expect(data.balance).toMatchObject({ earned: 0, paid: 0, available: 0 });
    expect(data.tiers[0]).toEqual({ minSales: 5, amount: 75 });
  });

  it("ينفذ تسليم الطالب ومراجعة المرشد عبر نفس عقود اللوحتين", async () => {
    const submitted = await bearer(studentToken)(
      http().post(`/api/assignments/${assignmentId}/submit`),
    )
      .send({ content: "حل اختباري حقيقي داخل قاعدة معزولة" })
      .expect(201);
    submissionId = unwrap<{ id: string; status: string }>(submitted.body).id;

    // الطابور مُرقَّم: `{items,total,page,pageSize,totalPages}` لا مصفوفة.
    const pending = await bearer(mentorToken)(
      http().get("/api/assignments/submissions/pending"),
    ).expect(200);
    const queue = unwrap<{
      items: Array<{ id: string }>;
      total: number;
      page: number;
      pageSize: number;
      totalPages: number;
    }>(pending.body);
    expect(queue.items.map((row) => row.id)).toContain(submissionId);
    // الافتراضات حين لا يُمرَّر شيء — عقدٌ تعتمد عليه الواجهة.
    expect(queue.page).toBe(1);
    expect(queue.pageSize).toBe(20);
    expect(queue.total).toBeGreaterThanOrEqual(1);
    expect(queue.totalPages).toBeGreaterThanOrEqual(1);

    const reviewed = await bearer(mentorToken)(
      http().patch(`/api/assignments/submissions/${submissionId}/review`),
    )
      .send({ score: 92, feedback: "عمل متقن", status: "GRADED" })
      .expect(200);
    expect(
      unwrap<{ score: number; status: string }>(reviewed.body),
    ).toMatchObject({
      score: 92,
      status: "GRADED",
    });
  });

  it("ينفذ تغيير حالة المستخدم من لوحة الأدمن ثم يعيدها", async () => {
    const asAdmin = bearer(adminToken);
    const suspended = await asAdmin(
      http().patch(`/api/users/${studentId}/status`),
    )
      .send({ status: "SUSPENDED" })
      .expect(200);
    expect(unwrap<{ status: string }>(suspended.body).status).toBe("SUSPENDED");

    const active = await asAdmin(http().patch(`/api/users/${studentId}/status`))
      .send({ status: "ACTIVE" })
      .expect(200);
    expect(unwrap<{ status: string }>(active.body).status).toBe("ACTIVE");
  });
});
