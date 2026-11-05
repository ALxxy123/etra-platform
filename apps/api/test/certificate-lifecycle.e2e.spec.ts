import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { PDFDocument } from "pdf-lib";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaService } from "../src/database/prisma/prisma.service";
import {
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  unwrap,
} from "./e2e-setup";

const suite = hasTestDatabase ? describe : describe.skip;
suite("certificate lifecycle through HTTP and PostgreSQL", () => {
  let app: INestApplication;
  let db: PrismaService;
  let studentId: string;
  let mentorId: string;
  let studentToken: string;
  let mentorToken: string;
  let adminToken: string;
  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma: db } = await createTestApp());
    await captureOtpCodes(app);
    const jwt = app.get(JwtService);
    for (const role of ["ADMIN", "MENTOR", "STUDENT"] as const) {
      const user = await db.user.create({
        data: {
          email: `${role.toLowerCase()}@certificate.test`,
          fullName: `Original ${role}`,
          role,
          status: "ACTIVE",
          emailVerifiedAt: new Date(),
        },
      });
      const token = jwt.sign(
        { sub: user.id, sessionVersion: 0 },
        { secret: process.env.JWT_ACCESS_SECRET },
      );
      if (role === "ADMIN") adminToken = token;
      if (role === "MENTOR") {
        mentorId = user.id;
        mentorToken = token;
      }
      if (role === "STUDENT") {
        studentId = user.id;
        studentToken = token;
      }
    }
  });
  afterAll(async () => {
    await app?.close();
  });
  const http = () => request(app.getHttpServer());
  const authorized = (req: request.Test, token = adminToken) =>
    req.set("Authorization", `Bearer ${token}`);
  async function fixture(future = false, paid = false) {
    const endAt = new Date(Date.now() + (future ? 86_400_000 : -60_000));
    const course = await db.course.create({
      data: {
        title: "Original certificate course",
        slug: `cert-${randomUUID()}`,
        status: "PUBLISHED",
        isFree: !paid,
        price: paid ? 100 : 0,
        mentorId,
        kind: "BOOTCAMP",
        deliveryMode: "LIVE",
        endsAt: endAt,
        startsAt: new Date(Date.now() - 86_400_000),
      },
    });
    const enrollment = await db.enrollment.create({
      data: { studentId, courseId: course.id, mentorId },
    });
    const session = await db.liveSession.create({
      data: {
        mentorId,
        courseId: course.id,
        title: "Final live day",
        kind: "GROUP",
        startAt: new Date(Date.now() - 3_600_000),
        endAt,
        participants: { create: { studentId } },
      },
    });
    return { course, enrollment, session };
  }
  const certificateFor = (enrollmentId: string) =>
    db.certificate.findUnique({ where: { enrollmentId } });
  const complete = (sessionId: string) =>
    authorized(http().post(`/api/sessions/${sessionId}/complete`), mentorToken)
      .send({ attendance: { [studentId]: true } })
      .expect(201);

  type Eligibility = {
    enrollmentId: string;
    status: string;
    confirmedName: string | null;
    reasons: { code: string; message: string }[];
  };
  async function eligibility(id: string, token = studentToken) {
    const rows = unwrap<Eligibility[]>(
      (
        await authorized(
          http().get("/api/certificates/eligibility"),
          token,
        ).expect(200)
      ).body,
    );
    return rows.find((row) => row.enrollmentId === id);
  }
  const claim = (
    enrollmentId: string,
    studentName = "Confirmed Student",
    token = studentToken,
  ) =>
    authorized(http().post("/api/certificates/claim"), token).send({
      enrollmentId,
      studentName,
      confirmed: true,
    });
  /** استبيان ختام المعسكر — شرط استلام شهادة المعسكر كما يفعل الطالب الحقيقي. */
  const feedback = (enrollmentId: string, token = studentToken) =>
    authorized(http().post("/api/certificates/feedback"), token).send({
      enrollmentId,
      overallRating: 5,
      hadIssues: false,
      skillsImpact: "FULLY",
    });
  const project = (courseId: string) =>
    db.assignment.create({
      data: {
        courseId,
        title: "Final project",
        kind: "PROJECT",
        isRequired: true,
      },
    });
  async function submit(assignmentId: string) {
    await authorized(
      http().post(`/api/assignments/${assignmentId}/submit`),
      studentToken,
    )
      .send({ content: "My final project submission" })
      .expect(201);
    return (
      await db.assignmentSubmission.findUniqueOrThrow({
        where: { assignmentId_studentId: { assignmentId, studentId } },
      })
    ).id;
  }
  const review = (
    id: string,
    certificatePassed: boolean,
    token = mentorToken,
  ) =>
    authorized(
      http().patch(`/api/assignments/submissions/${id}/review`),
      token,
    ).send({ score: 100, status: "GRADED", certificatePassed });
  async function readyLive() {
    const f = await fixture();
    const assignment = await project(f.course.id);
    await complete(f.session.id);
    const submissionId = await submit(assignment.id);
    await review(submissionId, true).expect(200);
    return { ...f, assignment, submissionId };
  }

  it("requires explicit project acceptance, resets on resubmission and never prints automatically", async () => {
    const f = await fixture();
    await complete(f.session.id);
    expect((await eligibility(f.enrollment.id))?.status).toBe("BLOCKED");
    const assignment = await project(f.course.id);
    const id = await submit(assignment.id);
    await authorized(
      http().patch(`/api/assignments/submissions/${id}/review`),
      mentorToken,
    )
      .send({ score: 100 })
      .expect(400);
    await review(id, false).expect(200);
    expect((await eligibility(f.enrollment.id))?.status).toBe("BLOCKED");
    await review(id, true).expect(200);
    expect(await eligibility(f.enrollment.id)).toMatchObject({
      status: "READY",
      confirmedName: null,
      reasons: [],
    });
    expect(await certificateFor(f.enrollment.id)).toBeNull();
    await authorized(
      http().patch(`/api/assignments/submissions/${id}/review`),
      mentorToken,
    )
      .send({ score: 0, status: "RETURNED", certificatePassed: false })
      .expect(200);
    await submit(assignment.id);
    expect((await eligibility(f.enrollment.id))?.status).toBe("BLOCKED");
    expect(
      (await db.assignmentSubmission.findUniqueOrThrow({ where: { id } }))
        .certificatePassed,
    ).toBeNull();
    await claim(f.enrollment.id).expect(400);
    await review(id, true).expect(200);
    // معسكرٌ مكتمل لا تُستلم شهادته قبل استبيان الختام (1.63.0).
    const gated = await claim(f.enrollment.id).expect(400);
    expect(JSON.stringify(gated.body)).toContain("استبيان ختام المعسكر");
    expect(await certificateFor(f.enrollment.id)).toBeNull();
    await feedback(f.enrollment.id).expect(201);
    await claim(f.enrollment.id).expect(201);
    const stored = await db.bootcampFeedback.findUniqueOrThrow({ where: { enrollmentId: f.enrollment.id } });
    expect(stored).toMatchObject({ overallRating: 5, hadIssues: false, issuesDetails: null, skillsImpact: "FULLY" });
  });

  it("validates confirmation, claims exactly once concurrently and freezes certificate identity", async () => {
    const f = await readyLive();
    for (const name of ["", "12345", "<script>alert(1)</script>"])
      await claim(f.enrollment.id, name).expect(400);
    await authorized(http().post("/api/certificates/claim"), studentToken)
      .send({
        enrollmentId: f.enrollment.id,
        studentName: "Valid Name",
        confirmed: false,
      })
      .expect(400);
    expect(await certificateFor(f.enrollment.id)).toBeNull();
    await feedback(f.enrollment.id).expect(201);
    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        claim(f.enrollment.id, "  أحمد   محمد  "),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(
      await db.certificate.count({ where: { enrollmentId: f.enrollment.id } }),
    ).toBe(1);
    expect(
      (await db.user.findUniqueOrThrow({ where: { id: studentId } })).fullName,
    ).toBe("Original STUDENT");
    const cert = (await certificateFor(f.enrollment.id))!;
    await db.user.update({
      where: { id: studentId },
      data: { fullName: "Changed student" },
    });
    await db.course.update({
      where: { id: f.course.id },
      data: { title: "Changed course" },
    });
    expect(
      unwrap(
        (
          await http()
            .get(`/api/certificates/verify/${cert.verificationCode}`)
            .expect(200)
        ).body,
      ),
    ).toMatchObject({
      studentName: "أحمد محمد",
      courseTitle: "Original certificate course",
    });
    await claim(f.enrollment.id, "Changed Name").expect(201);
    expect(
      unwrap(
        (
          await http()
            .get(`/api/certificates/verify/${cert.verificationCode}`)
            .expect(200)
        ).body,
      ),
    ).toMatchObject({ studentName: "أحمد محمد" });
    await http()
      .get(`/api/certificates/document/${cert.verificationCode}`)
      .expect(200);
    await http()
      .get(`/api/certificates/document/${cert.verificationCode}/pdf`)
      .expect(200);
    await authorized(
      http().patch(`/api/certificates/admin/${cert.id}/revoke`),
    ).expect(200);
    expect((await eligibility(f.enrollment.id))?.status).toBe("REVOKED");
    for (const path of [
      `verify/${cert.verificationCode}`,
      `document/${cert.verificationCode}`,
      `document/${cert.verificationCode}/pdf`,
    ])
      await http().get(`/api/certificates/${path}`).expect(404);
    await claim(f.enrollment.id).expect(400);
    await complete(f.session.id);
    await authorized(http().post("/api/certificates/admin/issue")).send({
      enrollmentId: f.enrollment.id,
    });
    expect((await certificateFor(f.enrollment.id))?.status).toBe("REVOKED");
  });

  it("blocks unfinished live periods and absent students", async () => {
    const future = await fixture(true);
    await complete(future.session.id);
    await review(
      await submit((await project(future.course.id)).id),
      true,
    ).expect(200);
    expect((await eligibility(future.enrollment.id))?.status).toBe("BLOCKED");
    await claim(future.enrollment.id).expect(400);
    const absent = await fixture();
    await review(
      await submit((await project(absent.course.id)).id),
      true,
    ).expect(200);
    await authorized(
      http().post(`/api/sessions/${absent.session.id}/complete`),
      mentorToken,
    )
      .send({ attendance: { [studentId]: false } })
      .expect(201);
    expect((await eligibility(absent.enrollment.id))?.status).toBe("BLOCKED");
  });

  it("retains manual intent, protects ownership and enforces mentor review authority", async () => {
    const f = await fixture(true);
    await review(await submit((await project(f.course.id)).id), true).expect(
      200,
    );
    expect(
      unwrap(
        (
          await authorized(http().post("/api/certificates/admin/issue"))
            .send({ enrollmentId: f.enrollment.id })
            .expect(201)
        ).body,
      ),
    ).toMatchObject({ pendingName: true });
    expect(await certificateFor(f.enrollment.id)).toBeNull();
    expect(
      (
        await db.enrollment.findUniqueOrThrow({
          where: { id: f.enrollment.id },
        })
      ).certificateManualPending,
    ).toBe(true);
    const jwt = app.get(JwtService);
    const other = await db.user.create({
      data: {
        email: `${randomUUID()}@certificate.test`,
        fullName: "Other Student",
        role: "STUDENT",
        status: "ACTIVE",
        emailVerifiedAt: new Date(),
      },
    });
    const otherToken = jwt.sign(
      { sub: other.id, sessionVersion: 0 },
      { secret: process.env.JWT_ACCESS_SECRET },
    );
    expect(await eligibility(f.enrollment.id, otherToken)).toBeUndefined();
    await claim(f.enrollment.id, "Other Student", otherToken).expect(404);
    const outsider = await db.user.create({
      data: {
        email: `${randomUUID()}@certificate.test`,
        fullName: "Other Mentor",
        role: "MENTOR",
        status: "ACTIVE",
        emailVerifiedAt: new Date(),
      },
    });
    const outsiderToken = jwt.sign(
      { sub: outsider.id, sessionVersion: 0 },
      { secret: process.env.JWT_ACCESS_SECRET },
    );
    const assignment = await project(f.course.id);
    const id = await submit(assignment.id);
    await review(id, true, outsiderToken).expect(403);
    await review(id, true).expect(200);
    await feedback(f.enrollment.id).expect(201);
    await claim(f.enrollment.id).expect(201);
  });

  it("keeps attached bytes private pending confirmation and validates PDFs", async () => {
    const f = await fixture(true);
    await review(await submit((await project(f.course.id)).id), true).expect(
      200,
    );
    const pdf = await PDFDocument.create();
    pdf.addPage([842, 595]);
    const bytes = Buffer.from(await pdf.save());
    const attach = (token: string, data: Buffer) =>
      authorized(http().post("/api/certificates/admin/attach"), token)
        .field("enrollmentId", f.enrollment.id)
        .attach("file", data, {
          filename: "certificate.pdf",
          contentType: "application/pdf",
        });
    await attach(studentToken, bytes).expect(403);
    await attach(mentorToken, bytes).expect(403);
    await attach(adminToken, Buffer.from("%PDF-corrupt")).expect(400);
    pdf.addPage();
    await attach(adminToken, Buffer.from(await pdf.save())).expect(400);
    await attach(adminToken, Buffer.alloc(5 * 1024 * 1024 + 1)).expect(413);
    expect(
      unwrap((await attach(adminToken, bytes).expect(201)).body),
    ).toMatchObject({ pendingName: true });
    expect(await certificateFor(f.enrollment.id)).toBeNull();
    const pendingBytes = Buffer.from(
      (
        await db.enrollment.findUniqueOrThrow({
          where: { id: f.enrollment.id },
          select: { certificatePendingPdf: true },
        })
      ).certificatePendingPdf!,
    );
    expect((await PDFDocument.load(pendingBytes)).getPageCount()).toBe(1);
    const publicEnrollments = (
      await authorized(
        http().get("/api/enrollments/my-courses"),
        studentToken,
      ).expect(200)
    ).body;
    expect(JSON.stringify(publicEnrollments)).not.toContain(
      "certificatePendingPdf",
    );
    expect(JSON.stringify(publicEnrollments)).not.toContain(
      "certificatePendingUploadedById",
    );
    await feedback(f.enrollment.id).expect(201);
    await claim(f.enrollment.id).expect(201);
    const cert = (await certificateFor(f.enrollment.id))!;
    expect(cert.source).toBe("ATTACHED");
    expect(Buffer.from(cert.attachedPdf!)).toEqual(pendingBytes);
    await http()
      .get(`/api/certificates/document/${cert.verificationCode}/pdf`)
      .expect("Content-Type", /application\/pdf/)
      .expect(200);
  });

  it("graduates recorded learners through actual lessons and required project review", async () => {
    const course = await db.course.create({
      data: {
        title: "Recorded course",
        slug: `cert-${randomUUID()}`,
        status: "PUBLISHED",
        isFree: true,
        mentorId,
        deliveryMode: "RECORDED",
      },
    });
    await authorized(http().post("/api/enrollments"), studentToken)
      .send({ courseId: course.id })
      .expect(201);
    const enrollment = await db.enrollment.findUniqueOrThrow({
      where: { studentId_courseId: { studentId, courseId: course.id } },
    });
    const module = await db.module.create({
      data: { courseId: course.id, title: "Actual lessons" },
    });
    const lessons = await Promise.all(
      [0, 1].map((order) =>
        db.lesson.create({
          data: {
            moduleId: module.id,
            title: `Lesson ${order}`,
            type: "TEXT",
            content: "Lesson content",
            order,
          },
        }),
      ),
    );
    await db.lesson.create({
      data: {
        moduleId: module.id,
        title: "Deleted lesson",
        deletedAt: new Date(),
      },
    });
    await review(await submit((await project(course.id)).id), true).expect(200);
    expect((await eligibility(enrollment.id))?.status).toBe("BLOCKED");
    for (const lesson of lessons)
      await authorized(http().post("/api/enrollments/progress"), studentToken)
        .send({ lessonId: lesson.id, watchedSeconds: 0, completed: true })
        .expect(201);
    expect((await eligibility(enrollment.id))?.status).toBe("READY");
    expect(await certificateFor(enrollment.id)).toBeNull();
    await feedback(enrollment.id).expect(201);
    await claim(enrollment.id, "Recorded Graduate").expect(201);
    expect(
      (await db.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } }))
        .status,
    ).toBe("COMPLETED");
  });

  it("reads historical certificates without retroactive name confirmation", async () => {
    const f = await fixture();
    const cert = await db.certificate.create({
      data: {
        studentId,
        courseId: f.course.id,
        enrollmentId: f.enrollment.id,
        certificateNumber: `LEGACY-${randomUUID()}`,
        verificationCode: randomUUID(),
        documentSnapshot: {
          studentName: "Historical Name",
          courseTitle: "Historical Course",
        },
      },
    });
    await http()
      .get(`/api/certificates/verify/${cert.verificationCode}`)
      .expect(200);
    await http()
      .get(`/api/certificates/document/${cert.verificationCode}`)
      .expect(200);
    expect((await eligibility(f.enrollment.id))?.status).toBe("ISSUED");
  });

  it("rejects cancelled, unpaid and refunded enrollments", async () => {
    const cancelled = await fixture();
    await db.enrollment.update({
      where: { id: cancelled.enrollment.id },
      data: { status: "CANCELLED" },
    });
    const unpaid = await fixture(false, true);
    const refunded = await fixture(false, true);
    await db.payment.create({
      data: {
        userId: studentId,
        courseId: refunded.course.id,
        type: "ONE_TIME",
        status: "REFUNDED",
        amount: 100,
        paidAt: new Date(),
        refundedAt: new Date(),
      },
    });
    for (const f of [cancelled, unpaid, refunded]) {
      await authorized(http().post("/api/certificates/admin/issue"))
        .send({ enrollmentId: f.enrollment.id })
        .expect(400);
      await claim(f.enrollment.id).expect(400);
      await complete(f.session.id);
      expect(await certificateFor(f.enrollment.id)).toBeNull();
    }
  });
});
