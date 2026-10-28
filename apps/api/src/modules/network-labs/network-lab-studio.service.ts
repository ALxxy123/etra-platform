import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { AuthUser } from "@etra/types";
import {
  labDefinitionSchema,
  librarySchema,
  metadata,
  testDefinition,
  type LabDefinition,
} from "@etra/network-core";
import { PrismaService } from "../../database/prisma/prisma.service";
import { GuidanceAccessService } from "../guidance/core/guidance-access.service";
import {
  LAB_ENROLLMENT_SELECT,
  hasWorkspaceAccess,
  labEnrollmentWhere,
} from "../guidance-labs/workspace-access";
import { assertLabPilot } from "../guidance-labs/lab-pilot";

@Injectable()
export class NetworkLabStudioService {
  constructor(private readonly prisma: PrismaService, private readonly guidanceAccess: GuidanceAccessService) {}
  async access(user: AuthUser) {
    const assignments =
      user.role === "ADMIN"
        ? undefined
        : await this.prisma.networkLabAssignment.findMany({
            where: { mentorId: user.id, revokedAt: null },
            select: { trackId: true },
          });
    const tracks = await this.prisma.guidanceTrack.findMany({
      where: {
        family: "NETWORKS",
        deletedAt: null,
        ...(user.role === "ADMIN" ? {} : { emergencyDisabled: false }),
        ...(assignments
          ? { id: { in: assignments.map((a) => a.trackId) } }
          : {}),
      },
      select: { id: true, title: true, slug: true },
    });
    return { allowed: tracks.length > 0, tracks };
  }
  async authorizeTrack(user: AuthUser, trackId: string) {
    const track = await this.prisma.guidanceTrack.findFirst({
      where: { id: trackId, family: "NETWORKS", deletedAt: null },
      select: { id: true, title: true },
    });
    if (!track) throw new NotFoundException("مسار الشبكات غير موجود");
    if (user.role === "ADMIN") return track;
    if (
      user.role !== "MENTOR" ||
      !(await this.prisma.networkLabAssignment.findFirst({
        where: { trackId, mentorId: user.id, revokedAt: null },
      }))
    )
      throw new ForbiddenException(
        "إدارة اللابات متاحة للمرشد المسند إليه هذا المسار فقط",
      );
    await this.guidanceAccess.assertTrack(user, trackId);
    return track;
  }
  async assignmentOptions(user: AuthUser) {
    if (user.role !== "ADMIN") throw new ForbiddenException();
    const [tracks, mentors, assignments] = await Promise.all([
      this.prisma.guidanceTrack.findMany({
        where: { family: "NETWORKS", deletedAt: null },
        select: { id: true, title: true, slug: true },
      }),
      this.prisma.user.findMany({
        where: { role: "MENTOR", status: "ACTIVE", deletedAt: null },
        select: { id: true, fullName: true, email: true },
      }),
      this.prisma.networkLabAssignment.findMany({ where: { revokedAt: null } }),
    ]);
    return { tracks, mentors, assignments };
  }
  async assign(user: AuthUser, trackId: string, mentorId: string | null) {
    if (user.role !== "ADMIN") throw new ForbiddenException();
    await this.authorizeTrack(user, trackId);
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
      const assignment = mentorId
        ? await tx.networkLabAssignment.upsert({
            where: { trackId },
            create: { trackId, mentorId, assignedById: user.id },
            update: {
              mentorId,
              assignedById: user.id,
              assignedAt: new Date(),
              revokedAt: null,
            },
          })
        : await tx.networkLabAssignment.updateMany({
            where: { trackId },
            data: { revokedAt: new Date() },
          });
      await tx.networkLabAudit.create({
        data: {
          trackId,
          actorId: user.id,
          action: mentorId ? "assignment.granted" : "assignment.revoked",
          detail: { mentorId },
        },
      });
      return assignment;
    });
  }
  async list(user: AuthUser, trackId: string) {
    await this.authorizeTrack(user, trackId);
    return this.prisma.networkLabDefinition.findMany({
      where: { trackId, archived: false },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        trackId: true,
        title: true,
        revision: true,
        version: true,
        publishedAt: true,
        updatedAt: true,
      },
    });
  }
  async get(user: AuthUser, id: string) {
    const lab = await this.prisma.networkLabDefinition.findFirst({
      where: { id, archived: false },
    });
    if (!lab) throw new NotFoundException("اللاب غير موجود");
    await this.authorizeTrack(user, lab.trackId);
    return lab;
  }
  validate(raw: unknown): LabDefinition {
    const parsed = labDefinitionSchema.safeParse(raw);
    if (!parsed.success)
      throw new BadRequestException(
        parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("، "),
      );
    return parsed.data;
  }
  private json(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
  async create(user: AuthUser, trackId: string, raw: unknown) {
    await this.authorizeTrack(user, trackId);
    const draft = this.validate(raw);
    const count = await this.prisma.networkLabDefinition.count({
      where: { trackId, archived: false },
    });
    if (count >= 100)
      throw new BadRequestException("الحد الأقصى 100 لاب لكل مسار");
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.networkLabDefinition.create({
        data: {
          trackId,
          createdById: user.id,
          title: draft.title,
          draft: this.json(draft),
        },
      });
      await tx.networkLabAudit.create({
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
  async save(user: AuthUser, id: string, revision: number, raw: unknown) {
    const row = await this.get(user, id),
      draft = this.validate(raw);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.networkLabDefinition.updateMany({
        where: { id, revision, archived: false },
        data: {
          title: draft.title,
          draft: this.json(draft),
          revision: { increment: 1 },
        },
      });
      if (changed.count !== 1)
        throw new ConflictException("تغيّر اللاب. أعد فتحه قبل الحفظ");
      await tx.networkLabAudit.create({
        data: {
          trackId: row.trackId,
          labId: id,
          actorId: user.id,
          action: "lab.saved",
          detail: { revision: revision + 1 },
        },
      });
    });
    return this.get(user, id);
  }
  async test(user: AuthUser, id: string, revision: number) {
    const row = await this.get(user, id);
    if (row.revision !== revision)
      throw new ConflictException("احفظ آخر تعديلات اللاب أولًا");
    return testDefinition(this.validate(row.draft));
  }
  async publish(user: AuthUser, id: string, revision: number) {
    const row = await this.get(user, id),
      draft = this.validate(row.draft),
      test = testDefinition(draft);
    if (!test.valid)
      throw new BadRequestException(
        "النشر يحتاج حالة أولية غير مكتملة وحلًا مرجعيًا صالحًا يحقق جميع الشروط",
      );
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.networkLabDefinition.updateMany({
        where: { id, revision, archived: false },
        data: {
          published: this.json(draft),
          publishedAt: new Date(),
          version: { increment: 1 },
          revision: { increment: 1 },
        },
      });
      if (updated.count !== 1)
        throw new ConflictException("تغيّر اللاب قبل النشر");
      await tx.networkLabAudit.create({
        data: {
          trackId: row.trackId,
          labId: id,
          actorId: user.id,
          action: "lab.published",
          detail: { version: row.version + 1 },
        },
      });
    });
    return this.get(user, id);
  }
  async unpublish(user: AuthUser, id: string, revision: number) {
    const row = await this.get(user, id);
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.networkLabDefinition.updateMany({
        where: { id, revision, archived: false },
        data: {
          published: Prisma.DbNull,
          publishedAt: null,
          revision: { increment: 1 },
        },
      });
      if (updated.count !== 1)
        throw new ConflictException("تغيّر اللاب قبل إلغاء النشر");
      await tx.networkLabAudit.create({
        data: {
          trackId: row.trackId,
          labId: id,
          actorId: user.id,
          action: "lab.unpublished",
          detail: { version: row.version },
        },
      });
    });
    return this.get(user, id);
  }
  async library(user: AuthUser, trackId: string) {
    await this.authorizeTrack(user, trackId);
    return (
      (await this.prisma.networkLabLibrary.findUnique({
        where: { trackId },
      })) ?? { trackId, commands: [], revision: 0 }
    );
  }
  async saveLibrary(
    user: AuthUser,
    trackId: string,
    revision: number,
    raw: unknown,
  ) {
    await this.authorizeTrack(user, trackId);
    const parsed = librarySchema.safeParse(raw);
    if (!parsed.success)
      throw new BadRequestException(
        parsed.error.issues.map((i) => i.message).join("، "),
      );
    await this.prisma.$transaction(async (tx) => {
      // An empty first revision is inserted once; subsequent writes compare revisions atomically.
      await tx.networkLabLibrary.upsert({
        where: { trackId },
        create: { trackId, commands: [], updatedById: user.id },
        update: {},
      });
      const changed = await tx.networkLabLibrary.updateMany({
        where: { trackId, revision },
        data: {
          commands: this.json(parsed.data),
          revision: { increment: 1 },
          updatedById: user.id,
        },
      });
      if (changed.count !== 1)
        throw new ConflictException("تغير مرجع الأوامر. أعد تحميله");
      await tx.networkLabAudit.create({
        data: {
          trackId,
          actorId: user.id,
          action: "library.saved",
          detail: { revision: revision + 1, count: parsed.data.length },
        },
      });
    });
    return this.library(user, trackId);
  }
  async publishedForStudent(userId: string) {
    try {
      assertLabPilot(userId);
    } catch (e) {
      // A paid-lab pilot configuration must not disable the independent free
      // network simulator. Direct custom-lab access still fails closed below.
      if (
        e instanceof ForbiddenException ||
        e instanceof ServiceUnavailableException
      )
        return [];
      throw e;
    }
    const enrollments = await this.prisma.guidanceEnrollment.findMany({
      where: this.enrollmentWhere(userId),
      select: LAB_ENROLLMENT_SELECT,
    });
    const visible = await Promise.all(enrollments.map(async row => {
      try { await this.guidanceAccess.assertEnrollment({ id: userId, role: 'STUDENT' }, row.id, false); return row.id; }
      catch (error) { if (error instanceof NotFoundException) return null; throw error; }
    }));
    const tracks = await this.prisma.guidanceTrack.findMany({
      where: {
        id: {
          in: enrollments
            .filter((e) => hasWorkspaceAccess(e) && visible.includes(e.id))
            .map((e) => e.trackId),
        },
        deletedAt: null,
        family: "NETWORKS",
      },
      select: { id: true },
    });
    const rows = await this.prisma.networkLabDefinition.findMany({
      where: {
        trackId: { in: tracks.map((t) => t.id) },
        archived: false,
        publishedAt: { not: null },
      },
    });
    return rows.map((r) =>
      metadata(r.published as unknown as LabDefinition, `lab:${r.id}`),
    );
  }
  enrollmentWhere(userId: string, trackId?: string) {
    return labEnrollmentWhere(userId, trackId);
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
        where: { id: trackId, deletedAt: null, family: "NETWORKS" },
        select: { id: true },
      }))
    ) {
      throw new ForbiddenException("لا يوجد اشتراك إرشاد ساري لهذا المسار");
    }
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
  async published(userId: string, id: string) {
    const row = await this.prisma.networkLabDefinition.findFirst({
      where: { id, archived: false, publishedAt: { not: null } },
    });
    if (!row?.published) throw new NotFoundException("اللاب المنشور غير موجود");
    const enrollment = await this.studentAccess(userId, row.trackId);
    return {
      row,
      enrollmentId: enrollment.id,
      definition: row.published as unknown as LabDefinition,
    };
  }
  async audits(user: AuthUser, trackId: string) {
    await this.authorizeTrack(user, trackId);
    return this.prisma.networkLabAudit.findMany({
      where: { trackId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }
}
