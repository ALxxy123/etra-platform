import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  HttpException,
} from "@nestjs/common";
import { Prisma, type GuidanceLabAttempt } from "@prisma/client";
import type { AuthUser } from "@etra/types";
import { createHash } from "node:crypto";
import {
  FAMILIES,
  LAB_TEMPLATES,
  definitionSchema,
  payloadSchema,
  cleanFiles,
  publicDefinition,
  submissionIssues,
  gradeReview,
  type LabDefinition,
  type SubmissionPayload,
} from "@etra/guidance-labs";
import { PrismaService } from "../../database/prisma/prisma.service";
const j = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map(
          (k) =>
            JSON.stringify(k) +
            ":" +
            canonical((value as Record<string, unknown>)[k]),
        )
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
};
export const artifactHash = (a: {
  userId: string;
  labVersion: number;
  definition: unknown;
  payload: unknown;
}) =>
  createHash("sha256")
    .update(
      canonical({
        userId: a.userId,
        labVersion: a.labVersion,
        definition: a.definition,
        payload: a.payload,
      }),
    )
    .digest("hex");
@Injectable()
export class GuidanceLabsService {
  constructor(private readonly prisma: PrismaService) {}
  async access(user: AuthUser) {
    const assignments =
      user.role === "ADMIN"
        ? undefined
        : await this.prisma.guidanceLabAssignment.findMany({
            where: { mentorId: user.id, revokedAt: null },
            select: { trackId: true },
          });
    const tracks = await this.prisma.guidanceTrack.findMany({
      where: {
        family: { in: [...FAMILIES] },
        deletedAt: null,
        ...(assignments
          ? { id: { in: assignments.map((a) => a.trackId) } }
          : {}),
      },
      select: { id: true, title: true, family: true },
    });
    return { allowed: tracks.length > 0, tracks };
  }
  async authorize(user: AuthUser, trackId: string) {
    const track = await this.prisma.guidanceTrack.findFirst({
      where: { id: trackId, family: { in: [...FAMILIES] }, deletedAt: null },
      select: { id: true, title: true, family: true },
    });
    if (!track) throw new NotFoundException("المسار غير موجود");
    if (
      user.role !== "ADMIN" &&
      (user.role !== "MENTOR" ||
        !(await this.prisma.guidanceLabAssignment.findFirst({
          where: { trackId, mentorId: user.id, revokedAt: null },
        })))
    )
      throw new ForbiddenException(
        "إدارة اللابات للمرشد المسند إلى هذا المسار فقط",
      );
    return track;
  }
  async options(user: AuthUser) {
    if (user.role !== "ADMIN") throw new ForbiddenException();
    const [access, mentors, assignments] = await Promise.all([
      this.access(user),
      this.prisma.user.findMany({
        where: { role: "MENTOR", status: "ACTIVE", deletedAt: null },
        select: { id: true, fullName: true, email: true },
      }),
      this.prisma.guidanceLabAssignment.findMany({
        where: { revokedAt: null },
      }),
    ]);
    return { tracks: access.tracks, mentors, assignments };
  }
  async assign(user: AuthUser, trackId: string, mentorId: string | null) {
    if (user.role !== "ADMIN") throw new ForbiddenException();
    await this.authorize(user, trackId);
    if (
      mentorId &&
      !(await this.prisma.user.findFirst({
        where: {
          id: mentorId,
          role: "MENTOR",
          status: "ACTIVE",
          deletedAt: null,
        },
        select: { id: true },
      }))
    )
      throw new BadRequestException("اختر مرشدًا فعالًا");
    return this.prisma.$transaction(async (tx) => {
      const row = mentorId
        ? await tx.guidanceLabAssignment.upsert({
            where: { trackId },
            create: { trackId, mentorId, assignedById: user.id },
            update: {
              mentorId,
              assignedById: user.id,
              assignedAt: new Date(),
              revokedAt: null,
            },
          })
        : await tx.guidanceLabAssignment.updateMany({
            where: { trackId },
            data: { revokedAt: new Date() },
          });
      await tx.guidanceLabAudit.create({
        data: {
          trackId,
          actorId: user.id,
          action: mentorId ? "assignment.granted" : "assignment.revoked",
          detail: { mentorId },
        },
      });
      return row;
    });
  }
  parse(raw: unknown): LabDefinition {
    const p = definitionSchema.safeParse(raw);
    if (!p.success)
      throw new BadRequestException(
        p.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("، "),
      );
    try {
      return {
        ...p.data,
        starterFiles: cleanFiles(p.data.starterFiles),
        solutionFiles: cleanFiles(p.data.solutionFiles),
      };
    } catch {
      throw new BadRequestException(
        "الملفات بعد تنظيف Notebook تتجاوز الحدود المسموحة",
      );
    }
  }
  async templates(user: AuthUser) {
    if (!(await this.access(user)).allowed)
      throw new ForbiddenException("لم يُسند إليك مسار");
    return LAB_TEMPLATES;
  }
  async listLabs(user: AuthUser, trackId: string) {
    await this.authorize(user, trackId);
    return this.prisma.guidanceLabDefinition.findMany({
      where: { trackId, archived: false },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        trackId: true,
        title: true,
        family: true,
        kind: true,
        revision: true,
        version: true,
        publishedAt: true,
      },
    });
  }
  async getLab(user: AuthUser, id: string) {
    const row = await this.prisma.guidanceLabDefinition.findFirst({
      where: { id, archived: false },
    });
    if (!row) throw new NotFoundException("اللاب غير موجود");
    await this.authorize(user, row.trackId);
    return row;
  }
  async createLab(user: AuthUser, trackId: string, raw: unknown) {
    const track = await this.authorize(user, trackId),
      draft = this.parse(raw);
    if (draft.family !== track.family)
      throw new BadRequestException("نوع اللاب لا يطابق المسار");
    if (
      (await this.prisma.guidanceLabDefinition.count({
        where: { trackId, archived: false },
      })) >= 100
    )
      throw new HttpException("الحد الأقصى 100 لاب لكل مسار", 429);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.guidanceLabDefinition.create({
        data: {
          trackId,
          createdById: user.id,
          title: draft.title,
          family: draft.family,
          kind: draft.kind,
          draft: j(draft),
        },
      });
      await tx.guidanceLabAudit.create({
        data: {
          trackId,
          labId: row.id,
          actorId: user.id,
          action: "lab.created",
          detail: { revision: 0 },
        },
      });
      return row;
    });
  }
  async saveLab(user: AuthUser, id: string, revision: number, raw: unknown) {
    const row = await this.getLab(user, id),
      draft = this.parse(raw);
    if (draft.family !== row.family)
      throw new BadRequestException("لا تغير مسار اللاب");
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.guidanceLabDefinition.updateMany({
        where: { id, revision, archived: false },
        data: {
          draft: j(draft),
          title: draft.title,
          kind: draft.kind,
          revision: { increment: 1 },
        },
      });
      if (updated.count !== 1)
        throw new ConflictException("تغيّر اللاب؛ أعد فتحه قبل الحفظ");
      await tx.guidanceLabAudit.create({
        data: {
          trackId: row.trackId,
          labId: id,
          actorId: user.id,
          action: "lab.saved",
          detail: { revision: revision + 1 },
        },
      });
    });
    return this.getLab(user, id);
  }
  async readiness(user: AuthUser, id: string, revision: number) {
    const row = await this.getLab(user, id);
    if (row.revision !== revision)
      throw new ConflictException("احفظ آخر نسخة أولًا");
    const d = this.parse(row.draft);
    return {
      valid: true,
      checks: [
        { label: "تعريف وملفات وروابط صالحة", passed: true },
        { label: "أوزان التقييم مجموعها 100", passed: true },
        { label: "حل مرجعي خاص موجود", passed: true },
      ],
      notice:
        "فحص جاهزية، وليس تنفيذًا للحل أو تقييمًا آليًا. يتولى المرشد مراجعة التسليم.",
      kind: d.kind,
    };
  }
  async publish(
    user: AuthUser,
    id: string,
    revision: number,
    publish: boolean,
  ) {
    const row = await this.getLab(user, id),
      draft = this.parse(row.draft);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.guidanceLabDefinition.updateMany({
        where: { id, revision, archived: false },
        data: {
          published: publish ? j(draft) : Prisma.DbNull,
          publishedAt: publish ? new Date() : null,
          revision: { increment: 1 },
          ...(publish ? { version: { increment: 1 } } : {}),
        },
      });
      if (changed.count !== 1)
        throw new ConflictException("تغيّر اللاب قبل النشر");
      await tx.guidanceLabAudit.create({
        data: {
          trackId: row.trackId,
          labId: id,
          actorId: user.id,
          action: publish ? "lab.published" : "lab.unpublished",
          detail: { version: publish ? row.version + 1 : row.version },
        },
      });
    });
    return this.getLab(user, id);
  }
  enrollmentWhere(userId: string, trackId?: string) {
    const now = new Date();
    return {
      userId,
      ...(trackId ? { trackId } : {}),
      status: "ACTIVE" as const,
      cancelledAt: null,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
    };
  }
  async studentAccess(userId: string, trackId: string) {
    if (
      !(await this.prisma.guidanceTrack.findFirst({
        where: { id: trackId, family: { in: [...FAMILIES] }, deletedAt: null },
        select: { id: true },
      })) ||
      !(await this.prisma.guidanceEnrollment.findFirst({
        where: this.enrollmentWhere(userId, trackId),
        select: { id: true },
      }))
    )
      throw new ForbiddenException("لا يوجد اشتراك إرشاد ساري لهذا المسار");
  }
  async catalog(userId: string) {
    const enrollments = await this.prisma.guidanceEnrollment.findMany({
      where: this.enrollmentWhere(userId),
      select: { trackId: true },
    });
    const tracks = await this.prisma.guidanceTrack.findMany({
      where: {
        id: { in: enrollments.map((e) => e.trackId) },
        family: { in: [...FAMILIES] },
        deletedAt: null,
      },
      select: { id: true, title: true, family: true },
    });
    const labs = await this.prisma.guidanceLabDefinition.findMany({
      where: {
        trackId: { in: tracks.map((t) => t.id) },
        archived: false,
        publishedAt: { not: null },
      },
      orderBy: { publishedAt: "desc" },
      take: 200,
    });
    return {
      tracks,
      labs: labs.map((r) => ({
        id: r.id,
        trackId: r.trackId,
        version: r.version,
        definition: {
          ...publicDefinition(r.published as unknown as LabDefinition),
          starterFiles: [],
          steps: [],
          hints: [],
          resources: [],
        },
      })),
    };
  }
  async publicLab(userId: string, id: string) {
    const row = await this.prisma.guidanceLabDefinition.findFirst({
      where: { id, archived: false, publishedAt: { not: null } },
    });
    if (!row?.published) throw new NotFoundException("اللاب غير منشور");
    await this.studentAccess(userId, row.trackId);
    return row;
  }
  async createAttempt(userId: string, labId: string) {
    const row = await this.publicLab(userId, labId);
    if (
      (await this.prisma.guidanceLabAttempt.count({
        where: { userId, status: "draft" },
      })) >= 20
    )
      throw new HttpException("الحد الأقصى 20 محاولة مفتوحة", 429);
    const d = row.published as unknown as LabDefinition;
    const a = await this.prisma.guidanceLabAttempt.create({
      data: {
        labId,
        trackId: row.trackId,
        userId,
        labVersion: row.version,
        definition: j(d),
        payload: j({
          // Keep fixtures/styles/data available for execution. Submission evidence
          // extensions are checked at submit, not used to strip required assets.
          files: cleanFiles(d.starterFiles),
          links: [],
          notes: "",
        }),
      },
    });
    return this.view(a);
  }
  view(a: GuidanceLabAttempt) {
    return {
      id: a.id,
      labId: a.labId,
      trackId: a.trackId,
      labVersion: a.labVersion,
      definition: publicDefinition(a.definition as unknown as LabDefinition),
      payload: a.payload,
      revision: a.revision,
      status: a.status,
      review: a.review,
      score: a.score,
      passed: a.passed,
      artifactHash: a.artifactHash,
      createdAt: a.createdAt,
      submittedAt: a.submittedAt,
      reviewedAt: a.reviewedAt,
    };
  }
  async owned(userId: string, id: string) {
    const a = await this.prisma.guidanceLabAttempt.findFirst({
      where: { id, userId },
    });
    if (!a) throw new NotFoundException("المحاولة غير موجودة");
    await this.studentAccess(userId, a.trackId);
    return a;
  }
  async getAttempt(userId: string, id: string) {
    return this.view(await this.owned(userId, id));
  }
  async history(userId: string) {
    const rows = await this.prisma.guidanceLabAttempt.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return rows.map((a) => ({
      id: a.id,
      labId: a.labId,
      trackId: a.trackId,
      labVersion: a.labVersion,
      title: (a.definition as unknown as LabDefinition).title,
      family: (a.definition as unknown as LabDefinition).family,
      status: a.status,
      score: a.score,
      passed: a.passed,
      createdAt: a.createdAt,
    }));
  }
  parsePayload(raw: unknown): SubmissionPayload {
    const p = payloadSchema.safeParse(raw);
    if (!p.success)
      throw new BadRequestException(
        p.error.issues.map((i) => i.message).join("، "),
      );
    try {
      return { ...p.data, files: cleanFiles(p.data.files) };
    } catch {
      throw new BadRequestException(
        "الملفات بعد تنظيف Notebook تتجاوز الحدود المسموحة",
      );
    }
  }
  async saveAttempt(
    userId: string,
    id: string,
    revision: number,
    raw: unknown,
  ) {
    const a = await this.owned(userId, id);
    if (a.status !== "draft")
      throw new ConflictException("المحاولة المسلّمة مقفلة");
    const payload = this.parsePayload(raw);
    const changed = await this.prisma.guidanceLabAttempt.updateMany({
      where: { id, userId, revision, status: "draft" },
      data: { payload: j(payload), revision: { increment: 1 } },
    });
    if (changed.count !== 1)
      throw new ConflictException("تغيّرت المحاولة؛ حدّث قبل الحفظ");
    return this.getAttempt(userId, id);
  }
  async submit(userId: string, id: string, revision: number) {
    const a = await this.owned(userId, id);
    if (a.status !== "draft")
      throw new ConflictException("المحاولة المسلّمة مقفلة");
    const d = a.definition as unknown as LabDefinition,
      p = this.parsePayload(a.payload),
      issues = submissionIssues(d, p);
    if (issues.length) throw new BadRequestException(issues.join("، "));
    const normalized = { ...a, payload: j(p) },
      hash = artifactHash(normalized);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.guidanceLabAttempt.updateMany({
        where: { id, userId, revision, status: "draft" },
        data: {
          payload: normalized.payload,
          artifactHash: hash,
          status: "submitted",
          revision: { increment: 1 },
          submittedAt: new Date(),
        },
      });
      if (changed.count !== 1)
        throw new ConflictException("تغيّرت المحاولة قبل التسليم");
      await tx.guidanceLabAudit.create({
        data: {
          trackId: a.trackId,
          labId: a.labId,
          attemptId: id,
          actorId: userId,
          action: "attempt.submitted",
          detail: { artifactHash: hash, labVersion: a.labVersion },
        },
      });
    });
    return this.getAttempt(userId, id);
  }
  async reviews(user: AuthUser, trackId: string) {
    await this.authorize(user, trackId);
    const rows = await this.prisma.guidanceLabAttempt.findMany({
      where: { trackId, status: { not: "draft" } },
      orderBy: { submittedAt: "desc" },
      take: 100,
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: rows.map((a) => a.userId) } },
      select: { id: true, fullName: true },
    });
    return rows.map((a) => ({
      id: a.id,
      title: (a.definition as unknown as LabDefinition).title,
      status: a.status,
      score: a.score,
      labVersion: a.labVersion,
      student: {
        id: a.userId,
        name: users.find((u) => u.id === a.userId)?.fullName ?? "طالب",
      },
    }));
  }
  async getReview(user: AuthUser, id: string) {
    const a = await this.prisma.guidanceLabAttempt.findFirst({
      where: { id, status: { not: "draft" } },
    });
    if (!a) throw new NotFoundException("التسليم غير موجود");
    await this.authorize(user, a.trackId);
    return {
      ...this.view(a),
      solution: (a.definition as unknown as LabDefinition).solution,
      solutionFiles: (a.definition as unknown as LabDefinition).solutionFiles,
      integrity: a.artifactHash === artifactHash(a),
    };
  }
  async review(user: AuthUser, id: string, raw: unknown) {
    const a = await this.prisma.guidanceLabAttempt.findFirst({
      where: { id, status: "submitted" },
    });
    if (!a) throw new ConflictException("التسليم غير متاح للمراجعة");
    await this.authorize(user, a.trackId);
    if (a.artifactHash !== artifactHash(a))
      throw new ConflictException("تعذر التحقق من نسخة التسليم");
    let grade: ReturnType<typeof gradeReview>;
    try {
      grade = gradeReview(a.definition as unknown as LabDefinition, raw);
    } catch (e) {
      throw new BadRequestException(
        e instanceof Error ? e.message : "تقييم غير صالح",
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.guidanceLabAttempt.updateMany({
        where: {
          id,
          revision: grade.review.revision,
          status: "submitted",
          artifactHash: a.artifactHash,
        },
        data: {
          review: j(grade.review),
          score: grade.score,
          passed: grade.passed,
          status: grade.review.verdict,
          revision: { increment: 1 },
          reviewedAt: new Date(),
          reviewedById: user.id,
        },
      });
      if (changed.count !== 1)
        throw new ConflictException("راجع آخر نسخة؛ سبق تقييم التسليم");
      await tx.guidanceLabAudit.create({
        data: {
          trackId: a.trackId,
          labId: a.labId,
          attemptId: id,
          actorId: user.id,
          action: "attempt." + grade.review.verdict,
          detail: {
            score: grade.score,
            passed: grade.passed,
            artifactHash: a.artifactHash,
          },
        },
      });
    });
    return this.getReview(user, id);
  }
  async revise(userId: string, id: string) {
    const a = await this.owned(userId, id);
    if (a.status !== "changes_requested")
      throw new ConflictException("إعادة التسليم متاحة بعد طلب المرشد تعديلًا");
    if (
      (await this.prisma.guidanceLabAttempt.count({
        where: { userId, status: "draft" },
      })) >= 20
    )
      throw new HttpException("سلّم محاولة قبل بدء أخرى", 429);
    const next = await this.prisma.guidanceLabAttempt.create({
      data: {
        userId,
        labId: a.labId,
        trackId: a.trackId,
        labVersion: a.labVersion,
        definition: a.definition as Prisma.InputJsonValue,
        payload: a.payload as Prisma.InputJsonValue,
      },
    });
    return this.view(next);
  }
  async audit(user: AuthUser, trackId: string) {
    await this.authorize(user, trackId);
    return this.prisma.guidanceLabAudit.findMany({
      where: { trackId },
      orderBy: { createdAt: "desc" },
      take: 60,
    });
  }
}
