import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { NetworkLiveAttempt, NetworkLiveLab, Prisma } from "@prisma/client";
import type { AuthUser } from "@etra/types";
import { PrismaService } from "../../database/prisma/prisma.service";
import { activeEnrollmentWhere } from "../enrollments/enrollment-active";
import { NetworkLabStudioService } from "./network-lab-studio.service";
import { GuidanceAvailabilityService } from "../guidance/core/guidance-availability.service";
import { NetworkAgentError, NetworkLiveRuntime, type RuntimeReply } from "./network-live.runtime";
import {
  liveLabInput,
  liveLabUpdate,
  liveTemplateSchema,
  pilotCommand,
  learnerOutput,
  type LiveTemplate,
} from "./network-live.policy";

export const SESSION_MINUTES = 45;
/** Hard ceiling per attempt; normal VLAN work needs a few dozen commands. */
export const MAX_COMMANDS_PER_ATTEMPT = 600;
const ACTIVE = ["starting", "running"];

type Scope = Pick<NetworkLiveLab, "courseId" | "trackId">;
type LiveAction = "command" | "reset" | "submit" | "stop";

const AGENT_MESSAGES: Record<string, () => HttpException> = {
  capacity: () =>
    new ServiceUnavailableException(
      "كل أجهزة مختبر الشبكات مشغولة الآن. أعد المحاولة بعد دقائق أو بعد انتهاء إحدى الجلسات.",
    ),
  busy: () =>
    new ConflictException("الأجهزة تنفّذ طلبًا سابقًا أو قيد التجهيز؛ انتظر لحظات ثم أعد المحاولة."),
  not_ready: () => new ConflictException("الجلسة غير جاهزة؛ أعد ضبط المحاولة أو ابدأ محاولة جديدة."),
  unsupported_command: () => new BadRequestException("هذا الأمر غير متاح في هذا التمرين."),
  template_unavailable: () =>
    new ConflictException("إصدار التمرين غير متاح على مختبر الشبكات؛ تواصل مع إدارة إترا."),
  device_unavailable: () =>
    new ServiceUnavailableException("تعذّر الوصول إلى الجهاز؛ أعد المحاولة أو أعد ضبط المحاولة."),
  disabled: () => new ServiceUnavailableException("تشغيل مختبر Cisco غير مفعّل في هذه البيئة بعد."),
};

@Injectable()
export class NetworkLiveService {
  private readonly logger = new Logger(NetworkLiveService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly runtime: NetworkLiveRuntime,
    private readonly studio: NetworkLabStudioService,
    private readonly guidance: GuidanceAvailabilityService,
  ) {}

  // ---------------------------------------------------------------- access

  /** Course/track ids that are currently valid scopes. Batched for listings. */
  private async liveScopes(labs: Scope[]) {
    const courseIds = [...new Set(labs.map((l) => l.courseId).filter((v): v is string => !!v))];
    const trackIds = [...new Set(labs.map((l) => l.trackId).filter((v): v is string => !!v))];
    const [courses, tracks] = await Promise.all([
      courseIds.length
        ? this.db.course.findMany({ where: { id: { in: courseIds }, deletedAt: null }, select: { id: true } })
        : [],
      trackIds.length && (await this.guidance.isAvailable())
        ? this.db.guidanceTrack.findMany({
            where: { id: { in: trackIds }, deletedAt: null, family: "NETWORKS", emergencyDisabled: false },
            select: { id: true },
          })
        : [],
    ]);
    return { courses: new Set(courses.map((c) => c.id)), tracks: new Set(tracks.map((t) => t.id)) };
  }
  private async scope(lab: Scope) {
    const live = await this.liveScopes([lab]);
    if (lab.courseId && !live.courses.has(lab.courseId)) throw new NotFoundException("المعسكر غير موجود");
    if (!lab.courseId && (!lab.trackId || !live.tracks.has(lab.trackId)))
      throw new NotFoundException("مسار الإرشاد غير متاح");
  }
  private canManage(user: AuthUser, lab: Pick<NetworkLiveLab, "mentorIds">) {
    return user.role === "ADMIN" || (user.role === "MENTOR" && lab.mentorIds.includes(user.id));
  }
  private async manage(user: AuthUser, lab: NetworkLiveLab) {
    await this.scope(lab);
    if (!this.canManage(user, lab)) throw new ForbiddenException("لم تُسند إليك صلاحية هذا اللاب");
  }
  /** Bootcamps the student may use now: active enrollment in a published bootcamp. */
  private async enrolledCourses(userId: string, courseIds: string[]) {
    if (!courseIds.length) return new Set<string>();
    const rows = await this.db.enrollment.findMany({
      where: {
        studentId: userId,
        courseId: { in: courseIds },
        ...activeEnrollmentWhere(),
        course: { deletedAt: null, status: "PUBLISHED" },
      },
      select: { courseId: true },
    });
    return new Set(rows.map((r) => r.courseId));
  }
  private async learn(user: AuthUser, lab: NetworkLiveLab, write = true, requirePublished = true) {
    await this.scope(lab);
    if (user.role !== "STUDENT" || (requirePublished && !lab.published))
      throw new NotFoundException("اللاب غير متاح");
    if (lab.courseId) {
      if (!(await this.enrolledCourses(user.id, [lab.courseId])).has(lab.courseId))
        throw new ForbiddenException("يلزم تسجيل ساري في المعسكر لفتح هذا اللاب");
    } else await this.studio.studentAccess(user.id, lab.trackId!, undefined, undefined, write);
  }
  private async readableTrack(userId: string, trackId: string) {
    try {
      await this.studio.studentAccess(userId, trackId, undefined, undefined, false);
      return true;
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() < 500) return false;
      throw error;
    }
  }

  async access(user: AuthUser) {
    const allowed =
      user.role === "ADMIN" ||
      (user.role === "MENTOR"
        ? (await this.db.networkLiveLab.count({ where: { mentorIds: { has: user.id } } })) > 0
        : user.role === "STUDENT" &&
          // The menu polls this; skip the entitlement walk when nothing is published.
          (await this.db.networkLiveLab.count({ where: { published: true } })) > 0 &&
          (await this.list(user)).labs.length > 0);
    return { allowed, ready: this.runtime.ready() };
  }

  // ------------------------------------------------------------- catalog

  private async catalog(): Promise<LiveTemplate[]> {
    const response = await this.agent(() => this.runtime.call("", "catalog"));
    const parsed = liveTemplateSchema.array().max(100).safeParse(response.templates);
    if (!parsed.success) throw new ServiceUnavailableException("كتالوج اللابات على المختبر غير صالح");
    return parsed.data;
  }
  private async template(id: string, version: string) {
    const template = (await this.catalog()).find((t) => t.id === id && t.version === version);
    if (!template) throw new BadRequestException("اختر إصدارًا متاحًا من كتالوج مختبر الشبكات");
    return template;
  }

  async options(user: AuthUser) {
    if (user.role !== "ADMIN") throw new ForbiddenException();
    const [courses, tracks, mentors] = await Promise.all([
      this.db.course.findMany({
        where: { deletedAt: null, kind: "BOOTCAMP" },
        select: { id: true, title: true, status: true, mentorId: true, startsAt: true },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      this.db.guidanceTrack.findMany({
        where: { deletedAt: null, family: "NETWORKS" },
        select: { id: true, title: true },
      }),
      this.db.user.findMany({
        where: { role: "MENTOR", status: "ACTIVE", deletedAt: null },
        select: { id: true, fullName: true },
        orderBy: { fullName: "asc" },
      }),
    ]);
    let templates: LiveTemplate[] = [];
    let catalogError: string | undefined;
    if (this.runtime.ready()) {
      try {
        templates = await this.catalog();
      } catch (error) {
        catalogError = error instanceof HttpException ? (error.message as string) : "تعذّر تحميل الكتالوج";
      }
    }
    return { courses, tracks, mentors, templates, catalogError };
  }

  // ----------------------------------------------------------------- labs

  async create(user: AuthUser, raw: unknown) {
    if (user.role !== "ADMIN") throw new ForbiddenException();
    const parsed = liveLabInput.safeParse(raw);
    if (!parsed.success)
      throw new BadRequestException("تحقق من العنوان والمرشدين واختر معسكرًا أو مسارًا واحدًا");
    const { templateId, templateVersion, ...fields } = parsed.data;
    await this.scope({ courseId: fields.courseId ?? null, trackId: fields.trackId ?? null });
    await this.checkMentors(fields.mentorIds);
    const template = await this.template(templateId, templateVersion);
    return this.db.networkLiveLab.create({
      data: {
        ...fields,
        template: template as Prisma.InputJsonValue,
        mentorIds: [...new Set(fields.mentorIds)],
        createdById: user.id,
      },
    });
  }
  private async checkMentors(ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return;
    const count = await this.db.user.count({
      where: { id: { in: unique }, role: "MENTOR", status: "ACTIVE", deletedAt: null },
    });
    if (count !== unique.length) throw new BadRequestException("اختر مرشدين فعالين");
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
      take: 200,
    });
    const live = await this.liveScopes(rows);
    const inScope = rows.filter((lab) =>
      lab.courseId ? live.courses.has(lab.courseId) : !!lab.trackId && live.tracks.has(lab.trackId),
    );
    if (user.role !== "STUDENT") {
      const labs = inScope.filter((lab) => this.canManage(user, lab));
      const titles = await this.scopeTitles(labs);
      return {
        labs: labs.map((lab) => ({ ...lab, scopeTitle: titles.get(lab.courseId ?? lab.trackId ?? "") })),
        ready: this.runtime.ready(),
      };
    }
    const enrolled = await this.enrolledCourses(
      user.id,
      inScope.map((l) => l.courseId).filter((v): v is string => !!v),
    );
    const trackAccess = new Map<string, boolean>();
    for (const trackId of new Set(inScope.map((l) => l.trackId).filter((v): v is string => !!v)))
      trackAccess.set(trackId, await this.readableTrack(user.id, trackId));
    const labs = inScope.filter((lab) =>
      lab.courseId ? enrolled.has(lab.courseId) : trackAccess.get(lab.trackId!) === true,
    );
    const titles = await this.scopeTitles(labs);
    return {
      labs: labs.map((lab) => ({
        id: lab.id,
        title: lab.title,
        description: lab.description,
        courseId: lab.courseId,
        trackId: lab.trackId,
        scopeTitle: titles.get(lab.courseId ?? lab.trackId ?? ""),
        template: lab.template,
      })),
      ready: this.runtime.ready(),
    };
  }
  private async scopeTitles(labs: Scope[]) {
    const courseIds = [...new Set(labs.map((l) => l.courseId).filter((v): v is string => !!v))];
    const trackIds = [...new Set(labs.map((l) => l.trackId).filter((v): v is string => !!v))];
    const [courses, tracks] = await Promise.all([
      courseIds.length
        ? this.db.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, title: true } })
        : [],
      trackIds.length
        ? this.db.guidanceTrack.findMany({ where: { id: { in: trackIds } }, select: { id: true, title: true } })
        : [],
    ]);
    return new Map<string, string>([...courses, ...tracks].map((row) => [row.id, row.title]));
  }

  async update(user: AuthUser, id: string, raw: unknown) {
    const parsed = liveLabUpdate.safeParse(raw);
    if (!parsed.success) throw new BadRequestException("طلب تحديث غير صالح");
    const body = parsed.data;
    const lab = await this.lab(id);
    await this.manage(user, lab);
    const adminOnly = body.mentorIds || body.title || body.description || body.templateId;
    if (adminOnly && user.role !== "ADMIN")
      throw new ForbiddenException("تعديل اللاب وإسناد المرشدين من صلاحية الإدارة");
    if (body.mentorIds) await this.checkMentors(body.mentorIds);
    let template: LiveTemplate | undefined;
    if (body.templateId && body.templateVersion) {
      if (body.published) throw new BadRequestException("احفظ إصدار التمرين كمسودة ثم عاينه وانشره");
      template = await this.template(body.templateId, body.templateVersion);
    }
    if (body.published && !lab.published) {
      if (!this.runtime.ready()) throw new ServiceUnavailableException("فعّل اتصال مختبر Cisco قبل النشر");
      if (!liveTemplateSchema.safeParse(template ?? lab.template).success)
        throw new ConflictException("يلزم اختيار إصدار صالح من الكتالوج قبل النشر");
    }
    const changed = await this.db.networkLiveLab.updateMany({
      where: { id, revision: body.revision },
      data: {
        published: body.published,
        // The admin's own title/description are kept when the exercise version changes.
        ...(template ? { template: template as Prisma.InputJsonValue } : {}),
        ...(body.title ? { title: body.title } : {}),
        ...(body.description ? { description: body.description } : {}),
        ...(body.mentorIds ? { mentorIds: [...new Set(body.mentorIds)] } : {}),
        revision: { increment: 1 },
      },
    });
    if (!changed.count) throw new ConflictException("تغيّر اللاب من جلسة أخرى؛ أعد تحميل الصفحة");
    return this.lab(id);
  }
  private async lab(id: string) {
    const lab = await this.db.networkLiveLab.findUnique({ where: { id } });
    if (!lab) throw new NotFoundException("اللاب غير موجود");
    return lab;
  }

  // -------------------------------------------------------------- reviews

  /** Attempts past their window are reported as expired rather than running. */
  private async expireStale(where: Prisma.NetworkLiveAttemptWhereInput = {}) {
    await this.db.networkLiveAttempt.updateMany({
      where: { ...where, state: { in: ACTIVE }, expiresAt: { lte: new Date() } },
      data: { state: "expired" },
    });
  }

  async attempts(user: AuthUser, labId: string) {
    await this.manage(user, await this.lab(labId));
    await this.expireStale({ labId });
    const rows = await this.db.networkLiveAttempt.findMany({
      where: { labId, preview: false },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        userId: true,
        state: true,
        score: true,
        passed: true,
        createdAt: true,
        expiresAt: true,
        _count: { select: { commands: true } },
      },
    });
    const students = await this.db.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
      select: { id: true, fullName: true },
    });
    const names = new Map(students.map((s) => [s.id, s.fullName]));
    return rows.map(({ _count, ...row }) => ({
      ...row,
      studentName: names.get(row.userId) ?? "طالب",
      commandCount: _count.commands,
    }));
  }

  async attemptCommands(user: AuthUser, labId: string, attemptId: string) {
    await this.manage(user, await this.lab(labId));
    const attempt = await this.db.networkLiveAttempt.findFirst({
      where: { id: attemptId, labId, preview: false },
      select: { id: true },
    });
    if (!attempt) throw new NotFoundException("المحاولة غير موجودة");
    return this.db.networkLiveCommand.findMany({
      where: { attemptId },
      orderBy: { createdAt: "asc" },
      take: MAX_COMMANDS_PER_ATTEMPT,
      select: { node: true, command: true, outcome: true, createdAt: true },
    });
  }

  // ------------------------------------------------------------- attempts

  async ownActive(user: AuthUser) {
    await this.expireStale({ userId: user.id });
    return this.db.networkLiveAttempt.findMany({
      where: { userId: user.id, state: { in: ACTIVE } },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
  }

  private async owned(user: AuthUser, id: string) {
    const attempt = await this.db.networkLiveAttempt.findFirst({
      where: { id, userId: user.id },
      include: { lab: true },
    });
    if (!attempt) throw new NotFoundException("المحاولة غير موجودة");
    return attempt;
  }
  private async setState(id: string, state: string, extra: Prisma.NetworkLiveAttemptUpdateInput = {}) {
    return this.db.networkLiveAttempt.update({ where: { id }, data: { state, ...extra } });
  }
  private expiresFrom(reply: RuntimeReply, current: Date) {
    if (typeof reply.expiresAt !== "number" || !Number.isFinite(reply.expiresAt)) return current;
    const worker = new Date(reply.expiresAt * 1000);
    return worker < current ? worker : current;
  }

  /** Owner polling while devices start; reconciles state with the worker. */
  async attempt(user: AuthUser, id: string) {
    const attempt = await this.owned(user, id);
    const { lab: _lab, ...plain } = attempt;
    if (!ACTIVE.includes(attempt.state)) return plain;
    if (attempt.expiresAt <= new Date()) return this.setState(id, "expired");
    if (attempt.state !== "starting") return plain;
    let reply: RuntimeReply;
    try {
      reply = await this.runtime.call(id, "status");
    } catch (error) {
      if (error instanceof NetworkAgentError) return plain; // transient: keep polling
      throw error;
    }
    if (reply.state === "running")
      return this.setState(id, "running", { expiresAt: this.expiresFrom(reply, attempt.expiresAt) });
    if (reply.state === "error" || reply.state === "stopped") return this.setState(id, "error");
    return plain;
  }

  async start(user: AuthUser, labId: string) {
    const lab = await this.lab(labId);
    const preview = user.role !== "STUDENT";
    if (preview) await this.manage(user, lab);
    else await this.learn(user, lab);
    if (!this.runtime.ready()) throw AGENT_MESSAGES.disabled!();
    const template = liveTemplateSchema.safeParse(lab.template);
    if (!template.success) throw new ConflictException("يلزم اختيار إصدار صالح من الكتالوج لهذا اللاب");
    await this.expireStale({ userId: user.id });
    const attempt = await this.db.$transaction(async (tx) => {
      // Serialize allocation per user across API processes; no duplicate starts.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
      const active = await tx.networkLiveAttempt.findFirst({
        where: { userId: user.id, state: { in: ACTIVE }, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "desc" },
      });
      if (active && active.labId === labId && active.preview === preview) return { row: active, resumed: true };
      if (active) throw new ConflictException("لديك محاولة مفتوحة في لاب آخر؛ أنهِها قبل بدء لاب جديد");
      const row = await tx.networkLiveAttempt.create({
        data: {
          id: randomUUID(),
          labId,
          userId: user.id,
          preview,
          template: template.data as Prisma.InputJsonValue,
          state: "starting",
          expiresAt: new Date(Date.now() + SESSION_MINUTES * 60_000),
        },
      });
      return { row, resumed: false };
    });
    if (attempt.resumed) return attempt.row; // the page resumes or polls it
    try {
      const reply = await this.runtime.call(attempt.row.id, "start", {
        templateId: template.data.id,
        templateVersion: template.data.version,
        templateDigest: template.data.digest,
      });
      const state = reply.state === "running" ? "running" : reply.state === "starting" ? "starting" : "error";
      const saved = await this.setState(attempt.row.id, state, {
        expiresAt: this.expiresFrom(reply, attempt.row.expiresAt),
      });
      if (state === "error") throw AGENT_MESSAGES.not_ready!();
      return saved;
    } catch (error) {
      await this.setState(attempt.row.id, "error");
      if (error instanceof NetworkAgentError && error.code === "unreachable")
        // The worker may have accepted the request before the reply was lost.
        await this.runtime.call(attempt.row.id, "stop").catch(() => undefined);
      throw this.translate(error);
    }
  }

  async action(user: AuthUser, id: string, action: LiveAction, node?: string, command?: string) {
    const attempt = await this.owned(user, id);
    // Owners can always release devices, even after entitlement revocation.
    if (action === "stop") {
      try {
        await this.runtime.call(id, "stop");
      } catch (error) {
        // The worker's expiry sweep is the final cleanup boundary.
        this.logger.warn(`Stop for ${id} not confirmed by the lab worker`);
        if (!(error instanceof NetworkAgentError)) throw error;
      }
      const state = ACTIVE.includes(attempt.state) ? "stopped" : attempt.state;
      return this.setState(id, state);
    }
    if (attempt.preview) await this.manage(user, attempt.lab);
    else await this.learn(user, attempt.lab, true, false);
    if (attempt.expiresAt <= new Date()) {
      if (ACTIVE.includes(attempt.state)) await this.setState(id, "expired");
      throw new ConflictException("انتهت مدة الجلسة؛ ابدأ محاولة جديدة");
    }
    if (attempt.state === "starting") throw AGENT_MESSAGES.busy!();
    if (attempt.state !== "running") throw new ConflictException("هذه المحاولة منتهية؛ ابدأ محاولة جديدة");

    if (action === "command") return this.command(attempt, user, node, command);
    if (action === "reset") {
      try {
        const reply = await this.runtime.call(id, "reset");
        return await this.setState(id, reply.state === "running" ? "running" : "starting", {
          score: null,
          passed: null,
        });
      } catch (error) {
        throw await this.translateFor(id, error);
      }
    }
    let result: RuntimeReply;
    try {
      result = await this.runtime.call(id, "submit");
    } catch (error) {
      throw await this.translateFor(id, error);
    }
    if (typeof result.passed !== "boolean" || result.score !== (result.passed ? 100 : 0))
      throw new ServiceUnavailableException("نتيجة التقييم غير صالحة");
    await this.db.$transaction(async (tx) => {
      await tx.networkLiveAttempt.update({
        where: { id },
        data: { score: result.score, passed: result.passed },
      });
      if (result.passed && !attempt.preview) {
        await tx.networkLiveAttempt.updateMany({
          where: { id, firstPassedAt: null },
          data: { firstPassedAt: new Date() },
        });
      }
    });
    return result;
  }

  private async command(attempt: NetworkLiveAttempt, user: AuthUser, node?: string, command?: string) {
    const snapshot = liveTemplateSchema.safeParse(attempt.template);
    const parsed = pilotCommand.safeParse(command);
    const validNode = snapshot.success && snapshot.data.nodes.some((n) => n.id === node);
    if (!validNode) throw new BadRequestException("اختر جهازًا من أجهزة هذا التمرين");
    const audit = (outcome: "ok" | "rejected" | "error") =>
      this.db.networkLiveCommand.create({
        data: {
          attemptId: attempt.id,
          userId: user.id,
          node: node!,
          command: String(command ?? "").slice(0, 180),
          outcome,
        },
      });
    const used = await this.db.networkLiveCommand.count({ where: { attemptId: attempt.id } });
    if (used >= MAX_COMMANDS_PER_ATTEMPT)
      throw new ConflictException("بلغت هذه المحاولة الحد الأقصى للأوامر؛ أعد ضبطها أو ابدأ محاولة جديدة");
    if (!parsed.success) {
      await audit("rejected");
      throw AGENT_MESSAGES.unsupported_command!();
    }
    try {
      const reply = await this.runtime.call(attempt.id, "command", { node, command: parsed.data });
      await audit("ok");
      return { output: typeof reply.output === "string" ? learnerOutput(reply.output) : "" };
    } catch (error) {
      await audit(error instanceof NetworkAgentError && error.code === "unsupported_command" ? "rejected" : "error");
      throw await this.translateFor(attempt.id, error);
    }
  }

  // --------------------------------------------------------------- errors

  private async agent<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      throw this.translate(error);
    }
  }
  /** Keeps the attempt row consistent with worker refusals that end a session. */
  private async translateFor(id: string, error: unknown) {
    if (error instanceof NetworkAgentError) {
      if (error.code === "expired") {
        await this.setState(id, "expired");
        return new ConflictException("انتهت مدة الجلسة؛ ابدأ محاولة جديدة");
      }
      if (error.code === "missing" || error.code === "not_ready") {
        await this.setState(id, "error");
        return new ConflictException("انتهت هذه الجلسة على مختبر الشبكات؛ ابدأ محاولة جديدة");
      }
    }
    return this.translate(error);
  }
  private translate(error: unknown): HttpException | Error {
    if (!(error instanceof NetworkAgentError)) return error instanceof Error ? error : new Error(String(error));
    const known = AGENT_MESSAGES[error.code];
    if (known) return known();
    return new ServiceUnavailableException("تعذّر الاتصال بمختبر الشبكات؛ حاول بعد قليل");
  }
}
