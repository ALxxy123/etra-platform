import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { NetworkLiveLab } from "@prisma/client";
import type { AuthUser } from "@etra/types";
import { PrismaService } from "../../database/prisma/prisma.service";
import { activeEnrollmentWhere } from "../enrollments/enrollment-active";
import { NetworkLabStudioService } from "./network-lab-studio.service";
import { GuidanceAvailabilityService } from "../guidance/core/guidance-availability.service";
import { NetworkLiveRuntime } from "./network-live.runtime";
import {
  liveLabInput,
  pilotCommand,
  liveTemplateSchema,
} from "./network-live.policy";

@Injectable()
export class NetworkLiveService {
  constructor(
    private readonly db: PrismaService,
    private readonly runtime: NetworkLiveRuntime,
    private readonly studio: NetworkLabStudioService,
    private readonly guidance: GuidanceAvailabilityService,
  ) {}

  private async scope(lab: Pick<NetworkLiveLab, "courseId" | "trackId">) {
    if (lab.courseId) {
      if (
        !(await this.db.course.findFirst({
          where: { id: lab.courseId, deletedAt: null },
        }))
      )
        throw new NotFoundException("المعسكر غير موجود");
    } else if (
      !lab.trackId ||
      !(await this.guidance.isAvailable()) ||
      !(await this.db.guidanceTrack.findFirst({
        where: {
          id: lab.trackId,
          deletedAt: null,
          family: "NETWORKS",
          emergencyDisabled: false,
        },
      }))
    )
      throw new NotFoundException("مسار الإرشاد غير متاح");
  }
  private async manage(user: AuthUser, lab: NetworkLiveLab) {
    await this.scope(lab);
    if (
      user.role !== "ADMIN" &&
      (user.role !== "MENTOR" || !lab.mentorIds.includes(user.id))
    )
      throw new ForbiddenException("لم تُسند إليك صلاحية هذا اللاب");
  }
  private async learn(
    user: AuthUser,
    lab: NetworkLiveLab,
    write = true,
    requirePublished = true,
  ) {
    await this.scope(lab);
    if (user.role !== "STUDENT" || (requirePublished && !lab.published))
      throw new NotFoundException("اللاب غير متاح");
    if (lab.courseId) {
      if (
        !(await this.db.enrollment.findFirst({
          where: {
            studentId: user.id,
            courseId: lab.courseId,
            ...activeEnrollmentWhere(),
            course: { deletedAt: null, status: "PUBLISHED" },
          },
          select: { id: true },
        }))
      )
        throw new ForbiddenException("يلزم تسجيل معسكر ساري");
    } else
      await this.studio.studentAccess(
        user.id,
        lab.trackId!,
        undefined,
        undefined,
        write,
      );
  }
  async access(user: AuthUser) {
    const count =
      user.role === "ADMIN"
        ? 1
        : await this.db.networkLiveLab.count({
            where: { mentorIds: { has: user.id } },
          });
    return { allowed: count > 0, ready: this.runtime.ready() };
  }
  async options(user: AuthUser) {
    if (user.role !== "ADMIN") throw new ForbiddenException();
    const [courses, tracks, mentors] = await Promise.all([
      this.db.course.findMany({
        where: { deletedAt: null },
        select: { id: true, title: true },
      }),
      this.db.guidanceTrack.findMany({
        where: { deletedAt: null, family: "NETWORKS" },
        select: { id: true, title: true },
      }),
      this.db.user.findMany({
        where: { role: "MENTOR", status: "ACTIVE", deletedAt: null },
        select: { id: true, fullName: true },
      }),
    ]);
    let templates: unknown[] = [];
    if (this.runtime.ready()) {
      const response = await this.runtime.call("", "catalog");
      const parsed = liveTemplateSchema
        .array()
        .max(100)
        .safeParse(response.templates);
      if (!parsed.success)
        throw new ServiceUnavailableException("كتالوج اللابات غير صالح");
      templates = parsed.data;
    }
    return { courses, tracks, mentors, templates };
  }
  async create(user: AuthUser, raw: unknown) {
    if (user.role !== "ADMIN") throw new ForbiddenException();
    const parsed = liveLabInput.safeParse(raw);
    if (!parsed.success)
      throw new BadRequestException(
        "تحقق من العنوان والمرشدين واختر معسكرًا أو مسارًا واحدًا",
      );
    const input = parsed.data;
    await this.scope({
      courseId: input.courseId ?? null,
      trackId: input.trackId ?? null,
    });
    await this.checkMentors(input.mentorIds);
    const catalog = await this.runtime.call("", "catalog");
    const templates = liveTemplateSchema
      .array()
      .max(100)
      .safeParse(catalog.templates);
    if (!templates.success)
      throw new ServiceUnavailableException("كتالوج اللابات غير صالح");
    const template = templates.data.find(
      (t) => t.id === input.templateId && t.version === input.templateVersion,
    );
    if (!template)
      throw new BadRequestException("اختر إصدارًا متاحًا من كتالوج VPS");
    const {
      templateId: _templateId,
      templateVersion: _templateVersion,
      ...fields
    } = input;
    return this.db.networkLiveLab.create({
      data: {
        ...fields,
        template,
        mentorIds: [...new Set(input.mentorIds)],
        createdById: user.id,
      },
    });
  }
  private async checkMentors(ids: string[]) {
    const unique = [...new Set(ids)];
    if (
      (await this.db.user.count({
        where: {
          id: { in: unique },
          role: "MENTOR",
          status: "ACTIVE",
          deletedAt: null,
        },
      })) !== unique.length
    )
      throw new BadRequestException("اختر مرشدين فعالين");
  }
  async list(user: AuthUser) {
    const rows = await this.db.networkLiveLab.findMany({
      where:
        user.role === "ADMIN"
          ? {}
          : user.role === "MENTOR"
            ? { mentorIds: { has: user.id } }
            : { published: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const labs = [];
    for (const lab of rows) {
      try {
        if (user.role === "STUDENT") await this.learn(user, lab, false);
        else await this.manage(user, lab);
        labs.push(
          user.role === "STUDENT"
            ? {
                id: lab.id,
                title: lab.title,
                description: lab.description,
                courseId: lab.courseId,
                trackId: lab.trackId,
                template: lab.template,
              }
            : lab,
        );
      } catch (error) {
        if (!(
          error instanceof ForbiddenException ||
          error instanceof NotFoundException
        ))
          throw error;
      }
    }
    return { labs, ready: this.runtime.ready() };
  }
  async update(
    user: AuthUser,
    id: string,
    revision: number,
    published: boolean,
    mentorIds?: string[],
    templateId?: string,
    templateVersion?: string,
  ) {
    const lab = await this.lab(id);
    await this.manage(user, lab);
    if (mentorIds) {
      if (user.role !== "ADMIN")
        throw new ForbiddenException("إسناد المرشدين من صلاحية الإدارة");
      await this.checkMentors(mentorIds);
    }
    let template;
    if (templateId || templateVersion) {
      if (user.role !== "ADMIN")
        throw new ForbiddenException("تغيير إصدار التمرين من صلاحية الإدارة");
      if (published)
        throw new BadRequestException(
          "احفظ إصدار التمرين كمسودة ثم اختبره وانشره",
        );
      const response = await this.runtime.call("", "catalog");
      const entries = liveTemplateSchema
        .array()
        .max(100)
        .safeParse(response.templates);
      if (!entries.success)
        throw new ServiceUnavailableException("كتالوج اللابات غير صالح");
      template = entries.data.find(
        (t) => t.id === templateId && t.version === templateVersion,
      );
      if (!template) throw new BadRequestException("إصدار التمرين غير متاح");
    }
    if (published && !this.runtime.ready())
      throw new ServiceUnavailableException("فعّل اتصال مشغّل Cisco قبل النشر");
    if (published && !liveTemplateSchema.safeParse(lab.template).success)
      throw new ConflictException("يلزم إنشاء اللاب من إصدار كتالوج صالح");
    const changed = await this.db.networkLiveLab.updateMany({
      where: { id, revision },
      data: {
        published,
        ...(template ? { template, title: template.title, description: template.description } : {}),
        ...(mentorIds ? { mentorIds: [...new Set(mentorIds)] } : {}),
        revision: { increment: 1 },
      },
    });
    if (!changed.count)
      throw new ConflictException("تغيّر اللاب؛ أعد تحميل الصفحة");
    return this.lab(id);
  }
  private async lab(id: string) {
    const lab = await this.db.networkLiveLab.findUnique({ where: { id } });
    if (!lab) throw new NotFoundException();
    return lab;
  }
  async attempts(user: AuthUser, labId: string) {
    await this.manage(user, await this.lab(labId));
    return this.db.networkLiveAttempt.findMany({
      where: { labId, preview: false },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        userId: true,
        state: true,
        score: true,
        passed: true,
        createdAt: true,
        expiresAt: true,
      },
    });
  }
  async ownActive(user: AuthUser) {
    return this.db.networkLiveAttempt.findMany({
      where: {
        userId: user.id,
        state: { in: ["starting", "running", "error"] },
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
  }
  async start(user: AuthUser, labId: string) {
    const lab = await this.lab(labId),
      preview = user.role !== "STUDENT";
    if (preview) await this.manage(user, lab);
    else await this.learn(user, lab);
    if (!this.runtime.ready())
      throw new ServiceUnavailableException("مشغّل Cisco غير متصل");
    const template = liveTemplateSchema.safeParse(lab.template);
    if (!template.success)
      throw new ConflictException("يلزم إنشاء اللاب من كتالوج VPS");
    const attempt = await this.db.$transaction(async (tx) => {
      // Serialize allocation per user across API processes; no duplicate starts.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
      const active = await tx.networkLiveAttempt.findFirst({
        where: {
          userId: user.id,
          labId,
          preview,
          state: { in: ["starting", "running"] },
          expiresAt: { gt: new Date() },
        },
      });
      if (active) return active;
      if (
        (await tx.networkLiveAttempt.count({
          where: {
            userId: user.id,
            state: { in: ["starting", "running"] },
            expiresAt: { gt: new Date() },
          },
        })) >= 1
      )
        throw new ConflictException("أوقف محاولتك المفتوحة قبل بدء لاب آخر");
      return tx.networkLiveAttempt.create({
        data: {
          id: randomUUID(),
          labId,
          userId: user.id,
          preview,
          template: template.data,
          expiresAt: new Date(Date.now() + 45 * 60_000),
        },
      });
    });
    if (attempt.state === "running") return attempt;
    try {
      const snapshot = liveTemplateSchema.parse(attempt.template);
      await this.runtime.call(attempt.id, "start", {
        templateId: snapshot.id,
        templateVersion: snapshot.version,
        templateDigest: snapshot.digest,
      });
      return await this.db.networkLiveAttempt.update({
        where: { id: attempt.id },
        data: { state: "running" },
      });
    } catch (error) {
      // Best-effort reclamation if a start completed remotely but its reply failed.
      try { await this.runtime.call(attempt.id, 'stop'); } catch { /* agent TTL remains the final cleanup boundary */ }
      await this.db.networkLiveAttempt.update({
        where: { id: attempt.id },
        data: { state: "error" },
      });
      throw error;
    }
  }
  async action(
    user: AuthUser,
    id: string,
    action: "command" | "reset" | "submit" | "stop",
    node?: string,
    command?: string,
  ) {
    const attempt = await this.db.networkLiveAttempt.findFirst({
      where: { id, userId: user.id },
      include: { lab: true },
    });
    if (!attempt) throw new NotFoundException();
    // Always permit owner cleanup after entitlement revocation.
    if (action === "stop") {
      await this.runtime.call(id, "stop");
      return this.db.networkLiveAttempt.update({
        where: { id },
        data: { state: "stopped" },
      });
    }
    if (attempt.preview) await this.manage(user, attempt.lab);
    else await this.learn(user, attempt.lab, true, false);
    if (attempt.state !== "running" || attempt.expiresAt <= new Date())
      throw new ConflictException("المحاولة منتهية؛ ابدأ محاولة جديدة");
    if (action === "command") {
      const parsed = pilotCommand.safeParse(command);
      const snapshot = liveTemplateSchema.safeParse(attempt.template);
      if (
        !parsed.success ||
        !snapshot.success ||
        !snapshot.data.nodes.some((n) => n.id === node)
      )
        throw new BadRequestException("أمر أو جهاز غير متاح لهذا التمرين");
      return this.runtime.call(id, action, { node, command: parsed.data });
    }
    const result = await this.runtime.call(id, action);
    if (action === "reset")
      await this.db.networkLiveAttempt.update({
        where: { id },
        data: { score: null, passed: null },
      });
    if (action === "submit") {
      if (
        typeof result.passed !== "boolean" ||
        result.score !== (result.passed ? 100 : 0)
      )
        throw new ServiceUnavailableException("نتيجة التقييم غير صالحة");
      await this.db.networkLiveAttempt.update({
        where: { id },
        data: { score: result.score, passed: result.passed },
      });
    }
    return result;
  }
}
