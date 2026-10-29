import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import {
  commandAttempt,
  createBody,
  commandBody,
  revisionBody,
  newAttempt,
  publicView,
  resetAttempt,
  submitAttempt,
  verifyAttempt,
  SimulationError,
  SCENARIOS,
  type Attempt,
} from "@etra/network-core";
import { PrismaService } from "../../database/prisma/prisma.service";
import { activeEnrollmentWhere } from "../enrollments/enrollment-active";
import { NetworkLabStudioService } from "./network-lab-studio.service";
import { GuidanceAvailabilityService } from "../guidance/core/guidance-availability.service";
import { GuidanceAccessService } from "../guidance/core/guidance-access.service";
import type { AuthUser } from "@etra/types";

@Injectable()
export class NetworkLabsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly studio?: NetworkLabStudioService,
    @Optional() private readonly guidance?: GuidanceAvailabilityService,
    @Optional() private readonly guidanceAccess?: GuidanceAccessService,
  ) {}

  /**
   * The free scenarios ship with Guidance, so they follow its private rollout:
   * only accounts that can see Guidance (a grant, a current subscription or an
   * OPEN track) may use them. Fails closed when either service is missing.
   * Bootcamp-linked attempts (courseId) are authorized by their enrollment instead.
   */
  private async assertFreeLabs(userId: string) {
    const visible = !!this.guidance && !!this.guidanceAccess
      && (await this.guidance.isAvailable())
      && (await this.guidanceAccess.isVisible({ id: userId, role: "STUDENT" }));
    if (!visible) throw new NotFoundException("اللاب غير متاح");
  }

  async scenarios(userId: string) {
    await this.assertFreeLabs(userId);
    return [
      ...SCENARIOS,
      ...(this.studio && (await this.guidance?.isAvailable())
        ? await this.studio.publishedForStudent(userId)
        : []),
    ];
  }

  private async access(userId: string, courseId: string | null) {
    // The global JWT guard checks ACTIVE status/session revocation on every request.
    // Free labs follow Guidance visibility; linked labs check enrollment on every mutation/read.
    if (!courseId) return this.assertFreeLabs(userId);
    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        studentId: userId,
        courseId,
        ...activeEnrollmentWhere(),
        course: { deletedAt: null, status: "PUBLISHED" },
      },
      select: { id: true },
    });
    if (!enrollment)
      throw new ForbiddenException("لا يوجد تسجيل ساري لهذا المعسكر");
  }
  async create(userId: string, raw: unknown) {
    const input = this.parse(() => createBody(raw, true));
    await this.access(userId, input.courseId ?? null);
    const count = await this.prisma.networkLabAttempt.count({
      where: { userId, status: "active" },
    });
    if (count >= 20)
      throw new HttpException(
        "الحد الأقصى 20 محاولة مفتوحة. سلّم محاولة قبل بدء أخرى.",
        429,
      );
    let custom:
      Awaited<ReturnType<NetworkLabStudioService["published"]>> | undefined;
    if (input.scenarioId.startsWith("lab:")) {
      if (!this.studio || !(await this.guidance?.isAvailable()))
        throw new NotFoundException("اللاب غير متاح");
      custom = await this.studio.published(userId, input.scenarioId.slice(4));
    }
    const attempt = newAttempt(
      randomUUID(),
      userId,
      input.scenarioId,
      custom?.definition,
    );
    const data = {
      id: attempt.id,
      userId,
      courseId: input.courseId,
      scenarioId: input.scenarioId,
      payload: this.json(attempt),
      ...(custom
        ? {
            labId: custom.row.id,
            trackId: custom.row.trackId,
            labVersion: custom.row.version,
            enrollmentId: custom.enrollmentId,
          }
        : {}),
    };
    if (custom) {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
        await this.studio!.studentAccess(
          userId,
          custom.row.trackId,
          custom.enrollmentId,
          tx,
        );
        if (
          (await tx.networkLabAttempt.count({
            where: { userId, status: "active" },
          })) >= 20
        ) {
          throw new HttpException(
            "الحد الأقصى 20 محاولة مفتوحة. سلّم محاولة قبل بدء أخرى.",
            429,
          );
        }
        await tx.networkLabAttempt.create({ data });
      });
    } else {
      await this.prisma.networkLabAttempt.create({ data });
    }
    return publicView(attempt);
  }
  async list(userId: string) {
    // Lightweight progress cards; never send the full command history here.
    const rows = await this.prisma.networkLabAttempt.findMany({
      where: { userId, preview: false },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    const freeVisible = await this.assertFreeLabs(userId).then(() => true, (error) => {
      if (error instanceof NotFoundException) return false;
      throw error;
    });
    const allowed = await Promise.all(rows.map(async row => {
      if (!row.trackId) return row.courseId || freeVisible ? row : null;
      if (!this.studio || !(await this.guidance?.isAvailable()) || !row.enrollmentId) return null;
      try { await this.studio.studentAccess(userId, row.trackId, row.enrollmentId, undefined, false); return row; }
      catch (error) { if (error instanceof ForbiddenException || error instanceof NotFoundException) return null; throw error; }
    }));
    return allowed.filter((row): row is NonNullable<typeof row> => row !== null).map(r => publicView(r.payload as unknown as Attempt));
  }
  async get(userId: string, id: string, staff?: AuthUser) {
    return publicView((await this.load(userId, id, staff)).attempt);
  }
  async events(userId: string, id: string) {
    return (await this.load(userId, id)).attempt.events;
  }
  async verify(userId: string, id: string) {
    return verifyAttempt((await this.load(userId, id)).attempt);
  }
  private async load(
    userId: string,
    id: string,
    staff?: AuthUser,
    writable = false,
  ) {
    const row = await this.prisma.networkLabAttempt.findFirst({
      where: { id, userId, preview: !!staff },
    });
    if (!row) throw new NotFoundException("المحاولة غير موجودة");
    // Author previews are owned staff work, not free student attempts. Running
    // the student visibility gate first prevented an admin/author from issuing
    // any command on an unpublished track without buying a learner enrollment.
    if (staff) {
      if (staff.id !== userId || !row.trackId)
        throw new NotFoundException("المحاولة غير موجودة");
      if (!this.studio || !(await this.guidance?.isAvailable()))
        throw new ForbiddenException("إرشاد الشبكات غير متاح");
      await this.studio.authorizeTrack(staff, row.trackId);
    } else {
      await this.access(userId, row.courseId);
      if (row.trackId) {
        if (!this.studio || !(await this.guidance?.isAvailable()))
          throw new ForbiddenException("إرشاد الشبكات غير متاح");
        await this.studio.studentAccess(userId, row.trackId, row.enrollmentId, undefined, writable);
      }
    }
    return { row, attempt: row.payload as unknown as Attempt };
  }
  async mutate(
    userId: string,
    id: string,
    kind: "command" | "reset" | "submit",
    raw: unknown,
    staff?: AuthUser,
  ) {
    const input = this.parse(() =>
      kind === "command" ? commandBody(raw) : revisionBody(raw),
    );
    const { row, attempt } = await this.load(userId, id, staff, true);
    if (kind === "submit" && !verifyAttempt(attempt).verified)
      throw new ConflictException("تعذر التحقق من سجل المحاولة");
    const result = this.parse(() => {
      if (kind === "command") {
        const c = input as ReturnType<typeof commandBody>;
        return commandAttempt(attempt, c.deviceId, c.command, c.revision);
      }
      return kind === "reset"
        ? resetAttempt(attempt, input.revision)
        : submitAttempt(attempt, input.revision);
    });
    // A single atomic compare-and-swap commits state, grade, and audit together.
    // Two tabs/processes cannot silently overwrite a command or re-open a submitted attempt.
    const change = {
      where: { id, userId, revision: row.revision, status: "active" },
      data: {
        payload: this.json(attempt),
        revision: attempt.revision,
        status: attempt.status,
        score: attempt.evaluation?.score,
        passed: attempt.evaluation?.passed,
        ...(kind === "submit" ? { submittedAt: new Date() } : {}),
      },
    };
    const updated =
      row.trackId && !staff
        ? await this.prisma.$transaction(async (tx) => {
            await this.studio!.studentAccess(
              userId,
              row.trackId!,
              row.enrollmentId,
              tx,
            );
            return tx.networkLabAttempt.updateMany(change);
          })
        : await this.prisma.networkLabAttempt.updateMany(change);
    if (updated.count !== 1)
      throw new ConflictException(
        "تغيّرت المحاولة. حدّث الحالة ثم حاول مجددًا.",
      );
    return result;
  }
  async createPreview(user: AuthUser, labId: string, revision: number) {
    if (!this.studio) throw new ForbiddenException();
    const row = await this.studio.get(user, labId);
    if (
      (await this.prisma.networkLabAttempt.count({
        where: { userId: user.id, preview: true, status: "active" },
      })) >= 20
    )
      throw new HttpException(
        "سلّم معاينة قبل بدء أخرى؛ الحد الأقصى 20 معاينة مفتوحة",
        429,
      );
    if (row.revision !== revision)
      throw new ConflictException("احفظ آخر نسخة قبل المعاينة");
    const definition = this.studio.validate(row.draft);
    const attempt = newAttempt(
      randomUUID(),
      user.id,
      `lab:${labId}`,
      definition,
    );
    await this.prisma.networkLabAttempt.create({
      data: {
        id: attempt.id,
        userId: user.id,
        scenarioId: attempt.scenarioId,
        trackId: row.trackId,
        labId,
        preview: true,
        payload: this.json(attempt),
      },
    });
    return publicView(attempt);
  }
  private json(a: Attempt): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(a)) as Prisma.InputJsonValue;
  }
  private parse<T>(fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      if (e instanceof SimulationError)
        throw new HttpException(e.message, e.status);
      throw e;
    }
  }
}
