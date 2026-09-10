import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PDFDocument } from "pdf-lib";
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
const suite = hasTestDatabase ? describe : describe.skip;
suite("mentor profiles and private CVs", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin = "";
  let student = "";
  let id = "";
  let pdf: Buffer;
  const profile = {
    fullName: "مرشح اختبار الإرشاد",
    email: "candidate@mentor.test",
    phone: "0501234567",
    domain: "تطوير الويب",
    yearsOfExperience: "5",
    bio: "مهندس برمجيات لديه خبرة عملية في بناء التطبيقات وتدريب الطلاب على تطوير الويب.",
    city: "تبوك",
    qualification: "بكالوريوس حاسب",
    weeklyHours: "4",
    topics: "تطوير الويب",
    teachingExperience: "تقديم ورش عملية للطلاب",
  };
  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    const response = await request(app.getHttpServer())
      .post("/api/auth/bootstrap-admin")
      .send({
        fullName: "مدير الإرشاد",
        email: "owner@mentor.test",
        password: "OwnerPass123",
        token: BOOTSTRAP_TOKEN,
      })
      .expect(201);
    admin = unwrap<{ accessToken: string }>(response.body).accessToken;
    const codes = await captureOtpCodes(app);
    student = await registerAndVerify(
      () => request(app.getHttpServer()),
      codes,
      {
        fullName: "طالب اختبار",
        email: "student@mentor.test",
        password: "StudentPass123",
      },
    );
    const doc = await PDFDocument.create();
    doc.addPage();
    pdf = Buffer.from(await doc.save());
  });
  afterAll(async () => {
    if (app) await app.close();
  });
  it("saves the public form and CV together", async () => {
    const req = request(app.getHttpServer()).post(
      "/api/mentor-applications/submit",
    );
    for (const [key, value] of Object.entries(profile)) req.field(key, value);
    const response = await req
      .attach("cv", pdf, { filename: "cv.pdf", contentType: "application/pdf" })
      .expect(201);
    const result = unwrap<{ id: string }>(response.body);
    id = result.id;
    expect(Object.keys(result)).toEqual(["id"]);
    const stored = await prisma.mentorApplication.findUniqueOrThrow({
      where: { id },
      include: { cv: true },
    });
    expect(stored).toMatchObject({
      bio: profile.bio,
      city: "تبوك",
      weeklyHours: 4,
      cvFileName: "CV.pdf",
    });
    expect(Buffer.from(stored.cv!.data)).toEqual(pdf);
  });
  it("restricts profiles, download and triage to admins", async () => {
    for (const path of ["admin/search", `admin/${id}/cv`, `admin/${id}`]) {
      await request(app.getHttpServer())
        .get(`/api/mentor-applications/${path}`)
        .expect(401);
      await request(app.getHttpServer())
        .get(`/api/mentor-applications/${path}`)
        .set("Authorization", `Bearer ${student}`)
        .expect(403);
    }
    await request(app.getHttpServer())
      .patch(`/api/mentor-applications/admin/${id}/triage`)
      .set("Authorization", `Bearer ${student}`)
      .send({ shortlisted: true, rating: 5, internalNote: "" })
      .expect(403);
    const res = await request(app.getHttpServer())
      .get(`/api/mentor-applications/admin/${id}/cv`)
      .set("Authorization", `Bearer ${admin}`)
      .expect(200);
    expect(res.headers["content-type"]).toContain("application/pdf");
    expect(res.headers["cache-control"]).toContain("no-store");
    expect(res.body).toEqual(pdf);
  });
  it("filters complete profiles and persists notes without returning file bytes", async () => {
    await request(app.getHttpServer())
      .patch(`/api/mentor-applications/admin/${id}/triage`)
      .set("Authorization", `Bearer ${admin}`)
      .send({ shortlisted: true, rating: 4, internalNote: "مناسب للمقابلة" })
      .expect(200);
    const res = await request(app.getHttpServer())
      .get("/api/mentor-applications/admin/search")
      .set("Authorization", `Bearer ${admin}`)
      .query({
        q: "CANDIDATE@MENTOR.TEST",
        shortlisted: "true",
        domain: "تطوير الويب",
        minExperience: 3,
        pageSize: 1,
      })
      .expect(200);
    const result = unwrap<{ total: number; items: Record<string, unknown>[] }>(
      res.body,
    );
    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({
      id,
      rating: 4,
      internalNote: "مناسب للمقابلة",
      bio: profile.bio,
    });
    expect(result.items[0]).not.toHaveProperty("cv");
    await request(app.getHttpServer())
      .get("/api/mentor-applications/admin/search?pageSize=1000")
      .set("Authorization", `Bearer ${admin}`)
      .expect(400);
  });
  it("handles competing decisions atomically for old applications", async () => {
    const old = await prisma.mentorApplication.create({
      data: {
        fullName: "مرشح قديم",
        email: "old@mentor.test",
        domain: "الشبكات",
        yearsOfExperience: 3,
        bio: profile.bio,
      },
    });
    const responses = await Promise.all(
      ["APPROVED", "REJECTED"].map((status) =>
        request(app.getHttpServer())
          .patch(`/api/mentor-applications/admin/${old.id}`)
          .set("Authorization", `Bearer ${admin}`)
          .send({ status }),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
    const current = await prisma.mentorApplication.findUniqueOrThrow({
      where: { id: old.id },
    });
    const user = await prisma.user.findUnique({ where: { email: old.email } });
    expect(!!user).toBe(current.status === "APPROVED");
  });
});
