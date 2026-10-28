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
import { artifactHash } from "./lab-artifact";
export { artifactHash } from "./lab-artifact";
import {
  FAMILIES,
  LAB_TEMPLATES,
  definitionSchema,
  payloadSchema,
  cleanFiles,
  publicDefinition,
  submissionIssues,
  gradeReview,
  teachingChecks,
  frameworkAvailable,
  type LabDefinition,
  type SubmissionPayload,
} from "@etra/guidance-labs";
import { PrismaService } from "../../database/prisma/prisma.service";
import { GuidanceAccessService } from "../guidance/core/guidance-access.service";
import { listWindow, pageOf, type LabListQuery } from "./lab-list-query";
import { assertLabPilot } from "./lab-pilot";
import {
  LAB_ENROLLMENT_SELECT,
  hasWorkspaceAccess,
  hasMentorReviewAccess,
  labEnrollmentWhere,
  mentorReviewWhere,
} from "./workspace-access";
const j = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
@Injectable()
export class GuidanceLabsService {
  constructor(private readonly prisma: PrismaService, private readonly guidanceAccess: GuidanceAccessService) {}
  async access(user: AuthUser) {
    const assignments =
      user.role === "ADMIN"
        ? undefined
        : await this.prisma.guidanceLabAssignment.findMany({
            where: { mentorId: user.id, revokedAt: null },
            select: { trackId: true },
          });
    const reviews =
      user.role === "MENTOR"
        ? await this.prisma.guidanceMentorAssignment.findMany({
            where: mentorReviewWhere(user.id),
            select: { enrollment: { select: { trackId: true } } },
          })
        : [];
    const authorTrackIds = assignments?.map((a) => a.trackId);
    const tracks = await this.prisma.guidanceTrack.findMany({
      where: {
        family: { in: [...FAMILIES] },
        deletedAt: null,
        ...(authorTrackIds
          ? {
              id: {
                in: [
                  ...new Set([
                    ...authorTrackIds,
                    ...reviews.map((a) => a.enrollment.trackId),
                  ]),
                ],
              },
            }
          : {}),
      },
      select: { id: true, title: true, family: true },
    });
    return {
      allowed: tracks.length > 0,
      tracks: tracks.map((t) => ({
        ...t,
        canAuthor: user.role === "ADMIN" || !!authorTrackIds?.includes(t.id),
      })),
    };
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
    const access = await this.access(user);
    if (!access.allowed) throw new ForbiddenException("لم يُسند إليك مسار");
    const families = access.tracks
      .filter((t) => t.canAuthor)
      .map((t) => t.family);
    return LAB_TEMPLATES.filter((t) => families.includes(t.definition.family));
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
      valid:
        teachingChecks(d).every((c) => c.passed) &&
        (d.kind !== "web" || frameworkAvailable(d.framework)),
      checks: [
        { label: "تعريف وملفات وروابط صالحة", passed: true },
        { label: "أوزان التقييم مجموعها 100", passed: true },
        { label: "حل مرجعي خاص موجود", passed: true },
        ...teachingChecks(d),
        {
          label: "بيئة معاينة معتمدة",
          passed: d.kind !== "web" || frameworkAvailable(d.framework),
        },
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
    if (publish && draft.kind === "web" && !frameworkAvailable(draft.framework))
      throw new BadRequestException(
        "نشر Svelte موقوف مؤقتًا لمشكلة توافق؛ اختر بيئة معتمدة. المحاولات القديمة وملفاتها محفوظة.",
      );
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
    return labEnrollmentWhere(userId, trackId);
  }
  private async allowedEnrollmentIds(userId: string, rows: { id: string }[]): Promise<string[]> {
    const ids = await Promise.all(rows.map(async row => {
      try { await this.guidanceAccess.assertEnrollment({ id: userId, role: 'STUDENT' }, row.id, false); return row.id; }
      catch (error) { if (error instanceof NotFoundException) return null; throw error; }
    }));
    return ids.filter((id): id is string => id !== null);
  }
  async studentAccess(
    userId: string,
    trackId: string,
    enrollmentId?: string | null,
    tx?: Prisma.TransactionClient,
    write = true,
  ) {
    assertLabPilot(userId);
    const db = tx ?? this.prisma;
    if (
      !(await db.guidanceTrack.findFirst({
        where: { id: trackId, family: { in: [...FAMILIES] }, deletedAt: null },
        select: { id: true },
      }))
    )
      throw new ForbiddenException("لا يوجد اشتراك إرشاد ساري لهذا المسار");
    const rows = await db.guidanceEnrollment.findMany({
      where: labEnrollmentWhere(userId, trackId, enrollmentId ?? undefined),
      select: LAB_ENROLLMENT_SELECT,
      orderBy: { createdAt: "desc" },
    });
    const enrollment = rows.find((row) => hasWorkspaceAccess(row));
    if (!enrollment)
      throw new ForbiddenException(
        "مساحة اللابات غير مشمولة في اشتراك ساري لهذا المسار",
      );
    await this.guidanceAccess.assertEnrollment({ id: userId, role: 'STUDENT' }, enrollment.id, write);
    if (tx) {
      await tx.$queryRaw`SELECT "id" FROM "guidance_enrollments" WHERE "id" = ${enrollment.id}::uuid FOR UPDATE`;
      const locked = await tx.guidanceEnrollment.findUnique({
        where: { id: enrollment.id },
        select: LAB_ENROLLMENT_SELECT,
      });
      if (!locked || !hasWorkspaceAccess(locked))
        throw new ForbiddenException("انتهى حق الوصول إلى مساحة اللابات");
      return locked;
    }
    return enrollment;
  }
  private async authorizeReview(
    user: AuthUser,
    attempt: { enrollmentId: string | null; userId: string; trackId: string },
    tx?: Prisma.TransactionClient,
    write = false,
  ) {
    if (user.role === "ADMIN") return;
    const db = tx ?? this.prisma;
    if (
      user.role !== "MENTOR" ||
      !attempt.enrollmentId ||
      !(await db.guidanceMentorAssignment.findFirst({
        where: {
          ...mentorReviewWhere(user.id),
          enrollmentId: attempt.enrollmentId,
          enrollment: { userId: attempt.userId, trackId: attempt.trackId },
        },
        select: { id: true },
      }))
    )
      throw new NotFoundException("التسليم غير موجود");
    await this.guidanceAccess.assertEnrollment(user, attempt.enrollmentId!, write);
  }
  async catalog(userId: string, query: LabListQuery = {}) {
    assertLabPilot(userId);
    const enrollments = await this.prisma.guidanceEnrollment.findMany({
      where: this.enrollmentWhere(userId),
      select: LAB_ENROLLMENT_SELECT,
    });
    const allowed = await this.allowedEnrollmentIds(userId, enrollments);
    const tracks = await this.prisma.guidanceTrack.findMany({
      where: {
        id: {
          in: enrollments
            .filter((e) => hasWorkspaceAccess(e) && allowed.includes(e.id))
            .map((e) => e.trackId),
        },
        family: { in: [...FAMILIES] },
        deletedAt: null,
      },
      select: { id: true, title: true, family: true },
    });
    const where: Prisma.GuidanceLabDefinitionWhereInput = {
        trackId: { in: tracks.map((t) => t.id) },
        archived: false,
        publishedAt: { not: null },
        ...(query.family && query.family !== "all"
          ? { family: query.family }
          : {}),
        ...(query.q
          ? { title: { contains: query.q, mode: "insensitive" } }
          : {}),
      },
      window = listWindow(query, 200);
    const labs = await this.prisma.guidanceLabDefinition.findMany({
      where,
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      skip: window.skip,
      take: window.size,
    });
    const total =
      query.paged === "1"
        ? await this.prisma.guidanceLabDefinition.count({ where })
        : labs.length;
    const drafts = await this.prisma.guidanceLabAttempt.findMany({
      where: {
        userId,
        labId: { in: labs.map((l) => l.id) },
        status: "draft",
        archivedAt: null,
      },
      orderBy: { updatedAt: "desc" },
      select: { id: true, labId: true, labVersion: true, createdAt: true },
    });
    return {
      tracks,
      drafts,
      total,
      page: window.page,
      pageSize: window.size,
      totalPages: Math.ceil(total / window.size),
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
    const d = row.published as unknown as LabDefinition;
    const a = await this.prisma.$transaction(async (tx) => {
      await this.lockLearner(tx, userId);
      const enrollment = await this.studentAccess(
        userId,
        row.trackId,
        undefined,
        tx,
      );
      const existing = await tx.guidanceLabAttempt.findFirst({
        where: {
          userId,
          labId,
          enrollmentId: enrollment.id,
          status: "draft",
          archivedAt: null,
        },
        orderBy: { updatedAt: "desc" },
      });
      if (existing) return existing;
      await this.assertDraftSlot(tx, userId);
      return tx.guidanceLabAttempt.create({
        data: {
          labId,
          trackId: row.trackId,
          userId,
          enrollmentId: enrollment.id,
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
    });
    return this.studentView(a);
  }
  view(a: GuidanceLabAttempt) {
    return {
      id: a.id,
      labId: a.labId,
      trackId: a.trackId,
      enrollmentId: a.enrollmentId,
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
      archivedAt: a.archivedAt,
    };
  }
  async owned(userId: string, id: string, writable = false) {
    const a = await this.prisma.guidanceLabAttempt.findFirst({
      where: { id, userId },
    });
    if (!a) throw new NotFoundException("المحاولة غير موجودة");
    if (!a.enrollmentId) throw new NotFoundException("المحاولة غير متاحة");
    await this.guidanceAccess.assertEnrollment({ id: userId, role: 'STUDENT' }, a.enrollmentId, writable);
    if (writable) await this.studentAccess(userId, a.trackId, a.enrollmentId);
    return a;
  }
  private async studentView(a: GuidanceLabAttempt) {
    const enrollment = a.enrollmentId
      ? await this.prisma.guidanceEnrollment.findUnique({
          where: { id: a.enrollmentId },
          select: LAB_ENROLLMENT_SELECT,
        })
      : null;
    return {
      ...this.view(a),
      canRequestReview:
        !!enrollment &&
        enrollment.userId === a.userId &&
        enrollment.trackId === a.trackId &&
        hasMentorReviewAccess(enrollment),
    };
  }
  async getAttempt(userId: string, id: string) {
    return this.studentView(await this.owned(userId, id));
  }
  async history(userId: string, query: LabListQuery = {}) {
    const enrollments = await this.prisma.guidanceEnrollment.findMany({ where: labEnrollmentWhere(userId), select: LAB_ENROLLMENT_SELECT });
    const allowed = await this.allowedEnrollmentIds(userId, enrollments);
    const window = listWindow(query, 50),
      where: Prisma.GuidanceLabAttemptWhereInput = {
        userId,
        enrollmentId: { in: query.enrollmentId ? allowed.filter(id => id === query.enrollmentId) : allowed },
        ...(query.status && query.status !== "all"
          ? { status: query.status }
          : {}),
        ...(query.archived === "active"
          ? { archivedAt: null }
          : query.archived === "archived"
            ? { archivedAt: { not: null } }
            : {}),
        ...(query.family && query.family !== "all"
          ? { definition: { path: ["family"], equals: query.family } }
          : {}),
      };
    const rows = await this.prisma.guidanceLabAttempt.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: window.skip,
      take: window.size,
    });
    const items = rows.map((a) => ({
      id: a.id,
      labId: a.labId,
      trackId: a.trackId,
      enrollmentId: a.enrollmentId,
      labVersion: a.labVersion,
      title: (a.definition as unknown as LabDefinition).title,
      family: (a.definition as unknown as LabDefinition).family,
      status: a.status,
      score: a.score,
      passed: a.passed,
      reviewedAt: a.reviewedAt,
      reviewedById: a.reviewedById,
      artifactHash: a.artifactHash,
      createdAt: a.createdAt,
      archivedAt: a.archivedAt,
    }));
    return query.paged === "1"
      ? pageOf(
          items,
          await this.prisma.guidanceLabAttempt.count({ where }),
          window.page,
          window.size,
        )
      : items;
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
    const a = await this.owned(userId, id, true);
    if (a.status !== "draft" || a.archivedAt)
      throw new ConflictException("المحاولة المسلّمة مقفلة");
    const payload = this.parsePayload(raw);
    const changed = await this.prisma.$transaction(async (tx) => {
      await this.studentAccess(userId, a.trackId, a.enrollmentId, tx);
      return tx.guidanceLabAttempt.updateMany({
        where: { id, userId, revision, status: "draft", archivedAt: null },
        data: { payload: j(payload), revision: { increment: 1 } },
      });
    });
    if (changed.count !== 1)
      throw new ConflictException("تغيّرت المحاولة؛ حدّث قبل الحفظ");
    return this.getAttempt(userId, id);
  }
  async submit(userId: string, id: string, revision: number) {
    const a = await this.owned(userId, id, true);
    if (a.status !== "draft" || a.archivedAt)
      throw new ConflictException("المحاولة المسلّمة مقفلة");
    const d = a.definition as unknown as LabDefinition,
      p = this.parsePayload(a.payload),
      issues = submissionIssues(d, p);
    if (issues.length) throw new BadRequestException(issues.join("، "));
    const normalized = { ...a, payload: j(p) },
      hash = artifactHash(normalized);
    await this.prisma.$transaction(async (tx) => {
      const enrollment = await this.studentAccess(
        userId,
        a.trackId,
        a.enrollmentId,
        tx,
      );
      if (!hasMentorReviewAccess(enrollment))
        throw new ConflictException(
          "انتهت خدمات مراجعة المرشد؛ يمكنك متابعة التدريب وحفظ عملك وتصديره خلال فترة وصول اللابات.",
        );
      const changed = await tx.guidanceLabAttempt.updateMany({
        where: { id, userId, revision, status: "draft", archivedAt: null },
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
      const assignment = a.enrollmentId
        ? await tx.guidanceMentorAssignment.findFirst({
            where: {
              enrollmentId: a.enrollmentId,
              status: "ACTIVE",
              mentor: {
                status: "ACTIVE",
                user: { status: "ACTIVE", deletedAt: null },
              },
            },
            select: { mentor: { select: { userId: true } } },
          })
        : null;
      if (assignment)
        await tx.notification.upsert({
          where: { dedupeKey: `guidance-lab-submitted:${id}` },
          update: {},
          create: {
            userId: assignment.mentor.userId,
            dedupeKey: `guidance-lab-submitted:${id}`,
            title: "تسليم لاب بانتظار مراجعتك",
            message: `وصل تسليم جديد في ${d.title}. افتح لابات الإرشاد وتسليماتها.`,
            data: {
              enrollmentId: a.enrollmentId,
              guidanceEnrollmentId: a.enrollmentId,
              trackId: a.trackId,
              attemptId: id,
              url: `/mentor/guidance/labs?trackId=${a.trackId}&attemptId=${id}&panel=reviews`,
            },
          },
        });
    });
    return this.getAttempt(userId, id);
  }
  async reviews(
    user: AuthUser,
    trackId: string | undefined,
    query: LabListQuery = {},
  ) {
    if (user.role !== "ADMIN" && user.role !== "MENTOR")
      throw new ForbiddenException();
    const assignments =
      user.role === "ADMIN"
        ? null
        : await this.prisma.guidanceMentorAssignment.findMany({
            where: {
              ...mentorReviewWhere(user.id),
              ...(trackId ? { enrollment: { trackId } } : {}),
            },
            select: { enrollmentId: true },
          });
    const window = listWindow(query, 100),
      where: Prisma.GuidanceLabAttemptWhereInput = {
        ...(trackId ? { trackId } : {}),
        ...(assignments
          ? { enrollmentId: { in: assignments.map((a) => a.enrollmentId) } }
          : {}),
        status:
          query.status && query.status !== "all" && query.status !== "draft"
            ? query.status
            : { not: "draft" },
        ...(query.q
          ? { definition: { path: ["title"], string_contains: query.q } }
          : {}),
      };
    const rows = await this.prisma.guidanceLabAttempt.findMany({
      where,
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      skip: window.skip,
      take: window.size,
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: rows.map((a) => a.userId) } },
      select: { id: true, fullName: true },
    });
    const items = rows.map((a) => ({
      id: a.id,
      title: (a.definition as unknown as LabDefinition).title,
      status: a.status,
      score: a.score,
      labVersion: a.labVersion,
      trackId: a.trackId,
      submittedAt: a.submittedAt,
      student: {
        id: a.userId,
        name: users.find((u) => u.id === a.userId)?.fullName ?? "طالب",
      },
    }));
    return query.paged === "1"
      ? pageOf(
          items,
          await this.prisma.guidanceLabAttempt.count({ where }),
          window.page,
          window.size,
        )
      : items;
  }
  async getReview(user: AuthUser, id: string) {
    const a = await this.prisma.guidanceLabAttempt.findFirst({
      where: { id, status: { not: "draft" } },
    });
    if (!a) throw new NotFoundException("التسليم غير موجود");
    await this.authorizeReview(user, a);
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
    await this.authorizeReview(user, a);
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
      if (a.enrollmentId)
        await tx.$queryRaw`SELECT "id" FROM "guidance_enrollments" WHERE "id" = ${a.enrollmentId}::uuid FOR UPDATE`;
      await this.authorizeReview(user, a, tx, true);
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
      await tx.notification.upsert({
        where: { dedupeKey: `guidance-lab:${id}:${grade.review.verdict}` },
        update: {},
        create: {
          userId: a.userId,
          dedupeKey: `guidance-lab:${id}:${grade.review.verdict}`,
          title:
            grade.review.verdict === "changes_requested"
              ? "مرشدك طلب تعديل اللاب"
              : "مراجعة لابك جاهزة",
          message: "افتح محاولاتي ونتائجي لقراءة الملاحظات ومعايير التقييم.",
          data: {
            url: `/student/guidance/labs?attemptId=${id}`,
            enrollmentId: a.enrollmentId,
            attemptId: id,
          },
        },
      });
    });
    return this.getReview(user, id);
  }
  async revise(userId: string, id: string) {
    const a = await this.owned(userId, id, true);
    if (a.status !== "changes_requested")
      throw new ConflictException("إعادة التسليم متاحة بعد طلب المرشد تعديلًا");
    const next = await this.prisma.$transaction(async (tx) => {
      await this.lockLearner(tx, userId);
      const enrollment = await this.studentAccess(
        userId,
        a.trackId,
        a.enrollmentId,
        tx,
      );
      if (!hasMentorReviewAccess(enrollment))
        throw new ConflictException(
          "انتهت خدمات مراجعة المرشد؛ إعادة التسليم للمراجعة متاحة داخل مدة البرنامج فقط.",
        );
      const existing = await tx.guidanceLabAttempt.findFirst({
        where: {
          userId,
          labId: a.labId,
          enrollmentId: enrollment.id,
          status: "draft",
          archivedAt: null,
        },
        orderBy: { updatedAt: "desc" },
      });
      if (existing) {
        if (existing.labVersion !== a.labVersion)
          throw new ConflictException(
            "لديك مسودة لنسخة أخرى من هذا اللاب؛ أرشفها قبل بدء تصحيح النسخة الأصلية.",
          );
        return existing;
      }
      await this.assertDraftSlot(tx, userId);
      return tx.guidanceLabAttempt.create({
        data: {
          userId,
          labId: a.labId,
          trackId: a.trackId,
          enrollmentId: enrollment.id,
          labVersion: a.labVersion,
          definition: a.definition as Prisma.InputJsonValue,
          payload: a.payload as Prisma.InputJsonValue,
        },
      });
    });
    return this.studentView(next);
  }
  private async lockLearner(tx: Prisma.TransactionClient, userId: string) {
    // Per-user row lock serializes create/revise/restore across API processes.
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT "id" FROM "users" WHERE "id" = ${userId}::uuid AND "status" = 'ACTIVE' AND "deletedAt" IS NULL FOR UPDATE`;
    if (!rows.length)
      throw new ForbiddenException("الحساب غير متاح لبدء محاولة.");
  }
  private async assertDraftSlot(tx: Prisma.TransactionClient, userId: string) {
    if (
      (await tx.guidanceLabAttempt.count({
        where: { userId, status: "draft", archivedAt: null },
      })) >= 20
    )
      throw new HttpException(
        "لديك 20 مسودة مفتوحة؛ أكمل واحدة أو أرشفها أولًا. يمكن استعادتها لاحقًا.",
        429,
      );
  }
  async archive(
    userId: string,
    id: string,
    revision: number,
    archived: boolean,
  ) {
    const a = await this.owned(userId, id, true);
    if (a.status !== "draft")
      throw new ConflictException(
        "الأرشفة للمسودات فقط؛ التسليمات والنتائج محفوظة.",
      );
    await this.prisma.$transaction(async (tx) => {
      await this.lockLearner(tx, userId);
      await this.studentAccess(userId, a.trackId, a.enrollmentId, tx);
      if (!archived && a.archivedAt) {
        await this.assertDraftSlot(tx, userId);
        if (
          await tx.guidanceLabAttempt.findFirst({
            where: {
              userId,
              labId: a.labId,
              status: "draft",
              archivedAt: null,
            },
          })
        )
          throw new ConflictException(
            "توجد مسودة نشطة لهذا اللاب؛ أرشفها قبل استعادة الأخرى.",
          );
      }
      const result = await tx.guidanceLabAttempt.updateMany({
        where: { id, userId, revision, status: "draft" },
        data: {
          archivedAt: archived ? new Date() : null,
          revision: { increment: 1 },
        },
      });
      if (result.count !== 1)
        throw new ConflictException("تغيّرت المسودة؛ افتح آخر نسخة.");
      await tx.guidanceLabAudit.create({
        data: {
          trackId: a.trackId,
          labId: a.labId,
          attemptId: id,
          actorId: userId,
          action: archived ? "attempt.archived" : "attempt.restored",
          detail: { revision: revision + 1 },
        },
      });
    });
    return this.getAttempt(userId, id);
  }
  async audit(user: AuthUser, trackId: string) {
    await this.authorize(user, trackId);
    return this.prisma.guidanceLabAudit.findMany({
      where: { trackId, ...(user.role === "ADMIN" ? {} : { attemptId: null }) },
      orderBy: { createdAt: "desc" },
      take: 60,
    });
  }
}
